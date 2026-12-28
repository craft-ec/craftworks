// RIVER, a capability: the rooms of River (Freenet's group chat) this person is in, KEPT WITH THEIR ACCOUNT. River has no
// account: a room is one contract, and who one is there is a key in one browser's node, saved by hand. Here that identity
// is a row of the account's table `river` (sealed as every table of the account is; on each of their devices, and back
// with the 12 words), and each room is followed and COPIED (`copies`), so it can be put back when the network lost it.
//
// WHERE A ROOM IS: under the hash of River's room program, so a new version of the program moves every room. River signs
// which version is current (`pointer`), and a room is moved HERE, with no release of ours (owner 12-28: "if we are not
// around during the change, we could be down until we publish new reference?"): the new program is read from the network,
// taken only if it is the one River signed, and IT makes the moved state. This page never writes a room by itself: older
// code drops what it does not know (`river/src/lib.rs`).
//
//   const river = await ctx.require("river");
//   await river.rooms()      // [{ owner, name, nick, mine, at, state, members, messages, private, out, bytes, copied }]
//                            // `state`: "here" | "looking" | "missing" | "waiting" (River's new program not found yet)
//   await river.add(token)   // River's "Export identity" text: the room, kept from now on
//   await river.token(owner) // the same text again
//   await river.remove(owner)
//   river.onChange(fn)
export async function start(ctx) {
  const [node, storage, space, copies] = await Promise.all(["node", "storage", "space", "copies"].map(n => ctx.require(n)));
  const { core, ask, bytes } = node;
  const { Fault } = await ctx.require("fault");
  const TABLE = "river";
  const EVERY = 5 * 60000;
  const GONE_MS = 9 * 60000; // not found for this long (two rounds on): this page puts the copy back
  // RIVER's CODE is read when the first room is (0.7 MB): a person with none never loads it.
  let loaded = null;
  const river = () => (loaded ??= (async () => {
    const g = await ctx.require("river-glue");
    await g.default({ module_or_path: await ctx.require("river-wasm") });
    return g;
  })());

  const fns = new Set();
  const changed = () => fns.forEach(f => f());
  const table = async () => {
    const t = await storage.table(TABLE);
    await t.settled;
    return t;
  };
  const read = r => {
    try {
      const v = JSON.parse(r.value);
      return v?.token && /^[0-9a-f]{64}$/.test(r.key) ? { owner: r.key, ...v } : null;
    } catch {
      return null;
    }
  };
  const all = async () => (await table()).rows().map(read).filter(Boolean).sort((a, b) => a.at - b.at);
  const save = async ({ owner, ...v }) => (await table()).put(owner, JSON.stringify(v));

  // RIVER's VERSION NOW, its signature checked: never below what this package knows, nor what a room here was moved to.
  async function version(list) {
    const g = await river();
    const id = g.pointer();
    const there = await ctx.optional("river: its version", node.read(bytes(id), "River's version"), () => false);
    const state = there ? core.held_state(id) : null;
    const said = JSON.parse(await ctx.optional("river: its version", (async () => g.pointed(state ?? undefined))(), () => g.pointed()));
    const most = list.reduce((m, r) => ((r.v ?? 0) > m.version && r.code ? { version: r.v, code: r.code } : m), { version: 0 });
    // (Withdrawn — no code: what is known stands.)
    return said.code && said.version >= most.version ? said : most.code ? most : JSON.parse(g.pointed());
  }

  // A ROOM AS THE NETWORK HAS IT: its state; null: not there; a fault: no answer (never taken for "not there").
  async function stateOf(id, follow) {
    if (follow) return (await node.read(bytes(id), "a River room")) ? core.held_state(id) : null;
    const said = await node.contract(id, "a River room, at an earlier version", { frames: () => [], match: s => (s.kind === "got" || s.kind === "get-failed") && s.id === id, follow: false });
    return said.held || said.kind === "got" ? core.held_state(id) : null;
  }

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
  // THE PROGRAM's OWN MOVE: an older state given to it, its answer checked by it. (`update_state` with a whole state, of the
  // state itself: it leaves what the new version accepts.)
  async function moved(p, params, state) {
    const u = await p.call("update_state", params, state, joined(num(1, true), num(0), num(state.length, true), state));
    if (u[0] !== 0 || u[4] !== 1) throw new Fault("refused", "river: a room moved", { message: `River's new version did not take the room: ${words(u)}` });
    const out = u.slice(13, 13 + Number(new DataView(u.buffer, u.byteOffset).getBigUint64(5, true)));
    const ok = await p.call("validate_state", params, out, num(0, true));
    if (ok[0] !== 0 || ok[4] !== 0) throw new Fault("refused", "river: a room moved", { message: `River's new version did not accept the room: ${words(ok)}` });
    return out;
  }
  async function put(p, params, state, id) {
    const [key, frames] = core.frames_put_as(p.code, params, state);
    const said = await ask(frames, x => (x.kind === "put" && x.key === key) || x.kind === "refused", "a River room put", 120000);
    if (said.kind !== "put") throw new Fault("refused", "river: a room put", { message: `the node did not take the room: ${said.said}` });
    node.changed(id);
  }

  // AN OLDER ONE: where this room was last, its copy there; never seen here, or slept through several versions: every
  // earlier address, the newest that answers (once a page: thirty asks).
  const swept = new Set();
  async function older(r, now) {
    const g = await river();
    if (r.code && r.code !== now) {
      const id = g.room(r.owner, r.code);
      const st = (await ctx.optional("river: a room before", stateOf(id, false), () => null)) ?? (await ctx.optional("river: a copy", copies.copy(id), () => null));
      if (st) return st;
    }
    if (swept.has(`${r.owner}|${now}`)) return null;
    swept.add(`${r.owner}|${now}`);
    const at = g.versions().filter(c => c !== now && c !== r.code);
    const got = await Promise.all(at.map(c => ctx.optional("river: a room before", stateOf(g.room(r.owner, c), false), () => null)));
    return got.find(Boolean) ?? null;
  }

  const seen = new Map(); // owner → what this page last saw of it
  const goneSince = new Map();
  // ONE ROOM: found, or moved, or put back; what is seen of it.
  async function follow(r, now, owners) {
    const g = await river();
    const id = g.room(r.owner, now.code);
    const params = g.params(r.owner);
    let state = await stateOf(id, true);
    const moves = !!r.code && r.code !== now.code;
    const next = { ...r, v: now.version, code: now.code };
    if (moves) next.was = r.code;
    // (MERGED into what is there already: another member may have moved a state without this one's latest.)
    if (!state || moves) {
      let old = await older(r, now.code);
      // (GONE from where it should be: this page's copy, once it was not found for a while — the copies delegate does it
      // too, page open or not; freenet to 0.2.160 serves a page only what a page put.)
      if (!old && !state && r.code === now.code) {
        if (!goneSince.has(r.owner)) goneSince.set(r.owner, Date.now());
        if (Date.now() - goneSince.get(r.owner) >= GONE_MS) old = await ctx.optional("river: a copy", copies.copy(id), () => null);
      }
      if (old) {
        const p = await program(now.code, owners);
        if (!p) return see(r, { state: state ? "here" : "waiting" }, state);
        await put(p, params, await moved(p, params, old), id);
        ctx.log("river", { what: `${r.owner.slice(0, 8)}: ${moves || !r.code ? "moved to River's version" : "put back at version"} ${now.version}, ${old.length} B` });
        state = await stateOf(id, true);
      } else if (!state) return see(r, { state: "missing" });
    }
    goneSince.delete(r.owner);
    const info = see(next, { state: "here" }, state, g);
    const keep = { ...next, name: info.name ?? r.name, nick: info.nick ?? r.nick };
    if (JSON.stringify(keep) !== JSON.stringify(r)) await save(keep);
  }
  function see(r, how, state, g = null) {
    let info = {};
    try {
      if (state && g) info = JSON.parse(g.look(r.token, state));
    } catch (e) {
      // (A room this package cannot read any more is still kept, moved and copied.)
      ctx.log("river", { what: `${r.owner.slice(0, 8)}: not readable here: ${e?.message ?? e}` });
    }
    seen.set(r.owner, { ...seen.get(r.owner), ...info, ...how });
    return info;
  }

  // THE COPIES: each room where it is; after a move also where it was, until the copy at the new place is read here.
  let handed = "";
  async function copy() {
    const g = loaded && (await loaded);
    const list = await all();
    if (!g || (!list.length && !(await table()).removed?.().length)) return;
    const ids = list.flatMap(r => [r.code, r.was].filter(Boolean).map(c => g.room(r.owner, c)));
    const said = ids.join();
    if (said !== handed && (await copies.hand(TABLE, 2, ids))) {
      handed = said;
      await copies.look();
    }
    // (Handed is not yet copied: the copy itself read, once a room a page.)
    for (const r of list) {
      const s = seen.get(r.owner);
      if (r.code && s && s.copied !== r.code && handed === said && (await ctx.optional("river: a copy", copies.copy(g.room(r.owner, r.code)), () => null))) s.copied = r.code;
      if (r.was && s?.copied === r.code) await save({ ...r, was: undefined });
    }
  }

  let turn = null;
  const tick = () => (turn ??= round().finally(() => (turn = null)));
  async function round() {
    const list = await all();
    if (list.length) {
      const now = await version(list);
      const owners = list.map(r => r.owner);
      for (const r of list) {
        await follow(r, now, owners).catch(e => {
          // (No answer, or refused: what was seen of it stands, tried again at the next round.)
          if (!seen.get(r.owner)) see(r, { state: "looking" });
          ctx.failed("river", e, `${r.owner.slice(0, 8)}: ${e?.message ?? e}`);
        });
        changed();
      }
    }
    await copy().catch(e => ctx.failed("river", e, `not copied yet: ${e?.message ?? e}`));
    changed();
  }

  async function rooms() {
    return (await all()).map(({ token, code, v, was, ...r }) => ({ ...r, state: "looking", ...seen.get(r.owner), copied: !!code && seen.get(r.owner)?.copied === code, name: seen.get(r.owner)?.name ?? r.name, nick: seen.get(r.owner)?.nick ?? r.nick }));
  }
  async function add(text) {
    const g = await river();
    let it;
    try {
      it = JSON.parse(g.identity(String(text)));
    } catch (cause) {
      throw new Fault("refused-expected", "river: an identity", { cause, message: "That is not a River identity. Copy all of it, from BEGIN to END, and paste it again." });
    }
    const had = (await all()).find(r => r.owner === it.owner);
    // (Two identities in one room: the one here is never written over — it may be the only copy of that key.)
    if (had && had.me !== it.me) throw new Fault("refused-expected", "river: an identity", { message: `You already have this room here${had.nick ? `, as ${had.nick}` : ""}. Save that identity and remove the room first.` });
    if (!had) await save({ ...it, at: Date.now() });
    changed();
    ctx.background("river: a new room", again());
    return it.owner;
  }
  // (A round under way began before this change: one after it.)
  const again = async () => {
    await turn;
    return tick();
  };
  async function token(owner) {
    return (await all()).find(r => r.owner === owner)?.token ?? null;
  }
  async function remove(owner) {
    await (await table()).remove(owner);
    seen.delete(owner);
    changed();
    ctx.background("river: a room removed", again());
  }
  addEventListener("craftworks:data", () => fns.size && changed());
  (await ctx.require("lifecycle")).job("river", { every: EVERY, delay: 20000, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => tick() });
  return { rooms, add, token, remove, look: again, licence: async () => (await river()).licence(), onChange: f => (fns.add(f), () => fns.delete(f)) };
}
