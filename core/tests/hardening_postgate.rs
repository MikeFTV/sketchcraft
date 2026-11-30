//! Hardening for 0.3.13 (post-gate): section and render must stay fast on hostile or extreme models.
use glam::DVec3;
use serde_json::{json, Value};
use sketchcraft::render::{render, CameraSpec, RenderOpts};
use sketchcraft::Engine;
use std::time::{Duration, Instant};

fn ok(e: &mut Engine, v: Value) -> Value {
    let r = e.exec_json(&v.to_string());
    assert_eq!(r["ok"], true, "{v} -> {r}");
    r
}

/// One face lying in the plane y = 0 with `m` collinear vertices on the cut plane (z = 0) and an apex last.
#[test]
fn a_face_with_tens_of_thousands_of_on_plane_vertices_sections_quickly() {
    let m = 60_000usize;
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "new"}));
    ok(&mut e, json!({"cmd": "polygon", "points": [[0, 0, 0], [1, 0, 0], [0, 0, 1]]}));
    // a real face, with its outline swapped for a hostile one (the engine caps a command's points; a file does not)
    let mut faces = e.model.world_faces();
    assert_eq!(faces.len(), 1);
    let mut outer: Vec<DVec3> = (0..m).map(|i| DVec3::new(i as f64 * 0.0001, 0.0, 0.0)).collect();
    outer.push(DVec3::new(0.0, 0.0, 1.0));
    faces[0].outer = outer;
    let t = Instant::now();
    let _ = e.model.section_of(&faces, DVec3::ZERO, DVec3::Z, &Default::default());
    let took = t.elapsed();
    assert!(took < Duration::from_secs(2), "section took {took:?}");
}

/// A model with one vertex very far away: the grid is skipped or coarsened, and the render finishes in bounded time.
#[test]
fn a_far_away_vertex_does_not_make_the_grid_take_forever() {
    for span in [1.0e4, 1.0e6, 9.0e8] {
        let mut e = Engine::new();
        ok(&mut e, json!({"cmd": "new"}));
        ok(&mut e, json!({"cmd": "polygon", "points": [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]}));
        ok(&mut e, json!({"cmd": "polygon", "points": [[span, span, 0.0], [span + 1.0, span, 0.0], [span + 1.0, span + 1.0, 0.0], [span, span + 1.0, 0.0]]}));
        let o = RenderOpts { width: 320, height: 200, grid: true, camera: Some(CameraSpec { eye: [-3.0, -3.0, 3.0], target: [0.5, 0.5, 0.0], fov: 45.0 }), ..Default::default() };
        let t = Instant::now();
        let img = render(&e.model, &o);
        assert_eq!((img.width(), img.height()), (320, 200));
        assert!(t.elapsed() < Duration::from_secs(3), "span {span}: render took {:?}", t.elapsed());
    }
}

/// An enormous parallel view projects lines to huge coordinates: no add overflow in a debug build.
#[test]
fn a_tiny_ortho_view_does_not_overflow_pixel_arithmetic() {
    let mut e = Engine::new();
    ok(&mut e, json!({"cmd": "new"}));
    ok(&mut e, json!({"cmd": "polygon", "points": [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]}));
    let o = RenderOpts { width: 64, height: 64, parallel: true, ortho_height: Some(1e-300), camera: Some(CameraSpec { eye: [-3.0, -3.0, 3.0], target: [0.5, 0.5, 0.0], fov: 45.0 }), ..Default::default() };
    let _ = render(&e.model, &o);
}
