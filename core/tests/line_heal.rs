//! A line drawn onto an end that is a hair off an existing vertex lands on it, so a loop with a sub-millimeter
//! gap (older files, #476) closes into a face.
use serde_json::{json, Value};
use sketchcraft::Engine;

fn run(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn hexagon(r: f64) -> Vec<[f64; 3]> {
    (0..6).map(|i| [r * (i as f64 * 1.0471975512_f64).cos() + 0.0123457, r * (i as f64 * 1.0471975512_f64).sin() + 0.0234567, 0.0]).collect()
}

fn faces(e: &mut Engine) -> usize {
    run(e, json!({"cmd": "info"}))["faces"].as_u64().unwrap_or(0) as usize
}

#[test]
fn closing_a_loop_onto_a_near_miss_end_makes_a_face() {
    let mut e = Engine::new();
    let h = hexagon(0.046);
    // five sides, then the sixth ends 0.03 mm off where the first began
    for i in 0..5 {
        run(&mut e, json!({"cmd": "line", "points": [h[i], h[i + 1]]}));
    }
    let mut near = h[0];
    near[0] += 0.00003;
    let r = run(&mut e, json!({"cmd": "line", "points": [h[5], near]}));
    assert_eq!(r["faces"].as_array().map_or(0, |f| f.len()), 1, "{r}");
    assert_eq!(faces(&mut e), 1);
}

#[test]
fn a_short_line_is_not_collapsed_onto_its_own_start() {
    let mut e = Engine::new();
    run(&mut e, json!({"cmd": "line", "points": [[0, 0, 0], [0.00005, 0, 0]]}));
    let r = run(&mut e, json!({"cmd": "info"}));
    assert_eq!(r["vertices"], 2, "{r}");
}

#[test]
fn a_long_polyline_heals_its_ends() {
    let mut e = Engine::new();
    // a corner at (1, 0, 0) already exists
    run(&mut e, json!({"cmd": "line", "points": [[1, 0, 0], [1, 1, 0]]}));
    // 1,000 points along a gentle curve, the first a hair off that corner
    let mut pts: Vec<[f64; 3]> = (0..1000).map(|i| [1.0 + i as f64 * 0.001, -0.5 - (i as f64 * 0.003).sin() * 0.1, 0.0]).collect();
    pts[0] = [1.00003, 0.0, 0.0];
    run(&mut e, json!({"cmd": "line", "points": pts}));
    // the first point joined the corner: 2 old vertices + 999 new ones, not 1001
    let info = run(&mut e, json!({"cmd": "info"}));
    assert_eq!(info["vertices"], 2 + 999, "{info}");
}
