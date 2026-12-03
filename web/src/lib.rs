//! SketchCraft's engine in a browser tab (the /try page). The page loads this WebAssembly module in a worker and talks
//! to it the way the desktop app talks to the bridge: `exec` runs a command (JSON in, JSON out), `scene` is what the
//! view draws. The model lives in memory only; the page downloads it to keep it.
//!
//! Strings cross as bytes in the module's memory: the page asks `sc_alloc` for room, writes the JSON there and passes
//! (pointer, length); an answer comes back as one number, pointer << 32 | length, and the page hands it back with
//! `sc_free` once read. The module imports two clock functions from "sketchcraft" (see `sketchcraft::clock`). It also names a few
//! wasm-bindgen imports, through the zip library's random numbers (getrandom): they're only used to encrypt a zip,
//! which SketchCraft never does, so the page fills them with stand-ins that say so if they're ever called.

use serde_json::{json, Value};
use sketchcraft::commands::Engine;
use sketchcraft::live::Live;
use sketchcraft::policy::Caller;
use std::cell::RefCell;

thread_local! {
    static LIVE: RefCell<Option<Live>> = const { RefCell::new(None) };
}

fn with_live<T>(f: impl FnOnce(&mut Live) -> T) -> T {
    LIVE.with(|l| {
        let mut l = l.borrow_mut();
        f(l.get_or_insert_with(|| Live::memory(Engine::new())))
    })
}

/// Room for `len` bytes the page will write into.
#[no_mangle]
pub extern "C" fn sc_alloc(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// Give back bytes from `sc_alloc` or an answer.
///
/// # Safety
/// `ptr` and `len` must be exactly what `sc_alloc` (capacity `len`) or an answer handed out, and given back once.
#[no_mangle]
pub unsafe extern "C" fn sc_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        drop(Vec::from_raw_parts(ptr, 0, len.max(1)));
    }
}

fn answer(v: &Value) -> u64 {
    let mut b = v.to_string().into_bytes();
    b.shrink_to_fit();
    let (p, n) = (b.as_mut_ptr() as u64, b.len() as u64);
    // the capacity is the length after shrink_to_fit (or more for an empty one, which sc_free treats as 1)
    debug_assert!(b.capacity() == b.len() || b.is_empty());
    std::mem::forget(b);
    (p << 32) | n
}

/// Read the request the page wrote.
///
/// # Safety
/// `ptr`/`len` must be bytes the page wrote into room from `sc_alloc(len)`; they are given back here.
unsafe fn take(ptr: *mut u8, len: usize) -> Vec<u8> {
    Vec::from_raw_parts(ptr, len, len.max(1))
}

/// Run a command. The request is `{"cmd": {...}, "plugin": "name" | null, "as": "ui" | "plugin"}`.
///
/// # Safety
/// As `take`.
#[no_mangle]
pub unsafe extern "C" fn sc_exec(ptr: *mut u8, len: usize) -> u64 {
    let req: Value = match serde_json::from_slice(&take(ptr, len)) {
        Ok(v) => v,
        Err(e) => return answer(&json!({"ok": false, "error": format!("bad JSON: {e}")})),
    };
    let caller = if req["as"] == "plugin" { Caller::Plugin } else { Caller::Ui };
    let from = req["plugin"].as_str().map(|s| s.chars().take(80).collect::<String>());
    let out = with_live(|l| l.exec_as_from(&caller, &req["cmd"], from.as_deref()));
    answer(&out)
}

/// What the view draws.
#[no_mangle]
pub extern "C" fn sc_scene() -> u64 {
    answer(&with_live(|l| l.scene()))
}

/// What the view draws, as bytes: the big arrays as binary numbers (`sketchcraft::scene::Bulk::encode`), read and freed
/// like an answer (the page copies it out of the module's memory).
#[no_mangle]
pub extern "C" fn sc_scene_bin() -> u64 {
    sc_scene_bin_since(0)
}

/// The same, or only what changed since the scene numbered `since` (0: none held): see `Live::scene_binary_since` (#34).
#[no_mangle]
pub extern "C" fn sc_scene_bin_since(since: u64) -> u64 {
    let mut b = with_live(|l| l.scene_binary_since((since > 0).then_some(since)));
    b.shrink_to_fit();
    let (p, n) = (b.as_mut_ptr() as u64, b.len() as u64);
    std::mem::forget(b);
    (p << 32) | n
}

/// The version of the engine.
#[no_mangle]
pub extern "C" fn sc_version() -> u64 {
    answer(&json!(env!("CARGO_PKG_VERSION")))
}
