//! #31: the heavy operations give the same result on one thread and on many. Scene bytes, export bytes, imports, and the
//! model after soften, intersect, decimate and a boolean must be the same, so commands, undo, scripting and saved files
//! never depend on the thread count.

use serde_json::json;
use sketchcraft::model::Model;
use sketchcraft::par::with_threads;
use sketchcraft::Engine;

const MODELS: [&str; 5] = ["house", "nested-small", "site-1k", "scan-20k", "sharp-20k"];

fn model_json(m: &Model) -> Vec<u8> {
    serde_json::to_vec(m).unwrap()
}

fn scratch(tag: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("sketchcraft-par-{}-{tag}", sketchcraft::par::process_id()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// Run `f` on 1 thread and on 2, 4 and 8, and require the same result each time.
fn same<T: PartialEq + std::fmt::Debug>(what: &str, f: impl Fn() -> T) {
    let one = with_threads(1, &f);
    for n in [2, 4, 8] {
        let many = with_threads(n, &f);
        assert!(one == many, "{what}: the result with {n} threads differs from one thread");
    }
}

#[test]
fn the_thread_count_is_what_was_asked() {
    assert_eq!(with_threads(1, sketchcraft::par::threads), 1);
    assert_eq!(with_threads(4, sketchcraft::par::threads), 4);
}

#[test]
fn scenes_are_the_same() {
    for name in MODELS {
        let model = sketchcraft::bigfix::by_name(name, 1).unwrap();
        same(&format!("{name} binary scene"), || {
            let (s, bulk) = sketchcraft::scene::build_parts_binary(&model, None);
            bulk.encode(s)
        });
        same(&format!("{name} json scene"), || sketchcraft::scene::build(&model, None).to_string());
        same(&format!("{name} world faces"), || serde_json::to_string(&model.world_faces().iter().map(|f| (f.owner, f.outer.clone(), f.normal)).collect::<Vec<_>>()).unwrap());
        same(&format!("{name} world edges"), || model.world_edges().iter().map(|e| (e.owner, e.a.to_array(), e.b.to_array(), e.soft)).map(|t| format!("{t:?}")).collect::<Vec<_>>());
    }
}

#[test]
fn exports_are_the_same() {
    let dir = scratch("exports");
    for name in MODELS {
        let model = sketchcraft::bigfix::by_name(name, 1).unwrap();
        for ext in ["obj", "glb", "stl"] {
            same(&format!("{name} .{ext}"), || {
                let p = dir.join(format!("m.{ext}"));
                let path = p.to_str().unwrap();
                let n = match ext {
                    "obj" => sketchcraft::export::write_obj(&model, path).unwrap(),
                    "glb" => sketchcraft::export::write_glb(&model, path).unwrap(),
                    _ => sketchcraft::export::write_stl(&model, path, 1.0).unwrap(),
                };
                let mut bytes = std::fs::read(&p).unwrap();
                if ext == "obj" {
                    bytes.extend(std::fs::read(dir.join("m.mtl")).unwrap_or_default());
                }
                (n, bytes)
            });
        }
    }
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_obj_import_is_the_same() {
    let dir = scratch("import");
    let model = sketchcraft::bigfix::by_name("house", 1).unwrap();
    let p = dir.join("m.obj");
    sketchcraft::export::write_obj(&model, p.to_str().unwrap()).unwrap();
    let text = std::fs::read_to_string(&p).unwrap();
    same("obj import", || {
        let mut m = Model::default();
        let r = sketchcraft::import::import_obj(&mut m, &text, Some(&dir), "t", false, 1.0, glam::DVec3::ZERO).unwrap();
        (r.faces, r.groups, r.skipped, model_json(&m))
    });
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn soften_and_intersect_are_the_same() {
    for name in ["house", "site-1k", "sharp-20k"] {
        let model = sketchcraft::bigfix::by_name(name, 1).unwrap();
        same(&format!("{name} soften coplanar"), || {
            let mut m = model.clone();
            let n = m.soften_coplanar();
            (n, model_json(&m))
        });
        let ids: Vec<u32> = model.groups.keys().copied().take(3).collect();
        if !ids.is_empty() {
            same(&format!("{name} intersect"), || {
                let mut m = model.clone();
                let n = m.intersect(&ids, true).ok();
                (n, model_json(&m))
            });
        }
    }
}

#[test]
fn decimate_is_the_same() {
    for name in ["scan-20k", "sharp-20k"] {
        let model = sketchcraft::bigfix::by_name(name, 1).unwrap();
        let ids: Vec<u32> = model.groups.keys().copied().take(1).collect();
        same(&format!("{name} decimate"), || {
            let mut e = Engine::new();
            e.model = model.clone();
            let r = e.exec_json(&json!({"cmd": "decimate", "ids": ids, "ratio": 0.2}).to_string());
            assert_eq!(r["ok"], true, "{r}");
            let after = model_json(&e.model);
            // and undo puts it back
            e.exec_json(&json!({"cmd": "undo"}).to_string());
            (after, model_json(&e.model))
        });
    }
}

#[test]
fn booleans_are_the_same() {
    use glam::{DQuat, DVec3};
    use sketchcraft::csg::{boolean, prism, Op, Poly};
    let n = 90;
    let ring: Vec<DVec3> = (0..n)
        .map(|i| {
            let a = i as f64 / n as f64 * std::f64::consts::TAU;
            DVec3::new(a.cos(), a.sin() * 0.8, 0.0)
        })
        .collect();
    let a = prism(&ring, DVec3::new(0.0, 0.0, 2.0), Some("a".into()));
    let rot = DQuat::from_rotation_x(1.1) * DQuat::from_rotation_y(0.4);
    let b: Vec<Poly> = prism(&ring, DVec3::new(0.0, 0.0, 2.0), Some("b".into()))
        .into_iter()
        .filter_map(|p| Poly::new(p.pts.iter().map(|v| rot * (*v - DVec3::new(0.0, 0.0, 1.0)) + DVec3::new(0.1, 0.05, 1.0)).collect(), p.material.clone()))
        .collect();
    for (name, op) in [("union", Op::Union), ("subtract", Op::Subtract), ("intersect", Op::Intersect)] {
        same(&format!("boolean {name}"), || {
            boolean(a.clone(), b.clone(), op).unwrap().into_iter().map(|p| (p.material, p.pts.iter().map(|v| [v.x.to_bits(), v.y.to_bits(), v.z.to_bits()]).collect::<Vec<_>>())).collect::<Vec<_>>()
        });
    }
}

#[test]
fn a_solid_command_gives_the_same_model() {
    // two boxes as groups, then a union through the command, as the app runs it
    let run = || {
        let mut e = Engine::new();
        for (x, y) in [(0.0, 0.0), (1.0, 1.0)] {
            for c in [
                json!({"cmd": "begin_group"}),
                json!({"cmd": "rect", "x": x, "y": y, "w": 3.0, "h": 3.0}),
                json!({"cmd": "pushpull", "face": null, "dist": 3.0}),
                json!({"cmd": "end_group"}),
            ] {
                e.exec_json(&c.to_string());
            }
        }
        let ids: Vec<u32> = e.model.groups.keys().copied().collect();
        e.exec_json(&json!({"cmd": "solid", "op": "union", "ids": ids}).to_string());
        model_json(&e.model)
    };
    same("solid union command", run);
}
