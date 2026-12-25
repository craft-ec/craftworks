// CATALOG, a service: THE PUBLIC CATALOGS — for each thing an item's schema says it is browsed by (`kinds`' `CATALOGS`: its
// artist, album, writer, genre, year …) a public list of pointers to the items under it, so an artist's page reads that
// artist's list and not everybody's items. What goes under what is `media-catalog`'s (the same rules the pages sort
// by); the lists are `index`'s long lists: bags anyone may add to and nobody takes out of.
//
// FORMAT, version 1 (an entry cannot be taken back, nor a list moved: what changes any of this is a new version, beside it):
//   catalog/1/<catalog>/<key>             → { ref, kind, at }: where the item is, what kind, when it was made. Nothing
//                                           else: no title, no name. <key>: the names as `media-catalog.keyOf` makes them (case,
//                                           accents, spacing gone).
//   catalog/1/names/<catalog>             → the names there are, { n: [names] }, as their writers spell them.
// A LIST IN PARTS (the names, by domain and first letter: `partOf`; a crowded catalog's, by kind: `split`) is one list all
// the same: at its address are its PARTS, { p: part }, and each is at <address>\n<part> (no name has a line end). A reader asks which there are and
// never assumes it: a kind, a domain or a letter added later is found by a page from before, and nothing is anywhere
// that list does not say. (A part is listed before anything is put in it.)
// The same item has the same `ref` in every list it is in: two lists are matched by it without opening anything.
// EVERY ENTRY IS A CLAIM: a page opens the item and shows it only where the item's own details say so — one removed, made
// private, renamed or listed falsely is not shown.
// WHO WRITES: each item's author's page, for their public items alone (never one that is private, a space's members' or
// unlisted): after a publish or an edit (`due`), and as a page opens — what was made before there were catalogs, too.
// What was written is kept in the account's table `catalogued`, so nothing is written twice.
//
//   const catalog = await ctx.require("catalog");
//   await catalog.names("artist", "audio", { part })      // { names: [[name]], parts, part }: one part's (none: the first)
//   await catalog.read("artist", ["Nina Simone"], { kinds, n, from })   // { items, missing, next }: the newest n entries' items, checked; `missing`: entries whose
//                                                         // item is not there (`arriving`: yet — `check` asks again); `next`: the next `from`
//   catalog.due()                                         // this person's items changed: written soon
const V = 1;
const TABLE = "catalogued";
export async function start(ctx) {
  const [kinds, M, index, space, storage] = await Promise.all(["kinds", "media-catalog", "index", "space", "storage"].map(n => ctx.require(n)));
  const long = index.bag.long;
  const ALL = kinds.all().filter(k => kinds.catalogsOf(k).length);
  const SPECS = kinds.catalogs();

  // ---- THE ADDRESSES (version 1)
  const listOf = (by, key) => `catalog/${V}/${by}/${key}`;
  const namesOf = by => `catalog/${V}/names/${by}`;
  const inPart = (list, part) => `${list}\n${part}`;
  const PART = /^[a-z0-9-]{1,32}(\/[a-z0-9]{1,8})?$/;
  // Which parts a list has.
  async function partsOf(list) {
    const out = new Set();
    for (let k = null; ; ) {
      const got = await long.read(list, k, { strict: true });
      for (const x of got.items) if (PART.test(x?.p ?? "")) out.add(x.p);
      if ((k = got.before) === null) return out;
    }
  }
  // A name's PART: its first letter a to z; "0" for a number or a sign; another script's by its block of 256 characters
  // ("u4": Cyrillic, "u30": kana) — a letter each would be thousands in some. An album's, by its own name (its last).
  function partOf(names) {
    const c = M.norm(names.at(-1)).codePointAt(0) ?? 48;
    return c >= 97 && c <= 122 ? String.fromCodePoint(c) : c < 256 ? "0" : `u${(c >> 8).toString(16)}`;
  }

  // ---- WRITTEN
  // (A place, short: what the table keeps of it.)
  const marks = new Map();
  const markOf = async list => {
    if (!marks.has(list)) marks.set(list, btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(list))).slice(0, 9))));
    return marks.get(list);
  };
  const open = it => (it.board ? !!it.pub : !it.private) && !it.meta?.unlisted && !it.meta?.gate && !it.meta?.movedTo;
  // The names listed already, a part at a time.
  async function namesIn(by, part) {
    const out = new Set();
    for (let k = null; ; ) {
      const got = await long.read(inPart(namesOf(by), part), k, { strict: true });
      for (const x of got.items) if (Array.isArray(x?.n)) out.add(x.n.join("\n"));
      if ((k = got.before) === null) return out;
    }
  }
  async function write() {
    const self = await space.me();
    if (!self) return 0;
    const table = await storage.table(TABLE);
    const st = await table.decided();
    if (st?.s !== "present" && st?.s !== "absent") return 0;
    const had = new Map(table.rows().filter(r => r.value).map(r => [r.key, new Set(JSON.parse(r.value))]));
    // (This person's items, from their own list; not whole yet: at the job's next turn.)
    const all = await (await ctx.require("items")).yoursWhole(ALL);
    if (!all) return 0;
    const its = all.filter(open);
    const lib = M.of(its);
    // Each list (or its part), with this person's items that are not in it yet.
    const lists = new Map();
    for (const by of Object.keys(SPECS))
      for (const g of lib.groups(by))
        for (const it of g.items) {
          const whole = listOf(by, g.key);
          const list = SPECS[by].split ? inPart(whole, it.kind) : whole;
          const mark = await markOf(list);
          if (had.get(it.ref)?.has(mark)) continue;
          const l = lists.get(list) ?? lists.set(list, { by, mark, whole, part: SPECS[by].split ? it.kind : null, items: [], names: new Map() }).get(list);
          l.items.push(it);
          l.names.set(kinds.domain(it.kind), g.names);
        }
    if (!lists.size) return 0;
    const t0 = Date.now();
    const listed = new Map(); // a part of the names → the names in it
    const parts = new Map(); // a list in parts → its parts
    // (A part listed, once: before what goes in it. `fresh`: the list itself is new.)
    const partOpen = async (list, part, fresh = false) => {
      const there = await ctx.cache(parts, list, () => (fresh ? Promise.resolve(new Set()) : partsOf(list)));
      if (there.has(part)) return true;
      there.add(part);
      await long.add(list, [{ p: part }], { fresh: fresh && there.size === 1 });
      return false;
    };
    // SOME LISTS AT A TIME: what is under each, then its name where it is new, then kept as written — left half way (the
    // page closed), what was not kept is written again, and a bag holds the same entry once.
    const todo = [...lists];
    while (todo.length) {
      const now = todo.splice(0, 48);
      const newNames = new Map(); // a part of the names → those to add
      const one = async () => {
        for (let next; (next = now.shift()); ) {
          const [list, l] = next;
          // (A list nobody named is new: written without being looked for.)
          let known = false;
          const there = await ctx.cache(parts, namesOf(l.by), () => partsOf(namesOf(l.by)));
          for (const [domain, names] of l.names) {
            const part = `${domain}/${partOf(names)}`;
            const at = `${l.by} ${part}`;
            const has = await ctx.cache(listed, at, () => (there.has(part) ? namesIn(l.by, part) : Promise.resolve(new Set())));
            const key = M.keyOf(names);
            known ||= [...has].some(n => M.keyOf(n.split("\n")) === key);
            if (!has.has(names.join("\n"))) (newNames.get(at) ?? newNames.set(at, { by: l.by, part, has, names: new Map(), first: !there.has(part) }).get(at)).names.set(names.join("\n"), names);
          }
          let begun = known;
          if (l.part) begun = await partOpen(l.whole, l.part, !known);
          await long.add(list, l.items.map(it => ({ ref: it.ref, kind: it.kind, at: it.at })), { fresh: !begun });
        }
      };
      const these = now.slice();
      await Promise.all([one(), one(), one(), one()]);
      for (const p of newNames.values()) {
        await partOpen(namesOf(p.by), p.part);
        await long.add(inPart(namesOf(p.by), p.part), [...p.names.values()].map(n => ({ n })), { fresh: p.first });
        for (const n of p.names.keys()) p.has.add(n);
      }
      const refs = new Set();
      for (const [, l] of these) for (const it of l.items) refs.add(it.ref), (had.get(it.ref) ?? had.set(it.ref, new Set()).get(it.ref)).add(l.mark);
      await table.putRows([...refs].map(ref => [ref, JSON.stringify([...had.get(ref)])]), false);
    }
    ctx.log("catalog", { what: `${lists.size} list(s) added to, for ${its.length} public item(s)`, ms: Date.now() - t0 });
    return lists.size;
  }
  // One at a time; asked for while one runs, once more after it.
  let running = null;
  let again = false;
  const run = () => {
    if (running) return (again = true), running;
    running = write().finally(() => ((running = null), again && ((again = false), due())));
    return running;
  };
  let soon = null;
  // (Several made at once — an album uploaded — are written together.)
  function due() {
    soon ??= setTimeout(() => ((soon = null), ctx.background("catalog: written", run())), 3000);
  }
  (await ctx.require("lifecycle")).job("catalog", { every: 900e3, delay: 30e3, needs: async () => !!(await space.account()) || "nobody is logged in", run });

  // ---- READ
  async function names(by, domain, { part = null } = {}) {
    if (!SPECS[by]) throw new Error(`no such catalog: ${by}`);
    const parts = [...(await partsOf(namesOf(by)))].filter(p => p.startsWith(`${domain}/`)).map(p => p.slice(domain.length + 1)).sort((a, b) => (a === "0" ? -1 : b === "0" ? 1 : a.length - b.length || (a < b ? -1 : 1)));
    part ??= parts[0] ?? null;
    if (part === null) return { names: [], parts, part };
    // One name however it is spelled, as the first of them.
    const by_ = new Map();
    for (const n of await namesIn(by, `${domain}/${part}`)) {
      const names = n.split("\n");
      if (names.length === SPECS[by].parts.length && names.at(-1)) by_.has(M.keyOf(names)) || by_.set(M.keyOf(names), names);
    }
    return { names: [...by_].sort((a, b) => (M.norm(a[1].at(-1)) < M.norm(b[1].at(-1)) ? -1 : 1)).map(x => x[1]), parts, part };
  }
  // ONE LIST, newest first. (`from`: in each of its parts read, the bag this one's turn is at and how many of it were given.)
  async function read(by, names, { kinds: ks = ALL, n = 40, from = null } = {}) {
    if (!SPECS[by]) throw new Error(`no such catalog: ${by}`);
    const key = M.keyOf(names);
    const list = listOf(by, key);
    const lists = from ? [] : SPECS[by].split ? [...(await partsOf(list))].filter(p => ks.includes(p)).map(p => inPart(list, p)) : [list];
    const at = from ?? lists.map(list => ({ list, k: null, i: 0 }));
    const parts = await Promise.all(
      at.map(async c => {
        const got = await long.read(c.list, c.k, { strict: true });
        const seen = new Set();
        const its = got.items.filter(x => typeof x?.ref === "string" && ks.includes(x.kind) && Number.isFinite(x.at) && !seen.has(x.ref) && seen.add(x.ref)).sort((a, b) => b.at - a.at || (a.ref < b.ref ? -1 : 1));
        return { ...c, k: got.k, before: got.before, its: its.slice(c.i) };
      }),
    );
    // The newest n of what these bags hold.
    const pick = parts.flatMap((p, j) => p.its.map(x => ({ x, j }))).sort((a, b) => b.x.at - a.x.at).slice(0, n);
    const next = parts
      .map((p, j) => {
        const given = pick.filter(y => y.j === j).length;
        return given < p.its.length ? { list: p.list, k: p.k, i: p.i + given } : p.before === null ? null : { list: p.list, k: p.before, i: 0 };
      })
      .filter(Boolean);
    const refs = [...new Set(pick.map(y => y.x.ref))];
    const its = await check(by, names, refs, { kinds: ks });
    const there = new Set(its.map(it => it.ref));
    const missing = refs.filter(r => !there.has(r));
    return { items: its, missing, arriving: !!missing.length && its.state?.s === "unknown", next: next.length ? next : null };
  }
  // THE CHECK: these items opened, and those kept that say of themselves they are under that name. (An album by several is
  // one only among its songs: `media-catalog`.)
  async function check(by, names, refs, { kinds: ks = ALL } = {}) {
    if (!refs.length) return [];
    const its = await (await ctx.require("items")).feed.strict({ refs }, { kinds: ks, sort: "new", window: "all" });
    const key = M.keyOf(names);
    const album = by === "album" && M.norm(names[0]) === "various artists" ? M.norm(names.at(-1)) : null;
    return ctx.stated(its.filter(it => M.placesOf(it).some(p => p.by === by && (p.key === key || (album !== null && M.norm(p.names.at(-1)) === album)))), its.state);
  }
  return { due, run, names: ctx.total("catalog.names", () => ({ names: [], parts: [], part: null }), names), read: ctx.total("catalog.read", () => ({ items: [], missing: [], arriving: true, next: null }), read), check: ctx.total("catalog.check", () => [], check) };
}
