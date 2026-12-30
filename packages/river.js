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
//   await river.known(start)          // one of them, by the start of its owner's key; null once it is sure there is none
//   river.onChange(fn)
//   await river.places()               // each room, and each member's direct messages, with what is said there: the bell's
//   river.markRead(place, at, pressed)   // read up to `at`, on every device
//   await river.notify(owner, mode)   // what the browser tells of it: "all", "mentions" (as it starts), "none"
//   river.isInvite(text)     // (a promise) an invite, rather than an identity
//   await river.join(text, name)   // by an invite, under a new key only this account holds: the room's owner
//   await river.link(owner, on)    // say on this person's PUBLIC card which member of the room they are (off: until chosen)
//   await river.talk(owner)  // the room to talk in, as `room` shows one: { me, name, settled, list, post, edit, react, … }
//   await river.direct(owner, member)  // the same, of the DIRECT MESSAGES with one member of it (rooms()[].directs lists them)
//   await river.create({ name, nick, private })   // a new room of this person's own: its owner's key
//   await river.invite(owner)        // a new invite to it: { code, link, qr } (whoever has it can join; `qr`: its code's squares, 1 is dark, or null)
//   await river.guests(owner)        // whom one can be sent to, in a direct message: [{ room, member, name, where }]
//   await river.sendInvite(owner, { room, member, name }, note)
//   await river.kindOf(text)          // "invite", "room" (the public address of one), or ""
//   await river.visit(text, name)     // → its owner's key: a room anyone can join, read at once, joined with the first message
//   await river.find()                // → { rooms, hidden }: the public rooms River's own list names
//   await river.peek(owner)           // a public room to be read before it is joined: `talk` has it from then on
//   await river.addressOf(owner)      // River's public link to a room
//   await river.inviteIn(owner, id)    // the invite a direct message brought: text for `join`
export async function start(ctx) {
  const [node, storage, space, copies] = await Promise.all(["node", "storage", "space", "copies"].map(n => ctx.require(n)));
  const { core, ask, bytes } = node;
  const { Fault } = await ctx.require("fault");
  const TABLE = "river";
  const SENT = "river-sent"; // direct messages this person sent, in their words: River lets only the receiver open one
  const EVERY = 5 * 60000;
  // (River's own app, as its links name it: what follows `#` never leaves the browser.)
  const APP = "https://freenet.org/open#raAqMhMG7KUpXBU2SxgCQ3Vh4PYjttxdSWd9ftV7RLv/";
  const LINK = `${APP}?invitation=`;
  // (A message dated later than this is not counted as new, nor read, until its time comes: its writer sets the date.)
  const soon = () => Date.now() + 60000;
  const GONE_MS = 40000; // not found for this long, asked again: this page puts the copy back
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
  // READ UP TO WHERE, in the account's `reads` (`river:<owner>`, a member's direct messages `river:<owner>:<member>`: the
  // bell's own names for them): a room's row holds its KEY, and is not written again for each message seen (12-30).
  const marks = new Map(); // a mark's key → up to when: not written yet
  const readsTable = async () => {
    const t = await storage.table("reads");
    await t.settled;
    return t;
  };
  const all = async () => {
    const [t, m] = await Promise.all([table(), readsTable()]);
    const at = new Map(marks);
    for (const { key, value } of m.rows()) if (value && key.startsWith("river:")) at.set(key, Math.max(at.get(key) ?? 0, Number(/"at":(\d+)/.exec(value)?.[1]) || 0));
    // (What was read before then is in its row still.)
    const marked = r => {
      const id = `river:${r.owner}`;
      const reads = { ...r.reads };
      for (const [k, v] of at) if (k.startsWith(`${id}:`)) reads[k.slice(id.length + 1)] = Math.max(reads[k.slice(id.length + 1)] ?? 0, v);
      return { ...r, read: Math.max(r.read ?? r.at, at.get(id) ?? 0), reads };
    };
    return t.rows().map(read).filter(Boolean).map(marked).sort((a, b) => a.at - b.at);
  };
  const save = async ({ owner, ...v }) => (await table()).put(owner, JSON.stringify(v));
  // (Some of a row changed, the rest as it is NOW: what another device, or this page meanwhile, wrote stays.)
  const patch = async (owner, some) => {
    const now = (await all()).find(r => r.owner === owner);
    if (now && Object.entries(some).some(([k, v]) => JSON.stringify(now[k]) !== JSON.stringify(v))) await save({ ...now, ...some });
  };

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
        if (!goneSince.has(r.owner)) goneSince.set(r.owner, Date.now()), setTimeout(() => ctx.background("river: a room not found, asked again", again()), GONE_MS + 5000);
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
    await settle(next, g, state);
    await patch(r.owner, { v: next.v, code: next.code, was: next.was, name: info.name ?? r.name, nick: info.nick ?? r.nick });
    // (Each change of it is pushed: what is said of it here is said again.)
    if (!followed.has(id)) followed.add(id), node.onContract(id, () => ctx.background("river: a room changed", heard(r.owner)));
    mend(r.owner, g, state);
  }
  const followed = new Set();
  async function heard(owner) {
    const r = (await all()).find(x => x.owner === owner);
    const g = await river();
    const state = r?.code && core.held_state(g.room(owner, r.code));
    if (r) looking.delete(owner);
    if (state) {
      see(r, { state: "here" }, state, g);
      await settle(r, g, state);
      mend(owner, g, state);
    }
    changed();
  }
  // IN A ROOM ANYONE CAN JOIN, a newcomer once a member accepted them: their identity says so from here on.
  async function settle(r, g, state) {
    const token = r.guest && g.settled(r.token, state);
    if (token) await patch(r.owner, { token, guest: undefined, proof: undefined });
  }
  // A NEWCOMER's WORK (River's puzzle, bound to their key and this room: a second or a few), done in slices between the page's
  // own; kept, and done again only when the room asks for another. Why they cannot come in, where they cannot, is thrown.
  const working = new Map(); // owner → the work under way
  const proof = (r, g, state) => {
    if (!working.has(r.owner)) working.set(r.owner, worked(r, g, state).finally(() => working.delete(r.owner)));
    return working.get(r.owner);
  };
  async function worked(r, g, state) {
    if (g.stand(r.token, state, String(r.proof ?? ""), BigInt(Date.now())) === "in") return r.proof;
    const w = new g.Work(r.token, state);
    const { port1, port2 } = new MessageChannel();
    try {
      for (;;) {
        const until = performance.now() + 12;
        let n;
        do n = w.step(1000);
        while (n === undefined && performance.now() < until);
        if (n !== undefined) {
          await patch(r.owner, { proof: n });
          return n;
        }
        await new Promise(next => ((port1.onmessage = next), port2.postMessage(0)));
      }
    } finally {
      w.free();
      port1.close();
    }
  }
  // THIS PERSON's OWN RECORD in a room, put right where it lacks what River now needs of each member (`mend`): the public
  // half of the key a private room's next key and direct messages come by; their name, once they hold the newest key. And in
  // a private room of their own, the keys its other members lack.
  const tried = new Map(); // owner → when it was last not taken
  function mend(owner, g, state) {
    if (Date.now() - (tried.get(owner) ?? 0) < EVERY) return;
    ctx.background("river: a member's record", (async () => {
      const r = (await all()).find(x => x.owner === owner);
      if (!r || !g.mend(r.token, state, r.nick ?? "", BigInt(Date.now()))) return;
      tried.set(owner, Date.now());
      await write(owner, null);
      tried.delete(owner);
    })());
  }
  function see(r, how, state, g = null) {
    let info = {};
    try {
      if (state && g) {
        info = JSON.parse(g.look(r.token, state));
        const said = JSON.parse(g.read(r.token, state));
        const list = directs(r, state, g);
        inside.set(r.owner, { me: said.me, people: said.people, messages: said.messages, directs: list });
      }
    } catch (e) {
      // (A room this package cannot read any more is still kept, moved and copied.)
      ctx.log("river", { what: `${r.owner.slice(0, 8)}: not readable here: ${e?.message ?? e}` });
    }
    seen.set(r.owner, { ...seen.get(r.owner), ...info, ...how });
    return info;
  }

  // DIRECT MESSAGES. Each received is opened once a page (a key exchange each); each sent has its words in this account's own
  // table, and stays there when the room lets it go.
  const opened = new Map(); // a message's id → { body, invite }
  let sentTable = null;
  const sent = async () => {
    sentTable = await storage.table(SENT);
    await sentTable.settled;
    return sentTable;
  };
  const sentRow = r => {
    try {
      const v = JSON.parse(r.value);
      return v?.owner && v.to ? { id: r.key, ...v } : null;
    } catch {
      return null;
    }
  };
  function directs(r, state, g) {
    const there = JSON.parse(g.direct(r.token, state, [...opened.keys()]));
    for (const m of there) {
      if (m.body != null) opened.set(m.id, { body: m.body, invite: m.invite });
      Object.assign(m, opened.get(m.id));
    }
    const at = new Map(there.map(m => [m.id, m]));
    for (const s of (sentTable?.rows() ?? []).map(sentRow)) {
      if (s?.owner !== r.owner) continue;
      if (at.has(s.id)) Object.assign(at.get(s.id), { body: s.body, to_room: s.to_room });
      else there.push({ id: s.id, to_room: s.to_room, with: s.to, name: s.name, mine: true, at: s.at, body: s.body });
    }
    return there.sort((a, b) => a.at - b.at);
  }
  // (NEW since it was last read, on any device, or since it was added: counted as it is shown.)
  function fresh(r) {
    const it = inside.get(r.owner);
    if (!it) return {};
    const said = it.messages.filter(m => ["message", "sealed"].includes(m.kind) && m.by !== it.me && m.at > r.read && m.at <= soon());
    return { unread: r.notify === "none" ? 0 : said.length, directs: threads(r, it.directs) };
  }
  // (Whom they were with, the newest first, and what is new from each.)
  function threads(r, list) {
    const by = new Map();
    for (const m of list) {
      const t = by.get(m.with) ?? { id: m.with, unread: 0 };
      by.set(m.with, { ...t, name: plain(m.name ?? t.name ?? ""), at: m.at, unread: t.unread + (!m.mine && m.at > (r.reads?.[m.with] ?? 0) && m.at <= soon() ? 1 : 0) });
    }
    return [...by.values()].sort((a, b) => b.at - a.at);
  }
  // (A nickname that ends as a Craftworks name does, `pat#8r4orC`, would pass for a linked person: without its end.)
  const plain = n => {
    const seen = n.replace(/\p{Cf}/gu, ""); // (as it is seen: nothing in it that shows nowhere)
    const bare = seen.replace(/(?:\s*[#\uff03\ufe5f][1-9A-HJ-NP-Za-km-z]{6}\s*)+$/, "");
    return (bare !== seen ? bare : n.replace(/[\u202a-\u202e\u2066-\u2069]/g, "")).trim() || "Member";
  };
  // (A picture from elsewhere is a link here: showing it would tell its host who reads this room, and when.)
  const noPictures = text => text.replace(/!+(?=\[)/g, "");
  const wordsOf = m => (m.kind === "other" ? "*Craftworks cannot show this message yet.*" : m.kind === "sealed" ? "*This message is locked with a key of the room that you don't have.*" : noPictures(m.body ?? ""));
  const directWords = m => (m.to_room ? `${noPictures(m.body)}\n\n*You sent an invite to ${m.to_room.replace(/[*_[\]<>`]/g, " ")}.*`.trim() : m.invite ? `${noPictures(m.body)}\n\n*An invite to a River room.*`.trim() : m.body != null ? noPictures(m.body) : m.mine ? "*You sent this from River, and only there you can read it again.*" : "*This message could not be opened.*");

  // WHAT IS SAID IN EACH, for the bell (`activity`): every room, and every member's direct messages, as places with their
  // messages, how far this person read, and what the browser may tell of (`notify`, River's own three: "all"; "mentions",
  // also where nothing was chosen: only a mention or an answer to one's own; "none": nothing, anywhere). Direct messages
  // are told whatever the room is set to: they are to this person alone. Known from the account's rows before a room is read.
  const inside = new Map(); // owner → what was last read in it
  const NOTIFY = ["all", "mentions", "none"];
  const modeOf = r => (NOTIFY.includes(r.notify) ? r.notify : "mentions");
  async function places() {
    const [list, { shown }] = await Promise.all([all(), ctx.require("directory")]);
    return list.flatMap(r => {
      const it = inside.get(r.owner);
      const person = new Map((it?.people ?? []).map(p => [p.id, p]));
      const name = (id, nick) => {
        const l = linked.get(r.owner)?.get(id);
        const p = person.get(id);
        return l && p?.vk === l.vk ? shown(l.did, l.handle || plain(p.name)) : plain(p?.name ?? nick ?? "");
      };
      const at = `#/chat/river/${r.owner.slice(0, 16)}`;
      const room = seen.get(r.owner)?.name ?? r.name ?? "A River room";
      const mode = modeOf(r);
      const own = new Set((it?.messages ?? []).filter(m => m.by === it.me).map(m => m.id));
      const said = (it?.messages ?? []).filter(m => m.kind !== "joined" && m.at <= soon()).map(m => {
        const toMe = m.by !== it.me && (m.me || own.has(m.re));
        return { id: m.id, at: m.at, kind: "message", mine: m.by === it.me, name: name(m.by, m.name), body: wordsOf(m), toMe, tell: toMe || mode === "all" };
      });
      const members = [...new Set([...(it?.directs ?? []).map(m => m.with), ...Object.keys(r.reads ?? {})])];
      const place = { owner: r.owner, known: !!it };
      return [
        { ...place, id: `river:${r.owner}`, kind: "group", name: room, where: room, route: at, muted: mode === "none", readAt: r.read ?? r.at, list: said },
        ...members.map(id => {
          const list = (it?.directs ?? []).filter(m => m.with === id && m.at <= soon());
          const who = name(id, list.find(m => m.name)?.name);
          return { ...place, member: id, id: `river:${r.owner}:${id}`, kind: "direct", name: who, where: `privately in ${room}`, route: `${at}/${id}`, muted: false, readAt: r.reads?.[id] ?? 0,
            list: list.map(m => ({ id: m.id, at: m.at, kind: "message", mine: !!m.mine, name: who, body: directWords(m), toMe: false, tell: true })) };
        }),
      ];
    });
  }
  // READ up to `at`: here within a moment, on their other devices once written: a second after, and while more comes once
  // in ten seconds, all rooms in one write; at once when the page is left.
  let [markT, tellT, wroteAt] = [null, null, 0];
  // (`pressed`: "Mark all as read", written at once.) Said to be read once it is written, or a moment after while it waits.
  function markRead({ owner, member }, at, pressed = false) {
    const key = `river:${owner}${member ? `:${member}` : ""}`;
    marks.set(key, Math.max(marks.get(key) ?? 0, at));
    const wait = pressed ? 0 : Math.max(1000, wroteAt + 10000 - Date.now());
    if (pressed) markT = clearTimeout(markT);
    markT ??= setTimeout(writeMarks, wait);
    if (wait > 1000) tellT ??= setTimeout(() => ((tellT = null), changed()), 1000);
  }
  function writeMarks() {
    clearTimeout(markT);
    markT = null;
    const now = [...marks];
    if (!now.length) return;
    wroteAt = Date.now();
    ctx.background("river: read marks", (async () => {
      await (await readsTable()).putRows(now.map(([k, at]) => [k, JSON.stringify({ at })]), false);
      for (const [k, at] of now) if (marks.get(k) === at) marks.delete(k);
      changed();
    })());
  }
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && writeMarks());
  async function notify(owner, mode) {
    await patch(owner, { notify: NOTIFY.includes(mode) ? mode : undefined });
    await heard(owner);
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
      if (r.was && s?.copied === r.code) await patch(r.owner, { was: undefined });
    }
  }

  let turn = null;
  const tick = () => (turn ??= round().finally(() => (turn = null)));
  async function round() {
    const list = await all();
    if (list.length) {
      // (Not waited for: the rooms are shown without them until they are read.)
      if (!sentTable) ctx.background("river: direct messages sent", sent().then(async () => {
        for (const r of await all()) await heard(r.owner);
      }));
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
    for (const o of watched) await ctx.optional("river: who is who", relink(o), () => null);
    await copy().catch(e => ctx.failed("river", e, `not copied yet: ${e?.message ?? e}`));
    changed();
  }

  // WHO A MEMBER IS IN CRAFTWORKS, where they chose to say so: two halves, each worthless alone — their account's public
  // card names their River key (only that account writes it), and that key signed the account (`sig`). A pointer in one
  // public bag a room says whose card to read, that signature with it: a card is read only for a key that said so. NOTHING of it is in the room: people in River see the nickname alone.
  const LINKS = owner => `river:${owner}`;
  const linked = new Map(); // owner → Map(member id → { did, handle })
  const watched = new Set();
  async function relink(owner, fresh = false) {
    const [g, index, directory] = await Promise.all([river(), ctx.require("index"), ctx.require("directory")]);
    const r = (await all()).find(x => x.owner === owner);
    const state = r?.code && core.held_state(g.room(owner, r.code));
    if (!state) return;
    const at = new Map(JSON.parse(g.read(r.token, state)).people.map(p => [p.vk, p.id]));
    if (!watched.has(owner)) watched.add(owner), await index.watch(LINKS(owner), () => ctx.background("river: who is who", relink(owner, true)));
    const claims = (await index.pointers(LINKS(owner), { show: true })).filter(p => at.has(p?.vk) && /^did:craftec:/.test(p.did) && g.linked(owner, p.vk, p.did, String(p.sig)));
    const said = [...new Map(claims.map(p => [`${p.did} ${p.vk}`, p])).values()];
    const found = new Map();
    for (let i = 0; i < said.length; i += 8)
      await Promise.all(said.slice(i, i + 8).map(async ({ did, vk }) => {
        const card = await ctx.optional("river: a member's card", directory.card(did, { fresh }), () => null);
        const l = card?.river?.[owner];
        if (l?.vk !== vk || !g.linked(owner, vk, did, String(l.sig))) return;
        // (Two accounts with one key: whoever gave the invite holds it too. Neither is shown.)
        const had = found.get(at.get(vk));
        if (!had || had.did === did) found.set(at.get(vk), { did, vk, handle: card.handle });
        else had.did = null;
      }));
    for (const [id, x] of found) if (!x.did) found.delete(id);
    const as = m => JSON.stringify([...(m ?? [])].sort());
    const was = as(linked.get(owner));
    if (as(found) === was) return;
    linked.set(owner, found);
    changed();
  }
  // THIS PERSON's OWN. Only a key nobody else holds: one made here, or the room's owner's.
  async function link(owner, on) {
    const [g, index, directory] = await Promise.all([river(), ctx.require("index"), ctx.require("directory")]);
    const r = (await all()).find(x => x.owner === owner);
    if (!r) return;
    if (on && !r.mine && !r.made) throw new Fault("refused-expected", "river: a link", { message: "Your key to this room came with an invite, so whoever invited you has it too. It can't be linked to your account." });
    const { id: did } = await space.account.strict();
    const l = JSON.parse(g.link(r.token, did));
    await directory.setRiver(owner, on ? l : null);
    // (On or off, a new pointer: the room's readers follow the bag, not every card, and read this one again.)
    await index.point(LINKS(owner), { did, vk: l.vk, sig: l.sig, at: Date.now() });
    await relink(owner);
    changed();
  }
  const mine = async () => {
    const me = await space.account();
    return me ? ((await (await ctx.require("directory")).card(me.id))?.river ?? {}) : {};
  };

  async function rooms() {
    const list = await all();
    const links = list.length ? await mine() : {};
    const news = new Map(list.map(r => [r.owner, fresh(r)]));
    return list.map(({ token, code, v, was, read: _, reads, ...r }) => ({ linked: !!links[r.owner], ...r, state: "looking", ...seen.get(r.owner), ...news.get(r.owner), copied: !!code && seen.get(r.owner)?.copied === code, name: seen.get(r.owner)?.name ?? r.name, nick: seen.get(r.owner)?.nick ?? r.nick }));
  }
  // ONE ROOM of this person's, by its owner's key or the start of it. Not there (null) only once their list is whole: right
  // after a page opens, another device's part of it may still be on its way (a wait for its change, never a read on a clock);
  // `wait` ms at most, then it is said to be arriving.
  async function known(start, { wait = 60000 } = {}) {
    const find = async () => (await rooms()).find(r => r.owner.startsWith(start));
    let timer, off;
    const late = new Promise(y => (timer = setTimeout(y, wait, "late")));
    try {
      for (;;) {
        const change = new Promise(y => (off = onChange(() => y("changed"))));
        const r = await find();
        if (r) return r;
        const t = await table();
        // (Somebody not logged in has no list.)
        const whole = t.guest ? "whole" : ctx.optional("river: the list of rooms", t.decided(), () => ({ s: "unknown" })).then(st => (storage.decided(st) ? "whole" : change));
        const now = await Promise.race([whole, change, late]);
        if (now === "whole") return (await find()) ?? null;
        if (now === "late") throw new Fault("not-yet", "river: the rooms not all read", { message: "Your River rooms are still arriving from the network." });
        off();
      }
    } finally {
      clearTimeout(timer);
      off?.();
    }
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
  const isInvite = async text => {
    const g = await river();
    try {
      return !!g.invite(String(text));
    } catch {
      return false;
    }
  };
  // WHAT A TEXT IS: an "invite", the public address of a "room" (River's link, or its key), or neither.
  async function kindOf(text) {
    if (await isInvite(text)) return "invite";
    try {
      return (await river()).address(String(text)) && "room";
    } catch {
      return "";
    }
  }
  // FINDING PUBLIC ROOMS: River's own list, which Atlas (Freenet's directory) keeps and signs. Read when asked for, not followed.
  // `{ rooms: [{ owner, name, words, by, tags, live }], hidden }`; thrown where there is no list to be had.
  async function find() {
    const g = await river();
    const p = await stateOf(g.list_pointer(), false);
    const at = p && g.list_at(p);
    const state = at && (await stateOf(at, false));
    if (!state) throw new Fault("refused-expected", "river: public rooms", { message: "The list of public rooms can't be reached right now. Try again in a few minutes." });
    return JSON.parse(g.listed(state));
  }
  // A PUBLIC ROOM LOOKED AT, not joined: nothing kept, nothing written, for as long as this page is open.
  const looking = new Map(); // owner → as a room's row, its key nobody's
  async function peek(owner) {
    const g = await river();
    const list = await all();
    if (looking.has(owner) || list.some(r => r.owner === owner)) return;
    const now = await version(list);
    const id = g.room(owner, now.code);
    const bad = message => new Fault("refused-expected", "river: a room looked at", { message });
    const state = await stateOf(id, true);
    if (!state) throw bad("The room was not found on the network just now. Try again in a few minutes.");
    let token;
    try {
      token = g.onlooker(owner, crypto.getRandomValues(new Uint8Array(32)), state);
    } catch (e) {
      throw bad(e?.message ?? String(e));
    }
    looking.set(owner, { owner, token, code: now.code, peek: true });
    if (!followed.has(id)) followed.add(id), node.onContract(id, () => ctx.background("river: a room changed", heard(owner)));
  }
  // JOINED WITHOUT AN INVITE, where the room lets anyone in: a key made here and kept. The room is read at once, and hears of
  // it with their first message (`written`).
  async function visit(text, name) {
    const g = await river();
    const bad = message => new Fault("refused-expected", "river: a room's address", { message });
    const owner = g.address(String(text));
    const list = await all();
    if (list.some(r => r.owner === owner)) throw bad("You already have this room here.");
    const now = await version(list);
    const state = (await stateOf(g.room(owner, now.code), true)) ?? (await older({ owner }, now.code));
    if (!state) throw bad("The room was not found on the network just now. Try again in a few minutes.");
    let it;
    try {
      it = JSON.parse(g.identity(g.newcomer(owner, crypto.getRandomValues(new Uint8Array(32)), String(name ?? ""), state)));
    } catch (e) {
      throw bad(e?.message ?? String(e));
    }
    await save({ ...it, at: Date.now(), made: true });
    changed();
    await again();
    return owner;
  }
  const addressOf = async owner => `${APP}?room=${(await river()).address_of(owner)}`;
  // JOINED BY AN INVITE. Its key is one its sender has too: it lets in a new one, made here and KEPT FIRST, before the room
  // hears of it (`accept`).
  async function join(text, name) {
    const g = await river();
    const bad = message => new Fault("refused-expected", "river: an invite", { message });
    name = String(name ?? "").trim();
    if (!name) throw bad("Choose the name the room will know you by.");
    if (!(await isInvite(text))) throw bad("That is not a River invite. Copy the whole link, and paste it again.");
    const { owner } = JSON.parse(g.invite(String(text)));
    const list = await all();
    if (list.some(r => r.owner === owner)) throw bad("You already have this room here.");
    const now = await version(list);
    const state = (await stateOf(g.room(owner, now.code), true)) ?? (await older({ owner }, now.code));
    if (!state) throw bad("The room was not found on the network just now. Try again in a few minutes.");
    let it;
    try {
      it = JSON.parse(g.identity(g.accept(String(text), crypto.getRandomValues(new Uint8Array(32)), name, state)));
    } catch (e) {
      throw bad(e?.message ?? String(e));
    }
    // (`made`: a key only this account ever held — an invite's own, brought here in an identity, its sender has too.)
    await save({ ...it, at: Date.now(), made: true });
    changed();
    try {
      await again();
      await write(owner, { do: "join" });
    } catch (e) {
      // (Refused by the room — a ban, a full one: not kept. No answer: kept, and the first message lets them in as well.)
      // (Sent, and not seen in the room: it may be there yet — the key stays.)
      if (/^refused/.test(e?.kind) && e.what !== "river: not kept") {
        await (await table()).remove(owner);
        changed();
      }
      throw e;
    }
    return owner;
  }

  // A ROOM OF THEIR OWN. Its key is kept first; River's program takes the room, as it takes one moved.
  async function create({ name, nick, private: closed, open = false }) {
    const g = await river();
    const list = await all();
    const now = await version(list);
    const p = await program(now.code, list.map(x => x.owner));
    if (!p) throw refused("no program", new Error("River's room program was not found on the network just now. Try again in a few minutes."));
    let token, state;
    try {
      [token, state] = g.create(crypto.getRandomValues(new Uint8Array(32)), String(name ?? ""), String(nick ?? ""), !!closed, BigInt(Date.now()));
    } catch (e) {
      throw refused("a new room", e);
    }
    const it = JSON.parse(g.identity(token));
    const params = g.params(it.owner);
    const first = await moved(p, params, state);
    await save({ ...it, at: Date.now(), made: true, v: now.version, code: now.code });
    try {
      await put(p, params, first, g.room(it.owner, now.code));
    } catch (e) {
      // (Refused: there is no such room. No answer: kept, it may be there.)
      if (/^refused/.test(e?.kind)) await (await table()).remove(it.owner);
      throw e;
    }
    await again();
    // (The room is theirs already: whatever becomes of this, it is not made again.)
    if (open && !closed) await ctx.optional("river: a new room opened", set(it.owner, { open: true }), () => null);
    return it.owner;
  }
  const set = (owner, some) => write(owner, { do: "set", ...some, ...("open" in some ? { epoch: crypto.getRandomValues(new Uint32Array(1))[0] } : {}) });
  // AN INVITE to a room, new each time.
  async function invite(owner) {
    const g = await river();
    const r = (await all()).find(x => x.owner === owner);
    const state = r?.code && (await stateOf(g.room(owner, r.code), true));
    if (!state) throw refused("not found", new Error("The room was not found on the network just now. Try again in a few minutes."));
    try {
      const code = g.invite_new(r.token, state, crypto.getRandomValues(new Uint8Array(32)));
      let qr = null;
      try {
        qr = g.qr(code);
      } catch { /* (too long for one: the text is there) */ }
      return { code, link: LINK + code, qr };
    } catch (e) {
      throw refused("an invite", e);
    }
  }
  async function guests(owner) {
    const g = await river();
    const list = (await all()).flatMap(r => {
      const state = r.code && core.held_state(g.room(r.owner, r.code));
      return state && !seen.get(r.owner)?.out ? [{ r, said: JSON.parse(g.read(r.token, state)) }] : [];
    });
    return list.filter(x => x.r.owner !== owner).flatMap(({ r, said }) => said.people.filter(p => p.kem && p.id !== said.me).map(p => ({ room: r.owner, member: p.id, name: plain(p.name), where: said.about.name ?? r.name ?? "A River room" })));
  }
  async function sendInvite(owner, { room, member, name }, note = "") {
    const { code } = await invite(owner);
    await write(room, { do: "direct", to: member, name, body: String(note).trim(), invite: code, to_room: seen.get(owner)?.name ?? "a River room" });
  }

  // WHAT THIS PERSON WRITES, one at a time in each room: made of the room as it is now, TRIED on this page's copy by the
  // room's own program (`took`: it is in it, and nobody lost anything), then sent. Never a second time by itself.
  const lines = new Map();
  const write = (owner, what) => {
    const p = (lines.get(owner) ?? Promise.resolve()).then(() => written(owner, what));
    lines.set(owner, ctx.optional("river: the write before", p, () => null));
    return p;
  };
  const refused = (what, e) => new Fault("refused-expected", `river: ${what}`, { cause: e, message: e?.message ?? String(e) });
  async function written(owner, what) {
    const g = await river();
    const list = await all();
    const r = list.find(x => x.owner === owner);
    if (!r?.code) throw refused("not here", new Error("The room is not here yet. Try again in a moment."));
    const id = g.room(owner, r.code);
    const state = await stateOf(id, true);
    if (!state) throw refused("not found", new Error("The room was not found on the network just now. Try again in a few minutes."));
    const p = await program(r.code, list.map(x => x.owner));
    if (!p) throw refused("no program", new Error("River's room program was not found on the network just now. Try again in a few minutes."));
    let said, delta, after;
    try {
      if (what && r.guest) what = { ...what, nonce: await proof(r, g, state) };
      // (Nothing written: their record alone, where it still lacks something.)
      const m = what ? g.write(r.token, state, r.nick ?? "", BigInt(Date.now()), JSON.stringify(what)) : g.mend(r.token, state, r.nick ?? "", BigInt(Date.now()));
      if (!m) return null;
      [said, delta] = m;
      after = await made(p, g.params(owner), state, 1, delta, "a message");
      g.took(state, after, said);
    } catch (e) {
      throw e instanceof Fault ? e : refused("a write", e);
    }
    // (Its words are kept BEFORE it goes: afterwards nobody but the receiver can read them.)
    const kept = what?.do === "direct" ? await sent() : null;
    if (kept) await kept.put(said, JSON.stringify({ owner, to: what.to, name: what.name, body: what.body, to_room: what.to_room, at: Date.now() }));
    const [key, frames] = core.frames_update_as(bytes(id), bytes(r.code), delta);
    const a = await ask(frames, x => (x.kind === "updated" && x.key === key) || x.kind === "refused", "a River message", node.WAIT.save);
    if (a.kind !== "updated") await kept?.remove(said);
    if (a.kind !== "updated") throw new Fault("refused", "river: a message", { message: `the node did not take it: ${a.said}` });
    // ("Updated" does not say it was kept: the room read again has it.)
    const has = b => g.took(state, b, said);
    let now = core.held_state(id);
    try {
      has(now);
    } catch {
      node.changed(id);
      now = await stateOf(id, true);
      try {
        has(now);
      } catch (e) {
        await kept?.remove(said);
        throw refused("not kept", e);
      }
    }
    await heard(owner);
    return said;
  }

  // A ROOM TO TALK IN (`room`'s `source`): its messages as River reads them, each write River's own.
  async function talk(owner) {
    const g = await river();
    const rowOf = async () => (await all()).find(r => r.owner === owner) ?? looking.get(owner);
    const row = await rowOf();
    if (!row) return null;
    const peek = !!row.peek;
    let said = null;
    let last = null, wasOut = false, wasWho = null;
    let gone = false;
    const own = new Set();
    // (The people a mention names: `person:river:REF`, as the composer writes one; River's own way of writing it.)
    const out = text => String(text).replace(/\[@([^\]]*)\]\(person:river:([A-Z0-9]+)\)/g, "@[$1](rv:$2)").trim();
    const one = m => ({
      id: m.id, by: m.by, at: m.at, re: m.re, edited: m.edited, reactions: m.reactions, mentionsMe: m.me,
      kind: m.kind === "joined" ? "system" : "message",
      joined: m.kind === "joined",
      body: m.body ?? "",
      shown: m.kind === "joined" ? `${nameOf(m.by)} joined the room` : wordsOf(m),
      quote: m.quote && { ...m.quote, name: plain(m.quote.name) },
      closed: m.kind === "other" || m.kind === "sealed",
    });
    async function load() {
      const r = await rowOf();
      if (!r) return void (gone || ((gone = true), own.forEach(f => f())));
      const state = r.code && core.held_state(g.room(owner, r.code));
      const now = state ? g.read(r.token, state) : null;
      // (Told only when something in it changed: a message's open tools close as the room is drawn again.)
      const out = !!seen.get(owner)?.out;
      const whom = linked.get(owner);
      if (!now || (now === last && out === wasOut && whom === wasWho)) return;
      [said, last, wasOut, wasWho] = [JSON.parse(now), now, out, whom];
      own.forEach(f => f());
    }
    const off = onChange(() => ctx.background("river: a room shown", load()));
    await load();
    const settled = (said ? Promise.resolve() : again().then(load)).then(() => void 0);
    // (Its program now, so the first message does not wait for it.)
    ctx.background("river: a room's program", rowOf().then(r => r?.code && program(r.code, [owner])));
    // (And a newcomer's work: why they cannot come in is said when they write.)
    rowOf().then(async r => {
      const state = r?.guest && r.code && core.held_state(g.room(owner, r.code));
      if (state) await ctx.optional("river: a newcomer's work", proof(r, g, state), () => null);
    });
    const { shown } = await ctx.require("directory");
    // (By the key the room has for them NOW: a member's id alone is short.)
    const who = id => {
      const l = linked.get(owner)?.get(id);
      return l && said?.people.find(p => p.id === id)?.vk === l.vk ? l : null;
    };
    ctx.background("river: who is who", relink(owner));
    const nick = id => said?.people.find(p => p.id === id)?.name ?? said?.messages.find(m => m.by === id)?.name ?? "Member";
    // (Linked, but no name on their card: the nickname, with their account's code.)
    const nameOf = id => (who(id) ? shown(who(id).did, who(id).handle || plain(nick(id))) : plain(nick(id)));
    return {
      get me() { return said?.me; },
      settled,
      name: nameOf,
      nick,
      did: id => who(id)?.did ?? null,
      people: () => (said?.people ?? []).map(p => ({ ...p, name: nameOf(p.id), nick: p.name, did: who(p.id)?.did ?? null, me: p.id === said.me })),
      found: () => !!said,
      list: () => (said?.messages ?? []).map(one),
      suggest: q => (said?.people ?? []).filter(p => p.id !== said.me && [p.name, who(p.id)?.handle ?? ""].some(n => n && n.toLowerCase().startsWith(q.toLowerCase()))).map(p => ({ did: `river:${p.ref}`, shown: p.name.replace(/[[\]()]/g, "") })),
      post: (_, body, { re = null } = {}) => write(owner, { do: "say", body: out(body), ...(re ? { re } : {}) }),
      edit: (id, body) => write(owner, { do: "edit", id, body: out(body) }),
      react: (id, emoji, on) => write(owner, { do: "react", id, emoji, on }),
      remove: id => write(owner, { do: "delete", id }),
      mayRemove: m => m.by === said?.me,
      mayPost: () => !!said && !peek && said.keyed && !gone && !seen.get(owner)?.out,
      postingRule: () => (peek ? (said?.about.open ? "visit" : "members") : gone ? "gone" : seen.get(owner)?.out ? "out" : said && !said.keyed ? "key" : "looking"),
      // (Let go for silence, and the key changed since: only being back in the room brings them the new one.)
      about: () => said?.about ?? {},
      isPrivate: () => !!said?.private,
      mine: () => !!said?.people.find(p => p.id === said.me)?.owner,
      out: id => write(owner, { do: "out", id }),
      set: some => set(owner, some),
      // (Not accepted by a member yet, in a room anyone can join.)
      guest: () => !peek && !!said?.guest,
      // (Looked at only: read, and nothing to do in it but join.)
      peek, plain: peek,
      accept: id => write(owner, { do: "accept", id }),
      // (A DEPUTY, River's word: may remove whom this person may — the owner's, anybody.)
      mayName: () => !!said?.mayName,
      deputy: (id, on) => write(owner, { do: "deputy", id, on }),
      rename: async name => {
        await write(owner, { do: "name", name });
        await patch(owner, { nick: name.replace(/\s+/g, " ").trim() }); // (what is written next says it too)
      },
      away: () => !!said && !said.keyed && !said.here && !seen.get(owner)?.out,
      back: () => write(owner, { do: "join" }),
      onChange: f => own.add(f),
      close: () => (off(), own.clear()),
    };
  }

  // DIRECT MESSAGES WITH ONE MEMBER, shown as a room is: words alone — River has no answer, reaction or change to one, and only
  // who received it can take it out.
  async function direct(owner, member) {
    const g = await river();
    await sent();
    const { shown } = await ctx.require("directory");
    const rowOf = async () => (await all()).find(r => r.owner === owner);
    if (!(await rowOf())) return null;
    let said = null, list = [], last = null, gone = false;
    const own = new Set();
    async function load() {
      const r = await rowOf();
      if (!r) return void (gone || ((gone = true), own.forEach(f => f())));
      const state = r.code && core.held_state(g.room(owner, r.code));
      if (!state) return;
      const now = JSON.parse(g.read(r.token, state));
      const mine = directs(r, state, g).filter(m => m.with === member);
      const sum = JSON.stringify([mine, now.people, !!seen.get(owner)?.out, linked.get(owner)?.get(member) ?? null]);
      if (sum === last) return;
      [said, list, last] = [now, mine, sum];
      own.forEach(f => f());
    }
    const off = onChange(() => ctx.background("river: direct messages shown", load()));
    await load();
    const settled = (said ? Promise.resolve() : again().then(load)).then(() => void 0);
    ctx.background("river: a room's program", rowOf().then(r => r?.code && program(r.code, [owner])));
    ctx.background("river: who is who", relink(owner));
    const them = () => said?.people.find(p => p.id === member);
    // (By the key the room has for them NOW: a member's id alone is short.)
    const who = id => {
      const l = linked.get(owner)?.get(id);
      return l && said?.people.find(p => p.id === id)?.vk === l.vk ? l : null;
    };
    const nick = id => said?.people.find(p => p.id === id)?.name ?? list.find(m => m.with === id && m.name)?.name ?? "Member";
    const nameOf = id => (who(id) ? shown(who(id).did, who(id).handle || plain(nick(id))) : plain(nick(id)));
    return {
      get me() { return said?.me; },
      settled,
      name: nameOf,
      nick,
      did: id => who(id)?.did ?? null,
      people: () => (said?.people ?? []).filter(p => p.id === member || p.id === said.me).map(p => ({ ...p, name: nameOf(p.id), nick: p.name, did: who(p.id)?.did ?? null, me: p.id === said.me })),
      found: () => !!said,
      list: () => list.map(m => ({
        id: m.id, by: m.mine ? said.me : member, at: m.at, kind: "message", body: m.body ?? "", shown: directWords(m), reactions: {},
        act: m.invite ? { label: "Join this room", run: () => (location.hash = `#/chat/river/join/${owner.slice(0, 16)}/${m.id.split(":")[1]}`) } : null,
      })),
      suggest: () => [],
      plain: true,
      post: (_, body) => write(owner, { do: "direct", to: member, name: nick(member), body: String(body).trim() }),
      remove: id => write(owner, { do: "forget", id }),
      mayRemove: m => m.by === member,
      mayPost: () => !!them()?.kem && !gone && !seen.get(owner)?.out,
      postingRule: () => (gone ? "gone" : seen.get(owner)?.out ? "out" : !said ? "looking" : !them() ? "left" : "nokey"),
      onChange: f => own.add(f),
      close: () => (off(), own.clear()),
    };
  }
  async function inviteIn(owner, id) {
    const g = await river();
    const r = (await all()).find(x => x.owner === owner);
    const state = r?.code && core.held_state(g.room(owner, r.code));
    return (state && directs(r, state, g).find(m => m.id === id)?.invite) ?? null;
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
    // (Taken off their card first: nothing here could say it later.)
    if ((await mine())[owner]) await link(owner, false);
    await (await table()).remove(owner);
    const ofIt = k => k === `river:${owner}` || k.startsWith(`river:${owner}:`);
    for (const k of [...marks.keys()].filter(ofIt)) marks.delete(k);
    const m = await readsTable();
    const gone = m.rows().filter(r => r.value && ofIt(r.key)).map(r => [r.key, null]);
    if (gone.length) await m.putRows(gone, false);
    const mineSent = await sent();
    for (const s of mineSent.rows().map(sentRow)) if (s?.owner === owner) await mineSent.remove(s.id);
    seen.delete(owner);
    changed();
    ctx.background("river: a room removed", again());
  }
  addEventListener("craftworks:data", () => fns.size && changed());
  (await ctx.require("lifecycle")).job("river", { every: EVERY, delay: 20000, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => tick() });
  const onChange = f => (fns.add(f), () => fns.delete(f));
  return { rooms, known, places, markRead, notify, modeOf, add, isInvite, kindOf, find, peek, visit, addressOf, join, link, talk, direct, create, invite, guests, sendInvite, inviteIn, token, remove, look: again, licence: async () => (await river()).licence(), onChange };
}
