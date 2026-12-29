// SENDING, a service: WHAT IS SAVED ON THIS NODE AND NO OTHER HAS SAID IT HAS YET (12-29). A save is gone on with once this
// node holds it (`node.ask` `own`): where another node is silent, the answer comes up to 75 s later. Until then it is held here
// alone, and lost to others should this node go off. So it is counted here, said ("Sending what you saved…", the header's
// list), the browser asks before the page is closed, and it is SENT AGAIN until another node has taken it: by this page, and
// by the next one, of any device of the account (the table `unsent`: a row each, taken away once it is there).
//
//   const sending = await ctx.require("sending");
//   sending.count()          // how many are on their way
//   sending.onChange(fn)
//
// AN ANSWER THAT COMES LATE SAYS NOTHING: freenet answers "kept" too when every node it tried was silent (its own copy
// counts: 0.2.160 and 1.0.0). So one that took SAID_MS or more is sent again, once more, as one not answered.
export const SAID_MS = 25000;
const TRIES = 5;
const KEPT_DAYS = 7;
export async function start(ctx) {
  const node = await ctx.require("node");
  const { core, ask, bytes, WAIT } = node;
  const { Fault, attempt } = await ctx.require("fault");
  const [storage, space, tasks, drafts] = await Promise.all(["storage", "space", "tasks", "drafts"].map(n => ctx.require(n)));
  const owed = new Map(); // id → { noted } — on its way from this page
  const fns = new Set();
  let task = null;
  const words = n => `Sending what you saved to other nodes (${n} ${n === 1 ? "part" : "parts"} left). You can go on; keep this page open.`;
  function tell() {
    if (!owed.size) (task?.drop(), (task = null));
    else if (task) task.update({ what: words(owed.size) });
    else task = tasks.add({ id: "sending", what: words(owed.size) });
    for (const f of fns) f();
  }

  // NOTED, all that came together in one write: a row for each on its way, none for those that are there. (Nobody logged in: this page alone sends it.)
  const table = async () => ((await space.account()) ? storage.table("unsent") : null);
  let noting = null;
  const note = () => (noting ??= setTimeout(() => ((noting = null), ctx.background("sending: noted", noted())), 1000));
  let there = [];
  async function noted() {
    const t = await table();
    if (!t) return;
    const gone = there.splice(0);
    const on = [...owed].filter(([, x]) => !x.noted);
    for (const [, x] of on) x.noted = true;
    await t.settled;
    const has = new Set(t.rows().filter(r => r.value).map(r => r.key));
    const rows = [...on.map(([id]) => [id, JSON.stringify({ at: Date.now() })]), ...gone.filter(id => has.has(id)).map(id => [id, null])];
    try {
      if (rows.length) await t.putRows(rows, false);
    } catch (e) {
      there.push(...gone);
      for (const [, x] of on) x.noted = false;
      throw e;
    }
  }

  // SENT AGAIN as this node holds it, behind every other write, a few at a time (`node.ask` `last`: sent all at once they took
  // the places of what is saved meanwhile, k167). true: another node has it. false: not said in time. null: not held here (nothing to send).
  async function again(id) {
    if (!(await node.whole(id, "what is to be sent again"))) return null;
    const [key, frames] = core.frames_again(bytes(id)) ?? [];
    if (!key) return null;
    const t0 = performance.now();
    const a = await ctx.optional("sending: sent again", ask(frames, x => (x.kind === "put" && x.key === key) || x.kind === "refused", "a write sent again", WAIT.save, null, { last: true }), () => null);
    return a?.kind === "put" && performance.now() - t0 < SAID_MS;
  }
  async function until(id, first) {
    owed.set(id, { noted: false });
    tell();
    note();
    const ok = await ctx.optional("sending: until another has it", (async () => {
      if (await first) return true;
      return attempt("sending", "sending a write again", async () => {
        const said = await again(id);
        if (said === false) throw new Fault("transient", "sending a write again", { message: `${id.slice(0, 8)}: no other node has said it has it` });
        return said;
      }, { policy: { transient: { tries: TRIES, wait: n => 30000 * 2 ** n, report: "never" } } });
    })(), () => false);
    if (!ok && !owed.get(id).noted) await ctx.optional("sending: noted", noted(), () => null);
    owed.delete(id);
    if (ok) there.push(id);
    // (Not taken in all these tries: its row stays, for the next page.)
    else ctx.log("sending", { what: `${id.slice(0, 8)}: no other node has taken it yet: the next page sends it again` });
    if (ok) note();
    tell();
    return ok;
  }
  node.onItsWay(({ id, answer }) => {
    if (owed.has(id)) return;
    const t0 = performance.now() - WAIT.own; // (sent that long ago)
    const first = answer.then(a => a.kind === "put" && performance.now() - t0 < SAID_MS);
    ctx.background("sending: a write", until(id, ctx.optional("sending: its first answer", first, () => false)));
  });
  // (Closed now, what only this node has waits for the next page.)
  drafts.holds(() => owed.size > 0);
  addEventListener("beforeunload", e => owed.size && (e.preventDefault(), (e.returnValue = "What you saved is still being sent to other nodes.")));

  // WHAT AN EARLIER PAGE LEFT: sent again, four at a time, each row away once it is there. (One noted in the last two minutes
  // may be another open page's: later. Held by no node any more after KEPT_DAYS: let go.)
  let busy = false;
  async function left() {
    const t = await table();
    if (!t || busy) return;
    busy = true;
    try {
      await t.settled;
      const at = r => { try { return JSON.parse(r.value).at; } catch { return 0; } };
      const due = t.rows().filter(r => r.value && !owed.has(r.key) && Date.now() - at(r) > 120000);
      if (due.length) ctx.log("sending", { what: `${due.length} write(s) an earlier page left: sent again` });
      const old = [];
      const one = async () => {
        for (let r; (r = due.shift()); ) {
          const said = await ctx.optional("sending: what was left", again(r.key), () => false);
          if (said || (said === null && Date.now() - at(r) > KEPT_DAYS * 864e5)) old.push(r.key);
        }
      };
      await Promise.all([one(), one(), one(), one()]);
      if (old.length) await t.putRows(old.map(k => [k, null]), false);
      if (old.length) ctx.log("sending", { what: `${old.length} of them taken by another node` });
    } finally {
      busy = false;
    }
  }
  (await ctx.require("lifecycle")).job("sending", { every: 60000, delay: 15000, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => left() });
  return { count: () => owed.size, onChange: f => (fns.add(f), () => fns.delete(f)) };
}
