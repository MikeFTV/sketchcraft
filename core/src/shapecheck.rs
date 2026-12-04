//! Measure how far one triangle surface has drifted from another (#32: "its silhouette intact"). Used by the tests and the
//! benchmark of `decimate`; nothing in the engine itself calls it.
//!
//! - `surface_error`: points sampled evenly over each surface, each one's distance to the nearest point of the other
//!   (both ways, so a lost horn and an invented bump both count). Gives the largest distance (Hausdorff, sampled),
//!   the mean and the root mean square, and each as a share of the bounding box diagonal.
//! - `silhouette_iou`: both surfaces seen from several directions (orthographic, in one shared frame), filled in
//!   on a pixel grid; overlap over union of the two outlines, per view.

use crate::bigfix::Rng;
use crate::model::Model;
use glam::{DVec2, DVec3};

pub type Tri = [DVec3; 3];

/// A model's faces (the ones in `group`, nested groups too, or all when `None`) as triangles.
pub fn triangles(m: &Model, group: Option<crate::model::Id>) -> Vec<Tri> {
    let keep = group.map(|g| m.subtree(g));
    let mut out = Vec::new();
    for f in m.faces.values() {
        if let Some(k) = &keep {
            if !f.group.is_some_and(|g| k.contains(&g)) {
                continue;
            }
        }
        let outer = m.pts(&f.outer);
        let holes: Vec<Vec<DVec3>> = f.holes.iter().map(|h| m.pts(h)).collect();
        let n = crate::geom::newell(&outer);
        if n == DVec3::ZERO {
            continue;
        }
        out.extend(crate::geom::triangulate(&outer, &holes, n));
    }
    out
}

pub fn bounds(t: &[Tri]) -> (DVec3, DVec3) {
    let (mut lo, mut hi) = (DVec3::splat(f64::MAX), DVec3::splat(f64::MIN));
    for tri in t {
        for p in tri {
            lo = lo.min(*p);
            hi = hi.max(*p);
        }
    }
    (lo, hi)
}

fn closest(p: DVec3, t: &Tri) -> DVec3 {
    // Ericson, Real-Time Collision Detection, 5.1.5
    let (a, b, c) = (t[0], t[1], t[2]);
    let (ab, ac, ap) = (b - a, c - a, p - a);
    let (d1, d2) = (ab.dot(ap), ac.dot(ap));
    if d1 <= 0.0 && d2 <= 0.0 {
        return a;
    }
    let bp = p - b;
    let (d3, d4) = (ab.dot(bp), ac.dot(bp));
    if d3 >= 0.0 && d4 <= d3 {
        return b;
    }
    let vc = d1 * d4 - d3 * d2;
    if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
        return a + ab * (d1 / (d1 - d3));
    }
    let cp = p - c;
    let (d5, d6) = (ab.dot(cp), ac.dot(cp));
    if d6 >= 0.0 && d5 <= d6 {
        return c;
    }
    let vb = d5 * d2 - d1 * d6;
    if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
        return a + ac * (d2 / (d2 - d6));
    }
    let va = d3 * d6 - d5 * d4;
    if va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0 {
        return b + (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6)));
    }
    let den = 1.0 / (va + vb + vc);
    a + ab * (vb * den) + ac * (vc * den)
}

/// Triangles in a uniform grid, for nearest-point searches.
struct Grid<'a> {
    tris: &'a [Tri],
    lo: DVec3,
    cell: f64,
    dims: [usize; 3],
    start: Vec<u32>,
    items: Vec<u32>,
}

impl<'a> Grid<'a> {
    fn new(tris: &'a [Tri]) -> Self {
        let (lo, hi) = bounds(tris);
        let ext = (hi - lo).max(DVec3::splat(1e-9));
        let n = tris.len().max(1) as f64;
        // about one triangle per cell on the surface, never more than ~64 million cells
        let mut cell = (ext.x * ext.y + ext.y * ext.z + ext.x * ext.z).max(1e-12).sqrt() / (n.sqrt() * 0.7);
        cell = cell.max(ext.max_element() / 400.0);
        let dims = [(ext.x / cell).ceil() as usize + 1, (ext.y / cell).ceil() as usize + 1, (ext.z / cell).ceil() as usize + 1];
        let cells = dims[0] * dims[1] * dims[2];
        let at = |p: DVec3| -> [usize; 3] {
            let q = (p - lo) / cell;
            [(q.x as usize).min(dims[0] - 1), (q.y as usize).min(dims[1] - 1), (q.z as usize).min(dims[2] - 1)]
        };
        let mut count = vec![0u32; cells + 1];
        let span = |t: &Tri| {
            let (l, h) = (t[0].min(t[1]).min(t[2]), t[0].max(t[1]).max(t[2]));
            (at(l), at(h))
        };
        for t in tris {
            let (l, h) = span(t);
            for z in l[2]..=h[2] {
                for y in l[1]..=h[1] {
                    for x in l[0]..=h[0] {
                        count[(z * dims[1] + y) * dims[0] + x + 1] += 1;
                    }
                }
            }
        }
        for i in 0..cells {
            count[i + 1] += count[i];
        }
        let mut fill = count.clone();
        let mut items = vec![0u32; count[cells] as usize];
        for (i, t) in tris.iter().enumerate() {
            let (l, h) = span(t);
            for z in l[2]..=h[2] {
                for y in l[1]..=h[1] {
                    for x in l[0]..=h[0] {
                        let c = (z * dims[1] + y) * dims[0] + x;
                        items[fill[c] as usize] = i as u32;
                        fill[c] += 1;
                    }
                }
            }
        }
        Grid { tris, lo, cell, dims, start: count, items }
    }

    /// distance from `p` to the nearest triangle
    fn distance(&self, p: DVec3) -> f64 {
        let q = (p - self.lo) / self.cell;
        let c = [q.x.floor() as i64, q.y.floor() as i64, q.z.floor() as i64];
        let mut best = f64::MAX;
        let maxr = *self.dims.iter().max().unwrap() as i64 + 2;
        let mut r = 0i64;
        while r <= maxr {
            for z in (c[2] - r)..=(c[2] + r) {
                for y in (c[1] - r)..=(c[1] + r) {
                    let shell = z == c[2] - r || z == c[2] + r || y == c[1] - r || y == c[1] + r;
                    let step = if shell { 1 } else { (2 * r).max(1) };
                    let mut x = c[0] - r;
                    while x <= c[0] + r {
                        if x >= 0 && y >= 0 && z >= 0 && (x as usize) < self.dims[0] && (y as usize) < self.dims[1] && (z as usize) < self.dims[2] {
                            let i = (z as usize * self.dims[1] + y as usize) * self.dims[0] + x as usize;
                            for &t in &self.items[self.start[i] as usize..self.start[i + 1] as usize] {
                                best = best.min((closest(p, &self.tris[t as usize]) - p).length_squared());
                            }
                        }
                        x += step;
                    }
                }
            }
            // everything not looked at yet is at least r cells away
            if best.sqrt() <= r as f64 * self.cell {
                break;
            }
            r += 1;
        }
        best.sqrt()
    }
}

/// `n` points spread over the surface by area.
fn sample(t: &[Tri], n: usize, rng: &mut Rng) -> Vec<DVec3> {
    let mut cum = Vec::with_capacity(t.len());
    let mut sum = 0.0;
    for tri in t {
        sum += (tri[1] - tri[0]).cross(tri[2] - tri[0]).length() * 0.5;
        cum.push(sum);
    }
    (0..n)
        .map(|_| {
            let x = rng.unit() * sum;
            let i = cum.partition_point(|&c| c < x).min(t.len() - 1);
            let (mut u, mut v) = (rng.unit(), rng.unit());
            if u + v > 1.0 {
                u = 1.0 - u;
                v = 1.0 - v;
            }
            t[i][0] + (t[i][1] - t[i][0]) * u + (t[i][2] - t[i][0]) * v
        })
        .collect()
}

#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
pub struct ShapeError {
    /// bounding box diagonal of the original (metres)
    pub diagonal: f64,
    /// the largest distance found, either way (metres)
    pub max: f64,
    pub mean: f64,
    pub rms: f64,
    /// the same as a share of the diagonal
    pub max_rel: f64,
    pub mean_rel: f64,
    pub rms_rel: f64,
}

/// Distance between two surfaces, sampled both ways (`samples` points on each).
pub fn surface_error(a: &[Tri], b: &[Tri], samples: usize, seed: u64) -> ShapeError {
    let (lo, hi) = bounds(a);
    let diagonal = (hi - lo).length();
    let mut rng = Rng::new(seed);
    let (ga, gb) = (Grid::new(a), Grid::new(b));
    let (mut max, mut sum, mut sq, mut n) = (0.0f64, 0.0f64, 0.0f64, 0usize);
    for (pts, grid) in [(sample(a, samples, &mut rng), &gb), (sample(b, samples, &mut rng), &ga)] {
        for p in pts {
            let d = grid.distance(p);
            max = max.max(d);
            sum += d;
            sq += d * d;
            n += 1;
        }
    }
    let (mean, rms) = (sum / n.max(1) as f64, (sq / n.max(1) as f64).sqrt());
    let d = diagonal.max(1e-12);
    ShapeError { diagonal, max, mean, rms, max_rel: max / d, mean_rel: mean / d, rms_rel: rms / d }
}

/// The directions silhouettes are taken from: the three axes and three diagonals.
pub fn views() -> Vec<DVec3> {
    [DVec3::X, DVec3::Y, DVec3::Z, DVec3::new(1.0, 1.0, 1.0), DVec3::new(1.0, -1.0, 1.0), DVec3::new(-1.0, 1.0, 0.6)].iter().map(|v| v.normalize()).collect()
}

fn raster(t: &[Tri], dir: DVec3, frame: (DVec2, f64), size: usize) -> Vec<bool> {
    let (u, v) = crate::geom::basis(dir);
    let (origin, span) = frame;
    let to_px = |p: DVec3| DVec2::new((p.dot(u) - origin.x) / span * size as f64, (p.dot(v) - origin.y) / span * size as f64);
    let mut mask = vec![false; size * size];
    let clampi = |x: f64| (x.floor().max(0.0) as usize).min(size - 1);
    for tri in t {
        let q = [to_px(tri[0]), to_px(tri[1]), to_px(tri[2])];
        let (lo, hi) = (q[0].min(q[1]).min(q[2]), q[0].max(q[1]).max(q[2]));
        let area = (q[1] - q[0]).perp_dot(q[2] - q[0]);
        if area.abs() < 1e-12 {
            continue;
        }
        for y in clampi(lo.y)..=clampi(hi.y) {
            for x in clampi(lo.x)..=clampi(hi.x) {
                let c = DVec2::new(x as f64 + 0.5, y as f64 + 0.5);
                let w0 = (q[2] - q[1]).perp_dot(c - q[1]) / area;
                let w1 = (q[0] - q[2]).perp_dot(c - q[2]) / area;
                let w2 = 1.0 - w0 - w1;
                if w0 >= 0.0 && w1 >= 0.0 && w2 >= 0.0 {
                    mask[y * size + x] = true;
                }
            }
        }
    }
    mask
}

/// Overlap over union of the two surfaces' silhouettes, for each of `views()`, on a `size` x `size` grid (1.0: identical).
/// What shows through the middle of the outline does not matter; what leaves the outline, or is missing from it, does.
pub fn silhouette_iou(a: &[Tri], b: &[Tri], size: usize) -> Vec<f64> {
    let (lo, hi) = bounds(a);
    let r = (hi - lo).length() * 0.5 * 1.05;
    let c = (lo + hi) * 0.5;
    views()
        .into_iter()
        .map(|d| {
            let (u, v) = crate::geom::basis(d);
            let frame = (DVec2::new(c.dot(u) - r, c.dot(v) - r), 2.0 * r);
            let (ma, mb) = (raster(a, d, frame, size), raster(b, d, frame, size));
            let (mut both, mut either) = (0usize, 0usize);
            for (x, y) in ma.iter().zip(&mb) {
                both += (*x && *y) as usize;
                either += (*x || *y) as usize;
            }
            both as f64 / either.max(1) as f64
        })
        .collect()
}
