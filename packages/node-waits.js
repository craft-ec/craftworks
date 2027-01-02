// NODE WAITS, a part of `node`: what its questions waited for, recorded: each kind's time to its answer, what was never answered, what the node
// refused, and what stood in this page's own queue. Numbers and labels only, never content.
//   `inFlight()`: what waits for an answer now.
export const start = async ctx => our => {
  const { inFlight } = our;
  // WAITS RECORDED (owner 10-12: "those long waits also need to be recorded, so we know what stalls, what blocks and
  // what can be optimized"): every question's time to its answer, by what it was (its label with ids taken out) —
  // how many, how many SLOW (over SLOW_MS), the longest, the total, how many never answered. The visit report carries
  // the worst (`waits()`); never content.
  const SLOW_MS = 3000;
  const LOG_MS = 10000;
  const stats = new Map();
  // (An id is hex, or a contract's in base58; both taken out.)
  const label = what => String(what).replace(/[0-9a-f]{8,}|[1-9A-HJ-NP-Za-km-z]{32,}/gi, "…").replace(/\d{2,}/g, "#").slice(0, 60);
  // HOW FAST THE NODE ANSWERS, all of it (12-25): every answer counted by how long it took — up to each of LAT's ms, and
  // over the last — so two releases, or two freenet versions, are compared by their share of slow answers.
  const LAT = [100, 300, 1000, 3000, 10000, 30000];
  const lat = Array(LAT.length + 1).fill(0);
  let unanswered = 0;
  let large = 0; // writes over `LARGE` sent (each carries its contract's code)
  // WHAT THE NODE REFUSED, by its words and the question that heard it. A refusal often names nobody (0.2.180's large
  // writes, a delegate's full queue): counted here, where it arrives, however the question it reached took it.
  const refused = new Map();
  const noteRefused = (said, what) => {
    // (The core's own shape around a refusal's words and code taken off.)
    const plain = String(said ?? "no reason given").replace(/^Refused \{ said: "(.*?)", code: "(\w+)".*$/s, "$1 ($2)");
    const k = `${label(plain)} | ${label(what)}`;
    if (refused.size < 40 || refused.has(k)) refused.set(k, (refused.get(k) ?? 0) + 1);
  };
  // (`queue`: a wait in this page's own queue, the node not asked yet. Never said as a slow answer: 884 of a visit's 1,000 were that, and the
  // record read as a slow node (onlyabrak, 2027-01-02). Said together, at most once in QUEUE_SAID_MS each.)
  const QUEUE_SAID_MS = 30000;
  const queues = new Map(); // what → { at, n, max }
  const waitedHere = (what, ms) => {
    const q = queues.get(what) ?? { at: -Infinity, n: 0, max: 0 };
    queues.set(what, q);
    Object.assign(q, { n: q.n + 1, max: Math.max(q.max, ms) });
    if (performance.now() - q.at < QUEUE_SAID_MS) return;
    ctx.log("own queue", { what: `${q.n} ${what}, the longest for ${(q.max / 1000).toFixed(1)} s: not sent yet, the node had not been asked` });
    Object.assign(q, { at: performance.now(), n: 0, max: 0 });
  };
  const note = (what, ms, timedOut = false, queue = false) => {
    const k = label(what);
    const x = stats.get(k) ?? { n: 0, slow: 0, max: 0, total: 0, timeouts: 0 };
    x.n += 1;
    x.total += ms;
    x.max = Math.max(x.max, ms);
    if (ms >= SLOW_MS) x.slow += 1;
    if (timedOut) x.timeouts += 1;
    stats.set(k, x);
    // A SLOW ANSWER SAID AS IT HAPPENS (owner 10-25: "put more log, don't assume"): what waited, and how long — the
    // trace names every wait over LOG_MS, not only the totals the visit report carries.
    if (queue) return void (ms >= LOG_MS && waitedHere(what, ms));
    if (!timedOut && ms >= LOG_MS) ctx.log("slow answer", { what: `${what}: answered after ${(ms / 1000).toFixed(1)} s` });
  };
  const waits = (top = 8) =>
    [...stats]
      .filter(([, x]) => x.slow || x.timeouts)
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, top)
      .map(([what, x]) => ({ what, ...x, total: Math.round(x.total), max: Math.round(x.max) }));
  const answered = ms => (lat[LAT.findIndex(x => ms <= x) >= 0 ? LAT.findIndex(x => ms <= x) : LAT.length] += 1);
  // The node's part of a visit report: answers by how long they took, never answered, refused, and what waits now.
  const answers = () => ({
    lat: [...lat],
    unanswered,
    large,
    refused: Object.fromEntries([...refused].sort((a, b) => b[1] - a[1]).slice(0, 8)),
    open: inFlight().slice(0, 3).map(w => ({ what: label(w.what), ms: w.ms })),
  });
  return { note, waits, answers, answered, noteRefused, missed: () => (unanswered += 1), sentLarge: () => (large += 1) };
};
