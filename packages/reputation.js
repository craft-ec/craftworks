// REPUTATION, a service (docs/REPUTATION.md §8): computed, never issued — the SIGNED vouch items crawled outward from where
// trust starts (`vouch.of`: each account's public vouch table), each verified against its voucher's key log, then who is
// LINKED by a chain of vouches and from how many separate GROUPS each is vouched for (`core.vouch_groups`). SHOWN, and
// decides nothing. The crawl is capped (MAX accounts): past it a person reads as not linked.
//
//   const reputation = await ctx.require("reputation");
//   await reputation.level(did) → null | "vouched" | "wide"   // the small mark beside a name (read once the page is quiet)
//   await reputation.of(did) → { level, start, groups, by: [{ did, linked }], more, unread }   // by: who vouches for them; unread: not every account was
//   reputation.say(r) → "Vouched for by 3 people"             // in words
export async function start(ctx) {
  const [node, vouch, idlogCode] = await Promise.all(["node", "vouch", "idlog-wasm"].map(n => ctx.require(n)));
  const { core, glue, bytes } = node;
  const Core = glue.CraftworksCore;
  const ROOTS = [...Core.reputation_roots()];
  const MAX = 400; // accounts read at most
  const AT_ONCE = 8; // …this many at a time
  const WIDE = 3; // groups that make the higher level
  const CLAIMS = 20; // people who say they vouch for someone, and the crawl does not hold: read at most

  // (An item dated more than a day ahead is not counted: a claim no honest clock makes.)
  const latest = () => Math.floor(Date.now() / 1000) + 86400;
  let last = null; // the crawl last made: { key, items: [{ from, to, on }], groups, state }
  let stale = false; // a table it read changed since
  vouch.onChange(() => (stale = true));
  async function crawl() {
    const read = d =>
      vouch.of.strict(d, { named: ROOTS.includes(d) }).catch(e => {
        if (ROOTS.includes(d)) throw e; // (nothing is known without the start)
        missing++;
        return [];
      });
    const seen = new Set(ROOTS);
    const raw = [];
    let missing = 0; // accounts whose vouches could not be read: who hangs below them is not known
    let frontier = [...ROOTS];
    while (frontier.length) {
      const next = [];
      for (let i = 0; i < frontier.length; i += AT_ONCE)
        for (const its of await Promise.all(frontier.slice(i, i + AT_ONCE).map(d => read(d))))
          for (const it of its) {
            const v = Core.vouch_item_read(it);
            if (!v) continue;
            raw.push([it, v]);
            if (v.on && !seen.has(v.to) && seen.size < MAX) seen.add(v.to), next.push(v.to);
          }
      frontier = next;
    }
    // (Signatures checked again only when a vouch changed.)
    const key = raw.map(([, v]) => `${v.from} ${v.to} ${v.at} ${v.on}`).join("\n");
    // (`state`: an unfinished reading is made again at the next question — `current`.)
    const state = { s: missing ? "unknown" : "present" };
    if (last?.key === key) return (last = { ...last, state });
    let groups = null;
    for (let round = 0; round < 6 && !groups; round++) {
      const r = core.vouch_groups(idlogCode, raw.map(([it]) => it), ROOTS, latest());
      if (r.want) await Promise.all(r.want.map(id => ctx.optional("reputation: node.read", node.read(bytes(id), "reading a voucher's key log", { absent: true, made: true }), () => false)));
      else groups = r.groups;
    }
    if (!groups) throw new Error("the vouchers' key logs could not be read");
    return (last = { key, items: raw.map(([, v]) => v), groups, state });
  }
  // THE CRAWL AS IT STANDS: made again when it is unfinished or a table in it changed, one at a time.
  let making = null;
  const current = () => {
    if (last?.state.s === "present" && !stale) return Promise.resolve(last);
    return (making ??= ((stale = false), crawl()).catch(e => ((stale = true), Promise.reject(e))).finally(() => (making = null)));
  };
  const levelIn = (groups, did) => (!(did in groups) || ROOTS.includes(did) ? null : groups[did] >= WIDE ? "wide" : "vouched");

  // THE MARK beside a name: read after the page's own work (`node.idle`), once for every name on it.
  // (Failed, or not everyone read: made again for a name drawn later, one at a time; how soon a silent table is asked
  // again is the table's own rule.)
  const level = async did => levelIn((await (last?.state.s === "present" ? current() : node.idle().then(current))).groups, did);

  async function of(did) {
    // THE LIST first: who SAYS they vouch for them, each table read by its name (`vouch.of`) — then the crawl holds it,
    // though its writer's card here is an old one.
    const [said, was] = await Promise.all([vouch.claims(did), current()]);
    const has = new Set(was.items.filter(v => v.on && v.to === did).map(v => v.from));
    // (Those connected first: a list flooded with claims never hides one of them.)
    const claimed = said.filter(d => d !== did && !has.has(d)).sort((a, b) => (b in was.groups) - (a in was.groups));
    const real = new Set();
    await Promise.all(claimed.slice(0, CLAIMS).map(async d => (await vouch.of(d, { named: true })).map(it => Core.vouch_item_read(it)).some(v => v?.on && v.to === did && v.from === d) && real.add(d)));
    if ([...real].some(d => d in was.groups)) stale = true;
    const { items, groups, state } = await current();
    const by = [...new Set(items.filter(v => v.on && v.to === did && v.from in groups).map(v => v.from))].map(d => ({ did: d, linked: true }));
    // Who says so and is not linked.
    by.push(...[...real].filter(d => !(d in groups)).map(d => ({ did: d, linked: false })));
    return { level: levelIn(groups, did), start: ROOTS.includes(did), groups: groups[did] ?? 0, by, more: claimed.length > CLAIMS, unread: state.s === "unknown" };
  }
  const people = n => `${n} ${n === 1 ? "person" : "people"}`;
  const say = r => {
    if (r.start) return "Where vouching starts";
    const linked = r.by.filter(b => b.linked).length;
    if (r.level) return `Vouched for by ${people(linked)}${r.groups > 1 ? ` from ${r.groups} separate groups` : ""}`;
    if (r.unread) return "Not everyone's vouches could be read just now";
    return r.by.length ? `Vouched for by ${people(r.by.length)}, not connected to the rest yet` : "Nobody has vouched for them yet";
  };
  return { of, level: ctx.total("reputation.level", () => null, level), say };
}
