//! Big test models made from code, the same every time for the same seed (#35 benchmark, #296 tests). Nothing
//! here is read from a file: a model of eight million expanded edges and faces is a few kilobytes of placements.
//!
//! - `nested`: many repeated, deeply nested components, like the SketchUp file of #296 (a part placed in an
//!   assembly placed in a section placed thousands of times).
//! - `flat`: one big welded mesh with no placements (a scan or terrain).
//! - `house`: a mid-size building: rooms as groups, windows and furniture as components.
//!
//! `by_name` gives the sizes the benchmark uses (`NAMES`).

use crate::mesh::Mesh;
use crate::model::{Definition, Id, Instance, Model};
use glam::{DMat4, DQuat, DVec3};
use std::sync::Arc;

/// The models the benchmark knows by name, smallest first.
pub const NAMES: [&str; 14] = ["nested-small", "nested-200k", "house", "flat-150k", "nested-1m", "nested-2m", "nested-8m", "flat-500k", "site-1k", "site-10k", "scan-20k", "scan-2m", "sharp-20k", "sharp-2m"];

/// A small seeded generator (splitmix64): the same seed gives the same numbers on every machine.
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Rng(seed.wrapping_add(0x9E37_79B9_7F4A_7C15))
    }
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    /// 0.0 up to (not including) 1.0
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn range(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.unit()
    }
}

/// A box (6 faces, 12 edges) from `lo` to `hi`, built into `mesh`.
pub fn add_box(mesh: &mut Mesh, lo: DVec3, hi: DVec3) {
    let p = |x: bool, y: bool, z: bool| DVec3::new(if x { hi.x } else { lo.x }, if y { hi.y } else { lo.y }, if z { hi.z } else { lo.z });
    let (a, b, c, d) = (p(false, false, false), p(true, false, false), p(true, true, false), p(false, true, false));
    let (e, f, g, h) = (p(false, false, true), p(true, false, true), p(true, true, true), p(false, true, true));
    for quad in [[a, d, c, b], [e, f, g, h], [a, b, f, e], [b, c, g, f], [c, d, h, g], [d, a, e, h]] {
        mesh.face(&quad, &[], None);
    }
}

fn place(top: &mut Model, def: Id, rng: &mut Rng, at: DVec3, spin: bool) -> Instance {
    let _ = top;
    let yaw = if spin { rng.range(0.0, std::f64::consts::TAU) } else { 0.0 };
    Instance { def, name: String::new(), transform: DMat4::from_rotation_translation(DQuat::from_rotation_z(yaw), at), tag: None, hidden: false, attrs: Default::default(), parent: None }
}

fn define(top: &mut Model, name: &str, inner: Model) -> Id {
    let id = top.new_id();
    top.definitions.insert(id, Definition { name: name.into(), model: Arc::new(inner), ..Default::default() });
    id
}

/// Components in components: a part (a box, 6 faces) placed `fanouts[0]` times in an assembly, that placed
/// `fanouts[1]` times in the next, and so on; the last is placed `top` times in the model. Each level also has a plate
/// of its own. The same seed gives the same sizes and placements.
pub fn nested(seed: u64, fanouts: &[usize], top: usize) -> Model {
    let mut rng = Rng::new(seed);
    let mut m = Model::default();
    let mut part = Model::default();
    {
        let mut mesh = Mesh::new(&mut part, None);
        let s = rng.range(0.05, 0.12);
        add_box(&mut mesh, DVec3::ZERO, DVec3::new(s, s, s));
    }
    let mut below = define(&mut m, "Part", part);
    for (level, &n) in fanouts.iter().enumerate() {
        let mut inner = Model::default();
        {
            let mut mesh = Mesh::new(&mut inner, None);
            let w = 0.2 * (level + 2) as f64;
            mesh.face(&[DVec3::ZERO, DVec3::new(w, 0.0, 0.0), DVec3::new(w, w, 0.0), DVec3::new(0.0, w, 0.0)], &[], None);
        }
        let side = (n as f64).sqrt().ceil() as usize;
        for k in 0..n {
            let at = DVec3::new((k % side) as f64 * 0.25, (k / side) as f64 * 0.25, 0.0) + DVec3::new(rng.range(0.0, 0.02), rng.range(0.0, 0.02), 0.0);
            let id = inner.new_id();
            let i = place(&mut m, below, &mut rng, at, true);
            inner.instances.insert(id, i);
        }
        below = define(&mut m, &format!("Assembly {}", level + 1), inner);
    }
    let side = (top as f64).sqrt().ceil().max(1.0) as usize;
    for k in 0..top {
        let at = DVec3::new((k % side) as f64 * 4.0, (k / side) as f64 * 4.0, 0.0);
        let id = m.new_id();
        let i = place(&mut m, below, &mut rng, at, true);
        m.instances.insert(id, i);
    }
    m
}

/// A site: a ground plane and `trees` placements of one tree component (a trunk and three cones, about 110 triangles), on
/// a jittered grid, each turned and scaled a little (#33: the repeated-component case).
pub fn site(seed: u64, trees: usize) -> Model {
    use std::f64::consts::TAU;
    let mut rng = Rng::new(seed);
    let mut m = Model::default();
    let mut tree = Model::default();
    {
        let mut mesh = Mesh::new(&mut tree, None);
        let ring = |n: usize, r: f64, z: f64| (0..n).map(|k| DVec3::new(r * (k as f64 / n as f64 * TAU).cos(), r * (k as f64 / n as f64 * TAU).sin(), z)).collect::<Vec<_>>();
        // trunk: 8 sides and a cap
        let (lo, hi) = (ring(8, 0.15, 0.0), ring(8, 0.15, 1.2));
        for k in 0..8 {
            let j = (k + 1) % 8;
            mesh.face(&[lo[k], lo[j], hi[j], hi[k]], &[], None);
        }
        mesh.face(&hi.iter().rev().copied().collect::<Vec<_>>(), &[], None);
        // three cones, 16 sides, each with a base
        for (z, r, h) in [(1.0, 1.4, 1.6), (2.0, 1.1, 1.5), (3.0, 0.8, 1.4)] {
            let base = ring(16, r, z);
            let tip = DVec3::new(0.0, 0.0, z + h);
            for k in 0..16 {
                mesh.face(&[base[k], base[(k + 1) % 16], tip], &[], None);
            }
            mesh.face(&base.iter().rev().copied().collect::<Vec<_>>(), &[], None);
        }
    }
    let def = define(&mut m, "Tree", tree);
    let side = (trees as f64).sqrt().ceil().max(1.0) as usize;
    let extent = side as f64 * 4.0;
    {
        let mut mesh = Mesh::new(&mut m, None);
        mesh.face(&[DVec3::new(-2.0, -2.0, -0.01), DVec3::new(extent, -2.0, -0.01), DVec3::new(extent, extent, -0.01), DVec3::new(-2.0, extent, -0.01)], &[], None);
    }
    for k in 0..trees {
        let at = DVec3::new((k % side) as f64 * 4.0 + rng.range(0.0, 1.5), (k / side) as f64 * 4.0 + rng.range(0.0, 1.5), 0.0);
        let sc = rng.range(0.8, 1.3);
        let id = m.new_id();
        let yaw = rng.range(0.0, TAU);
        let i = Instance { def, name: String::new(), transform: DMat4::from_scale_rotation_translation(DVec3::splat(sc), DQuat::from_rotation_z(yaw), at), tag: None, hidden: false, attrs: Default::default(), parent: None };
        m.instances.insert(id, i);
    }
    m
}

/// One welded mesh of `side` x `side` quads (two faces each is not needed: a quad is one face), the height a gentle
/// seeded wave. No placements.
pub fn flat(seed: u64, side: usize) -> Model {
    let mut rng = Rng::new(seed);
    let (px, py) = (rng.range(0.0, 6.28), rng.range(0.0, 6.28));
    let mut m = Model::default();
    let g = m.begin_group("Scan".into());
    {
        let mut mesh = Mesh::new(&mut m, Some(g));
        let h = |x: usize, y: usize| 0.4 * ((x as f64 * 0.05 + px).sin() + (y as f64 * 0.04 + py).cos());
        for y in 0..side {
            for x in 0..side {
                let (xf, yf) = (x as f64 * 0.1, y as f64 * 0.1);
                // split along the diagonal so the quad is never non-planar
                let (a, b, c, d) = (DVec3::new(xf, yf, h(x, y)), DVec3::new(xf + 0.1, yf, h(x + 1, y)), DVec3::new(xf + 0.1, yf + 0.1, h(x + 1, y + 1)), DVec3::new(xf, yf + 0.1, h(x, y + 1)));
                mesh.face(&[a, b, c], &[], None);
                mesh.face(&[a, c, d], &[], None);
            }
        }
    }
    m
}

/// A scan: one closed, welded torus of `side` x `side` quads, each cut into two triangles, whose skin is bumpy at three
/// scales and a little noisy, like a laser-scanned object (#32). `2 * side * side` triangles; the same seed, the same scan.
pub fn scan(seed: u64, side: usize) -> Model {
    use std::f64::consts::TAU;
    let mut rng = Rng::new(seed);
    let ph: Vec<f64> = (0..6).map(|_| rng.range(0.0, TAU)).collect();
    let mut noise: Vec<f64> = Vec::with_capacity(side * side);
    for _ in 0..side * side {
        noise.push(rng.range(-1.0, 1.0));
    }
    let mut m = Model::default();
    let g = m.begin_group("Scan".into());
    {
        let mut mesh = Mesh::new(&mut m, Some(g));
        let point = |i: usize, j: usize| {
            let (i, j) = (i % side, j % side);
            let (u, v) = (i as f64 / side as f64 * TAU, j as f64 / side as f64 * TAU);
            // tube radius: a big swell, a ridge, a fine ripple and noise a tenth of a millimetre deep
            let r = 0.4 + 0.06 * (3.0 * u + ph[0]).sin() * (2.0 * v + ph[1]).cos() + 0.02 * (9.0 * u + 5.0 * v + ph[2]).sin() + 0.004 * (31.0 * u + ph[3]).sin() * (17.0 * v + ph[4]).cos() + 1e-4 * noise[j * side + i];
            let rad = 1.0 + r * v.cos();
            DVec3::new(rad * u.cos(), rad * u.sin(), r * v.sin())
        };
        for j in 0..side {
            for i in 0..side {
                let (a, b, c, d) = (point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1));
                mesh.face(&[a, b, c], &[], None);
                mesh.face(&[a, c, d], &[], None);
            }
        }
    }
    m.active_group = None;
    m
}

/// A piece of furniture with sharp edges (#32): a table with a top, four legs and a shelf, every side of every box
/// laid out in a `sub` x `sub` grid of flat triangles, like an export that triangulated and subdivided everything.
/// `72 * sub * sub` triangles.
pub fn sharp(seed: u64, sub: usize) -> Model {
    let mut rng = Rng::new(seed);
    let w = rng.range(1.2, 1.6);
    let mut m = Model::default();
    let g = m.begin_group("Table".into());
    {
        let mut mesh = Mesh::new(&mut m, Some(g));
        let mut boxed = |lo: DVec3, hi: DVec3| {
            let ext = hi - lo;
            // the six sides: an origin and two edges each, counter-clockwise seen from outside
            let (x, y, z) = (DVec3::new(ext.x, 0.0, 0.0), DVec3::new(0.0, ext.y, 0.0), DVec3::new(0.0, 0.0, ext.z));
            for (o, u, v) in [(lo, y, x), (lo + z, x, y), (lo, x, z), (lo + y, z, x), (lo, z, y), (lo + x, y, z)] {
                for j in 0..sub {
                    for i in 0..sub {
                        let p = |a: usize, b: usize| o + u * (a as f64 / sub as f64) + v * (b as f64 / sub as f64);
                        let (p00, p10, p11, p01) = (p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1));
                        mesh.face(&[p00, p10, p11], &[], None);
                        mesh.face(&[p00, p11, p01], &[], None);
                    }
                }
            }
        };
        boxed(DVec3::new(0.0, 0.0, 0.72), DVec3::new(w, 0.8, 0.76));
        for (x, y) in [(0.03, 0.03), (w - 0.08, 0.03), (0.03, 0.72), (w - 0.08, 0.72)] {
            boxed(DVec3::new(x, y, 0.0), DVec3::new(x + 0.05, y + 0.05, 0.72));
        }
        boxed(DVec3::new(0.08, 0.08, 0.2), DVec3::new(w - 0.08, 0.72, 0.23));
    }
    m.active_group = None;
    m
}

/// A house-like building: `nx` x `ny` rooms on `storeys` floors, each room a group of walls, floor and ceiling;
/// two windows per room (one component, placed many times); a table and chairs (a component of components); a roof.
pub fn house(seed: u64, nx: usize, ny: usize, storeys: usize) -> Model {
    let mut rng = Rng::new(seed);
    let mut m = Model::default();
    let mut win = Model::default();
    {
        let mut mesh = Mesh::new(&mut win, None);
        add_box(&mut mesh, DVec3::new(0.0, 0.0, 0.0), DVec3::new(1.2, 0.08, 0.05));
        add_box(&mut mesh, DVec3::new(0.0, 0.0, 1.2), DVec3::new(1.2, 0.08, 1.25));
        mesh.face(&[DVec3::new(0.05, 0.03, 0.05), DVec3::new(1.15, 0.03, 0.05), DVec3::new(1.15, 0.03, 1.2), DVec3::new(0.05, 0.03, 1.2)], &[], None);
    }
    let window = define(&mut m, "Window", win);
    let mut chair = Model::default();
    {
        let mut mesh = Mesh::new(&mut chair, None);
        add_box(&mut mesh, DVec3::ZERO, DVec3::new(0.4, 0.4, 0.05));
        for (x, y) in [(0.0, 0.0), (0.36, 0.0), (0.0, 0.36), (0.36, 0.36)] {
            add_box(&mut mesh, DVec3::new(x, y, -0.45), DVec3::new(x + 0.04, y + 0.04, 0.0));
        }
        add_box(&mut mesh, DVec3::new(0.0, 0.0, 0.05), DVec3::new(0.4, 0.04, 0.5));
    }
    let chair = define(&mut m, "Chair", chair);
    let mut set = Model::default();
    {
        let mut mesh = Mesh::new(&mut set, None);
        add_box(&mut mesh, DVec3::new(0.0, 0.0, 0.7), DVec3::new(1.4, 0.8, 0.75));
        for (x, y) in [(0.05, 0.05), (1.31, 0.05), (0.05, 0.71), (1.31, 0.71)] {
            add_box(&mut mesh, DVec3::new(x, y, 0.0), DVec3::new(x + 0.04, y + 0.04, 0.7));
        }
    }
    for k in 0..4 {
        let id = set.new_id();
        let at = DVec3::new(0.15 + 0.35 * k as f64, if k % 2 == 0 { -0.45 } else { 0.85 }, 0.45);
        let i = place(&mut m, chair, &mut rng, at, false);
        set.instances.insert(id, i);
    }
    let table = define(&mut m, "Dining set", set);
    let (rw, rd, rh, wall) = (4.0, 3.5, 2.6, 0.15);
    for s in 0..storeys {
        let z = s as f64 * (rh + 0.3);
        for ry in 0..ny {
            for rx in 0..nx {
                let (x, y) = (rx as f64 * rw, ry as f64 * rd);
                let g = m.begin_group(format!("Room {} {} {}", s + 1, rx + 1, ry + 1));
                {
                    let mut mesh = Mesh::new(&mut m, Some(g));
                    add_box(&mut mesh, DVec3::new(x, y, z - 0.2), DVec3::new(x + rw, y + rd, z));
                    for (lo, hi) in [
                        (DVec3::new(x, y, z), DVec3::new(x + rw, y + wall, z + rh)),
                        (DVec3::new(x, y + rd - wall, z), DVec3::new(x + rw, y + rd, z + rh)),
                        (DVec3::new(x, y + wall, z), DVec3::new(x + wall, y + rd - wall, z + rh)),
                        (DVec3::new(x + rw - wall, y + wall, z), DVec3::new(x + rw, y + rd - wall, z + rh)),
                    ] {
                        add_box(&mut mesh, lo, hi);
                    }
                }
                m.active_group = None;
                for k in 0..2 {
                    let id = m.new_id();
                    let at = DVec3::new(x + 0.6 + 1.7 * k as f64, y - 0.01, z + 0.9);
                    let mut i = place(&mut m, window, &mut rng, at, false);
                    i.parent = Some(g);
                    m.instances.insert(id, i);
                }
                if rng.unit() < 0.7 {
                    let id = m.new_id();
                    let at = DVec3::new(x + rng.range(0.8, 1.8), y + rng.range(0.8, 1.6), z);
                    let i = place(&mut m, table, &mut rng, at, false);
                    m.instances.insert(id, i);
                }
            }
        }
    }
    let top = storeys as f64 * (rh + 0.3);
    let roof = m.begin_group("Roof".into());
    {
        let (w, d) = (nx as f64 * rw, ny as f64 * rd);
        let mut mesh = Mesh::new(&mut m, Some(roof));
        let ridge = [DVec3::new(0.0, d / 2.0, top + 1.8), DVec3::new(w, d / 2.0, top + 1.8)];
        mesh.face(&[DVec3::new(0.0, 0.0, top), DVec3::new(w, 0.0, top), ridge[1], ridge[0]], &[], None);
        mesh.face(&[DVec3::new(w, d, top), DVec3::new(0.0, d, top), ridge[0], ridge[1]], &[], None);
        mesh.face(&[DVec3::new(0.0, d, top), DVec3::new(0.0, 0.0, top), ridge[0]], &[], None);
        mesh.face(&[DVec3::new(w, 0.0, top), DVec3::new(w, d, top), ridge[1]], &[], None);
    }
    m.active_group = None;
    let sand = m.color_material([0.82, 0.74, 0.6]);
    let ids: Vec<Id> = m.faces.keys().copied().step_by(3).collect();
    for id in ids {
        if let Some(f) = m.faces.get_mut(&id) {
            f.material = Some(sand.clone());
        }
    }
    m
}

/// A benchmark model by name (see `NAMES`).
pub fn by_name(name: &str, seed: u64) -> Option<Model> {
    Some(match name {
        // 40,000 expanded: quick, for tests
        "nested-small" => nested(seed, &[10, 10], 20),
        // 200,000 expanded: what a UI test can open in a few seconds
        "nested-200k" => nested(seed, &[10, 10], 100),
        "house" => house(seed, 6, 5, 2),
        // 150,000 faces: the size #332 measured
        "flat-150k" => flat(seed, 274),
        "flat-500k" => flat(seed, 500),
        // part x10 in assembly x10 in assembly, that placed N times
        "nested-1m" => nested(seed, &[10, 10], 500),
        // just under the limit (2,000,000)
        "nested-2m" => nested(seed, &[10, 10], 1_000),
        // the size of #296: about 8 million expanded edges and faces, over the limit
        "nested-8m" => nested(seed, &[10, 10], 4_100),
        // a ground and 1,000 / 10,000 placements of one tree (#33)
        "site-1k" => site(seed, 1_000),
        "site-10k" => site(seed, 10_000),
        // a scanned torus and a faceted table (#32): 20,000 triangles for tests, 2 million for the benchmark
        "scan-20k" => scan(seed, 100),
        "scan-2m" => scan(seed, 1_000),
        "sharp-20k" => sharp(seed, 16),
        "sharp-2m" => sharp(seed, 167),
        _ => return None,
    })
}
