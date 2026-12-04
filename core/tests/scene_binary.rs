//! #332: the viewport gets the scene as bytes (big arrays as binary numbers, faces and edges as columns) instead of one
//! big JSON text. The two roads must carry the same scene: this reads the bytes the way the page does and compares
//! them with the JSON scene, name by name.

use serde_json::{json, Value};
use sketchcraft::live::Live;
use sketchcraft::Engine;

fn ok(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

/// One array from the bytes, as numbers.
fn column(buf: &[u8], base: usize, a: &Value) -> Vec<f64> {
    let (at, n) = (base + a["offset"].as_u64().unwrap() as usize, a["length"].as_u64().unwrap() as usize);
    assert_eq!(at % 8, 0, "{a}: arrays start on a multiple of 8 bytes");
    let size = match a["type"].as_str().unwrap() {
        "f64" => 8,
        "f32" | "u32" | "i32" => 4,
        "u16" => 2,
        "u8" => 1,
        t => panic!("type {t}"),
    };
    let b = &buf[at..at + n * size];
    (0..n)
        .map(|i| {
            let c = &b[i * size..(i + 1) * size];
            match a["type"].as_str().unwrap() {
                "f64" => f64::from_le_bytes(c.try_into().unwrap()),
                "f32" => f32::from_le_bytes(c.try_into().unwrap()) as f64,
                "u32" => u32::from_le_bytes(c.try_into().unwrap()) as f64,
                "i32" => i32::from_le_bytes(c.try_into().unwrap()) as f64,
                "u16" => u16::from_le_bytes(c.try_into().unwrap()) as f64,
                _ => c[0] as f64,
            }
        })
        .collect()
}

struct Read {
    head: Value,
    cols: std::collections::BTreeMap<String, Vec<f64>>,
}

fn read(buf: &[u8]) -> Read {
    assert_eq!(&buf[..4], b"SCN1");
    let hlen = u32::from_le_bytes(buf[4..8].try_into().unwrap()) as usize;
    let head: Value = serde_json::from_slice(&buf[8..8 + hlen]).unwrap();
    let base = (8 + hlen).div_ceil(8) * 8;
    let cols = head["arrays"].as_array().unwrap().iter().map(|a| (a["name"].as_str().unwrap().to_string(), column(buf, base, a))).collect();
    Read { head, cols }
}

fn nums(v: &Value) -> Vec<f64> {
    v.as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect()
}

/// JSON values were rounded in f64 and the bytes hold the same rounded numbers as f32.
fn same(json: &[f64], bin: &[f64], what: &str) {
    assert_eq!(json.len(), bin.len(), "{what}: length");
    for (i, (a, b)) in json.iter().zip(bin).enumerate() {
        assert!((*a as f32 - *b as f32).abs() <= f32::EPSILON * a.abs().max(1.0) as f32, "{what}[{i}]: {a} vs {b}");
    }
}

fn model() -> Live {
    let mut e = Engine::new();
    // loose faces, a group with a painted face and a pen of its own on one edge, and a component placed twice
    let f = ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [2, 3, 0]}))["face"].as_u64().unwrap();
    ok(&mut e, json!({"cmd": "paint", "ids": [f], "color": [0.8, 0.1, 0.2]}));
    ok(&mut e, json!({"cmd": "edge_style", "ids": [f], "weight_mm": 0.7, "line": "dashed"}));
    ok(&mut e, json!({"cmd": "begin_group", "name": "Box"}));
    ok(&mut e, json!({"cmd": "polygon", "points": [[5, 0, 0], [7, 0, 0], [7, 2, 1], [5, 2, 1], [5, 1, 0.5]]}));
    ok(&mut e, json!({"cmd": "end_group"}));
    Live::memory(e)
}

#[test]
fn the_bytes_hold_the_same_scene_as_the_json() {
    let live = model();
    let json = live.scene();
    let r = read(&live.scene_binary());
    // every big array, by name
    for (name, v) in &r.cols {
        if name.contains(':') {
            continue;
        }
        same(&nums(&json[name.as_str()]), v, name);
    }
    for name in ["positions", "colors", "backColors", "pbr", "triFace", "triTex", "edges", "edgeIds", "softEdges", "ghostEdges", "editPositions", "editTriFace", "uvs", "vcolors", "seams", "triUv", "edgeStyle"] {
        assert!(r.cols.contains_key(name), "{name} is in the bytes");
    }
    assert!(!r.cols["positions"].is_empty(), "the model has triangles");
    // the small rest is the JSON scene less those arrays
    let mut rest = json.clone();
    let mut gone: Vec<&str> = r.cols.keys().filter(|k| !k.contains(':')).map(|k| k.as_str()).collect();
    gone.extend(["faces", "edgeList"]);
    for k in gone {
        rest.as_object_mut().unwrap().remove(k);
    }
    // (the bytes number the scene, for the viewport to ask for what changed since: #34)
    let mut sent = r.head["scene"].clone();
    assert!(sent.as_object_mut().unwrap().remove("srev").is_some());
    assert_eq!(sent, rest);
}

#[test]
fn faces_and_edges_come_back_as_the_same_lists() {
    let live = model();
    let json = live.scene();
    let r = read(&live.scene_binary());
    let c = |k: &str| &r.cols[k];
    let none = |v: f64| if v < 0.0 { Value::Null } else { json!(v as u64) };
    let faces = json["faces"].as_array().unwrap();
    assert!(faces.len() >= 2);
    assert_eq!(c("faces:id").len(), faces.len());
    assert_eq!(c("faces:start").len(), faces.len() + 1);
    for (i, f) in faces.iter().enumerate() {
        assert_eq!(f["id"], json!(c("faces:id")[i] as u64));
        assert_eq!(f["normal"], json!([c("faces:normal")[i * 3], c("faces:normal")[i * 3 + 1], c("faces:normal")[i * 3 + 2]]));
        let (s, e) = (c("faces:start")[i] as usize, c("faces:start")[i + 1] as usize);
        let outer: Vec<Value> = (s..e).map(|k| json!([c("faces:outer")[k * 3], c("faces:outer")[k * 3 + 1], c("faces:outer")[k * 3 + 2]])).collect();
        assert_eq!(f["outer"], json!(outer));
        assert_eq!(f["group"], none(c("faces:group")[i]));
        assert_eq!(f["area"], json!(c("faces:area")[i]));
        assert_eq!(f["hidden"], json!(c("faces:hidden")[i] == 1.0));
        let m = c("faces:material")[i];
        assert_eq!(f["material"], if m < 0.0 { Value::Null } else { r.head["materials"][m as usize].clone() });
    }
    let edges = json["edgeList"].as_array().unwrap();
    assert!(edges.len() >= 8);
    assert_eq!(c("edges:id").len(), edges.len());
    let mut with_pen = 0;
    for (i, e) in edges.iter().enumerate() {
        assert_eq!(e["id"], json!(c("edges:id")[i] as u64));
        assert_eq!(e["a"], json!(c("edges:ab")[i * 6..i * 6 + 3]));
        assert_eq!(e["b"], json!(c("edges:ab")[i * 6 + 3..i * 6 + 6]));
        assert_eq!(e["va"], json!(c("edges:v")[i * 2] as u64));
        assert_eq!(e["vb"], json!(c("edges:v")[i * 2 + 1] as u64));
        assert_eq!(e["group"], none(c("edges:group")[i]));
        assert_eq!(e["curve"], none(c("edges:curve")[i]));
        assert_eq!(e["soft"], json!(c("edges:flags")[i] as u8 & 1 == 1));
        assert_eq!(e["seam"], json!(c("edges:flags")[i] as u8 & 2 == 2));
        let own = r.head["drafts"].as_array().unwrap().iter().find(|d| d[0] == json!(i));
        assert_eq!(e["draft"], own.map_or(Value::Null, |d| d[1].clone()), "edge {i}");
        with_pen += own.is_some() as usize;
    }
    assert_eq!(with_pen, 4, "the four edges of the restyled face have a pen of their own");
}

#[test]
fn an_empty_model_and_a_failed_build_still_give_readable_bytes() {
    let live = Live::memory(Engine::new());
    let r = read(&live.scene_binary());
    assert_eq!(r.cols["positions"].len(), 0);
    assert_eq!(r.cols["faces:id"].len(), 0);
    assert_eq!(r.cols["faces:start"], vec![0.0]);
    // the page's fallback when nothing could be built: a header and no arrays
    let bytes = sketchcraft::scene::Bulk::default().encode(json!({"ok": false}));
    let r = read(&bytes);
    assert_eq!(r.head["scene"], json!({"ok": false}));
}
