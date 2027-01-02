// CATALOG, a service: THE PUBLIC CATALOGS — for each thing an item's schema says it is browsed by (`kinds`' `CATALOGS`: its
// artist, album, writer, genre, year …) a public list of pointers to the items under it, so an artist's page reads that
// artist's list and not everybody's items. What goes under what is `media-catalog`'s (the same rules the pages sort
// by); the lists are `index`'s long lists: bags anyone may add to and nobody takes out of.
//
// FORMAT, version 1 (an entry cannot be taken back, nor a list moved: what changes any of this is a new version, beside it):
//   catalog/1/<catalog>/<key>             → { ref, kind, at }: where the item is, what kind, when it was made. Nothing
//                                           else: no title, no name. <key>: the names as `media-catalog.keyOf` makes them (case,
//                                           accents, spacing gone).
//   catalog/1/wanted/<a kind>             → what is ASKED FOR (`requests`): { ref, kind, at, q }, `q` what it asks
//                                           (`media-catalog.askOf`: the kind's schema says `says`) — a request's, and an
//                                           upload's that is what one of them asks for.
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
// What was written, and in which bag, is kept in the account's table `catalogued`: nothing is written twice, and once a day
// what is no longer there is written again (`write`). Any page also lists a few of others' public items that no list has.
//
//   const catalog = await ctx.require("catalog");
//   await catalog.names("artist", "audio", { part })      // { names: [[name]], parts, part }: one part's (none: the first; `at`: the one names like that are in)
//   await catalog.read("artist", ["Nina Simone"], { kinds, n, from })   // { items, hidden, missing, next }: the newest n entries' items, checked; `missing`: entries whose
//                                                         // item is not there (`arriving`: yet — `check` asks again); `next`: the next `from`
//   await catalog.known()                               // whom this reader knows (`ref`s begin with one): opened first
//   await catalog.wanted("movie")                       // { claims, more }: that list's entries, unopened, the newest first
//   catalog.due()                                         // this person's items changed: written soon
const V = 1;
const TABLE = "catalogued";
export async function start(ctx) {
  const [kinds, M, index, space, storage, bags] = await Promise.all(["kinds", "media-catalog", "index", "space", "storage", "bags"].map(n => ctx.require(n)));
  const long = index.bag.long;
  const ALL = kinds.all().filter(k => kinds.catalogsOf(k).length);
  const SPECS = kinds.catalogs();

  // ---- THE ADDRESSES (version 1)
  const listOf = (by, key) => `catalog/${V}/${by}/${key}`;
  const namesOf = by => `catalog/${V}/names/${by}`;
  const NAMES = new Set(Object.keys(SPECS).map(namesOf));
  const inPart = (list, part) => `${list}\n${part}`;
  const PART = /^[a-z0-9-]{1,32}(\/[a-z0-9]{1,8})?$/;
  // Which parts a list has.
  async function partsOf(list) {
    const out = new Set();
    // (A list of names begins with the first name: `bags`, LISTS BEGUN. A name's own list is read where its name says it is.)
    const state = NAMES.has(list) ? await bags.begun(list) : "begun";
    if (state === "none") return out;
    for (let k = null; ; ) {
      const got = await long.read(list, k, { strict: true });
      for (const x of got.items) if (PART.test(x?.p ?? "")) out.add(x.p);
      if ((k = got.before) !== null) continue;
      if (state === "unknown") ctx.background("catalog: whether its names were begun", bags.settle(list, out.size ? "begun" : "none"));
      return out;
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
  // CHECKED ONCE A DAY (`CHECKED` in the table: when): each list this person's items were written to is read where they are, and
  // one not there any more is written again, its name and its part with it. Nobody owns a bag: a node keeps what is read and
  // lets the rest go (freenet since 0.2.175: 8,192 that nobody follows), and an old page can push an entry out of a full
  // one. What was read is handed to this node, to read again with no page open (`keep`'s way).
  const DAY = 86400000;
  const CHECKED = "~checked";
  const kept_ = new Map();
  const lost = { decided: async () => ({ s: "absent" }), rows: () => [...kept_].map(([key, value]) => ({ key, value })), putRows: async xs => xs.forEach(([k, v]) => kept_.set(k, v)) };
  async function write() {
    const self = await space.me();
    if (!self) return 0;
    // (The table's blocks gone from the network: what was written is looked for in the lists themselves, once while this
    // page is open. 12-26, a full node: it threw, and nothing of that person's was listed or put back again.)
    const table = await storage.table(TABLE).catch(e => {
      if (!/too little of its group/.test(e?.message)) throw e;
      ctx.log("catalog", { what: "what was listed cannot be read any more: looked for again" });
      return lost;
    });
    const st = await table.decided();
    if (st?.s !== "present" && st?.s !== "absent") return 0;
    // (Its rows: an item's `ref` → { <a list, short>: the bag it is in }.)
    const rows = new Map(table.rows().filter(r => r.value).map(r => [r.key, JSON.parse(r.value)]));
    const checking = Date.now() - (rows.get(CHECKED) ?? 0) > DAY;
    rows.delete(CHECKED);
    const had = new Map([...rows].map(([ref, m]) => [ref, new Map(Object.entries(m))])); // ref → (a list's mark → its bag)
    // (This person's items, from their own list; not whole yet: at the job's next turn.)
    const all = await (await ctx.require("items")).yoursWhole(ALL);
    if (!all) return 0;
    const own = new Set(all.map(it => it.ref));
    // (Theirs that cannot be read stop none of one's own: made-up entries in a month's lists did, 12-25.)
    const its = [...all.filter(open), ...(await ctx.optional("catalog: others' items", others(self), () => []))];
    const lib = M.of(its);
    // Each list (or its part), with these items that are not in it yet.
    const lists = new Map();
    const there = new Map(); // a list → its bags with these items in them
    const asked = await ctx.optional("catalog: what is asked for", askedOf(all.filter(open), had), () => []);
    const place = async (by, it, names, key) => {
      const whole = listOf(by, key);
      const list = SPECS[by].split ? inPart(whole, it.kind) : whole;
      const mark = await markOf(list);
      const k = own.has(it.ref) ? had.get(it.ref)?.get(mark) : undefined;
      if (k !== undefined && !checking) return;
      const l = lists.get(list) ?? lists.set(list, { by, mark, whole, part: SPECS[by].split ? it.kind : null, items: [], names: new Map() }).get(list);
      l.names.set(SPECS[by].says ? "request" : kinds.domain(it.kind), names);
      if (k === undefined || !(await inBag(there, list, k)).has(it.ref)) l.items.push(it);
    };
    for (const by of Object.keys(SPECS))
      for (const g of lib.groups(by))
        for (const it of g.all) await place(by, it, g.names, g.key);
    for (const it of asked) await place("wanted", it, [it.kind], M.keyOf([it.kind]));
    if (!lists.size && !checking) return 0;
    const t0 = Date.now();
    const listed = new Map(); // a part of the names → the names in it
    const parts = new Map(); // a list in parts → its parts
    // (A part listed, once: before what goes in it. `fresh`: the list itself is new.)
    const partOpen = async (list, part, fresh = false) => {
      const there = await ctx.cache(parts, list, () => (fresh ? Promise.resolve(new Set()) : partsOf(list)));
      if (there.has(part)) return true;
      there.add(part);
      const names = NAMES.has(list);
      await long.add(list, [{ p: part }], { fresh: (fresh || (names && (await bags.begun(list)) === "none")) && there.size === 1 });
      return names && (await bags.mark(list)), false;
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
          // (Written before, and checked now: what is missing was lost, and what is left of it is looked for.)
          let known = checking && had.size > 0;
          const nameParts = await ctx.cache(parts, namesOf(l.by), () => partsOf(namesOf(l.by)));
          for (const [domain, names] of l.names) {
            const part = `${domain}/${partOf(names)}`;
            const at = `${l.by} ${part}`;
            const has = await ctx.cache(listed, at, () => (nameParts.has(part) ? namesIn(l.by, part) : Promise.resolve(new Set())));
            const key = M.keyOf(names);
            known ||= [...has].some(n => M.keyOf(n.split("\n")) === key);
            if (!has.has(names.join("\n"))) (newNames.get(at) ?? newNames.set(at, { by: l.by, part, has, names: new Map(), first: !nameParts.has(part) }).get(at)).names.set(names.join("\n"), names);
          }
          let begun = known;
          if (l.part) begun = await partOpen(l.whole, l.part, !known);
          l.at = l.items.length ? await long.add(list, l.items.map(it => ({ ref: it.ref, kind: it.kind, at: it.at, ...(SPECS[l.by].says ? { q: M.askOf(it) } : {}) })), { fresh: !begun }) : [];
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
      for (const [, l] of these) l.items.forEach((it, i) => own.has(it.ref) && (refs.add(it.ref), (had.get(it.ref) ?? had.set(it.ref, new Map()).get(it.ref)).set(l.mark, l.at[i])));
      if (refs.size) await table.putRows([...refs].map(ref => [ref, JSON.stringify(Object.fromEntries(had.get(ref)))]), false);
    }
    if (checking) {
      await ctx.optional("catalog: kept here", keepHere(lists, had), () => null);
      await table.putRows([[CHECKED, JSON.stringify(Date.now())]], false);
    }
    const to = [...lists.values()].filter(l => l.items.length);
    ctx.log("catalog", { what: `${to.length} list(s) added to, for ${its.length} public item(s)${checking ? `; ${lists.size} checked` : ""}`, ms: Date.now() - t0 });
    return to.length;
  }
  // THIS PERSON's UPLOADS THAT SOMEBODY ASKED FOR (their entry in the list of requests is what says it is here now) — and
  // those said to be already.
  async function askedOf(its, had) {
    const mine = Map.groupBy(its.filter(it => it.kind !== "request" && kinds.asks(it.kind)), it => it.kind);
    if (!mine.size) return [];
    const kindsAsked = await askedKinds();
    const out = [];
    for (const [kind, xs] of mine) {
      if (!kindsAsked.has(kind)) continue;
      const mark = await markOf(listOf("wanted", M.keyOf([kind])));
      const ws = Map.groupBy(M.wants((await wanted(kind)).claims.filter(x => x.kind === "request")), w => w.named);
      const near = q => [...new Set([q.t, M.nameOfTitle(q.t).name, ...Object.values(q.f)].map(M.norm))].flatMap(n => ws.get(n) ?? []);
      out.push(...xs.filter(it => had.get(it.ref)?.has(mark) || near(M.askOf(it)).some(w => M.answers(w, M.askOf(it)))));
    }
    return out;
  }
  // (Which kinds anybody asked for: their names' list says so, and no list that is not there is looked for.)
  const askedKinds = async () => new Set((await Promise.all([...(await partsOf(namesOf("wanted")))].map(p => namesIn("wanted", p)))).flatMap(x => [...x]));
  // THE ENTRIES of one kind's: claims, each what it says of itself. The newest `WANTED` bags of them.
  const WANTED = 16;
  async function wanted(kind) {
    if (!(await askedKinds()).has(kind)) return { claims: [], more: false };
    const list = listOf("wanted", M.keyOf([kind]));
    const by = new Map();
    let k = null;
    for (let i = 0; i < WANTED; i++) {
      const got = await long.read(list, k, { strict: true });
      for (const x of got.items) if (typeof x?.ref === "string" && Number.isFinite(x.at) && x.q?.of === kind && (x.kind === "request" || x.kind === kind) && !by.has(x.ref)) by.set(x.ref, { ref: x.ref, kind: x.kind, at: Math.min(x.at, Date.now()), q: x.q });
      if ((k = got.before) === null) break;
    }
    return { claims: [...by.values()], more: k !== null };
  }
  const inBag = (there, list, k) => ctx.cache(there, `${list}\n${k}`, () => long.bag(list, k).then(xs => new Set(xs.map(x => x?.ref))));
  // THIS NODE KEEPS THEM: the lists of names and those with most of this person's items first. No more than a quarter of what
  // it keeps, and fewer where that is nearly full: tables and files come first.
  async function keepHere(lists, had) {
    const bags = new Map([...lists].map(([list, l]) => [list, { l, ks: new Set([0]), n: l.items.length }]));
    const byMark = new Map([...bags.values()].map(b => [b.l.mark, b]));
    for (const ms of had.values()) for (const [mark, k] of ms) byMark.has(mark) && (byMark.get(mark).ks.add(k), (byMark.get(mark).n += 1));
    const names = new Set([...lists.values()].flatMap(l => [namesOf(l.by), ...[...l.names].map(([domain, ns]) => inPart(namesOf(l.by), `${domain}/${partOf(ns)}`))]));
    const ids = new Set();
    for (const list of names) for (const id of await long.ids(list, 0)) ids.add(id);
    for (const [list, b] of [...bags].sort((x, y) => y[1].n - x[1].n)) {
      if (ids.size >= 1024) break;
      if (b.l.part) for (const id of await long.ids(b.l.whole, 0)) ids.add(id);
      for (const k of b.ks) for (const id of await long.ids(list, k)) ids.add(id);
    }
    const identity = await ctx.require("identity");
    const a = await identity.keepOnNode("catalog", [...ids].slice(0, 1024));
    if (a && (!a.kept || a.all > a.most * 0.75)) await identity.keepOnNode("catalog", [...ids].slice(0, 256));
  }
  // OTHERS' PUBLIC ITEMS, a few at a time (nobody's app is waited for: any page may list any public item, and the item says
  // whether it belongs): some of a month's, drawn by lot, that are not in a list they belong in. So what was made before
  // there were catalogs, by a person who has not come back, is found as everything else is. By their authors: who has been
  // here since has listed all of theirs, so a few of each are looked for, and more of one whose are not there.
  const [AUTHORS, FEW, MANY] = [8, 3, 40];
  const behind = new Map(); // an author → whether some of theirs were in no list (false: theirs are)
  const looked = new Set(); // seen to be listed, or not there, since this page opened
  async function others(self) {
    const items = await ctx.require("items");
    const months = [0, 1, Math.floor(Math.random() * index.monthsKept())].map(n => index.monthBefore(index.monthOf(), n));
    // (A request is listed by who made it alone: it is in no month's list.)
    const domains = [...new Set(ALL.filter(k => k !== "request").map(k => kinds.policyDomain(k)))];
    const listed = (await Promise.all(domains.map(d => index.discoverPointers(d, [...new Set(months)])))).flat().filter(p => typeof p?.ref === "string" && ALL.includes(p.kind) && !p.ref.startsWith(`${self}/`) && !looked.has(p.ref));
    const drawn = (xs, n) => Array.from({ length: Math.min(n, xs.length) }, () => xs.splice(Math.floor(Math.random() * xs.length), 1)[0]);
    const theirs = new Map();
    const who = p => (typeof p.did === "string" ? p.did : p.ref.split("/")[0]);
    for (const p of listed) if (behind.get(who(p)) !== false) (theirs.get(who(p)) ?? theirs.set(who(p), []).get(who(p))).push(p);
    const late = [...theirs.keys()].filter(w => behind.get(w));
    const some = [...late.slice(0, 2), ...drawn([...theirs.keys()].filter(w => !behind.get(w)), AUTHORS)].flatMap(w => drawn(theirs.get(w), behind.get(w) ? MANY : FEW));
    some.forEach(p => looked.add(p.ref));
    if (!some.length) return [];
    const its = (await items.feed.strict({ refs: some.map(p => p.ref) }, { kinds: ALL, sort: "new", window: "all" })).filter(it => it.by !== self && open(it));
    // (Listed by its author already: then in all of them. Looked for in the smallest of its lists that is read to its end:
    // an album's before its artist's; in none of them, it is left to a page that has it at the newest end.)
    const small = by => (SPECS[by].split ? 2 : SPECS[by].parts.length > 1 ? 0 : 1);
    const away = await Promise.all(its.map(async it => {
      for (const { by, key } of M.placesOf(it).sort((a, b) => small(a.by) - small(b.by))) {
        const list = SPECS[by].split ? inPart(listOf(by, key), it.kind) : listOf(by, key);
        for (let k = null, i = 0; i < 8; i++) {
          const got = await long.read(list, k, { strict: true });
          if (got.items.some(x => x?.ref === it.ref)) return false;
          if ((k = got.before) === null) return true;
        }
      }
      return false;
    }));
    const byRef = new Map(some.map(p => [p.ref, who(p)]));
    its.forEach((it, i) => behind.set(byRef.get(it.ref), away[i] || !!behind.get(byRef.get(it.ref))));
    return its.filter((_, i) => away[i]);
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
  async function names(by, domain, { part = null, at = null } = {}) {
    if (!SPECS[by]) throw new Error(`no such catalog: ${by}`);
    const parts = [...(await partsOf(namesOf(by)))].filter(p => p.startsWith(`${domain}/`)).map(p => p.slice(domain.length + 1)).sort((a, b) => (a === "0" ? -1 : b === "0" ? 1 : a.length - b.length || (a < b ? -1 : 1)));
    if (at !== null) part = parts.find(p => p === partOf([at])) ?? null;
    else part ??= parts[0] ?? null;
    if (part === null) return { names: [], parts, part };
    // One name however it is spelled, as the first of them.
    const by_ = new Map();
    for (const n of await namesIn(by, `${domain}/${part}`)) {
      const names = n.split("\n");
      if (names.length === SPECS[by].parts.length && names.at(-1)) by_.has(M.keyOf(names)) || by_.set(M.keyOf(names), names);
    }
    return { names: [...by_].sort((a, b) => (M.norm(a[1].at(-1)) < M.norm(b[1].at(-1)) ? -1 : 1)).map(x => x[1]), parts, part };
  }
  // WHO THIS READER KNOWS: themself, whom they follow, their spaces. (Anyone may add to a list, namelessly, so what is false in it
  // cannot be told apart unopened: 12-25, a thousand made-up entries, the newest of an artist's, and its page showed none
  // of the real ones. What those one knows made is opened first, whatever else is there.)
  let knows = null;
  let told = null; // (someone followed just now is known: the next page asks again)
  const known = () =>
    (knows ??= ctx.optional("catalog: who is known here", (async () => {
      told ??= (await (await ctx.require("edge")).people()).onChange(() => void (knows = null)) ?? true;
      const [me, followed, mine] = await Promise.all([space.me(), (await ctx.require("items")).following(), space.mine()]);
      return new Set([me, ...followed, ...mine.map(s => `space:${s.id}`)].filter(Boolean));
    })(), () => new Set()));
  // ONE LIST: what those known here made, then the newest. (`from`: in each of its parts read, the bag this one's turn is at
  // and how many of it were given.) Nothing of what was opened there: more of it is, twice as many each time.
  const TRIES = 5;
  async function read(by, names, { kinds: ks = ALL, n = 40, from = null } = {}) {
    if (!SPECS[by]) throw new Error(`no such catalog: ${by}`);
    const missing = [];
    let arriving = false;
    for (let tries = 1; ; tries++) {
      const page = await readOnce(by, names, { ks, n, from });
      missing.push(...page.missing);
      arriving ||= page.arriving;
      if (page.items.length || !page.next || tries === TRIES) return { ...page, missing, arriving };
      from = page.next;
      n *= 2;
    }
  }
  async function readOnce(by, names, { ks, n, from }) {
    const key = M.keyOf(names);
    const list = listOf(by, key);
    const lists = from ? [] : SPECS[by].split ? [...(await partsOf(list))].filter(p => ks.includes(p)).map(p => inPart(list, p)) : [list];
    const at = from ?? lists.map(list => ({ list, k: null, i: 0 }));
    const mine = await known();
    // (One that says it is of a time to come is not the newest: last, `kinds.dated`.)
    const rank = x => (mine.has(x.ref.split("/")[0]) ? 2 : kinds.dated(x.at) ? 1 : 0);
    const first = (a, b) => rank(b) - rank(a) || kinds.newer(a, b) || (a.ref < b.ref ? -1 : 1);
    const parts = await Promise.all(
      at.map(async c => {
        const got = await long.read(c.list, c.k, { strict: true });
        const seen = new Set();
        const its = got.items.filter(x => typeof x?.ref === "string" && ks.includes(x.kind) && Number.isFinite(x.at) && !seen.has(x.ref) && seen.add(x.ref)).sort(first);
        return { ...c, k: got.k, before: got.before, its: its.slice(c.i) };
      }),
    );
    // The first n of what these bags hold.
    const pick = parts.flatMap((p, j) => p.its.map(x => ({ x, j }))).sort((a, b) => first(a.x, b.x)).slice(0, n);
    const next = parts
      .map((p, j) => {
        const given = pick.filter(y => y.j === j).length;
        return given < p.its.length ? { list: p.list, k: p.k, i: p.i + given } : p.before === null ? null : { list: p.list, k: p.before, i: 0 };
      })
      .filter(Boolean);
    const refs = [...new Set(pick.map(y => y.x.ref))];
    // (None of them there yet is said, not thrown: there may be more to open.)
    const its = await check(by, names, refs, { kinds: ks }).catch(e => (e?.kind === "not-yet" ? ctx.stated([], { s: "unknown", why: e.message }) : Promise.reject(e)));
    const there = new Set(its.map(it => it.ref));
    // (Theirs, and hidden by this person's settings: no missing ones, and said as what they are.)
    const hidden = its.state?.hid ?? [];
    hidden.forEach(it => there.add(it.ref));
    const missing = refs.filter(r => !there.has(r));
    return { items: its, hidden, missing, arriving: !!missing.length && its.state?.s === "unknown", next: next.length ? next : null };
  }
  // THE CHECK: these items opened, and those kept that say of themselves they are under that name. (An album by several is
  // one only among its songs: `media-catalog`.)
  async function check(by, names, refs, { kinds: ks = ALL } = {}) {
    if (!refs.length) return [];
    const its = await (await ctx.require("items")).feed.strict({ refs }, { kinds: ks, sort: "new", window: "all", hidden: true });
    const key = M.keyOf(names);
    const album = by === "album" && M.norm(names[0]) === "various artists" ? M.norm(names.at(-1)) : null;
    const under = it => M.placesOf(it).some(p => p.by === by && (p.key === key || (album !== null && M.norm(p.names.at(-1)) === album)));
    return ctx.stated(its.filter(under), its.state?.hid ? { ...its.state, hid: its.state.hid.filter(under) } : its.state);
  }
  return { due, run, wanted: ctx.total("catalog.wanted", () => ({ claims: [], more: false }), wanted), known: async () => [...(await known())], names: ctx.total("catalog.names", () => ({ names: [], parts: [], part: null }), names), read: ctx.total("catalog.read", () => ({ items: [], hidden: [], missing: [], arriving: true, next: null }), read), check: ctx.total("catalog.check", () => [], check) };
}
