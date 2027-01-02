// VOUCH, a capability: an account's public VOUCHES (docs/REPUTATION.md §8) — "I vouch for B" or its withdrawal — each a
// SIGNED ITEM (`reputation::item`: signed by this node, the account's device, through the identity's `VouchSign`)
// stored as the row for B in the account's public tail `vouches`, which only the account writes: what stands is what is
// there. Dated by the voucher's own clock (unix seconds): a claim, used only to tell the newer of two statements by the
// same person — no shared clock, so nobody has to be online for a vouch to be made. And B's LIST (`index.pointAbout`,
// a public bag) told that this account has something about them: where a page finds B's vouchers, each then checked in
// the voucher's own table.
//
//   const vouch = await ctx.require("vouch");
//   vouch.has(did)  await vouch.set(did, on)  await vouch.mine() → [did]  vouch.BUDGET
//   await vouch.of(did, { named }) → [item bytes]   // whom they vouch for (and whom no longer). `named`: read by the
//                                             // table's name, whatever their card lists (below)
//   vouch.onChange(fn)                        // a table read here changed
//   await vouch.claims(did) → [did]           // who SAYS they vouch for them: to be checked with `of`
export async function start(ctx) {
  const [directory, space, auth, node, membership, index, idlogCode] = await Promise.all(["directory", "space", "auth", "node", "membership", "index", "idlog-wasm"].map(n => ctx.require(n)));
  const { core, glue } = node;
  const Core = glue.CraftworksCore;
  const BUDGET = 10;
  const TABLE = "vouches";
  const bytes = (await ctx.require("node")).bytes;
  const hexOf = (await ctx.require("node")).hex;
  let mineOpen = null;
  // (A VISITOR has none, and nothing is kept for one: someone logging in is asked again. Until 12-28 it read the id of
  // nobody, on every page a visitor opened that shows a person.)
  const mine = async () => {
    const me = await space.account.strict();
    if (!me) return null;
    // (One that failed is asked again, never kept.)
    return (mineOpen ??= directory.publicOf.strict(me.id, TABLE).catch(e => {
      mineOpen = null;
      throw e;
    }));
  };
  // A table's rows as signed items (rows from before signing — not items — are left out).
  const items = t =>
    (t?.rows() ?? []).flatMap(r => {
      try {
        const b = bytes(r.value);
        const v = Core.vouch_item_read(b);
        return v ? [{ to: r.key, item: b, ...v }] : [];
      } catch {
        return [];
      }
    });

  // (Newer than what it replaces, whatever this device's clock says: a withdrawal always wins over its vouch.)
  const now = () => Math.floor(Date.now() / 1000);
  const stamp = (t, did) => Math.max(now(), (items(t).find(v => v.to === did)?.at ?? 0) + 1);

  // SIGN one: this node signs the message, the core builds the item (reading the key log it needs first).
  async function sign(to, on, at) {
    const me = await auth.check.strict();
    const toBytes = glue.did_bytes(to);
    const a = await auth.identity.vouchSign(Core.vouch_message(me.didBytes, toBytes, at, on));
    if (!a?.signed) throw new Error(`this node did not sign (${a?.refused ?? "no answer"})`);
    const creds = await membership.credentials();
    for (let round = 0; round < 4; round++) {
      const r = core.vouch_item(idlogCode, me.didBytes, toBytes, at, on, bytes(me.member), creds, bytes(a.signed));
      if (r.item) return r.item;
      await Promise.all((r.want ?? []).map(id => node.read(bytes(id), "reading a key log", { absent: true, made: true })));
    }
    throw new Error("the account's key log could not be read");
  }

  const listOf = index.vouchesFor;

  async function set(did, on) {
    const t = await mine();
    if (!t) throw space.loginNeeded();
    const standing = items(t).filter(v => v.on && v.to !== did).length;
    if (on && standing >= BUDGET) throw new Error(`you vouch for ${BUDGET} people at most — withdraw one first`);
    const item = await sign(did, on, stamp(t, did));
    await t.put(did, hexOf(item));
    const me = await auth.check.strict();
    if (on) await index.pointAbout(listOf(did), { from: glue.did_of(me.didBytes) }).catch(e => ctx.failed("vouch", e, `their list: ${e.message ?? e}`));
  }
  // BY NAME (`named`): a card names its person's tables, and a node may hold an OLD copy of the card (12-27, live: Wren's
  // first vouch saved, on both nodes and in the list — and never looked for on one, whose copy of Wren's card was two
  // steps behind). So where a vouch is KNOWN to be — where trust starts, or by someone the list names — it is read
  // whatever the card says. The rest by the card: a table nobody made gets no answer. (One's own: as it is written.)
  const followed = new Set();
  const fns = new Set();
  async function of(did, { named = false } = {}) {
    const me = await space.account.strict();
    const t = await (me?.id === did ? mine() : directory.publicOf.strict(did, TABLE, named ? { unlisted: true } : {}));
    if (t && !followed.has(t)) followed.add(t), t.onChange?.(() => fns.forEach(f => f()));
    // (DECIDED: a table the network has not answered for is not one without vouches.)
    const s = t ? ((await t.decided?.()) ?? t.state)?.s : "unknown";
    if (s === "unknown") throw new Error("whom they vouch for has not been read yet");
    return t.absent ? [] : items(t).map(v => v.item);
  }
  // (Made with the account, and its card says so: one not said is not asked for. Whoever vouches for them is then found from
  // where trust starts, as everybody is, until their own page has made it: `directory.publish`.)
  const claims = async did => ((await directory.card(did))?.vouchable ? (await index.about(listOf(did), { bags: 2 })).from : []);
  let held = [];
  ctx.background("vouch: mine", mine().then(t => {
    held = items(t);
    t?.onChange?.(() => (held = items(t)));
  }));
  const has = did => held.some(v => v.to === did && v.on);

  return {
    BUDGET,
    has,
    set,
    mine: ctx.total("vouch.mine", () => [], async () => items(await mine()).filter(v => v.on).map(v => v.to)),
    onChange: f => fns.add(f),
    of: ctx.total("vouch.of", () => [], of),
    claims: ctx.total("vouch.claims", () => [], claims),
  };
}
