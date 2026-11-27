// MEMBERS AND KEYS ON BEEKEM (docs/proposals/members-and-keys-beekem.md, K3): each group's KEYS are a BeeKEM tree; who
// should hold them is the list (the acts). This service holds the tree (BeeKEM is its own package, loaded here only)
// and moves its OPERATIONS: this device writes its own into the space's `pub-keyops` (one feed per device, public as
// the operations are — a newcomer reads them before it holds any key), and every device's are merged — in any order,
// THROUGH OUR CHECK (`craftworks_groups`: a listed account's signer; an add or a removal naming an act that allows
// exactly it). K4: a space's content keys are its tree's generations; K7: every space kept to its list here.
//
//   const g = (await ctx.require("members")).group(sp)
//   await g.sync()                     // every device's operations merged; the tree saved
//   await g.create()                   // the maker's: a new tree, itself placed
//   await g.add(did, act)              // add a listed account (its card's member), by the act that lets it in; rotate
//   await g.remove(did, act)           // take one out, by the act that puts it out; rotate
//   g.placed()  g.members()            // this account in the tree; the member ids placed
export async function start(ctx) {
  const [storage, space, directory, auth, node] = await Promise.all(["storage", "space", "directory", "auth", "node"].map(n => ctx.require(n)));
  const { glue } = node;
  const G = await ctx.require("groups-glue");
  await G.default({ module_or_path: await ctx.require("groups-wasm") });
  const hexOf = node.hex;
  const bytes = node.bytes;
  const sha = async text => hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));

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

  const groups = new Map();
  const life = () => ctx.require("lifecycle");
  // `sub`: the ACCOUNT's tree (K8.5, `account()`) — what differs from a space's: whose member (this device), where the
  // operations live (the account's channel), the check (its devices list), the epochs it keeps (the account's), and
  // what a new generation owes (its escrow). Everything else is the one routine.
  function group(sp, sub = null) {
    if (groups.has(sp.id)) return groups.get(sp.id);
    const A = !!sub;
    const meHere = () => (A ? sub.me() : me());
    let g = null;
    let queue = Promise.resolve();
    // (`busy`: a task of this queue running — a write made from INSIDE it never waits on the queue: `readyToWrite`.)
    let busy = 0;
    const once = f => {
      const run = async x => {
        busy += 1;
        try {
          return await f(x);
        } finally {
          busy -= 1;
        }
      };
      return (queue = queue.then(run, run));
    };
    // (`g2/`: a tree saved before only the creator's root was taken (10-19) may hold another member's root — rebuilt from
    // the operations under the rule.)
    // (The ACCOUNT's tree is saved PER DEVICE — its members are devices: a tree saved in the account's shared table and
    // loaded by another device handed it the first device's leaf secrets, fx/fy 10-26. A space's tree is one member's,
    // the same on every device of the account.)
    const at = A ? null : `g2/${sp.id}`;
    const atOf = async () => at ?? `g2/account/${(await meHere()).id}`;
    // (What was last REPORTED, so each change is said once — never the same report every round.)
    const state = () => storage.table("beekem");
    const feed = () => (A ? sub.feed() : storage.table(space.tableOf(sp, "pub-keyops"), sp));
    // THE SAVED FORM IN A ROW (`g3/`, FOUNDATION "A SAVED TREE HOLDS WHAT NO FEED HOLDS", 11-26): only the operations
    // this tree holds that no feed holds (`Group::save_held`) — the tree is what our check makes of the feeds' operations,
    // made again on load (`Group::restore`). The whole tree (`g2/`, what builds before this one save and read — left as
    // they wrote it) grew ~1.4 KB an operation and passed the one-row limit at ~25 operations of a 3-device account: every
    // later save refused (`data::Open::row_refusal`). A `g2/` row of any size still loads (no `g3/` yet: an account from
    // before) and is saved next as `g3/`.
    const heldAt = async () => (await atOf()).replace(/^g2\//, "g3/");
    async function load() {
      if (g) return g;
      const m = await meHere();
      // (The account table read WHOLE first: a row not arrived yet read as no tree — an empty one made, then SAVED over
      // the tree another device saved, 10-24: the Ivvor DM's tree, its root on no feed, lost so on one device.)
      const t = await state();
      await t.settled;
      const key = await atOf();
      const hk = await heldAt();
      const held = t.rows().find(r => r.key === hk)?.value;
      const whole = held ? null : t.rows().find(r => r.key === key)?.value;
      // (The feeds' operations as read now: what the held form leaves to them — and what the next save need not keep.)
      const f = await feed();
      await f.settled;
      lastOps = (await Promise.all(f.rows().filter(x => x.value).map(x => ctx.optional("members: an operation", opOf(x), () => null)))).filter(Boolean);
      if (held) {
        // (No check to judge by yet: an empty tree, the held operations carried — the next sync merges and judges them.)
        const c = await ctx.optional("members: the check a saved tree is restored with", check(), () => null);
        const [tree, , kept] = c ? G.BeeGroup.restore(sp.idBytes, bytes(held), m.seed, lastOps, c.list) : [G.BeeGroup.empty(sp.idBytes, m.seed), null, G.beekem_held_ops(bytes(held))];
        g = tree;
        carry = [...kept];
      } else g = whole ? G.BeeGroup.load(bytes(whole), m.seed) : G.BeeGroup.empty(sp.idBytes, m.seed);
      savedHex = held ?? null;
      // (WHOSE each member is — `known`, its own row beside the tree: a build before reads the tree as ever.)
      const kn = t.rows().find(r => r.key === `kn/${key}`)?.value;
      if (kn) g.take_known(bytes(kn));
      savedKnown = kn ?? null;
      return g;
    }
    // SAVED ONLY WHEN IT CHANGED: every sync and every reconcile used to write the whole tree into the account table —
    // every space, every 2 minutes (v401, 10-18: the node signing them answered nothing else in time; a conversation's
    // keys went unanswered and its messages did not read).
    let savedHex = null;
    let savedKnown = null;
    // (Operations a restore handed back that no feed held then — kept by every save until a feed holds them; and those
    // this page wrote to a feed since it last read them.)
    let carry = [];
    let sentOps = [];
    const save = async () => {
      const h = hexOf(g.save_held([...lastOps, ...sentOps], carry));
      const k = hexOf(g.save_known());
      if (h !== savedHex) (await (await state()).put(await heldAt(), h), (savedHex = h));
      if (k !== savedKnown) (await (await state()).put(`kn/${await atOf()}`, k), (savedKnown = k));
    };
    // An operation in a row, or one too large for a row as a PUBLIC file of the space the row names — read back and
    // checked against the key (`members::keyop_*`, the node's too).
    const send = async op => {
      const key = glue.keyop_key(op);
      if (glue.keyop_inline(op)) return (await (await feed()).put(key, hexOf(op)), sentOps.push(op));
      if (A) throw new Error("an account key operation too large for its channel");
      const files = await ctx.require("files");
      // (`bare`: its pieces only — sent from inside this group's queue; the files table is sealed by this very group.)
      const ref = await files.put(new Blob([op]), { space: sp, public: true, app: "members", bare: true });
      return (await (await feed()).put(key, JSON.stringify({ file: ref })), sentOps.push(op));
    };
    // BESIDE AN ADD, ITS MEMBER's BINDING (#68, FOUNDATION "THE BINDING TRAVELS WITH THE ADD"): the card value read for
    // it (`members::binding_key` — the node's too), so no fresh merge waits on whose it is after its card stops naming it.
    // (A space's: the account's tree binds by its devices list.)
    // (`owed`: a merger's binding — `groups::bindings_owed` decided it, so written though one is visible. Each written
    // is recorded beside this group's state, `bd/<at>/<member>`: what `bindings_owed` reads as this merger's own —
    // never written again.)
    const boundKey = async id => `bd/${await atOf()}/${String(id).toLowerCase()}`;
    const boundMine = async () => {
      const prefix = await boundKey("");
      return (await state()).rows().filter(r => r.key.startsWith(prefix) && r.value).map(r => r.key.slice(prefix.length));
    };
    const bind = async (m, owed = false) => {
      if (A || !m?.value || m.why) return;
      const key = glue.binding_key(bytes(m.id));
      const f = await feed();
      if (!owed && f.rows().some(r => r.key === key && r.value)) return;
      if ((await boundMine()).includes(String(m.id).toLowerCase())) return;
      await f.put(key, m.value);
      await (await state()).put(await boundKey(m.id), String(Date.now()));
      ctx.log(`${sp.name ?? "space"} keys`, { what: `binding written for ${String(m.id).slice(0, 8)} (${String(m.did ?? "").slice(12, 20)}) — ${owed ? "owed as a merger" : "beside its add"} (#68)` });
    };
    // THE OPERATIONS LAST MERGED (`syncNow`): what a merger's owed bindings are read from.
    let lastOps = [];
    let boundSaid = "";
    const opOf = async row => {
      const r = JSON.parse(glue.keyop_row(row.value) ?? "null");
      if (!r) return null;
      if (r.op !== undefined) return bytes(r.op);
      const got = new Uint8Array(await (await (await ctx.require("files")).get(r.file)).arrayBuffer());
      return glue.keyop_file_ok(row.key, got) ? got : null;
    };

    // OUR CHECK, from the list (`roles`: its roster, owner, acts) and its accounts' cards.
    async function check() {
      if (A) return sub.check();
      const r = await (await ctx.require("roles")).of.strict(sp);
      // (The acts as they are NOW — an act just written elsewhere, the add of this very member, read before judging.)
      await r.refresh?.();
      const roster = r.roster();
      const owner = sp.governance?.owner ?? null;
      // (Whom each act lets in or puts out, and each account's LATEST such act: what an add or a removal names.)
      const moves = [];
      for (const a of r.acts()) {
        const mv = JSON.parse(glue.entry_move(JSON.stringify(a)) ?? "null");
        if (mv) moves.push({ inn: mv[0], did: mv[1], act: await sha(a.id) });
      }
      // Cards of the listed AND of everyone an act moved (whom to take out is found by their card too).
      // WHOSE CARDS (`gov::check_dids`, the node's too): the listed, the owner, everyone an act moved.
      const found = await Promise.all(JSON.parse(glue.check_dids(JSON.stringify(roster), owner ?? "", JSON.stringify(r.acts()))).map(async d => [d, await memberOf(d)]));
      const unmapped = found.filter(([, m]) => m.why);
      for (const [d] of unmapped) watchCard(d);
      // (Said once per change: the lifecycle records a repeated step once.)
      const um = unmapped.map(([d, m]) => `${d.slice(12, 20)}: ${m.why}`).join("; ");
      if (um) life().then(l => l.transition("group", sp.id, "keys-unmapped", { why: um.slice(0, 300), n: unmapped.length }));
      const members = found.map(([, m]) => m).filter(m => !m.why);
      // THE MEMBERS THEIR ACCOUNTS REPLACED (K8.7): their history still theirs, taken out with no act (`retire`).
      const superseded = found.flatMap(([, m]) => m.was ?? []);
      const latest = inn => Object.fromEntries(moves.filter(m => m.inn === inn).map(m => [m.did, bytes(m.act)]));
      // OUR CHECK (`groups::ListCheck`, the node's too): whose each member is and its published leaf (an add is taken
      // only with it), who is listed, which act allows what.
      // (Listed NOW: the roster — the governance's, its owner on it as any member; a founder put out is out.)
      const listedNow = [...new Set(roster)];
      // THE MEMBERS BOUND BY THEIR ADDS (#68): each `b/<member>` row no card here names, checked against its account's
      // key log (`account::beekem_bound`, the node's too) — taken only where no card names the member (`ListCheck::bind`).
      const named = new Set([...members, ...superseded].map(m => String(m.id).toLowerCase()));
      const idlogCode = await ctx.require("idlog-wasm");
      const bound = [];
      const notBound = [];
      for (const row of (await feed()).rows()) {
        const member = glue.binding_member(row.key);
        if (!member || !row.value || named.has(member)) continue;
        const did = glue.beekem_binding_did(row.value);
        if (!did) (notBound.push(`${member.slice(0, 8)}: not a credential`));
        else if (!(await ctx.optional("members: a bound member's key log", auth.identity.readKeyLog(glue.did_bytes(did)), () => null))) notBound.push(`${member.slice(0, 8)}: its key log not read`);
        else {
          const b = JSON.parse(node.core.beekem_bound(idlogCode, row.value));
          if (!b.why && b.id === member) bound.push([b.id, b.did, b.leaf, b.current]);
          else notBound.push(`${member.slice(0, 8)}: ${b.why ?? "names another member"}`);
        }
      }
      // (Said once per change: which members the check took from a binding, which binding it could not take and why.)
      const bs = `${bound.map(b => `${b[0].slice(0, 8)}=${String(b[1]).slice(12, 20)}${b[3] ? "" : " (replaced)"} [${moves.filter(m => m.did === b[1]).map(m => (m.inn ? "in" : "out")).join(",") || "no act read"}]`).join(", ")}${notBound.length ? ` — not taken: ${notBound.join("; ")}` : ""}${bound.length ? ` (${moves.length} act(s) read, list ${r.whole?.() ? "whole" : "short"})` : ""}`;
      if (bs && bs !== boundSaid) (boundSaid = bs), ctx.log(`${sp.name ?? "space"} keys`, { what: `members bound by their adds (#68): ${bs}` });
      const list = new G.BeeList(members.map(m => [m.id, m.did, m.leaf]), listedNow, owner ?? "", moves.map(m => [m.act, m.inn, m.did]), superseded.map(m => [m.id, m.did, m.leaf]), bound);
      // (Read SHORT: an act not held here is not read yet — an operation naming it WAITS, never refused: `act_unread`.)
      list.set_short(!(r.whole?.() ?? false));
      return {
        list,
        // THE ONE ACCOUNT that makes the tree (`Check::creator`): the owner; none, the lowest listed DID.
        creator: () => owner ?? [...listedNow].sort()[0] ?? null,
        // For RECONCILING (`BeeGroup.reconcile`, the node's one plan): every card's member, who is listed now, the acts.
        cards: members.map(m => [m.did, bytes(m.id), bytes(m.leaf)]),
        listedNow,
        ins: latest(true),
        outs: latest(false),
        whole: () => r.whole?.() ?? false,
        owner,
        superseded: superseded.map(m => m.id),
      };
    }

    // THE GENERATIONS (K4: a generation is the space's epoch — its number grows along the history): every one reached,
    // handed to the identity as the space's epochs (`epochHold`; the clean one `epochWrite`), so the storage seals and reads this space's tables with
    // them — writing with the newest. Each once; then the tables are told (`craftworks:keys`).
    const kept = new Set();
    // THE GENERATION TO WRITE WITH, made now if none is current (`BeeGroup.current`, its key change sent): `[n, secret]`.
    // (Called in the group's queue — `once`.)
    async function generationToWrite() {
      await load();
      const c = await check();
      // (PUT OUT — the list puts this account out: it writes no key operation, so no key change to write with — 11-27,
      // `BeeGroup.put_out`, the node's too.)
      if (g.put_out(c.cards, c.listedNow, c.outs)) throw new Error("this member is put out of the space: it writes nothing (its remover takes it out)");
      // (Concurrent heads resolved HERE, by the device about to write — any device, not only the lowest: K8.6's
      // lowest-only rule is the reconcile's, so an offline lowest device never stalls another's writes.)
      const [, , op] = g.current();
      if (op) (await send(op), await save());
      // (THE WRITE PATH SENDS THE MARK ITSELF, from the tree — never trusting what this page sent before: the identity
      // owns it, and the node's round moves it too.)
      await keepGenerations(g, c, true);
      // (Only a CLEAN tree's: one placing someone the list puts out is not written with — the reconcile first. Refused,
      // it says WHICH case it is — 11-28: "someone put out is still in its tree" was said of a tree placing nobody out.)
      if (!c.whole()) throw new Error("the list is not read whole yet: no generation judged to write with");
      const m = g.mark(c.list);
      if (m.leave) throw new Error(`no generation to write with yet — ${m.leave}`);
      if (m.clear) throw new Error(`not written with until the reconcile makes the tree clean — ${m.clear}`);
      return [String(m.write[0]), m.write[1]];
    }
    // (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS": every generation reached is HELD — for reading; the one
    // WRITTEN with is a clean tree's current one only (`BeeGroup.writable`, with our check `c`: the tree places nobody
    // the list puts out now) — never one reached while it placed someone out.)
    // THE MARK's ONE OWNER IS THE IDENTITY (FOUNDATION "one owner per fact"): the node's round moves it too, so what this
    // page last judged (`judged`) is never taken for what the identity holds — it only spares a reconcile sending the
    // same judgement again (an idle page asks nothing); THE WRITE PATH (`send`: `generationToWrite`) sends it every time
    // (11-28, upgrade gate on v459: the node cleared the mark after an empty read; the page's copy still named the
    // generation, its write never sent it again, and its first space save was refused).
    let judged = null;
    async function keepGenerations(tree = g, c = null, send = false) {
      let n = 0;
      const where = A ? undefined : sp.idBytes;
      for (const [num, secret] of tree.generations()) {
        if (kept.has(num)) continue;
        await auth.identity.epochHold(Number(num), secret, where);
        kept.add(num);
        n += 1;
      }
      // (Judged with a check: its clean current generation written with — or, not clean, the mark CLEARED: nothing
      // written with a generation one put out holds; a write first makes the tree clean — `readyToWrite`.)
      // (A list read SHORT judges nothing — the mark left as it is, as the node leaves it; so does a tree that does not
      // place this device while the list lists it: `BeeGroup.mark`, the node's one rule.)
      if (c?.whole()) {
        const m = tree.mark(c.list);
        const now = m.write ? m.write[0] : m.clear != null ? "none" : null;
        if (now != null && (send || now !== judged)) {
          await auth.identity.epochWrite(m.write ? Number(m.write[0]) : null, where);
          if (now !== judged) n += 1;
          judged = now;
        }
      }
      // (The account's: each generation's escrows owed — the words', and for the CURRENT MLS epoch, which moves without
      // a new generation — a first one's reseal: `sub.kept`, every time.)
      if (A) await sub.kept(tree.generations(), c);
      if (n) dispatchEvent(new CustomEvent("craftworks:keys", { detail: A ? {} : { space: sp.id } }));
      return kept.size;
    }

    // SYNC: every device's operations, merged in any order (one ahead of its predecessors offered again).
    async function syncNow() {
      await load();
      const t = await feed();
      await t.settled;
      const c = await check();
      // NOTHING FROM A SHORT READ (R4; `guards::list_whole`, the node's too): judged against a list read short, every add
      // of an account it missed is refused, and the tree shows them out of it (10-20, the owner's page: "an add of an
      // account not listed"); merged without an operation it could not read, everyone that one adds is missing. The tree
      // stays as last merged from a whole read.
      const short = why => (life().then(l => l.transition("group", sp.id, "keys-short", { why: `${why}: the keys not changed (R4)` })), { short: why, refused: [], waiting: 0, misses: [] });
      // A SHORT LIST still MERGES what our check takes (K4 fix, 10-23): an operation taken on a short read is taken on
      // the whole one too ("ever listed" only grows — the MLS entry rule, `rules::guards::entry_outcome`); one it does
      // not take waits for the whole list (DEFERRED, never refused). Merging nothing deadlocked a member one generation
      // behind: the acts were sealed with the generation it lacked, so its list never read whole (live, Wren in
      // Craftworks: "keys-short" every pass, the space unreadable).
      const whole = c.whole();
      const UNREAD = {};
      const read = await Promise.all(t.rows().filter(x => x.value).map(x => ctx.optional("members: an operation", opOf(x), () => UNREAD)));
      if (read.includes(UNREAD)) return short(`${read.filter(x => x === UNREAD).length} operation(s) not read`);
      // (`Group::merge_all`: the one loop, the node's too.)
      lastOps = read.filter(Boolean);
      sentOps = [];
      const said = g.merge_all(lastOps, c.list);
      said.refused = said.refused.map(w => w.slice(0, 71));
      if (!whole) {
        said.deferred = said.refused.length;
        // (WHY each deferred one would be refused — said, never dropped: 11-03, k68 live, a fresh member's merge waited on
        // two "refused" operations and no trace said what refused them.)
        const why = said.refused.slice(0, 2).join(" / ") + (said.refused.length && said.misses?.length ? ` — misses: ${JSON.stringify(said.misses.slice(-3)).slice(0, 300)}` : "");
        said.refused = [];
        said.short = "the list not read whole";
        life().then(l => l.transition("group", sp.id, "keys-short", { why: `the list not read whole: what the check takes merged, ${said.deferred} deferred (R4)${why ? `: ${why}` : ""}` }));
      }
      // THE TREE IS WHAT THE CHECK MAKES OF THE OPERATIONS (10-23): from a whole list, every operation merged afresh — the
      // same tree on every device. A saved tree reaching generations the fresh merge does not (a branch on an operation
      // the check now refuses: a page that took a member's stray root before the creator rule, 10-19) is DROPPED for
      // it; what was sealed with the dropped generations is carried by the bridge as lost alternates (`a<n>~`), so every
      // member reads it. (Craftworks, live: the owner's other device sealed its catalog with such a branch's generation
      // 104120349, unreadable to everyone else.)
      if (whole) {
        // AN OPERATION NO FEED HOLDS that this device's tree holds (and our check admits) is written again, its author's
        // signature as it was (`Group::unpublished`, 10-24, live: the Ivvor DM's root on no feed — the owner's own
        // operations waited on it everywhere, Ivvor never placed, while the owner's saved tree held it).
        // (From EVERY version of this account's saved tree — each device saves its own: one device's may hold what
        // another's lost, 10-24, live: device 22b6aa9b's held the DM's root, the merged row was 7388a5ca's empty one.)
        const m = await meHere();
        // (Either form — `g3/` held, `g2/` whole, a build before's: `Group::saved_unpublished`.)
        const st = await state();
        const versions = [...st.versions(await heldAt()), ...st.versions(await atOf())].filter(v => v.value);
        const fromSaved = versions.flatMap(v => { try { return [...G.BeeGroup.saved_unpublished(bytes(v.value), m.seed, read.filter(Boolean), c.list)]; } catch { return []; } });
        const lost = [...new Map([...g.unpublished(read.filter(Boolean), c.list), ...fromSaved].map(op => [hexOf(op), op])).values()];
        if (lost.length) {
          for (const op of lost) await send(op);
          said.republished = lost.length;
          life().then(l => l.transition("group", sp.id, "keys-republished", { why: `${lost.length} operation(s) no feed held, written again from this device's tree` }));
        }
        // AFRESH FROM WHAT IS HELD TOO (`Group::rebuilt`, the node's too): the network's operations AND every one held
        // here that no feed holds yet and our check admits — `lost`, written again just above — never the network's
        // alone. This device's own key change is held the moment it is made; a feed read before it reads back dropped
        // its newest generation as "a branch the check refuses" (11-26, k87-three on fy: its removal's key change).
        const [fresh, freshSaid] = g.rebuilt(sp.idBytes, read.filter(Boolean), lost, c.list);
        const reach = new Set(fresh.generations().map(([n]) => String(n)));
        // Every generation the fresh merge reaches kept too (10-23): a concurrent key change — another member's, made
        // beside this page's newer one — reaches a generation this page's own tree does not list, which a writer sealed
        // with (Craftworks: Ivvor's change, 104120349, a table unreadable to the owner's page).
        await keepGenerations(fresh);
        const extra = g.generations().map(([n]) => String(n)).filter(n => !reach.has(n));
        if (extra.length && fresh.placed()) {
          // (Kept first: the identity holds them, the bridge carries them.)
          await keepGenerations();
          g = fresh;
          said.rebuilt = extra;
          // (WHAT refused it — said, never only that one was: the fresh merge's own refusals and waits.)
          const by = [...(freshSaid.refused ?? []).slice(0, 2).map(w => `refused: ${w.slice(0, 120)}`), ...(freshSaid.waits ?? []).slice(0, 2).map(w => `waits: ${w.slice(0, 160)}`)].join("; ");
          life().then(l => l.transition("group", sp.id, "keys-reconciled", { why: `rebuilt: a branch the check refuses dropped: generation(s) ${extra.join(", ")} carried as lost${by ? ` — ${by}` : ""}` }));
        }
      }
      said.generations = await keepGenerations();
      said.misses = said.misses.slice(-3);
      await save();
      if (said.refused.length) life().then(l => l.transition("group", sp.id, "keys-refused", { why: said.refused.slice(0, 3).join("; "), n: said.refused.length, misses: JSON.stringify(said.misses ?? []).slice(0, 300) }));
      if (said.waiting) {
        const named = await missingNamed(said.waits ?? [], new Set(lastOps.map(op => G.beekem_op_info(op)?.[0]).filter(Boolean)));
        life().then(l => l.transition("group", sp.id, "keys-waiting", { why: `${said.waiting} operation(s) wait: ${(said.waits ?? []).join("; ").slice(0, 300)}${named ? ` — missing: ${named.slice(0, 600)}` : ""}`, n: said.waiting }));
      }
      // (Operations left WAITING: merged again when what they wait on arrives — `waitsFollowed`.)
      waiting = said.waiting > 0;
      if (waiting) await ctx.optional("members: what the waiting wait on, followed", waitsFollowed(), () => null);
      return said;
    }
    // WHAT THIS READER KNOWS OF A PREDECESSOR "on no feed read here" (11-04, k68: twice two such, nothing saying whose or
    // where): each looked for on EVERY writer's feed of the space's key operations, uncapped (`storage.writersOf` — its
    // current devices and its departed writers), and named — its kind and signer, the feed holding it and whose that
    // writer is (a departed one: counted up to its cap here), or NEVER READ HERE. Only when such a wait is logged; once
    // for each set of them.
    let namedFor = "";
    let namedSaid = "";
    async function missingNamed(waits, merged) {
      if (A) return "";
      const ids = [...new Set(waits.flatMap(w => w.match(/on no feed read here \[([0-9a-f ]+)\]/)?.[1].split(" ") ?? []))].filter(Boolean).sort();
      if (!ids.length) return "";
      if (ids.join(" ") === namedFor) return namedSaid;
      const name = space.tableOf(sp, "pub-keyops");
      const { byNode } = await ctx.optional("members: the space's writers", storage.writersOf(sp), () => ({ byNode: new Map() }));
      const feeds = await ctx.optional("members: their key operations", storage.feedsOf(name, [...byNode.keys()]), () => []);
      const found = new Map();
      for (const f of feeds) {
        for (const r of f.rows.filter(r => r.value)) {
          const op = await ctx.optional("members: a key operation", opOf(r), () => null);
          const x = op ? G.beekem_op_info(op) : null;
          const h = x?.[0]?.slice(0, 8);
          if (!h || !ids.includes(h) || found.has(h)) continue;
          const w = byNode.get(f.owner);
          const cap = w?.caps?.[name];
          const whose = `${String(w?.did ?? "?").slice(12, 20)}${typeof cap === "number" ? `, DEPARTED, counted up to ${cap} here` : ", a writer now"}`;
          found.set(h, `${h} ${x[1]} by ${String(x[3]).slice(0, 8)} on ${String(f.owner).slice(0, 8)}'s feed (${whose})${merged.has(x[0]) ? "" : ", not among the rows merged"}`);
        }
      }
      namedSaid = ids.map(h => found.get(h) ?? `${h} NEVER READ HERE (${feeds.length} of ${byNode.size} writers' feeds hold key operations)`).join("; ");
      namedFor = ids.join(" ");
      return namedSaid;
    }

    // THE BRIDGE (K7), the space's table `keys-history` (sealed with its newest generation): what was written before
    // a member's keys reach reads for them too. It holds the MLS epochs carried before K8.6 (`e<epoch>`, and a forked
    // epoch's other branches `a<epoch>~<its hash>`: 10-18, rows on Ivvor's space sealed with "another branch's" key) —
    // nothing more is carried from MLS — and the GENERATIONS of a tree the space no longer has (`a<n>~`, 2^24 and up).
    const BELOW = 2 ** 24;
    const tagOf = async secret => hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes(String(secret)))).slice(0, 6));
    async function bridge() {
      const t = await storage.table(space.tableOf(sp, "keys-history"), sp);
      await t.settled;
      // (Written from inside the group's queue: none to write with now — nothing, carried on a later pass, never waited
      // on here.)
      if (!t.canWrite()) return 0;
      const rows = new Map(t.rows().filter(x => x.value).map(x => [x.key, x.value]));
      let n = 0;
      // GENERATIONS of a tree this space no longer has (a member's own root refused, 10-19): what it sealed with them goes
      // over (`a<n>~`), so every member still reads it. (No MLS epoch is carried any more — K8.6: what the bridge holds
      // from before stays, read by `crossBridge`.)
      const reached = new Set(g.generations().map(([n]) => Number(n)));
      const gens = await ctx.optional("members: generations held", auth.identity.epochSecrets(sp.idBytes, 2 ** 62), () => []);
      for (const [e, secret] of gens) {
        if (typeof e !== "number" || e < BELOW || reached.has(e)) continue;
        const s = String(secret);
        const k = `a${e}~${await tagOf(s)}`;
        if (!rows.has(k)) (await t.put(k, s), rows.set(k, s), (n += 1));
      }
      return n;
    }
    // …and READ: the epochs the bridge carries, kept for reading (`epochHold`) — the storage reads the space's history with them.
    async function crossBridge() {
      const t = await storage.table(space.tableOf(sp, "keys-history"), sp);
      await t.settled;
      let n = 0;
      const alt = [];
      for (const x of t.rows()) {
        // ANOTHER BRANCH's key of a forked MLS epoch: an ALTERNATE to read with (`storage.keepAlternates`), never the
        // epoch's key. A dropped tree GENERATION (2^24 and up: its number its own) is kept as the epoch it is.
        if (x.value && x.key.startsWith("a") && !kept.has(x.key)) {
          const e = Number(x.key.slice(1).split("~")[0]);
          kept.add(x.key);
          if (!Number.isInteger(e)) continue;
          if (e >= BELOW && !kept.has(`m${e}`)) (await auth.identity.epochHold(e, bytes(x.value), sp.idBytes), kept.add(`m${e}`), (n += 1));
          else if (e < BELOW) alt.push({ epoch: e, secret: String(x.value) });
          continue;
        }
        const e = Number(x.key.slice(1));
        if (!x.value || !x.key.startsWith("e") || !Number.isInteger(e) || kept.has(`m${e}`)) continue;
        await auth.identity.epochHold(e, bytes(x.value), sp.idBytes);
        kept.add(`m${e}`);
        n += 1;
      }
      if (alt.length) n += storage.keepAlternates(sp, alt);
      if (n) dispatchEvent(new CustomEvent("craftworks:keys", { detail: { space: sp.id } }));
      return n;
    }

    // RECONCILE (K7, on a page — the node does it with every page closed: K5): the tree made if the space has none (this
    // account listed: it places itself, naming its act), then the one plan (`BeeGroup.reconcile`) from a WHOLE read of the
    // list, its operations sent; the bridge written when this device holds MLS epochs, and crossed.
    async function reconcileNow() {
      await ctx.optional("members: follow", follow(), () => null);
      const said = await syncNow();
      // (A SHORT read changes nothing — above all it never makes a tree: an operation not merged is not proof there is none.)
      if (said.short) return said;
      const m = await meHere();
      const c = await check();
      if (!c.whole()) return { ...said, short: "the list not read whole" };
      // (Who this is: the account in a space's tree; this DEVICE's member in the account's.)
      const myDid = A ? (typeof m.id === "string" ? m.id : hexOf(m.id)) : (await space.account())?.id;
      // ONLY THE CREATOR makes the tree (one root: 10-19, a member's page made a second one). Everyone else waits for it.
      if (!g.placed() && myDid === c.creator() && !g.members().length) {
        const act = A || myDid === c.owner ? null : (c.ins[myDid] ?? null);
        const [made, op] = G.BeeGroup.create(sp.idBytes, m.seed, act);
        g = made;
        await send(op);
        await save();
        said.made = true;
        life().then(l => l.transition("group", sp.id, "keys-tree-made", { why: myDid === c.owner ? "the owner placed itself" : "a listed member placed itself (naming its act)" }));
      }
      // A LISTED one the tree does not place ENTERS BY ITSELF — its own add (its published leaf), then a key change: a
      // device of the account (K8.6 — a words login with every placed device gone), or an account in a space (K8.7 — its
      // member replaced when its data key rotated). Added meanwhile by another too, both adds converge (`groups` test
      // `a_device_added_while_it_enters_by_itself_converges`).
      if (!g.placed() && g.members().length && c.listedNow.includes(myDid)) {
        const [leaf] = G.beekem_signed_leaf(m.seed);
        // (Naming the act letting it in — its account's latest act-in; the owner's, the account's device: none. An add
        // is judged by the act it names, never by who is listed now: `groups` "AN ADD IS JUDGED BY THE ACT IT NAMES".)
        const add = g.add(typeof m.id === "string" ? bytes(m.id) : m.id, leaf, (!A && c.ins[myDid]) || new Uint8Array(32));
        if (add) (await send(add), await bind(A ? null : await memberOf(myDid)));
        const [rot] = g.rotate();
        await send(rot);
        await save();
        said.entered = true;
        life().then(l => l.transition("group", sp.id, "keys-tree-entered", { why: A ? "this device, current in the devices list, entered the account's tree by itself" : "this account, on the list, entered the space's tree by itself" }));
        // …AND ASKS FOR THE HISTORY BELOW ITS ENTRY in this same step (FOUNDATION "Members and keys" (f), 11-27): what
        // the members wrote before it entered is sealed with generations it never held — as a newcomer ADDED is handed
        // its history by its admitter, one that entered by itself asks for it now, by the one ask (`conversation`'s
        // `craftworks:history-gap`), never only once a read has failed. (gate 3 on 3a5501f: B entered the DM's tree by
        // itself 9 s after A sealed the DM's `up` row with an A-only generation; nothing read that row until the upgrade
        // 6 min later — only then B asked, and the gate's read came before the answer.)
        if (!A) {
          const entry = Math.max(0, ...g.generations().map(([n]) => Number(n)));
          dispatchEvent(new CustomEvent("craftworks:history-gap", { detail: { space: sp.id, below: entry, entered: true } }));
        }
      }
      // NOT PLACED in a tree that exists: nothing this page can add — said once per change, with the tree's members.
      if (!g.placed() && (await feed()).rows().some(x => x.value)) {
        const placed = [...g.members()];
        const names = A ? placed : await Promise.all(placed.map(async id => (await Promise.all(c.listedNow.map(async d => ((await memberOf(d)).id === id ? d : null)))).find(Boolean) ?? `unnamed ${id.slice(0, 8)}`));
        const why = `this account's member ${(typeof m.id === "string" ? m.id : hexOf(m.id)).slice(0, 8)} is not in the tree; it places ${placed.length}: ${names.map(n => n.replace(/^did:craftec:/, "").slice(0, 8)).join(", ")}`;
        life().then(l => l.transition("group", sp.id, "keys-not-placed", { why, placed: placed.length }));
      }
      // THIS DEVICE's STATE in the space's keys (FOUNDATION §3 `group`, K8.6 — the tree's word): HELD, or NOT HELD —
      // moved only on a change (`become`). (11-01 audit: no code moved the machine; a member's key state was a string.)
      if (!A) life().then(l => l.become("group", sp.id, g.placed() ? "held" : "not-held", {}));
      if (g.placed()) {
        const r = g.reconcile(c.cards, c.listedNow, c.ins, c.outs);
        for (const op of r.ops) await send(op);
        for (const d of A ? [] : r.added ?? []) await bind(await memberOf(d));
        // THE BINDINGS THIS MERGER OWES (#68, `groups::bindings_owed`, the node's too): each member the tree places by
        // an add merged here — none visible yet, or one that entered by itself — bound in THIS device's feed too, once.
        if (!A) {
          const visible = (await feed()).rows().filter(x => x.value).map(x => glue.binding_member(x.key)).filter(Boolean);
          const meId = typeof m.id === "string" ? m.id : hexOf(m.id);
          for (const id of Array.from(G.beekem_bindings_owed(lastOps, [...g.members()], meId, visible, await boundMine()))) {
            const card = c.cards.find(x => hexOf(x[1]).toLowerCase() === String(id).toLowerCase());
            if (card) await bind(await memberOf(card[0]), true);
          }
        }
        if (r.ops.length) await save();
        said.added = r.added;
        said.removed = r.removed;
        if (r.not.length) said.not = r.not;
        // K4 — THE GENERATION TO WRITE WITH (`BeeGroup.current`: a key change made first when the tree has none current
        // here — one root never updated, members just added, concurrent heads): its operation sent, the generation kept
        // with the others, so the storage seals with it (10-22, measured: nothing ever asked — no generation existed and
        // every write stayed on MLS).
        // (The ACCOUNT's tree: its members are separate DEVICES, so two resolving concurrent heads at once each made a
        // key change the other then saw as concurrent — fx 10-26: a new generation every ~6 s. Only the LOWEST placed
        // device resolves them; the others write with the newest generation they hold, which every device reads.)
        // THE MEMBERS THEIR ACCOUNTS REPLACED (K8.7), still placed: taken out, one key change (`BeeGroup.retire`) —
        // before the generation to write with is chosen.
        if (c.superseded?.length && !r.out) {
          const ops = g.retire(c.superseded);
          for (const op of ops) await send(op);
          if (ops.length) (await save(), (said.retired = c.superseded.length));
        }
        const resolves = !A || [...g.members()].map(x => String(x).toLowerCase()).sort()[0] === myDid;
        // (PUT OUT — `BeeGroup.put_out`, the node's too: it writes no key operation, a key change neither.)
        if (resolves && !r.out) {
          const [, , op] = g.current();
          if (op) (await send(op), await save());
        }
        // (Marked from a tree its merge left WHOLE only — nothing waiting, as the node.)
        said.generations = await keepGenerations(g, said.waiting ? null : c);
        if (!A) said.bridged = await ctx.optional("members: bridge", bridge(), () => 0);
      }
      if (!A) said.crossed = await ctx.optional("members: crossBridge", crossBridge(), () => 0);
      const l = await life();
      const short = d => d.replace(/^did:craftec:/, "").slice(0, 6);
      if (said.added?.length || said.removed?.length || said.not?.length)
        l.transition("group", sp.id, "keys-reconciled", { why: `${said.added?.length ?? 0} added (${(said.added ?? []).map(short).join(", ")}), ${said.removed?.length ?? 0} removed (${(said.removed ?? []).map(short).join(", ")}) — one key change${said.not?.length ? ` — not: ${said.not.join("; ").slice(0, 200)}` : ""}`, generations: said.generations, members: g.members().length });
      else if (g.placed()) l.transition("group", sp.id, "keys-in-step", { why: `the tree places the list (${g.members().length})`, generations: said.generations });
      if (said.bridged) l.transition("group", sp.id, "keys-bridged", { why: `${said.bridged} MLS epoch(s) carried into the tree's history`, n: said.bridged });
      if (said.crossed) l.transition("group", sp.id, "keys-crossed", { why: `${said.crossed} MLS epoch(s) of its history kept from the bridge`, n: said.crossed });
      return said;
    }

    // FOLLOWED (K4, 10-22): reconciled SOON after what it decides on changes — its list (an act: someone added or put
    // out), its key operations (another's add of this device, a key change), and a listed account's card (a newcomer's
    // member written) — not only on the 10-minute pass (measured: a newcomer placed 10–20 minutes after joining, unable
    // to read meanwhile). One reconcile per burst (`soon`), in the group's queue.
    let due = null;
    const soon = () => (due ??= setTimeout(() => ((due = null), ctx.background("members: followed", once(reconcileNow))), 3000));
    let following = false;
    // A WAITING OPERATION IS MERGED AGAIN WHEN WHAT IT WAITS ON ARRIVES (FOUNDATION "AN ACT NOT READ YET IS A MISSING
    // INPUT", 11-27): a merge that left operations waiting follows the list (an act read: it reads whole) and the key
    // operations (a predecessor), and merges again on their next change — never left waiting until another caller asks.
    // A followed group (`follow`, a page reconciling it) merges again by its own `soon`. (v460 k90-kick-closed on fx: C's
    // fresh page, only READING the tree, merged on a list read short — 1 act of 5 — its own add and A's operations after
    // it waiting on act 49fb8ec0; the list read whole 97 ms later and nothing merged again: C read a tree placing A alone.)
    let waiting = false;
    let waitsWatched = false;
    let again = null;
    const mergeAgain = () => {
      if (!waiting || following || again) return;
      again = ctx.background("members: merged again, what it waited on changed", once(() => ((again = null), syncNow())));
    };
    async function waitsFollowed() {
      if (waitsWatched || following) return;
      waitsWatched = true;
      if (A) return sub.follow(mergeAgain);
      (await feed()).onChange(mergeAgain);
      (await (await ctx.require("roles")).of.strict(sp)).onChange(mergeAgain);
    }
    const watchedCards = new Set();
    async function follow() {
      if (following) return;
      following = true;
      if (A) return sub.follow(soon);
      (await feed()).onChange(soon);
      (await (await ctx.require("roles")).of.strict(sp)).onChange(soon);
    }
    // A listed account with no member yet: its card followed — its member written, it is read fresh and placed.
    const watchCard = did => {
      if (watchedCards.has(did)) return;
      watchedCards.add(did);
      directory.onDevices(did, () => (memberRead.delete(did), soon()));
    };

    const handle = {
      reconcile: () => once(reconcileNow),
      sync: () => once(syncNow),
      create: () =>
        once(async () => {
          const m = await meHere();
          const [made, op] = G.BeeGroup.create(sp.idBytes, m.seed);
          g = made;
          await send(op);
          await save();
        }),
      add: (did, act) =>
        once(async () => {
          await syncNow();
          const m = await memberOf(did);
          if (m.why) throw new Error(`${did.slice(0, 20)}…: ${m.why}`);
          const op = g.add(bytes(m.id), bytes(m.leaf), bytes(await sha(act)));
          if (op) (await send(op), await bind(m));
          const [rot] = g.rotate();
          await send(rot);
          await save();
        }),
      remove: (did, act) =>
        once(async () => {
          await syncNow();
          const m = await memberOf(did);
          if (m.why) throw new Error(`${did.slice(0, 20)}…: ${m.why}`);
          const op = g.remove(bytes(m.id), bytes(await sha(act)));
          if (op) await send(op);
          const [rot] = g.rotate();
          await send(rot);
          await save();
        }),
      // A KEY CHANGE NOW (this member's leaf: `BeeGroup.rotate`), sent and saved — what a probe drives a long-lived tree with.
      rotate: () =>
        once(async () => {
          await syncNow();
          const [rot] = g.rotate();
          await send(rot);
          await save();
        }),
      // WHAT THE SAVE WRITES (diagnostics): the held row as saved (`g3/`), and the whole tree's size as the form before
      // it would have written it — hex bytes both.
      savedSizes: () => ({ held: savedHex?.length ?? null, whole: g ? 2 * g.save().length : null, carried: carry.length }),
      placed: () => !!g?.placed(),
      // (Resolved once the tasks queued now are done: a write lets them finish first — `storage`.)
      idle: () => ctx.background("members: idle", queue),
      // READY TO WRITE (storage, before a write with no generation to write with): the reconcile — out whom the list
      // puts out — then the current generation, clean, marked to write with. `null`: not clean (one out it cannot take
      // out: the write is refused, never sealed with a key one out holds).
      readyToWrite: async () => {
        // (Asked while this group's queue runs — a write from one of its own tasks, or beside one: never waits on it, which
        // would wait on itself; the write is refused for now, made clean by the task's own reconcile.)
        // (Not ready: `{ why }` — the write's refusal names the case.)
        if (busy) return { why: "its keys are being worked on by this very write's group (asked from inside its queue)" };
        await ctx.optional("members: reconcile before a write", once(reconcileNow), () => null);
        let why = "no generation to write with";
        return ctx.optional("members: the generation to write with", () => once(generationToWrite).catch(e => ((why = String(e?.message ?? e)), Promise.reject(e))), () => ({ why }));
      },
      // THE GENERATION TO WRITE WITH, made now if none is current (`BeeGroup.current`, its key change sent): `[n, secret]`.
      currentGeneration: () => once(generationToWrite),
      // OPERATIONS read elsewhere (K8.7: the account's channel at its new address) merged through this tree's check.
      absorbOps: ops =>
        once(async () => {
          await load();
          const c = await check();
          const said = g.merge_all(ops, c.list);
          await save();
          return said;
        }),
      // EVERY GENERATION this tree reaches, with its secret: `[[n, secret]…]`.
      generationsHeld: () => (g ? g.generations().map(([n, k]) => [String(n), k]) : []),
      // WHETHER THE SPACE HAS A TREE (owner 10-24/25, not migrated is not shown): its key operations, read to a decision,
      // hold one — `null` while undecided. A space nobody moved onto BeeKEM has none.
      // (Read from EVERY writer of the space — the one map, `storage.writersOf`: its list's devices and its departed
      // writers where they stood — never only the owner's devices NOW: 11-01 audit, the device that wrote the root no
      // longer current, the read came back empty and every member's upkeep forgot a migrated space. `null` while the
      // writers are not known or their feeds not read: 10-25, a newcomer's page took an empty read for "no tree" and
      // dropped the space it had just joined.)
      hasTree: async () => {
        const devs = [...(await ctx.optional("members: the space's writers", storage.writersOf(sp), () => ({ byNode: new Map() }))).byNode.keys()];
        if (!devs.length) return null;
        const t = storage.readOnly(space.tableOf(sp, "pub-keyops"), devs);
        await t.settled;
        const st = t.state ?? { s: "unknown" };
        return st.s === "present" || st.s === "absent" ? t.rows().some(x => x.value) : null;
      },
      // WHY THE TREE IS WHERE IT IS (diagnostics, 10-23): each key operation of the space — its writer, and what our
      // check makes of it merged afresh in causal order ("applied", "refused: why", or waiting for a predecessor no feed
      // here holds). Read-only: a fresh tree, never this page's.
      diagnose: async () => {
        await load();
        const t = await feed();
        await t.settled;
        const c = await check();
        const r = A ? null : await (await ctx.require("roles")).of(sp);
        const fresh = G.BeeGroup.empty(sp.idBytes, (await meHere()).seed);
        const ops = await Promise.all(t.rows().filter(x => x.value).map(async x => ({ key: x.key.slice(0, 12), by: (r?.author(x) ?? "?").slice(12, 18), node: (x.id ?? "").slice(0, 8), op: await ctx.optional("members: diagnose", opOf(x), () => null) })));
        // (THE ONE MERGE — `groups::merge_all`, the node's too: each operation's outcome from its own loop, a waiting one
        // with what it waits on, built on a refused one included — never a second loop here, 11-01 audit.)
        const given = ops.filter(o => o.op);
        const said = fresh.merge_all(given.map(o => o.op), c.list);
        given.forEach((o, i) => (o.result = said.results[i]));
        for (const o of ops) if (o.op) [o.hash, o.kind, o.preds] = (() => { const x = G.beekem_op_info(o.op); return x ? [x[0], x[1], [...x[2]]] : [null, null, []]; })();
        return { whole: c.whole(), placed: fresh.placed(), gens: fresh.generations().map(([n]) => String(n)), ops: ops.map(({ op, preds, ...o }) => ({ ...o, hash: o.hash?.slice(0, 12), preds: (preds ?? []).map(h => h.slice(0, 12)), result: o.result ?? "not read" })) };
      },
      // Whether the tree still HOLDS an account (K8.2): its member, as its card names it, among the tree's — a person
      // put out by the list is out of the keys once this is false.
      holds: async did => {
        const m = await memberOf(did);
        // (Ids as hex text, whatever form each comes in — a string through `hexOf` compared every id equal.)
        const norm = x => (typeof x === "string" ? x.toLowerCase() : hexOf(x));
        return !m.why && !!g && [...g.members()].some(id => norm(id) === norm(m.id));
      },
      members: () => (g ? [...g.members()] : []),
      // The generation NUMBERS this tree reaches (no secret): what `keepGenerations` hands the identity.
      generationNumbers: () => (g ? g.generations().map(([n]) => String(n)) : []),
      me,
    };
    groups.set(sp.id, handle);
    return handle;
  }

  // EVERY SPACE KEPT TO ITS LIST on this page (K7): each of this account's spaces (every kind — a server, a chat, a
  // circle, a level group; never the account's own) reconciled every 10 minutes — its tree made if it has none, the bridge
  // carried. (With every page closed, the node does it: K5.)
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
    accountTree = group({ id: "account", idBytes: didB, name: "account" }, sub);
    // THE NEW DATA SEED (K8.7: a removal rotated it) for the devices that STAY: sealed with this tree's current
    // generation — made after the removal's key change, so the removed device, out of the tree, never opens it — in the
    // channel as `k/<seq>/<n>` (the key log's seq that names it; the generation it is sealed with).
    // (The key: `rules::members::data_seal_key`, the node's too.)
    const dataKeyOf = async secret => hexOf(glue.account_data_seal_key(typeof secret === "string" ? bytes(secret) : secret));
    const sealRow = async (seq, seed) => {
      const [n, secret] = await accountTree.currentGeneration();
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

  async function reconcileAll() {
    if (!(await space.account())) return 0;
    // This account's member on its card first — in no space yet, a space that lists it can still add it.
    await ctx.optional("members: me", me(), () => null);
    // The ACCOUNT's tree first (K8.5): only where this device holds the account's group (its MLS signer is its member).
    if (await ctx.optional("members: keys.ready", (await ctx.require("keys")).ready(), () => null))
      await ctx.optional("members: account", account().then(a => a.reconcile()), () => null);
    let n = 0;
    for (const sp of (await space.mine.strict()).filter(s => s.kind !== "account")) {
      const r = await ctx.optional(`members: reconcile ${sp.id.slice(0, 8)}`, group(sp).reconcile(), () => null);
      if (r?.made || r?.added?.length || r?.removed?.length) n += 1;
    }
    return n;
  }
  (await ctx.require("lifecycle")).job("members reconcile", { every: 600e3, delay: 30e3, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => reconcileAll() });

  // A DEVICE's MEMBER in the account's tree, of the seed its delegate keeps (hex): what its credential names (K8.6).
  const deviceMember = seed => String(G.beekem_member(seed)[0]).toLowerCase();
  return { group, account, me, memberOf, reconcileAll, deviceMember };
}
