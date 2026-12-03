//! One stage-by-stage measurement of one generated big model (#35). Driven by `tools/bench/big-models.mjs`, which adds
//! peak memory and the browser stages; run alone it prints one JSON line.
//!
//!   cargo run --release -p sketchcraft-core --example big_models -- nested-1m [--seed 1] [--dir DIR] [--force]
//!
//! `--force` puts the model in the engine without Open's size check, to measure what drawing it would cost (the
//! way a local build with the limit raised, as in #296, gets there).

use serde_json::{json, Value};
use sketchcraft::live::Live;
use sketchcraft::Engine;
use std::time::Instant;

fn ms(t: Instant) -> f64 {
    (t.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let name = args.first().cloned().unwrap_or_else(|| {
        eprintln!("usage: big_models <{}> [--seed N] [--dir DIR] [--force] [--keep]", sketchcraft::bigfix::NAMES.join("|"));
        std::process::exit(2)
    });
    let flag = |f: &str| args.iter().position(|a| a == f).and_then(|i| args.get(i + 1).cloned());
    let seed: u64 = flag("--seed").and_then(|s| s.parse().ok()).unwrap_or(1);
    let dir = std::path::PathBuf::from(flag("--dir").unwrap_or_else(|| std::env::temp_dir().join("sketchcraft-bench").display().to_string()));
    std::fs::create_dir_all(&dir).unwrap();
    let force = args.iter().any(|a| a == "--force");
    let keep = args.iter().any(|a| a == "--keep");
    let mut out = json!({"model": name, "seed": seed});

    let t = Instant::now();
    let model = sketchcraft::bigfix::by_name(&name, seed).unwrap_or_else(|| {
        eprintln!("no model called {name}");
        std::process::exit(2)
    });
    out["generate_ms"] = json!(ms(t));
    out["expanded"] = json!(model.expanded_count().unwrap_or(usize::MAX));
    out["own_entities"] = json!(model.entity_count());
    out["definitions"] = json!(model.definitions.len());
    let path = dir.join(format!("{name}-{seed}.sketchcraft"));

    // save
    let mut e = Engine::new();
    e.model = model;
    let t = Instant::now();
    let r = e.exec_json(&json!({"cmd": "save", "path": path.display().to_string()}).to_string());
    out["save_ms"] = json!(ms(t));
    out["save_ok"] = r["ok"].clone();
    out["file_bytes"] = json!(std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0));
    drop(e);

    // open, as File > Open does (with its size check)
    let mut e = Engine::new();
    let t = Instant::now();
    let r = e.exec_json(&json!({"cmd": "open", "path": path.display().to_string()}).to_string());
    out["open_ms"] = json!(ms(t));
    out["open_ok"] = r["ok"].clone();
    if r["ok"] != true {
        out["open_error"] = r["error"].clone();
        if !force {
            println!("{out}");
            cleanup(&path, keep);
            return;
        }
        // as a local build with the limit raised: the file is read, the size check skipped
        let text = std::fs::read_to_string(&path).unwrap();
        let t = Instant::now();
        e.model = serde_json::from_str(&text).unwrap();
        out["read_forced_ms"] = json!(ms(t));
    }

    // the engine's two walks over the expanded model, then the whole scene
    let t = Instant::now();
    let wf = e.model.world_faces();
    out["world_faces_ms"] = json!(ms(t));
    out["world_faces"] = json!(wf.len());
    drop(wf);
    let t = Instant::now();
    let we = e.model.world_edges();
    out["world_edges_ms"] = json!(ms(t));
    out["world_edges"] = json!(we.len());
    drop(we);

    let live = Live::memory(e);
    let t = Instant::now();
    let scene: Value = live.scene();
    out["scene_build_ms"] = json!(ms(t));
    let len = |k: &str| scene[k].as_array().map_or(0, |a| a.len());
    out["viewport_vertices"] = json!(len("positions") / 3);
    out["viewport_triangles"] = json!(len("positions") / 9);
    out["viewport_edge_segments"] = json!(len("edges") / 6);
    out["scene_instances"] = json!(len("instances"));
    out["scene_faces"] = json!(len("faces"));
    out["scene_edge_list"] = json!(len("edgeList"));
    let t = Instant::now();
    let text = scene.to_string();
    out["scene_json_ms"] = json!(ms(t));
    out["scene_json_bytes"] = json!(text.len());
    // the same scene as the page now gets it (#332): the big arrays as binary numbers, no JSON for them
    let t = Instant::now();
    let bin = live.scene_binary();
    out["scene_bin_ms"] = json!(ms(t));
    out["scene_bin_bytes"] = json!(bin.len());
    drop(bin);
    // what the browser does with it first
    let t = Instant::now();
    let back: Value = serde_json::from_str(&text).unwrap();
    out["scene_parse_ms"] = json!(ms(t));
    drop(back);
    println!("{out}");
    cleanup(&path, keep);
}

fn cleanup(path: &std::path::Path, keep: bool) {
    if !keep {
        std::fs::remove_file(path).ok();
    }
}
