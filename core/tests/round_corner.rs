//! Round Corner (#26): convex and concave edges and the corners where they meet, on a box, an L-shape and a box
//! with a cut-out. Each result is a closed solid with no degenerate faces.

use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::policy::{Caller, Workspace};
use sketchcraft::Engine;
use std::time::{Duration, Instant};

fn run(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn box_group(e: &mut Engine, from: [f64; 3], to: [f64; 3], name: &str) -> u32 {
    let g = run(e, json!({"cmd":"begin_group","name":name}))["group"].as_u64().unwrap() as u32;
    let f = run(e, json!({"cmd":"rect","from":from,"to":[to[0],to[1],from[2]]}))["face"].as_u64().unwrap();
    let up = e.model.normal(f as _).z > 0.0;
    let h = to[2] - from[2];
    run(e, json!({"cmd":"pushpull","face":f,"distance": if up { h } else { -h }}));
    run(e, json!({"cmd":"end_group"}));
    g
}

/// An L: 4 x 4 minus the 2 x 2 corner, 1 m tall.
fn l_shape(e: &mut Engine) -> u32 {
    let pts = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]];
    let pts: Vec<Value> = pts.iter().map(|p| json!([p[0], p[1], 0.0])).collect();
    let g = run(e, json!({"cmd":"begin_group","name":"L"}))["group"].as_u64().unwrap() as u32;
    let f = run(e, json!({"cmd":"polygon","points":pts}))["face"].as_u64().unwrap();
    let up = e.model.normal(f as _).z > 0.0;
    run(e, json!({"cmd":"pushpull","face":f,"distance": if up { 1.0 } else { -1.0 }}));
    run(e, json!({"cmd":"end_group"}));
    g
}

/// A 4 x 4 x 1 block with a 1.5 x 1.5 x 0.5 pocket in the top.
fn cutout(e: &mut Engine) -> u32 {
    let block = box_group(e, [0.0, 0.0, 0.0], [4.0, 4.0, 1.0], "Block");
    let cutter = box_group(e, [1.25, 1.25, 0.5], [2.75, 2.75, 1.2], "Cutter");
    run(e, json!({"cmd":"solid","op":"subtract","ids":[cutter, block]}))["group"].as_u64().unwrap() as u32
}

fn edges_of(e: &Engine, g: u32) -> Vec<u32> {
    e.model.edges.iter().filter(|(_, x)| x.group == Some(g)).map(|(k, _)| *k).collect()
}

fn faces_of(e: &Engine, g: u32) -> Vec<u32> {
    e.model.faces.iter().filter(|(_, f)| f.group == Some(g)).map(|(k, _)| *k).collect()
}

fn volume(e: &mut Engine, g: u32) -> f64 {
    let r = run(e, json!({"cmd":"volume","id":g}));
    assert_eq!(r["solid"], true, "not a closed solid: {r}");
    r["volume"].as_f64().unwrap()
}

/// closed, and no face that is a sliver or has fewer than 3 distinct corners
fn assert_clean(e: &mut Engine, g: u32) {
    let r = run(e, json!({"cmd":"check_solid","ids":[g]}));
    assert_eq!(r["solid"], true, "{r}");
    for f in faces_of(e, g) {
        let face = &e.model.faces[&f];
        let pts = e.model.pts(&face.outer);
        let mut distinct: Vec<DVec3> = Vec::new();
        for p in &pts {
            if !distinct.iter().any(|q| q.distance(*p) < 1e-7) {
                distinct.push(*p);
            }
        }
        assert!(distinct.len() >= 3, "face {f} has {} distinct corners", distinct.len());
        let area = sketchcraft::geom::newell_raw(&pts).length() / 2.0;
        assert!(area > 1e-9, "face {f} has area {area}");
    }
}

fn newg(r: &Value) -> u32 {
    r["group"].as_u64().unwrap() as u32
}

/// a cube of side `l` rounded at every edge and corner, radius `r` (exact)
fn rounded_cube_volume(l: f64, r: f64) -> f64 {
    use std::f64::consts::PI;
    l * l * l - 12.0 * (1.0 - PI / 4.0) * r * r * (l - 2.0 * r) - 8.0 * r * r * r * (1.0 - PI / 6.0)
}

#[test]
fn a_box_rounds_at_every_edge_and_corner() {
    let mut e = Engine::new();
    let g = box_group(&mut e, [0.0, 0.0, 0.0], [2.0, 2.0, 2.0], "Box");
    let edges = edges_of(&e, g);
    assert_eq!(edges.len(), 12);
    let r = run(&mut e, json!({"cmd":"round_corner","edges":edges,"radius":0.4,"segments":12}));
    assert_eq!(r["corners"], 8, "{r}");
    assert_eq!(r["convex_edges"], 12);
    let g2 = newg(&r);
    assert_clean(&mut e, g2);
    let v = volume(&mut e, g2);
    let exact = rounded_cube_volume(2.0, 0.4);
    assert!((v - exact).abs() / exact < 0.01, "volume {v} vs the true rounded cube {exact}");
    // one undo puts the plain box back
    run(&mut e, json!({"cmd":"undo"}));
    assert_eq!(edges_of(&e, g).len(), 12);
}

#[test]
fn chamfering_a_box_is_flat_and_closed() {
    let mut e = Engine::new();
    let g = box_group(&mut e, [0.0, 0.0, 0.0], [2.0, 2.0, 2.0], "Box");
    let all = edges_of(&e, g);
    let r = run(&mut e, json!({"cmd":"round_corner","edges":all,"radius":0.3,"mode":"chamfer"}));
    assert_eq!(r["corners"], 0);
    let g2 = newg(&r);
    assert_clean(&mut e, g2);
    // 6 faces and 12 chamfer strips: three equal chamfers meet in a point at each corner
    assert_eq!(faces_of(&e, g2).len(), 6 + 12);
}

#[test]
fn corner_only_rounds_just_the_corners() {
    let mut e = Engine::new();
    let g = box_group(&mut e, [0.0, 0.0, 0.0], [2.0, 2.0, 2.0], "Box");
    let all = edges_of(&e, g);
    let r = run(&mut e, json!({"cmd":"round_corner","edges":all,"radius":0.4,"segments":10,"mode":"corner_only"}));
    assert_eq!(r["corners"], 8, "{r}");
    let g2 = newg(&r);
    assert_clean(&mut e, g2);
    let v = volume(&mut e, g2);
    let exact = 8.0 - 8.0 * 0.4f64.powi(3) * (1.0 - std::f64::consts::PI / 6.0);
    assert!((v - exact).abs() / exact < 0.01, "{v} vs {exact}");
}

#[test]
fn an_l_shape_rounds_inside_and_outside() {
    let mut e = Engine::new();
    let g = l_shape(&mut e);
    let edges = edges_of(&e, g);
    assert_eq!(edges.len(), 18);
    let before = volume(&mut e, g);
    let r = run(&mut e, json!({"cmd":"round_corner","edges":edges,"radius":0.3,"segments":8}));
    assert_eq!(r["concave_edges"], 1, "the one inside edge: {r}");
    assert_eq!(r["convex_edges"], 17, "{r}");
    assert_eq!(r["corners"], 10, "five outside corners, top and bottom: {r}");
    let g2 = newg(&r);
    assert_clean(&mut e, g2);
    let after = volume(&mut e, g2);
    assert!(after < before && after > before * 0.9, "{before} -> {after}");
}

#[test]
fn only_the_inside_edge_of_an_l_fills_in() {
    let mut e = Engine::new();
    let g = l_shape(&mut e);
    let before = volume(&mut e, g);
    let inside: Vec<u32> = edges_of(&e, g)
        .into_iter()
        .filter(|id| {
            let ed = &e.model.edges[id];
            let (a, b) = (e.model.p(ed.a), e.model.p(ed.b));
            let m = (a + b) / 2.0;
            (a - b).z.abs() > 0.5 && (m.x - 2.0).abs() < 1e-9 && (m.y - 2.0).abs() < 1e-9
        })
        .collect();
    assert_eq!(inside.len(), 1);
    let r = run(&mut e, json!({"cmd":"round_corner","edges":inside,"radius":0.5,"segments":8}));
    assert_eq!(r["concave_edges"], 1);
    let g2 = newg(&r);
    assert_clean(&mut e, g2);
    let after = volume(&mut e, g2);
    // a fillet adds (1 - pi/4) r^2 per metre of edge; the facets give a hair more
    let add = (1.0 - std::f64::consts::FRAC_PI_4) * 0.25;
    assert!(after > before && (after - before - add).abs() < 0.005, "{before} -> {after}, expected +{add}");
}

#[test]
fn a_box_with_a_cutout_rounds_at_every_edge() {
    let mut e = Engine::new();
    let g = cutout(&mut e);
    let edges = edges_of(&e, g);
    assert!(edges.len() >= 24, "block 12 + pocket 12, and the ones split in two");
    let before = volume(&mut e, g);
    let r = run(&mut e, json!({"cmd":"round_corner","edges":edges,"radius":0.15,"segments":6}));
    // pocket floor edges (4) and walls (4) are inside; its rim (4) and the block's 12 are outside
    assert_eq!(r["concave_edges"], 8, "{r}");
    assert!(r["convex_edges"].as_u64().unwrap() >= 16, "{r}");
    let g2 = newg(&r);
    assert_clean(&mut e, g2);
    let after = volume(&mut e, g2);
    assert!(after < before && after > before * 0.9, "{before} -> {after}");
}

#[test]
fn a_too_big_radius_is_cut_back_with_a_message() {
    let mut e = Engine::new();
    let g = box_group(&mut e, [0.0, 0.0, 0.0], [2.0, 2.0, 0.5], "Slab");
    let all = edges_of(&e, g);
    let r = run(&mut e, json!({"cmd":"round_corner","edges":all,"radius":5.0,"segments":6}));
    assert_eq!(r["clamped"], true, "{r}");
    let used = r["radius"].as_f64().unwrap();
    assert!(used > 0.0 && used <= 0.25 + 1e-9, "{used}");
    assert!(r["message"].as_str().unwrap().contains("reduced"), "{r}");
    assert_clean(&mut e, newg(&r));
    // within what the faces allow: no message
    let mut e = Engine::new();
    let g = box_group(&mut e, [0.0, 0.0, 0.0], [2.0, 2.0, 2.0], "Box");
    let all = edges_of(&e, g);
    let r = run(&mut e, json!({"cmd":"round_corner","edges":all,"radius":0.2,"segments":4}));
    assert_eq!(r["clamped"], false);
    assert!(r["message"].is_null());
}

#[test]
fn it_works_on_a_group_inside_a_group() {
    let mut e = Engine::new();
    let inner = box_group(&mut e, [0.0, 0.0, 0.0], [2.0, 2.0, 2.0], "Inner");
    let outer = run(&mut e, json!({"cmd":"group","ids":[inner]}))["group"].as_u64().unwrap() as u32;
    let edges = edges_of(&e, inner);
    let r = run(&mut e, json!({"cmd":"round_corner","edges":edges,"radius":0.3,"segments":6}));
    let g2 = newg(&r);
    assert_eq!(e.model.groups[&g2].parent, Some(outer));
    assert_clean(&mut e, g2);
}

#[test]
fn faces_pick_all_their_edges_and_bad_picks_are_refused() {
    let mut e = Engine::new();
    let g = box_group(&mut e, [0.0, 0.0, 0.0], [2.0, 2.0, 2.0], "Box");
    let top = *faces_of(&e, g).iter().find(|f| e.model.normal(**f).z > 0.9).unwrap();
    let r = run(&mut e, json!({"cmd":"round_corner","faces":[top],"radius":0.3,"segments":6}));
    assert_eq!(r["convex_edges"], 4);
    assert_eq!(r["corners"], 0, "only two of the three edges at each top corner are picked: they mitre");
    assert_clean(&mut e, newg(&r));
    for bad in [
        json!({"cmd":"round_corner","edges":[],"radius":0.3}),
        json!({"cmd":"round_corner","edges":[999999],"radius":0.3}),
        json!({"cmd":"round_corner","edges":[1],"radius":-1.0}),
        json!({"cmd":"round_corner","edges":[1],"radius":0.1,"mode":"melt"}),
    ] {
        assert_eq!(e.exec_json(&bad.to_string())["ok"], false, "{bad}");
    }
}

fn prism100(e: &mut Engine) -> u32 {
    let pts: Vec<Value> = (0..100)
        .map(|i| {
            let a = std::f64::consts::TAU * i as f64 / 100.0;
            json!([5.0 * a.cos(), 5.0 * a.sin(), 0.0])
        })
        .collect();
    let f = run(e, json!({"cmd":"polygon","points":pts}))["face"].as_u64().unwrap();
    run(e, json!({"cmd":"pushpull","face":f,"distance":4.0,"toward":[0,0,1]}));
    let ids: Vec<u32> = e.model.faces.keys().copied().collect();
    run(e, json!({"cmd":"group","ids":ids}))["group"].as_u64().unwrap() as u32
}

#[test]
fn a_hundred_sided_prism_rounds_in_time() {
    let mut e = Engine::new();
    let g = prism100(&mut e);
    let all = edges_of(&e, g);
    assert_eq!(all.len(), 300);
    let before = volume(&mut e, g);
    // the top rim alone: 100 edges
    let top: Vec<u32> = all.iter().copied().filter(|id| { let ed = &e.model.edges[id]; e.model.p(ed.a).z > 3.9 && e.model.p(ed.b).z > 3.9 }).collect();
    assert_eq!(top.len(), 100);
    let t = Instant::now();
    let r = run(&mut e, json!({"cmd":"round_corner","edges":top,"radius":0.1,"segments":4}));
    eprintln!("100-sided prism, top rim: {:?}", t.elapsed());
    assert!(t.elapsed() < Duration::from_secs(20), "took {:?}", t.elapsed());
    assert!(r["convex_edges"] == 100);
    run(&mut e, json!({"cmd":"undo"}));
    // every edge, with a corner at each of the 200 vertices
    let t = Instant::now();
    let r = run(&mut e, json!({"cmd":"round_corner","edges":all,"radius":0.05,"segments":4}));
    eprintln!("100-sided prism, all 300 edges: {:?}", t.elapsed());
    assert!(t.elapsed() < Duration::from_secs(90), "took {:?}", t.elapsed());
    let c = run(&mut e, json!({"cmd":"check_solid","ids":[newg(&r)]}));
    assert_eq!(c["solid"], true, "{c}");
    let after = volume(&mut e, newg(&r));
    assert!(after < before && after > before * 0.97, "{before} -> {after}");
}

#[test]
fn every_edge_of_a_hundred_sided_prism_under_the_agent_clock_finishes_or_stops() {
    let mut e = Engine::new();
    let g = prism100(&mut e);
    let t = Instant::now();
    let r = e.exec_json_as(&Caller::Mcp(Workspace::anywhere()), &json!({"cmd":"round_corner","edges":edges_of(&e, g),"radius":0.05,"segments":8}).to_string());
    eprintln!("agent, 300 edges: {:?} ok={}", t.elapsed(), r["ok"]);
    assert!(t.elapsed() < Duration::from_secs(60), "took {:?}", t.elapsed());
    if r["ok"] == false {
        assert_eq!(edges_of(&e, g).len(), 300, "a stopped call leaves the model as it was");
    }
}

/// Pictures for the PR: set RC_PICS to a folder and run this test.
#[test]
fn pictures_of_the_three_shapes_when_asked() {
    let Ok(dir) = std::env::var("RC_PICS") else { return };
    std::fs::create_dir_all(&dir).unwrap();
    for (name, build) in [("box", 0), ("l-shape", 1), ("cutout", 2)] {
        for (tag, mode, segs) in [("round", "round", 10), ("chamfer", "chamfer", 1)] {
            let mut e = Engine::new();
            let (g, centre, k) = match build {
                0 => (box_group(&mut e, [0.0, 0.0, 0.0], [2.0, 2.0, 2.0], "Box"), [1.0, 1.0, 1.0], 4.5),
                1 => (l_shape(&mut e), [2.0, 2.0, 0.5], 6.5),
                _ => (cutout(&mut e), [2.0, 2.0, 0.5], 6.5),
            };
            let r = if build == 0 { 0.4 } else { 0.15 };
            let all = edges_of(&e, g);
            let res = run(&mut e, json!({"cmd":"round_corner","edges":all,"radius":r,"segments":segs,"mode":mode}));
            for (view, sign) in [("a", 1.0), ("b", -1.0)] {
                let out = format!("{dir}/{name}-{tag}-{view}.png");
                let eye = [centre[0] + sign * k, centre[1] + sign * k, centre[2] + k * 0.6];
                run(&mut e, json!({"cmd":"render","out":out,"width":900,"height":700,"camera":{"eye":eye,"target":centre,"fov":40.0},"edges":true,"grid":false}));
            }
            eprintln!("{name}-{tag}: {res}");
        }
    }
}
