//! #296: a model whose components multiply past what can be drawn is refused with the components that make it
//! so and what to do, and the document stays as it was. A texture that can't be used says why.

use serde_json::{json, Value};
use sketchcraft::Engine;

fn exec(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}

fn ok(e: &mut Engine, v: Value) -> Value {
    let r = exec(e, v.clone());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

const IDENTITY: [f64; 16] = [
    1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
];

fn placements(def: u64, from: u64, n: u64) -> Value {
    let mut m = serde_json::Map::new();
    for i in 0..n {
        m.insert((from + i).to_string(), json!({"parent": null, "def": def, "name": "", "transform": IDENTITY, "tag": null, "hidden": false, "attrs": {}}));
    }
    Value::Object(m)
}

/// A saved model: "Leaf" (a rectangle) placed 2,000 times in "Row", and "Row" placed 1,500 times at the top:
/// 3 million leaves, a few hundred KB on disk.
fn multiplying_model(dir: &std::path::Path) -> std::path::PathBuf {
    let mut e = Engine::new();
    let face = ok(
        &mut e,
        json!({"cmd": "rect", "from": [0, 0, 0], "to": [2, 2, 0]}),
    )["face"]
        .clone();
    let leaf = ok(
        &mut e,
        json!({"cmd": "make_component", "ids": [face], "name": "Leaf"}),
    )["component"]
        .as_u64()
        .unwrap();
    let p = dir.join("big.sketchcraft");
    ok(&mut e, json!({"cmd": "save", "path": p.to_str().unwrap()}));
    let mut v: Value = serde_json::from_str(&std::fs::read_to_string(&p).unwrap()).unwrap();
    let row = 90_000u64;
    let mut row_model = v["definitions"][leaf.to_string()]["model"].clone();
    for k in ["points", "edges", "faces"] {
        if row_model.get(k).is_some() {
            row_model[k] = json!({});
        }
    }
    row_model["instances"] = placements(leaf, 100_000, 2_000);
    v["definitions"][row.to_string()] = json!({"name": "Row", "model": row_model});
    v["instances"] = placements(row, 200_000, 1_500);
    if let Some(n) = v.get("next_id").and_then(|n| n.as_u64()) {
        v["next_id"] = json!(n.max(300_000));
    }
    std::fs::write(&p, v.to_string()).unwrap();
    p
}

#[test]
fn a_model_that_multiplies_too_far_names_its_heaviest_components_and_what_to_do() {
    let dir = std::env::temp_dir().join(format!("sc-296-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = multiplying_model(&dir);

    let mut e = Engine::new();
    ok(
        &mut e,
        json!({"cmd": "rect", "from": [0, 0, 0], "to": [1, 1, 0]}),
    );
    let before = e.model.faces.len();
    let r = exec(&mut e, json!({"cmd": "open", "path": p.to_str().unwrap()}));
    assert_eq!(r["ok"], false, "{r}");
    let why = r["error"].as_str().unwrap();
    // the size in words, the components responsible with their copies, and a way forward
    assert!(why.contains("million edges and faces"), "{why}");
    assert!(why.contains("\"Leaf\" (3,000,000 copies"), "{why}");
    assert!(why.contains("\"Row\" (1,500 copies"), "{why}");
    assert!(
        why.find("\"Leaf\"").unwrap() < why.find("\"Row\"").unwrap(),
        "heaviest first: {why}"
    );
    assert!(why.contains("lighter in the program that made it"), "{why}");
    // the document the person had is still there and still works
    assert_eq!(e.model.faces.len(), before);
    ok(
        &mut e,
        json!({"cmd": "rect", "from": [3, 0, 0], "to": [4, 1, 0]}),
    );
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn heaviest_components_counts_copies_through_every_level() {
    let dir = std::env::temp_dir().join(format!("sc-296b-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = multiplying_model(&dir);
    let m: sketchcraft::model::Model =
        serde_json::from_str(&std::fs::read_to_string(&p).unwrap()).unwrap();
    let h = m.heaviest_components(5);
    assert_eq!(h.len(), 2, "{h:?}");
    assert_eq!((h[0].name.as_str(), h[0].copies), ("Leaf", 3_000_000));
    assert_eq!(
        (h[1].name.as_str(), h[1].copies, h[1].total),
        ("Row", 1_500, 3_000_000)
    );
    assert_eq!(
        h[0].total,
        3_000_000
            * (m.definitions
                .values()
                .find(|d| d.name == "Leaf")
                .map(|d| d.model.edges.len() + d.model.faces.len())
                .unwrap())
    );
    assert!(m.heaviest_components(1).len() == 1);
    std::fs::remove_dir_all(&dir).ok();
}

// ---- #296 and #35: generated big models (sketchcraft::bigfix), what drawing them costs, and the draw limit ----

use sketchcraft::bigfix;
use sketchcraft::live::Live;
use sketchcraft::scene::MAX_SCENE_TRIANGLES;

fn len(v: &Value, k: &str) -> usize {
    v[k].as_array().map_or(0, |a| a.len())
}

#[test]
fn the_generated_models_are_the_same_for_the_same_seed_and_differ_for_another() {
    let a = bigfix::by_name("nested-small", 7).unwrap();
    let b = bigfix::by_name("nested-small", 7).unwrap();
    let c = bigfix::by_name("nested-small", 8).unwrap();
    let (ja, jb, jc) = (serde_json::to_string(&a).unwrap(), serde_json::to_string(&b).unwrap(), serde_json::to_string(&c).unwrap());
    assert_eq!(ja, jb);
    assert_ne!(ja, jc);
    // the same sizes, whatever the seed (placements move, counts don't)
    assert_eq!(a.expanded_count().unwrap(), c.expanded_count().unwrap());
    let h = bigfix::by_name("house", 3).unwrap();
    assert_eq!(serde_json::to_string(&h).unwrap(), serde_json::to_string(&bigfix::by_name("house", 3).unwrap()).unwrap());
}

#[test]
fn the_sizes_of_the_generated_models_are_what_the_benchmark_says_they_are() {
    // #296: about 8 million expanded edges and faces, over the 2 million limit; no file of it is needed
    let big = bigfix::by_name("nested-8m", 1).unwrap();
    let n = big.expanded_count().unwrap();
    assert!((7_800_000..8_400_000).contains(&n), "{n}");
    assert!(n > sketchcraft::nesting::MAX_EXPANDED);
    // 1 million and just under the limit
    assert!((900_000..1_100_000).contains(&bigfix::by_name("nested-1m", 1).unwrap().expanded_count().unwrap()));
    let n2 = bigfix::by_name("nested-2m", 1).unwrap().expanded_count().unwrap();
    assert!(n2 < sketchcraft::nesting::MAX_EXPANDED && n2 > 1_900_000, "{n2}");
    // what the largest model the default limit allows draws as, and what raising the limit would
    let t2 = bigfix::by_name("nested-2m", 1).unwrap().expanded_triangles().unwrap();
    assert!(t2 < MAX_SCENE_TRIANGLES, "the limit's own size must stay drawable: {t2}");
    assert!(big.expanded_triangles().unwrap() > MAX_SCENE_TRIANGLES);
}

#[test]
fn triangles_are_counted_through_every_copy() {
    let mut e = Engine::new();
    let face = ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [2, 2, 0]}))["face"].clone();
    let leaf = ok(&mut e, json!({"cmd": "make_component", "ids": [face], "name": "Leaf"}))["component"].as_u64().unwrap();
    for k in 0..3 {
        ok(&mut e, json!({"cmd": "place", "component": leaf, "at": [k * 3, 0, 0]}));
    }
    // a square is two triangles; the rectangle became a placement of Leaf, so four placements in all
    assert_eq!(e.model.expanded_triangles().unwrap(), 8, "{:?}", e.model.expanded_count());
}

/// The scene of a model that expands past what can be drawn is built without its geometry (and so quickly), says so,
/// and the document is still a document: placements are listed, a new edit works and shows.
#[test]
fn a_model_too_heavy_to_draw_gives_an_empty_scene_with_a_clear_notice_and_stays_usable() {
    let model = bigfix::by_name("nested-8m", 1).unwrap();
    let mut e = Engine::new();
    e.model = model;
    let mut live = Live::memory(e);
    let t = std::time::Instant::now();
    let s = live.scene();
    let took = t.elapsed();
    assert_eq!(len(&s, "positions"), 0, "no triangles are sent");
    assert_eq!(len(&s, "edges"), 0);
    assert_eq!(len(&s, "instances"), 4_100, "the placements are still listed");
    assert!(s["tooHeavy"]["triangles"].as_u64().unwrap() > MAX_SCENE_TRIANGLES as u64, "{}", s["tooHeavy"]);
    let why = s["notice"].as_str().unwrap();
    assert!(why.contains("too big to draw"), "{why}");
    assert!(why.contains("\"Part\""), "names what multiplies: {why}");
    assert!(why.contains("nothing has been changed"), "{why}");
    // the whole point: it does not cost what drawing it would (that is minutes and gigabytes)
    assert!(took.as_secs() < 20, "{took:?}");
    assert!(s.to_string().len() < 5_000_000, "{}", s.to_string().len());
    // and the document works: it can be cut down (a placement deleted), and that shows...
    let first = *live.engine.model.instances.keys().next().unwrap();
    let r = live.exec_as(&sketchcraft::policy::Caller::Ui, &json!({"cmd": "delete", "ids": [first]}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(len(&live.scene(), "instances"), 4_099);
    // ...but not made bigger while it is past the size limit (the guard of #296, unchanged)
    let r = live.exec_as(&sketchcraft::policy::Caller::Ui, &json!({"cmd": "rect", "from": [0, 0, 0], "to": [1, 1, 0]}));
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("the model is as it was"), "{r}");
}

#[test]
fn a_model_within_the_draw_limit_is_drawn_whole_and_says_nothing() {
    let mut e = Engine::new();
    e.model = bigfix::by_name("nested-small", 1).unwrap();
    let live = Live::memory(e);
    let s = live.scene();
    let tris = live.engine.model.expanded_triangles().unwrap();
    assert_eq!(len(&s, "positions"), tris * 9);
    assert!(s.get("tooHeavy").is_none() && s["notice"].is_null(), "{}", s["notice"]);
}

#[test]
fn the_generated_house_and_flat_mesh_draw_and_open_again() {
    let dir = std::env::temp_dir().join(format!("sc-bigfix-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    for (name, faces_at_least) in [("house", 500usize), ("nested-small", 100)] {
        let mut e = Engine::new();
        e.model = bigfix::by_name(name, 1).unwrap();
        let p = dir.join(format!("{name}.sketchcraft"));
        ok(&mut e, json!({"cmd": "save", "path": p.to_str().unwrap()}));
        let mut f = Engine::new();
        ok(&mut f, json!({"cmd": "open", "path": p.to_str().unwrap()}));
        assert_eq!(f.model.expanded_count().unwrap(), e.model.expanded_count().unwrap(), "{name}");
        assert!(f.model.faces.len() + f.model.expanded_count().unwrap() > faces_at_least, "{name}");
        assert!(len(&Live::memory(f).scene(), "positions") > 0, "{name}");
    }
    // a flat mesh with no placements: 2 triangles a cell, welded
    let flat = bigfix::flat(1, 20);
    assert_eq!(flat.faces.len(), 800);
    assert_eq!(flat.expanded_triangles().unwrap(), 800);
    assert!(flat.instances.is_empty() && flat.definitions.is_empty());
    std::fs::remove_dir_all(&dir).ok();
}

/// The model at the size of #296, saved and opened: refused at once with the components named, in well under a second,
/// and the person's own document is as it was (a limit raised in a local build is what lets it in; see MAX_SCENE_TRIANGLES).
#[test]
fn the_size_of_296_is_refused_at_open_quickly_and_names_the_part_that_multiplies() {
    let dir = std::env::temp_dir().join(format!("sc-296c-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = dir.join("nested-8m.sketchcraft");
    let mut e = Engine::new();
    e.model = bigfix::by_name("nested-8m", 1).unwrap();
    ok(&mut e, json!({"cmd": "save", "path": p.to_str().unwrap()}));
    assert!(std::fs::metadata(&p).unwrap().len() < 5_000_000, "a few hundred KB of placements, not a big file");
    let mut mine = Engine::new();
    ok(&mut mine, json!({"cmd": "rect", "from": [0, 0, 0], "to": [1, 1, 0]}));
    let t = std::time::Instant::now();
    let r = exec(&mut mine, json!({"cmd": "open", "path": p.to_str().unwrap()}));
    assert_eq!(r["ok"], false, "{r}");
    assert!(t.elapsed().as_secs() < 20, "{:?}", t.elapsed());
    let why = r["error"].as_str().unwrap();
    assert!(why.contains("million edges and faces") && why.contains("\"Part\""), "{why}");
    assert_eq!(mine.model.faces.len(), 1);
    std::fs::remove_dir_all(&dir).ok();
}

// ---- hardening for 0.3.15: faces with many corners count for what they draw as ----

/// A saved model: "Disc" (one face of `corners` corners, no edges) placed `inner` times in "Ring", which is placed
/// `outer` times at the top.
fn many_corner_model(dir: &std::path::Path, corners: u64, inner: u64, outer: u64) -> std::path::PathBuf {
    let mut e = Engine::new();
    let face = ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [2, 2, 0]}))["face"].clone();
    let leaf = ok(&mut e, json!({"cmd": "make_component", "ids": [face], "name": "Disc"}))["component"].as_u64().unwrap();
    let p = dir.join("many-corners.sketchcraft");
    ok(&mut e, json!({"cmd": "save", "path": p.to_str().unwrap()}));
    let mut v: Value = serde_json::from_str(&std::fs::read_to_string(&p).unwrap()).unwrap();
    let mut disc = v["definitions"][leaf.to_string()]["model"].clone();
    let sample = disc["vertices"].as_object().unwrap().values().next().unwrap().clone();
    let mut points = serde_json::Map::new();
    let mut ring = Vec::new();
    for i in 0..corners {
        let a = i as f64 / corners as f64 * std::f64::consts::TAU;
        let mut pt = sample.clone();
        let xyz = json!([a.cos(), a.sin(), 0.0]);
        match &mut pt {
            Value::Array(_) => pt = xyz,
            Value::Object(o) => {
                for k in ["p", "pos", "position"] {
                    if o.contains_key(k) {
                        o.insert(k.into(), xyz.clone());
                    }
                }
                if o.contains_key("x") {
                    o.insert("x".into(), json!(a.cos()));
                    o.insert("y".into(), json!(a.sin()));
                    o.insert("z".into(), json!(0.0));
                }
            }
            _ => {}
        }
        points.insert((1_000 + i).to_string(), pt);
        ring.push(json!(1_000 + i));
    }
    let face_id = disc["faces"].as_object().unwrap().keys().next().unwrap().clone();
    let mut face = disc["faces"][&face_id].clone();
    face["outer"] = Value::Array(ring);
    disc["vertices"] = Value::Object(points);
    disc["faces"] = json!({ face_id.clone(): face });
    disc["edges"] = json!({});
    v["definitions"][leaf.to_string()]["model"] = disc.clone();
    let mut ring_model = disc.clone();
    for k in ["vertices", "edges", "faces"] {
        ring_model[k] = json!({});
    }
    ring_model["instances"] = placements(leaf, 100_000, inner);
    v["definitions"]["90000"] = json!({"name": "Ring", "model": ring_model});
    v["instances"] = placements(90_000, 5_000_000, outer);
    // the rectangle placed at the top came with the make_component: replaced by the placements above
    v["faces"] = json!({});
    v["edges"] = json!({});
    if let Some(n) = v.get("next_id").and_then(|n| n.as_u64()) {
        v["next_id"] = json!(n.max(10_000_000));
    }
    std::fs::write(&p, v.to_string()).unwrap();
    p
}

#[test]
fn faces_with_many_corners_and_no_edges_count_for_their_triangles_at_open_and_import() {
    let dir = std::env::temp_dir().join(format!("sc-hard15-a-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    // 20,000 corners placed 700 x 700 times: about 2 entries per copy to the old count, 10 billion triangles to draw
    let p = many_corner_model(&dir, 20_000, 700, 700);
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [1, 1, 0]}));
    let before = e.model.faces.len();
    let r = exec(&mut e, json!({"cmd": "open", "path": p.to_str().unwrap()}));
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("triangles"), "{r}");
    assert_eq!(e.model.faces.len(), before, "the document is as it was");
    let r = exec(&mut e, json!({"cmd": "import_sketchcraft", "path": p.to_str().unwrap()}));
    assert_eq!(r["ok"], false, "{r}");
    let r = sketchcraft::library::load_file(p.to_str().unwrap());
    assert!(r.is_err(), "the library refuses it too");
    // a smaller face placed fewer times is fine
    let small = many_corner_model(&dir, 100, 20, 20);
    ok(&mut e, json!({"cmd": "open", "path": small.to_str().unwrap()}));
    // a 100,000-corner face placed 30 times is refused (3 million triangles)
    let wide = many_corner_model(&dir, 100_000, 30, 1);
    let r = exec(&mut e, json!({"cmd": "open", "path": wide.to_str().unwrap()}));
    assert_eq!(r["ok"], false, "{r}");
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn the_world_lists_refuse_a_corner_count_past_the_budget_without_building_it() {
    // built in memory (so the open check does not stop it): 700 x 700 copies of a 20,000-corner face
    let dir = std::env::temp_dir().join(format!("sc-hard15-b-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = many_corner_model(&dir, 20_000, 700, 700);
    let m: sketchcraft::model::Model = serde_json::from_str(&std::fs::read_to_string(&p).unwrap()).unwrap();
    assert!(m.over_corner_budget());
    let t = std::time::Instant::now();
    assert!(m.world_faces().is_empty());
    assert!(m.world_edges().is_empty());
    assert!(t.elapsed().as_secs() < 5, "{:?}", t.elapsed());
    let mut e = Engine::new();
    e.model = m;
    // the commands that expand the model answer (they do not take gigabytes)
    let r = exec(&mut e, json!({"cmd": "info"}));
    assert!(r.get("ok").is_some(), "{r}");
    std::fs::remove_dir_all(&dir).ok();
}
