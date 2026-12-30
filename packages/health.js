// HEALTH, a service: a page's REPORTS, written into the day's health bag (10-09, owner: "auto report and you keep
// monitor") — never content: its kind, a short space id, epochs, the reason, the reporting site's version. The bag is
// PUBLIC (anyone writes a report) but each report is SEALED, whole, to SUPPORT's public key (`support-config`:
// `{ support }`) — its prefixes (reporter, space, member) would otherwise tell anyone who shares which space with whom;
// only support opens one (tools/health-watch). No support key: nothing is reported (never in the clear).
// A KEY OF ITS OWN (12-30, `support-config`'s `health`; none: `support`): what watches these every day needs to open
// these alone, never what a PERSON reported (`report`), which may name spaces, files and people.
//
// NO LOGIN NEEDED (12-25): it waits for the node alone. As a part of `index` it waited for the login build, so a page
// stuck on a busy one (12-24: 75 s waits, "Could not load") sent nothing until that was over, and nothing at all once
// the person loaded it again.
//
//   const health = await ctx.require("health");
//   await health.report({ k, s, to, why, d })   // once a kind per space (per member, per reason) an hour (sent together with
//                                             // what else is reported within seconds); true: written
//   health.whose(() => account)                 // whose reports these are, once this page knows (`index`)
//   health.sent()                               // what became of them: { written, waiting, repeated, lost, last }
export async function start(ctx) {
  const [{ glue, bytes, within, WAIT }, bags] = await Promise.all([ctx.require("node"), ctx.require("bags")]);
  const Core = glue.CraftworksCore;
  const enc = new TextEncoder();
  const HOUR = 3600e3;

  // A day's reports CHAINED: `health <day>`, then `health <day> #1`, … (a bag holds ROOM items: a growing network's
  // heartbeats fill one).
  const refOf = (day, k) => (k ? `health ${day} #${k}` : `health ${day}`);
  let supportKey;
  const support = () =>
    (supportKey ??= ctx.optional("health: support-config", ctx
      .require("support-config")
      .then(b => JSON.parse(new TextDecoder().decode(b)))
      .then(c => c.health ?? c.support)
      .then(h => (/^[0-9a-f]{64}$/.test(h ?? "") ? bytes(h) : null)), () => null));

  // WHO reports (the account's id, its first 8 hex: reports from one account told apart, and its other reports read
  // together) — never more of it. Not waited for longer than a hint: a login that hangs is what the report is about.
  let account = async () => null;
  const whose = f => (account = f);
  const reporter = async () => {
    const id = (await within(ctx.optional("health: account", account, () => null), WAIT.hint, null))?.id;
    return String(id ?? "").replace(/^did:craftec:/, "").slice(0, 8) || null;
  };

  const reported = new Map(); // a report's key → when
  const tally = { written: 0, repeated: 0, lost: 0 };
  const waiting = new Set(); // reports the node did not take yet
  let last = null; // the last failure's words
  // TOGETHER (12-25, measured by the audit: 3 to 5 reports a page load, each its own read of the day's whole bag and
  // about 121 KB sent, the bag's code with it): what is reported within GATHER_MS goes as ONE item, `{ k: "many", r, v,
  // list }`, at most MANY bytes (a bag's item holds 16 KB). At once when the page is hidden: it may be closed next.
  const GATHER_MS = 4000;
  const MANY = 12000;
  async function write(list) {
    const to = await support();
    if (!to) throw new Error("this page has no support key: support-config");
    // (The site's manifest hash: the version this page runs. `at` is when each HAPPENED, however late it is written, and
    // so is the first one's day.)
    const v = String(ctx.siteV ?? ctx.shaOf?.("conversation") ?? "").slice(0, 12);
    const payload = Core.seal_to(to, enc.encode(JSON.stringify({ k: "many", r: await reporter(), v, list })), crypto.getRandomValues(new Uint8Array(32)));
    await bags.chained((d, k) => bags.refAddress(refOf(d, k)), new Date(list[0].at).toISOString().slice(0, 10), payload, "reporting health", { sure: false });
  }
  // TRIED AGAIN when the node did not take it (a report about a node in trouble meets the same trouble): after 30 s,
  // then twice as long each time, 5 tries; at most 40 wait at once. Never a fault: reporting it would report again.
  const TRIES = 5;
  let queue = []; // { item, n, done }
  let timer = 0;
  const later = () => (timer ||= setTimeout(flush, GATHER_MS));
  function flush() {
    clearTimeout(timer);
    timer = 0;
    while (queue.length) {
      let size = 0;
      const n = queue.findIndex((x, i) => ((size += JSON.stringify(x.item).length), i > 0 && size > MANY));
      const some = queue.splice(0, n < 0 ? queue.length : n);
      ctx.background("health: sending", send(some));
    }
  }
  async function send(some) {
    try {
      await write(some.map(x => x.item));
      for (const x of some) waiting.delete(x.item), (tally.written += 1), x.done(true);
    } catch (e) {
      last = String(e?.message ?? e).slice(0, 160);
      const key = !!(await support());
      ctx.log("health", { what: `${some.map(x => x.item.k).join(", ")}: not reported (${last})` });
      for (const x of some) {
        x.done(false);
        if (!key || x.n + 1 >= TRIES || (!waiting.has(x.item) && waiting.size >= 40)) (waiting.delete(x.item), (tally.lost += 1));
        else (waiting.add(x.item), setTimeout(() => (queue.push({ ...x, n: x.n + 1 }), later()), 30000 * 2 ** x.n));
      }
    }
  }
  addEventListener("visibilitychange", () => document.visibilityState === "hidden" && queue.length && flush(), true);
  // Once a kind per space (per member it is about, per reason) per hour from a page — a NEW reason is a new report. What
  // is held back is COUNTED (12-25: 34 refused saves read as one), and the count goes with the next of its kind.
  const again = new Map();
  async function report(item) {
    const key = `${item.k}|${item.s ?? ""}|${item.to ?? ""}|${item.why ?? ""}`;
    if (Date.now() - (reported.get(key) ?? 0) < HOUR) {
      again.set(key, (again.get(key) ?? 0) + 1);
      tally.repeated += 1;
      return false;
    }
    reported.set(key, Date.now());
    const more = again.get(key);
    again.delete(key);
    return new Promise(done => (queue.push({ item: { ...item, ...(more ? { again: more } : {}), at: Date.now() }, n: 0, done }), later()));
  }
  // Held back this page, by kind: the visit's.
  const repeats = () => {
    const out = {};
    for (const [key, n] of again) out[key.split("|")[0]] = (out[key.split("|")[0]] ?? 0) + n;
    return out;
  };
  return { report, whose, repeats, sent: () => ({ ...tally, waiting: waiting.size, last }) };
}
