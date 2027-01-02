// MODERATION DESK, a capability: what came of the content people reported (`report-item` sends it, `moderators` says who
// decides and what stands). For a REPORTER, theirs; for an UPLOADER, that something of theirs was removed; for a MODERATOR,
// everything reported, the same item together. No UI (`reports`, `moderation-page`).
//
//   const desk = await ctx.require("moderation-desk");
//   await desk.mine()            // this person's, newest first: [{ id, at, ref, title, why, text, look, s, saidAt, unread }]
//   await desk.seen(id)          // what came of it read       await desk.waiting(ref, look)   // theirs about it, undecided
//   await desk.all()             // a moderator's: [{ ref, title, kind, by, reports, looks, n, first, at, open, decision }]
//   await desk.looked(list)      // on screen: the bell lets them go
//   desk.onChange(fn)
export const STATES = { waiting: "Waiting for a moderator", hidden: "Hidden for everyone", left: "Not confirmed", back: "Shown again" };
const MONTHS = 3; // (this one and the two before)
const REF = /^(did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64}|space:[0-9a-f]{64})\/[0-9a-z]{6,40}$/i;
export const isContent = r => r?.k === "content" && /^[0-9a-f]{16}$/.test(r.id ?? "") && REF.test(r.ref ?? "") && Number.isFinite(r.at);

// REPORTS → ITEMS: what needs deciding first, then the newest. OPEN: nobody decided it, or it came up again since — reported
// after it was left as it is, or another look asked for after it was removed.
export function folded(reports, decision) {
  const by = new Map();
  for (const r of [...new Map(reports.map(r => [r.id, r])).values()].sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1))) {
    if (!by.has(r.ref)) by.set(r.ref, { ref: r.ref, title: r.title, kind: r.kind, by: r.by, reports: [], looks: [] });
    by.get(r.ref)[r.look ? "looks" : "reports"].push(r);
  }
  return [...by.values()].map(x => {
    const d = decision(x.ref);
    const since = l => l.some(r => r.at > d.at);
    const all = [...x.reports, ...x.looks];
    return { ...x, n: new Set(x.reports.map(r => r.r ?? r.id)).size, first: Math.min(...all.map(r => r.at)), at: Math.max(...all.map(r => r.at)), decision: d, open: !d || (d.act === "hide" ? since(x.looks) : since(x.reports)) };
  }).sort((a, b) => b.open - a.open || b.at - a.at || (a.ref < b.ref ? -1 : 1));
}
// WHERE ONE REPORT STANDS, by what stands about its item.
export const stateOf = (r, d) => (!d || (d.at < r.at && (d.act !== "hide" || r.look)) ? "waiting" : d.act === "hide" ? "hidden" : r.look ? "back" : "left");

export async function start(ctx) {
  const [{ hex, bytes, idle, WAIT }, bags, storage, space, report, access, mods, auth, { bagOf }] = await Promise.all(["node", "bags", "storage", "space", "report", "access", "moderators", "auth", "report-item"].map(n => ctx.require(n)));
  const changed = [];
  const fire = () => changed.forEach(f => f());
  mods.onChange(fire);
  const json = t => {
    try {
      return JSON.parse(t);
    } catch {
      return null;
    }
  };
  const address = (m, k) => bags.refAddress(bagOf(m, k));
  const months = () => {
    const d = new Date();
    return Array.from({ length: MONTHS }, (_, i) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  };
  const held = new Set(); // the tables opened here
  const tableOf = async name => {
    if (!(await space.account.strict())) return null;
    const t = await storage.table(name);
    await t.settled;
    if (!held.has(name)) (held.add(name), t.onChange(fire));
    return t;
  };
  // (In the background, only one the account has, once the node is idle: as `report-desk`.)
  const opens = async name => {
    if (held.has(name)) return tableOf(name);
    if (!(await storage.has(name))) return null;
    await idle(WAIT.hint, 300000);
    return tableOf(name);
  };
  const rowsOf = (t, of) => (t?.rows() ?? []).filter(r => r.value && r.key.startsWith(of)).map(r => json(r.value)).filter(Boolean);

  // A REPORTER's (table `reported`): a REFERENCE to each, `r/<id>` → { id, at, ref, x, seenAt }, `x` what opens the one item the
  // moderators read too; its words are read from there. And an uploader's `h/<ref>` → { seenAt }: told of its removal.
  const MINE = "reported";
  const words = new Map(); // report → what it says, read or sent here
  const here = new Map(); // sent from this page
  async function keep(row, r) {
    words.set(row.id, r);
    here.set(row.id, row);
    fire();
    const t = await tableOf(MINE);
    if (!t) return false;
    if (!t.rows().some(x => x.key === `r/${row.id}` && x.value)) await t.put(`r/${row.id}`, JSON.stringify(row));
    fire();
    return true;
  }
  // (Those whose row was never saved are found by the account's own slots, as `report-desk` finds its.)
  async function gather(t) {
    const { key } = await access.key("reads");
    const rows = rowsOf(t, "r/");
    for (const m of new Set([...(key ? months() : []), ...rows.map(r => report.monthOf(r.at))])) {
      const xs = [...rows.filter(r => report.monthOf(r.at) === m).map(r => r.x), ...(key ? await Promise.all(Array.from({ length: report.SLOTS }, (_, n) => report.secretIn(key, `content ${m}`, n))) : [])];
      const by = new Map((await Promise.all(xs.map(report.letterOf))).map(l => [l.head, l]));
      for (const p of await bags.chain(address, m, "what you reported", { list: bagOf(m) })) {
        const l = by.get(report.headOf(p));
        const r = l && report.readOwn(l, p);
        if (isContent(r) && !words.has(r.id)) await ctx.optional("moderation desk: a report found", keep({ id: r.id, at: r.at, ref: r.ref, x: l.x }, r), () => false);
      }
    }
  }
  let gathering = null;
  const listOf = t => {
    const rows = new Map([...here, ...rowsOf(t, "r/").map(r => [r.id, r])]);
    return [...rows.values()].map(({ x, ...r }) => {
      const w = words.get(r.id);
      const d = mods.decision(r.ref);
      const s = stateOf({ ...r, look: !!w?.look }, d);
      return { ...r, title: w?.title ?? null, why: w?.why ?? null, text: w?.text ?? null, look: !!w?.look, s, saidAt: s === "waiting" ? 0 : d.at, unread: s !== "waiting" && d.at > (r.seenAt ?? 0) };
    }).sort((a, b) => b.at - a.at);
  };
  async function mine() {
    const t = await tableOf(MINE);
    if (t) gathering ??= ctx.background("moderation desk: gathered", gather(t).then(fire));
    return listOf(t);
  }
  const waiting = async (ref, look) => (await mine()).find(r => r.ref === ref && r.look === look && r.s === "waiting") ?? null;
  const mark = async (key, row) => {
    const t = await tableOf(MINE);
    const was = json(t?.rows().find(r => r.key === key)?.value ?? "null") ?? row;
    if (t && was) await t.put(key, JSON.stringify({ ...was, seenAt: Date.now() }));
  };
  const seen = id => mark(`r/${id}`, here.get(id) ?? null);

  // A MODERATOR's (table `modreports`): each report kept there once read — a bag nobody asks for is one a node may drop — and
  // what was on screen (`looked`: item → how many of its reports). Read once, then again when the bag changed.
  const DESK = "modreports";
  let known = null;
  let watching = false;
  function load() {
    return (known ??= (async () => {
      if (!(await mods.am())) return [];
      const t = await tableOf(DESK);
      const got = new Map(rowsOf(t, "r/").map(r => [r.h, r]));
      const fresh = [];
      for (const items of await Promise.all(months().map(m => bags.chain(address, m, "what people reported", { strict: true, list: bagOf(m) }))))
        for (const p of items) if (p.length && !got.has(report.headOf(p))) fresh.push(p);
      // OPENED with this account's own inbox key, by its login program: the locks given, those that are its come back.
      const locks = fresh.flatMap(p => report.locksOf(p).map(lock => ({ p, lock })));
      for (let i = 0; i < locks.length; i += 100) {
        const some = locks.slice(i, i + 100);
        const { opened = [] } = await auth.identity.inboxOpen(some.map(x => x.lock), { later: true });
        for (const [j, seed] of opened.entries()) {
          const r = seed && report.open1(bytes(seed), some[j].p.subarray(report.LOCK * report.locksOf(some[j].p).length));
          if (!isContent(r)) continue;
          // (A time still to come would bring it back after every decision.)
          const row = { id: r.id, h: report.headOf(some[j].p), ref: r.ref, kind: String(r.kind ?? ""), title: String(r.title ?? "").slice(0, 120), by: String(r.by ?? ""), why: mods.WHY[r.why] ? r.why : null, text: String(r.text ?? "").slice(0, 1000), look: !!r.look, at: Math.min(r.at, Date.now()), r: r.r ? String(r.r).slice(0, 8) : null };
          got.set(row.h, row);
          await t.put(`r/${r.id}`, JSON.stringify(row));
        }
      }
      if (!watching) (watching = true), ctx.background("moderation desk: watch", (await ctx.require("index")).watch(bagOf(months()[0]), () => ((known = null), fire()), { list: true }));
      return [...got.values()];
    })().catch(e => ((known = null), Promise.reject(e))));
  }
  const all = async () => folded(await load(), mods.decision);
  const lookedIn = t => json(t?.rows().find(r => r.key === "looked")?.value ?? "null") ?? {};
  const count = x => x.reports.length + x.looks.length;
  async function looked(list) {
    const t = await tableOf(DESK);
    const was = lookedIn(t);
    const more = list.filter(x => count(x) > (was[x.ref] ?? 0));
    if (t && more.length) await t.put("looked", JSON.stringify({ ...was, ...Object.fromEntries(more.map(x => [x.ref, count(x)])) }));
  }

  // TOLD IN THE BELL (`activity`).
  let bell = [];
  const ring = async tell => {
    const me = (await space.account.strict())?.id ?? null;
    const out = [];
    if (me) {
      const gone = mods.all().filter(d => d.act === "hide" && d.author === me);
      const t = (await opens(MINE)) ?? null;
      for (const r of listOf(t).filter(r => r.unread)) out.push({ id: `reported/${r.id}`, where: "Your report", count: 1, at: r.saidAt, by: null, text: `${STATES[r.s]}: ${r.title || "what you reported"}`, route: "#/reports" });
      if (gone.length) {
        const items = await ctx.require("items");
        const told = new Map((t?.rows() ?? []).filter(r => r.key.startsWith("h/")).map(r => [r.key.slice(2), json(r.value)?.seenAt ?? 0]));
        for (const d of gone.filter(d => d.at > (told.get(d.ref) ?? 0))) out.push({ id: `removed/${d.ref}`, where: "Moderation", count: 1, at: d.at, by: null, text: `Something you shared is hidden from everyone: ${mods.WHY[d.why]?.name ?? "it was reported"}`, route: items.pageOf(d.ref, d.kind ?? "post") });
      }
      if (await mods.am()) {
        const seenHere = lookedIn(await tableOf(DESK));
        const fresh = (await all()).filter(x => x.open && count(x) > (seenHere[x.ref] ?? 0));
        if (fresh.length) out.push({ id: "moderation", where: "Moderation", count: fresh.length, at: fresh[0].at, by: null, text: `${fresh[0].title || "An item"}: ${fresh[0].looks.length ? "another look asked for" : (mods.WHY[fresh[0].reports[0]?.why]?.name ?? "reported")}`, route: "#/moderation" });
      }
    }
    bell = out;
    tell();
  };
  // (An uploader on the page of one removed has been told.)
  const onPage = () => {
    const d = mods.all().find(d => d.act === "hide" && bell.some(b => b.id === `removed/${d.ref}`) && decodeURIComponent(location.hash).includes(d.ref));
    if (d) ctx.background("moderation desk: told", mark(`h/${d.ref}`, {}));
  };
  addEventListener("craftworks:route", onPage);
  ctx.background("moderation desk: the bell", ctx.require("activity").then(a => {
    const tell = a.also(() => bell);
    const again = () => ctx.background("moderation desk: the bell", ring(tell).then(onPage));
    changed.push(again);
    again();
  }));
  addEventListener("craftworks:auth", () => ((known = null), (gathering = null), here.clear(), (bell = []), fire()));
  return { keep, mine, seen, waiting, all, looked, onChange: f => changed.push(f), STATES, WHY: mods.WHY };
}
