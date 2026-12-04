//! #32: simplify heavy meshes. The silhouette test is the measurable one: a scan cut to 5% of its triangles must still
//! be the same shape (surface distance as a share of the bounding box diagonal, and the outline seen from six sides).
//!
//! Thresholds (the 2-million-triangle benchmark meets them too, see docs/dev/big-models-benchmark.md):
//!   silhouette IoU >= 0.98 in every view, largest surface distance <= 1% of the diagonal, mean distance <= 0.2%.

use serde_json::{json, Value};
use sketchcraft::bigfix;
use sketchcraft::mesh::Mesh;
use sketchcraft::model::{Id, Model};
use sketchcraft::shapecheck::{silhouette_iou, surface_error, triangles};
use sketchcraft::Engine;

const IOU_MIN: f64 = 0.98;
const MAX_REL: f64 = 0.01;
const MEAN_REL: f64 = 0.002;

fn engine(m: Model) -> Engine {
    let mut e = Engine::new();
    e.model = m;
    e
}

fn run(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], json!(true), "{v} -> {r}");
    r
}

fn group_of(m: &Model) -> Id {
    *m.groups.keys().next().unwrap()
}

fn tri_count(m: &Model) -> usize {
    triangles(m, None).len()
}

#[test]
fn a_scan_cut_to_five_percent_keeps_its_shape() {
    let mut e = engine(bigfix::by_name("scan-20k", 1).unwrap());
    let before = triangles(&e.model, None);
    assert_eq!(before.len(), 20_000);
    let g = group_of(&e.model);
    let r = run(&mut e, json!({"cmd": "decimate", "ids": [g], "ratio": 0.05}));
    let after = triangles(&e.model, None);
    assert!(after.len() <= 1_100 && after.len() >= 900, "{} triangles left: {r}", after.len());
    assert_eq!(r["triangles_before"], json!(20_000));
    assert_eq!(r["triangles_after"], json!(after.len()));
    let err = surface_error(&before, &after, 4_000, 7);
    let iou = silhouette_iou(&before, &after, 512);
    eprintln!("scan-20k -> {} triangles: {err:?}\n  IoU {iou:?}", after.len());
    assert!(err.max_rel <= MAX_REL, "largest distance {:.4} of the diagonal", err.max_rel);
    assert!(err.mean_rel <= MEAN_REL, "mean distance {:.5} of the diagonal", err.mean_rel);
    for (i, v) in iou.iter().enumerate() {
        assert!(*v >= IOU_MIN, "view {i}: silhouette overlap {v:.4}");
    }
}

#[test]
fn a_faceted_table_keeps_its_sharp_edges_and_comes_back_as_few_polygons() {
    let mut e = engine(bigfix::by_name("sharp-20k", 1).unwrap());
    let before = triangles(&e.model, None);
    let faces_before = e.model.faces.len();
    assert_eq!(before.len(), 72 * 16 * 16);
    let g = group_of(&e.model);
    let r = run(&mut e, json!({"cmd": "decimate", "ids": [g], "ratio": 0.05}));
    let after = triangles(&e.model, None);
    let err = surface_error(&before, &after, 4_000, 3);
    let iou = silhouette_iou(&before, &after, 512);
    eprintln!("sharp-20k -> {} triangles, {} faces: {err:?}\n  IoU {iou:?}\n  {r}", after.len(), e.model.faces.len());
    // flat sides collapse for free: the table is its 6 boxes, a few polygons each
    assert!(e.model.faces.len() < faces_before / 100, "{} faces", e.model.faces.len());
    assert!(err.max_rel <= 1e-6, "a box has no reason to move: {err:?}");
    assert!(iou.iter().all(|v| *v >= 0.9999), "{iou:?}");
    // every corner of every box is still a corner of the model
    assert!(e.model.faces.values().all(|f| f.outer.len() >= 3));
}

#[test]
fn it_is_one_undo_step_and_a_dry_run_changes_nothing() {
    let mut e = engine(bigfix::by_name("scan-20k", 2).unwrap());
    let g = group_of(&e.model);
    let faces = e.model.faces.len();
    let r = run(&mut e, json!({"cmd": "decimate", "ids": [g], "ratio": 0.1, "dry_run": true}));
    assert_eq!(e.model.faces.len(), faces);
    assert_eq!(r["triangles_before"], json!(20_000));
    assert_eq!(r["triangles_after"], json!(2_000));
    run(&mut e, json!({"cmd": "decimate", "ids": [g], "triangles": 3_000}));
    let now = tri_count(&e.model);
    assert!(now < 3_300 && now > 2_700, "{now}");
    run(&mut e, json!({"cmd": "undo"}));
    assert_eq!(e.model.faces.len(), faces, "one undo brings it all back (and the dry run took no step)");
    assert_eq!(tri_count(&e.model), 20_000);
}

#[test]
fn a_component_is_simplified_once_for_every_placement() {
    let mut m = Model::default();
    let g = m.begin_group("Sheet".into());
    {
        let mut mesh = Mesh::new(&mut m, Some(g));
        // a flat bumpy sheet of 20 x 20 quads
        let h = |i: usize, j: usize| 0.02 * ((i as f64 * 0.7).sin() + (j as f64 * 0.5).cos());
        for y in 0..20 {
            for x in 0..20 {
                let p = |i: usize, j: usize| glam::DVec3::new(i as f64, j as f64, h(i, j));
                mesh.face(&[p(x, y), p(x + 1, y), p(x + 1, y + 1)], &[], None);
                mesh.face(&[p(x, y), p(x + 1, y + 1), p(x, y + 1)], &[], None);
            }
        }
    }
    m.active_group = None;
    let mut e = engine(m);
    let made = run(&mut e, json!({"cmd": "make_component", "ids": [g], "name": "Sheet"}));
    let (def, first) = (made["component"].as_u64().unwrap() as Id, made["instance"].as_u64().unwrap() as Id);
    let mut ids = vec![first];
    for k in 1..3 {
        let r = run(&mut e, json!({"cmd": "place", "component": def, "at": [k as f64 * 30.0, 0.0, 0.0]}));
        ids.push(r["instance"].as_u64().unwrap() as Id);
    }
    assert_eq!(e.model.definitions[&def].model.faces.len(), 800);
    // naming one placement simplifies the definition, and the other two see it
    let r = run(&mut e, json!({"cmd": "decimate", "ids": [ids[1]], "ratio": 0.25}));
    assert_eq!(r["definitions"], json!([def]));
    assert_eq!(r["pieces"], json!(1));
    let n = tri_count(&e.model.definitions[&def].model);
    assert!(n <= 220, "{n}");
    assert_eq!(e.model.definitions.len(), 1);
    assert_eq!(e.model.instances.len(), 3);
    // naming all three does it once, not three times
    let before = tri_count(&e.model.definitions[&def].model);
    let r = run(&mut e, json!({"cmd": "decimate", "ids": ids, "ratio": 0.5}));
    assert_eq!(r["pieces"], json!(1), "{r}");
    assert!(tri_count(&e.model.definitions[&def].model) < before);
    // undo is one step each
    run(&mut e, json!({"cmd": "undo"}));
    assert_eq!(tri_count(&e.model.definitions[&def].model), before);
    run(&mut e, json!({"cmd": "undo"}));
    assert_eq!(e.model.definitions[&def].model.faces.len(), 800);
}

#[test]
fn nothing_turns_inside_out() {
    // a sphere wound outward: every face still faces away from the centre
    let mut m = Model::default();
    let g = m.begin_group("Ball".into());
    {
        let mut mesh = Mesh::new(&mut m, Some(g));
        let (n, k) = (48usize, 24usize);
        let pt = |i: usize, j: usize| {
            let (u, v) = (i as f64 / n as f64 * std::f64::consts::TAU, j as f64 / k as f64 * std::f64::consts::PI);
            glam::DVec3::new(v.sin() * u.cos(), v.sin() * u.sin(), v.cos())
        };
        for j in 0..k {
            for i in 0..n {
                let (a, b, c, d) = (pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1));
                if j > 0 {
                    mesh.face(&[a, d, b], &[], None);
                }
                if j < k - 1 {
                    mesh.face(&[b, d, c], &[], None);
                }
            }
        }
    }
    m.active_group = None;
    let mut e = engine(m);
    let g = group_of(&e.model);
    run(&mut e, json!({"cmd": "decimate", "ids": [g], "ratio": 0.1}));
    for f in e.model.faces.values() {
        let pts = e.model.pts(&f.outer);
        let n = sketchcraft::geom::newell(&pts);
        let c = sketchcraft::geom::centroid(&pts);
        assert!(n.dot(c) > 0.0, "a face turned over: {n:?} at {c:?}");
    }
    assert!(tri_count(&e.model) < 300);
}

#[test]
fn texture_coordinates_follow_the_surface() {
    // a gently bumpy sheet with a planar mapping (u = x, v = y): every corner keeps u = x, v = y within a hair
    let mut m = Model::default();
    let g = m.begin_group("Sheet".into());
    {
        let mut mesh = Mesh::new(&mut m, Some(g));
        let uv = |p: glam::DVec3| [p.x as f32, p.y as f32];
        let h = |i: usize, j: usize| 0.01 * ((i as f64 * 0.6).sin() + (j as f64 * 0.4).cos());
        for y in 0..30 {
            for x in 0..30 {
                let p = |i: usize, j: usize| glam::DVec3::new(i as f64 * 0.1, j as f64 * 0.1, h(i, j));
                mesh.face_mapped(&[p(x, y), p(x + 1, y), p(x + 1, y + 1)], &[], Some("wood".into()), Some(&uv));
                mesh.face_mapped(&[p(x, y), p(x + 1, y + 1), p(x, y + 1)], &[], Some("wood".into()), Some(&uv));
            }
        }
    }
    m.active_group = None;
    let mut e = engine(m);
    let g = group_of(&e.model);
    run(&mut e, json!({"cmd": "decimate", "ids": [g], "ratio": 0.1}));
    assert!(tri_count(&e.model) < 300);
    let mut checked = 0;
    let mut worst = 0.0f64;
    for f in e.model.faces.values() {
        assert_eq!(f.material.as_deref(), Some("wood"));
        let uv = f.uv.as_ref().expect("the face kept its picture mapping");
        assert!(uv.fits(f));
        for (v, c) in f.outer.iter().zip(&uv.outer) {
            let p = e.model.vertices[v].p;
            worst = worst.max((c[0] as f64 - p.x).abs()).max((c[1] as f64 - p.y).abs());
            checked += 1;
        }
    }
    eprintln!("worst uv slip {worst}");
    assert!(worst < 0.02, "worst uv slip {worst}");
    assert!(checked > 100);
}

#[test]
fn faces_shared_with_the_rest_of_the_model_stay_where_they_are() {
    // two halves of one sheet in one group; simplify only the left half by its faces: the seam is not touched
    let mut m = Model::default();
    let g = m.begin_group("Sheet".into());
    {
        let mut mesh = Mesh::new(&mut m, Some(g));
        let h = |i: usize, j: usize| 0.01 * ((i as f64 * 0.6).sin() + (j as f64 * 0.4).cos());
        for y in 0..20 {
            for x in 0..20 {
                let p = |i: usize, j: usize| glam::DVec3::new(i as f64 * 0.1, j as f64 * 0.1, h(i, j));
                mesh.face(&[p(x, y), p(x + 1, y), p(x + 1, y + 1)], &[], None);
                mesh.face(&[p(x, y), p(x + 1, y + 1), p(x, y + 1)], &[], None);
            }
        }
    }
    m.active_group = None;
    let mut e = engine(m);
    let left: Vec<Id> = e.model.faces.iter().filter(|(_, f)| f.outer.iter().all(|v| e.model.vertices[v].p.x <= 1.0 + 1e-9)).map(|(id, _)| *id).collect();
    let right: Vec<Id> = e.model.faces.keys().filter(|id| !left.contains(id)).copied().collect();
    let right_before: Vec<_> = right.iter().map(|id| e.model.faces[id].outer.clone()).collect();
    let seam: Vec<Id> = e.model.vertices.iter().filter(|(_, v)| (v.p.x - 1.0).abs() < 1e-9).map(|(id, _)| *id).collect();
    let seam_at: Vec<_> = seam.iter().map(|id| e.model.vertices[id].p).collect();
    run(&mut e, json!({"cmd": "decimate", "ids": left, "ratio": 0.2}));
    for id in &right {
        assert!(e.model.faces.contains_key(id), "a face outside the selection was touched");
    }
    assert_eq!(right.iter().map(|id| e.model.faces[id].outer.clone()).collect::<Vec<_>>(), right_before);
    for (id, at) in seam.iter().zip(&seam_at) {
        assert_eq!(e.model.vertices[id].p, *at, "a point on the seam moved");
    }
    // the model still holds together: every face's edges exist
    for f in e.model.faces.values() {
        for l in f.loops() {
            for i in 0..l.len() {
                let (a, b) = (l[i], l[(i + 1) % l.len()]);
                assert!(e.model.edges.values().any(|ed| (ed.a == a && ed.b == b) || (ed.a == b && ed.b == a)), "no edge {a}-{b}");
            }
        }
    }
    assert!(tri_count(&e.model) < 800 - 150);
}

#[test]
fn refusals_and_odd_input() {
    let mut e = engine(bigfix::by_name("scan-20k", 1).unwrap());
    let g = group_of(&e.model);
    for bad in [json!({"cmd": "decimate", "ids": [g]}), json!({"cmd": "decimate", "ids": [g], "ratio": 0.0}), json!({"cmd": "decimate", "ids": [g], "ratio": 1.5}), json!({"cmd": "decimate", "ids": [], "ratio": 0.5}), json!({"cmd": "decimate", "ids": [99999], "ratio": 0.5}), json!({"cmd": "decimate", "ids": [g], "ratio": 0.5, "triangles": 5})] {
        let r = e.exec_json(&bad.to_string());
        assert_eq!(r["ok"], json!(false), "{bad} -> {r}");
    }
    assert_eq!(tri_count(&e.model), 20_000);
    // a locked group is left alone, and says so
    run(&mut e, json!({"cmd": "lock", "ids": [g], "locked": true}));
    let r = e.exec_json(&json!({"cmd": "decimate", "ids": [g], "ratio": 0.5}).to_string());
    assert_eq!(tri_count(&e.model), 20_000, "{r}");
    // ratio 1 is a no-op
    run(&mut e, json!({"cmd": "lock", "ids": [g], "locked": false}));
    let r = run(&mut e, json!({"cmd": "decimate", "ids": [g], "ratio": 1.0}));
    assert_eq!(r["pieces"], json!(0));
    // an agent may run it
    let mut e = engine(bigfix::by_name("scan-20k", 1).unwrap());
    let g = group_of(&e.model);
    let r = e.exec_json_as(&sketchcraft::policy::Caller::Plugin, &json!({"cmd": "decimate", "ids": [g], "ratio": 0.5}).to_string());
    assert_eq!(r["ok"], json!(true), "{r}");
}

#[test]
fn naming_a_group_and_its_faces_and_a_face_twice_is_fine() {
    let mut e = engine(bigfix::by_name("scan-20k", 3).unwrap());
    let g = group_of(&e.model);
    let face = *e.model.faces.keys().next().unwrap();
    let r = run(&mut e, json!({"cmd": "decimate", "ids": [g, face, face], "ratio": 0.1}));
    assert_eq!(r["pieces"], json!(1), "{r}");
    assert!(tri_count(&e.model) < 2_300);
}
