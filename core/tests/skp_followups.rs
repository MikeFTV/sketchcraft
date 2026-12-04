// SketchUp import follow-ups from 0.3.11 testing (#187, #188, #200, #201): textures laid where SketchUp lays them, paint
// on whole groups and components, SketchUp's groups as SketchCraft groups (so their parts can be edited), TIFF pictures,
// labels, the parts of a 2017 file in their places, tags and their visibility.
//   cargo test --release -p sketchcraft-core --test skp_followups
// The reporter's own files are not kept here (they are theirs): with SKP_ISSUE_FILES set to a folder holding them
// ("Rustic Pine Bed.skp", "FutonCouch.skp", "shed.skp", "Tim's Workbench.skp", "Ashling Rd Main 12 Nov.skp", from the
// issues' attachments) the tests below check each against what SketchUp shows.
use glam::DVec3;
use sketchcraft::model::{Annotation, Model};
use sketchcraft::skp::{texture_axes, texture_map};
use std::path::PathBuf;

const INCH: f64 = 0.0254;

#[test]
fn sketchup_lays_a_level_face_on_red_and_green_and_any_other_level_along_and_up() {
    assert_eq!(texture_axes(DVec3::Z), (DVec3::X, DVec3::Y));
    assert_eq!(texture_axes(-DVec3::Z), (DVec3::X, DVec3::Y));
    // a wall facing the viewer (-Y): along red, up blue
    let (u, v) = texture_axes(-DVec3::Y);
    assert!((u - DVec3::X).length() < 1e-12 && (v - DVec3::Z).length() < 1e-12, "{u} {v}");
    // a wall facing +X: along green, up blue
    let (u, v) = texture_axes(DVec3::X);
    assert!((u - DVec3::Y).length() < 1e-12 && (v - DVec3::Z).length() < 1e-12, "{u} {v}");
}

#[test]
fn a_face_mapping_turns_and_shifts_the_picture_in_inches_then_tiles() {
    // a 10 x 20 inch tile, a top face: with no mapping, 10 inches along red is one tile across
    let tile = (10.0 * INCH, 20.0 * INCH);
    let plain = texture_map(DVec3::Z, None, tile);
    let uv = plain(DVec3::new(10.0 * INCH, 20.0 * INCH, 0.0));
    assert!((uv[0] - 1.0).abs() < 1e-5 && (uv[1] - 1.0).abs() < 1e-5, "{uv:?}");
    // the file's mapping takes the picture to the face (#343): here the picture's u runs along the face's b, its v
    // against a, and its corner sits 5 inches along a. The face's point (0, 10") is the picture's (10", 5"): one tile
    // across, a quarter of one up
    let turned = texture_map(DVec3::Z, Some([0.0, 1.0, 0.0, -1.0, 0.0, 0.0, 5.0, 0.0, 1.0]), tile);
    let uv = turned(DVec3::new(0.0, 10.0 * INCH, 0.0));
    assert!((uv[0] - 1.0).abs() < 1e-5 && (uv[1] - 0.25).abs() < 1e-5, "{uv:?}");
}

fn issue_file(name: &str) -> Option<Vec<u8>> {
    let dir = std::env::var_os("SKP_ISSUE_FILES")?;
    std::fs::read(PathBuf::from(dir).join(name)).ok()
}

fn import(d: &[u8]) -> (Model, sketchcraft::skp::ImportSummary) {
    let mut m = Model::default();
    let s = sketchcraft::skp::import(&mut m, d, DVec3::ZERO, "t").expect("reads");
    (m, s)
}

/// Every face of the model and of its components.
fn all_faces(m: &Model) -> Vec<&sketchcraft::model::Face> {
    m.faces.values().chain(m.definitions.values().flat_map(|d| d.model.faces.values())).collect()
}

#[test]
fn the_pine_bed_has_its_grain_along_its_boards_and_every_part_can_be_opened() {
    let Some(d) = issue_file("Rustic Pine Bed.skp") else { return };
    let (m, _) = import(&d);
    // its wrappers (the bed, the headboard, the footboard) are groups; the parts are components placed in them,
    // each one a placement in the model, so each opens for editing (#201)
    assert!(m.groups.values().any(|g| g.name == "Pine bed"), "{:?}", m.groups.values().map(|g| &g.name).collect::<Vec<_>>());
    assert!(m.instances.len() >= 70, "{}", m.instances.len());
    assert!(m.instances.values().all(|i| i.parent.is_some()));
    // every textured face carries its picture's place, in its own component's space
    let textured: Vec<_> = all_faces(&m).into_iter().filter(|f| f.material.as_deref().is_some_and(|k| k.starts_with("skp:akb-pine"))).collect();
    assert!(!textured.is_empty() && textured.iter().all(|f| f.uv.is_some()), "{} textured", textured.len());
}

#[test]
fn the_futon_frame_takes_the_wood_its_groups_are_painted_with() {
    let Some(d) = issue_file("FutonCouch.skp") else { return };
    let (m, s) = import(&d);
    // SketchUp 6 groups throughout: groups here, none of them twice
    assert_eq!(s.components, 0);
    assert!(m.groups.len() > 30);
    // the frame's faces were left at the default inside groups painted Wood_Bamboo_Light
    let wood = all_faces(&m).iter().filter(|f| f.material.as_deref() == Some("skp:Wood_Bamboo_Light")).count();
    let bare = all_faces(&m).iter().filter(|f| f.material.is_none()).count();
    assert!(wood > 200 && bare < 50, "{wood} wood, {bare} bare");
}

#[test]
fn the_shed_has_its_shingles_and_its_two_notes() {
    let Some(d) = issue_file("shed.skp") else { return };
    let (m, s) = import(&d);
    // the roof's shingles and the stone are TIFF pictures (#200)
    assert_eq!((s.report.textured_materials, s.report.textures), (9, 9));
    let notes: Vec<&str> = m.annotations.iter().filter_map(|a| if let Annotation::Text { text, .. } = a { Some(text.as_str()) } else { None }).collect();
    assert!(notes.iter().any(|t| t.starts_with("9:12 roof")), "{notes:?}");
    assert!(notes.iter().any(|t| t.starts_with("Rowledge Shed")), "{notes:?}");
    // the roof label points at the roof: its leader's tip is up there
    let tip = m.annotations.iter().find_map(|a| if let Annotation::Text { text, leader, .. } = a { text.starts_with("9:12").then_some(*leader) } else { None }).flatten();
    assert!(tip.is_some_and(|p| p.z > 2.0), "{tip:?}");
}

#[test]
fn the_workbench_wood_comes_from_its_painted_parts() {
    let Some(d) = issue_file("Tim's Workbench.skp") else { return };
    let (m, _) = import(&d);
    let cherry = all_faces(&m).iter().filter(|f| f.material.as_deref() == Some("skp:Wood_Cherry_Original")).count();
    assert!(cherry > 100, "{cherry}");
}

#[test]
fn the_2017_house_has_its_furniture_inside_and_its_hidden_tags_hidden() {
    let Some(d) = issue_file("Ashling Rd Main 12 Nov.skp") else { return };
    let (m, s) = import(&d);
    // no part lands at the origin as if it were the model's own (#187): the furniture sits in the house, metres away.
    // (The section-cut helpers SketchUp keeps at the origin are on tags it hides, and stay hidden.)
    let shown = |i: &&sketchcraft::model::Instance| i.tag.as_ref().map_or(true, |t| m.tags.get(t).copied().unwrap_or(true));
    let near_origin = m.instances.values().filter(shown).filter(|i| i.transform.w_axis.truncate().length() < 1.5).count();
    assert_eq!(near_origin, 0, "placements shown near the origin");
    // tags, with SketchUp's visibility
    assert_eq!(m.tags.get("structure - footings"), Some(&true));
    assert_eq!(m.tags.get("Wall panel layout"), Some(&false));
    assert!(m.instances.values().any(|i| i.tag.as_deref() == Some("skin - roof")));
    // its dimensions are all on tags SketchUp hides: left out, and said so
    assert_eq!(s.dimensions, 0);
    assert!(s.report.skipped.iter().any(|k| k.what == "dimensions on hidden tags" && k.count == Some(92)));
}

// ---- hardening for 0.3.12 --------------------------------------------------------------------------------------

#[path = "skp_fixture/mod.rs"]
mod skp_fixture;

/// Groups that only hold groups make no faces: six levels of ten each (a few hundred bytes) used to unfold into a
/// million groups (over 2 GB, no answer). Now the unfolding stops at its budget and the rest comes across as
/// components, quickly and small.
#[test]
fn a_tower_of_wrapper_groups_is_bounded() {
    // d0 is a triangle; d1..d6 each place ten of the level below; the model places d6 ten times
    let mut defs: Vec<Vec<(usize, usize)>> = vec![vec![]];
    for i in 1..=6 {
        defs.push(vec![(i - 1, 10)]);
    }
    let d = skp_fixture::wrappers_skp(&defs, &[6; 10]);
    let started = std::time::Instant::now();
    let mut m = Model::default();
    sketchcraft::skp::import(&mut m, &d, DVec3::ZERO, "t").expect("reads");
    assert!(started.elapsed().as_secs() < 20, "{:?}", started.elapsed());
    assert!(m.groups.len() <= 20_001 + 1, "{} groups", m.groups.len());
    assert!(m.instances.len() < 300_000, "{} placements", m.instances.len());
}

/// A definition that places itself (a loop in the file) is not unfolded round and round.
#[test]
fn a_loop_of_wrapper_groups_ends() {
    let defs: Vec<Vec<(usize, usize)>> = vec![vec![], vec![(2, 3), (0, 1)], vec![(1, 3)]];
    let d = skp_fixture::wrappers_skp(&defs, &[1]);
    let started = std::time::Instant::now();
    let mut m = Model::default();
    let _ = sketchcraft::skp::import(&mut m, &d, DVec3::ZERO, "t");
    assert!(started.elapsed().as_secs() < 10, "{:?}", started.elapsed());
    assert!(m.groups.len() < 100, "{} groups", m.groups.len());
}

/// The tower above really unfolds up to its budget (the test is not passing by doing nothing).
#[test]
fn the_tower_unfolds_up_to_its_budget() {
    let mut defs: Vec<Vec<(usize, usize)>> = vec![vec![]];
    for i in 1..=6 {
        defs.push(vec![(i - 1, 10)]);
    }
    let d = skp_fixture::wrappers_skp(&defs, &[6; 10]);
    let mut m = Model::default();
    sketchcraft::skp::import(&mut m, &d, DVec3::ZERO, "t").expect("reads");
    assert!(m.groups.len() > 10_000, "{} groups", m.groups.len());
}

/// A file whose parts multiply past what can be drawn is refused within seconds: working out which components make it
/// so listed a model's placements again at every step (minutes for this 600-byte file from the 0.3.12 security pass,
/// wrappers of 68 placements six deep).
#[test]
fn a_file_too_big_to_draw_is_refused_quickly() {
    let d = std::fs::read(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/hostile/wrapper-tower-68.skp")).unwrap();
    use base64::Engine as _;
    let data = base64::engine::general_purpose::STANDARD.encode(&d);
    let started = std::time::Instant::now();
    // through the engine, as the app and agents import: the refusal (and its words) is made there
    let mut e = sketchcraft::Engine::new();
    let r = e.exec_json(&serde_json::json!({"cmd": "import_skp", "data": data}).to_string());
    assert!(started.elapsed().as_secs() < 20, "{:?}", started.elapsed());
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().is_some_and(|t| t.contains("million")), "{r}");
}

#[test]
fn the_pine_beds_pictures_sit_where_sketchup_puts_them_between_the_seams() {
    // The pine picture has a white seam at its tile's edges, and the bed was laid out so each board sits inside one
    // tile. Read the right way round (the file maps the picture to the face, #343), only the faces bigger than a tile
    // cross an edge; read the other way, nearly all of them did, and a seam ran down the head posts.
    let Some(d) = issue_file("Rustic Pine Bed.skp") else { return };
    let f = sketchcraft::skp::parse(&d).expect("reads");
    let (mut mapped, mut crossing) = (0, 0);
    for face in f.definitions.values().flat_map(|(_, e)| e.faces.iter()) {
        let (Some(m), Some(t)) = (face.map, f.textures.get(&face.material)) else { continue };
        let to = texture_map(face.normal, Some(m), (t.tile, t.tile * t.aspect));
        let uv: Vec<[f32; 2]> = face.outer.iter().map(|p| to(*p * INCH)).collect();
        let over = |k: usize| {
            let (lo, hi) = uv.iter().fold((f32::MAX, f32::MIN), |(l, h), u| (l.min(u[k]), h.max(u[k])));
            (lo + 1e-4).ceil() < hi - 1e-4
        };
        mapped += 1;
        crossing += (over(0) || over(1)) as usize;
    }
    assert!(mapped > 90 && crossing <= 20, "{crossing} of {mapped} mapped faces cross a tile's edge");
}

#[test]
fn the_workbench_dog_holes_cut_the_front_edge_they_are_glued_to() {
    // 17 "benchdog hole" components sit on the bench's front edge; SketchUp cuts their outline out of it, so the holes
    // can be seen into (#344)
    let Some(d) = issue_file("Tim's Workbench.skp") else { return };
    let (m, s) = import(&d);
    assert_eq!(s.openings_cut, 17);
    let edge = m.definitions.values().find(|d| d.name == "Component 6").expect("the front edge");
    let holes: usize = edge.model.faces.values().map(|f| f.holes.len()).sum();
    assert_eq!(holes, 17);
    // the face keeps its wood
    assert!(edge.model.faces.values().filter(|f| !f.holes.is_empty()).all(|f| f.material.as_deref() == Some("skp:Wood_OSB")));
}

#[test]
fn a_sketchup_file_opens_on_the_view_it_was_saved_with() {
    // SketchUp keeps its camera in the file (#343): the bed's General View, 35 degrees, from the front right above it
    let Some(d) = issue_file("Rustic Pine Bed.skp") else { return };
    let (_, s) = import(&d);
    let (eye, target, fov) = s.camera.expect("the bed's camera");
    assert!((fov - 35.0).abs() < 1e-9, "{fov}");
    let (eye, target) = (DVec3::from(eye), DVec3::from(target));
    assert!((eye - DVec3::new(144.426, 157.287, 85.262) * INCH).length() < 1e-3, "{eye}");
    // it looks down at the bed: from above, toward the origin's side
    assert!(eye.z > target.z && (target - eye).normalize().dot(DVec3::new(-1.0, -1.0, 0.0).normalize()) > 0.7);
    let Some(d) = issue_file("Tim's Workbench.skp") else { return };
    assert!((import(&d).1.camera.expect("the bench's camera").2 - 30.0).abs() < 1e-9);
}

#[test]
fn the_shed_wears_its_siding_gravel_and_see_through_glass() {
    // #345: SketchUp paints a face on its front and on its back; a face painted only on its back (the ground's gravel)
    // or two ways (siding out, plywood in) used to lose or swap its material, and the glass kept no opacity
    let Some(d) = issue_file("shed.skp") else { return };
    let (m, _) = import(&d);
    let faces = all_faces(&m);
    let with = |k: &str| faces.iter().filter(|f| f.material.as_deref() == Some(k)).count();
    assert!(with("skp:<Gravel>") >= 1, "the ground's gravel");
    assert!(with("skp:<Siding2>") >= 9 && with("skp:<Wood-cherry>") <= 3, "siding outside, wood inside: {} {}", with("skp:<Siding2>"), with("skp:<Wood-cherry>"));
    // the window glass is SketchUp's translucent ivory
    assert_eq!(m.materials["skp:<Ivory>"].opacity, 0.9);
    assert!(with("skp:<Ivory>") >= 2);
    // its camera is the file's: from the front right, 50 degrees
    let (eye, target, fov) = import(&d).1.camera.expect("the shed's camera");
    assert!((fov - 50.388).abs() < 1e-3 && (DVec3::from(eye) - DVec3::new(376.19, 93.3, 121.09) * INCH).length() < 0.02, "{eye:?} {fov}");
    assert!(DVec3::from(target).x < DVec3::from(eye).x);
}

#[test]
fn the_2017_house_has_its_tinted_glass_see_through_and_opens_on_its_saved_view() {
    // #347: the three tinted window glasses and the roof lights keep their opacity; the house opens on the file's view
    let Some(d) = issue_file("Ashling Rd Main 12 Nov.skp") else { return };
    let (m, s) = import(&d);
    let glass: Vec<f32> = ["skp:mat011", "skp:mat012", "skp:mat013"].iter().map(|k| m.materials[*k].opacity).collect();
    assert!(glass.iter().all(|o| *o < 0.9) && (glass[0] - 0.4).abs() < 1e-6, "{glass:?}");
    assert!(m.materials["skp:mat039"].opacity < 0.8);
    assert_eq!(m.materials["skp:mat008"].opacity, 1.0);
    let (eye, target, fov) = s.camera.expect("the house's camera");
    assert_eq!(fov, 35.0);
    // from the north-east looking south-west and down at the house (about 36 m away, 12 m up)
    let (eye, target) = (DVec3::from(eye), DVec3::from(target));
    assert!((eye - DVec3::new(869.47, 1895.5, 500.03) * INCH).length() < 0.02, "{eye}");
    assert!(eye.z > target.z + 10.0 && (eye - target).length() > 30.0);
}
