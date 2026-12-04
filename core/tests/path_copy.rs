//! What the Copy along a path plugin needs from the engine: `path_points` (the ordered points of connected edges) and
//! `place` with `center` and `tilt`.
use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::Engine;

fn run(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn edge_ids(r: &Value) -> Vec<Value> {
    r["edges"].as_array().unwrap().clone()
}

fn pt(v: &Value) -> DVec3 {
    DVec3::new(v[0].as_f64().unwrap(), v[1].as_f64().unwrap(), v[2].as_f64().unwrap())
}

#[test]
fn path_points_of_a_line_an_arc_and_a_loop() {
    let mut e = Engine::new();
    // a straight run of two edges, given out of order
    let l = run(&mut e, json!({"cmd":"line","points":[[0,0,0],[1,0,0],[3,0,0]]}));
    let mut ids = edge_ids(&l);
    ids.reverse();
    let r = run(&mut e, json!({"cmd":"path_points","path":ids}));
    assert_eq!(r["closed"], false);
    assert!((r["length"].as_f64().unwrap() - 3.0).abs() < 1e-9);
    let pts: Vec<DVec3> = r["points"].as_array().unwrap().iter().map(pt).collect();
    assert_eq!(pts.len(), 3);
    let (a, b) = (DVec3::ZERO, DVec3::new(3.0, 0.0, 0.0));
    assert!((pts[0].distance(a) < 1e-9 && pts[2].distance(b) < 1e-9) || (pts[0].distance(b) < 1e-9 && pts[2].distance(a) < 1e-9));

    // a half circle of radius 1 (a bulge of 1 over a chord of 2) is nearly pi long
    let a = run(&mut e, json!({"cmd":"arc","start":[10,0,0],"end":[12,0,0],"bulge":1.0,"segments":24}));
    let r = run(&mut e, json!({"cmd":"path_points","path":edge_ids(&a)}));
    assert_eq!(r["closed"], false);
    assert_eq!(r["points"].as_array().unwrap().len(), 25);
    let len = r["length"].as_f64().unwrap();
    assert!((len - std::f64::consts::PI).abs() < 0.02, "{len}");

    // a closed loop comes back closed, with its closing edge counted
    let sq = run(&mut e, json!({"cmd":"line","points":[[20,0,0],[22,0,0],[22,2,0],[20,2,0],[20,0,0]]}));
    let r = run(&mut e, json!({"cmd":"path_points","path":edge_ids(&sq)}));
    assert_eq!(r["closed"], true);
    assert_eq!(r["points"].as_array().unwrap().len(), 4);
    assert!((r["length"].as_f64().unwrap() - 8.0).abs() < 1e-9);
}

#[test]
fn path_points_refuses_what_is_not_a_path() {
    let mut e = Engine::new();
    let a = run(&mut e, json!({"cmd":"line","points":[[0,0,0],[1,0,0]]}));
    let b = run(&mut e, json!({"cmd":"line","points":[[5,5,0],[6,5,0]]}));
    let mut ids = edge_ids(&a);
    ids.extend(edge_ids(&b));
    let r = e.exec_json(&json!({"cmd":"path_points","path":ids}).to_string());
    assert_eq!(r["ok"], false, "{r}");
    let r = e.exec_json(&json!({"cmd":"path_points","path":[]}).to_string());
    assert_eq!(r["ok"], false, "{r}");
    let r = e.exec_json(&json!({"cmd":"path_points","path":[999999]}).to_string());
    assert_eq!(r["ok"], false, "{r}");
}

/// A 1 x 1 x 2 post whose origin is a corner; the component's id.
fn post(e: &mut Engine) -> u64 {
    let g = run(e, json!({"cmd":"begin_group","name":"Post"}));
    let f = run(e, json!({"cmd":"rect","from":[0,0,0],"to":[1,1,0]}));
    run(e, json!({"cmd":"pushpull","face":f["face"],"distance":2}));
    run(e, json!({"cmd":"end_group"}));
    let c = run(e, json!({"cmd":"make_component","ids":[g["group"]],"name":"Post"}));
    c["component"].as_u64().unwrap()
}

fn transform(e: &Engine, r: &Value) -> glam::DMat4 {
    e.model.instances[&(r["instance"].as_u64().unwrap() as u32)].transform
}

#[test]
fn place_centers_and_tilts() {
    let mut e = Engine::new();
    let def = post(&mut e);
    let spot = DVec3::new(10.0, 10.0, 0.0);
    let foot = DVec3::new(0.5, 0.5, 0.0);
    // by its origin, as before
    let a = run(&mut e, json!({"cmd":"place","component":def,"at":[10,10,0]}));
    assert!(transform(&e, &a).transform_point3(DVec3::ZERO).distance(spot) < 1e-9);
    // centred: the middle of its footprint, at its foot, lands on the point
    let b = run(&mut e, json!({"cmd":"place","component":def,"at":[10,10,0],"center":true}));
    assert!(transform(&e, &b).transform_point3(foot).distance(spot) < 1e-9);
    // turned and centred: still centred
    let c = run(&mut e, json!({"cmd":"place","component":def,"at":[10,10,0],"rotate":90,"center":true}));
    assert!(transform(&e, &c).transform_point3(foot).distance(spot) < 1e-9);
    // tilted 30 degrees up along its red axis: the foot stays put and the red axis climbs
    let d = run(&mut e, json!({"cmd":"place","component":def,"at":[10,10,0],"center":true,"tilt":30}));
    let td = transform(&e, &d);
    assert!(td.transform_point3(foot).distance(spot) < 1e-9);
    let red = td.transform_vector3(DVec3::X);
    assert!((red.z - 0.5).abs() < 1e-9 && red.x > 0.0, "{red}");
}

#[test]
fn place_without_the_new_fields_is_unchanged() {
    let mut e = Engine::new();
    post(&mut e);
    let a = run(&mut e, json!({"cmd":"place","component":"Post","at":[1,2,3],"rotate":45}));
    assert!(transform(&e, &a).transform_point3(DVec3::ZERO).distance(DVec3::new(1.0, 2.0, 3.0)) < 1e-9);
}
