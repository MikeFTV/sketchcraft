//! The plugins that are downloads (Trace a GIF, Shelf unit, Stud wall): the built-in list, installing each from a zip
//! of its folder in core/plugins, a plugin's own sample file, and "requires" (the least SketchCraft version it works with).
use serde_json::{json, Value};
use sketchcraft::Engine;
use std::io::Write;

/// The two tests set process-wide environment variables, so they take turns.
static ENV: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn run(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}

fn b64(bytes: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// A zip of core/plugins/<folder>, the way the website makes it: every file at the top.
fn zip_of_folder(folder: &str) -> Vec<u8> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("plugins").join(folder);
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut buf);
        let opts = zip::write::SimpleFileOptions::default();
        for e in std::fs::read_dir(&dir).unwrap().flatten() {
            z.start_file(e.file_name().to_string_lossy(), opts).unwrap();
            z.write_all(&std::fs::read(e.path()).unwrap()).unwrap();
        }
        z.finish().unwrap();
    }
    buf.into_inner()
}

fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut buf);
        for (n, b) in files {
            z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b).unwrap();
        }
        z.finish().unwrap();
    }
    buf.into_inner()
}

#[test]
fn downloads_install_and_samples_are_guarded() {
    let _turn = ENV.lock().unwrap_or_else(|p| p.into_inner());
    let home = std::env::temp_dir().join(format!("sc-plugin-downloads-{}", std::process::id()));
    std::fs::remove_dir_all(&home).ok();
    std::fs::create_dir_all(&home).unwrap();
    std::env::set_var("SKETCHCRAFT_DOC", home.join("live.sketchcraft"));
    std::env::set_var("SKETCHCRAFT_APP_VERSION", "0.3.15");
    let mut e = Engine::new();

    // only Cut list and Map region come with the app
    let list = run(&mut e, json!({"cmd":"plugins"}));
    let built: Vec<&str> = list["plugins"].as_array().unwrap().iter().filter(|p| p["builtin"] == true).map(|p| p["id"].as_str().unwrap()).collect();
    assert_eq!(built, vec!["cutlist", "mapregion"]);

    // each download installs from a zip of its folder, under the slug of its name
    for (folder, id, name) in [("giftracer", "trace-a-gif", "Trace a GIF"), ("shelves", "shelf-unit", "Shelf unit"), ("framing", "stud-wall", "Stud wall")] {
        let r = run(&mut e, json!({"cmd":"install_plugin","data": b64(&zip_of_folder(folder))}));
        assert_eq!(r["ok"], true, "{folder}: {r}");
        assert_eq!(r["id"], id);
        assert_eq!(r["name"], name);
        let manifest: Value = serde_json::from_slice(&std::fs::read(home.join("Plugins").join(id).join("plugin.json")).unwrap()).unwrap();
        assert_eq!(manifest["version"], "1.1.0");
        assert_eq!(manifest["requires"], "0.3.15");
        assert!(home.join("Plugins").join(id).join("main.js").is_file());
    }
    let list = run(&mut e, json!({"cmd":"plugins"}));
    assert_eq!(list["problems"], json!([]), "{list}");
    for id in ["trace-a-gif", "shelf-unit", "stud-wall"] {
        let p = list["plugins"].as_array().unwrap().iter().find(|p| p["id"] == id).unwrap_or_else(|| panic!("{id} listed"));
        assert_eq!(p["builtin"], false);
        assert_eq!(p["enabled"], true);
    }

    // the sample the GIF tracer ships comes back whole
    let gif = std::fs::read(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("plugins/giftracer/dancing-bird.gif")).unwrap();
    assert_eq!(&gif[..3], b"GIF");
    let r = run(&mut e, json!({"cmd":"plugin_sample","id":"trace-a-gif","name":"dancing-bird.gif"}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["data"], b64(&gif));

    // refused: names that aren't plain, files that aren't there, other plugins' files, built-ins, a link out
    for name in ["../plugin.json", "..", "a/b.gif", "a\\b.gif", ".hidden.gif", "Dancing-Bird.gif", "main", "", "dancing-bird.gif ", "x.gif\0"] {
        let r = run(&mut e, json!({"cmd":"plugin_sample","id":"trace-a-gif","name":name}));
        assert_eq!(r["ok"], false, "{name:?}: {r}");
    }
    assert_eq!(run(&mut e, json!({"cmd":"plugin_sample","id":"trace-a-gif","name":"missing.gif"}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"plugin_sample","id":"shelf-unit","name":"dancing-bird.gif"}))["ok"], false);
    for id in ["../trace-a-gif", "cutlist", "", "TRACE-A-GIF", "trace-a-gif/.."] {
        assert_eq!(run(&mut e, json!({"cmd":"plugin_sample","id":id,"name":"dancing-bird.gif"}))["ok"], false, "{id:?}");
    }
    // a file outside the folder, reached through a link
    #[cfg(unix)]
    {
        std::fs::write(home.join("secret.txt"), "no").unwrap();
        std::os::unix::fs::symlink(home.join("secret.txt"), home.join("Plugins/trace-a-gif/secret.txt")).unwrap();
        let r = run(&mut e, json!({"cmd":"plugin_sample","id":"trace-a-gif","name":"secret.txt"}));
        assert_eq!(r["ok"], false, "{r}");
    }
    // too big
    std::fs::write(home.join("Plugins/trace-a-gif/big.gif"), vec![0u8; (4 << 20) + 1]).unwrap();
    assert_eq!(run(&mut e, json!({"cmd":"plugin_sample","id":"trace-a-gif","name":"big.gif"}))["ok"], false);
    // a plugin may not run it itself
    assert!(!sketchcraft::policy::permits(&sketchcraft::policy::Caller::Plugin, "plugin_sample"));

    std::fs::remove_dir_all(&home).ok();
}

#[test]
fn requires_refuses_a_newer_app_and_a_bad_version() {
    let _turn = ENV.lock().unwrap_or_else(|p| p.into_inner());
    let home = std::env::temp_dir().join(format!("sc-plugin-requires-{}", std::process::id()));
    std::fs::remove_dir_all(&home).ok();
    std::fs::create_dir_all(&home).unwrap();
    std::env::set_var("SKETCHCRAFT_DOC", home.join("live.sketchcraft"));
    std::env::set_var("SKETCHCRAFT_APP_VERSION", "0.3.14");
    let mut e = Engine::new();
    let make = |name: &str, requires: Option<&str>| {
        let mut m = json!({"name": name, "version": "1.0.0", "commands": [{"id":"go","label":"Go"}]});
        if let Some(r) = requires {
            m["requires"] = json!(r);
        }
        zip_of(&[("plugin.json", m.to_string().as_bytes()), ("main.js", b"sketchcraft.command('go', () => {});")])
    };
    let r = run(&mut e, json!({"cmd":"install_plugin","data": b64(&zip_of_folder("giftracer"))}));
    assert_eq!(r["ok"], false);
    assert_eq!(r["error"], "Trace a GIF needs SketchCraft 0.3.15 or later (you have 0.3.14)");
    // a preview is refused too, and nothing was written
    let r = run(&mut e, json!({"cmd":"install_plugin","data": b64(&zip_of_folder("giftracer")),"preview":true}));
    assert_eq!(r["ok"], false);
    assert!(!home.join("Plugins/trace-a-gif").exists());
    for bad in ["", "abc", "1.2.3.4", "1..2", "-1", "0.3.x", "v0.3.15", "0.3.15-beta", " "] {
        let r = run(&mut e, json!({"cmd":"install_plugin","data": b64(&make("Odd", Some(bad)))}));
        assert_eq!(r["ok"], false, "{bad:?}: {r}");
        assert!(r["error"].as_str().unwrap().contains("must be a version"), "{bad:?}: {r}");
    }
    // a number, not a string
    let numeric = zip_of(&[("plugin.json", br#"{"name":"Num","requires":3,"commands":[]}"#), ("main.js", b"")]);
    assert_eq!(run(&mut e, json!({"cmd":"install_plugin","data": b64(&numeric)}))["ok"], false);
    // equal or older is fine, and so is no "requires"
    assert_eq!(run(&mut e, json!({"cmd":"install_plugin","data": b64(&make("Same", Some("0.3.14")))}))["ok"], true);
    assert_eq!(run(&mut e, json!({"cmd":"install_plugin","data": b64(&make("Older", Some("0.2")))}))["ok"], true);
    assert_eq!(run(&mut e, json!({"cmd":"install_plugin","data": b64(&make("Plain", None))}))["ok"], true);

    // one already in the folder (put there by hand, or by an older app) is listed as a problem, not run
    let dir = home.join("Plugins/future");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("plugin.json"), r#"{"name":"Future","requires":"0.4.0","commands":[]}"#).unwrap();
    std::fs::write(dir.join("main.js"), "").unwrap();
    let list = run(&mut e, json!({"cmd":"plugins"}));
    assert!(!list["plugins"].as_array().unwrap().iter().any(|p| p["id"] == "future"));
    let problem = list["problems"].as_array().unwrap().iter().find(|p| p["id"] == "future").unwrap();
    assert_eq!(problem["error"], "Future needs SketchCraft 0.4.0 or later (you have 0.3.14)");
    std::fs::remove_dir_all(&home).ok();
}
