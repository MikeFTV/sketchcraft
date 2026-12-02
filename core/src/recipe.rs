//! Walls, stairs, roofs and columns that remember their settings (#263, from Blender 3D Architect's first look at
//! 0.3.8: "we don't have any option to change the settings for the walls, for the stairs, roof").
//!
//! A Wall, Stairs, Roof or Column tool places ordinary geometry in its own group, as before, and the group now keeps
//! the recipe that made it: the settings, where it has been moved or turned to since (`frame`), and a fingerprint of
//! its geometry (`print`). `rebuild` changes a setting and remakes the geometry in place, in the same group, with
//! doors and windows cut into it again. When the geometry has been edited by hand since (the fingerprint no longer
//! matches), a rebuild would throw those edits away, so it is refused unless the caller says `force`.
//!
//! A recipe lives only on a group the tool made. Room-mode walls are not given one: rooms rebuild their own walls.

use crate::model::{Id, Model};
use anyhow::{anyhow, bail, Result};
use glam::{DMat3, DMat4, DVec3};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

/// The most corners a remembered wall path or roof outline may have (a file could name any number).
const MAX_POINTS: usize = 2000; // the Wall tool takes no more from an agent (policy MAX_POINTS_UNTRUSTED)

/// What a tool made, and with which settings. Coordinates are where it was first made; `Recipe::frame` carries it to
/// where it is now.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Part {
    Wall {
        points: Vec<[f64; 3]>,
        thickness: f64,
        height: f64,
        #[serde(default)]
        closed: bool,
    },
    Stairs {
        at: [f64; 3],
        direction: f64,
        width: f64,
        rise: f64,
        tread: f64,
        /// how many steps; 0 works it out from the rise (risers no taller than 19 cm)
        #[serde(default)]
        steps: u32,
        /// none, left, right or both: a railing along the nosings (see `assemblies`)
        #[serde(default = "no_railing")]
        railing: String,
        #[serde(default = "rail_height")]
        rail_height: f64,
        #[serde(default = "baluster_spacing")]
        baluster_spacing: f64,
    },
    /// A profile swept along a path (#30): trim, gutters, handrails.
    Sweep {
        path: Vec<[f64; 3]>,
        #[serde(default)]
        closed: bool,
        /// a preset name (see `assemblies::PROFILES`); ignored when `shape` is set
        profile: String,
        /// a drawn profile: corners as [across, up] in metres, across being to the left of travel
        #[serde(default)]
        shape: Vec<[f64; 2]>,
        #[serde(default = "one")]
        scale: f64,
    },
    /// Posts, balusters and a top rail along a path (#30); every part is a group of its own.
    Railing {
        path: Vec<[f64; 3]>,
        #[serde(default)]
        closed: bool,
        height: f64,
        post_spacing: f64,
        /// 0: no balusters
        baluster_spacing: f64,
        post_size: f64,
        baluster_size: f64,
        /// a preset name, or "none" for no top rail
        rail_profile: String,
        #[serde(default)]
        bottom_rail: bool,
    },
    Roof {
        outline: Vec<[f64; 3]>,
        /// gable, hip or shed
        style: String,
        pitch: f64,
        overhang: f64,
        thickness: f64,
    },
    Column {
        at: [f64; 3],
        size: f64,
        height: f64,
        #[serde(default)]
        round: bool,
    },
    /// A surface through profiles (see `loft`)
    Loft(crate::loft::LoftSpec),
}

fn no_railing() -> String {
    "none".into()
}
fn rail_height() -> f64 {
    0.9
}
fn baluster_spacing() -> f64 {
    0.12
}
fn one() -> f64 {
    1.0
}

/// The settings a person may change, per kind (the rest say where it stands).
fn editable(kind: &str) -> &'static [&'static str] {
    match kind {
        "wall" => &["thickness", "height"],
        "stairs" => &["width", "rise", "tread", "steps", "railing", "rail_height", "baluster_spacing"],
        "sweep" => &["profile", "scale", "closed"],
        "railing" => &["height", "post_spacing", "baluster_spacing", "post_size", "baluster_size", "rail_profile", "bottom_rail", "closed"],
        "roof" => &["style", "pitch", "overhang", "thickness"],
        "column" => &["size", "height", "round"],
        "loft" => &["profiles", "rails", "segments", "smooth", "caps", "closed", "sources", "rail_sources"],
        _ => &[],
    }
}

impl Part {
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            Part::Wall { .. } => "wall",
            Part::Stairs { .. } => "stairs",
            Part::Sweep { .. } => "sweep",
            Part::Railing { .. } => "railing",
            Part::Roof { .. } => "roof",
            Part::Column { .. } => "column",
            Part::Loft(_) => "loft",
        }
    }

    /// Made of several groups (parts that each stay a group of their own).
    pub(crate) fn assembly(&self) -> bool {
        matches!(self, Part::Stairs { .. } | Part::Sweep { .. } | Part::Railing { .. })
    }

    /// Every number finite and in range, and no more corners than `MAX_POINTS` (a recipe can come from a file).
    fn check(&self) -> Result<()> {
        let ok = |x: f64| crate::model::sane(x);
        let ok3 = |p: &[f64; 3]| p.iter().all(|&x| ok(x));
        let fine = match self {
            Part::Wall { points, thickness, height, .. } => points.len() <= MAX_POINTS && points.iter().all(ok3) && ok(*thickness) && ok(*height),
            Part::Stairs { at, direction, width, rise, tread, steps, railing, rail_height, baluster_spacing } => {
                ok3(at) && [*direction, *width, *rise, *tread, *rail_height, *baluster_spacing].iter().all(|&x| ok(x)) && *steps <= 500 && ["none", "left", "right", "both"].contains(&railing.as_str()) && *rail_height > 0.0 && *baluster_spacing >= 0.0
            }
            Part::Sweep { path, profile, shape, scale, .. } => {
                (2..=MAX_POINTS).contains(&path.len())
                    && path.iter().all(ok3)
                    && shape.len() <= 400
                    && shape.iter().all(|p| ok(p[0]) && ok(p[1]))
                    && (shape.len() >= 3 || (shape.is_empty() && crate::assemblies::profile_shape(profile).is_some()))
                    && ok(*scale)
                    && *scale > 0.0
            }
            Part::Railing { path, height, post_spacing, baluster_spacing, post_size, baluster_size, rail_profile, .. } => {
                (2..=MAX_POINTS).contains(&path.len())
                    && path.iter().all(ok3)
                    && [*height, *post_spacing, *baluster_spacing, *post_size, *baluster_size].iter().all(|&x| ok(x))
                    && *height > 0.0
                    && *post_spacing > 0.0
                    && *baluster_spacing >= 0.0
                    && *post_size > 0.0
                    && *baluster_size > 0.0
                    && (rail_profile == "none" || crate::assemblies::profile_shape(rail_profile).is_some())
            }
            Part::Roof { outline, style, pitch, overhang, thickness } => {
                outline.len() <= MAX_POINTS && outline.iter().all(ok3) && ["gable", "hip", "shed"].contains(&style.as_str()) && [*pitch, *overhang, *thickness].iter().all(|&x| ok(x))
            }
            Part::Column { at, size, height, .. } => ok3(at) && ok(*size) && ok(*height),
            Part::Loft(spec) => spec.check().is_ok(),
        };
        if !fine {
            bail!("those {} settings are out of range", self.kind());
        }
        Ok(())
    }

    /// The settings a person may change, as JSON.
    fn settings(&self) -> Value {
        let all = serde_json::to_value(self).unwrap_or_default();
        let keep: Map<String, Value> = editable(self.kind()).iter().filter_map(|k| all.get(*k).map(|v| (k.to_string(), v.clone()))).collect();
        Value::Object(keep)
    }
}

/// A part's recipe: the settings, the move or turn since it was made, and a fingerprint of its geometry.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Recipe {
    pub part: Part,
    /// column-major; identity when it hasn't been moved
    pub frame: [f64; 16],
    /// `Model::part_print` when it was last made
    pub print: u64,
}

/// A recipe in a file that can't be read (damaged, or written by a newer version) is dropped, never fatal: the
/// geometry is all that matters, and it is kept.
pub(crate) fn lenient<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Recipe>, D::Error> {
    let v = Option::<Value>::deserialize(d)?;
    Ok(v.and_then(|v| serde_json::from_value::<Recipe>(v).ok()).filter(|r| r.part.check().is_ok() && frame_ok(&r.frame)))
}

/// A frame from a file: a move or turn about a vertical axis, within range (a scaled or huge one would rebuild the
/// part out of shape or out of the model's range).
fn frame_ok(f: &[f64; 16]) -> bool {
    f.iter().all(|&x| crate::model::sane(x)) && rigid(DMat4::from_cols_array(f)) && f[15] == 1.0 && f[3] == 0.0 && f[7] == 0.0 && f[11] == 0.0
}

/// A part's paint and edge styles, kept across a rebuild (see `Model::part_looks`).
struct Looks {
    frame: DMat4,
    faces: Vec<(DVec3, f64, Option<String>)>,
    edges: std::collections::HashMap<([i64; 3], [i64; 3]), (bool, bool, Option<Box<crate::drafting::EdgeDraft>>, bool)>,
}

/// A move or turn about a vertical axis, no scaling and no mirror: a remembered part can follow it.
fn rigid(t: DMat4) -> bool {
    let m = DMat3::from_mat4(t);
    let d = m.transpose() * m - DMat3::IDENTITY;
    d.to_cols_array().iter().all(|x| x.abs() < 1e-6) && m.determinant() > 0.0 && (m * DVec3::Z - DVec3::Z).length() < 1e-6
}

impl Model {
    /// Make `part` in a new group and give the group its recipe. Returns the group and anything the tool reports.
    pub fn build_part(&mut self, part: Part) -> Result<(Id, Value)> {
        if part.assembly() {
            // these are made of many parts: their numbers are checked before any of it is built
            part.check()?;
        }
        let (g, extra) = self.make_part(&part)?;
        if part.check().is_err() {
            // built (the tool checks its own input) but too big to remember, e.g. a wall path of 10,000 corners
            return Ok((g, extra));
        }
        if let Some(grp) = self.groups.get_mut(&g) {
            grp.recipe = Some(Recipe { part, frame: DMat4::IDENTITY.to_cols_array(), print: 0 });
        }
        let print = self.part_print(g, DMat4::IDENTITY);
        if let Some(r) = self.groups.get_mut(&g).and_then(|x| x.recipe.as_mut()) {
            r.print = print;
        }
        Ok((g, extra))
    }

    fn make_part(&mut self, part: &Part) -> Result<(Id, Value)> {
        let v = |p: &[f64; 3]| DVec3::from(*p);
        Ok(match part {
            Part::Wall { points, thickness, height, closed } => (self.wall(&points.iter().map(v).collect::<Vec<_>>(), *thickness, *height, *closed)?, json!({})),
            Part::Stairs { at, direction, width, rise, tread, steps, railing, rail_height, baluster_spacing } => self.stairs_with_railing(v(at), *direction, *width, *rise, *tread, *steps as usize, railing, *rail_height, *baluster_spacing)?,
            Part::Sweep { path, closed, profile, shape, scale } => {
                let shape = if shape.is_empty() { crate::assemblies::profile_shape(profile).ok_or_else(|| anyhow!("no profile called {profile}"))? } else { shape.clone() };
                (self.sweep_group(&crate::assemblies::title(profile), &shape, *scale, &path.iter().map(v).collect::<Vec<_>>(), *closed)?, json!({}))
            }
            Part::Railing { path, closed, height, post_spacing, baluster_spacing, post_size, baluster_size, rail_profile, bottom_rail } => {
                let spec = crate::assemblies::RailingSpec { height: *height, post_spacing: *post_spacing, baluster_spacing: *baluster_spacing, post_size: *post_size, baluster_size: *baluster_size, rail_profile: rail_profile.clone(), bottom_rail: *bottom_rail };
                self.railing_group(&path.iter().map(v).collect::<Vec<_>>(), *closed, &spec)?
            }
            Part::Roof { outline, style, pitch, overhang, thickness } => (self.roof_over(&outline.iter().map(v).collect::<Vec<_>>(), style, *pitch, *overhang, *thickness)?, json!({})),
            Part::Column { at, size, height, round } => (self.column(v(at), *size, *height, *round)?, json!({})),
            Part::Loft(spec) => self.loft_make(spec)?,
        })
    }

    /// What a part looks like beyond its shape: each painted face's material by its plane, and each styled edge's
    /// style by its ends, in the part's own frame (so a rebuild can put them back where they still fit).
    fn part_looks(&self, g: Id, frame: DMat4) -> Looks {
        let set = self.part_groups(g);
        let back = frame.inverse();
        let key = |p: DVec3| {
            let q = back.transform_point3(p);
            [(q.x * 1e4).round() as i64, (q.y * 1e4).round() as i64, (q.z * 1e4).round() as i64]
        };
        let faces = self
            .faces
            .iter()
            .filter(|(_, f)| f.group.is_some_and(|x| set.contains(&x)) && f.material.is_some())
            .map(|(&k, f)| {
                let n = back.transform_vector3(self.normal(k));
                let p = back.transform_point3(self.p(f.outer[0]));
                (n, n.dot(p), f.material.clone())
            })
            .collect();
        let edges = self
            .edges
            .values()
            .filter(|e| e.group.is_some_and(|x| set.contains(&x)) && (e.soft || e.hidden || e.draft.is_some() || e.seam))
            .map(|e| {
                let (a, b) = (key(self.p(e.a)), key(self.p(e.b)));
                ((a.min(b), a.max(b)), (e.soft, e.hidden, e.draft.clone(), e.seam))
            })
            .collect();
        Looks { frame, faces, edges }
    }

    /// Put `looks` back on the rebuilt part: a face takes the paint of the old face on its plane, facing its way; an
    /// edge with the same two ends takes its old style. Faces and edges the new shape doesn't have are simply gone.
    fn put_back_looks(&mut self, g: Id, looks: &Looks) {
        if looks.faces.is_empty() && looks.edges.is_empty() {
            return;
        }
        let back = looks.frame.inverse();
        let set = self.part_groups(g);
        let ids: Vec<Id> = self.faces.iter().filter(|(_, f)| f.group.is_some_and(|x| set.contains(&x))).map(|(&k, _)| k).collect();
        for k in ids {
            let n = back.transform_vector3(self.normal(k));
            let w = n.dot(back.transform_point3(self.p(self.faces[&k].outer[0])));
            let paint = looks.faces.iter().filter(|(m, d, _)| m.dot(n) > 0.999 && (d - w).abs() < 1e-4).map(|(_, _, mat)| mat.clone()).next();
            if let (Some(mat), Some(f)) = (paint, self.faces.get_mut(&k)) {
                f.material = mat;
            }
        }
        let key = |p: DVec3| {
            let q = back.transform_point3(p);
            [(q.x * 1e4).round() as i64, (q.y * 1e4).round() as i64, (q.z * 1e4).round() as i64]
        };
        let at: Vec<(Id, ([i64; 3], [i64; 3]))> = self
            .edges
            .iter()
            .filter(|(_, e)| e.group.is_some_and(|x| set.contains(&x)))
            .map(|(&k, e)| {
                let (a, b) = (key(self.p(e.a)), key(self.p(e.b)));
                (k, (a.min(b), a.max(b)))
            })
            .collect();
        for (k, ends) in at {
            if let (Some((soft, hidden, draft, seam)), Some(e)) = (looks.edges.get(&ends), self.edges.get_mut(&k)) {
                e.soft = *soft;
                e.hidden = *hidden;
                e.draft = draft.clone();
                e.seam = *seam;
            }
        }
    }

    /// An opening's place on the rebuilt part `g`: where it was, if its back is still on a face, or else slid along the
    /// face's normal `n` onto the nearest face of `g` facing the same way (within 0.6 m, a wall's thickness).
    fn follow_face(&self, g: Id, back: &[DVec3], t: DMat4, n: DVec3) -> Option<(DMat4, Id)> {
        let world: Vec<DVec3> = back.iter().map(|p| t.transform_point3(*p)).collect();
        if let Some(host) = self.wall_face_for(&world, &[g]) {
            return Some((t, host));
        }
        let here = n.dot(*world.first()?);
        let mut shifts: Vec<f64> = self
            .faces
            .iter()
            .filter(|(&k, f)| f.group == Some(g) && !f.outer.is_empty() && self.normal(k).dot(n) > 0.999)
            .map(|(_, f)| n.dot(self.p(f.outer[0])) - here)
            .filter(|d| d.abs() <= 0.6)
            .collect();
        shifts.sort_by(|a, b| a.abs().total_cmp(&b.abs()));
        shifts.into_iter().find_map(|d| {
            let moved = DMat4::from_translation(n * d) * t;
            let world: Vec<DVec3> = back.iter().map(|p| moved.transform_point3(*p)).collect();
            self.wall_face_for(&world, &[g]).map(|host| (moved, host))
        })
    }

    /// The groups a part is made of: itself, and for the assemblies (stairs, sweeps, railings) the groups nested in it.
    pub(crate) fn part_groups(&self, g: Id) -> std::collections::BTreeSet<Id> {
        match self.groups.get(&g).and_then(|x| x.recipe.as_ref()) {
            Some(r) if r.part.assembly() => self.subtree(g),
            _ => std::collections::BTreeSet::from([g]),
        }
    }

    /// A fingerprint of the group's own geometry, seen from where it was made (so moving it whole keeps the print).
    pub(crate) fn part_print(&self, g: Id, frame: DMat4) -> u64 {
        let back = frame.inverse();
        let set = self.part_groups(g);
        let mut pts: Vec<[i64; 3]> = self
            .vertices
            .values()
            .filter(|x| x.group.is_some_and(|k| set.contains(&k)))
            .map(|x| {
                let p = back.transform_point3(x.p);
                [(p.x * 1e4).round() as i64, (p.y * 1e4).round() as i64, (p.z * 1e4).round() as i64]
            })
            .collect();
        pts.sort_unstable();
        let faces = self.faces.values().filter(|f| f.group.is_some_and(|k| set.contains(&k))).count() as u64;
        // FNV-1a: the same on every machine and every version
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        for x in pts.iter().flatten().map(|&x| x as u64).chain([faces]) {
            for b in x.to_le_bytes() {
                h = (h ^ b as u64).wrapping_mul(0x0100_0000_01b3);
            }
        }
        h
    }

    /// A moved group's recipe follows the move; one that was scaled, mirrored or tipped over is forgotten (its
    /// settings no longer describe it).
    pub(crate) fn follow_recipes(&mut self, groups: &std::collections::BTreeSet<Id>, t: DMat4) {
        let keep = rigid(t);
        for g in groups {
            let Some(grp) = self.groups.get_mut(g) else { continue };
            let Some(r) = grp.recipe.as_mut() else { continue };
            if keep {
                r.frame = (t * DMat4::from_cols_array(&r.frame)).to_cols_array();
            } else {
                grp.recipe = None;
            }
        }
    }

    /// The settings a sweep or railing takes beyond its own list: a new `path` (points in the world) or `edges` to take it
    /// from, and `profile_edges` (a loop of edges) to draw the profile from. They are put into `v` (the part's settings,
    /// in the part's own frame); the rest of `set` comes back for the usual check.
    fn assembly_inputs(&self, kind: &str, v: &mut Value, set: &Map<String, Value>, frame: DMat4) -> Result<Map<String, Value>> {
        let mut rest = set.clone();
        let (path, edges, loop_edges) = (rest.remove("path"), rest.remove("edges"), rest.remove("profile_edges"));
        if path.is_none() && edges.is_none() && loop_edges.is_none() {
            if kind == "sweep" && set.contains_key("profile") && !set.contains_key("shape") {
                v["shape"] = json!([]);
            }
            return Ok(rest);
        }
        if kind != "sweep" && kind != "railing" {
            bail!("a {kind} has no path");
        }
        let back = frame.inverse();
        let ids = |x: &Value| -> Result<Vec<Id>> { serde_json::from_value(x.clone()).map_err(|_| anyhow!("edges is a list of edge ids")) };
        if let Some(e) = edges {
            let (pts, closed) = self.edge_path(&ids(&e)?)?;
            v["path"] = json!(pts.iter().map(|p| back.transform_point3(*p).to_array()).collect::<Vec<_>>());
            v["closed"] = json!(closed);
        } else if let Some(p) = path {
            let pts: Vec<[f64; 3]> = serde_json::from_value(p).map_err(|_| anyhow!("path is a list of [x, y, z] points"))?;
            if pts.len() > MAX_POINTS {
                bail!("that path has more than {MAX_POINTS} corners");
            }
            let pts: Vec<DVec3> = pts.iter().map(|p| DVec3::from(*p)).collect();
            if pts.iter().any(|p| !crate::model::sane3(*p)) {
                bail!("those path points are out of range");
            }
            v["path"] = json!(pts.iter().map(|p| back.transform_point3(*p).to_array()).collect::<Vec<_>>());
            if let Some(c) = rest.remove("closed") {
                v["closed"] = c;
            } else if pts.len() > 2 && pts[0].distance(pts[pts.len() - 1]) < 1e-9 {
                v["closed"] = json!(true);
            }
        }
        if let Some(l) = loop_edges {
            if kind != "sweep" {
                bail!("only a sweep has a profile to draw");
            }
            let (ring, _) = self.edge_path(&ids(&l)?)?;
            let world: Vec<DVec3> = serde_json::from_value::<Vec<[f64; 3]>>(v["path"].clone()).unwrap_or_default().iter().map(|p| frame.transform_point3(DVec3::from(*p))).collect();
            v["shape"] = json!(crate::assemblies::profile_from_loop(&ring, &world)?);
            v["profile"] = json!("custom");
        } else if kind == "sweep" && set.contains_key("profile") && !set.contains_key("shape") {
            v["shape"] = json!([]);
        }
        Ok(rest)
    }

    /// What a group was made as and its settings: `{kind, settings, edited}`, or `{kind: null}` for any other group.
    pub fn part_info(&self, g: Id) -> Result<Value> {
        let grp = self.groups.get(&g).ok_or_else(|| anyhow!("no group {g}"))?;
        let Some(r) = &grp.recipe else { return Ok(json!({"group": g, "kind": null})) };
        let edited = self.part_print(g, DMat4::from_cols_array(&r.frame)) != r.print;
        let mut out = json!({"group": g, "kind": r.part.kind(), "settings": r.part.settings(), "edited": edited});
        if r.part.assembly() {
            let named = |n: &str| self.subtree(g).iter().filter(|k| self.groups.get(k).is_some_and(|x| x.name == n)).count();
            if matches!(r.part, Part::Railing { .. }) {
                out["posts"] = json!(named("Post"));
                out["balusters"] = json!(named("Baluster"));
            }
        }
        Ok(out)
    }

    /// Change settings of a remembered part and remake it in place: same group (name, tag, place in the Outliner),
    /// doors and windows cut into it again. Refused when it has been edited by hand since, unless `force`.
    pub fn rebuild_part(&mut self, g: Id, set: &Map<String, Value>, force: bool) -> Result<Value> {
        self.check_unlocked(&[g])?;
        let grp = self.groups.get(&g).ok_or_else(|| anyhow!("no group {g}"))?;
        let r = grp.recipe.clone().ok_or_else(|| anyhow!("{} wasn't made by the Wall, Stairs, Roof or Column tool, so it has no settings to change", grp.name))?;
        let frame = DMat4::from_cols_array(&r.frame);
        if !force && self.part_print(g, frame) != r.print {
            bail!("{} has been edited by hand since it was made: rebuilding it would undo those edits (pass force to rebuild anyway)", grp.name);
        }
        let kind = r.part.kind();
        let mut v = serde_json::to_value(&r.part)?;
        let set = self.assembly_inputs(kind, &mut v, set, frame)?;
        for (k, x) in &set {
            if !editable(kind).contains(&k.as_str()) {
                bail!("a {kind} has no setting {k} (it has {})", editable(kind).join(", "));
            }
            v[k.as_str()] = x.clone();
        }
        let part: Part = serde_json::from_value(v).map_err(|e| anyhow!("bad {kind} setting: {e}"))?;
        part.check()?;

        // the doors and windows cut into it, to cut again
        // (with the outward normal of the face each sits on, to follow that face if the wall gets thicker or thinner)
        let mut openings: Vec<(Id, std::sync::Arc<Model>, DMat4, DVec3)> = Vec::new();
        for (&id, inst) in &self.instances {
            let Some(def) = self.definitions.get(&inst.def).filter(|d| d.cuts) else { continue };
            let Some(back) = crate::openings::back_outline(&def.model) else { continue };
            let world: Vec<DVec3> = back.iter().map(|p| inst.transform.transform_point3(*p)).collect();
            if let Some(face) = self.wall_face_for(&world, &[g]) {
                openings.push((id, def.model.clone(), inst.transform, self.normal(face)));
            }
        }

        // the paint on its faces and the styles on its edges, to put back on the matching ones (R0311-R-E07)
        let looks = self.part_looks(g, frame);
        let old = self.part_groups(g);
        self.check_deadline()?;
        // the new geometry first (if the settings can't be built, nothing has changed), then swap it in
        let prev = self.active_group;
        self.active_group = self.groups[&g].parent;
        let made = self.make_part(&part);
        self.active_group = prev;
        let (fresh, extra) = made?;
        self.check_deadline()?;
        let gone = |k: &Option<Id>| k.is_some_and(|x| old.contains(&x));
        self.faces.retain(|_, f| !gone(&f.group));
        self.edges.retain(|_, e| !gone(&e.group));
        self.vertices.retain(|_, x| !gone(&x.group));
        // what the part is made of now: the new group's own geometry goes into `g`, the groups nested in it move under `g`
        let fresh_set = self.subtree(fresh);
        let renew = |k: &mut Option<Id>| {
            if *k == Some(fresh) {
                *k = Some(g);
            }
        };
        for f in self.faces.values_mut().filter(|f| f.group.is_some_and(|x| fresh_set.contains(&x))) {
            renew(&mut f.group);
        }
        for e in self.edges.values_mut().filter(|e| e.group.is_some_and(|x| fresh_set.contains(&x))) {
            renew(&mut e.group);
        }
        for x in self.vertices.values_mut().filter(|x| x.group.is_some_and(|k| fresh_set.contains(&k))) {
            renew(&mut x.group);
            x.p = frame.transform_point3(x.p);
        }
        for k in &old {
            if *k != g {
                self.groups.remove(k);
            }
        }
        for k in fresh_set.iter().filter(|k| **k != fresh) {
            if let Some(grp) = self.groups.get_mut(k) {
                if grp.parent == Some(fresh) {
                    grp.parent = Some(g);
                }
            }
        }
        self.groups.remove(&fresh);
        self.put_back_looks(g, &looks);

        let (mut kept, mut lost, mut crowded) = (0, 0, 0);
        // where the openings cut so far sit: one that would overlap or touch them is left out, not cut across them
        let mut placed: Vec<Vec<DVec3>> = Vec::new();
        for (id, def, t, n) in openings {
            self.check_deadline()?;
            let back = crate::openings::back_outline(&def).unwrap_or_default();
            // where the face it sat on is now: a thicker or thinner wall moves its sides out or in (R0311-R-E07)
            let Some((t, host)) = self.follow_face(g, &back, t, n) else {
                lost += 1;
                continue;
            };
            let outline: Vec<DVec3> = back.iter().map(|p| t.transform_point3(*p)).collect();
            if placed.iter().any(|o| crate::doorwin::outlines_clash(&outline, o)) {
                crowded += 1;
                continue;
            }
            if crate::openings::cut(self, &def, t, host).is_ok() {
                if let Some(i) = self.instances.get_mut(&id) {
                    i.transform = t;
                }
                placed.push(outline);
                kept += 1;
            } else {
                lost += 1;
            }
        }
        if let Some(grp) = self.groups.get_mut(&g) {
            grp.recipe = Some(Recipe { part, frame: r.frame, print: 0 });
        }
        let print = self.part_print(g, frame);
        if let Some(rec) = self.groups.get_mut(&g).and_then(|x| x.recipe.as_mut()) {
            rec.print = print;
        }
        let mut out = self.part_info(g)?;
        out["openings"] = json!(kept);
        if lost > 0 {
            out["openings_off_the_wall"] = json!(lost);
        }
        if crowded > 0 {
            out["openings_overlapping"] = json!(crowded);
            out["note"] = json!(format!("{crowded} door or window overlapped or touched another in the wall, so it was left out (not cut); move it and rebuild again"));
        }
        if let (Value::Object(o), Value::Object(x)) = (&mut out, extra) {
            o.extend(x);
        }
        Ok(out)
    }
}
