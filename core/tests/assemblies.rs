//! Parametric assemblies (#30): a profile swept along a path, railings, and stairs with a railing. Each keeps its
//! settings and `rebuild` remakes it in place.

use serde_json::{json, Value};
use sketchcraft::Engine;

fn ok(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

fn fails(e: &mut Engine, v: Value) -> String {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], false, "{v} should fail -> {r}");
    r["error"].as_str().unwrap_or_default().to_string()
}

fn gid(v: &Value) -> u64 {
    v["group"].as_u64().unwrap()
}

/// How many groups sit directly in `g` with this name.
fn kids(e: &Engine, g: u64, name: &str) -> usize {
    e.model.groups.values().filter(|x| x.parent == Some(g as u32) && x.name == name).count()
}

fn z_max(e: &Engine, g: u64) -> f64 {
    let set = e.model.subtree(g as u32);
    e.model.vertices.values().filter(|v| v.group.is_some_and(|k| set.contains(&k))).map(|v| v.p.z).fold(f64::MIN, f64::max)
}

fn corner_count(e: &Engine, g: u64) -> usize {
    let set = e.model.subtree(g as u32);
    e.model.vertices.values().filter(|v| v.group.is_some_and(|k| set.contains(&k))).count()
}

const L: [[f64; 3]; 3] = [[0.0, 0.0, 0.0], [3.0, 0.0, 0.0], [3.0, 2.0, 0.0]];

#[test]
fn a_profile_sweep_along_an_l_path_then_edited() {
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "profile_sweep", "profile": "base_trim", "path": L}));
    let g = gid(&r);
    assert_eq!(r["kind"], "sweep");
    assert_eq!(r["settings"]["profile"], "base_trim");
    assert_eq!(e.model.groups[&(g as u32)].name, "Base trim");
    let before = corner_count(&e, g);
    assert!(before >= 18, "a six-corner profile at three path points: {before}");
    assert!((z_max(&e, g) - 0.1).abs() < 1e-9, "base trim is 10 cm tall");
    // a different profile, in place
    let r = ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"profile": "crown_trim"}}));
    assert_eq!(r["settings"]["profile"], "crown_trim");
    assert_eq!(e.model.groups.len(), 1, "same group, no strays");
    assert!(z_max(&e, g) <= 1e-9, "crown trim hangs below its path");
    // a bigger one
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"profile": "base_trim", "scale": 2.0}}));
    assert!((z_max(&e, g) - 0.2).abs() < 1e-9);
    // a new path (a third leg)
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"path": [[0, 0, 0], [3, 0, 0], [3, 2, 0], [0, 2, 0]]}}));
    assert!(corner_count(&e, g) > before);
    assert_eq!(e.model.groups.len(), 1);
    // edited by hand: refused until forced
    let some_face = *e.model.faces.iter().find(|(_, f)| f.group == Some(g as u32)).map(|(k, _)| k).unwrap();
    ok(&mut e, json!({"cmd": "pushpull", "face": some_face, "distance": 0.05}));
    assert!(fails(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"scale": 1.0}})).contains("edited by hand"));
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"scale": 1.0}, "force": true}));
}

#[test]
fn a_sweep_takes_edges_for_its_path_and_its_profile() {
    let mut e = Engine::new();
    // a path drawn as lines, and a profile drawn as a loop of lines at its start
    let a = ok(&mut e, json!({"cmd": "line", "points": [[0, 0, 0], [2, 0, 0], [2, 2, 0]]}));
    let path: Vec<Value> = a["edges"].as_array().unwrap().to_vec();
    let b = ok(&mut e, json!({"cmd": "line", "points": [[0, 0.01, 0.0], [0, 0.04, 0.0], [0, 0.04, 0.05], [0, 0.01, 0.05], [0, 0.01, 0.0]]}));
    let ring: Vec<Value> = b["edges"].as_array().unwrap().to_vec();
    let r = ok(&mut e, json!({"cmd": "profile_sweep", "profile": ring, "path": path}));
    assert_eq!(r["settings"]["profile"], "custom");
    let g = gid(&r);
    assert!((z_max(&e, g) - 0.05).abs() < 1e-9, "the drawn profile is 5 cm tall: {}", z_max(&e, g));
    // the path can be changed to other edges
    let c = ok(&mut e, json!({"cmd": "line", "points": [[5, 0, 0], [8, 0, 0]]}));
    let before = corner_count(&e, g);
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"edges": c["edges"]}}));
    assert!(corner_count(&e, g) < before);
}

#[test]
fn every_built_in_profile_sweeps() {
    for (name, _) in sketchcraft::assemblies::PROFILES {
        let mut e = Engine::new();
        let r = ok(&mut e, json!({"cmd": "profile_sweep", "profile": name, "path": L}));
        assert_eq!(r["settings"]["profile"], *name);
        let c = ok(&mut e, json!({"cmd": "profile_sweep", "profile": name, "path": [[0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0], [0, 0, 0]]}));
        assert_eq!(c["settings"]["closed"], true, "{name}");
    }
}

#[test]
fn a_railing_on_a_straight_path_has_posts_and_balusters_at_the_spacing() {
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "railing", "path": [[0, 0, 0], [3, 0, 0]], "post_spacing": 1.2, "baluster_spacing": 0.12}));
    let g = gid(&r);
    // 3 m at 1.2 m: three spans of 1 m, so four posts; a baluster every 1/9 m (9 gaps): 8 a span
    assert_eq!(r["posts"], 4);
    assert_eq!(r["balusters"], 24);
    assert_eq!(kids(&e, g, "Post"), 4);
    assert_eq!(kids(&e, g, "Baluster"), 24);
    assert_eq!(kids(&e, g, "Top rail"), 1);
    assert_eq!(kids(&e, g, "Bottom rail"), 0);
    assert!((z_max(&e, g) - 0.9).abs() < 1e-9, "the top of the rail is the height: {}", z_max(&e, g));
    assert_eq!(r["settings"]["height"], 0.9);
}

#[test]
fn a_railing_on_an_l_path_puts_a_post_at_the_corner() {
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "railing", "path": L, "post_spacing": 1.5, "baluster_spacing": 0.2}));
    let g = gid(&r);
    // legs of 3 m and 2 m: spans of 1.5 (2) and 1.0 (2): posts at 0, 1.5, 3 (the corner), 4, 5
    assert_eq!(r["posts"], 5);
    // 1.5 m spans: ceil(7.5) = 8 gaps, 7 balusters, twice; 1 m spans: 5 gaps, 4 balusters, twice
    assert_eq!(r["balusters"], 7 * 2 + 4 * 2);
    assert_eq!(kids(&e, g, "Post"), 5);
    // a post stands on the corner
    let corner = e.model.groups.iter().filter(|(_, x)| x.parent == Some(g as u32) && x.name == "Post").any(|(k, _)| {
        let xs: Vec<f64> = e.model.vertices.values().filter(|v| v.group == Some(*k)).map(|v| v.p.x).collect();
        let ys: Vec<f64> = e.model.vertices.values().filter(|v| v.group == Some(*k)).map(|v| v.p.y).collect();
        (xs.iter().sum::<f64>() / xs.len() as f64 - 3.0).abs() < 1e-9 && (ys.iter().sum::<f64>() / ys.len() as f64).abs() < 1e-9
    });
    assert!(corner);
}

#[test]
fn changing_the_spacing_rebuilds_in_place() {
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "railing", "path": [[0, 0, 0], [3, 0, 0]]}));
    let g = gid(&r);
    ok(&mut e, json!({"cmd": "rename", "id": g, "name": "Porch railing"}));
    let groups_before = e.model.groups.len();
    let r = ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"baluster_spacing": 0.3}}));
    // 3 m at 1.2: four posts; 1 m spans at 0.3: 4 gaps, 3 balusters a span
    assert_eq!(r["balusters"], 9);
    assert_eq!(r["posts"], 4);
    assert_eq!(r["settings"]["baluster_spacing"], 0.3);
    assert!(e.model.groups.contains_key(&(g as u32)), "same group id");
    assert_eq!(e.model.groups[&(g as u32)].name, "Porch railing");
    assert_eq!(kids(&e, g, "Baluster"), 9, "the old balusters are gone, nothing doubled");
    assert!(e.model.groups.len() < groups_before);
    // every group in the model is the railing or inside it
    let set = e.model.subtree(g as u32);
    assert_eq!(set.len(), e.model.groups.len());
    // taller, a bottom rail, a different rail: all in place
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"height": 1.1, "bottom_rail": true, "rail_profile": "flat_handrail", "post_spacing": 3.0}}));
    assert_eq!(kids(&e, g, "Bottom rail"), 1);
    assert_eq!(kids(&e, g, "Post"), 2);
    assert!((z_max(&e, g) - 1.1).abs() < 1e-9);
    assert_eq!(e.model.groups[&(g as u32)].name, "Porch railing");
    // no vertices or faces point at a group that is gone
    assert!(e.model.faces.values().all(|f| f.group.is_none_or(|k| e.model.groups.contains_key(&k))));
    assert!(e.model.vertices.values().all(|v| v.group.is_none_or(|k| e.model.groups.contains_key(&k))));
}

#[test]
fn a_moved_railing_rebuilds_where_it_now_stands() {
    let mut e = Engine::new();
    let g = gid(&ok(&mut e, json!({"cmd": "railing", "path": [[0, 0, 0], [3, 0, 0]]})));
    ok(&mut e, json!({"cmd": "move", "ids": [g], "by": [10, 0, 2]}));
    assert_eq!(ok(&mut e, json!({"cmd": "part_info", "group": g}))["edited"], false);
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"baluster_spacing": 0.5}}));
    let set = e.model.subtree(g as u32);
    let xs: Vec<f64> = e.model.vertices.values().filter(|v| v.group.is_some_and(|k| set.contains(&k))).map(|v| v.p.x).collect();
    assert!(xs.iter().cloned().fold(f64::MAX, f64::min) > 9.9, "it stayed where it was moved to");
    assert!((z_max(&e, g) - 2.9).abs() < 1e-9);
}

#[test]
fn a_railing_closed_round_a_balcony_and_one_from_edges() {
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "railing", "path": [[0, 0, 3], [2, 0, 3], [2, 2, 3], [0, 2, 3], [0, 0, 3]], "post_spacing": 5.0}));
    assert_eq!(r["settings"]["closed"], true);
    assert_eq!(r["posts"], 4, "the corners, no doubled post where it closes");
    let a = ok(&mut e, json!({"cmd": "line", "points": [[10, 0, 0], [12, 0, 0], [12, 3, 0]]}));
    let r = ok(&mut e, json!({"cmd": "railing", "path": a["edges"]}));
    // legs of 2 m and 3 m at 1.2 m: posts at 0, 1 | 2 (corner), 3, 4 | 5 (end)
    assert_eq!(r["posts"], 6, "{r}");
}

#[test]
fn stairs_rebuild_on_rise_run_width_and_steps() {
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "stairs", "at": [0, 0, 0], "rise": 2.7, "width": 1.0, "tread": 0.28}));
    let g = gid(&r);
    assert_eq!(r["risers"], 15);
    let info = ok(&mut e, json!({"cmd": "part_info", "group": g}));
    assert_eq!(info["settings"]["rise"], 2.7);
    assert_eq!(info["settings"]["steps"], 0);
    assert_eq!(info["settings"]["railing"], "none");
    let r = ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"rise": 1.2}}));
    assert_eq!(r["risers"], 7);
    assert!((z_max(&e, g) - 1.2).abs() < 1e-9);
    let r = ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"steps": 5}}));
    assert_eq!(r["risers"], 5);
    assert!((r["riser_height"].as_f64().unwrap() - 0.24).abs() < 1e-9);
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"tread": 0.3, "width": 1.4}}));
    let xs: Vec<f64> = e.model.vertices.values().filter(|v| v.group == Some(g as u32)).map(|v| v.p.x).collect();
    assert!((xs.iter().cloned().fold(f64::MIN, f64::max) - 4.0 * 0.3).abs() < 1e-9, "run");
    let ys: Vec<f64> = e.model.vertices.values().filter(|v| v.group == Some(g as u32)).map(|v| v.p.y).collect();
    assert!((ys.iter().cloned().fold(f64::MIN, f64::max) - ys.iter().cloned().fold(f64::MAX, f64::min) - 1.4).abs() < 1e-9, "width");
    assert_eq!(e.model.groups.len(), 1);
    assert!(fails(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"steps": 900}})).contains("out of range"));
}

#[test]
fn stairs_with_a_railing_rebuild_it_with_the_stairs() {
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "stairs", "at": [0, 0, 0], "rise": 2.7, "width": 1.0, "tread": 0.28, "railing": "both"}));
    let g = gid(&r);
    let rails: Vec<u32> = e.model.groups.iter().filter(|(_, x)| x.parent == Some(g as u32) && x.name.ends_with("railing")).map(|(k, _)| *k).collect();
    assert_eq!(rails.len(), 2);
    assert_eq!(kids(&e, g, "Steps"), 1);
    // the handrail follows the slope: its top rises from the first nosing to the last, 0.9 m over each
    let top = z_max(&e, g);
    // (a round rail square to the slope sits a few mm under 0.9 m straight up)
    assert!((top - (2.7 + 0.9)).abs() < 0.01, "{top}");
    let info = ok(&mut e, json!({"cmd": "part_info", "group": g}));
    assert_eq!(info["settings"]["railing"], "both");
    // change the rise: the whole thing, railings and all, remakes in the same group
    let groups = e.model.groups.len();
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"rise": 1.9}}));
    assert!((z_max(&e, g) - (1.9 + 0.9)).abs() < 0.01);
    assert!(e.model.groups.len() < groups, "a lower stair has fewer posts, and the old ones are gone");
    assert_eq!(e.model.subtree(g as u32).len(), e.model.groups.len(), "nothing left behind outside the stairs");
    assert_eq!(kids(&e, g, "Left railing"), 1);
    assert_eq!(kids(&e, g, "Right railing"), 1);
    // one side only, wider balusters apart
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"railing": "left", "baluster_spacing": 0.3}}));
    assert_eq!(kids(&e, g, "Left railing"), 1);
    assert_eq!(kids(&e, g, "Right railing"), 0);
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"railing": "none"}}));
    assert_eq!(e.model.groups.len(), 1, "just the stairs again");
}

#[test]
fn a_turned_stair_railing_stays_on_the_stair() {
    let mut e = Engine::new();
    let g = gid(&ok(&mut e, json!({"cmd": "stairs", "at": [1, 2, 0], "rise": 1.0, "direction": 90, "railing": "right"})));
    ok(&mut e, json!({"cmd": "rebuild", "group": g, "set": {"rise": 1.4}}));
    let set = e.model.subtree(g as u32);
    let xs: Vec<f64> = e.model.vertices.values().filter(|v| v.group.is_some_and(|k| set.contains(&k))).map(|v| v.p.x).collect();
    // climbing along +Y from (1, 2): the width runs the other way, along -X; the right-hand railing is at x = 1 + 0.03
    assert!(xs.iter().cloned().fold(f64::MIN, f64::max) <= 1.0 + 1e-9 + 0.06, "{:?}", xs.iter().cloned().fold(f64::MIN, f64::max));
}

#[test]
fn the_cut_list_counts_every_railing_part() {
    let mut e = Engine::new();
    let r = ok(&mut e, json!({"cmd": "railing", "path": [[0, 0, 0], [3, 0, 0]], "bottom_rail": true}));
    let g = gid(&r);
    let parts = ok(&mut e, json!({"cmd": "parts", "ids": []}));
    let n = parts["parts"].as_array().unwrap().len();
    // 4 posts + 24 balusters + the top rail + the bottom rail
    assert_eq!(n, 4 + 24 + 2, "{parts}");
    assert!(parts["parts"].as_array().unwrap().iter().any(|p| p["name"] == "Baluster"));
    let _ = g;
    // and the stairs' own railings, with the steps
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "stairs", "at": [0, 0, 0], "rise": 1.0, "railing": "left"}));
    let parts = ok(&mut e, json!({"cmd": "parts", "ids": []}));
    let names: Vec<&str> = parts["parts"].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap()).collect();
    assert!(names.contains(&"Steps") && names.contains(&"Post") && names.contains(&"Baluster") && names.contains(&"Top rail"), "{names:?}");
}

#[test]
fn a_swept_trim_is_a_solid() {
    let mut e = Engine::new();
    let g = gid(&ok(&mut e, json!({"cmd": "profile_sweep", "profile": "round_handrail", "path": L})));
    let r = ok(&mut e, json!({"cmd": "check_solid", "ids": [g]}));
    assert_eq!(r["solid"], true, "{r}");
}

#[test]
fn limits() {
    let mut e = Engine::new();
    // too many parts
    let m = fails(&mut e, json!({"cmd": "railing", "path": [[0, 0, 0], [400, 0, 0]], "post_spacing": 0.5}));
    assert!(m.contains("the most is"), "{m}");
    assert!(e.model.groups.is_empty(), "nothing left behind");
    fails(&mut e, json!({"cmd": "railing", "path": [[0, 0, 0]]}));
    for bad in [
        json!({"cmd": "railing", "path": [[0, 0, 0], [1, 0, 0]], "rail_profile": "nope"}),
        json!({"cmd": "profile_sweep", "profile": "nope", "path": L}),
        json!({"cmd": "railing", "path": [[0, 0, 0], [1, 0, 0]], "height": 0.01}),
        json!({"cmd": "profile_sweep", "profile": "base_trim", "path": [[0, 0, 0], [1, 0, 0]], "scale": 0}),
        json!({"cmd": "railing", "path": [[0, 0, 0], [1, 0, 0]], "post_spacing": 0}),
        json!({"cmd": "stairs", "at": [0, 0, 0], "rise": 1, "railing": "up"}),
    ] {
        fails(&mut e, bad);
        assert!(e.model.groups.is_empty(), "nothing left behind");
    }
    // a path of too many corners from an agent is stopped before it is read
    let many: Vec<Value> = (0..2500).map(|i| json!([i as f64 * 0.01, 0.0, 0.0])).collect();
    assert!(fails(&mut e, json!({"cmd": "profile_sweep", "profile": "square_rail", "path": many})).contains("2000"));
    assert!(e.model.groups.is_empty());
}
