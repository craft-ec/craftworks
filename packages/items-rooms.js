// WHERE ITEMS ARE KEPT, a part of `items` (packages/items.js): a space's board room (its members' table and its public
// one as one), a public space read from outside, and a person's profile, each opened once a page.
export const start = async ctx => async our => {
  const { spaceIdOf, content, space, index, TAIL, signals, kinds, TOP, domainOf, listPublic, fire } = our;

  // ROOMS, opened once per page: a board's, a person's profile tail.
  const rooms = new Map();
  const roomsHere = new Map(); // those open now
  const roomNow = key => roomsHere.get(key);
  const opened = (key, make) => {
    if (!rooms.has(key)) {
      const p = make().then(r => (r.onChange(fire), roomsHere.set(key, r), r));
      ctx.optional("items: p", p, () => rooms.delete(key));
      rooms.set(key, p);
    }
    return rooms.get(key);
  };
  // ANY CONTAINER's ROOM (a channel, a conversation — `content`'s): opened ONCE a page, as a space's is — the one opener
  // every app reads and writes through (10-22: Chat and Activity each opened their own, a fresh room every time).
  const roomOf = c => opened(`c:${c.id}`, () => content.in(c, { paged: true }));
  // The spaces this person is in that have a Board (an app of the space, added by its owner or admins: `roles`).
  const roles = await ctx.require("roles");
  // A space's board room is its place for every item `posts` keeps — posts, videos, captions — so any app on it opens
  // the place (a space with Video and no Board still takes videos).
  const PLACE_APPS = ["board", "video", "audio", "caption", "note", "drive", "image", "book", "chat", "form", "blog", "wiki", "vote", "docs", "sheets", "slides", "bookmarks"];
  const boards = async () => {
    const all = await space.mine.strict();
    // Its apps once its acts are read (before, a space shows the default apps: a Chat-only space would open a board).
    // A space whose rules do not read here is not a board here — said, never dropped silently.
    const on = await Promise.all(all.map(sp => roles.of.strict(sp).then(async r => (await r.settled, r.apps().some(a => PLACE_APPS.includes(a))), e => (ctx.failed("posts", e, `${sp.name ?? sp.id.slice(0, 8)}: its rules do not read (${e?.message ?? e})`), false))));
    return all.filter((_, i) => on[i]);
  };
  // The SPACE ID an item reference names (`space:<id>/…`), null for a person's item.
  const boardOf = async x => {
    const id = spaceIdOf(x) ?? x;
    return (await boards()).find(s => s.id === id) ?? null;
  };
  // WHY a space is not a place here — said, never a bare "not in it": not among this person's spaces, or its apps show
  // none that keeps items.
  const notInBoard = async x => {
    const id = spaceIdOf(x) ?? x;
    const sp = (await space.mine.strict()).find(s => s.id === id);
    if (!sp) return new Error("you are not in that board's space");
    const r = await roles.of.strict(sp);
    await r.settled;
    return new Error(`${space.shown(sp)} shows ${r.apps().join(", ") || "no apps"}: none keeps items here`);
  };
  // A BOARD's room: its two tables as one — the SEALED board (members read) and the PUBLIC board (anyone reads). What
  // is public follows the board's setting NOW, not when something was written: each person's items (posts, comments,
  // votes) live in the sealed table, and while the board reads in public their copy is in the public table too — put
  // there by their own page (`sync`: only an author's own feed can carry their items, so the author's page copies
  // them), taken out again when the board goes private. Outside (`desc`: not a member): the public board alone.
  // A public copy's files carry the key they have NOW (a file re-keyed: the copy follows; readers outside the space read
  // the reference alone).
  async function currentKeys(v) {
    let it;
    try {
      it = JSON.parse(v);
    } catch {
      return v;
    }
    if (!Array.isArray(it?.files) || !it.files.length) return v;
    const files = await ctx.require("files");
    return JSON.stringify({ ...it, files: await Promise.all(it.files.map(f => ctx.optional("items: files.current", files.current(f), () => f))) });
  }
  // A DOMAIN's read setting in a space: its own (`text`, `video`, `caption` …: content decides, whatever app shows it),
  // else the space's.
  const domainReads = (r, domain) => r.readsAnyone(domain);
  // Whether an item of `kind` is public in a space now.
  async function publicIn(sp, kind) {
    const r = await roles.of.strict(sp);
    await r.settled;
    return domainReads(r, kinds.policyDomain(kind));
  }
  // (A space's PLACE: its board room — the same for every kind.)
  const boardRoom = sp =>
    opened(`space:${sp.id}`, async () => {
      // PAGED (phase 3): what a list shows is read by its TIME WINDOW; a thread opened reads the place whole.
      const t0 = performance.now();
      const took = (what, p) => p.then(v => ((t[what] = Math.round(performance.now() - t0)), v));
      const t = {};
      const [a, b, r] = await Promise.all([took("board", content.in(space.board(sp), { paged: true })), took("public board", content.in(space.board(sp, { pub: true }), { paged: true, extra: our.outsideSource(sp, roles.of(sp)) })), took("roles", roles.of.strict(sp))]);
      if (performance.now() - t0 > 3000) ctx.log("posts", { what: `${sp.name}: its board opened slowly — ${Object.entries(t).map(([k, v]) => `${k} ${v} ms`).join(", ")}` });
      // PUBLIC is per item, by its own APP's setting now (a video: Videos'; a post: Board's) — what attaches to an item
      // (a comment, a vote, a subtitle) as that item is. Not bound to Board: a space's place holds every kind.
      const readsAnyone = domain => domainReads(r, domain);
      const rootsHere = new Map(); // item id → { kind, aud, in } (every author's, as listed)
      // (The members' row last: a public copy not yet taken back never says what its item is now.)
      const learnKinds = () => [...b.list(), ...a.list()].forEach(x => rootsHere.set(x.id, { kind: x.kind, aud: x.aud ?? null, in: x.in ?? null }));
      // WHAT ATTACHES TO AN ITEM FOLLOWS THAT ITEM (ARCHITECTURE §7): a comment, a vote, a section, a ballot is public
      // exactly when the ROOT item it is about, here, is — the root's own kind's domain AND the root's own audience (10-21:
      // the row's own `aud`, never set on a comment, made comments on a members-only item public). An item kept about
      // something ELSEWHERE (`in` a full reference: a team's subtitle) is its own root. A root not read yet: not public
      // yet (the next sync, once it is read, decides) — never guessed.
      const rootOf = (x, depth = 0) => {
        const about = TOP.has(x.kind) ? null : x.in ?? x.item ?? null;
        if (!about || String(about).includes("/")) return x;
        const up = rootsHere.get(about);
        if (!up || depth >= 8) return null;
        return rootOf(up, depth + 1);
      };
      const isPublic = x => {
        const root = rootOf(x);
        if (!root || root.aud === "members" || x.aud === "members") return false;
        return readsAnyone(kinds.of(root.kind) ? kinds.policyDomain(root.kind) : "text");
      };
      const pubOfValue = v => {
        try {
          return isPublic({ kind: "post", ...JSON.parse(v) });
        } catch {
          return false;
        }
      };
      const pubOfItem = it => isPublic(it);
      // A VIEW, its time or data (`signals.unnamed`): never copied where anyone reads who gave it (`tell`); a copy from
      // before 12-25 stays as it is.
      const unnamed = v => {
        try {
          const x = JSON.parse(v);
          return x.kind === "reaction" && signals.unnamed(x.emoji);
        } catch {
          return false;
        }
      };
      // THE SYNC: this person's rows — a public copy of each while ITS APP reads in public, none while it does not.
      let syncing = null;
      const sync = () =>
        (syncing ??= (async () => {
          await Promise.all([a.settled, b.settled]);
          // This person's own rows, whole, in both tables (the others' stay paged).
          await Promise.all([a.ownAll?.(), b.ownAll?.()]);
          const inA = new Map(a.own().map(x => [x.key, x.value]));
          const inB = new Map(b.own().map(x => [x.key, x.value]));
          learnKinds();
          // (What a row of theirs is about, not among what is read yet: read from its time on — a comment on an old post
          // was taken for one about nothing, and its public copy dropped.)
          const unread = [...inA.values()].map(v => rowAbout(v)).filter(x => x && !x.includes("/") && !rootsHere.has(x)).map(timeOf).filter(Boolean);
          if (unread.length) {
            const from = Math.min(...unread);
            await Promise.all([a.since?.(from), b.since?.(from)]);
            learnKinds();
          }
          for (const [k, v0] of inA) {
            if (pubOfValue(v0)) {
              if (unnamed(v0)) continue;
              const v = await currentKeys(v0);
              if (inB.get(k) !== v) await b.putOwn(k, v);
            } else if (inB.has(k)) await b.dropOwn(k);
          }
          // TAKEN BACK (a vote, a save, a reaction undone; a row deleted): its public copy goes too — the public table
          // mirrors this person's rows, never keeps one they no longer have (a save undone still counted, seen).
          for (const k of inB.keys()) if (!inA.has(k)) await b.dropOwn(k);
          // DISCOVER: each public row listed where readers find it (this device's public board of the space).
          const where = { w: sp.self, t: space.board(sp, { pub: true }).messages, sp: { id: sp.id, name: sp.name } };
          for (const [k, v] of inA) {
            if (!pubOfValue(v) || unnamed(v)) continue;
            let x;
            try {
              x = JSON.parse(v);
            } catch {
              continue;
            }
            const about = TOP.has(x.kind) ? k : x.kind === "reaction" ? x.item : x.in;
            if (!about || !x.at || x.meta?.unlisted) continue;
            await listPublic(`space:${sp.id}/${about}`, x, where).catch(e => ctx.failed("posts", e, `listing ${k} in Discover: ${e?.message ?? e}`));
          }
        })().finally(() => (syncing = null)));
      // SOMETHING HERE KEPT TO ITS MEMBERS SINCE (its author's change, as it arrives): this person's public rows about it
      // taken back then, never left until they next write — and what they kept of their own about it, in their profile.
      const wereOpen = new Set();
      const narrowed = () => {
        learnKinds();
        const shut = [];
        for (const [id, x] of rootsHere)
          if (isPublic({ id, ...x })) wereOpen.add(id);
          else if (wereOpen.delete(id)) shut.push(`space:${sp.id}/${id}`);
        if (shut.length) ctx.background("items: this person's own about it", our.settleSaid(shut));
        if (syncing) return;
        const pubs = b.own();
        if (!pubs.length) return;
        const about = x => (x && !x.includes("/") ? rootsHere.has(x) : false);
        if (pubs.some(x => about(rowAbout(x.value)) && !pubOfValue(x.value))) ctx.background("items: public copies taken back", sync());
      };
      a.onChange(narrowed);
      b.onChange(narrowed);
      const dedupe = (list, key) => {
        const seen = new Set();
        return list.filter(x => !seen.has(key(x)) && seen.add(key(x)));
      };
      const rooms = [a, b];
      return {
        list: () => (learnKinds(), dedupe([...a.list(), ...b.list()], x => x.id).map(x => ({ ...x, pub: pubOfItem(x) }))),
        // A vote in both tables is one vote.
        reactions: () => dedupe([...a.reactions(), ...b.reactions()], x => `${x.item}|${x.emoji}|${x.by}`),
        // (By its members' table: a public copy is also taken back when its item stops being public.)
        removedBy: id => a.removedBy(id),
        hides: id => a.hides(id),
        states: () => [a.state, b.state],
        mayRemove: it => a.mayRemove(it),
        mayEdit: it => a.mayEdit(it),
        mayAbout: (id, action) => a.mayAbout(id, action),
        mayPost: () => a.mayPost(),
        since: ms => Promise.all([a.since?.(ms), b.since?.(ms)]),
        loadAll: () => Promise.all([a.loadAll?.(), b.loadAll?.()]),
        // Every item held down to this time (`content`'s, of both tables); the next page of the one that holds least far.
        floor: () => Math.max(a.floor?.() ?? 0, b.floor?.() ?? 0),
        older: n => {
          const far = Math.max(a.floor?.() ?? 0, b.floor?.() ?? 0);
          return Promise.all([a, b].filter(x => (x.floor?.() ?? 0) === far).map(x => x.older?.(n)));
        },
        onChange: f => (a.onChange(f), b.onChange(f)),
        settled: Promise.all([a.settled, b.settled]),
        get state() {
          return ctx.least([a.state, b.state]);
        },
        sync,
        // This person's rows here kept about something ELSEWHERE (`in` a full reference), each its own root.
        elsewhere: async () => (await a.ownAll?.(), a.own().map(x => ({ id: x.key, about: rowAbout(x.value) })).filter(x => x.about?.includes("/")).map(x => ({ ...a.list().find(i => i.id === x.id), ...x })).filter(x => x.kind && x.kind !== "reaction" && x.aud !== "members")),
        post: async (kind, body, opts = {}) => {
          await Promise.all([a.settled, b.settled]);
          const id = await a.post(kind, body, opts);
          await sync();
          return id;
        },
        react: async (id, e, on, o) => (await Promise.all([a.settled, b.settled]), await sync(), await a.react(id, e, on, o), await sync()),
        edit: async (id, body) => (await sync(), await a.edit(id, body), await sync()),
        setFiles: async (id, files) => (await sync(), await a.setFiles(id, files), await sync()),
        editFull: async (id, body, o) => (await sync(), await a.edit(id, body, o), await sync()),
        history: id => a.history(id),
        // Out of both tables (an author's own; a moderator's hide, in each table it is listed in).
        remove: async id => {
          for (const x of rooms) if (x.list().some(it => it.id === id)) await x.remove(id);
        },
      };
    });
  // DISCOVER's POINTERS for these kinds since `since` (ms): only the months shown, only the items listed.
  const discovered = async (kinds_, since) => (await pointersIn(kinds_, index.monthsSince(since))).filter(p => (p.at ?? 0) >= since);
  async function pointersIn(kinds_, months) {
    const domains = [...new Set(kinds_.map(domainOf))];
    return pointersOf(kinds_, (await Promise.all(domains.map(d => index.discoverPointers(d, months)))).flat());
  }
  function pointersOf(kinds_, ps) {
    const seen = new Set();
    return ps.filter(p => p?.ref && kinds_.includes(p.kind) && !seen.has(p.ref) && seen.add(p.ref));
  }
  // THE SAME, WAITED FOR NO LONGER THAN A HINT (12-29: a month nobody listed anything in is not there, and the network looks
  // for it until it gives up, half a minute a list: a new app's Everyone page stood empty for over a minute). A list not
  // answered by then is as it last answered this page; `late`: one never has. Whoever went on without it is told (the
  // views' one signal) once it says anything new.
  const monthLists = new Map(); // "<domain> <month>" → { said: as it last answered | null, as, asked, p, left }
  function monthList(domain, month) {
    const key = `${domain} ${month}`;
    const l = monthLists.get(key) ?? { said: null, as: null, asked: 0, p: null, left: false };
    monthLists.set(key, l);
    if (l.p) return l;
    l.asked = performance.now();
    // (Strict: a list that did not answer has not said it is empty. It is asked again when a view reads again.)
    const read = index.discoverPointers.strict(domain, [month], { strict: true }).then(ps => {
      const as = JSON.stringify(ps);
      const tell = l.left && as !== l.as;
      Object.assign(l, { said: ps, as });
      return tell;
    });
    l.p = ctx.optional("items: a month's public list", read, () => false).then(tell => (Object.assign(l, { p: null, left: false }), tell && our.nodeDoor.dataChanged()));
    return l;
  }
  async function pointersSoon(kinds_, months) {
    const domains = [...new Set(kinds_.map(domainOf))];
    const lists = domains.flatMap(d => months.map(m => monthList(d, m)));
    const left = Math.max(0, ...lists.map(l => (l.p ? our.WAIT.hint - (performance.now() - l.asked) : 0)));
    await our.within(Promise.all(lists.map(l => l.p)), left);
    for (const l of lists) if (l.p) l.left = true;
    return { ps: pointersOf(kinds_, lists.flatMap(l => l.said ?? [])), late: lists.some(l => !l.said) };
  }
  // A PUBLIC SPACE read as its pointers name it — never every member: the room over exactly the writers of these items
  // and those who answered them (each item's own bag), and only those the space's roles count.

  // A public space's ROOM from outside: as its pointers name it (`ptrs`), or — none given — every member (`roles`).
  const outsideRoom = desc =>
    opened(`outside:${desc.id}`, () => content.in(space.board(desc, { outside: true }), { extra: our.outsideSource(desc) }).then(b => ({ ...b, get state() { return b.state; }, list: () => b.list().map(x => ({ ...x, pub: true })), mayRemove: () => false })));
  // A PROFILE's room: their public tail. YOURS also holds your PRIVATE posts (per post: "only you"), sealed in your
  // account's table `journal` — with their comments and votes, so nothing of them reaches the public tail.
  const JOURNAL = "journal";
  // WHAT A STORED ROW IS ABOUT (a comment's post, a caption's video, a vote's item), or null: it stands on its own.
  const rowAbout = value => {
    try {
      const v = JSON.parse(value);
      return TOP.has(v.kind) ? null : (v.in ?? v.item ?? null);
    } catch {
      return null;
    }
  };
  // When an item was made, by its id (`t` ‖ time in ms, base 36); 0: not such an id.
  const timeOf = id => parseInt(/^t([0-9a-z]{9})/.exec(id)?.[1] ?? "0", 36);
  // SOON: its newest posts read (a page), the rest of it still on its way — a feed's first posts wait for no more than
  // they show. `whole`: every row of it here. Anything that looks for something in it, or counts, asks `profileRoom`,
  // which waits for that (at most WAIT.hint, as every first read: then as held, its state said).
  // (`listed`: a public list names a post of theirs — `storage.publicTail`.)
  // (Opened before without that, by a card that names no posts of theirs: asked for now.)
  const profileSoon = async (did, { listed = false } = {}) => {
    const r = await profileOpened(did, listed);
    if (listed && r.state.s === "absent") await (await ctx.require("directory")).publicOf(did, TAIL, { lazy: true, listed });
    return r;
  };
  const profileOpened = (did, listed) =>
    opened(did, async () => {
      const acc = await space.account.strict();
      // YOUR PRIVATE posts (`journal`) asked for BESIDE the public ones, never after them (12-30, 238 ms an answer: someone
      // whose notes are all private waited 1.3 s for a public list with none of them in it).
      const mine = !!acc && did === acc.id;
      const privAsked = mine ? content.in({ kind: "journal", messages: JOURNAL, scope: acc }) : null;
      if (mine) ctx.optional("items: your private posts", privAsked, () => null);
      const pub = await content.in({ kind: "public", did, name: TAIL }, { paged: true, listed });
      // (Read whole once, when first asked for: never beside the first page, whose blocks would wait among its. One that
      // did not load is not kept: the next ask opens it again.)
      let whole = null;
      pub.whole = () => (whole ??= ctx.optional("items: a profile's newest posts", pub.settled, () => null).then(() => pub.loadAll()).catch(e => (rooms.delete(did), Promise.reject(e))));
      // Another's (or anyone's, for a guest): its public posts.
      if (!mine) return pub;
      // Its PRIVATE posts (`journal`) opened in the background: the public ones never wait on them; what needs them
      // (a private post, an item of theirs) waits for them.
      let priv = null;
      const privReady = privAsked.then(r => (priv = r));
      const changedHere = [];
      ctx.background("items: privReady.then", privReady.then(r => (r.onChange(() => changedHere.forEach(f => f())), changedHere.forEach(f => f()))));
      const isPrivate = id => !!priv?.list().some(x => x.id === id);
      const roomOf = async id => (await ctx.optional("items: privReady", privReady, () => null), isPrivate(id) ? priv : pub);
      const idIn = ref => String(ref ?? "").slice(String(ref ?? "").lastIndexOf("/") + 1);
      return {
        list: () => [...pub.list(), ...(priv?.list() ?? []).map(x => ({ ...x, private: true }))],
        reactions: () => [...pub.reactions(), ...(priv?.reactions() ?? [])],
        // (By the table it was in: an item made private leaves the public one, and is not gone.)
        removedBy: (id, { private: p = false } = {}) => (p ? priv?.removedBy(id) : pub.removedBy(id)) ?? null,
        mayRemove: it => it.by === acc.id,
        mayEdit: it => it.by === acc.id,
        onChange: f => (pub.onChange(f), changedHere.push(f)),
        settled: pub.settled,
        whole: pub.whole,
        floor: () => pub.floor(),
        older: n => pub.older(n),
        since: ms => pub.since(ms),
        // (Its public posts': what is shown first. Its private ones': `states`.)
        get state() {
          return pub.state;
        },
        isPrivate: ref => isPrivate(idIn(ref)),
        // Its private posts read (before deciding whether something about one is private).
        whenPrivate: () => ctx.background("items: privReady", privReady),
        // The read states of its two tables (public; private: none until it is opened).
        states: () => [pub.state, priv?.state],
        post: async (kind, body, opts = {}) => (opts.private ? await privReady : TOP.has(kind) ? pub : await roomOf(idIn(opts.in))).post(kind, body, opts),
        react: async (item, e, on, o) => (await roomOf(idIn(item))).react(item, e, on, o),
        remove: async id => (await roomOf(id)).remove(id),
        edit: async (id, body) => (await roomOf(id)).edit(id, body),
        setFiles: async (id, files) => (await roomOf(id)).setFiles(id, files),
        editFull: async (id, body, o) => (await roomOf(id)).edit(id, body, o),
        history: async id => (await roomOf(id)).history(id),
        // MADE PRIVATE or PUBLIC, the same item: its row moved between this person's public posts and their private
        // ones under its OWN id (what attaches to it, saves and links still find it — 10-21: a move made it a new item).
        setPrivate: async (id, on) => {
          await privReady;
          const from = isPrivate(id) ? priv : pub;
          const to = on ? priv : pub;
          if (from === to) return;
          const it = from.list().find(x => x.id === id);
          if (!it) throw new Error("that item is not yours here");
          await to.post(it.kind, it.body, { id, at: it.at, ...(it.title ? { title: it.title } : {}), ...(it.re ? { re: it.re } : {}), ...(it.in ? { in: it.in } : {}), files: it.files ?? [], meta: it.meta ?? null });
          await from.remove(id);
        },
        // THIS PERSON's ROWS ABOUT something (a comment, a caption, a vote), public and private: `{ key, about, private,
        // files, kind, at }` — and those MOVED between the two as they stand, under their own keys.
        said: async () => {
          await Promise.all([privReady, pub.settled]);
          await priv.settled;
          await Promise.all([pub.ownAll?.(), priv.ownAll?.()]);
          return [pub, priv].flatMap(r => r.own().map(x => ({ key: x.key, value: x.value, about: rowAbout(x.value), private: r === priv })).filter(x => x.about).map(({ value, ...x }) => ({ ...x, kind: JSON.parse(value).kind, files: JSON.parse(value).files ?? [], at: JSON.parse(value).at ?? null })));
        },
        moveSaid: async (keys, on) => {
          await privReady;
          const [from, to] = on ? [pub, priv] : [priv, pub];
          const rows = new Map(from.own().map(x => [x.key, x.value]));
          // (Put where it goes before it is taken from where it was: never in neither.)
          for (const k of keys)
            if (rows.has(k)) {
              await to.putOwn(k, rows.get(k));
              await from.dropOwn(k);
            }
        },
      };
    });
  const profileRoom = async (did, how = {}) => {
    const r = await profileSoon(did, how);
    await our.within(r.whole(), our.WAIT.hint);
    return r;
  };
  // Each read bounded: a silent profile shows as held, never waited on.
  // (`listed`: those of them a list, or an item's reference, names a post of.)
  const profiles = async (dids, { listed = [] } = {}) =>
    (await Promise.all([...new Set(dids)].map(d => ctx.optional("items: profileRoom", profileRoom(d, { listed: listed.includes(d) }), () => null)))).filter(Boolean);
  const profilesSoon = async (dids, how = {}) =>
    (await Promise.all([...new Set(dids)].map(d => ctx.optional("items: profileRoom", profileSoon(d, how).then(async r => (await our.within(r.settled, our.WAIT.hint), r)), () => null)))).filter(Boolean);
  // AN ITEM's LIST IS ASKED FOR ONLY WHERE IT WAS MADE: every public item has one, made with it (`submit`); one "only you"
  // has none (onlyabrak, 2027-01-02: never ask for what was never put, the network cannot tell it from what is late).
  const NONE = { from: [], tally: [], more: false };
  async function aboutOf(ref, how) {
    if (!String(ref).startsWith("space:") && whereOf(ref) === (await our.me())) {
      const mine = await profileRoom(whereOf(ref));
      await mine.whenPrivate?.();
      if (mine.isPrivate?.(ref)) return NONE;
    }
    return index.about(ref, how);
  }
  const pointersTo = async ref => (await aboutOf(ref)).from;
  // WHAT OTHERS SAID OF WHAT IS SHOWN NEVER HOLDS IT UP: an item's list (`index.about`), and each person who answered, waited
  // for a moment; one slower is gone on without, and what asked is read again once it is here. (12-30, live v523, Video: one
  // film's list of who answered it took 50 s, and every film waited for it.)
  const slow = new Set(); // (gone on without already: hardly waited for a second time)
  const inTime = (key, p, most, none, any) =>
    our.within(p, slow.has(key) ? 100 : most, null).then(x => {
      if (x) return x;
      if (!slow.has(key)) slow.add(key), ctx.background("items: what others said, slow to come", p.then(x => any(x) && our.nodeDoor.dataChanged()).finally(() => slow.delete(key)));
      return none;
    });
  const aboutSoon = (ref, how) => inTime(ref, aboutOf(ref, how), our.WAIT.hint, NONE, x => x.from.length || x.tally.length);
  const profilesInTime = async dids => {
    const got = await Promise.all([...new Set(dids)].map(d => inTime(d, profiles([d]), 2 * our.WAIT.hint, [], ([r]) => r && (r.list().length || r.reactions().length))));
    return got.flat();
  };
  const idOf = ref => ref.slice(ref.lastIndexOf("/") + 1);
  const whereOf = ref => ref.slice(0, ref.lastIndexOf("/"));

  Object.assign(our, {
    roomNow, roomOf, roles, boards, boardOf, notInBoard, domainReads, publicIn, boardRoom, discovered, pointersIn, pointersSoon,
    outsideRoom, timeOf, profileSoon, profileRoom, profiles, profilesSoon, profilesInTime, aboutOf, aboutSoon, pointersTo, idOf, whereOf,
  });
};
