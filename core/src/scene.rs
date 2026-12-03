//! What a viewer needs to draw a model: triangles (with the face or component
//! each belongs to, for picking), edges (with ids, for picking lines), face
//! outlines, the outliner tree, tags, guides and saved views. Shared by the
//! desktop app and the browser bridge.

use crate::geom;
use crate::model::Model;
use serde_json::{json, Value};

/// The most triangles a scene is built for (#296). A model that expands past it is open, but is not drawn: building
/// and sending a scene costs about 100 bytes of JSON and a few microseconds per triangle, so a model of 8 million
/// expanded edges and faces (a local build with the size limit raised) asked for gigabytes and left the window
/// not responding. Everything the default size limit (`nesting::MAX_EXPANDED`) allows is under this.
pub const MAX_SCENE_TRIANGLES: usize = 2_000_000;

const DEFAULT_COLOR: [f32; 3] = [0.95, 0.94, 0.91];
const BACK_COLOR: [f32; 3] = [0.65, 0.68, 0.82];

/// One big flat list of numbers in the scene. `F32`'s second number is the rounding step (0: none): the JSON form
/// rounds to it so big imports stay a few MB of text, and the binary form rounds the same way before storing the
/// float, so the viewport gets the very same numbers by either road.
pub enum Arr {
    F32(Vec<f32>, f64),
    F64(Vec<f64>),
    U32(Vec<u32>),
    I32(Vec<i32>),
    U16(Vec<u16>),
    U8(Vec<u8>),
}

/// One face of the scene's `faces` list (what the viewport picks and measures).
pub struct FaceRow {
    id: u32,
    normal: [f64; 3],
    outer: Vec<[f64; 3]>,
    group: Option<u32>,
    area: f64,
    material: Option<String>,
    hidden: bool,
}

/// One edge of the scene's `edgeList`.
pub struct EdgeRow {
    id: u32,
    a: [f64; 3],
    b: [f64; 3],
    va: u32,
    vb: u32,
    group: Option<u32>,
    curve: Option<u32>,
    soft: bool,
    seam: bool,
    /// the edge's own line weight and style (null for nearly every edge)
    draft: Value,
}

/// The big arrays of a scene, by the name they have in the scene object (`positions`, `triFace`, ...), and the faces and
/// edges of the model, kept apart from the small rest so the binary road never builds them as JSON (#332).
#[derive(Default)]
pub struct Bulk {
    pub arrays: Vec<(&'static str, Arr)>,
    pub faces: Vec<FaceRow>,
    pub edges: Vec<EdgeRow>,
}

fn rounded(x: f32, step: f64) -> f64 {
    let v = (x as f64 / step).round() * step;
    (v * 1e6).round() / 1e6
}

impl Bulk {
    /// Put every array into `out` as a JSON list (what `build` always did).
    pub fn into_json(self, out: &mut Value) {
        out["faces"] = Value::Array(
            self.faces
                .into_iter()
                .map(|f| json!({"id": f.id, "normal": f.normal, "outer": f.outer, "group": f.group, "area": f.area, "material": f.material, "hidden": f.hidden}))
                .collect(),
        );
        out["edgeList"] = Value::Array(
            self.edges
                .into_iter()
                .map(|e| json!({"seam": e.seam, "draft": e.draft, "id": e.id, "a": e.a, "b": e.b, "va": e.va, "vb": e.vb, "soft": e.soft, "group": e.group, "curve": e.curve}))
                .collect(),
        );
        for (name, a) in self.arrays {
            out[name] = match a {
                Arr::F32(v, step) if step > 0.0 => json!(v.iter().map(|x| rounded(*x, step)).collect::<Vec<f64>>()),
                Arr::F32(v, _) => json!(v),
                Arr::F64(v) => json!(v),
                Arr::U32(v) => json!(v),
                Arr::I32(v) => json!(v),
                Arr::U16(v) => json!(v),
                Arr::U8(v) => json!(v),
            };
        }
    }

    /// The scene as bytes for the viewport: `SCN1`, the length of the header (u32, little-endian), the header (JSON:
    /// `{"scene": everything but the big arrays, "arrays": [{"name", "type", "offset", "length"}]}`), then the arrays
    /// as little-endian numbers, each starting on a multiple of 8 bytes. An offset counts from the first such
    /// multiple of 8 after the header; `length` counts numbers, not bytes. Types: f32, f64, u32, i32, u16, u8.
    ///
    /// The faces and edges of the model (`faces`, `edgeList`) come as columns, one array each, named `faces:id`,
    /// `faces:normal` (3 numbers a face), `faces:start` (where each face's corners begin in `faces:outer`, one more than
    /// there are faces), `faces:outer` (3 numbers a corner), `faces:group` (-1: none), `faces:area`, `faces:material`
    /// (an index into the header's `materials`, -1: none) and `faces:hidden`; `edges:id`, `edges:ab` (6 numbers an
    /// edge), `edges:v` (2), `edges:group` and `edges:curve` (-1: none) and `edges:flags` (1: soft, 2: seam). The
    /// header's `drafts` lists `[edge index, draft]` for the few edges that have their own pen. The page makes the
    /// same lists of objects from them as the JSON holds.
    pub fn encode(mut self, scene: Value) -> Vec<u8> {
        let (faces, edges) = (std::mem::take(&mut self.faces), std::mem::take(&mut self.edges));
        let mut materials: Vec<String> = Vec::new();
        let mut material_at: std::collections::HashMap<String, i32> = Default::default();
        let mut drafts = Vec::new();
        let none = |g: Option<u32>| g.map_or(-1, |g| g as i32);
        let n = faces.len();
        let (mut id, mut normal, mut start, mut outer) = (Vec::with_capacity(n), Vec::with_capacity(n * 3), Vec::with_capacity(n + 1), Vec::<f64>::new());
        let (mut group, mut area, mut material, mut hidden) = (Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n));
        start.push(0u32);
        for f in &faces {
            id.push(f.id);
            normal.extend(f.normal);
            for p in &f.outer {
                outer.extend(p);
            }
            start.push((outer.len() / 3) as u32);
            group.push(none(f.group));
            area.push(f.area);
            material.push(match &f.material {
                None => -1,
                Some(m) => *material_at.entry(m.clone()).or_insert_with(|| {
                    materials.push(m.clone());
                    materials.len() as i32 - 1
                }),
            });
            hidden.push(f.hidden as u8);
        }
        let mut arrays = self.arrays;
        arrays.extend([
            ("faces:id", Arr::U32(id)),
            ("faces:normal", Arr::F64(normal)),
            ("faces:start", Arr::U32(start)),
            ("faces:outer", Arr::F64(outer)),
            ("faces:group", Arr::I32(group)),
            ("faces:area", Arr::F64(area)),
            ("faces:material", Arr::I32(material)),
            ("faces:hidden", Arr::U8(hidden)),
        ]);
        let n = edges.len();
        let (mut id, mut ab, mut v, mut group, mut curve, mut flags) = (Vec::with_capacity(n), Vec::with_capacity(n * 6), Vec::with_capacity(n * 2), Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n));
        for (i, e) in edges.iter().enumerate() {
            id.push(e.id);
            ab.extend(e.a);
            ab.extend(e.b);
            v.extend([e.va, e.vb]);
            group.push(none(e.group));
            curve.push(none(e.curve));
            flags.push(e.soft as u8 | (e.seam as u8) << 1);
            if !e.draft.is_null() {
                drafts.push(json!([i, e.draft]));
            }
        }
        arrays.extend([
            ("edges:id", Arr::U32(id)),
            ("edges:ab", Arr::F64(ab)),
            ("edges:v", Arr::U32(v)),
            ("edges:group", Arr::I32(group)),
            ("edges:curve", Arr::I32(curve)),
            ("edges:flags", Arr::U8(flags)),
        ]);
        let mut data: Vec<u8> = Vec::new();
        let mut table = Vec::new();
        for (name, a) in arrays {
            while data.len() % 8 != 0 {
                data.push(0);
            }
            let offset = data.len();
            let (kind, length) = match a {
                Arr::F32(v, step) => {
                    data.reserve(v.len() * 4);
                    for x in &v {
                        let x = if step > 0.0 { rounded(*x, step) as f32 } else { *x };
                        data.extend_from_slice(&x.to_le_bytes());
                    }
                    ("f32", v.len())
                }
                Arr::F64(v) => {
                    data.reserve(v.len() * 8);
                    for x in &v {
                        data.extend_from_slice(&x.to_le_bytes());
                    }
                    ("f64", v.len())
                }
                Arr::U32(v) => {
                    data.reserve(v.len() * 4);
                    for x in &v {
                        data.extend_from_slice(&x.to_le_bytes());
                    }
                    ("u32", v.len())
                }
                Arr::I32(v) => {
                    data.reserve(v.len() * 4);
                    for x in &v {
                        data.extend_from_slice(&x.to_le_bytes());
                    }
                    ("i32", v.len())
                }
                Arr::U16(v) => {
                    data.reserve(v.len() * 2);
                    for x in &v {
                        data.extend_from_slice(&x.to_le_bytes());
                    }
                    ("u16", v.len())
                }
                Arr::U8(v) => {
                    data.extend_from_slice(&v);
                    ("u8", v.len())
                }
            };
            table.push(json!({"name": name, "type": kind, "offset": offset, "length": length}));
        }
        // (written out by hand: `json!` would copy the whole scene)
        let header = format!("{{\"scene\":{scene},\"arrays\":{},\"materials\":{},\"drafts\":{}}}", Value::Array(table), json!(materials), Value::Array(drafts)).into_bytes();
        let start = (8 + header.len()).div_ceil(8) * 8;
        let mut out = Vec::with_capacity(start + data.len());
        out.extend_from_slice(b"SCN1");
        out.extend_from_slice(&(header.len() as u32).to_le_bytes());
        out.extend_from_slice(&header);
        out.resize(start, 0);
        out.extend_from_slice(&data);
        out
    }
}

/// `ctx`: a component definition being edited. Its geometry is then listed
/// in `faces` (editable), placed at the first instance's transform.
pub fn build(root: &Model, ctx: Option<u32>) -> Value {
    let (mut out, bulk) = build_parts(root, ctx);
    bulk.into_json(&mut out);
    out
}

/// The scene without its big arrays, and the arrays (see `Bulk`).
pub fn build_parts(root: &Model, ctx: Option<u32>) -> (Value, Bulk) {
    let mut positions: Vec<f32> = Vec::new();
    let mut colors: Vec<f32> = Vec::new();
    let mut back_colors: Vec<f32> = Vec::new();
    let mut tri_face: Vec<u32> = Vec::new();
    // image materials: texture coordinates per vertex, a texture index per triangle
    let mut uvs: Vec<f32> = Vec::new();
    // vertex colours (a tint per corner), only when something is painted
    let mut vcolors: Vec<f32> = Vec::new();
    let mut any_vcol = false;
    let mut tri_tex: Vec<i32> = Vec::new();
    // faces with their own texture coordinates (an unwrap): 1 per triangle; the viewport's checker uses them
    let mut tri_uv: Vec<u8> = Vec::new();
    let mut any_own_uv = false;
    // roughness and metalness per triangle, for the physically based style
    let mut pbr: Vec<f32> = Vec::new();
    let mut textures: Vec<Value> = Vec::new();
    let mut tex_index: std::collections::HashMap<String, i32> = std::collections::HashMap::new();
    // too heavy to draw: the model stays open and its own list entries are still sent, but none of its expanded geometry
    let too_heavy = root.expanded_triangles().ok().filter(|&n| n > MAX_SCENE_TRIANGLES);
    // face-me figures are drawn on their own (the viewer turns them to the camera)
    let figs: std::collections::BTreeMap<u32, (glam::DVec3, f64)> = root.face_me_placements().into_iter().map(|(id, p, a)| (id, (p, a))).collect();
    let mut fig_tris: std::collections::BTreeMap<u32, (Vec<f32>, Vec<f32>, Vec<f32>)> = Default::default();
    for f in if too_heavy.is_some() { Vec::new() } else { root.world_faces() } {
        if let Some((pivot, _)) = figs.get(&f.owner) {
            let e = fig_tris.entry(f.owner).or_default();
            let color = f.color.unwrap_or(DEFAULT_COLOR);
            for t in geom::triangulate(&f.outer, &f.holes, f.normal) {
                e.1.extend(color);
                for p in t {
                    let q = p - *pivot;
                    e.0.extend([q.x as f32, q.y as f32, q.z as f32]);
                }
            }
            continue;
        }
        let tex = f.material.as_ref().and_then(|name| root.find_material(name).and_then(|m| m.texture.as_ref()).map(|t| (name.clone(), t)));
        let ti = match &tex {
            Some((name, t)) => *tex_index.entry(name.clone()).or_insert_with(|| {
                let _ = t;
                textures.push(json!(name));
                textures.len() as i32 - 1
            }),
            None => -1,
        };
        // tile axes: along the face, or along the projection direction
        let map = tex.as_ref().map(|(_, t)| crate::texmap::FaceMap::of(t, &f));
        let color = f.color.unwrap_or(DEFAULT_COLOR);
        let (rough, metal) = f.material.as_ref().and_then(|n| root.find_material(n).map(|m| m.pbr(n))).unwrap_or((0.7, 0.0));
        // painted faces show paint on both sides; bare backs are blue
        let back = f.color.map(|c| [c[0] * 0.85, c[1] * 0.85, c[2] * 0.85]).unwrap_or(BACK_COLOR);
        let vc = crate::vertex_paint::CornerColors::of(&f);
        any_vcol |= vc.any();
        let own = crate::texmap::Lightmap::own(&f);
        any_own_uv |= own.any();
        for t in geom::triangulate(&f.outer, &f.holes, f.normal) {
            // one color per triangle (the app spreads it to the corners)
            colors.extend(color);
            back_colors.extend(back);
            pbr.extend([rough, metal]);
            for p in t {
                positions.extend([p.x as f32, p.y as f32, p.z as f32]);
                if own.any() && map.is_none() {
                    uvs.extend(own.at(p));
                } else {
                    let uv = map.as_ref().map(|mp| mp.uv(p)).unwrap_or([p.x, p.y]);
                    uvs.extend([uv[0] as f32, uv[1] as f32]);
                }
                vcolors.extend(vc.tint(p));
            }
            tri_face.push(f.owner);
            tri_tex.push(ti);
            tri_uv.push(own.any() as u8);
        }
    }
    let (mut edges, mut edge_ids, mut soft_edges) = (Vec::<f32>::new(), Vec::<u32>::new(), Vec::<f32>::new());
    // line weights and styles (tag and edge): one entry per segment in `edges`, 0 for the default line; the table
    // lists each distinct pen once. Weights are paper millimetres; the viewer turns them into pixels.
    let pens = crate::draft::ir::Pens::new(false);
    let base = pens.ink(pens.medium);
    let (mut edge_style, mut style_table) = (Vec::<u16>::new(), Vec::<crate::draft::ir::Pen>::new());
    for e in if too_heavy.is_some() { Vec::new() } else { root.world_edges() } {
        if let Some((pivot, _)) = figs.get(&e.owner) {
            if !e.soft {
                let (a, b) = (e.a - *pivot, e.b - *pivot);
                fig_tris.entry(e.owner).or_default().2.extend([a.x as f32, a.y as f32, a.z as f32, b.x as f32, b.y as f32, b.z as f32]);
            }
            continue;
        }
        let seg = [e.a.x as f32, e.a.y as f32, e.a.z as f32, e.b.x as f32, e.b.y as f32, e.b.z as f32];
        if e.soft {
            soft_edges.extend(seg);
        } else {
            edges.extend(seg);
            edge_ids.push(e.owner);
            let at = if e.tag.is_some() || e.draft.is_some() {
                let pen = pens.for_tag(&root.drafting, e.tag.as_deref(), e.draft.as_deref(), base.clone(), false);
                if pen == base {
                    0
                } else {
                    // a model with very many distinct pens draws the rest with the default
                    match style_table.iter().position(|p| *p == pen) {
                        Some(i) => i + 1,
                        None if style_table.len() < 200 => {
                            style_table.push(pen);
                            style_table.len()
                        }
                        None => 0,
                    }
                }
            } else {
                0
            };
            edge_style.push(at as u16);
        }
    }

    // editable faces: top level, or the definition being edited (in world space)
    let (m, t) = match ctx.and_then(|d| root.definitions.get(&d).map(|def| (d, def))) {
        Some((d, def)) => {
            let t = root.instances.values().find(|i| i.def == d).map(|i| i.transform).unwrap_or_default();
            (&*def.model, t)
        }
        None => (root, glam::DMat4::IDENTITY),
    };
    let mirrored = t.determinant() < 0.0;
    let faces: Vec<FaceRow> = m
        .faces
        .iter()
        .map(|(&id, f)| {
            let outer = m.placed_loop(&f.outer, t, mirrored);
            FaceRow {
                id,
                normal: geom::newell(&outer).to_array(),
                outer: outer.iter().map(|p| p.to_array()).collect(),
                group: f.group,
                area: m.face_area(id),
                material: f.material.clone(),
                hidden: f.hidden,
            }
        })
        .collect();
    // when editing a component, its own faces are pickable one by one
    let (mut edit_pos, mut edit_tri) = (Vec::<f32>::new(), Vec::<u32>::new());
    if ctx.is_some() {
        for (&id, f) in &m.faces {
            let tp = |vertices: &[u32]| m.placed_loop(vertices, t, mirrored);
            let outer = tp(&f.outer);
            let holes: Vec<_> = f.holes.iter().map(|h| tp(h)).collect();
            for tri in geom::triangulate(&outer, &holes, geom::newell(&outer)) {
                for p in tri {
                    edit_pos.extend([p.x as f32, p.y as f32, p.z as f32]);
                }
                edit_tri.push(id);
            }
        }
    }
    let edge_list: Vec<EdgeRow> = m
        .edges
        .iter()
        .map(|(&id, e)| EdgeRow {
            id,
            a: t.transform_point3(m.p(e.a)).to_array(),
            b: t.transform_point3(m.p(e.b)).to_array(),
            va: e.a,
            vb: e.b,
            group: e.group,
            curve: e.curve,
            soft: e.soft,
            seam: e.seam,
            draft: json!(e.draft),
        })
        .collect();
    // faces per group in one pass (a count per group would scan every face for every group)
    let mut face_counts: std::collections::HashMap<u32, usize> = std::collections::HashMap::new();
    for f in root.faces.values() {
        if let Some(g) = f.group {
            *face_counts.entry(g).or_default() += 1;
        }
    }
    let groups: Vec<Value> = root
        .groups
        .iter()
        .map(|(id, g)| json!({"id": id, "name": g.name, "tag": g.tag, "hidden": g.hidden, "parent": g.parent, "locked": g.locked, "faces": face_counts.get(id).copied().unwrap_or(0), "ownAxes": g.axes.is_some()}))
        .collect();
    let instances: Vec<Value> = root
        .instances
        .iter()
        .map(|(id, i)| json!({"id": id, "name": i.name, "component": i.def, "tag": i.tag, "hidden": i.hidden, "parent": i.parent, "transform": i.transform.to_cols_array(), "attrs": i.attrs, "faceMe": root.definitions.get(&i.def).is_some_and(|d| d.face_me), "ownAxes": root.definitions.get(&i.def).is_some_and(|d| d.model.axes.is_some())}))
        .collect();
    // placements per component, in the model and inside other components, counted in one pass each
    let mut placed_top: std::collections::HashMap<u32, usize> = std::collections::HashMap::new();
    for i in root.instances.values() {
        *placed_top.entry(i.def).or_default() += 1;
    }
    let mut placed_inside: std::collections::HashMap<u32, usize> = std::collections::HashMap::new();
    for o in root.definitions.values() {
        for i in o.model.instances.values() {
            *placed_inside.entry(i.def).or_default() += 1;
        }
    }
    let components: Vec<Value> = root
        .definitions
        .iter()
        .map(|(id, d)| {
            // placed in the model, and placed inside other components (parts)
            let top = placed_top.get(id).copied().unwrap_or(0);
            let inside = placed_inside.get(id).copied().unwrap_or(0);
            json!({"id": id, "name": d.name, "placed": top, "inside": inside, "source": d.source, "cuts": d.cuts})
        })
        .collect();
    // The arrays are rounded when they are written (see `Arr`): 0.01 mm positions, 1/1000 colors; texture
    // coordinates only when something is textured.
    let textured = tri_tex.iter().any(|t| *t >= 0) || any_own_uv;
    // marked UV seams, as line segments in world space (the viewport draws them red)
    let seams: Vec<f32> = m.edges.values().filter(|e| e.seam).flat_map(|e| {
        let (a, b) = (t.transform_point3(m.p(e.a)), t.transform_point3(m.p(e.b)));
        [a.x as f32, a.y as f32, a.z as f32, b.x as f32, b.y as f32, b.z as f32]
    }).collect();
    // point clouds: what they are and where; the points come by cloud_data
    let clouds: Vec<Value> = root
        .clouds
        .iter()
        .map(|(id, c)| {
            let (lo, hi) = c.bounds().unwrap_or_default();
            json!({"id": id, "name": c.name, "count": c.len(), "colored": !c.colors.is_empty(), "hidden": c.hidden, "version": c.version, "lo": lo.to_array(), "hi": hi.to_array()})
        })
        .collect();
    let model_axes = json!(root.axes);
    let mut out = json!({
        "sections": root.sections,
        "activeSection": root.active_section,
        "axes": axes_shown(root, ctx),
        "clouds": clouds,
        "textures": textures,
        "materials": root.materials.iter().map(|(name, m)| json!({
            "name": name,
            "color": m.color,
            "texture": m.texture.as_ref().map(|t| json!({"data": t.data, "width": t.width, "height": t.height, "project": t.project})),
            "opacity": m.opacity,
            "roughness": m.roughness,
            "metalness": m.metalness,
            "glass": m.glass,
            "emission": m.emission,
        })).collect::<Vec<_>>(),
        // face-me figures: triangles and edges around their own point, and the
        // way they face now (radians, of their -y axis); turn them to the camera
        "figures": fig_tris.iter().map(|(id, (pos, col, edges))| {
            let (p, a) = figs[id];
            json!({"id": id, "pivot": p.to_array(), "facing": a, "positions": pos, "colors": col, "edges": edges})
        }).collect::<Vec<_>>(),
        "groups": groups,
        "instances": instances,
        "components": components,
        "loose": root.faces.values().filter(|f| f.group.is_none()).count(),
        "activeGroup": root.active_group,
        "editing": ctx,
        "editTransform": t.to_cols_array(),
        "tags": root.tags,
        "tagColors": root.tag_colors,
        // the model's guides, and while a component is open, its own (made
        // inside it, kept in its coordinates) placed where it is
        "guides": root.guides.iter().map(|g| json!({"id": g.id, "p": g.p.to_array(), "dir": g.dir.map(|d| d.to_array())}))
            .chain((!std::ptr::eq(m, root)).then_some(&m.guides).into_iter().flatten().map(|g| json!({
                "id": g.id,
                "p": t.transform_point3(g.p).to_array(),
                "dir": g.dir.map(|d| t.transform_vector3(d).normalize_or_zero()).filter(|d| *d != glam::DVec3::ZERO).map(|d| d.to_array()),
            })))
            .collect::<Vec<_>>(),
        "views": root.views,
        "timeline": root.timeline,
        "classes": root.classes,
        "location": root.location,
        "environment": root.environment,
        "photoPoints": root.photo_points,
        "cages": root.cages.iter().filter(|(g, _)| root.groups.contains_key(g)).map(|(g, c)| (g.to_string(), c)).collect::<std::collections::BTreeMap<_, _>>(),
        "photoEdges": root.photo_edges,
        "annotations": root.annotations,
        "units": root.units,
    });
    // (set apart from the big literal above: json! stops expanding past a recursion limit)
    out["modelAxes"] = model_axes;
    if let Some(n) = too_heavy {
        out["tooHeavy"] = json!({"triangles": n, "limit": MAX_SCENE_TRIANGLES});
        out["notice"] = json!(root.too_heavy_to_draw_text(n, MAX_SCENE_TRIANGLES));
    }
    out["tagStyles"] = json!(root.drafting.tag_styles);
    out["edgeStyles"] = json!(style_table.iter().map(|p| json!({"w": p.w, "dash": p.dash, "color": p.rgb})).collect::<Vec<_>>());
    let arrays = vec![
        ("positions", Arr::F32(positions, 1e-5)),
        ("colors", Arr::F32(colors, 1e-3)),
        ("backColors", Arr::F32(back_colors, 1e-3)),
        ("pbr", Arr::F32(pbr, 1e-2)),
        ("uvs", Arr::F32(if textured { uvs } else { Vec::new() }, 1e-4)),
        ("triTex", Arr::I32(tri_tex)),
        ("triFace", Arr::U32(tri_face)),
        ("triUv", Arr::U8(if any_own_uv { tri_uv } else { Vec::new() })),
        ("seams", Arr::F32(seams, 0.0)),
        ("edges", Arr::F32(edges, 1e-5)),
        ("edgeIds", Arr::U32(edge_ids)),
        ("edgeStyle", Arr::U16(if style_table.is_empty() { Vec::new() } else { edge_style })),
        ("softEdges", Arr::F32(soft_edges, 0.0)),
        ("ghostEdges", Arr::F32(if too_heavy.is_some() { Vec::new() } else { ghost_edges(root) }, 1e-5)),
        ("vcolors", Arr::F32(if any_vcol { vcolors } else { Vec::new() }, 1e-3)),
        ("editPositions", Arr::F32(edit_pos, 0.0)),
        ("editTriFace", Arr::U32(edit_tri)),
    ];
    let bulk = Bulk { arrays, faces, edges: edge_list };
    (out, bulk)
}

/// Segments of everything that is hidden (and nothing else), for the viewer's View > Hidden Geometry: the edges of
/// the model with every hidden flag cleared, less the ones that already draw. Empty when nothing is hidden.
fn ghost_edges(root: &Model) -> Vec<f32> {
    let any = root.faces.values().any(|f| f.hidden)
        || root.edges.values().any(|e| e.hidden)
        || root.groups.values().any(|g| g.hidden)
        || root.instances.values().any(|i| i.hidden);
    if !any {
        return Vec::new();
    }
    let key = |a: glam::DVec3, b: glam::DVec3| {
        let k = |p: glam::DVec3| [(p.x as f32).to_bits(), (p.y as f32).to_bits(), (p.z as f32).to_bits()];
        let (ka, kb) = (k(a), k(b));
        if ka <= kb { (ka, kb) } else { (kb, ka) }
    };
    let shown: std::collections::HashSet<_> = root.world_edges().iter().filter(|e| !e.soft).map(|e| key(e.a, e.b)).collect();
    let mut all = root.clone();
    all.unhide_all();
    let mut out = Vec::new();
    for e in all.world_edges() {
        if e.soft || shown.contains(&key(e.a, e.b)) {
            continue;
        }
        out.extend([e.a.x as f32, e.a.y as f32, e.a.z as f32, e.b.x as f32, e.b.y as f32, e.b.z as f32]);
    }
    out
}

/// The drawing axes the person draws on now, in world space (#266): inside a component, its own (or its frame);
/// inside a group, the nearest one with its own; else the model's. Null: the world's.
fn axes_shown(root: &Model, ctx: Option<u32>) -> Option<[[f64; 3]; 3]> {
    let Some((d, def)) = ctx.and_then(|d| root.definitions.get(&d).map(|def| (d, def))) else { return root.axes_here() };
    // where the component is drawn while it is open (the same placement `build` draws it at)
    let t = root.instances.values().find(|i| i.def == d).map(|i| i.transform).unwrap_or_default();
    let local = def.model.axes_here().unwrap_or([[0.0; 3], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]]);
    crate::model::axes_through(t, local).or(root.axes)
}
