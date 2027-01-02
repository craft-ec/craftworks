// THE ITEMS OF A PLACE READ, a part of `items` (packages/items.js): a space's, with what outsiders said in it; people's
// profiles; the public spaces; and items by reference.
export const start = async ctx => async our => {
  const {
    spaceIdOf, itemRef, index, edge, space, TOP, me, following, circle, roles, boardOf, boardRoom, discovered, pointersSoon,
    outsideRoom, timeOf, profiles, profilesSoon, profilesInTime, aboutSoon, idOf, whereOf, tally, tallyIn, scored, signalPasses, postOf, shape,
  } = our;

  // A BOARD's posts: everything is in its one room (reactions keyed by the item's id).
  // WINDOWS a list is bounded by (phase 3: Top of today, of the week, of the month; Hot the week; New the month and
  // older on asking): what is read is that span of the place, never all of it. `all`: the place read whole.
  const WINDOW = { day: 86400e3, week: 7 * 86400e3, month: 30 * 86400e3 };
  const sinceOf = w => (w === "all" || w == null ? null : Date.now() - (typeof w === "number" ? w * 86400e3 : (WINDOW[w] ?? WINDOW.month)));
  // No bound here: every read under a list is bounded where it is read (`storage`: shown within WAIT.hint, merged
  // when it answers — the lists drawn again on `onChange`).
  const nodeDoor = await ctx.require("node");
  const { WAIT, within } = nodeDoor;
  const boardPosts = (sp, opts = {}) => boardPostsOf(sp, opts);
  // A SPACE's ITEMS — THE ONE READ (Home's and the space's own page, every feed): its one room (opened once a page), what
  // it already holds given AT ONCE, what is newer fetched behind it (drawn again when it lands — `craftworks:data`);
  // waited for only when it holds nothing yet. (10-22, live: Home drew a space's post at once, the space's own page
  // made it wait on a fresh load every time it opened — two reads of one room.)
  // `outside`: a space read from outside (not a member): its ONE outside room (`outsideRoom`, opened once a page, its
  // public writers) — the same read, never a fresh one per call.
  async function roomItems(sp, kinds, since, { outside = false } = {}) {
    const room = await (outside ? outsideRoom(sp) : boardRoom(sp));
    const fetched = ctx.background("items: a space's newer items", since ? (room.since?.(since) ?? Promise.resolve()) : (room.loadAll?.() ?? Promise.resolve()));
    if (!room.list().length) await fetched;
    return boardPostsOf(sp, { kinds, window: "held", room, outside });
  }
  async function boardPostsOf(sp, { outside = false, kinds = ["post"], window = "all", room = null } = {}) {
    const r = room ?? (await (outside ? outsideRoom(sp) : boardRoom(sp)));
    // `window: "held"`: what is read already (a caller read its own span: one item and what came after it).
    const since = window === "held" ? 0 : (sinceOf(window) ?? 0);
    if (!outside && window !== "held") {
      if (!since) await r.loadAll?.();
      else await r.since?.(since);
    }
    const [self, known] = [await me(), await circle()];
    const items = r.list();
    const votes = tally(r.reactions(), new Map(), since);
    // (Its OUTSIDERS' use, from the space's list: `outsideSource`.)
    const told = sources.get(sp.id)?.told();
    if (told?.size)
      for (const it of items) {
        const entries = kinds.includes(it.kind) && told.get(index.tallyAbout(`space:${sp.id}/${it.id}`));
        if (entries) tallyIn(votes, it.id, { tally: entries }, { since });
      }
    const counts = new Map();
    for (const it of items) if (it.kind === "comment" && it.at >= since) counts.set(postOf(it), (counts.get(postOf(it)) ?? 0) + 1);
    const out = items
      .filter(it => kinds.includes(it.kind))
      .map(it => ({ ...shape(it, `space:${sp.id}/${it.id}`, { id: sp.id, name: sp.name }), pub: it.pub, comments: counts.get(it.id) ?? 0, ...scored(it.id, votes, self, known), mayRemove: r.mayRemove(it), mayEdit: !!r.mayEdit?.(it) }));
    // ITS ROOM's READ STATE on what it gives (`ctx.stated`): still arriving is said with what it holds, never as all of it.
    return ctx.stated(out, r.state);
  }
  // OUTSIDERS' PART in a space (public participation): comments and votes by people not in it — kept in their own
  // profiles (only they write there), each pointed ONCE in the space's bag (`space:<id>`). Counted where the space's
  // policy lets them (`roles.mayWrite`, the one check: "anyone") and its acts have not banned them. Members' are its room's.
  // `room`: the room's items as read; returns the outsiders' comments (`post`: the room post's id) and reactions (`item`:
  // a room item's id, or an outsider's comment's ref).
  const spaceBag = sp => `space:${sp.id}`;
  // A SPACE's OUTSIDERS' items, for its public board room (`content`'s `extra`: one more source beside its members'
  // feeds — the room's one filter then applies: its policy, bans, hides). Each from its writer's own PROFILE (only they
  // write there: theirs, whatever it claims), named in the room by `~<did>~<id>`; what it answers named as the room does.
  const sources = new Map();
  // `rolesP` (a member's room): its rules. A space never open to anyone has no such list: none is asked for.
  const everPublic = r => r.isPublic() || r.acts("policy").some(a => ["anyone", "ask"].includes(a.who));
  function outsideSource(sp, rolesP = null) {
    if (sources.has(sp.id)) return sources.get(sp.id);
    const base = `space:${sp.id}/`;
    const local = ref => {
      const s = String(ref ?? "");
      if (s.startsWith(base)) return s.slice(base.length);
      const m = /^(did:craftec:[^/]+)\/(.+)$/.exec(s);
      return m ? `~${m[1]}~${m[2]}` : s;
    };
    let rooms = [];
    let told = new Map(); // an item's name in the tally → its entries
    const fns = [];
    const fire = () => fns.forEach(f => f());
    const seen = new Set();
    let loads = 0;
    const load = async () => {
      const { from: dids, tally: entries } = await index.about(spaceBag(sp), { show: true });
      told = Map.groupBy(entries, e => e.about);
      ctx.log("posts", { what: `${sp.name ?? sp.id.slice(0, 8)}: outsiders read (${++loads}) — ${dids.length} writer(s)` });
      rooms = await profiles(dids);
      for (const r of rooms) if (!seen.has(r)) seen.add(r), r.onChange(fire);
      fire();
    };
    let begun = false;
    const begin = () => {
      if (begun) return;
      begun = true;
      ctx.background("items: load", load());
      index.onChange?.(() => ctx.background("items: load", load()));
      // A writer new since: read when the node says the bag changed.
      ctx.background("items: index.watch", index.watch(spaceBag(sp), () => ctx.background("items: load", load())));
    };
    if (!rolesP) begin();
    else ctx.background("items: a space's rules", rolesP.then(async r => {
      const look = () => everPublic(r) && begin();
      r.onChange(look);
      await r.settled;
      look();
    }));
    const src = {
      items: () =>
        rooms.flatMap(r => [
          ...r
            .list()
            .filter(it => !it.private && (it.meta?.space === sp.id || String(it.in ?? "").startsWith(base)))
            .map(it => ({ ...it, id: `~${it.by}~${it.id}`, in: it.in ? local(it.in) : null, re: it.re ? local(it.re) : null, outsider: true })),
          ...r
            .reactions()
            .filter(x => String(x.item).startsWith(base))
            .map(x => ({ kind: "reaction", id: `~${x.by}~r~${x.item}~${x.emoji}`, item: local(x.item), emoji: x.emoji, by: x.by, at: x.at, ...(x.cred ? { meta: { cred: x.cred } } : {}), outsider: true })),
        ]),
      told: () => told,
      onChange: f => fns.push(f),
    };
    sources.set(sp.id, src);
    return src;
  }
  // This person's part in a space they are not in: pointed in its bag, once per page.
  async function pointToSpace(sp) {
    const self = await me();
    if (our.pointed.has(spaceBag(sp))) return;
    await index.pointAbout(spaceBag(sp), { from: self });
    our.pointed.add(spaceBag(sp));
  }

  // PROFILE posts: from their authors' tails; comments and votes from the tails known here (the reader's, whom they
  // follow, and whoever `readers` names).
  // `bags`: how much of each item's list is read (a feed: the first few bags, some thousand people; one item's page: all).
  // `only`: the one item asked for — no other's list is read.
  const LIST_BAGS = 4;
  // `withVotes: false`: the authors' profiles alone (a lens that shows no votes or comment counts: Notes, Drive).
  // `soon`: the FIRST time these are shown, what their authors' newest pages hold down to `since`, at once and still
  // arriving — the rest of them, whom this person follows and who answered are read behind it, then all of it is given.
  const answersAsked = new Set();
  const late = new WeakSet(); // rooms shown before they answered: what changes in them is told to every view
  const answersRead = new Set(); // authors and kinds read with their answers already
  async function profilePosts(authors, readers = [], kinds = ["post"], since = 0, { withVotes = true, soon = false, bags = LIST_BAGS, only = null, listed = false } = {}) {
    const self = await me();
    const key = [...authors, "|", ...kinds].join();
    if (soon && (!withVotes || !answersRead.has(key))) {
      // (One slow to open holds up nobody else's: what comes later says so, and the list is read again.)
      const opening = [...new Set(authors)].map(d => profilesSoon([d], { listed }).then(x => x[0] ?? null));
      const got = await Promise.all(opening.map(p => within(p, 2 * WAIT.hint)));
      const rs = got.filter(Boolean);
      const read = Promise.all(rs.map(r => r.since?.(since))).then(() => true);
      const here = (await within(read, WAIT.hint, false)) && got.every(r => r !== undefined && r?.state?.s !== "unknown");
      if (!here) {
        opening.forEach((p, i) => got[i] === undefined && ctx.background("items: a profile opened late", p.then(nodeDoor.dataChanged)));
        for (const r of rs) if (!late.has(r)) late.add(r), r.onChange(nodeDoor.dataChanged);
      }
      const done = () => (answersRead.add(key), nodeDoor.dataChanged());
      // (Without votes nothing is read behind them: no reaction, nobody else's profile.)
      if (withVotes && !answersAsked.has(key)) answersAsked.add(key), profilePosts(authors, readers, kinds, since).then(done, done);
      const of = new Set(authors);
      const out = rs.flatMap(r => r.list().filter(it => kinds.includes(it.kind) && of.has(it.by) && !it.meta?.space && it.at >= since));
      return ctx.stated(
        out.map(it => ({ ...shape(it, itemRef(it.by, it.id), null), comments: 0, ...scored(itemRef(it.by, it.id), new Map(), self), mayRemove: it.by === self, mayEdit: it.by === self })),
        !withVotes && here ? ctx.least(rs.map(r => r.state)) : { s: "unknown", why: "its newest posts: the rest, and what others said of them, still being read" },
      );
    }
    // Every profile opened ONCE (each bounded): the authors' among them — never a second wait on a slow one.
    // (…and the answers never hold up the items: `profilesInTime`, `aboutSoon`. One slow author no other's: said so.)
    const authorSet = new Set(authors);
    const slowOnes = new Set();
    const theirs = async d => {
      const p = profiles([d], { listed: listed ? [d] : [] });
      const x = only ? await p : await within(p, 2 * WAIT.hint, null);
      if (!x) slowOnes.add(d), ctx.background("items: a profile opened late", p.then(([r]) => r && nodeDoor.dataChanged()));
      return x?.[0] ?? null;
    };
    const others = withVotes ? profilesInTime([self, ...(await following()), ...readers].filter(d => d && !authorSet.has(d))) : [];
    const written = (await Promise.all([...authorSet].map(theirs))).filter(Boolean);
    let rs = [...written, ...(await others)];
    const abouts = new Map(); // a post's ref → what its list says (`index.about`)
    // EVERYONE WHO ANSWERED the posts listed (their comments, votes and replies live in their own profiles, pointed in
    // each post's bag — as its thread reads them): opened too, so a count is the thread's, not only the followed's.
    if (withVotes) {
      const listed = rs.flatMap(r => r.list().filter(it => kinds.includes(it.kind) && authorSet.has(it.by) && !it.meta?.space && it.at >= since).map(it => itemRef(it.by, it.id))).filter(ref => !only || ref === only);
      const held = new Set([...authors, self, ...(await following()), ...readers]);
      const more = [...new Set((await Promise.all([...new Set(listed)].map(async ref => (abouts.set(ref, await aboutSoon(ref, { bags })), abouts.get(ref).from)))).flat())].filter(d => !held.has(d));
      if (more.length) rs = [...rs, ...(await profilesInTime(more))];
    }
    const known = await circle();
    const votes = new Map();
    const counts = new Map();
    // What counts about an item: by its rule (`roles.mayWrite`: the one check, as in a space) — as it was when written.
    const posts = new Map(rs.flatMap(r => r.list().filter(it => TOP.has(it.kind)).map(it => [itemRef(it.by, it.id), it])));
    const counts_ = (ref, action, by, cred, at) => {
      const p = posts.get(ref);
      return !p || roles.mayWrite({ action, item: p, writer: by, cred, at: at ?? Infinity }) === true;
    };
    for (const r of rs) {
      tally(r.reactions().filter(x => signalPasses(x.emoji, action => counts_(x.item, action, x.by, x.cred, x.at))), votes, since);
      for (const it of r.list()) if (it.kind === "comment" && it.at >= since && counts_(postOf(it), "comment", it.by, it.meta?.cred, it.at)) counts.set(postOf(it), (counts.get(postOf(it)) ?? 0) + 1);
    }
    for (const [ref, x] of abouts) tallyIn(votes, ref, x, { since });
    const out = [];
    for (const r of rs)
      for (const it of r.list()) {
        // One made in a SPACE (an outsider's post there) is that space's: listed in its room, not here.
        if (!kinds.includes(it.kind) || !authorSet.has(it.by) || it.meta?.space) continue;
        const ref = itemRef(it.by, it.id);
        out.push({ ...shape(it, ref, null), comments: counts.get(ref) ?? 0, ...scored(ref, votes, self, known), mayRemove: it.by === self, mayEdit: it.by === self });
      }
    // (Whether each author's profile has answered: `ctx.stated`, as a space's items say it.)
    return ctx.stated(out, slowOnes.size ? { s: "unknown", why: "one of its people is slow to answer" } : ctx.least(written.map(r => r.state)));
  }

  // ONE public space's description (as Discover lists it), or null.
  // (`wait`, ms: a page about to say "not in that space" waits that long for a list still ARRIVING — a visitor opening a
  // shared link first thing was told so while the space's public acts were still being read, and never shown it after.)
  // (Read again by the one retry policy, `fault.attempt`: "not yet" until the list answers or the wait is over.)
  const publicSpace = async (id, { wait = 0 } = {}) => {
    const fault = await ctx.require("fault");
    const read = async n => {
      const list = await ctx.optional("items: publicSpaces", publicSpaces(), () => []);
      const found = list.find(d => d.id === id);
      if (!found && n * 500 < wait && !["present", "absent"].includes(list.state?.s)) throw new fault.Fault("not-yet", "the public spaces");
      if (!found && wait) seek(id, { decided: ["present", "absent"].includes(list.state?.s) });
      return found ?? null;
    };
    return fault.attempt("items", "the public spaces", read, { policy: { "not-yet": { tries: 1 + Math.ceil(wait / 500), wait: () => 500, report: "never" } } });
  };
  // NOT LISTED (YET), and the page open is that space's: looked for on, less and less often, while the page stays there and
  // this person is not in it. Listed, or the list answered whole where it had not: the page is shown again
  // (`craftworks:reopen`). (A new public space is listed by its owner's node, half a minute after it is made; a visitor
  // there before was told "for its members only" until they reloaded: 12-30.)
  let sought = null; // the space looked for
  function seek(id, { decided }) {
    const here = () => location.hash.includes(id);
    if (sought === id || !here()) return;
    sought = id;
    const look = async fault => {
      if (!here() || (await boardOf(id))) return false;
      const list = await ctx.optional("items: publicSpaces", publicSpaces(), () => []);
      // (Not under someone logging in: their dialog first.)
      const busy = document.querySelector(".auth-dialog, dialog[open]");
      if (!busy && (list.some(d => d.id === id) || (!decided && ["present", "absent"].includes(list.state?.s)))) return here();
      throw new fault.Fault("not-yet", "a space not listed yet");
    };
    ctx.background("items: a space not listed yet", ctx.require("fault")
      .then(fault => fault.attempt("items", "a space not listed yet", () => look(fault), { policy: { "not-yet": { tries: 1000, wait: n => Math.min(3000 * 1.2 ** n, 30000), report: "never" } } }))
      .finally(() => sought === id && (sought = null)) // (shown again, it may be looked for again)
      .then(found => found && dispatchEvent(new CustomEvent("craftworks:reopen"))));
  }
  // An item SEEN FROM OUTSIDE: its space's public description when this person is not in it (listed, else followed),
  // null when they are (or it is a person's) — what `get`, `list`, votes and comments are given as `outside`.
  async function outsideOf(ref) {
    ref = String(ref?.ref ?? ref);
    const id = spaceIdOf(ref);
    if (!id) return null;
    if (await boardOf(id)) return null;
    return (await publicSpace(id)) ?? (await edge.people()).about("follow", id);
  }
  // DISCOVER: the public spaces listed (their descriptions), each proved by its id (its owner), one per id.
  // LEFTOVERS (FOUNDATION.md §5): a listing whose space does not OPEN — its public acts unread, or none of them counts
  // (a space under keys nobody holds any more) — is left out, never shown as a space that opens nothing; how many,
  // reported once a page (`leftover`).
  // (Unread is left out NOW, never remembered: R4 — asked again, it is read again.)
  // OPENS: its public acts read (its roles from outside — `roles.ofPublic`, kept by roles and LIVE: an author learned
  // later, a departed writer's record arriving after its acts, counts as it comes) and any counted. Asked each time,
  // never kept: a "no" decided before its departed record arrived stayed "no" for the page (fx 10-16, a space whose
  // rules a dropped device wrote).
  const keyOps = new Map(); // a space's id → its public key operations, read from outside
  const opens = async d => {
    const pr = await (await ctx.require("roles")).ofPublic(d);
    const st = (await pr.decided?.()) ?? pr.state;
    if (st?.s === "unknown") throw new Error(`${d.id.slice(0, 8)}: its public acts not read yet`);
    // PUBLIC NOW (its acts, as `gov::is_public` reads them: anyone may read, join or ask) — never "it had public acts
    // once": a space made private again leaves the list (10-22).
    await pr.settled;
    if (!pr.isPublic()) return "not public now";
    // MIGRATED (owner 10-24: a space not moved onto BeeKEM is "hidden totally … won't even appear as open"): its key
    // operations hold a tree — a space with none (an MLS-era one nobody carried over) is not listed and does not open.
    // (Read from the writers its ACTS BAG lists — its creator, who writes the tree's root, is one; its writers bag is
    // a member's to read. Nothing unlisted is looked up.)
    const listed = await index.pointers(`acts ${d.id}`);
    // (A bag NOT READ is not EMPTY — R2: no writers read is "not migrated", 11-01 audit; not decided: undecided.)
    if (listed.state && listed.state.s !== "present" && listed.state.s !== "absent") throw new Error(`${d.id.slice(0, 8)}: its acts bag not read yet`);
    // (ONE VIEW a space, kept: a new one says DATA CHANGED as it takes its feeds in, and this list is made again on that
    // — made anew each time, it re-read itself about 6 times a second on every visitor's Discover, 12-24.)
    const ko = await ctx.cache(keyOps, d.id, async () => (await ctx.require("storage")).readOnly(space.tableOf(d, "pub-keyops")));
    await ko.add([...new Set(listed.map(p => p?.w).filter(w => typeof w === "string"))]);
    if (ko.state?.s === "unknown") throw new Error(`${d.id.slice(0, 8)}: its key operations not read yet`);
    return ko.rows().some(r => r.value) || `no tree: its key operations hold none (${ko.state?.s ?? "?"}, ${listed.length} writer(s) listed)`;
  };
  let leftoverSaid = false;
  // THE PUBLIC SPACES, ONE READ a page (10-22, owner: Discover read the public spaces again while the side panel's list
  // was already loaded): held (`ctx.held`) — given at once, made again behind it when what it reads changed.
  const publicSpaces = ctx.held(() => publicSpacesNow());
  // …not waited for by a list with people's posts to show: none of them while they are being read, said so, and what asked
  // is read again once they are. (Each is opened to tell whether it is still public: on a slow network, a minute.)
  let spacesTold = null;
  async function spacesSoon() {
    const asked = publicSpaces();
    const now = await within(asked, WAIT.hint);
    if (now) return now;
    spacesTold ??= ctx.background("items: the public spaces", asked.then(nodeDoor.dataChanged).finally(() => (spacesTold = null)));
    return ctx.stated([], { s: "unknown", why: "the public spaces are arriving" });
  }
  async function publicSpacesNow() {
    const seen = new Map();
    const [lists, listed] = await Promise.all([ctx.optional("items: lists", ctx.require("moderation").then(m => m.lists()), () => null), index.spaces()]);
    const candidates = [];
    for (const d of listed) {
      if (!d?.id || seen.has(d.id) || !d.governance?.owner) continue;
      if ((await space.owner(d)) !== d.governance.owner) continue;
      if (lists?.flagged({ space: d.id, by: d.governance.owner })) continue;
      seen.set(d.id, { id: d.id, name: String(d.name ?? "").slice(0, 100), kind: "server", governance: d.governance });
      candidates.push(seen.get(d.id));
    }
    // Each candidate PUBLIC or not — or NOT DECIDED YET (its public acts not read): left out for now, and the list said
    // to be still ARRIVING (`arriving`: drawn as read so far, read again — never "these are all": 10-22, a list of 0 drawn
    // beside the same list of 3, its spaces' acts still being read).
    const UNDECIDED = Symbol("undecided");
    // (Each one left out SAYS WHICH CHECK left it out — `opens`' reason, or what failed — in the `leftover` report: 12-18,
    // a fresh account's "2 of 7 … do not open" named neither the spaces nor why.)
    const ok = await Promise.all(candidates.map(d => opens(d).catch(e => (/not read yet/.test(String(e?.message)) ? UNDECIDED : ctx.optional("items: opens", Promise.reject(e), () => `failed: ${String(e?.message ?? e).slice(0, 120)}`)))));
    const shown = candidates.filter((_, i) => ok[i] === true);
    const undecided = ok.filter(x => x === UNDECIDED).length;
    ctx.stated(shown, undecided ? { s: "unknown", why: `${undecided} space(s) not decided yet` } : { s: shown.length ? "present" : "absent" });
    const hidden = candidates.length - shown.length - undecided;
    if (hidden && !leftoverSaid) {
      leftoverSaid = true;
      const which = candidates.flatMap((d, i) => (ok[i] === true || ok[i] === UNDECIDED ? [] : [{ space: d.id.slice(0, 12), why: String(ok[i]) }]));
      ctx.background("items: index.health", index.health({ k: "leftover", s: "spaces", why: `${hidden} of ${candidates.length} listed space(s) do not open: left out of Discover`, d: { hidden, of: candidates.length, which } }));
    }
    return shown;
  }

  // POSTS AS DISCOVER's BAGS LIST THEM: each public space's (only listed spaces, not flagged) read from its pointed
  // writers, each person's profile items from their own public tail. `space`: one space's only.
  async function pointedPosts(kinds_, since, { space: only = null, soon = false, known = soon, withVotes = true } = {}) {
    // (`known`: the public lists as they last answered here, one that never has said so (`late`), if `soon`; else waited for.)
    const now = known ? await pointersSoon(kinds_, index.monthsSince(since)) : null;
    const late = soon && !!now?.late;
    const ps = now && (soon || !now.late) ? now.ps.filter(p => (p.at ?? 0) >= since) : await discovered(kinds_, since);
    const open = only ? [only] : await (soon ? spacesSoon() : publicSpaces());
    const spaces = new Map(open.map(d => [d.id, d]));
    const bySpace = new Map();
    const dids = new Set();
    for (const p of ps) {
      if (p.sp?.id && spaces.has(p.sp.id)) (bySpace.get(p.sp.id) ?? bySpace.set(p.sp.id, []).get(p.sp.id)).push(p);
      else if (!only && typeof p.did === "string" && p.did.startsWith("did:craftec:") && p.ref.startsWith(`${p.did}/`)) dids.add(p.did);
    }
    const listedRefs = new Set(ps.map(p => p.ref));
    const [inSpaces, profile] = await Promise.all([
      Promise.all(
        [...bySpace].map(async ([id, ptrs]) =>
          // A space that does not read: SAID (never a silent empty list).
          // A space this person is IN: its ONE room (`boardRoom`, opened once a page — the space's own view reads the same
          // object, so what Home loaded shows there at once: 10-22, the same table opened twice, fetched twice). One they
          // are not in: the writers its pointers name.
          (async () => {
            const mine = await boardOf(id);
            return mine ? roomItems(mine, kinds_, since) : roomItems(spaces.get(id), kinds_, since, { outside: true });
          })().catch(e => (ctx.failed("posts", e, `Discover: ${spaces.get(id).name ?? id.slice(0, 8)} not read: ${e?.message ?? e}`), [])),
        ),
      ).then(x => ctx.stated(x.flat(), ctx.least(x.map(y => y.state).filter(Boolean)))),
      dids.size ? ctx.optional("items: profilePosts", profilePosts([...dids], [], kinds_, since, { soon, withVotes, listed: true }), () => []) : [],
    ]);
    // What a pointer claims is checked: only items there, of what was listed.
    ctx.log("posts", { what: `Discover: ${ps.length} pointer(s) — ${[...bySpace].map(([id, x]) => `${spaces.get(id).name ?? id.slice(0, 8)}: ${x.length}`).join(", ") || "no space"}; ${dids.size} profile(s); read ${inSpaces.length} space item(s), ${profile.length} profile item(s)` });
    return ctx.stated([...inSpaces, ...profile].filter(p => listedRefs.has(p.ref)), ctx.least([inSpaces.state, profile.state, open.state?.s === "unknown" ? open.state : null, late ? { s: "unknown", why: "a public list has not answered" } : null].filter(Boolean)));
  }

  // THESE ITEMS, by their references (a catalog's page: `catalog`): each place they are in read once — a space's from the
  // oldest of them on. (Without their votes and comments: those are each item's own bag, for its page.)
  async function namedPosts(refs, kinds_) {
    const want = new Set(refs);
    const [dids, bySpace] = [new Set(), new Map()];
    for (const ref of want) {
      const id = spaceIdOf(ref);
      if (!id) whereOf(ref).startsWith("did:craftec:") && dids.add(whereOf(ref));
      else bySpace.set(id, Math.min(bySpace.get(id) ?? Infinity, timeOf(idOf(ref))));
    }
    const parts = await Promise.all([
      // (One whose posts are still arriving says so: what is missing is not gone.)
      ...[...dids].map(async did => {
        const [r] = await profiles([did]);
        const st = r ? ctx.least(r.states?.() ?? [r.state]) : { s: "unknown", why: "a profile not read yet" };
        return ctx.stated(await profilePosts([did], [], kinds_, 0, { withVotes: false }), st);
      }),
      ...[...bySpace].map(async ([id, since]) => {
        const mine = await boardOf(id);
        const sp = mine ?? (await publicSpace(id));
        const unread = () => ctx.stated([], { s: "unknown", why: "a space not read yet" });
        // (A space not among the public ones: just made and not heard of yet, or closed since: which one is not known here.)
        return sp ? ctx.optional("items: a space's named items", roomItems(sp, kinds_, since, { outside: !mine }), unread) : unread();
      }),
    ]);
    return ctx.stated(parts.flat().filter(p => want.has(p.ref)), ctx.least(parts.map(x => x.state).filter(Boolean)));
  }

  Object.assign(our, {
    sinceOf, nodeDoor, WAIT, within, boardPosts, roomItems, boardPostsOf, spaceBag, outsideSource, pointToSpace,
    profilePosts, publicSpace, outsideOf, publicSpaces, spacesSoon, pointedPosts, namedPosts,
  });
};
