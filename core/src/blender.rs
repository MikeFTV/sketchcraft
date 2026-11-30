//! One-click render with Blender (#318): write the model as .glb with the camera and sun beside it, run Blender in the
//! background with `blender_render.py` (Cycles), and hand back the PNG.
//!
//! The render is a job that runs while the app goes on: `render_blender` starts it, `blender_status` reports how far it
//! got (Cycles' "Sample n/m" lines) and the picture when it's done, `blender_stop` ends it. One job at a time.
//!
//! These commands start a program on the person's computer, so they're the person's own (never a plugin's or an
//! agent's: see `policy`).

use anyhow::{anyhow, bail, Context, Result};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

/// The script Blender runs; it ships inside the app and is written next to the model each time.
pub const SCRIPT: &str = include_str!("blender_render.py");

/// Where Blender usually is, newest first where there can be several.
fn candidates() -> Vec<PathBuf> {
    let mut out = vec![];
    if let Some(p) = std::env::var_os("SKETCHCRAFT_BLENDER") {
        out.push(PathBuf::from(p));
    }
    if cfg!(target_os = "macos") {
        out.push("/Applications/Blender.app/Contents/MacOS/Blender".into());
        if let Some(h) = std::env::var_os("HOME") {
            out.push(Path::new(&h).join("Applications/Blender.app/Contents/MacOS/Blender"));
        }
    } else if cfg!(target_os = "windows") {
        for root in [std::env::var_os("ProgramFiles"), std::env::var_os("ProgramFiles(x86)")].into_iter().flatten() {
            let base = Path::new(&root).join("Blender Foundation");
            if let Ok(rd) = std::fs::read_dir(&base) {
                let mut dirs: Vec<PathBuf> = rd.flatten().map(|e| e.path()).filter(|p| p.join("blender.exe").is_file()).collect();
                // "Blender 4.5" after "Blender 4.2": newest first
                dirs.sort_by_key(|p| std::cmp::Reverse(version_key(&p.to_string_lossy())));
                out.extend(dirs.into_iter().map(|d| d.join("blender.exe")));
            }
        }
    } else {
        for d in ["/usr/bin/blender", "/usr/local/bin/blender", "/snap/bin/blender", "/var/lib/flatpak/exports/bin/org.blender.Blender"] {
            out.push(d.into());
        }
    }
    // on the PATH
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            out.push(dir.join(if cfg!(target_os = "windows") { "blender.exe" } else { "blender" }));
        }
    }
    out
}

fn version_key(s: &str) -> Vec<u32> {
    s.split(|c: char| !c.is_ascii_digit()).filter_map(|x| x.parse().ok()).collect()
}

/// The Blender to use: the one given (it must exist), else the first found in the usual places.
pub fn find(given: Option<&str>) -> Option<PathBuf> {
    if let Some(g) = given.filter(|g| !g.trim().is_empty()) {
        let p = PathBuf::from(g.trim());
        // a Blender.app picked in a file dialog means the program inside it
        let p = if p.extension().is_some_and(|e| e == "app") { p.join("Contents/MacOS/Blender") } else { p };
        return p.is_file().then_some(p);
    }
    candidates().into_iter().find(|p| p.is_file())
}

/// How far a render got.
#[derive(Default, Clone, Debug)]
pub struct Progress {
    pub sample: u32,
    pub samples: u32,
    /// what Blender is doing (its last "SKETCHCRAFT:" line)
    pub stage: String,
    /// the last lines it printed (for an error)
    pub tail: Vec<String>,
}

/// A render in progress (or finished, until the next one starts).
pub struct Job {
    child: Child,
    pub dir: PathBuf,
    pub png: PathBuf,
    pub blend: PathBuf,
    pub progress: Arc<Mutex<Progress>>,
    pub started: crate::clock::Instant,
    /// set once the process has ended: whether it went well
    pub ended: Option<Result<(), String>>,
}

impl Drop for Job {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// What `render_blender` hands the script (scene.json).
pub struct Setup<'a> {
    pub blender: &'a Path,
    pub model: &'a crate::model::Model,
    pub eye: [f64; 3],
    pub target: [f64; 3],
    pub fov: f64,
    pub sun: [f64; 3],
    pub width: u32,
    pub height: u32,
    pub samples: u32,
    pub extra: serde_json::Value,
}

/// Write the model, the scene and the script to a new folder, and start Blender on them.
pub fn start(s: Setup) -> Result<Job> {
    // a new folder only this user can open, with a name nobody can guess (the script put in it is run by Blender); it
    // is removed again if the start fails, and by the Job when the render is over
    let tmp = crate::safety::TempDir::new("sketchcraft-blender").with_context(|| "couldn't make a folder for the render")?;
    let dir = tmp.path().to_path_buf();
    let glb = dir.join("model.glb");
    let png = dir.join("render.png");
    let blend = dir.join("scene.blend");
    let script = dir.join("render.py");
    crate::export::write_glb(s.model, &glb.to_string_lossy())?;
    std::fs::write(&script, SCRIPT)?;
    let mut cfg = serde_json::json!({
        "glb": glb, "png": png, "blend": blend,
        "eye": s.eye, "target": s.target, "fov": s.fov, "sun": s.sun,
        "width": s.width, "height": s.height, "samples": s.samples,
    });
    if let (Some(o), Some(extra)) = (cfg.as_object_mut(), s.extra.as_object()) {
        for (k, v) in extra {
            o.insert(k.clone(), v.clone());
        }
    }
    let scene = dir.join("scene.json");
    std::fs::write(&scene, serde_json::to_vec_pretty(&cfg)?)?;
    let mut child = Command::new(s.blender)
        .arg("-b")
        .arg("--factory-startup")
        .arg("--python")
        .arg(&script)
        .arg("--")
        .arg(&scene)
        .current_dir(&dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .with_context(|| format!("couldn't start Blender ({})", s.blender.display()))?;
    let progress = Arc::new(Mutex::new(Progress { samples: s.samples, stage: "starting Blender".into(), ..Default::default() }));
    for out in [child.stdout.take().map(|o| Box::new(o) as Box<dyn std::io::Read + Send>), child.stderr.take().map(|o| Box::new(o) as Box<dyn std::io::Read + Send>)].into_iter().flatten() {
        let p = progress.clone();
        std::thread::spawn(move || {
            for_each_line(BufReader::new(out), MAX_LINE, |line| {
                let mut g = p.lock().unwrap_or_else(|e| e.into_inner());
                read_line(&mut g, line);
            });
        });
    }
    // the Job owns the folder from here (its Drop removes it)
    tmp.keep();
    Ok(Job { child, dir, png, blend, progress, started: crate::clock::Instant::now(), ended: None })
}

/// The most of one line of Blender's output that is kept (the rest of a longer line is read and dropped).
pub const MAX_LINE: usize = 8 * 1024;

/// Call `f` with each line of `r` (lossy UTF-8), keeping at most `cap` bytes of any one line: what is past that is
/// read and thrown away as it comes, so output with no line breaks takes no more memory than output with them.
pub fn for_each_line(mut r: impl std::io::BufRead, cap: usize, mut f: impl FnMut(&str)) {
    use std::io::Read;
    let mut buf: Vec<u8> = Vec::new();
    loop {
        buf.clear();
        let got = match (&mut r).take(cap as u64).read_until(b'\n', &mut buf) {
            Ok(n) => n,
            Err(_) => return,
        };
        if got == 0 {
            return;
        }
        if buf.last() == Some(&b'\n') {
            buf.pop();
            if buf.last() == Some(&b'\r') {
                buf.pop();
            }
        } else if buf.len() >= cap {
            // too long: drop the rest of this line
            loop {
                let (used, done) = match r.fill_buf() {
                    Ok([]) | Err(_) => (0, true),
                    Ok(chunk) => match chunk.iter().position(|&b| b == b'\n') {
                        Some(i) => (i + 1, true),
                        None => (chunk.len(), false),
                    },
                };
                r.consume(used);
                if done {
                    break;
                }
            }
        }
        f(&String::from_utf8_lossy(&buf));
    }
}

/// Take what a line of Blender's output says about progress.
pub fn read_line(p: &mut Progress, line: &str) {
    if let Some(rest) = line.strip_prefix("SKETCHCRAFT:") {
        p.stage = rest.trim().chars().take(200).collect();
    }
    // Cycles: "... | Sample 12/64"
    if let Some(i) = line.rfind("Sample ") {
        let t = &line[i + 7..];
        let num: String = t.chars().take_while(|c| c.is_ascii_digit() || *c == '/').collect();
        if let Some((a, b)) = num.split_once('/') {
            if let (Ok(a), Ok(b)) = (a.parse(), b.parse()) {
                p.sample = a;
                p.samples = b;
                p.stage = "rendering".into();
            }
        }
    }
    p.tail.push(line.chars().take(300).collect());
    if p.tail.len() > 12 {
        p.tail.remove(0);
    }
}

impl Job {
    /// Whether Blender is still going; once it has ended, whether it went well.
    pub fn poll(&mut self) -> Option<&Result<(), String>> {
        if self.ended.is_none() {
            match self.child.try_wait() {
                Ok(Some(status)) => {
                    let ok = status.success() && self.png.is_file();
                    self.ended = Some(if ok {
                        Ok(())
                    } else {
                        let tail = self.progress.lock().map(|p| p.tail.join("\n")).unwrap_or_default();
                        Err(format!("Blender stopped without a picture ({status}). Its last words:\n{tail}"))
                    });
                }
                Ok(None) => {}
                Err(e) => self.ended = Some(Err(format!("couldn't follow Blender: {e}"))),
            }
        }
        self.ended.as_ref()
    }

    pub fn stop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        if self.ended.is_none() {
            self.ended = Some(Err("stopped".into()));
        }
    }

    /// The finished picture as a data URL.
    pub fn image(&self) -> Result<String> {
        use base64::Engine as _;
        let bytes = std::fs::read(&self.png).map_err(|e| anyhow!("couldn't read the render: {e}"))?;
        Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
    }
}

/// Blender's version line ("Blender 4.5.3 LTS"), or why it can't be run.
pub fn version(blender: &Path) -> Result<String> {
    let out = Command::new(blender).arg("--version").stdin(Stdio::null()).output().with_context(|| format!("couldn't run {}", blender.display()))?;
    let text = String::from_utf8_lossy(&out.stdout);
    let first = text.lines().find(|l| l.trim_start().starts_with("Blender")).unwrap_or("").trim().to_string();
    if first.is_empty() {
        bail!("{} doesn't look like Blender", blender.display());
    }
    Ok(first)
}
