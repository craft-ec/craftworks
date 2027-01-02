// SITE STATS, a service, for moderators (`moderators`): what all of Craftworks holds in public and how it is used — counted here,
// on a moderator's own page, from what anyone can read: the public lists (`index.discoverPointers`, `index.spaces`) and each
// listed item's own list of counts (`index.about`). Nothing is collected for it, no support key is used, and it knows nobody:
// a view says no name. What was counted is kept in this account's own sealed table `sitestats`, so that only what may have
// changed is read again.
//
//   const s = await ctx.require("site-stats");
//   await s.now()        // { at, left, items, people, spaces, views, time, posted, viewed, apps, top }: as last counted (at: null, never)
//   s.again()            // count again now (what is fresh is not read again)
//   await s.soon()       // count, unless it was done today
//   s.onChange(fn)
//
// KEPT: `b:<xx>` (xx: the first byte of the item's name in its tally): { ref: [kind, posted, views, seconds, read, { day: viewers }, who] }
//       `all`: { at, spaces, left }
// WHICH ARE READ AGAIN: one posted or viewed in the last 30 days, daily; any other, weekly. An item deleted since stays in the
// public lists, which nothing is taken out of: so the numbers say "posted", never "there now".
const DAY = 86400000;
const AT_ONCE = 4;
const KEEP_EVERY = 40; // items read between two saves
// Pure (tools/statistics.test.mjs).
export const stale = (e, now = Date.now()) => {
  if (!e) return true;
  const [, posted, , , read, days] = e;
  const last = Math.max(posted, ...Object.keys(days ?? {}).map(d => d * DAY));
  return now - read > (now - last < 30 * DAY ? 20 * 3600e3 : 7 * DAY);
};
export function summed(entries, appOf) {
  const out = { items: 0, views: 0, time: 0, posted: {}, viewed: {}, apps: {}, people: new Set(), top: [] };
  for (const [ref, [kind, posted, views, time, , days, who]] of entries) {
    const app = (out.apps[appOf(kind)] ??= { items: 0, views: 0, time: 0 });
    for (const t of [out, app]) (t.items += 1), (t.views += views), (t.time += time);
    const day = Math.floor(posted / DAY);
    out.posted[day] = (out.posted[day] ?? 0) + 1;
    for (const [d, n] of Object.entries(days ?? {})) out.viewed[d] = (out.viewed[d] ?? 0) + n;
    if (who) out.people.add(who);
    if (views) out.top.push({ ref, kind, views, time });
  }
  out.top = out.top.sort((a, b) => b.views - a.views || b.time - a.time).slice(0, 20);
  return { ...out, people: out.people.size };
}

export async function start(ctx) {
  const [storage, index, items, kinds, moderators, lifecycle, { idle }] = await Promise.all(["storage", "index", "items", "kinds", "moderators", "lifecycle", "node"].map(n => ctx.require(n)));
  const changed = [];
  const parse = v => {
    try {
      return JSON.parse(v ?? "null");
    } catch {
      return null;
    }
  };
  let tableP = null;
  const table = () => (tableP ??= storage.table("sitestats").then(async t => (await t.settled, t), e => ((tableP = null), Promise.reject(e))));
  const bucketOf = ref => `b:${index.tallyAbout(ref).slice(0, 2)}`;
  const held = new Map(); // `b:<xx>` → its items
  let loaded = null;
  const load = () =>
    (loaded ??= table().then(t => t.rows().filter(r => r.key.startsWith("b:") && r.value).forEach(r => held.set(r.key, parse(r.value) ?? {})), e => ((loaded = null), Promise.reject(e))));
  const known = ref => held.get(bucketOf(ref))?.[ref] ?? null;
  let state = { left: 0, of: 0, busy: false };
  const fire = () => changed.forEach(f => f());

  // EVERY PUBLIC ITEM LISTED, once: [{ ref, kind, at, who }] (`who`: its writer, as the list names them).
  async function listed() {
    const domains = [...new Set(kinds.all().map(k => kinds.policyDomain(k)))];
    const months = Array.from({ length: index.monthsKept() }, (_, n) => index.monthBefore(undefined, n));
    const seen = new Map();
    for (const p of (await Promise.all(domains.map(d => index.discoverPointers.strict(d, months, { strict: true })))).flat())
      if (typeof p?.ref === "string" && kinds.of(p.kind) && !seen.has(p.ref)) seen.set(p.ref, { ref: p.ref, kind: p.kind, at: Number(p.at) || 0, who: p.did ?? p.w ?? null });
    return [...seen.values()];
  }
  // ONE COUNTING: what is due read a few at a time, beside everything else the page does; kept as it goes, so one cut off by a
  // closed page goes on where it was.
  let counting = null;
  const count = () => (counting ??= counted().finally(() => ((counting = null), (state = { left: 0, of: 0, busy: false }), fire())));
  async function counted() {
    state = { left: 0, of: 0, busy: true };
    fire();
    await load();
    const t = await table();
    const [all, spaces] = await Promise.all([listed(), index.spaces()]);
    const due = all.filter(x => stale(known(x.ref)));
    state = { left: due.length, of: due.length, busy: true };
    fire();
    const dirty = new Set();
    const keep = async () => {
      for (const k of [...dirty]) dirty.delete(k), await t.put(k, JSON.stringify(held.get(k)));
    };
    // (A space's items are all in the space's one list.)
    const ofSpace = new Map();
    const listOf = ref => (ref.startsWith("space:") ? ctx.cache(ofSpace, ref.slice(0, ref.indexOf("/")), () => index.about.strict(ref.slice(0, ref.indexOf("/")))) : index.about.strict(ref));
    let unread = 0;
    const one = async x => {
      const said = await ctx.optional("site stats: an item's list", listOf(x.ref), () => null);
      state.left -= 1;
      if (!said) return void (unread += 1); // (not answered: as it was, and due still)
      const name = index.tallyAbout(x.ref);
      const mine = said.tally.filter(e => e.about === name);
      const days = {};
      for (const e of mine) days[e.day] = (days[e.day] ?? 0) + 1;
      const k = bucketOf(x.ref);
      held.set(k, { ...held.get(k), [x.ref]: [x.kind, x.at, mine.length, mine.reduce((n, e) => n + e.s, 0), Date.now(), days, x.who] });
      dirty.add(k);
    };
    for (let i = 0; i < due.length; i += AT_ONCE) {
      await idle();
      await Promise.all(due.slice(i, i + AT_ONCE).map(one));
      if ((i / AT_ONCE) % 5 === 4) fire();
      if (i && i % KEEP_EVERY === 0) await keep();
    }
    await keep();
    await t.put("all", JSON.stringify({ at: Date.now(), spaces: new Set(spaces.map(s => s?.id).filter(Boolean)).size, left: unread }));
  }

  async function now() {
    await load();
    const all = parse((await table()).rows().find(r => r.key === "all")?.value);
    return { at: all?.at ?? null, spaces: all?.spaces ?? 0, unread: all?.left ?? 0, ...state, ...summed([...held.values()].flatMap(b => Object.entries(b)), items.appOf) };
  }
  // ONCE A DAY while a moderator has a page open. (Nobody else's page counts anything.)
  const daily = async () => {
    const all = parse((await table()).rows().find(r => r.key === "all")?.value);
    if (stale(["", 0, 0, 0, all?.at ?? 0, { [Math.floor(Date.now() / DAY)]: 1 }])) await count();
  };
  lifecycle.job("site-stats", { every: 3600e3, delay: 90e3, needs: async () => (await moderators.am()) || "not a moderator", run: () => void ctx.background("site stats: the day's", daily()) });
  return { now, soon: daily, again: () => void ctx.background("site stats: counted", count()), onChange: f => changed.push(f) };
}
