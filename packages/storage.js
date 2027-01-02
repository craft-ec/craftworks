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
  // What the parts share: each puts what it makes on `our`, and takes from it what the ones before it made.
  const our = {};
  const [keysPart, tailPart, writersPart, mergedPart] = await Promise.all(["storage-keys", "storage-tail", "storage-writers", "storage-merged"].map(n => ctx.require(n)));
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
  // A tail with rows is filed into its tree (`flush`) after this long to twice as long with no write. THE PAGE's OWN NOTES wait
  // longer (12-30, live: 1 to 6 rows filed at a time cost 9 to 23 blocks each, three quarters of what an open page saved): each row
  // is in the tail, followed and copied, from its write on, and 32 are filed at once (`flush_due`). Not `river`: a room's key
  // may be in its row alone.
  const filedAfter = name => (/^(reads|usage|unsent|moves-\d{8})$/.test(name) ? 7 : 1) * 60000 * (1 + Math.random());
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
  Object.assign(our, {
    HISTORY, daysFor, rootFirst, rowFacts, fault, Fault, auth, space, access, core, glue, ask, WAIT, within, contract,
    onContract, wrote, dataChanged, tailCode, Core, blocks, feed, nodeDoor, bytes, hex, filedAfter, enc, dec, CATALOG,
    CHANNEL, CHANNELS, UNGROUPED, ANY_GRANT, progress, settle, pageOf, table,
  });
  keysPart(our);
  const { keepAlternates, problems, problemKinds, spaceKey, epochKeys, sealNewest } = our;
  const live = new Map(); // id hex -> tail, for what the node pushes
  // A TAIL's SPACE, by its id — a fact of the id (its owner and label), kept for good: `epochKeys` asks a read's epoch
  // keys in the right scope even while its table is left behind by a reopen (`live` then holds none, or another object).
  const spaceOfTail = new Map(); // id hex -> space id bytes (or null: the account's)
  const ownKeys = new Set(); // this node's writer keys in the spaces opened (its own feeds)
  listen(said => {
    const t = (said.kind === "tail" || said.kind === "tail-need" || said.kind === "tail-keys") && live.get(said.id);
    if (t?.owner) nodeDoor.stir(t.owner); // (its writer is at work: what else of theirs may have moved is looked at)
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
  Object.assign(our, { live, spaceOfTail, ownKeys, opening, opensLog, byNameTable, blinded, whenListedIn, whenListed });
  tailPart(our);
  const { tail, withinCap } = our;
  writersPart(our);
  const {
    decoded, own, isPublicTable, listedIn, has, decided, placeOf, notePlace, directory, inDirectory, listInDirectory,
    catalogOf, writers, channel, setRoster, currentWriters, writersOf, scopeOf,
  } = our;
  mergedPart(our);
  const { merged, openedNames } = our;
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
  // `all` (keeping, 12-29: a document no page had opened since was neither kept nor copied): EVERY one opened that this
  // site has the key of; `closed` is then one it has not, `failed` one that did not open.
  // What only the DIRECTORY names is a public table, one of the account's own key (`listInDirectory`), and is read as one.
  async function describe({ all = false } = {}) {
    const sp = await space.account.strict();
    const d = await directory();
    const cats = await Promise.all([sp.self, ...(await writers(sp.self))].map(catalogOf));
    const names = new Set(cats.flatMap(c => listedIn(c).map(r => r.key)));
    const open = d.rows().filter(r => r.value).map(r => r.key).filter(n => n !== CATALOG && !n.startsWith("node:") && (!names.has(n) || n === CARD || PUBLIC.includes(n)));
    const out = [];
    for (const [name, pub] of [...open.map(n => [n, true]), ...[...names].map(n => [n, false])]) {
      if (CHANNELS.has(name)) {
        const c = await channel(name);
        out.push({ name, sealed: !!c.sealed, ...(c.info ?? { rows: c.rows().length, pending: 0, flushed: false, legacy: 0, unreadable: 0 }), feeds: 1 });
        continue;
      }
      if (!ctx.uses.includes(name) && !openedNames.has(name) && !(all && (pub || (await access.may(name))))) {
        out.push({ name, closed: true });
        continue;
      }
      const t = await ctx.optional("storage: table", pub ? publicTail(name, sp.shared, { unlisted: name !== CARD && !PUBLIC.includes(name) }) : table(name), () => null);
      if (all && t) await t.settled;
      if (t && pub) openedNames.add(name);
      if (t) out.push({ name, sealed: !!t.sealed, ...t.info, address: await addressOf(name) });
      else if (all) out.push({ name, closed: true, failed: true });
    }
    return out;
  }

  // A table's NETWORK ADDRESS (its contract id, hex): this node's own feed of it — what others ask for to read it.
  const hexOf = id => (id ? hex(id) : null);
  const addressOf = async name => hexOf((await ownTables()).find(t => t.app === name)?.id);
  // EACH SPACE's tables this node writes — its catalog there, and every table it lists — read as `describe` reads the
  // account's (the Storage page; opened, so "Keep all now" keeps them too). `all`: every kind of space, a direct
  // conversation, a group, an audience; `failed`: one, or a table of it, that did not open.
  async function describeSpaces({ all = false } = {}) {
    const out = [];
    for (const sp of (await space.mine.strict()).filter(s => all || s.kind === "server")) {
      const scope = scopeOf(sp);
      const cat = await ctx.optional("storage: scope.catalogOf", scope.catalogOf(scope.self), () => null);
      if (!cat && all) out.push({ space: { id: sp.id, name: sp.name, kind: sp.kind }, tables: [], failed: true });
      if (!cat) continue;
      await cat.answer?.();
      const tables = [{ name: sp.tables.catalog, sealed: !!cat.sealed, rows: own(cat).length, flushed: true, pending: 0, catalog: true, absent: !!cat.absent, address: hexOf(cat.id) }];
      for (const r of own(cat).filter(x => x.value && placeOf(cat, x.key) !== "none")) {
        const t = await ctx.optional("storage: table", table(r.key, sp), () => null);
        if (all && t) await t.settled;
        if (t) tables.push({ name: r.key, sealed: !!t.sealed, ...t.info, address: await addressOf(r.key) });
        else if (all) tables.push({ name: r.key, closed: true, failed: true });
      }
      out.push({ space: { id: sp.id, name: sp.name, kind: sp.kind }, tables });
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
  const PUBLIC = ["mail", "posts", "modlist", "statements", "moderators", "decisions"];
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
      return tail(owner, name, { public: true, lazy, known: made === false ? false : null, beforeCreate: () => listInDirectory(name), afterCreate: async () => notePlace(await cardOf(owner), name, "listed"), listed: async () => placeOf(await cardOf(owner), name) === "listed" });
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
                  if (followed) t.follow?.();
                  // (FAILED: not kept as taken in — R4: given again, asked again.)
                }).catch(e => (seen.delete(o), Promise.reject(e))).finally(() => opening.delete(o)));
            }),
        ),
        name,
      );
    // FOLLOWED from now on, each writer's feed and those added later: read once more, then as they change (`roles` `openLater`).
    let followed = false;
    const follow = () => ((followed = true), all.forEach(x => x.follow?.()));
    const settled = add(owners);
    // (Its read state: the least decided of the feeds it is built on — `ctx.least`, the one combination — and unknown
    // while a writer's feed is still opening.)
    return {
      rows: () => rows,
      each: () => all.filter(t => !t.absent).flatMap(t => own(t)), // (each writer's own rows — as a merged table's)
      onChange: f => changed.push(f),
      settled,
      add,
      follow,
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

  // …the same once each ANSWERED: one slower than WAIT.hint is shown as not there meanwhile, and keeping passed it over
  // unsaid (12-29: a document of 1,232 pieces). `missing`: those that did not answer, and those their catalog lists that are
  // found nowhere (one it does not list is `assumed` absent).
  async function ownAnswered() {
    const sp = await space.account.strict();
    const mine = new Set([sp?.self, sp?.shared, ...ownKeys].filter(Boolean));
    const all = [...live.values()].filter(t => mine.has(t.owner));
    await Promise.all(all.map(t => ctx.optional("storage: own answered", t.answer(), () => null)));
    return { tables: all.filter(t => !t.absent), missing: all.filter(t => t.absent && !t.assumed && (t.state?.s === "absent" ? t.blinded : true)).map(t => t.app) };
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
  Object.assign(our, { hexOf, soon, upkeepMark, setUpkeepMark });
  return { madePublic: our.madePublic, onPublic: our.onPublic, decided, isPublicTable, has, writersOf, currentWriters, setRoster, empty: guestTable, problemsIn: id => [...(problems.get(spaceKey(id))?.keys() ?? [])], lostIn: (id, table) => our.lostIn(id, table), lockedIn: id => [...(problems.get(spaceKey(id))?.keys() ?? [])].filter(w => ["key", "history"].includes(problemKinds.get(`${spaceKey(id)}|${w}`))).length, keyGapsIn: id => [...(problems.get(spaceKey(id))?.keys() ?? [])].filter(w => problemKinds.get(`${spaceKey(id)}|${w}`) === "key").length, own: ownTables, ownAnswered, others: othersTables, siblings: siblingTables, namedByOthers, table, setRetention, log, publicTail, listPublicTables, readOnly, describe, describeSpaces: ctx.total("storage.describeSpaces", () => [], describeSpaces), nodes, feedsOf, adopt, sealNewest, refuse: why => (our.refusing = why), resealOwn, keepAlternates, channelAt, upkeepMark, setUpkeepMark, opens: () => opensLog.map(({ t0, ...x }) => ({ at: Math.round(t0), ...x })) };
}
