// CO-EDITING, a capability (ARCHITECTURE §7 "Live co-editing"): an item of kind `doc` whose text is the MERGE of every
// editor's changes (`doc-glue`: Automerge — any order, duplicates harmless, every reader reaches the same document).
// Each editor's device writes its changes as rows of its OWN feed in the item's table `doc-<id>` (`storage`: every
// writer its own feed), a burst of keystrokes batched into one row; each row keyed by its bytes' hash (written twice:
// one row). WHO MAY WRITE: the item's maker, or whoever its place's `edit` policy allowed at the row's time — the one
// check every collaborative edit has (`roles.mayWrite`); a row anyone else wrote is passed over by every reader
// (`storage`'s admission). Shared with chosen people as any item is (`share`: editors, viewers).
//
//   const codoc = await ctx.require("codoc");
//   const ref = await codoc.create({ board, title, audience })   // the item, and its maker's first change
//   await codoc.state(ref)                     // { text, marks, mayEdit, v, title, saving } — `v` grows with every change seen
//       // `saving`: { left, how, why } — how many of this page's changes are not saved yet; "saved", "saving" or "unsaved" (refused,
//       // or slow: kept and sent again); why the last try failed
//       // `gap`: null, or { changes, missing, text, cells } — changes here that build on `missing` others which have not come: they can't
//       // be shown in their place; `text` is what they typed, `cells` what they set
//   await codoc.splice(ref, pos, del, insert)  // an edit (positions: UTF-16 units, a text field's) → { text, v }
//   await codoc.mark(ref, start, end, name, value, on)
//   await codoc.set(ref, key, value)   // a cell (a sheet's `c:A1`, a slide's `s:<id>:title`; null: cleared); state's `cells`
//   await codoc.here(ref, at)   // this person has it open, at `at` ("3" or "3-9" in a text; a cell, a slide by its name) → the
//       // others editing it now, `[{ id, who, at, on }]` (`presence`). `at` false: closed
//   await codoc.fill(ref, { text, marks, cells })   // MANY AT ONCE (a file opened, a paste): `text` put first, `marks` [{ start, end, name,
//       // value }], `cells` [[key, value]] — as few changes as fit in rows, not one each
//   await codoc.state(ref, { since: v })   // with what it holds left out while `v` is still that (`own: true`: or all since is this page's own)
//   const m = await codoc.lift(ref)   await m.into(ref2)   m.done()   // moved with its item (`share`); `done` always, moved or not
// Every call takes and gives plain values: an app in its own frame reaches it through the host.
export async function start(ctx) {
  const [items, storage, space, roles, node] = await Promise.all(["items", "storage", "space", "roles", "node"].map(n => ctx.require(n)));
  const [glue, presence] = await Promise.all([ctx.require("doc-glue"), ctx.require("presence")]);
  await glue.default({ module_or_path: await ctx.require("doc-wasm") });
  // THIS PAGE's ACTOR: its own (every concurrent writer one of its own — two devices of one account too).
  const actor = crypto.getRandomValues(new Uint8Array(16));
  // ITS KINDS: the catalog's co-edited ones (`kinds.coedited`: a document — its text and marks —, a spreadsheet and a
  // presentation — their CELLS).
  const K = await ctx.require("kinds");
  const KINDS = { has: kind => K.coedited(kind) };
  const b64 = bytes => btoa(Array.from(bytes, c => String.fromCharCode(c)).join(""));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const keyOf = async bytes => node.hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).slice(0, 32);
  const parse = s => {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };

  const open_ = new Map(); // ref → Promise<{ doc, t, seen, v, it, r }>
  function open(ref) {
    if (!open_.has(ref))
      open_.set(
        ref,
        (async () => {
          // (A public space's, read from outside: its public description names where.)
          const it = await items.get(ref, { outside: await items.outsideOf(ref) });
          if (!it || !KINDS.has(it.kind)) throw new Error("not a document, a spreadsheet or a presentation");
          // ITS CHANGES are kept where its item is (`items.placeOf`: the one placement — a space's members or public
          // table, read from outside where public; a person's public tail or own account), opened the one way
          // (`content.table`). Never a test of its own (10-21: three branches here, a public space doc unreadable).
          const at = await items.placeOf(it);
          const sp = at.place && !at.outside ? at.place : null;
          const t = await (await ctx.require("content")).table(at.table(`doc-${it.id}`));
          await (t.settled ?? t.answer?.());
          const r = at.place ? await (at.outside ? roles.ofPublic.strict(at.place) : roles.of.strict(at.place)) : null;
          if (r) await r.settled;
          const R = await ctx.require("roles");
          // A ROW STANDS by its writer: the maker's, or an editor's as of the row's time; an unknown writer's not yet.
          const admitted = row => {
            const w = r.author(row);
            if (!w) return false;
            if (w === it.by) return true;
            return R.mayWrite({ action: "edit", item: { kind: it.kind, by: it.by, meta: it.meta }, writer: w, r, at: Number(parse(row.value)?.at) || Infinity }) === true;
          };
          if (r && t.admit) {
            t.admit(admitted);
            r.onChange?.(() => t.admit(admitted));
            r.onWriters?.(() => t.admit(admitted));
          }
          // (A document's OTHERS: its editors, by who signed what they wrote. In a person's own public place nobody else writes.)
          const may = (who, when) => who === it.by || R.mayWrite({ action: "edit", item: { kind: it.kind, by: it.by, meta: it.meta }, writer: who, r, at: when }) === true;
          const me = await space.me.strict();
          const near = r || at.public ? presence.of({ doc: it.id, device: sp?.self, me, author: id => (r ? r.author({ id }) : it.by), may, say: sp && !at.public ? word => hereSaid(sp, word) : null }) : null;
          const words = (rows, first) => near?.saw(rows.map(x => ({ ...parse(x.value), id: x.id ?? (r ? null : it.by) })), first); // (a person's own table says no writer: it is theirs)
          const rowsNow = () => t.rows().map(x => ({ key: x.key, c: parse(x.value)?.c })).filter(x => typeof x.c === "string");
          const had = rowsNow();
          const o = { doc: glue.Doc.load(actor, had.map(x => unb64(x.c))), t, seen: new Set(had.map(x => x.key)), v: 1, theirs: 1, it, r, sp, me, near, words, members: sp && !at.public, pending: [], slow: false, late: null, why: null, failed: 0, sending: null, timer: null, told: [], gap: null };
          all.add(o);
          words(t.rows(), true);
          gapOf(o, LATE_MS);
          t.onChange(() => {
            const fresh = rowsNow().filter(x => !o.seen.has(x.key));
            if (!fresh.length) return;
            const keys = new Set(fresh.map(x => x.key));
            words(t.rows().filter(x => keys.has(x.key)), false);
            fresh.forEach(x => o.seen.add(x.key));
            if (o.doc.apply(fresh.map(x => unb64(x.c)))) o.theirs = o.v += 1;
            gapOf(o, LATE_MS);
          });
          return o;
        })().catch(e => (open_.delete(ref), Promise.reject(e))),
      );
    return open_.get(ref);
  }

  // CHANGES THAT WAIT FOR ONE THAT IS NOT HERE: nothing of them shows until it comes. Another writer's may just be late, so it counts only after
  // LATE_MS; and then it is said, with what they typed, to be copied out (`state`: `gap`), and reported: how many, never what.
  // (1-2: until the release that keeps a change whose save failed, one lost left all that page made after it out, and nobody was told.)
  const LATE_MS = 60_000;
  function gapOf(o, after) {
    clearTimeout(o.gapTimer);
    o.gapTimer = setTimeout(() => {
      const w = JSON.parse(o.doc.waiting(o.t.rows().map(x => parse(x.value)?.c).filter(c => typeof c === "string").map(unb64)));
      const was = o.gap;
      o.gap = w.changes ? { changes: w.changes, missing: w.missing, text: w.texts.join("\n"), cells: w.cells } : null;
      if (o.gap && !was) ctx.failed("codoc: changes that wait", new Error(`${w.changes} change(s) of a ${o.it.kind} wait for ${w.missing} that never came`));
    }, after);
  }

  const moving = new Map(); // ref → until it has moved (`lift`)
  const opened = async ref => (await moving.get(ref), open(ref));

  // A BURST of changes written as ONE row (its bytes concatenated: `doc` loads them as each alone): 400 ms after the
  // last, or at once when the page goes. A CHANGE IS KEPT HERE UNTIL ITS SAVE IS ANSWERED: refused, or no answer, it is sent again by itself (5 s, then
  // twice as long each time, a minute at most), those made since with it. (12-31: it was let go when it was sent. One refused was then
  // missing for good, and as every change of a page builds on the one before, nobody could read any that page made after it: k190.)
  // One row at a time, in the order made; what landed though its answer never came is harmless, sent again (a change known is passed over).
  const [ROW_BYTES, PIECE, SLOW_MS, AGAIN_MS, AGAIN_MOST_MS] = [24_000, 6000, 15_000, 5000, 60_000]; // (PIECE: letters, 3 bytes each at most)
  const flush = o => {
    clearTimeout(o.timer);
    o.timer = null;
    return (o.sending ??= flushAll(o).finally(() => (o.sending = null)));
  };
  async function flushAll(o) {
    while (o.pending.length) {
      // (The account changed under this page: its changes are nobody else's to write.)
      if ((await space.me.strict()) !== o.me) throw new Error("not saved: another account is logged in now");
      let [n, size] = [1, o.pending[0].length];
      while (n < o.pending.length && size + o.pending[n].length <= ROW_BYTES) size += o.pending[n++].length;
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const p of o.pending.slice(0, n)) bytes.set(p, at), (at += p.length);
      try {
        const key = await keyOf(bytes);
        o.seen.add(key);
        const p = o.caret ?? undefined; // (where its writer is: `presence`)
        await o.t.put(key, JSON.stringify({ at: Date.now(), c: b64(bytes), p }));
        if (p != null) o.near?.edited(p);
      } catch (e) {
        o.why = ctx.say(e) ?? String(e?.message ?? e);
        clearTimeout(o.timer);
        o.timer = setTimeout(() => ctx.background("codoc: write again", flush(o)), Math.min(AGAIN_MS * 2 ** o.failed++, AGAIN_MOST_MS));
        throw e;
      }
      o.pending.splice(0, n);
      Object.assign(o, { why: null, failed: 0 });
      lateFrom(o);
    }
    o.told.splice(0).forEach(f => f());
  }
  // SLOW: nothing of what waits was answered for SLOW_MS.
  const lateFrom = o => {
    clearTimeout(o.late);
    o.slow = false;
    if (o.pending.length) o.late = setTimeout(() => (o.slow = true), SLOW_MS);
  };
  const write = (o, change) => {
    o.pending.push(change);
    if (o.pending.length === 1) lateFrom(o);
    o.v += 1;
    // (One that is being tried again waits for its turn: typing on never hurries it.)
    if (o.failed) return;
    clearTimeout(o.timer);
    o.timer = setTimeout(() => ctx.background("codoc: write", flush(o)), 400);
  };
  const standing = o => ({ left: o.pending.length, how: !o.pending.length ? "saved" : o.why || o.slow ? "unsaved" : "saving", why: o.why });
  addEventListener("pagehide", () => open_.forEach(p => ctx.background("codoc: flush on leaving", p.then(o => (o.near?.left(), flush(o))))));
  // NOT SAVED YET: the browser asks before the page closes, and an update of the app waits (`drafts.holds`).
  const all = new Set(); // every document opened here
  const owing = () => [...all].some(o => o.pending.length > 0);
  (await ctx.require("drafts")).holds(owing);
  addEventListener("beforeunload", e => owing() && (e.preventDefault(), (e.returnValue = "Your last changes to a document are not saved yet, and are lost if you leave.")));

  async function mayEdit(o) {
    const me = await space.me.strict();
    if (o.it.by === me) return true;
    if (!o.r) return false;
    return (await ctx.require("roles")).mayWrite({ action: "edit", item: { kind: o.it.kind, by: o.it.by, meta: o.it.meta }, writer: me, r: o.r }) === true;
  }

  async function create({ board = null, title = "", audience = null, kind = "doc" } = {}) {
    if (!KINDS.has(kind)) throw new Error(`not a kind written together: ${kind}`);
    const untitled = { doc: "Untitled document", sheet: "Untitled spreadsheet", deck: "Untitled presentation" }[kind];
    // (Who sees it, unless chosen: the one default — `audience.initialFor`.)
    audience ??= await (await ctx.require("audience")).initialFor(kind, board ? await items.boardOf.strict(board) : null);
    const ref = await items.submit({ board, title: String(title).trim() || untitled, body: "", kind, audience });
    const o = await open(ref);
    // ITS MAKER's FIRST CHANGE: the text object everyone else starts from (the only one: a second would be a second text).
    if (!o.seen.size) {
      const [doc, first] = glue.Doc.create(actor);
      o.doc = doc;
      write(o, first);
      await flush(o);
    }
    return ref;
  }

  async function state(ref, { since = null, own = false } = {}) {
    const o = await opened(ref);
    const about = async () => ({ v: o.v, ready: o.seen.size > 0, mayEdit: await mayEdit(o), title: o.it.title, kind: o.it.kind, saving: standing(o), gap: o.gap });
    if (since === o.v || (own && since >= o.theirs && since <= o.v)) return about();
    let text = "";
    let marks = [];
    let cells = {};
    try {
      text = o.doc.text();
      marks = JSON.parse(o.doc.marks());
      cells = JSON.parse(o.doc.cells());
    } catch {
      // (Its maker's first change not read yet: empty, said by `ready`.)
    }
    return { text, marks, cells, ...(await about()) };
  }

  async function splice(ref, pos, del, insert = "") {
    const o = await opened(ref);
    if (!(await mayEdit(o))) throw new Error("you may read this document, not edit it");
    // (A long paste goes as several changes: one has to fit in a row, 64 KB.)
    let text = String(insert);
    for (let first = true, at = pos; first || text; first = false) {
      let n = Math.min(PIECE, text.length);
      if (n < text.length && /[\uD800-\uDBFF]/.test(text[n - 1])) n -= 1; // (never between the two halves of one character)
      write(o, o.doc.splice(at, first ? del : 0, text.slice(0, n)));
      at += n;
      text = text.slice(n);
    }
    o.caret = placed(o, String(pos + String(insert).length));
    return { text: o.doc.text(), v: o.v };
  }

  async function mark(ref, start, end, name, value = null, on = true) {
    const o = await opened(ref);
    if (!(await mayEdit(o))) throw new Error("you may read this document, not edit it");
    write(o, o.doc.mark(start, end, name, value ?? undefined, on));
    return { marks: JSON.parse(o.doc.marks()), v: o.v };
  }

  // A CELL set (a sheet's cell, a slide's field; `value` null: cleared) → its cells now.
  async function set(ref, key, value = null) {
    const o = await opened(ref);
    if (!(await mayEdit(o))) throw new Error("you may read this, not edit it");
    write(o, o.doc.set(String(key), value == null ? undefined : String(value)));
    return { v: o.v };
  }

  // WHO ELSE EDITS IT NOW, AND WHERE (`presence`). In a text a place is said by the characters it stands by, and read back where they are now.
  const placed = (o, at) => (o.it.kind !== "doc" ? String(at).slice(0, 64) : String(at).split("-").slice(0, 2).map(n => o.doc.cursor(Number(n) || 0)).join("|"));
  const readAt = (o, p) => {
    if (o.it.kind !== "doc" || !p) return p || null;
    const at = p.split("|").slice(0, 2).map(c => o.doc.place(c));
    return at.includes(undefined) ? null : at.join("-");
  };
  // (The words of a space's documents: one table, read only while one of them is open here.)
  const hereOf = new Map(); // space id → Promise<its table>
  const hereTable = sp => {
    if (!hereOf.has(sp.id)) hereOf.set(sp.id, storage.table("here", sp).catch(e => (hereOf.delete(sp.id), Promise.reject(e))));
    return hereOf.get(sp.id);
  };
  // (One on its way at a time, and the newest after it: on a slow line none waits behind older ones.)
  const saying = new Map(); // space id → the word to be written next, or null
  function hereSaid(sp, word) {
    const busy = saying.has(sp.id);
    saying.set(sp.id, word);
    if (!busy) ctx.background("codoc: here", hereWritten(sp).finally(() => saying.delete(sp.id)));
  }
  async function hereWritten(sp) {
    const t = await hereTable(sp);
    for (let w; (w = saying.get(sp.id)); ) saying.set(sp.id, null), await t.put(`at-${String(sp.self).slice(0, 16)}`, JSON.stringify({ ...w, at: Date.now() }), false);
  }
  async function listen(o) {
    const t = await hereTable(o.sp);
    const ours = () => t.rows().filter(x => parse(x.value)?.d === o.it.id);
    o.words(ours(), true);
    t.onChange(() => o.words(ours(), false));
  }
  const AWAY_MS = 20_000; // (not asked for so long: closed, or a tab nobody looks at)
  async function here(ref, at = "") {
    const o = await opened(ref);
    if (!o.near) return [];
    clearTimeout(o.away);
    if (at === false) return o.near.left(), [];
    if (o.members) o.listening ??= ctx.background("codoc: who is here", listen(o).catch(e => ((o.listening = null), Promise.reject(e))));
    await o.listening;
    try {
      if (at !== "" && at != null) o.caret = placed(o, at);
    } catch {
      // (Its text is not here yet, or shorter than the editor's for a moment: where it was before.)
    }
    o.away = setTimeout(() => o.near.left(), AWAY_MS);
    // (Nobody else could have it open: nothing is said.)
    if (o.members && (o.r.members?.().length ?? 0) < 2) return [];
    const found = document.hidden || !(await mayEdit(o)) ? o.near.others() : o.near.here(o.caret);
    return found.map(x => ({ ...x, at: readAt(o, x.at) }));
  }

  // MANY AT ONCE: each change as large as surely fits in a row (what it says counted whole: packed, it is a fraction of that).
  const FILL = 16_000;
  // (A large file takes seconds to write: the page goes on between.)
  async function fill(ref, { text = "", marks = [], cells = [] }) {
    const o = await opened(ref);
    if (text) await splice(ref, 0, 0, text);
    if (!(await mayEdit(o))) throw new Error("you may read this, not edit it");
    let [ms, cs, size, made] = [[], [], 0, 0];
    const go = () => size && (write(o, o.doc.fill(ms, cs)), made++, ([ms, cs, size] = [[], [], 0]));
    const room = n => (size + n > FILL && go(), (size += n));
    const utf8 = s => (s == null ? 0 : new TextEncoder().encode(String(s)).length);
    for (const { start, end, name, value = null } of marks) (room(24 + utf8(value)), ms.push([start, end, name, value]));
    for (const [key, value] of cells) {
      room(16 + utf8(key) + utf8(value));
      cs.push([String(key), value == null ? null : String(value)]);
      if (made > 2) await new Promise(f => setTimeout(() => ((made = 0), f())));
    }
    go();
    return { v: o.v };
  }

  // MOVED WITH ITS ITEM (`share`): `lift(ref)` → `{ into(ref2), done() }`. All that is written is saved first; then whoever wants this document waits
  // (an editor open on it) until `done()`, so nothing is written where it was. `into` writes it in its new place, and only once all of it is saved there
  // takes this writer's rows back where it was, so what was public there is not left public (10-21).
  // (1-2: where it was went first, and it was written anew as ONE row: a document over some 45 KB is refused as one, and was gone.)
  async function lift(ref) {
    const o = await opened(ref);
    while (o.pending.length) await flush(o);
    let free;
    moving.set(ref, new Promise(r => (free = r)));
    // (Compacted where that fits in a row; else the changes as they are, each writer's, which did.)
    const whole = o.doc.save();
    const parts = whole.length <= ROW_BYTES ? [whole] : o.t.rows().map(x => parse(x.value)?.c).filter(c => typeof c === "string").map(unb64);
    async function into(to) {
      open_.delete(ref);
      const n = await open(to);
      n.doc.apply(parts);
      n.theirs = n.v += 1;
      n.pending.push(...parts);
      lateFrom(n);
      // (Refused: sent again by itself, and waited for; the browser asks before the page closes.)
      const there = new Promise(r => n.told.push(r));
      ctx.background("codoc: its first save in its new place", flush(n));
      await there;
      // (Only its OWN rows, as `content` counts them: the writer by its roles; a person's own table is all theirs.)
      await o.t.putRows(o.t.rows().filter(row => !o.r || o.r.author(row) === o.me).map(x => [x.key, ""]));
    }
    return { into, done: () => (moving.delete(ref), free()) };
  }

  return { create, state, splice, mark, set, fill, here, lift };
}
