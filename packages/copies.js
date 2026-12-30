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
//   await copies.held(id)                          // the ids of a table's pieces copied here (its head's too); null: no copy
//   await copies.has(id)                           // whether this one contract, no table's block, is copied here
//   await copies.shorten("t/…", 3, ids, { root }) // a list being let go of, a piece at a time (`keep`: letGoOf); null: no answer
//   copies.short(name)                             // the ids left out of a list as last handed: this node had them not
//   copies.room                                    // how many contracts it takes (`copies/src/lib.rs`: IDS_MAX; and 40 MB)
//   copies.build                                   // which build of it this is
export async function start(ctx) {
  const node = await ctx.require("node");
  const { core, ask, bytes, hex } = node;
  // `<key>:<code hash>` a line: this release's build, then the earlier ones.
  const [build, ...earlier] = new TextDecoder().decode(await ctx.require("copies-build")).split("\n").filter(Boolean);
  const keyOf = b => b.split(":")[0];

  // ONE QUESTION AT A TIME (the node keeps 8 of a delegate's and refuses the rest), but for how contracts are made (`TOLD`).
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
  // REGISTERED on a node that lacks it, once a page.
  let ready = null;
  const registered = () =>
    (ready ??= (async () => {
      if (await isHere()) return;
      const reg = await ask(core.frames_register_prior(build, await ctx.require("copies-wasm")), s => (s.kind === "registered" && String(s.delegate).includes(keyOf(build))) || s.kind === "refused", "registering the copies delegate", 180000);
      if (reg.kind !== "registered") throw new Error(`the node refused the copies delegate: ${reg.said}`);
      here = Promise.resolve(true);
      ctx.log("copies", { what: "the copies delegate registered on this node" });
    })().catch(e => {
      ready = null;
      throw e;
    }));

  // THE BUILDS BEFORE IT told to let go, then unregistered: each would go on putting back what it last held, tables let go
  // since too. By EVERY page once, as soon as this build has been handed what is to be copied (`look`) — not by the one that
  // registered it alone: that page closed, or an answer that never came, and no later one ever told them (12-29, a live
  // node: v496's build still copying beside v501's at v507). Not there: "missing", at once.
  let tries = 3;
  let ending = null;
  const endEarlier = () =>
    (ending ??= (async () => {
      const left = [];
      for (const b of earlier) {
        const a = await ctx.optional("copies: an earlier build to let go", to(b, core.frames_copies_clear(b), "an earlier copies delegate to let go"), () => false);
        if (a === false) left.push(b);
        else if (a) await ctx.optional("copies: an earlier build unregistered", ask(core.frames_unregister_prior(b), s => s.kind !== "partial", "unregistering an earlier copies delegate", 30000), () => null);
      }
      if (left.length && --tries > 0) (earlier.splice(0, earlier.length, ...left), (ending = null)); // (The next look's.)
    })());

  // HOW ONE IS MADE, told: false — this node has it not (asked again when its list is next handed).
  async function tell(id) {
    if (!(await node.whole(id, "how a contract is made, for its copy"))) return false;
    const m = core.frames_copies_made(build, bytes(id));
    const a = m && (await to(build, m, "how a contract is made"));
    if (a?.code) await to(build, core.frames_copies_code(build, bytes(id)), "a contract's code");
    else core.copies_told(bytes(id));
    return !!a?.taken;
  }
  // WHAT WAS LEFT OUT of a list as last handed: the ids this node could not tell the making of (12-29, 0.2.160: a question
  // with no answer, and a conversation copied in part was taken for whole).
  const short = new Map(); // a list's name → those ids
  const TOLD = 4;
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
        missed.size ? short.set(name, missed) : short.delete(name);
        if (!missed.size || !root) return missed.size === 0;
        // (A tree with some of its blocks here nowhere: copied without them — its groups rebuild those.)
        const rest = ids.filter(id => !missed.has(id));
        await to(build, core.frames_copies_hand(build, list, rank, add, new Uint8Array(rest.flatMap(i => [...bytes(i)])), root), "what is to be copied");
        return true;
      }
      // (`TOLD` AT ONCE, 12-30: one after another, each two answers of the node, 0.5 s a piece over a line of 240 ms: four of a table's
      // five minutes. Not more: the node keeps 8 of a delegate's questions, whoever asks, and refuses the rest.)
      await Promise.all(Array.from({ length: TOLD }, async () => {
        for (let id; (id = want.pop()); ) if (!(await tell(id))) missed.add(id);
      }));
    }
  }
  // A LIST ON ITS WAY OUT, handed shorter: nothing asked of how its pieces are made. How many of them the delegate was never
  // told of (so: it has them listed); null: no answer.
  async function shorter(name, rank, ids, { add = false, root } = {}) {
    if (!(await isHere())) return 0;
    const { self } = await (await ctx.require("space")).account.strict();
    const a = await to(build, core.frames_copies_hand(build, `${self}/${name}`, rank, add, new Uint8Array(ids.flatMap(i => [...bytes(i)])), root), "a list to let go, handed shorter");
    return a?.wanted ? a.wanted.length : null;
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
  async function codes() {
    core.set_tail_code(await ctx.require("tail-wasm"));
    core.set_sealed_code(await ctx.require("sealed-wasm"));
    core.set_block_code(await ctx.require("block-wasm"));
  }
  async function putBack(id) {
    if (!(await isHere())) return false; // (no copy of anything here)
    await codes();
    for (let after, n = 0; ; ) {
      const a = await to(build, core.frames_copies_back(build, bytes(id), after), "a table's copies, to put back");
      if (!a?.had) return false;
      const put = await Promise.all(a.puts.map(async p => {
        const [key, frames] = core.frames_copy(p.code, p.params, p.state) ?? [];
        return key && (await ask(frames, x => (x.kind === "put" && x.key === key) || x.kind === "refused", "a copy put back", node.WAIT.save)).kind === "put";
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
  // WHICH of a table's are copied: read off what it would put back (its answers carry the states, so only where the counts
  // of `look` say that something is not copied). `head`: its head's copy, hex: a tail's state, its tree's root in it.
  async function heldOf(id) {
    await registered();
    await codes();
    const ids = new Set();
    for (let after; ; ) {
      const a = await to(build, core.frames_copies_back(build, bytes(id), after), "which of a table's pieces are copied");
      if (!a) throw new Error("the copies delegate did not answer");
      if (!a.had) return null;
      for (const p of a.puts) {
        const at = core.frames_copy(p.code, p.params, p.state)?.[0];
        const one = at && hex(node.glue.CraftworksCore.id_bytes(at));
        if (at) ids.add(one);
        if (one === id) ids.head = p.state;
      }
      if (!a.next) return ids;
      after = a.next;
    }
  }
  const hasOf = async id => {
    if (!(await isHere())) return false; // (no copy of anything here; asked all the same, 0.2.160 gave no answer in 90 s)
    const a = await to(build, core.frames_copies_back(build, bytes(id)), "whether a contract is copied");
    if (!a) throw new Error("the copies delegate did not answer");
    return a.had;
  };
  async function gone(under) {
    if (!(await isHere())) return true; // (nothing is held here)
    const { self } = await (await ctx.require("space")).account.strict();
    return !!(await to(build, core.frames_copies_let_go(build, under.map(u => `${self}/${u}`).join("\n")), "copies to let go"))?.taken;
  }
  return {
    build,
    room: 4096,
    short: name => short.get(name) ?? new Set(),
    held: id => inTurn(() => heldOf(id)),
    has: id => inTurn(() => hasOf(id)),
    back,
    letGo: under => inTurn(() => gone(under)),
    copy,
    hand: (name, rank, ids, { add = false, root } = {}) => inTurn(() => handed(name, rank, ids, add, root ?? undefined)),
    shorten: (name, rank, ids, how) => inTurn(() => shorter(name, rank, ids, how)),
    look: () =>
      inTurn(async () => {
        await registered();
        const st = await to(build, core.frames_copies_status(build), "what is copied");
        if (st?.known) ctx.background("copies: the earlier builds ended", endEarlier());
        return st;
      }),
  };
}
