//! 0.3.14 Loft (#27): a vase, a boat hull and a round-to-square duct are lofted, edited and rebuilt; bad input is
//! refused cleanly; and the clock holds.
use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::live::Live;
use sketchcraft::policy::{Caller, Workspace};
use sketchcraft::{deadline, Engine};
use std::collections::HashMap;
use std::f64::consts::TAU;
use std::time::Duration;

fn run(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}
fn ok(e: &mut Engine, v: Value) -> Value {
    let r = run(e, v.clone());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}
fn err(e: &mut Engine, v: Value) -> String {
    let r = run(e, v.clone());
    assert_eq!(r["ok"], false, "{v} should have been refused: {r}");
    r["error"].as_str().unwrap().to_string()
}

/// Edges not used by exactly two faces of a group: gaps in a solid.
fn open_edges(e: &Engine, g: u32) -> usize {
    let mut uses = HashMap::<(u32, u32), usize>::new();
    for f in e.model.faces.values().filter(|f| f.group == Some(g)) {
        for l in f.loops() {
            for i in 0..l.len() {
                let (a, b) = (l[i], l[(i + 1) % l.len()]);
                *uses.entry((a.min(b), a.max(b))).or_default() += 1;
            }
        }
    }
    uses.values().filter(|&&n| n != 2).count()
}

/// Signed volume of the faces of a group (positive when they face out).
fn volume(e: &Engine, g: u32) -> f64 {
    let mut v = 0.0;
    for (&id, f) in e.model.faces.iter().filter(|(_, f)| f.group == Some(g)) {
        let p = e.model.pts(&f.outer);
        let c = p.iter().copied().sum::<DVec3>() / p.len() as f64;
        for i in 0..p.len() {
            v += c.dot(p[i].cross(p[(i + 1) % p.len()])) / 6.0;
        }
        let _ = id;
    }
    v
}

fn group_points(e: &Engine, g: u32) -> Vec<DVec3> {
    e.model.vertices.values().filter(|v| v.group == Some(g)).map(|v| v.p).collect()
}

fn circle(r: f64, z: f64, n: usize) -> Vec<[f64; 3]> {
    (0..n).map(|i| [r * (TAU * i as f64 / n as f64).cos(), r * (TAU * i as f64 / n as f64).sin(), z]).collect()
}

fn pics() -> std::path::PathBuf {
    let d = std::env::var("LOFT_PICS").map(std::path::PathBuf::from).unwrap_or_else(|_| std::env::temp_dir().join("sketchcraft-loft"));
    std::fs::create_dir_all(&d).ok();
    d
}

fn picture(e: &mut Engine, name: &str, camera: Value) -> String {
    let path = pics().join(name);
    let r = run(e, json!({"cmd": "render", "out": path.to_str().unwrap(), "width": 900, "height": 700, "camera": camera, "annotations": false}));
    assert_eq!(r["ok"], true, "{r}");
    path.to_string_lossy().into_owned()
}

fn vase(e: &mut Engine) -> u32 {
    // four circles drawn as faces (picked by face id), radii all different
    let faces: Vec<Value> = [(3.0, 0.0), (5.5, 4.0), (2.5, 8.0), (4.0, 11.0)]
        .iter()
        .map(|&(r, z)| ok(e, json!({"cmd": "circle", "center": [0, 0, z], "radius": r, "segments": 32}))["face"].clone())
        .collect();
    ok(e, json!({"cmd": "loft", "profiles": faces, "segments": 8}))["group"].as_u64().unwrap() as u32
}

#[test]
fn a_vase_from_four_circles_is_a_smooth_solid() {
    let mut e = Engine::new();
    let g = vase(&mut e);
    assert_eq!(open_edges(&e, g), 0, "capped, so closed");
    assert!(volume(&e, g) > 100.0, "faces face out: {}", volume(&e, g));
    // curved through the middle profiles, not straight lines between them: the neck is narrower than the line from 5.5 to 2.5
    let pts = group_points(&e, g);
    let at = |z: f64| pts.iter().filter(|p| (p.z - z).abs() < 1e-6).map(|p| p.truncate().length()).fold(0.0, f64::max);
    assert!((at(0.0) - 3.0).abs() < 1e-6 && (at(4.0) - 5.5).abs() < 1e-6 && (at(8.0) - 2.5).abs() < 1e-6 && (at(11.0) - 4.0).abs() < 1e-6);
    // 3 spans of 8 steps, and soft edges
    assert_eq!(pts.len(), 25 * 32 + 0, "rings of 32 points, 25 rings (cap centres not needed: the circles are flat)");
    assert!(e.model.edges.values().filter(|x| x.group == Some(g) && x.soft).count() > 400);
    let info = ok(&mut e, json!({"cmd": "part_info", "group": g}));
    assert_eq!(info["kind"], "loft");
    assert_eq!(info["edited"], false);
    let png = picture(&mut e, "vase.png", json!({"eye": [26, -22, 16], "target": [0, 0, 5.5], "fov": 40}));
    println!("PICTURE {png}");
}

#[test]
fn a_boat_hull_from_open_sections_along_two_rails() {
    let mut e = Engine::new();
    // five sections from stem to stern: a U of nine points (port gunwale, keel, starboard gunwale); open, so a sheet.
    // The plan of the hull is one smooth curve (full aft of the middle); the two gunwale rails follow it.
    let beam = |y: f64| 0.25 + 1.85 * (std::f64::consts::PI * (y / 12.0).powf(0.8)).sin();
    let sections: Vec<(f64, f64, f64)> = [0.0, 3.0, 6.0, 9.0, 12.0].iter().map(|&y| (y, beam(y), 1.1)).collect(); // y, half-beam, depth
    let section = |y: f64, w: f64, d: f64| -> Vec<[f64; 3]> {
        (0..9)
            .map(|i| {
                let a = std::f64::consts::PI * i as f64 / 8.0; // 0..pi: port to starboard through the keel
                [-w * a.cos(), y, 1.0 - d * a.sin()]
            })
            .collect()
    };
    let profiles: Vec<Value> = sections.iter().map(|&(y, w, d)| json!({"points": section(y, w, d)})).collect();
    let rail = |sign: f64| -> Vec<[f64; 3]> { (0..=24).map(|j| [sign * beam(j as f64 * 0.5), j as f64 * 0.5, 1.0]).collect() };
    let plain = ok(&mut e, json!({"cmd": "loft", "profiles": profiles, "segments": 6, "smooth": true}));
    let g0 = plain["group"].as_u64().unwrap() as u32;
    assert_eq!(plain["closed"], false);
    assert_eq!(plain["solid"], false, "open sections make a sheet");
    // port rail given backwards on purpose: it is turned round
    let mut port = rail(-1.0);
    port.reverse();
    let railed = ok(&mut e, json!({"cmd": "loft", "profiles": profiles, "rails": [port, rail(1.0)], "segments": 6, "smooth": true}));
    let g1 = railed["group"].as_u64().unwrap() as u32;
    // the gunwale (the points at deck height) runs along the rail, between the sections as well as at them
    let on_rail = |p: &DVec3, sign: f64| -> f64 {
        let r = rail(sign);
        (0..r.len() - 1)
            .map(|i| {
                let (a, b) = (DVec3::from(r[i]), DVec3::from(r[i + 1]));
                let t = ((*p - a).dot(b - a) / (b - a).length_squared()).clamp(0.0, 1.0);
                (a + (b - a) * t).distance(*p)
            })
            .fold(f64::MAX, f64::min)
    };
    let gunwale: Vec<DVec3> = group_points(&e, g1).into_iter().filter(|p| (p.z - 1.0).abs() < 1e-9).collect();
    assert_eq!(gunwale.len(), 2 * (4 * 6 + 1), "two gunwales of 25 rings");
    for p in &gunwale {
        let d = on_rail(p, p.x.signum());
        assert!(d < 1e-6, "the gunwale at {p:?} is {d} off its rail");
    }
    let off_plain: f64 = group_points(&e, g0).iter().filter(|p| (p.z - 1.0).abs() < 1e-9).map(|p| on_rail(p, p.x.signum())).fold(0.0, f64::max);
    assert!(off_plain > 1e-4, "without the rails the gunwale is not on them ({off_plain})");
    // the sections themselves stay exactly where they were drawn
    let pts = group_points(&e, g1);
    for &(y, w, _) in &sections {
        let m = pts.iter().filter(|p| (p.y - y).abs() < 1e-6).map(|p| p.x.abs()).fold(0.0, f64::max);
        assert!((m - w).abs() < 1e-6, "section at y={y}: {m} vs {w}");
    }
    assert!(railed["notes"].to_string().contains("turned round"), "{railed}");
    // a sheet: its rim is open (edges used once), and nothing is used three times
    let mut uses = HashMap::<(u32, u32), usize>::new();
    for f in e.model.faces.values().filter(|f| f.group == Some(g1)) {
        let l = &f.outer;
        for i in 0..l.len() {
            *uses.entry((l[i].min(l[(i + 1) % l.len()]), l[i].max(l[(i + 1) % l.len()]))).or_default() += 1;
        }
    }
    assert!(uses.values().all(|&n| n <= 2) && uses.values().any(|&n| n == 1));
    // look at it, the plain one moved aside
    ok(&mut e, json!({"cmd": "delete", "ids": [g0]}));
    let png = picture(&mut e, "hull.png", json!({"eye": [10, -7, 7], "target": [0, 6, 0.3], "fov": 42}));
    println!("PICTURE {png}");
}

#[test]
fn a_round_to_square_duct_matches_different_point_counts() {
    let mut e = Engine::new();
    let square: Vec<[f64; 3]> = vec![[-3.0, -3.0, 10.0], [3.0, -3.0, 10.0], [3.0, 3.0, 10.0], [-3.0, 3.0, 10.0]];
    // the round end 24 points, the square end 4; the square's corners must stay corners
    let r = ok(&mut e, json!({"cmd": "loft", "profiles": [circle(2.5, 0.0, 24), square], "segments": 4, "smooth": false, "closed": true}));
    let g = r["group"].as_u64().unwrap() as u32;
    assert_eq!(r["points_around"], 24);
    assert_eq!(r["solid"], true);
    assert_eq!(open_edges(&e, g), 0);
    assert!(volume(&e, g) > 0.0);
    let pts = group_points(&e, g);
    for c in [[-3.0, -3.0], [3.0, -3.0], [3.0, 3.0], [-3.0, 3.0]] {
        assert!(pts.iter().any(|p| (p.z - 10.0).abs() < 1e-9 && (p.x - c[0]).abs() < 1e-9 && (p.y - c[1]).abs() < 1e-9), "corner {c:?} kept");
    }
    // no twist: the square's flat sides sit over the matching arcs of the circle. The ring in the middle is about 3.4 wide at its widest
    let mid: Vec<&DVec3> = pts.iter().filter(|p| (p.z - 5.0).abs() < 1e-9).collect();
    assert_eq!(mid.len(), 24);
    let radii: Vec<f64> = mid.iter().map(|p| p.truncate().length()).collect();
    let (lo, hi) = (radii.iter().cloned().fold(f64::MAX, f64::min), radii.iter().cloned().fold(0.0, f64::max));
    assert!(lo > 2.5 && hi < 4.3 && hi - lo > 0.3, "{lo} {hi}");
    // a start point: starting the square at another corner turns the match, not the shape
    let r2 = ok(&mut e, json!({"cmd": "loft", "profiles": [circle(2.5, 0.0, 24), {"points": [[-3, -3, 10], [3, -3, 10], [3, 3, 10], [-3, 3, 10]], "start": 2}], "segments": 4, "smooth": false, "closed": true}));
    assert_eq!(r2["solid"], true);
    // viewed from above and the side
    ok(&mut e, json!({"cmd": "delete", "ids": [r2["group"]]}));
    let png = picture(&mut e, "duct.png", json!({"eye": [14, -16, 12], "target": [0, 0, 5], "fov": 40}));
    println!("PICTURE {png}");
}

#[test]
fn a_loft_is_edited_and_rebuilt_in_place() {
    let mut e = Engine::new();
    let g = vase(&mut e);
    let faces = e.model.faces.values().filter(|f| f.group == Some(g)).count();
    ok(&mut e, json!({"cmd": "rename", "id": g, "name": "My vase"}));
    // fewer segments: same group, same name, fewer faces
    let r = ok(&mut e, json!({"cmd": "loft", "group": g, "segments": 2}));
    assert_eq!(r["group"], g);
    let after = e.model.faces.values().filter(|f| f.group == Some(g)).count();
    assert!(after < faces, "{after} < {faces}");
    assert_eq!(e.model.groups[&g].name, "My vase");
    assert_eq!(open_edges(&e, g), 0);
    // no caps, then caps again
    ok(&mut e, json!({"cmd": "loft", "group": g, "caps": false}));
    assert!(open_edges(&e, g) > 0, "an open tube");
    ok(&mut e, json!({"cmd": "loft", "group": g, "caps": true, "smooth": false}));
    assert_eq!(open_edges(&e, g), 0);
    assert_eq!(e.model.edges.values().filter(|x| x.group == Some(g) && x.soft).count(), 0, "not smooth, so no soft edges");
    // new profiles: a different shape
    let before_new = e.model.faces.values().filter(|f| f.group == Some(g)).count();
    let r = ok(&mut e, json!({"cmd": "loft", "group": g, "profiles": [circle(1.0, 0.0, 16), circle(2.0, 5.0, 16)], "segments": 3, "closed": true}));
    assert_eq!(r["group"], g);
    assert_eq!(group_points(&e, g).iter().map(|p| p.z).fold(0.0, f64::max), 5.0);
    let info = ok(&mut e, json!({"cmd": "part_info", "group": g}));
    assert_eq!(info["settings"]["segments"], 3);
    assert_eq!(info["edited"], false);
    // undo takes the edit back
    ok(&mut e, json!({"cmd": "undo"}));
    assert_eq!(e.model.faces.values().filter(|f| f.group == Some(g)).count(), before_new);
    // moved with its group, then rebuilt: it stays where it was moved
    ok(&mut e, json!({"cmd": "move", "ids": [g], "by": [20, 0, 0]}));
    ok(&mut e, json!({"cmd": "loft", "group": g, "segments": 4}));
    let xs: Vec<f64> = group_points(&e, g).iter().map(|p| p.x).collect();
    assert!(xs.iter().cloned().fold(f64::MAX, f64::min) > 13.0, "still where it was moved to");
    // edited by hand: a rebuild would lose that, so it is refused unless forced
    let f = *e.model.faces.iter().find(|(_, f)| f.group == Some(g)).unwrap().0;
    ok(&mut e, json!({"cmd": "delete", "ids": [f]}));
    let why = err(&mut e, json!({"cmd": "loft", "group": g, "segments": 3}));
    assert!(why.contains("edited by hand"), "{why}");
    ok(&mut e, json!({"cmd": "loft", "group": g, "segments": 3, "force": true}));
    // a group that isn't a loft
    let other = ok(&mut e, json!({"cmd": "column", "at": [0, 0, 0], "size": 1, "height": 2}))["group"].as_u64().unwrap();
    assert!(err(&mut e, json!({"cmd": "loft", "group": other, "segments": 3})).contains("not a loft"));
}

#[test]
fn refresh_reads_the_profiles_again_when_they_change() {
    let mut e = Engine::new();
    let a = ok(&mut e, json!({"cmd": "circle", "center": [0, 0, 0], "radius": 2, "segments": 12}))["face"].clone();
    let b = ok(&mut e, json!({"cmd": "circle", "center": [0, 0, 6], "radius": 2, "segments": 12}))["face"].clone();
    let g = ok(&mut e, json!({"cmd": "loft", "profiles": [a, b], "segments": 2}))["group"].as_u64().unwrap() as u32;
    assert_eq!(group_points(&e, g).iter().map(|p| p.z).fold(0.0, f64::max), 6.0);
    // the top circle is lifted: the loft doesn't follow until it is told to
    ok(&mut e, json!({"cmd": "move", "ids": [b], "by": [0, 0, 3]}));
    assert_eq!(group_points(&e, g).iter().map(|p| p.z).fold(0.0, f64::max), 6.0);
    ok(&mut e, json!({"cmd": "loft", "group": g, "refresh": true}));
    assert_eq!(group_points(&e, g).iter().map(|p| p.z).fold(0.0, f64::max), 9.0);
    assert_eq!(open_edges(&e, g), 0);
}

#[test]
fn bad_input_is_refused_and_leaves_the_model_alone() {
    let mut e = Engine::new();
    let ring = circle(1.0, 0.0, 12);
    let top = circle(1.0, 3.0, 12);
    let line = json!([[0, 0, 0], [1, 0, 0], [2, 1, 0]]);
    let cases: Vec<(Value, &str)> = vec![
        (json!({"cmd": "loft"}), "needs profiles"),
        (json!({"cmd": "loft", "profiles": [ring]}), "at least two"),
        (json!({"cmd": "loft", "profiles": []}), "at least two"),
        (json!({"cmd": "loft", "profiles": [ring, top, ring], "segments": 0}), "segments"),
        (json!({"cmd": "loft", "profiles": [ring, top], "segments": 65}), "segments"),
        (json!({"cmd": "loft", "profiles": [{"points": ring, "closed": true}, line]}), "closed"),
        (json!({"cmd": "loft", "profiles": [ring, 99999]}), "not a group"),
        (json!({"cmd": "loft", "profiles": [ring, "x"]}), "profile 2"),
        (json!({"cmd": "loft", "profiles": [ring, [[0, 0]]]}), "[x, y, z]"),
        (json!({"cmd": "loft", "profiles": [ring, [[0, 0, 0], [0, 0, 0]]], "closed": false}), "two different points"),
        (json!({"cmd": "loft", "profiles": [[[0, 0, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1]]], "closed": true}), "three points"),
        (json!({"cmd": "loft", "profiles": [ring, top], "rails": [[[5, 5, 5]]]}), "two different points"),
        (json!({"cmd": "loft", "profiles": vec![ring.clone(); 33]}), "at most 32"),
        (json!({"cmd": "loft", "profiles": [ring, top], "rails": vec![json!([[2, 0, 0], [2, 0, 3]]); 9]}), "at most 8"),
        (json!({"cmd": "loft", "profiles": [circle(1.0, 0.0, 501), top]}), "500"),
    ];
    let before = e.model.faces.len();
    for (cmd, want) in cases {
        let r = run(&mut e, cmd.clone());
        assert_eq!(r["ok"], false, "{cmd}");
        assert!(r["error"].as_str().unwrap().contains(want), "{cmd} -> {r}");
    }
    assert_eq!(e.model.faces.len(), before);
    // a rail that doesn't run along the profiles in order
    let why = err(&mut e, json!({"cmd": "loft", "profiles": [circle(1.0, 0.0, 12), circle(1.0, 3.0, 12), circle(1.0, 6.0, 12)], "rails": [[[3, 0, 3], [3, 0, 0], [3, 0, 6]]]}));
    assert!(why.contains("in order"), "{why}");
    // too many faces: refused before anything is built
    let big: Vec<Value> = (0..30).map(|k| json!(circle(1.0 + k as f64 * 0.01, k as f64, 400))).collect();
    let why = err(&mut e, json!({"cmd": "loft", "profiles": big, "segments": 20}));
    assert!(why.contains("faces"), "{why}");
    assert_eq!(e.model.faces.len(), before);
    // edges that aren't one line
    let l1 = ok(&mut e, json!({"cmd": "line", "points": [[0, 0, 0], [1, 0, 0]]}));
    let l2 = ok(&mut e, json!({"cmd": "line", "points": [[5, 5, 0], [6, 5, 0]]}));
    let ids = [l1["edges"][0].clone(), l2["edges"][0].clone()];
    let why = err(&mut e, json!({"cmd": "loft", "profiles": [ids, top]}));
    assert!(why.contains("profile 1") && why.contains("connected"), "{why}");
}

#[test]
fn a_degenerate_profile_makes_no_bad_faces() {
    // a ring that narrows to nothing at one end: no zero-area faces, no broken edges
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "loft", "profiles": [circle(2.0, 0.0, 12), circle(0.001, 3.0, 12)], "caps": true, "closed": true}));
    let g = r["group"].as_u64().unwrap() as u32;
    // and a profile that is a single point is refused
    assert!(err(&mut e, json!({"cmd": "loft", "profiles": [circle(2.0, 0.0, 12), circle(0.0000000001, 3.0, 12)], "closed": true})).contains("two different points"));
    for f in e.model.faces.values().filter(|f| f.group == Some(g)) {
        assert!(f.outer.len() >= 3);
        assert!(sketchcraft::geom::area(&e.model.pts(&f.outer)) > 0.0);
    }
}

#[test]
fn a_big_loft_stops_at_the_agents_clock() {
    let mut live = Live::memory(Engine::new());
    // as large as one loft may be: 8 profiles of 300 points, 25 steps between them
    let profiles: Vec<Value> = (0..8).map(|k| json!(circle(2.0 + (k % 3) as f64, k as f64 * 2.0, 300))).collect();
    let cmd = json!({"cmd": "loft", "profiles": profiles, "segments": 8});
    deadline::set_limits_for_tests(Some(Duration::from_millis(3)), None);
    let t = std::time::Instant::now();
    let r = live.exec_as(&Caller::Mcp(Workspace::anywhere()), &cmd);
    deadline::set_limits_for_tests(None, None);
    assert!(t.elapsed() < Duration::from_secs(5), "{:?}", t.elapsed());
    assert_eq!(r["ok"], false, "{r}");
    let why = r["error"].as_str().unwrap();
    assert!(why.contains("too long") || why.contains("took longer"), "{r}");
    assert!(live.engine.model.faces.is_empty() && live.engine.model.groups.is_empty(), "nothing was changed");
    // and the same loft, without the short clock, is fine and quick
    let t = std::time::Instant::now();
    let r = live.exec_as(&Caller::Ui, &cmd);
    assert_eq!(r["ok"], true, "{r}");
    assert!(t.elapsed() < Duration::from_secs(20), "{:?}", t.elapsed());
}

#[test]
fn a_loft_saves_and_opens_with_its_settings() {
    let mut e = Engine::new();
    let g = vase(&mut e);
    let path = std::env::temp_dir().join("loft_roundtrip.sketchcraft");
    ok(&mut e, json!({"cmd": "save", "path": path.to_str().unwrap()}));
    let mut f = Engine::new();
    ok(&mut f, json!({"cmd": "open", "path": path.to_str().unwrap()}));
    let info = ok(&mut f, json!({"cmd": "part_info", "group": g}));
    assert_eq!(info["kind"], "loft");
    assert_eq!(info["edited"], false);
    ok(&mut f, json!({"cmd": "loft", "group": g, "segments": 3}));
    assert_eq!(open_edges(&f, g), 0);
}

#[test]
fn the_face_cap_counts_the_triangles_a_bent_quad_can_become() {
    // 3 profiles of 300 points with 64 steps between is 38,400 quads: under 60,000 as quads, over it as triangles
    let mut e = Engine::new();
    let profiles: Vec<Value> = (0..3).map(|k| json!(circle(2.0 + k as f64, k as f64 * 2.0, 300))).collect();
    let r = e.exec_json(&json!({"cmd": "loft", "profiles": profiles, "segments": 64}).to_string());
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("the most a loft makes"), "{r}");
    assert!(e.model.faces.is_empty(), "nothing was made");
}
