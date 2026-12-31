// SENDING, a service: WHAT IS SAVED ON THIS NODE AND NO OTHER HAS SAID IT HAS YET (12-29). A save is gone on with once this
// node holds it (`node.ask` `own`): where another node is silent, the answer comes up to 75 s later. Until then it is held here
// alone, and lost to others should this node go off. So it is counted here, NOTED for the next page, and SENT AGAIN until another node has taken it, a FEW at a time
// (all neighbours silent, k167: hundreds of pieces sent five times each): while nobody takes one, only a few are tried, with one
// growing pause for all, TRIES times by this page; then once after each of PAUSES by whichever page of the account is open (the
// table `unsent`: a row each, taken away once it is there). After the last, four days on, it stays on this node, and that is said, with "Try again".
// ONLY WHAT IS NOT NOTED YET NEEDS THIS PAGE: said in the header's list after UNNOTED_MS, and the browser asks before the page is
// closed. (12-30, the owner: "still on going even after all websites are published": a line for hours, of work the next page goes on with.)
//
//   const sending = await ctx.require("sending");
//   sending.count()          // how many are on their way
//   sending.onChange(fn)
//
// AN ANSWER THAT COMES LATE SAYS NOTHING: freenet answers "kept" too when every node it tried was silent (its own copy
// counts: 0.2.160 and 1.0.0). So one that took SAID_MS or more is sent again, once more, as one not answered.
export const SAID_MS = 25000;
const UNNOTED_MS = 60000;
// THE NOTES ONE SAVE AT A TIME (12-31, live: a node that answered nothing for half an hour, 95 saves of `unsent` waiting in one page, a
// new one each second, each more for it to do): the next waits for the last one's answer, this long at most. A save of them with no
// answer for STUCK_MS: the line says that the node is slow.
const NOTE_MS = 120000;
const STUCK_MS = 180000;
// HELD BY THE PAGE TOO until another node has it (12-31): Freenet 1.0.x deletes new items nobody follows on a node that is full or
// busy, so one that only this node had was in no node at all, and the table's root named it. Then it is sent from here. At most
// this many bytes, the newest left out past it (a large file's pieces: 8 of each 24 may go).
const HELD_MAX = 48 * 1024 * 1024;
const FEW = 4;
const TRIES = 5; // rounds in a row that nobody took anything of
const KEPT_DAYS = 7;
const PAUSES = [2 * 60e3, 10 * 60e3, 36e5, 6 * 36e5, 24 * 36e5, 72 * 36e5]; // before each later round, the last the last
export async function start(ctx) {
  const node = await ctx.require("node");
  const { core, ask, bytes, WAIT } = node;
  const { Fault, attempt } = await ctx.require("fault");
  const [storage, space, tasks, drafts] = await Promise.all(["storage", "space", "tasks", "drafts"].map(n => ctx.require(n)));
  const held = new Map(); // id → its frames, as first sent
  let heldBytes = 0;
  const sizeOf = frames => frames.reduce((n, f) => n + (f.byteLength ?? 0), 0);
  const hold = (id, frames) => frames && !held.has(id) && heldBytes + sizeOf(frames) <= HELD_MAX && (held.set(id, frames), (heldBytes += sizeOf(frames)));
  const letGo = id => held.has(id) && ((heldBytes -= sizeOf(held.get(id))), held.delete(id));
  const owed = new Map(); // id → { noted, safe, long } — on its way from this page; `safe`: its row is written; `long`: UNNOTED_MS without one
  const fns = new Set();
  let task = null;
  let stuck = 0; // saves of the notes unanswered for STUCK_MS
  const words = n => (stuck ? `Your node is very slow to answer. ${n} ${n === 1 ? "part" : "parts"} of what you saved ${n === 1 ? "waits" : "wait"} for it. Keep this page open.` : `Sending what you saved to other nodes (${n} ${n === 1 ? "part" : "parts"} left). You can go on; keep this page open.`);
  const needs = () => [...owed.values()].filter(x => !x.safe);
  function tell() {
    const n = needs().filter(x => x.long).length;
    if (!n) (task?.drop(), (task = null));
    else if (task) task.update({ what: words(n) });
    else task = tasks.add({ id: "sending", what: words(n) });
    for (const f of fns) f();
  }

  // NOTED, all that came together in one write: a row for each on its way, none for those that are there. (Nobody logged in: this page alone sends it.)
  const table = async () => ((await space.account()) ? storage.table("unsent") : null);
  let noting = null;
  let last = Promise.resolve();
  const note = () => (noting ??= setTimeout(async () => {
    await Promise.race([last, new Promise(r => setTimeout(r, NOTE_MS))]);
    noting = null;
    ctx.background("sending: noted", (last = noted()));
    last = last.catch(() => null);
  }, 1000));
  let there = [];
  async function noted() {
    const t = await table();
    if (!t) return;
    const gone = there.splice(0);
    const on = [...owed].filter(([, x]) => !x.noted);
    for (const [, x] of on) x.noted = true;
    await t.settled;
    const has = new Set(t.rows().filter(r => r.value).map(r => r.key));
    const rows = [...on.map(([id]) => [id, JSON.stringify({ since: Date.now(), next: Date.now() + PAUSES[0], n: 0 })]), ...gone.filter(id => has.has(id)).map(id => [id, null])];
    let slow = false;
    const timer = setTimeout(() => ((slow = true), stuck++, tell()), STUCK_MS);
    try {
      if (rows.length) await t.putRows(rows, false);
      for (const [, x] of on) x.safe = true;
      tell();
    } catch (e) {
      there.push(...gone);
      for (const [, x] of on) x.noted = false;
      throw e;
    } finally {
      clearTimeout(timer);
      if (slow) stuck--, tell();
    }
  }

  // SENT AGAIN as this node holds it, behind every other write, a few at a time (`node.ask` `last`: sent all at once they took
  // the places of what is saved meanwhile, k167). true: another node has it. false: not said in time. null: held neither here nor by this page (nothing to send).
  const isPut = (x, id) => node.hex(node.glue.CraftworksCore.id_bytes(x.key)) === id;
  async function again(id) {
    const whole = await node.whole(id, "what is to be sent again");
    let [key, frames] = (whole && core.frames_again(bytes(id))) || [];
    if (!key && held.has(id)) {
      frames = held.get(id);
      ctx.log("sending", { what: `${id.slice(0, 8)}: no longer on this node: sent from this page` });
    }
    if (!frames) return null;
    // (Timed from when it is SENT, never while it waits its turn in this page: 12-30, live, beside other uploads each piece taken in a
    // second read as "late" and was sent again, 4 at a time, for as long as the page was open.)
    let t0 = performance.now();
    const a = await ctx.optional("sending: sent again", ask(frames, x => (x.kind === "put" && (key ? x.key === key : isPut(x, id))) || x.kind === "refused", "a write sent again", WAIT.save, null, { last: true, begun: () => (t0 = performance.now()) }), () => null);
    return a?.kind === "put" && performance.now() - t0 < SAID_MS;
  }
  // ROUNDS of FEW until the `queue` ({ id, done }) is empty, or `tries` of them in a row were for nothing: the rest is not taken
  // (`false`). `back`: one not taken goes to the end of the queue, else it is done with.
  async function rounds(queue, tries, wait, back) {
    const round = async () => {
      const now = queue.splice(0, FEW);
      const got = await Promise.all(now.map(x => ctx.optional("sending: a round", again(x.id), () => false)));
      now.forEach((x, i) => (got[i] === false && back ? queue.push(x) : x.done(got[i])));
      if (now.length && got.every(x => x === false)) throw new Fault("transient", "sending again", { message: `no other node took any of ${now.length}, ${queue.length} left` });
    };
    while (queue.length)
      await ctx.optional("sending: rounds", attempt("sending", "sending again", round, { policy: { transient: { tries, wait, report: "never" } } }), () => queue.splice(0).forEach(x => x.done(false)));
  }
  const mine = [];
  let going = false;
  async function until(id, first) {
    const it = { noted: false, safe: false, long: false };
    owed.set(id, it);
    setTimeout(() => ((it.long = true), tell()), UNNOTED_MS);
    tell();
    note();
    const ok = await ctx.optional("sending: until another has it", (async () => {
      if (await first) return true;
      const p = new Promise(done => mine.push({ id, done }));
      if (!going) (going = true), ctx.background("sending: sent again", rounds(mine, TRIES, n => 30000 * 2 ** n, true).finally(() => (going = false)));
      return p;
    })(), () => false);
    if (!ok && !owed.get(id).noted) await ctx.optional("sending: noted", noted(), () => null);
    owed.delete(id);
    if (ok) there.push(id), letGo(id);
    // (Not taken in all these tries: its row stays, for a later round.)
    else ctx.log("sending", { what: `${id.slice(0, 8)}: no other node has taken it yet: sent again later` });
    if (ok) note();
    tell();
    return ok;
  }
  node.onItsWay(({ id, frames, answer }) => {
    if (owed.has(id)) return;
    hold(id, frames);
    const t0 = performance.now() - WAIT.own; // (sent that long ago)
    const first = answer.then(a => a.kind === "put" && performance.now() - t0 < SAID_MS);
    ctx.background("sending: a write", until(id, ctx.optional("sending: its first answer", first, () => false)));
  });
  // (Closed now, what only this node has waits for the next page.)
  drafts.holds(() => needs().length > 0);
  addEventListener("beforeunload", e => needs().length && (e.preventDefault(), (e.returnValue = "What you saved is still being sent to other nodes.")));

  // WHAT AN EARLIER PAGE LEFT, or this one gave up: once more after each of PAUSES, then no more, and said. Each round is NOTED
  // before it is sent (`n`, `next`), so that of many pages open one sends it. (Not held by this node: another device's to send;
  // let go after KEPT_DAYS.)
  let busy = false;
  async function left() {
    const t = await table();
    if (!t || busy) return;
    busy = true;
    try {
      await t.settled;
      const said = r => { try { return JSON.parse(r.value); } catch { return {}; } };
      const due = t.rows().filter(r => r.value && !owed.has(r.key)).map(r => ({ id: r.key, n: 0, since: 0, next: 0, ...said(r) })).filter(x => x.next <= Date.now());
      if (!due.length) return;
      ctx.log("sending", { what: `${due.length} write(s) an earlier page left: sent again` });
      await t.putRows(due.map(x => [x.id, JSON.stringify({ since: x.since, next: Date.now() + (PAUSES[x.n + 1] ?? PAUSES.at(-1)), n: x.n + 1 })]), false);
      const all = Promise.all(due.map(x => new Promise(done => (x.done = ok => done([x, ok])))));
      await rounds([...due], 3, () => 1000, false);
      const got = await all;
      const over = got.filter(([x, ok]) => ok === false && x.n + 1 >= PAUSES.length).map(([x]) => x.id);
      const gone = got.filter(([x, ok]) => ok || (ok === null && x.since + KEPT_DAYS * 864e5 < Date.now())).map(([x]) => x.id);
      gone.forEach(letGo);
      if (gone.length + over.length) await t.putRows([...gone, ...over].map(id => [id, null]), false);
      if (gone.length) ctx.log("sending", { what: `${gone.length} of them taken by another node` });
      if (over.length) sayOver(over);
    } finally {
      busy = false;
    }
  }
  // THE LAST TRY OVER: said once, and theirs to try again.
  function sayOver(ids) {
    const retry = async () => { for (const id of ids) ctx.background("sending: tried again", until(id, Promise.resolve(false))); };
    tasks.add({ id: "sending-over", what: "Sending what you saved to other nodes" }).fail("It is saved on your own node, and no other node has answered for days. Others may not see it while your node is off.", { what: `Not sent to other nodes: ${ids.length} ${ids.length === 1 ? "part" : "parts"} of what you saved`, retry });
  }
  (await ctx.require("lifecycle")).job("sending", { every: 60000, delay: 15000, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => left() });
  return { count: () => owed.size, onChange: f => (fns.add(f), () => fns.delete(f)) };
}
