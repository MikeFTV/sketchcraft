//! Small geometry helpers: plane normals, 2D projection, point-in-polygon,
//! triangulation. Units are meters, Z is up.

use glam::{DVec2, DVec3};

/// Unnormalized Newell normal: direction follows the right-hand rule around
/// the loop, length is twice the loop's area.
pub fn newell_raw(pts: &[DVec3]) -> DVec3 {
    let mut n = DVec3::ZERO;
    for i in 0..pts.len() {
        let a = pts[i];
        let b = pts[(i + 1) % pts.len()];
        n.x += (a.y - b.y) * (a.z + b.z);
        n.y += (a.z - b.z) * (a.x + b.x);
        n.z += (a.x - b.x) * (a.y + b.y);
    }
    n
}

pub fn newell(pts: &[DVec3]) -> DVec3 {
    newell_raw(pts).normalize_or_zero()
}

pub fn area(pts: &[DVec3]) -> f64 {
    newell_raw(pts).length() * 0.5
}

pub fn centroid(pts: &[DVec3]) -> DVec3 {
    pts.iter().copied().sum::<DVec3>() / pts.len().max(1) as f64
}

/// Right-handed in-plane axes (u, v) for a unit normal: u x v = n.
/// Projecting with these keeps a loop that is CCW about n CCW in 2D.
pub fn basis(n: DVec3) -> (DVec3, DVec3) {
    let u = if n.z.abs() < 0.9 { DVec3::Z.cross(n) } else { DVec3::X.cross(n) }.normalize();
    (u, n.cross(u))
}

pub fn to2d(pts: &[DVec3], u: DVec3, v: DVec3) -> Vec<DVec2> {
    pts.iter().map(|p| DVec2::new(p.dot(u), p.dot(v))).collect()
}

/// Even-odd ray cast. Points on the boundary count as outside (good enough
/// for "is this new loop strictly inside that face").
pub fn inside(p: DVec2, poly: &[DVec2]) -> bool {
    let mut c = false;
    let n = poly.len();
    let mut j = n - 1;
    for i in 0..n {
        let (a, b) = (poly[i], poly[j]);
        if (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x {
            c = !c;
        }
        j = i;
    }
    c && !on_boundary(p, poly)
}

pub fn inside_or_on(p: DVec2, poly: &[DVec2]) -> bool {
    inside(p, poly) || on_boundary(p, poly)
}

/// Shoelace area: positive when the 2D loop is counter-clockwise.
pub fn signed_area(poly: &[DVec2]) -> f64 {
    let n = poly.len();
    (0..n).map(|i| poly[i].perp_dot(poly[(i + 1) % n])).sum::<f64>() * 0.5
}

pub fn on_boundary(p: DVec2, poly: &[DVec2]) -> bool {
    let n = poly.len();
    (0..n).any(|i| {
        let (a, b) = (poly[i], poly[(i + 1) % n]);
        let ab = b - a;
        let t = ((p - a).dot(ab) / ab.length_squared()).clamp(0.0, 1.0);
        (a + ab * t).distance(p) < 1e-7
    })
}

/// Triangulate a planar polygon with holes. Triangles come out wound
/// counter-clockwise about `n` (so their normals agree with the face).
pub fn triangulate(outer: &[DVec3], holes: &[Vec<DVec3>], n: DVec3) -> Vec<[DVec3; 3]> {
    // a triangle is already triangulated (most of a scan or a terrain): no need for the general triangulator
    if holes.is_empty() && outer.len() == 3 {
        let (a, b, c) = (outer[0], outer[1], outer[2]);
        return vec![if (b - a).cross(c - a).dot(n) < 0.0 { [a, c, b] } else { [a, b, c] }];
    }
    // a ring with thousands of points on straight runs (a wall with a point every few millimetres) makes the triangulator
    // quadratic: the points that only continue a straight line are left out of such a face
    if outer.len() + holes.iter().map(Vec::len).sum::<usize>() > MAX_T_JUNCTION_POINTS {
        let o = drop_flat(outer);
        let hs: Vec<Vec<DVec3>> = holes.iter().map(|h| drop_flat(h)).filter(|h| h.len() >= 3).collect();
        if o.len() < 3 {
            return Vec::new();
        }
        if o.len() < outer.len() || hs.len() != holes.len() || hs.iter().zip(holes).any(|(a, b)| a.len() < b.len()) {
            return triangulate(&o, &hs, n);
        }
    }
    let (u, v) = basis(n);
    let mut all: Vec<DVec3> = outer.to_vec();
    let mut hole_idx = Vec::new();
    for h in holes {
        hole_idx.push(all.len());
        all.extend_from_slice(h);
    }
    let flat: Vec<f64> = to2d(&all, u, v).iter().flat_map(|p| [p.x, p.y]).collect();
    // a loop that has collapsed (a placement scaled to nothing, points on one line) can make the triangulator give up with a
    // panic inside it: such a face has no area to draw, so it comes out empty rather than taking the whole drawing down
    if flat.iter().any(|x| !x.is_finite()) {
        return Vec::new();
    }
    let idx = match std::panic::catch_unwind(|| earcutr::earcut(&flat, &hole_idx, 2)) {
        Ok(Ok(i)) => i,
        _ => return Vec::new(),
    };
    let tris: Vec<[DVec3; 3]> = idx
        .chunks_exact(3)
        .map(|t| {
            let (a, b, c) = (all[t[0]], all[t[1]], all[t[2]]);
            if (b - a).cross(c - a).dot(n) < 0.0 { [a, c, b] } else { [a, b, c] }
        })
        .collect();
    // earcut bridges holes and drops collinear points without caring that a bridge edge can pass straight through other
    // vertices of the same face: those would be T-junctions, so only a face with holes or a flat ring point needs the pass
    if holes.is_empty() && !has_flat_vertex(outer) {
        return tris;
    }
    split_t_junctions(tris, &all, u)
}

/// Rings (with their holes) of more points than this are triangulated without the T-junction pass.
const MAX_T_JUNCTION_POINTS: usize = 5_000;

/// The ring without the points that only continue a straight line (the ones `has_flat_vertex` finds).
fn drop_flat(ring: &[DVec3]) -> Vec<DVec3> {
    let k = ring.len();
    (0..k)
        .filter(|&i| {
            let (p, q, r) = (ring[(i + k - 1) % k], ring[i], ring[(i + 1) % k]);
            !((q - p).cross(r - q).length_squared() <= 1e-14 * (q - p).length_squared().max(1e-30) * (r - q).length_squared().max(1e-30) && (q - p).dot(r - q) > 0.0)
        })
        .map(|i| ring[i])
        .collect()
}

fn has_flat_vertex(ring: &[DVec3]) -> bool {
    let k = ring.len();
    (0..k).any(|i| {
        let (p, q, r) = (ring[(i + k - 1) % k], ring[i], ring[(i + 1) % k]);
        (q - p).cross(r - q).length_squared() <= 1e-14 * (q - p).length_squared().max(1e-30) * (r - q).length_squared().max(1e-30)
            && (q - p).dot(r - q) > 0.0
    })
}

/// Make every vertex of the face that lies inside a triangle edge an endpoint of it: the triangle is cut into a fan
/// from its opposite corner, so neighbouring triangles (and the neighbouring face) meet edge to edge.
fn split_t_junctions(tris: Vec<[DVec3; 3]>, all: &[DVec3], u: DVec3) -> Vec<[DVec3; 3]> {
    const EPS: f64 = 1e-7;
    // the pass looks at every point near every triangle edge: for a ring this long it would take longer than it is
    // worth, so the plain triangles are kept
    if all.len() > MAX_T_JUNCTION_POINTS {
        return tris;
    }
    let mut pts: Vec<(f64, DVec3)> = all.iter().map(|p| (p.dot(u), *p)).collect();
    pts.sort_by(|a, b| a.0.total_cmp(&b.0));
    // vertices strictly inside segment a-b, ordered from a to b
    let on_edge = |a: DVec3, b: DVec3| -> Vec<DVec3> {
        let ab = b - a;
        let len2 = ab.length_squared();
        if len2 < EPS * EPS {
            return Vec::new();
        }
        let (ka, kb) = (a.dot(u), b.dot(u));
        let (lo, hi) = (ka.min(kb) - EPS, ka.max(kb) + EPS);
        let start = pts.partition_point(|q| q.0 < lo);
        let len = len2.sqrt();
        let mut hits: Vec<(f64, DVec3)> = Vec::new();
        for &(k, p) in &pts[start..] {
            if k > hi {
                break;
            }
            let t = (p - a).dot(ab) / len2;
            if t * len <= EPS || (1.0 - t) * len <= EPS || (a + ab * t).distance(p) >= EPS {
                continue;
            }
            hits.push((t, p));
        }
        // sorted along the edge, a repeat of a vertex is next to the one it repeats
        hits.sort_by(|x, y| x.0.total_cmp(&y.0));
        hits.dedup_by(|later, kept| kept.1.distance(later.1) < EPS);
        hits.into_iter().map(|h| h.1).collect()
    };
    let mut out: Vec<[DVec3; 3]> = Vec::with_capacity(tris.len() + 8);
    let mut work = tris;
    work.reverse();
    let mut guard = work.len() * 8 + 64;
    while let Some(t) = work.pop() {
        crate::deadline::poll();
        let mut split = None;
        if guard > 0 {
            for e in 0..3 {
                let (a, b, c) = (t[e], t[(e + 1) % 3], t[(e + 2) % 3]);
                let hits = on_edge(a, b);
                if !hits.is_empty() {
                    split = Some((a, b, c, hits));
                    break;
                }
            }
        }
        match split {
            None => out.push(t),
            Some((a, b, c, hits)) => {
                guard -= 1;
                let mut chain = vec![a];
                chain.extend(hits);
                chain.push(b);
                // pushed in reverse so they are revisited in order (the new c-edges may pass through vertices too)
                for w in chain.windows(2).rev() {
                    work.push([w[0], w[1], c]);
                }
            }
        }
    }
    out
}
