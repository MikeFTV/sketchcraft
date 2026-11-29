//! Work split over threads, everywhere the engine runs. On a computer it is `std::thread::scope` and
//! `std::thread::Builder`. In a browser tab (WebAssembly, the /try page) there are no threads, so each piece of work
//! runs in turn, right where it is handed out: the same results, one core.

#[cfg(not(target_arch = "wasm32"))]
pub use std::thread::scope;

/// This program's process id, for names of temporary files; in a browser there is one engine per tab, so 1.
pub fn process_id() -> u32 {
    #[cfg(target_arch = "wasm32")]
    return 1;
    #[cfg(not(target_arch = "wasm32"))]
    std::process::id()
}

/// Run `f` on a thread with a big stack (deep recursion), and wait for it.
#[cfg(not(target_arch = "wasm32"))]
pub fn with_big_stack<T: Send + 'static>(stack: usize, f: impl FnOnce() -> T + Send + 'static) -> std::io::Result<std::thread::Result<T>> {
    Ok(std::thread::Builder::new().stack_size(stack).spawn(f)?.join())
}

/// Run `job` in the background (on a computer), or now (in a browser).
#[cfg(not(target_arch = "wasm32"))]
pub fn background(job: impl FnOnce() + Send + 'static) -> Option<std::thread::JoinHandle<()>> {
    Some(std::thread::spawn(job))
}

#[cfg(target_arch = "wasm32")]
mod web {
    use std::marker::PhantomData;

    /// Like `std::thread::Scope`: `spawn` runs the work at once.
    pub struct Scope<'scope, 'env: 'scope> {
        _p: PhantomData<(&'scope mut &'scope (), &'env mut &'env ())>,
    }

    /// Like `std::thread::ScopedJoinHandle`: the work is already done.
    pub struct Handle<T>(T);

    impl<T> Handle<T> {
        pub fn join(self) -> std::thread::Result<T> {
            Ok(self.0)
        }
    }

    impl<'scope, 'env> Scope<'scope, 'env> {
        pub fn spawn<F, T>(&'scope self, f: F) -> Handle<T>
        where
            F: FnOnce() -> T + Send + 'scope,
            T: Send + 'scope,
        {
            Handle(f())
        }
    }

    pub fn scope<'env, F, T>(f: F) -> T
    where
        F: for<'scope> FnOnce(&'scope Scope<'scope, 'env>) -> T,
    {
        let s = Scope { _p: PhantomData };
        f(&s)
    }

    pub fn with_big_stack<T: Send + 'static>(_stack: usize, f: impl FnOnce() -> T + Send + 'static) -> std::io::Result<std::thread::Result<T>> {
        Ok(Ok(f()))
    }

    pub fn background(job: impl FnOnce() + Send + 'static) -> Option<std::thread::JoinHandle<()>> {
        job();
        None
    }
}

#[cfg(target_arch = "wasm32")]
pub use web::{background, scope, with_big_stack};
