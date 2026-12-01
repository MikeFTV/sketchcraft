//! #29: bend, taper and twist a selection.
use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::live::Live;
use sketchcraft::policy::Caller;
use sketchcraft::{Engine, Model};
use std::f64::consts::PI;

fn run(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}
fn ok(e: &mut Engine, v: Value) -> Value {
    let r = run(e, v.clone());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

/// A box `size` with its corner at the origin, in its own group; returns the group.
fn boxed(e: &mut Engine, size: [f64; 3]) -> u64 {
    ok(e, json!({"cmd": "new"}));
    boxed_more(e, size)
}

fn boxed_more(e: &mut Engine, size: [f64; 3]) -> u64 {
    let g = ok(e, json!({"cmd": "begin_group", "name": "Part"}))["group"].as_u64().unwrap();
    let f = ok(e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [size[0], size[1], 0]}))["face"].as_u64().unwrap();
    let up = e.model.normal(f as _).z > 0.0;
    ok(e, json!({"cmd": "pushpull", "face": f, "distance": if up { size[2] } else { -size[2] }}));
    ok(e, json!({"cmd": "end_group"}));
    g
}

fn pts(m: &Model) -> Vec<DVec3> {
    m.vertices.values().map(|v| v.p).collect()
}

fn solid(e: &mut Engine) -> bool {
    ok(e, json!({"cmd": "check_solid"}))["solid"] == true
}

fn centroid(ps: impl Iterator<Item = DVec3>) -> DVec3 {
    let v: Vec<_> = ps.collect();
    v.iter().copied().sum::<DVec3>() / v.len() as f64
}

#[test]
fn a_bench_bends_along_a_ninety_degree_arc() {
    let mut e = Engine::new();
    let g = boxed(&mut e, [2.0, 0.4, 0.1]);
    assert!(solid(&mut e));
    let r = ok(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "bend", "axis": "x", "angle": 90, "segments": 16}));
    assert_eq!(r["solid"], true);
    assert!(r["loops_added"].as_u64().unwrap() >= 15, "{r}");
    assert!(solid(&mut e), "still a solid");
    let radius = 2.0 / (PI / 2.0);
    // the start end stays put: its middle is where the neutral axis began
    let start = centroid(pts(&e.model).into_iter().filter(|p| p.x < 1e-6));
    assert!(start.distance(DVec3::new(0.0, 0.2, 0.05)) < 1e-6, "{start:?}");
    // the far end has swung round to stand up: the neutral axis keeps its length
    let far = pts(&e.model).into_iter().filter(|p| (p.z - (0.05 + radius)).abs() < 1e-6).collect::<Vec<_>>();
    assert_eq!(far.len(), 4, "the far end's four corners stand upright: {far:?}");
    let end = centroid(far.into_iter());
    assert!(end.distance(DVec3::new(radius, 0.2, 0.05 + radius)) < 1e-6, "{end:?} vs radius {radius}");
    // the top face (toward the centre) is the inside of the bend: its edge ends at radius - half the thickness
    let top_end: Vec<_> = pts(&e.model).into_iter().filter(|p| (p.x - (radius - 0.05)).abs() < 1e-6 && (p.z - (0.05 + radius)).abs() < 1e-6).collect();
    assert_eq!(top_end.len(), 2);
    // y (the width) is untouched
    assert!(pts(&e.model).iter().all(|p| p.y > -1e-9 && p.y < 0.4 + 1e-9));
    // one Undo takes the whole thing back, segments and bend
    ok(&mut e, json!({"cmd": "undo"}));
    assert_eq!(e.model.vertices.len(), 8);
    assert!(pts(&e.model).iter().all(|p| p.z <= 0.1 + 1e-9 && p.x <= 2.0 + 1e-9));
    ok(&mut e, json!({"cmd": "redo"}));
    assert!(e.model.vertices.len() > 8);
}

#[test]
fn bending_toward_a_direction() {
    let mut e = Engine::new();
    let g = boxed(&mut e, [2.0, 0.4, 0.1]);
    ok(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "bend", "axis": "x", "angle": 60, "toward": [0, 1, 0], "segments": 12}));
    let max_y = pts(&e.model).iter().map(|p| p.y).fold(f64::MIN, f64::max);
    assert!(max_y > 0.5, "it curls toward +y: {max_y}");
    assert!(pts(&e.model).iter().all(|p| p.z > -1e-9 && p.z < 0.1 + 1e-9), "the height is untouched");
}

#[test]
fn a_bend_follows_a_drawn_arc() {
    let mut e = Engine::new();
    let g = boxed(&mut e, [2.0, 0.4, 0.1]);
    // a quarter circle in the xz plane, curving up like the 90 degree bend
    let r = 2.0 / (PI / 2.0);
    let arc_pts: Vec<Value> = (0..=8)
        .map(|i| {
            let t = PI / 2.0 * i as f64 / 8.0;
            json!([r * t.sin() + 5.0, 0.0, r - r * t.cos()])
        })
        .collect();
    let drawn = ok(&mut e, json!({"cmd": "spline", "points": arc_pts}));
    let curve = e.model.edges.values().find_map(|x| x.curve);
    assert!(curve.is_some(), "{drawn}");
    ok(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "bend", "axis": "x", "arc": curve.unwrap(), "segments": 12}));
    let tall = pts(&e.model).iter().map(|p| p.z).fold(f64::MIN, f64::max);
    assert!(tall > 1.0, "it rose along the arc: {tall}");
}

#[test]
fn a_column_tapers_to_half() {
    let mut e = Engine::new();
    let g = boxed(&mut e, [0.4, 0.4, 3.0]);
    ok(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "taper", "axis": "z", "factor": 0.5}));
    assert!(solid(&mut e));
    for p in pts(&e.model) {
        // half-width is 0.2 at the base, 0.1 at the top, linear between, about the middle (0.2, 0.2)
        let half = 0.2 * (1.0 + (0.5 - 1.0) * p.z / 3.0);
        assert!(((p.x - 0.2).abs() - half).abs() < 1e-9 && ((p.y - 0.2).abs() - half).abs() < 1e-9, "{p:?}");
    }
    let top: Vec<_> = pts(&e.model).into_iter().filter(|p| p.z > 2.9).collect();
    assert_eq!(top.len(), 4);
    assert!(top.iter().all(|p| ((p.x - 0.2).abs() - 0.1).abs() < 1e-9));
    ok(&mut e, json!({"cmd": "undo"}));
    assert!(pts(&e.model).iter().any(|p| p.z > 2.9 && p.x > 0.39), "the top is square again");
}

#[test]
fn a_taper_on_one_cross_axis_leaves_the_other_alone() {
    let mut e = Engine::new();
    let g = boxed(&mut e, [0.4, 0.4, 3.0]);
    ok(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "taper", "axis": "z", "factor": 0.25, "cross": "x"}));
    for p in pts(&e.model).iter().filter(|p| p.z > 2.9) {
        assert!(((p.x - 0.2).abs() - 0.05).abs() < 1e-9, "{p:?}");
        assert!(p.y.abs() < 1e-9 || (p.y - 0.4).abs() < 1e-9, "y keeps its width: {p:?}");
    }
}

#[test]
fn a_bar_twists_ninety_degrees() {
    let mut e = Engine::new();
    let g = boxed(&mut e, [0.2, 0.2, 2.0]);
    let r = ok(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "twist", "axis": "z", "angle": 90, "segments": 8}));
    assert_eq!(r["solid"], true, "{r}");
    assert!(solid(&mut e), "twisting leaves a solid (bent faces are folded into triangles)");
    // the base stays square; the top is the same square turned a quarter about its middle
    for p in pts(&e.model).into_iter().filter(|p| p.z > 1.99) {
        let rel = p - DVec3::new(0.1, 0.1, 2.0);
        assert!((rel.length() - 0.1 * 2f64.sqrt()).abs() < 1e-9);
    }
    let turned = pts(&e.model).into_iter().filter(|p| p.z > 1.99 && (p.x - 0.2).abs() < 1e-6 && p.y.abs() < 1e-6).count();
    assert_eq!(turned, 1, "the corner that began at (0,0) now stands at (0.2,0)");
    let base: Vec<_> = pts(&e.model).into_iter().filter(|p| p.z.abs() < 1e-9).collect();
    assert!(base.iter().all(|p| (p.x.abs() < 1e-9 || (p.x - 0.2).abs() < 1e-9) && (p.y.abs() < 1e-9 || (p.y - 0.2).abs() < 1e-9)));
}

#[test]
fn loose_faces_can_be_deformed_too() {
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "new"}));
    let f = ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [2, 1, 0]}))["face"].as_u64().unwrap();
    ok(&mut e, json!({"cmd": "deform", "ids": [f], "kind": "taper", "axis": "x", "factor": 0.5}));
    let far: Vec<_> = pts(&e.model).into_iter().filter(|p| p.x > 1.9).collect();
    assert_eq!(far.len(), 2);
    assert!(far.iter().all(|p| (p.y - 0.25).abs() < 1e-9 || (p.y - 0.75).abs() < 1e-9), "{far:?}");
}

#[test]
fn a_placed_component_is_made_unique_first_and_the_others_stay() {
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "new"}));
    let f = ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [2, 0.4, 0]}))["face"].as_u64().unwrap();
    let up = e.model.normal(f as _).z > 0.0;
    ok(&mut e, json!({"cmd": "pushpull", "face": f, "distance": if up { 0.1 } else { -0.1 }}));
    let ids: Vec<u64> = e.model.faces.keys().map(|k| *k as u64).collect();
    let a = ok(&mut e, json!({"cmd": "make_component", "ids": ids, "name": "Bench"}))["instance"].as_u64().unwrap();
    let b = ok(&mut e, json!({"cmd": "place", "component": "Bench", "at": [0, 5, 0]}))["instance"].as_u64().unwrap();
    let defs = e.model.definitions.len();
    let r = ok(&mut e, json!({"cmd": "deform", "ids": [b], "kind": "bend", "axis": "x", "angle": 90, "segments": 10}));
    assert!(r["notes"].to_string().contains("unique"), "{r}");
    assert_eq!(e.model.definitions.len(), defs + 1);
    let (da, db) = (e.model.instances[&(a as _)].def, e.model.instances[&(b as _)].def);
    assert_ne!(da, db);
    assert_eq!(e.model.definitions[&da].model.vertices.len(), 8, "the other placement is untouched");
    let bent = &e.model.definitions[&db].model;
    assert!(bent.vertices.len() > 8);
    assert!(bent.vertices.values().any(|v| v.p.z > 1.0), "bent up in the component's own frame");
    // a second deform: it is the only user of its definition now, so no new copy and no note
    let again = ok(&mut e, json!({"cmd": "deform", "ids": [b], "kind": "taper", "axis": "x", "factor": 0.8}));
    assert_eq!(e.model.definitions.len(), defs + 1);
    assert!(!again["notes"].to_string().contains("unique"));
    ok(&mut e, json!({"cmd": "undo"}));
    ok(&mut e, json!({"cmd": "undo"}));
    assert_eq!(e.model.definitions.len(), defs, "undo takes the copy away too");
}

#[test]
fn it_refuses_what_it_cannot_do() {
    let mut e = Engine::new();
    let g = boxed(&mut e, [2.0, 0.4, 0.1]);
    let bad = |e: &mut Engine, v: Value, want: &str| {
        let before = e.model.vertices.values().map(|v| v.p.to_array()).collect::<Vec<_>>();
        let r = run(e, v.clone());
        assert_eq!(r["ok"], false, "{v} -> {r}");
        assert!(r["error"].as_str().unwrap().contains(want), "{v} -> {r}");
        assert_eq!(e.model.vertices.values().map(|v| v.p.to_array()).collect::<Vec<_>>(), before, "nothing moved");
    };
    bad(&mut e, json!({"cmd": "deform", "ids": [], "kind": "bend", "angle": 10}), "pick what");
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "wobble"}), "bend, taper or twist");
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "bend", "axis": "x"}), "needs angle");
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "bend", "axis": "x", "angle": 0}), "not 0");
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "taper", "axis": "x"}), "needs factor");
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "taper", "axis": "x", "factor": 0}), "between 0.01");
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "twist", "axis": "x"}), "needs angle");
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "twist", "axis": [0, 0, 0], "angle": 5}), "zero");
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "twist", "axis": "q", "angle": 5}), "axis is x, y, z");
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "bend", "axis": "x", "angle": 90, "segments": 500}), "at most");
    bad(&mut e, json!({"cmd": "deform", "ids": [999999], "kind": "bend", "axis": "x", "angle": 90}), "not a group");
    // bending toward the axis itself has no direction to curl in
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "bend", "axis": "x", "angle": 30, "toward": [1, 0, 0]}), "along the axis");
    // a locked group
    ok(&mut e, json!({"cmd": "lock", "ids": [g], "locked": true}));
    bad(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "taper", "axis": "x", "factor": 0.5}), "lock");
}

#[test]
fn a_bend_too_tight_for_the_thickness_is_refused() {
    let mut e = Engine::new();
    let g = boxed(&mut e, [1.0, 0.5, 3.0]);
    // 360 degrees over 3 m is a radius of about 0.48 m: a bar 1 m thick toward x would pass through the centre
    let r = run(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "bend", "axis": "z", "angle": 360, "segments": 8, "toward": [1, 0, 0]}));
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("too tight"), "{r}");
    assert_eq!(e.model.vertices.len(), 8, "segments weren't kept either");
}

#[test]
fn a_solid_that_would_cut_through_itself_is_refused_unless_allowed() {
    let mut e = Engine::new();
    let flat = boxed(&mut e, [3.0, 3.0, 0.2]);
    let r = run(&mut e, json!({"cmd": "deform", "ids": [flat], "kind": "twist", "axis": "z", "angle": 700, "segments": 3}));
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("cut through itself"), "{r}");
    assert_eq!(e.model.vertices.len(), 8);
    let r = ok(&mut e, json!({"cmd": "deform", "ids": [flat], "kind": "twist", "axis": "z", "angle": 700, "segments": 3, "allow_intersect": true}));
    assert!(r["intersections"].as_u64().unwrap() > 0, "{r}");
    assert!(r["notes"].to_string().contains("cuts through itself"));
}

/// With DEFORM_PICS=<folder>: a before and an after picture of each deform, for the pull request.
#[test]
fn pictures_of_each_deform() {
    let Ok(dir) = std::env::var("DEFORM_PICS") else { return };
    let dir = std::path::PathBuf::from(dir);
    std::fs::create_dir_all(&dir).unwrap();
    let shot = |e: &mut Engine, name: &str| {
        let out = dir.join(format!("{name}.png"));
        ok(e, json!({"cmd": "render", "out": out.to_string_lossy(), "width": 900, "height": 560, "annotations": false}));
    };
    let mut e = Engine::new();
    let g = boxed(&mut e, [2.0, 0.4, 0.1]);
    shot(&mut e, "bench-1-before");
    ok(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "bend", "axis": "x", "angle": 90, "segments": 16}));
    shot(&mut e, "bench-2-bent-90");
    ok(&mut e, json!({"cmd": "undo"}));
    shot(&mut e, "bench-3-undone");
    let mut e = Engine::new();
    let g = boxed(&mut e, [0.4, 0.4, 3.0]);
    shot(&mut e, "column-1-before");
    ok(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "taper", "axis": "z", "factor": 0.5}));
    shot(&mut e, "column-2-tapered-half");
    let mut e = Engine::new();
    let g = boxed(&mut e, [0.3, 0.3, 2.0]);
    ok(&mut e, json!({"cmd": "deform", "ids": [g], "kind": "twist", "axis": "z", "angle": 90, "segments": 24}));
    shot(&mut e, "bar-twisted-90");
}

#[test]
fn a_big_deform_runs_out_of_time_and_is_put_back() {
    // a grid of many quads, twisted by a plugin on a very short clock
    let mut live = Live::memory(Engine::new());
    let side = 120;
    let quads: Vec<Value> = (0..side * side)
        .map(|k| {
            let (x, y) = ((k % side) as f64, (k / side) as f64);
            json!([[x, y, 0], [x + 1.0, y, 0], [x + 1.0, y + 1.0, 0], [x, y + 1.0, 0]])
        })
        .collect();
    for chunk in quads.chunks(5000) {
        assert_eq!(live.exec_as(&Caller::Ui, &json!({"cmd": "polygons", "items": chunk}))["ok"], true);
    }
    let ids: Vec<u64> = live.engine.model.faces.keys().map(|k| *k as u64).collect();
    let before: Vec<[f64; 3]> = live.engine.model.vertices.values().map(|v| v.p.to_array()).collect();
    sketchcraft::deadline::set_limits_for_tests(Some(std::time::Duration::from_millis(1)), None);
    let r = live.exec_as(&Caller::Plugin, &json!({"cmd": "deform", "ids": ids, "kind": "twist", "axis": "x", "angle": 90}));
    sketchcraft::deadline::set_limits_for_tests(None, None);
    assert_eq!(r["ok"], false, "{}", &r.to_string()[..200.min(r.to_string().len())]);
    let after: Vec<[f64; 3]> = live.engine.model.vertices.values().map(|v| v.p.to_array()).collect();
    assert_eq!(before, after, "put back as it was");
}
