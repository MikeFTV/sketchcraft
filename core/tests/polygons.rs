//! `polygons`: many faces in one command (a map's roads, a terrain's pieces), each answered or null.
use serde_json::{json, Value};
use sketchcraft::Engine;

fn run(e: &mut Engine, v: Value) -> Value {
    e.exec_json(&v.to_string())
}

#[test]
fn many_polygons_in_one_command() {
    let mut e = Engine::new();
    let r = run(&mut e, json!({"cmd": "polygons", "items": [
        [[0, 0, 0], [1, 0, 0], [1, 1, 0]],
        [[0, 0, 0], [1, 0, 0]],
        [[5, 0, 0], [6, 0, 0], [7, 0, 0]],
        [[0, 5, 1], [2, 5, 1.5], [2, 7, 2], [0, 7, 1.5]],
        [[10, 0, 0], [11, 0, 0], [11, 1, 0], [10, 1, 0]],
    ]}));
    assert_eq!(r["ok"], true, "{r}");
    let faces = r["faces"].as_array().unwrap();
    assert_eq!(faces.len(), 5);
    assert!(faces[0].is_number() && faces[3].is_number() && faces[4].is_number(), "{r}");
    assert!(faces[1].is_null() && faces[2].is_null(), "too few points and no area: {r}");
    assert_eq!(r["failed"], 2);
    assert_eq!(run(&mut e, json!({"cmd": "info"}))["faces"], 3);
    // one undo takes back the lot
    run(&mut e, json!({"cmd": "undo"}));
    assert_eq!(run(&mut e, json!({"cmd": "info"}))["faces"], 0);
}

#[test]
fn polygons_has_a_limit_and_plugins_may_use_it() {
    let mut e = Engine::new();
    let items: Vec<Value> = (0..20_001).map(|_| json!([[0, 0, 0], [1, 0, 0], [1, 1, 0]])).collect();
    let r = run(&mut e, json!({"cmd": "polygons", "items": items}));
    assert_eq!(r["ok"], false, "{}", &r.to_string()[..200.min(r.to_string().len())]);
    assert!(sketchcraft::policy::permits(&sketchcraft::policy::Caller::Plugin, "polygons"));
}

#[test]
fn info_says_where_the_model_is() {
    let mut e = Engine::new();
    assert!(run(&mut e, json!({"cmd": "info"}))["location"].is_null());
}

/// A plugin's run that stops between begin_group and end_group (cut off by its time limit) leaves the person where
/// they were, not inside its half-made group.
#[test]
fn a_plugin_run_cut_off_inside_a_group_leaves_you_outside_it() {
    use sketchcraft::policy::Caller;
    let mut e = Engine::new();
    let plugin = |e: &mut Engine, v: Value| -> Value { e.exec_json_as(&Caller::Plugin, &v.to_string()) };
    // the app opens the run's batch, the plugin opens a group and never closes it, the app ends the batch
    assert_eq!(run(&mut e, json!({"cmd": "begin_batch"}))["ok"], true);
    let g = plugin(&mut e, json!({"cmd": "begin_group", "name": "half made"}));
    assert_eq!(g["ok"], true, "{g}");
    plugin(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [1, 1, 0]}));
    assert_eq!(run(&mut e, json!({"cmd": "info"}))["active_group"], g["group"]);
    assert_eq!(run(&mut e, json!({"cmd": "end_batch"}))["ok"], true);
    assert!(run(&mut e, json!({"cmd": "info"}))["active_group"].is_null(), "back outside the group");
    // what it made is still there, and one undo takes it back
    assert_eq!(run(&mut e, json!({"cmd": "info"}))["faces"], 1);
}
