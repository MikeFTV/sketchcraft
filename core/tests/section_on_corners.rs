//! Section planes that pass exactly through a part's corners or edges (#375): a 16-sided rod cut through its axis,
//! a box cut through a face edge, a cube cut through a vertex, rods let into blind holes. The part must come out as
//! the same closed regions on the plane as 0.1 mm beside it.

use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::Engine;

fn ok(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn run_all(e: &mut Engine, cmds: &[Value]) {
    for c in cmds {
        ok(e, c.clone());
    }
}

fn rod(e: &mut Engine, name: &str, c: [f64; 3], r: f64, h: f64) {
    run_all(
        e,
        &[
            json!({"cmd": "begin_group", "name": name}),
            json!({"cmd": "circle", "center": c, "radius": r, "segments": 16, "as": "f"}),
            json!({"cmd": "pushpull", "face": "@f", "distance": h, "toward": [0, 0, 1]}),
            json!({"cmd": "end_group"}),
        ],
    );
}

fn boxed(e: &mut Engine, name: &str, lo: [f64; 3], hi: [f64; 3]) {
    run_all(
        e,
        &[
            json!({"cmd": "begin_group", "name": name}),
            json!({"cmd": "polygon", "points": [[lo[0], lo[1], lo[2]], [hi[0], lo[1], lo[2]], [hi[0], hi[1], lo[2]], [lo[0], hi[1], lo[2]]], "as": "p"}),
            json!({"cmd": "pushpull", "face": "@p", "distance": hi[2] - lo[2], "toward": [0, 0, 1]}),
            json!({"cmd": "end_group"}),
        ],
    );
}

/// (regions, holes in them) of the cut.
fn regions(e: &Engine, o: [f64; 3], n: [f64; 3]) -> (usize, usize) {
    let c = e.model.section(DVec3::from(o), DVec3::from(n)).unwrap();
    (c.regions.len(), c.regions.iter().map(|r| r.holes.len()).sum())
}

/// The section command fills `want` regions: at least a triangle's nine numbers each.
fn check_fill(e: &mut Engine, o: [f64; 3], n: [f64; 3], want: usize) {
    let r = ok(e, json!({"cmd": "section", "origin": o, "normal": n}));
    let fill = r["fill"].as_array().map_or(0, |a| a.len());
    assert!(fill >= 9 * want, "fill too short for {want} regions at {o:?}: {r}");
}

#[test]
fn rod_and_box_from_the_issue() {
    let mut e = Engine::new();
    rod(&mut e, "Rod", [0.0, 0.0, 0.0], 0.0095, 0.2);
    boxed(&mut e, "Box", [0.1, -0.02, 0.0], [0.2, 0.02, 0.2]);
    for y in [0.0, 0.0001, -0.0001] {
        assert_eq!(regions(&e, [0.0, y, 0.0], [0.0, 1.0, 0.0]).0, 2, "plane y = {y}");
        check_fill(&mut e, [0.0, y, 0.0], [0.0, 1.0, 0.0], 2);
    }
    let dir = std::env::temp_dir().join(format!("sc-oncorners-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    for (y, name) in [(0.0, "on.svg"), (0.0001, "off.svg")] {
        let p = dir.join(name);
        ok(&mut e, json!({"cmd": "section", "origin": [0.0, y, 0.0], "normal": [0, 1, 0], "path": p.to_str().unwrap()}));
        let svg = std::fs::read_to_string(&p).unwrap();
        assert_eq!(svg.matches("<path").count(), 2, "{name}: {svg}");
    }
    std::fs::remove_dir_all(&dir).ok();
    // the other axis, through the rod's other pair of corners (the box is off to the side of x = 0)
    assert_eq!(regions(&e, [0.0, 0.0, 0.0], [1.0, 0.0, 0.0]).0, 1);
}

#[test]
fn box_cut_through_a_face_edge() {
    let mut e = Engine::new();
    boxed(&mut e, "Box", [0.0, 0.0, 0.0], [1.0, 1.0, 1.0]);
    // the diagonal plane through two opposite vertical edges
    assert_eq!(regions(&e, [0.0, 0.0, 0.0], [1.0, -1.0, 0.0]).0, 1, "through two vertical edges");
    check_fill(&mut e, [0.0, 0.0, 0.0], [1.0, -1.0, 0.0], 1);
    // through the top edge at y = 0 and the opposite bottom edge at y = 1
    assert_eq!(regions(&e, [0.0, 0.0, 1.0], [0.0, 1.0, 1.0]).0, 1, "through two opposite horizontal edges");
    check_fill(&mut e, [0.0, 0.0, 1.0], [0.0, 1.0, 1.0], 1);
    // a plane that touches the box along one edge only
    assert_eq!(regions(&e, [0.0, 0.0, 0.0], [1.0, 0.0, 1.0]).0, 0, "tangent along an edge");
}

#[test]
fn cube_cut_through_a_vertex() {
    let mut e = Engine::new();
    boxed(&mut e, "Cube", [0.0, 0.0, 0.0], [1.0, 1.0, 1.0]);
    assert_eq!(regions(&e, [0.0, 0.0, 0.0], [1.0, 1.0, 1.0]).0, 0, "touching one corner only");
    assert_eq!(regions(&e, [1.0, 1.0, 1.0], [1.0, 1.0, 1.0]).0, 0, "touching the far corner only");
    assert_eq!(regions(&e, [1.0, 0.0, 0.0], [1.0, 1.0, 1.0]).0, 1, "x + y + z = 1: a triangle through three corners");
    check_fill(&mut e, [1.0, 0.0, 0.0], [1.0, 1.0, 1.0], 1);
    assert_eq!(regions(&e, [1.5, 0.0, 0.0], [1.0, 1.0, 1.0]).0, 1, "x + y + z = 1.5 off the corners");
    assert_eq!(regions(&e, [0.0, 0.0, 0.5], [1.0, -1.0, 0.0]).0, 1, "through four corners");
}

#[test]
fn rods_let_into_blind_holes() {
    let mut e = Engine::new();
    // a board with a 16-sided blind hole, 30 mm deep in 50 mm
    run_all(
        &mut e,
        &[
            json!({"cmd": "begin_group", "name": "Board"}),
            json!({"cmd": "polygon", "points": [[-0.1, -0.05, 0], [0.1, -0.05, 0], [0.1, 0.05, 0], [-0.1, 0.05, 0]], "as": "p"}),
            json!({"cmd": "pushpull", "face": "@p", "distance": 0.05, "toward": [0, 0, 1]}),
            json!({"cmd": "circle", "center": [0, 0, 0.05], "radius": 0.01, "segments": 16, "as": "h"}),
            json!({"cmd": "pushpull", "face": "@h", "distance": 0.03, "toward": [0, 0, -1]}),
            json!({"cmd": "end_group"}),
        ],
    );
    // the dowel let into it, a little smaller than the hole, and one standing beside the board
    rod(&mut e, "Dowel", [0.0, 0.0, 0.02], 0.0095, 0.04);
    rod(&mut e, "Spare", [0.15, 0.0, 0.0], 0.0095, 0.04);
    let on = regions(&e, [0.0, 0.0, 0.0], [0.0, 1.0, 0.0]);
    let off = regions(&e, [0.0, 0.0001, 0.0], [0.0, 1.0, 0.0]);
    assert_eq!(on.0, 3, "board, dowel and spare dowel on the plane");
    assert_eq!(on, off, "the same regions on the plane as 0.1 mm beside it");
    check_fill(&mut e, [0.0, 0.0, 0.0], [0.0, 1.0, 0.0], 3);
    // and across the hole the other way
    assert_eq!(regions(&e, [0.0, 0.0, 0.0], [1.0, 0.0, 0.0]), regions(&e, [0.0001, 0.0, 0.0], [1.0, 0.0, 0.0]));
}
