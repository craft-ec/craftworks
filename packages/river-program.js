// RIVER's ROOM PROGRAM on this page, a part of `river` (packages/river.js): found, run, and what it makes of a room's state.
export const start = async ctx => ({ fault, river, core, node, bytes }) => {
  const { Fault } = fault;
  // RIVER's ROOM PROGRAM, run as the node runs it, on bytes of this page alone: one import (its input buffer), nothing it
  // can reach. Read from a room that is at this version already: one of these, else River's official room (read, never joined).
  const programs = new Map(); // code hash → { code, call }
  async function program(code, owners) {
    if (programs.has(code)) return programs.get(code);
    const g = await river();
    for (const owner of new Set([...owners, g.official()])) {
      const id = g.room(owner, code);
      if (!(await node.whole(id, "River's room program"))) continue;
      const wasm = core.made_code(bytes(id));
      if (!wasm || g.code_hash(wasm) !== code) continue;
      const mod = await WebAssembly.compile(wasm);
      const odd = WebAssembly.Module.imports(mod).find(i => i.module !== "freenet_contract_io" || i.name !== "__frnt__fill_buffer");
      if (odd) throw new Fault("refused", "river: its room program", { message: `River's new room program needs ${odd.module}.${odd.name}: Craftworks needs an update to follow it` });
      const p = { code: wasm, call: runner(mod) };
      programs.set(code, p);
      return p;
    }
    return null;
  }
  // (freenet-stdlib's buffers: a call's inputs written whole, its answer a bincode result.)
  const runner = mod => async (fn, ...inputs) => {
    const { exports: x } = await WebAssembly.instantiate(mod, { freenet_contract_io: { __frnt__fill_buffer: () => 0 } });
    const ptrs = inputs.map(b => {
      const p = x.__frnt__initiate_buffer(b.length + 4);
      const v = new DataView(x.memory.buffer);
      const [start, end] = [Number(v.getBigInt64(Number(p), true)), Number(v.getBigInt64(Number(p) + 24, true))];
      v.setUint32(start, b.length, true);
      new Uint8Array(x.memory.buffer).set(b, start + 4);
      v.setUint32(end, b.length + 4, true);
      return BigInt(p);
    });
    const r = Number(x[fn](...ptrs));
    const v = new DataView(x.memory.buffer);
    const at = Number(v.getBigInt64(r, true));
    return new Uint8Array(x.memory.buffer.slice(at, at + v.getUint32(r + 12, true)));
  };
  const num = (n, big) => {
    const b = new Uint8Array(big ? 8 : 4);
    const v = new DataView(b.buffer);
    if (big) v.setBigUint64(0, BigInt(n), true);
    else v.setUint32(0, n, true);
    return b;
  };
  const joined = (...parts) => new Uint8Array(parts.flatMap(p => [...p]));
  const words = b => Array.from(b.slice(0, 300), c => (c > 31 && c < 127 ? String.fromCharCode(c) : " ")).join("").replace(/\s+/g, " ").trim();
  // WHAT THE PROGRAM MAKES of a state and what is given to it (`kind`: 0 a whole state, 1 a delta), its answer checked by it.
  async function made(p, params, state, kind, given, what) {
    const u = await p.call("update_state", params, state, joined(num(1, true), num(kind), num(given.length, true), given));
    if (u[0] !== 0 || u[4] !== 1) throw new Fault("refused", `river: ${what}`, { message: `River's room did not take ${what}: ${words(u)}` });
    const out = u.slice(13, 13 + Number(new DataView(u.buffer, u.byteOffset).getBigUint64(5, true)));
    const ok = await p.call("validate_state", params, out, num(0, true));
    if (ok[0] !== 0 || ok[4] !== 0) throw new Fault("refused", `river: ${what}`, { message: `River's room did not accept ${what}: ${words(ok)}` });
    return out;
  }
  // THE PROGRAM's OWN MOVE: an older state given to it, of the state itself: it leaves what the new version accepts.
  const moved = (p, params, state) => made(p, params, state, 0, state, "a room moved");
  return { program, made, moved };
};
