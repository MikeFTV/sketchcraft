// SketchCraft's WebAssembly engine, loaded in Node through the /try page's own wrapper (app/src/wasmengine.ts and its
// in-memory WASI, app/src/wasi.ts), so what runs here is what runs in the page. Needs Node's TypeScript stripping:
//   node --experimental-strip-types my-script.mjs
//   import { load } from './engine-node.mjs'; const e = await load(path); await e.exec({cmd: 'rect', ...}); e.scene();
import fs from 'node:fs';
import { WasmEngine } from '../../app/src/wasmengine.ts';

export async function load(file) {
  return WasmEngine.create(await WebAssembly.compile(fs.readFileSync(file)));
}
