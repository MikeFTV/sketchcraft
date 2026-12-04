//! Android: save and export where the person chose (#418).
//!
//! The system file picker answers a Save with a `content://` URI, not a path, and the engine can only write paths. So
//! an export goes in three steps: the page asks for a staging file in the app's own cache (`export_stage`), the engine
//! writes it there like any export, and the page hands that file over (`export_deliver`), which copies its bytes into
//! the document the person just picked through Android's content resolver (the fs plugin, driven from here: the page is
//! given no fs permission). The page can name only a file this module staged and only a `content://` target, so it
//! gains no way to read or write other files.

// the commands below are Android's: the desktop program does not carry them (lib.rs); what is left there is what tests run
#![cfg_attr(not(mobile), allow(dead_code))]

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The files `export_stage` handed out that are still waiting to be delivered or dropped.
#[derive(Default)]
pub struct Staged(Mutex<HashSet<PathBuf>>);

/// The most exports that may wait to be delivered at once.
const MAX_STAGED: usize = 16;
const MAX_URI: usize = 4096;
const MAX_NAME: usize = 120;

/// Where staged files live inside the app's cache folder.
pub fn staging_root(cache: &Path) -> PathBuf {
    cache.join("exports")
}

/// A file name that cannot climb out of its folder: last component only, no control characters.
pub fn safe_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = last.chars().filter(|c| !c.is_control()).collect();
    let clean = clean.trim().trim_start_matches('.').to_string();
    let clean: String = clean.chars().take(MAX_NAME).collect();
    if clean.is_empty() { "export".to_string() } else { clean }
}

/// Only a document the system file picker answered with: a `content://` URI.
pub fn check_uri(uri: &str) -> Result<(), String> {
    if uri.len() > MAX_URI || uri.contains('\0') || !uri.starts_with("content://") || uri.len() == "content://".len() {
        return Err("that is not a place the system file picker gave".into());
    }
    Ok(())
}

/// Is `src` a file this module staged (and still inside the staging folder, with no links out)?
pub fn check_source(src: &Path, root: &Path, staged: &HashSet<PathBuf>) -> Result<PathBuf, String> {
    if !staged.contains(src) {
        return Err("that file was not staged for saving".into());
    }
    let real = src.canonicalize().map_err(|e| format!("the exported file is missing: {e}"))?;
    let root = root.canonicalize().map_err(|e| format!("the staging folder is missing: {e}"))?;
    if !real.starts_with(&root) || !real.is_file() {
        return Err("that file is not inside the staging folder".into());
    }
    Ok(real)
}

/// A staging path under `root`: a folder of its own per export, so two exports of one name never meet.
pub fn stage_path(root: &Path, id: u128, name: &str) -> PathBuf {
    root.join(format!("{id:x}")).join(safe_name(name))
}

/// Copy `src` into `out` and flush it; the number of bytes written.
pub fn copy_into(src: &Path, out: &mut impl std::io::Write) -> std::io::Result<u64> {
    let mut f = std::fs::File::open(src)?;
    let n = std::io::copy(&mut f, out)?;
    out.flush()?;
    Ok(n)
}

/// Drop a staged file and the folder it was staged in. Only a file that was staged is looked at, and only a folder
/// that is one of the staging folder's own (`root/<id>`) is removed: a path from the page that was never staged
/// changes nothing.
fn forget(staged: &Mutex<HashSet<PathBuf>>, root: &Path, src: &Path) {
    let was_staged = staged.lock().unwrap_or_else(|p| p.into_inner()).remove(src);
    if !was_staged {
        return;
    }
    if let Some(dir) = src.parent() {
        let plain = !dir.components().any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::CurDir));
        // the export's own folder (the engine may have put pictures beside the file)
        if plain && dir.parent() == Some(root) {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// Make the staging folder for one export and remember its file, unless too many are waiting.
pub fn stage(staged: &Mutex<HashSet<PathBuf>>, root: &Path, id: u128, name: &str) -> Result<PathBuf, String> {
    let path = stage_path(root, id, name);
    let mut set = staged.lock().unwrap_or_else(|p| p.into_inner());
    if set.len() >= MAX_STAGED {
        return Err("too many exports are waiting to be saved".into());
    }
    std::fs::create_dir_all(path.parent().ok_or("no folder")?).map_err(|e| e.to_string())?;
    set.insert(path.clone());
    Ok(path)
}

/// Clear what an earlier run left behind (it staged files and was closed before delivering them).
pub fn sweep(cache: &Path) {
    let _ = std::fs::remove_dir_all(staging_root(cache));
}

#[cfg(mobile)]
#[tauri::command]
pub fn export_stage(app: tauri::AppHandle, state: tauri::State<Staged>, name: String) -> Result<String, String> {
    use tauri::Manager;
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let id = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let path = stage(&state.0, &staging_root(&cache), id, &name)?;
    Ok(path.to_string_lossy().into_owned())
}

/// The export failed or was not wanted: drop the staged file.
#[cfg(mobile)]
#[tauri::command]
pub fn export_discard(app: tauri::AppHandle, state: tauri::State<Staged>, src: String) {
    use tauri::Manager;
    if let Ok(cache) = app.path().app_cache_dir() {
        forget(&state.0, &staging_root(&cache), Path::new(&src));
    }
}

/// Write the staged file into the document the person picked. Always drops the staged file afterwards.
#[cfg(mobile)]
#[tauri::command]
pub async fn export_deliver(app: tauri::AppHandle, state: tauri::State<'_, Staged>, src: String, uri: String) -> Result<u64, String> {
    use tauri::Manager;
    let src = PathBuf::from(src);
    let root = app.path().app_cache_dir().map(|c| staging_root(&c)).map_err(|e| e.to_string())?;
    let checked = (|| {
        check_uri(&uri)?;
        let staged = state.0.lock().unwrap_or_else(|p| p.into_inner());
        check_source(&src, &root, &staged)
    })();
    let result = match checked {
        Err(e) => Err(e),
        Ok(real) => {
            let handle = app.clone();
            tauri::async_runtime::spawn_blocking(move || write_uri(&handle, &real, &uri)).await.map_err(|e| e.to_string())?
        }
    };
    forget(&state.0, &root, &src);
    result
}

#[cfg(target_os = "android")]
fn write_uri(app: &tauri::AppHandle, src: &Path, uri: &str) -> Result<u64, String> {
    use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};
    let url = uri.parse::<tauri::Url>().map_err(|e| e.to_string())?;
    let mut opts = OpenOptions::new();
    opts.write(true).truncate(true);
    let mut out = app.fs().open(FilePath::Url(url), opts).map_err(|e| e.to_string())?;
    copy_into(src, &mut out).map_err(|e| e.to_string())
}

#[cfg(not(target_os = "android"))]
fn write_uri(_app: &tauri::AppHandle, _src: &Path, _uri: &str) -> Result<u64, String> {
    Err("saving to a document the system picker chose is for Android".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_content_uris_are_targets() {
        assert!(check_uri("content://com.android.externalstorage.documents/document/primary%3ADocuments%2Fa.sketchcraft").is_ok());
        for bad in ["", "content://", "file:///data/data/x/live.sketchcraft", "/sdcard/a.png", "http://x/y", "https://x/content://", "content://a\0b", "CONTENT://a/b"] {
            assert!(check_uri(bad).is_err(), "{bad:?}");
        }
        assert!(check_uri(&format!("content://{}", "a".repeat(5000))).is_err());
    }

    #[test]
    fn names_stay_in_their_folder() {
        assert_eq!(safe_name("House.sketchcraft"), "House.sketchcraft");
        assert_eq!(safe_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_name("..\\..\\x.png"), "x.png");
        assert_eq!(safe_name(".hidden"), "hidden");
        assert_eq!(safe_name("a\nb.png"), "ab.png");
        assert_eq!(safe_name(""), "export");
        assert_eq!(safe_name("dir/"), "export");
        assert!(safe_name(&"x".repeat(500)).len() <= MAX_NAME);
        let p = stage_path(Path::new("/c/exports"), 255, "../a.obj");
        assert_eq!(p, Path::new("/c/exports/ff/a.obj"));
    }

    fn scratch(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("sc-export-uri-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn only_staged_files_inside_the_staging_folder_are_sources() {
        let cache = scratch("src");
        let root = staging_root(&cache);
        let ok = stage_path(&root, 1, "a.stl");
        std::fs::create_dir_all(ok.parent().unwrap()).unwrap();
        std::fs::write(&ok, b"solid").unwrap();
        let mut staged = HashSet::new();
        // written but never staged: refused
        assert!(check_source(&ok, &root, &staged).is_err());
        staged.insert(ok.clone());
        assert!(check_source(&ok, &root, &staged).is_ok());
        // staged but not written yet: refused
        let missing = stage_path(&root, 2, "b.stl");
        staged.insert(missing.clone());
        assert!(check_source(&missing, &root, &staged).is_err());
        // a file outside the folder, even if someone got it into the set
        let outside = cache.join("secret.txt");
        std::fs::write(&outside, b"x").unwrap();
        staged.insert(outside.clone());
        assert!(check_source(&outside, &root, &staged).is_err());
        // a path that climbs out with ..
        let sneaky = root.join("1").join("..").join("..").join("secret.txt");
        staged.insert(sneaky.clone());
        assert!(check_source(&sneaky, &root, &staged).is_err());
        // a folder is not a file
        staged.insert(root.join("1"));
        assert!(check_source(&root.join("1"), &root, &staged).is_err());
        let _ = std::fs::remove_dir_all(&cache);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_out_of_the_staging_folder_is_refused() {
        let cache = scratch("link");
        let root = staging_root(&cache);
        let link = stage_path(&root, 3, "l.png");
        std::fs::create_dir_all(link.parent().unwrap()).unwrap();
        let target = cache.join("private.db");
        std::fs::write(&target, b"x").unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        let staged = HashSet::from([link.clone()]);
        assert!(check_source(&link, &root, &staged).is_err());
        let _ = std::fs::remove_dir_all(&cache);
    }

    #[test]
    fn delivery_copies_every_byte_and_forget_cleans_up() {
        let cache = scratch("copy");
        let root = staging_root(&cache);
        let p = stage_path(&root, 4, "m.sketchcraft");
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        let data: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
        std::fs::write(&p, &data).unwrap();
        let mut out = Vec::new();
        assert_eq!(copy_into(&p, &mut out).unwrap(), data.len() as u64);
        assert_eq!(out, data);
        let staged = Mutex::new(HashSet::from([p.clone()]));
        forget(&staged, &root, &p);
        assert!(!p.exists() && !p.parent().unwrap().exists() && staged.lock().unwrap().is_empty());
        sweep(&cache);
        assert!(!root.exists());
        let _ = std::fs::remove_dir_all(&cache);
    }

    #[test]
    fn a_path_that_was_never_staged_deletes_nothing() {
        let cache = scratch("forget");
        let root = staging_root(&cache);
        // somebody's own folder, named by the page
        let victim = cache.join("Documents").join("House");
        std::fs::create_dir_all(victim.join("sub")).unwrap();
        std::fs::write(victim.join("x"), b"x").unwrap();
        std::fs::write(victim.join("sub").join("doc.txt"), b"x").unwrap();
        let staged = Mutex::new(HashSet::new());
        forget(&staged, &root, &victim.join("x"));
        assert!(victim.join("sub").join("doc.txt").exists() && victim.join("x").exists());
        // staged, but not in a folder of the staging folder's own (an entry that climbs out, or a folder elsewhere)
        let climbing = root.join("1").join("..").join("..").join("Documents").join("House").join("x");
        staged.lock().unwrap().insert(climbing.clone());
        forget(&staged, &root, &climbing);
        assert!(victim.join("sub").join("doc.txt").exists(), "a path that climbs out is not removed");
        let elsewhere = victim.join("x");
        staged.lock().unwrap().insert(elsewhere.clone());
        forget(&staged, &root, &elsewhere);
        assert!(victim.join("sub").join("doc.txt").exists(), "a folder that is not the staging folder's own is not removed");
        // a staged one is removed with its folder, and nothing else
        let ok = stage(&staged, &root, 9, "a.stl").unwrap();
        let other = stage(&staged, &root, 10, "b.stl").unwrap();
        std::fs::write(&ok, b"solid").unwrap();
        forget(&staged, &root, &ok);
        assert!(!ok.parent().unwrap().exists() && other.parent().unwrap().exists());
        let _ = std::fs::remove_dir_all(&cache);
    }

    #[test]
    fn only_so_many_exports_wait_at_once() {
        let cache = scratch("cap");
        let root = staging_root(&cache);
        let staged = Mutex::new(HashSet::new());
        for i in 0..MAX_STAGED as u128 {
            assert!(stage(&staged, &root, i, "m.png").is_ok());
        }
        assert!(stage(&staged, &root, 99, "m.png").is_err());
        assert!(!root.join("63").exists(), "a refused one makes no folder");
        let _ = std::fs::remove_dir_all(&cache);
    }
}
