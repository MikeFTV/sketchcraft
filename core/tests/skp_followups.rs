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
    // turned a quarter (a -> v, b -> -u) and shifted 5 inches along the picture's width
    let turned = texture_map(DVec3::Z, Some([0.0, 1.0, 0.0, -1.0, 0.0, 0.0, 5.0, 0.0, 1.0]), tile);
    let uv = turned(DVec3::new(0.0, 10.0 * INCH, 0.0));
    assert!((uv[0] - (-10.0 + 5.0) / 10.0).abs() < 1e-5 && uv[1].abs() < 1e-5, "{uv:?}");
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
