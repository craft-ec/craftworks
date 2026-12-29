// BUNDLES, a capability (`kinds`: the BUNDLE kind): a set that is an ITEM of its own — an album, a course, a
// collection — naming its members in order (`meta.members`: item refs, of ANY kind, across capabilities). Its own page,
// comments, votes and audience are every item's; this is only what is particular to it: which bundles a group holds,
// making one, and its members. No UI (the Bundle app, "Add to a bundle" on an item's page, `save-panel` beside Save).
//
//   const bundles = await ctx.require("bundles");
//   await bundles.of(sp /* null: yours */)        // [{ ref, title, members, item }]
//   await bundles.make("Course", sp, { audience, write, playlist, folder, members })   // its ref; playlist: made to be played, and
//                                                 // called so (`meta.playlist`); folder: made in Bookmarks to keep
//                                                 // things in (`meta.folder`): the same bundle otherwise
//   await bundles.rename(bref, "New name")
//   await bundles.add(bref, ref); await bundles.drop(bref, ref); await bundles.move(bref, ref, -1)
//   await bundles.mineFor(ref)                    // the bundles this person may add `ref` to: theirs, and their own in its space
export async function start(ctx) {
  const [items, space] = await Promise.all([ctx.require("items"), ctx.require("space")]);
  const KIND = "bundle";
  const MAX = 500;
  const shape = b => ({ ref: b.ref, title: b.title || "untitled", members: Array.isArray(b.meta?.members) ? b.meta.members.filter(m => typeof m === "string") : [], item: b });
  async function of(sp = null) {
    const me = await space.me.strict();
    // (Yours for your friends or followers are in their circles.)
    // (`madeBy` awaited: in an app's frame it answers through the page.)
    const circles = sp || !me ? [] : (await space.mine.strict()).filter(s => s.circle);
    const own = await Promise.all(circles.map(s => space.madeBy(s, me)));
    const rings = circles.filter((_, i) => own[i]);
    const read = where => items.list.strict(where, "new", [KIND], { window: "all" });
    const got = await Promise.all([read(sp ? { board: sp.id } : { by: me }), ...rings.map(s => read({ board: s.id }))]);
    return (rings.length ? got.flat().sort((a, b) => b.at - a.at) : got[0]).map(shape);
  }
  // (Who sees it, unless chosen: the one default — `audience.initialFor`.)
  const make = async (title, sp = null, { audience = null, write = null, playlist = false, folder = false, later = false, members: first = [] } = {}) =>
    items.submit({ kind: KIND, title: String(title ?? "").trim(), body: "", meta: { members: [...new Set(first)].slice(0, MAX), ...(playlist ? { playlist: true } : {}), ...(folder ? { folder: true } : {}), ...(later ? { later: true } : {}) }, write, board: sp?.id ?? null, audience: audience ?? (await (await ctx.require("audience")).initialFor(KIND, sp)) });
  async function members(bref, change) {
    const b = await items.get.strict(bref);
    if (!b || b.kind !== KIND) throw new Error("not a bundle");
    const now = shape(b).members;
    const next = change(now);
    if (next.length > MAX) throw new Error(`a bundle holds at most ${MAX} items`);
    if (next.length === now.length && next.every((x, i) => x === now[i])) return;
    await items.editItem(bref, b.body ?? "", { meta: { ...(b.meta ?? {}), members: next } });
  }
  async function rename(bref, title) {
    const b = await items.get.strict(bref);
    if (!b || b.kind !== KIND) throw new Error("not a bundle");
    await items.editItem(bref, b.body ?? "", { title: String(title ?? "").trim(), meta: b.meta ?? {} });
  }
  const add = (bref, ref) => {
    if (ref === bref) return Promise.reject(new Error("a bundle cannot hold itself"));
    return members(bref, m => (m.includes(ref) ? m : [...m, ref]));
  };
  const drop = (bref, ref) => members(bref, m => m.filter(x => x !== ref));
  const move = (bref, ref, by) =>
    members(bref, m => {
      const i = m.indexOf(ref);
      const j = Math.max(0, Math.min(m.length - 1, i + by));
      if (i < 0 || i === j) return m;
      const out = [...m];
      out.splice(j, 0, out.splice(i, 1)[0]);
      return out;
    });
  // THE BUNDLES `ref` MAY BE ADDED TO by this person: their own (only its author changes a bundle) — theirs, and theirs
  // in the item's space. The one list: an item page's "Add to a bundle", and the host's picker for an app in its frame.
  async function mineFor(ref) {
    const meId = await space.me.strict();
    if (!meId) return [];
    const sid = items.spaceIdOf(ref);
    const sp = sid ? await space.find(sid, { wait: 3000 }) : null;
    return [...(await of(null)), ...(sp ? await of(sp) : [])].filter(b => b.item?.by === meId).map(b => ({ ref: b.ref, title: b.title, n: b.members.length, playlist: b.item?.meta?.playlist === true, folder: b.item?.meta?.folder === true, later: b.item?.meta?.later === true, has: b.members.includes(ref) }));
  }
  return { KIND, of: ctx.total("bundles.of", () => [], of), mineFor: ctx.total("bundles.mineFor", () => [], mineFor), make, rename, add, drop, move };
}
