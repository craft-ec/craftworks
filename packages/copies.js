// COPIES, a service: this person's own records HELD APART from their node's cache, and put back when the network has lost
// them (owner 12-28: "actively check and put critical user profile table back"). A small delegate of its own (`copies/`):
// no key and no PIN in it, so a new build of it is no new login build. It looks at what it was handed every few minutes,
// page open or not; what is gone from this node AND found nowhere it PUTs again from its copy.
// WHAT is handed is `keep`'s to say (never a file). HOW each contract is made, a PUT needs beside its state: asked of this
// node once each (`node.whole`), told to the delegate.
//
//   const copies = await ctx.require("copies");
//   await copies.hand("heads", 1, ids, { add, root }) // a list as it is now (`add`: beside what it had; `root`: a tree's
//                                                 // blocks, its root); whether all is told
//   await copies.letGo(["o/<space>/"])             // every list whose name begins so, let go; whether it was
//   await copies.look()                            // { known, copies, bytes, full, missing, back }; it looks now
//   await copies.back(id)                          // a table's head or blocks not found: its copies put back; true: it is
//                                                 // there again; false: no copy here; null: not yet, or no answer
//   await copies.copy(id)                          // the state of the copy here, bytes; null: none
//   copies.build                                   // which build of it this is
export async function start(ctx) {
  const node = await ctx.require("node");
  const { core, ask, bytes } = node;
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
  // WHETHER THIS NODE HOLDS IT: asked once a page, by whoever is first (12-28, 1.0.0: of five questions at once to a
  // delegate not there the node answered one, "missing", and the rest ran into their 90 s: every table a new device found
  // absent waited so).
  let here = null;
  const isHere = () =>
    (here ??= to(build, core.frames_copies_status(build), "whether the node holds the copies delegate").then(Boolean, e => {
      here = null;
      throw e;
    }));
  // REGISTERED on a node that lacks it, once a page; the builds before it told to let go, then unregistered (each would go
  // on putting back what it last held).
  let ready = null;
  const registered = (again = false) =>
    (ready ??= (async () => {
      if (!again && (await isHere())) return;
      const reg = await ask(core.frames_register_prior(build, await ctx.require("copies-wasm")), s => (s.kind === "registered" && String(s.delegate).includes(keyOf(build))) || s.kind === "refused", "registering the copies delegate", 180000);
      if (reg.kind !== "registered") throw new Error(`the node refused the copies delegate: ${reg.said}`);
      here = Promise.resolve(true);
      // (FREENET ENDED what this build followed when it was unregistered, and kept its copies: told, it follows anew.)
      await to(build, core.frames_copies_registered(build), "the copies delegate to follow anew");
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
  async function handed(name, rank, ids, add, root) {
    await registered();
    const { self } = await (await ctx.require("space")).account.strict();
    const list = `${self}/${name}`;
    const all = new Uint8Array(ids.flatMap(i => [...bytes(i)]));
    const missed = new Set();
    for (;;) {
      const a = await to(build, core.frames_copies_hand(build, list, rank, add, all, root), "what is to be copied");
      const want = (a?.wanted ?? []).filter(id => !missed.has(id));
      if (!a?.wanted) return false;
      if (!want.length) {
        if (!missed.size || !root) return missed.size === 0;
        // (A tree with some of its blocks here nowhere: copied without them — its groups rebuild those.)
        const rest = ids.filter(id => !missed.has(id));
        await to(build, core.frames_copies_hand(build, list, rank, add, new Uint8Array(rest.flatMap(i => [...bytes(i)])), root), "what is to be copied");
        return true;
      }
      for (const id of want) if (!(await tell(id))) missed.add(id);
    }
  }
  // PUT BACK NOW (`storage`: a table's head or blocks were not found, before it is shown as empty or written). BY THIS
  // PAGE, as a carried write is (`identity.carryForNode`; freenet to 0.2.160 serves a page what a CLIENT put here, not what
  // a delegate did): the copies in answers of a few, blocks first, each answer's put together. true: all are; false: no
  // copy of it; null: some are not, or no answer. Not in turn: a long list being handed is not waited for.
  async function back(id) {
    try {
      return await putBack(id);
    } catch (e) {
      ctx.log("copies", { what: `a lost table is not back yet: ${e?.message ?? e}` });
      return null;
    }
  }
  async function putBack(id) {
    if (!(await isHere())) return false; // (no copy of anything here)
    core.set_tail_code(await ctx.require("tail-wasm"));
    core.set_sealed_code(await ctx.require("sealed-wasm"));
    core.set_block_code(await ctx.require("block-wasm"));
    for (let after, n = 0; ; ) {
      const a = await to(build, core.frames_copies_back(build, bytes(id), after), "a table's copies, to put back");
      if (!a?.had) return false;
      const put = await Promise.all(a.puts.map(async p => {
        const [key, frames] = core.frames_copy(p.code, p.params, p.state) ?? [];
        return key && (await ask(frames, x => (x.kind === "put" && x.key === key) || x.kind === "refused", "a copy put back", 60000)).kind === "put";
      }));
      n += put.length;
      if (!put.every(Boolean)) {
        ctx.log("copies", { what: `a lost table is not all back: ${put.filter(x => !x).length} of ${put.length} contract(s) not taken` });
        return null;
      }
      if (!a.next) return ctx.log("copies", { what: `a lost table put back: ${n} contract(s)` }), true;
      after = a.next;
    }
  }
  async function copy(id) {
    await registered();
    const a = await to(build, core.frames_copies_back(build, bytes(id)), "a copy, to be read");
    const p = a?.puts.at(-1);
    return p ? bytes(p.state) : null;
  }
  // PLACES GIVEN BACK. Freenet follows 256 contracts for a delegate and ends none of them (freenet-core #5600) but by
  // unregistering it; the copies stay on the node. So once something waits for a place and STALE of them are held for what
  // is in no list any more (or matters less), this build is unregistered and registered again, once a page at most.
  const STALE = 24;
  let renewed = false;
  async function look() {
    await registered();
    const s = await to(build, core.frames_copies_status(build), "what is copied");
    if (renewed || !s?.waiting || s.stale < STALE) return s;
    renewed = true;
    ctx.log("copies", { what: `${s.waiting} contract(s) wait to be followed, ${s.stale} followed are in no list any more or matter less: registered again` });
    await ask(core.frames_unregister_prior(build), x => x.kind !== "partial", "the copies delegate unregistered", 30000);
    ready = here = null;
    await registered(true);
    return s;
  }
  async function gone(under) {
    if (!(await isHere())) return true; // (nothing is held here)
    const { self } = await (await ctx.require("space")).account.strict();
    return !!(await to(build, core.frames_copies_let_go(build, under.map(u => `${self}/${u}`).join("\n")), "copies to let go"))?.taken;
  }
  return {
    build,
    back,
    letGo: under => inTurn(() => gone(under)),
    copy,
    hand: (name, rank, ids, { add = false, root } = {}) => inTurn(() => handed(name, rank, ids, add, root ?? undefined)),
    look: () => inTurn(look),
  };
}
