// STORAGE, a capability: the logged-in ACCOUNT's tables (notes, pins, …). It composes: the core (a tail under one key:
// read, sealed, written, flushed into its tree), `feed` (a row as a version, and the merge), `membership` (whose feeds
// count), `blocks` (tree blocks) and `access` (the grant and the keys that come with it).
//
// Every node writes its OWN FEED of a table — a tail under its node key, labelled `t/<table>` — and reads the table as
// the MERGE of the feeds of the account's nodes (ARCHITECTURE: every writer its own feed; versions are causal). Any
// SITE the person allows reads and writes the same table (the grant is per site and table; the first time, the node asks them). Every feed is
// followed, so a row written elsewhere arrives here as it lands.
//
// Nothing is asked of the network that is not known to exist (a GET of a tail nobody wrote gets no answer): each
// writer's CATALOG feed lists the tables it has a feed of, listed BEFORE the feed is made; the account's DIRECTORY (its
// shared catalog) lists the nodes that have feeds, and its channels.
//
//   const notes = await (await ctx.require("storage")).table("notes");
//   notes.rows()                [{ key, value, id }]
//   await notes.put(key, value)   await notes.remove(key)   notes.onChange(fn)
// HISTORY's retention (baseline; a plan raises it later): the roots a table had are kept this long, at most this many.
const HISTORY = { days: 7, roots: 200 };
// A SPACE's own retention (its setting, `roles` hands it here): at most the plan's (HISTORY.days); 0: no history kept.
const retention = new Map(); // space id → days
const daysFor = sp => Math.min(HISTORY.days, retention.get(sp?.id ?? sp) ?? HISTORY.days);
// A KEYS WAIT, its ROOT FIRST: the node's word lists what waits ("3 waiting: key change by a: on a waiting operation b /
// …"), chains and root alike, and a report cuts it (12-25, live: six said the chain and were cut before the root).
export function rootFirst(said) {
  const waits = /\d+ waiting: (.*?), \d+ refused\)/s.exec(said)?.[1].split(" / ") ?? [];
  const roots = waits.filter(w => !w.includes(": on a waiting operation"));
  return roots.length ? `waits at the root on ${roots.join(" / ")} — ${said}` : said;
}
// WHAT A SAVED ROW IS, in a few facts: its key, and of a row that is an object its kind, title, first words, emoji and act.
export function rowFacts(rows = []) {
  return rows.slice(0, 8).map(([key, value]) => {
    if (value === null || value === "") return { key, gone: true };
    if (typeof value !== "string" || value[0] !== "{" || value.length > 200_000) return { key };
    try {
      const v = JSON.parse(value);
      const s = (x, n) => (typeof x === "string" ? x.slice(0, n) : undefined);
      return { key, kind: s(v.kind, 24), title: s(v.title ?? v.name ?? v.subject, 80), text: s(v.body, 300), emoji: s(v.emoji, 24), act: s(v.act, 24) };
    } catch {
      return { key };
    }
  });
}
export async function start(ctx) {
  const fault = await ctx.require("fault");
  const { Fault } = fault;
  const auth = await ctx.require("auth");
  // What a space is: its keys and its own tables' names (the account, here).
  const space = await ctx.require("space");
  // Who may read and write a table here: the person's grant for this site, and the table's key that comes with it.
  const access = await ctx.require("access");
  const { core, glue, ask, listen, WAIT, within, contract, onContract, changed: wrote, dataChanged } = await ctx.require("node");
  const tailCode = await ctx.require("tail-wasm");
  // A table's tree lives in Sealed contracts, sealed whole (a public table's, in Block contracts): the core names them
  // from this code.
  core.set_block_code(await ctx.require("block-wasm"));
  core.set_sealed_code(await ctx.require("sealed-wasm"));
  const Core = glue.CraftworksCore;
  // Tree blocks go through the ONE door for them (fetch raced against parity, put).
  const blocks = await ctx.require("blocks");
  // A row as a VERSION, and the MERGE of feeds: its own package.
  const feed = await ctx.require("feed-glue");
  await feed.default({ module_or_path: await ctx.require("feed-wasm") });
  const nodeDoor = await ctx.require("node");
  const { bytes, hex } = nodeDoor;
  const QUIET_MS = 60000; // a tail with rows flushes after this long with no write
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  // The account's own CHANNELS: one shared tail each, outside the catalog's feeds (the MLS group's, which `membership`
  // reads to say whose feeds count).
  const { catalog: CATALOG, members: MEMBERS, channel: CHANNEL } = space.tables;
  const CHANNELS = new Set([CHANNEL]);
  // NOT SEALED BY A GROUP'S GENERATION: a channel (read before any); a CATALOG — the directory a group's tables are
  // found by (their addresses; each table sealed by its own generation): written at registration, before any tree
  // (10-28 live: the account's catalog waited on a generation that did not exist yet, and its keys never joined); and the
  // KEY STORE — the saved trees, keyed by the data seed (`identity::KEYSTORE`): what a group's state is saved in cannot
  // wait on that group.
  const UNGROUPED = new Set([CHANNEL, CATALOG, "beekem"]);
  // Tables whose key comes with ANY grant of the site: the catalog, and the space's members.
  const ANY_GRANT = new Set([CATALOG, MEMBERS]);

  // A tail's VIEW, walked to the end: the tail names the tree's root; a view that needs tree blocks names their
  // contracts, fetched (raced, rebuilt if missing) until the rows are all there; one that names EPOCHS gets their keys
  // for this table from the identity (none, for an epoch this node has no key of: what is sealed with it stays
  // unread). Returns the last view: `{ kind: "tail", tail: { rows, … } }`, or `tail-unreadable`.
  // PROGRESS, not a count of rounds: a walk goes on while each round asks for something not asked before (a big
  // table — many epochs' keys — needs many rounds), and stops after STALLED rounds that ask for nothing new.
  const STALLED = 3;
  const progress = () => {
    const asked = new Set();
    let stalled = 0;
    return v => {
      const wanted = v.kind === "tail-keys" ? v.epochs.map(e => `e${e}`) : (v.blocks ?? []);
      const fresh = wanted.filter(x => !asked.has(x));
      wanted.forEach(x => asked.add(x));
      stalled = fresh.length ? 0 : stalled + 1;
      return stalled < STALLED;
    };
  };
  const STILL = "Part of what is already saved there has not arrived from the network yet";
  async function settle(view, app, { afresh = false } = {}) {
    const going = progress();
    for (let round = 0; view.kind === "tail-need" || view.kind === "tail-keys"; round++) {
      if (!going(view)) throw new Fault("not-yet", `${app}: the tree did not finish loading`, { message: `${app}: the tree did not finish loading (${round} rounds, the last ${STALLED} asked nothing new)`, d: { app, rounds: round, still: STILL } });
      if (view.kind === "tail-keys") await epochKeys(view.id, view.epochs, app);
      else await blocks.fetch(view.id, view.blocks, app, { afresh });
      view = JSON.parse(core.tail_view(bytes(view.id)));
    }
    if (view.kind === "tail-unreadable") throw new Fault("sealed", `${app}: unreadable here`, { message: `${app}: ${view.said}`, d: { app } });
    return view;
  }

  // A PAGE of one tail (phase 3, Reads): `{ lo, hi, after, reverse, limit }` (keys as text) → `{ rows: [[key bytes,
  // stored value bytes]], next }` — the blocks on its path fetched, and only those.
  // A PAGE ALREADY ASKED IS NOT ASKED TWICE (FOUNDATION §2 R6): one read per (tail, range, after, order, limit) in flight
  // — a second identical ask JOINS it (the same promise). Once it ends it is forgotten: asked again, the core answers from
  // the blocks and keys it now holds. (11-05, v457, the owner's page after login: a page late past WAIT.hint told its
  // readers to read again; they asked the same pages of the same writers while the first asks were still open, every
  // 1–2 s — each one more key ask of the identity, whose queue filled; answered 10–243 s later, the page stalled ~15 min.)
  const pagesAsked = new Map(); // JSON [idHex, lo, hi, after, reverse, limit] → the page being read
  function pageOf(idHex, app, { lo = "", hi = "", after = "", reverse = true, limit = 50 } = {}) {
    const k = JSON.stringify([idHex, lo, hi, after, reverse, limit]);
    if (pagesAsked.has(k)) return pagesAsked.get(k);
    const p = pageRead(idHex, app, { lo, hi, after, reverse, limit }).finally(() => pagesAsked.get(k) === p && pagesAsked.delete(k));
    pagesAsked.set(k, p);
    return p;
  }
  async function pageRead(idHex, app, { lo, hi, after, reverse, limit }) {
    const b = x => (x ? enc.encode(x) : new Uint8Array(0));
    const going = progress();
    for (let round = 0; ; round++) {
      const v = JSON.parse(core.tail_page(bytes(idHex), b(lo), b(hi), reverse, b(after), limit));
      if (v.kind === "tail-page") return { rows: v.rows.map(([k, val]) => [bytes(k), bytes(val)]), next: v.next ? dec.decode(bytes(v.next)) : null };
      if ((v.kind === "tail-keys" || v.kind === "tail-need") && !going(v)) throw new Fault("not-yet", `${app}: a page did not finish loading`, { message: `${app}: a page did not finish loading (${round} rounds, the last ${STALLED} asked nothing new)`, d: { app, rounds: round, still: STILL } });
      if (v.kind === "tail-keys") await epochKeys(v.id, v.epochs, app);
      else if (v.kind === "tail-need") await blocks.fetch(v.id, v.blocks, app);
      else if (v.kind === "tail-unreadable") throw new Fault("sealed", `${app}: unreadable here`, { message: `${app}: ${v.said}`, d: { app } });
      else throw new Error(`${app}: ${v.said ?? v.kind}`);
    }
  }

  // REFUSING: set by `keys` when the group says this node was REMOVED from the account. From then on it writes
  // nothing — not even sealing rows over, which would take them out of reach of the nodes that remain.
  let refusing = null;

  // Tails holding rows sealed with an epoch this node had no key of when read: `id` → { app, epochs }. When a key
  // arrives (`craftworks:keys`: the identity kept an epoch — this node caught up, or joined, or another device of the
  // account moved the group), they are given it and read again: a device added while this page is open is read.
  const unkeyed = new Map();
  // A space table's ALTERNATE keys: another branch's key of a FORKED epoch (MLS, before the tree), as this table's key in
  // that epoch — kept HERE (K8.6: no MLS group holds them, and the identity holds ONE secret an epoch), READ from the
  // space's `keys-history` (`a<epoch>~<tag>`, epoch below 2^24) once a space (`readAlternates`), so what was written on
  // any branch reads. (The bridge's other rows — the MLS epochs, a dropped tree's generations — are the node's to hold:
  // `keys_round::cross_bridge`, G2c 3b; this page writes no bridge row.)
  const alternateKeys = new Map(); // space id → [{ epoch, secret }]
  function keepAlternates(sp, list) {
    const had = alternateKeys.get(sp.id) ?? [];
    const seen = new Set(had.map(a => `${a.epoch}~${a.secret}`));
    const add = list.filter(a => !seen.has(`${a.epoch}~${a.secret}`));
    if (!add.length) return 0;
    alternateKeys.set(sp.id, [...had, ...add]);
    dispatchEvent(new CustomEvent("craftworks:keys", { detail: { space: sp.id } }));
    return add.length;
  }
  const alternatesRead = new Set(); // space ids whose `keys-history` was read for its alternates
  async function readAlternates(sp) {
    const t = await table(space.tableOf(sp, "keys-history"), sp);
    await t.settled;
    const list = [];
    for (const x of t.rows()) {
      const e = x.value && x.key.startsWith("a") ? Number(x.key.slice(1).split("~")[0]) : NaN;
      if (Number.isInteger(e) && e < 2 ** 24) list.push({ epoch: e, secret: String(x.value) });
    }
    return list.length ? keepAlternates(sp, list) : 0;
  }
  async function alternates(id, app, sp) {
    // (Read once a space, in the background: its rows arriving say `craftworks:keys`, and its tables read again.)
    if (!alternatesRead.has(sp.id)) (alternatesRead.add(sp.id), ctx.background("storage: a space's alternate keys", readAlternates(sp)));
    const lost = alternateKeys.get(sp.id) ?? [];
    for (const l of lost) core.tail_epoch_key_also(id, l.epoch, bytes(glue.epoch_table_key(bytes(l.secret), app)));
    return lost.length;
  }
  // WHAT DOES NOT READ here, per space (`problemsIn`): a table with no key for an epoch, a sealed one that does not
  // open, another member's feed that fails — what this page reports into the space (`conversation.reportReads`), so any
  // member sees it on Members & roles without asking for a log. Cleared when it reads after all.
  const problems = new Map(); // space id (hex) → Map(what → when)
  const problemKinds = new Map(); // `${space}|${what}` → its kind
  const spaceKey = x => (!x ? null : typeof x === "string" ? x : hex(x));
  // What settles WHY a read fails (into the report, so it can be resolved from the report alone — never a key, never
  // content): the epoch the failure names; whether this page holds that epoch's key for the table; the tree's newest
  // generation here and whether it places this account; the other branches' epochs it keeps keys of.
  async function diagnose(spObj, table, why) {
    const e = Number((/epoch (\d+)/.exec(why) ?? [])[1]);
    const d = { ep: Number.isFinite(e) ? e : null };
    if (!spObj) return d;
    const tree = (await ctx.require("members")).group(spObj);
    const gens = (await tree.generationNumbers()).map(Number);
    d.at = gens.length ? Math.max(...gens) : null;
    d.placed = tree.placed();
    d.lost = (alternateKeys.get(spObj.id) ?? []).map(l => l.epoch).slice(-8);
    if (d.ep != null && table) {
      const k = await (await ctx.require("access")).keyAt(table, d.ep, { space: spObj.id }).catch(e => ({ why: e?.message ?? String(e) }));
      d.held = !!k?.key;
      if (!k?.key) d.heldWhy = String(k?.why ?? "").slice(0, 60);
    }
    return d;
  }
  // `kind`: "key" (this device holds no key for the table at all — its keys UNREADABLE here), "history" (an earlier
  // epoch's key not given: its node asks the members), "sealed", "feed" (another member's feed failing: theirs).
  const problem = (sp, what, spObj = null, table = null, kind = "sealed") => {
    const k = spaceKey(sp);
    if (!k) return;
    const m = problems.get(k) ?? new Map();
    problemKinds.set(`${k}|${String(what).slice(0, 160)}`, kind);
    const w = String(what).slice(0, 160);
    // New here: also into the day's public health bag (`index.health`, once a kind per space per hour), with what
    // settles its cause.
    if (!m.has(w))
      ctx.background("storage: diagnose", diagnose(spObj, table, w)
        .catch(e => ({ diag: String(e?.message ?? e).slice(0, 60) }))
        .then(d => ctx.require("index").then(ix => ix.health({ k: "cannot-read", s: k.slice(0, 6), why: w, d }))));
    m.set(w, Date.now());
    problems.set(k, m);
  };
  const solved = (sp, prefix) => problems.get(spaceKey(sp))?.forEach((_, w, m) => w.startsWith(prefix) && m.delete(w));
  async function epochKeys(idHex, epochs, app) {
    const spaceId = spaceOfTail.get(idHex) ?? null;
    for (const e of epochs) {
      const k = await access.keyAt(app, e, { catalog: app === CATALOG, space: spaceId });
      core.tail_epoch_key(bytes(idHex), e, k.key ? bytes(k.key) : new Uint8Array(0), false);
      const u = unkeyed.get(idHex) ?? { app, epochs: new Set() };
      if (k.key) (u.epochs.delete(e), solved(spaceId, `${app}: no key for epoch ${e}`));
      else {
        u.epochs.add(e);
        ctx.log("table sealed", { what: `${app}: no key here for epoch ${e} (${k.why})` });
        // (An EPOCH's key not here is its HISTORY — its node asks the members — never this device's keys unreadable.)
        problem(spaceId, `${app}: no key for epoch ${e} (${k.why})`, null, null, "history");
        // A space's epoch this identity was never given (its history): the IDENTITY noted it as it answered no key
        // (`TableKeyAt`), and the NODE asks the space's members for it (G2c 3c — `history_round::gaps`); this page only
        // asks its node now (`members`, `craftworks:key-missing`), and reads this table again when the key arrives
        // (`craftworks:keys`).
        // (An ACCOUNT table's epoch — a generation of the account's tree its node has not reached yet — asked the same
        // way, `space: null`: G2c 3d, the page holds no account tree to tell its tables.)
        dispatchEvent(new CustomEvent("craftworks:key-missing", { detail: { space: spaceId ? spaceKey(spaceId) : null, epoch: e } }));
      }
      if (u.epochs.size) unkeyed.set(idHex, u);
      else unkeyed.delete(idHex);
    }
  }
  // WRITES MOVE ONTO THE NEWEST EPOCH: an open tail seals with the epoch current when it opened; when the group has
  // moved since (a node removed: it holds the older epochs), what is written from now on is sealed with the newest.
  let resealing = null;
  // ONE PASS AT A TIME, and keys arriving DURING a pass run ONE MORE after it (`resealAgain`): never joined into the
  // pass in flight, which asked some tables before the keys came (11-25, k94 on fz: an account's tree made mid-pass;
  // the tables the pass had already asked kept "no generation to write with" and every write to them was refused).
  let resealAgain = false;
  // A WRITE SEALS ITS OWN TABLE (`sealOwn`: the table object it writes — 10-22, measured: a chat send waited ~20 s
  // while every table open on the page asked the identity for its newest key, one after another; the walk over all of
  // them is the keys' event's, below). Never a lookup by its id: the table open under that id may be ANOTHER object
  // (12-08, k94-keys-late #3 on c2d4b87: `spaces` left behind by a reopen while its write held it; the write sealed the
  // new one, its own stayed "no generation to write with" for good).
  const sealOwn = (idHex, t) => sealTables([[idHex, t]]);
  const sealNewest = () => {
    if (resealing) return (resealAgain = true), resealing;
    resealing = sealTables(live).finally(() => ((resealing = null), resealAgain && ((resealAgain = false), sealNewest())));
    return resealing;
  };
  // (THREE TABLES AT ONCE, each sealed as its own answer comes — never the identity's four places, so what a person does
  // is asked beside it. 12-25, 20 spaces open and each answer 310 ms away: one after another, a keys event kept the node
  // busy for 25 s, and what waits for an idle node — every other space's unread — with it.)
  const sealTables = tables => {
    const left = [...tables];
    const three = async () => {
      for (let x; (x = left.shift()); ) await sealTable(x);
    };
    return Promise.all([three(), three(), three()]);
  };
  const sealTable = async ([idHex, t]) => {
    const w = t?.sealing;
    if (!w) return;
    const e = await ctx.optional("storage: access.keyAt", access.keyAt(w.app, -1, { catalog: w.catalog, space: w.space }), () => ({}));
    // NO GENERATION TO WRITE WITH (the mark cleared: the tree places one the list puts out): nothing written until
    // the node marks one (asked by the next write: `identity.writing`).
    if (!e.key) {
      // (WHY none, kept: a write still unmarked names it — `identity.writing`'s wait never said what refused it.)
      w.why = String(e.why ?? "no key");
      if (w.epoch !== -1) (core.tail_no_writing(bytes(idHex)), (w.epoch = -1), (w.key = null));
      return;
    }
    w.why = null;
    // ANOTHER generation to write with — the mark moves either way (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE
    // WHO SEALS": a clean tree's current one may be below one held to read) — or the SAME epoch with another key (a
    // fork healed: the winner's key for that epoch).
    if (e.epoch === w.epoch && e.key === w.key) return;
    core.tail_epoch_key(bytes(idHex), e.epoch, bytes(e.key), true);
    const healed = e.epoch === w.epoch;
    if (healed && w.sp) await ctx.background("storage: alternates", alternates(bytes(idHex), w.app, w.sp));
    w.epoch = e.epoch;
    w.key = e.key;
    ctx.log("table sealing", { what: `${w.app}: writes now with epoch ${e.epoch}${healed ? " (its winning key: a fork healed)" : ""}` });
  };
  addEventListener("craftworks:keys", () => sealNewest());
  // THE TABLES WAITING FOR AN EPOCH's KEY given it when keys arrive (R3) — ONE pass at a time, and keys arriving DURING
  // a pass run another after it (`rekeyAgain`): never dropped (11-06, v458, the owner's first page after login: a
  // keys event coming while a pass still asked the busy identity was dropped, and the space stayed unreadable until a
  // reload). A table read UNREADABLE for that epoch (its "no key" is the core's answer until the core is given the
  // key: a read again alone never opens it) opens in place; one whose open FAILED so (R4: not kept) is opened anew by
  // the page (`craftworks:reopen`).
  let rekeying = null;
  let rekeyAgain = false;
  const rekey = () => {
    if (!unkeyed.size) return;
    if (rekeying) return void (rekeyAgain = true);
    rekeying = (async () => {
      let gone = 0;
      for (const [idHex, u] of [...unkeyed]) {
        await ctx.background("storage: epochKeys", epochKeys(idHex, [...u.epochs], u.app));
        if (unkeyed.has(idHex)) continue;
        const t = live.get(idHex);
        if (!t) {
          if (waiting.delete(idHex)) (tails.delete(idHex), (gone += 1));
          continue;
        }
        if (t.lazy) {
          t.poke();
          continue;
        }
        const v = await ctx.optional("storage: settle", settle(JSON.parse(core.tail_view(bytes(idHex))), u.app), () => null);
        if (v?.tail) {
          ctx.log("table opened", { what: `${u.app}: the epoch key arrived` });
          waiting.delete(idHex);
          solved(t.spaceId, `${u.app}: unreadable`);
          t.took(v.tail);
        }
      }
      if (gone) (ctx.log("tables reopened", { what: `${gone} table(s) whose open failed unreadable: opened again with the key` }), tellReopen(gone));
    })().finally(() => ((rekeying = null), rekeyAgain && ((rekeyAgain = false), rekey())));
  };
  addEventListener("craftworks:keys", rekey);

  let saves = 0; // this page's saves, numbered (each its own `save` process)
  const tails = new Map(); // id hex -> Promise<tail> (opened once per page)
  // R3 (FOUNDATION.md §2): what did NOT read here — UNREADABLE (sealed with a key not held), or opened with NO KEY —
  // is not terminal: when keys arrive (`craftworks:keys`, or the account's group turns member) every such tail leaves
  // the caches, with the merged tables and the directory built on it, and the page is told to show what it is on again
  // (`craftworks:reopen`): opened anew, with the keys now held. No reload.
  const waiting = new Set(); // id hex of tails read unreadable
  const mergedNow = new Map(); // at → the merged table, once open
  let reopenedAt = 0;
  let reopenPasses = 0; // passes begun (an open that ends keyless after one began during it asks again: `tailAt`)
  async function reopenAfterKeys() {
    reopenPasses += 1;
    // UNREADABLE ones: read again IN PLACE — a table that opens now changes, and whoever reads it draws again. A space
    // table first takes its space's alternates as they are NOW (another branch's keys a member handed over the bridge).
    for (const idHex of [...waiting]) {
      const t = live.get(idHex);
      if (t?.sealing?.sp) await ctx.optional("storage: alternates", alternates(bytes(idHex), t.sealing.app, t.sealing.sp), () => 0);
      ctx.background("storage: live.get", t?.reread());
    }
    // A merged table's writer feeds that did not open: gathered again (merged in as they arrive).
    for (const m of mergedNow.values()) m.retryFailed?.();
    // Opened with NO KEY: left behind only when its key is held NOW (its key is set when it opens) — one still without
    // a key stays as it is (never a loop of reopening what cannot open).
    const out = [];
    const how = []; // per table left behind: whether its open had ENDED (k94 on c2d4b87: one dropped mid-open, inferred)
    for (const [idHex, t] of [...live]) {
      if (!t.keyless?.()) continue;
      const k = await ctx.optional("storage: access.key", access.key(t.app, { space: t.spaceId }), () => ({}));
      if (k.key) (out.push(idHex), how.push(`${t.app}: its open ${t.opening?.() ? "still running" : "ended"}`));
    }
    if (!out.length) return 0;
    for (const idHex of out) (tails.delete(idHex), live.delete(idHex), waiting.delete(idHex), unkeyed.delete(idHex));
    for (const [k, p] of [...opening]) ctx.background("storage: p.then", p.then(t => out.includes(hexOf(t.id)) && opening.get(k) === p && opening.delete(k)));
    for (const [at, m] of [...mergedNow]) if (m.built.some(id => out.includes(id))) (tables.delete(at), mergedNow.delete(at));
    if (directoryTail && out.includes(hexOf(directoryTail.id))) (directoryOpen = null), (directoryTail = null);
    ctx.log("tables reopened", { what: `${out.length} table(s) opened before their key was held: opened again with it (${how.join("; ")})` });
    tellReopen(out.length);
    return out.length;
  }
  // The page shown again (at most every 30 s): its components open them anew. One asked inside the 30 s is told at
  // their end, never dropped (a second table's key arriving just after the first's reopened nothing).
  let reopenOwed = null;
  function tellReopen(n) {
    const wait = reopenedAt + 30000 - Date.now();
    if (wait <= 0) return void ((reopenedAt = Date.now()), dispatchEvent(new CustomEvent("craftworks:reopen", { detail: { tables: n } })));
    reopenOwed ??= setTimeout(() => ((reopenOwed = null), tellReopen(n)), wait);
  }
  let reopenTimer = null;
  const reopenSoon = () => (clearTimeout(reopenTimer), (reopenTimer = setTimeout(reopenAfterKeys, 500)));
  addEventListener("craftworks:keys", reopenSoon);
  ctx.background("storage: ctx.require", ctx.require("lifecycle").then(l => l.on("account", (_, to) => to === "MEMBER" && reopenSoon())));
  const live = new Map(); // id hex -> tail, for what the node pushes
  // A TAIL's SPACE, by its id — a fact of the id (its owner and label), kept for good: `epochKeys` asks a read's epoch
  // keys in the right scope even while its table is left behind by a reopen (`live` then holds none, or another object).
  const spaceOfTail = new Map(); // id hex -> space id bytes (or null: the account's)
  const ownKeys = new Set(); // this node's writer keys in the spaces opened (its own feeds)
  listen(said => {
    const t = (said.kind === "tail" || said.kind === "tail-need" || said.kind === "tail-keys") && live.get(said.id);
    if (t) t.pushed(); // (first: a step of it on its way may just have been passed over)
    // A LAZY tail (read by pages: phase 3) is only told; its readers page again (the blocks they hold are reused).
    if (t?.lazy) return void t.poke();
    if (t)
      settle(said, t.app).then(
        v => {
          ctx.log("table changed", { what: `${t.app}: seq ${v.tail.seq}, pushed by the node` });
          t.took(v.tail);
        },
        e => (ctx.failed("table changed", e, `${t.app}: ${e.message}`), t.openAgain(e)),
      );
  });

  // ONE TAIL: writer `owner`'s (a key, hex) tail of `app`. `known`: whether it exists (true), is new (false: opened
  // empty, no read), or is unknown (null: read). `beforeCreate`: run once before its first write makes it (a listing
  // only this account reads, its directory); `afterCreate`: once it is made (every listing others read by). `sealWith`
  // (hex): its sealing key, given (a space's epoch log: its epoch's own), instead of the table's.
  // `space` (id bytes): the space it belongs to, not the account — signed in that space, with no site grant. Its rows AS
  // STORED are `raw()` (bytes); `rows()` are its view's.
  // BLINDED NAMES (phase 4, Lifecycle): an account's or a space's table lives at a label only its readers can tell —
  // its name blinded under its own key (`blind_name`), so hosting nodes see neither which table a tail is nor, by a
  // shared prefix, which feeds are one space's. Found by name (catalogs, members, channels, epoch logs) or read by
  // anyone (public tails): at their names.
  // WHERE IT IS comes from its writer's CATALOG (`catalog`: the one place a table's place is kept — `placeOf` reads
  // it, `notePlace` writes it, both only here): not listed or never made — not looked for, made at its blinded name by
  // its first write; anything else — read at its blinded name, the one place. "Never made" only when the node ANSWERED.
  const opening = new Map(); // `${owner}|${app}` → Promise<the tail>
  const opensLog = [];
  // A table FOUND BY ITS NAME (never blinded): catalogs, members, channels, epoch logs, public tails.
  const byNameTable = (app, opts) => !!(opts.public || opts.sealWith || opts.catalogKey || CHANNELS.has(app) || ANY_GRANT.has(app) || (opts.space?.tables && Object.values(opts.space.tables).includes(app)));
  // Its blinded name, under its key (null: no key here).
  const blinded = async (app, inSpace) => {
    const { key } = await access.key(app, { space: inSpace?.idBytes ?? inSpace });
    return key ? glue.blind_name(bytes(key), app) : null;
  };
  // NOT LISTED IS NOT FOR GOOD (R2 with R6): a table opened as not listed in its writer's catalog is read once the
  // catalog lists it — the catalog is followed, so its listing arrives as a push (10-15, fx: another page of the
  // account made the first space; this page's `spaces`, opened as not listed, never heard of it until reloaded).
  // (`listed`: the list's own test — a catalog's place for the table, the directory's row for a node or a channel.)
  const whenListedIn = (list, listed, p) => {
    const off = list.onChange?.(() => {
      if (!listed()) return;
      if (typeof off === "function") off();
      ctx.background("storage: listed now", p.then(t => t.assumed && ((t.assumed = false), t.reread())));
    });
    return p;
  };
  const whenListed = (cat, app, p) => whenListedIn(cat, () => !["unlisted", "none"].includes(placeOf(cat, app)), p);
  // (Each opener's INTENT: a member's open — every one but an outside reader's, `follow: false` — has the shared tail
  // followed.)
  function tail(owner, app, opts = {}) {
    return Promise.resolve(tailOf(owner, app, opts)).then(t => (opts.follow !== false && t?.follow?.(), t));
  }
  function tailOf(owner, app, opts = {}) {
    const inSpace = opts.space ?? null;
    const byName = byNameTable(app, opts);
    // A table found by its NAME: only whether its catalog lists it (not listed or never made: not looked for).
    if (byName) {
      const { catalog: cat = null, ...rest } = opts;
      // A PUBLIC table of a space (`pub-…`): also named in the space's open writers list by its writer (`listPublic`).
      const pubIn = opts.public && inSpace?.id ? inSpace : null;
      const listPub = () => (pubIn ? listPublic(pubIn, owner, app) : Promise.resolve());
      // (One of this account's own: its catalog notes it, then the open list names it — both once it is MADE.)
      const made = { ...rest, ...(cat && ownKeys.has(owner) ? { beforeCreate: null, afterCreate: () => notePlace(cat, app, "blinded").then(listPub) } : {}) };
      if (!cat) return tailAt(owner, app, app, made);
      return cat.answer().then(async () => {
        const place = placeOf(cat, app);
        if (place === "unlisted" || place === "none") {
          // Not in a catalog this reader opens — but named in the space's OPEN writers list: read by its name (a newcomer
          // before it holds the epochs the catalog is sealed with: fx 10-17, a node's key operations never read).
          // A PUBLIC table is read by its name whatever its writer's catalog or the open list say (10-23): it is in the clear
          // and judged by what it holds — found through a catalog sealed with its writer's newest generation, the key
          // operation that would give that generation could never be read (Craftworks: the owner's own operations waited
          // for ever on a predecessor in a feed no catalog this page opens listed).
          // …only where its writer NAMED it there (`listPublic`): never read "whatever they say" (owner 10-25).
          if (pubIn && !ownKeys.has(owner) && (await ctx.optional("storage: writersBag", writersBag(pubIn), () => null))?.pub?.has(`${owner}|${app}`)) return tailAt(owner, app, app, made);
          return whenListed(cat, app, tailAt(owner, app, app, { ...made, known: false }));
        }
        // One of this account's own, made before the open list named public tables: named there now (once a page).
        if (pubIn && ownKeys.has(owner)) ctx.background("storage: listPublic", listPub());
        return tailAt(owner, app, app, made);
      });
    }
    const k = `${owner}|${app}`;
    if (!opening.has(k))
      opening.set(
        k,
        (async () => {
          const label = await blinded(app, inSpace);
          if (!label) return tailAt(owner, app, app, opts); // no key here: nothing of it reads either way
          const { catalog: cat = null, ...rest } = opts;
          // Its PLACE (its writer's catalog), and whether this node notes it (its own catalog only).
          const sp = await space.account.strict();
          const ours = owner === sp?.self || owner === sp?.shared || ownKeys.has(owner);
          if (cat) await cat.answer();
          const place = cat ? placeOf(cat, app) : opts.known === false ? "unlisted" : "unknown";
          const note = p => (cat && ours ? notePlace(cat, app, p).catch(e => ctx.failed("storage", e, `${app}: noting its place: ${e?.message ?? e}`)) : Promise.resolve());
          // Its first write here makes it at its blinded name, listed once it is made.
          const made = { ...rest, ...(cat && ours ? { beforeCreate: null, afterCreate: () => notePlace(cat, app, "blinded").then(() => rest.afterCreate?.()) } : {}) };
          // Not looked for: not listed.
          if (place === "unlisted") return cat ? whenListed(cat, app, tailAt(owner, app, label, { ...made, known: false })) : tailAt(owner, app, label, { ...made, known: false });
          // MARKED NEVER MADE — one of this account's own: looked for ONCE at its blinded name, and listed again where it
          // is there (owner 10-07: a made table, `spacekeys`, was marked "none" by one failed read — its tree missing a
          // block its group could rebuild — and was never read again). Another's: not looked for.
          if (place === "none") {
            if (!(ours && cat)) return cat ? whenListed(cat, app, tailAt(owner, app, label, { ...made, known: false })) : tailAt(owner, app, label, { ...made, known: false });
            const t = await tailAt(owner, app, label, { ...made, wait: WAIT.answer });
            await t.answer?.();
            if (!t.absent) {
              await note("blinded");
              ctx.log("storage", { what: `${app}: marked never made, but it is there — listed again` });
            }
            return t;
          }
          // READ WHERE ITS CATALOG SAYS — its blinded name, the ONE place a table is read. A table its catalog says was
          // MADE is never marked "never made": a failed read means not read NOW (a block, the node, the network).
          return tailAt(owner, app, label, { ...made, wait: ours && cat ? WAIT.answer : WAIT.ask });
        })().catch(e => (opening.delete(k), Promise.reject(e))),
      );
    const p = opening.get(k);
    return opts.lazy ? p : p.then(t => (t.lazy ? t.whole().then(() => t) : t));
  }

  function tailAt(owner, app, label, { known = null, catalogKey = false, beforeCreate = null, afterCreate = null, sealWith = null, space: inSpace = null, public: open = false, lazy = false, wait = WAIT.ask, follow = true } = {}) {
    // FOLLOWED (the door's budget, R6): unless every opener so far reads it from OUTSIDE (`follow: false`); a member's
    // open turns it on (`t.follow()`), never off.
    let follows = follow;
    // The space: an object (a table of a space: its group keeps it current) or its id's bytes (an epoch log).
    const spaceId = inSpace?.idBytes ?? inSpace;
    // Its label: its name, or its blinded name (then its writes are signed by the name, which the identity checks).
    const blindedAs = label !== app ? app : "";
    const idHex = core.tail_open(tailCode, bytes(owner), label);
    // Opened already: as it is — or, opened LAZY and now wanted whole, read whole.
    if (tails.has(idHex)) {
      const had = tails.get(idHex);
      // OPENED AS NEVER MADE (`known: false`, an assumption) and now asked for as unknown: READ (R4 — an assumption
      // never outlives the next open that does not make it).
      if (known !== false) ctx.background("storage: had.then", had.then(t => t.assumed && ((t.assumed = false), t.reread())));
      return lazy ? had : had.then(t => (t.lazy ? t.whole().then(() => t) : t));
    }
    const id = bytes(idHex);
    const name = Core.id_name(id);
    let rows = [];
    let lastRaw = null; // its rows as stored, as last read (`raw`)
    let rawFailed = false;
    const changed = [];
    let queue = Promise.resolve(); // one write at a time: each builds on the step before it
    const t = {
      app,
      owner,
      id,
      spaceId,
      absent: false,
      took: tail => took(tail),
      rows: () => rows,
      // (WRITABLE now: a group-sealed table with a generation to write with — none: a write would wait, then be refused.)
      canWrite: () => !t.sealing || t.sealing.epoch !== -1,
      // ITS ROWS AS STORED, as last READ: a tree that turns unreadable here (another writer's feed sealed past the keys
      // this page holds — a member kicked reads its old space on) answers what it read before, never a throw (the core's
      // error, a bare string). 11-26, k88 on v459: the kicked B's board merged its own write with A's feed, A's tree sealed
      // with the generation after the kick; the merge threw, the board's rows stayed as they were, B's write vanished.
      raw: () => {
        try {
          const r = core.tail_raw(id);
          if (r) (lastRaw = r), (rawFailed = false);
          return r ?? [];
        } catch (e) {
          if (!rawFailed) (rawFailed = true), ctx.log("table unreadable", { what: `${app}: its rows as last read kept (${e?.message ?? e})` });
          return lastRaw ?? [];
        }
      },
      onChange: f => (changed.push(f), () => changed.includes(f) && changed.splice(changed.indexOf(f), 1)),
      // `value`: bytes, text, or a function giving the bytes at the moment of writing (a version names the feed's
      // next sequence, so it is made in the write's own turn).
      // (`user`: asked by the person — a click or key just now — so said on the save line; background writes are not.)
      put: (key, value, user = !!navigator.userActivation?.isActive) => enqueue([[key, value]], user, [[key, value]]),
      // MANY ROWS in as few steps as the tail takes (`write`): `[[key, value]]`, each as `put` takes it.
      // (`plain`: the rows as they read, where `rows` are versions made at the moment of writing.)
      putRows: (rows, user = !!navigator.userActivation?.isActive, plain = rows, said = undefined) => enqueue(rows, user, plain, said),
      begin: (user, rows) => begin(user, rows),
      remove: (key, user = !!navigator.userActivation?.isActive) => enqueue([[key, ""]], user, [[key, ""]]),
      tailNext: () => core.tail_next(id),
      // Ask again (a tail that was not there: its writer may have made it since).
      reread: () => read(),
      // Its tree did not open (`e`): asked again until it does (`openAgain`, below).
      openAgain: e => openAgain(e),
      // LAZY (phase 3, Reads): its tree read only by PAGES — the blocks on a page's path, never the whole tree.
      lazy,
      page: o => pageOf(idHex, app, o),
      poke: () => changed.forEach(f => f()),
      // Wanted WHOLE after a lazy open: read whole — unless it is not there yet (a view would mark it made, and its
      // first write would then skip listing it in the catalog: a table nobody finds after a reload).
      // ONCE: every caller after the first shares that read (several wanted it whole at once: each read the tree again).
      whole: () => {
        if (!t.lazy && wholeRead) return wholeRead;
        t.lazy = false;
        return (wholeRead = t.absent
          ? Promise.resolve()
          : view().catch(e => {
              // (As a first read whose tree did not open: never "present" with nothing in it — asked again until it opens.)
              wholeRead = null;
              if (e?.kind === "sealed") (st = { s: "unreadable", why: e.message }), waiting.add(idHex);
              else (st = { s: "unknown" }), openAgain(e);
              throw e;
            }));
      },
      // KEEP it (phase 4, Lifecycle): see `keep` below.
      keep: () => (queue = ctx.background("storage: queue", queue).then(keep)),
      // ITS TREE's BLOCKS as it stands (their contracts; null where it is not all here), and its root.
      rootNow: () => core.tail_root(id),
      blocksNow: () => core.tail_asset(id).groups?.flatMap(g => g.slots.map(([, c]) => c)) ?? null,
      // WRITTEN OUT NOW (what is waiting in the tail, into the tree): before an EDIT, so the version it replaces is
      // in a tree — and its root logged — and every edit leaves the one before in its history.
      flushNow: () => (queue = ctx.background("storage: queue", queue).then(() => core.tail_pending(id) > 0 && flush())),
      // ITS HISTORY of one row: its value at each root the table had (`[{ at, root, value }]`, oldest first; `at`: when
      // that tree was replaced, `value`: bytes, or null — no such row then, or sealed with a key not held here). The old
      // trees' blocks on the row's path fetched as any read's.
      history: async key => {
        const k = typeof key === "string" ? enc.encode(key) : key;
        const out = [];
        // Within the retention, whenever it is read (the log is pruned only by the next flush: a table not written
        // again keeps older entries, never shown).
        const since = Date.now() - daysFor(inSpace) * 86400e3;
        // The CURRENT tree too: a row changed since the last flush (in the tail) had its tree's value before that
        // change — an earlier version as much as a logged root's (its `at`: now — replaced by what the tail holds).
        const now = core.tail_root(id);
        const roots = [...core.tail_root_log(id), ...(now ? [[Date.now(), now]] : [])];
        for (const [at, root] of roots) {
          if (at < since) continue;
          try {
            const going = progress();
            for (let round = 0; ; round++) {
              const r = core.tail_value_at(id, root, k);
              if (!r.fetch && !r.keys) {
                out.push({ at, root, value: r.value });
                break;
              }
              if (!going(r.keys ? { kind: "tail-keys", epochs: r.keys } : { kind: "tail-need", blocks: r.fetch })) throw new Error(`its ${r.keys ? "key" : "blocks"} did not arrive`);
              // (Its tree may be under an EARLIER key than the table's now: that one asked for, as any read's.)
              if (r.keys) await epochKeys(idHex, r.keys, app);
              else await blocks.fetch(idHex, r.fetch, app);
            }
          } catch (e) {
            ctx.failed("history", e, `${app}: a version not read: ${e.message}`);
          }
        }
        return out;
      },
      // The first read to its end (the node's answer, or its silence past the read's wait): what a DECISION waits for.
      answer: () => ctx.background("storage: answer", answer ?? Promise.resolve()),
      // A MEMBER opened it too: followed from its next read (the door's budget allowing).
      follow: () => {
        follows = true;
      },
      // ITS READ STATE (FOUNDATION.md §2, the read machine): `{ s: "unknown" }` (not asked, silent, or shown before
      // its answer), `{ s: "absent" }` (the node ANSWERED not found, or the catalog that would list it says none),
      // `{ s: "present" }`, `{ s: "unreadable", why }`. `absent` above is what a page SHOWS; this is what a DECISION
      // reads.
      get state() {
        return st;
      },
      // DECIDED: the first read's end; still unknown (the node silent), asked once more with the long wait
      // (WAIT.answer). Never reports unknown as anything else.
      decided: () => decide(),
    };
    let answered = false; // the last read had the node's answer (the tail, or "not found"), not silence
    // THE STEP ON ITS WAY (sent, not answered): `lost` once the node pushes ANOTHER writer's step in its place.
    let sending = null;
    t.pushed = () => sending && core.tail_landed(id, sending.seq, sending.hash) === false && (sending.lost = true);
    let listedHere = false; // its listing (`afterCreate`) ran to its end from this page
    let stopAbsent = null; // ABSENT and followed: the door asks again until it appears
    let st = { s: "unknown" }; // the read state (FOUNDATION.md §2)
    let tookAs = null; // the tail's view as last taken (`took`): the same again tells nobody
    let deciding = null; // the second, long read of an undecided tail (shared)
    let longReadAt = 0; // when the last long read ended still undecided (not tried again within a minute)
    async function decide() {
      await t.answer();
      if (st.s !== "unknown") return st;
      if (Date.now() - longReadAt < 60000) return st;
      deciding ??= read(WAIT.answer)
        .catch(e => ctx.failed("table not decided", e, `${app}: ${e?.message ?? e}`))
        .finally(() => ((deciding = null), st.s === "unknown" && (longReadAt = Date.now())));
      await deciding;
      return st;
    }
    let wholeRead = null; // the read that made it whole (shared by every later `whole()`)
    let answer = null; // the first read, to its end: what a decision waits for
    // Each open's PHASES (ms from its start): what a page's measure reads (`opens()`).
    const ph = { app, t0: performance.now() };
    const mark = k => (ph[k] = Math.round(performance.now() - ph.t0));
    opensLog.push(ph);
    const ready = (async () => {
      // THE TABLE'S KEY: the table is sealed, so reading it needs its key, and the key comes only with the person's
      // grant for this site (asked NOW: the node prompts the first time). No grant: nothing of the table reads here.
      // The catalog's key comes with any grant: listing a table is part of using it.
      // A PUBLIC tail (a person's card): in the clear, no key.
      if (open) core.tail_public(id);
      const k = open ? {} : sealWith ? { key: sealWith } : await access.key(app, { catalog: catalogKey, space: spaceId });
      mark("key");
      t.sealed = !!k.key;
      // (Read now: its "no key" said before is solved.)
      if (k.key) (solved(spaceId, `${app}: no key (`), core.tail_seal(id, bytes(k.key)));
      else if (!open) (ctx.log("table sealed", { what: `${app}: no key here (${k.why}): nothing of it reads` }), problem(spaceId, `${app}: no key (${k.why})`, null, null, "key"));
      // WRITES are sealed with the account's newest EPOCH (a node removed from the account then reads nothing written
      // after): the group brought current first. Not a channel (a node reads the MLS channel before it has any epoch),
      // and the catalog not after the group (the group's channel is found through it). No group here: the table's key.
      // (A space's catalog is named in that space — `x<id>-tables`: a catalog all the same.)
      if (k.key && !sealWith && !UNGROUPED.has(app) && !catalogKey && !app.endsWith(`-${CATALOG}`)) {
        // (SEALED BY THE GROUP: its table key reads what came before, never written with — `data::Open::group_sealed`.)
        core.tail_group_sealed(id);
        // (A space's: its tree's generations reach the identity as it reconciles — held, `members.keepGenerations` —
        // and writes move onto the one the NODE marks as it moves: `sealNewest`. K8.6: nothing waits on an MLS group.)
        if (!inSpace?.id && !catalogKey) await (await ctx.require("keys")).ready();
        mark("group");
        const e = await access.keyAt(app, -1, { catalog: catalogKey, space: spaceId });
        mark("epoch");
        if (e.key) core.tail_epoch_key(id, e.epoch, bytes(e.key), true);
        else ctx.log("table sealed", { what: `${app}: no generation to write with yet (${e.why}): written once its group's tree is clean` });
        // Kept: when a newer epoch arrives (the group moved: a node removed, one added), writes move onto it.
        t.sealing = { app, catalog: catalogKey, space: spaceId, sp: inSpace?.id ? inSpace : null, epoch: e.key ? e.epoch : -1, key: e.key ?? null };
        // A space's LOST BRANCH (`keys`' heal: this node's commits another beat): its epochs' keys read with, as
        // alternates — what was written there stays readable, and is sealed over to the winner's.
        if (inSpace?.id) await ctx.background("storage: alternates", alternates(id, app, inSpace));
        mark("alternates");
      }
      if (known === false) {
        core.tail_absent(id);
        t.absent = true;
        t.assumed = true; // absent by the caller's word, not the node's: read when asked for without it
        st = { s: "absent" };
        answer = Promise.resolve();
      } else {
        // SHOWN within WAIT.hint, DECIDED on the answer — the one rule of every read: what is held is shown after at
        // most WAIT.hint (no answer yet: shown as not there), and the table changes when the node answers; whatever
        // decides from it (a write, a place noted, a catalog read) waits for the answer (`t.answer()`).
        answer = read().finally(() => mark("read"));
        const shown = await within(answer.then(() => true), WAIT.hint, false);
        if (!shown) {
          t.absent = true;
          ctx.log("table shown before its answer", { what: `${app}: shown after ${WAIT.hint / 1000} s as held; merged when the node answers` });
        }
      }
      // Rows under an older key: sealed over now, a batch per step (in the write queue), where this node signs the tail.
      // NEVER THE ACCOUNT's CHANNEL (G2c 3d: its node's account round alone flushes it and writes its rows — a page
      // only reads it). Live k95-long-tree on 70109b6, twice: fy's page, its open of the channel queued behind a slow
      // tree read, found the tree fx's NODE had just flushed sealed under another key than its own writes' (`rekey`) and
      // BUILT IT AGAIN WHOLE — 45 blocks, seq 24, its history step seq 25, signed by fy's identity — a second writer of
      // the channel beside fx's node, and fy's own node's picture short of "seq 25 its identity signed" from then on.
      const sp = await space.account.strict();
      if ((legacy > 0 || reseal) && (owner === sp?.self || owner === sp?.shared) && !CHANNELS.has(app)) queue = ctx.background("storage: queue", queue).then(sealOld);
      // Rows a page left in this node's own tail (it closed before its quiet flush): flushed once quiet here. A public
      // tail only after a write here (its writes need the person's grant, which a read of it does not show).
      else if (!open && (owner === sp?.self || owner === sp?.shared) && !CHANNELS.has(app) && !t.absent && core.tail_pending(id) > 0) whenQuiet();
      return t;
    })();
    tails.set(idHex, ready);
    live.set(idHex, t);
    spaceOfTail.set(idHex, spaceId ?? null);
    // R4: a failed open is never kept — the next asks again.
    ctx.optional("storage: ready", ready, () => tails.get(idHex) === ready && (tails.delete(idHex), live.delete(idHex)));
    // A TABLE STILL OPENING IS NEVER KEYLESS (never left behind by a reopen): `t.sealed` is set only once its key
    // answers, so a pass during the open took it for keyless and dropped it while its caller held it (12-08, k94 #3 on
    // c2d4b87, the page's own words: "spaces: its open still running"). One that ENDS keyless after a pass ran during
    // its open (its key asked before the keys came) is asked again then — never kept keyless because the pass skipped it.
    let openEnded = false;
    const passesAtOpen = reopenPasses;
    ctx.background("storage: open ended", ready.finally(() => (openEnded = true)).then(() => t.keyless() && reopenPasses !== passesAtOpen && reopenSoon()));
    t.opening = () => !openEnded;
    t.keyless = () => !open && openEnded && !t.sealed;

    const allowed = () => (catalogKey || spaceId ? Promise.resolve(true) : access.allowed(app));
    // EVERY WRITE IS A SAVE (FOUNDATION §3 `save`): OWED, then HELD or REFUSED with its fault's words — the lifecycle
    // says it in ONE place (`tasks`) and reports a refusal; an update waits for nothing to be owed.
    // (`said`: the fault's OWN words, for the report — `why` is what a person reads, one wording a kind. 12-24, v467: a
    // save refused ×12 was reported as "Your node did not answer in time", and nothing said which step or why.)
    const saidOf = e => [e?.message ?? e, e?.cause?.message ?? e?.cause].filter(Boolean).map(x => rootFirst(String(x))).join(" ← ").slice(0, 300);
    // `rows`: what is written, for the person's own save — WHAT it is (a kind, a title, the first words: `rowFacts`), which
    // `tasks` names in the header. On the page only: a refusal's report never carries it.
    // `run`: the write itself, saying its STEPS as it goes (`telling`: the save under way in this table's queue — one at a
    // time — or null for one the person did not make). `again`: the same save once more, offered where it was refused.
    // (OWED from the moment it is asked, not from its turn: one behind a write the node is silent on was nowhere. 12-25.)
    let telling = null;
    let behind = 0;
    // (`begin`: a save said before its turn is asked for — a merged table asks the node for its key first.)
    const begin = (user, rows) => {
      const key = `${app}#${++saves}`;
      const lc = ctx.require("lifecycle");
      ctx.background("storage: save owed", lc.then(l => l.transition("save", key, "owe", { user, what: app, ...(user ? { rows: rowFacts(rows) } : {}) })));
      return {
        tell: user ? what => ctx.background("storage: save step", lc.then(l => l.step("save", key, what))) : null,
        held: () => ctx.background("storage: save held", lc.then(l => l.transition("save", key, "held"))),
        refused: (e, again = null) => ctx.background("storage: save refused", lc.then(l => (l.transition("save", key, "refuse", { user, what: app, kind: e?.kind ?? "bug", why: ctx.say(e), said: saidOf(e) }), user && l.tellAbout("save", key, { again })))),
      };
    };
    const saving = (run, said, again) => {
      if (behind) said.tell?.("Waiting for the save before it");
      behind += 1;
      const turn = ctx.background("storage: queue", queue).then(() => ((telling = said.tell), run())).finally(() => ((telling = null), (behind -= 1)));
      return turn.then(v => (said.held(), v), e => (said.refused(e, again), Promise.reject(e)));
    };
    // INTO THE QUEUE. Said again (`again`), only the rows nothing newer was written over since: never an older value over
    // a newer one.
    let count = 0;
    const newest = new Map(); // row key → the last save asked of it
    function enqueue(rows, user, plain, said = begin(user, plain)) {
      const n = ++count;
      for (const [k] of rows) newest.set(k, n);
      const again = () => {
        const still = rows.map((_, i) => i).filter(i => newest.get(rows[i][0]) === n);
        return still.length ? enqueue(still.map(i => rows[i]), true, still.map(i => plain[i])) : Promise.resolve();
      };
      return (queue = saving(() => write(rows), said, again));
    }

    // Read it and follow it. None on the network: its first write is a PUT. No answer at all: the same as none, so
    // it opens empty; a first write the network then refuses resets it and reads it again.
    // Through the DOOR (FOUNDATION §2 R6): read once and followed; a HELD tail answers from the core's copy (its view,
    // with whatever keys are held now) — no GET. `again`: this page knows its copy is wrong (a write refused, its tail
    // reset): read from the node.
    const fromCopy = () => ctx.optional("storage: a lost table's copy", ctx.require("copies").then(c => c.back(idHex)), () => false);
    async function read(ms = wait, { again = false, afresh = false, putBack = false } = {}) {
      if (again) wrote(idHex);
      let said;
      try {
        said = await contract(idHex, `reading ${app}`, { follow: follows, frames: () => core.tail_get(id)[1], match: x => (x.kind === "tail" || x.kind === "tail-need" || x.kind === "tail-keys" || x.kind === "tail-unreadable" || x.kind === "get-failed") && x.id === idHex, ms });
        if (said.held) said = JSON.parse(core.tail_view(id));
        answered = true;
      } catch (e) {
        // SILENT: shown empty, but UNKNOWN — never "not there" (R1: nothing is made over a table not answered for).
        return undecided(e.message);
      }
      function undecided(why) {
        ctx.log("table not found yet", { what: `${app}: ${why}; shown empty, not decided` }); // (counted in the visit's waits)
        answered = false;
        if (st.s === "unknown") t.absent = true;
        // FOLLOWED AND UNANSWERED: the door asks it again on its backoff (`node.contract`, R6) — read when it answers, as
        // an absent one is (G2c 3c/3d.5: a writer's card or catalog unanswered once was never read again — its devices
        // and feeds never opened, nothing said).
        if (follows && !stopAbsent) stopAbsent = onContract(idHex, () => ctx.background("storage: an unanswered read answered", read().then(() => answered && !t.absent && (stopAbsent?.(), (stopAbsent = null)))));
      }
      // The tail is there: its tree must load too. A tree that does not is an error, never an empty table (that
      // would write over rows it could not see).
      // LAZY: the tail's own state is enough (its pages read the tree when asked).
      if (t.lazy && said.kind !== "get-failed") {
        t.absent = false;
        st = said.kind === "tail-unreadable" ? { s: "unreadable", why: said.said } : { s: "present" };
        if (said.kind === "tail") took(said.tail);
        // (Its tree still to read: its readers told only when the tail's view CHANGED — `took`'s rule.)
        else if (JSON.stringify(said) !== tookAs) {
          tookAs = JSON.stringify(said);
          for (const f of changed) f();
          dataChanged(); // (a view reads it again only once it is here)
        }
        return;
      }
      // NOT THERE, and this device holds a copy of it (`copies`): LOST, not new. Put back first and read again — so a write
      // goes on top of what was there, and an older version never comes back over it (12-28). Not back yet: UNKNOWN, which
      // nothing is written over.
      if (said.kind === "get-failed" && !putBack) {
        const back = await fromCopy();
        if (back === null) {
          st = { s: "unknown", copy: true };
          return undecided("its copy still being put back");
        }
        if (back) {
          ctx.log("storage", { what: `${app}: gone from the network, put back from this device's copy` });
          return read(ms, { again: true, afresh: true, putBack: true });
        }
      }
      // Asked and not there: a network search spent (seconds, on a real network) — named, so what is asked for no
      // reason shows.
      if (said.kind === "get-failed" && answered) ctx.log("asked, not there", { what: `${app} (${label === app ? "by name" : "blinded"}, ${owner.slice(0, 8)}…)` });
      // UNREADABLE (the node answered; this page cannot open it): said at once — never waited on until the read's end.
      if (said.kind === "tail-unreadable") {
        t.absent = false;
        t.unreadable = said.said;
        st = { s: "unreadable", why: said.said };
        waiting.add(idHex);
        ctx.log("table unreadable", { what: `${app}: ${said.said}` });
        problem(spaceId, `${app}: unreadable (${said.said})`);
        return;
      }
      if (said.kind !== "get-failed")
        try {
          said = await settle(said, app, { afresh });
        } catch (e) {
          // (Blocks of its tree LOST, and copied here: put back, as a lost head is.)
          if (e?.kind !== "sealed" && !putBack && (await fromCopy()) === true) return read(ms, { again: true, afresh: true, putBack: true });
          // There, but its tree did not open here (a key not held: unreadable; blocks not arriving: still unknown).
          if (e?.kind === "sealed") (st = { s: "unreadable", why: e.message }), waiting.add(idHex);
          else openAgain(e);
          throw e;
        }
      t.absent = said.kind !== "tail";
      st = said.kind === "tail" ? { s: "present" } : { s: "absent" };
      waiting.delete(idHex);
      if (said.kind === "tail") took(said.tail);
      else {
        core.tail_absent(id);
        // ABSENT AND FOLLOWED (a member's read): asked again on the door's one backoff until it appears, then read —
        // the way an absent catalog is (`absentCatalog`). 10-30, k87-rot: fx opened fy's pins feed as fy's first write
        // was still on its way ("asked, not there") and never asked again — fy's row never read until a reload.
        if (follows && !stopAbsent)
          stopAbsent = onContract(idHex, () => ctx.background("storage: an absent feed appeared", read().then(() => !t.absent && (stopAbsent?.(), (stopAbsent = null)))));
      }
    }

    // A TREE NOT ALL HERE YET IS ASKED AGAIN (12-23, k95-long-tree: the node flushed the account's channel, its page was
    // told of the new root before its blocks reached where a page reads them; "not there" was kept for `LOST_FOR` and
    // nothing asked again — the table stood still until the page was loaded anew). Followed tables only, one run of
    // asks at a time, its blocks asked afresh: 2 s doubling to 30 s, then left to its next step.
    let openingAgain = null;
    function openAgain(why) {
      if (!follows || t.lazy || why?.kind === "sealed" || openingAgain) return;
      const notYet = e => new Fault("not-yet", `${app}: its tree not all here yet`, { message: e?.message ?? String(e), d: { app } });
      openingAgain = ctx
        .optional("storage: a tree asked again", fault.attempt("storage", `${app}: its tree`, async n => {
          if (!n) throw notYet(why);
          await read(wait, { afresh: true }).catch(e => Promise.reject(e?.kind === "sealed" ? e : notYet(e)));
        }, { policy: { "not-yet": { tries: 7, wait: n => Math.min(2000 * 2 ** n, 30000), report: "never" } } }), () => null)
        .finally(() => (openingAgain = null));
    }

    // How long a step the identity signed, not yet on the network as read here, is waited for before it counts as
    // never landed (a page closed between signing and sending).
    const FORK_WAIT = 30000;
    // EVERY STEP of this tail (a write, a flush, a replace) signed through here. A step the identity refuses as a FORK
    // (it signed this tail further than this page holds): the network read again (`step`), the step prepared again.
    // Caught up — written on what it holds. The node ANSWERED and holds less — those signed steps never landed (or were
    // lost — none arrived in FORK_WAIT): this step goes past them, as a whole state. The node silent — nothing is overwritten on a guess: try again
    // once it answers. Another page of this account writing the same table at once (two tabs, a phone beside a
    // desktop on one node) is a fork every time either moves: caught up, tried again — after a short wait of its own
    // so the two do not meet again in step. (10-15: a flush refused `WouldFork { last_seq: 47 }` had no such path; and
    // two fx pages writing one table lost 7 of 97 writes — one try again was all a write had.)
    async function signed(prepare, doing) {
      let past = null;
      for (let attempt = 0; ; attempt++) {
        let p = await prepare();
        if (past != null) p = core.tail_skip(id, past) ?? p;
        try {
          return void (await step(p, doing));
        } catch (e) {
          if (e.forkedAt == null || attempt >= 16) throw e;
          // NOT YET SEEN is not NEVER LANDED: the other page's step is on its way to this node. Read again until it
          // arrives (10-15: going past at once wrote this page's whole state over steps that had landed — two fx pages
          // writing one table lost 41 of 97 rows, silently).
          telling?.("Another page or device of yours saved there first: starting again from the newest");
          const t0 = Date.now();
          // (OR ITS COPY HERE IS NEWER than what is there — everything lost, and an older copy of another device's put back
          // first, 12-28: not here in the first seconds, this device's copy is put once, and the contract keeps the newer.)
          let copy = false;
          for (let wait = 250; core.tail_next(id) <= e.forkedAt && Date.now() - t0 < FORK_WAIT; wait = Math.min(wait * 2, 4000)) {
            await new Promise(r => setTimeout(r, wait));
            if (!copy && wait >= 2000) copy = await fromCopy();
            await read(undefined, { again: true, afresh: copy === true });
          }
          if (core.tail_next(id) > e.forkedAt) {
            await new Promise(r => setTimeout(r, 50 + Math.random() * 250 * Math.min(attempt + 1, 4)));
            continue;
          }
          if (past != null) throw e;
          if (!answered || copy === null) throw new Error(`${app}: your node has written this further than it can read back right now — try again in a minute`);
          ctx.log("write", { what: `${app}: the identity signed through step ${e.forkedAt}, the network holds step ${core.tail_next(id) - 1} and nothing past it arrived in ${FORK_WAIT / 1000} s: written past it` });
          past = e.forkedAt;
        }
      }
    }

    // ROWS UNDER AN EPOCH WHOSE KEY IS NOT HERE (`unkeyed`: read as absent — right for reading another's history,
    // never for WRITING this one): nothing written, nothing flushed, until the key arrives. A flush rebuilds the tree from
    // the rows this page reads, so it dropped every row it could not (10-18, fx: after an update that left epoch 0
    // behind, a space's catalog was flushed with one row of six — its acts, board and keys unlisted, the space empty).
    const sealedBelow = doing => {
      const u = unkeyed.get(idHex);
      if (u?.epochs.size) throw new Fault("sealed", `${app}: ${doing}, rows under epoch(s) ${[...u.epochs].join(", ")} not readable here yet`, { message: `${app}: ${doing} — part of it is sealed with a key this device does not hold yet; it is saved once the key arrives`, d: { app, epochs: [...u.epochs] } });
    };
    // One write of `rows` (`[[key, value]]`): prepared by the core, signed by the identity delegate with this tail's key,
    // sent as one delta a STEP — as many rows a step as the tail takes before its flush is due (`data::FLUSH_AT`), so
    // N rows cost N / FLUSH_AT steps, never N (12-23, gate on 67d5390: a login's 167 journal moves written one step each
    // took 63 s; the unlock's 60 s bound reloaded the page with its retirement unwritten).
    async function write(rows) {
      if (!(await allowed())) throw new Error(`this app may not change your “${app}”: allow it when your node asks`);
      if (refusing) throw new Error(refusing);
      // R1 (FOUNDATION.md §2): written only on a DECIDED table — made only where the node answered it is not there,
      // never over one it did not answer for (that would write over rows it could not see).
      telling?.("Asking your node what is there now");
      const now = await t.decided();
      if (now.s === "unknown") throw new Fault("not-yet", `${app}: not saved, its table not read yet`, { message: `${app}: not saved — your node has not answered whether it exists yet; try again in a moment`, d: { app, still: "Your node has not answered yet what is already saved there" } });
      if (now.s === "unreadable") throw new Fault("sealed", `${app}: not saved, its table unreadable here`, { message: `${app}: not saved — ${now.why}`, d: { app } });
      sealedBelow("not saved");
      if (t.refuse) throw new Error(t.refuse);
      // NO GENERATION TO WRITE WITH (a group-sealed table): THE NODE ASKED (G2c phase 3a, FOUNDATION "ONE PICTURE, ONE
      // DECIDER" — `Decide { why: write }`: its round makes the tree clean, resolves concurrent heads, and MARKS the
      // generation to write with; this page decides nothing and never sends the mark), within WAIT.answer; then sealed
      // with what the identity holds. Still none: refused, naming the node's case — never sealed with a key one put out
      // holds (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS"). (A space's table its space's; the account's,
      // and a space's catalog, the scope it seals in.)
      // A SPACE THIS ACCOUNT WAS PUT OUT OF (its `group` REMOVED here — its list says so, the space forgotten, its node
      // no longer handed it): refused AT ONCE, never waiting on a mark its node will not set for it (G2c 3b, k88-join-kick
      // on fy: B, kicked, waited 120 s on "unmandated" — its node had judged it put out and cleared its mark).
      if (t.sealing?.space && (await ctx.require("lifecycle")).state("group", spaceKey(t.sealing.space))?.s === "REMOVED")
        throw new Fault("sealed", `${app}: not saved, this account is out of its space`, { message: `${app}: not saved — this account is not a member of its space any more (put out, or it left)`, d: { app } });
      if (t.sealing && t.sealing.epoch === -1) {
        telling?.("Waiting for your node to pick the key to lock it with");
        // (Marked: sealed with it — `sealNewest`, asked after the round its `Decide` ran.)
        // (It WAITS for the node's decision while the node can reach one — within WAIT.answer, `identity.writing`'s one
        // bound: never refused for a short picture alone; past it, the node's case named — G2c 3b, live k95-long-tree.)
        // (Still unmarked HERE while the node answers a mark — or the table this write holds not the one sealed: SAID,
        // once per change — live k94 on cf22cd6: 79 asks, the node's mark and this page's refusal never named.)
        let saidUnmarked = null;
        const marked = async d => {
          await sealOwn(idHex, t);
          if (t.sealing.epoch !== -1) return true;
          const s = `${app}: the node's mark ${d?.writing ?? "none"}; its key here: ${t.sealing.why ?? "not asked"}${live.get(idHex) === t ? "" : " (this write's table is not the one open: reopened)"}`;
          if (s !== saidUnmarked) ctx.log("table sealing", { what: (saidUnmarked = s) });
          return false;
        };
        const said = await auth.identity.writing(t.sealing.space ?? undefined, marked, WAIT.answer);
        await sealOwn(idHex, t);
        if (t.sealing.epoch === -1) {
          const why = said?.why || "the node marked no generation to write with";
          // (LET IN, and what the others changed not all here: said as that, never the round's own account of it — a
          // person was shown its member ids and counts, 28 Dec 2026. The whole of it stays in the log, `why` above.)
          const words = why.startsWith("keys-not-placed") ? "you are in this space, but some of its changes have not reached your node yet, so nothing can be saved here. Your node keeps asking for them; try again in a few minutes" : `its keys are not ready to write with (${why}); try again in a moment`;
          throw new Fault("not-yet", `${app}: not saved, no generation to write with (${why})`, { message: `${app}: not saved — ${words}`, d: { app, still: "Your node has not said yet which key to lock it with" } });
        }
      }
      // A LISTING NAMES WHAT IS THERE: everything OTHERS read by — its writer's catalog, the space's writers list, its
      // open list, a person's card — names it only AFTER it is made (`afterCreate`): a listed contract is one that is
      // there (owner 10-25: a writer listed with tables it never made was asked by every reader, each a 60 s not-found;
      // 11-05, the owner's node: catalogs noting public tables before a make that never came parked the identity
      // delegate 11 times in 15 min). Only what this account reads for ITSELF (its directory) is noted before
      // (`beforeCreate`). Its own catalog not noting it yet, this device opens it as new — which it is. A listing that
      // did not land after the make is written again with this page's first write of it (each listing step is a
      // no-op once it holds). THE WRITE ENDS LISTED: it resolves once its listing is written, never before — a page
      // closed right after its first write otherwise left a table made and listed nowhere, for good (11-06, k86-mls:
      // fx's `pins` made, the page gone 44 ms later, its catalog row never written; fy never found the row).
      const making = now.s === "absent";
      if (making && beforeCreate) telling?.("Making a place for it");
      if (making && beforeCreate) await beforeCreate();
      const valueOf = value => (typeof value === "function" ? value() : typeof value === "string" ? enc.encode(value) : value);
      for (let i = 0; i < rows.length; ) {
        // (The rows this step takes: up to the tail's flush — at least one.)
        let these = rows.slice(i, i + Math.max(1, Core.flush_at() - core.tail_pending(id)));
        const save = () =>
          signed(() => {
            const kv = these.map(([key, value]) => [enc.encode(key), valueOf(value)]);
            return kv.length === 1 ? core.tail_prepare(id, kv[0][0], kv[0][1]) : core.tail_prepare_rows(id, kv);
          }, "saving to");
        // FULL BY BYTES before its rows are due (12-25: songs with their covers, 9 KB a row — the 28th was refused, and so
        // was every one after it, on every page opened later): flushed, and this step made again; one of several rows still
        // over the limit on an empty tail goes in halves. (Said two ways: the second where the rows alone fit and their
        // framing does not — 36 songs picked at once met it.)
        for (let flushed = false; ; ) {
          try {
            await save();
            break;
          } catch (e) {
            if (!/flushed into its tree first|not a step the tail takes/.test(String(e?.message ?? e))) throw e;
            if (!flushed && core.tail_pending(id)) (flushed = true), await flush();
            else if (these.length > 1) these = these.slice(0, Math.ceil(these.length / 2));
            else throw e;
          }
        }
        if (i === 0 && afterCreate && (making || !listedHere)) telling?.("Listing it, so it can be found");
        if (i === 0 && afterCreate && (making || !listedHere))
          await Promise.resolve()
            .then(afterCreate)
            .then(
              () => (listedHere = true),
              e => ctx.failed("storage", e, `${app}: listing it: ${e?.message ?? e}`),
            );
        i += these.length;
        // FLUSH once the tail is long: its rows into the tree, the tail emptied (in this write's turn of the queue).
        if (Core.flush_due(core.tail_pending(id))) await flush().catch(e => ctx.failed("flush failed", e, `${app}: ${e.message}`));
      }
      t.absent = false;
      st = { s: "present" };
      whenQuiet();
    }
    // FLUSH WHEN QUIET (phase 4, Lifecycle): rows still in the tail once writing has stopped for a while go into the
    // tree — erasure-coded, so they outlive this one tail contract. Each write starts the wait again.
    let quiet = null;
    function whenQuiet() {
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        if (core.tail_pending(id) > 0) queue = ctx.background("storage: queue", queue).then(() => core.tail_pending(id) > 0 && flush()).catch(e => ctx.failed("flush failed", e, `${app}: ${e?.message ?? e}`));
      }, QUIET_MS + Math.random() * QUIET_MS); // spread: tables quiet together do not flush together
    }
    // ONE STEP of this tail, the one way a tail moves: the prepared step signed by the identity delegate, sent (the
    // first as a PUT, then one delta each), and confirmed. Refused anywhere — by the identity or by the node — it never
    // landed: what this page holds is dropped and the tail read again, so the next step builds on what the network has.
    async function step(p, doing) {
      const t0 = performance.now();
      telling?.("Signing it with your login");
      const r = await auth.identity.sign(p.params, p.seq, p.valueHash, spaceId ?? undefined, blindedAs);
      let refused = r.signed ? null : `the identity said ${r.refused ?? JSON.stringify(r)}`;
      let kind = null;
      // THE TAIL MOVED WHILE IT WAS SIGNED (another writer's step pushed between prepare and commit — 11-26, k95 on fy:
      // the node's account round wrote the channel, `tail_commit` found its signature no longer covers the step, and the
      // write was dropped as REFUSED): not landed — read again and built again on what the network has, as a fork is.
      let commit = null;
      if (!refused) {
        try {
          commit = core.tail_commit(id, r.signed, Date.now());
        } catch (e) {
          core.tail_reset(id);
          await read(wait, { again: true });
          throw Object.assign(new Error(`the write was refused: ${e?.message ?? e} (the table moved while it was signed)`), { forkedAt: p.seq - 1 });
        }
      }
      const mine = (sending = refused ? null : { seq: p.seq, hash: p.valueHash, lost: false });
      if (!refused) {
        // A WRITE IS SPACED (FOUNDATION; `data::update_wait`, the node's too): an UPDATE within 100 ms of this page's last
        // one of the tail is HELD to the gap's end, then sent as its own delta — freenet drops a second UPDATE of one
        // contract from one sender inside 100 ms and never repairs it (live k92, 12-02: B's card seq 3).
        if (commit[0] === "held") {
          ctx.log("write spaced", { what: `${app} seq ${p.seq}: held ${Math.round(commit[1])} ms after this page's last update of it` });
          await new Promise(res => setTimeout(res, commit[1]));
          commit = core.tail_send_held(id, Date.now());
        }
        const [k, frames] = commit;
        kind = k;
        // VERSIONED COPIES (FOUNDATION §2): this step's copy put beside it — `core.tail_versioned_put`, the one rule (the
        // node's `write::signed_with` too). Not waited on: a copy is for a reader behind, never for this write. (The
        // lifecycle JOURNAL — `moves-<day>`, ~275 steps a probe — has none: no record anywhere names its steps, so no
        // reader is ever behind one by evidence, and each copy is one more contract a node holds: nodes evict by count.)
        const copy = /^moves-\d{8}$/.test(app) ? null : core.tail_versioned_put(id);
        // (Its waiter matches ITS OWN put by name — a bare "put" matcher took the step's own answer: live k87-rot on 4411bbf,
        // "saving to pins: no answer from the node in 60 s".)
        if (copy) ctx.background("storage: a step's copy", ctx.optional("storage: a step's copy put", ask(Array.from(copy[1]), x => x.kind === "put" && x.key === copy[0], `${app}: its copy at seq ${p.seq}`, 60000), () => null));
        const ok = k === "put" ? "put" : "updated";
        const send = () => ask(frames, x => (x.kind === ok && x.key === name) || x.kind === "refused", `${doing} ${app}`, 60000);
        telling?.("Sending it, and waiting for your node to say it is kept");
        let said;
        try {
          said = await send();
        } catch (e) {
          // NO ANSWER: landed or not, nobody knows — this page holds the step as taken, and built on it the next write was
          // refused as well, only the third going through (28 Dec, private nodes). What the network has is read again, and
          // the next write is built on that; this one is said to have failed.
          core.tail_reset(id);
          await ctx.optional("storage: read again after a write with no answer", read(wait, { again: true }), () => null);
          throw e;
        }
        // A TABLE THE NODE MADE A MOMENT AGO (a new space's `files`, made with its salt): a node with no peer connected
        // refuses a client's UPDATE of what only its delegate put ("not hosted"), until this page has carried it
        // (`identity.carryForNode`, freenet #6409). So: carried now, and THE SAME SIGNED STEP sent again — never dropped,
        // which left the next write waiting FORK_WAIT for a step that was never sent (12-25: a first upload refused, the
        // next 33 s). Twice: a carry already under way may have listed before the table was made. (A step that had
        // landed after all — the refusal names nobody — is ignored by the contract and answered as landed.)
        for (let n = 0; n < 2 && k !== "put" && said.kind === "refused" && /operation_error/.test(said.said); n++) {
          ctx.log("write sent again", { what: `${app} seq ${p.seq}: the node refused it, its own new tables carried first` });
          await ctx.optional("storage: the node's writes carried before a write", auth.identity.carryForNode(), () => null);
          telling?.("Your node refused it: sending it again");
          said = await send();
        }
        if (said.kind === "refused") refused = `the node said ${said.said}`;
        // ANSWERED IS NOT LANDED: the node answers "updated" to a delta the contract IGNORED — a step on a base it no
        // longer holds, another writer's step at this seq having reached it first (11-26, k95: fy's step 52 of the
        // account's channel 171 ms before fx's; fx's 52 and its 28 steps after, each answered "updated", none kept — a
        // page opened afresh found the network at 52). The contract's summary with the answer says (`tail_landed`):
        // not landed is a fork — read again and built again on what the network has, as one the identity refuses.
        // (Or the node PUSHED the other step before it answered, `sending.lost`: the summary may be of a later one.)
        else if (k !== "put" && (mine.lost || (said.summary && core.tail_landed(id, p.seq, p.valueHash, said.summary) === false))) {
          const held = said.summary ? `summary ${said.summary.slice(0, 24)}` : "no summary";
          ctx.log("write refused", { what: `${app} seq ${p.seq}: answered "updated", not kept — the node holds another step (${held}${mine.lost ? "; pushed before the answer" : ""}): built again on it`, ms: Math.round(performance.now() - t0) });
          core.tail_reset(id);
          await read(wait, { again: true });
          throw Object.assign(new Error(`the write was refused: ${app} seq ${p.seq} answered but not kept — the node holds another writer's step (${held})`), { forkedAt: p.seq - 1 });
        }
        // MADE HERE by a PUT (which does not subscribe): read once through the door, so this page follows it — another
        // page's or device's writes then reach it (10-15: a table made here never heard of them, and after a reconnect
        // nothing followed it again).
        else if (k === "put") ctx.background("storage: follow what was made", read(wait, { again: true }));
      }
      ctx.log(refused ? "write refused" : "written", {
        what: `${app} seq ${p.seq}${refused ? `: ${refused}` : ` as ${kind === "put" ? "a PUT" : "an UPDATE (one delta)"}`}`,
        ms: Math.round(performance.now() - t0),
      });
      if (refused) {
        core.tail_reset(id);
        await read(wait, { again: true });
        const err = new Error(`the write was refused: ${refused}`);
        const fork = /WouldFork \{ last_seq: (\d+) \}/.exec(refused);
        if (fork) err.forkedAt = Number(fork[1]);
        throw err;
      }
      await view();
    }

    let legacy = 0;
    let reseal = false;
    // WHAT IT LAST TOOK (the tail as its view said it): a read that answers the same — a held contract read again, a
    // `fresh` card read — CHANGES nothing, and its readers are not told (FOUNDATION §3 R7: a check runs on a change to
    // its own inputs). 11-05, v457: a space's key check read a listed account's card fresh each pass; the read fired the
    // card's change, its watch asked for the check again, and the check ran every ~3 s for >10 minutes, identical.
    // (`tookAs`: declared with the read state, above.)
    function took(tail) {
      const as = JSON.stringify(tail);
      const same = as === tookAs && st.s === "present" && !t.absent;
      tookAs = as;
      // Rows arrived (pushed, or read): it exists now, whatever an earlier read found.
      t.absent = false;
      st = { s: "present" };
      if (same) return;
      legacy = tail.legacy ?? 0;
      reseal = !!tail.rekey;
      t.info = { rows: tail.rows.length, pending: tail.pending, flushed: !!tail.root, legacy, unreadable: tail.unreadable ?? 0, writes: tail.writes };
      rows = tail.rows;
      // (A reader that THREW was not told: the next take of this same view tells them again — never "taken already".)
      try {
        for (const f of changed) f();
      } catch (e) {
        tookAs = null;
        throw e;
      }
      dataChanged(); // (a view reads it again only once it is here)
    }
    async function view() {
      if (t.lazy) return void t.poke();
      const v = await settle(JSON.parse(core.tail_view(id)), app);
      took(v.tail);
    }

    // SEAL OVER the rows under an older key (the table's key, an earlier epoch, a lost branch's): 16 rows a step, each
    // sealed with the newest key and its old copy deleted in that same step, signed like any write. A tree under
    // another key than writes' (`rekey`) is built again whole under it by a flush.
    async function sealOld() {
      if (refusing) return;
      let n = 0;
      for (let round = 0; round < 64; round++) {
        const p = core.tail_migrate(id, 16);
        if (!p) break;
        await step(p, "sealing");
        n += 1;
      }
      if (n) ctx.log("sealed", { what: `${app}: rows under an older key, sealed over in ${n} step(s)` });
      if (reseal || Core.flush_due(core.tail_pending(id))) await flush();
    }

    // KEEP (phase 4, Lifecycle): the table's ASSET — every block its current tree reaches, in its groups — each block
    // ASKED (its health: a group is WHOLE with all its blocks there, DEGRADED with at least its k, DAMAGED below), then
    // PUT again (re-published where it is there; repaired — made from what is held, parity coded again — where it is
    // not), then the tail's signed state put again. In the write queue: no flush moves the tree under it.
    async function keep() {
      await t.answer();
      if (t.absent) return null;
      const t0 = performance.now();
      if (t.lazy) await t.whole();
      // Its groups: the current tree's.
      const assetOf = async () => {
        let a = null;
        for (let round = 0; round < 64; round++) {
          a = core.tail_asset(id);
          if (a.need) await settle({ kind: "tail-need", id: idHex, blocks: a.need }, app);
          else if (a.keys) await settle({ kind: "tail-keys", id: idHex, epochs: a.keys }, app);
          else break;
        }
        if (!a?.groups) throw new Error(`${app}: its tree did not finish loading`);
        return a.groups;
      };
      // ITS HISTORY's: those only its logged roots reach, within the retention. A block LOST (neither it nor enough of its
      // group is there) is passed over and counted: it costs what only it reaches, never the rest of the history (12-24,
      // v467: one lost block of an old tree stopped a table's whole history being kept).
      const historyOf = async () => {
        const since = Date.now() - daysFor(inSpace) * 86400e3;
        const lost = new Set();
        const going = progress();
        for (;;) {
          const a = core.tail_history_asset(id, since, [...lost]);
          if (a.groups) return a;
          if (!going(a.keys ? { kind: "tail-keys", epochs: a.keys } : { kind: "tail-need", blocks: a.need })) throw new Error("it did not finish loading");
          if (a.keys) await epochKeys(idHex, a.keys, app);
          else await Promise.all(a.need.map(b => ctx.optional("storage: an old block", blocks.fetch(idHex, [b], app), () => lost.add(b))));
        }
      };
      const current = await assetOf();
      // ITS HISTORY kept too (every version it can read back) — never holding up the current tree's keeping.
      const old = await historyOf().catch(e => (ctx.failed("history", e, `${app}: its history not kept: ${e.message}`), { groups: [], lost: 0, expired: 0, unkeyed: 0 }));
      const older = old.groups;
      if (old.lost || old.unkeyed) ctx.failed("history", new Error(`${app}: ${old.lost} old block(s) not there, ${old.unkeyed} version(s) under a key not held here; the rest of its history kept`));
      const out = { name: app, at: Date.now(), groups: current.length + older.length, history: older.length, lost: old.lost, unkeyed: old.unkeyed, expired: old.expired, blocks: 0, whole: 0, degraded: 0, damaged: 0, missing: 0, put: 0, unmade: 0 };
      // (What the node keeps of it with no page open, `keep.js`: every block, and the tail itself.)
      out.ids = [idHex, ...[...current, ...older].flatMap(g => g.slots.map(([, c]) => c))];
      for (const g of [...current, ...older]) {
        const there = await Promise.all(g.slots.map(([, c]) => blocks.probe(c, `keeping ${app}`)));
        const present = there.filter(Boolean).length;
        const parity = g.slots.length - g.k;
        out.blocks += g.slots.length;
        out.missing += g.slots.length - present;
        out[present - g.k >= parity ? "whole" : present >= g.k ? "degraded" : "damaged"] += 1;
        // Only what did not answer is put (rebuilt from its group where needed): re-putting every block read floods the
        // node until its own reads fail (measured on files 2026-10-06: 256 of 433 unanswered re-putting all, 0 reading).
        const puts = [];
        g.slots.forEach(([b], i) => {
          if (there[i]) return;
          const p = core.tail_keep_put(id, b);
          if (p) puts.push(p);
          else out.unmade += 1;
        });
        await blocks.put(puts, `keeping ${app}`);
        out.put += puts.length;
      }
      const said = await ask(core.tail_keep_state(id), x => (x.kind === "put" && x.key === name) || x.kind === "refused", `keeping ${app}`, 60000);
      if (said.kind === "refused") throw new Error(`${app}: its state was refused: ${said.said}`);
      out.ms = Math.round(performance.now() - t0);
      ctx.log("kept", { what: `${app}: ${out.blocks} block(s) in ${out.groups} group(s) — ${out.whole} whole, ${out.degraded} degraded, ${out.damaged} damaged; ${out.put} put again (not answering)${out.unmade ? `, ${out.unmade} not made here` : ""}${out.lost ? `; ${out.lost} old block(s) lost` : ""}`, ms: out.ms });
      return out;
    }

    // FLUSH: the tree's new blocks PUT first (a tail must never name a root whose blocks are not there), then the step
    // naming the new root, signed like any write.
    // A TREE STEP (a flush, a replace): its blocks loaded and put, then the step — prepared again whole on a fork.
    async function treeStep(make, doing) {
      let made = null;
      await signed(async () => {
        for (let round = 0; round < 16; round++) {
          const f = make();
          if (f.need || f.keys) {
            await settle(f.need ? { kind: "tail-need", id: idHex, blocks: f.need } : { kind: "tail-keys", id: idHex, epochs: f.keys }, app);
            continue;
          }
          try {
            await blocks.put(f.puts, app);
          } catch (e) {
            core.tail_reset(id);
            await read(wait, { again: true });
            throw e;
          }
          return (made = f);
        }
        throw new Error("the tree did not finish loading");
      }, doing);
      return made;
    }
    async function flush() {
      sealedBelow("not flushed");
      telling?.("Filing what was saved before it");
      const t0 = performance.now();
      // ITS HISTORY: the root this flush replaces, and the log as it is BEFORE it (a flush drops the log).
      let was, prior;
      const f = await treeStep(() => ((was = core.tail_root(id)), (prior = core.tail_root_log(id)), core.tail_flush(id)), "flushing");
      dispatchEvent(new CustomEvent("craftworks:flushed")); // (`keep`: its tree copied with its head)
      ctx.log("flushed", { what: `${app}: ${f.puts.length} tree block(s) put, the tail emptied (seq ${f.seq})`, ms: Math.round(performance.now() - t0) });
      // …then the replaced root LOGGED (its history: kept for the retention — every row as it was then reads back).
      if (was) {
        const now = Date.now();
        // The space's retention (0: Off — the log pruned to nothing, the replaced root not kept).
        const days = daysFor(inSpace);
        const l = core.tail_log_root(id, prior, was, now, now - days * 86400e3, days ? HISTORY.roots : 0);
        if (l) await step(l, "keeping its history").catch(e => ctx.failed("history", e, `${app}: its history not logged: ${e.message}`));
      }
    }

    return ready;
  }

  // A feed as it stood at sequence `cap`: its versions up to there (`feed::within_cap`, the node's too).
  const withinCap = (v, cap) => !!v && feed.within_cap(v, cap);
  const capped = (f, cap, cappedPages = new WeakMap()) => ({
    owner: f.owner,
    raw: () => (f.raw() ?? []).filter(([, v]) => withinCap(v, cap)),
    // (A page joined underneath is joined here too: the same ask, the same promise — `pageOf`.)
    page: o => {
      const asked = f.page(o);
      const had = cappedPages.get(asked);
      if (had) return had;
      const p = asked.then(p => ({ ...p, rows: p.rows.filter(([, v]) => withinCap(v, cap)) }));
      cappedPages.set(asked, p);
      return p;
    },
    whole: () => f.whole?.(),
    // (Not read whole yet: a table wanted whole reads this one whole as it joins — `take`. Unsaid, a departed writer's
    // posts, found after a board was read whole, never showed: 12-25, k122.)
    get lazy() {
      return f.lazy;
    },
    answer: () => f.answer?.() ?? Promise.resolve(),
    decided: () => f.decided?.() ?? Promise.resolve(f.state ?? { s: "unknown" }),
    onChange: fn => f.onChange(fn),
    get absent() {
      return f.absent;
    },
    get state() {
      return f.state;
    },
    get info() {
      return f.info;
    },
  });
  // A feed's own current rows, merged alone: `[{ key, value, id }]` (text; its deletes left out).
  const decoded = rows => rows.map(r => ({ key: dec.decode(r.key), value: dec.decode(r.value), id: r.id }));
  const own = t => decoded(Array.from(feed.merge_feeds([[bytes(t.owner), t.raw()]])));
  // A space's table anyone reads (its own name starts `pub-`), and whose writers an OPEN list names.
  const isPublicTable = name => /^x[0-9a-f]{12}-pub-/.test(name);
  // MERGED ROWS (`feed`): each key's current version — or, where the table's READER ADMITS versions (`t.admit(rule)`),
  // the first version it admits, best first (`feed::ranked`: the same order), so a version it refuses never displaces
  // the one it names (10-20: a viewer's edit replaced a shared note). A DELETE is judged against the version it removes
  // (`removes`: the next one this reader admits) — refused, the row stands.
  // (`gone`, a list: filled with the rows TAKEN OUT, `{ key, id }` — a deletion that stands, its version's id.)
  const mergedRows = (feeds, admit = null, gone = null) => {
    if (!admit && !gone) return decoded(Array.from(feed.merge_feeds(feeds)));
    const out = [];
    for (const k of Array.from(feed.ranked_feeds(feeds))) {
      const key = dec.decode(k.key);
      const vs = Array.from(k.versions).map(x => ({ key, value: x.value == null ? null : dec.decode(x.value), id: x.id }));
      // (Each judged with the key's versions beside it — `all`, best first: whose the row is is its OLDEST version's.)
      for (let i = 0; i < vs.length; i++) {
        const v = vs[i];
        if (v.value != null) {
          if (!admit || admit(v, vs)) out.push(v);
          else continue;
          break;
        }
        const removes = vs.slice(i + 1).find(x => x.value != null && (!admit || admit(x, vs)));
        if (!removes || !admit || admit({ ...v, removes }, vs)) {
          gone?.push({ key, id: v.id });
          break;
        }
      }
    }
    return out;
  };
  // A CATALOG's tables: its rows but `HERE` — the row a member's catalog of a space is made with, the first time it
  // opens the space, so a catalog that is not there means a member never there (never asked for it in vain).
  const HERE = "~here";
  const listedIn = cat => own(cat).filter(r => r.key !== HERE);
  // HAS the account a table of this name? What its catalogs say, the table never opened nor its key asked for. A catalog
  // not read (R2) may list it: yes.
  async function has(name) {
    const sp = await space.account.strict();
    if (!sp) return false;
    const cats = await Promise.all([sp.self, ...(await writers(sp.self))].map(catalogOf));
    await Promise.all(cats.map(c => c.answer?.()));
    return cats.some(c => placeOf(c, name) !== "unlisted");
  }
  // ONE CATALOG MODEL. A catalog is a writer's list of its tables, COMPLETE: a table it does not list it has none of
  // (never looked for). A node's holds versions; the account's DIRECTORY (its channels and nodes) and a person's CARD
  // (their public tables) hold plain rows.
  const plain = cat => cat?.isDirectory === true || cat?.plainCatalog === true;
  // A table's PLACE, the one reader of it: "unlisted" (not listed: none), "none" (listed, never made), "blinded" (at
  // its blinded name), "listed" (a table found by its name: there) — or "unknown": R2 (FOUNDATION.md §2), "not
  // listed" is an answer only when the catalog was READ (present, or answered absent); a catalog silent or unreadable
  // lists nothing either way.
  // DECIDED (R5, the one rule — `space.mine`'s too): no state kept (a table read whole), or the node answered present
  // or absent. Anything else (unknown, unreadable) is never the answer "not in it".
  const decided = st => !st || st.s === "present" || st.s === "absent";
  // THE DIRECTORY IS COMPLETE ONLY AS IT WAS FOUNDED (12-26, every node full: the directory's head let go, its page answered
  // "not there"; it made a new one, and everything the lost one listed was "never made" — the account opened empty): one
  // without its founding row (`CATALOG`, `at`: put with the account) says what it lists, never what the account has none of.
  const founded = cat => {
    if (!cat?.isDirectory) return true;
    try {
      return !!JSON.parse(cat.rows().find(r => r.key === CATALOG)?.value ?? "{}")?.at;
    } catch {
      return false;
    }
  };
  const decidedCatalog = cat => decided(cat?.state) && founded(cat);
  const placeOf = (cat, n) => {
    if (!decided(cat?.state)) return "unknown";
    const r = (plain(cat) ? cat.rows() : own(cat)).find(x => x.key === n && x.value);
    // (`data::catalog_place`, the node's too.)
    return r ? Core.catalog_place(r.value) : founded(cat) ? "unlisted" : "unknown";
  };
  // NOTE a table's place in a catalog this account writes, the one writer of it: "blinded", "none" or "listed".
  const notePlace = (cat, n, p) => {
    if (placeOf(cat, n) === p) return Promise.resolve();
    const v = Core.catalog_value(p, Date.now());
    return plain(cat) ? cat.put(n, v) : versioned(cat, n, v, own(cat).find(r => r.key === n)?.id);
  };
  // A write to a feed, as a VERSION replacing `after` (the id of the version current where it is written).
  // (`user`: the person's own save — said by the `save` machine; carried from the merged table's put.)
  const versioned = (t, key, value, after, user) => versionedRows(t, [[key, value, after]], user);
  // MANY VERSIONS in as few steps as the tail takes (`putRows`): `[[key, value, after]]`.
  // (`value` a function: called as each step is made — a step made again asks it again.)
  const versionedRows = (t, rows, user, said) => {
    const made = value => (value === null ? undefined : enc.encode(typeof value === "function" ? value() : value));
    return t.putRows(rows.map(([key, value, after]) => [key, () => feed.version(bytes(t.owner), t.tailNext(), after ?? "", made(value))]), user, rows, said);
  };

  // THE DIRECTORY: the account's shared catalog (its data key). Its rows: its channels and public tables found by name,
  // and `node:<key>` for every node that has feeds; its `CATALOG` row keeps upkeep's marks. Made with the account.
  let directoryOpen = null;
  let directoryTail = null; // the directory, once open: a catalog of plain rows (a node's catalog: versions)
  const dirWatchers = new Set();
  function watchDirectory(fn) {
    dirWatchers.add(fn);
    if (directoryTail) directoryTail.onChange(fn);
    else ctx.background("storage: directory", directory());
  }
  function directory() {
    const p = (directoryOpen ??= (async () => {
      const sp = await space.account.strict();
      const d = await tail(sp.shared, CATALOG, { known: sp.fresh ? false : null, catalogKey: true });
      d.isDirectory = true; // (Its own mark: one a caller still holds after it was opened again is no other catalog.)
      await d.answer();
      if (d.absent && sp.fresh) await d.put(CATALOG, JSON.stringify({ at: Date.now() }));
      directoryTail = d;
      // EVERY DIRECTORY WATCHER on the directory as it is NOW, and told once (it may list new devices): a directory
      // REOPENED when keys arrive (`reopenAfterKeys`) is a new tail — a watch kept on the old one heard nothing more
      // (fx 10-26, K8.5: the account's tree kept a generation, the directory reopened, and an open table never read a
      // second device's feed).
      for (const fn of dirWatchers) (d.onChange(fn), ctx.background("storage: directory watcher", Promise.resolve().then(fn)));
      return d;
    })());
    // R4: a directory that did not open is asked again next time.
    ctx.optional("storage: p", p, () => directoryOpen === p && (directoryOpen = null));
    return p;
  }
  // Whether the directory lists `name`: not listed (false) is never looked for; listed (null) is read.
  const inDirectory = (d, name) => (["none", "unlisted"].includes(placeOf(d, name)) ? false : null);
  async function listInDirectory(key) {
    const d = await directory();
    if (d.rows().some(r => r.key === key)) return;
    await d.put(key, Core.catalog_value("blinded", Date.now())); // made new: at its blinded name
  }

  // A WRITER's CATALOG feed: the tables it has a feed of. Known to exist once the directory lists its node.
  async function catalogOf(writer) {
    const d = await directory();
    // Not listed — never made — only when the directory was READ (R2); otherwise it is read.
    const notListed = decidedCatalog(d) && !d.rows().some(r => r.key === `node:${writer}`);
    const t = tail(writer, CATALOG, { known: notListed ? false : null, catalogKey: true, beforeCreate: () => listInDirectory(`node:${writer}`) });
    return notListed ? whenListedIn(d, () => d.rows().some(r => r.key === `node:${writer}`), t) : t;
  }
  // The other writers whose feeds count: the nodes the directory lists, those the account's group holds (where it is
  // kept; elsewhere every listed node, until membership is gossiped in the feeds).
  async function writers(me) {
    const d = await directory();
    const listed = d.rows().filter(r => r.key.startsWith("node:")).map(r => r.key.slice(5));
    const members = await ctx.optional("storage: writers", (await ctx.require("membership")).writers(), () => null);
    // EVIDENCE OF THE DIRECTORY BEHIND (VERSIONED COPIES, FOUNDATION §2 — G2c 3c/3d.7): the account's tree places a
    // device the directory as held here does not list — a device lists itself in the directory as it makes its catalog,
    // so a step this copy lacks names it: the directory's NEXT step read from its copy (`node.versioned`), and again past
    // it while the evidence stands. (Live k87-rot #1 on 85a5de0: fx's directory held at seq 3 for 2.5 min — fy's listing
    // at seq 4 pushed to fx's node and lost — while its tree had placed fy: fy's pins feed never opened.)
    const unlisted = (members ?? []).filter(k => k !== me && !listed.includes(k));
    // (Evidence only: never the writers' answer — a copy that cannot be asked leaves it as it is.)
    if (unlisted.length && d.id)
      try {
        nodeDoor.versioned(hex(d.id), core.tail_seq(d.id) + 1, `(the account's tree places ${unlisted.map(k => k.slice(0, 8)).join(",")}, its directory does not list it)`);
      } catch (e) {
        ctx.log("read", { what: `the directory's next step not asked: ${e?.message ?? e}` });
      }
    // (A directory not whole — `founded`: the group's word, whoever it lists.)
    return (members && !founded(d) ? members : listed).filter(k => k !== me && (!members || members.includes(k)));
  }

  // A CHANNEL: one shared tail, listed in the directory before it is made.
  async function channel(name) {
    const sp = await space.account.strict();
    // The DIRECTORY is not asked: a node that just logged in with the words cannot open it yet — it is sealed with the
    // account's epoch keys, which this very channel's escrows give it (10-12: every words login on a new node failed
    // here — "tables: its tree is sealed with a key this page does not hold"). The channel is keyed by the account's
    // data key, which the words give.
    // So the directory never decides that the channel is ABSENT: a sealed directory reads as empty on such a node, and
    // "not listed" made it start a SECOND group for the account (fx/fy 10-12: "this node created the account's group"
    // instead of joining it). The channel is always read for what it is.
    // A REGISTRATION's channel cannot exist yet (the account was made this moment): known absent, never waited on
    // (audit 10-13: on a slow node the long read ended undecided and the new group was never made) — until its NODE,
    // which alone makes it, has decided on the account (below): read from then on.
    const t = tail(sp.shared, name, { known: sp.fresh && channelMadeFor !== sp.shared ? false : null, beforeCreate: () => ctx.background("storage: listInDirectory", listInDirectory(name)) });
    if (sp.fresh) await directory(); // (made with the account)
    return t;
  }
  // THE CHANNEL ITS NODE MADE, READ (12-23, k95-long-tree on c5842068: the page that registered kept the channel as
  // assumed absent until it was loaded again — no key change of its node seen, and words changed on that page would
  // have found no escrow to seal again). The node's first decision on the account (`craftworks:node-decided`) ends the
  // assumption: opened once more as unknown, which reads and follows it (`tailAt`, R4). The page's reads for its node
  // had filled it unseen until they went (919dd75); the directory never lists it (no page makes it).
  let channelMadeFor = null; // the account (its data key) whose node decided on it here
  addEventListener("craftworks:node-decided", ({ detail }) => {
    if (!/^0+$/.test(String(detail?.space ?? ""))) return;
    ctx.background("storage: the channel its node made", space.account.strict().then(sp => {
      if (!sp?.fresh || channelMadeFor === sp.shared) return;
      channelMadeFor = sp.shared;
      return channel(CHANNEL);
    }));
  });
  // THE SPACE's MEMBERS and their CURRENT devices: the group's members whose credential is really their DID's (signed
  // by the data key its key log names — a credential names any DID it likes), each DID's devices (`directory.devices`:
  // the one resolution). → { members: [{ did, key, index }], devices: [[did, nodes]], nodes }.
  // A SPACE's LIST as its acts say it (`roles.setRoster`, each replay): the accounts whose devices write there (K8.1,
  // 10-22 — the list, not the MLS group, is who is in a space). Each change tells the space's scope (`craftworks:roster`):
  // a new member's feeds gathered, their acts replayed, the list widened until nobody new is named.
  const rosters = new Map(); // space id → [did], sorted
  function setRoster(id, dids) {
    const next = [...new Set(dids)].sort();
    if (rosters.get(id)?.join(",") === next.join(",")) return;
    rosters.set(id, next);
    if (bags.has(id)) ctx.optional("storage: mend list", bags.get(id).then(b => b.mend()), () => null);
    dispatchEvent(new CustomEvent("craftworks:roster", { detail: { space: id } }));
  }
  // THE TABLES JUDGED ROW BY ROW (the acts by the replay, key operations by our check): read from every device the
  // writers bag names with its account, its devices confirming it — a self-joiner's `join` act is read before the list
  // names it (K8.3: no MLS entry brings their feeds in any more). Every other table: the list's.
  // (A space's `about` too — each row its description, taken only where its owner and nonce prove the id (`upkeep`):
  // read by an account whose list lost the space, before any list of it is read here — 12-09, the owner's gate-2.)
  const SELF_JUDGED = /-(acts|pub-acts|pub-keyops|about)$/;
  async function currentWriters(sp, name = "") {
    const directory = await ctx.require("directory");
    let listed = rosters.get(sp.id) ?? [];
    if (SELF_JUDGED.test(name)) {
      const b = await ctx.optional("storage: writersBag", writersBag(sp), () => null);
      const named = [...new Set(b?.dids?.values() ?? [])].filter(d => !listed.includes(d));
      const ok = await Promise.all(named.map(async d => (await directory.devices(d)).some(w => b.dids.get(w) === d)));
      listed = [...listed, ...named.filter((_, i) => ok[i])];
    }
    // WHOSE DEVICES are read (`account::reading_dids`, the node's too): the listed, the owner.
    const dids = JSON.parse(glue.CraftworksCore.reading_dids(JSON.stringify(listed), sp.governance?.owner ?? undefined));
    const sets = await Promise.all(dids.map(d => directory.devices.strict(d)));
    const devices = dids.map((d, i) => [d, sets[i]]);
    return { members: dids.map(did => ({ did })), devices, nodes: [...new Set(sets.flat())] };
  }
  // WHO WROTE A SPACE's ROWS — THE ONE MAP (owner 10-16: "any question about access should be centralized"): its
  // members' current devices and its DEPARTED writers (a member put out, or a device dropped from its account — the
  // space's `departed` table), combined by the core (`space_writers` = `craftworks_account::writers`, the node's too):
  // `{ members, byNode: Map(node → { did, caps }) }` (`caps`: a departed writer's — counted up to there).
  // From OUTSIDE (`roster`: the DIDs its public acts name; `departedRows`: its `pub-departed`): the same rule.
  // `name`: a table's — a self-judged one (the acts) maps the writers bag's named devices too (K8.3).
  async function writersOf(sp, { roster = null, departedRows = null, name = "" } = {}) {
    const directory = await ctx.require("directory");
    const cur = roster ? { members: [], devices: await Promise.all(roster.map(async d => [d, await directory.devices(d)])) } : await currentWriters(sp, name);
    const rows = departedRows ?? (await (async () => {
      const t = await merged(space.tableOf(sp, "departed"), sp);
      await t.settled;
      return [...t.rows(), ...t.each()]; // (its current rows, then each writer's own: `account::departed_row` chooses)
    })());
    // (WHOSE a departed device was: every device its account has had, asked only of the accounts these rows name whose
    // devices are known here. Not read: the row says it alone, as before.)
    const named = new Set(rows.filter(r => r.value).map(r => (/"did":"(did:[^"]+)"/.exec(r.value) ?? [])[1]));
    const ever = await Promise.all(cur.devices.filter(([d]) => named.has(d)).map(async ([d]) => [d, await ctx.optional("storage: every device they had", directory.devicesEver(d), () => [])]));
    const departed = rows.filter(r => r.value).map(r => [r.key, r.value, r.id?.slice(0, 64) ?? null]);
    const list = JSON.parse(glue.CraftworksCore.space_writers(JSON.stringify(cur.devices), JSON.stringify(departed), JSON.stringify(ever)));
    return { members: cur.members, byNode: new Map(list.map(w => [w.node, { did: w.did, caps: w.caps }])) };
  }

  // A SCOPE: a space seen from this node — who writes in it, where each writer lists its tables, how its tails open.
  // The account: the directory names its nodes, their catalogs are account tables. Another space: its GROUP's members write, each listing the space's tables in its own catalog
  // feed of the space; every tail of it is the space's (sealed with its epoch keys, signed in it).
  function scopeOf(sp) {
    if (sp.kind === "account")
      return {
        key: "account",
        self: sp.self,
        opts: name => ({ catalogKey: ANY_GRANT.has(name) }),
        writers: () => writers(sp.self),
        // New nodes of the account: listed in its directory.
        // New devices: the directory lists them, AND the account's group holds them (`writers`) — either can come
        // second, so both are watched (fx 10-26: the directory changed before the group took the second device in;
        // nothing checked again when it did, and its rows were never read).
        // (And the MEMBERS table — whose rows `membership.writers` reads: a device's credential arriving there is a writer
        // NOW; 10-30, k87-rot: fy's row arrived after fx's pins table checked its writers, and nothing checked again.)
        watch: fn => (
          watchDirectory(fn),
          ctx.background("storage: keys watch", ctx.require("keys").then(k => k.onChange(fn))),
          ctx.background("storage: members watch", ctx.require("space").then(s => table(s.tables.members)).then(t => t.onChange(fn)))
        ),
        catalogOf,
      };
    return {
      key: sp.id,
      self: sp.self,
      // A PUBLIC table of the space (its own name starts `pub-`: a public board, the public acts): written in the
      // clear, so anyone reads it; still signed in the space (only its members write it).
      opts: name => ({ space: sp, public: isPublicTable(name) }),
      // Its WRITERS BAG: who has a catalog here (`index`'s sealed bag of the space). Its writers are read from it.
      bag: fresh => writersBag(sp, fresh),
      list: ws => listWriters(sp, ws),
      // Its WRITERS NOW: every current device of every member (`writersOf`'s current part) — this device's siblings too.
      writers: async name => (await currentWriters(sp, name)).nodes.filter(k => k !== sp.self),
      // New writers: a member's devices changed (their card), or the members did (the group moved).
      // New writers: the LIST changed (`craftworks:roster`), a listed account's devices did (their card), or — while
      // migrating — the MLS group moved.
      watch: fn => {
        const mine = e => !e.detail?.space || e.detail.space === sp.id;
        addEventListener("craftworks:keys", e => mine(e) && fn());
        ctx.background("storage: async", (async () => {
          const directory = await ctx.require("directory");
          const watched = new Set();
          const each = async () => {
            for (const d of (await currentWriters(sp)).members.map(m => m.did)) if (!watched.has(d)) watched.add(d), directory.onDevices(d, fn);
          };
          await each();
          addEventListener("craftworks:roster", e => e.detail?.space === sp.id && (fn(), ctx.background("storage: watch", each())));
        })());
      },
      // This device's catalog listed in the space's writers bag once it is MADE: a listed catalog is one that is there.
      catalogOf: w =>
        tail(w, sp.tables.catalog, {
          space: sp,
          ...(w === sp.self ? { afterCreate: () => listWriters(sp, [w]).catch(e => ctx.failed("storage", e, `${sp.name ?? sp.id}: listing this device as a writer: ${e?.message ?? e}`)) } : {}),
        }),
      // DEPARTED writers (removed, banned, left): the space's table `departed` — written by the member who took their
      // nodes out of the group, BEFORE the commit — gives each node's feeds' last sequence then (`heads`), and what
      // they wrote up to there still counts; nothing after (they keep older epochs' keys). The table itself: none.
      departedTable: () => merged(space.tableOf(sp, "departed"), sp),
      departed: name => name !== space.tableOf(sp, "departed"),
    };
  }

  // A writer's catalog not there yet (a device that has not written here): asked again, soon at first (it may be
  // writing now), then less and less often, to every 5 min — each ask of a missing contract is a whole network search
  // (6 s to over a minute on the node). ONE poll per catalog, however many tables wait on it (each follows its changes).
  // Followed through the door (R6): the door alone asks again on its backoff, and says when it appears.
  const polled = new Set();
  function absentCatalog(c) {
    if (polled.has(c)) return;
    polled.add(c);
    const stop = onContract(hexOf(c.id), () => ctx.background("storage: c.reread", c.reread().then(() => !c.absent && (polled.delete(c), stop()))));
  }

  // A TABLE: the merge of its writers' feeds, and this node's feed to write.
  // A SPACE's WRITERS BAG (`index`'s sealed bag): the members' devices that have a catalog there — each listed BEFORE
  // its catalog is made (`catalogOf`), so it is the whole list: nobody's catalog is asked for before they have one.
  // Read once per space (again when asked).
  const bags = new Map(); // space id → Promise<{ set }>
  const copied = new Set(); // `space|writer` listed again with the space's own key
  const workListed = new Set(); // space ids whose work list this page made for a space from before work lists
  // AN ENTRY PUSHED OUT OF A FULL LIST IS PUT BACK (12-27: a bag keeps 1,024 entries, the most worked, and says nothing of
  // what goes). Gone with a device's `{ w, did }`: whose device it is, so a device or a member new here never read that
  // account's `join` — "not saved: its keys are not ready to write with", for good, its bare entry there or not. Whoever
  // reads the list and knows the space's members puts it back (the same bytes from everyone: `index.spacePoint`): each
  // member's device named without its account, or read in the list before and gone now; and, the list FULL, one not in
  // it at all whose catalog here is there (looked for once a page: elsewhere a device not listed has none, and a feed
  // nobody made is a 60 s not-found).
  // …AND READ AGAIN UNTIL IT IS SEEN THERE: put back while others are still being added, it can go out again before
  // anyone read it there (12-27, k140: put back at the 14 bits its copy asked for, gone within half a second as the list
  // rose to 15, and never tried again: a new device and a newcomer refused for good). Looked for 15 s after, each wait
  // twice the last, 6 times; seen there, it is as new.
  const seenListed = new Set(), mended = new Map(); // `space|writer`; `space|writer|did` put back by this page → { n, until }
  const MEND_AGAIN = 15000, MEND_MOST = 6;
  const mending = new Map(); // space id → looks still to come (what a look needed was not read: again, 15 s to 2 min apart)
  async function mendList(sp, b) {
    if (!sp.self || !(b.set.has(sp.self) || seenListed.has(`${sp.id}|${sp.self}`))) return; // (its own can be the one gone)
    for (const w of b.set) seenListed.add(`${sp.id}|${w}`);
    const [index, directory] = [await ctx.require("index"), await ctx.require("directory")];
    const name = sp.name ?? sp.id.slice(0, 8), short = [];
    // (WHO: the list as replayed here, and, the list full, whom the node's tree places: a page opened since reads no
    // `join` of an account pushed out either, but its node placed it while it could.)
    const placed = b.full ? await ctx.optional("storage: mend list", ctx.require("members").then(m => m.group(sp).accounts()), () => []) : [];
    if (b.full && !placed.length) short.push("whom its node places");
    for (const did of new Set([...(rosters.get(sp.id) ?? []), ...placed])) {
      const devices = await directory.devices(did);
      if (!devices.length) short.push(`the devices of ${did.slice(-8)}`);
      for (const w of devices) {
        const at = `${sp.id}|${w}|${did}`;
        if (b.named.has(`${w}|${did}`)) { mended.delete(at); continue; }
        const waits = () => performance.now() < (mended.get(at)?.until ?? 0);
        if (waits()) continue;
        if (!seenListed.has(`${sp.id}|${w}`)) {
          if (!b.full) continue;
          const st = await ctx.optional("storage: mend list", scopeOf(sp).catalogOf(w).then(c => c.decided()), () => null);
          if (st?.s !== "present") { short.push(`${w.slice(0, 8)}'s catalog (${st?.s ?? "unread"})`); continue; }
          if (waits()) continue; // (another look at the same time)
        }
        const n = (mended.get(at)?.n ?? 0) + 1, wait = MEND_AGAIN * 2 ** (n - 1);
        mended.set(at, { n, until: n < MEND_MOST ? performance.now() + wait : Infinity });
        await index.spacePoint(sp, "writers", { w, did, ...(b.list ? { list: true } : {}) }).then(
          () => {
            ctx.log("storage", { what: `${name}: ${w.slice(0, 8)} of ${did.slice(-8)} put back on its list${n > 1 ? ` (time ${n}: it did not stay)` : ""}` });
            if (n < MEND_MOST) setTimeout(() => mended.has(at) && bags.has(sp.id) && ctx.optional("storage: mend list", writersBag(sp, true), () => null), wait + 500);
          },
          e => (mended.delete(at), short.push(`${w.slice(0, 8)}'s listing`), ctx.failed("storage", e, `${name}: putting ${w.slice(0, 8)} back on its list: ${e?.message ?? e}`)),
        );
      }
    }
    const left = mending.get(sp.id) ?? 4;
    if (!b.full || !short.length || left <= 0) return;
    ctx.log("storage", { what: `${name}: its full list looked over short: ${short.slice(0, 4).join(", ")}` });
    mending.set(sp.id, left - 1);
    setTimeout(() => bags.has(sp.id) && ctx.optional("storage: mend list", bags.get(sp.id).then(b => b.mend()), () => null), 15000 * 2 ** (4 - left));
  }
  // A FRESH read shared: one in flight, or one done in the last few seconds, answers every table that asks (each open
  // table asked on every key or device change: a dozen identical reads at once).
  const freshAt = new Map(); // space id → when its last fresh read began
  function writersBag(sp, fresh = false) {
    if (fresh && bags.has(sp.id) && performance.now() - (freshAt.get(sp.id) ?? -1e9) < 4000) return bags.get(sp.id);
    if (fresh) freshAt.set(sp.id, performance.now());
    if (fresh || !bags.has(sp.id))
      bags.set(
        sp.id,
        (async () => {
          const t0 = performance.now();
          const index = await ctx.require("index");
          const items = await index.spacePointers.strict(sp, "writers");
          // `blind`: entries no key here opens — who they name is unknown here, so they are skipped and said (never
          // "read every device": a feed nobody made is a 60 s not-found, owner 10-25).
          const b = { set: new Set(items.map(i => i?.w).filter(w => typeof w === "string")), blind: (items.unread ?? 0) > 0, pub: new Set(items.filter(i => typeof i?.w === "string" && typeof i?.pub === "string").map(i => `${i.w}|${i.pub}`)), dids: new Map(items.filter(i => typeof i?.w === "string" && typeof i?.did === "string").map(i => [i.w, i.did])), named: new Set(items.filter(i => typeof i?.did === "string").map(i => `${i.w}|${i.did}`)), list: items.some(i => i?.list), full: items.length + (items.unread ?? 0) >= 1000, mend: () => ctx.background("storage: mend list", mendList(sp, b)) };
          b.mend();
          ctx.log("storage", { what: `${sp.name ?? sp.id.slice(0, 8)}: writers bag — ${b.set.size} writer(s)${b.blind ? `, ${items.unread} entr(ies) not opened here: skipped` : ""}`, ms: Math.round(performance.now() - t0) });
          // A writer listed only under an EPOCH (before the list was sealed with the space's own key): listed again as
          // every member reads it, by whoever reads it now — once per page and writer.
          for (const w of b.set)
            if (!copied.has(`${sp.id}|${w}`) && !items.some(i => i?.w === w && i.sealedAt === index.OPEN)) {
              copied.add(`${sp.id}|${w}`);
              index.spacePoint(sp, "writers", { w }).catch(e => (copied.delete(`${sp.id}|${w}`), ctx.failed("storage", e, `${sp.name ?? sp.id.slice(0, 8)}: listing ${w.slice(0, 8)} for every member: ${e?.message ?? e}`)));
            }
          // A SPACE MADE BEFORE WORK LISTS: no listing says its list is there (`list`), and a node's ask on a list not
          // there is lost (a delegate never makes a bag). A member's page makes it, once per page and space.
          if (sp.self && b.set.has(sp.self) && !b.list && !workListed.has(sp.id)) {
            workListed.add(sp.id);
            ctx.background("storage: work list", listSelf(index, sp, sp.self, null));
          }
          return b;
        })().catch(e => (bags.delete(sp.id), Promise.reject(e))),
      );
    return bags.get(sp.id);
  }
  // A writer's PUBLIC table named in the space's OPEN writers list (`{ w, pub }`): what a reader whose catalog read is
  // sealed to it (a newcomer, before it holds the space's epochs) looks at — only what is listed is looked up.
  async function listPublic(sp, w, app) {
    const b = await writersBag(sp);
    if (b.pub?.has(`${w}|${app}`)) return;
    await (await ctx.require("index")).spacePoint(sp, "writers", { w, pub: app });
    b.pub?.add(`${w}|${app}`);
  }
  // THIS DEVICE LISTED in the space's writers bag, the space's WORK LIST made FIRST (`item(did)` posted on it, or empty):
  // a node reads the list again only when the writers bag moves (`work::follow`), so the listing comes after what it is
  // to find — and says the list is there (`list`).
  async function listSelf(index, sp, w, item) {
    const acc = await space.account();
    if (!acc?.id) return item ? index.spacePoint(sp, "writers", { w }) : undefined;
    const list = await index.workPost(sp, item?.(acc.id)).then(() => true, e => (ctx.failed("storage", e, `${sp.name ?? sp.id.slice(0, 8)}: its work list: ${e?.message ?? e}`), false));
    if (list || item) await index.spacePoint(sp, "writers", { w, did: acc.id, ...(list ? { list } : {}) });
  }
  async function listWriters(sp, ws) {
    const index = await ctx.require("index");
    const b = await ctx.optional("storage: writersBag", writersBag(sp), () => ({ set: new Set() }));
    for (const w of ws)
      if (!b.set.has(w)) {
        // (THIS device's listing names its account too — K8.3: a self-joiner's acts are read before the list names it.)
        // (…with ITS ADMIT on the space's work list: every member's node follows the list — the join an arrival there,
        // whoever's node runs first; the node closes it once its list names the joiner — `history_round::work_listed`.)
        if (w === sp.self) await listSelf(index, sp, w, did => ({ kind: "admit", target: `${did}|${w}`, reads: [] }));
        else await index.spacePoint(sp, "writers", { w });
        b.set.add(w);
      }
  }

  // The bag FOLLOWED (R6): each change the node pushes hands its set to every table of the space that waits on new
  // writers — one follow for the whole space, however many tables; never read again on a timer.
  const bagPolls = new Map(); // space id → [fn]
  function pollBag(sp, scope, fn) {
    if (bagPolls.has(sp.id)) return void bagPolls.get(sp.id).push(fn);
    const fns = [fn];
    bagPolls.set(sp.id, fns);
    ctx.background("storage: bag follow", ctx.require("index").then(index => index.watchSpace(sp, "writers", async () => {
      // (A PUSH: the bag moved — read from the copy it brought, never a fresh read begun before it and shared for a few
      // seconds, which can answer the list as it stood and leave a writer the push named unopened.)
      freshAt.delete(sp.id);
      const b = await ctx.optional("storage: scope.bag", scope.bag(true), () => null);
      if (b) for (const f of fns) f(b.set, b);
    })));
  }

  const tables = new Map(); // scope + name -> Promise<table>
  function merged(name, sp, { lazy = false } = {}) {
    const scope = scopeOf(sp);
    const at = `${scope.key}/${name}`;
    // Opened already: as it is — or, opened LAZY and now wanted whole, every feed read whole.
    if (tables.has(at)) return lazy ? tables.get(at) : tables.get(at).then(t => (t.lazy ? t.whole().then(() => t) : t));
    const ready = (async () => {
      if (sp.kind === "account" && !sp.shared) throw new Error("this node does not hold the account's data key: log in once with the recovery words");
      // ITS KEYS ASKED FOR NOW, with the reads that say who writes it (its open asks the same, held or on their way by then:
      // `identity.heldKey`) — never one round trip after another.
      const keyOf = { catalog: !!scope.opts(name).catalogKey, space: scope.opts(name).space?.idBytes ?? null };
      if (!scope.opts(name).public) for (const ask of [() => access.key(name, keyOf), ...(UNGROUPED.has(name) || keyOf.catalog ? [] : [() => access.keyAt(name, -1, keyOf)])]) ctx.optional("storage: a table's key", Promise.resolve().then(ask), () => null);
      // ITS OWN FEED ASKED FOR as soon as its catalog places it, never after the other writers are known (the ACCOUNT's
      // tables: that is another table read first — 12-25, 310 ms an answer: 0.9 s before each of them). The open below joins it.
      const openOwn = c => (ownKeys.add(scope.self), tail(scope.self, name, { ...scope.opts(name), lazy, catalog: c }));
      const catalogAnswered = scope.catalogOf(scope.self).then(async c => (await c.answer(), c));
      if (sp.kind === "account") ctx.optional("storage: its own feed", catalogAnswered.then(openOwn), () => null);
      const [mine, nowWriters] = await Promise.all([catalogAnswered, scope.writers(name)]);
      // A space: its WRITERS BAG says whose catalogs exist — only those are read (the account: its directory's nodes).
      const bag = scope.bag ? await ctx.optional("storage: scope.bag", scope.bag(), () => null) : null;
      // THIS DEVICE's catalog made but not in the bag (its listing, written after the make, failed): listed now.
      if (scope.bag && bag && scope.list && !bag.set.has(scope.self))
        ctx.background("storage: listing this device", mine.decided().then(st => st.s === "present" && scope.list([scope.self])));
      // THE WRITERS (`account::table_writers`, the node's too): the members' devices the bag lists (only those) and,
      // a public table, the open list's writers for it. (The account: its directory's nodes, no bag.)
      const named = bag?.pub ? [...bag.pub].filter(x => x.endsWith(`|${name}`)).map(x => x.split("|")[0]) : [];
      const others = scope.bag && bag ? JSON.parse(glue.CraftworksCore.table_writers(JSON.stringify(nowWriters), JSON.stringify([...bag.set]), JSON.stringify(named), !!scope.opts(name).public, scope.self)) : nowWriters;
      const listed = o => !scope.bag || (!!bag && others.includes(o));
      const lists = (cat, n) => own(cat).some(r => r.key === n);
      const all = [];
      // Another writer's feed that does not open here (sealed under a key this node lacks — a node that has not
      // recovered its epochs) is left out and COUNTED, never fatal: this node writes only its own feed, so nothing it
      // cannot see is written over. Its own feed must open.
      let unopened = 0;
      const failedOwners = new Set(); // writers whose feed did not open here: gathered again when keys arrive (R3)
      const opts = scope.opts(name);
      const theirs = (owner, known, cat = null) =>
        tail(owner, name, { known, ...(cat ? { catalog: cat } : {}), ...opts, lazy }).catch(e => {
          unopened += 1;
          failedOwners.add(owner);
          ctx.failed("feed not read", e, `${name}: ${owner.slice(0, 12)}…: ${e.message}`);
          problem(sp.id, `${name}: ${owner.slice(0, 8)}…'s feed not read (${e.message})`, sp, name, "feed");
          return null;
        });
      let rows = [];
      // (Its reader's ADMISSION, once given: `t.admit` — `mergedRows`.)
      let admitRule = null;
      const changed = [];
      const remerge = () => {
        rows = mergedRows(all.map(f => [bytes(f.owner), f.raw()]), admitRule);
        // (EVIDENCE OF A FEED BEHIND — `feed::named_behind`, the node's too: a version naming a step of another writer's
        // feed past the state held here — that feed's copy read, `node.versioned`.)
        // (A departed writer's capped view has no tail of its own here: never judged behind.)
        for (const [w, s] of Array.from(feed.named_behind_feeds(all.map(f => [bytes(f.owner), f.raw(), f.id ? core.tail_seq(f.id) : Number.MAX_SAFE_INTEGER])))) {
          const f = all.find(x => x.owner === w);
          if (f?.id) nodeDoor.versioned(hex(f.id), s, `(a version in another feed of ${name} names it)`);
        }
        for (const f of changed) f();
      dataChanged(); // (a view reads it again only once it is here)
      };
      // Wanted WHOLE (a lazy table, then everything asked of it): a feed that arrives after (another writer's, found
      // late) read whole too — opened as the table first was (lazy), its rows would never join what is read.
      let wantWhole = false;
      const take = f => {
        if (!f || all.includes(f)) return;
        all.push(f);
        f.onChange(remerge);
        remerge();
        if (wantWhole && f.lazy) ctx.background("storage: f.whole", f.whole?.().then(remerge));
      };
      // This node's: listed in its catalog once it is MADE (`tail`, by its catalog). The table opens once it is open.
      const me = await openOwn(mine);
      take(me);
      // The OTHER writers' feeds, in the background: each merged in as it arrives, never holding the table up. A writer
      // whose catalog is not there yet (a node that has not written here), or does not list this table yet, is asked
      // again — its catalog is followed once it exists, and a missing one is asked every 30 s — so what it writes later
      // arrives without a reload.
      const opened = new Set();
      const notOpened = new Map(); // writer → its open (a public table): asked again as the open writers list changes
      // THE OPEN WRITERS LIST as last pushed (the bag followed: `pollBag` hands each change here) — what names a writer's
      // public table to a reader that cannot read their catalog.
      let bagNow = bag;
      const namedOpen = o => !!bagNow?.pub?.has(`${o}|${name}`);
      // WRITERS STILL OPENING (a writer the list named after the table opened, its feed being read): the table's state
      // is unknown meanwhile (10-24, fx: a newcomer's read, A just named, A's feed not opened yet — "no posts").
      let writersOpening = 0;
      const gather = async o => {
        writersOpening += 1;
        try {
          return await gatherOne(o);
        } finally {
          writersOpening -= 1;
        }
      };
      const gatherOne = async o => {
        // A PUBLIC table is read by its NAME where the space's OPEN writers list names it (`listPublic`, written once it
        // is made — §2 "a listing names what is there") — FIRST, never only after the writer's catalog answers (10-24,
        // live: Wren's page waited on Ivvor's catalog, sealed with a key it lacks, and never opened Ivvor's key
        // operations) — or where its writer's catalog lists it. Never one neither names (§2 NO READ "IN CASE": 11-01's
        // read of every bag writer's public tables by name asked the tables nobody made, each a 60 s not-found). NOT
        // NAMED YET (the list read before the writer's listing landed): opened as the list names it, from the bag AS
        // PUSHED (`bagNow`, `pollBag`) — never a copy read before the push (11-01, k90: the open-list rule then missed
        // while its list read lagged, and newcomers were left unplaced).
        const pub = opts.public && sp.kind !== "account";
        const byName = async () => {
          if (!pub || opened.has(o) || !namedOpen(o)) return;
          opened.add(o);
          ctx.log("feed opened", { what: `${name}: ${String(o).slice(0, 8)}'s feed (the open writers list names it)` });
          take(await theirs(o, null));
        };
        // (Tried again as the open writers list changes — whatever its catalog: a newcomer cannot read one sealed with
        // keys it does not hold yet.)
        if (pub) notOpened.set(o, byName);
        await byName();
        if (opened.has(o)) return;
        // ITS CATALOG READ — EVERY OUTCOME SAID (FOUNDATION R5 "A WRITER FOUND LATE IS GATHERED AS ONE FOUND AT OPEN", G2c
        // 3c/3d.5): not opened, unanswered, not there, unreadable, there and listing this table (its feed opened), there
        // and not listing it yet (opened when it does) — never a silent stop (live upgrade gate on a63fd7c, 12-05: B's
        // page found A's device after its tables opened, and A's catalog-listed feeds never opened, nothing said).
        const who = `${name}: ${String(o).slice(0, 8)}'s catalog`;
        const c = await ctx.optional("storage: scope.catalogOf", scope.catalogOf(o), () => null);
        if (!c) {
          ctx.log("writer catalog", { what: `${who} did not open here: gathered again with the next writers check` });
          seen.delete(o);
          return;
        }
        await c.answer();
        const open = async () => {
          // Listed in its catalog — else, a PUBLIC table, named in the open writers list.
          if (opened.has(o)) return;
          if (!lists(c, name)) return byName();
          opened.add(o);
          ctx.log("feed opened", { what: `${name}: ${String(o).slice(0, 8)}'s feed (its catalog lists it)` });
          take(await theirs(o, true, c));
        };
        if (!onChangeOf.has(o)) (onChangeOf.add(o), c.onChange(() => ctx.background("storage: open", open())));
        if (pub) notOpened.set(o, open);
        const st = c.state?.s ?? "unknown";
        if (st === "unknown") {
          // UNANSWERED (the node silent past the read's wait): followed, and asked again by the door on its one backoff
          // (`node.contract`: an unanswered read is UNKNOWN, never "not there") — said; its listed feeds open as it lands.
          ctx.log("writer catalog", { what: `${who} not answered: asked again by the door until it answers` });
          silent.set(o, c);
          absentCatalog(c);
          return;
        }
        if (st === "absent") {
          // Listed, not there yet (being made as it was listed): asked again until it is. (A PUBLIC table named in the
          // open list was read by its name above, its writer's catalog missing or evicted — 10-23.)
          ctx.log("writer catalog", { what: `${who} not there yet: followed until it appears` });
          absentCatalog(c);
          return;
        }
        if (st === "unreadable") {
          ctx.log("writer catalog", { what: `${who} unreadable here (${c.state.why ?? "?"}): read again when its keys arrive` });
          sealedCatalogs.add(o);
          return;
        }
        found.add(o);
        if (!opened.has(o) && !lists(c, name) && !(pub && namedOpen(o))) {
          ctx.log("writer catalog", { what: `${who} (seq ${(() => { try { return c.tailNext() - 1; } catch { return "?"; } })()}) does not list ${name} yet: opened when it does` });
          // A TABLE OPEN HERE A CURRENT WRITER's CATALOG DOES NOT LIST YET — a STANDING WAIT (the node's `versioned::next`
          // too): the catalog's NEXT step read from its copy while the wait stands — re-asked 2, 4, 8, 16, then every 30 s
          // (`data::standing_again_ms`), ONE wait a catalog however many tables wait on it; ended the moment the catalog
          // lists it (or the list names it open). Live, 12-07: k90 #3 / k92 #1 on c366b24 (the step listing it pushed and
          // lost — held behind for minutes); k90 r5 #2 on 8476bff (asked ONCE, not there yet, let go 8 min — A listed its
          // public acts in that step just after; B never placed by its own page).
          if (c.id)
            try {
              nodeDoor.versioned(hex(c.id), c.tailNext(), `(${name.slice(-12)} not listed yet — open here)`, () => (opened.has(o) || lists(c, name) || (pub && namedOpen(o)) ? null : c.tailNext()));
            } catch {}
        }
        await open();
      };
      // (Its catalog followed once per writer.)
      const onChangeOf = new Set();
      const silent = new Map(); // writer → its catalog, unanswered as it was gathered: what a write waits for (`othersRead`)
      const sealedCatalogs = new Set(); // writers whose catalog read unreadable: gathered again when keys arrive (R3)
      const found = new Set();
      // DEPARTED writers' feeds, capped where they stood when they left (a space's).
      const departedDone = new Set();
      // (Who they are and up to where: the one map, `writersOf`.)
      const gatherDeparted = async () => {
        if (!scope.departed?.(name)) return;
        const { byNode } = await writersOf(sp);
        for (const [node, w] of byNode) {
          const cap = w.caps?.[name];
          if (typeof cap !== "number" || node === scope.self || departedDone.has(node)) continue;
          departedDone.add(node);
          const cat = await ctx.optional("storage: scope.catalogOf", scope.catalogOf(node), () => null);
          await cat?.answer();
          const f = await theirs(node, true, cat);
          if (!f) continue;
          // ITS FEED AS A MEMBER, taken in UNCAPPED before it left, REPLACED by the capped one — beside it, every row
          // it wrote after leaving still merged (10-30, k88: A read a kicked B's later write; its cap was right, 1 of 3).
          for (let i = all.length - 1; i >= 0; i--) if (all[i].owner === node) all.splice(i, 1);
          take(capped(f, cap));
        }
      };
      // A WRITER GATHERED — ONE PATH, at the open and whenever one is found later (a bag push, a writers check): its
      // catalog read and its listed feeds opened alike, said once (FOUNDATION R5; before, one found after the open was
      // gathered only by the writers check, and a bag push gathered only writers the open had already named).
      const admit = (o, why) => {
        if (o === scope.self || seen.has(o)) return null;
        seen.add(o);
        if (why !== "open") ctx.log("writer gathered", { what: `${name}: ${String(o).slice(0, 8)} (${why})` });
        return ctx.background("storage: gather", gather(o));
      };
      const seen = new Set();
      const gathering = Promise.all([...others.filter(listed).map(o => admit(o, "open")).filter(Boolean), gatherDeparted().catch(e => ctx.failed("feed not read", e, `${name}: departed writers: ${e.message}`))]);
      const settled = soon(gathering, name);
      // GATHERED: every listed writer's feed tried (not merely shown-after-WAIT.hint): what DECIDES on the table waits
      // for it (R5) — 10-13: the spaces list "decided" after 1.5 s while the other device's feed was still being read
      // read empty, and a recovered space showed "Not listed".
      let gathered = false;
      gathering.finally(() => (gathered = true));
      // New writers appear in the bag — read again now and then (one read for the whole space).
      if (scope.bag)
        pollBag(sp, scope, (set, b) => {
          if (b) bagNow = b;
          // (A public table: a writer the open list names for it NOW counts too — named after this table opened.)
          const pubNow = o => scope.opts(name).public && !!b?.pub?.has(`${o}|${name}`);
          set.forEach(o => (others.includes(o) || pubNow(o)) && admit(o, "the writers bag pushed"));
          // A PUBLIC table's writers found but not opened: the list may name it now (fx 10-18: named after this table
          // first looked, a newcomer read it only when the writer's catalog happened to change — or never).
          for (const [o, open] of notOpened) if (opened.has(o)) notOpened.delete(o);
          else ctx.background("storage: open public", open());
          ctx.background("storage: rewatch", rewatch());
        });
      if (scope.departed?.(name)) ctx.background("storage: scope.departedTable", scope.departedTable().then(d => d.onChange(() => ctx.background("storage: gatherDeparted", gatherDeparted()))));
      // A WRITER NEW since the table opened (a member's new device, a new member): gathered when the scope says so.
      // The bag AS HELD answers; read again only for a writer it does not list (10-15, owner's trace: every directory
      // change — each card read — read every space's bag again, one every ~5 s for as long as the page was open).
      // (Also when the WRITERS BAG changes — K8.3: a self-joiner's device names its account there, and its acts must be
      // read before the list names it; before, a bag change only gathered writers known when the table opened.)
      const rewatch = async () => {
        const fresh = (await ctx.optional("storage: scope.writers", scope.writers(name), () => [])).filter(o => !seen.has(o));
        // (Said for the account's tables: a device that writes and is never read is seen where it stopped.)
        if (!sp?.id || sp.kind === "account") {
          const listed = (await directory()).rows().filter(r => r.key.startsWith("node:")).map(r => r.key.slice(5, 13));
          const held = await ctx.optional("storage: writers", (await ctx.require("membership")).writers(), () => null);
          ctx.log("writers checked", { what: `${name}: ${fresh.length ? `new writer(s) ${fresh.map(o => o.slice(0, 8)).join(", ")}` : "none new"} (${seen.size} read; directory ${listed.join(",")}; group ${held ? held.map(o => o.slice(0, 8)).join(",") : "?"})` });
        }
        if (!fresh.length) return;
        let b = scope.bag ? await ctx.optional("storage: scope.bag", scope.bag(false), () => bag) : null;
        if (b && !b.blind && fresh.some(o => !b.set.has(o))) b = await ctx.optional("storage: scope.bag", scope.bag(true), () => b);
        const now = fresh.filter(o => !scope.bag || b?.blind || b?.set.has(o));
        for (const o of now) admit(o, "found by the writers check");
        // A NEW WRITER of a space's table: read now, or not listed in its writers bag yet (read when it is) — said, so a
        // member's write that does not show is seen where it stopped (fx 10-17: one stopped here for minutes, unrecorded).
        // (ONE NOT LISTED IS ROUTINE: a device is listed once it has written here (`catalogOf`), and most of a member's
        // devices never do — it was reported as a fault by every page on every release, and named nothing wrong, 12-28.
        // One pushed out of a full list is `mendList`'s, which looks whether its catalog is there. Said in the page's log.)
        const waiting = fresh.length - now.length;
        if (waiting) ctx.log("writers checked", { what: `${name}: ${waiting} device(s) of its members have written nothing here yet` });
        if (now.length && sp?.id && sp.kind !== "account") (await ctx.require("lifecycle")).transition("group", sp.id, "writers-found", { table: name.slice(-12), fresh: fresh.length, read: now.length, waiting });
      };
      scope.watch?.(rewatch);
      ctx.log("table open", { what: `${name}: ${rows.length} row(s) from ${all.filter(f => !f.absent).length} feed(s)` });
      // A write in a space: its group brought current first, so what is written is sealed with the newest epoch's key
      // (never one a member removed since still holds).
      // A PAGE across the writers (phase 3, Reads): each feed's page, their versions merged, the newest `limit` rows
      // kept — each feed has at most `limit` keys at or past the page's last, so none is skipped — and where to go on.
      // `{ lo, hi, before, limit }` (keys as text; `before`: continue below that key).
      const timedAsks = new WeakMap(); // a feed's page being read (`pageOf`'s, joined) → { p: its answer named, late }
      const page = async ({ lo = "", hi = "", before = "", limit = 50 } = {}) => {
        // A writer's page not answered within WAIT.hint is NAMED (which table, whose feed, what range) — what holds a list.
        // (Per ASK, not per caller: a page already being read is joined — `pageOf` — and so is its naming and its late
        // answer's one word to the readers.)
        const timed = f => {
          const asked = f.page({ lo, hi, after: before, reverse: true, limit });
          if (timedAsks.has(asked)) return timedAsks.get(asked);
          const t0 = performance.now();
          const slow = setTimeout(() => ctx.log("page slow", { what: `${name}: ${f.owner.slice(0, 12)}…'s page [${lo || "start"}…${hi || "end"}] not answered in ${WAIT.hint / 1000} s` }), WAIT.hint);
          const p = asked.then(
            p => (clearTimeout(slow), performance.now() - t0 > WAIT.hint && ctx.log("page slow", { what: `${name}: ${f.owner.slice(0, 12)}…'s page answered`, ms: Math.round(performance.now() - t0) }), { f, p }),
            e => (clearTimeout(slow), ctx.failed("page slow", e, `${name}: ${f.owner.slice(0, 12)}…'s page failed: ${e?.message ?? e}`), null),
          );
          const ask = { p, late: false };
          timedAsks.set(asked, ask);
          return ask;
        };
        // The same rule as a read: the writers' pages that answered within WAIT.hint shown; a later one, when it comes,
        // tells the table's readers to read again (`onChange`) — ONCE for that ask, however many callers waited on it
        // (each re-read then answers from what the core holds; never an ask again of what the late answer brought).
        // (`late`: said with the rows, so no reader takes this page for all there is there.)
        let late = false;
        const pages = all.filter(f => !f.absent && f.page).map(f => {
          const ask = timed(f);
          return within(ask.p, WAIT.hint).then(x => {
            if (x !== undefined) return x;
            late = true;
            if (!ask.late) (ask.late = true), ask.p.then(got => got && changed.forEach(fn => fn()));
            return null;
          });
        });
        const got = await Promise.all(pages);
        const ok = got.filter(Boolean);
        const gone = [];
        const merged_ = mergedRows(ok.map(({ f, p }) => [bytes(f.owner), p.rows]), admitRule, gone).sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
        const out = merged_.slice(0, limit);
        const more = merged_.length > limit || ok.some(({ p }) => p.next);
        return { rows: out, next: more && out.length ? out.at(-1).key : null, gone, late };
      };
      // WHAT A WRITE of each of `keys` NAMES as the version it replaces (`feed::names`): the row's current one — the one
      // shown, or the DELETION that stands (12-28: what was written after another device's deletion named nothing, and the
      // deletion won) — held, or, a lazy table, read by its one key from every writer's feed.
      const namedBy = async keys => {
        const out = new Map();
        const from = feeds => {
          const gone = [];
          for (const r of [...mergedRows(feeds, admitRule, gone), ...gone]) {
            const stored = feeds.find(([w]) => hexOf(w) === me.owner)?.[1].find(([k]) => dec.decode(k) === r.key)?.[1];
            out.set(r.key, feed.names(bytes(me.owner), r.id, stored));
          }
        };
        const want = new Set(keys);
        from(all.map(f => [bytes(f.owner), f.raw().filter(([k]) => want.has(dec.decode(k)))]));
        if (t.lazy)
          for (const key of keys.filter(k => !out.has(k))) {
            const pages = all.filter(f => !f.absent && f.page).map(async f => [bytes(f.owner), (await f.page({ lo: key, hi: `${key}\u0000`, after: "", reverse: true, limit: 1 })).rows]);
            from((await Promise.all(pages.map(p => within(ctx.optional("storage: a row to write over", p, () => null), WAIT.ask)))).filter(Boolean));
          }
        return out;
      };
      // THIS ACCOUNT's OTHER DEVICES READ (its own tables), before a write: the version it goes over may be theirs, still
      // being read or put back (`copies`) — written without it, it starts a shorter chain, and the older one wins when it
      // comes (12-28). WAIT.ask at most: one nobody answers for, as it is; one whose COPY here is not back yet, nothing is
      // written over (its read says so).
      const othersRead = async () => {
        await gathering;
        for (const [o, c] of silent) if ((await c.decided()).s !== "unknown") (silent.delete(o), await gather(o));
        await Promise.all(all.map(f => f.decided?.()));
      };
      const copyNotBack = () => [...silent.values(), ...all].some(f => f.state?.copy);
      // `rows`: `[[key, value]]` (a null value deletes) — many rows in as few steps as the tail takes (`putRows`).
      // A CHANGE TO A ROW is a function `mine => value`: given THIS WRITER's OWN row as its feed holds it when the step is
      // made (its text, or null), asked again where the step is made again. The node writes the same feed (a file's re-key):
      // its step landing first, a value worked out before it went back over it (12-28: a file attached in a space kept its
      // old key for good).
      const writeRows = async (rows, user = !!navigator.userActivation?.isActive) => {
        const wrote = new Map();
        const mineNow = key => own(me).find(r => r.key === key)?.value ?? null;
        rows = rows.map(([key, value]) => [key, typeof value === "function" ? () => (wrote.set(key, String(value(mineNow(key)))), wrote.get(key)) : value]);
        // (K8.3: no fresh MLS group read before a write — the table's newest key is checked below, its own only.)
        // A newer epoch just learned: the open tails move onto it before this is sealed — the ACCOUNT's tables too
        // (K8.5: a write right after a device was removed went out under the generation before, which the removed
        // device holds, and it read it — fx/fy 10-27; under MLS the account's writes waited on its group instead).
        // (Said from here: a node silent on these questions left the save in no list. 12-25.)
        const said = me.begin?.(user, rows);
        said?.tell?.("Asking your node for the key to lock it with");
        const versions = [];
        try {
          if (sp.kind === "account") {
            await within(ctx.optional("storage: this account's other devices read", othersRead(), () => null), WAIT.ask);
            if (copyNotBack()) throw new Fault("not-yet", `${name}: not saved, another device's part of it still being put back`, { message: `${name}: not saved — part of it was lost from the network and is still being put back; try again in a minute`, d: { app: name } });
          }
          await ctx.background("storage: sealNewest", sealOwn(hexOf(me.id), me));
          const names = await namedBy(rows.map(([key]) => key));
          for (const [key, value] of rows) versions.push([key, value, names.get(key)]);
        } catch (e) {
          said?.refused(e);
          throw e;
        }
        const out = await versionedRows(me, versions, user, said);
        // THE WRITE ENDS PLACED: merged in from this writer's own feed NOW — never left to a change its feed tells (one
        // told while a merge failed was taken as told already, and the table kept its rows: 11-26, k88 on v459, a kicked
        // member's write resolved and was on no board, its own included). A merge that fails here, or its own feed not
        // holding what it wrote, is this write's fault — said to whoever wrote, never a success.
        if (!t.lazy) {
          remerge();
          const mine = new Map(own(me).map(r => [r.key, r]));
          for (const [key, value] of rows)
            if (value === null ? mine.get(key) : mine.get(key)?.value !== (wrote.get(key) ?? String(value)))
              throw new Fault("bug", `${name}: written, not in its own feed here`, { message: `${name}: not saved here — what was written does not read back on this device`, d: { app: name } });
        }
        return out;
      };
      const write = (key, value, user) => writeRows([[key, value]], user);
      const t = {
        app: name,
        lazy,
        page,
        // ITS READER's ADMISSION (`mergedRows`): `rule({ key, value, id, removes? }, all)` — true where that version may
        // be the row (`all`: the key's versions, best first); merged again now.
        admit: rule => ((admitRule = rule), remerge()),
        // A KEY's VERSIONS here, best first (`feed::ranked`) — what its admission judged (to see why a row reads as it does).
        versions: key => (Array.from(feed.ranked_feeds(all.map(f => [bytes(f.owner), f.raw()]))).find(k => dec.decode(k.key) === key)?.versions ?? []).map(x => ({ value: x.value == null ? null : dec.decode(x.value), id: x.id })),
        // THE ROWS TAKEN OUT here — a key whose best version is a deletion: `[{ key, id }]` (`id`: that deletion's).
        removed: () => Array.from(feed.ranked_feeds(all.map(f => [bytes(f.owner), f.raw()]))).filter(k => k.versions.length && k.versions[0].value == null).map(k => ({ key: dec.decode(k.key), id: k.versions[0].id })),
        // What each writer's feed is here (to see why a table reads as it does).
        feedsNow: () => all.map(f => ({ owner: f.owner.slice(0, 12), absent: !!f.absent, lazy: !!f.lazy, state: f.state?.s ?? null, info: f.info ?? null })),
        // THIS WRITER's own feed read whole (a lazy table: what it copies or checks of its own), the others as paged.
        ownWhole: async () => {
          await me.whole?.();
          remerge();
        },
        // A LAZY table wanted whole: every feed read whole, merged again.
        whole: async () => {
          t.lazy = false;
          wantWhole = true;
          await Promise.all(all.map(f => f.whole?.()));
          remerge();
        },
        // Every writer tried once (some may still arrive later): for what needs the whole table now (adopting a node's
        // rows before its removal).
        settled,
        rows: () => rows,
        // EACH WRITER's OWN rows, a key once for each who wrote it (`rows`: its current version alone): an act is its
        // writer's word, so another's row under its key never stands in for it (`roles`; the node's `rows_each`).
        each: () => all.flatMap(f => own(f)),
        // ITS HISTORY of one row, across every writer's feed: each version it had at each root a feed logged —
        // `[{ at, key, value, id }]` (text; `at`: when that tree was replaced), deletions left out.
        history: async key => {
          const k = enc.encode(key);
          // Each writer's feed BOUNDED (its old trees' blocks fetched from the network): one slow or missing never
          // holds the others — what came in time is shown, the rest named.
          const LIMIT = 20000;
          const per = await Promise.all(
            all.filter(f => !f.absent && f.history).map(async f => {
              const out = [];
              let timer;
              const hs = await Promise.race([
                ctx.optional("storage: f.history", f.history(k), () => []),
                new Promise(r => (timer = setTimeout(() => (ctx.log("history", { what: `${name}: ${f.owner.slice(0, 12)}…'s history not read in ${LIMIT / 1000} s` }), r([])), LIMIT))),
              ]).finally(() => clearTimeout(timer));
              for (const h of hs) {
                if (!h.value) continue;
                for (const r of decoded(Array.from(feed.merge_feeds([[bytes(f.owner), [[k, h.value]]]])))) if (r.value) out.push({ at: h.at, ...r });
              }
              return out;
            }),
          );
          return per.flat();
        },
        onChange: f => changed.push(f),
        // R5: its READ STATE — its own feed's, and UNREADABLE (never an empty "present") while a writer's feed did not
        // open here; DECIDED once its own feed is and every listed writer was tried.
        get state() {
          const own = me.state ?? { s: "unknown" };
          if (own.s !== "present" && own.s !== "absent") return own;
          if (!gathered || writersOpening) return { s: "unknown", why: "writers' feeds still being read" };
          // (Every other writer's feed ANSWERED too — not merely opened, shown after WAIT.hint: audit 10-13.)
          if (all.some(f => f !== me && f.state?.s === "unknown")) return { s: "unknown", why: "a writer's feed not answered yet" };
          // (A writer's feed there but SEALED here — a recovery before its keys arrived: never an empty "present", R5.)
          if (all.some(f => f !== me && f.state?.s === "unreadable")) return { s: "unreadable", why: "a writer's feed sealed here" };
          return unopened ? { s: "unreadable", why: `${unopened} writer feed(s) not read here` } : { s: "present" };
        },
        decided: async () => {
          await me.decided?.();
          await within(gathering.then(() => Promise.all(all.map(f => f.decided?.()))), WAIT.answer);
          return t.state;
        },
        // R3: the writers whose feed did not open here, GATHERED AGAIN (keys arrived since).
        retryFailed: () => {
          for (const o of [...sealedCatalogs]) (sealedCatalogs.delete(o), ctx.background("storage: gather", gather(o)));
          for (const o of [...failedOwners]) {
            failedOwners.delete(o);
            opened.delete(o);
            unopened = Math.max(0, unopened - 1);
            ctx.background("storage: gather", gather(o));
          }
        },
        // The tails it is built on (their ids, hex): what reopens it when one did not read.
        get built() {
          return all.map(f => hexOf(f.id ?? new Uint8Array()));
        },
        put: (key, value, user) => write(key, value, user),
        putRows: (rows, user) => writeRows(rows, user),
        // (WRITABLE now and the generation it writes with — this writer's OWN feed's: `canWrite`, `sealing`, as a tail's;
        // the own feed not open yet: not writable, none — 10-29 inventory: the bridge's and the file re-key's gates read
        // them on a merged table, which had neither, so one never wrote and the other never passed.)
        canWrite: () => !!me?.canWrite?.(),
        get sealing() {
          return me?.sealing;
        },
        // This writer's own feed written out now (`flushNow`): before an edit.
        flushOwn: () => me.flushNow?.(),
        remove: (key, user) => write(key, null, user),
        get sealed() {
          return me.sealed;
        },
        get info() {
          const i = all.map(f => f.info).filter(Boolean);
          return {
            rows: rows.length,
            pending: me.info?.pending ?? 0,
            flushed: i.some(x => x.flushed),
            legacy: i.reduce((n, x) => n + x.legacy, 0),
            unreadable: i.reduce((n, x) => n + x.unreadable, 0),
            writes: me.info?.writes,
            feeds: all.filter(f => !f.absent).length,
            unopened,
          };
        },
      };
      return t;
    })();
    tables.set(at, ready);
    // R4: a failed table is never kept; an open one is known by what it is built on (R3 reopens it with them).
    ctx.optional("storage: ready.then", ready.then(t => tables.get(at) === ready && mergedNow.set(at, t)), () => tables.get(at) === ready && tables.delete(at));
    return ready;
  }

  const openedNames = new Set(); // the account's tables this page asked for
  // A table of the account, or (`sp`) of another space.
  // A SPACE's RETENTION (`roles`, from its `space`/`history` setting): days, at most the plan's.
  const setRetention = (spaceId, days) => (days == null ? retention.delete(spaceId) : retention.set(spaceId, Math.max(0, Math.min(HISTORY.days, days))));
  async function table(name, sp = null, opts = {}) {
    if (space.shared(sp)) return merged(name, sp, opts);
    if (CHANNELS.has(name)) return channel(name);
    openedNames.add(name);
    const acc = await space.account.strict();
    if (!acc) return guestTable(name, opts);
    return merged(name, acc, opts);
  }
  // An EMPTY table: a GUEST's own (a public page opened by someone not logged in: nothing is theirs), or nobody's
  // (`empty`) — it reads empty, and a write says why it cannot be. Every reader of the account's tables (pins, labels,
  // saves, follows…) and of a person's public ones works for a guest as is.
  function guestTable(name, { lazy = false } = {}) {
    // (A write says whether it is the person's, as every table's does: one of the page's own asks nobody to log in.)
    const refuse = n => async (...a) => {
      throw space.loginNeeded(a[n]);
    };
    return {
      app: name,
      lazy,
      guest: true,
      page: async () => ({ rows: [], next: null }),
      feedsNow: () => [],
      ownWhole: async () => {},
      whole: async () => {},
      settled: Promise.resolve(),
      rows: () => [],
      each: () => [],
      history: async () => [],
      onChange: () => {},
      put: refuse(2),
      putRows: refuse(1),
      flushOwn: async () => {},
      remove: refuse(1),
      sealed: false,
      // As a public tail too (`publicTail`'s): nothing there, nothing to wait for.
      absent: true,
      answer: async () => {},
      reread: async () => {},
      info: { rows: 0, pending: 0, flushed: false, legacy: 0, unreadable: 0, feeds: 0, unopened: 0 },
    };
  }

  // Every table of the account, as `{ name, rows, pending, flushed, sealed, legacy, unreadable, feeds }` (for the
  // Account page's Storage section): the directory's channels and every writer's catalog. Only the
  // tables this site uses, or this page already opened, are opened: another app's table is listed by its name
  // (`{ name, closed: true }`), never asked for — no prompt from a list.
  async function describe() {
    const sp = await space.account.strict();
    const d = await directory();
    const cats = await Promise.all([sp.self, ...(await writers(sp.self))].map(catalogOf));
    const names = new Set(d.rows().map(r => r.key).filter(n => n !== CATALOG && !n.startsWith("node:")));
    for (const c of cats) for (const r of listedIn(c)) names.add(r.key);
    const out = [];
    for (const name of names) {
      if (CHANNELS.has(name)) {
        const c = await channel(name);
        out.push({ name, sealed: !!c.sealed, ...(c.info ?? { rows: c.rows().length, pending: 0, flushed: false, legacy: 0, unreadable: 0 }), feeds: 1 });
        continue;
      }
      if (!ctx.uses.includes(name) && !openedNames.has(name)) {
        out.push({ name, closed: true });
        continue;
      }
      const t = await ctx.optional("storage: table", table(name), () => null);
      if (t) out.push({ name, sealed: !!t.sealed, ...t.info, address: await addressOf(name) });
    }
    return out;
  }

  // A table's NETWORK ADDRESS (its contract id, hex): this node's own feed of it — what others ask for to read it.
  const hexOf = id => (id ? hex(id) : null);
  const addressOf = async name => hexOf((await ownTables()).find(t => t.app === name)?.id);
  // EACH SPACE's tables this node writes — its catalog there, and every table it lists — read as `describe` reads the
  // account's (the Storage page; opened, so "Keep all now" keeps them too).
  async function describeSpaces() {
    const out = [];
    for (const sp of (await space.mine.strict()).filter(s => s.kind === "server")) {
      const scope = scopeOf(sp);
      const cat = await ctx.optional("storage: scope.catalogOf", scope.catalogOf(scope.self), () => null);
      if (!cat) continue;
      await cat.answer?.();
      const tables = [{ name: sp.tables.catalog, sealed: !!cat.sealed, rows: own(cat).length, flushed: true, pending: 0, catalog: true, absent: !!cat.absent, address: hexOf(cat.id) }];
      for (const r of own(cat).filter(x => x.value && placeOf(cat, x.key) !== "none")) {
        const t = await ctx.optional("storage: table", table(r.key, sp), () => null);
        if (t) tables.push({ name: r.key, sealed: !!t.sealed, ...t.info, address: await addressOf(r.key) });
      }
      out.push({ space: { id: sp.id, name: sp.name }, tables });
    }
    return out;
  }

  // A LOG: one shared tail under `owner`'s key (an epoch's, for the account's MLS commits). Read if it is there; made
  // by its first write if not.
  function log(name, owner, { known = null, sealWith = null, space = null, follow = true } = {}) {
    return tail(owner, name, { known, sealWith, space, follow });
  }

  // A PUBLIC tail under `owner`'s key (a person's card, under their account's data key): anyone reads it. This
  // account's own is listed in its directory before it is made (so it is never asked for while it does not exist).
  // A person's PUBLIC TABLES are listed on their CARD — a catalog (plain rows), read and written as every catalog is.
  // Another person's: one their card does not list is not asked for. This account's: listed on the card once made.
  const CARD = "card";
  const PUBLIC = ["mail", "posts", "modlist", "statements"];
  const cardOf = async owner => {
    const c = await tail(owner, CARD, { public: true });
    await c.answer();
    c.plainCatalog = true;
    return c;
  };
  // `unlisted`: a public table found only by its NAME (a write credential, `circles`): never noted on the card — no
  // one who is not told its name can find it — and read by name, whatever the card lists.
  // `lazy`: only its state read, its tree by pages (`t.page`) until it is wanted whole (`t.whole`).
  async function publicTail(name, owner, { unlisted = false, lazy = false, listed = false } = {}) {
    const sp = await space.account.strict();
    if (unlisted) return tail(owner, name, { public: true, ...(sp && owner === sp.shared ? { beforeCreate: () => listInDirectory(name) } : {}) });
    if (sp && owner === sp.shared) {
      if (name === CARD) {
        const c = await tail(owner, name, { public: true, known: inDirectory(await directory(), name) === false ? false : null, beforeCreate: () => listInDirectory(name) });
        await c.answer();
        c.plainCatalog = true;
        return c;
      }
      const made = inDirectory(await directory(), name);
      // (Its directory — this account's own reading — notes it before the make; the CARD, which others read by, after.)
      return tail(owner, name, { public: true, lazy, known: made === false ? false : null, beforeCreate: () => listInDirectory(name), afterCreate: async () => notePlace(await cardOf(owner), name, "listed") });
    }
    if (name === CARD) return cardOf(owner);
    // (`listed`: something else names what is in it already, a public list's entry: it is there, and their card is not waited for.)
    const place = listed ? "listed" : placeOf(await cardOf(owner), name);
    return tail(owner, name, { public: true, lazy, ...(place === "unlisted" || place === "none" ? { known: false } : {}) });
  }

  // THIS ACCOUNT's PUBLIC TABLES ITS CARD DOES NOT LIST, listed (`upkeep`, once a page): made — its directory names it and
  // the node has it — and its listing lost (a page closed before it; 12-25, k118: the account's node wrote the card over it
  // from an older copy), it was there and nobody else read it until its owner wrote it again. One not there: never listed.
  async function listPublicTables() {
    const sp = await space.account.strict();
    if (!sp?.shared) return;
    const [d, card] = await Promise.all([directory(), cardOf(sp.shared)]);
    for (const name of PUBLIC) {
      if (!["blinded", "listed"].includes(placeOf(d, name)) || placeOf(card, name) !== "unlisted") continue;
      const t = await publicTail(name, sp.shared, { lazy: true });
      if ((await t.decided()).s !== "present") continue;
      await notePlace(card, name, "listed");
      ctx.log("table listed", { what: `${name}: there and not on this account's card: listed` });
    }
  }

  // THE ACCOUNT's CHANNEL AT ANOTHER ADDRESS (K8.7: the one the key log's head names after a rotation — read by a
  // device still on the old key; its table key is the names seed's, which every device of the account holds). Its rows.
  async function channelAt(owner) {
    const t = await tail(owner, CHANNEL, {});
    await t.answer();
    await t.settled;
    // (Not answered yet is not EMPTY: a caller would take "no rows" for a device removed — 11-01 audit.)
    const st = await t.decided?.();
    if (st && st.s !== "present" && st.s !== "absent") throw new Fault("not-yet", "the account's channel at its new address, not read whole yet", { d: { s: st.s } });
    return t.rows().filter(r => r.value != null).map(r => [r.key, r.value]);
  }

  // The nodes the directory lists as having feeds (hex keys): where `membership` starts gathering.
  async function nodes() {
    return (await directory()).rows().filter(r => r.key.startsWith("node:")).map(r => r.key.slice(5));
  }

  // The OWN ROWS of table `name` in each of `owners`' feeds (where its catalog lists one): `[{ owner, rows }]`. A
  // union, not a merge — for what must not be overwritten by one writer (a removal stays found in its remover's feed).
  async function feedsOf(name, owners) {
    const out = [];
    await Promise.all(
      owners.map(async owner => {
        const cat = await ctx.optional("storage: catalogOf", catalogOf(owner), () => null);
        if (!cat || !own(cat).some(r => r.key === name)) return;
        const t = await ctx.optional("storage: tail", tail(owner, name, { catalogKey: ANY_GRANT.has(name), catalog: cat }), () => null);
        if (t) out.push({ owner, rows: own(t) });
      }),
    );
    return out;
  }

  // ADOPT a node's current rows (before it is removed): every row whose current version is `node`'s is written again
  // in this node's own feed, replacing it — so when its feed stops counting, nothing it wrote is lost.
  async function adopt(node) {
    const sp = await space.account.strict();
    const d = await directory();
    const cats = await Promise.all([sp.self, node].map(o => ctx.optional("storage: catalogOf", catalogOf(o), () => null)));
    const names = new Set(cats.filter(Boolean).flatMap(c => listedIn(c).map(r => r.key)));
    for (const n of d.rows().map(r => r.key)) if (n !== CATALOG && !n.startsWith("node:")) names.add(n);
    let moved = 0;
    for (const name of names) {
      if (CHANNELS.has(name)) continue;
      const t = await ctx.optional("storage: table", table(name), () => null);
      if (!t) continue;
      await t.settled;
      for (const r of t.rows().filter(r => r.id?.startsWith(node))) {
        await t.put(r.key, r.value);
        moved += 1;
      }
    }
    ctx.log("adopted", { what: `${moved} row(s) of ${node.slice(0, 12)}… now in this node's feeds` });
    return moved;
  }

  // SETTLED SOON: a table is ready once every other writer's feed has answered — or after WAIT.hint (`node`), whichever is
  // first. A feed not there (never written) costs the node a whole network search (seconds to over a minute); nobody
  // waits on that. One that arrives later is merged in as it comes (the table's `onChange`): nothing is dropped.
  const soon = async (all, name) => {
    const LATE = Symbol("late");
    const x = await within(all, WAIT.hint, LATE);
    if (x !== LATE) return x;
    ctx.log("storage", { what: `${name}: shown without the feeds still being asked (merged as they come)` });
  };

  // A PUBLIC TABLE READ FROM OUTSIDE (not a member: no catalog, no keys): the merge of these writers' public tails of
  // `name` (each at the address its writer and name give). Read-only; `add(writers)` takes more writers in.
  function readOnly(name, owners = []) {
    let rows = [];
    const all = [];
    const seen = new Set();
    const changed = [];
    const remerge = () => {
      rows = decoded(Array.from(feed.merge_feeds(all.filter(t => !t.absent).map(t => [bytes(t.owner), t.raw()]))));
      for (const f of changed) f();
      dataChanged(); // (a view reads it again only once it is here)
    };
    // More writers taken in: ready as `settled` is (5 s at most; later ones merged as they come). `caps`: a DEPARTED
    // writer's (node → seq: `writersOf`), its rows counted up to there — as a member's merged table counts them.
    // (A writer's feed STILL OPENING — taken in, not here yet: the reader is not decided meanwhile — as a merged
    // table's `writersOpening`; 10-24, live: Discover read every public space from outside before its writers' feeds
    // arrived, took "members only" as decided, and showed none.)
    // (A LISTED writer's feed still opening — it is there, so it answers: the reader is not decided meanwhile.)
    const opening = new Set(); // writers whose feed is still opening
    const add = (list, caps = null) =>
      soon(
        Promise.all(
          list
            .filter(o => !seen.has(o) && seen.add(o))
            .map(o => {
              opening.add(o);
              return ctx.background("storage: tail", tail(o, name, { public: true, follow: false }).then(t => {
                  const cap = caps?.get?.(o);
                  all.push(typeof cap === "number" ? { owner: t.owner, get absent() { return t.absent; }, get state() { return t.state; }, raw: () => (t.raw() ?? []).filter(([, v]) => withinCap(v, cap)) } : t);
                  t.onChange(remerge);
                  remerge();
                  // (FAILED: not kept as taken in — R4: given again, asked again.)
                }).catch(e => (seen.delete(o), Promise.reject(e))).finally(() => opening.delete(o)));
            }),
        ),
        name,
      );
    const settled = add(owners);
    // (Its read state: the least decided of the feeds it is built on — `ctx.least`, the one combination — and unknown
    // while a writer's feed is still opening.)
    return {
      rows: () => rows,
      each: () => all.filter(t => !t.absent).flatMap(t => own(t)), // (each writer's own rows — as a merged table's)
      onChange: f => changed.push(f),
      settled,
      add,
      get state() {
        if (opening.size) return { s: "unknown", why: "writers' feeds still being read" };
        return ctx.least(all.length ? all.map(f => f.state ?? { s: "unknown" }) : [{ s: "absent" }]);
      },
    };
  }

  // THIS NODE's tables opened on this page (the account's, and its own feeds in spaces): what keeping keeps.
  async function ownTables() {
    const sp = await space.account.strict();
    const mine = new Set([sp?.self, sp?.shared, ...ownKeys].filter(Boolean));
    return [...live.values()].filter(t => mine.has(t.owner) && !t.absent);
  }

  // …and those OTHERS WROTE, open here: a space's other members', this account's other devices' (`keep`: their heads are
  // kept too — a member's own node may be gone).
  async function othersTables() {
    const mine = new Set(await ownTables());
    return [...live.values()].filter(t => !mine.has(t) && (t.spaceId || t.sealed) && t.state?.s === "present");
  }
  // …of them, this ACCOUNT's OTHER DEVICES' (`copies`: this person's own too, whichever device wrote it — a version made
  // there that is lost, and comes back after a newer one was written here, would win over it).
  async function siblingTables() {
    const sp = await space.account.strict();
    const devices = new Set(await ctx.optional("storage: this account's devices", async () => (await ctx.require("directory")).devices.strict(sp.id), () => []));
    return (await othersTables()).filter(t => devices.has(t.owner));
  }
  // …and what the CATALOGS of a space's other writers, open here, NAME: contract ids (hex), nothing opened or asked for
  // (12-26, four full nodes: a gone member's `about`, which no page opens on a visit, was on none of them after 45 min).
  async function namedByOthers(sp) {
    const { catalog } = sp.tables;
    const out = [];
    for (const cat of await othersTables()) {
      if (cat.app !== catalog || hexOf(cat.spaceId) !== hexOf(sp.idBytes)) continue;
      for (const r of own(cat)) {
        if (!r.value || r.key === catalog || !["blinded", "listed"].includes(placeOf(cat, r.key))) continue;
        const label = byNameTable(r.key, scopeOf(sp).opts(r.key)) ? r.key : await blinded(r.key, sp);
        // (`tail_open`: its address, reckoned in the core; no frame is sent.)
        if (label) out.push(core.tail_open(tailCode, bytes(cat.owner), label));
      }
    }
    return out;
  }

  // …and EVERY table this node writes, opened: rows under an older key sealed over, a tree under another built again,
  // all under the group's CURRENT epoch (a node joining with the words from that epoch reads them). Waited for.
  async function resealOwn() {
    const sp = await space.account.strict();
    const cat = await catalogOf(sp.self);
    await cat.answer?.();
    const names = cat.rows().filter(r => r.value && r.key !== CATALOG && !r.key.startsWith("node:")).map(r => r.key);
    const done = [];
    for (const n of names) {
      const t = await ctx.optional("storage: reseal", table(n), () => null);
      if (!t) continue;
      await t.answer?.();
      done.push(n);
    }
    // Every own tail's queue (its sealing over, its flush) drained.
    for (const t of await ownTables()) await ctx.optional("storage: reseal", t.flushNow(), () => null);
    return done;
  }

  // UPKEEP'S MARKS — what background work this account has done, so a page after does not do it again (the version
  // of the MIGRATIONS done, what each board's public copies were synced as): kept on the account's directory, its
  // `CATALOG` row (`upkeep`: { key: value }). A page has no other store (it runs sandboxed: no localStorage).
  const directoryMark = async () => {
    const d = await directory();
    try {
      return { d, v: JSON.parse(d.rows().find(r => r.key === CATALOG)?.value ?? "{}") ?? {} };
    } catch {
      throw new Error("the directory's own row does not read: nothing is written over it");
    }
  };
  const upkeepMark = async key => (await directoryMark()).v.upkeep?.[key] ?? null;
  const setUpkeepMark = async (key, value) => {
    const { d, v } = await directoryMark();
    if (v.upkeep?.[key] !== value) await d.put(CATALOG, JSON.stringify({ ...v, upkeep: { ...(v.upkeep ?? {}), [key]: value } }));
  };
  return { decided, isPublicTable, has, writersOf, currentWriters, setRoster, empty: guestTable, problemsIn: id => [...(problems.get(spaceKey(id))?.keys() ?? [])], keyGapsIn: id => [...(problems.get(spaceKey(id))?.keys() ?? [])].filter(w => problemKinds.get(`${spaceKey(id)}|${w}`) === "key").length, own: ownTables, others: othersTables, siblings: siblingTables, namedByOthers, table, setRetention, log, publicTail, listPublicTables, readOnly, describe, describeSpaces: ctx.total("storage.describeSpaces", () => [], describeSpaces), nodes, feedsOf, adopt, sealNewest, refuse: why => (refusing = why), resealOwn, keepAlternates, channelAt, upkeepMark, setUpkeepMark, opens: () => opensLog.map(({ t0, ...x }) => ({ at: Math.round(t0), ...x })) };
}
