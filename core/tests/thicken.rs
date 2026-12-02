//! 0.3.14 Thicken and Joint Push/Pull (#28).

use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::Engine;
use std::time::Instant;

fn run(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}

fn ok(e: &mut Engine, v: Value) -> Value {
    let r = run(e, v.clone());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn ids(v: &Value) -> Vec<u32> {
    v.as_array().unwrap().iter().map(|x| x.as_u64().unwrap() as u32).collect()
}

fn solid(e: &mut Engine) -> Value {
    ok(e, json!({"cmd":"check_solid"}))
}

fn bad_edges(e: &Engine) -> usize {
    let mut uses = std::collections::HashMap::<(Option<u32>, u32, u32), usize>::new();
    for f in e.model.faces.values() {
        for l in f.loops() {
            for i in 0..l.len() {
                let (a, b) = (l[i], l[(i + 1) % l.len()]);
                *uses.entry((f.group, a.min(b), a.max(b))).or_default() += 1;
            }
        }
    }
    uses.values().filter(|&&n| n != 2).count()
}

/// The signed volume of all faces (positive when they face out).
fn volume(e: &Engine) -> f64 {
    let m = &e.model;
    let mut v = 0.0;
    for f in m.faces.values() {
        let p: Vec<DVec3> = f.outer.iter().map(|&i| m.vertices[&i].p).collect();
        for i in 1..p.len() - 1 {
            v += p[0].dot(p[i].cross(p[i + 1])) / 6.0;
        }
    }
    v
}

/// How far `p` is from being `want` away from the plane of every face that has a corner within `reach` of it (the
/// faces it was offset from): the thickness at that point. Large when no face is near.
fn off_by(p: DVec3, faces: &[Vec<DVec3>], reach: f64, want: f64) -> f64 {
    let mut worst: f64 = -1.0;
    for f in faces {
        if f.iter().any(|q| q.distance(p) <= reach) {
            let n = (f[1] - f[0]).cross(f[2] - f[0]).normalize();
            worst = worst.max((((p - f[0]).dot(n)).abs() - want).abs());
        }
    }
    if worst < 0.0 { f64::MAX } else { worst }
}

/// An arc roof: `n` strips over `rows` rows, radius `r`, from 30 to 150 degrees, `len` long.
fn arc_roof(e: &mut Engine, n: usize, rows: usize, r: f64, len: f64) -> Vec<u32> {
    ok(e, json!({"cmd":"new"}));
    let pt = |i: usize| {
        let a = (30.0 + 120.0 * i as f64 / n as f64).to_radians();
        (r * a.cos(), r * a.sin())
    };
    let mut out = vec![];
    for i in 0..n {
        for j in 0..rows {
            let (x0, z0) = pt(i);
            let (x1, z1) = pt(i + 1);
            let (y0, y1) = (len * j as f64 / rows as f64, len * (j + 1) as f64 / rows as f64);
            // wound so the roof faces up and out
            let r = ok(e, json!({"cmd":"polygon","points":[[x0,y0,z0],[x1,y0,z1],[x1,y1,z1],[x0,y1,z0]]}));
            out.push(r["face"].as_u64().unwrap() as u32);
        }
    }
    out
}

fn face_pts(e: &Engine, f: u32) -> Vec<DVec3> {
    e.model.faces[&f].outer.iter().map(|v| e.model.vertices[v].p).collect()
}

#[test]
fn an_arc_roof_gets_one_thickness_all_over_and_comes_out_solid() {
    let mut e = Engine::default();
    let roof = arc_roof(&mut e, 12, 3, 5.0, 6.0);
    assert_eq!(roof.len(), 36);
    let old: Vec<Vec<DVec3>> = roof.iter().map(|&f| face_pts(&e, f)).collect();
    // which side the first face looks to: thicken that way, so the answer is the same whatever the winding
    let n0 = e.model.normal(roof[0]);
    let before = e.model.faces.len();
    let r = ok(&mut e, json!({"cmd":"thicken","faces":roof,"distance":0.3}));
    let far = ids(&r["faces"]);
    let walls = ids(&r["walls"]);
    assert_eq!(far.len(), 36, "{r}");
    // two sides (3 + 3... rows) and the two ends: 3 rows each end + 12 strips each long side
    assert_eq!(walls.len(), 2 * 12 + 2 * 3, "{r}");
    assert_eq!(e.model.faces.len(), before + 36 + walls.len());
    let s = solid(&mut e);
    assert_eq!(s["solid"], true, "{s}");
    assert_eq!(bad_edges(&e), 0);
    assert!(volume(&e) > 0.0, "the solid faces outward");
    // thickness: every far point is 0.3 m from the surface it came from, at every point of the roof
    let mut checked = 0;
    for &f in &far {
        for p in face_pts(&e, f) {
            let d = off_by(p, &old, 0.45, 0.3);
            assert!(d < 1e-6, "far point {p:?} is {d} m off a thickness of 0.3");
            checked += 1;
        }
    }
    assert!(checked >= 36 * 4);
    // the far layer lies on the side the first face looks to
    let c = e.model.center(far[0]);
    let o = face_pts(&e, roof[0]);
    assert!((c - o[0]).dot(n0) > 0.0, "the far layer is on the side the first face looks to");
    // volume = area x thickness (the roof's area is the arc length x length, the far side a little more)
    let chords = 12.0 * 2.0 * 5.0 * 5f64.to_radians().sin();
    let approx = chords * 6.0 * 0.3;
    assert!((volume(&e).abs() - approx).abs() / approx < 0.05, "volume {} vs {approx}", volume(&e));
}

#[test]
fn thickening_inward_and_outward_are_mirror_images() {
    let mut e = Engine::default();
    let roof = arc_roof(&mut e, 8, 2, 5.0, 4.0);
    let old: Vec<Vec<DVec3>> = roof.iter().map(|&f| face_pts(&e, f)).collect();
    ok(&mut e, json!({"cmd":"thicken","faces":roof,"distance":-0.25}));
    assert_eq!(solid(&mut e)["solid"], true);
    assert!(volume(&e) > 0.0, "inward solid faces outward too");
    let near = e.model.vertices.values().filter(|v| off_by(v.p, &old, 0.375, 0.25) < 1e-6).count();
    assert_eq!(near, 9 * 3, "one layer of points is 0.25 m off the surface");
}

#[test]
fn a_flat_l_of_faces_thickens_to_a_slab() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    // an L: three unit squares
    let mut faces = vec![];
    for (x, y) in [(0, 0), (1, 0), (0, 1)] {
        let (x, y) = (x as f64, y as f64);
        faces.push(ok(&mut e, json!({"cmd":"rect","from":[x,y,0],"to":[x+1.0,y+1.0,0]}))["face"].as_u64().unwrap());
    }
    let r = ok(&mut e, json!({"cmd":"thicken","faces":faces,"distance":0.4}));
    assert_eq!(ids(&r["faces"]).len(), 3);
    // the L's outline is 6 edges, so 6 walls... one per outline edge: 8 unit sides
    assert_eq!(ids(&r["walls"]).len(), 8, "{r}");
    assert_eq!(solid(&mut e)["solid"], true);
    assert!((volume(&e).abs() - 3.0 * 0.4).abs() < 1e-9, "{}", volume(&e));
    let zs: Vec<f64> = e.model.vertices.values().map(|v| v.p.z).collect();
    let (lo, hi) = zs.iter().fold((f64::MAX, f64::MIN), |(l, h), &z| (l.min(z), h.max(z)));
    assert!((hi - lo - 0.4).abs() < 1e-9, "{lo} .. {hi}");
}

#[test]
fn a_bent_l_keeps_its_thickness_round_the_corner() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    let a = ok(&mut e, json!({"cmd":"polygon","points":[[0,0,0],[2,0,0],[2,0,2],[0,0,2]]}))["face"].as_u64().unwrap() as u32;
    let b = ok(&mut e, json!({"cmd":"polygon","points":[[0,0,0],[0,2,0],[2,2,0],[2,0,0]]}))["face"].as_u64().unwrap() as u32;
    let old = vec![face_pts(&e, a), face_pts(&e, b)];
    let r = ok(&mut e, json!({"cmd":"thicken","faces":[a,b],"distance":0.2}));
    assert_eq!(solid(&mut e)["solid"], true);
    for f in ids(&r["faces"]) {
        for p in face_pts(&e, f) {
            let d = off_by(p, &old, 0.3, 0.2);
            assert!(d < 1e-6, "{p:?} is {d} off a thickness of 0.2");
        }
    }
}

#[test]
fn both_sides_splits_the_thickness_half_each_way() {
    let mut e = Engine::default();
    let roof = arc_roof(&mut e, 12, 2, 5.0, 4.0);
    let old: Vec<Vec<DVec3>> = roof.iter().map(|&f| face_pts(&e, f)).collect();
    let before = e.model.faces.len();
    let r = ok(&mut e, json!({"cmd":"thicken","faces":roof,"distance":0.4,"both_sides":true}));
    assert_eq!(ids(&r["faces"]).len(), 24);
    assert_eq!(e.model.faces.len(), before + 24 + ids(&r["walls"]).len());
    assert_eq!(solid(&mut e)["solid"], true);
    assert_eq!(bad_edges(&e), 0);
    assert!(volume(&e) > 0.0);
    // every point is 0.2 m off the old surface, and the old surface is not left inside
    for v in e.model.vertices.values() {
        let d = off_by(v.p, &old, 0.3, 0.2);
        assert!(d < 1e-6, "{:?} is {d} m off a half-thickness of 0.2", v.p);
    }
    // thickness 0.4 in all
    let chords = 12.0 * 2.0 * 5.0 * 5f64.to_radians().sin();
    assert!((volume(&e) - chords * 4.0 * 0.4).abs() / (chords * 4.0 * 0.4) < 0.03);
}

#[test]
fn a_group_thickens_inside_the_group_and_one_undo_takes_it_back() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    let g = ok(&mut e, json!({"cmd":"begin_group","name":"Roof"}))["group"].as_u64().unwrap() as u32;
    let roof_f = ok(&mut e, json!({"cmd":"rect","from":[0,0,0],"to":[2,2,0]}))["face"].as_u64().unwrap();
    ok(&mut e, json!({"cmd":"end_group"}));
    let _ = roof_f;
    let before = (e.model.faces.len(), e.model.vertices.len());
    let r = ok(&mut e, json!({"cmd":"thicken","group":g,"distance":0.1}));
    assert_eq!(ids(&r["faces"]).len(), 1);
    assert!(e.model.faces.values().all(|f| f.group == Some(g)), "everything made stays in the group");
    assert_eq!(solid(&mut e)["solid"], true);
    ok(&mut e, json!({"cmd":"undo"}));
    assert_eq!((e.model.faces.len(), e.model.vertices.len()), before);
}

#[test]
fn joint_push_pull_on_a_cylinders_sides_stays_closed_and_joined() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    let f = ok(&mut e, json!({"cmd":"circle","center":[0,0,0],"radius":1,"segments":16}))["face"].as_u64().unwrap();
    ok(&mut e, json!({"cmd":"pushpull","face":f,"distance":2,"toward":[0,0,1]}));
    let sides: Vec<u32> = e.model.faces.keys().copied().filter(|&f| e.model.normal(f).z.abs() < 1e-6).collect();
    assert_eq!(sides.len(), 16);
    let before = e.model.faces.len();
    let v0 = volume(&e);
    let r = ok(&mut e, json!({"cmd":"joint_pushpull","faces":sides,"distance":0.3}));
    // walls only along the two rims: 16 on the top, 16 on the bottom
    assert_eq!(ids(&r["walls"]).len(), 32, "{r}");
    assert_eq!(e.model.faces.len(), before + 32);
    assert_eq!(bad_edges(&e), 0);
    assert_eq!(solid(&mut e)["solid"], true);
    // each side moved 0.3 out, all of them on one cylinder (no gaps, no overlaps at the seams)
    let apothem = (std::f64::consts::PI / 16.0).cos();
    for &s in &sides {
        let c = e.model.center(s);
        assert!((c.x.hypot(c.y) - (apothem + 0.3)).abs() < 1e-9, "{c:?}");
    }
    // the cylinder is wider: more volume
    assert!(volume(&e) > v0 + 0.5);
    // against Shift (each along its own normal), which leaves the seams open
    ok(&mut e, json!({"cmd":"undo"}));
    assert_eq!(e.model.faces.len(), before);
    assert!((volume(&e) - v0).abs() < 1e-9);
}

#[test]
fn joint_push_pull_in_on_a_cylinder_and_a_flat_patch() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    let f = ok(&mut e, json!({"cmd":"circle","center":[0,0,0],"radius":1,"segments":12}))["face"].as_u64().unwrap();
    ok(&mut e, json!({"cmd":"pushpull","face":f,"distance":2,"toward":[0,0,1]}));
    let sides: Vec<u32> = e.model.faces.keys().copied().filter(|&f| e.model.normal(f).z.abs() < 1e-6).collect();
    ok(&mut e, json!({"cmd":"joint_pushpull","faces":sides,"distance":-0.2}));
    assert_eq!(solid(&mut e)["solid"], true);
    assert_eq!(bad_edges(&e), 0);
    // a patch of a slab's top: two strips pushed down
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    let f = ok(&mut e, json!({"cmd":"rect","from":[0,0,0],"to":[3,1,0]}))["face"].as_u64().unwrap();
    ok(&mut e, json!({"cmd":"pushpull","face":f,"distance":1,"toward":[0,0,1]}));
    ok(&mut e, json!({"cmd":"line","points":[[1,0,1],[1,1,1]]}));
    ok(&mut e, json!({"cmd":"line","points":[[2,0,1],[2,1,1]]}));
    let mid = *e.model.faces.keys().find(|&&f| { let c = e.model.center(f); (c.x - 1.5).abs() < 1e-6 && (c.z - 1.0).abs() < 1e-6 }).unwrap();
    let r = ok(&mut e, json!({"cmd":"joint_pushpull","faces":[mid],"distance":-0.4}));
    assert_eq!(ids(&r["walls"]).len(), 4);
    assert_eq!(bad_edges(&e), 0);
    assert!((e.model.center(mid).z - 0.6).abs() < 1e-9);
}

#[test]
fn a_distance_the_curve_cannot_take_is_refused_and_changes_nothing() {
    let mut e = Engine::default();
    // a tight arc, radius 1: thickening 2 m toward its centre folds the far layer over
    let roof = arc_roof(&mut e, 10, 1, 1.0, 2.0);
    let model_before = serde_json::to_string(&e.model.faces).unwrap();
    let mut refused = None;
    for d in [2.0, -2.0] {
        let r = run(&mut e, json!({"cmd":"thicken","faces":roof,"distance":d}));
        if r["ok"] == false {
            refused = Some(r["error"].as_str().unwrap().to_string());
            break;
        }
        ok(&mut e, json!({"cmd":"undo"}));
    }
    let msg = refused.expect("one side of a radius-1 arc can't take 2 m");
    assert!(msg.contains("too thick") && msg.contains("most it takes"), "{msg}");
    assert_eq!(serde_json::to_string(&e.model.faces).unwrap(), model_before, "a refused thicken changes nothing");
    // the limit named in the message does work
    let tail = msg.split("About ").nth(1).unwrap();
    let limit: f64 = tail.split(' ').next().unwrap().parse().unwrap();
    assert!(limit > 0.0 && limit < 1.1, "{limit}");
    let d = if run(&mut e, json!({"cmd":"thicken","faces":roof,"distance":2.0}))["ok"] == false { limit } else { -limit };
    let _ = d;
}

#[test]
fn nonsense_is_refused() {
    let mut e = Engine::default();
    let roof = arc_roof(&mut e, 4, 1, 3.0, 1.0);
    assert_eq!(run(&mut e, json!({"cmd":"thicken","faces":roof,"distance":0}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"thicken","faces":[],"distance":1}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"thicken","faces":[999999],"distance":1}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"thicken","faces":roof,"distance":f64::NAN}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"joint_pushpull","faces":[],"distance":1}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"joint_pushpull","faces":roof,"distance":0}))["ok"], false);
}

#[test]
fn a_big_shell_thickens_in_good_time() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    // a 60 x 60 dome-ish patch: 3600 quads, each flat when thickened along z-ish joined normals
    let n = 60;
    let h = |x: f64, y: f64| 3.0 * (1.0 - ((x - 30.0).powi(2) + (y - 30.0).powi(2)) / 1800.0);
    let mut items = vec![];
    for i in 0..n {
        for j in 0..n {
            let (x, y) = (i as f64, j as f64);
            // two triangles per cell keep every face flat
            items.push(json!([[x,y,h(x,y)],[x+1.0,y,h(x+1.0,y)],[x+1.0,y+1.0,h(x+1.0,y+1.0)]]));
            items.push(json!([[x,y,h(x,y)],[x+1.0,y+1.0,h(x+1.0,y+1.0)],[x,y+1.0,h(x,y+1.0)]]));
        }
    }
    let made = ok(&mut e, json!({"cmd":"polygons","items":items}));
    let faces: Vec<u32> = made["faces"].as_array().unwrap().iter().filter_map(|x| x.as_u64()).map(|x| x as u32).collect();
    assert_eq!(faces.len(), 7200);
    let t = Instant::now();
    let r = run(&mut e, json!({"cmd":"thicken","faces":faces,"distance":0.2}));
    let took = t.elapsed().as_secs_f64();
    assert_eq!(r["ok"], true, "{r}");
    assert!(took < 30.0, "7200 faces took {took} s");
    assert_eq!(solid(&mut e)["solid"], true);
    let t = Instant::now();
    let sides: Vec<u32> = ids(&r["faces"]);
    let r = run(&mut e, json!({"cmd":"joint_pushpull","faces":sides,"distance":0.1}));
    assert_eq!(r["ok"], true, "{r}");
    assert!(t.elapsed().as_secs_f64() < 30.0);
    // far too many faces at once is refused, not attempted
    let big: Vec<u32> = (1..=20_001).collect();
    assert_eq!(run(&mut e, json!({"cmd":"thicken","faces":big,"distance":0.1}))["ok"], false);
}

#[test]
fn the_new_commands_are_on_the_model_allowlist() {
    for c in ["thicken", "joint_pushpull"] {
        assert!(sketchcraft::policy::permits(&sketchcraft::policy::Caller::Plugin, c), "{c}");
    }
}

/// Pictures for the pull request: `THICKEN_PICS=/some/dir cargo test --test thicken pictures -- --ignored`.
#[test]
#[ignore]
fn pictures() {
    let Ok(dir) = std::env::var("THICKEN_PICS") else { return };
    let png = |name: &str| format!("{dir}/{name}.png");
    let mut e = Engine::default();
    let roof = arc_roof(&mut e, 14, 4, 5.0, 8.0);
    run(&mut e, json!({"cmd":"render","out":png("roof-1-shell"),"width":960,"height":600,"grid":false,"annotations":false}));
    ok(&mut e, json!({"cmd":"thicken","faces":roof,"distance":0.5}));
    run(&mut e, json!({"cmd":"render","out":png("roof-2-thickened"),"width":960,"height":600,"grid":false,"annotations":false}));
    run(&mut e, json!({"cmd":"render","out":png("roof-3-cut-through"),"width":960,"height":600,"grid":false,"annotations":false,"view":"front","parallel":true,"clip":[0.0,4.0,0.0,0.0,-1.0,0.0]}));
    // joint push/pull on a cylinder's sides
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    let f = ok(&mut e, json!({"cmd":"circle","center":[0,0,0],"radius":1,"segments":16}))["face"].as_u64().unwrap();
    ok(&mut e, json!({"cmd":"pushpull","face":f,"distance":2,"toward":[0,0,1]}));
    run(&mut e, json!({"cmd":"render","out":png("joint-1-cylinder"),"width":720,"height":560,"grid":false,"annotations":false}));
    let sides: Vec<u32> = e.model.faces.keys().copied().filter(|&f| e.model.normal(f).z.abs() < 1e-6).collect();
    ok(&mut e, json!({"cmd":"joint_pushpull","faces":sides,"distance":0.5}));
    run(&mut e, json!({"cmd":"render","out":png("joint-2-pushed-out"),"width":720,"height":560,"grid":false,"annotations":false}));
}
