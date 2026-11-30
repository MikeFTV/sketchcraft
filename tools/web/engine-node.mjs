// SketchCraft's WebAssembly engine, loaded in Node: the same calls the /try page's worker makes (see app/src/wasmengine.ts).
//   import { load } from './engine-node.mjs'; const e = await load(path); e.exec({cmd: 'rect', ...}); e.scene();
import fs from 'node:fs';

export async function load(file) {
  const t0 = performance.now();
  let mem;
  const module = await WebAssembly.compile(fs.readFileSync(file));
  const imports = { sketchcraft: { now_ms: () => performance.now() - t0, epoch_ms: () => Date.now() } };
  // wasm-bindgen names, through zip's getrandom: only for encrypting a zip, which never happens (web/src/lib.rs)
  for (const i of WebAssembly.Module.imports(module)) {
    if (i.module === 'sketchcraft') continue;
    (imports[i.module] ??= {})[i.name] = () => {
      throw new Error(`SketchCraft's browser engine has no ${i.name}`);
    };
  }
  const instance = await WebAssembly.instantiate(module, imports);
  const x = instance.exports;
  mem = x.memory;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const read = (packed) => {
    const p = Number(BigInt.asUintN(64, packed) >> 32n);
    const n = Number(BigInt.asUintN(64, packed) & 0xffffffffn);
    const s = dec.decode(new Uint8Array(mem.buffer, p, n));
    x.sc_free(p, n);
    return JSON.parse(s);
  };
  const send = (obj) => {
    const b = enc.encode(JSON.stringify(obj));
    const p = x.sc_alloc(b.length);
    new Uint8Array(mem.buffer, p, b.length).set(b);
    return [p, b.length];
  };
  return {
    exec: (cmd, as = 'ui', plugin = null) => read(x.sc_exec(...send({ cmd, as, plugin }))),
    scene: () => read(x.sc_scene()),
    version: () => read(x.sc_version()),
  };
}
