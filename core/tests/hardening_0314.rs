//! Release hardening for 0.3.14 (engine): far-away solids, big caps, big sheets, long paths.

use serde_json::{json, Value};
use sketchcraft::policy::{Caller, Workspace};
use sketchcraft::Engine;
use std::time::{Duration, Instant};

fn run(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn agent(e: &mut Engine, v: Value) -> Value {
    e.exec_json_as(&Caller::Mcp(Workspace::anywhere()), &v.to_string())
}

/// A unit cube group whose corner is at y = `y`.
fn far_cube(e: &mut Engine, y: f64) -> Vec<u32> {
    let g = run(e, json!({"cmd":"begin_group","name":"Far"}))["group"].as_u64().unwrap() as u32;
    let f = run(e, json!({"cmd":"rect","from":[0.0, y, 0.0],"to":[1.0, y + 1.0, 0.0]}))["face"].as_u64().unwrap();
    let up = e.model.normal(f as _).z > 0.0;
    run(e, json!({"cmd":"pushpull","face":f,"distance": if up { 1.0 } else { -1.0 }}));
    run(e, json!({"cmd":"end_group"}));
    e.model.faces.iter().filter(|(_, f)| f.group == Some(g)).map(|(k, _)| *k).collect()
}

/// Run on a thread with an ordinary (2 MB) stack, as the bridge's command threads have.
fn on_normal_stack<F: FnOnce() + Send + 'static>(f: F) {
    std::thread::Builder::new().stack_size(2 << 20).spawn(f).unwrap().join().unwrap();
}

#[test]
fn round_corner_far_from_the_origin_answers_and_does_not_abort() {
    on_normal_stack(|| {
        for y in [5e7, 1e8, 9.9e8] {
            for (mode, segs) in [("round", 8), ("round", 1), ("corner_only", 8), ("chamfer", 1)] {
                let mut e = Engine::new();
                let faces = far_cube(&mut e, y);
                let t = Instant::now();
                let r = agent(&mut e, json!({"cmd":"round_corner","faces":faces,"radius":0.2,"segments":segs,"mode":mode}));
                eprintln!("y={y} {mode} {segs}: {:?} ok={}", t.elapsed(), r["ok"]);
                assert!(t.elapsed() < Duration::from_secs(30));
                if r["ok"] == true {
                    // a correct result: the rounded cube is a little smaller than 1 m3
                    let g = e.model.groups.keys().next().copied().unwrap();
                    let v = e.exec_json(&json!({"cmd":"volume","id":g}).to_string());
                    if v["solid"] == true && mode != "corner_only" {
                        let vol = v["volume"].as_f64().unwrap();
                        assert!(vol < 1.0 && vol > 0.7, "volume {vol} at y={y} {mode}");
                    }
                } else {
                    assert!(r["error"].is_string());
                }
            }
        }
    });
}

fn grid(e: &mut Engine, side: usize) -> Vec<u64> {
    let quads: Vec<Value> = (0..side * side)
        .map(|k| {
            let (x, y) = ((k % side) as f64, (k / side) as f64);
            json!([[x, y, 0], [x + 1.0, y, 0], [x + 1.0, y + 1.0, 0], [x, y + 1.0, 0]])
        })
        .collect();
    for chunk in quads.chunks(5000) {
        run(e, json!({"cmd": "polygons", "items": chunk}));
    }
    e.model.faces.keys().map(|k| *k as u64).collect()
}

#[test]
fn twisting_a_big_sheet_finishes_well_inside_the_clock() {
    let mut e = Engine::new();
    let ids = grid(&mut e, 160);
    assert_eq!(ids.len(), 25_600);
    let t = Instant::now();
    let r = e.exec_json(&json!({"cmd": "deform", "ids": ids, "kind": "twist", "axis": "x", "angle": 5}).to_string());
    eprintln!("twist of 25,600 faces: {:?} {}", t.elapsed(), &r.to_string()[..200.min(r.to_string().len())]);
    assert_eq!(r["ok"], true, "{r}");
    assert!(t.elapsed() < Duration::from_secs(5), "took {:?}", t.elapsed());
}

#[test]
fn round_corner_at_its_caps_is_refused_up_front_and_quickly() {
    let mut e = Engine::new();
    let n = 1990;
    run(&mut e, json!({"cmd":"begin_group","name":"Prism"}));
    let pts: Vec<Value> = (0..n)
        .map(|i| {
            let a = i as f64 / n as f64 * std::f64::consts::TAU;
            json!([a.cos() * 10.0, a.sin() * 10.0, 0.0])
        })
        .collect();
    let f = run(&mut e, json!({"cmd":"polygon","points":pts}))["face"].as_u64().unwrap();
    let up = e.model.normal(f as _).z > 0.0;
    run(&mut e, json!({"cmd":"pushpull","face":f,"distance": if up { 1.0 } else { -1.0 }}));
    run(&mut e, json!({"cmd":"end_group"}));
    let caps: Vec<u32> = e.model.faces.iter().filter(|(_, f)| f.outer.len() == n).map(|(k, _)| *k).collect();
    assert_eq!(caps.len(), 2);
    let t = Instant::now();
    let r = agent(&mut e, json!({"cmd":"round_corner","faces":caps,"radius":0.0005,"segments":32}));
    let took = t.elapsed();
    eprintln!("round_corner at caps, agent: refused in {took:?}: {}", r["error"]);
    assert_eq!(r["ok"], false);
    assert!(r["error"].as_str().unwrap().contains("the most for one call"), "{r}");
    assert!(took < Duration::from_secs(2), "took {took:?}: the refusal must come before the pieces are built");
}

#[test]
fn the_no_blender_message_is_short_and_one_line() {
    let long = format!("/nonexistent/\nINJECT\u{1b}[31m{}", "A".repeat(5000));
    let m = sketchcraft::blender::not_found_message(Some(&long));
    assert!(m.chars().count() < 450, "{} characters", m.chars().count());
    assert!(!m.chars().any(|c| c.is_control()), "control characters in {m:?}");
    assert!(m.contains("There's no Blender at /nonexistent/ INJECT"), "{m}");
}

fn railing_posts(e: &mut Engine, posts: usize) -> (Value, Duration) {
    let len = posts as f64 - 1.0;
    let t = Instant::now();
    let r = agent(e, json!({"cmd":"railing","path":[[0, 0, 0], [len, 0, 0]],"post_spacing":1.0,"baluster_spacing":0.0}));
    (r, t.elapsed())
}

#[test]
fn a_railing_at_its_part_cap_finishes_well_inside_the_clock() {
    let mut e = Engine::new();
    let n = sketchcraft::assemblies::MAX_RAIL_PARTS;
    let (r, took) = railing_posts(&mut e, n - 5);
    eprintln!("railing of {} posts: {took:?}", n - 5);
    assert_eq!(r["ok"], true, "{r}");
    let limit = if cfg!(debug_assertions) { 20 } else { 3 };
    assert!(took < Duration::from_secs(limit), "took {took:?}");
}

#[test]
fn a_railing_costs_about_the_same_per_part_at_any_size() {
    let mut e = Engine::new();
    let (_, small) = railing_posts(&mut e, 200);
    let mut e = Engine::new();
    let (r, big) = railing_posts(&mut e, 800);
    assert_eq!(r["ok"], true, "{r}");
    eprintln!("200 posts {small:?}, 800 posts {big:?}");
    // four times the parts: linear is about 4x, quadratic about 16x
    assert!(big.as_secs_f64() < small.as_secs_f64().max(0.02) * 9.0, "200 posts {small:?}, 800 posts {big:?}");
}

/// An n-gon prism group (radius 10, 1 m tall): its group id, its two caps, and its side faces.
fn prism(e: &mut Engine, n: usize, r: f64) -> (u32, Vec<u32>, Vec<u32>) {
    let g = run(e, json!({"cmd":"begin_group","name":"Prism"}))["group"].as_u64().unwrap() as u32;
    let pts: Vec<Value> = (0..n)
        .map(|i| {
            let a = i as f64 / n as f64 * std::f64::consts::TAU;
            json!([a.cos() * r, a.sin() * r, 0.0])
        })
        .collect();
    let f = run(e, json!({"cmd":"polygon","points":pts}))["face"].as_u64().unwrap();
    let up = e.model.normal(f as _).z > 0.0;
    run(e, json!({"cmd":"pushpull","face":f,"distance": if up { 1.0 } else { -1.0 }}));
    run(e, json!({"cmd":"end_group"}));
    let all: Vec<(u32, usize)> = e.model.faces.iter().filter(|(_, f)| f.group == Some(g)).map(|(k, f)| (*k, f.outer.len())).collect();
    let caps = all.iter().filter(|(_, l)| *l == n).map(|x| x.0).collect();
    let sides = all.iter().filter(|(_, l)| *l != n).map(|x| x.0).collect();
    (g, caps, sides)
}

fn refused_fast(e: &mut Engine, person: bool, v: Value, what: &str) {
    let t = Instant::now();
    let r = if person { e.exec_json(&v.to_string()) } else { agent(e, v) };
    let took = t.elapsed();
    eprintln!("{what}: {took:?}: {}", r["error"]);
    assert_eq!(r["ok"], false, "{what}: {r}");
    assert!(r["error"].as_str().unwrap().contains("the most for one call"), "{what}: {r}");
    // refused before any piece is built: a scan of the model's faces, nothing more
    assert!(took < Duration::from_millis(500), "{what}: took {took:?}");
}

#[test]
fn round_corner_counts_the_solid_it_cuts_and_low_segment_counts() {
    let mut e = Engine::new();
    let (_, caps, sides) = prism(&mut e, 1990, 10.0);
    // low segment counts, both caps and one cap: what got through the cutter-only estimate
    for segs in [1, 2, 8] {
        refused_fast(&mut e, false, json!({"cmd":"round_corner","faces":caps,"radius":0.0005,"segments":segs}), &format!("agent, both caps, {segs} segments"));
    }
    refused_fast(&mut e, false, json!({"cmd":"round_corner","faces":caps,"radius":0.0005,"mode":"chamfer"}), "agent, chamfer");
    refused_fast(&mut e, false, json!({"cmd":"round_corner","faces":caps[..1],"radius":0.0005,"segments":8}), "agent, one cap");
    // a few side faces, which count as only a few edges
    refused_fast(&mut e, false, json!({"cmd":"round_corner","faces":sides[..30],"radius":0.0005,"segments":8}), "agent, 30 side faces");
    // the person's own call too
    refused_fast(&mut e, true, json!({"cmd":"round_corner","faces":caps,"radius":0.0005,"segments":8}), "person, both caps");
    let (_, caps, _) = prism(&mut e, 1000, 10.0);
    for segs in [4, 32] {
        refused_fast(&mut e, true, json!({"cmd":"round_corner","faces":caps,"radius":0.0005,"segments":segs}), &format!("person, 1000-gon, {segs} segments"));
    }
}

#[test]
fn round_corner_still_rounds_an_ordinary_box_and_a_cylinder_rim() {
    let mut e = Engine::new();
    let g = run(&mut e, json!({"cmd":"begin_group","name":"Box"}))["group"].as_u64().unwrap() as u32;
    let f = run(&mut e, json!({"cmd":"rect","from":[0, 0, 0],"to":[2, 2, 0]}))["face"].as_u64().unwrap();
    let up = e.model.normal(f as _).z > 0.0;
    run(&mut e, json!({"cmd":"pushpull","face":f,"distance": if up { 1.0 } else { -1.0 }}));
    run(&mut e, json!({"cmd":"end_group"}));
    let edges: Vec<u32> = e.model.edges.iter().filter(|(_, x)| x.group == Some(g)).map(|(k, _)| *k).collect();
    let r = agent(&mut e, json!({"cmd":"round_corner","edges":edges,"radius":0.1,"segments":8}));
    assert_eq!(r["ok"], true, "{r}");
    // a 64-sided cylinder, both rims, as an agent and as the person
    for person in [false, true] {
        let mut e = Engine::new();
        let (_, caps, _) = prism(&mut e, 64, 1.0);
        let v = json!({"cmd":"round_corner","faces":caps,"radius":0.05,"segments":4});
        let t = Instant::now();
        let r = if person { e.exec_json(&v.to_string()) } else { agent(&mut e, v) };
        assert_eq!(r["ok"], true, "person={person}: {r}");
        eprintln!("64-gon cylinder rims, person={person}: {:?}", t.elapsed());
    }
}

#[test]
fn long_stairs_with_both_railings_and_their_rebuild_finish_inside_the_clock() {
    let mut e = Engine::new();
    let t = Instant::now();
    let r = agent(&mut e, json!({"cmd":"stairs","at":[0, 0, 0],"rise":36.0,"width":1.0,"tread":0.28,"railing":"both"}));
    let took = t.elapsed();
    eprintln!("stairs, both railings: {took:?}: {}", r["error"]);
    assert_eq!(r["ok"], true, "{r}");
    let limit = if cfg!(debug_assertions) { 20 } else { 3 };
    assert!(took < Duration::from_secs(limit), "took {took:?}");
}
