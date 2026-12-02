//! Face-aligned, editable model dimensions (#445): the plane, gap and overshoot a dimension stores, the
//! `dimension_edit` command (one undo step each), and old files that have none of it.
use serde_json::{json, Value};
use sketchcraft::Engine;

fn ok(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn dim(e: &Engine, id: u64) -> Value {
    let v = serde_json::to_value(&e.model).unwrap();
    v["annotations"].as_array().unwrap().iter().find(|a| a["id"] == id).unwrap().clone()
}

fn vec3(v: &Value) -> [f64; 3] {
    [v[0].as_f64().unwrap(), v[1].as_f64().unwrap(), v[2].as_f64().unwrap()]
}

fn close(a: [f64; 3], b: [f64; 3]) -> bool {
    (0..3).all(|i| (a[i] - b[i]).abs() < 1e-9)
}

fn scratch(name: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("sc-dimplane-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[test]
fn a_dimension_on_a_vertical_face_lies_in_that_face() {
    let mut e = Engine::new();
    // a wall in the XZ plane (normal -Y / +Y); the dimension runs along X, pulled 0.5 out "across" it
    let r = ok(&mut e, json!({"cmd": "dimension", "from": [0, 0, 0], "to": [2, 0, 0], "offset": [0, 0, 0.5], "plane": [0, 1, 0]}));
    let id = r["dimension"].as_u64().unwrap();
    let d = dim(&e, id);
    assert!(close(vec3(&d["plane"]), [0.0, 1.0, 0.0]));
    // the offset is turned into the plane (Z, not Y) and keeps its length
    assert!(close(vec3(&d["offset"]), [0.0, 0.0, 0.5]), "{d}");
    // a request that points out of the plane is turned into it
    let r = ok(&mut e, json!({"cmd": "dimension", "from": [0, 0, 0], "to": [2, 0, 0], "offset": [0, 0.3, 0.4], "plane": [0, 1, 0]}));
    let d = dim(&e, r["dimension"].as_u64().unwrap());
    assert!(close(vec3(&d["offset"]), [0.0, 0.0, 0.5]), "{d}");
}

#[test]
fn without_a_plane_nothing_changes() {
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "dimension", "from": [0, 0, 0], "to": [2, 0, 0], "offset": [0, -1, 0]}));
    let d = dim(&e, r["dimension"].as_u64().unwrap());
    assert!(d.get("plane").is_none() && d.get("gap").is_none() && d.get("over").is_none(), "{d}");
    assert!(close(vec3(&d["offset"]), [0.0, -1.0, 0.0]));
}

#[test]
fn editing_the_offset_the_plane_and_the_extension_lines_is_one_undo_each() {
    let mut e = Engine::new();
    let id = ok(&mut e, json!({"cmd": "dimension", "from": [0, 0, 0], "to": [2, 0, 0], "offset": [0, -1, 0]}))["dimension"].as_u64().unwrap();
    let before = dim(&e, id);

    // offset: farther out, same side
    ok(&mut e, json!({"cmd": "dimension_edit", "id": id, "offset": 2.5}));
    assert!(close(vec3(&dim(&e, id)["offset"]), [0.0, -2.5, 0.0]));
    // a negative offset flips to the other side
    ok(&mut e, json!({"cmd": "dimension_edit", "id": id, "offset": -1.0}));
    assert!(close(vec3(&dim(&e, id)["offset"]), [0.0, 1.0, 0.0]));
    // the plane: aligned to Z (normal Z, so the dimension lies flat) keeps the distance
    ok(&mut e, json!({"cmd": "dimension_edit", "id": id, "plane": "z"}));
    let d = dim(&e, id);
    assert!(close(vec3(&d["plane"]), [0.0, 0.0, 1.0]));
    assert!(close(vec3(&d["offset"]), [0.0, 1.0, 0.0]), "{d}");
    // a face's own normal
    ok(&mut e, json!({"cmd": "dimension_edit", "id": id, "normal": [0, 1, 0]}));
    let d = dim(&e, id);
    assert!(close(vec3(&d["plane"]), [0.0, 1.0, 0.0]));
    assert!(vec3(&d["offset"])[1].abs() < 1e-9, "the offset is in the plane now: {d}");
    // extension lines
    ok(&mut e, json!({"cmd": "dimension_edit", "id": id, "gap": 0.05, "over": 0.2}));
    let d = dim(&e, id);
    assert_eq!((d["gap"].as_f64(), d["over"].as_f64()), (Some(0.05), Some(0.2)));
    ok(&mut e, json!({"cmd": "dimension_edit", "id": id, "reset_ext": true}));
    let d = dim(&e, id);
    assert!(d.get("gap").is_none() && d.get("over").is_none());
    // back to no plane
    ok(&mut e, json!({"cmd": "dimension_edit", "id": id, "plane": "auto"}));
    assert!(dim(&e, id).get("plane").is_none());

    // seven edits, seven undos, and the dimension is as it was
    for _ in 0..7 {
        ok(&mut e, json!({"cmd": "undo"}));
    }
    assert_eq!(dim(&e, id), before);
    // and redo re-applies one
    ok(&mut e, json!({"cmd": "redo"}));
    assert!(close(vec3(&dim(&e, id)["offset"]), [0.0, -2.5, 0.0]));
}

#[test]
fn a_bad_edit_is_refused_and_leaves_the_dimension() {
    let mut e = Engine::new();
    let id = ok(&mut e, json!({"cmd": "dimension", "from": [0, 0, 0], "to": [2, 0, 0], "offset": [0, -1, 0]}))["dimension"].as_u64().unwrap();
    let before = dim(&e, id);
    for bad in [
        json!({"cmd": "dimension_edit", "id": id, "plane": "w"}),
        json!({"cmd": "dimension_edit", "id": id, "normal": [0, 0, 0]}),
        json!({"cmd": "dimension_edit", "id": id, "gap": -1.0}),
        json!({"cmd": "dimension_edit", "id": id, "over": 1e9}),
        json!({"cmd": "dimension_edit", "id": id, "offset": 1e12}),
        json!({"cmd": "dimension_edit", "id": 99999, "offset": 1.0}),
    ] {
        let r = e.exec_json(&bad.to_string());
        assert_eq!(r["ok"], false, "{bad} -> {r}");
    }
    assert_eq!(dim(&e, id), before);
}

#[test]
fn a_plane_is_saved_and_needs_the_feature() {
    let dir = scratch("save");
    let mut e = Engine::new();
    let id = ok(&mut e, json!({"cmd": "dimension", "from": [0, 0, 0], "to": [2, 0, 0], "offset": [0, 0, 0.5], "plane": [0, 1, 0], "gap": 0.02}))["dimension"].as_u64().unwrap();
    let f = dir.join("a.sketchcraft");
    ok(&mut e, json!({"cmd": "save", "path": f}));
    let saved: Value = serde_json::from_slice(&std::fs::read(&f).unwrap()).unwrap();
    assert_eq!(saved["format"], 2);
    assert!(saved["needs"].as_array().unwrap().iter().any(|n| n == "dim_plane"), "{saved}");
    let mut back = Engine::new();
    ok(&mut back, json!({"cmd": "open", "path": f}));
    assert!(back.read_only.is_none(), "this build reads it for editing");
    assert_eq!(dim(&back, id), dim(&e, id));
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn an_old_file_opens_and_saves_as_it_was() {
    let dir = scratch("old");
    // a file from before this: a model with a dimension that has only the old fields
    let mut base = Engine::new();
    ok(&mut base, json!({"cmd": "rect", "from": [0, 0, 0], "to": [1, 1, 0]}));
    let f = dir.join("old.sketchcraft");
    ok(&mut base, json!({"cmd": "save", "path": f}));
    let mut v: Value = serde_json::from_slice(&std::fs::read(&f).unwrap()).unwrap();
    v["annotations"] = json!([{"kind": "dimension", "id": 3, "a": [0.0, 0.0, 0.0], "b": [1.5, 0.0, 0.0], "offset": [0.0, 0.25, 0.0]}]);
    v["next_id"] = json!(50);
    std::fs::write(&f, v.to_string()).unwrap();
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "open", "path": f}));
    assert!(e.read_only.is_none());
    // it can be edited like any other
    ok(&mut e, json!({"cmd": "dimension_edit", "id": 3, "offset": 0.5}));
    ok(&mut e, json!({"cmd": "undo"}));
    let out = dir.join("again.sketchcraft");
    ok(&mut e, json!({"cmd": "save", "path": out}));
    let saved: Value = serde_json::from_slice(&std::fs::read(&out).unwrap()).unwrap();
    assert_eq!(saved["format"], 1, "no plane, no format change");
    assert!(saved.get("needs").is_none());
    assert_eq!(saved["annotations"][0], json!({"kind": "dimension", "id": 3, "a": [0.0, 0.0, 0.0], "b": [1.5, 0.0, 0.0], "offset": [0.0, 0.25, 0.0]}));
    std::fs::remove_dir_all(dir).ok();
}
