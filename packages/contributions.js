// CONTRIBUTIONS, a capability (TOKEN §7h, REWARDS §5a): what this person GIVES, what they are PAID, and the LEVEL giving
// makes. A payment is one or more DEPOSITS of a fixed amount into a shared ROUND, under this account's name (a level is
// public). Who it goes to is said later, by nine NOTES a deposit that carry no name: each says only that one of the
// round's payers gives a tenth of a deposit to that receiver. Notes are written over the weeks after the round closed, at
// times of their own; the votes sign what each receiver is owed in all, and anyone settles it: each paid once, Craftworks the
// rest, everyone matched in $CRAFT.
//
//   const contributions = await ctx.require("contributions");
//   contributions.on                      // the site has a token contributions are paid in, and Craftworks' account
//   contributions.unit                    // what one deposit is (smallest unit, a BigInt), for DAYS days
//   await contributions.give(units)       // refused while `kinds.LEVELS_OPEN` is off
//   await contributions.list()            // what this account gave: [{ key, at, units, amount, days, state, people, few, until,
//                                         // written, none, notes }] — amount: whole tokens; state: "gathering" | "sending" |
//                                         // "waiting" | "open" | "sharing" | "counting" | "paying" | "paid" | "late" | "back";
//                                         // few: too few people in its round to hide among, not answered yet
//   await contributions.goOn(key, yes)    // …answered: write its notes all the same, or leave it all to Craftworks
//   await contributions.paid()            // what pays this person: [{ id, amount, at, settled }]
//   await contributions.work()            // each payment taken a step on, what pays this account settled (a job runs it)
//   await contributions.level()           // { id: "free"|"pro"|"vip", name, perMonth, next }
//   await contributions.levelOf(did, contrib)   // anyone's, from their card's list
//   await contributions.levelPlan()       // [{ id, name, until: "YYYY-MM-DD" }] — the level ahead
//   await contributions.mayOpen(level, by)      // this person may open an item of that level
//
// Its table `gave` (the account's, sealed): `r/<key>` a payment → { secret, units, at, params, deposits: [[owner, nonce]], in,
// notes: { "<deposit>/<list>": 1 | 0 (nobody's) }, go, settled } — `secret`: what its keys and notes are made of, the same on
// every device of the account; never who a note went to — and `p/<round>` what pays this person, settled.
const DAY = 86400000;
const DAYS = 30; // how long a deposit's level lasts, and whose use its notes go by
const FEW = 8; // people in a round below which its payer is asked before any note is written
const WHOLE = 10n ** 12n; // what a deposit's shares are worked out over
export async function start(ctx) {
  const [node, storage, tokens, usage] = await Promise.all(["node", "storage", "tokens", "usage"].map(n => ctx.require(n)));
  const { glue, core } = node;
  const Core = glue.CraftworksCore;
  const { LEVELS_OPEN } = await ctx.require("kinds");
  const { dayOf } = usage;
  const on = !!(tokens.on && tokens.contribution);
  const { code, idlogCode, beacon, pay, craft, contribution, bytes, hexOf, run, now, putAll } = tokens;
  const net = on ? JSON.parse(contribution.net) : null;
  const unit = on ? BigInt(net.unit) : 0n;
  const table = await storage.table("gave");
  const parse = v => {
    try {
      return JSON.parse(v ?? "null");
    } catch {
      return null;
    }
  };
  const rows = prefix => table.rows().filter(r => r.key.startsWith(prefix) && r.value).map(r => ({ ...parse(r.value), key: r.key }));
  const keep = ({ key, ...row }) => table.put(key, JSON.stringify(row));
  const myDid = async () => (await (await ctx.require("space")).account())?.id ?? null;
  const random = () => crypto.getRandomValues(new Uint8Array(32));

  // THE TOKEN's decimals (its definition's), and an amount in whole tokens, for showing and for a level.
  // (Anyone's view of it says them: the token's own id stands for "anyone".)
  const about = new Map();
  const decimals = () => ctx.cache(about, "decimals", async () => (await run(() => core.wallet_view(code, beacon, idlogCode, pay, pay))).decimals);
  const whole = async units => Number(units) / 10 ** (await decimals());
  // A height's time, near enough for a day (`at`: the height now).
  const slot = on ? (await ctx.require("beacon")).status().slot : 0;
  const timeOf = (height, at) => Date.now() - (at - height) * slot;

  const read = params => run(() => core.round_read(bytes(params)));

  // GIVE: kept first (its secret with it), then sent, and taken on from there by each pass.
  async function give(units) {
    if (!LEVELS_OPEN || !on) throw Object.assign(new Error("Contributing is not available yet"), { kind: "refused" });
    units = Math.floor(Number(units));
    if (!(units >= 1 && units <= 64)) throw new Error("contribute between 1 and 64 parts");
    await table.settled;
    // (Refused here when the money is not there: nothing is kept.)
    await tokens.purse.enough(BigInt(units) * unit);
    const secret = hexOf(random());
    await keep({ key: `r/${secret.slice(0, 16)}`, secret, units, at: Date.now(), params: null, deposits: [], in: 0, notes: {}, go: null, settled: false });
    await work();
  }
  // SENT, into the round open now — or, the money in several places, first brought together (its own pass each).
  async function send(g) {
    // (On its way to one place: waited for. All there and still in pieces: something of it was spent meanwhile, so once more.)
    if (g.gathering) {
      const { pending, unwitnessed } = await tokens.purse.receiveAll();
      if (pending || unwitnessed) return;
    }
    const { params } = await run(() => core.round_open(code, beacon, idlogCode, contribution.net, clock));
    await tokens.purse.deposit(params, g.units, bytes(g.secret), unit, { gather: () => keep(Object.assign(g, { gathering: true })), keep: deposits => keep(Object.assign(g, { params, deposits })) });
  }
  // SHOWN to its round, each deposit once the votes accepted it.
  async function show(g) {
    let inside = 0;
    for (const [owner, nonce] of g.deposits) {
      const r = await run(() => core.round_show(code, beacon, idlogCode, contribution.code, bytes(g.params), owner, nonce));
      if (r.put) await putAll([r.put]);
      if (!r.why) inside += 1;
    }
    if (inside !== g.in) await keep(Object.assign(g, { in: inside }));
  }
  // …and one its round closed without: its money back, once it may be (`until`, set as it was given).
  async function takeBack(g) {
    let back = 0;
    for (const owner of new Set(g.deposits.map(d => d[0]))) {
      const r = await run(() => core.round_take_back(code, beacon, idlogCode, bytes(g.params), owner, clock));
      if (r.back) (await putAll(r.puts), (back += 1));
    }
    if (back) await keep(Object.assign(g, { back: true, settled: g.in === 0 }));
  }

  // THE NOTES of a payment whose round closed at height `r.ring`: each at its own time (`round_plan`: a pure function of the secret, so
  // no two devices of an account write different ones), to whom its point falls on in what this person used by then. ONE a
  // pass while there is time: several at once would be seen to belong together.
  async function write(g, r) {
    if (r.people < FEW && g.go !== true) return;
    const st = await (await storage.table("usage")).decided();
    if (st.s !== "present" && st.s !== "absent") return; // (the whole record first: a part of it is another split)
    const due = [];
    for (let i = 0; i < g.units; i++) JSON.parse(Core.round_plan(bytes(g.params), bytes(g.secret), i)).forEach(([after, point], list) => clock >= r.ring + after && g.notes[`${i}/${list}`] == null && due.push({ i, list, point, after }));
    if (!due.length) return;
    const last = clock >= r.until - net.noted / 16;
    due.sort((a, b) => a.after - b.after);
    const first = Math.floor(g.at / DAY);
    const days = Math.max(1, Math.min(DAYS, Math.floor(Date.now() / DAY) - first + 1));
    const lines = JSON.stringify((await usage.lines({ amount: WHOLE, days, first: dayOf(first * DAY) }, days)).map(([d, n]) => [d, String(n)]));
    for (const { i, list, point } of last ? due : due.slice(0, 1)) {
      const to = Core.round_pick(point, String((WHOLE * 9n) / 10n), lines);
      if (to) {
        const { put } = await run(() => core.round_note(contribution.notes, bytes(g.params), bytes(g.secret), i, list, to, random()));
        if (put) await putAll([put]);
      }
      g.notes[`${i}/${list}`] = to ? 1 : 0;
      await keep(g);
    }
  }
  const goOn = async (key, yes) => {
    const g = rows("r/").find(g => g.key === key);
    if (g) await keep({ ...g, go: !!yes });
  };

  // SETTLED by whoever is here: `who` paid now. True once nothing is left.
  async function settle(params, who) {
    const r = await run(() => core.round_settle(code, beacon, idlogCode, bytes(params), who, bytes(craft), clock));
    await putAll(r.puts);
    return !r.left.length;
  }
  // THE ROUNDS that may still pay: this period's and those before it whose notes and count are not long over.
  const PERIODS = on ? Math.ceil((net.len + net.noted) / net.len) + 1 : 0;
  async function rounds() {
    const all = await Promise.all(Array.from({ length: PERIODS + 1 }, (_, back) => run(() => core.round_list(code, beacon, idlogCode, contribution.net, clock, back))));
    return all.flat();
  }
  // WHAT PAYS THIS PERSON (and Craftworks): read from the rounds themselves, so nobody has to say so.
  const idOf = params => Core.beacon_id(contribution.code, bytes(params));
  const over = new Set(); // rounds counted that pay nobody here, or settled
  async function look() {
    const me = await myDid();
    const share = glue.did_text(contribution.share);
    for (const params of await rounds()) {
      const id = idOf(params);
      const was = rows("p/").find(p => p.key === `p/${id}`);
      if (over.has(id) || was?.settled) continue;
      const r = await read(params);
      if (!r?.paid) continue;
      const mine = r.paid.find(x => x[0] === me);
      if (!mine) {
        over.add(id);
        continue;
      }
      const row = { key: `p/${id}`, params, amount: mine[1], at: timeOf(r.until, clock) };
      if (!was) await keep({ ...row, settled: false });
      if (await settle(params, [share, me])) await keep({ ...row, settled: true });
    }
  }
  async function paid() {
    await table.settled;
    return rows("p/").map(p => ({ id: p.key.slice(2), amount: p.amount, at: p.at, settled: p.settled })).sort((a, b) => b.at - a.at);
  }

  // A payment's STATE, from its row and its round as read.
  function stateOf(g, r) {
    if (!g.params) return g.gathering ? "gathering" : "sending";
    if (g.back) return "back";
    if (r?.ring && g.in < g.units) return "late";
    if (g.in < g.units) return "waiting";
    if (!r?.ring) return "open";
    if (r.paid) return g.settled ? "paid" : "paying";
    return clock < r.until ? "sharing" : "counting";
  }
  async function list() {
    if (!on) return (await previews()).map(c => ({ ...c, state: "paid" }));
    await table.settled;
    clock ||= await now();
    const out = await Promise.all(rows("r/").map(async g => {
      const r = g.params ? await ctx.optional("contributions: read", read(g.params), () => null) : null;
      const state = stateOf(g, r);
      const said = Object.values(g.notes);
      return { key: g.key, at: g.at, units: g.units, amount: await whole(BigInt(g.units) * unit), days: DAYS, state, people: r?.people ?? null, few: state === "sharing" && r.people < FEW && g.go == null, until: r?.until ? timeOf(r.until, clock) : null, written: said.filter(Boolean).length, none: said.filter(x => !x).length, notes: g.units * 9 };
    }));
    return out.sort((a, b) => a.at - b.at);
  }
  // MADE before contributions were payments (`contrib`: previews, nothing given): a level only where there is no token.
  async function previews() {
    const t = await storage.table("contrib");
    await t.settled;
    return t.rows().filter(r => r.key.startsWith("c:")).map(r => parse(r.value)).filter(c => c?.amount > 0);
  }

  // What the account `did` GAVE to a round, as its contract holds it (accepted money only): a level's words, one a deposit.
  async function given(params, did) {
    const r = await read(params);
    // (A round of this network's: its params as this page makes them, or it could name another clock and so its own votes.)
    const back = r && Math.floor(clock / net.len) - r.period;
    if (!r || back < 0 || !(await run(() => core.round_list(code, beacon, idlogCode, contribution.net, clock, back))).includes(params)) return [];
    const amount = await whole(r.unit);
    return r.deposits.filter(d => d[0] === did).map(d => ({ at: timeOf(d[1], clock), amount, days: DAYS, p: params }));
  }
  const running = async (did, list) => {
    clock ||= await now();
    return (await Promise.all([...new Set(list)].map(p => ctx.optional("contributions: given", given(p, did), () => [])))).flat();
  };
  const mineNow = async () => {
    if (!on) return previews();
    await table.settled;
    return running(await myDid(), rows("r/").filter(g => g.params && g.in && dayOf(g.at + (DAYS + 1) * DAY) > dayOf()).map(g => g.params));
  };
  // ON THE CARD (public, owner 10-07): those running, so anyone reads this person's level.
  async function onCard() {
    const [me, directory] = [await myDid(), await ctx.require("directory")];
    const list = (await mineNow()).map(c => ({ ...c, at: Math.floor(c.at / DAY) * DAY }));
    const key = l => JSON.stringify(l.map(c => [c.amount, c.days, c.p]).sort());
    if (key(list) !== key((await directory.card.strict(me))?.contrib ?? [])) await directory.setContributions(list);
  }

  // THE WORK, each on its own: one that fails stops no other, and is done on the next pass.
  let clock = 0;
  let working = null;
  const work = () => (working ??= pass().finally(() => (working = null)));
  async function pass() {
    if (!on || !(await myDid())) return;
    await table.settled;
    clock = await now();
    const each = async (what, list, f) => {
      for (const x of list) await f(x).catch(e => ctx.log("contributions", { what: `${what}: ${e.message ?? e}` }));
    };
    await each("a payment", rows("r/").filter(g => !g.settled), async g => {
      if (!g.params) return send(g);
      if (g.in < g.units && !g.back) await show(g);
      const r = await read(g.params);
      if (r?.ring && g.in < g.units && !g.back) await takeBack(g);
      if (!g.in) return;
      if (r?.ring && !r.paid) await write(g, r);
      // (Who gave settles for everyone.)
      if (r?.paid && (await settle(g.params, r.paid.map(x => x[0])))) await keep(Object.assign(g, { settled: g.in === g.units || !!g.back }));
      // What the votes signed, put into the round by whoever has money in it.
      const { put } = r?.paid ? {} : await run(() => core.round_seal(code, beacon, idlogCode, contribution.code, bytes(g.params), clock));
      if (put) await putAll([put]);
    });
    await each("looking for what pays this account", [{}], look);
    await each("the card", [{}], onCard);
  }
  if (on && LEVELS_OPEN) (await ctx.require("lifecycle")).job("contributions", { every: 10 * 60 * 1000, delay: 60 * 1000, needs: async () => !!(await myDid()) || "nobody is logged in", run: work });

  // THE LEVEL (rewards §5a): FREE, PRO or VIP by what this person gives NOW — today's share of what they give, as a month.
  // ONE RULE (`craftworks_gov::level_from`, through the core): the identity delegate admits into a level group by the
  // same. Its thresholds too; only the names shown are here.
  const NAMES = { vip: "VIP", pro: "PRO", free: "Free" };
  const LEVELS = JSON.parse(glue.levels()).map(([id, min]) => [id, NAMES[id] ?? id, min]);
  function levelFrom(cs, day = dayOf()) {
    const { id, perMonth } = JSON.parse(glue.level_from(JSON.stringify(cs ?? []), Date.parse(`${day}T12:00:00Z`)));
    return { id, name: NAMES[id] ?? id, perMonth, next: LEVELS.slice().reverse().find(([, , min]) => perMonth < min) ?? null };
  }
  // Those of a card's list that ARE real: what that account has in each round it names — never the card's own amounts.
  const real = async (did, contrib) => (on ? running(did, contrib.map(c => c.p).filter(p => typeof p === "string" && /^([0-9a-f]{2}){1,512}$/.test(p))) : contrib);
  const levelOf = async (did, contrib) => levelFrom(await real(did, contrib));
  const level = async () => levelFrom(await mineNow());
  async function levelPlan() {
    const cs = await mineNow();
    const out = [];
    for (let i = 0; i < 400; i++) {
      const day = dayOf(Date.now() + i * DAY);
      const { id, name } = levelFrom(cs, day);
      if (out.length && out.at(-1).id === id) out.at(-1).until = day;
      else if (id === "free") break;
      else out.push({ id, name, until: day });
    }
    return out;
  }
  // May this person open an item of LEVEL `lv` ("" / "pro" / "vip")? Its author always may.
  const reaches = (have, need) => glue.level_reaches(have, need);
  async function mayOpen(lv, by = null) {
    if (!lv || !LEVELS.some(([id]) => id === lv)) return true;
    if (by && by === (await myDid())) return true;
    return reaches((await level()).id, lv);
  }
  return { on, unit, give, list: ctx.total("contributions.list", () => [], list), goOn, paid: ctx.total("contributions.paid", () => [], paid), work, level, levelOf, levelPlan: ctx.total("contributions.levelPlan", () => [], levelPlan), mayOpen, reaches, levelFrom, LEVELS, decimals, whole };
}
