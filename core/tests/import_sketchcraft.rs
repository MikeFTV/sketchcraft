//! #443: File > Import of a saved .sketchcraft model into the open one: one component named after the file, with its
//! groups, nested components, materials (textures too) and tags; a clashing material keeps the open model's own; one Undo.

use serde_json::{json, Value};
use sketchcraft::Engine;

fn ok(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

const PNG: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

/// a model with a group "Shelf", a component "Knob", a textured "Oak" material, a "Brass" one and a tag "Hardware"
fn saved_model(path: &str) {
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "material", "name": "Oak", "color": [0.6, 0.4, 0.2]}));
    ok(&mut e, json!({"cmd": "material", "name": "Brass", "color": [0.8, 0.7, 0.2]}));
    e.model.materials.get_mut("Oak").unwrap().texture = Some(sketchcraft::model::Texture { data: PNG.into(), width: 1.0, height: 1.0, project: None, origin: None });
    let a = ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [2, 2, 0]}))["face"].clone();
    ok(&mut e, json!({"cmd": "paint", "ids": [a], "material": "Oak"}));
    ok(&mut e, json!({"cmd": "group", "ids": [a]}));
    let g = *e.model.groups.keys().next().unwrap();
    e.model.groups.get_mut(&g).unwrap().name = "Shelf".into();
    let b = ok(&mut e, json!({"cmd": "rect", "from": [5, 0, 0], "to": [6, 1, 0]}))["face"].clone();
    ok(&mut e, json!({"cmd": "paint", "ids": [b], "material": "Brass"}));
    let made = ok(&mut e, json!({"cmd": "make_component", "ids": [b], "name": "Knob"}));
    ok(&mut e, json!({"cmd": "tag", "ids": [made["instance"].clone()], "tag": "Hardware"}));
    ok(&mut e, json!({"cmd": "save", "path": path}));
}

#[test]
fn a_saved_model_comes_in_as_one_component_in_one_undo() {
    let dir = std::env::temp_dir().join(format!("sc443-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("Kitchen_Cabinet.sketchcraft");
    saved_model(file.to_str().unwrap());

    // the open model already has an "Oak" (different colour, no picture) and a group called "Shelf"
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "material", "name": "Oak", "color": [0.1, 0.1, 0.1]}));
    let f = ok(&mut e, json!({"cmd": "rect", "from": [0, 0, 0], "to": [1, 1, 0]}))["face"].clone();
    ok(&mut e, json!({"cmd": "group", "ids": [f]}));
    let own = *e.model.groups.keys().next().unwrap();
    e.model.groups.get_mut(&own).unwrap().name = "Shelf".into();
    let (groups, defs, insts, faces) = (e.model.groups.len(), e.model.definitions.len(), e.model.instances.len(), e.model.faces.len());

    let r = ok(&mut e, json!({"cmd": "import_sketchcraft", "path": file.to_str().unwrap(), "at": [10, 0, 0]}));
    assert_eq!(r["name"], "Kitchen Cabinet");
    assert_eq!(r["groups"], 1);
    assert_eq!(r["components"], 1);
    assert_eq!(r["faces"], 2);
    let inst = r["instance"].as_u64().unwrap() as u32;
    let comp = r["component"].as_u64().unwrap() as u32;

    // one new component, placed once, named after the file; the open model's own geometry is untouched
    assert_eq!(e.model.instances.len(), insts + 1, "one placed model (its Knob instance lives inside the component)");
    assert_eq!(e.model.instances[&inst].name, "Kitchen Cabinet");
    assert_eq!(e.model.instances[&inst].def, comp);
    assert_eq!(e.model.definitions.len(), defs + 2, "the model, and the Knob inside it");
    assert_eq!(e.model.groups.len(), groups, "the imported Shelf lives inside the component, apart from the open model's Shelf");
    assert_eq!(e.model.faces.len(), faces);
    let inner = &e.model.definitions[&comp].model;
    assert_eq!(inner.groups.values().filter(|g| g.name == "Shelf").count(), 1);
    assert_eq!(inner.faces.len(), 1);

    // materials: the open model's Oak wins; Brass came across; the file's textured Oak stays inside the component
    assert_eq!(e.model.materials["Oak"].color, [0.1, 0.1, 0.1]);
    assert!(e.model.materials["Oak"].texture.is_none());
    assert!(e.model.materials.contains_key("Brass"));
    assert!(inner.materials["Oak"].texture.is_some(), "the picture comes across with the component");
    assert!(e.model.tags.contains_key("Hardware"), "the file's tag is in the open model's tag list");

    // one Undo takes all of it away
    ok(&mut e, json!({"cmd": "undo"}));
    assert_eq!(e.model.instances.len(), insts);
    assert_eq!(e.model.definitions.len(), defs);
    assert_eq!(e.model.groups.len(), groups);
    assert!(!e.model.materials.contains_key("Brass"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn text_comes_in_as_data_and_junk_is_refused() {
    let mut e = Engine::new();
    let r = e.exec_json(&json!({"cmd": "import_sketchcraft", "data": "not a model", "name": "Bad"}).to_string());
    assert_eq!(r["ok"], false);
    assert_eq!(e.model.instances.len(), 0);
}

#[test]
fn agents_and_plugins_cannot_import_models() {
    use sketchcraft::policy::{permits, Caller, Workspace};
    assert!(permits(&Caller::Ui, "import_sketchcraft"));
    assert!(!permits(&Caller::Plugin, "import_sketchcraft"));
    assert!(!permits(&Caller::Mcp(Workspace::anywhere()), "import_sketchcraft"));
}
