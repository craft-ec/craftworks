// MEMBERS AND KEYS ON BEEKEM (docs/proposals/members-and-keys-beekem.md, K3): each group's KEYS are a BeeKEM tree; who
// should hold them is the list (the acts). A SPACE's tree is the NODE's (G2c 3b, FOUNDATION "ONE PICTURE, ONE
// DECIDER"): its round merges every device's operations through our check, reconciles, makes the root, enters by
// itself, holds the generations — this page ASKS it (`identity.decide`) and shows what it said. The ACCOUNT's tree is
// still merged here too (K8.5; the node's round decides beside it — Phase 3d moves it): BeeKEM is its own package,
// loaded here only.
//
//   const g = (await ctx.require("members")).group(sp)
//   await g.reconcile()                // the node asked: its round for the space run now — what it said
//   g.placed()  g.members()            // as the node last said: this account in its tree; the member ids placed
//   await g.holds(did)                 // the node's tree places that account's member
//   await g.writing()                  // [generation, secret] the node marks to write with
export async function start(ctx) {
  const [storage, space, directory, auth, node] = await Promise.all(["storage", "space", "directory", "auth", "node"].map(n => ctx.require(n)));
  const { glue } = node;
  const G = await ctx.require("groups-glue");
  await G.default({ module_or_path: await ctx.require("groups-wasm") });
  const hexOf = node.hex;
  const bytes = node.bytes;

  // THIS ACCOUNT's member (one per account: every device derives it from the account's member seed) — its card says
  // it, for whoever adds it.
  let mine = null;
  async function me() {
    if (mine) return mine;
    // (The identity's answer: `{ spaceMember: { seed, credential } }`, or why not — as `keys` reads it.)
    const r = await auth.identity.spaceMember();
    const m = r?.spaceMember;
    if (!m) throw new Error(`no member for groups here: ${r?.refused ?? JSON.stringify(r)}`);
    const [id, leaf] = G.beekem_member(bytes(m.seed));
    mine = { seed: bytes(m.seed), id, leaf: hexOf(leaf), cred: m.credential };
    // (Awaited: a card this account's member is not on cannot be added by anyone — a failure is said, not lost.)
    await directory.setMember({ cred: mine.cred, leaf: mine.leaf });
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
      // (`value`: its card's member value, as `directory.setMember` writes it — what an add's binding carries, #68.)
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
      const said = `${did.slice(12, 20)}: its card read with no member — seq ${card.seq}, rows ${(card.rowKeys ?? []).filter(k => !k.startsWith("beekem-was/")).join(",") || "none"}`;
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
      // Whether the node's tree HOLDS an account (K8.2): its member, as its card names it, among those the tree places.
      holds: async did => {
        if (!current) await ask();
        const m = await memberOf(did);
        return !m.why && (said?.members ?? []).some(id => norm(id) === norm(m.id));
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
  // A READ OF A SPACE's TABLE FOUND NO KEY for one of its epochs (`storage`'s `craftworks:history-gap`): its NODE asked —
  // its round holds every generation its tree reaches — and, when the identity holds that epoch NOW, the space's tables
  // told (`craftworks:keys`). Once per space and epoch a page: an epoch nobody here holds is its history, asked of the
  // members (`conversation`). (Before 3b the page's own tree held the generations as it entered; now the node's round
  // does, perhaps just after a table first read — G2c 3b, k87-rot on fz.)
  const gapAsked = new Set();
  addEventListener("craftworks:history-gap", ({ detail }) => {
    const e = Number(detail?.below);
    const id = String(detail?.space ?? "");
    if (!id || !Number.isFinite(e) || detail?.entered || gapAsked.has(`${id}|${e}`)) return;
    gapAsked.add(`${id}|${e}`);
    ctx.background("members: the node asked for a space's key", (async () => {
      const sp = (await space.mine.strict()).find(s => s.id === id);
      if (!sp) return;
      const g = group(sp);
      await g.reconcile();
      if ((await auth.identity.epochSecrets(sp.idBytes, e + 1)).some(([n]) => Number(n) === e)) dispatchEvent(new CustomEvent("craftworks:keys", { detail: { space: id } }));
    })());
  });

  // THE ACCOUNT's TREE ON THIS PAGE (K8.5 — Phase 3d moves it to the node: its round already decides beside it): the one
  // routine, its subject the account (`sub`) — its members this account's DEVICES, its operations in the account's
  // channel, its check the devices list, the epochs it keeps the account's, what a new generation owes its escrow.
  let accountGroup = null;
  function accountTreeOf(sub) {
    if (accountGroup) return accountGroup;
    const acct = { id: "account", idBytes: sub.idBytes, name: "account" };
    let g = null;
    let queue = Promise.resolve();
    const once = f => {
      const run = x => f(x);
      return (queue = queue.then(run, run));
    };
    // (The ACCOUNT's tree is saved PER DEVICE — its members are devices: a tree saved in the account's shared table and
    // loaded by another device handed it the first device's leaf secrets, fx/fy 10-26.)
    const atOf = async () => `g2/account/${(await sub.me()).id}`;
    const state = () => storage.table("beekem");
    const feed = () => sub.feed();
    // THE SAVED FORM IN A ROW (`g3/`, FOUNDATION "A SAVED TREE HOLDS WHAT NO FEED HOLDS", 11-26): only the operations
    // this tree holds that no feed holds (`Group::save_held`) — the tree is what our check makes of the feeds' operations,
    // made again on load (`Group::restore`). A `g2/` row (the whole tree, builds before) of any size still loads.
    const heldAt = async () => (await atOf()).replace(/^g2\//, "g3/");
    async function load() {
      if (g) return g;
      const m = await sub.me();
      // (The account table read WHOLE first: a row not arrived yet read as no tree — an empty one made, then SAVED over
      // the tree another device saved, 10-24.)
      const t = await state();
      await t.settled;
      const key = await atOf();
      const hk = await heldAt();
      const held = t.rows().find(r => r.key === hk)?.value;
      const whole = held ? null : t.rows().find(r => r.key === key)?.value;
      const f = await feed();
      await f.settled;
      lastOps = f.rows().filter(x => x.value).map(opOf).filter(Boolean);
      if (held) {
        // (No check to judge by yet: an empty tree, the held operations carried — the next sync merges and judges them.)
        const c = await ctx.optional("members: the check a saved tree is restored with", sub.check(), () => null);
        const [tree, , kept] = c ? G.BeeGroup.restore(acct.idBytes, bytes(held), m.seed, lastOps, c.list) : [G.BeeGroup.empty(acct.idBytes, m.seed), null, G.beekem_held_ops(bytes(held))];
        g = tree;
        carry = [...kept];
      } else g = whole ? G.BeeGroup.load(bytes(whole), m.seed) : G.BeeGroup.empty(acct.idBytes, m.seed);
      savedHex = held ?? null;
      const kn = t.rows().find(r => r.key === `kn/${key}`)?.value;
      if (kn) g.take_known(bytes(kn));
      savedKnown = kn ?? null;
      return g;
    }
    // SAVED ONLY WHEN IT CHANGED (v401, 10-18: every save signed by the node answered nothing else in time).
    let savedHex = null;
    let savedKnown = null;
    // (Operations a restore handed back that no feed held then — kept by every save until a feed holds them; and those
    // this page wrote to the channel since it last read them.)
    let carry = [];
    let sentOps = [];
    const save = async () => {
      const h = hexOf(g.save_held([...lastOps, ...sentOps], carry));
      const k = hexOf(g.save_known());
      if (h !== savedHex) (await (await state()).put(await heldAt(), h), (savedHex = h));
      if (k !== savedKnown) (await (await state()).put(`kn/${await atOf()}`, k), (savedKnown = k));
    };
    // An operation in its row (`members::keyop_*`, the node's too): the account's are never too large for one.
    const send = async op => {
      if (!glue.keyop_inline(op)) throw new Error("an account key operation too large for its channel");
      await (await feed()).put(glue.keyop_key(op), hexOf(op));
      sentOps.push(op);
    };
    let lastOps = [];
    const opOf = row => {
      const r = JSON.parse(glue.keyop_row(row.value) ?? "null");
      return r?.op !== undefined ? bytes(r.op) : null;
    };

    // THE GENERATIONS (K4): every one reached HELD by the identity for reading; each escrowed (`sub.kept`). Each once;
    // then the tables are told (`craftworks:keys`). The one WRITTEN with is the NODE's mark (G2c 3a).
    const kept = new Set();
    async function keepGenerations(tree = g, c = null) {
      let n = 0;
      for (const [num, secret] of tree.generations()) {
        if (kept.has(num)) continue;
        await auth.identity.epochHold(Number(num), secret);
        kept.add(num);
        n += 1;
      }
      await sub.kept(tree.generations(), c);
      if (n) dispatchEvent(new CustomEvent("craftworks:keys", { detail: {} }));
      return kept.size;
    }

    // SYNC: every device's operations, merged in any order (`Group::merge_all`, the node's too).
    async function syncNow() {
      await load();
      const t = await feed();
      await t.settled;
      const c = await sub.check();
      const whole = c.whole();
      const read = t.rows().filter(x => x.value).map(opOf);
      lastOps = read.filter(Boolean);
      sentOps = [];
      const said = g.merge_all(lastOps, c.list);
      said.refused = said.refused.map(w => w.slice(0, 71));
      if (!whole) {
        said.deferred = said.refused.length;
        said.refused = [];
        said.short = "the devices list not read whole";
        life().then(l => l.transition("group", acct.id, "keys-short", { why: `the devices list not read whole: what the check takes merged, ${said.deferred} deferred (R4)` }));
      }
      if (whole) {
        // AN OPERATION NO FEED HOLDS that this device's tree holds (and our check admits), written again (`Group::
        // unpublished`, the node's too) — from every version of this device's saved tree.
        const m = await sub.me();
        const st = await state();
        const versions = [...st.versions(await heldAt()), ...st.versions(await atOf())].filter(v => v.value);
        const fromSaved = versions.flatMap(v => { try { return [...G.BeeGroup.saved_unpublished(bytes(v.value), m.seed, lastOps, c.list)]; } catch { return []; } });
        const lost = [...new Map([...g.unpublished(lastOps, c.list), ...fromSaved].map(op => [hexOf(op), op])).values()];
        if (lost.length) {
          for (const op of lost) await send(op);
          said.republished = lost.length;
          life().then(l => l.transition("group", acct.id, "keys-republished", { why: `${lost.length} operation(s) no feed held, written again from this device's tree` }));
        }
        // AFRESH FROM WHAT IS HELD TOO (`Group::rebuilt`, the node's too).
        const [fresh] = g.rebuilt(acct.idBytes, lastOps, lost, c.list);
        const reach = new Set(fresh.generations().map(([n]) => String(n)));
        await keepGenerations(fresh);
        const extra = g.generations().map(([n]) => String(n)).filter(n => !reach.has(n));
        if (extra.length && fresh.placed()) {
          await keepGenerations();
          g = fresh;
          said.rebuilt = extra;
          life().then(l => l.transition("group", acct.id, "keys-reconciled", { why: `rebuilt: a branch the check refuses dropped: generation(s) ${extra.join(", ")}` }));
        }
      }
      said.generations = await keepGenerations();
      said.misses = said.misses.slice(-3);
      await save();
      if (said.refused.length) life().then(l => l.transition("group", acct.id, "keys-refused", { why: said.refused.slice(0, 3).join("; "), n: said.refused.length }));
      if (said.waiting) life().then(l => l.transition("group", acct.id, "keys-waiting", { why: `${said.waiting} operation(s) wait: ${(said.waits ?? []).join("; ").slice(0, 300)}`, n: said.waiting }));
      return said;
    }

    // RECONCILE (K8.5): the tree made if the account has none (this device current: it places itself), entered by
    // itself (K8.6 — a words login with every placed device gone), then the one plan from a WHOLE read of the devices
    // list; concurrent heads resolved by the LOWEST placed device only (fx 10-26: two at once fed each other key changes).
    async function reconcileNow() {
      await ctx.optional("members: follow", follow(), () => null);
      const said = await syncNow();
      if (said.short) return said;
      const m = await sub.me();
      const c = await sub.check();
      if (!c.whole()) return { ...said, short: "the devices list not read whole" };
      const myDid = typeof m.id === "string" ? m.id : hexOf(m.id);
      if (!g.placed() && myDid === c.creator() && !g.members().length) {
        const [made, op] = G.BeeGroup.create(acct.idBytes, m.seed, null);
        g = made;
        await send(op);
        await save();
        said.made = true;
        life().then(l => l.transition("group", acct.id, "keys-tree-made", { why: "this device placed itself in the account's tree" }));
      }
      if (!g.placed() && g.members().length && c.listedNow.includes(myDid)) {
        const [leaf] = G.beekem_signed_leaf(m.seed);
        const add = g.add(typeof m.id === "string" ? bytes(m.id) : m.id, leaf, new Uint8Array(32));
        if (add) await send(add);
        const [rot] = g.rotate();
        await send(rot);
        await save();
        said.entered = true;
        life().then(l => l.transition("group", acct.id, "keys-tree-entered", { why: "this device, current in the devices list, entered the account's tree by itself" }));
      }
      if (!g.placed() && (await feed()).rows().some(x => x.value)) {
        const placed = [...g.members()];
        life().then(l => l.transition("group", acct.id, "keys-not-placed", { why: `this device's member ${myDid.slice(0, 8)} is not in the account's tree; it places ${placed.length}`, placed: placed.length }));
      }
      if (g.placed()) {
        const r = g.reconcile(c.cards, c.listedNow, c.ins, c.outs);
        for (const op of r.ops) await send(op);
        if (r.ops.length) await save();
        said.added = r.added;
        said.removed = r.removed;
        if (r.not.length) said.not = r.not;
        const resolves = [...g.members()].map(x => String(x).toLowerCase()).sort()[0] === myDid;
        if (resolves && !r.out) {
          const [, , op] = g.current();
          if (op) (await send(op), await save());
        }
        said.generations = await keepGenerations(g, said.waiting ? null : c);
      }
      const l = await life();
      const short = d => d.slice(0, 6);
      if (said.added?.length || said.removed?.length || said.not?.length)
        l.transition("group", acct.id, "keys-reconciled", { why: `${said.added?.length ?? 0} added (${(said.added ?? []).map(short).join(", ")}), ${said.removed?.length ?? 0} removed (${(said.removed ?? []).map(short).join(", ")}) — one key change${said.not?.length ? ` — not: ${said.not.join("; ").slice(0, 200)}` : ""}`, generations: said.generations, members: g.members().length });
      else if (g.placed()) l.transition("group", acct.id, "keys-in-step", { why: `the tree places the devices list (${g.members().length})`, generations: said.generations });
      return said;
    }

    // FOLLOWED (K4): reconciled SOON after what it decides on changes — the channel (a key change, a leaf) and the
    // devices list. One reconcile per burst, in the queue.
    let due = null;
    const soon = () => (due ??= setTimeout(() => ((due = null), ctx.background("members: the account's tree followed", once(reconcileNow))), 3000));
    let following = false;
    async function follow() {
      if (following) return;
      following = true;
      return sub.follow(soon);
    }

    accountGroup = {
      reconcile: () => once(reconcileNow),
      sync: () => once(syncNow),
      // A KEY CHANGE NOW (this device's leaf: `BeeGroup.rotate`), sent and saved — what a probe drives a long-lived tree with.
      rotate: () =>
        once(async () => {
          await syncNow();
          const [rot] = g.rotate();
          await send(rot);
          await save();
        }),
      // WHAT THE SAVE WRITES (diagnostics): the held row as saved (`g3/`), and the whole tree's size — hex bytes both.
      savedSizes: () => ({ held: savedHex?.length ?? null, whole: g ? 2 * g.save().length : null, carried: carry.length }),
      placed: () => !!g?.placed(),
      // THE GENERATION TO WRITE WITH, as the NODE marks it (G2c 3a): `[n, secret]` — its secret from what this tree reaches.
      writing: async () => {
        const d = await auth.identity.writing(undefined);
        if (d?.writing == null) throw new Error(`no generation to write with yet — ${d?.why || "the node marked none"}`);
        const tree = await once(load);
        const secret = new Map(tree.generations().map(([n, k]) => [String(n), k])).get(String(d.writing));
        if (!secret) throw new Error(`the node marks generation ${d.writing}, which this page's tree does not reach yet`);
        return [String(d.writing), secret];
      },
      // OPERATIONS read elsewhere (K8.7: the account's channel at its new address) merged through this tree's check.
      absorbOps: ops =>
        once(async () => {
          await load();
          const c = await sub.check();
          const said = g.merge_all(ops, c.list);
          await save();
          return said;
        }),
      generationsHeld: () => (g ? g.generations().map(([n, k]) => [String(n), k]) : []),
      members: () => (g ? [...g.members()] : []),
      generationNumbers: () => (g ? g.generations().map(([n]) => String(n)) : []),
      me: sub.me,
    };
    return accountGroup;
  }
  const life = () => ctx.require("lifecycle");

  // THE ACCOUNT's TREE (K8.5, FOUNDATION "THE ACCOUNT's GROUP ON BEEKEM"): the one routine above, its subject the
  // account — its members this account's DEVICES (each device's member: the group key its credential names, this
  // device's from its MLS signer seed), its operations (`o/`), signed leaves (`d/`) and generations' escrows (`g/`) in
  // the account's CHANNEL (its data key's: a words login reads it before any group key), its check the DEVICES LIST
  // (`account::device_members`, on the key log's current key). Beside MLS until K8.6: the account's tables seal with
  // its generations once it has one (the newest epoch), and each device reseals its own once.
  let accountTree = null;
  async function account() {
    if (accountTree) return accountTree;
    const keys = await ctx.require("keys");
    const acc = await space.account.strict();
    if (!acc) throw new Error("nobody is logged in");
    const didB = glue.did_bytes(acc.id);
    const ch = () => storage.table(space.tables.channel);
    const [devicesCode, idlogCode] = await Promise.all(["devices-wasm", "idlog-wasm"].map(n => ctx.require(n)));
    let mine = null;
    const meA = async () => {
      if (mine) return mine;
      const seed = await keys.deviceSeed();
      const [id] = G.beekem_member(seed);
      return (mine = { seed, id: String(id).toLowerCase() });
    };
    const opsOf = t => t.rows().filter(r => r.key.startsWith("o/") && r.value);
    const leafOf = value => {
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    };
    const ZERO = new Uint8Array(32);
    // A DEVICE FROM BEFORE THE TREE (it holds the account's MLS epochs): each generation is also sealed with a key from the
    // account's LAST MLS epoch (`m/<n>/<epoch>`: frozen since K8.6 — written by whoever reconciles and holds it), so such a
    // device that comes back (offline while another made the tree; it has no words) opens the generations made before it
    // was placed — its leaf reaches only those after. The epoch and its secret: what the identity KEEPS (the highest
    // below the first generation, `identity::account_mls_epochs`, the node's too) — no MLS code (K8.6 6c).
    // (The key: `rules::members::mls_seal_key`, the node's too.)
    const mlsKey = secret => hexOf(glue.account_mls_seal_key(typeof secret === "string" ? bytes(secret) : secret));
    const mlsEpochs = () => ctx.optional("members: the account's MLS epochs kept", auth.identity.accountEpochSecrets(), () => []);

    const openedM = new Set();
    async function openMlsSealed(t) {
      const rows = t.rows().filter(r => r.key.startsWith("m/") && r.value && !openedM.has(r.key));
      if (!rows.length) return;
      const kept = new Map((await mlsEpochs()).map(([e, s]) => [Number(e), s]));
      let n = 0;
      for (const r of rows) {
        const [, num, e] = r.key.split("/");
        const secret = kept.get(Number(e));
        if (!secret) continue;
        const plain = glue.bag_open(mlsKey(secret), bytes(r.value));
        if (!plain) continue;
        await auth.identity.epochHold(Number(num), plain);
        openedM.add(r.key);
        n += 1;
      }
      if (n) (ctx.log("account keys", { what: `${n} generation(s) of the account's tree opened with its MLS epoch` }), dispatchEvent(new CustomEvent("craftworks:keys")));
    }
    const sub = {
      me: meA,
      // The channel's operations, as the routine reads a feed (`o/` taken off their keys).
      feed: async () => {
        const t = await ch();
        return { get settled() { return t.settled; }, rows: () => opsOf(t).map(r => ({ ...r, key: r.key.slice(2) })), put: (k, v) => t.put(`o/${k}`, v), onChange: f => t.onChange(f) };
      },
      check: async () => {
        const t = await ch();
        await t.settled;
        await openMlsSealed(t);
        const m = await meA();
        // THIS DEVICE's LEAF, signed by its member (`d/<member>`): what an add encrypts to.
        if (!t.rows().some(r => r.key === `d/${m.id}` && r.value)) {
          const [leaf, sig] = G.beekem_signed_leaf(m.seed);
          await t.put(`d/${m.id}`, JSON.stringify({ leaf: hexOf(leaf), sig: hexOf(sig) }));
        }
        const leaves = new Map();
        // (The leaves and the root's makers: `groups::account_inputs`, the node's too.)
        const ops = opsOf(t).map(r => JSON.parse(glue.keyop_row(r.value) ?? "null")?.op).filter(Boolean).map(op => bytes(op));
        const inputs = JSON.parse(G.beekem_account_inputs(ops, JSON.stringify(t.rows().filter(r => r.key.startsWith("d/") && r.value).map(r => [r.key, r.value]))));
        for (const [m, leaf] of inputs.leaves) leaves.set(m, leaf);
        // THE DEVICES LIST: the group keys of the devices' credentials on the key log's current key.
        // (Its devices contract only where its card's mark lists it, else the card's credentials — `directory.devicesRead`
        // and the core's `device_creds`, the node's account round's: never a read "in case".)
        const d = await directory.devicesRead(didB);
        const devices = !!d && (d.marked || !!d.card);
        const current = devices ? [...node.core.account_device_members(devicesCode, idlogCode, didB, d.creds, d.marked)].map(x => String(x).toLowerCase()) : [];
        // (Whose operations count as authored: every device the account EVER had — a removed one's root still stands.)
        const ever = devices ? [...node.core.account_device_members_ever(devicesCode, idlogCode, didB, d.creds, d.marked)].map(x => String(x).toLowerCase()) : [];
        const writers = inputs.writers;
        return {
          // (Each device's SIGNED leaf: an add is taken only with it.)
          list: G.BeeList.account(current, ever, writers, [...leaves.entries()]),
          // (No root yet: this device, when current — two at once end on the lowest's, the other's tree dropped.)
          creator: () => writers.filter(w => ever.includes(w) || current.includes(w)).sort()[0] ?? (current.includes(m.id) ? m.id : null),
          // (EVERY device with a signed leaf, current or not: the reconcile takes out only a placed member it has a card
          // for — fx/fy 10-26, cards of the current alone left a removed device in the tree.)
          cards: [...leaves.keys()].map(id => [id, bytes(id), bytes(leaves.get(id))]),
          listedNow: current,
          ins: Object.fromEntries(current.map(id => [id, ZERO])),
          // (Whom to take out: a device that wrote its leaf here and is no longer current.)
          outs: Object.fromEntries([...leaves.keys()].filter(id => !current.includes(id)).map(id => [id, ZERO])),
          whole: () => !!devices && current.length > 0,
          // THE MLS BRIDGE OPEN (`account::mls_bridge_open` — the node's rule itself, through the core): every device ever
          // credentialed current; one out holds the MLS secret, and no `m/` is written.
          bridge: devices && node.core.account_mls_bridge_open(devicesCode, idlogCode, didB, d.creds, d.marked),
          owner: null,
        };
      },
      // EACH GENERATION ESCROWED (`g/<n>`: sealed to the account's encryption key — any device seals it, only the
      // words open it); the FIRST one held here: this device's own tables resealed with it, once.
      // (`c`: our check, as read for this reconcile — the MLS bridge open from ITS devices: `bridge`.)
      kept: async (gens, c = null) => {
        const t = await ch();
        await t.settled;
        for (const [num, secret] of gens) {
          if (t.rows().some(r => r.key === `g/${num}` && r.value)) continue;
          const blob = node.core.account_escrow(idlogCode, didB, secret, crypto.getRandomValues(new Uint8Array(32)));
          await t.put(`g/${num}`, hexOf(blob));
        }
        // (`m/`: only while the MLS bridge is open — no device ever credentialed out: `account::mls_bridge_open` — under
        // the LAST MLS epoch the identity keeps.)
        const last = c?.bridge ? (await mlsEpochs()).at(-1) : null;
        if (last) {
          const [epoch, secret] = [Number(last[0]), last[1]];
          for (const [num, gen] of gens) {
            if (t.rows().some(r => r.key === `m/${num}/${epoch}` && r.value)) continue;
            await t.put(`m/${num}/${epoch}`, hexOf(glue.bag_seal(mlsKey(secret), epoch, gen, crypto.getRandomValues(new Uint8Array(12)))));
          }
        }
        const st = await storage.table("beekem");
        if (!st.rows().some(r => r.key === "resealed/account" && r.value)) {
          ctx.background("members: the account's tables resealed", storage.resealOwn().then(() => st.put("resealed/account", String(Date.now()))));
          (await ctx.require("lifecycle")).transition("group", "account", "keys-reconciled", { why: "the account's first generation held here: this device's tables resealed with it" });
        }
      },
      follow: async soon => {
        (await ch()).onChange(soon);
        directory.onDevices(acc.id, soon);
      },
    };
    accountTree = accountTreeOf({ ...sub, idBytes: didB });
    // THE NEW DATA SEED (K8.7: a removal rotated it) for the devices that STAY: sealed with this tree's current
    // generation — made after the removal's key change, so the removed device, out of the tree, never opens it — in the
    // channel as `k/<seq>/<n>` (the key log's seq that names it; the generation it is sealed with).
    // (The key: `rules::members::data_seal_key`, the node's too.)
    const dataKeyOf = async secret => hexOf(glue.account_data_seal_key(typeof secret === "string" ? bytes(secret) : secret));
    const sealRow = async (seq, seed) => {
      const [n, secret] = await accountTree.writing();
      return [`k/${seq}/${n}`, hexOf(glue.bag_seal(await dataKeyOf(secret), 0, seed, crypto.getRandomValues(new Uint8Array(12))))];
    };
    // THE CHANNEL AS IT GOES TO THE NEW ADDRESS (K8.7 — read from the old one, which a removed device can still write):
    // every operation (each merge judges it), a leaf only signed by its member, each generation's escrow MADE AGAIN from
    // the generations this tree reaches (one it does not reach: carried as it is), the new seed sealed for the devices
    // that stay (`k/<seq>/<n>`: in the NEW channel, which only the new key writes).
    // (ONLY what the remover can VOUCH for — 10-28 re-review: rows of kinds it cannot check, written by the removed
    // device between the rotation and this move, were promoted into the channel only the new key writes: the escrows
    // of generations it does not reach, the `m/` copies, anything unknown — dropped. The pre-tree words escrows (`e/`,
    // `info`, `start`) go as they are: they open only with the words, and stand as they stood.)
    accountTree.cleanChannel = async (rows, seq, seed) => {
      const held = new Map(accountTree.generationsHeld());
      const out = [];
      for (const [k, v] of rows) {
        if (k.startsWith("o/")) out.push([k, v]);
        else if (k.startsWith("d/")) {
          const l = leafOf(v);
          if (l?.leaf && l?.sig && G.beekem_leaf_checks(bytes(k.slice(2)), bytes(l.leaf), bytes(l.sig))) out.push([k, v]);
        } else if (k.startsWith("e/") || k === "info" || k === "start") out.push([k, v]);
      }
      for (const [n, secret] of held) out.push([`g/${n}`, hexOf(node.core.account_escrow(idlogCode, didB, secret, crypto.getRandomValues(new Uint8Array(32))))]);
      // (No `m/`: a channel moves after a removal, and after one the MLS bridge is closed for good —
      // `account::mls_bridge_open`.)
      out.push(await sealRow(seq, seed));
      return out;
    };
    // …and OPENED by a device that stays: from the channel the key log's head names (`owner`), its operations merged
    // first — a device behind by more than one rotation reaches the newest at once — the seed the rotation's `seq` names,
    // from a generation this tree reaches (null: none it can open — it was the device removed, or not merged up to it).
    accountTree.openData = async (seq, owner) => {
      const rows = await storage.channelAt(owner);
      const ops = rows.filter(([k, v]) => k.startsWith("o/") && v).map(([, v]) => JSON.parse(glue.keyop_row(v) ?? "null")?.op).filter(Boolean).map(op => bytes(op));
      if (ops.length) await accountTree.absorbOps(ops);
      const held = new Map(accountTree.generationsHeld());
      for (const [key, value] of rows) {
        const [k, s, n] = key.split("/");
        if (k !== "k" || Number(s) !== Number(seq) || !value || !held.has(n)) continue;
        const plain = glue.bag_open(await dataKeyOf(held.get(n)), bytes(value));
        if (plain?.length === 32) return plain;
      }
      return null;
    };
    return accountTree;
  }

  // THE ACCOUNT's TREE KEPT TO ITS DEVICES LIST on this page (K8.5 — Phase 3d moves it to the node, whose round decides
  // it beside this): this device's member on its card first (in no space yet, a space that lists it can still add it),
  // then the account's tree, where this device holds the account's group. (A SPACE's tree is reconciled by none of this
  // page's jobs — G2c 3b: its node's.)
  async function accountKept() {
    if (!(await space.account())) return 0;
    await ctx.optional("members: me", me(), () => null);
    if (await ctx.optional("members: keys.ready", (await ctx.require("keys")).ready(), () => null)) await ctx.optional("members: account", account().then(a => a.reconcile()), () => null);
    return 1;
  }
  (await ctx.require("lifecycle")).job("members: the account's tree", { every: 600e3, delay: 30e3, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => accountKept() });

  // A DEVICE's MEMBER in the account's tree, of the seed its delegate keeps (hex): what its credential names (K8.6).
  const deviceMember = seed => String(G.beekem_member(seed)[0]).toLowerCase();
  return { group, account, me, memberOf, deviceMember };
}
