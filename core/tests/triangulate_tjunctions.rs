//! A face with holes is cut into triangles that meet edge to edge: no vertex of the face lies inside a triangle edge
//! (a T-junction), so exports are watertight along hole sides (#430, reported by pietervanstee).

use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::{geom, Engine};

fn v(x: f64, z: f64) -> DVec3 {
    DVec3::new(x, 0.0, z)
}

fn rect(x0: f64, z0: f64, x1: f64, z1: f64) -> Vec<DVec3> {
    vec![v(x0, z0), v(x1, z0), v(x1, z1), v(x0, z1)]
}

fn area(tris: &[[DVec3; 3]]) -> f64 {
    tris.iter().map(|t| (t[1] - t[0]).cross(t[2] - t[0]).length() * 0.5).sum()
}

/// Every input vertex that sits strictly inside some triangle edge.
fn t_junctions(tris: &[[DVec3; 3]], pts: &[DVec3]) -> Vec<DVec3> {
    let mut bad = Vec::new();
    for t in tris {
        for e in 0..3 {
            let (a, b) = (t[e], t[(e + 1) % 3]);
            let ab = b - a;
            for &p in pts {
                let s = (p - a).dot(ab) / ab.length_squared();
                if s > 1e-9 && s < 1.0 - 1e-9 && (a + ab * s).distance(p) < 1e-7 {
                    bad.push(p);
                }
            }
        }
    }
    bad
}

fn check(outer: Vec<DVec3>, holes: Vec<Vec<DVec3>>, want_area: f64) -> usize {
    let n = DVec3::new(0.0, -1.0, 0.0);
    let tris = geom::triangulate(&outer, &holes, n);
    let mut pts = outer.clone();
    for h in &holes {
        pts.extend(h);
    }
    assert!(t_junctions(&tris, &pts).is_empty(), "T-junctions: {:?}", t_junctions(&tris, &pts));
    assert!((area(&tris) - want_area).abs() < 1e-9, "area {} != {want_area}", area(&tris));
    tris.len()
}

#[test]
fn two_holes_on_a_shared_line() {
    // the issue: 6 x 3 wall with 1 x 1 holes whose corners share z = 1 and z = 2
    check(rect(0.0, 0.0, 6.0, 3.0), vec![rect(1.0, 1.0, 2.0, 2.0), rect(4.0, 1.0, 5.0, 2.0)], 16.0);
}

#[test]
fn many_holes_on_common_lines() {
    let holes: Vec<_> = (0..5).map(|i| rect(1.0 + 2.0 * i as f64, 1.0, 2.0 + 2.0 * i as f64, 2.0)).collect();
    check(rect(0.0, 0.0, 11.0, 3.0), holes, 33.0 - 5.0);
}

#[test]
fn holes_in_a_grid() {
    let mut holes = Vec::new();
    for i in 0..3 {
        for j in 0..3 {
            let (x, z) = (1.0 + 2.0 * i as f64, 1.0 + 2.0 * j as f64);
            holes.push(rect(x, z, x + 1.0, z + 1.0));
        }
    }
    check(rect(0.0, 0.0, 7.0, 7.0), holes, 49.0 - 9.0);
}

#[test]
fn collinear_points_on_the_outline() {
    let mut outer = rect(0.0, 0.0, 6.0, 3.0);
    outer.insert(1, v(2.0, 0.0));
    outer.insert(2, v(4.0, 0.0));
    outer.insert(4, v(6.0, 1.5));
    check(outer.clone(), vec![], 18.0);
    check(outer, vec![rect(1.0, 1.0, 2.0, 2.0), rect(4.0, 1.0, 5.0, 2.0)], 16.0);
}

#[test]
fn plain_faces_unchanged() {
    assert_eq!(check(rect(0.0, 0.0, 2.0, 2.0), vec![], 4.0), 2);
    assert_eq!(check(rect(0.0, 0.0, 6.0, 3.0), vec![rect(2.0, 1.0, 3.0, 2.0)], 17.0), 8);
}

fn ok(e: &mut Engine, c: Value) -> Value {
    let r = e.exec_json(&c.to_string());
    assert_eq!(r["ok"], true, "{c} -> {r}");
    r
}

#[test]
fn issue_repro_exports_obj_with_no_unpaired_hole_edges() {
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "begin_group", "name": "wall"}));
    ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [6, 0, 3]}));
    for (n, x) in [("h1", 1), ("h2", 4)] {
        ok(&mut e, json!({"cmd": "rect", "from": [x, 0, 1], "to": [x + 1, 0, 2], "as": n}));
        ok(&mut e, json!({"cmd": "delete", "ids": [format!("@{n}")]}));
    }
    ok(&mut e, json!({"cmd": "end_group"}));
    let path = std::env::temp_dir().join(format!("tj430-{}.obj", std::process::id()));
    ok(&mut e, json!({"cmd": "export_obj", "path": path.to_str().unwrap()}));
    let txt = std::fs::read_to_string(&path).unwrap();
    let _ = std::fs::remove_file(&path);
    let mut vs: Vec<[f64; 3]> = Vec::new();
    let mut edges: std::collections::HashMap<(usize, usize), i32> = Default::default();
    let key = |p: [f64; 3], vs: &Vec<[f64; 3]>| vs.iter().position(|q| (0..3).all(|k| (q[k] - p[k]).abs() < 1e-4));
    let mut faces = Vec::new();
    for l in txt.lines() {
        let w: Vec<&str> = l.split_whitespace().collect();
        if w.first() == Some(&"v") {
            let p = [w[1].parse().unwrap(), w[2].parse().unwrap(), w[3].parse().unwrap()];
            if key(p, &vs).is_none() {
                vs.push(p);
            }
        } else if w.first() == Some(&"f") {
            faces.push(w[1..].iter().map(|s| s.split('/').next().unwrap().parse::<usize>().unwrap()).collect::<Vec<_>>());
        }
    }
    // re-read raw positions so face indices can be welded
    let raw: Vec<[f64; 3]> = txt
        .lines()
        .filter(|l| l.starts_with("v "))
        .map(|l| {
            let w: Vec<f64> = l.split_whitespace().skip(1).map(|x| x.parse().unwrap()).collect();
            [w[0], w[1], w[2]]
        })
        .collect();
    let mut area = 0.0;
    for f in &faces {
        let id: Vec<usize> = f.iter().map(|&i| key(raw[i - 1], &vs).unwrap()).collect();
        let (a, b, c) = (DVec3::from(vs[id[0]]), DVec3::from(vs[id[1]]), DVec3::from(vs[id[2]]));
        area += (b - a).cross(c - a).length() * 0.5;
        for k in 0..3 {
            let (p, q) = (id[k], id[(k + 1) % 3]);
            *edges.entry((p.min(q), p.max(q))).or_default() += 1;
        }
    }
    let unpaired = edges.values().filter(|&&c| c == 1).count();
    assert_eq!(unpaired, 12, "boundary edges");
    assert!((area - 16.0).abs() < 1e-6, "area {area}");
}
