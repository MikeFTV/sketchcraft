//! The Copy along a path download: it installs from a zip of its folder in core/plugins, needs the commands that come
//! with 0.3.16, and is not one of the two plugins that come with the app.
use serde_json::{json, Value};
use sketchcraft::Engine;
use std::io::Write;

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

#[test]
fn copy_along_a_path_installs_from_its_folder_and_needs_the_new_commands() {
    let home = std::env::temp_dir().join(format!("sc-plugin-pathcopy-{}", std::process::id()));
    std::fs::remove_dir_all(&home).ok();
    std::fs::create_dir_all(&home).unwrap();
    std::env::set_var("SKETCHCRAFT_DOC", home.join("live.sketchcraft"));
    // it uses `path_points` and `place` with `center`/`tilt`, which come with 0.3.16: an older app refuses it
    std::env::set_var("SKETCHCRAFT_APP_VERSION", "0.3.15");
    let mut e = Engine::new();
    let r = run(&mut e, json!({"cmd":"install_plugin","data": b64(&zip_of_folder("pathcopy"))}));
    assert_eq!(r["ok"], false);
    assert_eq!(r["error"], "Copy along a path needs SketchCraft 0.3.16 or later (you have 0.3.15)");
    std::env::set_var("SKETCHCRAFT_APP_VERSION", "0.3.16");
    let r = run(&mut e, json!({"cmd":"install_plugin","data": b64(&zip_of_folder("pathcopy"))}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["id"], "copy-along-a-path");
    assert_eq!(r["name"], "Copy along a path");
    let list = run(&mut e, json!({"cmd":"plugins"}));
    assert_eq!(list["problems"], json!([]), "{list}");
    let p = list["plugins"].as_array().unwrap().iter().find(|p| p["id"] == "copy-along-a-path").expect("listed");
    assert_eq!(p["builtin"], false);
    let cmds: Vec<&str> = p["commands"].as_array().unwrap().iter().map(|c| c["id"].as_str().unwrap()).collect();
    assert_eq!(cmds, vec!["copy-along-path", "copy-along-path-sample"]);
    // it is a download: only Cut list and Map region come with the app
    let built: Vec<&str> = list["plugins"].as_array().unwrap().iter().filter(|p| p["builtin"] == true).map(|p| p["id"].as_str().unwrap()).collect();
    assert_eq!(built, vec!["cutlist", "mapregion"]);
    // a plugin may run the commands it needs
    for c in ["path_points", "place", "make_component", "begin_group", "end_group", "info", "delete"] {
        assert!(sketchcraft::policy::permits(&sketchcraft::policy::Caller::Plugin, c), "{c}");
    }
    std::fs::remove_dir_all(&home).ok();
}
