// STATEMENT, a service (TOKEN §7d): every open page PUBLISHES the current epoch's STATEMENT if nobody has yet — anyone
// may (the two rules) — computed from every vouch registry up to it (`core.statement_build`: reputation as of the
// epoch's start, each signed item verified by its voucher's key log), its tree's blocks put through the BLOCKS door
// (public Block contracts), its root posted in the epoch's STATEMENT BAG. Witnesses check and sign a posted root; every page computes the same root from the same registries. Then THE ALLOWANCE (TOKEN §7d): if the
// treasury escrowed the epoch's pot and nobody decided its program yet, this page puts its VERDICT (each line owed,
// proven under the root) and the treasury's release — `allowance_verdict`; anyone may, nobody has to stay online.
//
//   (await ctx.require("statement")).status()   // { epoch, root, lines } of the last one this page published
//   await statement.proven(epoch, did)        // the epochs an account (hex) proved keeping in, as of `epoch`
export async function start(ctx) {
  const [node, index, blocks, idlogCode, standingCode, beaconCode, tokenCode] = await Promise.all(["node", "index", "blocks", "idlog-wasm", "standing-wasm", "clock-wasm", "token-wasm"].map(n => ctx.require(n)));
  const { core, glue } = node;
  const Core = glue.CraftworksCore;
  const bytes = h => new Uint8Array(h.match(/../g).map(b => parseInt(b, 16)));
  const EPOCH = Core.standing_epoch(); // standing epoch (beacon heights)
  const MARGIN = Core.statement_settle(); // heights after an epoch starts before its statement is due
  const TICK = 5 * 60 * 1000;
  const state = { epoch: null, root: null, lines: null };

  const built = new Map(); // epoch → the statement this page computed (its root, what it owes)
  async function build(epoch) {
    if (built.has(epoch)) return built.get(epoch);
    // (Every read STRICT: a statement is never built over a bag that did not answer — it would leave its items out, and
    // a seated page signs the one root it computes.)
    const strict = { strict: true };
    const items = [];
    for (let e = 0; e <= epoch; e++) items.push(...(await index.bag.chain(Core.vouch_registry_address, e, "reading a vouch registry", strict)));
    // MISDEEDS (TOKEN §7d decision 3): every misdeed registry BEFORE this epoch, each proof with its bag's epoch — a
    // proof that holds zeroes its account and charges its direct vouchers (`rules::misdeed`).
    const misdeeds = [];
    for (let e = 0; e < epoch; e++) for (const it of await index.bag.chain(Core.misdeed_registry_address, e, "reading a misdeed registry", strict)) misdeeds.push([e, it]);
    // KEPT: the keepers listed the epoch before (`keeper`), their records proving it.
    const keepers = epoch > 0 ? await index.bag.chain(Core.keepers_address, epoch - 1, "reading the keepers registry", strict) : [];
    const beacon = bytes((await ctx.require("beacon")).status().id);
    // …and its statement's posted roots.
    const posted = epoch > 0 ? (await index.bag.read(Core.statement_bag_address(epoch - 1), "reading the epoch before's statement", strict)).map(p => Core.statement_posted_read(p)).filter(p => p?.epoch === epoch - 1).map(p => p.root) : [];
    // …and the posted roots of the epochs before that, within CARRY_BACK (the newest ACCEPTED statement carries each
    // account's last active epoch: one not accepted in time does not reset everyone's).
    const earlier = [];
    for (let x = epoch - 2; x >= Math.max(0, epoch - Core.statement_carry_back()); x--) {
      for (const p of await index.bag.read(Core.statement_bag_address(x), "reading an earlier statement", strict)) {
        const r = Core.statement_posted_read(p);
        if (r?.epoch === x) earlier.push([x, r.root]);
      }
    }
    const fresh = new Set(); // what this build read from the network (each keeper's record read fresh, never a held copy)
    // WHAT IT READ: each contract the node had, said it does not have, or did not answer (asked again; a statement
    // built over a record that did not answer would leave that keeper out: none is posted then).
    const reads = { got: 0, absent: [], silent: new Set() };
    // (Rounds: key logs, keepers' records, the clock, the AUDITS' drawn pieces and outputs,
    // the previous statement's lines.)
    // Rounds: each answers what the build asked; a read the build refused as not fresh is asked again (rules::statement,
    // 10-12), and what it names (a signatures container: its signers' chains) is asked next — more than 10 (fx 10-12:
    // "not built" with every read answered). Bounded, each round's reads at once.
    const ROUNDS = 40;
    for (let round = 0; round < ROUNDS; round++) {
      const r = core.statement_build(idlogCode, items, epoch, keepers, standingCode, beaconCode, beacon, tokenCode, posted, [...fresh], earlier, misdeeds);
      if (r.want) {
        await Promise.all(r.want.map(id => ctx.optional("statement: node.read", node.read(bytes(id), "reading a key log, a keeper's record or an audited piece", { absent: true }).then(got => (fresh.add(id), reads.silent.delete(id), got ? reads.got++ : reads.absent.push(id.slice(0, 8)))), () => reads.silent.add(id))));
        continue;
      }
      r.reads = { got: reads.got, absent: reads.absent, listed: keepers.length, rounds: round + 1 };
      built.set(epoch, r);
      return r;
    }
    throw new Error(`epoch ${epoch}: not built in ${ROUNDS} rounds — no answer for ${[...reads.silent].map(x => x.slice(0, 8)).join(", ") || "what it asked"} (a key log, a keeper's record or an audited piece)`);
  }
  const decided = new Set(); // epochs whose allowance this page saw decided
  const containered = new Set(); // epochs whose statement signatures container this page put
  const saidRoots = new Set();
  async function publishIfMissing() { // (and a root of its own beside another)
    const h = (await ctx.require("beacon")).status().height;
    if (h == null || h < MARGIN) return;
    const epoch = Math.floor((h - MARGIN) / EPOCH);
    const address = Core.statement_bag_address(epoch);
    const posted = await index.bag.read(address, "reading the epoch's statement");
    // POSTED unless the root this page computes is there already (a root computed elsewhere from another moment's view
    // stands beside it; witnesses sign the one they compute too). Recomputed each pass: records settle.
    built.delete(epoch);
    const mine = await build(epoch);
    // What this page computed, said once per root (its reads with it): why two pages' roots differ is in their logs.
    const said = `${epoch}/${mine.root}`;
    if (!saidRoots.has(said)) {
      saidRoots.add(said);
      ctx.log("statement", { what: `epoch ${epoch}: computed root ${mine.root.slice(0, 12)}…, ${mine.kept} kept of ${mine.reads.listed} listed (read ${mine.reads.got} in ${mine.reads.rounds} round(s); not there: ${mine.reads.absent.join(", ") || "none"})` });
    }
    if (!posted.some(p => (x => x?.epoch === epoch && x.root === mine.root)(Core.statement_posted_read(p)))) {
      const r = mine;
      await blocks.put([...r.puts], "the epoch's statement");
      await index.bag.add(address, r.posted, "posting the epoch's statement");
      Object.assign(state, { epoch, root: r.root, lines: r.lines });
      ctx.log("statement", { what: `epoch ${epoch}: root ${r.root.slice(0, 12)}…, ${r.lines} line(s), ${r.kept} account(s) kept the epoch before` });
    }
    const tokens = await ctx.require("tokens");
    if (!tokens.on) return;
    // ITS SIGNATURES CONTAINER, made empty (once an epoch here; a put never drops a held signature): a seated witness
    // with no page open — the identity delegate, which cannot create a contract — adds its signature to it.
    if (!containered.has(epoch)) {
      const params = Core.statement_witness_params(tokens.code, tokens.beacon, idlogCode, epoch);
      const none = new Uint8Array();
      await tokens.putAll([core.witness_put(tokens.code, params, none, none, none, 0)]);
      containered.add(epoch);
    }
    // THE ALLOWANCE of this epoch.
    if (!tokens.allowance || decided.has(epoch)) return;
    const r = await build(epoch);
    const { allowance, run, putAll } = tokens;
    const v = await run(() => core.allowance_verdict(tokens.code, allowance.code, tokens.beacon, idlogCode, allowance.token, epoch, r.root, r.owed, h));
    if (!v?.puts) return; // nothing escrowed to it (yet): the verdict step is done with nothing built
    await putAll(v.puts);
    decided.add(epoch);
    if (v.puts.length) ctx.log("statement", { what: `epoch ${epoch}: the allowance's verdict and release put (${r.owed.length} owed)` });
  }
  (async function loop() {
    for (;;) {
      await new Promise(r => setTimeout(r, Math.random() * TICK));
      await publishIfMissing().catch(e => ctx.log("statement", { what: e.message ?? String(e) }));
      await new Promise(r => setTimeout(r, TICK));
    }
  })();
  // The epochs the account `did` (hex) proved keeping in, as this page computes `epoch`'s statement.
  const proven = async (epoch, did) => (await build(epoch)).proven[did] ?? 0;
  // THE ROOT this page computes for `epoch` (its own build: what a seated page signs, never one posted elsewhere).
  const root = async epoch => (await build(epoch)).root;
  return { status: () => ({ ...state }), now: publishIfMissing, proven, root, settle: MARGIN };
}
