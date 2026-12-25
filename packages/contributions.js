// CONTRIBUTIONS, a capability (TOKEN §7g, REWARDS §5a): what this person GIVES, who it went to, what they are PAID, and the
// LEVEL giving makes. A contribution is a real payment (`tokens.purse.give`): escrowed to a contract of its own, whose
// split this page signs again as things are used (`usage.lines`) until it closes, a day after its last; then anyone
// settles it: each receiver paid, Craftworks the rest, everyone matched in $CRAFT. 60, 30 and 10 of 100 (`usage`).
//
//   const contributions = await ctx.require("contributions");
//   contributions.on                      // the site has a token contributions are paid in, and Craftworks' account
//   await contributions.give(amount, days = 30, { close })   // amount: smallest unit, a BigInt (refused while
//                                         // `kinds.LEVELS_OPEN` is off; `close`: the clock's height, a test's)
//   await contributions.list()            // [{ at, amount, days, p?, id? }] — amount: whole tokens
//   await contributions.given(params)     // one as anyone reads it: { by, amount, first, days, close, day, lines, share } or { why }
//   await contributions.paid()            // what pays this person: [{ id, by, amount, first, days, close, settled }]
//   await contributions.work()            // its splits signed, those closed settled (a job runs it)
//   await contributions.level()           // { id: "free"|"pro"|"vip", name, perMonth, next }
//   await contributions.levelOf(did, contrib)   // anyone's, from their card's list
//   await contributions.levelPlan()       // [{ id, name, until: "YYYY-MM-DD" }] — the level ahead
//   await contributions.mayOpen(level, by)      // this person may open an item of that level
//
// Its table `gave` (the account's, sealed): `g/<contract id>` → { params, id, amount, secret, at, first, days, close,
// told, settled } (`secret`: what signs its splits, so any of the account's devices does), and `p/<contract id>` →
// { params, settled } what pays this person, found in their public bag (`index.paidTo`); `paid-from` the month to look from.
const DAY = 86400000;
export async function start(ctx) {
  const [node, storage, tokens, usage, index] = await Promise.all(["node", "storage", "tokens", "usage", "index"].map(n => ctx.require(n)));
  const { glue, core } = node;
  const { LEVELS_OPEN } = await ctx.require("kinds");
  const { dayOf } = usage;
  const on = !!(tokens.on && tokens.contribution);
  const { code, idlogCode, beacon, pay, craft, contribution, bytes, run, now, putAll } = tokens;
  const table = await storage.table("gave");
  const parse = v => {
    try {
      return JSON.parse(v ?? "null");
    } catch {
      return null;
    }
  };
  const rows = prefix => table.rows().filter(r => r.key.startsWith(prefix) && r.value).map(r => parse(r.value)).filter(Boolean);
  const myDid = async () => (await (await ctx.require("space")).account())?.id ?? null;

  // THE TOKEN's decimals (its definition's), and an amount in whole tokens, for showing and for a level.
  // (Anyone's view of it says them: the token's own id stands for "anyone".)
  const about = new Map();
  const decimals = () => ctx.cache(about, "decimals", async () => (await run(() => core.wallet_view(code, beacon, idlogCode, pay, pay))).decimals);
  const whole = async units => Number(units) / 10 ** (await decimals());

  // GIVE: from today, for `days`, closing a day after the last (what another device used on it may still arrive).
  async function give(amount, days = 30, { close = null } = {}) {
    if (!LEVELS_OPEN || !on) throw Object.assign(new Error("Contributing is not available yet"), { kind: "refused" });
    const at = Date.now();
    const first = Math.floor(at / DAY);
    const left = (first + days + 1) * DAY - at;
    close ??= (await now()) + Math.ceil(left / (await ctx.require("beacon")).status().slot);
    await table.settled;
    await tokens.purse.give(amount, { first, days, close, keep: m => table.put(`g/${m.id}`, JSON.stringify({ ...m, at, first, days, close, told: [], settled: false })) });
    await work();
  }
  // MADE before contributions were payments (`contrib`: previews, nothing given): a level only where there is no token.
  async function previews() {
    if (on) return [];
    const t = await storage.table("contrib");
    await t.settled;
    return t.rows().filter(r => r.key.startsWith("c:")).map(r => parse(r.value)).filter(c => c?.amount > 0);
  }
  async function list() {
    await table.settled;
    const mine = on ? await Promise.all(rows("g/").map(async g => ({ at: g.at, amount: await whole(g.amount), days: g.days, p: g.params, id: g.id, settled: g.settled }))) : await previews();
    return mine.sort((a, b) => a.at - b.at);
  }
  // ON THE CARD (public, owner 10-07): those running, so anyone reads this person's level.
  async function onCard() {
    const running = (await list()).filter(c => dayOf(c.at + (c.days - 1) * DAY) >= dayOf());
    const [me, directory] = [await myDid(), await ctx.require("directory")];
    if (!me) return;
    const key = l => JSON.stringify(l.map(c => [c.at, c.amount, c.days, c.p]).sort());
    if (key(running) !== key((await directory.card.strict(me))?.contrib ?? [])) await directory.setContributions(running);
  }

  const given = params => run(() => core.contribution_given(code, beacon, idlogCode, contribution.code, pay, contribution.share, bytes(params)));

  // ONE's SPLIT signed again when who it went to changed, and those newly named told.
  async function sign(g) {
    const st = await (await storage.table("usage")).decided();
    if (st.s !== "present" && st.s !== "absent") return; // (the whole record first: a part of it is another split)
    const through = Math.min(g.days, Math.floor(Date.now() / DAY) - g.first + 1);
    const lines = await usage.lines({ amount: BigInt(g.amount), days: g.days, first: dayOf(g.first * DAY) }, through);
    const { put } = await run(() => core.contribution_split(contribution.code, bytes(g.params), through, JSON.stringify(lines.map(([d, n]) => [d, String(n)])), bytes(g.secret), clock));
    if (put) await putAll([put]);
    const share = glue.did_text(contribution.share);
    const news = [share, ...lines.map(l => l[0])].filter(d => !g.told.includes(d));
    for (const d of news) {
      await index.tellPaid(d, g.params);
      g.told.push(d);
    }
    if (news.length) await table.put(`g/${g.id}`, JSON.stringify(g));
  }
  // SETTLED by whoever is here: `who` paid now. True once nothing is left.
  async function settle(params, who) {
    const r = await run(() => core.contribution_settle(code, beacon, idlogCode, contribution.code, bytes(params), who, bytes(craft), clock));
    await putAll(r.puts);
    return !r.left.length;
  }
  // WHAT PAYS THIS PERSON: the claims in their bag, each kept once its contract says so.
  async function look() {
    const me = await myDid();
    const month = index.monthOf();
    const from = parse(table.rows().find(r => r.key === "paid-from")?.value) ?? index.monthBefore(month, 1);
    const seen = new Set(rows("p/").map(p => p.params));
    for (let m = month, n = 0; m >= from && n < 24; m = index.monthBefore(m), n++) {
      for (const params of new Set(await index.paidTo(me, m))) {
        if (seen.has(params)) continue;
        const c = await given(params);
        if (c.why || !shareOf(c, me)) continue; // (not yet, or not so: looked at again next time)
        await table.put(`p/${glue.CraftworksCore.beacon_id(contribution.code, bytes(params))}`, JSON.stringify({ params, settled: false }));
        seen.add(params);
      }
    }
    // (Last month stays looked at: a claim made at its end may be seen late.)
    if (from < index.monthBefore(month, 1)) await table.put("paid-from", JSON.stringify(index.monthBefore(month, 1)));
  }
  const shareOf = (c, did) => (did === glue.did_text(contribution.share) ? BigInt(c.share) : 0n) + c.lines.filter(l => l[0] === did).reduce((n, l) => n + BigInt(l[1]), 0n);
  async function paid() {
    await table.settled;
    const me = await myDid();
    const out = await Promise.all(rows("p/").map(async p => {
      const c = await given(p.params);
      return c.why ? null : { id: glue.CraftworksCore.beacon_id(contribution.code, bytes(p.params)), by: c.by, amount: String(shareOf(c, me)), first: c.first, days: c.days, close: c.close, settled: p.settled };
    }));
    return out.filter(Boolean).sort((a, b) => b.first - a.first);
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
      for (const x of list) await f(x).catch(e => ctx.log("contributions", { what: `${what} ${x.params?.slice(0, 12) ?? ""}: ${e.message ?? e}` }));
    };
    await each("signing", rows("g/").filter(g => clock < g.close), sign);
    await each("looking for what pays this account", [{}], look);
    const share = glue.did_text(contribution.share);
    // (Who gave settles for everyone it went to; a receiver for itself and Craftworks.)
    await each("settling", rows("g/").filter(g => !g.settled && clock >= g.close), async g => {
      const c = await given(g.params);
      if (c.why) throw new Error(c.why);
      if (await settle(g.params, [share, ...c.lines.map(l => l[0])])) await table.put(`g/${g.id}`, JSON.stringify({ ...g, settled: true }));
    });
    const me = await myDid();
    await each("settling", rows("p/").filter(p => !p.settled), async p => {
      const c = await given(p.params);
      if (c.why || clock < c.close) return;
      if (await settle(p.params, [share, me])) await table.put(`p/${glue.CraftworksCore.beacon_id(contribution.code, bytes(p.params))}`, JSON.stringify({ ...p, settled: true }));
    });
    await onCard();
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
  // Those of a card's list that ARE real: each one's contract, its escrow accepted, given by that account — and its own
  // amount and days, not the card's.
  async function real(did, contrib) {
    if (!on) return contrib;
    const all = await Promise.all([...new Set(contrib.map(c => c.p).filter(Boolean))].map(p => ctx.optional("contributions: given", given(p), () => null)));
    return Promise.all(all.filter(c => c && !c.why && c.by === did).map(async c => ({ at: c.first * DAY, amount: await whole(c.amount), days: c.days })));
  }
  const levelOf = async (did, contrib) => levelFrom(await real(did, contrib));
  const level = async () => levelOf(await myDid(), await list());
  async function levelPlan() {
    const cs = await real(await myDid(), await list());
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
  return { on, give, list: ctx.total("contributions.list", () => [], list), given, paid: ctx.total("contributions.paid", () => [], paid), work, level, levelOf, levelPlan: ctx.total("contributions.levelPlan", () => [], levelPlan), mayOpen, reaches, LEVELS, decimals };
}
