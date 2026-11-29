// A small WASI (preview 1) for SketchCraft's engine in a browser tab (the /try page): an in-memory file system, the
// clock and random numbers, and the engine's log lines to the console. Only what the engine imports is here
// (web/src/lib.rs); anything else answers "not supported". Files live as long as the tab; the page takes what a save
// or an export wrote out of /downloads and hands it to the browser to download.

type Dir = { kind: "dir"; children: Map<string, Node>; mtime: number };
type File = { kind: "file"; data: Uint8Array; size: number; mtime: number };
type Node = Dir | File;
type Open = { node: Node; path: string; pos: number; append: boolean };

const E = { SUCCESS: 0, BADF: 8, EXIST: 20, INVAL: 28, ISDIR: 31, NOENT: 44, NOSYS: 52, NOTDIR: 54, NOTEMPTY: 55 } as const;
const FT = { CHAR: 2, DIR: 3, FILE: 4 } as const;
const now = () => BigInt(Math.round(Date.now())) * 1_000_000n;

/** Thrown by proc_exit: the engine asked to stop. */
export class WasiExit extends Error {
  code: number;
  constructor(code: number) {
    super(`exit ${code}`);
    this.code = code;
  }
}

export class MemFs {
  root: Dir = { kind: "dir", children: new Map(), mtime: Date.now() };

  /** the node at an absolute path, or null */
  get(path: string): Node | null {
    let n: Node = this.root;
    for (const part of split(path)) {
      if (n.kind !== "dir") return null;
      const c = n.children.get(part);
      if (!c) return null;
      n = c;
    }
    return n;
  }
  /** the parent folder of a path and the last name in it */
  parent(path: string): { dir: Dir; name: string } | null {
    const parts = split(path);
    const name = parts.pop();
    if (!name) return null;
    const d = this.get("/" + parts.join("/"));
    return d && d.kind === "dir" ? { dir: d, name } : null;
  }
  mkdirs(path: string): Dir {
    let n: Dir = this.root;
    for (const part of split(path)) {
      let c = n.children.get(part);
      if (!c) n.children.set(part, (c = { kind: "dir", children: new Map(), mtime: Date.now() }));
      if (c.kind !== "dir") throw new Error(`${part} is a file`);
      n = c;
    }
    return n;
  }
  write(path: string, data: Uint8Array) {
    const p = split(path);
    const name = p.pop()!;
    this.mkdirs("/" + p.join("/")).children.set(name, { kind: "file", data, size: data.length, mtime: Date.now() });
  }
  read(path: string): Uint8Array | null {
    const n = this.get(path);
    return n && n.kind === "file" ? n.data.subarray(0, n.size) : null;
  }
  /** every file under a folder, with its path */
  files(path: string): { path: string; data: Uint8Array; mtime: number }[] {
    const out: { path: string; data: Uint8Array; mtime: number }[] = [];
    const walk = (n: Node, at: string) => {
      if (n.kind === "file") out.push({ path: at, data: n.data.subarray(0, n.size), mtime: n.mtime });
      else for (const [k, c] of n.children) walk(c, `${at}/${k}`);
    };
    const n = this.get(path);
    if (n) walk(n, path.replace(/\/$/, ""));
    return out;
  }
  remove(path: string) {
    const p = this.parent(path);
    p?.dir.children.delete(p.name);
  }
}

/** a path's parts, with "." and ".." worked out */
function split(path: string): string[] {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out;
}

/**
 * The WASI imports, over `fs`. `memory` is set once the module is made (imports come before memory exists).
 * `log` gets each line the engine prints.
 */
export function wasi(fs: MemFs, env: Record<string, string>, log: (line: string) => void) {
  let memory: WebAssembly.Memory | null = null;
  const fds = new Map<number, Open>();
  // fd 3: the root folder, the one place files are opened from
  fds.set(3, { node: fs.root, path: "/", pos: 0, append: false });
  let nextFd = 4;
  const out: Record<number, string> = { 1: "", 2: "" };
  const dec = new TextDecoder();
  const enc = new TextEncoder();

  const view = () => new DataView(memory!.buffer);
  const bytes = () => new Uint8Array(memory!.buffer);
  const str = (p: number, n: number) => dec.decode(bytes().subarray(p, p + n));
  const join = (dirfd: number, p: number, n: number) => {
    const base = fds.get(dirfd);
    if (!base) return null;
    const rel = str(p, n);
    return rel.startsWith("/") ? rel : `${base.path.replace(/\/$/, "")}/${rel}`;
  };
  const statInto = (n: Node, ptr: number) => {
    const v = view();
    for (let i = 0; i < 64; i += 8) v.setBigUint64(ptr + i, 0n, true);
    v.setUint8(ptr + 16, n.kind === "dir" ? FT.DIR : FT.FILE);
    v.setBigUint64(ptr + 24, 1n, true);
    v.setBigUint64(ptr + 32, BigInt(n.kind === "file" ? n.size : 0), true);
    const t = BigInt(n.mtime) * 1_000_000n;
    v.setBigUint64(ptr + 40, t, true);
    v.setBigUint64(ptr + 48, t, true);
    v.setBigUint64(ptr + 56, t, true);
  };
  /** make room in a file for `end` bytes */
  const grow = (f: File, end: number) => {
    if (end <= f.data.length) return;
    const d = new Uint8Array(Math.max(end, f.data.length * 2, 256));
    d.set(f.data.subarray(0, f.size));
    f.data = d;
  };

  const imports = {
    args_get: () => E.SUCCESS,
    args_sizes_get: (count: number, size: number) => {
      view().setUint32(count, 0, true);
      view().setUint32(size, 0, true);
      return E.SUCCESS;
    },
    environ_sizes_get: (count: number, size: number) => {
      const items = Object.entries(env).map(([k, v]) => enc.encode(`${k}=${v}\0`));
      view().setUint32(count, items.length, true);
      view().setUint32(size, items.reduce((s, b) => s + b.length, 0), true);
      return E.SUCCESS;
    },
    environ_get: (ptrs: number, buf: number) => {
      let at = buf;
      Object.entries(env).forEach(([k, v], i) => {
        const b = enc.encode(`${k}=${v}\0`);
        view().setUint32(ptrs + i * 4, at, true);
        bytes().set(b, at);
        at += b.length;
      });
      return E.SUCCESS;
    },
    clock_time_get: (id: number, _precision: bigint, ptr: number) => {
      const t = id === 0 ? now() : BigInt(Math.round(performance.now() * 1_000_000));
      view().setBigUint64(ptr, t, true);
      return E.SUCCESS;
    },
    clock_res_get: (_id: number, ptr: number) => {
      view().setBigUint64(ptr, 1000n, true);
      return E.SUCCESS;
    },
    random_get: (ptr: number, len: number) => {
      for (let i = 0; i < len; i += 65536) crypto.getRandomValues(bytes().subarray(ptr + i, ptr + Math.min(len, i + 65536)));
      return E.SUCCESS;
    },
    sched_yield: () => E.SUCCESS,
    proc_exit: (code: number) => {
      throw new WasiExit(code);
    },
    fd_close: (fd: number) => (fds.delete(fd) ? E.SUCCESS : fd <= 2 ? E.SUCCESS : E.BADF),
    fd_sync: () => E.SUCCESS,
    fd_fdstat_get: (fd: number, ptr: number) => {
      const o = fds.get(fd);
      if (!o && fd > 2) return E.BADF;
      const v = view();
      v.setUint8(ptr, !o ? FT.CHAR : o.node.kind === "dir" ? FT.DIR : FT.FILE);
      v.setUint16(ptr + 2, o?.append ? 1 : 0, true);
      v.setBigUint64(ptr + 8, 0xffffffffffffffffn, true);
      v.setBigUint64(ptr + 16, 0xffffffffffffffffn, true);
      return E.SUCCESS;
    },
    fd_filestat_get: (fd: number, ptr: number) => {
      const o = fds.get(fd);
      if (!o) return E.BADF;
      statInto(o.node, ptr);
      return E.SUCCESS;
    },
    fd_filestat_set_size: (fd: number, size: bigint) => {
      const o = fds.get(fd);
      if (!o || o.node.kind !== "file") return E.BADF;
      grow(o.node, Number(size));
      o.node.size = Number(size);
      return E.SUCCESS;
    },
    fd_prestat_get: (fd: number, ptr: number) => {
      if (fd !== 3) return E.BADF;
      view().setUint8(ptr, 0);
      view().setUint32(ptr + 4, 1, true);
      return E.SUCCESS;
    },
    fd_prestat_dir_name: (fd: number, ptr: number, len: number) => {
      if (fd !== 3) return E.BADF;
      bytes().set(enc.encode("/").subarray(0, len), ptr);
      return E.SUCCESS;
    },
    fd_read: (fd: number, iovs: number, n: number, nread: number) => {
      const o = fds.get(fd);
      let total = 0;
      if (o && o.node.kind === "dir") return E.ISDIR;
      for (let i = 0; i < n; i++) {
        const p = view().getUint32(iovs + i * 8, true);
        const len = view().getUint32(iovs + i * 8 + 4, true);
        if (!o) break; // stdin: nothing
        const f = o.node as File;
        const take = Math.max(0, Math.min(len, f.size - o.pos));
        bytes().set(f.data.subarray(o.pos, o.pos + take), p);
        o.pos += take;
        total += take;
        if (take < len) break;
      }
      view().setUint32(nread, total, true);
      return E.SUCCESS;
    },
    fd_write: (fd: number, iovs: number, n: number, nwritten: number) => {
      let total = 0;
      const o = fds.get(fd);
      if (o && o.node.kind === "dir") return E.ISDIR;
      for (let i = 0; i < n; i++) {
        const p = view().getUint32(iovs + i * 8, true);
        const len = view().getUint32(iovs + i * 8 + 4, true);
        const chunk = bytes().slice(p, p + len);
        if (fd === 1 || fd === 2) {
          out[fd] += dec.decode(chunk);
          const lines = out[fd].split("\n");
          out[fd] = lines.pop() ?? "";
          for (const l of lines) log(l);
        } else if (o) {
          const f = o.node as File;
          if (o.append) o.pos = f.size;
          grow(f, o.pos + len);
          f.data.set(chunk, o.pos);
          o.pos += len;
          f.size = Math.max(f.size, o.pos);
          f.mtime = Date.now();
        } else return E.BADF;
        total += len;
      }
      view().setUint32(nwritten, total, true);
      return E.SUCCESS;
    },
    fd_seek: (fd: number, offset: bigint, whence: number, newOffset: number) => {
      const o = fds.get(fd);
      if (!o) return E.BADF;
      const size = o.node.kind === "file" ? o.node.size : 0;
      const base = whence === 0 ? 0 : whence === 1 ? o.pos : size;
      const at = base + Number(offset);
      if (at < 0) return E.INVAL;
      o.pos = at;
      view().setBigUint64(newOffset, BigInt(at), true);
      return E.SUCCESS;
    },
    fd_tell: (fd: number, ptr: number) => {
      const o = fds.get(fd);
      if (!o) return E.BADF;
      view().setBigUint64(ptr, BigInt(o.pos), true);
      return E.SUCCESS;
    },
    fd_readdir: (fd: number, buf: number, len: number, cookie: bigint, used: number) => {
      const o = fds.get(fd);
      if (!o || o.node.kind !== "dir") return E.NOTDIR;
      const names = [...o.node.children.keys()];
      let at = 0;
      for (let i = Number(cookie); i < names.length && at < len; i++) {
        const name = enc.encode(names[i]);
        const ent = new Uint8Array(24 + name.length);
        const dv = new DataView(ent.buffer);
        dv.setBigUint64(0, BigInt(i + 1), true);
        dv.setBigUint64(8, BigInt(i + 1), true);
        dv.setUint32(16, name.length, true);
        dv.setUint8(20, o.node.children.get(names[i])!.kind === "dir" ? FT.DIR : FT.FILE);
        ent.set(name, 24);
        const take = Math.min(ent.length, len - at);
        bytes().set(ent.subarray(0, take), buf + at);
        at += take;
      }
      view().setUint32(used, at, true);
      return E.SUCCESS;
    },
    path_open: (dirfd: number, _dirflags: number, p: number, n: number, oflags: number, _rb: bigint, _ri: bigint, fdflags: number, fdPtr: number) => {
      const path = join(dirfd, p, n);
      if (path == null) return E.BADF;
      let node = fs.get(path);
      const creat = oflags & 1, directory = oflags & 2, excl = oflags & 4, trunc = oflags & 8;
      if (node && excl && creat) return E.EXIST;
      if (!node) {
        if (!creat) return E.NOENT;
        const par = fs.parent(path);
        if (!par) return E.NOENT;
        node = { kind: "file", data: new Uint8Array(0), size: 0, mtime: Date.now() };
        par.dir.children.set(par.name, node);
      }
      if (directory && node.kind !== "dir") return E.NOTDIR;
      if (node.kind === "file" && trunc) {
        node.size = 0;
        node.mtime = Date.now();
      }
      const fd = nextFd++;
      fds.set(fd, { node, path: "/" + split(path).join("/"), pos: 0, append: !!(fdflags & 1) });
      view().setUint32(fdPtr, fd, true);
      return E.SUCCESS;
    },
    path_filestat_get: (dirfd: number, _flags: number, p: number, n: number, ptr: number) => {
      const path = join(dirfd, p, n);
      const node = path == null ? null : fs.get(path);
      if (!node) return E.NOENT;
      statInto(node, ptr);
      return E.SUCCESS;
    },
    path_filestat_set_times: () => E.SUCCESS,
    path_create_directory: (dirfd: number, p: number, n: number) => {
      const path = join(dirfd, p, n);
      if (path == null) return E.BADF;
      if (fs.get(path)) return E.EXIST;
      const par = fs.parent(path);
      if (!par) return E.NOENT;
      par.dir.children.set(par.name, { kind: "dir", children: new Map(), mtime: Date.now() });
      return E.SUCCESS;
    },
    path_remove_directory: (dirfd: number, p: number, n: number) => {
      const path = join(dirfd, p, n);
      const node = path == null ? null : fs.get(path);
      if (!node) return E.NOENT;
      if (node.kind !== "dir") return E.NOTDIR;
      if (node.children.size) return E.NOTEMPTY;
      fs.remove(path!);
      return E.SUCCESS;
    },
    path_unlink_file: (dirfd: number, p: number, n: number) => {
      const path = join(dirfd, p, n);
      const node = path == null ? null : fs.get(path);
      if (!node) return E.NOENT;
      if (node.kind === "dir") return E.ISDIR;
      fs.remove(path!);
      return E.SUCCESS;
    },
    path_rename: (fd1: number, p1: number, n1: number, fd2: number, p2: number, n2: number) => {
      const from = join(fd1, p1, n1), to = join(fd2, p2, n2);
      if (from == null || to == null) return E.BADF;
      const node = fs.get(from);
      if (!node) return E.NOENT;
      const par = fs.parent(to);
      if (!par) return E.NOENT;
      fs.remove(from);
      par.dir.children.set(par.name, node);
      return E.SUCCESS;
    },
    path_readlink: () => E.INVAL,
    path_symlink: () => E.NOSYS,
    path_link: () => E.NOSYS,
    poll_oneoff: () => E.NOSYS,
    sock_accept: () => E.NOSYS,
    sock_recv: () => E.NOSYS,
    sock_send: () => E.NOSYS,
    sock_shutdown: () => E.NOSYS,
    proc_raise: () => E.NOSYS,
    fd_advise: () => E.SUCCESS,
    fd_allocate: () => E.SUCCESS,
    fd_datasync: () => E.SUCCESS,
    fd_fdstat_set_flags: () => E.SUCCESS,
    fd_fdstat_set_rights: () => E.SUCCESS,
    fd_filestat_set_times: () => E.SUCCESS,
    fd_pread: () => E.NOSYS,
    fd_pwrite: () => E.NOSYS,
    fd_renumber: () => E.NOSYS,
  };
  return {
    imports,
    setMemory: (m: WebAssembly.Memory) => {
      memory = m;
    },
  };
}
