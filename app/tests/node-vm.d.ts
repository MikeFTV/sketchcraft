// The two node:vm calls tests/ruby.test.ts uses (the app has no @types/node).
declare module "node:vm" {
  export type Context = Record<string, unknown>;
  export function createContext(sandbox?: object): Context;
  export function runInContext(code: string, context: Context, options?: { timeout?: number }): unknown;
  const vm: { createContext: typeof createContext; runInContext: typeof runInContext };
  export default vm;
}
