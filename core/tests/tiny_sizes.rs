//! Sizes below 0.01 mm are refused with a plain message instead of drawing a face with no area.
use serde_json::{json, Value};
use sketchcraft::Engine;

fn try_run(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}

fn ok(e: &mut Engine, v: Value) -> Value {
    let r = try_run(e, v.clone());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn refused(r: &Value) {
    assert_eq!(r["ok"], false, "{r}");
    assert!(r.to_string().contains("too small: below 0.01 mm"), "{r}");
}

fn faces(e: &mut Engine) -> u64 {
    ok(e, json!({"cmd": "info"}))["faces"].as_u64().unwrap_or(0)
}

#[test]
fn inset_circle_arc_rect_offset_pushpull_refuse_tiny_sizes() {
    let mut e = Engine::new();
    let sq = ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [1, 1, 0]}));
    let f = sq["face"].clone();
    let before = faces(&mut e);
    refused(&try_run(&mut e, json!({"cmd": "inset", "faces": [f.clone()], "distance": 1e-300, "depth": 0})));
    refused(&try_run(&mut e, json!({"cmd": "offset", "face": f.clone(), "distance": 1e-7})));
    refused(&try_run(&mut e, json!({"cmd": "circle", "center": [5, 5, 0], "radius": 1e-6, "normal": [0, 0, 1]})));
    refused(&try_run(&mut e, json!({"cmd": "arc", "start": [5, 5, 0], "end": [5.000001, 5, 0], "bulge": 0.0000005, "normal": [0, 0, 1]})));
    refused(&try_run(&mut e, json!({"cmd": "rect", "from": [3, 3, 0], "to": [3.000001, 4, 0]})));
    refused(&try_run(&mut e, json!({"cmd": "pushpull", "face": f, "distance": 5e-6})));
    assert_eq!(faces(&mut e), before);
    // 0.01 mm itself is fine
    ok(&mut e, json!({"cmd": "circle", "center": [5, 5, 0], "radius": 1e-5, "normal": [0, 0, 1]}));
}
