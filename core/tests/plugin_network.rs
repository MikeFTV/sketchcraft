//! Plugin downloads (#360): what a plugin may reach, checked in the engine against the plugin's own plugin.json.
//! No test here touches the network: every case is refused before a download would start.
use serde_json::{json, Value};
use sketchcraft::plugnet::{host_allowed, host_of, hosts_of};
use sketchcraft::Engine;
use std::io::Write;

fn run(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}

fn zip_of(files: &[(&str, &str)]) -> Vec<u8> {
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut buf);
        let opts: zip::write::SimpleFileOptions = zip::write::SimpleFileOptions::default();
        for (name, body) in files {
            z.start_file(*name, opts).unwrap();
            z.write_all(body.as_bytes()).unwrap();
        }
        z.finish().unwrap();
    }
    buf.into_inner()
}

fn b64(bytes: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

#[test]
fn hosts_a_plugin_lists_are_cleaned() {
    let m = json!({"network": ["Overpass-API.de", "*.openstreetmap.org", "*", "http://evil.com", "10.0.0.1", "localhost", "a.b:8080", "x..y", "-a.com", "ok.example.com", "ok.example.com", 7]});
    assert_eq!(hosts_of(&m), vec!["*.openstreetmap.org", "ok.example.com", "overpass-api.de"]);
    assert!(hosts_of(&json!({})).is_empty());
    let many: Vec<String> = (0..30).map(|i| format!("h{i}.example.com")).collect();
    assert_eq!(hosts_of(&json!({ "network": many })).len(), sketchcraft::plugnet::MAX_HOSTS);
}

#[test]
fn only_plain_https_urls_have_a_host() {
    assert_eq!(host_of("https://overpass-api.de/api/interpreter?data=x").unwrap(), "overpass-api.de");
    assert_eq!(host_of("HTTPS://Overpass-API.de:443/x").unwrap(), "overpass-api.de");
    assert_eq!(host_of("https://tile.openstreetmap.org").unwrap(), "tile.openstreetmap.org");
    for bad in [
        "http://overpass-api.de/x",
        "file:///etc/passwd",
        "ftp://a.com/x",
        "https://user:pw@overpass-api.de/x",
        "https://overpass-api.de@evil.com/x",
        "https://overpass-api.de:8443/x",
        "https://127.0.0.1/x",
        "https://[::1]/x",
        "https://localhost/x",
        "https://overpass-api.de/x y",
        "https://overpass-api.de/\n",
        "https://ovérpass.de/x",
        "//overpass-api.de/x",
        "",
    ] {
        assert!(host_of(bad).is_err(), "{bad:?} should be refused");
    }
    assert!(host_of(&format!("https://a.com/{}", "x".repeat(9000))).is_err());
}

#[test]
fn a_host_matches_exactly_or_under_a_star() {
    let list = vec!["overpass-api.de".to_string(), "*.openstreetmap.org".to_string()];
    assert!(host_allowed("overpass-api.de", &list));
    assert!(host_allowed("tile.openstreetmap.org", &list));
    assert!(host_allowed("a.tile.openstreetmap.org", &list));
    assert!(host_allowed("openstreetmap.org", &list));
    assert!(!host_allowed("evil-overpass-api.de", &list));
    assert!(!host_allowed("overpass-api.de.evil.com", &list));
    assert!(!host_allowed("notopenstreetmap.org", &list));
    assert!(!host_allowed("api.overpass-api.de", &list));
}

#[test]
fn plugin_fetch_checks_the_installed_plugins_own_list() {
    let home = std::env::temp_dir().join(format!("sc-plugnet-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    std::env::set_var("SKETCHCRAFT_DOC", home.join("live.sketchcraft"));
    let mut e = Engine::new();

    let manifest = r#"{"name":"Map Grab","version":"1.0.0","network":["overpass-api.de"],"commands":[{"id":"grab","label":"Grab…"}]}"#;
    let z = zip_of(&[("plugin.json", manifest), ("main.js", "sketchcraft.command('grab', () => {});")]);
    // the install preview says where it would download from
    let look = run(&mut e, json!({"cmd":"install_plugin","data": b64(&z), "preview": true}));
    assert_eq!(look["network"], json!(["overpass-api.de"]), "{look}");
    let r = run(&mut e, json!({"cmd":"install_plugin","data": b64(&z)}));
    assert_eq!(r["ok"], true, "{r}");
    let list = run(&mut e, json!({"cmd":"plugins"}));
    let p = list["plugins"].as_array().unwrap().iter().find(|p| p["id"] == "map-grab").unwrap().clone();
    assert_eq!(p["network"], json!(["overpass-api.de"]));
    assert_eq!(p["network_on"], true);

    let refused = |e: &mut Engine, plugin: &str, url: &str, why: &str| {
        let r = run(e, json!({"cmd":"plugin_fetch","plugin": plugin,"url": url}));
        assert_eq!(r["ok"], false, "{plugin} {url}: {r}");
        assert!(r["error"].as_str().unwrap_or("").contains(why), "{plugin} {url}: {r}");
    };
    refused(&mut e, "map-grab", "https://evil.com/x", "may only download from overpass-api.de");
    refused(&mut e, "map-grab", "http://overpass-api.de/x", "https");
    refused(&mut e, "map-grab", "https://overpass-api.de:8080/x", "port");
    // a plugin that lists nothing, a built-in that lists nothing, one that isn't there, one named with a path
    refused(&mut e, "cutlist", "https://overpass-api.de/x", "doesn't say it downloads");
    refused(&mut e, "no-such-plugin", "https://overpass-api.de/x", "no plugin");
    refused(&mut e, "../map-grab", "https://overpass-api.de/x", "no plugin");
    // the person turns network off for it
    let off = run(&mut e, json!({"cmd":"plugin_network","id":"map-grab","on": false}));
    assert_eq!(off["network_on"], false, "{off}");
    refused(&mut e, "map-grab", "https://overpass-api.de/api/interpreter", "turned off");
    let list = run(&mut e, json!({"cmd":"plugins"}));
    assert_eq!(list["plugins"].as_array().unwrap().iter().find(|p| p["id"] == "map-grab").unwrap()["network_on"], false);

    // replacing it with a version that lists more hosts: the preview says what it lists now and what it listed before
    let manifest2 = r#"{"name":"Map Grab","version":"1.1.0","network":["overpass-api.de","*.example.com"],"commands":[{"id":"grab","label":"Grab…"}]}"#;
    let z2 = zip_of(&[("plugin.json", manifest2), ("main.js", "sketchcraft.command('grab', () => {});")]);
    let look = run(&mut e, json!({"cmd":"install_plugin","data": b64(&z2), "preview": true}));
    assert_eq!(look["network"], json!(["*.example.com", "overpass-api.de"]), "{look}");
    assert_eq!(look["installed"]["network"], json!(["overpass-api.de"]), "{look}");
}

#[test]
fn a_plugins_own_commands_cant_download() {
    use sketchcraft::policy::{permits, Caller};
    assert!(!permits(&Caller::Plugin, "plugin_fetch"));
    assert!(!permits(&Caller::Plugin, "plugin_network"));
    assert!(permits(&Caller::Ui, "plugin_fetch"));
}

/// A real download from a listed host (needs the network; run with `cargo test --test plugin_network -- --ignored`).
#[test]
#[ignore]
fn a_listed_host_really_downloads_and_is_cached() {
    let home = std::env::temp_dir().join(format!("sc-plugnet-live-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    std::env::set_var("SKETCHCRAFT_DOC", home.join("live.sketchcraft"));
    let mut e = Engine::new();
    let manifest = r#"{"name":"Net Check","version":"1.0.0","network":["overpass-api.de"],"commands":[{"id":"go","label":"Go"}]}"#;
    let z = zip_of(&[("plugin.json", manifest), ("main.js", "sketchcraft.command('go', () => {});")]);
    assert_eq!(run(&mut e, json!({"cmd":"install_plugin","data": b64(&z)}))["ok"], true);
    // the status page: small, plain text
    let url = "https://overpass-api.de/api/status";
    let r = run(&mut e, json!({"cmd":"plugin_fetch","plugin":"net-check","url": url}));
    assert_eq!(r["ok"], true, "{r}");
    assert!(r["text"].as_str().unwrap_or("").contains("Rate limit") || r["bytes"].as_u64().unwrap_or(0) > 0, "{r}");
    assert_eq!(r["cached"], false);
    let again = run(&mut e, json!({"cmd":"plugin_fetch","plugin":"net-check","url": url}));
    assert_eq!(again["cached"], true, "{again}");
}

#[test]
fn addresses_with_brackets_or_braces_are_refused() {
    // curl would read these as lists of addresses and fetch each one
    for u in ["https://a.example/[1-9]", "https://a.example/{a,b}", "https://a.example/x?y=[1-3]", "https://a.example/a\\b", "https://a.example/x]"] {
        assert!(host_of(u).is_err(), "{u}");
    }
    assert_eq!(host_of("https://a.example/x%5B1-9%5D").unwrap(), "a.example");
}
