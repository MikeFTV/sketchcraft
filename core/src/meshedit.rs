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
