//! Mesh editing tools (0.3.13 Modeler) on ordinary geometry: insert edge loops.
//!
//! Insert Loop cuts across the strip of quads an edge belongs to (its ring, see `meshsel`): every edge of the ring is
//! split at the same fractions along it, and each quad of the strip is cut between its two new points with the Line
//! tool's own face cutting, so materials and per-corner data follow the split faces as they do for a drawn line.
//! Where the strip ends at a face that isn't a quad, the last point just joins that face's outline (no hole, no gap).

use crate::meshsel::{is_quad, key, Topo};
use crate::model::{Id, Model};
use anyhow::{bail, Result};
use glam::DVec3;
use std::collections::{BTreeSet, HashMap};

/// Most loops one `insert_loop` makes.
pub const MAX_LOOPS: usize = 64;

/// The strip of quads across `edge`: the ring's edges, each as (from, to) so that the cuts at the same fraction line up,
/// and whether it closes on itself.
fn strip(m: &Model, edge: Id) -> Result<(Vec<(Id, Id)>, bool)> {
    let Some(e) = m.edges.get(&edge) else { bail!("{edge} isn't an edge: pick an edge to insert a loop across") };
    let t = Topo::of(m, e.group);
    let first = (e.a, e.b);
    let mut sides: [Vec<(Id, Id)>; 2] = [vec![], vec![]];
    let mut closed = false;
    for (side, &f0) in t.faces_of(edge).iter().enumerate().take(2) {
        let (mut cur, mut f) = (first, f0);
        loop {
            if !is_quad(m, f) {
                break;
            }
            let o = &m.faces[&f].outer;
            let Some(i) = (0..4).find(|&i| key(o[i], o[(i + 1) % 4]) == key(cur.0, cur.1)) else { break };
            let (c, d) = (o[(i + 2) % 4], o[(i + 3) % 4]);
            // the side from `cur.0` runs to d when the quad goes cur.0 -> cur.1, else to c
            let next = if o[i] == cur.0 { (d, c) } else { (c, d) };
            let Some(&next_id) = t.by_ends.get(&key(next.0, next.1)) else { break };
            if next_id == edge {
                closed = true;
                break;
            }
            if sides.iter().flatten().any(|s| key(s.0, s.1) == key(next.0, next.1)) {
                break;
            }
            sides[side].push(next);
            let fs = t.faces_of(next_id);
            let Some(&nf) = fs.iter().find(|&&x| x != f) else { break };
            if fs.len() != 2 {
                break;
            }
            cur = next;
            f = nf;
        }
        if closed {
            break;
        }
    }
    let [after, before] = sides;
    let mut ring: Vec<(Id, Id)> = before.into_iter().rev().collect();
    ring.push(first);
    ring.extend(after);
    if ring.len() < 2 {
        bail!("no strip of four-sided faces runs across edge {edge}: Insert Loop cuts across quads (a cylinder's sides, a box's sides, a grid)");
    }
    Ok((ring, closed))
}

impl Model {
    /// Insert `count` evenly spaced loops across the strip of quads through `edge`, or with `count` 1 one loop at
    /// fraction `t` (0..1) along it. Returns the new edges.
    pub fn insert_loop(&mut self, edge: Id, t: Option<f64>, count: usize) -> Result<Vec<Id>> {
        if count == 0 || count > MAX_LOOPS {
            bail!("insert 1 to {MAX_LOOPS} loops at once (got {count})");
        }
        let ts: Vec<f64> = match t {
            Some(t) if count == 1 => {
                if !(t > 0.0 && t < 1.0) {
                    bail!("t is where the loop crosses the edge, between 0 and 1 (got {t})");
                }
                vec![t]
            }
            Some(_) => bail!("give either t (one loop at that fraction) or count (that many evenly spaced), not both"),
            None => (1..=count).map(|k| k as f64 / (count + 1) as f64).collect(),
        };
        let (ring, closed) = strip(self, edge)?;
        let group = self.edges[&edge].group;
        // where each cut crosses each edge, worked out before anything moves
        let pts: Vec<Vec<DVec3>> = ring.iter().map(|&(a, b)| {
            let (pa, pb) = (self.p(a), self.p(b));
            ts.iter().map(|&t| pa + (pb - pa) * t).collect()
        }).collect();
        let was = self.active_group;
        self.active_group = group;
        let r = self.keep_closed(|m| {
            for row in &pts {
                for &p in row {
                    m.vertex_on(p);
                }
            }
            let mut made = vec![];
            let n = ring.len();
            let spans = if closed { n } else { n - 1 };
            for i in 0..spans {
                let j = (i + 1) % n;
                for k in 0..ts.len() {
                    let r = m.draw_line(pts[i][k], pts[j][k])?;
                    made.extend(r.edges);
                }
            }
            Ok(made)
        });
        self.active_group = was;
        r
    }
}

/// Most faces one `inset` takes.
pub const MAX_INSET_FACES: usize = 10_000;

impl Model {
    /// Inset faces by `distance` (inward, in their plane), joined to where they were by a border of new faces; with
    /// `depth` the inset part also moves that far along the normal (+ out, - in) in the same step. Neighbouring faces
    /// are inset as one region (no wall between them) unless `individual`, where each face gets its own border.
    /// Returns (the inset faces, the border faces).
    pub fn inset(&mut self, faces: &[Id], distance: f64, depth: f64, individual: bool) -> Result<(Vec<Id>, Vec<Id>)> {
        if faces.is_empty() {
            bail!("pick the faces to inset");
        }
        if faces.len() > MAX_INSET_FACES {
            bail!("inset at most {MAX_INSET_FACES} faces at once");
        }
        if !(distance.is_finite() && distance > 0.0) || !depth.is_finite() {
            bail!("the inset distance is a length greater than 0 (got {distance})");
        }
        let mut uniq: Vec<Id> = faces.to_vec();
        uniq.sort_unstable();
        uniq.dedup();
        for f in &uniq {
            if !self.faces.contains_key(f) {
                bail!("{f} isn't a face: pick faces to inset");
            }
        }
        self.check_unlocked(&uniq)?;
        let group = self.faces[&uniq[0]].group;
        if uniq.iter().any(|f| self.faces[f].group != group) {
            bail!("the faces to inset are in different groups: inset them one group at a time");
        }
        let regions: Vec<Vec<Id>> = if individual { uniq.iter().map(|&f| vec![f]).collect() } else { vec![uniq.clone()] };
        self.keep_closed(|m| {
            let mut borders = vec![];
            for r in &regions {
                borders.extend(m.inset_region(r, distance, depth)?);
            }
            Ok((uniq.clone(), borders))
        })
    }

    /// Inset one region of faces lying in one plane (see `inset`). Returns the border faces.
    fn inset_region(&mut self, region: &[Id], d: f64, depth: f64) -> Result<Vec<Id>> {
        self.lift_region(region, d, depth, None)
    }

    /// Move a region of faces by `depth` (inset first by `d` in their plane, when `along` is None; else straight along
    /// `along` with no inset, for extruding), with a wall of new faces on each edge of its outline. Returns the walls.
    fn lift_region(&mut self, region: &[Id], d: f64, depth: f64, along: Option<DVec3>) -> Result<Vec<Id>> {
        let n = along.unwrap_or_else(|| self.normal(region[0]));
        if n.length_squared() < 0.5 {
            bail!("face {} has no area to inset", region[0]);
        }
        let plane = self.p(self.faces[&region[0]].outer[0]).dot(n);
        for &f in region.iter().filter(|_| along.is_none()) {
            let ok = self.normal(f).dot(n) > 1.0 - 1e-6 && self.faces[&f].loops().flatten().all(|&v| (self.p(v).dot(n) - plane).abs() < 1e-6);
            if !ok {
                bail!("inset a region of faces lying flat in one plane (face {f} isn't in the plane of face {}); turn on individual to inset each face on its own", region[0]);
            }
        }
        // the region's outline: directed edges used once within it (the region lies to their left)
        let mut uses: HashMap<(Id, Id), usize> = HashMap::new();
        let mut owner: HashMap<(Id, Id), Id> = HashMap::new();
        for &f in region {
            for l in self.faces[&f].loops() {
                for (a, b) in crate::model::pairs(l) {
                    *uses.entry(key(a, b)).or_default() += 1;
                    owner.insert((a, b), f);
                }
            }
        }
        let mut next: HashMap<Id, Id> = HashMap::new();
        for (&(a, b), _) in owner.iter().filter(|((a, b), _)| uses[&key(*a, *b)] == 1) {
            if next.insert(a, b).is_some() {
                bail!("the faces to inset only touch at a corner there: inset them individually, or pick a region joined along its edges");
            }
        }
        if next.is_empty() {
            bail!("these faces close up on themselves (no outline to inset from)");
        }
        // chain the outline into loops
        let mut loops: Vec<Vec<Id>> = vec![];
        let mut left: BTreeSet<Id> = next.keys().copied().collect();
        while let Some(&s) = left.iter().next() {
            let mut lp = vec![s];
            left.remove(&s);
            let mut v = next[&s];
            while v != s {
                if !left.remove(&v) {
                    bail!("the outline of the faces to inset doesn't close");
                }
                lp.push(v);
                v = *next.get(&v).ok_or_else(|| anyhow::anyhow!("the outline of the faces to inset doesn't close"))?;
            }
            loops.push(lp);
        }
        // the inner points: each outline point moved inward by d, mitred
        let mut moved: HashMap<Id, DVec3> = HashMap::new();
        for lp in &loops {
            let k = lp.len();
            for i in 0..k {
                let (a, b, c) = (self.p(lp[(i + k - 1) % k]), self.p(lp[i]), self.p(lp[(i + 1) % k]));
                let m = if d == 0.0 {
                    DVec3::ZERO
                } else {
                    let (l1, l2) = (n.cross(b - a).normalize(), n.cross(c - b).normalize());
                    (l1 + l2) * (d / (1.0 + l1.dot(l2)).max(0.2))
                };
                moved.insert(lp[i], b + m + n * depth);
            }
            // too far: an inner side turns round or vanishes
            for i in 0..k {
                let (a, b) = (lp[i], lp[(i + 1) % k]);
                let (pa, pb) = (self.p(a), self.p(b));
                let (qa, qb) = (moved[&a], moved[&b]);
                if (qb - qa).dot(pb - pa) <= 1e-9 * (pb - pa).length().max(1.0) || (qb - qa).length() < 1e-7 {
                    bail!("an inset of {d} m is too far for these faces: the inner outline folds over (try less)");
                }
            }
        }
        let inner: BTreeSet<Id> = region.iter().flat_map(|f| self.faces[f].loops().flatten().copied().collect::<Vec<_>>()).filter(|v| !moved.contains_key(v)).collect();
        if depth != 0.0 {
            // points inside the region ride along with it; they must belong to it alone
            let outside = self.faces.iter().filter(|(k, _)| !region.contains(k)).any(|(_, f)| f.loops().flatten().any(|v| inner.contains(v)));
            if outside {
                bail!("a point inside these faces is also used by other faces, so they can't move by a depth: inset without a depth, or pick the faces around it too");
            }
        }
        // the old edges inside the region that ran to the outline are replaced
        let inner_edges: Vec<(Id, Id)> = uses.iter().filter(|(_, &u)| u >= 2).map(|(&e, _)| e).filter(|(a, b)| moved.contains_key(a) || moved.contains_key(b)).collect();
        let group = self.faces[&region[0]].group;
        // new points
        let mut w: HashMap<Id, Id> = HashMap::new();
        let mut order: Vec<Id> = moved.keys().copied().collect();
        order.sort_unstable();
        for v in order {
            let id = self.new_id();
            self.vertices.insert(id, crate::model::Vertex { p: moved[&v], group });
            w.insert(v, id);
        }
        for &v in &inner {
            if let Some(x) = self.vertices.get_mut(&v) {
                x.p += n * depth;
            }
        }
        // the region's faces now run through the inner points
        for &f in region {
            let face = self.faces.get_mut(&f).unwrap();
            for l in std::iter::once(&mut face.outer).chain(face.holes.iter_mut()) {
                for v in l.iter_mut() {
                    if let Some(&x) = w.get(v) {
                        *v = x;
                    }
                }
            }
            face.uv = None;
            face.uv2 = None;
            face.vcol = None;
            let loops: Vec<Vec<Id>> = face.loops().cloned().collect();
            for l in loops {
                for (a, b) in crate::model::pairs(&l) {
                    self.edge(a, b);
                }
            }
        }
        for (a, b) in inner_edges {
            if let Some(e) = self.find_edge(a, b) {
                if self.faces_using_edge(a, b).is_empty() {
                    self.edges.remove(&e);
                }
            }
        }
        // the border: one quad per outline edge
        let mut made = vec![];
        for lp in &loops {
            let k = lp.len();
            for i in 0..k {
                let (a, b) = (lp[i], lp[(i + 1) % k]);
                let src = &self.faces[&owner[&(a, b)]];
                let face = crate::model::Face { outer: vec![a, b, w[&b], w[&a]], material: src.material.clone(), group, tex: src.tex.clone(), ..Default::default() };
                made.push(self.insert_face(face));
            }
        }
        Ok(made)
    }
}

/// Most faces one `extrude_faces` takes.
pub const MAX_EXTRUDE_FACES: usize = 10_000;

impl Model {
    /// Push/Pull several faces at once by `distance` (+ out, - in). Region: faces that share edges move together as one
    /// block along their average normal, with walls only round the block's outline. Individual: each face along its
    /// own normal, with its own walls. Returns the walls made.
    pub fn extrude_faces(&mut self, faces: &[Id], distance: f64, individual: bool) -> Result<Vec<Id>> {
        if faces.is_empty() {
            bail!("pick the faces to push or pull");
        }
        if faces.len() > MAX_EXTRUDE_FACES {
            bail!("push or pull at most {MAX_EXTRUDE_FACES} faces at once");
        }
        if !distance.is_finite() || distance == 0.0 {
            bail!("push or pull by a distance other than 0 (got {distance})");
        }
        let mut uniq: Vec<Id> = faces.to_vec();
        uniq.sort_unstable();
        uniq.dedup();
        for f in &uniq {
            if !self.faces.contains_key(f) {
                bail!("{f} isn't a face: pick faces to push or pull");
            }
        }
        self.check_unlocked(&uniq)?;
        let group = self.faces[&uniq[0]].group;
        if uniq.iter().any(|f| self.faces[f].group != group) {
            bail!("the faces are in different groups: push or pull them one group at a time");
        }
        // regions: faces joined along edges (each face alone when individual)
        let regions: Vec<Vec<Id>> = if individual {
            uniq.iter().map(|&f| vec![f]).collect()
        } else {
            let mut by_edge: HashMap<(Id, Id), Vec<usize>> = HashMap::new();
            for (i, f) in uniq.iter().enumerate() {
                for l in self.faces[f].loops() {
                    for (a, b) in crate::model::pairs(l) {
                        by_edge.entry(key(a, b)).or_default().push(i);
                    }
                }
            }
            let mut root: Vec<usize> = (0..uniq.len()).collect();
            fn find(r: &mut [usize], mut i: usize) -> usize {
                while r[i] != i {
                    r[i] = r[r[i]];
                    i = r[i];
                }
                i
            }
            for v in by_edge.values() {
                for w in v.windows(2) {
                    let (x, y) = (find(&mut root, w[0]), find(&mut root, w[1]));
                    root[x] = y;
                }
            }
            let mut groups: std::collections::BTreeMap<usize, Vec<Id>> = Default::default();
            for i in 0..uniq.len() {
                let r = find(&mut root, i);
                groups.entry(r).or_default().push(uniq[i]);
            }
            groups.into_values().collect()
        };
        let dirs: Vec<DVec3> = regions.iter().map(|r| r.iter().map(|&f| self.normal(f) * self.face_area(f)).sum::<DVec3>()).collect();
        for (r, d) in regions.iter().zip(&dirs) {
            if d.length() < 1e-12 {
                bail!("the faces around face {} face every way at once, so they have no direction to move in: push or pull them individually", r[0]);
            }
        }
        self.keep_closed(|m| {
            let mut walls = vec![];
            for (r, d) in regions.iter().zip(&dirs) {
                walls.extend(m.lift_region(r, 0.0, distance, Some(d.normalize()))?);
            }
            Ok(walls)
        })
    }
}
