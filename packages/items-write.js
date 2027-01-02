// ITEMS WRITTEN, a part of `items` (packages/items.js): made, their files put in place, edited, removed, and their public
// copies kept as their place reads.
export const start = async ctx => our => {
  const {
    space, index, kinds, TOP, domainOf, listPublic, me, roles, boards, boardOf, notInBoard, domainReads, publicIn, boardRoom,
    profileRoom, idOf, whereOf, pointToSpace, route, placeOf, openNow, within,
  } = our;
  const LIST_MS = 5000;

  // WHAT THIS PERSON SAID ABOUT SOMETHING IS READ AS THAT THING IS (12-24: a post made private left its author's comments
  // and votes on it in their public tail): each of their comments, captions, votes and other marks kept in their own
  // profile, moved to their private items while what it is about is not public, and back once it is. Only its writer can
  // move a row — another's comment follows when THEIR page next looks (`upkeep`). `within`: only those about these refs.
  async function settleSaid(within = null) {
    const mine = await me();
    if (!mine) return 0;
    const room = await profileRoom(mine);
    const only = within && new Set(within);
    const rows = (await room.said()).filter(x => !only || only.has(x.about));
    const known = new Map();
    let moved = 0;
    // (Private ones first: what is about them is decided by where they now are.)
    for (const about of new Set(rows.map(x => x.about))) {
      const open = await openNow(about, known);
      if (open === null) continue;
      const off = rows.filter(x => x.about === about && x.private === open);
      if (!off.length) continue;
      await room.moveSaid(off.map(x => x.key), !open);
      for (const x of off) await placeFiles(x.files, null, open, kinds.policyDomain(x.kind)).catch(e => ctx.failed("posts", e, `a comment's files: ${e.message}`));
      moved += off.length;
    }
    if (moved) ctx.log("posts", { what: `${moved} of this person's comments and marks moved with what they are about` });
    return moved;
  }
  // …AND EVERYWHERE THEY WROTE (`upkeep`'s job: as a page opens, then hourly) — in each space with something public, the public
  // copies of what is no longer public there taken back; what they keep there about something not public, its members'.
  async function settleAll() {
    await settleSaid();
    const known = new Map();
    for (const sp of await ctx.optional("items: boards", boards(), () => [])) {
      const r = await roles.of(sp);
      if (!r?.domains().some(d => domainReads(r, d))) continue;
      const room = await boardRoom(sp);
      for (const x of await room.elsewhere()) if ((await openNow(x.about, known)) === false) await room.editFull(x.id, x.body, { aud: "members" });
      await room.sync();
    }
  }

  // THE LISTS OF THIS PERSON's PUBLIC ITEMS, each there (`upkeep`): those made before every item had one (unlisted ones, requests),
  // and any the node did not take. Oldest first, a few a run, how far it got kept on the account's directory: each is
  // looked at once. Whether there are more.
  const LISTS = "lists";
  async function settleLists() {
    const self = await me();
    if (!self) return false;
    const storage = await ctx.require("storage");
    const room = await profileRoom(self);
    await Promise.all([room.settled, room.whenPrivate?.()]);
    const from = Number(await storage.upkeepMark(LISTS)) || 0;
    await room.since(from);
    const ref = it => `${self}/${it.id}`;
    const due = room.list().filter(it => it.by === self && TOP.has(it.kind) && !it.meta?.space && !room.isPrivate?.(ref(it)) && it.at > from && it.at < Date.now() - 120e3).sort((a, b) => a.at - b.at);
    const now = due.slice(0, 8);
    if (!now.length) return false;
    const made = (await Promise.all(now.map(it => index.ensurePointers(ref(it))))).filter(Boolean).length;
    await storage.setUpkeepMark(LISTS, now.at(-1).at);
    if (made) ctx.log("posts", { what: `${made} of this person's items had no list: made` });
    return due.length > now.length;
  }

  // WHERE AN ITEM's FILES ARE UPLOADED, before it is made (the one rule — every picker, the publisher, Drive ask it,
  // never choose): a space's members or public item, that space (no copy); yours, your account (public or not); an
  // audience NARROWER than a whole space (only you in a space, a role, the admins, chosen people, your friends or
  // followers) your own ACCOUNT — nobody else reads its rows — and `submit` adopts it where the item goes (10-21: put
  // in the space, its key row stayed readable by all its members).
  async function uploadPlace({ board = null, audience = "public" } = {}) {
    const a = String(audience ?? "");
    const whole = a === "public" || a === "members";
    if (board && whole) {
      const sp = await boardOf(board);
      if (sp) return { space: sp, public: a === "public" };
    }
    return { space: null, public: !board && a === "public" };
  }
  // AN ITEM's FILES PUT WHERE IT IS: adopted into its place (a copy under that place's key, where they were elsewhere),
  // public exactly when it is — after every make, edit and move (`submit`, `editItem`), never by a caller.
  // `domain`: its item's (what the place's policy is asked about — re-keying asks the same).
  async function placeFiles(refs, place, pub, domain = null) {
    if (!refs?.length) return refs ?? [];
    const F = await ctx.require("files");
    const out = await Promise.all(refs.map(f => (f && !f.inline ? F.adopt(f, place, { pub }) : f)));
    await F.publicity(out, place, pub, domain);
    return out;
  }

  // `audience` (the `audience` picker's value): yours — "public" or "private"; a space's — "public" or "members".
  // `at`: when it was made (an item brought over from before keeps its own time).
  // `write`: who may comment and vote on it ({ comment, vote }: anyone · followers · friends · members · author) — its
  // own rule, over its space's policy (`roles.mayWrite`).
  async function submit({ board = null, place = null, title, body, audience = "public", files = [], kind = "post", meta = {}, at = Date.now(), write = null, outside = null }) {
    // Every interaction rule chosen is STORED, "anyone" too (`audience.withWrite`: the one rule, tested).
    meta = (await ctx.require("audience")).withWrite(meta, write);
    const only = audience === "private";
    title = String(title ?? "").trim();
    body = String(body ?? "").trim();
    board = board ?? place;
    if (!TOP.has(kind)) throw new Error(`not something to post: ${kind}`);
    if (!title && kinds.titled(kind)) throw new Error(`a ${kind} needs a title`);
    if (title.length > 300) throw new Error("a title of at most 300 characters");
    // A LEVEL'S ITEM of yours (rewards §5a, PRO or VIP): SEALED in your level group (`circles.level`: only its members —
    // who give at that level — read it), and a public TEASER where it would have been (its title, its level, where
    // it is sealed): anyone sees it exists; one at the level asks in on opening it.
    if (!board && audience === "public" && !meta?.gate && (meta?.level === "pro" || meta?.level === "vip")) {
      const g = await (await ctx.require("circles")).level(meta.level);
      // Its files PRIVATE first (made public with a public post: the teaser carries none; the group re-keys them for
      // its members, as any file brought into a space).
      await (await ctx.require("files")).publicity(files, null, false).catch(e => ctx.failed("posts", e, `its files kept private: ${e.message}`));
      const sealed = await submit({ board: g.id, title, body, kind, files, meta, at, write, audience: "members" });
      // The gate names the group (its owner and nonce prove its id): one at the level enters it by itself.
      return submit({ title, body: "", kind, meta: { level: meta.level, gate: { space: g.id, ref: sealed, name: g.name, kind: g.kind, owner: g.governance.owner, nonce: g.governance.nonce, ...(g.group ? { group: g.group } : {}) } }, at });
    }
    ({ board, audience, meta } = await route({ board, audience, kind, title, meta }));
    if (board) {
      const sp = await boardOf(board);
      // Its files where it is (a space's: public exactly when it is).
      if (sp) files = await placeFiles(files, sp, audience === "public" && (await publicIn(sp, kind)), kinds.policyDomain(kind));
      // NOT IN IT, where its policy lets anyone post: kept in this person's profile, for that space (`meta.space`),
      // pointed in its bag — one more item of its room (`outsideSource`), the room's one filter deciding.
      if (!sp && outside?.id === board) {
        const pr = await roles.ofPublic.strict(outside);
        await pr.settled;
        const self = await me();
        if (pr.banned(self) || !pr.allowsIn("post", self, domainOf(kind))) throw new Error(`only ${space.shown(outside)}'s members post here`);
        const id = await (await profileRoom(self)).post(kind, body, { title, files, meta: { ...meta, space: outside.id }, at });
        await pointToSpace(outside);
        return `space:${outside.id}/~${self}~${id}`;
      }
      if (!sp) throw await notInBoard(board);
      if (audience === "public" && !(await publicIn(sp, kind))) throw new Error(`${space.shown(sp)} keeps this to its members: it cannot be public`);
      return `space:${sp.id}/${await (await boardRoom(sp)).post(kind, body, { title, files, meta, at, aud: audience === "members" ? "members" : null })}`;
    }
    const self = await me();
    // Its files: yours, public exactly when the post is (one picked while "Everyone" was chosen, posted "Only you": re-keyed).
    files = await placeFiles(files, null, !only, kinds.policyDomain(kind));
    // ITS LIST (who answered it, its views and their time) put BEFORE it is said: every public item has one, listed or not,
    // empty until somebody does, so nobody ever asks for one that was never made. (Not taken: `settleLists` looks again.)
    const id = our.content.newId(at);
    if (!only) ctx.background("items: its list", index.openPointers(`${self}/${id}`));
    const ref = `${self}/${await (await profileRoom(self)).post(kind, body, { title, private: only, files, meta, at, id })}`;
    // Listed in Discover.
    // (A request is no post: it is found in the list of what is asked for, `catalog`.)
    // UNLISTED (`meta.unlisted`): public — anyone with its link reads it — but never listed in Discover.
    // (The post is saved by now, and its followers read it: a listing the network is slow to take is waited for LIST_MS, then
    // goes on beside the page — one of a photo's took 43 s, and only then was it "Published".)
    if (!only && !meta.unlisted && kind !== "request") await within(listPublic(ref, { kind, at }, { did: self }).catch(e => ctx.failed("posts", e, `listing ${ref}: ${e.message}`)), LIST_MS);
    return ref;
  }

  // REMOVE: this person's own, or — on a board, as its moderator — anyone's (hidden, as the server's moderation does).
  // (Through the DELETE machine: asked, then hidden — or refused, with why.)
  const remove = async ref => (await ctx.require("lifecycle")).deleting("item", ref, tell => removeNow(ref, tell), "hidden");
  async function removeNow(ref, tell) {
    const removeIn = (room, space) => {
      const it = room.list().find(x => x.id === idOf(ref));
      if (it) tell({ kind: it.kind, title: it.title, text: it.body, space, pub: !it.private });
      return room.remove(idOf(ref));
    };
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (!sp) throw await notInBoard(ref);
      return removeIn(await boardRoom(sp), sp.id);
    }
    const self = await me();
    if (!ref.startsWith(`${self}/`)) throw new Error("only its author removes it");
    await removeIn(await profileRoom(self), null);
  }

  // Every board this person is in: their items' public copies as the board reads NOW (`upkeep`, every tick) — a board
  // opened and synced only when what reads in public there CHANGED since this device last synced it (a post, an edit,
  // a vote sync as they are written). What it was synced as: upkeep's mark (`storage`), never every board each page.
  async function syncPublic() {
    const storage = await ctx.require("storage");
    for (const sp of await ctx.optional("items: boards", boards(), () => [])) {
      const r = await roles.of(sp);
      if (!r) continue;
      const sig = r.domains().map(d => (domainReads(r, d) ? 1 : 0)).join("");
      const mark = `public ${sp.id.slice(0, 16)} ${String(sp.self).slice(0, 16)}`;
      if ((await storage.upkeepMark(mark)) === sig) continue;
      await (await boardRoom(sp))
        .sync()
        .then(() => storage.setUpkeepMark(mark, sig))
        .catch(e => ctx.failed("posts", e, `${sp.name}: public copies: ${e.message}`));
    }
  }
  // An item of this person's EDITED (a subtitle's text or label): its body, files and meta.
  async function editItem(ref, body, { files = null, meta = null, title = undefined, aud = undefined, kind = undefined } = {}) {
    // Its files where it is, public exactly when it is (`placeOf`).
    if (files?.length) {
      const at = await placeOf(ref);
      if (!at.outside) files = await placeFiles(files, at.place, at.public, at.domain);
    }
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (sp) return (await boardRoom(sp)).editFull(idOf(ref), body, { files, meta, title, aud, kind });
      // NOT IN IT (public participation): what this person wrote there lives in their own profile (`~<did>~<id>`).
      const m = /^~(did:craftec:[^~]+)~(.+)$/.exec(idOf(ref));
      if (!m || m[1] !== (await me())) throw await notInBoard(ref);
      return (await profileRoom(m[1])).editFull(m[2], body, { files, meta, title, kind });
    }
    return (await profileRoom(await me())).editFull(idOf(ref), body, { files, meta, title, kind });
  }

  // ITS HISTORY: the versions an item had (`content`'s `history`: newest first, each with `until` — when it was
  // replaced); from outside, none (the public copy keeps no history of its own here).
  async function history(ref) {
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (sp) return (await boardRoom(sp)).history(idOf(ref));
      // Not in it: what someone wrote there from outside lives in their own profile (`~<did>~<id>`).
      const m = /^~(did:craftec:[^~]+)~(.+)$/.exec(idOf(ref));
      return m ? ((await profileRoom(m[1])).history?.(m[2]) ?? []) : [];
    }
    const room = await profileRoom(whereOf(ref));
    return room.history ? room.history(idOf(ref)) : [];
  }

  // A post's FILES replaced by its author (a video whose renditions grew): its place's room.
  async function setFiles(ref, files) {
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (!sp) throw await notInBoard(ref);
      return (await boardRoom(sp)).setFiles(idOf(ref), files);
    }
    return (await profileRoom(await me())).setFiles(idOf(ref), files);
  }

  Object.assign(our, {
    settleSaid, settleAll, settleLists, uploadPlace, placeFiles, submit, remove, syncPublic, editItem, history, setFiles,
  });
};
