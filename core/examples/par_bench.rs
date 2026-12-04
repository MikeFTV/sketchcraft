//! Thread-scaling measurement of the heavy operations (#31). Driven by `tools/bench/big-models.mjs --scaling`; run alone it
//! prints one JSON line.
//!
//!   cargo run --release -p sketchcraft-core --example par_bench -- nested-1m [--threads 1,2,4,8] [--ops scene,obj,glb,stl,soften,decimate,obj_import]
//!   cargo run --release -p sketchcraft-core --example par_bench -- boolean [--ops union,subtract,intersect]
//!
//! Each operation runs `--runs` times (default 3) at each thread count, on the same model, and the median is kept.
//! Every run also fingerprints what it made (a hash of the bytes, or of the model), so the line shows that the result did
//! not change with the thread count (`same`).

use serde_json::{json, Value};
use sketchcraft::Engine;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::time::Instant;

fn ms(t: Instant) -> f64 {
    (t.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0
}

fn hash_bytes(b: &[u8]) -> u64 {
    let mut h = DefaultHasher::new();
    b.hash(&mut h);
    h.finish()
}

fn model_hash(m: &sketchcraft::model::Model) -> u64 {
    hash_bytes(&serde_json::to_vec(m).unwrap())
}

fn median(mut v: Vec<f64>) -> f64 {
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    v[v.len() / 2]
}

/// Two 600-sided prisms crossing at an angle: a union, subtraction or intersection that splits into tens of thousands of pieces.
fn boolean_case(n: usize) -> (Vec<sketchcraft::csg::Poly>, Vec<sketchcraft::csg::Poly>) {
    use glam::{DQuat, DVec3};
    use sketchcraft::csg::{prism, Poly};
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
    (a, b)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let name = args.first().cloned().unwrap_or_else(|| {
        eprintln!("usage: par_bench <{}|boolean> [--threads 1,2,4,8] [--ops ...] [--runs 3] [--seed 1] [--sides 600]", sketchcraft::bigfix::NAMES.join("|"));
        std::process::exit(2)
    });
    let flag = |f: &str| args.iter().position(|a| a == f).and_then(|i| args.get(i + 1).cloned());
    let threads: Vec<usize> = flag("--threads").unwrap_or_else(|| "1,2,4,8".into()).split(',').filter_map(|s| s.parse().ok()).collect();
    let runs: usize = flag("--runs").and_then(|s| s.parse().ok()).unwrap_or(3);
    let seed: u64 = flag("--seed").and_then(|s| s.parse().ok()).unwrap_or(1);
    let dir = std::env::temp_dir().join(format!("sketchcraft-parbench-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut out = json!({"model": name, "threads": threads, "runs": runs, "cores": std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0), "ops": {}});

    // one operation: `f(threads)` returns (ms, fingerprint)
    let mut measure = |out: &mut Value, op: &str, f: &mut dyn FnMut() -> (f64, u64)| {
        let mut row = json!({});
        let mut first: Option<u64> = None;
        let mut same = true;
        for &t in &threads {
            let mut times = Vec::new();
            for _ in 0..runs {
                let (time, fp) = sketchcraft::par::with_threads(t, &mut *f);
                same &= *first.get_or_insert(fp) == fp;
                times.push(time);
            }
            row[t.to_string()] = json!(median(times));
        }
        row["same"] = json!(same);
        out["ops"][op] = row.clone();
        eprintln!("{name} {op}: {row}");
    };
    let want: Vec<String> = flag("--ops").map(|s| s.split(',').map(String::from).collect()).unwrap_or_default();
    let on = |op: &str| want.is_empty() || want.iter().any(|w| w == op);

    if name == "boolean" {
        let sides: usize = flag("--sides").and_then(|s| s.parse().ok()).unwrap_or(600);
        let (a, b) = boolean_case(sides);
        out["polys"] = json!([a.len(), b.len()]);
        for (op, o) in [("union", sketchcraft::csg::Op::Union), ("subtract", sketchcraft::csg::Op::Subtract), ("intersect", sketchcraft::csg::Op::Intersect)] {
            if !on(op) {
                continue;
            }
            measure(&mut out, op, &mut || {
                let (a, b) = (a.clone(), b.clone());
                let t = Instant::now();
                let r = sketchcraft::csg::boolean(a, b, o).unwrap();
                let time = ms(t);
                let mut h = DefaultHasher::new();
                r.len().hash(&mut h);
                for p in &r {
                    for v in &p.pts {
                        v.x.to_bits().hash(&mut h);
                        v.y.to_bits().hash(&mut h);
                        v.z.to_bits().hash(&mut h);
                    }
                }
                (time, h.finish())
            });
        }
        println!("{out}");
        std::fs::remove_dir_all(&dir).ok();
        return;
    }

    let model = sketchcraft::bigfix::by_name(&name, seed).unwrap_or_else(|| {
        eprintln!("no model called {name}");
        std::process::exit(2)
    });
    out["own_entities"] = json!(model.entity_count());

    if on("scene") {
        measure(&mut out, "scene", &mut || {
            let t = Instant::now();
            let (s, bulk) = sketchcraft::scene::build_parts_binary(&model, None);
            let bytes = bulk.encode(s);
            (ms(t), hash_bytes(&bytes))
        });
    }
    if on("scene_json") {
        measure(&mut out, "scene_json", &mut || {
            let t = Instant::now();
            let s = sketchcraft::scene::build(&model, None);
            let time = ms(t);
            (time, hash_bytes(s.to_string().as_bytes()))
        });
    }
    let obj = dir.join("m.obj");
    if on("obj") {
        measure(&mut out, "obj", &mut || {
            let t = Instant::now();
            sketchcraft::export::write_obj(&model, obj.to_str().unwrap()).unwrap();
            let time = ms(t);
            (time, hash_bytes(&std::fs::read(&obj).unwrap()))
        });
    }
    if on("glb") {
        let p = dir.join("m.glb");
        measure(&mut out, "glb", &mut || {
            let t = Instant::now();
            sketchcraft::export::write_glb(&model, p.to_str().unwrap()).unwrap();
            let time = ms(t);
            (time, hash_bytes(&std::fs::read(&p).unwrap()))
        });
    }
    if on("stl") {
        let p = dir.join("m.stl");
        measure(&mut out, "stl", &mut || {
            let t = Instant::now();
            sketchcraft::export::write_stl(&model, p.to_str().unwrap(), 1.0).unwrap();
            let time = ms(t);
            (time, hash_bytes(&std::fs::read(&p).unwrap()))
        });
    }
    if on("obj_import") {
        // the OBJ the model exports, read back in
        sketchcraft::export::write_obj(&model, obj.to_str().unwrap()).unwrap();
        let text = std::fs::read_to_string(&obj).unwrap();
        measure(&mut out, "obj_import", &mut || {
            let mut m = sketchcraft::model::Model::default();
            let t = Instant::now();
            sketchcraft::import::import_obj(&mut m, &text, Some(&dir), "bench", false, 1.0, glam::DVec3::ZERO).unwrap();
            let time = ms(t);
            (time, model_hash(&m))
        });
    }
    if on("soften") {
        measure(&mut out, "soften", &mut || {
            let mut m = model.clone();
            let t = Instant::now();
            let n = m.soften_coplanar();
            let time = ms(t);
            let mut h = DefaultHasher::new();
            n.hash(&mut h);
            m.edges.values().for_each(|e| e.soft.hash(&mut h));
            (time, h.finish())
        });
    }
    if on("intersect") {
        // every group against the rest of the model
        let ids: Vec<u32> = model.groups.keys().copied().take(3).collect();
        if !ids.is_empty() {
            measure(&mut out, "intersect", &mut || {
                let mut m = model.clone();
                let t = Instant::now();
                let n = m.intersect(&ids, true).unwrap_or(0);
                let time = ms(t);
                (time, hash_bytes(&n.to_le_bytes()) ^ m.edges.len() as u64)
            });
        }
    }
    if on("decimate") {
        let group = model.groups.keys().next().copied();
        let ids: Vec<u32> = group.into_iter().collect();
        measure(&mut out, "decimate", &mut || {
            let mut e = Engine::new();
            e.model = model.clone();
            let t = Instant::now();
            let r = e.exec_json(&json!({"cmd": "decimate", "ids": ids, "ratio": 0.05}).to_string());
            let time = ms(t);
            (time, model_hash(&e.model) ^ (r["ok"] == true) as u64)
        });
    }
    println!("{out}");
    std::fs::remove_dir_all(&dir).ok();
}
