//! Edges vs faces in the software renderer (#376): an edge lying on a face must draw
//! solidly at any distance or angle, an edge a few mm behind a face must stay hidden.
use sketchcraft::render::{render, CameraSpec, RenderOpts};
use sketchcraft::Engine;

fn run(e: &mut Engine, lines: &[&str]) {
    for l in lines {
        let r = e.exec_json(l);
        assert!(r.get("error").is_none(), "{l}: {r}");
    }
}

/// A 0.4 x 0.4 x 0.05 board (top face at z = 0.05) with a separate small box buried 4.5 mm
/// under that top face: its edges lie just behind the face and must never show through.
/// (The issue's blind hole is the same situation; a buried box avoids the hole's own rim,
/// which does lie on the face and rightly draws.)
fn board() -> Engine {
    let mut e = Engine::new();
    run(&mut e, &[
        r#"{"cmd":"new"}"#,
        r#"{"cmd":"begin_group","name":"Board","as":"g"}"#,
        r#"{"cmd":"polygon","points":[[0,0,0],[0.4,0,0],[0.4,0.4,0],[0,0.4,0]],"as":"f"}"#,
        r#"{"cmd":"pushpull","face":"@f","distance":0.05,"toward":[0,0,1]}"#,
        r#"{"cmd":"end_group"}"#,
        r#"{"cmd":"begin_group","name":"Dowel block","as":"g2"}"#,
        r#"{"cmd":"polygon","points":[[0.15,0.15,0.01],[0.25,0.15,0.01],[0.25,0.25,0.01],[0.15,0.25,0.01]],"as":"f2"}"#,
        r#"{"cmd":"pushpull","face":"@f2","distance":0.0355,"toward":[0,0,1]}"#,
        r#"{"cmd":"end_group"}"#,
    ]);
    e
}

fn opts(eye: [f64; 3], target: [f64; 3], fov: f64, w: u32, h: u32) -> RenderOpts {
    RenderOpts { width: w, height: h, camera: Some(CameraSpec { eye, target, fov }), grid: false, annotations: false, ..Default::default() }
}

fn is_edge(p: &image::Rgb<u8>) -> bool {
    p.0.iter().all(|&c| c < 110)
}

fn dark_count(img: &image::RgbImage) -> usize {
    img.pixels().filter(|p| is_edge(p)).count()
}

/// Screen position (pixels) of a world point for a perspective camera looking at `target`.
fn project(o: &RenderOpts, p: [f64; 3]) -> (f64, f64) {
    use glam::DVec3;
    let cam = o.camera.as_ref().unwrap();
    let (eye, target) = (DVec3::from(cam.eye), DVec3::from(cam.target));
    let f = (target - eye).normalize();
    let up = if f.cross(DVec3::Z).length() < 1e-3 { DVec3::Y } else { DVec3::Z };
    let r = f.cross(up).normalize();
    let u = r.cross(f);
    let focal = o.height as f64 / 2.0 / (cam.fov.to_radians() / 2.0).tan();
    let d = DVec3::from(p) - eye;
    let z = d.dot(f);
    (o.width as f64 / 2.0 + focal * d.dot(r) / z, o.height as f64 / 2.0 - focal * d.dot(u) / z)
}

#[test]
fn edges_just_behind_a_face_stay_hidden_near_and_far() {
    let e = board();
    // looking straight down; the visible half-width is 0.35 m at every distance
    for dist in [1.5f64, 6.0, 20.0, 60.0] {
        let fov = 2.0 * (0.35 / dist).atan().to_degrees();
        let o = opts([0.2, 0.2, 0.05 + dist], [0.2, 0.2, 0.05], fov, 500, 500);
        let img = render(&e.model, &o);
        // the buried block covers the central +-14% of the picture; the board's outline is at +-57%
        let mut n = 0;
        for y in 125..375 {
            for x in 125..375 {
                if is_edge(img.get_pixel(x, y)) {
                    n += 1;
                }
            }
        }
        assert_eq!(n, 0, "edges behind the face show through at {dist} m ({n} px)");
        // and the board's own outline still draws
        assert!(dark_count(&img) > 800, "board outline missing at {dist} m");
    }
}

#[test]
fn parallel_render_hides_edges_just_behind_a_face() {
    let e = board();
    let mut o = opts([0.2, 0.2, 5.05], [0.2, 0.2, 0.05], 10.0, 500, 500);
    o.parallel = true;
    o.ortho_height = Some(0.7);
    let img = render(&e.model, &o);
    let n = (125..375).flat_map(|y| (125..375).map(move |x| (x, y))).filter(|&(x, y)| is_edge(img.get_pixel(x, y))).count();
    assert_eq!(n, 0, "edges 4.5 mm behind the face show in a parallel render ({n} px)");
    assert!(dark_count(&img) > 800);
}

fn cube() -> Engine {
    let mut e = Engine::new();
    run(&mut e, &[
        r#"{"cmd":"new"}"#,
        r#"{"cmd":"polygon","points":[[0,0,0],[0.5,0,0],[0.5,0.5,0],[0,0.5,0]],"as":"f"}"#,
        r#"{"cmd":"pushpull","face":"@f","distance":0.5,"toward":[0,0,1]}"#,
    ]);
    e
}

/// Fraction of rows along the projected vertical edge at (x, y, 0..0.5) that have an edge pixel nearby.
fn edge_coverage(img: &image::RgbImage, o: &RenderOpts, x: f64, y: f64) -> f64 {
    let (a, b) = (project(o, [x, y, 0.0]), project(o, [x, y, 0.5]));
    let (top, bot) = (a.1.min(b.1) as i32 + 3, a.1.max(b.1) as i32 - 3);
    let (mut hit, mut rows) = (0, 0);
    for row in top..=bot {
        let t = (row as f64 - a.1) / (b.1 - a.1);
        let cx = (a.0 + (b.0 - a.0) * t) as i32;
        rows += 1;
        if (cx - 2..=cx + 2).any(|c| c >= 0 && (c as u32) < img.width() && is_edge(img.get_pixel(c as u32, row as u32))) {
            hit += 1;
        }
    }
    hit as f64 / rows as f64
}

#[test]
fn box_edges_draw_solidly_near_far_and_grazing() {
    let e = cube();
    let c = [0.25, 0.25, 0.25];
    // near and far (narrow fov), iso and a grazing look across the top face (4 deg above it)
    for (dir, dist, fov, edge) in [
        ([1.0, -1.2, 0.8], 2.5, 30.0, (0.5, 0.0)),
        ([1.0, -1.2, 0.8], 60.0, 1.2, (0.5, 0.0)),
        ([0.0, -1.0, 0.07], 3.0, 30.0, (0.0, 0.0)),
        ([0.0, -1.0, 0.07], 60.0, 1.2, (0.5, 0.0)),
    ] {
        let l: f64 = (dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2] as f64).sqrt();
        let eye = [c[0] + dir[0] / l * dist, c[1] + dir[1] / l * dist, c[2] + dir[2] / l * dist];
        let o = opts(eye, c, fov, 600, 600);
        let img = render(&e.model, &o);
        let cov = edge_coverage(&img, &o, edge.0, edge.1);
        assert!(cov > 0.97, "vertical edge stippled at {dir:?} {dist} m: coverage {cov:.2}");
    }
}
