// A FEW FROM EACH PLACE, a part of `items` (packages/items.js): what a front page shows first, the newest few of every place.
export const start = async ctx => our => {
  const {
    itemRef, index, dated, kindsFor, me, following, followedSpaces, boards, boardRoom, pointersIn, outsideRoom,
    profileSoon, idOf, scored, shape, nodeDoor, within, WAIT, boardPostsOf, sorter, publicSpace, publicSpaces,
    shownOf, listedAs, homeGone,
  } = our;

  // A FEW FROM EACH PLACE (onlyabrak, 12-25: "if media feed follow just a time feed for 20 latest item, it will not cover
  // most bags. so multiple feed from multiple bags are required"): Audio's and Video's Home. Every place is a PART of its
  // own — yours, each space you are in, each person and space you follow, and those the public lists name lately — and only
  // its newest few are read, `ABREAST` places at a time; a busy one takes nobody's room. What has answered is given,
  // still arriving; at first, what was kept of it when it was last read (`yours.front`).
  // [{ kind: "yours" | "space" | "followed" | "public", id, name, items }]
  const [EACH, PEOPLE, NAMED, ABREAST, AGAIN] = [12, 24, 24, 10, 3000];
  const fronts = new Map(); // kinds → { kept, parts, run, again, at, done, savedAt, saving, over }
  addEventListener("craftworks:auth", () => (fronts.forEach(st => ((st.over = true), clearTimeout(st.saving))), fronts.clear()));
  async function front(kind) {
    const ks = kindsFor(kind);
    const st = fronts.get(ks.join()) ?? { parts: new Map(), run: null, soon: null, again: false, at: -Infinity, done: false, savedAt: -Infinity, saving: null, over: false };
    fronts.set(ks.join(), st);
    st.kept ??= ctx.optional("items: Home last shown", frontKept(ks), () => new Map()).then(parts => (st.parts = parts));
    await st.kept;
    const shown = () => [...st.parts.values()].filter(p => p.items.length);
    if (st.run) st.again ||= performance.now() - st.at > AGAIN;
    else frontNext(st, ks);
    // (Nothing kept: the first part that has something is waited for, or that none has.)
    if (!shown().length && !st.done) await Promise.race([st.run, st.first]);
    return ctx.stated(shown(), st.done ? { s: shown().length ? "present" : "absent" } : { s: "unknown", why: "a few from each place: some are still being read", arriving: true, passed: !!st.passed });
  }
  // (One pass at a time, and a moment between two: what changed in a place is seen at the next.)
  const frontNext = (st, ks) => {
    const wait = st.at + AGAIN - performance.now();
    if (wait <= 0) return void frontRun(st, ks);
    st.soon ??= setTimeout(() => ((st.soon = null), st.over || st.run || frontRun(st, ks)), wait);
  };
  function frontRun(st, ks) {
    let some;
    st.first = new Promise(r => (some = r));
    st.at = performance.now();
    st.run = ctx.background("items: a few from each place", (async () => {
      const seen = new Set();
      let [told, whole] = [null, true];
      const say = () => (told ??= setTimeout(() => ((told = null), nodeDoor.dataChanged()), 250));
      const lists = await ctx.require("moderation").then(m => m.lists());
      const one = async place => {
        const id = `${place.kind} ${place.id}`;
        seen.add(id);
        const got = await ctx.optional("items: a place's newest few", place.read(), () => null);
        // (Not answered: what is held of it stays.)
        if (!got || (got.state?.s === "unknown" && !got.length)) return void (whole = false);
        const items = (await shownOf(got.filter(p => !p.meta?.movedTo && !lists.flagged({ by: p.by, id: p.id, ref: p.ref, space: p.board?.id })), {})).sort(sorter("new")).slice(0, EACH);
        const had = st.parts.get(id);
        // (Fewer than are held, and more on their way: what is held stays.)
        if (got.state?.s === "unknown" && had?.items.length > items.length) return void (whole = false);
        st.parts.set(id, { kind: place.kind, id: place.id, name: place.name ?? null, items });
        if (items.length) some();
        if (JSON.stringify(had?.items ?? []) !== JSON.stringify(items)) say();
      };
      const todo = frontPlaces(ks, seen);
      const lane = async () => {
        for (let x; !(x = await todo.next()).done; ) await one(x.value);
      };
      await Promise.all(Array.from({ length: ABREAST }, lane));
      // (A place no longer among them: left, unfollowed, not named any more.)
      for (const [id, p] of [...st.parts]) if (!seen.has(id) && (p.kind !== "public" || seen.named)) st.parts.delete(id), say();
      if (st.done !== whole || !st.passed) (st.done = whole), (st.passed = true), say();
      frontSaw(st, ks);
      // (Some not answered: asked again as the page reads this again — a view still arriving does, less and less often.)
    })()).finally(() => {
      st.run = null;
      if (st.again && !st.over) (st.again = false), frontNext(st, ks);
    });
  }
  // ITS PLACES, those of this person first; the public ones as their pointers name them: a few of each maker's and each kind.
  async function* frontPlaces(ks, seen) {
    const self = await me();
    // (Not read: those held stay — `seen.named`.)
    const publicOnes = ctx.optional("items: whom the public lists name", namedLately(ks).then(ps => ((seen.named = true), ps)), () => []);
    const theirs = new Set();
    if (self) {
      theirs.add(self);
      yield { kind: "yours", id: self, read: () => fewOfPerson(self, ks) };
      const [sps, dids, followed] = await Promise.all([boards(), following(), followedSpaces()]);
      for (const x of [...sps, ...followed]) theirs.add(x.id);
      for (const sp of sps) yield { kind: "space", id: sp.id, name: sp.name, read: () => fewOfSpace(sp, ks) };
      // (Who follows hundreds does not have hundreds opened: those the public lists name lately first.)
      let people = dids.filter(d => d !== self);
      if (people.length > PEOPLE) {
        const lately = new Map((await publicOnes).map((p, i) => [p.id, i]));
        const at = d => lately.get(d) ?? 1e9;
        people = people.sort((a, b) => at(a) - at(b)).slice(0, PEOPLE);
      }
      for (const did of dids) theirs.add(did);
      for (const did of people) yield { kind: "followed", id: did, read: () => fewOfPerson(did, ks) };
      for (const d of followed) yield { kind: "followed", id: d.id, name: d.name, read: () => fewOfSpace(d, ks, { outside: true }) };
    }
    const rest = (await publicOnes).filter(p => !theirs.has(p.id)).slice(0, NAMED);
    // (Few makers: more of each.)
    const each = Math.min(EACH, Math.max(4, Math.ceil(40 / Math.max(1, rest.length))));
    // (People first: a public space waits for the list of those that are.)
    for (const p of [...rest.filter(p => !p.space), ...rest.filter(p => p.space)]) yield { kind: "public", id: p.id, name: p.name, read: () => fewNamed(p, ks, each) };
  }
  // The makers (a person, a public space) the public lists name, the latest first: [{ id, space, refs: [[ref, at, kind]] }].
  async function namedLately(ks) {
    const by = new Map();
    for (let back = 0; back < index.monthsKept() && by.size < NAMED; back = Math.max(2, back * 2)) {
      const months = Array.from({ length: Math.min(index.monthsKept(), Math.max(2, back * 2)) - back }, (_, i) => index.monthBefore(index.monthOf(), back + i));
      for (const p of await pointersIn(ks, months)) {
        const id = p.sp?.id ?? (typeof p.did === "string" && p.ref.startsWith(`${p.did}/`) ? p.did : null);
        if (id) (by.get(id) ?? by.set(id, { id, space: !!p.sp?.id, name: null, refs: [] }).get(id)).refs.push([p.ref, p.at ?? 0, p.kind]);
      }
    }
    for (const p of by.values()) p.refs.sort((a, b) => dated(b[1]) - dated(a[1]));
    return [...by.values()].sort((a, b) => dated(b.refs[0][1]) - dated(a.refs[0][1]));
  }
  // THE NEWEST FEW a room holds: read back a page at a time until it holds them, or a few pages were looked at.
  async function roomFew(r, enough) {
    await within(r.settled, WAIT.hint);
    for (let i = 0; i < 8 && !enough(r.list()) && (r.floor?.() ?? 0) > 0; i++) await within(r.older(50), WAIT.hint);
  }
  const newestOf = ks => list => list.filter(it => ks.includes(it.kind)).length >= EACH;
  async function fewOfSpace(sp, ks, { outside = false, enough = newestOf(ks) } = {}) {
    const room = await (outside ? outsideRoom(sp) : boardRoom(sp));
    await roomFew(room, enough);
    return boardPostsOf(sp, { kinds: ks, window: "held", room, outside });
  }
  // (Without what others said of them: those are each item's own bag, for its page.)
  async function fewOfPerson(did, ks, { enough = newestOf(ks) } = {}) {
    const [self, r] = [await me(), await profileSoon(did)];
    if (did === self) await r.whenPrivate?.();
    await roomFew(r, enough);
    const own = r.list().filter(it => it.by === did && ks.includes(it.kind) && !it.meta?.space);
    return ctx.stated(own.map(it => ({ ...shape(it, itemRef(it.by, it.id), null), comments: 0, ...scored(itemRef(it.by, it.id), new Map(), self), mayRemove: did === self, mayEdit: did === self })), r.state);
  }
  async function fewNamed(p, ks, each) {
    // (Of each kind the newest: one who posts shorts all day is not only their shorts here.)
    const want = new Map(ks.flatMap(k => p.refs.filter(x => x[2] === k).slice(0, each)).map(([ref, at]) => [ref, at]));
    const ids = new Set([...want.keys()].map(idOf));
    const oldest = Math.min(...want.values());
    const enough = list => list.filter(it => ids.has(it.id)).length >= ids.size || list.some(it => it.at && it.at < oldest);
    if (!p.space) return pick(await fewOfPerson(p.id, ks, { enough }));
    const d = await publicSpace(p.id);
    // (Not among the public ones: closed since, or its rules not read yet.)
    if (!d) return ctx.stated([], (await publicSpaces()).state?.s === "unknown" ? { s: "unknown", why: "the public spaces are arriving" } : { s: "absent" });
    p.name = d.name;
    return pick(await fewOfSpace(d, ks, { outside: true, enough }));
    function pick(got) {
      return ctx.stated(got.filter(it => want.has(it.ref)), got.state ?? { s: "present" });
    }
  }
  // KEPT (`yours.front`): some of each part, so the next page opens on them.
  async function frontKept(ks) {
    const [parts, self] = [new Map(), await me()];
    if (!self) return parts;
    const list = (await ctx.require("yours")).front;
    const [kept, lists] = await Promise.all([ctx.optional("items: Home last shown", list.last(ks), () => []), ctx.require("moderation").then(m => m.lists())]);
    // (Nothing else is waited for: a space left since is out once the places are read.)
    const gone = homeGone(new Set());
    const of = new Map(kept.map(e => [e.ref, e.place]));
    const still = kept.filter(e => !gone(e) && !lists.flagged({ by: e.by, id: idOf(e.ref), ref: e.ref, space: e.board?.id }));
    for (const it of await shownOf(still.map(e => ({ ...listedAs(e, self, e.by), mayRemove: e.by === self, cut: e.cut, mayEdit: e.by === self && !e.cut })), {})) {
      const [kind, id] = [of.get(it.ref) ?? "public", it.board?.id ?? it.by];
      (parts.get(`${kind} ${id}`) ?? parts.set(`${kind} ${id}`, { kind, id, name: it.board?.name ?? null, items: [] }).get(`${kind} ${id}`)).items.push(it);
    }
    return parts;
  }
  const frontSaw = (st, ks) => {
    const save = async () => {
      (st.saving = null), (st.savedAt = performance.now());
      const { spread } = await ctx.require("media-catalog");
      const all = [...st.parts.values()].flatMap(p => p.items.map(it => ({ ...it, place: p.kind })));
      if (!st.over && (await me())) await (await ctx.require("yours")).front.saw(spread(all, it => it.board?.id ?? it.by, 40), { kinds: ks, gone: () => true });
    };
    st.saving ??= setTimeout(() => ctx.background("items: Home kept", save()), Math.max(2000, st.savedAt + 60000 - performance.now()));
  };

  Object.assign(our, { front });
};
