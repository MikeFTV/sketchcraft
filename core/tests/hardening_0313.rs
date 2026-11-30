//! Hardening for 0.3.13: the clock holds in the mesh tools, `polygons` stays fast, and big lists are quoted short.
use serde_json::{json, Value};
use sketchcraft::live::Live;
use sketchcraft::policy::{Caller, Workspace};
use sketchcraft::{deadline, Engine};
use std::time::{Duration, Instant};

fn agent() -> Caller {
    Caller::Mcp(Workspace::anywhere())
}

fn quads(n: usize, side: usize) -> Vec<Value> {
    (0..n).map(|k| {
        let (x, y) = ((k % side) as f64, (k / side) as f64);
        json!([[x, y, 0], [x + 1.0, y, 0], [x + 1.0, y + 1.0, 0], [x, y + 1.0, 0]])
    }).collect()
}

fn grid_live(side: usize) -> Live {
    let mut live = Live::memory(Engine::new());
    let r = live.exec_as(&Caller::Ui, &json!({"cmd": "polygons", "items": quads(side * side, side)}));
    assert_eq!(r["ok"], true, "{}", &r.to_string()[..200.min(r.to_string().len())]);
    live
}

#[test]
fn twenty_thousand_polygons_are_made_quickly() {
    let mut e = Engine::new();
    let t = Instant::now();
    let r = e.exec_json(&json!({"cmd": "polygons", "items": quads(20_000, 142)}).to_string());
    assert_eq!(r["ok"], true);
    assert_eq!(r["failed"], 0);
    assert_eq!(e.model.faces.len(), 20_000);
    assert!(t.elapsed() < Duration::from_secs(8), "{:?}", t.elapsed());
}

/// The same faces come out of one `polygons` as out of the shapes drawn one by one (holes, splits and repeats included).
#[test]
fn polygons_makes_the_same_faces_as_drawing_them_one_by_one() {
    let items = vec![
        json!([[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]]),
        json!([[2, 2, 0], [4, 2, 0], [4, 4, 0], [2, 4, 0]]),
        json!([[0, 0, 0], [3, 0, 0], [3, 1, 0], [0, 1, 0]]),
        json!([[2, 2, 0], [4, 2, 0], [4, 4, 0], [2, 4, 0]]),
        json!([[20, 0, 0], [21, 0, 0], [21, 1, 0], [20, 1, 0]]),
        json!([[5, 5, 0], [6, 5, 0], [6, 6, 0], [5, 6, 0]]),
    ];
    let mut one = Engine::new();
    let r = one.exec_json(&json!({"cmd": "polygons", "items": items}).to_string());
    assert_eq!(r["ok"], true, "{r}");
    let mut each = Engine::new();
    for p in &items {
        assert_eq!(each.exec_json(&json!({"cmd": "polygon", "points": p}).to_string())["ok"], true);
    }
    let shape = |e: &Engine| {
        let mut v: Vec<(usize, usize)> = e.model.faces.values().map(|f| (f.outer.len(), f.holes.len())).collect();
        v.sort();
        (v, e.model.vertices.len(), e.model.edges.len())
    };
    assert_eq!(shape(&one), shape(&each));
}

fn stopped_in_time(live: &mut Live, cmd: Value, faces: usize) {
    deadline::set_limits_for_tests(Some(Duration::from_millis(20)), None);
    let t = Instant::now();
    let r = live.exec_as(&agent(), &cmd);
    deadline::set_limits_for_tests(None, None);
    assert!(t.elapsed() < Duration::from_secs(5), "{:?}", t.elapsed());
    assert_eq!(r["ok"], false, "{cmd} ran to the end: {r}");
    // stopped by the command's own check ("too long") or by the engine's poll ("took longer"): either way, cleanly
    let why = r["error"].as_str().unwrap();
    assert!(why.contains("too long") || why.contains("took longer"), "{r}");
    assert_eq!(live.engine.model.faces.len(), faces, "nothing was changed");
}

#[test]
fn dissolve_stops_at_the_agents_clock() {
    let mut live = grid_live(100);
    let pts: Vec<u32> = live.engine.model.vertices.keys().copied().collect();
    let faces = live.engine.model.faces.len();
    stopped_in_time(&mut live, json!({"cmd": "dissolve", "ids": pts}), faces);
}

#[test]
fn knife_stops_at_the_agents_clock() {
    let mut live = grid_live(100);
    let pts: Vec<Value> = (0..1000).map(|i| json!([i as f64 * 0.1, 0.5, 0])).collect();
    let faces = live.engine.model.faces.len();
    stopped_in_time(&mut live, json!({"cmd": "knife", "points": pts}), faces);
}

#[test]
fn select_grow_stops_at_the_agents_clock_and_when_nothing_changes() {
    let mut live = grid_live(100);
    let first = *live.engine.model.faces.keys().next().unwrap();
    let faces = live.engine.model.faces.len();
    stopped_in_time(&mut live, json!({"cmd": "select_grow", "ids": [first], "steps": 1000}), faces);
    // the person's own call has no clock; growing past the whole surface stops once the selection stops changing
    let mut small = grid_live(10);
    let first = *small.engine.model.faces.keys().next().unwrap();
    let t = Instant::now();
    let r = small.exec_as(&Caller::Ui, &json!({"cmd": "select_grow", "ids": [first], "steps": 1000}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["faces"].as_array().unwrap().len(), 100);
    assert!(t.elapsed() < Duration::from_secs(2));
}
