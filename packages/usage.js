// USAGE, a capability: what this person used, per MONTH and per ITEM — the WATCH TIME of what played (a video, an
// audio), the DATA fetched over the network for it (its files' pieces, as the node delivered them), and how often it
// was OPENED. Kept in the account's own table `usage` (sealed like every table: theirs alone), the first step of the
// rewards (docs/REWARDS.md §3: a subscriber's month splits their fee by it). No money here: "your month", shown in
// Settings → Usage.
//
//   const usage = await ctx.require("usage");
//   usage.track(itemRef, { kind, title }, [fileRef | fileRoot, …])   // whose files are these (their bytes count for the
//                                                         // item); a file ref that brings bytes is also KEPT (`keep.watched`)
//   usage.watch(mediaElement, itemRef, { kind, title })      // its playing time counted
//   usage.opened(itemRef, { kind, title })                   // an item's page opened
//   usage.reading(pageElement, itemRef, { kind, title })     // its time on the page counted (an item that does not play)
//   await usage.month("2026-10")                             // [{ ref, kind, title, s, b, n }], most used first
//   await usage.flush()
//   await usage.contribute(amount, days = 30)                // a contribution (SHADOW: a preview, nothing given;
//                                                          // refused while `kinds.LEVELS_OPEN` is off)
//   await usage.lines({ amount, days, first }, n)            // one contribution's receivers through its day n: [[account,
//                                                            // units]] (amount: whole units, a BigInt; first: its day)
//   await usage.contributions()                              // [{ at, amount, days }]
//   await usage.level()                                      // { id: "free"|"pro"|"vip", name, perMonth, next }
//   await usage.levelPlan()                                  // [{ id, name, until: "YYYY-MM-DD" }] — the level ahead
//   await usage.mayOpen(level, by)                           // this person may open an item of that level
//   await usage.publishStatements()  /  usage.ledger("2026-10")  /  usage.earnings()   // statements (public), anyone's
//                                                            // sum of them, this person's line (rewards §5; shadow)
//   await usage.statement("2026-10")                         // the month so far, each day's share of the
//                                                            // contributions split by that day's use: { month, amount,
//                                                            // days, creators, carriers, unclaimed, network } ({did: n})
// WATCH TIME: while it plays, the time it moved (a seek or a stall is not watching: at most 2 s a tick, at its speed)
// — told to `count(ref, info, seconds)`. ONE watcher: the page's (`watch`), and an app frame's (`frame`), where the player
// is.
function watcher(count) {
  const watched = new WeakSet();
  return function watch(media, ref, info) {
    if (!media || watched.has(media)) return;
    watched.add(media);
    let last = null;
    media.addEventListener("timeupdate", () => {
      const t = media.currentTime;
      if (last != null && !media.paused && !media.seeking) {
        const d = t - last;
        if (d > 0 && d < 2 * Math.max(1, media.playbackRate)) count(ref, info, d / Math.max(1, media.playbackRate));
      }
      last = t;
    });
    media.addEventListener("seeking", () => (last = null));
  };
}
// IN AN APP's FRAME: the watcher there, its seconds told to the host (`played`).
export function frame(cap, ctx) {
  return { watch: watcher((ref, info, s) => void ctx.background("usage: played", cap.played(ref, { kind: info?.kind ?? null, title: info?.title ?? null }, s))) };
}

// HOW A DAY'S MONEY IS SPLIT BY THAT DAY'S USE (rewards §2) — the one rule, in exact fractions of the day: `give(to, who,
// num, den)`. `use`: { owned: [{ by, s }] — others' items and their seconds —, files: [{ b, by, keepers }] — the data
// each file brought, its item's maker, who keeps it }. `me` is given nothing. What is given to nobody is the network's.
const SPLIT = { creators: 60, carriers: 30 }; // of 100 (placeholders until the token's published rules)
function splitDay({ owned, files }, me, give) {
  const time = owned.reduce((n, r) => n + tenths(r.s), 0n);
  const data = files.reduce((n, f) => n + BigInt(Math.round(f.b)), 0n);
  const byTime = (to, num, den) => time && owned.forEach(r => give(to, r.by, num * tenths(r.s), den * time));
  if (!time && !data) return;
  byTime("creators", BigInt(SPLIT.creators), 100n);
  if (!data) return byTime("unclaimed", BigInt(SPLIT.carriers), 100n);
  for (const f of files) {
    const [num, den] = [BigInt(SPLIT.carriers) * BigInt(Math.round(f.b)), 100n * data];
    const ks = f.keepers.filter(x => x !== me);
    if (ks.length) ks.forEach(x => give("carriers", x, num, den * BigInt(ks.length)));
    else if (f.by && f.by !== me) give("unclaimed", f.by, num, den);
    else byTime("unclaimed", num, den);
  }
}
const tenths = s => BigInt(Math.round(s * 10));

// ONE CONTRIBUTION SO FAR: who `amount` (whole units, a BigInt) over `days` days went to, given each day's use from its
// first day on (`uses`, as `splitDay` takes it): [[account, units]], a running total each — added up over the days and
// rounded DOWN once, so together never more than those days' 90%. The largest `most` stand (a tie: by account); what is
// cut or rounded off is nobody's here, so Craftworks'.
export function contributionLines({ amount, days }, uses, { me = null, most = 4095 } = {}) {
  if (uses.length > days) throw new Error("more days of use than the contribution covers");
  const FINE = 10n ** 24n; // (each day's part kept to 10^-24 of a unit, always down)
  const to = new Map();
  for (const use of uses) splitDay(use, me, (_, who, num, den) => to.set(who, (to.get(who) ?? 0n) + (amount * FINE * num) / (den * BigInt(days))));
  return [...to]
    .map(([who, n]) => [who, n / FINE])
    .filter(x => x[1] > 0n)
    .sort((a, b) => (a[1] === b[1] ? (a[0] < b[0] ? -1 : 1) : a[1] > b[1] ? -1 : 1))
    .slice(0, most);
}

export async function start(ctx) {
  const storage = await ctx.require("storage");
  // A month's key: the one (`index.monthOf`).
  const { monthOf, monthBefore } = await ctx.require("index");
  // WHAT THIS PAGE COUNTED, a row per DAY and item (`d:<day>:<ref>#<page>`) and per day and file (`r:<day>:<root>#<page>`):
  // each its running total, written whole again as it grows (every 30 s, and when the page goes away). EACH PAGE WRITES
  // ITS OWN ROWS (`#<page>`, named as it opens) and a reader adds them up: two devices, or two tabs, counting the same
  // item never replace each other's count, and a write that failed is only written again. (12-25, private nodes: one row
  // for all of them, read, added to and written back — 40 s and 30 s on two devices at once kept 30; a refused write
  // kept nothing.) A MONTH is the sum of its days; before 12-25 it had rows of its own (`m:<month>:<ref>`), still added in.
  const PAGE = `#${Array.from(crypto.getRandomValues(new Uint8Array(4)), x => x.toString(16).padStart(2, "0")).join("")}`;
  const PAGED = /#[0-9a-f]{8}$/;
  const mine = new Map(); // key → this page's running total
  const dirty = new Set(); // …the ones grown since they were written
  const owners = new Map(); // a file's root → { ref, kind, title, file }
  const dayOf = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
  const count = (key, first, d) => {
    const a = mine.get(key) ?? { ...first, s: 0, b: 0, n: 0 };
    for (const k of ["s", "b", "n"]) a[k] += d[k] ?? 0;
    for (const k of Object.keys(first)) a[k] ??= first[k];
    mine.set(key, a);
    dirty.add(key);
  };
  const add = (ref, info, d) => count(`d:${dayOf()}:${ref}${PAGE}`, { kind: info?.kind ?? null, title: info?.title ?? null }, d);
  // DATA: every piece `files` received over the network, by its file's root — to the item that file is (else the file).
  addEventListener("craftworks:bytes", e => {
    const { root, bytes } = e.detail ?? {};
    if (!root || !bytes) return;
    const o = owners.get(root);
    o ? add(o.ref, o, { b: bytes }) : add(`file:${root}`, { kind: "file" }, { b: bytes });
    // PER FILE and DAY too (`r:<day>:<root>`): what pays its keepers (rewards §2: carriers by the data each file brought).
    count(`r:${dayOf()}:${root}${PAGE}`, { item: o?.ref ?? null }, { b: bytes });
    // WHAT IT PLAYED, kept for others (rewards step 2): a file of an item that brought bytes here, never one's own.
    if (o?.file && !o.mine) ctx.background("usage: ctx.require", ctx.require("keep").then(k => k.watched(o.file, o.ref, { title: o.title, kind: o.kind })));
  });
  // AN ITEM's FILES, from wherever they are opened (a post's attachment, an inline image, Drive's Open, a picture, a
  // book): counted for the item, and KEPT for others once they bring bytes here (owner 10-07: books, Drive and Board
  // too) — not one's own (its author read from the ref, else the item read once).
  const byItem = new Map();
  async function trackItem(itemRef, fileRefs, info = {}) {
    if (!itemRef || !fileRefs?.length) return;
    const ref = String(itemRef);
    let by = info.by ?? (ref.startsWith("did:") ? ref.slice(0, ref.lastIndexOf("/")) : null);
    let it = null;
    if (!by || !info.kind || !info.title) {
      it = await ctx.cache(byItem, ref, () => ctx.require("items").then(i => i.get(ref)), null);
      by = by ?? it?.by ?? null;
    }
    const me = (await (await ctx.require("space")).account())?.id;
    track(ref, { kind: info.kind ?? it?.kind ?? null, title: info.title ?? it?.title ?? null, mine: !!by && by === me }, fileRefs.filter(f => f && !f.inline && f.root));
  }
  const track = (ref, info, roots) =>
    roots.filter(Boolean).forEach(r => (typeof r === "string" ? owners.set(r, { ref, ...info }) : r.root && owners.set(r.root, { ref, ...info, file: r })));
  const watch = watcher((ref, info, s) => add(ref, info, { s }));
  // WATCH TIME from an app's FRAME (its player is there: `frame`'s watcher): counted as it is here, never more than the
  // time that passed since that item's last report — an app cannot add time that was not.
  const lastPlayed = new Map();
  function played(ref, info, s) {
    const now = Date.now();
    const was = lastPlayed.get(ref) ?? now - 2000;
    lastPlayed.set(ref, now);
    const real = Math.max(0, (now - was) / 1000);
    const n = Math.min(Number(s) || 0, real, 2);
    if (n > 0) add(String(ref), { kind: info?.kind ?? null, title: info?.title ?? null }, { s: n });
  }
  const opened = (ref, info) => add(ref, info, { n: 1 });
  // TIME ON THE PAGE: each second its page is shown, the window focused and the person active (an input in the last
  // 2 minutes: a tab left open is not reading), until the page goes.
  let lastInput = Date.now();
  for (const e of ["pointermove", "pointerdown", "keydown", "wheel", "scroll", "touchstart"]) addEventListener(e, () => (lastInput = Date.now()), { passive: true, capture: true });
  function reading(el, ref, info) {
    ctx.every(el, 1000, () => document.visibilityState === "visible" && document.hasFocus() && Date.now() - lastInput < 120e3 && add(ref, info, { s: 1 }));
  }
  const parse = v => {
    try {
      return JSON.parse(v ?? "null");
    } catch {
      return null;
    }
  };
  // THE ROWS under a prefix, ADDED UP by what they are about: every page's, and those from before pages had their own.
  function summed(rows, prefix, keep = () => true) {
    const out = new Map();
    for (const r of rows) {
      if (!r.key.startsWith(prefix) || !r.value || !keep(r.key)) continue;
      const v = parse(r.value);
      if (!v) continue;
      const key = r.key.slice(r.key.indexOf(":", 2) + 1).replace(PAGED, "");
      const a = out.get(key) ?? { key, kind: null, title: null, item: null, s: 0, b: 0, n: 0 };
      for (const k of ["s", "b", "n"]) a[k] += Number(v[k]) || 0;
      for (const k of ["kind", "title", "item"]) a[k] ??= v[k] ?? null;
      out.set(key, a);
    }
    for (const a of out.values()) a.s = Math.round(a.s * 10) / 10;
    return [...out.values()];
  }
  // THE PUBLIC COUNTS (`items.used`: an item's time and data, as its views — owner 10-06, a confidential roll-up
  // later): this person's running total per item — every day's rows, and what `t:<ref>` held before days were all of it
  // — given again once it grew by a minute or 5 MB, and by a TENTH, since it was last given (`gs`, `gb`: a long play
  // is told a few times, not once a minute), or when the page goes.
  const STEP = { s: 60, b: 5e6 };
  const grown = (now, was, step) => now - was >= Math.max(step, was / 10);
  let writing = Promise.resolve();
  const flush = (leaving = false) =>
    (writing = writing.then(async () => {
      const t = await storage.table("usage");
      await t.settled;
      let failed = null;
      for (const k of [...dirty]) {
        dirty.delete(k);
        const a = mine.get(k);
        // (Refused, or no answer: still this page's to write — its whole count, at the next flush.)
        await t.put(k, JSON.stringify({ ...a, s: Math.round(a.s * 10) / 10, at: Date.now() })).catch(e => (dirty.add(k), (failed = e)));
      }
      const here = new Set([...mine.keys()].filter(k => k.startsWith("d:")).map(k => k.slice(k.indexOf(":", 2) + 1).replace(PAGED, "")).filter(ref => !ref.startsWith("file:")));
      const all = new Map(summed(t.rows(), "d:", k => PAGED.test(k)).map(a => [a.key, a]));
      const items = await ctx.require("items");
      for (const ref of here) {
        const k = `t:${ref}`;
        const was = { s: 0, b: 0, gs: 0, gb: 0, ...parse(t.rows().find(r => r.key === k)?.value) };
        const cur = { s: Math.round(was.s + (all.get(ref)?.s ?? 0)), b: was.b + (all.get(ref)?.b ?? 0) };
        const due = grown(cur.s, was.gs, STEP.s) || grown(cur.b, was.gb, STEP.b) || (leaving && (cur.s > was.gs || cur.b > was.gb));
        if (!due) continue;
        await t.put(k, JSON.stringify({ ...was, gs: cur.s, gb: cur.b }));
        items.used(ref, cur);
      }
      if (failed) throw failed;
    }).catch(e => ctx.failed("usage", e, `not written: ${e?.message ?? e}`)));
  const life = await ctx.require("lifecycle");
  life.job("usage-flush", { every: 30000, delay: 30000, run: () => dirty.size && flush() });
  addEventListener("pagehide", () => flush(true));
  addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush(true));
  // A MONTH: what was used, most first (watch time, then data), what is still in memory counted too.
  async function month(m = monthOf()) {
    await flush();
    const t = await storage.table("usage");
    await t.settled;
    const out = new Map();
    for (const a of [...summed(t.rows(), `m:${m}:`), ...summed(t.rows(), `d:${m}-`, k => PAGED.test(k))]) {
      const x = out.get(a.key);
      if (!x) out.set(a.key, { ref: a.key, kind: a.kind, title: a.title, s: a.s, b: a.b, n: a.n });
      else (x.s += a.s), (x.b += a.b), (x.n += a.n), (x.kind ??= a.kind), (x.title ??= a.title);
    }
    return [...out.values()].sort((a, b) => b.s - a.s || b.b - a.b);
  }
  // CONTRIBUTIONS (owner 10-07: contribution, not subscription — any amount, whenever): each SPREAD over its days
  // (default 30) and SPLIT PER DAY by that day's use; contributions that overlap add up on the days they share.
  // SHADOW MODE: a contribution here is a preview (table `contrib`), nothing is given or paid.
  const DAYS = 30;
  // THE TOKEN has 8 DECIMALS (owner 10-07): 0.00000001 is its smallest amount; every share is rounded to it.
  const DECIMALS = 8;
  async function contribute(amount, days = DAYS) {
    // (Refused while levels are not offered: a preview gives its maker PRO or VIP for nothing.)
    if (!(await ctx.require("kinds")).LEVELS_OPEN) throw Object.assign(new Error("PRO and VIP are not available yet"), { kind: "refused" });
    const t = await storage.table("contrib");
    await t.settled;
    const at = Date.now();
    await t.put(`c:${at}`, JSON.stringify({ at, amount: Math.max(0, Number(amount) || 0), days: Math.max(1, Math.round(Number(days) || DAYS)) }));
    // PUBLIC (owner 10-07): on this person's card — anyone computes their level (a badge) and settles their days.
    await (await ctx.require("directory")).setContributions(onCard(await contributions()));
    await listIn(onCard(await contributions()));
  }
  // ON THE CARD: every contribution not yet settled — running, or ended since the start of last month (anyone settles
  // a day from the card; a level counts only what runs that day, so the ended ones never raise it).
  const onCard = cs => cs.filter(c => c.at + c.days * 86400000 > Date.parse(`${monthBefore()}-01T00:00:00Z`));
  // LISTED in the statements bag of every month a contribution spans — WHEN IT IS MADE, so the ledger finds its
  // contributor whether or not their page ever runs again (settled by anyone: `ledger`).
  async function listIn(cs) {
    const me = (await (await ctx.require("space")).account())?.id;
    if (!me) return;
    const index = await ctx.require("index");
    const months = new Set(cs.flatMap(c => [monthOf(c.at), monthOf(c.at + (c.days - 1) * 86400000)]));
    for (const m of months) if (!(await index.pointers(bagOf(m))).some(x => x?.did === me)) await index.point(bagOf(m), { did: me });
  }
  async function contributions() {
    const t = await storage.table("contrib");
    await t.settled;
    return t.rows().filter(r => r.key.startsWith("c:") && r.value).map(r => parse(r.value)).filter(c => c?.amount > 0).sort((a, b) => a.at - b.at);
  }
  // ON THE CARD, kept in step (contributions made before they were public, or on another device): the running ones
  // written there when they differ — once, a little after the page is up.
  setTimeout(async () => {
    try {
      const space = await ctx.require("space");
      const me = await space.me.strict();
      if (!me) return;
      const directory = await ctx.require("directory");
      const kept = onCard(await contributions());
      const on = (await directory.card.strict(me))?.contrib ?? [];
      const key = l => JSON.stringify(l.map(c => [c.at, c.amount, c.days]).sort());
      if (kept.length && key(kept) !== key(on)) await directory.setContributions(kept);
      if (kept.length) await listIn(kept);
    } catch (e) {
      ctx.failed("usage", e, `contributions not on the card: ${e?.message ?? e}`);
    }
  }, 15000);
  // THE LEVEL (rewards §5a): FREE, PRO or VIP by what this person gives NOW — today's share of their active
  // contributions, as a month. Thresholds in one place (placeholders, owner 10-07).
  // ONE RULE (`craftworks_gov::level_from`, through the core): the identity delegate admits into a level group by the
  // same. Its thresholds too; only the names shown are here.
  const { glue } = await ctx.require("node");
  const NAMES = { vip: "VIP", pro: "PRO", free: "Free" };
  const LEVELS = JSON.parse(glue.levels()).map(([id, min]) => [id, NAMES[id] ?? id, min]);
  const noon = day => Date.parse(`${day}T12:00:00Z`);
  async function level(day = dayOf()) {
    return levelFrom(await contributions(), day);
  }
  // ANYONE's level from their (public) contributions — what a name's badge shows (`directory.levelOf`).
  function levelFrom(cs, day = dayOf()) {
    const { id, perMonth } = JSON.parse(glue.level_from(JSON.stringify(cs ?? []), noon(day)));
    return { id, name: NAMES[id] ?? id, perMonth, next: LEVELS.slice().reverse().find(([, , min]) => perMonth < min) ?? null };
  }
  // A DAY's share of every contribution active on it (from its day, for its days).
  const shareOn = (cs, day) =>
    cs.reduce((n, c) => {
      const from = dayOf(c.at);
      const until = dayOf(c.at + (c.days - 1) * 86400000);
      return day >= from && day <= until ? n + c.amount / c.days : n;
    }, 0);
  // THE STATEMENT (rewards §2-§3): the month so far, day by day — each day's share split by that day's use: creators by
  // time on others' items, carriers by the data each file brought (among its keepers, never this person), the network
  // 10%. A file with no keeper but this person: its share to its item's CREATOR (owner 10-07), else the day's creators
  // by time; a day with no use at all: its share to the network.
  // ONE DAY's statement (the CUTOFF is the day, owner 10-07: each contribution starts and ends on its own day, so a
  // day's split is final once the day is over — never a month that means nothing to a contribution): that day's share
  // of every running contribution, split by that day's use — creators by time on others' items, carriers by the data
  // each file brought (among its keepers, never this person), the network 10%. A file with no keeper but this person:
  // its share to its item's CREATOR (owner 10-07), else the day's creators by time; a day with no use: to the network.
  // Added up EXACTLY, each share rounded once to the token's 8 decimals, the network taking what is left — so a day's
  // rows always add up to its amount, to the last 0.00000001.
  const UNIT = 10 ** DECIMALS;
  // A day's USE as the split takes it: every page's rows, one's own items left out.
  async function dayUse(day, { me, byOf, keepers }) {
    const t = await storage.table("usage");
    await t.settled;
    const rows = p => summed(t.rows(), p);
    const [owned, files] = await Promise.all([
      Promise.all(rows(`d:${day}:`).filter(r => !r.key.startsWith("file:") && r.s > 0).map(async r => ({ s: r.s, by: await byOf(r.key) }))),
      Promise.all(rows(`r:${day}:`).filter(r => r.b > 0).map(async r => ({ b: r.b, by: r.item ? await byOf(r.item) : null, keepers: await keepers(r.key) }))),
    ]);
    return { owned: owned.filter(r => r.by && r.by !== me), files };
  }
  // ONE CONTRIBUTION's receivers through its day `through` (1 = its first): `contributionLines` from this account's record.
  async function lines({ amount, days, first }, through) {
    const [l, day0] = [await lookups(), Date.parse(`${first}T00:00:00Z`)];
    const uses = await Promise.all(Array.from({ length: through }, (_, i) => dayUse(dayOf(day0 + i * 86400000), l)));
    return contributionLines({ amount, days }, uses, { me: l.me });
  }
  async function dayStatement(day, { cs = null, me = null, byOf, keepers } = {}) {
    cs ??= await contributions();
    const out = { day, amount: 0, creators: {}, carriers: {}, unclaimed: {}, network: 0 };
    const fee = shareOn(cs, day);
    if (!fee) return out;
    out.amount = fee;
    splitDay(await dayUse(day, { me, byOf, keepers }), me, (to, who, num, den) => (out[to][who] = (out[to][who] ?? 0) + fee * (Number(num) / Number(den))));
    const units = n => Math.round(n * UNIT);
    const total = units(out.amount);
    let given = 0;
    for (const to of [out.creators, out.carriers, out.unclaimed])
      for (const k of Object.keys(to)) {
        const u = units(to[k]);
        given += u;
        to[k] = u / UNIT;
      }
    out.amount = total / UNIT;
    out.network = (total - given) / UNIT;
    return out;
  }
  // Who made an item, and who keeps a file — asked once per pass.
  async function lookups() {
    const [items, space, keep] = await Promise.all(["items", "space", "keep"].map(n => ctx.require(n)));
    const bys = new Map();
    const byOf = ref => {
      return ctx.cache(bys, ref, () => (String(ref).startsWith("did:") ? String(ref).slice(0, String(ref).lastIndexOf("/")) : items.get(ref).then(it => it?.by ?? null)), null);
    };
    const keepersOf = new Map();
    const keepers = root => (keepersOf.has(root) || keepersOf.set(root, keep.keepers(root)), keepersOf.get(root));
    return { me: (await space.me.strict()) ?? null, byOf, keepers, cs: await contributions() };
  }
  const daysOfMonth = m => {
    const [y, mo] = m.split("-").map(Number);
    const out = [];
    for (let d = 1; d <= 31; d++) {
      const day = `${m}-${String(d).padStart(2, "0")}`;
      if (new Date(Date.UTC(y, mo - 1, d)).getUTCMonth() !== mo - 1 || day > dayOf()) break;
      out.push(day);
    }
    return out;
  };
  // A MONTH, for showing: the sum of its days' statements so far (each exact, so their sum is too).
  async function statement(m = monthOf()) {
    await flush();
    const l = await lookups();
    const out = { month: m, amount: 0, days: 0, creators: {}, carriers: {}, unclaimed: {}, network: 0, at: Date.now() };
    const add = (to, from) => {
      for (const [k, n] of Object.entries(from)) to[k] = (Math.round((to[k] ?? 0) * UNIT) + Math.round(n * UNIT)) / UNIT;
    };
    for (const day of daysOfMonth(m)) {
      const d = await dayStatement(day, l);
      if (!d.amount) continue;
      out.days += 1;
      out.amount = (Math.round(out.amount * UNIT) + Math.round(d.amount * UNIT)) / UNIT;
      out.network = (Math.round(out.network * UNIT) + Math.round(d.network * UNIT)) / UNIT;
      add(out.creators, d.creators);
      add(out.carriers, d.carriers);
      add(out.unclaimed, d.unclaimed);
    }
    return out;
  }
  // STATEMENTS, THE LEDGER, EARNINGS (rewards §5, build step 4 — SHADOW MODE: computed, never paid). No treasury, no
  // central party: each contributor's own page publishes its DAILY statements — its split of its own contribution, one
  // row per day (`YYYY-MM-DD`) in its account's PUBLIC tail `statements` (only its account signs it): RUNNING until its
  // grace day is over (another device's use of that day may still arrive), then FINAL by the date — and lists itself in the month's bag `statements <month>`, so
  // anyone finds them. The LEDGER is anyone's sum of the days they ask for (the same result for everyone); a creator's
  // or keeper's EARNINGS are their line of it.
  const STATEMENTS = "statements";
  // SETTLED BY THE DATE, by anyone (owner 10-08: "everyone must be able to finalize"): a day is FINAL once it has been
  // over for a GRACE day — its contributor's last row stands as written (their page closed: nothing they used after it
  // exists to count), and a day with a running contribution and no row went to the network (no use). Within the grace,
  // only the contributor's own page may finalize it, from its whole record.
  const settledDay = (day, now = Date.now()) => day < dayOf(now - 86400000);
  const bagOf = m => `statements ${m}`;
  async function publishStatements(months = [monthBefore(), monthOf()]) {
    const space = await ctx.require("space");
    const me = await space.account.strict();
    if (!me?.shared) return 0;
    const l = await lookups();
    if (!l.cs.length) return 0;
    // (From the WHOLE record: read before another device's rows arrived, a day would be split by a part of its use.)
    const st = await (await storage.table("usage")).decided();
    if (st.s !== "present" && st.s !== "absent") return 0;
    const first = dayOf(Math.min(...l.cs.map(c => c.at)));
    const t = await storage.publicTail(STATEMENTS, me.shared);
    await t.answer?.();
    const index = await ctx.require("index");
    let wrote = 0;
    for (const m of months) {
      let any = false;
      for (const day of daysOfMonth(m).filter(d => d >= first)) {
        const was = parse(t.rows().find(r => r.key === day)?.value ?? "null");
        if (was?.final || settledDay(day)) {
          any ||= !!was;
          continue; // final (by its contributor, or by the date for everyone): never written again
        }
        const d = await dayStatement(day, l);
        if (!d.amount) continue;
        any = true;
        const body = { ...d, final: false, at: Date.now() };
        if (was && JSON.stringify({ ...was, at: 0 }) === JSON.stringify({ ...body, at: 0 })) continue;
        await t.put(day, JSON.stringify(body));
        wrote += 1;
      }
      if (any && !(await index.pointers(bagOf(m))).some(x => x?.did === me.id)) await index.point(bagOf(m), { did: me.id });
    }
    return wrote;
  }
  // A day that does not add up — its shares over its amount, or a share below zero — is left out (what the token
  // contract will refuse to pay).
  const units = n => Math.round(Number(n) * UNIT);
  function addsUp(v) {
    const parts = [...Object.values(v.creators ?? {}), ...Object.values(v.carriers ?? {}), ...Object.values(v.unclaimed ?? {}), v.network ?? 0].map(units);
    return Number.isFinite(units(v.amount)) && units(v.amount) > 0 && parts.every(n => Number.isFinite(n) && n >= 0) && parts.reduce((a, b) => a + b, 0) === units(v.amount);
  }
  // THE LEDGER of a month (or any days of it: `days`, a test): every contributor's daily statements, summed.
  async function ledger(m = monthOf(), { days = () => true } = {}) {
    const [index, directory] = await Promise.all(["index", "directory"].map(n => ctx.require(n)));
    const dids = [...new Set((await index.pointers(bagOf(m))).map(x => x?.did).filter(d => typeof d === "string" && d.startsWith("did:")))];
    const by = {};
    // PER DAY too (the cutoff): { day: { final, statements, total, creators, carriers, network, by: { did: {creator, carrier} } } }
    const perDay = {};
    const out = { month: m, contributors: 0, days: 0, final: 0, refused: 0, total: 0, network: 0, by, perDay };
    const add = (did, k, n, day) => {
      (by[did] ??= { creator: 0, carrier: 0 })[k] += units(n);
      const d = perDay[day];
      (d.by[did] ??= { creator: 0, carrier: 0 })[k] += units(n);
      d[k === "creator" ? "creators" : "carriers"] += units(n);
    };
    await Promise.all(
      dids.map(async did => {
        const [t, card] = await Promise.all([directory.publicOf(did, STATEMENTS), directory.card(did)]);
        await t?.answer?.();
        const rows = new Map((t?.rows() ?? []).filter(r => r.key.startsWith(`${m}-`) && days(r.key)).map(r => [r.key, parse(r.value)]));
        // Every day of this month their card's contributions give a share — with a row of theirs or without.
        const cs = card?.contrib ?? [];
        const all = new Set([...rows.keys(), ...daysOfMonth(m).filter(d => days(d) && shareOn(cs, d) > 0)]);
        let counted = false;
        for (const key of [...all].sort()) {
          const v0 = rows.get(key);
          const v = v0 && v0.day === key ? v0 : null;
          const final = !!v?.final || settledDay(key);
          // NO ROW: no use that day, and none can come once it is settled — its share to the network (§2). Not yet
          // settled: still theirs to write.
          if (!v) {
            if (!settledDay(key)) continue;
            const share = units(shareOn(cs, key));
            counted = true;
            out.days += 1;
            out.final += 1;
            out.total += share;
            out.network += share;
            const day = (perDay[key] ??= { final: true, statements: 0, total: 0, creators: 0, carriers: 0, network: 0, by: {} });
            day.total += share;
            day.network += share;
            continue;
          }
          if (!addsUp(v)) {
            out.refused += 1;
            continue;
          }
          counted = true;
          out.days += 1;
          if (final) out.final += 1;
          out.total += units(v.amount);
          out.network += units(v.network);
          const day = (perDay[key] ??= { final: true, statements: 0, total: 0, creators: 0, carriers: 0, network: 0, by: {} });
          day.statements += 1;
          day.final &&= final;
          day.total += units(v.amount);
          day.network += units(v.network);
          for (const [d, n] of Object.entries(v.creators ?? {})) add(d, "creator", n, key);
          for (const [d, n] of Object.entries(v.unclaimed ?? {})) add(d, "creator", n, key);
          for (const [d, n] of Object.entries(v.carriers ?? {})) add(d, "carrier", n, key);
        }
        if (counted) out.contributors += 1;
      }),
    );
    out.total /= UNIT;
    out.network /= UNIT;
    for (const d of Object.keys(by)) (by[d].creator /= UNIT), (by[d].carrier /= UNIT);
    for (const day of Object.values(perDay)) {
      for (const k of ["total", "creators", "carriers", "network"]) day[k] /= UNIT;
      for (const v of Object.values(day.by)) (v.creator /= UNIT), (v.carrier /= UNIT);
    }
    return out;
  }
  // THIS person's earnings for the month: their line of the ledger (finished days final, today running).
  async function earnings(m = monthOf()) {
    const me = (await (await ctx.require("space")).account())?.id;
    const l = await ledger(m);
    const mine = l.by[me] ?? { creator: 0, carrier: 0 };
    return { month: m, creator: mine.creator, carrier: mine.carrier, total: (units(mine.creator) + units(mine.carrier)) / UNIT, from: l.contributors, ledger: l };
  }
  // Kept current while any page is open: a minute after it is up, then hourly.
  const publishing = () => publishStatements().catch(e => ctx.failed("usage", e, `statements not published: ${e?.message ?? e}`));
  life.job("usage-statements", { every: 3600000, delay: 60000, run: publishing });
  // THE LEVEL AHEAD: each level and its LAST day, from today, as the contributions run out — [{ id, name, until }].
  async function levelPlan() {
    const cs = await contributions();
    const out = [];
    for (let i = 0; i < 400; i++) {
      const day = dayOf(Date.now() + i * 86400000);
      const { id, name } = levelFrom(cs, day);
      if (out.length && out.at(-1).id === id) out.at(-1).until = day;
      else if (id === "free" && out.length) break;
      else if (id !== "free") out.push({ id, name, until: day });
      else break;
    }
    return out;
  }
  // May this person open an item of LEVEL `lv` ("" / "pro" / "vip")? Its author always may.
  const reaches = (have, need) => glue.level_reaches(have, need);
  async function mayOpen(lv, by = null) {
    if (!lv || !LEVELS.some(([id]) => id === lv)) return true;
    if (by && by === (await (await ctx.require("space")).account())?.id) return true;
    return reaches((await level()).id, lv);
  }
  return { track, trackItem, watch, played, opened, reading, month, flush, monthOf, dayOf, statement, contribute, contributions: ctx.total("usage.contributions", () => [], contributions), level, levelFrom, levelPlan: ctx.total("usage.levelPlan", () => [], levelPlan), mayOpen, reaches, LEVELS, publishStatements, lines, ledger, earnings };
}
