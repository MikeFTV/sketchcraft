//! #34: after an edit the viewport can be sent what changed (a delta) instead of the whole scene. The two must meet at
//! the same picture: this applies each delta the way the page does (the ops on the lists) and compares the result with
//! the scene a fresh engine makes of the same model, triangle by triangle and segment by segment.

use serde_json::{json, Value};
use sketchcraft::live::Live;
use std::collections::BTreeMap;

fn column(buf: &[u8], base: usize, a: &Value) -> Vec<f64> {
    let (at, n) = (base + a["offset"].as_u64().unwrap() as usize, a["length"].as_u64().unwrap() as usize);
    let size = match a["type"].as_str().unwrap() {
        "f64" => 8,
        "f32" | "u32" | "i32" => 4,
        "u16" => 2,
        _ => 1,
    };
    (0..n)
        .map(|i| {
            let c = &buf[at + i * size..at + (i + 1) * size];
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
    scene: Value,
    cols: BTreeMap<String, Vec<f64>>,
}

fn read(buf: &[u8]) -> Read {
    assert_eq!(&buf[..4], b"SCN1");
    let hlen = u32::from_le_bytes(buf[4..8].try_into().unwrap()) as usize;
    let head: Value = serde_json::from_slice(&buf[8..8 + hlen]).unwrap();
    let base = (8 + hlen).div_ceil(8) * 8;
    let cols = head["arrays"].as_array().unwrap().iter().map(|a| (a["name"].as_str().unwrap().to_string(), column(buf, base, a))).collect();
    Read { scene: head["scene"].clone(), cols }
}

/// the page's `spliceList`, plainly: one op at a time
fn splice(list: &mut Vec<f64>, stride: usize, ops: &[Value], add: &[f64]) {
    let mut k = 0;
    for op in ops {
        let (at, rem, ins) = (op[0].as_u64().unwrap() as usize, op[1].as_u64().unwrap() as usize, op[2].as_u64().unwrap() as usize);
        assert!(at + rem <= list.len() / stride, "op {op} fits");
        list.splice(at * stride..(at + rem) * stride, add[k * stride..(k + ins) * stride].iter().copied());
        k += ins;
    }
    assert_eq!(k * stride, add.len(), "every inserted entry is used");
}

#[derive(Clone)]
struct Held {
    seq: u64,
    lists: BTreeMap<String, Vec<f64>>,
    faces: Vec<u64>,
}

const TRI: [(&str, usize); 6] = [("positions", 9), ("colors", 3), ("backColors", 3), ("pbr", 2), ("triFace", 1), ("triTex", 1)];

fn whole(r: &Read) -> Held {
    let mut lists = BTreeMap::new();
    for n in ["positions", "colors", "backColors", "pbr", "triFace", "triTex", "edges", "edgeIds", "softEdges"] {
        lists.insert(n.to_string(), r.cols[n].clone());
    }
    Held { seq: r.scene["srev"].as_u64().unwrap(), lists, faces: r.cols["faces:id"].iter().map(|x| *x as u64).collect() }
}

fn follow(h: &mut Held, r: &Read) {
    let d = &r.scene["delta"];
    assert_eq!(d["base"].as_u64().unwrap(), h.seq, "the delta follows the scene held");
    for (n, stride) in TRI {
        splice(h.lists.get_mut(n).unwrap(), stride, d["tris"].as_array().unwrap(), &r.cols[n]);
    }
    splice(h.lists.get_mut("edges").unwrap(), 6, d["edges"].as_array().unwrap(), &r.cols["edges"]);
    splice(h.lists.get_mut("edgeIds").unwrap(), 1, d["edges"].as_array().unwrap(), &r.cols["edgeIds"]);
    splice(h.lists.get_mut("softEdges").unwrap(), 6, d["soft"].as_array().unwrap(), &r.cols["softEdges"]);
    let gone: Vec<u64> = d["removeFaces"].as_array().unwrap().iter().map(|x| x.as_u64().unwrap()).collect();
    h.faces.retain(|f| !gone.contains(f));
    h.faces.extend(r.cols["faces:id"].iter().map(|x| *x as u64));
    h.faces.sort();
    h.seq = r.scene["srev"].as_u64().unwrap();
}

/// the triangles as sorted rows: owner, then the 9 numbers (and the colours), so the order of chunks doesn't matter
fn triangles(h: &Held) -> Vec<Vec<i64>> {
    let l = &h.lists;
    let mut rows: Vec<Vec<i64>> = (0..l["triFace"].len())
        .map(|t| {
            let mut row = vec![l["triFace"][t] as i64];
            row.extend(l["positions"][t * 9..t * 9 + 9].iter().map(|x| (x * 1e4).round() as i64));
            row.extend(l["colors"][t * 3..t * 3 + 3].iter().map(|x| (x * 1e3).round() as i64));
            row.extend(l["backColors"][t * 3..t * 3 + 3].iter().map(|x| (x * 1e3).round() as i64));
            row.extend(l["pbr"][t * 2..t * 2 + 2].iter().map(|x| (x * 1e2).round() as i64));
            row.push(l["triTex"][t] as i64);
            row
        })
        .collect();
    rows.sort();
    rows
}

fn segments(h: &Held, list: &str, ids: Option<&str>) -> Vec<Vec<i64>> {
    let l = &h.lists;
    let mut rows: Vec<Vec<i64>> = (0..l[list].len() / 6)
        .map(|s| {
            let mut row: Vec<i64> = ids.map(|i| vec![l[i][s] as i64]).unwrap_or_default();
            row.extend(l[list][s * 6..s * 6 + 6].iter().map(|x| (x * 1e4).round() as i64));
            row
        })
        .collect();
    rows.sort();
    rows
}

/// A fresh engine on a copy of the model: the whole scene it makes.
fn fresh(live: &Live) -> Held {
    let mut e = sketchcraft::Engine::new();
    e.model = live.engine.model.clone();
    whole(&read(&Live::memory(e).scene_binary()))
}

fn same(h: &Held, live: &Live, what: &str) {
    let f = fresh(live);
    assert_eq!(triangles(h), triangles(&f), "{what}: triangles");
    assert_eq!(segments(h, "edges", Some("edgeIds")), segments(&f, "edges", Some("edgeIds")), "{what}: edges");
    assert_eq!(segments(h, "softEdges", None), segments(&f, "softEdges", None), "{what}: soft edges");
    assert_eq!(h.faces, f.faces, "{what}: faces");
}

fn run(live: &mut Live, cmd: Value) -> Value {
    let r = live.exec(&cmd);
    assert_eq!(r["ok"], true, "{cmd} -> {r}");
    r
}

/// the step the held scene takes to the live one: Some(delta) or None for a whole scene
fn step(h: &mut Held, live: &Live) -> bool {
    let r = read(&live.scene_binary_since(Some(h.seq)));
    if r.scene.get("delta").is_some() {
        follow(h, &r);
        true
    } else {
        *h = whole(&r);
        false
    }
}

fn model() -> Live {
    let mut e = sketchcraft::Engine::new();
    e.model = sketchcraft::bigfix::by_name("nested-small", 1).unwrap();
    let mut live = Live::memory(e);
    // a few loose faces of the model's own, in two blocks of ids
    run(&mut live, json!({"cmd": "rect", "from": [-5, -5, 0], "to": [-3, -2, 0]}));
    run(&mut live, json!({"cmd": "rect", "from": [-9, -5, 0], "to": [-7, -2, 0]}));
    live
}

#[test]
fn a_delta_ends_at_the_same_scene_as_the_whole() {
    let mut live = model();
    let mut h = whole(&read(&live.scene_binary_since(None)));
    same(&h, &live, "the whole scene");
    let some_instance = *live.engine.model.instances.keys().nth(3).unwrap();

    // a placement moved: the same size, in place
    run(&mut live, json!({"cmd": "move", "ids": [some_instance], "by": [1.0, 2.0, 0.5]}));
    let (tris, edges) = (h.lists["triFace"].len(), h.lists["edges"].len());
    assert!(step(&mut h, &live), "a move is sent as a delta");
    assert_eq!((h.lists["triFace"].len(), h.lists["edges"].len()), (tris, edges));
    same(&h, &live, "after a move");

    // a new shape of the model's own: more triangles, at the end
    run(&mut live, json!({"cmd": "rect", "from": [20, 20, 0], "to": [22, 23, 0]}));
    assert!(step(&mut h, &live), "a new face is sent as a delta");
    assert!(h.lists["triFace"].len() > tris);
    same(&h, &live, "after a rect");

    // a vertex of an old face moved: its faces and edges come again
    let vertex = *live.engine.model.vertices.keys().next().unwrap();
    let _ = vertex;
    let face = *live.engine.model.faces.keys().next().unwrap();
    run(&mut live, json!({"cmd": "move", "ids": [face], "by": [0.0, 0.0, 1.0]}));
    assert!(step(&mut h, &live), "moving a face is sent as a delta");
    same(&h, &live, "after moving a face");

    // delete a placement: fewer triangles, the rest closes up
    let gone = *live.engine.model.instances.keys().nth(5).unwrap();
    run(&mut live, json!({"cmd": "delete", "ids": [gone]}));
    assert!(step(&mut h, &live), "a delete is sent as a delta");
    same(&h, &live, "after a delete");

    // undo, twice
    run(&mut live, json!({"cmd": "undo"}));
    assert!(step(&mut h, &live), "an undo is sent as a delta");
    same(&h, &live, "after undo");
    run(&mut live, json!({"cmd": "undo"}));
    assert!(step(&mut h, &live));
    same(&h, &live, "after a second undo");
    run(&mut live, json!({"cmd": "redo"}));
    assert!(step(&mut h, &live));
    same(&h, &live, "after redo");
}

#[test]
fn a_delta_is_small() {
    let mut live = model();
    let whole_bytes = live.scene_binary_since(None);
    let seq = read(&whole_bytes).scene["srev"].as_u64().unwrap();
    let inst = *live.engine.model.instances.keys().next().unwrap();
    run(&mut live, json!({"cmd": "move", "ids": [inst], "by": [1.0, 0.0, 0.0]}));
    let d = live.scene_binary_since(Some(seq));
    assert!(read(&d).scene.get("delta").is_some());
    assert!(d.len() * 4 < whole_bytes.len(), "{} bytes against {}", d.len(), whole_bytes.len());
}

#[test]
fn what_a_delta_cannot_carry_is_sent_whole() {
    let mut live = model();
    let mut h = whole(&read(&live.scene_binary_since(None)));
    // a stale number, or none, is the whole scene
    assert!(read(&live.scene_binary_since(Some(h.seq + 7))).scene.get("delta").is_none());
    let mut h2 = whole(&read(&live.scene_binary_since(None)));
    // hiding something has ghost lines: whole
    let inst = *live.engine.model.instances.keys().next().unwrap();
    run(&mut live, json!({"cmd": "hide", "ids": [inst]}));
    assert!(!step(&mut h2, &live), "a hidden thing is sent whole");
    same(&h2, &live, "after hide");
    // and the next one is a delta again once the scene is held and nothing is hidden
    run(&mut live, json!({"cmd": "unhide", "ids": [inst]}));
    assert!(!step(&mut h2, &live), "the scene that had hidden things in it could not be followed");
    run(&mut live, json!({"cmd": "move", "ids": [inst], "by": [0.0, 1.0, 0.0]}));
    assert!(step(&mut h2, &live), "a scene that can be followed is followed");
    same(&h2, &live, "after the move");
    // a tag changes the colours of everything it touches: whole
    run(&mut live, json!({"cmd": "tag", "ids": [inst], "tag": "Furniture"}));
    assert!(!step(&mut h2, &live), "a tag is sent whole");
    same(&h2, &live, "after a tag");
    let _ = &mut h;
}
