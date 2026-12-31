// REQUESTS, a service: WHAT PEOPLE LOOK FOR — a film, a song, a book nobody has uploaded yet. A request holds what an
// upload of it would (`kinds`: its kind, that kind's fields), without the file. Each person's is an item of their OWN
// (kind `request`, public, in their profile): nobody owns "the" request for a film, and one taken back takes nobody
// else's with it. Those for the same thing are one line (`media-catalog.wants`), the most wanted first; where an upload is
// what they ask for, it says so.
// WHERE: the public catalog `wanted`, a list for each kind of thing (`catalog`). An entry says what it is about, so what is
// most wanted is found without opening anybody's; each is a CLAIM, so what is SHOWN is counted from the requests
// themselves: one for each account that asks now. (It proves accounts, not people: one person can make several.)
// PROVIDED: an upload's own page lists it there once it is what somebody asked for, however it was uploaded. Who asked
// says "not this one" where it is not (`meta.not`, on their own request), and is counted as still looking.
//
//   const requests = await ctx.require("requests");
//   await requests.list({ kinds, show: "most" | "new" | "here" | "mine", from })   // { groups, next, arriving }
//       // a group: { id, of, name, title, album, makers, year, season, episode, issue, whole, at, n, wanting, about, who,
//       //            note, mine, ref, answers: [{ ref, kind, title, by, at }] } — `n`: accounts that ask; `wanting`: those
//       //            with nothing here for them; `about`: too many to open, reckoned from some of them; `mine`: this
//       //            person's own request
//   await requests.same({ of, title, whole, meta })   // { group, here }: asked already; uploads that may be it
//   await requests.ask({ of, title, whole, meta, body, rating, not })   // this person asks too: their request's reference
//   await requests.withdraw(ref)   await requests.notThis(ref, answers)   await requests.one(ref)
//   // (What a group is called: `media-catalog.wantName`.)
const CAP = { groups: 24, asks: 16, answers: 12, rounds: 5 };

export async function start(ctx) {
  const [kinds, M, catalog, items, space, storage, lifecycle] = await Promise.all(["kinds", "media-catalog", "catalog", "items", "space", "storage", "lifecycle"].map(n => ctx.require(n)));
  const makerOf = ref => String(ref).slice(0, String(ref).lastIndexOf("/"));
  const isDid = ref => makerOf(ref).startsWith("did:craftec:");

  // THIS PERSON's OWN, from their own place: there at once, before any list has them.
  const own = async () => {
    const me = await space.me();
    return me ? (await items.inPlaces({ people: [me] }, ["request"], { withVotes: false })).filter(it => it.by === me) : [];
  };
  const claimOf = it => ({ ref: it.ref, kind: it.kind, at: it.at, q: M.askOf(it) });

  // EVERY ONE THERE IS, as the lists say, unopened: [{ …want, asks: [claims], ups: [claims] }].
  async function claimed(ks, mine) {
    const parts = await Promise.all(ks.map(k => catalog.wanted.strict(k)));
    const all = new Map([...parts.flatMap(p => p.claims), ...mine.map(claimOf)].filter(x => x.kind !== "request" || isDid(x.ref)).map(x => [x.ref, x]));
    const gs = M.wants([...all.values()].filter(x => x.kind === "request")).map(g => ({ ...g, ups: [] }));
    const byName = Map.groupBy(gs, g => g.named);
    for (const x of all.values()) {
      if (x.kind === "request") continue;
      const names = new Set([x.q.t, M.nameOfTitle(x.q.t).name, ...Object.values(x.q.f ?? {})].map(M.norm));
      for (const n of names) for (const g of byName.get(n) ?? []) if (M.answers(g, x.q) && !g.ups.includes(x)) g.ups.push(x);
    }
    return { gs, more: parts.some(p => p.more) };
  }

  // SOME OF THEM OPENED: counted from the requests and the uploads that are there, and say so themselves. (More asks than are
  // opened: whom this person knows, then some from all along the list; as many of the rest are reckoned as were there.)
  const some = (xs, n) => (xs.length <= n ? xs : Array.from({ length: n }, (_, i) => xs[Math.floor((i * xs.length) / n)]));
  async function opened(gs, { known, me }) {
    const mineFirst = x => (makerOf(x.ref) === me ? 2 : known.has(makerOf(x.ref)) ? 1 : 0);
    const first = (a, b) => mineFirst(b) - mineFirst(a) || b.at - a.at;
    const picked = gs.map(g => {
      const by = new Map();
      for (const x of [...g.asks].sort(first)) if (!by.has(makerOf(x.ref))) by.set(makerOf(x.ref), x);
      const all = [...by.values()];
      const near = all.filter(mineFirst).slice(0, CAP.asks / 2);
      return { g, all: all.length, asks: [...near, ...some(all.filter(x => !near.includes(x)), CAP.asks - near.length)], ups: [...g.ups].sort(first).slice(0, CAP.answers) };
    });
    const refs = [...new Set(picked.flatMap(p => [...p.asks, ...p.ups].map(x => x.ref)))];
    if (!refs.length) return { groups: [], arriving: false };
    // (None of them there yet is said, not thrown.)
    const got = await items.feed.strict({ refs }, { kinds: ["request", ...new Set(gs.map(g => g.of))], sort: "new", window: "all" }).catch(e => (e?.kind === "not-yet" ? ctx.stated([], { s: "unknown" }) : Promise.reject(e)));
    const there = new Map(got.map(it => [it.ref, it]));
    const out = [];
    for (const { g, all, asks, ups } of picked) {
      // (What they say themselves, not what the list said of them.)
      const said = asks.map(x => there.get(x.ref)).filter(it => it?.kind === "request");
      const w = M.wants(said.map(claimOf)).filter(x => x.of === g.of && x.named === g.named && x.part === g.part).sort((a, b) => b.asks.length - a.asks.length)[0];
      if (!w) continue;
      const people = w.asks.map(x => there.get(x.ref)).sort((a, b) => b.at - a.at);
      const answers = ups.map(x => there.get(x.ref)).filter(it => it && it.kind !== "request" && !it.private && M.answers(w, M.askOf(it)));
      const has = it => answers.some(a => !(it.meta?.not ?? []).includes(a.ref));
      const waiting = people.filter(it => !has(it)).length;
      const times = all / asks.length;
      const mine = people.find(it => it.by === me);
      const { asks: _, key, ...what } = w;
      out.push({
        ...what,
        id: key,
        ref: (mine ?? people[0]).ref,
        at: people[0].at,
        n: Math.round(people.length * times),
        wanting: Math.round(waiting * times),
        about: times > 1,
        who: people.slice(0, 5).map(it => it.by),
        near: [...new Set(people.map(it => it.by))].filter(d => d !== me && known.has(d)),
        note: (it => it && { by: it.by, text: it.body })(people.find(it => it.body)) ?? null,
        mine: mine?.ref ?? null,
        mineHas: !!mine && has(mine),
        answers: answers.map(a => ({ ref: a.ref, kind: a.kind, title: a.title, by: a.by, at: a.at })),
      });
    }
    return { groups: out, arriving: got.state?.s === "unknown" };
  }

  // THE LIST. (`from`: how many of them were looked at already.) What claims alone say puts them in turn; what is there
  // puts them in order.
  async function list({ kinds: ks, show = "most", from = 0 }) {
    const [me, known, mine] = await Promise.all([space.me(), catalog.known().then(x => new Set(x)), own()]);
    const { gs } = await claimed(ks.filter(k => kinds.asks(k)), mine.filter(it => ks.includes(it.meta?.of)));
    const n = g => new Set(g.asks.map(x => makerOf(x.ref))).size;
    const newest = g => Math.max(...g.asks.map(x => x.at));
    const isMine = g => g.asks.some(x => makerOf(x.ref) === me);
    // (One said to be here goes behind, never out: anybody can say so, and who asked may say it is not.)
    const weight = g => (g.ups.length ? n(g) / 4 : n(g));
    const turn = {
      most: (a, b) => weight(b) - weight(a) || newest(b) - newest(a),
      new: (a, b) => newest(b) - newest(a),
      here: (a, b) => Math.max(...b.ups.map(x => x.at)) - Math.max(...a.ups.map(x => x.at)),
      mine: (a, b) => newest(b) - newest(a),
    }[show];
    const listed = gs.filter(g => (show === "here" ? g.ups.length : show === "mine" ? isMine(g) : true)).sort((a, b) => turn(a, b) || (a.key < b.key ? -1 : 1));
    // (A few of whom this person knows are opened first, so made-up entries, however many, never hide those.)
    const near = show === "most" ? listed.filter(g => g.asks.some(x => known.has(makerOf(x.ref)))).slice(0, CAP.groups / 3) : [];
    const all = [...near, ...listed.filter(g => !near.includes(g))];
    const keep = { most: g => g.wanting, new: g => g.wanting, here: g => g.answers.length, mine: g => g.mine }[show];
    const groups = [];
    let arriving = false;
    let at = from;
    // (Nothing of what was opened there: more is, a few times.)
    for (let i = 0; at < all.length && groups.length < CAP.groups / 2 && i < CAP.rounds; i++) {
      const part = await opened(all.slice(at, at + CAP.groups), { known, me });
      at += CAP.groups;
      groups.push(...part.groups.filter(keep));
      arriving ||= part.arriving;
    }
    if (show === "most") groups.sort((a, b) => b.wanting - a.wanting || b.at - a.at);
    return { groups, next: at < all.length ? at : null, arriving };
  }

  // ---- ASKING
  // What a form says, as a request's item: its title (an album's or a show's own where none is given), its fields.
  function itemOf({ of, title = "", whole = false, meta = {} }) {
    if (!kinds.asks(of)) throw new Error(`not something to ask for: ${of}`);
    const fields = Object.fromEntries(kinds.of(of).fields.map(f => [f, String(meta[f] ?? "").trim().slice(0, 200)]).filter(([, v]) => v));
    const it = { kind: "request", title: String(title).trim(), meta: { of, ...(whole ? { whole: true } : {}), ...fields }, files: [] };
    const w = M.wantOf(M.askOf(it));
    if (!w) throw new Error("say what it is called first");
    if (!it.title) it.title = M.wantName(w).slice(0, 300);
    return it;
  }
  // (Two that ask for the same thing.)
  const alike = (a, b) => M.wantOf(a.q)?.key === M.wantOf(b.q)?.key && M.wants([a, b]).length === 1;
  // UPLOADS THAT MAY BE IT ALREADY: looked for in the public list that would have it (a film's by its name, a song's by who made it).
  async function here(it) {
    const q = M.askOf(it);
    const w = M.wantOf(q);
    const f = q.f;
    const who = w.makers[0];
    const at = { movie: ["film", w.name], book: ["work", w.name], comic: ["comic", w.name], episode: ["show", w.name], podcast: ["show", w.name], audiobook: who && ["book", f.author, w.name], music: w.whole ? who && ["album", who, w.name] : f.album && who ? ["album", f.albumArtist || who, f.album] : who && ["artist", who], "music-video": who && ["artist", who] }[w.of];
    if (!at) return [];
    const got = await catalog.read(at[0], at.slice(1), { kinds: [w.of], n: 60 });
    return got.items.filter(x => M.answers(w, M.askOf(x))).slice(0, 6).map(a => ({ ref: a.ref, kind: a.kind, title: a.title, by: a.by, at: a.at }));
  }
  async function same(o) {
    const it = itemOf(o);
    const mine = { ref: "x/x", at: 0, q: M.askOf(it) };
    const [{ gs }, me, known, found] = await Promise.all([own().then(xs => claimed([o.of], xs.filter(x => x.meta?.of === o.of))), space.me(), catalog.known().then(x => new Set(x)), here(it)]);
    const { groups } = await opened(gs.filter(g => alike(g.asks[0], mine)), { known, me });
    const group = groups.sort((a, b) => b.n - a.n)[0] ?? null;
    return { group, here: [...new Map([...(group?.answers ?? []), ...found].map(a => [a.ref, a])).values()] };
  }
  async function ask(o) {
    if (!(await space.me())) throw space.loginNeeded();
    const it = itemOf(o);
    const mine = claimOf({ ...it, ref: "x/x", at: 0 });
    // (Asked already by this person: theirs stands, once.)
    const had = (await own()).find(x => alike(claimOf(x), mine));
    if (had) return had.ref;
    const not = (o.not ?? []).filter(r => typeof r === "string").slice(0, 32);
    const ref = await items.submit({ kind: "request", title: it.title, body: String(o.body ?? "").trim().slice(0, 2000), audience: "public", meta: { ...it.meta, ...(o.rating ? { tags: kinds.rated(o.rating, []) } : {}), ...(not.length ? { not } : {}) } });
    return ref;
  }
  const one = async ref => (await items.feed.strict({ refs: [ref] }, { kinds: ["request"], sort: "new", window: "all" }))[0] ?? null;
  async function withdraw(ref) {
    await items.remove(ref);
  }
  async function notThis(ref, answers) {
    const it = (await own()).find(x => x.ref === ref);
    if (!it) throw new Error("that request is not here");
    await items.editItem(ref, it.body ?? "", { meta: { ...it.meta, not: [...new Set([...(it.meta?.not ?? []), ...answers])].slice(-32) } });
  }

  // ---- TOLD IN THE BELL (`activity`): something this person asked for is here now. Which they were told of: the account's
  // table `asked` (a request's reference → the uploads they have seen), opened only by who has asked for something.
  let bell = [];
  let tell = () => {};
  const seenIn = (t, ref) => new Set(JSON.parse(t.rows().find(r => r.key === ref)?.value ?? "[]"));
  const APPS = { video: "video", audio: "audio", book: "book" };
  const pageOf = of => `#/discover/${APPS[kinds.domain(of)]}/requests`;
  async function look() {
    const mine = await own();
    if (!mine.length) return void ((bell = []), tell());
    const t = await storage.table("asked");
    await t.settled;
    const { groups } = await list({ kinds: [...new Set(mine.map(it => it.meta?.of))], show: "mine" });
    bell = groups.flatMap(g => {
      if (!g.mineHas) return [];
      const [seen, not] = [seenIn(t, g.mine), new Set(mine.find(it => it.ref === g.mine)?.meta?.not ?? [])];
      const fresh = g.answers.filter(a => !seen.has(a.ref) && !not.has(a.ref) && makerOf(a.ref) !== makerOf(g.mine));
      return fresh.length ? [{ id: `request/${g.mine}`, where: "Your requests", count: 1, at: Math.max(...fresh.map(a => a.at)), by: fresh[0].by, text: `“${M.wantName(g)}” is here now`, route: `${pageOf(g.of)}/mine` }] : [];
    });
    tell();
  }
  async function seen(groups) {
    const mine = groups.filter(g => g.mine && g.answers.length);
    if (!mine.length) return;
    const t = await storage.table("asked");
    await t.settled;
    const rows = mine.map(g => [g.mine, new Set([...seenIn(t, g.mine), ...g.answers.map(a => a.ref)])]).filter(([ref, s]) => s.size > seenIn(t, ref).size);
    if (rows.length) await t.putRows(rows.map(([ref, s]) => [ref, JSON.stringify([...s].slice(-64))]), false);
    bell = bell.filter(b => !mine.some(g => b.id === `request/${g.mine}`));
    tell();
  }
  ctx.background("requests: the bell", ctx.require("activity").then(a => void (tell = a.also(() => bell))));
  lifecycle.job("requests", { every: 900e3, delay: 45e3, needs: async () => !!(await space.account()) || "nobody is logged in", run: look });
  addEventListener("craftworks:auth", () => ((bell = []), tell()));

  return {
    list: ctx.total("requests.list", () => ({ groups: [], next: null, arriving: true }), async o => {
      const got = await list(o);
      // (Their own looked at, not a page left open behind: told of what is there.)
      if (o.show === "mine" && globalThis.document?.visibilityState !== "hidden") ctx.background("requests: seen", seen(got.groups));
      return got;
    }),
    same,
    one: ctx.total("requests.one", () => null, one),
    ask,
    withdraw,
    notThis,
  };
}
