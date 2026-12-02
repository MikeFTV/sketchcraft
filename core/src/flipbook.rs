//! Trace a GIF (#361): the engine's two parts of the flipbook.
//!
//!  - `gif_frames`: the frames of an animated GIF as PNG pictures with their delays. A plugin gets the picked file's
//!    bytes (never a path) and sends them here; it is a pure calculation, so plugins and agents may run it. Hard limits
//!    keep a hostile or huge file from freezing the app (see the constants).
//!  - `flipbook_export`: render a set of frames (each one a set of visible tags) to an animated GIF or an MP4. It
//!    writes a file and may start ffmpeg, so it is the person's alone, like `animate`.

use crate::model::Model;
use crate::render::{self, RenderOpts};
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use std::path::Path;

/// Most frames one GIF may hold, and one flipbook export may render.
pub const MAX_GIF_FRAMES: usize = 120;
pub const MAX_EXPORT_FRAMES: usize = 240;
/// Most pixels the GIF's canvas may have (checked from the header, before any frame is decoded) and most pixels decoded
/// in all, across its frames.
pub const MAX_CANVAS_PIXELS: u64 = 4096 * 4096;
pub const MAX_TOTAL_PIXELS: u64 = 160_000_000;
/// The longest side a frame is handed back at (bigger ones are scaled down: a reference board needs no more).
pub const OUT_SIDE: u32 = 800;
/// Most bytes of pictures one reply carries (before base64).
pub const MAX_OUT_BYTES: usize = 32 << 20;

/// One decoded frame: a PNG, and how long it shows.
#[derive(Debug)]
pub struct GifFrame {
    pub png: Vec<u8>,
    pub delay_ms: u32,
}

/// What a viewer does with a GIF's delay: zero or tiny means about a tenth of a second (browsers do the same).
fn delay_of(numer: u32, denom: u32) -> u32 {
    let ms = if denom == 0 { 100 } else { ((numer as u64 + denom as u64 / 2) / denom as u64) as u32 };
    if ms <= 10 {
        100
    } else {
        ms.min(60_000)
    }
}

/// Decode an animated GIF's frames (each on the full canvas, over white, no bigger than `OUT_SIDE`).
pub fn gif_frames(bytes: &[u8]) -> Result<(u32, u32, Vec<GifFrame>)> {
    use image::codecs::gif::GifDecoder;
    use image::{AnimationDecoder, ImageDecoder};
    if bytes.len() < 10 || !(bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
        bail!("that isn't a GIF file");
    }
    let dec = GifDecoder::new(Cursor::new(bytes)).context("couldn't read that GIF")?;
    let (w, h) = dec.dimensions();
    if w == 0 || h == 0 || (w as u64) * (h as u64) > MAX_CANVAS_PIXELS {
        bail!("that GIF is {w} x {h} pixels; the most is {} million pixels", MAX_CANVAS_PIXELS / 1_000_000);
    }
    let scale = (OUT_SIDE as f64 / w.max(h) as f64).min(1.0);
    let (ow, oh) = (((w as f64 * scale).round() as u32).max(1), ((h as f64 * scale).round() as u32).max(1));
    let mut out = Vec::new();
    let mut total_px = 0u64;
    let mut total_bytes = 0usize;
    for fr in dec.into_frames() {
        crate::deadline::check()?;
        if out.len() >= MAX_GIF_FRAMES {
            bail!("that GIF has more than {MAX_GIF_FRAMES} frames; the most is {MAX_GIF_FRAMES}");
        }
        total_px += (w as u64) * (h as u64);
        if total_px > MAX_TOTAL_PIXELS {
            bail!("that GIF is too big to trace ({} frames of {w} x {h})", out.len() + 1);
        }
        let fr = fr.context("couldn't read a frame of that GIF")?;
        let (n, d) = fr.delay().numer_denom_ms();
        let delay_ms = delay_of(n, d);
        let rgba = fr.into_buffer();
        let mut rgb = image::RgbImage::new(rgba.width(), rgba.height());
        for (x, y, p) in rgba.enumerate_pixels() {
            let a = p[3] as u32;
            let mix = |c: u8| ((c as u32 * a + 255 * (255 - a) + 127) / 255) as u8;
            rgb.put_pixel(x, y, image::Rgb([mix(p[0]), mix(p[1]), mix(p[2])]));
        }
        let rgb = if (ow, oh) != (rgb.width(), rgb.height()) { image::imageops::resize(&rgb, ow, oh, image::imageops::FilterType::Triangle) } else { rgb };
        let mut png = Cursor::new(Vec::new());
        rgb.write_to(&mut png, image::ImageFormat::Png)?;
        let png = png.into_inner();
        total_bytes += png.len();
        if total_bytes > MAX_OUT_BYTES {
            bail!("the pictures of that GIF add up to more than {} MB; use a smaller one", MAX_OUT_BYTES >> 20);
        }
        out.push(GifFrame { png, delay_ms });
    }
    if out.is_empty() {
        bail!("that GIF has no frames");
    }
    Ok((ow, oh, out))
}

/// One frame of a flipbook export: the tags that show in it, and how long (the export's `fps` overrides).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FlipFrame {
    pub show: Vec<String>,
    #[serde(default)]
    pub delay_ms: Option<u32>,
}

/// The model as one frame shows it: every tag of the flipbook off (`hide`), then this frame's on.
fn frame_model(m: &Model, hide: &[String], f: &FlipFrame) -> Model {
    let mut m = m.clone();
    for t in hide {
        m.tags.insert(t.clone(), false);
    }
    for t in &f.show {
        m.tags.insert(t.clone(), true);
    }
    m
}

/// Each frame's length in milliseconds: the typed rate, or the frame's own delay (a tenth of a second when it has none).
pub fn delays(frames: &[FlipFrame], fps: Option<f64>) -> Vec<u32> {
    match fps {
        Some(f) => vec![((1000.0 / f.clamp(1.0, 60.0)).round() as u32).max(10); frames.len()],
        None => frames.iter().map(|f| f.delay_ms.unwrap_or(100).clamp(20, 60_000)).collect(),
    }
}

/// The ffconcat list ffmpeg reads for frames of different lengths (the last picture is named again, because the
/// concat reader drops the last duration).
pub fn concat_list(names: &[String], ms: &[u32]) -> String {
    let mut s = String::from("ffconcat version 1.0\n");
    for (n, d) in names.iter().zip(ms) {
        s.push_str(&format!("file '{n}'\nduration {:.3}\n", *d as f64 / 1000.0));
    }
    if let Some(n) = names.last() {
        s.push_str(&format!("file '{n}'\n"));
    }
    s
}

/// Render the frames to `path` (.gif or .mp4): returns how many. The GIF loops; an MP4 needs ffmpeg.
pub fn export(model: &Model, path: &str, frames: &[FlipFrame], hide: &[String], fps: Option<f64>, base: &RenderOpts) -> Result<usize> {
    if frames.is_empty() {
        bail!("there are no frames to export");
    }
    if frames.len() > MAX_EXPORT_FRAMES {
        bail!("that's {} frames; the most is {MAX_EXPORT_FRAMES}", frames.len());
    }
    if hide.len() > 5_000 || frames.iter().any(|f| f.show.len() > 5_000) {
        bail!("too many tags");
    }
    let ext = Path::new(path).extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default();
    if ext != "gif" && ext != "mp4" {
        bail!("a flipbook goes to a .gif or an .mp4");
    }
    let ms = delays(frames, fps);
    let n = frames.len();
    if ext == "gif" {
        use image::codecs::gif::{GifEncoder, Repeat};
        use image::{Delay, Frame};
        let mut buf = Vec::new();
        {
            let mut enc = GifEncoder::new_with_speed(&mut buf, 10);
            enc.set_repeat(Repeat::Infinite)?;
            // each frame is encoded as it is rendered, so only one picture is ever held
            render_each(model, frames, hide, base, |i, img| {
                let rgba = image::DynamicImage::ImageRgb8(img).into_rgba8();
                enc.encode_frame(Frame::from_parts(rgba, 0, 0, Delay::from_numer_denom_ms(ms[i], 1)))?;
                Ok(())
            })?;
        }
        crate::safety::write_output(path, buf)?;
        return Ok(n);
    }
    let scratch = crate::safety::TempDir::new("sketchcraft-flipbook")?;
    let dir = scratch.path().to_path_buf();
    let mut names = Vec::new();
    // each frame goes to the temp folder as it is rendered
    render_each(model, frames, hide, base, |i, img| {
        let name = format!("frame_{i:05}.png");
        crate::safety::save_image(&img, dir.join(&name))?;
        names.push(name);
        Ok(())
    })?;
    let mut c = std::process::Command::new("ffmpeg");
    c.args(["-y", "-loglevel", "error"]);
    if ms.iter().all(|d| *d == ms[0]) {
        c.arg("-framerate").arg(format!("{:.4}", 1000.0 / ms[0] as f64)).arg("-i").arg(dir.join("frame_%05d.png"));
    } else {
        // frames of different lengths: a list with a duration each, played out on a fine fixed clock
        std::fs::write(dir.join("list.ffconcat"), concat_list(&names, &ms))?;
        c.args(["-f", "concat", "-safe", "0", "-i"]).arg(dir.join("list.ffconcat")).args(["-r", "100"]);
    }
    // (the concat reader gives the last picture a length of its own; the video ends where the frames' lengths add up to)
    let total = ms.iter().map(|d| *d as f64).sum::<f64>() / 1000.0;
    c.args(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-t"]).arg(format!("{total:.3}")).arg(crate::safety::path_arg(path));
    match crate::helper::run(c, crate::helper::VIDEO) {
        Ok(o) if o.status.success() => Ok(n),
        Ok(o) => bail!("ffmpeg couldn't make the video: {}", String::from_utf8_lossy(&o.stderr).lines().last().unwrap_or("")),
        Err(e) if e.kind() == std::io::ErrorKind::TimedOut => bail!("ffmpeg {}", e),
        Err(_) => bail!("making a video needs ffmpeg installed (brew install ffmpeg); a GIF needs nothing"),
    }
}

/// Render the frames one at a time and hand each to `sink` (its index and picture) before the next is drawn, so a long
/// flipbook never holds more than one picture. The agent's clock is checked before every frame.
pub fn render_each(model: &Model, frames: &[FlipFrame], hide: &[String], base: &RenderOpts, mut sink: impl FnMut(usize, image::RgbImage) -> Result<()>) -> Result<()> {
    for (i, f) in frames.iter().enumerate() {
        crate::deadline::check()?;
        let m = frame_model(model, hide, f);
        let cam = render::camera_for(&m, base);
        // flat figures turn to face this camera, as in a render
        let turned = m.facing(glam::DVec3::from(cam.eye));
        let fixed = RenderOpts { camera: Some(cam), ..base.clone() };
        let img = render::render(turned.as_ref().unwrap_or(&m), &fixed);
        sink(i, img)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &[u8] = include_bytes!("../tests/data/flipbook-10.gif");

    #[test]
    fn the_test_gif_has_ten_frames_and_its_timing() {
        let (w, h, f) = gif_frames(FIXTURE).unwrap();
        assert_eq!((w, h), (120, 90));
        assert_eq!(f.len(), 10);
        assert_eq!(f.iter().map(|x| x.delay_ms).collect::<Vec<_>>(), vec![100, 100, 100, 100, 200, 100, 100, 100, 100, 100]);
        for x in &f {
            let img = image::load_from_memory(&x.png).unwrap();
            assert_eq!((img.width(), img.height()), (120, 90));
        }
        // the shape moves: first and last frames differ
        assert_ne!(f[0].png, f[9].png);
    }

    #[test]
    fn not_a_gif_and_broken_gifs_are_refused() {
        assert!(gif_frames(b"hello there, I am not a picture").is_err());
        assert!(gif_frames(&FIXTURE[..FIXTURE.len() / 2]).is_err());
        assert!(gif_frames(&[]).is_err());
    }

    /// A GIF whose header claims a huge canvas (a header and nothing else is enough for the size check).
    #[test]
    fn a_huge_canvas_is_refused_before_decoding() {
        let mut g = b"GIF89a".to_vec();
        g.extend([0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00]); // 65535 x 65535, no color table
        g.push(0x3b);
        let e = gif_frames(&g).unwrap_err().to_string();
        assert!(e.contains("pixels") || e.contains("read"), "{e}");
    }

    #[test]
    fn too_many_frames_are_refused() {
        use image::codecs::gif::GifEncoder;
        use image::{Delay, Frame, RgbaImage};
        let mut buf = Vec::new();
        {
            let mut enc = GifEncoder::new(&mut buf);
            for _ in 0..(MAX_GIF_FRAMES + 1) {
                enc.encode_frame(Frame::from_parts(RgbaImage::from_pixel(4, 4, image::Rgba([9, 9, 9, 255])), 0, 0, Delay::from_numer_denom_ms(50, 1))).unwrap();
            }
        }
        assert!(gif_frames(&buf).unwrap_err().to_string().contains("more than"));
    }

    #[test]
    fn big_frames_come_back_smaller() {
        use image::codecs::gif::GifEncoder;
        use image::{Delay, Frame, RgbaImage};
        let mut buf = Vec::new();
        {
            let mut enc = GifEncoder::new(&mut buf);
            enc.encode_frame(Frame::from_parts(RgbaImage::from_pixel(1600, 400, image::Rgba([200, 10, 10, 255])), 0, 0, Delay::from_numer_denom_ms(0, 1))).unwrap();
        }
        let (w, h, f) = gif_frames(&buf).unwrap();
        assert_eq!((w, h), (OUT_SIDE, OUT_SIDE / 4));
        assert_eq!(f[0].delay_ms, 100, "no delay reads as a tenth of a second");
    }

    #[test]
    fn frames_reach_the_encoder_one_at_a_time_in_order() {
        let m = Model::default();
        let frames: Vec<FlipFrame> = (0..5).map(|_| FlipFrame { show: vec![], delay_ms: None }).collect();
        let base = RenderOpts { width: 32, height: 24, ..RenderOpts::default() };
        let mut seen = Vec::new();
        render_each(&m, &frames, &[], &base, |i, img| {
            // the sink is handed frame i before frame i + 1 exists
            assert_eq!(seen.len(), i);
            assert_eq!((img.width(), img.height()), (32, 24));
            seen.push(i);
            Ok(())
        })
        .unwrap();
        assert_eq!(seen, vec![0, 1, 2, 3, 4]);
        // an error from the sink stops the run at once
        let mut n = 0;
        let r = render_each(&m, &frames, &[], &base, |_, _| {
            n += 1;
            if n == 2 { bail!("stop") } else { Ok(()) }
        });
        assert!(r.is_err() && n == 2);
    }

    #[test]
    fn a_gif_export_writes_every_frame_and_the_limits_still_hold() {
        let m = Model::default();
        let dir = std::env::temp_dir().join(format!("sc-flip-export-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let out = dir.join("a.gif");
        let base = RenderOpts { width: 32, height: 24, ..RenderOpts::default() };
        let frames: Vec<FlipFrame> = (0..4).map(|_| FlipFrame { show: vec![], delay_ms: Some(50) }).collect();
        assert_eq!(export(&m, out.to_str().unwrap(), &frames, &[], None, &base).unwrap(), 4);
        let (_, _, got) = gif_frames(&std::fs::read(&out).unwrap()).unwrap();
        assert_eq!(got.len(), 4);
        let many: Vec<FlipFrame> = (0..MAX_EXPORT_FRAMES + 1).map(|_| FlipFrame { show: vec![], delay_ms: None }).collect();
        assert!(export(&m, out.to_str().unwrap(), &many, &[], None, &base).is_err());
        assert!(export(&m, dir.join("a.txt").to_str().unwrap(), &frames, &[], None, &base).is_err());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn delays_follow_the_gif_or_the_typed_rate() {
        let fr = |d| FlipFrame { show: vec![], delay_ms: d };
        assert_eq!(delays(&[fr(Some(80)), fr(None), fr(Some(5))], None), vec![80, 100, 20]);
        assert_eq!(delays(&[fr(Some(80)), fr(None)], Some(10.0)), vec![100, 100]);
        assert_eq!(delays(&[fr(None)], Some(1000.0)), vec![17]);
    }

    #[test]
    fn the_concat_list_names_the_last_picture_twice() {
        let s = concat_list(&["a.png".into(), "b.png".into()], &[100, 250]);
        assert_eq!(s, "ffconcat version 1.0\nfile 'a.png'\nduration 0.100\nfile 'b.png'\nduration 0.250\nfile 'b.png'\n");
    }
}
