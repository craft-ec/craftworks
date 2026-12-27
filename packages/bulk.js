// BULK, a service (the page's: `apphost` HOST): MANY OF ONE'S OWN ITEMS CHANGED AT ONCE — their details, who sees them,
// or all of them deleted. An app's frame gets 16 writes for a click, so a choice of 40 cannot be written from there; here it
// is ONE call, on one press, and what cannot be taken back or shows more is asked by the page itself, never by the app.
// It goes on when the app is left, as a task in the header's list. Each on its own: one that could not be changed stops none
// of the others, and is named.
//
//   const bulk = await ctx.require("bulk");
//   await bulk.edit(refs, change, told)   // `media-details` `change`, on each. All, or it throws (told(ref): each done)
//   await bulk.seen(refs, open, told)     // seen by everyone, or not in public: only you — a space's, its members
//   await bulk.remove(refs, told)         // deleted
//       // seen, remove: { done: [refs], failed: [{ ref, title, said }] }, or null: not agreed to
export async function start(ctx) {
  const [items, space, tasks, theme] = await Promise.all(["items", "space", "tasks", "theme"].map(n => ctx.require(n)));
  let n = 0;
  const count = k => `${k} item${k === 1 ? "" : "s"}`;
  const mine = async ref => {
    const it = await items.get.strict(ref);
    if (!it) throw new Error("it is not here: removed, or not found yet");
    if (it.by !== (await space.me.strict())) throw new Error("it is not yours");
    return it;
  };
  // One after another: they are rows of the same few tables.
  async function run(refs, words, one, told) {
    const task = tasks.add({ id: `bulk:${++n}`, what: `${words.doing} ${count(refs.length)}`, href: "#/studio" });
    const out = { done: [], failed: [] };
    for (const [i, ref] of refs.entries()) {
      task.update({ p: i / refs.length, step: `${i + 1} of ${refs.length}` });
      let title = "";
      try {
        const it = await mine(ref);
        title = it.title || "Untitled";
        await one(it);
        out.done.push(ref);
        told?.(ref);
      } catch (e) {
        ctx.failed("bulk", e, `${words.doing} ${ref}: ${e.message ?? e}`);
        out.failed.push({ ref, title, said: ctx.say(e) });
      }
    }
    if (out.failed.length) task.fail(`${out.failed[0].title || "One of them"}: ${out.failed[0].said}`, { what: `${words.done} ${out.done.length} of ${count(refs.length)}` });
    else task.done({ what: `${words.done} ${count(refs.length)}` });
    return out;
  }
  const once = refs => [...new Set((refs ?? []).map(String))];

  async function edit(refs, change, told = null) {
    const D = await ctx.require("media-details");
    const { failed } = await run(once(refs), { doing: "Changing", done: "Changed" }, it => D.change(it.ref, change), told);
    if (failed.length) throw new Error(`${failed.length === 1 ? `“${failed[0].title}” was` : `${failed.length} of them were`} not changed: ${failed[0].said}`);
  }
  async function seen(refs, open, told = null) {
    refs = once(refs);
    if (open && !(await theme.ask(null, { text: `Show ${count(refs.length)} to everyone? Anyone will be able to find and open ${refs.length === 1 ? "it" : "them"}.`, ok: "Make public" }))) return null;
    const share = await ctx.require("share");
    return run(refs, { doing: "Changing who sees", done: "Changed who sees" }, async it => {
      const at = await items.placeOf(it);
      // (Not public already — members, friends, chosen people —: left with who has it.)
      if (open === at.public) return;
      await share.setAudience(it.ref, open ? "public" : at.home ? "members" : "private");
    }, told);
  }
  async function remove(refs, told = null) {
    refs = once(refs);
    if (!(await theme.ask(null, { text: `Delete ${count(refs.length)}? ${refs.length === 1 ? "Its page and what was said on it go" : "Their pages and what was said on them go"} too. This cannot be undone.`, ok: "Delete" }))) return null;
    return run(refs, { doing: "Deleting", done: "Deleted" }, it => items.remove(it.ref), told);
  }
  return { edit, seen, remove };
}
