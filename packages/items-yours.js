// YOUR ITEMS, a part of `items` (packages/items.js): the list of them this person's account keeps, given at once while the
// places they are in are read behind it.
export const start = async ctx => our => {
  const {
    spaceIdOf, itemRef, space, TOP, me, roomNow, boards, boardOf, boardRoom, profileRoom, idOf, whereOf, scored,
    shape, nodeDoor, sorter, shownOf,
  } = our;

  // YOUR ITEMS FROM YOUR OWN LIST (`yours`): given at once, still arriving, while the places they are in are read behind it
  // — once a page as far back as asked; then the places themselves answer (with their votes and comments), and the list is
  // made to match them. Null: read the places (read already here, or the list does not hold all of these yet).
  const placesRead = new Map(); // kinds → { asked, done }: how far back (ms) they are being read, and are
  const readBack = ks => placesRead.get(ks.join())?.done ?? Infinity;
  // `partly`: for a page that says what is still arriving (`state`): the list not whole for one of these kinds, what it
  // does list is given meanwhile. (12-30, live: 12 of Drive's kinds had never been whole on an account with one silent
  // place, and Drive opened only once every space had answered, 25 to 59 s.)
  async function yoursListed(ks, since, { partly = false } = {}) {
    if (!(await me()) || readBack(ks) <= since) return null;
    const list = await ctx.require("yours");
    const whole = await ctx.optional("items: your list", list.held(ks, since), () => null);
    const some = whole || !partly ? [] : await ctx.optional("items: your list", list.some(ks, since), () => []);
    const held = whole ?? (some.length ? some : null);
    const it = placesRead.get(ks.join()) ?? { asked: Infinity, done: Infinity };
    placesRead.set(ks.join(), it);
    if (it.asked > since) {
      const before = it.asked;
      it.asked = since;
      it.read = ctx.background("items: your places read", readYours(list, ks, since).then(rooms => ((it.rooms = rooms), (it.done = Math.min(it.done, since)), held && nodeDoor.dataChanged()), e => ((it.asked = before), Promise.reject(e))));
    }
    if (!held) return null;
    const self = await me();
    return ctx.stated(
      held.map(e => listedAs(e, self)),
      { s: "unknown", why: "from your list: the places they are in are being read" },
    );
  }
  const listedAs = (e, self, by = self) => ({ ...shape({ ...e, id: idOf(e.ref), by }, e.ref, e.board ?? null), pub: !!e.pub, comments: 0, ...scored(e.ref, new Map(), self), mayRemove: true, mayEdit: !e.cut });
  // …and, once the places answer for themselves, those of a place that has NOT answered: listed still, never "none".
  const answered = r => r.states().every(st => ["present", "absent"].includes(st?.s));
  async function yoursUnread(ks, since, got) {
    const rooms = placesRead.get(ks.join())?.rooms;
    if (!rooms || ![...rooms.values()].some(r => !answered(r))) return [];
    const [self, held] = [await me(), await (await ctx.require("yours")).some(ks, since)];
    const here = new Set(got.map(p => p.ref));
    return held.filter(e => {
      const r = rooms.get(e.board?.id ?? null);
      return !here.has(e.ref) && r && !answered(r) && r.removedBy(idOf(e.ref), e) !== self;
    }).map(e => listedAs(e, self));
  }
  // ALL OF YOURS of these kinds, once the list is whole (what decides, never a part of them): null where it is not yet.
  async function yoursWhole(ks) {
    const list = await ctx.require("yours");
    const held = await list.held(ks, 0);
    if (held || !(await me())) return held;
    await yoursListed(ks, 0);
    await placesRead.get(ks.join())?.read;
    return list.held(ks, 0);
  }
  // What the list keeps of an item (null: not one of this person's own that stand alone).
  const yoursOf = (it, ref, board, self) => (it.by === self && TOP.has(it.kind) && !it.meta?.space && !it.meta?.movedTo ? { ...shape(it, ref, board), pub: !!it.pub } : null);
  async function readYours(list, ks, since) {
    const self = await me();
    const mine = await profileRoom(self);
    await Promise.all([mine.settled, mine.whenPrivate?.()]);
    const left = await space.left();
    const read = new Map();
    const sps = await boards();
    const there = await Promise.all(
      sps.map(async sp => {
        const r = await boardRoom(sp);
        await r.settled;
        await (since ? r.since(since) : r.loadAll());
        read.set(sp.id, r);
        if (!answered(r)) return [];
        return r.list().map(it => yoursOf(it, `space:${sp.id}/${it.id}`, { id: sp.id, name: sp.name }, self));
      }),
    );
    const own = answered(mine);
    const all = [...mine.list().map(it => yoursOf(it, itemRef(it.by, it.id), null, self)), ...there.flat()].filter(it => it && ks.includes(it.kind) && it.at >= since);
    // DROPPED ONLY WHERE IT WAS REMOVED: its place holds this person's deletion of it, or a pointer to where it moved, or
    // they left that space. Not found is not removed (12-25, live v472: every node had lost someone's posts, and the list,
    // the one record left of them, emptied itself).
    const gone = e => {
      const r = e.board ? read.get(e.board.id) : mine;
      const id = idOf(e.ref);
      return (e.board && left.has(e.board.id)) || r?.removedBy(id, e) === self || !!r?.list().find(it => it.id === id)?.meta?.movedTo;
    };
    await list.keep(all, { kinds: ks, since, whole: own && [...read.values()].every(answered), gone });
    return new Map([[null, mine], ...read]);
  }
  // ONE MADE OR CHANGED HERE, listed as its place now holds it (behind the write, never waited on); `gone`: removed.
  // (…and what it is browsed by, where it is public: `catalog`, written from that list.)
  const noteYours = (ref, gone = false) =>
    ctx.background("items: your list", (async () => {
      const self = await me();
      if (!self || typeof ref !== "string") return;
      const list = await ctx.require("yours");
      if (gone) return list.note(ref, null);
      const sp = spaceIdOf(ref) ? await boardOf(ref) : null;
      if (!sp && whereOf(ref) !== self) return;
      const room = await (sp ? boardRoom(sp) : profileRoom(self));
      if (!sp) await room.whenPrivate();
      const it = room.list().find(x => x.id === idOf(ref));
      // (Moved elsewhere: only a pointer is left here, so it leaves the list.)
      if (it) await list.note(ref, yoursOf(it, ref, sp ? { id: sp.id, name: sp.name } : null, self));
      (await ctx.require("catalog")).due();
    })());

  // ALL ONE MAY OPEN, FROM THE LIST KEPT OF IT (`yours.home`): what it held when last read, given at once and still arriving,
  // while the places are read behind it (12-25, 20 spaces, 310 ms an answer: 16.7 s before anything was shown). Then what
  // they hold is given — with it, while some have not answered, the kept ones nothing says are gone — and once they all
  // have, the feed is read as any other. Null: none kept, or read already.
  const homes = new Map(); // kinds → { read, last, whole, next, savedAt, saving }
  addEventListener("craftworks:auth", () => (homes.forEach(st => clearTimeout(st.saving)), homes.clear()));
  const homeOf = ks => homes.get(ks.join()) ?? homes.set(ks.join(), { read: null, last: null, whole: false, next: null, savedAt: -Infinity, saving: null }).get(ks.join());
  async function homeKept(ks, count, readNow) {
    const st = homeOf(ks);
    const self = await me();
    if (st.whole || !self) return null;
    const list = (await ctx.require("yours")).home;
    const [kept, lists] = await Promise.all([ctx.optional("items: the feed last shown", list.last(ks), () => []), ctx.require("moderation").then(m => m.lists())]);
    if (!kept.length) return null;
    const refs = x => x?.map(p => `${p.ref} ${p.edited ?? ""}`).join();
    st.read ??= readNow().then(
      out => {
        const moved = refs(st.last) !== refs(out);
        (st.read = null), (st.last = out), (st.whole = !out.state?.arriving);
        if (moved || st.whole) nodeDoor.dataChanged();
      },
      e => ((st.read = null), e?.kind === "not-yet" || Promise.reject(e)),
    );
    ctx.background("items: the feed's places", st.read);
    const now = st.last ?? [];
    const here = new Set(now.map(p => p.ref));
    const gone = homeGone(st.last ? await space.left() : new Set());
    const still = kept.filter(e => !here.has(e.ref) && !gone(e) && !lists.flagged({ by: e.by, id: idOf(e.ref), ref: e.ref, space: e.board?.id }));
    const old = still.map(e => ({ ...listedAs(e, self, e.by), mayRemove: e.by === self, mayEdit: e.by === self && !e.cut }));
    const all = [...now, ...(await shownOf(old, {}))].sort(sorter("new"));
    return ctx.stated(all.slice(0, count), { s: "unknown", why: "as it was last read: its places are being read", more: true, arriving: true });
  }
  // WHETHER A KEPT ONE IS GONE, by what its place, as far as it is read here, says of it: its maker's deletion, a moderator's
  // hide, a pointer to where it moved, or the space left. (Not found says nothing, as in `readYours`.)
  const homeGone = left => e => {
    if (e.board && left.has(e.board.id)) return true;
    const [r, id] = [e.board ? (roomNow(`space:${e.board.id}`) ?? roomNow(`outside:${e.board.id}`)) : roomNow(whereOf(e.ref)), idOf(e.ref)];
    return !!r && (r.removedBy?.(id, e) === e.by || !!r.hides?.(id) || !!r.list().find(it => it.id === id)?.meta?.movedTo);
  };
  // KEPT as it was read, a minute apart at most.
  const homeSaw = (ks, list) => {
    const st = homeOf(ks);
    st.next = [...list];
    const save = async () => {
      (st.saving = null), (st.savedAt = performance.now());
      const [y, left] = await Promise.all([ctx.require("yours"), space.left()]);
      if (homes.get(ks.join()) === st) await y.home.saw(st.next, { kinds: ks, gone: homeGone(left) });
    };
    st.saving ??= setTimeout(() => ctx.background("items: the feed kept", save()), Math.max(2000, st.savedAt + 60000 - performance.now()));
  };

  Object.assign(our, {
    readBack, yoursListed, listedAs, yoursUnread, yoursWhole, noteYours, homeKept, homeGone, homeSaw,
  });
};
