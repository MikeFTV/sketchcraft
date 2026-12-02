//! Trace a GIF (#361): `gif_frames` for plugins and agents, `flipbook_export` for the person only, and the export itself.
use base64::Engine as _;
use serde_json::{json, Value};
use sketchcraft::live::Live;
use sketchcraft::policy::{permits, vet, Caller, Workspace};
use std::path::PathBuf;

const GIF: &[u8] = include_bytes!("data/flipbook-10.gif");

fn scratch(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("sc-flipbook-{name}-{}", std::process::id()));
    std::fs::remove_dir_all(&d).ok();
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn b64(b: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(b)
}

#[test]
fn gif_frames_is_open_to_plugins_and_agents_and_export_is_the_persons_alone() {
    let agent = Caller::Mcp(Workspace::anywhere());
    for who in [&Caller::Plugin, &agent, &Caller::Ui] {
        assert!(permits(who, "gif_frames"));
    }
    assert!(permits(&Caller::Ui, "flipbook_export"));
    assert!(!permits(&Caller::Plugin, "flipbook_export") && !permits(&agent, "flipbook_export"));
    // the GIF travels as data (16 MB at most for a plugin), never as a path
    let mut big = json!({"cmd": "gif_frames", "data": "A".repeat(17 << 20)});
    assert!(vet(&Caller::Plugin, &mut big).is_err());
    let mut ok = json!({"cmd": "gif_frames", "data": b64(GIF)});
    assert!(vet(&Caller::Plugin, &mut ok).is_ok());
}

#[test]
fn a_plugin_reads_the_frames_and_makes_the_boards_with_commands_it_may_send() {
    let mut l = Live::open(scratch("frames").join("m.sketchcraft"));
    let r = l.exec_as(&Caller::Plugin, &json!({"cmd": "gif_frames", "data": b64(GIF)}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!((r["width"].as_u64(), r["height"].as_u64()), (Some(120), Some(90)));
    let frames = r["frames"].as_array().unwrap();
    assert_eq!(frames.len(), 10);
    assert_eq!(frames[4]["delay_ms"], 200);
    let png = frames[0]["data"].as_str().unwrap();
    assert!(png.starts_with("data:image/png;base64,"));
    // what the plugin does with a frame, as a plugin
    let g = l.exec_as(&Caller::Plugin, &json!({"cmd": "begin_group", "name": "Frame 1 board (100 ms)"}));
    let gid = g["group"].as_u64().unwrap();
    for c in [
        json!({"cmd": "polygon", "points": [[-1, 0, 0], [1, 0, 0], [1, 0, 1.5], [-1, 0, 1.5]]}),
        json!({"cmd": "end_group"}),
        json!({"cmd": "texture", "name": "Flipbook 1", "data": png, "width": 2.0, "height": 1.5, "project": [0, 1, 0], "origin": [-1, 0, 0]}),
        json!({"cmd": "paint", "ids": [gid], "material": "Flipbook 1"}),
        json!({"cmd": "opacity", "material": "Flipbook 1", "value": 0.5}),
        json!({"cmd": "tag", "ids": [gid], "tag": "Board 1"}),
        json!({"cmd": "lock", "ids": [gid]}),
    ] {
        let r = l.exec_as(&Caller::Plugin, &c);
        assert_eq!(r["ok"], true, "{c} -> {r}");
    }
    // it is no flipbook export, and not a file
    let r = l.exec_as(&Caller::Plugin, &json!({"cmd": "flipbook_export", "path": scratch("nope").join("a.gif"), "frames": [{"show": []}]}));
    assert_eq!(r["ok"], false);
}

#[test]
fn bad_gifs_are_refused_with_a_reason() {
    let mut l = Live::open(scratch("bad").join("m.sketchcraft"));
    for data in [b64(b"not a gif at all, just some text"), b64(&GIF[..300]), "!!!not base64".to_string()] {
        let r = l.exec_as(&Caller::Plugin, &json!({"cmd": "gif_frames", "data": data}));
        assert_eq!(r["ok"], false, "{r}");
        assert!(!r["error"].as_str().unwrap_or("").is_empty());
    }
}

fn two_frame_model(l: &mut Live) {
    // a red square in frame 1, a blue one in frame 2, frame 3 left with nothing traced
    for (name, tag, x, color) in [("Frame 1", "Frame 1", -1.0, [1.0, 0.0, 0.0]), ("Frame 2", "Frame 2", 1.0, [0.0, 0.0, 1.0])] {
        let g = l.exec_as(&Caller::Ui, &json!({"cmd": "begin_group", "name": name}));
        let gid = g["group"].as_u64().unwrap();
        l.exec_as(&Caller::Ui, &json!({"cmd": "polygon", "points": [[x - 0.5, 0, 0], [x + 0.5, 0, 0], [x + 0.5, 0, 1], [x - 0.5, 0, 1]]}));
        l.exec_as(&Caller::Ui, &json!({"cmd": "end_group"}));
        l.exec_as(&Caller::Ui, &json!({"cmd": "paint", "ids": [gid], "color": color}));
        l.exec_as(&Caller::Ui, &json!({"cmd": "tag", "ids": [gid], "tag": tag}));
    }
}

fn export(l: &mut Live, path: &PathBuf, extra: Value) -> Value {
    let mut c = json!({"cmd": "flipbook_export", "path": path, "hide": ["Frame 1", "Frame 2", "Frame 3"], "width": 160, "height": 120, "view": "front", "grid": false,
        "frames": [{"show": ["Frame 1"], "delay_ms": 100}, {"show": ["Frame 2"], "delay_ms": 300}, {"show": ["Frame 3"], "delay_ms": 100}]});
    for (k, v) in extra.as_object().unwrap() {
        c[k] = v.clone();
    }
    l.exec_as(&Caller::Ui, &c)
}

#[test]
fn a_gif_has_each_frame_at_its_own_timing_and_an_empty_frame_is_still_a_frame() {
    use image::codecs::gif::GifDecoder;
    use image::AnimationDecoder;
    let dir = scratch("gif");
    let mut l = Live::open(dir.join("m.sketchcraft"));
    two_frame_model(&mut l);
    let out = dir.join("t.gif");
    let r = export(&mut l, &out, json!({}));
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["frames"], 3);
    let bytes = std::fs::read(&out).unwrap();
    assert!(bytes.starts_with(b"GIF89a"));
    let frames: Vec<_> = GifDecoder::new(std::io::Cursor::new(&bytes)).unwrap().into_frames().collect::<Result<_, _>>().unwrap();
    assert_eq!(frames.len(), 3);
    let ms: Vec<u32> = frames.iter().map(|f| f.delay().numer_denom_ms()).map(|(n, d)| n / d).collect();
    assert_eq!(ms, vec![100, 300, 100]);
    // frame 1 has red in it, frame 2 blue, frame 3 neither
    let tint = |i: usize, red: bool| frames[i].buffer().pixels().filter(|p| if red { p[0] > 180 && p[1] < 90 && p[2] < 90 } else { p[2] > 180 && p[0] < 90 && p[1] < 90 }).count();
    assert!(tint(0, true) > 100 && tint(0, false) == 0, "frame 1: {} red {} blue", tint(0, true), tint(0, false));
    assert!(tint(1, false) > 100 && tint(1, true) == 0, "frame 2");
    assert!(tint(2, true) == 0 && tint(2, false) == 0, "frame 3 is empty but still there");
}

#[test]
fn a_typed_rate_overrides_the_delays() {
    use image::codecs::gif::GifDecoder;
    use image::AnimationDecoder;
    let dir = scratch("fps");
    let mut l = Live::open(dir.join("m.sketchcraft"));
    two_frame_model(&mut l);
    let out = dir.join("t.gif");
    assert_eq!(export(&mut l, &out, json!({"fps": 10.0}))["ok"], true);
    let bytes = std::fs::read(&out).unwrap();
    let ms: Vec<u32> = GifDecoder::new(std::io::Cursor::new(&bytes)).unwrap().into_frames().map(|f| f.unwrap().delay().numer_denom_ms()).map(|(n, d)| n / d).collect();
    assert_eq!(ms, vec![100, 100, 100]);
}

#[test]
fn an_mp4_plays_at_the_right_speed_when_ffmpeg_is_there() {
    if std::process::Command::new("ffmpeg").arg("-version").output().is_err() {
        eprintln!("no ffmpeg: skipped");
        return;
    }
    let dir = scratch("mp4");
    let mut l = Live::open(dir.join("m.sketchcraft"));
    two_frame_model(&mut l);
    let out = dir.join("t.mp4");
    // typed 5 fps: 3 frames, 0.6 s
    let r = export(&mut l, &out, json!({"fps": 5.0}));
    assert_eq!(r["ok"], true, "{r}");
    let secs = duration(&out);
    assert!((secs - 0.6).abs() < 0.12, "{secs}");
    // the GIF's own timing (100 + 300 + 100 ms): 0.5 s
    let out2 = dir.join("t2.mp4");
    assert_eq!(export(&mut l, &out2, json!({}))["ok"], true);
    let secs = duration(&out2);
    assert!((secs - 0.5).abs() < 0.12, "{secs}");
}

fn duration(p: &PathBuf) -> f64 {
    let o = std::process::Command::new("ffprobe").args(["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0"]).arg(p).output();
    match o {
        Ok(o) => String::from_utf8_lossy(&o.stdout).trim().parse().unwrap_or(0.0),
        Err(_) => 0.0,
    }
}

#[test]
fn the_export_has_its_own_limits_and_formats() {
    let dir = scratch("limits");
    let mut l = Live::open(dir.join("m.sketchcraft"));
    let many: Vec<Value> = (0..241).map(|_| json!({"show": []})).collect();
    let r = export(&mut l, &dir.join("a.gif"), json!({"frames": many}));
    assert_eq!(r["ok"], false);
    assert!(r["error"].as_str().unwrap().contains("the most is 240"), "{r}");
    assert_eq!(export(&mut l, &dir.join("a.avi"), json!({}))["ok"], false);
    assert_eq!(export(&mut l, &dir.join("a.gif"), json!({"frames": []}))["ok"], false);
    assert!(!dir.join("a.gif").exists() && !dir.join("a.avi").exists());
}
