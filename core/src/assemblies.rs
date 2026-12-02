//! Parametric assemblies (#30): a profile swept along a path, railings (posts, balusters, a top rail) and stairs with a
//! railing. Like the stairs, roofs and columns, each remembers its settings (see `recipe`) and `rebuild` remakes it in
//! place: same group, same name, nothing left behind.
//!
//! A railing keeps every post, baluster and rail as a group of its own, nested in the railing's group, so the Cut list
//! counts each one as a part.
//!
//! Profiles are two numbers per corner, `[across, up]` in metres, drawn here from simple shapes (no catalogue): across
//! is to the left of the way the path travels, up is up (for a path that climbs, up stays square to it).

use crate::model::{Id, Model};
use anyhow::{anyhow, bail, Result};
use glam::{DMat4, DVec3};
use serde_json::{json, Value};

/// The built-in profiles: name, and what it is called.
pub const PROFILES: &[(&str, &str)] = &[
    ("round_handrail", "Round handrail"),
    ("flat_handrail", "Flat handrail"),
    ("square_rail", "Square rail"),
    ("gutter_half_round", "Half-round gutter"),
    ("gutter_k_style", "K-style gutter"),
    ("base_trim", "Base trim"),
    ("crown_trim", "Crown trim"),
];

/// The most posts and balusters one railing may have (each is a group).
pub const MAX_RAIL_PARTS: usize = 1500;

/// What a profile is called (a drawn one is "Profile sweep").
pub fn title(name: &str) -> String {
    PROFILES.iter().find(|(k, _)| *k == name).map_or("Profile sweep".to_string(), |(_, t)| t.to_string())
}

/// A preset profile's corners, `[across, up]` in metres.
pub fn profile_shape(name: &str) -> Option<Vec<[f64; 2]>> {
    let circle = |r: f64, n: usize| {
        (0..n)
            .map(|i| {
                let a = std::f64::consts::TAU * i as f64 / n as f64;
                [r * a.cos(), r * a.sin()]
            })
            .collect::<Vec<_>>()
    };
    Some(match name {
        "round_handrail" => circle(0.025, 16),
        "flat_handrail" => vec![[-0.03, -0.02], [0.03, -0.02], [0.03, 0.01], [0.02, 0.02], [-0.02, 0.02], [-0.03, 0.01]],
        "square_rail" => vec![[-0.025, -0.025], [0.025, -0.025], [0.025, 0.025], [-0.025, 0.025]],
        "gutter_half_round" => {
            let r = 0.0635;
            let line: Vec<[f64; 2]> = (0..=12)
                .map(|i| {
                    let a = std::f64::consts::PI + std::f64::consts::PI * i as f64 / 12.0;
                    [r * a.cos(), r * a.sin()]
                })
                .collect();
            thicken(&line, 0.004)
        }
        "gutter_k_style" => thicken(&[[-0.06, 0.0], [-0.06, -0.1], [0.06, -0.1], [0.06, -0.075], [0.04, -0.06], [0.04, -0.04], [0.06, -0.02], [0.06, 0.0]], 0.004),
        // along the wall's foot, the room on the left of the way the path goes (a room drawn anticlockwise)
        "base_trim" => vec![[0.0, 0.0], [0.016, 0.0], [0.016, 0.085], [0.012, 0.095], [0.012, 0.1], [0.0, 0.1]],
        // along the wall's top, the room on the left: the back sits on the wall and ceiling, the face drops into the room
        "crown_trim" => vec![[0.0, 0.0], [0.09, 0.0], [0.088, -0.012], [0.07, -0.03], [0.045, -0.045], [0.025, -0.06], [0.012, -0.08], [0.0, -0.09]],
        _ => return None,
    })
}

/// A line of corners given thickness `t`: a closed outline around it, corners mitred.
fn thicken(line: &[[f64; 2]], t: f64) -> Vec<[f64; 2]> {
    let half = t / 2.0;
    let seg_n = |i: usize| {
        let (dx, dy) = (line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
        let l = (dx * dx + dy * dy).sqrt().max(1e-12);
        [-dy / l, dx / l]
    };
    let k = line.len();
    let off: Vec<[f64; 2]> = (0..k)
        .map(|i| {
            if i == 0 {
                let n = seg_n(0);
                [n[0] * half, n[1] * half]
            } else if i == k - 1 {
                let n = seg_n(k - 2);
                [n[0] * half, n[1] * half]
            } else {
                let (a, b) = (seg_n(i - 1), seg_n(i));
                let m = [a[0] + b[0], a[1] + b[1]];
                let ml = (m[0] * m[0] + m[1] * m[1]).sqrt().max(1e-12);
                let m = [m[0] / ml, m[1] / ml];
                let c = (m[0] * a[0] + m[1] * a[1]).max(0.2);
                [m[0] * half / c, m[1] * half / c]
            }
        })
        .collect();
    let mut out: Vec<[f64; 2]> = (0..k).map(|i| [line[i][0] + off[i][0], line[i][1] + off[i][1]]).collect();
    out.extend((0..k).rev().map(|i| [line[i][0] - off[i][0], line[i][1] - off[i][1]]));
    out
}

/// Across (left of travel) and up for a path heading `d` (unit).
fn basis(d: DVec3) -> (DVec3, DVec3) {
    let mut s = DVec3::Z.cross(d);
    if s.length() < 1e-9 {
        s = DVec3::X;
    }
    let s = s.normalize();
    (s, d.cross(s).normalize())
}

/// A profile drawn as a loop of points near the start of `path`, as `[across, up]` corners square to the path there.
pub fn profile_from_loop(ring: &[DVec3], path: &[DVec3]) -> Result<Vec<[f64; 2]>> {
    let mut w = path.to_vec();
    w.dedup_by(|a, b| a.distance(*b) < 1e-9);
    if w.len() < 2 {
        bail!("pick the path first: a profile is drawn from where the path starts");
    }
    let mut r = ring.to_vec();
    if r.len() > 2 && r[0].distance(*r.last().unwrap()) < 1e-9 {
        r.pop();
    }
    if r.len() < 3 {
        bail!("the profile needs a loop of at least three edges");
    }
    let (s, up) = basis((w[1] - w[0]).normalize());
    Ok(r.iter().map(|p| [(*p - w[0]).dot(s), (*p - w[0]).dot(up)]).collect())
}

/// A railing's settings (the path is kept apart).
#[derive(Clone, Debug)]
pub struct RailingSpec {
    pub height: f64,
    pub post_spacing: f64,
    pub baluster_spacing: f64,
    pub post_size: f64,
    pub baluster_size: f64,
    pub rail_profile: String,
    pub bottom_rail: bool,
}

/// A post or baluster: where its base is on the path, and the way the path runs there (radians).
type Spot = (DVec3, f64);

/// Posts at the ends, the corners and every `post_spacing` along each side; balusters between the posts every
/// `baluster_spacing` (none when it is 0). A side is split evenly, so the spacing is the most between two.
pub fn railing_layout(w: &[DVec3], closed: bool, post_spacing: f64, baluster_spacing: f64) -> (Vec<Spot>, Vec<Spot>) {
    let n = w.len();
    let nseg = if closed { n } else { n - 1 };
    let (mut posts, mut bals) = (Vec::new(), Vec::new());
    for i in 0..nseg {
        let (a, b) = (w[i], w[(i + 1) % n]);
        let d = b - a;
        let yaw = if d.truncate().length() > 1e-9 { d.y.atan2(d.x) } else { 0.0 };
        let k = ((d.length() / post_spacing - 1e-9).ceil() as usize).max(1);
        for j in 0..k {
            posts.push((a + d * (j as f64 / k as f64), yaw));
        }
        if baluster_spacing > 0.0 {
            let m = (((d.length() / k as f64) / baluster_spacing - 1e-9).ceil() as usize).max(1);
            for j in 0..k {
                for q in 1..m {
                    let t = (j as f64 + q as f64 / m as f64) / k as f64;
                    bals.push((a + d * t, yaw));
                }
            }
        }
    }
    if !closed {
        let d = w[n - 1] - w[n - 2];
        posts.push((w[n - 1], if d.truncate().length() > 1e-9 { d.y.atan2(d.x) } else { 0.0 }));
    }
    (posts, bals)
}

fn clean_path(path: &[DVec3], closed: bool) -> Result<Vec<DVec3>> {
    let mut w = path.to_vec();
    w.dedup_by(|a, b| a.distance(*b) < 1e-6);
    if closed && w.len() > 2 && w[0].distance(*w.last().unwrap()) < 1e-6 {
        w.pop();
    }
    if w.len() < 2 || (closed && w.len() < 3) {
        bail!("a path needs at least two points (three for a closed one)");
    }
    Ok(w)
}

impl Model {
    /// `shape` swept along `path` in a new group called `name`, the profile standing square to the path at its first point
    /// (`scale` times its size). An open path is capped at both ends.
    pub fn sweep_group(&mut self, name: &str, shape: &[[f64; 2]], scale: f64, path: &[DVec3], closed: bool) -> Result<Id> {
        let w = clean_path(path, closed)?;
        if shape.len() < 3 || !(scale > 0.0) {
            bail!("a profile needs three or more corners and a size above zero");
        }
        let (s, up) = basis((w[1] - w[0]).normalize());
        let (gid, _) = self.in_new_group(name, |m| {
            let pts: Vec<DVec3> = shape.iter().map(|p| w[0] + s * (p[0] * scale) + up * (p[1] * scale)).collect();
            let f = m.add_polygon(&pts)?;
            m.follow_me(f, &w, closed)?;
            Ok(())
        })?;
        Ok(gid)
    }

    /// A vertical post or baluster `size` across, from `z0` up to `z1`, turned `yaw` about its centre, in a group.
    fn rail_box(&mut self, name: &str, at: DVec3, yaw: f64, size: f64, z0: f64, z1: f64) -> Result<Id> {
        let (g, _) = self.in_new_group(name, |m| {
            let h = size / 2.0;
            let (c, s) = (yaw.cos(), yaw.sin());
            let at_z = |x: f64, y: f64, z: f64| DVec3::new(at.x + x * c - y * s, at.y + x * s + y * c, z);
            // built straight, not drawn and pulled: drawing looks every point and edge up over the whole model, which made a
            // railing of many parts cost the square of their number. All eight points are new, so is every edge.
            let group = m.active_group;
            let mut corner = |m: &mut Model, p: DVec3| {
                let id = m.new_id();
                m.vertices.insert(id, crate::model::Vertex { p, group });
                id
            };
            let base: Vec<Id> = [(-h, -h), (h, -h), (h, h), (-h, h)].iter().map(|(x, y)| corner(m, at_z(*x, *y, z0))).collect();
            let top: Vec<Id> = [(-h, -h), (h, -h), (h, h), (-h, h)].iter().map(|(x, y)| corner(m, at_z(*x, *y, z1))).collect();
            let mut edge = |m: &mut Model, a: Id, b: Id| {
                let id = m.new_id();
                m.edges.insert(id, crate::model::Edge { a, b, group, ..Default::default() });
            };
            for i in 0..4 {
                let j = (i + 1) % 4;
                edge(m, base[i], base[j]);
                edge(m, top[i], top[j]);
                edge(m, base[i], top[i]);
            }
            let mut face = |m: &mut Model, outer: Vec<Id>| {
                let id = m.new_id();
                m.faces.insert(id, crate::model::Face { outer, group, ..Default::default() });
            };
            face(m, top.clone());
            face(m, base.iter().rev().copied().collect());
            for i in 0..4 {
                let j = (i + 1) % 4;
                face(m, vec![base[i], base[j], top[j], top[i]]);
            }
            Ok(())
        })?;
        Ok(g)
    }

    /// A railing along `path`, in a group of its own with a group inside for every post, baluster and rail.
    pub fn railing_group(&mut self, path: &[DVec3], closed: bool, spec: &RailingSpec) -> Result<(Id, Value)> {
        self.railing_named("Railing", path, closed, spec, None)
    }

    /// `railing_group` called `name`; `base` says how low a post or baluster goes at a point of the path (the default: the
    /// path itself), for stairs, where the path runs along the nosings and the steps are lower.
    pub(crate) fn railing_named(&mut self, name: &str, path: &[DVec3], closed: bool, spec: &RailingSpec, base: Option<&dyn Fn(DVec3) -> f64>) -> Result<(Id, Value)> {
        let w = clean_path(path, closed)?;
        if !(spec.post_spacing >= 0.02) || !(spec.baluster_spacing == 0.0 || spec.baluster_spacing >= 0.005) {
            bail!("the post spacing must be at least 2 cm and the baluster spacing 0 (none) or at least 5 mm");
        }
        // how many there would be, before any is made (a long path at a tiny spacing)
        let run: f64 = w.windows(2).map(|p| p[0].distance(p[1])).sum::<f64>() + if closed { w[0].distance(w[w.len() - 1]) } else { 0.0 };
        let guess = run / spec.post_spacing + w.len() as f64 + if spec.baluster_spacing > 0.0 { run / spec.baluster_spacing } else { 0.0 };
        if guess > 2.0 * MAX_RAIL_PARTS as f64 {
            bail!("that railing would have about {guess:.0} parts (the most is {MAX_RAIL_PARTS}): widen the spacing or shorten the path");
        }
        let (posts, bals) = railing_layout(&w, closed, spec.post_spacing, spec.baluster_spacing);
        if posts.len() + bals.len() > MAX_RAIL_PARTS {
            bail!("that railing would have {} posts and {} balusters (the most is {MAX_RAIL_PARTS} parts): widen the spacing or shorten the path", posts.len(), bals.len());
        }
        // each part is a group of about forty points, edges and faces
        self.check_room((posts.len() + bals.len()).saturating_mul(60).saturating_add(w.len().saturating_mul(100)))?;
        let rail = if spec.rail_profile == "none" { None } else { Some(profile_shape(&spec.rail_profile).ok_or_else(|| anyhow!("no profile called {}", spec.rail_profile))?) };
        let (vmin, vmax) = rail.as_ref().map_or((0.0, 0.0), |s| s.iter().fold((f64::MAX, f64::MIN), |(a, b), p| (a.min(p[1]), b.max(p[1]))));
        // the underside of the top rail above the path, and how far the rail's middle is lifted so its top is at `height`
        let under = spec.height - (vmax - vmin);
        let lift = spec.height - vmax;
        if under <= 0.0 {
            bail!("the railing is lower than its top rail");
        }
        let (bot_scale, bot_shape) = (0.6, profile_shape("square_rail").unwrap_or_default());
        let (bmin, bmax) = bot_shape.iter().fold((f64::MAX, f64::MIN), |(a, b), p| (a.min(p[1]), b.max(p[1])));
        let bot_lift = 0.12 - bmin * bot_scale;
        let bot_top = bot_lift + bmax * bot_scale;
        let floor = |p: DVec3| base.map_or(p.z, |f| f(p));
        let (gid, _) = self.in_new_group(name, |m| {
            for (p, yaw) in &posts {
                crate::deadline::poll();
                m.check_deadline()?;
                let (z0, z1) = (floor(*p), p.z + under);
                if z1 - z0 > 1e-6 {
                    m.rail_box("Post", *p, *yaw, spec.post_size, z0, z1)?;
                }
            }
            for (p, yaw) in &bals {
                crate::deadline::poll();
                m.check_deadline()?;
                let z0 = if spec.bottom_rail { p.z + bot_top } else { floor(*p) };
                let z1 = p.z + under;
                if z1 - z0 > 1e-6 {
                    m.rail_box("Baluster", *p, *yaw, spec.baluster_size, z0, z1)?;
                }
            }
            if let Some(shape) = &rail {
                let up: Vec<DVec3> = w.iter().map(|p| *p + DVec3::Z * lift).collect();
                m.sweep_group("Top rail", shape, 1.0, &up, closed)?;
            }
            if spec.bottom_rail {
                let up: Vec<DVec3> = w.iter().map(|p| *p + DVec3::Z * bot_lift).collect();
                m.sweep_group("Bottom rail", &bot_shape, bot_scale, &up, closed)?;
            }
            Ok(())
        })?;
        Ok((gid, json!({"posts": posts.len(), "balusters": bals.len()})))
    }

    /// Stairs (see `stairs_n`), with a railing up one side or both when `railing` is left, right or both. With a railing the
    /// stairs group holds a "Steps" group and a railing group for each side.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn stairs_with_railing(&mut self, at: DVec3, direction: f64, width: f64, rise: f64, tread: f64, steps: usize, railing: &str, rail_height: f64, baluster_spacing: f64) -> Result<(Id, Value)> {
        if railing == "none" {
            let (g, n) = self.stairs_n(at, direction, width, rise, tread, steps)?;
            return Ok((g, json!({"risers": n, "riser_height": rise / n as f64})));
        }
        let (g, n) = self.in_new_group("Stairs", |m| {
            let (body, n) = m.stairs_n(at, direction, width, rise, tread, steps)?;
            if let Some(b) = m.groups.get_mut(&body) {
                b.name = "Steps".into();
            }
            if n >= 2 {
                let spec = RailingSpec { height: rail_height, post_spacing: 1.2, baluster_spacing, post_size: 0.06, baluster_size: 0.025, rail_profile: "round_handrail".into(), bottom_rail: false };
                let t = DMat4::from_translation(at) * DMat4::from_rotation_z(direction.to_radians());
                let r = rise / n as f64;
                let inset = spec.post_size / 2.0;
                // the tread under a point: step k covers x from (k-1) tread to k tread, at k risers
                let back = t.inverse();
                let floor = move |p: DVec3| {
                    let x = back.transform_point3(p).x;
                    let k = ((x / tread + 1e-6).floor() as i64 + 1).clamp(1, n as i64);
                    at.z + k as f64 * r
                };
                for (side, y, label) in [("left", width - inset, "Left railing"), ("right", inset, "Right railing")] {
                    if railing == side || railing == "both" {
                        let a = t.transform_point3(DVec3::new(0.0, y, r));
                        let b = t.transform_point3(DVec3::new((n - 1) as f64 * tread, y, n as f64 * r));
                        m.railing_named(label, &[a, b], false, &spec, Some(&floor))?;
                    }
                }
            }
            Ok(n)
        })?;
        Ok((g, json!({"risers": n, "riser_height": rise / n as f64})))
    }
}
