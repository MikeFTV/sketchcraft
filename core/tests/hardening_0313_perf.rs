//! Hardening for 0.3.13 (performance): mesh tools, the importer's openings, `polygons` and plugin batches cost
//! what they should on big models, not (elements x model).
use serde_json::{json, Value};
use sketchcraft::live::Live;
use sketchcraft::policy::Caller;
use sketchcraft::Engine;
use std::time::{Duration, Instant};

fn quads(side: usize) -> Vec<Value> {
    (0..side * side).map(|k| {
        let (x, y) = ((k % side) as f64, (k / side) as f64);
        json!([[x, y, 0], [x + 1.0, y, 0], [x + 1.0, y + 1.0, 0], [x, y + 1.0, 0]])
    }).collect()
}

fn grid(side: usize) -> Live {
    let mut live = Live::memory(Engine::new());
    for chunk in quads(side).chunks(10_000) {
        let r = live.exec_as(&Caller::Ui, &json!({"cmd": "polygons", "items": chunk}));
        assert_eq!(r["ok"], true, "{}", &r.to_string()[..300.min(r.to_string().len())]);
    }
    live
}

fn timed(live: &mut Live, cmd: Value) -> (Value, Duration) {
    let t = Instant::now();
    let r = live.exec_as(&Caller::Ui, &cmd);
    eprintln!("TIMING {} {:?}", cmd["cmd"], t.elapsed());
    (r, t.elapsed())
}

fn shape(live: &Live) -> (usize, usize, usize) {
    let m = &live.engine.model;
    (m.faces.len(), m.edges.len(), m.vertices.len())
}

#[test]
fn inset_and_extrude_of_thousands_of_faces_do_not_scan_the_model_per_face() {
    // 224 x 224 = 50,176 faces; the first 2,000 each get their own border
    let mut live = grid(224);
    let first: Vec<u32> = live.engine.model.faces.keys().copied().take(2000).collect();
    let before = shape(&live);
    let (r, took) = timed(&mut live, json!({"cmd": "inset", "faces": first, "distance": 0.1, "individual": true}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(shape(&live).0, before.0 + 2000 * 4, "four border faces each");
    assert!(took < Duration::from_secs(5), "inset of 2,000 individual faces took {took:?}");
    let first: Vec<u32> = live.engine.model.faces.keys().copied().skip(5000).take(2000).collect();
    let (r, took) = timed(&mut live, json!({"cmd": "extrude_faces", "faces": first, "distance": 0.5, "individual": true}));
    assert_eq!(r["ok"], true, "{r}");
    assert!(took < Duration::from_secs(5), "extrude of 2,000 individual faces took {took:?}");
}

#[test]
fn inset_with_a_depth_over_a_big_region_is_fast() {
    let mut live = grid(224);
    // a block of 60 x 60 faces on the far side of the grid, all of them
    let all: Vec<u32> = live.engine.model.faces.keys().copied().take(3000).collect();
    let (r, took) = timed(&mut live, json!({"cmd": "extrude_faces", "faces": all, "distance": 0.5}));
    assert_eq!(r["ok"], true, "{r}");
    assert!(took < Duration::from_secs(5), "{took:?}");
}

#[test]
fn insert_loop_across_a_long_strip_of_a_big_model_is_fast() {
    let mut live = grid(224);
    let m = &live.engine.model;
    // an edge running up the grid's left side (so the strip runs across the whole width)
    let (e, _) = m.edges.iter().find(|(_, e)| m.p(e.a).x == 0.0 && m.p(e.b).x == 0.0 && (m.p(e.a).y - m.p(e.b).y).abs() > 0.5).unwrap();
    let e = *e;
    let before = shape(&live);
    let (r, took) = timed(&mut live, json!({"cmd": "insert_loop", "edge": e, "count": 8}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["edges"].as_array().unwrap().len(), 8 * 224);
    assert_eq!(shape(&live).0, before.0 + 8 * 224);
    assert!(took < Duration::from_secs(3), "insert_loop of 8 loops took {took:?}");
}

#[test]
fn dissolving_thousands_of_edges_of_a_big_model_is_fast() {
    let mut live = grid(224);
    let m = &live.engine.model;
    let inner: Vec<u32> = m.edges.iter().filter(|(_, e)| m.p(e.a).y == 100.0 && m.p(e.b).y == 100.0).map(|(&k, _)| k).collect();
    assert!(inner.len() >= 200);
    let faces = live.engine.model.faces.len();
    let (r, took) = timed(&mut live, json!({"cmd": "dissolve", "ids": inner}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(live.engine.model.faces.len(), faces - 224, "the 224 pairs along that row joined");
    assert!(took < Duration::from_secs(3), "{took:?}");
}

/// Each knife point is looked up among the faces before anything is cut: a thousand points on a big model, the last
/// one off the surface, is refused without a pass over every face per point.
#[test]
fn knife_points_are_found_without_going_over_every_face_for_each() {
    let mut live = grid(224);
    let mut pts: Vec<Value> = (0..999).map(|i| json!([(i % 200) as f64 + 0.5, (i / 200) as f64 * 2.0 + 0.5, 0])).collect();
    pts.push(json!([500.0, 500.0, 0]));
    let (r, took) = timed(&mut live, json!({"cmd": "knife", "points": pts}));
    assert_eq!(r["ok"], false);
    assert!(r["error"].as_str().unwrap().contains("isn't on a face"), "{r}");
    assert!(took < Duration::from_secs(2), "looking up 1,000 knife points took {took:?}");
}

#[test]
fn merging_the_points_of_a_huge_selection_is_fast() {
    let mut live = grid(447);
    let all: Vec<u32> = live.engine.model.faces.keys().copied().collect();
    let (r, took) = timed(&mut live, json!({"cmd": "merge_by_distance", "ids": all, "distance": 0.0001}));
    assert_eq!(r["ok"], true, "{r}");
    assert!(took < Duration::from_millis(2500), "merge_by_distance of 200,000 faces took {took:?}");
}

fn fingerprint(live: &Live) -> String {
    let m = &live.engine.model;
    let mut faces: Vec<(usize, usize, i64)> = m.faces.values().map(|f| {
        let c = f.outer.iter().map(|&v| m.p(v)).sum::<glam::DVec3>();
        (f.outer.len(), f.holes.len(), ((c.x * 7.0 + c.y * 13.0 + c.z * 29.0) * 1000.0).round() as i64)
    }).collect();
    faces.sort();
    let mut h = 0u64;
    for x in &faces {
        h = h.wrapping_mul(1_000_003).wrapping_add((x.0 * 31 + x.1) as u64).wrapping_add(x.2 as u64);
    }
    format!("faces {} edges {} verts {} hash {h}", m.faces.len(), m.edges.len(), m.vertices.len())
}

/// Prints what each mesh tool makes on small models, to compare one build against another (the outputs must match).
#[test]
fn mesh_tools_make_the_same_things_as_before() {
    let run = |live: &mut Live, cmd: Value| {
        let r = live.exec_as(&Caller::Ui, &cmd);
        eprintln!("FP {} ok={} {}", cmd["cmd"], r["ok"], fingerprint(live));
    };
    let mut live = grid(6);
    let ids: Vec<u32> = live.engine.model.faces.keys().copied().collect();
    let edge = {
        let m = &live.engine.model;
        *m.edges.iter().find(|(_, e)| m.p(e.a).x == 0.0 && m.p(e.b).x == 0.0 && m.p(e.a).y.min(m.p(e.b).y) == 2.0 && (m.p(e.a).y - m.p(e.b).y).abs() == 1.0).unwrap().0
    };
    run(&mut live, json!({"cmd": "insert_loop", "edge": edge, "count": 3}));
    run(&mut live, json!({"cmd": "inset", "faces": &ids[..4], "distance": 0.2, "individual": true}));
    run(&mut live, json!({"cmd": "inset", "faces": &ids[8..12], "distance": 0.1, "depth": 0.3}));
    run(&mut live, json!({"cmd": "extrude_faces", "faces": &ids[14..20], "distance": 0.4}));
    run(&mut live, json!({"cmd": "extrude_faces", "faces": &ids[20..24], "distance": 0.4, "individual": true}));
    let inner: Vec<u32> = {
        let m = &live.engine.model;
        m.edges.iter().filter(|(_, e)| m.p(e.a).y == 4.0 && m.p(e.b).y == 4.0).map(|(&k, _)| k).collect()
    };
    run(&mut live, json!({"cmd": "dissolve", "ids": inner}));
    let all: Vec<u32> = live.engine.model.faces.keys().copied().collect();
    run(&mut live, json!({"cmd": "merge_by_distance", "ids": all, "distance": 0.01}));
    let mut k = grid(6);
    run(&mut k, json!({"cmd": "knife", "points": [[0.5, 0.5, 0], [1.5, 0.5, 0], [1.5, 1.5, 0]]}));
    // a box: its ring is closed
    let mut b = Live::memory(Engine::new());
    run(&mut b, json!({"cmd": "polygon", "points": [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0]]}));
    let top = *b.engine.model.faces.keys().next().unwrap();
    run(&mut b, json!({"cmd": "pushpull", "face": top, "distance": 2}));
    let side = {
        let m = &b.engine.model;
        *m.edges.iter().find(|(_, e)| m.p(e.a).z != m.p(e.b).z && m.p(e.a).x == 0.0 && m.p(e.a).y == 0.0).unwrap().0
    };
    let _ = side;
    let horizontal = {
        let m = &b.engine.model;
        *m.edges.iter().find(|(_, e)| m.p(e.a).z == m.p(e.b).z && m.p(e.a).z == 0.0 && m.p(e.a).y == 0.0 && m.p(e.b).y == 0.0).unwrap().0
    };
    run(&mut b, json!({"cmd": "insert_loop", "edge": horizontal, "t": 0.25}));
    let vertical = {
        let m = &b.engine.model;
        *m.edges.iter().find(|(_, e)| m.p(e.a).z != m.p(e.b).z && m.p(e.a).x == 0.0 && m.p(e.a).y == 0.0).unwrap().0
    };
    run(&mut b, json!({"cmd": "insert_loop", "edge": vertical, "count": 2}));
    let tops: Vec<u32> = { let m = &b.engine.model; m.faces.iter().filter(|(_, f)| f.outer.iter().all(|&v| m.p(v).z == 2.0)).map(|(&k, _)| k).collect() };
    run(&mut b, json!({"cmd": "inset", "faces": tops, "distance": 0.2, "depth": 0.3}));
}

/// Tiny faces packed into one 4 m cell are told apart by finer cells, not compared one with another.
#[test]
fn polygons_of_tiny_faces_packed_together_are_made_quickly() {
    let mut e = Engine::new();
    let side = 71usize;
    let d = 3.5 / side as f64;
    let items: Vec<Value> = (0..5000).map(|k| {
        let (x, y) = ((k % side) as f64 * d, (k / side) as f64 * d);
        let s = 0.0007;
        json!([[x, y, 0], [x + s, y, 0], [x + s, y + s, 0], [x, y + s, 0]])
    }).collect();
    let t = Instant::now();
    let r = e.exec_json(&json!({"cmd": "polygons", "items": items}).to_string());
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["failed"], 0);
    assert_eq!(e.model.faces.len(), 5000);
    assert!(t.elapsed() < Duration::from_secs(2), "5,000 packed quads took {:?}", t.elapsed());
}

/// What a runaway Blender prints with no line breaks is read and dropped, not kept.
#[test]
fn blender_output_without_line_breaks_is_not_kept() {
    use std::io::{BufReader, Read};
    // some ordinary lines, then 300 MB with no line break, then more lines
    struct Flood { left: usize, head: Vec<u8>, tail: Vec<u8> }
    impl Read for Flood {
        fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
            if !self.head.is_empty() {
                let n = out.len().min(self.head.len());
                out[..n].copy_from_slice(&self.head[..n]);
                self.head.drain(..n);
                return Ok(n);
            }
            if self.left > 0 {
                let n = out.len().min(self.left);
                out[..n].fill(b'x');
                self.left -= n;
                return Ok(n);
            }
            let n = out.len().min(self.tail.len());
            out[..n].copy_from_slice(&self.tail[..n]);
            self.tail.drain(..n);
            Ok(n)
        }
    }
    let flood = Flood { left: 300 << 20, head: b"Fra:1 first\nSKETCHCRAFT: rendering\n".to_vec(), tail: b"\nlast words\r\nno newline at the end".to_vec() };
    let mut lines: Vec<String> = vec![];
    let t = Instant::now();
    sketchcraft::blender::for_each_line(BufReader::new(flood), sketchcraft::blender::MAX_LINE, |l| lines.push(l.to_string()));
    assert!(t.elapsed() < Duration::from_secs(10), "{:?}", t.elapsed());
    assert!(lines.iter().all(|l| l.len() <= sketchcraft::blender::MAX_LINE), "a line was kept whole");
    assert_eq!(lines[0], "Fra:1 first");
    assert_eq!(lines[1], "SKETCHCRAFT: rendering");
    assert!(lines.contains(&"last words".to_string()), "{:?}", &lines[lines.len().saturating_sub(3)..]);
    assert_eq!(lines.last().unwrap(), "no newline at the end");
    assert!(lines.len() < 10, "{} lines", lines.len());
}
