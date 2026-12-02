// export_glb with `only`: Tools > Paint in TextureCraft sends just the selection (#395).
use serde_json::{json, Value};
use sketchcraft::Engine;

fn run(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn boxed(e: &mut Engine, name: &str, x: f64) -> u64 {
    let g = run(e, json!({"cmd":"begin_group","name":name}))["group"].as_u64().unwrap();
    let f = run(e, json!({"cmd":"rect","from":[x,0,0],"to":[x + 2.0,2,0]}))["face"].clone();
    run(e, json!({"cmd":"pushpull","face":f,"distance":2}));
    run(e, json!({"cmd":"end_group"}));
    g
}

#[test]
fn exports_only_the_named_group() {
    let dir = std::env::temp_dir().join(format!("sc-glb-only-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = |n: &str| dir.join(n).to_string_lossy().to_string();
    let mut e = Engine::new();
    let a = boxed(&mut e, "Crate", 0.0);
    let b = boxed(&mut e, "Barrel", 10.0);
    let all = run(&mut e, json!({"cmd":"export_glb","path":path("all.glb")}))["triangles"].as_u64().unwrap();
    let one = run(&mut e, json!({"cmd":"export_glb","path":path("a.glb"),"only":[a]}))["triangles"].as_u64().unwrap();
    let other = run(&mut e, json!({"cmd":"export_glb","path":path("b.glb"),"only":[b]}))["triangles"].as_u64().unwrap();
    assert_eq!(one, 12, "a box is 12 triangles");
    assert_eq!(one + other, all, "the two groups are the whole model");
    let both = run(&mut e, json!({"cmd":"export_glb","path":path("both.glb"),"only":[a, b]}))["triangles"].as_u64().unwrap();
    assert_eq!(both, all);
    // an empty list is the whole model, as before
    assert_eq!(run(&mut e, json!({"cmd":"export_glb","path":path("e.glb"),"only":[]}))["triangles"].as_u64().unwrap(), all);
    // the file is a real glb that holds only that group's box
    let glb = std::fs::read(path("a.glb")).unwrap();
    assert_eq!(&glb[0..4], b"glTF");
    let jl = u32::from_le_bytes(glb[12..16].try_into().unwrap()) as usize;
    let doc: Value = serde_json::from_slice(&glb[20..20 + jl]).unwrap();
    let max_x = doc["accessors"][0]["max"][0].as_f64().unwrap();
    assert!(max_x <= 2.0 + 1e-6, "the barrel at x = 10 is not in it ({max_x})");
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn something_that_is_not_an_entity_is_refused() {
    let dir = std::env::temp_dir().join(format!("sc-glb-only-bad-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut e = Engine::new();
    boxed(&mut e, "Crate", 0.0);
    let r = e.exec_json(&json!({"cmd":"export_glb","path":dir.join("x.glb").to_string_lossy(),"only":[987654]}).to_string());
    assert_eq!(r["ok"], false);
    assert!(r["error"].as_str().unwrap_or("").contains("987654"), "{r}");
    std::fs::remove_dir_all(dir).ok();
}
