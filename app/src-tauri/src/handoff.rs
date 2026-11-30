//! Single-instance hand-off (#377), std only. The first SketchCraft listens on a loopback port; a second launch
//! (double-clicking another .sketchcraft while the app is open) sends it the file and exits, instead of starting a
//! second engine on the same live file.
//!
//! The listener is a local endpoint that any program on the machine can reach, so its input is untrusted:
//!   * loopback only, and every message must carry a secret token that is in a file only this user can read;
//!   * messages are capped at 8 KiB and must arrive within a couple of seconds, one connection at a time;
//!   * the only thing a message can do is name an existing .sketchcraft file for the page to open with File > Open's
//!     own path (or ask for the window to come forward). Nothing is run, and nothing is read here.
//! A second launch that finds no file, a dead port, a wrong token or no answer just starts normally.

use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const MAGIC: &str = "SKETCHCRAFT-OPEN-1";
const MAX_MESSAGE: usize = 8 * 1024;
/// How long a client gets to send its message, in all.
const READ_BUDGET: Duration = Duration::from_millis(1500);
/// How long a second launch waits to connect and to hear back before it starts normally.
const CLIENT_BUDGET: Duration = Duration::from_millis(1500);
const FILE_NAME: &str = "instance.endpoint";

#[derive(Debug, PartialEq)]
pub enum Reject {
    Oversize,
    Malformed,
    BadToken,
    NotAModel,
}

/// What a valid message asks for.
#[derive(Debug, PartialEq)]
pub enum Request {
    /// Just bring the window forward (a second launch without a file).
    Focus,
    Open(PathBuf),
}

/// A per-user folder for the endpoint file: the runtime dir where there is one (Linux, cleared at logout), else the
/// app's per-user data folder.
pub fn endpoint_dir() -> Option<PathBuf> {
    const ID: &str = "com.jasonsutter.sketchcraft";
    let env = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from);
    if cfg!(windows) {
        return env("LOCALAPPDATA").map(|d| d.join(ID));
    }
    if cfg!(target_os = "macos") {
        return env("HOME").map(|h| h.join("Library/Application Support").join(ID));
    }
    env("XDG_RUNTIME_DIR").map(|d| d.join(ID)).or_else(|| env("XDG_DATA_HOME").or_else(|| env("HOME").map(|h| h.join(".local/share"))).map(|d| d.join(ID)))
}

/// The path a launch argument names, made absolute against the launching process's own working folder.
pub fn resolve(arg: &str, cwd: &Path) -> PathBuf {
    let p = Path::new(arg);
    if p.is_absolute() { p.to_path_buf() } else { cwd.join(p) }
}

pub fn encode(token: &str, request: Option<&Path>) -> String {
    format!("{MAGIC}\n{token}\n{}", request.map(|p| p.to_string_lossy().into_owned()).unwrap_or_default())
}

fn same_secret(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Check a received message against the token. Only an absolute path to an existing .sketchcraft file is accepted.
pub fn parse(msg: &[u8], token: &str) -> Result<Request, Reject> {
    if msg.len() > MAX_MESSAGE {
        return Err(Reject::Oversize);
    }
    let text = std::str::from_utf8(msg).map_err(|_| Reject::Malformed)?;
    let mut parts = text.splitn(3, '\n');
    if parts.next() != Some(MAGIC) {
        return Err(Reject::Malformed);
    }
    let (Some(sent), Some(path)) = (parts.next(), parts.next()) else { return Err(Reject::Malformed) };
    if !same_secret(sent.as_bytes(), token.as_bytes()) {
        return Err(Reject::BadToken);
    }
    if path.is_empty() {
        return Ok(Request::Focus);
    }
    let p = PathBuf::from(path);
    if path.contains('\0') || !p.is_absolute() || !crate::is_model_file(&p) {
        return Err(Reject::NotAModel);
    }
    Ok(Request::Open(p))
}

/// 256 bits the other programs on this machine can't guess: the OS's random source, else the hasher's random keys.
fn new_token() -> String {
    let mut bytes = [0u8; 32];
    let mut ok = false;
    #[cfg(unix)]
    if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
        ok = f.read_exact(&mut bytes).is_ok();
    }
    if !ok {
        use std::hash::{BuildHasher, Hasher};
        for (i, chunk) in bytes.chunks_mut(8).enumerate() {
            let mut h = std::collections::hash_map::RandomState::new().build_hasher();
            h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
            h.write_u32(std::process::id());
            h.write_usize(i);
            chunk.copy_from_slice(&h.finish().to_le_bytes());
        }
    }
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    let mut f = o.open(path)?;
    #[cfg(unix)]
    {
        // a file left by an earlier run may have wider permissions
        use std::os::unix::fs::PermissionsExt;
        f.set_permissions(std::fs::Permissions::from_mode(0o600))?;
    }
    f.write_all(text.as_bytes())
}

/// The running listener. Dropping it removes the endpoint file (if it is still this instance's).
pub struct Listener {
    file: PathBuf,
    token: String,
}

impl Listener {
    /// Remove the endpoint file, only if it still holds this instance's token.
    pub fn cleanup(&self) {
        if std::fs::read_to_string(&self.file).is_ok_and(|t| t.lines().nth(1) == Some(self.token.as_str())) {
            let _ = std::fs::remove_file(&self.file);
        }
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        self.cleanup();
    }
}

/// Listen for second launches. `on_request` runs on the listener's thread for each valid message. Returns None if the
/// endpoint can't be set up (the app then simply has no hand-off).
pub fn listen(dir: &Path, on_request: impl Fn(Request) + Send + 'static) -> Option<Listener> {
    std::fs::create_dir_all(dir).ok()?;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).ok()?;
    let port = listener.local_addr().ok()?.port();
    let token = new_token();
    let file = dir.join(FILE_NAME);
    // a stale file from a crash is simply replaced
    write_private(&file, &format!("{port}\n{token}\n")).ok()?;
    let tok = token.clone();
    std::thread::spawn(move || {
        for conn in listener.incoming() {
            let Ok(mut s) = conn else { continue };
            if !s.peer_addr().is_ok_and(|a| a.ip().is_loopback()) {
                continue;
            }
            // one connection at a time, each on a short clock
            let reply = match read_message(&mut s).and_then(|m| parse(&m, &tok)) {
                Ok(req) => {
                    on_request(req);
                    "OK"
                }
                Err(_) => "NO",
            };
            let _ = s.write_all(reply.as_bytes());
        }
    });
    Some(Listener { file, token })
}

fn read_message(s: &mut TcpStream) -> Result<Vec<u8>, Reject> {
    let start = Instant::now();
    let mut buf = Vec::new();
    let mut chunk = [0u8; 1024];
    loop {
        let left = READ_BUDGET.checked_sub(start.elapsed()).ok_or(Reject::Malformed)?;
        s.set_read_timeout(Some(left.max(Duration::from_millis(1)))).map_err(|_| Reject::Malformed)?;
        match s.read(&mut chunk) {
            Ok(0) => return Ok(buf),
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.len() > MAX_MESSAGE {
                    return Err(Reject::Oversize);
                }
            }
            Err(_) => return Err(Reject::Malformed),
        }
    }
}

/// A second launch: hand `request` (a file, or None to just focus) to the running instance. True when it answered OK,
/// and this process should exit. False for any failure, and this process starts normally.
pub fn forward(dir: &Path, request: Option<&Path>) -> bool {
    let go = || -> Option<bool> {
        let text = std::fs::read_to_string(dir.join(FILE_NAME)).ok()?;
        let mut lines = text.lines();
        let port: u16 = lines.next()?.trim().parse().ok()?;
        let token = lines.next()?.trim();
        if token.is_empty() || token.len() > 128 {
            return None;
        }
        let mut s = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), CLIENT_BUDGET).ok()?;
        s.set_write_timeout(Some(CLIENT_BUDGET)).ok()?;
        s.set_read_timeout(Some(CLIENT_BUDGET)).ok()?;
        s.write_all(encode(token, request).as_bytes()).ok()?;
        s.shutdown(std::net::Shutdown::Write).ok()?;
        let mut reply = String::new();
        s.take(16).read_to_string(&mut reply).ok()?;
        Some(reply == "OK")
    };
    go().unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("sc377-handoff-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_message_is_checked_before_anything_happens() {
        let d = scratch("parse");
        let model = d.join("m.sketchcraft");
        std::fs::write(&model, "x").unwrap();
        let txt = d.join("n.txt");
        std::fs::write(&txt, "x").unwrap();
        let t = "abc123";
        assert_eq!(parse(encode(t, Some(&model)).as_bytes(), t), Ok(Request::Open(model.clone())));
        assert_eq!(parse(encode(t, None).as_bytes(), t), Ok(Request::Focus));
        assert_eq!(parse(encode("other", Some(&model)).as_bytes(), t), Err(Reject::BadToken));
        assert_eq!(parse(encode("", Some(&model)).as_bytes(), t), Err(Reject::BadToken));
        assert_eq!(parse(encode(t, Some(&txt)).as_bytes(), t), Err(Reject::NotAModel));
        assert_eq!(parse(encode(t, Some(&d.join("gone.sketchcraft"))).as_bytes(), t), Err(Reject::NotAModel));
        assert_eq!(parse(encode(t, Some(&d)).as_bytes(), t), Err(Reject::NotAModel));
        assert_eq!(parse(format!("{MAGIC}\n{t}\nrel.sketchcraft").as_bytes(), t), Err(Reject::NotAModel));
        assert_eq!(parse(format!("{MAGIC}\n{t}\n{}\0", model.display()).as_bytes(), t), Err(Reject::NotAModel));
        assert_eq!(parse(b"hello", t), Err(Reject::Malformed));
        assert_eq!(parse(format!("{MAGIC}\n{t}").as_bytes(), t), Err(Reject::Malformed));
        assert_eq!(parse(&[0xff, 0xfe], t), Err(Reject::Malformed));
        let big = format!("{MAGIC}\n{t}\n{}", "a".repeat(MAX_MESSAGE));
        assert_eq!(parse(big.as_bytes(), t), Err(Reject::Oversize));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_relative_argument_is_resolved_against_the_second_launchs_folder() {
        let cwd = scratch("cwd");
        assert_eq!(resolve("a.sketchcraft", &cwd), cwd.join("a.sketchcraft"));
        assert_eq!(resolve("sub/a.sketchcraft", &cwd), cwd.join("sub/a.sketchcraft"));
        let abs = cwd.join("x.sketchcraft");
        assert_eq!(resolve(&abs.to_string_lossy(), Path::new("/elsewhere")), abs);
        std::fs::remove_dir_all(&cwd).unwrap();
    }

    #[test]
    fn the_secret_compare_needs_every_byte() {
        assert!(same_secret(b"abc", b"abc"));
        assert!(!same_secret(b"abc", b"abd"));
        assert!(!same_secret(b"abc", b"ab"));
        assert_ne!(new_token(), new_token());
        assert_eq!(new_token().len(), 64);
    }

    #[test]
    fn a_second_launch_reaches_the_first_over_loopback() {
        let d = scratch("roundtrip");
        let model = d.join("m.sketchcraft");
        std::fs::write(&model, "x").unwrap();
        let txt = d.join("n.txt");
        std::fs::write(&txt, "x").unwrap();
        // no listener yet: nothing to forward to, so the launch starts normally
        assert!(!forward(&d, Some(&model)));
        let (tx, rx) = mpsc::channel();
        let l = listen(&d, move |r| tx.send(r).unwrap()).expect("listens");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(d.join(FILE_NAME)).unwrap().permissions().mode() & 0o777, 0o600);
        }
        assert!(forward(&d, Some(&model)));
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), Request::Open(model.clone()));
        assert!(forward(&d, None));
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), Request::Focus);
        // a file that isn't a model is refused, and the launch falls back to starting normally
        assert!(!forward(&d, Some(&txt)));
        assert!(rx.recv_timeout(Duration::from_millis(200)).is_err());
        // a wrong token is refused (a program that guessed the port)
        let port: u16 = std::fs::read_to_string(d.join(FILE_NAME)).unwrap().lines().next().unwrap().parse().unwrap();
        let mut s = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        s.write_all(encode("wrong", Some(&model)).as_bytes()).unwrap();
        s.shutdown(std::net::Shutdown::Write).unwrap();
        let mut r = String::new();
        s.read_to_string(&mut r).unwrap();
        assert_eq!(r, "NO");
        // an oversize message is refused, and the listener still serves the next client
        let mut s = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        let _ = s.write_all(&vec![b'a'; 64 * 1024]);
        let _ = s.shutdown(std::net::Shutdown::Write);
        let mut r = String::new();
        let _ = s.read_to_string(&mut r);
        assert_ne!(r, "OK");
        assert!(forward(&d, Some(&model)));
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), Request::Open(model.clone()));
        assert!(rx.try_recv().is_err());
        // the file goes with the listener
        drop(l);
        assert!(!d.join(FILE_NAME).exists());
        assert!(!forward(&d, Some(&model)));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_stale_file_is_replaced_and_a_dead_port_falls_back() {
        let d = scratch("stale");
        let model = d.join("m.sketchcraft");
        std::fs::write(&model, "x").unwrap();
        // left by a crash: a port nobody listens on
        let dead = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap().port();
        std::fs::write(d.join(FILE_NAME), format!("{dead}\nstaletoken\n")).unwrap();
        assert!(!forward(&d, Some(&model)));
        std::fs::write(d.join(FILE_NAME), "garbage").unwrap();
        assert!(!forward(&d, Some(&model)));
        let (tx, rx) = mpsc::channel();
        let l = listen(&d, move |r| tx.send(r).unwrap()).unwrap();
        assert!(forward(&d, Some(&model)));
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), Request::Open(model));
        // an older instance's cleanup does not remove a newer instance's file
        let old = Listener { file: d.join(FILE_NAME), token: "not-mine".into() };
        drop(old);
        assert!(d.join(FILE_NAME).exists());
        drop(l);
        std::fs::remove_dir_all(&d).unwrap();
    }
}
