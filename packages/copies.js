// COPIES, a service: this person's own records HELD APART from their node's cache, and put back when the network has lost
// them (owner 12-28: "actively check and put critical user profile table back"). A small delegate of its own (`copies/`):
// no key and no PIN in it, so a new build of it is no new login build. It looks at what it was handed every few minutes,
// page open or not; what is gone from this node AND found nowhere it PUTs again from its copy.
// WHAT is handed is `keep`'s to say (never a file). HOW each contract is made, a PUT needs beside its state: asked of this
// node once each (`node.whole`), told to the delegate.
//
//   const copies = await ctx.require("copies");
//   await copies.hand("heads", 1, ids, { add })   // a list as it is now (`add`: beside what it had); whether all is told
//   await copies.look()                            // { known, copies, bytes, full, missing, back }; it looks now
//   copies.build                                   // which build of it this is
export async function start(ctx) {
  const node = await ctx.require("node");
  const { core, ask, bytes } = node;
  const space = await ctx.require("space");
  // `<key>:<code hash>` a line: this release's build, then the earlier ones.
  const [build, ...earlier] = new TextDecoder().decode(await ctx.require("copies-build")).split("\n").filter(Boolean);
  const keyOf = b => b.split(":")[0];

  // ONE QUESTION AT A TIME (the node keeps 8 of a delegate's and refuses the rest).
  let last = Promise.resolve();
  const inTurn = f => (last = last.then(f, f));
  async function to(which, [id, frames], what) {
    const said = await ask(frames, s => (s.kind === "identity" && s.answers.some(a => a.id === id)) || (s.kind === "delegate-missing" && String(s.delegate).includes(keyOf(which))), what, 90000);
    return said.kind === "identity" ? said.answers.find(a => a.id === id).answer : null;
  }
  // REGISTERED on a node that lacks it, once a page; the builds before it told to let go, then unregistered (each would go
  // on putting back what it last held).
  let ready = null;
  const registered = () =>
    (ready ??= (async () => {
      if (await to(build, core.frames_copies_status(build), "whether the node holds the copies delegate")) return;
      const reg = await ask(core.frames_register_prior(build, await ctx.require("copies-wasm")), s => (s.kind === "registered" && String(s.delegate).includes(keyOf(build))) || s.kind === "refused", "registering the copies delegate", 180000);
      if (reg.kind !== "registered") throw new Error(`the node refused the copies delegate: ${reg.said}`);
      ctx.log("copies", { what: "the copies delegate registered on this node" });
      for (const b of earlier) if (await to(b, core.frames_copies_clear(b), "an earlier copies delegate to let go")) ctx.background("copies: an earlier build unregistered", ask(core.frames_unregister_prior(b), s => s.kind !== "partial", "unregistering an earlier copies delegate", 30000));
    })().catch(e => {
      ready = null;
      throw e;
    }));

  // HOW ONE IS MADE, told: false — this node has it not (asked again when its list is next handed).
  async function tell(id) {
    if (!(await node.whole(id, "how a contract is made, for its copy"))) return false;
    const m = core.frames_copies_made(build, bytes(id));
    const a = m && (await to(build, m, "how a contract is made"));
    if (a?.code) await to(build, core.frames_copies_code(build, bytes(id)), "a contract's code");
    else core.copies_told(bytes(id));
    return !!a?.taken;
  }
  async function handed(name, rank, ids, add) {
    await registered();
    const { self } = await space.account.strict();
    const list = `${self}/${name}`;
    const all = new Uint8Array(ids.flatMap(i => [...bytes(i)]));
    const missed = new Set();
    for (;;) {
      const a = await to(build, core.frames_copies_hand(build, list, rank, add, all), "what is to be copied");
      const want = (a?.wanted ?? []).filter(id => !missed.has(id));
      if (!a?.wanted) return false;
      if (!want.length) return missed.size === 0;
      for (const id of want) if (!(await tell(id))) missed.add(id);
    }
  }
  return {
    build,
    hand: (name, rank, ids, { add = false } = {}) => inTurn(() => handed(name, rank, ids, add)),
    look: () => inTurn(async () => (await registered(), to(build, core.frames_copies_status(build), "what is copied"))),
  };
}
