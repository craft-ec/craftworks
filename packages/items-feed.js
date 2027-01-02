// THE ONE FEED, a part of `items` (packages/items.js): its source, the places that source covers, how far back it goes, and
// what is shown of it.
export const start = async ctx => our => {
  const {
    spaceIdOf, tagsOf, normalTags, itemRef, edge, space, kinds: K, index, Fault, dated, kindsFor, me, following,
    followedSpaces, boards, boardOf, boardRoom, pointersIn, pointersSoon, profileRoom, profilesSoon, whereOf, sinceOf, nodeDoor,
    within, WAIT, roomItems, profilePosts, sorter, publicSpace, outsideOf, publicSpaces, spacesSoon, pointedPosts,
    namedPosts, moderators,
  } = our;

  // HOW MUCH: a `count` (New: the newest so many, whenever made), or a WINDOW, bounded unless asked for "all": New the last
  // 30 days, a rank the last week.
  // TAGS: an item's own (its author's: `meta.tags`, lowercase) — what it is, for everyone.
  // THE ONE RULE of what a person's settings hide, by its content rating (`kinds.ratingOf`): Adult unless they chose to see it
  // (`edge.prefs` "nsfw"), Mature only where they chose not to ("mature": "hide"); their own always shown. Every list, page,
  // player and the bell ask this: → the rating it is hidden for, or null. Before any of it, and for everyone: "removed", one a
  // moderator confirmed a report of (`moderators`); its uploader still sees it, and is told.
  async function rule() {
    const [prefs, self] = await Promise.all([edge.prefs(), me()]);
    return it => {
      if (moderators.hidden(it.ref) && !(self && it.by === self)) return "removed";
      const r = K.ratingOf(it);
      return r && !(self && it.by === self) && (r === "adult" ? !prefs.get("nsfw") : prefs.get("mature") === "hide") ? r : null;
    };
  }
  // What a list shows of what it read: its TAG (`where.tag`), and what this person's settings show. `hid`: given what they
  // hide of it, so a list can say so.
  async function shownOf(out, where, hid = null) {
    const covers = await rule();
    // A tag its author put, or others did (the tag signal).
    const its = where.tag ? out.filter(p => tagsOf(p).includes(where.tag) || !!p.counts?.tag?.[where.tag]) : out;
    // (Removed for everyone: left out, and not among what their settings hide.)
    return its.filter(p => {
      const why = covers(p);
      if (why && why !== "removed") hid?.push(p);
      return !why;
    });
  }
  // THE ONE FEED (owner 10-20: "all app and capability need to use the single feed for all"): a feed is a history of
  // items composed from its SOURCE — what it covers, nothing else; reading, what is shown (the moderation lists this
  // person applies, content ratings, a tag), the window and the order are this one pipeline for every feed of every app.
  //   { home }              the global public items (what public spaces and people list)
  //   { refs }              these items, by reference (a catalog's page), where this person may open them
  //   { open }              those, and this person's own feed: all they may open (Audio's and Video's Home)
  //   { space: id | desc }  a space's: its tables where this person is a member (its audiences' too), else its public
  //   { person: did }       a person's personal space (yours: your private items too)
  //   { yours }             your items: your personal space's, and what you wrote in the spaces you are in
  //   { following }         who and what you follow (people's personal spaces, spaces' public, your tags' public lists)
  //   { friends }           your friends' personal spaces
  //   { saved }             what you saved, of these kinds: ALL of it, whenever it was made, the latest saved first
  //   { shared }   what is shared with you (`share`'s groups)
  //   { tagged: tag }       a tag's own public list alone (`tags`: a row of its newest)
  //   { feed }              your spaces, whom you follow, your friends, yourself (a person's home stream)
  // (One order over them all is `feed`'s; a few from EACH of them, a part each: `front`.)
  // (Before: each place its own path, and the moderation lists applied to Discover alone — a post hidden still showed
  // in a space; a space's public post on its board and not in the public feed, 10-20.)
  // Whether the place an item is in has not answered yet: "not found" there says nothing.
  async function placeUnread(ref) {
    if (!spaceIdOf(ref)) return (await profileRoom(whereOf(ref))).state?.s === "unknown";
    return !(await boardOf(ref)) && (await publicSpaces()).state?.s === "unknown";
  }
  const lateOnes = new Set(); // places given up waiting for, each told of once it is read
  const lateTold = (id, p) => {
    if (lateOnes.has(id)) return;
    lateOnes.add(id);
    // (Told only when it answered: one that failed is read again as any other, never in a loop from here.)
    ctx.background("items: a slow place read", p.then(x => (lateOnes.delete(id), x.state?.s !== "unknown" && nodeDoor.dataChanged())));
  };
  // (`soon`: what is here first is given while the rest arrives — `profilePosts`; a rank waits for its votes.)
  async function fromSource(src, kinds, since, { soon = false, known = soon, tag = null, withVotes = true, partly = false } = {}) {
    // (A board read within the feed's window: what a list shows is that span of the place, never all of it.)
    // (A place still arriving marks what is read so: `arriving`, kept through the merge.)
    // (A place whose read FAILED keeps its state — `ctx.total`: a not-yet one unknown, still arriving, never an answered
    // none; 10-24, fx: a newcomer's first read of a space drew "no posts", the fault swallowed into a plain empty list.)
    const placeItems = ctx.total("items: a space's items", () => [], sp => roomItems(sp, kinds, since));
    // (ONE SLOW PLACE HOLDS UP NO OTHER: after a while the rest is given without it, still arriving, and read again when it
    // comes. 12-30, live: three lost pieces of one space's public list, and Drive was "Opening…" for two minutes.)
    const inTime = sp => {
      const p = placeItems(sp);
      // (Known to be slow already: not waited for a second time.)
      return within(p, lateOnes.has(sp.id) ? 100 : WAIT.show, null).then(x => x ?? (lateTold(sp.id, p), ctx.stated([], { s: "unknown", why: "one of its places is slow to answer" })));
    };
    const boardsOf = sps => Promise.all(sps.map(sps.length > 1 ? inTime : placeItems)).then(parts => ctx.stated(parts.flat(), ctx.least(parts.map(x => x.state))));
    if (src.refs) return namedPosts(src.refs, kinds);
    if (src.yours) {
      const listed = await our.yoursListed(kinds, since, { partly });
      if (listed) return listed;
    }
    if (src.saved) {
      const refs = await (await ctx.require("actions")).saved();
      let waiting = 0; // (those whose place has not answered yet: the list still arriving, never "not saved")
      const got = await Promise.all(refs.map(ref => ctx.optional("items: saved", async () => {
        try {
          const it = await our.get(ref, { outside: await outsideOf(ref) });
          if (!it && (await placeUnread(ref))) waiting += 1;
          return it;
        } catch (e) {
          if (e?.kind !== "not-yet" && e?.kind !== "transient") throw e;
          waiting += 1;
          return null;
        }
      }, () => null)));
      const mine = got.filter(it => it && kinds.includes(it.kind));
      return ctx.stated(mine, waiting ? { s: "unknown", why: `${waiting} saved item(s) not read yet` } : { s: mine.length ? "present" : "absent" });
    }
    const { rooms: sps, dids, pointed, by, tags } = await placesOfFeed(src, tag);
    // (The public lists, or one place alone, fail as themselves; a followed space that does not read leaves the rest shown.)
    const alone = !sps.length && !dids.length && pointed.length === 1;
    const [tagged, inRooms, listed, inProfiles] = await Promise.all([
      tags.length ? taggedSince(tags, kinds, since) : [],
      boardsOf(sps),
      Promise.all(pointed.map(d => (alone || d === null ? pointedPosts(kinds, since, { space: d, soon, known, withVotes }) : ctx.optional("items: pointedPosts", pointedPosts(kinds, since, { space: d, soon, known, withVotes }), () => [])))).then(x => ctx.stated(x.flat(), ctx.least(x.map(y => y.state).filter(Boolean)))),
      dids.length ? profilePosts(dids, [], kinds, since, { soon, withVotes }) : [],
    ]);
    // (A tag's last: the same item from its own place comes with its votes.)
    const all = [...listed, ...inProfiles, ...inRooms, ...tagged];
    if (src.yours) all.push(...(await ctx.optional("items: your list", our.yoursUnread(kinds, since, all), () => [])));
    const out = ctx.stated(by ? all.filter(p => p.by === by) : all, sps.length ? inRooms.state : soon && !all.length ? inProfiles.state : null);
    // (Any of them not answered yet: what is missing may still come, so nothing older is read in its place.)
    out.arriving = [inRooms, listed, inProfiles].some(x => x.state?.s === "unknown");
    if (tagged.length) {
      const own = new Set([...listed, ...inProfiles, ...inRooms].map(p => p.ref));
      out.bare = new Set(tagged.map(p => p.ref).filter(r => !own.has(r)));
    }
    return out;
  }
  // WHERE A FEED's ITEMS ARE, by its source: the spaces this person is in (`rooms`: read as members), people's profiles
  // (`dids`), and the public lists (`pointed`: null, all of them; a space's description, what that space has in public).
  // `by`: only that person's. (The one answer, for reading them and for finding how far back a number of them goes.)
  // (`tags`: the public lists of these tags, read too — a tag asked of everything public, and those this person follows.)
  async function placesOfFeed(src, tag = null) {
    const at = (o = {}) => ({ rooms: [], dids: [], pointed: [], by: null, tags: [], ...o });
    if (tag && (src.home || src.open)) return { ...(await placesOfFeed(src)), tags: [tag] };
    if (src.tagged) return at({ tags: [src.tagged] });
    if (src.home) return at({ pointed: [null] });
    const self = await me();
    // ALL THIS PERSON MAY OPEN: what is public, and their own feed (their items, their spaces', whom they follow). A guest
    // has the public alone. (One in both: once, as it is in public.)
    if (src.open) return self ? { ...(await placesOfFeed({ feed: true })), pointed: [null, ...(await followedSpaces())] } : at({ pointed: [null] });
    if (src.space) {
      const id = typeof src.space === "string" ? src.space : src.space.id;
      const sp = (await space.mine.strict()).find(x => x.id === id);
      if (sp && !src.outside) return at({ rooms: [sp, ...(await our.audienceGroups(sp))] });
      const desc = typeof src.space === "object" ? src.space : await publicSpace(id);
      if (!desc) throw new Error("you are not in that space, and it lists nothing in public");
      return at({ pointed: [desc] });
    }
    if (src.person) return at({ dids: [src.person] });
    if (src.yours) return at({ rooms: await boards(), dids: [self], by: self });
    if (src.shared) return at({ rooms: await (await ctx.require("share")).groups() });
    if (src.feed) {
      const [bs, ps, fs] = await Promise.all([boards(), following(), followedSpaces()]);
      return at({ rooms: bs, dids: [self, ...ps], pointed: fs });
    }
    const people = await edge.people();
    const dids = of => people.list(of).filter(d => d.startsWith("did:"));
    if (src.following) return at({ dids: dids("follow"), pointed: await followedSpaces(), tags: normalTags(((await edge.prefs()).get("tags") ?? []).join(" ")) });
    if (src.friends) return at({ dids: dids("friend") });
    throw new Error(`not a feed's source: ${JSON.stringify(src).slice(0, 80)}`);
  }
  // THE NEWEST `n` OF A FEED: how far back they go (`since`, ms; 0: these are all) and whether there are older ones. Each
  // place says what it holds and down to what time it holds EVERY item (its floor); what is newer than the highest floor is
  // known to be the newest. While that is fewer than `n`, the place whose floor it is reads its next page (a space's), or
  // the month before (the public lists') — no other place is read further, and nothing older than them is opened.
  // (`late`: a month of the public lists has not answered: what is known to be the newest so far, or, with none known,
  // what is held; `since` Infinity: nothing. Read again when it does.)
  // A TAG's PUBLIC LIST (`catalog`), read from its newest end and kept until something changes: its items as they are opened, and down to
  // what time all of them are here (its `floor`, as a place's). What is listed there falsely, or says the tag no more, is
  // not in it. (Two tags alike but for an accent share a list: each shows its own.)
  const tagLists = new Map(); // tag, kinds → { items, floor, older }
  addEventListener("craftworks:data", () => tagLists.clear());
  function tagList(tag, ks) {
    const key = `${tag}\n${ks.join()}`;
    const had = tagLists.get(key);
    if (had) return had;
    const l = { items: new Map(), floor: Infinity, next: null, reading: null };
    l.older = () => (l.reading ??= (async () => {
      if (!l.floor) return;
      const catalog = await ctx.require("catalog");
      const [page, known] = await Promise.all([catalog.read.strict("tag", [tag], { kinds: ks, n: 40, from: l.next }), catalog.known()]);
      for (const it of page.items) if (tagsOf(it).includes(tag)) l.items.set(it.ref, it);
      l.next = page.next;
      // (Whom this person knows comes first there, whenever it was made: the others say how far back it goes. Nothing in
      // what was opened: made-up entries, not looked past.)
      const others = page.items.filter(it => !known.some(k => it.ref.startsWith(`${k}/`)));
      l.floor = page.next && page.items.length ? Math.min(...(others.length ? others : page.items).map(it => it.at)) : 0;
    })().finally(() => (l.reading = null)));
    tagLists.set(key, l);
    return l;
  }
  // …and those of them made since then. (One that does not answer leaves the rest shown.)
  const taggedSince = (tags, ks, since) =>
    Promise.all(tags.map(tag => ctx.optional("items: a tag's list", (async () => {
      const l = tagList(tag, ks);
      for (let i = 0; i < 5 && l.floor > since; i++) await l.older();
      return [...l.items.values()].filter(it => it.at >= since);
    })(), () => []))).then(x => x.flat());
  // Items found by such a list, with their votes and comments (a list opens an item without them): `list`'s own, few.
  async function withAnswers(list, bare, ks) {
    const mine = list.filter(p => bare.has(p.ref) && !spaceIdOf(p.ref));
    if (!mine.length) return list;
    const got = await ctx.optional("items: a tag's items' votes", profilePosts([...new Set(mine.map(p => whereOf(p.ref)))], [], ks, Math.min(...mine.map(p => p.at))), () => []);
    const by = new Map(got.map(p => [p.ref, p]));
    return Object.assign(list.map(p => (bare.has(p.ref) ? by.get(p.ref) ?? p : p)), list.state ? { state: list.state } : {});
  }
  async function spanOf(src, kinds, n, tag = null) {
    const { rooms: sps, dids, pointed, by, tags } = await placesOfFeed(src, tag);
    const mine = it => kinds.includes(it.kind) && !it.meta?.movedTo && (!by || it.by === by);
    // (The public lists' newest month asked for with the rest, and whose newest posts it names: joined below.)
    if (pointed.includes(null)) ctx.optional("items: this month's list", pointersIn(kinds, [index.monthOf()]).then(ps => profilesSoon(ps.sort((a, b) => dated(b.at) - dated(a.at)).slice(0, n).map(p => p.did).filter(d => String(d).startsWith("did:craftec:")), { listed: true })), () => null);
    const [rs, ps, open] = await Promise.all([
      Promise.all(sps.map(sp => ctx.optional("items: a space's items", boardRoom(sp).then(async r => (await r.settled, { r, sp })), () => null))).then(x => x.filter(Boolean)),
      profilesSoon(dids),
      pointed.length ? spacesSoon() : [],
    ]);
    if (by) await Promise.all(ps.map(r => r.whenPrivate?.()));
    // (A space's items as its room names them, a public item as its pointer does.)
    const places = [
      ...rs.map(({ r, sp }) => ({ floor: r.floor, older: () => r.older(50), items: () => r.list().filter(mine).map(it => [`space:${sp.id}/${it.id}`, it.at]) })),
      ...ps.map(r => ({ floor: r.floor, older: () => r.older(50), items: () => r.list().filter(it => mine(it) && !it.meta?.space).map(it => [itemRef(it.by, it.id), it.at]) })),
    ];
    for (const t of tags) {
      const l = tagList(t, kinds);
      places.push({ floor: () => l.floor, older: () => l.older().catch(e => ((l.floor = 0), tagLists.delete(`${t}\n${kinds.join()}`), ctx.failed("posts", e, `#${t}: its list not read`))), items: () => [...l.items.values()].map(it => [it.ref, it.at]) });
    }
    if (pointed.length) {
      const known = new Set(open.map(d => d.id));
      const all = pointed.includes(null);
      const only = new Set(pointed.filter(Boolean).map(d => d.id));
      const shows = p => (p.sp?.id && (known.has(p.sp.id) || only.has(p.sp.id)) ? all || only.has(p.sp.id) : all && typeof p.did === "string" && p.ref.startsWith(`${p.did}/`));
      let got = [];
      let back = 0; // months read
      let late = false;
      const nextOf = at => Array.from({ length: Math.min(index.monthsKept() - at, at && Math.max(3, at) || 1) }, (_, i) => index.monthBefore(index.monthOf(), at + i));
      places.push({
        floor: () => (back >= index.monthsKept() ? 0 : back ? Date.parse(`${index.monthBefore(index.monthOf(), back - 1)}-01`) : Infinity),
        late: () => late,
        // (This month, then three, then twice as many each time: a quiet network's empty months are not asked for one after another.)
        older: async () => {
          const next = nextOf(back);
          const now = await pointersSoon(kinds, next);
          // (Slow: the months before are asked for meanwhile, not after it: the next two steps, 01-02: from the fifth month on
          // there were two, and the second was asked for only after the first.)
          if ((late = now.late)) {
            const on = nextOf(back + next.length);
            return void ctx.background("items: the public lists' months before", pointersSoon(kinds, [...on, ...nextOf(back + next.length + on.length)]));
          }
          got = [...got, ...now.ps.filter(shows)];
          back += next.length;
        },
        items: () => got.map(p => [p.ref, p.at ?? 0]),
      });
    }
    for (let i = 0; ; i++) {
      const held = [...new Map(places.flatMap(p => p.items())).values()].map(dated).sort((a, b) => b - a);
      const floor = Math.max(0, ...places.map(p => p.floor()));
      const sure = held.filter(at => at >= floor);
      if (sure.length >= n) return { since: sure[n - 1], more: floor > 0 || held.length > n };
      if (!floor) return { since: 0, more: false };
      if (i >= 60) return { since: floor, more: true };
      const next = places.filter(p => p.floor() === floor);
      await Promise.all(next.map(p => p.older()));
      if (next.some(p => p.late?.())) return { since: sure.at(-1) ?? held.filter(Boolean)[Math.min(n, held.length) - 1] ?? Infinity, more: true, late: true };
      // (One that reads no further — its writers silent: what is held is shown, and more is asked for later.)
      if (Math.max(0, ...places.map(p => p.floor())) === floor && floor === Infinity) return { since: held.filter(Boolean).at(-1) ?? 0, more: true };
    }
  }

  // WHAT THIS PERSON SHOWS EVERYONE, while the public lists it is on are still looked for: theirs is known here already.
  async function ownPublic(shown, { kinds, ...how }) {
    if (!(await me())) return [];
    const mine = ctx.optional("items: yours meanwhile", feed({ yours: true }, { ...how, kinds, sort: "new" }), () => []);
    const there = new Set(shown.map(p => p.ref));
    return ((await within(mine, WAIT.hint)) ?? []).filter(p => (p.board ? p.pub : !p.private) && !there.has(p.ref));
  }

  // `count`: BY NUMBER (onlyabrak, 12-25: "would it be better if we paginated by number of post / item instead?"): the
  // newest `count` whenever they were made, only what holds them read (`spanOf`); a ranked feed is still its period's, the
  // first `count` of it. `withVotes: false`: for a place that shows neither votes nor comments (Home): nobody who answered
  // is read. The list's `state.more`: there are more (the feed bar asks for them as the end comes into view).
  async function feed(src = { home: true }, { kinds: kind = "post", sort = "hot", window = sort === "new" ? 30 : "week", by = "votes", tag = null, count = null, behind = false, withVotes = true, partly = false, hidden = false } = {}) {
    const kinds = kindsFor(kind);
    const home = !!src.open && !tag && !!count && sort === "new" && !!(await me());
    if (home && !behind) {
      const kept = await our.homeKept(kinds, count, () => feed(src, { kinds: kind, sort, window, by, count, behind: true, withVotes }));
      if (kept) return kept;
    }
    const t0 = performance.now();
    // ONE PIPELINE: each item once, in its window, as the moderation lists this person applies leave it, what their settings show, and a tag.
    const listsP = ctx.require("moderation").then(m => m.lists());
    ctx.optional("items: lists", listsP, () => null); // (awaited with what is read: a failure is said there)
    const seenSince = async (since, soon = false) => {
      if (since === Infinity) return { shown: [], arriving: true, bare: new Set(), hid: [] };
      const [read, lists] = await Promise.all([fromSource(src, kinds, since, { soon, known: true, tag, withVotes, partly }), listsP]);
      // NOTHING READ YET from a place still arriving: said as arriving (the view's "still arriving", drawn again when it
      // answers) — never "no posts" (R4; 10-22: a space's public post hidden for minutes on its first read).
      if (read?.state?.s === "unknown" && !read.length) throw new Fault("not-yet", "still arriving", { message: "its posts are still arriving" });
      const once = new Set();
      const kept = read.filter(p => p && !p.meta?.movedTo && !once.has(p.ref) && once.add(p.ref) && (since === 0 || dated(p.at) >= since) && !lists.flagged({ by: p.by, id: p.id, ref: p.ref, space: p.board?.id }));
      const hid = [];
      return { shown: await shownOf(kept, { tag }, hid), hid, state: read.state, arriving: !!read.arriving, bare: read.bare ?? new Set() };
    };
    // HOW MANY THEIR SETTINGS HIDE (`state.hidden`), and which, asked for (`hidden: true`: `state.hid`).
    const left = hid => (hid.length ? { hidden: hid.length, ...(hidden ? { hid } : {}) } : {});
    const slow = () => performance.now() - t0 > WAIT.hint && ctx.log("posts", { what: `the feed ${Object.keys(src).join("+")}: read slowly`, ms: Math.round(performance.now() - t0) });
    if (count && sort === "new" && !src.saved) {
      // (Some of them removed, hidden or without the tag: as many more looked at, a few times; then what there is.)
      for (let want = count, i = 0; ; want *= 2, i++) {
        const listed = src.yours && (await me()) ? await ctx.optional("items: your list", (await ctx.require("yours")).newest(kinds, want), () => null) : null;
        const { since, more, late = false } = listed && our.readBack(kinds) > listed.since ? listed : await spanOf(src, kinds, want, tag);
        const { shown, state, arriving, bare, hid } = await seenSince(since, true);
        if (shown.length < count && more && !arriving && !late && i < 4) continue;
        slow();
        const list = [...shown, ...(late && src.home ? await ownPublic(shown, { kinds, count, tag, withVotes }) : [])].sort(sorter("new"));
        if (home && !(late && !list.length)) our.homeSaw(kinds, list);
        // (Hidden among those shown: older ones are said with their own page.)
        const end = list.length > count ? dated(list[count - 1].at) : 0;
        return ctx.stated(withVotes ? await withAnswers(list.slice(0, count), bare, kinds) : list.slice(0, count), { ...left(hid.filter(p => dated(p.at) >= end)), ...((src.yours && state) || { s: late ? "unknown" : list.length ? "present" : "absent" }), more: (more && !(late && !list.length)) || list.length > count, arriving: arriving || late });
      }
    }
    // SAVED IS NOT A WINDOW OF A FEED (12-24: a track made over 30 days ago was saved, and never on Audio's Saved: each app
    // passed its feed's window and rank): everything saved, in the order it was saved, whatever the app asks.
    const { shown, state, bare, hid } = await seenSince(src.saved ? 0 : (sinceOf(window) ?? 0));
    slow();
    if (src.saved || src.refs) return ctx.stated(shown, state || hid.length ? { ...(state ?? { s: shown.length ? "present" : "absent" }), ...left(hid) } : state);
    const list = (await withAnswers(shown, bare, kinds)).sort(sorter(sort, by));
    if (count) return ctx.stated(list.slice(0, count), { ...((src.yours && state) || { s: list.length ? "present" : "absent" }), more: list.length > count, ...left(hid) });
    return src.yours ? ctx.stated(list, state && { ...state, ...left(hid) }) : hid.length ? ctx.stated(list, { s: list.length ? "present" : "absent", ...left(hid) }) : list;
  }
  // A LIST, as it was asked before the one feed (`where`, every app): the same feed, its source named the old way.
  function list(where = {}, sort = "hot", kind = "post", opts = {}) {
    const src = where.outside ? { space: where.outside, outside: true } : where.discover ? { home: true } : where.board ? { space: where.board } : where.feed ? { feed: true } : { person: where.by ?? null };
    return (src.person === null ? me().then(by => feed({ person: by }, { kinds: kind, sort, tag: where.tag, ...opts })) : feed(src, { kinds: kind, sort, tag: where.tag, ...opts }));
  }

  Object.assign(our, { rule, shownOf, feed, list });
};
