//! Downloads for plugins (#360). A plugin's worker has no network of its own; when it calls `ctx.fetch(url)`, the
//! app asks the engine with `plugin_fetch`, naming the plugin. The engine reads that plugin's own plugin.json (built
//! in, or the installed copy: never what the worker says about itself), and downloads only when:
//! - the URL is https, with no user name or password in it and no port but 443;
//! - its host is one the plugin lists under `"network"` (a name, or `*.name` for the name and everything under it);
//! - the person hasn't turned network off for that plugin (File › Plugins);
//! - the reply is at most `MAX_BYTES`, and comes straight from that host (redirects aren't followed).
//! Replies are cached for a month, so a plugin that ran once works offline.
//!
//! `plugin_fetch` and `plugin_network` are the person's commands only (core/src/policy.rs): a plugin's own
//! `ctx.run` and an agent can't call them.

use anyhow::{bail, Result};
use serde_json::{json, Value};

/// The most one download may be (a city block of OpenStreetMap is a few MB).
pub const MAX_BYTES: usize = 32 << 20;
/// The most hosts a plugin may list.
pub const MAX_HOSTS: usize = 10;
/// How long a cached reply is used.
const CACHE_DAYS: u64 = 30;

/// A host as a plugin may list it: lowercase letters, digits, dots and dashes, at least one dot, optionally
/// `*.` in front. Anything else (a URL, a port, an IP range, a lone `*`) is dropped.
fn clean_host(h: &str) -> Option<String> {
    let h = h.trim().to_ascii_lowercase();
    let (wild, name) = match h.strip_prefix("*.") {
        Some(rest) => (true, rest.to_string()),
        None => (false, h.clone()),
    };
    let ok = !name.is_empty()
        && name.len() <= 253
        && name.contains('.')
        && name.split('.').all(|l| !l.is_empty() && l.len() <= 63 && !l.starts_with('-') && !l.ends_with('-') && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'))
        // a top-level label of letters: not an IP address
        && name.rsplit('.').next().is_some_and(|tld| tld.chars().all(|c| c.is_ascii_alphabetic()));
    ok.then(|| if wild { format!("*.{name}") } else { name })
}

/// The hosts a plugin.json lists under "network" (cleaned, at most `MAX_HOSTS`).
pub fn hosts_of(manifest: &Value) -> Vec<String> {
    let mut out: Vec<String> = manifest.get("network").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).filter_map(clean_host).collect()).unwrap_or_default();
    out.sort();
    out.dedup();
    out.truncate(MAX_HOSTS);
    out
}

/// The host of an https URL, lowercased. Refuses anything else: another scheme, a user name or password, a port
/// other than 443, spaces or control characters, a URL over 8 KB.
pub fn host_of(url: &str) -> Result<String> {
    if url.len() > 8192 {
        bail!("that address is over 8 KB");
    }
    if url.chars().any(|c| c.is_whitespace() || c.is_control() || !c.is_ascii()) {
        bail!("that address has spaces or characters that need encoding");
    }
    let Some(rest) = url.get(..8).filter(|s| s.eq_ignore_ascii_case("https://")).map(|_| &url[8..]) else {
        bail!("plugins may only download over https");
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') {
        bail!("an address with a user name or password in it isn't allowed");
    }
    let host = match authority.rsplit_once(':') {
        Some((h, "443")) => h,
        Some(_) => bail!("plugins may only download from the usual https port"),
        None => authority,
    };
    clean_host(host).filter(|h| !h.starts_with("*.")).ok_or_else(|| anyhow::anyhow!("that address has no proper host name"))
}

/// Is `host` one of `list` (exactly, or under a `*.` entry)?
pub fn host_allowed(host: &str, list: &[String]) -> bool {
    list.iter().any(|l| match l.strip_prefix("*.") {
        Some(base) => host == base || host.ends_with(&format!(".{base}")),
        None => host == l,
    })
}

/// Why `plugin` may not download `url`, or the host if it may.
pub fn check(plugin: &str, url: &str) -> Result<String> {
    let manifest = crate::plugins::manifest_of(plugin).ok_or_else(|| anyhow::anyhow!("there's no plugin {plugin:?}"))?;
    let hosts = hosts_of(&manifest);
    if hosts.is_empty() {
        bail!("this plugin doesn't say it downloads anything (no \"network\" in its plugin.json)");
    }
    if !crate::plugins::network_on(plugin) {
        bail!("network is turned off for this plugin (File › Plugins)");
    }
    let host = host_of(url)?;
    if !host_allowed(&host, &hosts) {
        bail!("this plugin may only download from {}, not {host}", hosts.join(", "));
    }
    Ok(host)
}

/// Download `url` for `plugin` (see the module notes). The reply: `text` when it is UTF-8, else `base64`; its
/// `bytes`; whether it came from the cache.
pub fn fetch(plugin: &str, url: &str) -> Result<Value> {
    check(plugin, url)?;
    let dir = crate::safety::cache_dir("plugin-net");
    let file = dir.join(crate::safety::sha256_hex(url.as_bytes()));
    let fresh = |f: &std::path::Path| std::fs::metadata(f).ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|age| age.as_secs() < CACHE_DAYS * 86_400);
    let (body, cached) = match std::fs::read(&file) {
        Ok(b) if fresh(&file) && b.len() <= MAX_BYTES => (b, true),
        _ => (download(plugin, url)?, false),
    };
    if !cached {
        std::fs::create_dir_all(&dir).ok();
        std::fs::write(&file, &body).ok();
    }
    let n = body.len();
    Ok(match String::from_utf8(body) {
        Ok(text) => json!({"text": text, "bytes": n, "cached": cached}),
        Err(e) => {
            use base64::Engine as _;
            json!({"base64": base64::engine::general_purpose::STANDARD.encode(e.into_bytes()), "bytes": n, "cached": cached})
        }
    })
}

#[cfg(target_family = "wasm")]
fn download(_plugin: &str, _url: &str) -> Result<Vec<u8>> {
    bail!("plugins can download in the desktop app, not in the browser")
}

#[cfg(not(target_family = "wasm"))]
fn download(plugin: &str, url: &str) -> Result<Vec<u8>> {
    let mut c = std::process::Command::new("curl");
    // -q first: no ~/.curlrc. https only, redirects not followed (a redirect could leave the listed host), a size and
    // time cap, and the URL after "--" so it can never be read as an option.
    let agent = format!("SketchCraft plugin ({})", plugin.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(40).collect::<String>());
    // a busy map server can take a minute to answer a city block: two minutes, then give up
    c.args(["-q", "-sS", "--fail", "--proto", "=https", "--max-redirs", "0", "--max-time", "120", "--max-filesize"]);
    c.arg(MAX_BYTES.to_string());
    c.args(["-A", &agent, "--", url]);
    let out = crate::helper::run(c, std::time::Duration::from_secs(130)).map_err(|e| anyhow::anyhow!("downloading needs curl ({})", crate::helper::why(&e)))?;
    if !out.status.success() {
        let why = String::from_utf8_lossy(&out.stderr);
        bail!("couldn't download that: {}", why.trim().chars().take(300).collect::<String>());
    }
    if out.stdout.len() > MAX_BYTES {
        bail!("that download is over {} MB", MAX_BYTES >> 20);
    }
    Ok(out.stdout)
}
