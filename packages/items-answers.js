// WHAT ANSWERS AN ITEM, a part of `items` (packages/items.js): comments and their thread, votes and other signals, views,
// and what is attached to it (a subtitle).
export const start = async ctx => our => {
  const {
    spaceIdOf, itemRef, index, space, signals, kinds, me, following, circle, roles, boardOf, notInBoard, boardRoom,
    outsideRoom, profileRoom, profiles, profilesInTime, aboutSoon, pointersTo, idOf, whereOf, tally, scored, signalPasses, postOf, shape,
    spaceBag, pointToSpace, outsideOf, get, placeOf, placeFiles,
  } = our;

  // THE THREAD: comments as a tree, best first (a reply whose parent is gone goes to the top).
  // ITS THREAD: its comments — and, an item moved here from elsewhere (`meta.was`), those written where it was.
  async function thread(ref, opts = {}) {
    const here = await threadHere(ref, opts);
    const it = (await ctx.optional("items: thread's item", get(ref, opts), () => null)) ?? null;
    const was = (it?.meta?.was ?? []).filter(w => typeof w === "string" && w !== ref).slice(-4);
    if (!was.length) return here;
    const before = await Promise.all(was.map(async w => ctx.optional("items: thread where it was", threadHere(w, { outside: await outsideOf(w) }), () => [])));
    return [...here, ...before.flat()];
  }
  async function threadHere(ref, { outside = null } = {}) {
    const [self, known] = [await me(), await circle()];
    const all = [];
    if (ref.startsWith("space:")) {
      const sp = outside ?? (await boardOf(ref));
      if (!sp) return [];
      const r = await (outside ? outsideRoom(sp) : boardRoom(sp));
      // A thread's comments are all made AFTER its post: the place read from the post's time on — complete, whatever
      // the list's window, and nothing older.
      if (!outside) await sinceItem(r, idOf(ref));
      const votes = tally(r.reactions());
      const post = idOf(ref);
      for (const it of r.list())
        if (it.kind === "comment" && postOf(it) === post)
          all.push({ ...it, ref: `space:${sp.id}/${it.id}`, parent: it.re === post ? ref : `space:${sp.id}/${it.re}`, ...scored(it.id, votes, self, known), followed: known.has(it.by), mayRemove: r.mayRemove(it), replies: [] });
    } else {
      // (Its maker's posts, then those who may have answered: each of them a moment at most, `profilesInTime`.)
      const [maker, others] = await Promise.all([profiles([whereOf(ref)]), Promise.all([following(), aboutSoon(ref)]).then(([f, a]) => profilesInTime([self, ...f, ...a.from].filter(d => d && d !== whereOf(ref))))]);
      const rs = [...maker, ...others];
      // The post's rule (`roles.mayWrite`): who may comment and vote on it, as it was when each was written (a rule made
      // later never takes back what it allowed) — what does not pass, not counted.
      const post = rs.flatMap(r => r.list()).find(it => itemRef(it.by, it.id) === ref) ?? null;
      const may = (action, by, cred, at) => !post || roles.mayWrite({ action, item: post, writer: by, cred, at: at ?? Infinity }) === true;
      const votes = new Map();
      for (const r of rs) tally(r.reactions().filter(x => x.item !== ref || signalPasses(x.emoji, action => may(action, x.by, x.cred, x.at))), votes);
      for (const r of rs)
        for (const it of r.list())
          if (it.kind === "comment" && postOf(it) === ref && may("comment", it.by, it.meta?.cred, it.at)) {
            const cref = itemRef(it.by, it.id);
            all.push({ ...it, ref: cref, parent: it.re, ...scored(cref, votes, self, known), followed: known.has(it.by), mayRemove: it.by === self, replies: [] });
          }
    }
    const byRef = new Map(all.map(c => [c.ref, c]));
    const top = [];
    for (const c of all) (c.parent !== ref && byRef.get(c.parent) ? byRef.get(c.parent).replies : top).push(c);
    const best = (a, b) => b.score - a.score || a.at - b.at;
    const order = cs => (cs.sort(best), cs.forEach(c => order(c.replies)), cs);
    return order(top);
  }

  // MAY THIS PERSON write about a profile item (comment, vote), by its rule (`roles.mayWrite`, the one check: its own,
  // else its author's policy now) — and the CREDENTIAL to cite where the rule names the author's friends or followers
  // (`roles.credToCite`): null where none is needed; refused, by name, where they may not.
  async function writeCred(ref, action) {
    const owner = whereOf(ref);
    const self = await me();
    if (!owner || owner === self) return null;
    const post = (await profileRoom(owner)).list().find(it => itemRef(it.by, it.id) === ref);
    if (!post) return null;
    await roles.personal(owner).ready;
    const cred = await roles.credToCite(post, action);
    // false: refused (null: a credential still being read — let it through; every reader checks it).
    if (roles.mayWrite({ action, item: post, writer: self, cred }) === false) throw new Error(`only ${(await ctx.require("directory")).shown(owner)} may ${action} here`);
    return cred;
  }
  // May this person comment or vote on item `it` (as `list`/`get` give it): the one check.
  async function mayWriteOn(it, action, { outside = null } = {}) {
    if (!it) return false;
    if (String(it.ref).startsWith("space:")) {
      const sp = await boardOf(it.ref);
      if (sp) return (await (await boardRoom(sp)).mayAbout?.(it.id, action)) ?? true;
      // Not in it: as the space's public policy says (anyone), unless banned there.
      if (!outside) return false;
      const pr = await roles.ofPublic.strict(outside);
      await pr.settled;
      const self = await me();
      return !pr.banned(self) && roles.mayWrite({ action, item: it, writer: self, r: pr }) === true;
    }
    return ctx.optional("items: writeCred", writeCred(it.ref, action).then(() => true), () => false);
  }

  // Something of this person's about someone's profile post: a pointer to them in its bag, once per page.
  const pointed = new Set();
  async function pointTo(ref) {
    const self = await me();
    if (ref.startsWith(`${self}/`) || pointed.has(ref)) return;
    await index.pointAbout(ref, { from: self });
    pointed.add(ref);
  }

  // `id`: its own, given by whoever sends it (`outbox`), so that sent again it is the same comment. Never another item's.
  const ID = /^t[0-9a-z]{9}[0-9a-f]{8}$/;
  const postAs = (room, id, body, opts) => {
    if (id && (!ID.test(id) || room.list().some(x => x.id === id && x.kind !== "comment"))) throw new Error("that id is not a new comment's");
    return room.post("comment", body, { ...opts, ...(id ? { id } : {}) });
  };
  async function comment(post, re, body, { files = [], outside = null, id = null } = {}) {
    if (!(await me())) throw space.loginNeeded();
    // Its files where the item it is about is, public exactly when that item is (what attaches follows its item).
    if (files?.length && !outside) {
      const at = await placeOf(post);
      if (!at.outside) files = await placeFiles(files, at.place, at.public, at.domain);
    }
    body = String(body ?? "").trim();
    if (!body && !files.length) throw new Error("a comment needs something in it");
    if (post.startsWith("space:")) {
      const sp = await boardOf(post);
      if (!sp) {
        // NOT IN IT (public participation): in this person's own profile, pointed in the space's bag.
        if (!outside || !(await mayWriteOn(await get(post, { outside }), "comment", { outside }))) throw new Error("only its members comment here");
        await postAs(await profileRoom(await me()), id, body, { re: re ?? post, in: post, files });
        await pointToSpace(outside);
        return;
      }
      const room = await boardRoom(sp);
      // Its post's rule (the one check): a credential cited where only its author's friends or followers comment.
      const it = room.list().find(x => x.id === idOf(post));
      const cred = it ? await roles.credToCite(it, "comment", await roles.of.strict(sp)) : null;
      await postAs(room, id, body, { re: idOf(re ?? post), in: idOf(post), files, ...(cred ? { meta: { cred } } : {}) });
      return;
    }
    const mine = await profileRoom(await me());
    // Its post's rule: the credential this person cites where only its author's friends or followers comment.
    const cred = await writeCred(post, "comment");
    await postAs(mine, id, body, { re: re ?? post, in: post, files, ...(cred ? { meta: { cred } } : {}) });
    // On a private post: private too, and no pointer anywhere.
    await mine.whenPrivate?.();
    if (!mine.isPrivate?.(post)) await pointTo(post);
  }

  // A SIGNAL (`signals`): this person's interaction with an item, set (or taken back) — the ONE writer of them all.
  // `value`: a vote's +1, −1 or 0; a many-signal's value (a tag) with `on`; else on/off. Kept where their vote is: the
  // item's space's room (a member; `post`: where a comment's are kept — its post's), their own profile pointed in the
  // space's bag (from outside a public space, by its policy), or their own profile (a person's item: its rule's
  // credential cited, pointed for its author where public). Only what changes is written.
  async function signal(ref, id, value = true, { post = ref, outside = null, on = true } = {}) {
    const s = signals.of(id);
    if (!s) throw new Error(`no such signal: ${id}`);
    const want = new Map(
      s.value === "updown"
        ? [[signals.markFor(id, 1), value === 1], [signals.markFor(id, -1), value === -1]]
        : [[signals.markFor(id, value), s.value === "many" ? !!on : !!value]],
    );
    const adding = [...want.values()].some(Boolean);
    const self = await me();
    // (A visitor's: asked to log in — a link they only copied is just not counted.)
    if (!self) throw space.loginNeeded(id !== "share");
    const inSpace = String(post).startsWith("space:");
    const sp = inSpace ? await boardOf(post) : null;
    if (inSpace && !sp) {
      // NOT IN IT (public participation): in this person's own profile, pointed in the space's bag.
      outside ??= await outsideOf(post);
      if (!outside) throw new Error("not a space you can reach");
      if (s.action !== "read" && !(await mayWriteOn(await get(post, { outside }), s.action, { outside }))) throw new Error(`only its members ${s.action} here`);
      const mine = await profileRoom(self);
      const had = new Set(mine.reactions().filter(x => x.item === ref && x.by === self).map(x => x.emoji));
      for (const [e, v] of want) if (v !== had.has(e)) await mine.react(ref, e, v, {});
      if (adding && s.point) await pointToSpace(outside);
      return;
    }
    const onBoard = !!sp;
    const r = onBoard ? await boardRoom(sp) : await profileRoom(self);
    const item = onBoard && ref.startsWith("space:") ? idOf(ref) : ref;
    const had = new Set(r.reactions().filter(x => x.item === item && x.by === self).map(x => x.emoji));
    const cred = onBoard || s.action === "read" ? null : await writeCred(ref, s.action);
    for (const [e, v] of want) if (v !== had.has(e)) await r.react(item, e, v, { cred });
    if (adding && !onBoard) await r.whenPrivate?.();
    if (adding && s.point && !onBoard && !r.isPrivate?.(post)) await pointTo(post);
  }
  // A VOTE: the up/down signal.
  const vote = (ref, v, post = ref, { outside = null } = {}) => signal(ref, "vote", v, { post, outside });

  // VIEWED: this person read the item (its page opened) — the view signal, once per page, never on one's own. Never
  // fails the page: a view is best effort.
  const viewedHere = new Set();
  async function view(ref, { outside = null } = {}) {
    // A GUEST's view is nobody's: not counted (a signal is its signer's).
    if (viewedHere.has(ref) || !(await me())) return;
    viewedHere.add(ref);
    try {
      const it = await ctx.optional("items: get", get(ref, { outside }), () => null);
      if (!it || it.by === (await me()) || it.signaled?.view) return;
      await tell(it, {}, outside);
    } catch (e) {
      ctx.failed("posts", e, `a view not kept: ${e.message ?? e}`);
    }
  }

  // A VIEW AND ITS TIME TOLD (owner 12-25: never who viewed). A PUBLIC item: in its TALLY alone (`index.tallied`: this
  // person's mark on it, the day and the time from 5 s on, rounded down) — a person's item in its own list, a space's in the
  // space's, its members' too — and never in their profile, which anyone reads. Entries are never taken back, so one is
  // added only when it says more. One viewed before 12-25 is counted by the reaction it left then: not told twice.
  // An item only its members read: their reaction in its room, sealed to them, as before.
  async function tell(it, { s = 0 }, outside) {
    const ref = it.ref;
    const inSpace = String(ref).startsWith("space:");
    if (inSpace ? !it.pub : it.private) {
      await signal(ref, "view", true, { outside });
      if (index.tallyRound(s)) await signal(ref, "time", index.tallyRound(s), { outside });
      return;
    }
    const mark = await index.markOn(ref);
    if (!mark || it.signaled?.view) return;
    const list = inSpace ? spaceBag({ id: spaceIdOf(ref) }) : ref;
    const had = (await our.aboutOf(list)).tally.find(e => e.viewer === mark && e.about === index.tallyAbout(ref));
    // (Another of their devices may have said it: a quarter more, at least, or it is not said again — `usage`.)
    if (had && !(index.tallyRound(s) >= Math.max(5, had.s * 1.25))) return;
    await index.tallied(list, ref, { s, day: had?.day });
  }

  // USED: this person's running TIME on an item (`usage`), as its count — never on one's own; best effort, as a view.
  async function used(ref, { s = 0 } = {}) {
    if (!(await me())) return; // a guest's: nobody's, as a view
    try {
      const outside = await ctx.optional("items: outsideOf", outsideOf(ref), () => null);
      const it = await ctx.optional("items: get", get(ref, { outside }), () => null);
      if (!it || it.by === (await me())) return;
      await tell(it, { s }, outside);
    } catch (e) {
      ctx.failed("posts", e, `time not kept: ${e.message ?? e}`);
    }
  }
  // ATTACHED ITEMS (a subtitle on a video): contributed like a comment — in the item's place (a board), or on a
  // profile in the contributor's own tail with a pointer on the item (a private item: private too) — and listed with it.
  async function attach(post, kind, body, { meta = {}, files = [], place = undefined } = {}) {
    if (!kinds.attaching().includes(kind)) throw new Error(`${kind} does not attach to an item`);
    // Its files: where it is kept — beside its item (that item's place and publicity), or the place named.
    if (files?.length && place === undefined) {
      const at = await ctx.optional("items: placeOf", placeOf(post), () => null);
      if (at && !at.outside) files = await placeFiles(files, at.place, at.public, at.domain);
    }
    // KEPT ELSEWHERE (`place`: a space, or null — this person's own): about `post` by its full reference.
    // Never read more widely than `post` is: its row names its file AND the file's key (12-24: a caption of a
    // members-only video, kept as its maker's own, was a row anyone could read). Not known: as not public.
    if (place !== undefined && !(place && post.startsWith(`space:${place.id}/`))) {
      const open = !!(await ctx.optional("items: placeOf", placeOf(post), () => null))?.public;
      if (place) return `space:${place.id}/${await (await boardRoom(place)).post(kind, body, { in: post, meta, files, aud: open ? null : "members" })}`;
      const mine = await profileRoom(await me());
      return `${await me()}/${await mine.post(kind, body, { in: post, meta, files, private: !open })}`;
    }
    if (post.startsWith("space:")) {
      const sp = await boardOf(post);
      if (!sp) throw await notInBoard(post);
      return `space:${sp.id}/${await (await boardRoom(sp)).post(kind, body, { in: idOf(post), meta, files })}`;
    }
    const mine = await profileRoom(await me());
    const id = await mine.post(kind, body, { in: post, meta, files });
    await mine.whenPrivate?.();
    if (!mine.isPrivate?.(post)) await pointTo(post);
    return `${await me()}/${id}`;
  }
  // A place read from an item's time on (its id: `t` ‖ time in ms, base 36): everything made after it.
  async function sinceItem(r, id) {
    const m = /^t([0-9a-z]{9})/.exec(id);
    if (!m) throw new Error(`not an item id: ${id}`);
    return r.since?.(parseInt(m[1], 36));
  }
  async function attached(ref, kind, { outside = null } = {}) {
    const self = await me();
    const out = [];
    if (ref.startsWith("space:")) {
      const sp = outside ?? (await boardOf(ref));
      if (!sp) return [];
      const r = await (outside ? outsideRoom(sp) : boardRoom(sp));
      // What attaches to an item is made AFTER it: read from its time on — never bounded by a list's window.
      if (!outside) await sinceItem(r, idOf(ref));
      for (const it of r.list()) if (it.kind === kind && it.in === idOf(ref)) out.push({ ...shape(it, `space:${sp.id}/${it.id}`, { id: sp.id, name: sp.name }), mayRemove: r.mayRemove(it) });
    } else {
      for (const r of await profiles([whereOf(ref), self, ...(await following()), ...(await pointersTo(ref))]))
        for (const it of r.list()) if (it.kind === kind && it.in === ref) out.push({ ...shape(it, itemRef(it.by, it.id), null), mayRemove: it.by === self });
    }
    const seen = new Set();
    return out.filter(x => !seen.has(x.ref) && seen.add(x.ref)).sort((a, b) => a.at - b.at);
  }

  Object.assign(our, {
    thread, threadHere, mayWriteOn, pointed, comment, signal, vote, view, used, attach, sinceItem, attached,
  });
};
