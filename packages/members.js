// MEMBERS AND KEYS ON BEEKEM (docs/proposals/members-and-keys-beekem.md, K3): each group's KEYS are a BeeKEM tree; who
// should hold them is the list (the acts). A SPACE's tree is the NODE's (G2c 3b, FOUNDATION "ONE PICTURE, ONE
// DECIDER"): its round merges every device's operations through our check, reconciles, makes the root, enters by
// itself, holds the generations — this page ASKS it (`identity.decide`) and shows what it said. The ACCOUNT's tree too
// (G2c 3d): its node's account round alone (`account()` asks and shows). BeeKEM is its own package, loaded here only
// for this account's own member ids (`me`, `deviceMember`).
//
//   const g = (await ctx.require("members")).group(sp)
//   await g.reconcile()                // the node asked: its round for the space run now — what it said
//   g.placed()  g.members()            // as the node last said: this account in its tree; the member ids placed
//   await g.holds(did)                 // the node's tree places that account (its word: `Decided.accounts`)
//   await g.writing()                  // [generation, secret] the node marks to write with
export async function start(ctx) {
  const [storage, space, directory, auth, node] = await Promise.all(["storage", "space", "directory", "auth", "node"].map(n => ctx.require(n)));
  const { glue } = node;
  const G = await ctx.require("groups-glue");
  await G.default({ module_or_path: await ctx.require("groups-wasm") });
  const hexOf = node.hex;
  const bytes = node.bytes;

  // THIS ACCOUNT's member (one per account: every device derives it from the account's member seed) — its card says
  // it, for whoever adds it: written there by THIS NODE, in the round that reads the card without it (G2c 3c/3d.4,
  // `account_round::own_member`). The page never writes it (8750b33: written only after a `publish` a fresh
  // registration refuses — B's card named no member in 5 of 6 live k92 runs).
  let mine = null;
  async function me() {
    if (mine) return mine;
    // (The identity's answer: `{ spaceMember: { seed, credential } }`, or why not — as `keys` reads it.)
    const r = await auth.identity.spaceMember();
    const m = r?.spaceMember;
    if (!m) throw new Error(`no member for groups here: ${r?.refused ?? JSON.stringify(r)}`);
    const [id, leaf] = G.beekem_member(bytes(m.seed));
    mine = { seed: bytes(m.seed), id, leaf: hexOf(leaf), cred: m.credential };
    return mine;
  }

  // AN ACCOUNT's member, from its card (its credential checked: the signing key it names, signed by the data key its
  // key log names — the one check `storage`'s writers use).
  // `{ why }` when it is not (said: a refusal names its cause).
  // (Each account's member, once FOUND: kept until their card changes — the door follows it, and follows a card not
  // there yet until it appears (`directory.onDevices`). A member not found is never kept (R4): asked again, the door
  // answers from what it holds — no GET until it moves.)
  const memberRead = new Map(); // did → member
  const memberWatched = new Set();
  const cardSaid = new Map(); // did → what its card, read with no member, was said to hold
  async function memberOf(did) {
    if (!memberWatched.has(did)) {
      memberWatched.add(did);
      directory.onDevices(did, () => memberRead.delete(did));
    }
    if (memberRead.has(did)) return memberRead.get(did);
    const m = await memberOfNow(did);
    if (!m.why) memberRead.set(did, m);
    return m;
  }
  async function memberOfNow(did) {
    // THIS ACCOUNT's own member: its identity's (`me`), never waited for on its own card coming back from the network
    // (11-03, release101 k90: B's page held the add of B's own member "card not read" past 3 minutes — the card PUT
    // from this very node minutes before). Its replaced members still from the card, when it is there.
    const own = (await ctx.optional("members: who is logged in", () => auth.check(), () => null))?.did === did;
    // (FRESH: a card just written elsewhere — a member being added — is read as it is now, not as last seen.)
    const card = await directory.card(did, { fresh: true });
    if (own) {
      const m = await me();
      const idlogCode = await ctx.require("idlog-wasm");
      const was = (card?.was ?? []).map(v => JSON.parse(node.core.beekem_superseded(idlogCode, glue.did_bytes(did), v))).filter(x => !x.why).map(x => ({ did, id: x.id, leaf: x.leaf }));
      // (`value`: its card's member value, as its node writes it (`account_round::own_member`) — what an add's binding carries, #68.)
      return { did, id: m.id, leaf: m.leaf, was, value: JSON.stringify({ cred: m.cred, leaf: m.leaf }) };
    }
    if (!card) return { why: "no card" };
    // The members it REPLACED (K8.7), each checked against its key log (a data key it had, not its current one) — read
    // even before its new member is on its card (10-28 review: right after a move, its old member's history was
    // refused until the account's next page put the new one there).
    const idlogCode = await ctx.require("idlog-wasm");
    const was = (card.was ?? []).map(v => JSON.parse(node.core.beekem_superseded(idlogCode, glue.did_bytes(did), v))).filter(x => !x.why).map(x => ({ did, id: x.id, leaf: x.leaf }));
    // (No member on its card YET: the account has not opened a release since BeeKEM — it is added once it does.)
    // (WHAT was read, said once per card state: its seq and rows — a member written there that a reader does not see is
    // told from one never written, 11-27.)
    if (!card.beekem) {
      const said = `${did.slice(12, 20)}: its card read with no member — ${card.state ?? "?"} at seq ${card.seq}, rows ${(card.rowKeys ?? []).filter(k => !k.startsWith("beekem-was/")).join(",") || "none"}`;
      if (cardSaid.get(did) !== said) (cardSaid.set(did, said), ctx.log("members", { what: said }));
      return { why: "no member on its card yet (not opened since BeeKEM)", was };
    }
    // THE CHECK (`account::beekem_member`, the node's too).
    const m = JSON.parse(glue.beekem_member(glue.did_bytes(did), (await directory.dataKey(did)) ?? "", card.beekem));
    return m.why ? { why: m.why, was } : { did, id: m.id, leaf: m.leaf, was, value: card.beekem };
  }

  // A SPACE's KEYS, AS THE NODE KEEPS THEM (G2c 3b, FOUNDATION "ONE PICTURE, ONE DECIDER"): this page decides nothing
  // of a space's tree — no merge, no reconcile, no root, no entry, no generation held, no bridge. It ASKS its node
  // (`identity.decide`: the space's round run in that request — the reads it waits on answered first) and SHOWS what the
  // node said: whether its tree places this account, the members it places, the mark it writes with. Each space's
  // keys (its generations, its history) are the identity's, read through `access`/`storage` as ever.
  // (The node's twin of each path this page dropped: `decide::create`/`enter`/`reconcile`/`retire`/`due`,
  // `keys_round`'s bindings, republish and bridge crossing, `history_round::ask` — each with an offline test that the
  // node alone reaches the page's result, `delegate/src/follow_tests.rs` `g2c3b_*`.)
  const groups = new Map();
  const norm = x => (typeof x === "string" ? x.toLowerCase() : hexOf(x));
  // (The generations of a space's tree: numbered from 2^24 — below it, the MLS epochs of a space from before its tree.)
  const FIRST_GENERATION = 2 ** 24;
  function group(sp) {
    if (groups.has(sp.id)) return groups.get(sp.id);
    // WHAT THE NODE LAST SAID of this space (`Decided`): `{ placed, members, writing, why }` — `current` until the node
    // decides on it again (`craftworks:node-decided`, upkeep's `absorb`): a judgement on it asks again then.
    let said = null;
    let current = false;
    // (Its MARK MOVED in the answer — the first one this page heard, or another: the space's tables told
    // (`craftworks:keys`), as the page's own hold of a generation told them — a table read before the node held its
    // generation reads again. G2c 3b, k90-kick-closed on fx: C's page, loaded after the kick, read the space's tables
    // before its node's round held the new generation, and nothing told them after.)
    const ask = async (write = false) => {
      const was = said?.writing ?? null;
      said = (await auth.identity.decide(sp.idBytes, { write })) ?? said;
      current = !!said;
      if (said?.writing != null && String(said.writing) !== String(was)) dispatchEvent(new CustomEvent("craftworks:keys", { detail: { space: sp.id } }));
      return said;
    };
    const held = async () => (await ctx.optional("members: the space's generations held", auth.identity.epochSecrets(sp.idBytes, 2 ** 62), () => [])).filter(([n]) => Number(n) >= FIRST_GENERATION);
    const handle = {
      // ASKED (the node's round for this space, in the request): what it said.
      reconcile: () => ask(),
      sync: () => ask(),
      // (`null` until the node was asked here — never "not placed" from nothing said.)
      placed: () => (said ? !!said.placed : null),
      // What the node says NOW: asked again only once it decided on the space since (`moved`) — the state shown.
      said: async () => (current ? said : ask()),
      members: () => [...(said?.members ?? [])],
      // Whether the node's tree HOLDS an account (K8.2): the NODE's word (`Decided.accounts`: each placed member's
      // account as its whole picture's list names it — G2c 3e), never a card this page reads itself.
      holds: async did => {
        if (!current) await ask();
        return (said?.accounts ?? []).includes(did);
      },
      // The generation NUMBERS of the space's tree the identity holds (no secret).
      generationNumbers: async () => (await held()).map(([n]) => String(n)),
      // THE GENERATION TO WRITE WITH, as the NODE marks it (G2c 3a — asked, `identity.writing`): `[n, secret]`, its
      // secret the identity's. None marked: refused, naming the node's case.
      writing: async () => {
        const d = await auth.identity.writing(sp.idBytes);
        said = d ?? said;
        current = !!said;
        if (d?.writing == null) throw new Error(`no generation to write with yet — ${d?.why || "the node marked none"}`);
        const secret = (await held()).find(([n]) => Number(n) === Number(d.writing))?.[1];
        if (!secret) throw new Error(`the node marks generation ${d.writing}, which this identity does not hold`);
        return [String(d.writing), secret];
      },
      me,
      // (The node decided on it again: what it said before no longer current.)
      moved: () => (current = false),
    };
    groups.set(sp.id, handle);
    return handle;
  }
  // THE NODE DECIDED ON A SPACE (upkeep's `absorb`, each of its steps): what it said asked again when next shown, AND
  // the space's tables told its keys may have moved (`craftworks:keys`) — the generations it holds are this page's
  // identity's, which this page's own `keepGenerations` used to tell them of (G2c 3b, k87-rot on fz: the node held the
  // space's generation, the page's board, read once without it, was never read again).
  addEventListener("craftworks:node-decided", ({ detail }) => {
    if (!detail?.space || /^0+$/.test(String(detail.space))) return;
    groups.get(detail.space)?.moved();
    dispatchEvent(new CustomEvent("craftworks:keys", { detail: { space: detail.space } }));
  });
  // A READ OF A SPACE's TABLE FOUND NO KEY for one of its epochs (`storage`'s `craftworks:key-missing`): its NODE asked
  // at once (`Decide`: its round holds every generation its tree reaches; the identity noted the key missing, and the
  // node's history step asks the members for an epoch nobody here holds — G2c 3c) and, when the identity holds that
  // epoch NOW, the space's tables told (`craftworks:keys`). Once per space and epoch a page. (A key it holds only later —
  // its history kept by the node — tells them through upkeep's `history-received`.)
  const gapAsked = new Set();
  // AN ACCOUNT TABLE's GENERATION NOT HELD (`space: null` — a table sealed with a generation of the account's tree this
  // identity lacks): the account's NODE asked (`Decide`: its round reads the channel in the request) until it holds that
  // generation — again at each change of the account's channel, at most every `ACCOUNT_KEY_EVERY`, `ACCOUNT_KEY_ASKS`
  // asks — and then the account's tables told (`craftworks:keys`). G2c 3d took the page's account tree, which told them
  // as it kept a generation; nothing told them after (live k95-long-tree on 17a0280: fy's node held fx's newest
  // generation at 14:07:48, fy's `pins` stayed "no key here for epoch 393403833" past the probe's 4 minutes).
  const ACCOUNT_KEY_EVERY = 15000;
  const ACCOUNT_KEY_ASKS = 20;
  const accountAsked = new Set();
  const accountKeyMissing = e => {
    if (accountAsked.has(e)) return;
    accountAsked.add(e);
    ctx.background("members: the node asked for an account generation", (async () => {
      const t = await account();
      const channel = space.tables?.channel ? await ctx.optional("members: the account's channel", storage.table(space.tables.channel), () => null) : null;
      for (let n = 0; n < ACCOUNT_KEY_ASKS; n++) {
        await ctx.optional("members: the account's node asked", t.sync(), () => null);
        if (t.generationNumbers().includes(String(e))) return void dispatchEvent(new CustomEvent("craftworks:keys", { detail: {} }));
        // (Asked again when the channel changes, or after `ACCOUNT_KEY_EVERY` at most.)
        await new Promise(r => {
          let off = null;
          const done = () => (clearTimeout(tm), typeof off === "function" && off(), r());
          const tm = setTimeout(done, ACCOUNT_KEY_EVERY);
          off = channel?.onChange?.(done);
        });
      }
      ctx.log("members", { what: `the account's generation ${e} not held by its node after ${ACCOUNT_KEY_ASKS} asks: its tables read it once a change brings it` });
      accountAsked.delete(e);
    })());
  };
  addEventListener("craftworks:key-missing", ({ detail }) => {
    const e = Number(detail?.epoch);
    if (detail?.space == null && Number.isFinite(e)) return accountKeyMissing(e);
    const id = String(detail?.space ?? "");
    if (!id || !Number.isFinite(e) || gapAsked.has(`${id}|${e}`)) return;
    gapAsked.add(`${id}|${e}`);
    ctx.background("members: the node asked for a space's key", (async () => {
      const sp = (await space.mine.strict()).find(s => s.id === id);
      if (!sp) return;
      const g = group(sp);
      await g.reconcile();
      if ((await auth.identity.epochSecrets(sp.idBytes, e + 1)).some(([n]) => Number(n) === e)) dispatchEvent(new CustomEvent("craftworks:keys", { detail: { space: id } }));
    })());
  });

  // THE ACCOUNT's TREE IS ITS NODE's (G2c 3d, FOUNDATION "ONE PICTURE, ONE DECIDER"): this page merges no operation,
  // writes no leaf, no escrow, no key change, holds no generation and runs no clock for it — its node's account round
  // does each (`account_round`: the tree from its saved form, the reconcile to the devices list, concurrent heads, this
  // device's leaf `d/`, the escrows `g/`/`m/`, the `m/` copies a device from before the tree opens, the channel's
  // flush, the removal on the old channel by the remover's node, the rotated seed adopted). This page ASKS it
  // (`identity.decide()` — the account's round run in the request, the reads it waits on answered first) and SHOWS
  // what it said: whether its tree places this device (and no device the list put out), the devices it places, the
  // generations the identity holds. A key change of this device's own leaf is ASKED (`rotate`: `Decide { why: rotate }`)
  // — the node makes it from a settled picture.
  //   const t = await (await ctx.require("members")).account()
  //   await t.reconcile()    t.placed()  t.members()  t.generationNumbers()    await t.rotate()
  let accountShown = null;
  async function account() {
    if (accountShown) return accountShown;
    if (!(await space.account())) throw new Error("nobody is logged in");
    let said = null;
    const ask = async (o = {}) => (said = (await auth.identity.decide(undefined, o)) ?? said);
    accountShown = {
      // ASKED (the node's account round, in the request): what it said.
      reconcile: () => ask(),
      sync: () => ask(),
      // A KEY CHANGE of this device's own leaf, made by its node (G2c 3d).
      rotate: () => ask({ rotate: true }),
      // (As the node last said: placed, and no device the list put out still placed — `Decided.placed`.)
      placed: () => !!said?.placed,
      members: () => [...(said?.members ?? [])],
      generationNumbers: () => (said?.generations ?? []).map(String),
      said: () => said,
    };
    return accountShown;
  }
  // (THIS DEVICE's MEMBER ON ITS CARD — `me` — is written by `keys`' card step once its keys are ready; the account's
  // tree is its node's: no job of this page reconciles it — G2c 3d, its 10-minute job deleted.)

  // A DEVICE's MEMBER in the account's tree, of the seed its delegate keeps (hex): what its credential names (K8.6).
  const deviceMember = seed => String(G.beekem_member(seed)[0]).toLowerCase();
  return { group, account, me, memberOf, deviceMember };
}
