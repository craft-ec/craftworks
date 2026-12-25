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
//   await usage.lines({ amount, days, first }, n)            // one contribution's receivers through its day n: [[account,
//                                                            // units]] (amount: whole units, a BigInt; first: its day)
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
// STORERS ARE NOT PAID YET (12-25): what a storer proves does not say it stored THIS file, nor that it stored anything
// (docs/REWARDS.md §4, "TRIED"), so a file is as one nobody keeps: its part is its item's maker's. On again once a proof
// passes `token-live … storage`.
export const STORERS_PAID = false;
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
  const { monthOf } = await ctx.require("index");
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
    count(`r:${dayOf()}:${root}${PAGE}`, { item: o?.ref ?? null, key: o?.file?.key ?? null }, { b: bytes }); // (`key`: the file's, by which its keepers are assigned)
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
      const a = out.get(key) ?? { key, kind: null, title: null, item: null, file: null, s: 0, b: 0, n: 0 };
      for (const k of ["s", "b", "n"]) a[k] += Number(v[k]) || 0;
      for (const k of ["kind", "title", "item"]) a[k] ??= v[k] ?? null;
      a.file ??= v.key ?? null;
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
  // A day's USE as the split takes it: every page's rows, one's own items left out.
  async function dayUse(day, { me, byOf, keepers }) {
    const t = await storage.table("usage");
    await t.settled;
    const rows = p => summed(t.rows(), p);
    const [owned, files] = await Promise.all([
      Promise.all(rows(`d:${day}:`).filter(r => !r.key.startsWith("file:") && r.s > 0).map(async r => ({ s: r.s, by: await byOf(r.key) }))),
      Promise.all(rows(`r:${day}:`).filter(r => r.b > 0).map(async r => ({ b: r.b, by: r.item ? await byOf(r.item) : null, keepers: await keepers(day, r.key, r.file) }))),
    ]);
    return { owned: owned.filter(r => r.by && r.by !== me), files };
  }
  // ONE CONTRIBUTION's receivers through its day `through` (1 = its first): `contributionLines` from this account's record.
  async function lines({ amount, days, first }, through) {
    const [l, day0] = [await lookups(), Date.parse(`${first}T00:00:00Z`)];
    const uses = await Promise.all(Array.from({ length: through }, (_, i) => dayUse(dayOf(day0 + i * 86400000), l)));
    return contributionLines({ amount, days }, uses, { me: l.me });
  }
  // Who made an item, and who keeps a file — asked once per pass.
  async function lookups() {
    const [items, space] = await Promise.all(["items", "space"].map(n => ctx.require(n)));
    const bys = new Map();
    const byOf = ref => {
      return ctx.cache(bys, ref, () => (String(ref).startsWith("did:") ? String(ref).slice(0, String(ref).lastIndexOf("/")) : items.get(ref).then(it => it?.by ?? null)), null);
    };
    // WHO CARRIED a file on a day: the keepers it is ASSIGNED to that proved their keeping (`keeper.of`) — never who says
    // so (`keepers:<root>`: anyone may add a claim there). Kept once the day is over (`k:<day>:<root>`): an assignment
    // moves, and a day already used stays whose it was.
    const t = await storage.table("usage");
    const held = new Map();
    async function keepers(day, root, key) {
      if (!STORERS_PAID) return [];
      const k = `k:${day}:${root}`;
      const was = parse(t.rows().find(r => r.key === k)?.value);
      if (was) return was;
      const now = await ctx.cache(held, root, async () => (key ? ((await (await ctx.require("keeper")).of?.(key)) ?? []) : []), null);
      if (day < dayOf()) await t.put(k, JSON.stringify(now));
      return now;
    }
    return { me: (await space.me.strict()) ?? null, byOf, keepers };
  }
  return { track, trackItem, watch, played, opened, reading, month, flush, monthOf, dayOf, lines };
}
