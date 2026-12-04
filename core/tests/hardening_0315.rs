//! Hardening for 0.3.15 (engine): long rings, pictures in deep components, big OBJ files, temporary export files.

use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::{geom, Engine};
use std::time::Instant;

fn exec(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}

fn b64(bytes: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn png(w: u32, h: u32) -> Vec<u8> {
    let mut out = vec![];
    image::GrayImage::new(w, h).write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png).unwrap();
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for &b in data {
        c ^= b as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
        }
    }
    !c
}

/// Just the header of a PNG that claims `w` x `h`.
fn claimed_png(w: u32, h: u32) -> Vec<u8> {
    let mut ihdr = vec![];
    ihdr.extend(w.to_be_bytes());
    ihdr.extend(h.to_be_bytes());
    ihdr.extend([1, 0, 0, 0, 0]);
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    for (kind, body) in [(&b"IHDR"[..], &ihdr[..]), (&b"IDAT"[..], &[0x78, 0x9c, 0x03, 0, 0, 0, 0, 1][..]), (&b"IEND"[..], &[][..])] {
        let mut chunk = kind.to_vec();
        chunk.extend(body);
        out.extend((body.len() as u32).to_be_bytes());
        out.extend(&chunk);
        out.extend(crc32(&chunk).to_be_bytes());
    }
    out
}

/// A rectangle 10 x 5 with `n` points along its bottom edge.
fn long_rectangle(n: usize) -> (Vec<DVec3>, DVec3) {
    let mut ring: Vec<DVec3> = (0..n).map(|i| DVec3::new(10.0 * i as f64 / n as f64, 0.0, 0.0)).collect();
    ring.push(DVec3::new(10.0, 0.0, 0.0));
    ring.push(DVec3::new(10.0, 5.0, 0.0));
    ring.push(DVec3::new(0.0, 5.0, 0.0));
    (ring, DVec3::Z)
}

#[test]
fn a_face_with_tens_of_thousands_of_collinear_points_triangulates_quickly() {
    for n in [20_000usize, 40_000] {
        let (ring, nrm) = long_rectangle(n);
        let t = Instant::now();
        let tris = geom::triangulate(&ring, &[], nrm);
        let took = t.elapsed();
        assert!(!tris.is_empty());
        assert!(took.as_secs_f64() < 0.5, "{n} points took {took:?}");
        let area: f64 = tris.iter().map(|t| (t[1] - t[0]).cross(t[2] - t[0]).length() * 0.5).sum();
        assert!((area - 50.0).abs() < 1e-6, "{area}");
    }
}

#[test]
fn the_t_junction_pass_still_runs_for_an_ordinary_ring_and_stops_at_the_clock() {
    // 2,000 points along the bottom: every one is an endpoint of a triangle edge
    let (ring, nrm) = long_rectangle(2_000);
    let tris = geom::triangulate(&ring, &[], nrm);
    let mut seen = std::collections::HashSet::new();
    for t in &tris {
        for p in t {
            seen.insert((p.x.to_bits(), p.y.to_bits()));
        }
    }
    assert!(seen.len() >= 2_000, "{}", seen.len());
    // under a clock that has already run out, the pass unwinds instead of running on
    let r = std::panic::catch_unwind(|| {
        sketchcraft::deadline::adopt(Some(Instant::now()));
        let (ring, nrm) = long_rectangle(3_000);
        geom::triangulate(&ring, &[], nrm).len()
    });
    sketchcraft::deadline::adopt(None);
    assert!(r.is_err(), "the loop looks at the clock");
}

#[test]
fn a_face_with_over_100000_corners_is_refused_on_import() {
    let n = 100_050;
    let mut obj = String::new();
    for i in 0..n {
        let a = i as f64 / n as f64 * std::f64::consts::TAU;
        obj.push_str(&format!("v {} {} 0\n", a.cos(), a.sin()));
    }
    obj.push('f');
    for i in 1..=n {
        obj.push_str(&format!(" {i}"));
    }
    obj.push('\n');
    let mut e = Engine::new();
    let r = exec(&mut e, json!({"cmd": "import_obj", "text": obj}));
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("corners"), "{r}");
    assert!(e.model.faces.is_empty() && e.model.instances.is_empty(), "nothing was added");
}

#[test]
fn an_oversize_picture_is_taken_out_at_any_depth() {
    // a material with a picture that claims 20000 x 20000, as a model's JSON
    let mut e = Engine::new();
    exec(&mut e, json!({"cmd": "texture", "name": "ok", "data": format!("data:image/png;base64,{}", b64(&png(8, 8)))}));
    e.model.materials.get_mut("ok").unwrap().texture.as_mut().unwrap().data = format!("data:image/png;base64,{}", b64(&claimed_png(20_000, 20_000)));
    let mat = serde_json::to_value(&e.model.materials["ok"]).unwrap();
    for depth in [1usize, 2, 3, 5, 8] {
        let mut root = serde_json::to_value(sketchcraft::model::Model::default()).unwrap();
        // definitions inside definitions, `depth` levels down, the picture in the innermost
        let mut inner = serde_json::to_value(sketchcraft::model::Model::default()).unwrap();
        inner["materials"] = json!({"ok": mat.clone()});
        for level in (1..=depth).rev() {
            let mut outer = serde_json::to_value(sketchcraft::model::Model::default()).unwrap();
            outer["definitions"] = json!({ level.to_string(): {"name": format!("L{level}"), "model": inner} });
            inner = outer;
        }
        root["definitions"] = inner["definitions"].clone();
        let mut m: sketchcraft::model::Model = serde_json::from_value(root).unwrap();
        let _ = sketchcraft::safety::take_skipped();
        m.vet_pictures();
        let said = sketchcraft::safety::take_skipped();
        assert!(!said.is_empty(), "depth {depth}: the picture is reported");
        fn any(m: &sketchcraft::model::Model) -> bool {
            m.materials.values().any(|x| x.texture.is_some()) || m.definitions.values().any(|d| any(&d.model))
        }
        assert!(!any(&m), "depth {depth}: the picture is out of the model");
    }
}

#[cfg(unix)]
#[test]
fn import_obj_by_path_refuses_a_file_over_the_open_limit_without_reading_it() {
    let dir = std::env::temp_dir().join(format!("sc-hard15-obj-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = dir.join("huge.obj");
    // a sparse file: its length is over the limit, nothing is written
    std::fs::File::create(&p).unwrap().set_len(sketchcraft::commands::MAX_OBJ_BYTES + 1).unwrap();
    let mut e = Engine::new();
    let r = exec(&mut e, json!({"cmd": "import_obj", "path": p.to_str().unwrap()}));
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("OBJ files up to"), "{r}");
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_obj_read_in_blocks_comes_out_the_same() {
    // more lines than one block (100,000), with a face that points back at an earlier vertex by a negative number
    let mut obj = String::from("o Grid\n");
    let n = 300;
    for i in 0..n {
        for j in 0..n {
            obj.push_str(&format!("v {i} {j} 0\n"));
        }
    }
    for i in 0..n - 1 {
        for j in 0..n - 1 {
            let a = i * n + j + 1;
            obj.push_str(&format!("f {a} {} {} {}\n", a + n, a + n + 1, a + 1));
        }
    }
    obj.push_str("f -1 -2 -301\n");
    let mut e = Engine::new();
    let r = exec(&mut e, json!({"cmd": "import_obj", "text": obj, "up": "z"}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["faces"].as_u64().unwrap(), ((n - 1) * (n - 1) + 1) as u64, "{r}");
}

#[cfg(unix)]
#[test]
fn exports_do_not_write_through_a_link_planted_at_the_temporary_name() {
    let dir = std::env::temp_dir().join(format!("sc-hard15-atomic-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut e = Engine::new();
    exec(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [2, 2, 0]}));
    for (kind, ext) in [("export_glb", "glb"), ("export_fbx", "fbx")] {
        for how in ["symlink", "hardlink"] {
            let victim = dir.join(format!("victim-{ext}-{how}.txt"));
            std::fs::write(&victim, "keep me").unwrap();
            let out = dir.join(format!("out-{how}.{ext}"));
            let planted = dir.join(format!(".out-{how}.{ext}.writing"));
            if how == "symlink" {
                std::os::unix::fs::symlink(&victim, &planted).unwrap();
            } else {
                std::fs::hard_link(&victim, &planted).unwrap();
            }
            let r = exec(&mut e, json!({"cmd": kind, "path": out.to_str().unwrap()}));
            assert_eq!(r["ok"], true, "{kind} {how}: {r}");
            assert_eq!(std::fs::read_to_string(&victim).unwrap(), "keep me", "{kind} {how}: the file the link points at is untouched");
            let md = std::fs::symlink_metadata(&out).unwrap();
            assert!(md.file_type().is_file() && md.len() > 100, "{kind} {how}: the export is a plain file of its own");
        }
    }
    // and no temporary file is left behind by a normal export
    let before = std::fs::read_dir(&dir).unwrap().count();
    let out = dir.join("plain.glb");
    exec(&mut e, json!({"cmd": "export_glb", "path": out.to_str().unwrap()}));
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), before + 1);
    std::fs::remove_dir_all(&dir).ok();
}


#[test]
fn many_long_rings_just_under_the_cap_stay_quick() {
    let (ring, nrm) = long_rectangle(4_990);
    let t = Instant::now();
    let mut tris = 0;
    for _ in 0..190 {
        tris += geom::triangulate(&ring, &[], nrm).len();
    }
    let took = t.elapsed();
    assert!(tris >= 190 * 4_990, "the points are still edge to edge: {tris}");
    assert!(took.as_secs_f64() < 10.0, "190 faces took {took:?}");
}

#[test]
fn one_face_line_of_endless_corners_is_refused_while_it_is_read() {
    let mut obj = String::from("v 0 0 0
v 1 0 0
v 0 1 0
f");
    for i in 0..300_000 {
        obj.push_str(&format!(" {}", i % 3 + 1));
    }
    obj.push('\n');
    let mut e = Engine::new();
    let r = exec(&mut e, json!({"cmd": "import_obj", "text": obj}));
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("corners"), "{r}");
    assert!(e.model.faces.is_empty() && e.model.instances.is_empty());
}

#[cfg(unix)]
#[test]
fn obj_stl_and_dae_exports_do_not_write_through_a_link_at_the_destination() {
    let dir = std::env::temp_dir().join(format!("sc-hard15-link-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut e = Engine::new();
    exec(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [2, 2, 0]}));
    for (cmd, file, side) in [("export_obj", "m.obj", Some("m.mtl")), ("export_stl", "m.stl", None), ("export_dae", "m.dae", None)] {
        let victim = dir.join(format!("victim-{file}"));
        std::fs::write(&victim, "keep me").unwrap();
        let dest = dir.join(file);
        std::os::unix::fs::symlink(&victim, &dest).unwrap();
        if let Some(s) = side {
            std::os::unix::fs::symlink(dir.join("victim-side"), dir.join(s)).unwrap();
        }
        std::fs::write(dir.join("victim-side"), "keep me").unwrap();
        let r = exec(&mut e, json!({"cmd": cmd, "path": dest.to_str().unwrap()}));
        assert_eq!(r["ok"], true, "{cmd}: {r}");
        assert_eq!(std::fs::read_to_string(&victim).unwrap(), "keep me", "{cmd} wrote through the link");
        assert_eq!(std::fs::read_to_string(dir.join("victim-side")).unwrap(), "keep me", "{cmd} wrote the .mtl through the link");
        assert!(!std::fs::symlink_metadata(&dest).unwrap().file_type().is_symlink() && std::fs::metadata(&dest).unwrap().len() > 0, "{cmd}");
    }
    std::fs::remove_dir_all(&dir).ok();
}
