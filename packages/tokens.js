// TOKENS, a capability: what every token action on a page shares (TOKEN §7c) — the set-up, the token's code, READ a
// contract into the core, PUT what a step built, RUN a step to its end (read what it wants, have this node's identity
// delegate sign what it asks: `tokenSign`), and NOW (the beacon's height, every chain entry's stamp). The core
// (`tokens` in it) builds every entry; nothing here decides a token rule. Used by `editions` and the Wallet app.
//
//   const tokens = await ctx.require("tokens");
//   tokens.on                    // the page has a beacon: false, no token action anywhere
//   tokens.beacon  tokens.pay    // bytes: the beacon (the one `beacon` extends: one clock); the token editions are paid
//                                // in (null: none)

//   tokens.craft                 // $CRAFT's id (hex), or null: no account set for Craftworks' share yet
//   (a payment is RECEIVED only once its debit is ACCEPTED by its witnesses — `purse.receiveAll`'s `unwitnessed`)
//   tokens.contribution          // { code, notes, share, net } (a round's and a note list's code, Craftworks' account; `net`: what the
//                                // core's `round_*` take), or null with it
//   tokens.code  tokens.idlogCode
//   await tokens.read(idHex)  await tokens.putAll(puts)  await tokens.run(sigs => core.…(…, sigs))  await tokens.now()
//   await tokens.device()        // { member, creds }: this node and the account's credentials (what a step signs with)
//   tokens.purse                 // THE PRIVATE WALLET (TOKEN §7f), below: seeds, what it found, pay, receive, payees
//
// ON when the page has a beacon (`beacon`, from its `beacon-config`); the `tokens-config` package (`{ pay, share, round? }`,
// hex) names the token editions and contributions are paid in and the account Craftworks'
// share of a contribution goes to — part of what $CRAFT is: fixed once the token is live (`round`: `{ unit, len, noted,
// people }`, each with its default: a test network's are smaller).
export async function start(ctx) {
  let cfg = {};
  try {
    cfg = JSON.parse(new TextDecoder().decode(await ctx.require("tokens-config")));
  } catch {}
  const clock = (await ctx.require("beacon")).status();
  if (clock.off || !clock.id) return { on: false };
  const [node, auth, membership, code, idlogCode] = await Promise.all(["node", "auth", "membership", "token-wasm", "idlog-wasm"].map(n => ctx.require(n)));
  const { core, ask } = node;
  const bytes = h => new Uint8Array(h.match(/../g).map(b => parseInt(b, 16)));
  const hexOf = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  const beacon = bytes(clock.id);

  // CONTRIBUTION ROUNDS (TOKEN §7h): the round's and the note list's code, Craftworks' account, and the network's set-up of them.
  async function rounds() {
    const [round, notes] = await Promise.all(["round-wasm", "note-wasm"].map(n => ctx.require(n)));
    const share = bytes(cfg.share);
    return { code: round, notes, share, net: node.glue.CraftworksCore.rounds(round, notes, bytes(cfg.pay), share, JSON.stringify(cfg.round ?? {})) };
  }
  // $CRAFT (TOKEN §7g): made only as the match of what contributions pay, so its id names them (`craft_id`).
  const contribution = cfg.pay && cfg.share ? await rounds() : null;
  const craft = contribution && node.glue.CraftworksCore.craft_id(code, beacon, idlogCode, bytes(cfg.pay), contribution.code, contribution.share);

  // READ a contract so the core holds it (`node.read`; a contract the node does not have: "read, not there").
  const read = idHex => node.read(bytes(idHex), "reading a token contract", { absent: true });
  // PUT what a step built, each answered; then FORGOTTEN by the core (read again, fresh, when next asked). A token
  // chain's new entries then go into the WITNESS QUEUE (TOKEN §7a: how they reach their witnesses).
  async function putOne(p) {
    const said = await ask(p.frames, s => (s.kind === "put" && s.key === p.id) || s.kind === "refused", "putting a token contract", 60000);
    if (said.kind !== "put") throw new Error(`the node refused it (${said.said})`);
    node.changed(hexOf(p.idBytes)); // written here: read again on the next ask (the door's copy is the old one)
  }
  // KEPT TO QUEUE (audit 10-11): each new entry's queue item and witness container recorded as soon as its put is
  // taken, and queued from there — one that fails is queued again on the next put, never left unwitnessed.
  async function putKept(p) {
    await putOne(p);
    const qs = p.queue ?? [];
    for (let i = 0; i < qs.length; i++) await priv.put(`toqueue/${hexOf(qs[i])}`, JSON.stringify({ q: hexOf(qs[i]), wit: p.witnesses?.[i] ? hexOf(p.witnesses[i]) : null, done: false }));
  }
  async function putAll(puts) {
    for (const p of puts ?? []) await putKept(p);
    await queueAll();
  }
  // Each entry waiting to be queued: its WITNESS SIGNATURES container made (empty, `core.witness_put`) first — a
  // witness with no page open only adds to one already there — then the item into the witness queue of this epoch.
  // KEPT UNTIL ACCEPTED (10-11, fx: the first $CRAFT entries sat in epoch 18's queue unsigned; witnesses read only this
  // epoch's queue and the last, so once it aged out the chain was stuck for good — each later entry refused as its past
  // was never witnessed): an entry still not accepted when its queue ages out is queued again, into this epoch's.
  // (`accepted`: closed. A row from before — `done` without `accepted` — is checked once the same way.)
  async function queueAll() {
    const open = rows("toqueue/").filter(o => !o.accepted);
    if (!open.length) return;
    const at = await now();
    const e = Math.floor(at / EPOCH);
    for (const o of open) {
      if (closed.has(o.q)) continue; // voided by a supersede this pass
      try {
        const queuedIn = o.epoch ?? (o.done ? 0 : null);
        if (queuedIn != null) {
          if (queuedIn >= e - 1) continue; // in a queue its witnesses still read
          const s = await run(() => core.entry_status(code, beacon, idlogCode, bytes(o.q)));
          if (s?.accepted != null || s?.missing) {
            await priv.put(`toqueue/${o.q}`, JSON.stringify({ ...o, done: true, accepted: true, ...(s?.missing ? { missing: s.missing } : {}) }));
            continue;
          }
          // WEDGED (TOKEN §3d): stamped so long ago that no witness can ever sign it — its chain's tail superseded (when
          // no witness signed any of it), the chain witnessed on from there; what it voided is taken again.
          if (s?.stamp != null && Core.may_supersede(s.stamp, at)) {
            const r = await supersede(o, at);
            if (r?.superseded) {
              ctx.log("tokens", { what: `a wedged tail superseded: entries ${r.from}–${r.to - 1} of its chain (no witness signed them, none could) — its supersede queued` });
              continue;
            }
            ctx.log("tokens", { what: `an entry no witness can sign any more, not superseded: ${r?.why ?? "no answer"}` });
          }
          ctx.log("tokens", { what: `an entry not accepted when its queue (epoch ${queuedIn}) aged out — queued again (${s?.waiting ?? "waiting"})` });
        } else if (o.wit) await putOne(core.witness_put(code, bytes(o.wit), new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), 0));
        await chained(Core.witness_queue_address, at, bytes(o.q), "queueing an entry for its witnesses");
        await priv.put(`toqueue/${o.q}`, JSON.stringify({ ...o, done: true, epoch: e }));
      } catch (err) {
        ctx.log("tokens", { what: `an entry waits to be queued again: ${err.message ?? err}` });
      }
    }
  }
  // SUPERSEDE the wedged tail holding the queued entry `o` (TOKEN §3d; `wallet_supersede`: the one rule, in the core) —
  // this account's DID chain, signed by this node's device, or a stealth chain of this wallet's, by its one-time key.
  // Superseded: the supersede put (and kept to queue), the voided entries' rows closed, and what they voided owed again
  // — a stealth chain's payment received again (a voided
  // match is owed again: anyone puts it).
  const closed = new Set();
  async function supersede(o, at) {
    const q = Core.queued_read(bytes(o.q));
    if (!q) return { superseded: false, why: "not a queued entry" };
    const me = await auth.check.strict();
    const none = new Uint8Array(0);
    let seed = none;
    let ann = none;
    let member = none;
    let creds = [];
    if (q.owner === hexOf(me.didBytes)) ({ member, creds } = await device());
    else {
      const f = found().find(f => f.to === q.owner);
      const sd = f && rows("seed/").find(s => s.seed.slice(0, 16) === f.seed);
      if (!sd) return { superseded: false, why: "a chain neither this account's nor this wallet's" };
      seed = bytes(sd.seed);
      ann = bytes(f.a);
    }
    const r = await run(sigs => core.wallet_supersede(code, beacon, idlogCode, bytes(o.q), at, member, creds, sigs, seed, ann));
    if (!r?.superseded) return r;
    for (const p of r.puts ?? []) await putKept(p);
    for (const x of rows("toqueue/")) {
      const y = Core.queued_read(bytes(x.q));
      if (y && y.token === q.token && y.owner === q.owner && y.seq >= r.from && y.seq < r.to) {
        closed.add(x.q);
        await priv.put(`toqueue/${x.q}`, JSON.stringify({ ...x, done: true, accepted: true, superseded: true }));
      }
    }
    if (seed.length) {
      const f = found().find(f => f.to === q.owner);
      if (f && !f.edition) await priv.put(`found/${f.to}`, JSON.stringify({ ...f, done: false, moved: false }));
    }
    // (Its own entries queued on the next pass — never from inside this one.)
    setTimeout(() => ctx.background("tokens: queueAll", queueAll()), 1000);
    return r;
  }
  // This account's OWN DID chains ($CRAFT's, and what it is paid in) checked for a WEDGED tail too: entries others append there
  // (a match, by any page) are in no queue row of this page's — each chain's last entry, the same way.
  async function wedgedOwn() {
    const at = await now();
    const me = await auth.check.strict();
    for (const tid of craft ? [bytes(craft), bytes(cfg.pay)] : []) {
      try {
        const t = await run(() => core.wallet_tail(code, beacon, idlogCode, tid, me.didBytes));
        if (!t?.queued || closed.has(hexOf(t.queued))) continue;
        const s = await run(() => core.entry_status(code, beacon, idlogCode, t.queued));
        if (s?.accepted != null || s?.stamp == null || !Core.may_supersede(s.stamp, at)) continue;
        const r = await supersede({ q: hexOf(t.queued) }, at);
        ctx.log("tokens", { what: r?.superseded ? `a wedged tail of this account's chain superseded: entries ${r.from}–${r.to - 1}` : `this account's chain is wedged, not superseded: ${r?.why ?? "no answer"}` });
      } catch (err) {
        ctx.log("tokens", { what: `checking this account's chain for a wedged tail: ${err.message ?? err}` });
      }
    }
  }
  // Checked as the clock moves too (no new entry needed): an entry whose queue aged out is queued again; a wedged tail
  // superseded.
  ctx.background("tokens: job", ctx.require("lifecycle").then(l => l.job("tokens-queue", { every: 5 * 60 * 1000, delay: 5 * 60 * 1000, run: () => queueAll().then(wedgedOwn) })));
  // RUN a step to its end: read what it wants, have the delegate sign what it asks (one entry a round), until done.
  async function run(step) {
    const sigs = [];
    for (let round = 0; round < 16; round++) {
      const r = step(sigs);
      if ("done" in r) return r.done;
      if (r.want) {
        await Promise.all(r.want.map(read));
        continue;
      }
      if (r.sign) {
        const a = await auth.identity.tokenSign(r.sign);
        if (!a?.signed) throw new Error(`this node did not sign (${a?.refused ?? "no answer"})`);
        sigs.push([r.sign, bytes(a.signed)]);
        continue;
      }
      throw new Error("a step with no answer");
    }
    throw new Error("too many rounds");
  }
  // $CRAFT's own contracts, PUT where the network does not have them (nobody's: any page may, the same bytes).
  if (craft) ctx.background("tokens: craft", (async () => {
    await read(craft);
    if (!core.held_state(craft)?.length) await putAll(core.craft_puts(code, beacon, idlogCode, bytes(cfg.pay), contribution.code, contribution.share).puts);
  })());
  // WRITTEN AT A HEIGHT: `make(at)` builds and puts entries stamped `at`. A step of the clock meanwhile can leave them too
  // old for a node that saw it (it refuses them, nothing written): made again at the new height — the same entries but
  // for their stamps, so what was put of them already is only put again.
  async function stamped(make) {
    for (let n = 0; ; n++) {
      const at = await now();
      try {
        return await make(at);
      } catch (e) {
        if (n >= 3 || (await now()) === at) throw e;
      }
    }
  }
  // NOW: the beacon's height (every chain entry is stamped by it).
  async function now() {
    await read(clock.id);
    const n = core.beacon_height(beacon);
    if (n == null) throw new Error("the beacon is not there");
    return n;
  }
  // THIS DEVICE: the node (its member key) and the account's credentials.
  async function device() {
    const me = await auth.check.strict();
    return { me, member: bytes(me.member), creds: await membership.credentials() };
  }

  // THE PURSE (TOKEN §7f: a DID holds only stake; everything spendable is private) — the account's private table
  // `wallet` (sealed, on every device, recovered by the words):
  //   `seed/<fp>` → { seed, epoch, cut? }   the wallet seeds (the first device makes one; racing devices keep both: every
  //                                    seed is scanned, the card names the first; no scan before its epoch). `cut`: the
  //                                    device removal it was made after (below)
  //   `found/<to>` → { a, seed, token, to, done, more?, edition?, taken? }   a one-time owner of this wallet's: a payment found
  //                                    by scanning (`a`: its announcement), or a PAYEE it made (an edition's: `edition`,
  //                                    the sales it took in `taken`)
  //   `sent/<announce>` → { token, kind: "send" | "shield", to, amount, at }   what this wallet paid (its HISTORY's half;
  //                                    `at`: wall-clock ms)
  //   `scanned` → the first epoch not yet scanned to its end
  //   `moving` → { page, at }   the page moving what a removed device could still spend (`moveFromRemoved`)
  const [storage, index, directory] = await Promise.all(["storage", "index", "directory"].map(n => ctx.require(n)));
  const Core = node.glue.CraftworksCore;
  const EPOCH = Core.standing_epoch();
  const priv = await storage.table("wallet");
  // A CHAINED BAG's drop (`index.bag.chained`: payments, the witness queue) into the epoch of beacon height `at`.
  function chained(addressOf, at, item, what) {
    return index.bag.chained(addressOf, Math.floor(at / EPOCH), item, what);
  }
  const rows = prefix => priv.rows().filter(r => r.key.startsWith(prefix)).map(r => JSON.parse(r.value));
  // THE NEWEST FIRST: the seed made after the latest removal, then those before it.
  const heldSeeds = () => rows("seed/").sort((a, b) => (b.cut ?? 0) - (a.cut ?? 0) || (a.seed < b.seed ? -1 : 1));
  async function makeSeed(cut) {
    const seed = hexOf(crypto.getRandomValues(new Uint8Array(32)));
    const made = { seed, epoch: Math.floor((await now()) / EPOCH), ...(cut ? { cut } : {}) };
    await priv.put(`seed/${seed.slice(0, 16)}`, JSON.stringify(made));
    return made;
  }
  async function seeds() {
    const have = heldSeeds();
    return have.length ? have : [await makeSeed((await removal())?.epoch ?? 0)];
  }
  // A REMOVED DEVICE KEEPS THE SEEDS IT HELD (review 12-25), and they spend whatever they own: so a removal is followed
  // by a NEW SEED, sealed to the devices that stay, and everything the older ones hold MOVED to it. By ONE device, the
  // one that removed it (its row in the members table says so): two moving one chain would sign two entries at one
  // place, and that freezes the chain. Until it is moved nothing is paid from an older seed (`privately`).
  async function removal() {
    const { tables } = await ctx.require("space");
    const all = (await storage.table(tables.members)).rows().filter(r => r.key.startsWith("x/")).flatMap(r => {
      try {
        const x = JSON.parse(r.value);
        return x.epoch > 0 ? [x] : [];
      } catch {
        return [];
      }
    });
    return all.sort((a, b) => b.epoch - a.epoch)[0] ?? null;
  }
  const MOVE_EVERY = 60 * 1000;
  const PAGE = hexOf(crypto.getRandomValues(new Uint8Array(8)));
  const exposed = (sd, cut) => (sd.cut ?? 0) < cut;
  async function moveFromRemoved() {
    if (!rows("seed/").length) return; // no wallet
    const last = await removal();
    if (!last) return;
    const { me } = await device();
    if (last.by !== me.member) return;
    let current = heldSeeds()[0];
    if (exposed(current, last.epoch)) {
      current = await makeSeed(last.epoch);
      ctx.log("wallet", { what: "a device was removed: a new wallet key made, what the older ones hold moves to it" });
    }
    await ensureCard(me);
    const old = new Set(heldSeeds().filter(sd => exposed(sd, last.epoch)).map(sd => sd.seed.slice(0, 16)));
    const left = () => found().filter(f => old.has(f.seed) && (f.done || f.edition) && !f.moved);
    if (!left().length) return;
    // ONE PAGE of this device: said on one pass, moved from the next on if it still stands (two pages open at once see
    // each other's by then); another page takes over from one that is gone.
    const said = JSON.parse(priv.rows().find(r => r.key === "moving")?.value ?? "null");
    if (said && said.page !== PAGE && Date.now() - said.at < 5 * MOVE_EVERY) return;
    await priv.put("moving", JSON.stringify({ page: PAGE, at: Date.now() }));
    if (said?.page !== PAGE) return;
    const keys = Core.stealth_public(bytes(current.seed));
    for (const id of new Set(left().map(f => f.token))) {
      for (const seed of heldSeeds().filter(sd => old.has(sd.seed.slice(0, 16)))) {
        const mine = left().filter(f => f.token === id && f.seed === seed.seed.slice(0, 16));
        if (!mine.length) continue;
        try {
          const p = await run(() => core.wallet_private(code, beacon, idlogCode, bytes(id), mine.map(f => bytes(f.to))));
          if (BigInt(p.balance) > 0n) {
            await payFrom({ seed: seed.seed, mine }, id, keys, BigInt(p.balance), null, current.seed);
            ctx.log("wallet", { what: `what a removed device could spend of ${id.slice(0, 12)}… moved to the new wallet key` });
          }
          // (An edition's payee takes more sales: looked at again on every pass.)
          for (const f of mine.filter(f => !f.edition)) await priv.put(`found/${f.to}`, JSON.stringify({ ...f, moved: true }));
        } catch (err) {
          ctx.log("wallet", { what: `moving ${id.slice(0, 12)}… to the new wallet key, tried again later: ${err.message ?? err}` });
        }
      }
    }
    await announceAll();
  }
  ctx.background("tokens: moving", ctx.require("lifecycle").then(l => l.job("wallet-move", { every: MOVE_EVERY, delay: 20 * 1000, needs: async () => !!(await auth.check()) || "nobody is logged in", run: moveFromRemoved })));
  const found = () => rows("found/");
  // The card's PAY KEYS: the first seed's, published if the card does not have them.
  async function ensureCard(me) {
    const keys = Core.stealth_public(bytes((await seeds())[0].seed));
    const card = await directory.card(me.did, { fresh: true });
    if (card?.pay?.scan !== keys.scan || card?.pay?.spend !== keys.spend) await directory.setPay(keys);
  }
  // DROP an announcement into the current epoch's payments bags.
  const announce = (at, a) => chained(Core.stealth_payments_address, at, a, "announcing a payment");
  // THE OUTBOX (audit 10-11): every announcement written here BEFORE its debit is put, and announced from here — one
  // that fails (a timeout, full bags) is announced again on every pass, never lost with the money already moved.
  // `sent`: the row its announcement leaves in the wallet's history (null: none — a rest of this wallet's own).
  const outbox = (a, at, sent) => priv.put(`outbox/${hexOf(a)}`, JSON.stringify({ a: hexOf(a), at, sent, done: false }));
  async function announceAll() {
    for (const o of rows("outbox/").filter(o => !o.done)) {
      try {
        await announce(o.at, bytes(o.a));
        if (o.sent) await priv.put(`sent/${o.a}`, JSON.stringify(o.sent));
        await priv.put(`outbox/${o.a}`, JSON.stringify({ ...o, done: true }));
      } catch (e) {
        ctx.log("wallet", { what: `an announcement waits to be sent again: ${e.message ?? e}` });
      }
    }
  }
  // RECEIVE everything owed this wallet: SCAN the payments bags from the last epoch scanned to now (every payment
  // found kept; `onToken(id)` for its token), take each payment not yet taken, and each PAYEE's sales (an edition's
  // records name them). `{ got, pending }`: chains credited, payments still inside their margin.
  async function receiveAll({ onToken } = {}) {
    // (What waits in the outbox first: a payment whose announcement did not go out is announced again.)
    await announceAll();
    const all = await seeds();
    const at = await now();
    const current = Math.floor(at / EPOCH);
    const scanned = Number(priv.rows().find(r => r.key === "scanned")?.value ?? Math.min(...all.map(x => x.epoch)));
    for (let e = scanned; e <= current; e++) {
      // (STRICT: an epoch whose bags did not answer stops the scan — the cursor never moves past it unread.)
      const items = await index.bag.chain(Core.stealth_payments_address, e, "reading the payments bags", { strict: true });
      for (const sd of all) {
        for (const f of Core.stealth_scan(bytes(sd.seed), items)) {
          if (await keepMore(f.to, hexOf(f.bytes))) continue;
          await priv.put(`found/${f.to}`, JSON.stringify({ a: hexOf(f.bytes), seed: sd.seed.slice(0, 16), token: f.token, to: f.to, done: false, at: Date.now() }));
          await onToken?.(f.token);
        }
      }
      if (e < current) await priv.put("scanned", String(e + 1));
    }
    let got = 0;
    let pending = 0;
    let unwitnessed = 0;
    // One payment (or sale) on its own (`a`: its announcement's bytes): one that cannot be taken (another clock, a chain
    // that does not read) stops no other.
    const take = async (a, what) => {
      try {
        const r = await stamped(async at => {
          const r = await run(() => core.wallet_receive_private(code, beacon, idlogCode, a, at));
          await putAll(r.puts);
          return r;
        });
        if (r.puts?.length) got++;
        pending += r.pending ?? 0;
        unwitnessed += r.unwitnessed ?? 0;
        if (r.why) ctx.log("wallet", { what: `${what}: not accepted yet — ${r.why}` });
        return !r.pending && !r.unwitnessed;
      } catch (e) {
        ctx.log("wallet", { what: `receiving ${what}: ${e.message ?? e}` });
        return false;
      }
    };
    for (const f of found().filter(f => !f.done && !f.edition)) {
      if (await take(bytes(f.a), f.to.slice(0, 12))) await priv.put(`found/${f.to}`, JSON.stringify({ ...f, done: true }));
    }
    // (One that never comes, or is not real, keeps back nothing that is there already.)
    for (const { to } of found().filter(f => f.done && f.more?.some(x => !x.done))) {
      const next = () => found().find(f => f.to === to);
      for (const { a } of next().more.filter(x => !x.done)) {
        if (await take(bytes(a), to.slice(0, 12))) await priv.put(`found/${to}`, JSON.stringify({ ...next(), more: next().more.map(x => (x.a === a ? { a, done: true } : x)) }));
      }
    }
    // What CONTRIBUTIONS paid this account (public: a payout), and $CRAFT UNLOCKED (its delay passed): moved to private like
    // any payment (TOKEN §7f: a DID chain holds only stake).
    for (const id of craft ? [craft, cfg.pay] : []) {
      const me = await auth.check.strict();
      const v = await ctx.optional("tokens: run", run(() => core.wallet_view(code, beacon, idlogCode, bytes(id), me.didBytes)), () => null);
      if (v && v.begun && v.balance !== "0") {
        await shield(me, id, v.balance).catch(err => ctx.log("wallet", { what: `moving ${id === craft ? "unlocked $CRAFT" : "what contributions paid"} to private: ${err.message ?? err}` }));
        await onToken?.(id);
      }
    }
    for (const f of found().filter(f => f.edition)) {
      const sales = await ctx.optional("tokens: run", run(() => core.edition_sales(code, beacon, idlogCode, bytes(f.edition))), () => []);
      const taken = new Set(f.taken ?? []);
      for (const s of sales) {
        const key = hexOf(s);
        if (!taken.has(key) && (await take(s, `a sale of ${f.edition.slice(0, 12)}…`))) taken.add(key);
      }
      if (taken.size !== (f.taken ?? []).length) await priv.put(`found/${f.to}`, JSON.stringify({ ...f, taken: [...taken] }));
    }
    return { got, pending, unwitnessed };
  }
  // This wallet's spendable private chains of a token, by seed: [{ seed, mine: [found rows] }].
  async function privately(id) {
    const cut = (await removal())?.epoch ?? 0;
    return (await seeds()).filter(sd => !exposed(sd, cut)).map(sd => ({ seed: sd.seed, mine: found().filter(f => f.token === id && f.seed === sd.seed.slice(0, 16) && (f.done || f.edition)) })).filter(g => g.mine.length);
  }
  // WHICH PRIVATE CHAINS pay `amount` (a BigInt) of `id`: each seed's part. Refused when they hold less.
  async function fromPrivate(id, amount) {
    let left = amount;
    const plan = [];
    for (const g of await privately(id)) {
      if (left === 0n) break;
      const p = await run(() => core.wallet_private(code, beacon, idlogCode, bytes(id), g.mine.map(f => bytes(f.to))));
      const take = BigInt(p.balance) < left ? BigInt(p.balance) : left;
      if (take > 0n) plan.push({ ...g, amount: take });
      left -= take;
    }
    if (left > 0n) throw new Error(`not enough held privately (${left} short)`);
    return plan;
  }
  // PAY `amount` (smallest unit, a string) of the token `id` to the wallet whose card keys are `pay`, from this
  // wallet's private chains (every seed's, as many as it takes), each debit to a fresh one-time owner, announced.
  async function pay(id, pay, amount, to = null) {
    for (const g of await fromPrivate(id, BigInt(amount))) await payFrom(g, id, pay, g.amount, { token: id, kind: "send", to, at: Date.now() });
    await announceAll();
  }
  // ONE SEED's debits: `amount` of `id` from its chains `g.mine` to the card keys `pay`. `sent`: the row it leaves in the
  // wallet's history (null: none). `own`: the seed `pay` is of, when it is this wallet's own (what it takes kept found).
  async function payFrom(g, id, pay, amount, sent, own = null) {
    const rand = crypto.getRandomValues(new Uint8Array(32));
    await stamped(async at => {
      const s = await run(() => core.wallet_send_private(code, beacon, idlogCode, bytes(id), bytes(g.seed), g.mine.map(f => bytes(f.a)), bytes(pay.scan), bytes(pay.spend), amount.toString(), !!own, rand, at));
      // In the OUTBOX before the debit is put: the payment's announcements, and each chain's REST (moved to a fresh
      // address of this wallet's own — a chain pays once: kept found now, announced so the account's other devices
      // find it too).
      for (const a of s.announces) {
        if (own) await keepFound(a, own, id);
        await outbox(a, at, sent);
      }
      await keepRest(s.rest, g.seed, id, at);
      await putAll(s.puts);
    });
  }
  // An address found ALREADY, paid again (this wallet's money brought together: several chains pay one address): kept beside
  // its first payment, taken after it. False: an address not found yet.
  async function keepMore(to, a) {
    const f = found().find(f => f.to === to);
    if (!f) return false;
    const more = f.more ?? [];
    if (f.a !== a && !f.edition && !more.some(x => x.a === a) && more.length < 64) await priv.put(`found/${to}`, JSON.stringify({ ...f, more: [...more, { a }] }));
    return true;
  }
  // A one-time chain of this wallet's own, known before it is paid: kept found now, so the money is never lost sight of.
  async function keepFound(a, seed, token) {
    const to = hexOf(a.slice(84, 116));
    if (await keepMore(to, hexOf(a))) return;
    await priv.put(`found/${to}`, JSON.stringify({ a: hexOf(a), seed: seed.slice(0, 16), token, to, done: false, at: Date.now(), rest: true }));
  }
  async function keepRest(rest, seed, token, at) {
    for (const r of rest ?? []) {
      await keepFound(r, seed, token);
      await outbox(r, at, null);
    }
  }
  // CONTRIBUTE (TOKEN §7h; `contributions` is what calls it): `units` deposits of `unit` (smallest unit, a BigInt) into the round
  // `params`, from ONE of this wallet's private chains; `secret`: this payment's own. `keep(deposits)` runs BEFORE the money
  // moves. "given", or "gathering": the money is in several places, so it was sent to this wallet's own first (`gather()` runs
  // before that): asked again once it arrived.
  async function deposit(params, units, secret, unit, { gather, keep }) {
    const { me } = await device();
    for (const g of await privately(cfg.pay)) {
      const rand = crypto.getRandomValues(new Uint8Array(32));
      const given = await stamped(async at => {
        const s = await run(() => core.round_give(code, beacon, idlogCode, bytes(params), me.didBytes, units, secret, bytes(g.seed), g.mine.map(f => bytes(f.a)), rand, at));
        await keep(s.deposits);
        await keepRest(s.rest, g.seed, cfg.pay, at);
        await putAll(s.puts);
        return true;
      }).catch(e => {
        if (!/^(the money is in pieces|not enough)/.test(e.message ?? String(e))) throw e;
        return false;
      });
      if (given) {
        await announceAll();
        return "given";
      }
    }
    const own = (await seeds())[0].seed;
    const parts = await fromPrivate(cfg.pay, BigInt(units) * unit);
    await gather();
    for (const g of parts) await payFrom(g, cfg.pay, Core.stealth_public(bytes(own)), g.amount, null, own);
    await announceAll();
    return "gathering";
  }
  // …and is there that much (throws: how much is short).
  const enough = amount => fromPrivate(cfg.pay, amount);
  // MOVE TO PRIVATE: `amount` of the token `id` from this account's DID chain to its own card — the one DID → private
  // step (§7f: a DID holds only stake), of what was already public.
  async function shield(me, id, amount) {
    const keys = Core.stealth_public(bytes((await seeds())[0].seed));
    const { member, creds } = await device();
    // One random for the whole run: each round rebuilds the debit, and its one-time owner must stay the one signed.
    const rand = crypto.getRandomValues(new Uint8Array(32));
    await stamped(async at => {
      const s = await run(sigs => core.wallet_send(code, beacon, idlogCode, bytes(id), me.didBytes, bytes(keys.scan), bytes(keys.spend), amount, rand, at, member, creds, sigs));
      await outbox(s.announce, at, { token: id, kind: "shield", to: me.did, at: Date.now() });
      await putAll(s.puts);
    });
    await announceAll();
  }
  // A PAYEE: a fresh one-time owner of this wallet's own for the token `pay` — an edition's (it collects that
  // edition's sales: `edition` set once the edition is made).
  async function payee(payToken) {
    const sd = (await seeds())[0];
    const o = Core.stealth_own(bytes(sd.seed), bytes(payToken), crypto.getRandomValues(new Uint8Array(32)));
    const row = { a: hexOf(o.bytes), seed: sd.seed.slice(0, 16), token: payToken, to: o.to, done: true };
    return { to: o.to, keep: edition => priv.put(`found/${o.to}`, JSON.stringify({ ...row, edition })) };
  }
  // A token's HISTORY, newest first: what this wallet sent (and moved to private), what it received, its editions'
  // sales — each { kind, a (the announcement, hex: its status is `status(a)`), to?, at? }.
  function history(id) {
    const sent = priv.rows().filter(r => r.key.startsWith("sent/")).map(r => ({ a: r.key.slice(5), ...JSON.parse(r.value) })).filter(x => x.token === id);
    const mine = new Set(sent.map(x => x.a));
    const received = found().filter(f => f.token === id && !f.edition && !f.rest && !mine.has(f.a)).map(f => ({ kind: "received", a: f.a, at: f.at ?? null }));
    const sales = found().filter(f => f.token === id && f.edition).flatMap(f => (f.taken ?? []).map(a => ({ kind: "sale", a, edition: f.edition, at: null })));
    return [...sent, ...received, ...sales].sort((x, y) => (y.at ?? 0) - (x.at ?? 0));
  }
  // A payment's STATUS (`wallet_payment_status`): { amount, stamp, stage, why, signed } or null.
  async function status(a) {
    const at = await now();
    return run(() => core.wallet_payment_status(code, beacon, idlogCode, bytes(a), at));
  }
  const purse = { seeds, moveFromRemoved, found, history, status, ensureCard, receiveAll, privately, pay, deposit, enough, shield, payee, owners: () => found().map(f => bytes(f.to)), onChange: fn => priv.onChange(fn) };

  return { on: true, purse, craft, contribution, beacon, pay: cfg.pay ? bytes(cfg.pay) : null, code, idlogCode, read, putAll, run, now, device, bytes, hexOf };
}
