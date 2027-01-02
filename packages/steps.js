// STEPS, a service: WHAT THE PAGE WAITS FOR NOW, in words (`step-words`), for every wait on the screen, in the page or in an app's
// frame. Nobody says it themselves: it is read where it is known already — the connection to the node and what was asked of
// it (`node`), the parts of the app still arriving (the loader), the person's own saves and their steps (`lifecycle`).
//
// Said as ONE EVENT, `craftworks:steps`, once a second while anything waits and once when nothing does any more; the app
// host hands it to the frames. The theme makes the line of it (`theme.waiting(since)`, `theme.waitLine()`), so every place
// says the same thing the same way. Its detail, times as how long ago (ms; a frame has a clock of its own):
//   { node: { s: "ok" | "slow" | "silent" | "lost", ms, tries },     // `node.standing()`
//     saves: [{ ago, step, stepAgo }],                                // begun `ago`, at `step` since `stepAgo`
//     parts: [{ ago, what, got, of }],                                // a part of the app, by what it is for
//     asks:  [{ ago, what }] }                                        // what the node was asked for, the longest first
export async function start(ctx) {
  const [words, fault] = await Promise.all(["step-words", "fault"].map(n => ctx.require(n)));
  // (Never waited on: a node that does not answer is what this is for.)
  let node = null;
  let life = null;
  ctx.background("steps: node", ctx.require("node").then(n => (node = n)));
  ctx.background("steps: lifecycle", ctx.require("lifecycle").then(l => (life = l)));
  fault.wordsOf(what => words.asked(what, { space: ctx.space }));

  const MOST = 6;
  function asks() {
    const seen = new Set();
    const out = [];
    for (const { what, ms } of node?.inFlight() ?? []) {
      const said = words.asked(what, { space: ctx.space });
      if (said === null || seen.has(said)) continue;
      seen.add(said);
      out.push({ ago: ms, what: said ?? null });
    }
    return out.slice(0, MOST);
  }
  function now() {
    const at = Date.now();
    return {
      node: node?.standing?.() ?? { s: "ok", ms: 0, tries: 0 },
      saves: (life?.procs() ?? []).filter(p => p.s === "doing" && p.steps?.length).map(p => ({ ago: at - p.began, step: p.steps.at(-1).what, stepAgo: at - p.steps.at(-1).at })),
      parts: (ctx.arriving?.() ?? []).map(p => ({ ago: p.ago, what: words.part(p.name), got: p.got, of: p.of })),
      asks: asks(),
    };
  }
  const empty = d => d.node.s === "ok" && !d.saves.length && !d.parts.length && !d.asks.length;
  let quiet = true;
  const say = () => {
    const d = now();
    if (empty(d) && quiet) return;
    quiet = empty(d);
    dispatchEvent(new CustomEvent("craftworks:steps", { detail: d }));
  };
  ctx.every(null, 1000, () => document.hidden || say());
  addEventListener("craftworks:node-standing", say);
  return { now };
}
