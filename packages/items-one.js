// ONE ITEM, a part of `items` (packages/items.js): opened by its reference, where it is, who may read it, and who that is
// changed to.
export const start = async ctx => our => {
  const {
    homeIdOf, space, Fault, kinds, TOP, ANY, listPublic, me, boardOf, notInBoard, publicIn, boardRoom, outsideRoom,
    profileSoon, profileRoom, timeOf, idOf, whereOf, roomItems, profilePosts, publicSpaces, outsideOf,
  } = our;

  // AN ITEM MOVED to another place (`share.relocate`: into a group, a circle) left a POINTER where it was
  // (`meta.movedTo`): followed — a save, a bundle, a link to it still opens it, for whoever may read where it is now.
  async function get(ref, opts = {}, hops = 0) {
    const it = await getHere(ref, opts);
    if (!it?.meta?.movedTo || hops >= 4) return it;
    return get(it.meta.movedTo, { outside: await outsideOf(it.meta.movedTo) }, hops + 1);
  }
  async function getHere(ref, { outside = null } = {}) {
    if (ref.startsWith("space:")) {
      // ONE item of a space: read where this person is a member (whatever apps the space shows — its acts may not be
      // read yet on a page just opened), or from outside.
      const sid = ref.slice(6, ref.indexOf("/"));
      const sp = outside ?? (await space.mine.strict()).find(s => s.id === sid) ?? null;
      // (Not theirs, and not among the public spaces: said so once that list has answered.)
      if (!sp && (await publicSpaces()).state?.s === "unknown") throw new Fault("not-yet", "still arriving", { message: "the public spaces are still arriving" });
      if (!sp) return null;
      // ONE item: through the one read (`roomItems`) — what its room holds at once, its place read from the item's own
      // time on (it, its votes and comments; never the place whole).
      const at = /^t([0-9a-z]{9})/.exec(idOf(ref)) ? parseInt(idOf(ref).slice(1, 10), 36) : 0;
      const read = () => roomItems(sp, ANY, at, { outside: !!outside });
      const it = (await read()).find(x => x.ref === ref);
      if (it) return it;
      // NOT FOUND YET is not "not there" (R4: nothing from a short read): its room's writers each tried once
      // (`settled` — a writer's feed is found as its space is read: 10-20, a shared document opened at once read as
      // gone), then read again; its room still arriving, it is STILL ARRIVING (the one read state — the view says so
      // and draws again as the room moves), never "not there" on a clock.
      const r = await (outside ? outsideRoom(sp) : boardRoom(sp));
      await r.settled;
      const again = await read();
      const got = again.find(x => x.ref === ref);
      if (got) return got;
      if (again.state?.s === "unknown") throw new Fault("not-yet", "still arriving", { message: "the item's room is still arriving" });
      return null;
    }
    // One of THIS person's own: their private items read first (a private note, a post "only you" is among them).
    // (Its reference NAMES what is in that person's posts, as a public list's entry does: their card is not asked first.)
    const did = whereOf(ref);
    if (did === (await me())) await (await profileRoom(did)).whenPrivate?.();
    const read = async () => (await profilePosts([did], [], ANY, 0, { bags: 64, only: ref, listed: true })).find(p => p.ref === ref) ?? null;
    const it = await read();
    if (it) return it;
    // NOT FOUND YET is not "not there", here too (12-29, live: a post opened by its link was "not there" 1.5 s after its
    // writer's posts were asked for): their posts read back to its own time, then said gone only where they answered.
    const r = await profileSoon(did, { listed: true });
    await r.since(timeOf(idOf(ref)));
    if (r.list().some(x => x.id === idOf(ref))) return read();
    if (ctx.least(r.states?.() ?? [r.state]).s === "unknown") throw new Fault("not-yet", "still arriving", { message: "that person's posts are still arriving" });
    return null;
  }

  // WHERE AN ITEM GOES for who is to see it (the one routing: `submit`, and an item moved — `share.relocate`): the
  // place (a space, a group sealed to its audience, a circle, or yours: null) and its audience there ("public",
  // "members", "private"). `place`: that place's description, where it is a space.
  async function route({ board = null, audience = "public", kind = "post", title = "", meta = {} }) {
    // ONLY YOU, IN A SPACE: a group of its own (`share.privateIn`: its maker alone, kept to the space) — shared later.
    if (board && audience === "private") {
      board = (await (await ctx.require("share")).privateIn(board, kind, title)).id;
      audience = "members";
    }
    // YOUR FRIENDS or YOUR FOLLOWERS: an item of that CIRCLE's place (`circles`: sealed to its members).
    if (!board && (audience === "friends" || audience === "followers")) {
      board = (await (await ctx.require("circles")).of(audience)).id;
      audience = "members";
    }
    // A SPACE's AUDIENCE narrower than its members (a role's holders, the admins, the owner): an item of that
    // audience's GROUP (`conversation.audience`: sealed to them alone), whatever its kind.
    if (board && (String(audience).startsWith("role:") || String(audience).startsWith("list:") || audience === "admins" || audience === "owner")) {
      const parent = await boardOf(board);
      if (!parent) throw await notInBoard(board);
      board = (await (await ctx.require("conversation")).audience(parent, audience)).id;
      meta = { ...meta, space: parent.id, aud: audience };
      audience = "members";
    }
    return { board, audience, meta, place: board ? await boardOf(board) : null };
  }
  // WHERE AN ITEM IS, and WHO READS IT — the one answer (ARCHITECTURE §7, "What attaches to an item follows that
  // item"): everything kept FOR an item (a document's changes, its files, what is attached) is kept where this says,
  // never by a test of its own (10-21: codoc, files, captions, comments each decided it themselves — and disagreed).
  //   place     the space it is in (a group too), or null: a person's own
  //   outside   read from outside that space (not a member: its public side only)
  //   public    anyone reads it — a space's item by its room's one rule (`pub`), a person's by not being private
  //   domain    its kind's policy domain (`kinds.policyDomain`): what a place's policy is asked about for it
  //   home      the space it belongs to (a group read back to its space; a circle's, yours: null)
  //   audience  who sees it as the audience picker names it ("public", "members", "private", "friends", a role …)
  //   table(n)  the CONTAINER of the item's own table `n`, beside it (`content.table`): a space's members table or its
  //             public one (`pub-…`: anyone reads, its members write); a person's public tail, or their own account's
  // A SIBLING TABLE's NAME, made to fit (a table's name is 1 to 32 bytes; a space's own prefix `x<12>-` takes 14): a
  // name too long is its stable short hash — its `pub-` kept in front (what makes a space's table public: storage).
  const fitName = (prefix, n, room) => {
    if (prefix.length + n.length <= room) return prefix + n;
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (const c of n) (h1 = Math.imul(h1 ^ c.charCodeAt(0), 16777619) >>> 0), (h2 = Math.imul(h2 ^ c.charCodeAt(0), 2246822519) >>> 0);
    return (prefix + "h" + h1.toString(36) + h2.toString(36)).slice(0, room);
  };
  // A GROUP's HOME SPACE, by its key (`item:<space>/…` — a space's item shared or kept private; `audience:<space>/…`):
  // the one parser of that key (`share.parentId` too). Null: a person's own.
  async function placeOf(ref) {
    const it = typeof ref === "string" ? await get(ref, { outside: await outsideOf(ref) }) : ref;
    if (!it) throw Object.assign(new Error("that item is not here"), { kind: "absent" });
    if (String(it.ref).startsWith("space:")) {
      const sid = it.ref.slice(6, it.ref.indexOf("/"));
      const all = await space.mine.strict();
      const sp = all.find(s => s.id === sid) ?? null;
      if (sp) {
        const pub = !!it.pub;
        // ITS HOME and its AUDIENCE as the picker names it (a group read back to the space and the choice it is for).
        const find = id => all.find(s => s.id === id) ?? null;
        const g = String(sp.group ?? "");
        const [home, audience, extra] = sp.circle
          ? [null, sp.circle, {}]
          : g.startsWith("level:")
            ? [null, "public", { level: true }]
            : g.startsWith("audience:")
              ? [find(homeIdOf(g)), it.meta?.aud ?? "members", {}]
              : g.startsWith("item:")
                ? [homeIdOf(g) ? find(homeIdOf(g)) : null, "private", { group: sp }]
                : [sp, pub ? "public" : "members", {}];
        // (A members table keeps its plain name, as tables kept for items always had; a public one is the space's `pub-`
        // table, the form storage makes public.)
        return { place: sp, outside: false, public: pub, home, audience, ...extra, domain: kinds.policyDomain(it.kind), table: n => ({ messages: pub ? space.tableOf(sp, fitName("pub-", n, 18)) : n, scope: sp }) };
      }
      const desc = await outsideOf(it.ref);
      if (!desc) throw Object.assign(new Error("you are not in that space, and it lists nothing in public"), { kind: "refused-expected" });
      return { place: desc, outside: true, public: true, home: desc, audience: "public", domain: kinds.policyDomain(it.kind), table: n => ({ outside: true, messages: space.tableOf(desc, fitName("pub-", n, 18)), scope: desc }) };
    }
    const did = whereOf(it.ref);
    const pub = !it.private;
    const acc = await space.account.strict();
    return { place: null, outside: false, public: pub, home: null, audience: pub ? "public" : "private", domain: kinds.policyDomain(it.kind), did, table: n => (pub ? { kind: "public", did, name: fitName("", n, 32) } : { messages: fitName("", n, 32), scope: acc }) };
  }

  // WHO SEES IT, CHANGED WHERE IT IS (`share.setAudience`: an audience of the same place — a space's anyone or members,
  // yours public or private): the SAME item, its id kept — what attaches to it follows by itself (a row is public when
  // its root is: `boardRoom`), its files placed as it now is. Null: not of this place (a group, a circle, chosen people —
  // a move, `share.relocate`).
  // `carry`: { before(), after() } — what is kept FOR it beside it (a document's changes: `codoc`) taken out of where it
  // is just before the change and put where it now is just after (run only when the change is made here).
  async function setAudienceHere(ref, audience, carry = {}) {
    const it = await get(ref);
    if (!it) throw Object.assign(new Error("that item is not here"), { kind: "absent" });
    // (Its row is its author's: another's — an admin's change — moves it instead.)
    if (it.by !== (await me())) return null;
    const dom = kinds.policyDomain(it.kind);
    if (String(ref).startsWith("space:")) {
      if (audience !== "public" && audience !== "members") return null;
      const sp = await boardOf(ref);
      if (!sp || String(sp.group ?? "").startsWith("item:") || String(sp.group ?? "").startsWith("audience:") || sp.circle) return null;
      if (audience === "public" && !(await publicIn(sp, it.kind))) throw new Error(`${space.shown(sp)} keeps this to its members: it cannot be public`);
      const kept = await carry.before?.();
      await (await boardRoom(sp)).editFull(idOf(ref), it.body ?? "", { aud: audience === "members" ? "members" : null });
      await our.placeFiles(it.files ?? [], sp, audience === "public", dom);
      await carry.after?.(kept);
      return ref;
    }
    if (audience !== "public" && audience !== "private") return null;
    if (whereOf(ref) !== (await me())) throw new Error("only your own items");
    const kept = await carry.before?.();
    const said = await refsAbout(ref);
    await (await profileRoom(await me())).setPrivate(idOf(ref), audience === "private");
    await our.placeFiles(it.files ?? [], null, audience === "public", dom);
    await our.settleSaid(said);
    if (audience === "public") ctx.background("items: its list", our.index.openPointers(ref));
    if (audience === "public" && !it.meta?.unlisted) await listPublic(ref, { kind: it.kind, at: it.at }, { did: await me() }).catch(e => ctx.failed("posts", e, `listing ${ref}: ${e.message}`));
    await carry.after?.(kept);
    return ref;
  }

  // An item and every comment on it, by reference: what this person's comments and marks about it are about.
  const refsAbout = async ref => {
    const deep = cs => cs.flatMap(c => [c.ref, ...deep(c.replies)]);
    return [ref, ...deep(await ctx.optional("items: its thread", () => our.threadHere(ref, {}), () => []))];
  };
  // WHETHER ANYONE MAY READ what `ref` names NOW: true, false, or null — not known (never guessed). What attaches to
  // something (a comment) as that is; one moved, as where it went. Another person's item not in their public tail, READ
  // WHOLE, is one they no longer show (made private, or deleted).
  async function openNow(ref, known = new Map(), hops = 0) {
    if (hops > 8) return null;
    return ctx.optional("items: whether it is public", () => ctx.cache(known, ref, () => openHere(String(ref), known, hops)), () => null);
  }
  async function openHere(ref, known, hops) {
    const up = it => (it.meta?.movedTo ? openNow(it.meta.movedTo, known, hops + 1) : null);
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (!sp) return null;
      const room = await boardRoom(sp);
      await our.sinceItem(room, idOf(ref));
      const it = room.list().find(x => x.id === idOf(ref));
      return it ? (it.meta?.movedTo ? up(it) : !!it.pub) : null;
    }
    const room = await profileRoom(whereOf(ref));
    await room.settled;
    if (whereOf(ref) === (await me())) await room.said();
    const it = room.list().find(x => x.id === idOf(ref));
    if (it) return it.meta?.movedTo ? up(it) : TOP.has(it.kind) ? !it.private : openNow(it.in, known, hops + 1);
    return whereOf(ref) !== (await me()) && ["present", "absent"].includes(room.state?.s) ? false : null;
  }

  Object.assign(our, { get, route, placeOf, setAudienceHere, refsAbout, openNow });
};
