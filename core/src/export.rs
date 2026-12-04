//! Export to Wavefront OBJ + MTL, which Blender, SketchUp-likes and most
//! renderers open. Faces are triangulated (OBJ can't express holes).
//! Textured faces carry UVs; their images go in `<name>_textures/`.

use crate::geom;
use crate::model::Model;
use anyhow::{Context as _, Result};
use std::fmt::Write as _;
use std::path::Path;

/// What an OBJ export wrote: the triangles, and the pictures that go with them.
#[derive(Debug, Default)]
pub struct ObjReport {
    pub triangles: usize,
    /// the `.mtl` file's name (beside the `.obj`)
    pub mtl: String,
    /// the folder of pictures (beside the `.obj`), when there are any
    pub textures_dir: Option<String>,
    /// how many picture files were written
    pub images: usize,
    /// materials whose picture couldn't be read, so their faces went out in the plain color
    pub skipped: Vec<String>,
}

pub fn write_obj(m: &Model, path: &str) -> Result<usize> {
    Ok(write_obj_report(m, path)?.triangles)
}

pub fn write_obj_report(m: &Model, path: &str) -> Result<ObjReport> {
    let p = Path::new(path);
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).ok();
    }
    let (mtl_path, tex_dir) = obj_siblings(p);
    let mtl_name = mtl_path.file_name().unwrap().to_string_lossy().to_string();

    let mut mtl = String::new();
    writeln!(mtl, "newmtl default\nKd 0.95 0.94 0.91\n")?;
    // materials are named by colour: two of one colour share one entry (a file must not name a material twice)
    let mut written = std::collections::BTreeSet::new();
    for mat in m.materials.values() {
        if written.insert(color_id(mat.color)) {
            writeln!(mtl, "newmtl {}\nKd {} {} {}\n", color_id(mat.color), mat.color[0], mat.color[1], mat.color[2])?;
        }
    }

    let mut obj = format!("# SketchCraft export\nmtllib {mtl_name}\n");
    // one object per group / component placement, so Blender gets one object per house
    let mut objects: std::collections::BTreeMap<String, Vec<crate::components::WFace>> = Default::default();
    for f in m.world_faces() {
        let name = if let Some(i) = m.instances.get(&f.owner) {
            format!("{}_{}", i.name, f.owner)
        } else {
            f.group.and_then(|g| m.groups.get(&g)).map(|g| g.name.clone()).unwrap_or_else(|| "Ungrouped".into())
        };
        objects.entry(name).or_default().push(f);
    }
    // component materials live in their definitions
    let mut colors: std::collections::BTreeMap<String, [f32; 3]> = Default::default();
    for (_, faces) in &objects {
        for f in faces {
            if let Some(c) = f.color {
                colors.insert(color_id(c), c);
            }
        }
    }
    for (name, c) in &colors {
        if !m.materials.keys().any(|k| mat_id(k) == *name) && written.insert(name.clone()) {
            writeln!(mtl, "newmtl {}\nKd {} {} {}\n", name, c[0], c[1], c[2])?;
        }
    }
    // textures: one material per image, the image beside the OBJ
    let tex_dir_name = tex_dir.file_name().unwrap().to_string_lossy().to_string();
    let mut tex_mats: std::collections::BTreeMap<String, String> = Default::default();
    let mut tex_files = crate::texmap::FileNames::default();
    let mut skipped: Vec<String> = Vec::new();
    // Three steps, so every core can have its share and the file is the same as one thread would write (#31):
    // 1. in order, each face's picture is found (files and material lines are written here, as before);
    // 2. in chunks on every core, each face is triangulated;
    // 3. the running counts of triangles, normals and texture corners are worked out in order, then each chunk's text is
    //    written on every core with its own start counts and the text joined in order.
    struct Item<'a> {
        object: usize,
        face: &'a crate::components::WFace,
        tex: Option<(String, &'a crate::model::Texture)>,
    }
    let names: Vec<&String> = objects.keys().collect();
    let mut items: Vec<Item> = Vec::new();
    for (oi, (_, faces)) in objects.iter().enumerate() {
        for f in faces {
            let tex = match crate::texmap::of_face(m, f) {
                None => None,
                Some((mname, t)) => match tex_mats.get(mname) {
                    Some(id) => Some((id.clone(), t)),
                    None if skipped.iter().any(|s| s == mname) => None,
                    None => match crate::texmap::bytes(t) {
                        // a picture that can't be read: its faces go out in the plain color, and the reply says so
                        Err(_) => {
                            skipped.push(mname.to_string());
                            None
                        }
                        Ok((ext, data)) => {
                            let file = tex_files.name(mname, ext);
                            let dir = &tex_dir;
                            // a picture that can't be written fails the export: an .obj naming missing images is the "purple" model
                            std::fs::create_dir_all(&dir).with_context(|| format!("can't make the textures folder {}", dir.display()))?;
                            crate::safety::write_output(dir.join(&file), data).with_context(|| format!("can't write the picture {}", dir.join(&file).display()))?;
                            let id = format!("t_{}", file.rsplit_once('.').map(|x| x.0).unwrap_or(&file));
                            let c = m.find_material(mname).map(|x| x.color).unwrap_or([1.0; 3]);
                            writeln!(mtl, "newmtl {id}\nKd {} {} {}\nmap_Kd {tex_dir_name}/{file}\n", c[0], c[1], c[2])?;
                            tex_mats.insert(mname.to_string(), id.clone());
                            Some((id, t))
                        }
                    },
                },
            };
            items.push(Item { object: oi, face: f, tex });
        }
    }
    const OBJ_CHUNK: usize = 512;
    let tri_lists: Vec<Vec<Vec<[glam::DVec3; 3]>>> = crate::par::map_chunks(&items, OBJ_CHUNK, |_, its| its.iter().map(|it| geom::triangulate(&it.face.outer, &it.face.holes, it.face.normal)).collect());
    // where each chunk starts: triangles so far, normals so far, texture corners so far
    let mut starts: Vec<(usize, usize, usize)> = Vec::with_capacity(tri_lists.len());
    let (mut c0, mut v0, mut t0) = (0usize, 0usize, 0usize);
    for (ci, list) in tri_lists.iter().enumerate() {
        starts.push((c0, v0, t0));
        for (k, tris) in list.iter().enumerate() {
            c0 += tris.len();
            v0 += 1;
            if items[ci * OBJ_CHUNK + k].tex.is_some() {
                t0 += tris.len() * 3;
            }
        }
    }
    let jobs: Vec<usize> = (0..tri_lists.len()).collect();
    let texts: Vec<Result<String>> = crate::par::map(&jobs, 1, |&ci| {
        let mut out = String::new();
        let (mut count, mut vn, mut vt) = starts[ci];
        for (k, tris) in tri_lists[ci].iter().enumerate() {
            let gi = ci * OBJ_CHUNK + k;
            let it = &items[gi];
            if gi == 0 || items[gi - 1].object != it.object {
                writeln!(out, "o {}", obj_token(names[it.object]))?;
            }
            let (f, n) = (it.face, it.face.normal);
            match &it.tex {
                Some((id, _)) => writeln!(out, "usemtl {id}")?,
                None => writeln!(out, "usemtl {}", f.color.map(color_id).unwrap_or_else(|| "default".into()))?,
            }
            writeln!(out, "vn {:.6} {:.6} {:.6}", n.x, n.y, n.z)?;
            vn += 1;
            let map = it.tex.as_ref().map(|(_, t)| crate::texmap::FaceMap::of(t, f));
            for t in tris {
                for p in t {
                    writeln!(out, "v {:.6} {:.6} {:.6}", p.x, p.y, p.z)?;
                    if let Some(mp) = &map {
                        let [u, v] = mp.uv(*p);
                        writeln!(out, "vt {u:.6} {v:.6}")?;
                    }
                }
                count += 1;
                let b = count * 3;
                if map.is_some() {
                    vt += 3;
                    writeln!(out, "f {}/{}/{vn} {}/{}/{vn} {}/{}/{vn}", b - 2, vt - 2, b - 1, vt - 1, b, vt)?;
                } else {
                    writeln!(out, "f {}//{vn} {}//{vn} {}//{vn}", b - 2, b - 1, b)?;
                }
            }
        }
        Ok(out)
    });
    let count = c0;
    for t in texts {
        obj.push_str(&t?);
    }
    crate::safety::write_output_atomic(p, obj)?;
    crate::safety::write_output_atomic(&mtl_path, mtl)?;
    let images = tex_mats.len();
    Ok(ObjReport { triangles: count, mtl: mtl_name, textures_dir: (images > 0).then_some(tex_dir_name), images, skipped })
}

/// The material file and the textures folder an OBJ export writes beside `path`.
/// Named after it, but with no spaces: `mtllib` and `map_Kd` take space-separated
/// arguments (`mtllib a.mtl b.mtl`), so "My House.mtl" reads as two files in
/// Blender's and other importers, and the model comes in untextured (#222).
pub fn obj_siblings(path: &Path) -> (std::path::PathBuf, std::path::PathBuf) {
    let stem = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "model".into());
    let safe: String = stem.chars().map(|c| if c.is_whitespace() || c.is_control() { '_' } else { c }).collect();
    (path.with_file_name(format!("{safe}.mtl")), path.with_file_name(format!("{safe}_textures")))
}

/// One OBJ token: no spaces or control characters, so a name from the model
/// can't start a new line (and a new directive) in the file.
fn obj_token(name: &str) -> String {
    name.chars().map(|c| if c.is_whitespace() || c.is_control() { '_' } else { c }).collect()
}

fn mat_id(name: &str) -> String {
    obj_token(&name.replace('#', "c_"))
}

/// Materials are named by color, so the same color from a component and
/// the main model share one material.
pub fn color_id(c: [f32; 3]) -> String {
    format!("c_{:02x}{:02x}{:02x}", (c[0] * 255.0).round() as u8, (c[1] * 255.0).round() as u8, (c[2] * 255.0).round() as u8)
}

/// What a glTF export is limited to: the named faces, the faces of the named groups (and groups inside them), and the
/// named placed components and those placed inside the named groups.
struct Keep {
    all: bool,
    faces: std::collections::BTreeSet<crate::model::Id>,
    groups: std::collections::BTreeSet<crate::model::Id>,
    instances: std::collections::BTreeSet<crate::model::Id>,
}

impl Keep {
    fn of(m: &Model, only: &[crate::model::Id]) -> Result<Keep> {
        let mut k = Keep { all: only.is_empty(), faces: Default::default(), groups: Default::default(), instances: Default::default() };
        if k.all {
            return Ok(k);
        }
        let kids = m.group_children();
        for id in only {
            if m.faces.contains_key(id) {
                k.faces.insert(*id);
            } else if m.groups.contains_key(id) {
                k.groups.extend(Model::subtree_in(&kids, *id));
            } else if m.instances.contains_key(id) {
                k.instances.insert(*id);
            } else {
                anyhow::bail!("{id} is not a face, a group or a component");
            }
        }
        for (id, i) in &m.instances {
            if i.parent.is_some_and(|p| k.groups.contains(&p)) {
                k.instances.insert(*id);
            }
        }
        Ok(k)
    }

    fn has(&self, f: &crate::components::WFace) -> bool {
        self.all || f.face.is_some_and(|x| self.faces.contains(&x)) || f.group.is_some_and(|g| self.groups.contains(&g)) || (f.face.is_none() && self.instances.contains(&f.owner))
    }
}

/// Binary glTF (.glb): one mesh, one primitive per color. Z-up model is
/// turned to glTF's Y-up. Opens in Blender, three.js, Unity, Unreal, macOS Quick Look.
pub fn write_glb(m: &Model, path: &str) -> Result<usize> {
    write_glb_only(m, path, &[])
}

/// `write_glb` for only what `only` names (groups, placed components and faces, and what is inside them); empty: all.
/// Something that isn't a face, a group or a component is refused.
pub fn write_glb_only(m: &Model, path: &str, only: &[crate::model::Id]) -> Result<usize> {
    use serde_json::json;
    let keep = Keep::of(m, only)?;
    // one primitive per color, or per textured material (with UVs)
    struct Prim<'a> {
        color: [f32; 3],
        tex: Option<(&'a str, &'a crate::model::Texture)>,
        /// roughness, metalness
        pbr: (f32, f32),
        /// clear glass, and how strongly it glows (0: not), as renders see it
        glass: bool,
        glow: f32,
        pos: Vec<[f32; 3]>,
        nor: Vec<[f32; 3]>,
        uv: Vec<[f32; 2]>,
        /// vertex colours (COLOR_0), one per position; written only when some face of the primitive has them
        vcol: Vec<[f32; 4]>,
        any_vcol: bool,
        /// the lightmap channel (TEXCOORD_1), one per position; written only when some face of the primitive has one
        uv2: Vec<[f32; 2]>,
        any_uv2: bool,
    }
    // The faces are turned into vertex arrays in chunks on every core (each chunk keeps its own primitives), and the
    // chunks are joined in order: a primitive's arrays come out in the order the faces are in, as one thread would write them (#31).
    let faces: Vec<crate::components::WFace> = m.world_faces().into_iter().filter(|f| keep.has(f)).collect();
    let chunks = crate::par::map_chunks(&faces, 256, |_, fs| {
        let mut by_key: std::collections::BTreeMap<String, Prim> = Default::default();
        let mut tris = 0usize;
        for f in fs {
            let c = f.color.unwrap_or([0.95, 0.94, 0.91]);
            let tex = crate::texmap::of_face(m, f);
            let pbr = f.material.as_deref().and_then(|n| m.find_material(n).map(|mm| mm.pbr(n))).unwrap_or((0.85, 0.0));
            let (glass, glow) = f.material.as_deref().map(|n| crate::pt::looks(m, n)).unwrap_or((false, 0.0));
            // glass and lights are their own primitives (other models export exactly as before)
            let look = if glass { "|glass".to_string() } else if glow > 0.0 { format!("|glow{glow:.2}") } else { String::new() };
            let key = match tex {
                Some((name, _)) => format!("t:{name}|{:.2},{:.2}{look}", pbr.0, pbr.1),
                None => format!("{}|{:.2},{:.2}{look}", color_id(c), pbr.0, pbr.1),
            };
            let e = by_key.entry(key).or_insert(Prim { color: c, tex, pbr, glass, glow, pos: vec![], nor: vec![], uv: vec![], vcol: vec![], any_vcol: false, uv2: vec![], any_uv2: false });
            let n = f.normal;
            let ny = [n.x as f32, n.z as f32, -n.y as f32];
            let map = tex.map(|(_, t)| crate::texmap::FaceMap::of(t, f));
            let vc = crate::vertex_paint::CornerColors::of(f);
            e.any_vcol |= vc.any();
            let lm = crate::texmap::Lightmap::of(f);
            e.any_uv2 |= lm.any();
            for t in geom::triangulate(&f.outer, &f.holes, n) {
                for p in t {
                    // glTF images start at the top
                    let [lu, lv] = lm.at(p);
                    e.uv2.push([lu, 1.0 - lv]);
                    e.pos.push([p.x as f32, p.z as f32, -p.y as f32]);
                    e.nor.push(ny);
                    e.vcol.push(vc.at(p));
                    if let Some(mp) = &map {
                        // glTF images start at the top
                        let [u, v] = mp.uv(p);
                        e.uv.push([u as f32, (1.0 - v) as f32]);
                    }
                }
                tris += 1;
            }
        }
        (by_key, tris)
    });
    let mut by_key: std::collections::BTreeMap<String, Prim> = Default::default();
    let mut tris = 0;
    for (chunk, n) in chunks {
        tris += n;
        for (key, mut p) in chunk {
            match by_key.entry(key) {
                std::collections::btree_map::Entry::Vacant(v) => {
                    v.insert(p);
                }
                std::collections::btree_map::Entry::Occupied(mut o) => {
                    let e = o.get_mut();
                    e.pos.append(&mut p.pos);
                    e.nor.append(&mut p.nor);
                    e.uv.append(&mut p.uv);
                    e.vcol.append(&mut p.vcol);
                    e.uv2.append(&mut p.uv2);
                    e.any_vcol |= p.any_vcol;
                    e.any_uv2 |= p.any_uv2;
                }
            }
        }
    }
    let mut bin: Vec<u8> = Vec::new();
    let (mut views, mut accessors, mut prims, mut mats) = (vec![], vec![], vec![], vec![]);
    let (mut images, mut textures) = (vec![], vec![]);
    let mut used: std::collections::BTreeSet<&str> = Default::default();
    for (i, (_, pr)) in by_key.iter().enumerate() {
        let (c, pos, nor) = (&pr.color, &pr.pos, &pr.nor);
        let mut lo = [f32::MAX; 3];
        let mut hi = [f32::MIN; 3];
        for p in pos {
            for k in 0..3 {
                lo[k] = lo[k].min(p[k]);
                hi[k] = hi[k].max(p[k]);
            }
        }
        for (arr, is_pos) in [(pos, true), (nor, false)] {
            let off = bin.len();
            for v in arr {
                for x in v {
                    bin.extend_from_slice(&x.to_le_bytes());
                }
            }
            views.push(json!({"buffer": 0, "byteOffset": off, "byteLength": arr.len() * 12, "target": 34962}));
            let mut acc = json!({"bufferView": views.len() - 1, "componentType": 5126, "count": arr.len(), "type": "VEC3"});
            if is_pos {
                acc["min"] = json!(lo);
                acc["max"] = json!(hi);
            }
            accessors.push(acc);
        }
        let mut attrs = json!({"POSITION": accessors.len() - 2, "NORMAL": accessors.len() - 1});
        let mut mat = json!({"pbrMetallicRoughness": {"baseColorFactor": [c[0], c[1], c[2], 1.0], "metallicFactor": pr.pbr.1, "roughnessFactor": pr.pbr.0}, "doubleSided": false});
        if pr.glass {
            // clear glass: Blender, three.js and other glTF readers see through it
            mat["pbrMetallicRoughness"]["roughnessFactor"] = json!(0.02);
            mat["pbrMetallicRoughness"]["metallicFactor"] = json!(0.0);
            mat["extensions"] = json!({"KHR_materials_transmission": {"transmissionFactor": 1.0}, "KHR_materials_ior": {"ior": 1.5}});
            mat["doubleSided"] = json!(true);
            used.insert("KHR_materials_transmission");
            used.insert("KHR_materials_ior");
        } else if pr.glow > 0.0 {
            mat["emissiveFactor"] = json!([c[0], c[1], c[2]]);
            mat["extensions"] = json!({"KHR_materials_emissive_strength": {"emissiveStrength": pr.glow}});
            used.insert("KHR_materials_emissive_strength");
        }
        if pr.any_vcol {
            // vertex colours: glTF multiplies COLOR_0 with the material's base colour (and its picture)
            let off = bin.len();
            for v in &pr.vcol {
                for x in v {
                    bin.extend_from_slice(&x.to_le_bytes());
                }
            }
            views.push(json!({"buffer": 0, "byteOffset": off, "byteLength": pr.vcol.len() * 16, "target": 34962}));
            accessors.push(json!({"bufferView": views.len() - 1, "componentType": 5126, "count": pr.vcol.len(), "type": "VEC4"}));
            attrs["COLOR_0"] = json!(accessors.len() - 1);
            if pr.vcol.iter().any(|c| c[3] < 1.0) {
                mat["alphaMode"] = json!("BLEND");
            }
        }
        if pr.any_uv2 {
            let off = bin.len();
            for v in &pr.uv2 {
                for x in v {
                    bin.extend_from_slice(&x.to_le_bytes());
                }
            }
            views.push(json!({"buffer": 0, "byteOffset": off, "byteLength": pr.uv2.len() * 8, "target": 34962}));
            accessors.push(json!({"bufferView": views.len() - 1, "componentType": 5126, "count": pr.uv2.len(), "type": "VEC2"}));
            attrs["TEXCOORD_1"] = json!(accessors.len() - 1);
        }
        if let (Some((name, t)), false) = (pr.tex, pr.uv.is_empty()) {
            let off = bin.len();
            for v in &pr.uv {
                for x in v {
                    bin.extend_from_slice(&x.to_le_bytes());
                }
            }
            views.push(json!({"buffer": 0, "byteOffset": off, "byteLength": pr.uv.len() * 8, "target": 34962}));
            accessors.push(json!({"bufferView": views.len() - 1, "componentType": 5126, "count": pr.uv.len(), "type": "VEC2"}));
            attrs["TEXCOORD_0"] = json!(accessors.len() - 1);
            if let Ok((ext, data)) = crate::texmap::bytes(t) {
                while bin.len() % 4 != 0 {
                    bin.push(0);
                }
                let off = bin.len();
                bin.extend_from_slice(&data);
                views.push(json!({"buffer": 0, "byteOffset": off, "byteLength": data.len()}));
                images.push(json!({"bufferView": views.len() - 1, "mimeType": if ext == "jpg" { "image/jpeg" } else { "image/png" }, "name": name}));
                textures.push(json!({"source": images.len() - 1, "sampler": 0}));
                // the image shows as it is (not tinted by the material color)
                mat["pbrMetallicRoughness"]["baseColorFactor"] = json!([1.0, 1.0, 1.0, 1.0]);
                mat["pbrMetallicRoughness"]["baseColorTexture"] = json!({"index": textures.len() - 1});
                mat["name"] = json!(name);
            }
        }
        mats.push(mat);
        prims.push(json!({"attributes": attrs, "material": i}));
        while bin.len() % 4 != 0 {
            bin.push(0);
        }
    }
    let doc = json!({
        "asset": {"version": "2.0", "generator": "SketchCraft"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "SketchCraft model"}],
        "meshes": [{"primitives": prims}],
        "materials": mats,
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": bin.len()}],
    });
    let mut doc = doc;
    if !used.is_empty() {
        doc["extensionsUsed"] = json!(used);
    }
    if !images.is_empty() {
        doc["images"] = json!(images);
        doc["textures"] = json!(textures);
        // repeat, smooth
        doc["samplers"] = json!([{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]);
    }
    let mut js = serde_json::to_vec(&doc)?;
    while js.len() % 4 != 0 {
        js.push(b' ');
    }
    while bin.len() % 4 != 0 {
        bin.push(0);
    }
    let total = 12 + 8 + js.len() + 8 + bin.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"glTF");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(js.len() as u32).to_le_bytes());
    out.extend_from_slice(b"JSON");
    out.extend_from_slice(&js);
    out.extend_from_slice(&(bin.len() as u32).to_le_bytes());
    out.extend_from_slice(b"BIN\0");
    out.extend_from_slice(&bin);
    if let Some(dir) = Path::new(path).parent() {
        std::fs::create_dir_all(dir).ok();
    }
    crate::safety::write_output_atomic(path, out)?;
    Ok(tris)
}

/// Binary STL for 3D printing (meters; most slicers want mm, so pass scale 1000).
pub fn write_stl(m: &Model, path: &str, scale: f64) -> Result<usize> {
    // each chunk of faces becomes its own run of 50-byte records on any core; the runs are joined in order (#31)
    let faces = m.world_faces();
    let parts: Vec<(usize, Vec<u8>)> = crate::par::map_chunks(&faces, 1024, |_, fs| {
        let mut bytes = Vec::new();
        let mut n_tris = 0usize;
        for f in fs {
            let n = f.normal;
            for t in geom::triangulate(&f.outer, &f.holes, n) {
                let v = t.map(|p| [(p.x * scale) as f32, (p.y * scale) as f32, (p.z * scale) as f32]);
                let nn = [n.x as f32, n.y as f32, n.z as f32];
                for x in nn.iter().chain(v.iter().flatten()) {
                    bytes.extend_from_slice(&x.to_le_bytes());
                }
                bytes.extend_from_slice(&0u16.to_le_bytes());
                n_tris += 1;
            }
        }
        (n_tris, bytes)
    });
    let total: usize = parts.iter().map(|p| p.0).sum();
    let mut out = vec![0u8; 80];
    let header = b"SketchCraft binary STL";
    out[..header.len()].copy_from_slice(header);
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.reserve(total * 50);
    for (_, bytes) in &parts {
        out.extend_from_slice(bytes);
    }
    if let Some(dir) = Path::new(path).parent() {
        std::fs::create_dir_all(dir).ok();
    }
    crate::safety::write_output_atomic(path, out)?;
    Ok(total)
}
