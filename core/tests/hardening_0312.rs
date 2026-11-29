// Hardening for 0.3.12: a turned array is one engine step (it was 2 commands a copy, each copying the whole model for
// its undo: 360 copies of 300 loose faces took 30 s), bounded, and one Undo takes it back.
//   cargo test -p sketchcraft-core --test hardening_0312
use serde_json::{json, Value};
use sketchcraft::Engine;

fn run(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}

#[test]
fn a_turned_array_is_one_quick_step() {
    let mut e = Engine::new();
    // 100 loose squares, away from the centre (360 copies of each stays under what one command may add)
    let mut ids: Vec<u64> = Vec::new();
    for i in 0..100 {
        let x = 5.0 + (i % 30) as f64 * 0.3;
        let y = (i / 30) as f64 * 0.3;
        let r = run(&mut e, json!({"cmd": "rect", "from": [x, y, 0.0], "to": [x + 0.2, y + 0.2, 0.0]}));
        ids.push(r["face"].as_u64().unwrap());
    }
    let faces = e.model.faces.len();
    let started = std::time::Instant::now();
    let r = run(&mut e, json!({"cmd": "rotate", "ids": ids, "center": [0, 0, 0], "angle": 1.0, "copies": 360}));
    assert_eq!(r["ok"], true, "{r}");
    assert!(started.elapsed().as_secs() < 10, "{:?}", started.elapsed());
    assert_eq!(e.model.faces.len(), faces * 361);
    // the originals stay where they were
    assert!(ids.iter().all(|id| e.model.faces.contains_key(&(*id as u32))));
    run(&mut e, json!({"cmd": "undo"}));
    assert_eq!(e.model.faces.len(), faces, "one Undo takes the whole ring back");
}

#[test]
fn a_turned_array_is_bounded() {
    let mut e = Engine::new();
    let r = run(&mut e, json!({"cmd": "rect", "from": [1, 0, 0], "to": [2, 1, 0]}));
    let f = r["face"].clone();
    let r = run(&mut e, json!({"cmd": "rotate", "ids": [f], "center": [0, 0, 0], "angle": 1.0, "copies": 361}));
    assert_eq!(r["ok"], false, "{r}");
    assert_eq!(e.model.faces.len(), 1);
}
