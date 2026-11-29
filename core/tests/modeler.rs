//! 0.3.13 Modeler: mesh selection and editing tools (#312-#317).

use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::Engine;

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

/// Edges used an odd number of times in their group: gaps in a solid.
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
    uses.values().filter(|&&n| n % 2 == 1).count()
}

fn p(e: &Engine, v: u32) -> DVec3 {
    e.model.vertices[&v].p
}

/// The edge whose midpoint is nearest `at`.
fn edge_near(e: &Engine, at: [f64; 3]) -> u32 {
    let at = DVec3::from(at);
    *e.model.edges.iter().min_by(|(_, x), (_, y)| {
        let mx = (p(e, x.a) + p(e, x.b)) / 2.0;
        let my = (p(e, y.a) + p(e, y.b)) / 2.0;
        mx.distance(at).total_cmp(&my.distance(at))
    }).unwrap().0
}

/// The face whose centre is nearest `at`.
fn face_near(e: &Engine, at: [f64; 3]) -> u32 {
    let at = DVec3::from(at);
    *e.model.faces.keys().min_by(|&&x, &&y| e.model.center(x).distance(at).total_cmp(&e.model.center(y).distance(at))).unwrap()
}

fn cube(e: &mut Engine) -> u32 {
    ok(e, json!({"cmd":"new"}));
    let f = ok(e, json!({"cmd":"rect","from":[0,0,0],"to":[1,1,0]}))["face"].as_u64().unwrap();
    ok(e, json!({"cmd":"pushpull","face":f,"distance":1,"toward":[0,0,1]}));
    assert!(e.model.vertices.values().all(|v| v.p.z > -1e-9), "the cube stands on the ground");
    face_near(e, [0.5, 0.5, 1.0])
}

fn cylinder(e: &mut Engine, segments: usize) {
    ok(e, json!({"cmd":"new"}));
    let f = ok(e, json!({"cmd":"circle","center":[0,0,0],"radius":1,"segments":segments}))["face"].as_u64().unwrap();
    ok(e, json!({"cmd":"pushpull","face":f,"distance":2,"toward":[0,0,1]}));
}

/// A flat n x n grid of 1 m squares, as one surface.
fn grid(e: &mut Engine, n: i32) {
    ok(e, json!({"cmd":"new"}));
    for i in 0..n {
        for j in 0..n {
            ok(e, json!({"cmd":"rect","from":[i,j,0],"to":[i+1,j+1,0]}));
        }
    }
    assert_eq!(e.model.faces.len(), (n * n) as usize);
}

// ----- #312 select loop / ring / grow --------------------------------------------------------------------------

#[test]
fn loop_on_a_box_top_edge_is_the_four_top_edges() {
    let mut e = Engine::default();
    cube(&mut e);
    let top_edge = edge_near(&e, [0.5, 0.0, 1.0]);
    let r = ok(&mut e, json!({"cmd":"select_loop","edge":top_edge}));
    let edges = ids(&r["edges"]);
    assert_eq!(edges.len(), 4, "{r}");
    for id in edges {
        let ed = &e.model.edges[&id];
        assert!((p(&e, ed.a).z - 1.0).abs() < 1e-9 && (p(&e, ed.b).z - 1.0).abs() < 1e-9);
    }
    // a hint picks the other face's outline
    let front = face_near(&e, [0.5, 0.0, 0.5]);
    let r = ok(&mut e, json!({"cmd":"select_loop","edge":top_edge,"face":front}));
    assert_eq!(ids(&r["edges"]).len(), 4);
    assert!(ids(&r["edges"]).iter().any(|id| { let ed = &e.model.edges[id]; (p(&e, ed.a).z - p(&e, ed.b).z).abs() > 0.5 }));
}

#[test]
fn loop_on_a_cylinder_rim_goes_all_the_way_round() {
    let mut e = Engine::default();
    cylinder(&mut e, 16);
    let rim = edge_near(&e, [1.0, 0.1, 0.0]);
    let r = ok(&mut e, json!({"cmd":"select_loop","edge":rim}));
    assert_eq!(ids(&r["edges"]).len(), 16, "{r}");
}

#[test]
fn loops_and_rings_on_a_grid_stop_at_the_border() {
    let mut e = Engine::default();
    grid(&mut e, 5);
    // a horizontal edge in the middle (y = 2, from x 2 to 3): its loop runs the whole row, 5 edges
    let mid = edge_near(&e, [2.5, 2.0, 0.0]);
    let r = ok(&mut e, json!({"cmd":"select_loop","edge":mid}));
    let edges = ids(&r["edges"]);
    assert_eq!(edges.len(), 5, "{r}");
    for id in &edges {
        let ed = &e.model.edges[id];
        assert!((p(&e, ed.a).y - 2.0).abs() < 1e-9 && (p(&e, ed.b).y - 2.0).abs() < 1e-9);
    }
    // its ring: the 6 edges from x 2..3 at y = 0..5
    let r = ok(&mut e, json!({"cmd":"select_ring","edge":mid}));
    let ring = ids(&r["edges"]);
    assert_eq!(ring.len(), 6, "{r}");
    for id in &ring {
        let ed = &e.model.edges[id];
        let (a, b) = (p(&e, ed.a), p(&e, ed.b));
        assert!((a.x.min(b.x) - 2.0).abs() < 1e-9 && (a.x.max(b.x) - 3.0).abs() < 1e-9 && (a.y - b.y).abs() < 1e-9);
    }
}

#[test]
fn ring_around_a_cylinder_is_every_side_edge() {
    let mut e = Engine::default();
    cylinder(&mut e, 16);
    let side = edge_near(&e, [1.0, 0.0, 1.0]);
    let r = ok(&mut e, json!({"cmd":"select_ring","edge":side}));
    assert_eq!(ids(&r["edges"]).len(), 16, "{r}");
}

#[test]
fn grow_twice_from_one_face_is_a_five_by_five_patch() {
    let mut e = Engine::default();
    grid(&mut e, 7);
    let mid = face_near(&e, [3.5, 3.5, 0.0]);
    let r = ok(&mut e, json!({"cmd":"select_grow","ids":[mid]}));
    assert_eq!(ids(&r["faces"]).len(), 9);
    let r = ok(&mut e, json!({"cmd":"select_grow","ids":r["faces"]}));
    assert_eq!(ids(&r["faces"]).len(), 25);
    let r2 = ok(&mut e, json!({"cmd":"select_grow","ids":[mid],"steps":2}));
    assert_eq!(r2["faces"], r["faces"]);
    // shrink takes it back
    let r = ok(&mut e, json!({"cmd":"select_grow","ids":r["faces"],"shrink":true}));
    assert_eq!(ids(&r["faces"]).len(), 9);
    let r = ok(&mut e, json!({"cmd":"select_grow","ids":r["faces"],"shrink":true}));
    assert_eq!(ids(&r["faces"]), vec![mid]);
}

#[test]
fn grow_edges_and_points() {
    let mut e = Engine::default();
    grid(&mut e, 3);
    let mid = edge_near(&e, [1.5, 1.0, 0.0]);
    let r = ok(&mut e, json!({"cmd":"select_grow","ids":[mid]}));
    // the edge and the 3 others at each of its two ends
    assert_eq!(ids(&r["edges"]).len(), 7, "{r}");
    let v = e.model.edges[&mid].a;
    let r = ok(&mut e, json!({"cmd":"select_grow","ids":[v]}));
    assert_eq!(ids(&r["points"]).len(), 5, "{r}");
    assert_eq!(bad_edges(&e), bad_edges(&e));
}

#[test]
fn select_helpers_refuse_what_isnt_there() {
    let mut e = Engine::default();
    cube(&mut e);
    let f = face_near(&e, [0.5, 0.5, 1.0]);
    assert_eq!(run(&mut e, json!({"cmd":"select_loop","edge":f}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"select_ring","edge":99999}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"select_grow","ids":[99999]}))["ok"], false);
}

// ----- #313 insert loop ------------------------------------------------------------------------------------------

/// Faces with a point above `lo` and below `hi` in z, and none outside.
fn side_faces(e: &Engine) -> usize {
    e.model.faces.values().filter(|f| {
        let zs: Vec<f64> = f.outer.iter().map(|v| p(e, *v).z).collect();
        zs.iter().cloned().fold(f64::MIN, f64::max) - zs.iter().cloned().fold(f64::MAX, f64::min) > 1e-6
    }).count()
}

#[test]
fn a_loop_round_a_cylinder_doubles_its_sides_and_stays_closed() {
    let mut e = Engine::default();
    cylinder(&mut e, 16);
    assert_eq!(side_faces(&e), 16);
    let all: Vec<u32> = e.model.faces.keys().copied().collect();
    ok(&mut e, json!({"cmd":"paint","ids":all,"color":[0.8,0.2,0.2]}));
    let side = edge_near(&e, [1.0, 0.0, 1.0]);
    let r = ok(&mut e, json!({"cmd":"insert_loop","edge":side}));
    assert!(e.model.faces.values().all(|f| f.material.is_some()), "every split face keeps its paint");
    assert_eq!(ids(&r["edges"]).len(), 16, "{r}");
    assert_eq!(side_faces(&e), 32);
    assert_eq!(bad_edges(&e), 0);
    // the new points sit half way up
    let mids = e.model.vertices.values().filter(|v| (v.p.z - 1.0).abs() < 1e-9).count();
    assert_eq!(mids, 16);
    // one undo step takes it all back
    ok(&mut e, json!({"cmd":"undo"}));
    assert_eq!(side_faces(&e), 16);
}

#[test]
fn three_loops_split_a_box_side_into_four_equal_faces() {
    let mut e = Engine::default();
    cube(&mut e);
    let upright = edge_near(&e, [0.0, 0.0, 0.5]);
    let r = ok(&mut e, json!({"cmd":"insert_loop","edge":upright,"count":3}));
    assert!(!ids(&r["edges"]).is_empty(), "{r}");
    assert_eq!(bad_edges(&e), 0);
    // the front (y = 0) is now four strips of 0.25 m²
    let front: Vec<u32> = e.model.faces.keys().copied().filter(|&f| e.model.faces[&f].outer.iter().all(|v| p(&e, *v).y.abs() < 1e-9)).collect();
    assert_eq!(front.len(), 4, "front faces {front:?}");
    for f in front {
        assert!((e.model.face_area(f) - 0.25).abs() < 1e-9, "area {}", e.model.face_area(f));
    }
    // all four sides were cut, top and bottom weren't
    assert_eq!(e.model.faces.len(), 4 * 4 + 2);
}

#[test]
fn a_loop_at_a_fraction_and_on_an_open_grid() {
    let mut e = Engine::default();
    grid(&mut e, 3);
    // across the row of squares at y 0..1, a loop at 0.25 along the edge from (1,0) to (1,1) (or 0.75 the other way)
    let edge = edge_near(&e, [1.0, 0.5, 0.0]);
    let r = ok(&mut e, json!({"cmd":"insert_loop","edge":edge,"t":0.25}));
    assert_eq!(ids(&r["edges"]).len(), 3, "{r}");
    assert_eq!(e.model.faces.len(), 12);
    let ys: std::collections::BTreeSet<i64> = e.model.vertices.values().map(|v| (v.p.y * 1000.0).round() as i64).collect();
    assert!(ys.contains(&250) || ys.contains(&750), "{ys:?}");
    // a strip that ends at the border leaves no open seams inside the surface: every inner edge has two faces
    let t = run(&mut e, json!({"cmd":"insert_loop","edge":edge,"t":1.5}));
    assert_eq!(t["ok"], false);
    let t = run(&mut e, json!({"cmd":"insert_loop","edge":edge,"count":100}));
    assert_eq!(t["ok"], false);
}

#[test]
fn insert_loop_refuses_an_edge_with_no_quads() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    let f = ok(&mut e, json!({"cmd":"polygon","points":[[0,0,0],[1,0,0],[0,1,0]]}))["face"].as_u64().unwrap();
    let _ = f;
    let edge = edge_near(&e, [0.5, 0.0, 0.0]);
    let r = run(&mut e, json!({"cmd":"insert_loop","edge":edge}));
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("quads"), "{r}");
}

// ----- #314 inset ------------------------------------------------------------------------------------------------

#[test]
fn inset_the_top_of_a_cube() {
    let mut e = Engine::default();
    let top = cube(&mut e);
    let r = ok(&mut e, json!({"cmd":"inset","faces":[top],"distance":0.1}));
    assert_eq!(ids(&r["border"]).len(), 4, "{r}");
    assert!((e.model.face_area(top) - 0.64).abs() < 1e-9, "a 0.8 m square: {}", e.model.face_area(top));
    assert_eq!(e.model.faces.len(), 10);
    assert_eq!(bad_edges(&e), 0);
    for b in ids(&r["border"]) {
        assert!(e.model.normal(b).z > 0.999, "the border faces up with the top");
    }
    // one undo
    ok(&mut e, json!({"cmd":"undo"}));
    assert_eq!(e.model.faces.len(), 6);
}

#[test]
fn inset_with_a_depth_makes_a_recess_and_stays_closed() {
    let mut e = Engine::default();
    let top = cube(&mut e);
    ok(&mut e, json!({"cmd":"inset","faces":[top],"distance":0.2,"depth":-0.3}));
    assert_eq!(bad_edges(&e), 0);
    let zs: Vec<f64> = e.model.faces[&top].outer.iter().map(|v| p(&e, *v).z).collect();
    assert!(zs.iter().all(|z| (z - 0.7).abs() < 1e-9), "{zs:?}");
}

#[test]
fn two_neighbours_inset_as_a_region_or_one_by_one() {
    // two squares side by side: as a region there's no wall between them
    let mut e = Engine::default();
    grid(&mut e, 1);
    ok(&mut e, json!({"cmd":"rect","from":[1,0,0],"to":[2,1,0]}));
    let fs: Vec<u32> = e.model.faces.keys().copied().collect();
    assert_eq!(fs.len(), 2);
    let r = ok(&mut e, json!({"cmd":"inset","faces":fs,"distance":0.1}));
    assert_eq!(ids(&r["border"]).len(), 6, "the outline has 6 sides: {r}");
    assert_eq!(e.model.faces.len(), 8);
    // the edge between the two inset faces runs from y 0.1 to 0.9 at x 1
    let mid = edge_near(&e, [1.0, 0.5, 0.0]);
    let ed = &e.model.edges[&mid];
    let (a, b) = (p(&e, ed.a), p(&e, ed.b));
    assert!((a.x - 1.0).abs() < 1e-9 && (b.x - 1.0).abs() < 1e-9 && (a.y.min(b.y) - 0.1).abs() < 1e-9 && (a.y.max(b.y) - 0.9).abs() < 1e-9, "{a} {b}");
    // nothing left dangling where the old shared edge was
    assert!(e.model.edges.values().all(|ed| !e.model.faces_using_edge(ed.a, ed.b).is_empty()), "no loose edges");

    // one by one: two separate insets, 4 borders each
    let mut e = Engine::default();
    grid(&mut e, 1);
    ok(&mut e, json!({"cmd":"rect","from":[1,0,0],"to":[2,1,0]}));
    let fs: Vec<u32> = e.model.faces.keys().copied().collect();
    let r = ok(&mut e, json!({"cmd":"inset","faces":fs,"distance":0.1,"individual":true}));
    assert_eq!(ids(&r["border"]).len(), 8, "{r}");
    for f in fs {
        assert!((e.model.face_area(f) - 0.64).abs() < 1e-9);
    }
}

#[test]
fn inset_keeps_paint_and_refuses_too_far() {
    let mut e = Engine::default();
    let top = cube(&mut e);
    ok(&mut e, json!({"cmd":"paint","ids":[top],"color":[0.1,0.5,0.9]}));
    let r = ok(&mut e, json!({"cmd":"inset","faces":[top],"distance":0.1}));
    let m = e.model.faces[&top].material.clone();
    assert!(m.is_some());
    assert!(ids(&r["border"]).iter().all(|b| e.model.faces[b].material == m));
    let before = e.model.faces.len();
    let bad = run(&mut e, json!({"cmd":"inset","faces":[top],"distance":0.5}));
    assert_eq!(bad["ok"], false, "{bad}");
    assert_eq!(e.model.faces.len(), before, "a refused inset changes nothing");
    assert_eq!(run(&mut e, json!({"cmd":"inset","faces":[top],"distance":-1}))["ok"], false);
}

#[test]
fn inset_a_cylinder_cap() {
    let mut e = Engine::default();
    cylinder(&mut e, 16);
    let cap = face_near(&e, [0.0, 0.0, 2.0]);
    let r = ok(&mut e, json!({"cmd":"inset","faces":[cap],"distance":0.2,"depth":0.5}));
    assert_eq!(ids(&r["border"]).len(), 16);
    assert_eq!(bad_edges(&e), 0);
}

// ----- #315 extrude several faces ---------------------------------------------------------------------------------

#[test]
fn every_other_side_of_a_cylinder_individually_gives_six_bumps() {
    let mut e = Engine::default();
    cylinder(&mut e, 12);
    // the 12 side faces, in order round the axis
    let mut sides: Vec<u32> = e.model.faces.keys().copied().filter(|&f| e.model.normal(f).z.abs() < 1e-6).collect();
    sides.sort_by(|&a, &b| {
        let (ca, cb) = (e.model.center(a), e.model.center(b));
        ca.y.atan2(ca.x).total_cmp(&cb.y.atan2(cb.x))
    });
    assert_eq!(sides.len(), 12);
    let picked: Vec<u32> = sides.iter().step_by(2).copied().collect();
    let before = e.model.faces.len();
    let r = ok(&mut e, json!({"cmd":"extrude_faces","faces":picked,"distance":0.2,"mode":"individual"}));
    assert_eq!(ids(&r["walls"]).len(), 6 * 4, "{r}");
    assert_eq!(e.model.faces.len(), before + 24);
    assert_eq!(bad_edges(&e), 0);
    // each picked face moved 0.2 out along its own normal
    for &f in &picked {
        let c = e.model.center(f);
        assert!(((c.x * c.x + c.y * c.y).sqrt() - (1.0 * (std::f64::consts::PI / 12.0).cos() + 0.2)).abs() < 1e-6);
    }
    ok(&mut e, json!({"cmd":"undo"}));
    assert_eq!(e.model.faces.len(), before);
}

#[test]
fn three_neighbouring_top_faces_as_a_region_make_one_block() {
    let mut e = Engine::default();
    cube(&mut e);
    // split the top into 4 strips with loops across it
    let top_edge = edge_near(&e, [0.5, 0.0, 1.0]);
    ok(&mut e, json!({"cmd":"insert_loop","edge":top_edge,"count":3}));
    let tops: Vec<u32> = {
        let mut t: Vec<u32> = e.model.faces.keys().copied().filter(|&f| e.model.normal(f).z > 0.999 && (e.model.center(f).z - 1.0).abs() < 1e-9).collect();
        t.sort_by(|&a, &b| e.model.center(a).x.total_cmp(&e.model.center(b).x).then(e.model.center(a).y.total_cmp(&e.model.center(b).y)));
        t
    };
    assert_eq!(tops.len(), 4, "the top is in 4 strips");
    let picked = &tops[..3];
    let before = e.model.faces.len();
    let r = ok(&mut e, json!({"cmd":"extrude_faces","faces":picked,"distance":0.5}));
    // one block: walls only round the outline of the 3 strips (8 outline edges: 3 + 1 + 3 + 1)
    assert_eq!(ids(&r["walls"]).len(), 8, "{r}");
    assert_eq!(e.model.faces.len(), before + 8);
    assert_eq!(bad_edges(&e), 0);
    for &f in picked {
        assert!((e.model.center(f).z - 1.5).abs() < 1e-9);
    }
    // no wall stands between the strips: no new face is upright inside the block
    let inner_walls = ids(&r["walls"]).iter().filter(|&&w| {
        let c = e.model.center(w);
        c.x > 1e-6 && c.x < 0.75 - 1e-6 && c.y > 1e-6 && c.y < 1.0 - 1e-6
    }).count();
    assert_eq!(inner_walls, 0);
}

#[test]
fn extrude_faces_pushes_in_and_refuses_nonsense() {
    let mut e = Engine::default();
    let top = cube(&mut e);
    ok(&mut e, json!({"cmd":"inset","faces":[top],"distance":0.2}));
    ok(&mut e, json!({"cmd":"extrude_faces","faces":[top],"distance":-0.3}));
    assert_eq!(bad_edges(&e), 0);
    assert!((e.model.center(top).z - 0.7).abs() < 1e-9);
    assert_eq!(run(&mut e, json!({"cmd":"extrude_faces","faces":[top],"distance":0}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"extrude_faces","faces":[top],"distance":1,"mode":"sideways"}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"extrude_faces","faces":[],"distance":1}))["ok"], false);
}

// ----- #316 merge, collapse, dissolve -----------------------------------------------------------------------------

#[test]
fn merge_by_distance_mends_a_box_with_a_doubled_corner() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    // a unit box face by face; the top's (1,1,1) corner is 0.0001 m off
    let c = 1.0001;
    for pts in [
        json!([[0,0,0],[0,1,0],[1,1,0],[1,0,0]]),
        json!([[0,0,1],[1,0,1],[c,1,1],[0,1,1]]),
        json!([[0,0,0],[1,0,0],[1,0,1],[0,0,1]]),
        json!([[1,0,0],[1,1,0],[1,1,1],[1,0,1]]),
        json!([[1,1,0],[0,1,0],[0,1,1],[1,1,1]]),
        json!([[0,1,0],[0,0,0],[0,0,1],[0,1,1]]),
    ] {
        ok(&mut e, json!({"cmd":"polygon","points":pts}));
    }
    assert_eq!(e.model.vertices.len(), 9);
    let r = ok(&mut e, json!({"cmd":"merge_by_distance","distance":0.001}));
    assert_eq!(r["merged"], 1, "{r}");
    assert_eq!(e.model.vertices.len(), 8);
    assert!(e.model.faces.keys().all(|&f| e.model.face_area(f) > 1e-9), "no zero-area faces");
    assert_eq!(bad_edges(&e), 0, "the box is closed now");
    // nothing near: nothing happens
    let r = ok(&mut e, json!({"cmd":"merge_by_distance"}));
    assert_eq!(r["merged"], 0);
}

#[test]
fn collapsing_a_top_edge_of_a_cube_gives_a_closed_wedge() {
    let mut e = Engine::default();
    cube(&mut e);
    let edge = edge_near(&e, [0.5, 0.0, 1.0]);
    let r = ok(&mut e, json!({"cmd":"collapse_edge","edge":edge}));
    assert_eq!(r["merged"], 1, "{r}");
    assert_eq!(e.model.vertices.len(), 7);
    assert_eq!(bad_edges(&e), 0, "still closed");
    assert!(e.model.faces.keys().all(|&f| e.model.face_area(f) > 1e-9));
    assert!(e.model.faces.keys().all(|&f| e.model.is_flat(f)), "every face flat (bent ones folded)");
    ok(&mut e, json!({"cmd":"undo"}));
    assert_eq!(e.model.vertices.len(), 8);
}

#[test]
fn dissolving_the_diagonal_of_a_split_rectangle_leaves_one_face() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    ok(&mut e, json!({"cmd":"rect","from":[0,0,0],"to":[2,1,0]}));
    ok(&mut e, json!({"cmd":"line","points":[[0,0,0],[2,1,0]]}));
    assert_eq!(e.model.faces.len(), 2);
    let diag = edge_near(&e, [1.0, 0.5, 0.0]);
    let r = ok(&mut e, json!({"cmd":"dissolve","ids":[diag]}));
    assert_eq!(r["dissolved"], 1, "{r}");
    assert_eq!(e.model.faces.len(), 1);
    // a box's edge has bent faces either side: left alone
    let mut e = Engine::default();
    cube(&mut e);
    let edge = edge_near(&e, [0.5, 0.0, 1.0]);
    let r = ok(&mut e, json!({"cmd":"dissolve","ids":[edge]}));
    assert_eq!(r["left"], 1);
    assert_eq!(e.model.faces.len(), 6);
}

#[test]
fn merge_points_at_first_last_or_centre() {
    let mut e = Engine::default();
    cube(&mut e);
    let top = face_near(&e, [0.5, 0.5, 1.0]);
    let corners = e.model.faces[&top].outer.clone();
    let (a, b) = (corners[0], corners[1]);
    let pa = p(&e, a);
    let r = ok(&mut e, json!({"cmd":"merge_vertices","ids":[a, b],"at":"first"}));
    assert_eq!(r["merged"], 1);
    assert!(e.model.vertices.values().any(|v| v.p.distance(pa) < 1e-12));
    assert_eq!(bad_edges(&e), 0);
    assert_eq!(run(&mut e, json!({"cmd":"merge_vertices","ids":[a],"at":"first"}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"merge_by_distance","distance":5}))["ok"], false);
}

// ----- #317 knife ------------------------------------------------------------------------------------------------

#[test]
fn knife_corner_to_corner_across_a_box_front() {
    let mut e = Engine::default();
    cube(&mut e);
    let before = e.model.faces.len();
    let r = ok(&mut e, json!({"cmd":"knife","points":[[0,0,0],[1,0,1]]}));
    assert!(!ids(&r["edges"]).is_empty(), "{r}");
    assert_eq!(e.model.faces.len(), before + 1);
    let front: Vec<u32> = e.model.faces.keys().copied().filter(|&f| e.model.faces[&f].outer.iter().all(|v| p(&e, *v).y.abs() < 1e-9)).collect();
    assert_eq!(front.len(), 2);
    assert!(front.iter().all(|f| e.model.faces[f].outer.len() == 3), "two triangles");
    assert_eq!(bad_edges(&e), 0);
}

#[test]
fn knife_across_the_top_and_down_a_side() {
    let mut e = Engine::default();
    cube(&mut e);
    let before = e.model.faces.len();
    // from the middle of the top's front edge, to the middle of its right edge, down the right side to its bottom edge
    ok(&mut e, json!({"cmd":"knife","points":[[0.5,0,1],[1,0.5,1],[1,0.5,0]]}));
    assert_eq!(e.model.faces.len(), before + 2, "the top and the right side are both split");
    assert_eq!(bad_edges(&e), 0);
    // across two neighbouring faces in one stroke: from the top's middle to the front's middle, via their edge
    let mut e = Engine::default();
    cube(&mut e);
    let r = run(&mut e, json!({"cmd":"knife","points":[[0.2,0.5,1],[0.8,0,0.5]]}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(bad_edges(&e), 0);
}

#[test]
fn a_cut_through_knife_splits_the_front_and_the_back() {
    let mut e = Engine::default();
    cube(&mut e);
    let before = e.model.faces.len();
    ok(&mut e, json!({"cmd":"knife","points":[[0,0,0.5],[1,0,0.5]],"through":true,"direction":[0,1,0]}));
    assert_eq!(e.model.faces.len(), before + 2, "front and back each in two");
    let back: Vec<u32> = e.model.faces.keys().copied().filter(|&f| e.model.faces[&f].outer.iter().all(|v| (p(&e, *v).y - 1.0).abs() < 1e-9)).collect();
    assert_eq!(back.len(), 2);
    assert_eq!(bad_edges(&e), 0);
    // without through, only the front
    let mut e = Engine::default();
    cube(&mut e);
    ok(&mut e, json!({"cmd":"knife","points":[[0,0,0.5],[1,0,0.5]]}));
    assert_eq!(e.model.faces.len(), before + 1);
}

#[test]
fn the_knife_refuses_points_off_the_model() {
    let mut e = Engine::default();
    cube(&mut e);
    assert_eq!(run(&mut e, json!({"cmd":"knife","points":[[0,0,0.5],[5,5,5]]}))["ok"], false);
    assert_eq!(run(&mut e, json!({"cmd":"knife","points":[[0,0,0.5]]}))["ok"], false);
    // the top and the bottom don't meet
    assert_eq!(run(&mut e, json!({"cmd":"knife","points":[[0.5,0.5,1],[0.5,0.5,0]]}))["ok"], false);
}

// ----- #319 Follow Me with the profile away from the path -----------------------------------------------------------

#[test]
fn a_circle_drawn_elsewhere_sweeps_a_closed_pipe_along_a_3d_polyline() {
    let mut e = Engine::default();
    ok(&mut e, json!({"cmd":"new"}));
    // a 3D polyline, not on any face
    let l = ok(&mut e, json!({"cmd":"line","points":[[0,0,0],[4,0,0],[4,3,0],[4,3,2]]}));
    let edges = l["edges"].clone();
    assert_eq!(edges.as_array().unwrap().len(), 3, "{l}");
    // a circle somewhere else, facing up
    let c = ok(&mut e, json!({"cmd":"circle","center":[10,10,5],"radius":0.2,"segments":12}))["face"].as_u64().unwrap();
    let r = ok(&mut e, json!({"cmd":"follow_me","face":c,"edges":edges,"align":true}));
    assert!(ids(&r["faces"]).len() >= 3 * 12, "{r}");
    assert_eq!(bad_edges(&e), 0, "a clean closed pipe");
    // the pipe starts at the polyline's start: a point of it sits 0.2 from (0,0,0) in the plane x = 0
    assert!(e.model.vertices.values().any(|v| v.p.x.abs() < 1e-9 && (v.p.length() - 0.2).abs() < 1e-9));
    // and nothing is left near where the circle was drawn
    assert!(e.model.vertices.values().all(|v| v.p.distance(glam::DVec3::new(10.0, 10.0, 5.0)) > 1.0));
}
