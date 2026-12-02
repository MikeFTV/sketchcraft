//! One-click render with Blender (#318). The render test runs only where Blender is installed (it is skipped, with a
//! note, elsewhere); the rest always runs.

use serde_json::{json, Value};
use sketchcraft::policy::{vet, Caller};
use sketchcraft::Engine;

fn run(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn house(e: &mut Engine) {
    run(e, json!({"cmd":"new"}));
    let f = run(e, json!({"cmd":"rect","from":[0,0,0],"to":[4,3,0]}))["face"].clone();
    run(e, json!({"cmd":"pushpull","face":f,"distance":2.5,"toward":[0,0,1]}));
    run(e, json!({"cmd":"material","name":"Window glass","color":[0.6,0.8,0.9],"glass":true}));
    run(e, json!({"cmd":"material","name":"Lamp","color":[1.0,0.9,0.7],"emission":20}));
    let w = run(e, json!({"cmd":"rect","from":[1,0,1],"to":[2,0,2]}))["face"].clone();
    run(e, json!({"cmd":"paint","ids":[w],"material":"Window glass"}));
    let l = run(e, json!({"cmd":"rect","from":[2.5,0,1],"to":[3,0,1.5]}))["face"].clone();
    run(e, json!({"cmd":"paint","ids":[l],"material":"Lamp"}));
}

#[test]
fn the_glb_says_which_faces_are_glass_and_which_glow() {
    let mut e = Engine::default();
    house(&mut e);
    let dir = std::env::temp_dir().join(format!("sc-glb-looks-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("house.glb");
    run(&mut e, json!({"cmd":"export_glb","path":path}));
    let bytes = std::fs::read(&path).unwrap();
    let len = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    let doc: Value = serde_json::from_slice(&bytes[20..20 + len]).unwrap();
    let used: Vec<&str> = doc["extensionsUsed"].as_array().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
    assert!(used.contains(&"KHR_materials_transmission") && used.contains(&"KHR_materials_emissive_strength"), "{used:?}");
    let mats = doc["materials"].as_array().unwrap();
    assert!(mats.iter().any(|m| m["extensions"]["KHR_materials_transmission"]["transmissionFactor"] == 1.0));
    assert!(mats.iter().any(|m| m["extensions"]["KHR_materials_emissive_strength"]["emissiveStrength"] == 20.0));
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_model_with_no_glass_exports_no_extensions() {
    let mut e = Engine::default();
    run(&mut e, json!({"cmd":"new"}));
    run(&mut e, json!({"cmd":"rect","from":[0,0,0],"to":[1,1,0]}));
    let dir = std::env::temp_dir().join(format!("sc-glb-plain-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("plain.glb");
    run(&mut e, json!({"cmd":"export_glb","path":path}));
    let bytes = std::fs::read(&path).unwrap();
    let len = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    let doc: Value = serde_json::from_slice(&bytes[20..20 + len]).unwrap();
    assert!(doc.get("extensionsUsed").is_none());
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn only_the_person_can_start_blender() {
    for c in ["render_blender", "blender_info", "blender_status", "blender_stop"] {
        let mut cmd = json!({"cmd": c});
        assert!(vet(&Caller::Plugin, &mut cmd).is_err(), "a plugin ran {c}");
        assert!(sketchcraft::policy::permits(&Caller::Ui, c));
        assert!(!sketchcraft::policy::permits(&Caller::Plugin, c));
    }
}

#[test]
fn progress_lines_are_read() {
    let mut p = sketchcraft::blender::Progress::default();
    sketchcraft::blender::read_line(&mut p, "SKETCHCRAFT: importing the model");
    assert_eq!(p.stage, "importing the model");
    sketchcraft::blender::read_line(&mut p, "Fra:1 Mem:120.5M (Peak 140M) | Time:00:01.23 | Remaining:00:10.20 | Scene, ViewLayer | Sample 12/64");
    assert_eq!((p.sample, p.samples), (12, 64));
}

#[test]
fn a_given_blender_that_isnt_there_is_not_found() {
    assert!(sketchcraft::blender::find(Some("/no/such/blender")).is_none());
    let mut e = Engine::default();
    let r = run(&mut e, json!({"cmd":"blender_info","blender":"/no/such/blender"}));
    assert_eq!(r["found"], false);
    let r = e.exec_json(&json!({"cmd":"render_blender","blender":"/no/such/blender"}).to_string());
    assert_eq!(r["ok"], false);
    // a path that was given but holds no Blender says so, with the path, rather than "install Blender"
    let err = r["error"].as_str().unwrap();
    assert!(err.contains("/no/such/blender") && err.contains("There's no Blender"), "{r}");
}

#[test]
fn renders_with_blender_when_it_is_installed() {
    let Some(_) = sketchcraft::blender::find(None) else {
        eprintln!("Blender isn't installed here: the render test is skipped");
        return;
    };
    let mut e = Engine::default();
    house(&mut e);
    let r = run(&mut e, json!({"cmd":"render_blender","samples":4,"width":160,"height":100,"denoise":false}));
    assert_eq!(r["started"], true);
    let t0 = std::time::Instant::now();
    let done = loop {
        let s = run(&mut e, json!({"cmd":"blender_status"}));
        if s["running"] == false {
            break s;
        }
        assert!(t0.elapsed().as_secs() < 300, "Blender took over 5 minutes: {s}");
        std::thread::sleep(std::time::Duration::from_millis(250));
    };
    assert!(done.get("error").is_none(), "{done}");
    let img = done["image"].as_str().unwrap();
    assert!(img.starts_with("data:image/png;base64,") && img.len() > 1000, "a picture came back");
    assert!(done["blend"].as_str().is_some_and(|b| std::path::Path::new(b).is_file()), "and the .blend to open in Blender");
}

/// The folder a render works in is new, private and not named after anything guessable.
#[cfg(unix)]
#[test]
fn the_render_folder_is_private_and_unguessable() {
    use std::os::unix::fs::PermissionsExt;
    let base = std::env::temp_dir().join(format!("sc-fake-blender-{}", std::process::id()));
    std::fs::create_dir_all(&base).unwrap();
    let fake = base.join("blender");
    std::fs::write(&fake, "#!/bin/sh\nexit 0\n").unwrap();
    std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
    let model = sketchcraft::model::Model::default();
    let start = || {
        sketchcraft::blender::start(sketchcraft::blender::Setup {
            blender: &fake, model: &model, eye: [5.0, 5.0, 5.0], target: [0.0; 3], fov: 40.0, sun: [1.0, 1.0, 1.0],
            width: 16, height: 16, samples: 1, extra: json!({}),
        })
        .unwrap()
    };
    let (a, b) = (start(), start());
    assert_ne!(a.dir, b.dir);
    for j in [&a, &b] {
        assert_eq!(std::fs::metadata(&j.dir).unwrap().permissions().mode() & 0o777, 0o700);
        let name = j.dir.file_name().unwrap().to_string_lossy().to_string();
        assert!(!name.ends_with("-0") && !name.ends_with("-1"), "{name}");
    }
    let gone = a.dir.clone();
    drop(a);
    assert!(!gone.exists(), "the folder goes with the job");
    drop(b);
    std::fs::remove_dir_all(&base).ok();
}
