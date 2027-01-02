// LIFECYCLES, a service (FOUNDATION.md §1, §3): every process the system runs has its states written down HERE, as
// data — what it may move to, from where, and on what condition — and moves only through `transition`. Nobody keeps
// their own flags: they ask `state`. A move from a state the table does not allow is a `bug` fault; a guard that says
// no is a `refused` one — both thrown, so nothing happens on a wrong assumption. Every move is one health report
// (`lifecycle-<machine>`: from, to, the event and its details), and what each machine ended in rides in the visit.
// THE ONE RECORD (owner 10-14: "it should not be a separate instrument… the structure should support it for all
// processes"): a machine marked `journal` also keeps every move in the account's `journal` table — this device, the
// version, when, the details — read back with `journal(machine, key)` (the account's keys' critical actions, 10-07,
// were a table of their own: `keyevents`, now these moves). A STEP (`to` left out) is a move that keeps the state: a
// thing done, recorded and reported, nothing changed.
//
//   const life = await ctx.require("lifecycle");
//   life.transition("account", "me", "walk", { channel: "present", info: true })
//   life.state("account", "me").s                       // "WALKING"
//   life.procs()  life.putAway(ids)                     // what is running and how it ended (`tasks` says it)
//   life.on("account", (key, to, from, event) => …)
export async function start(ctx) {
  // What the parts share: each puts what it makes on `our`, and takes from it what the ones before it made.
  const our = {};
  const [machines, journalPart] = await Promise.all(["lifecycle-machines", "lifecycle-journal"].map(n => ctx.require(n)));
  const fault = await ctx.require("fault");
  const { Fault, met } = fault;
  Object.assign(our, { repeats });
  machines(our);
  const { accountsOf, names, MACHINES } = our;

  // THE GROUP's STEPS from the one list (`rules::steps::ALL`, the node's names: `core.group_steps`).
  const { glue } = await ctx.require("node");
  for (const [name, quiet] of JSON.parse(glue.group_steps())) {
    MACHINES.group.events[name] ??= { from: "*" };
    if (quiet) MACHINES.group.quiet.push(name);
  }
  journalPart(our);
  const { pending, cameFromLogin, adopt, chosenName, afterReload, carry, flush, clearOldMoves, keepNow, journal } = our;

  const states = new Map(); // `${machine}|${key}` → { s, since, event, detail }
  const listeners = new Map(); // machine → [fn]
  const at = (m, k) => states.get(`${m}|${k}`) ?? { s: MACHINES[m].initial, since: null };

  function state(machine, key) {
    if (!MACHINES[machine]) throw new Fault("bug", `lifecycle: no machine "${machine}"`);
    return at(machine, key);
  }

  // ONE health report per move (never content: a short key, the states, the event's details). (A SAVE by its table: one
  // report for each reason, the rest counted — `health`; each had its own number, so 34 refused were 34 reports. 12-25.)
  // (`name` and `rows` — who asks to join, what a save holds — are the page's and the journal's alone. 12-25.)
  const report = (machine, key, from, to, event, { name: _name, rows: _rows, ...d } = {}) =>
    ctx.background("lifecycle: health", ctx
      .require("health")
      .then(h => h.report({ k: `lifecycle-${machine}`, s: (machine === "save" ? String(key).replace(/#\d+$/, "") : String(key)).slice(0, 12), to: `${from}>${to}`, why: `${event}: ${from} → ${to}${d.why ? ` — ${String(d.why).slice(0, 160)}` : ""}`, d })));

  // THE PROCESSES SHOWN: one per process in progress, and how the last ones ended (`machine|key` → { id, machine, s:
  // "doing" | "done" | "failed", text, why, at, after, detail, about, href }). `craftworks:progress` on every change; the `tasks`
  // service says them in words and the header lists them (owner 12-24: the floating bubble covered the page and named
  // nothing). `href`: the page it was started on. Kept: what failed, until it is put away; of the others the newest 40.
  const procs = new Map();
  const timers = new Map();
  const say = () => dispatchEvent(new CustomEvent("craftworks:progress"));
  const textOf = (t, key, detail) => (typeof t === "function" ? t(key, detail) : t);
  function progressOf(machine, key, from, to, detail) {
    const m = MACHINES[machine];
    if (!m.progress && !m.ended) return;
    const id = `${machine}|${key}`;
    // (Its last stage still under way, and the state said again — an account loaded within it: nothing changed.)
    if (from === to && timers.has(id)) return;
    clearTimeout(timers.get(id));
    timers.delete(id);
    const was = procs.get(id);
    // (Begun again after it ended: a new run, its steps its own.)
    const old = was?.s === "doing" ? was : { ...was, began: Date.now(), steps: [] };
    const put = p => (procs.delete(id), procs.set(id, { id, machine, href: globalThis.location?.hash ?? "", after: 0, detail, ...(p.s === "doing" ? old : was ?? old), why: "", said: "", at: Date.now(), ...p }), prune(), say());
    const now = textOf(m.progress?.[to], key, detail);
    // (A text function may say nothing for this one: a background save.)
    if (now) return put({ s: "doing", text: now, after: m.after ?? 0 });
    const end = m.ended?.[to];
    const text = end && (!end.from || end.from.includes(from)) ? textOf(end.text, key, detail) : null;
    if (text && end.then) {
      put({ s: "doing", text });
      timers.set(id, setTimeout(() => procs.has(id) && put({ s: "done", text: end.then }), end.ms));
    } else if (text) put({ s: "failed", text, why: String(detail.why ?? ""), said: String(detail.said ?? "") });
    else if (was?.s === "doing" && m.kept) put({ s: "done" });
    else if (procs.delete(id)) say();
  }
  function prune() {
    const over = [...procs.values()].filter(p => p.s === "done");
    for (const p of over.slice(0, Math.max(0, over.length - 40))) procs.delete(p.id);
  }
  // WHAT a process is about (a title, a place), for its words: on the page only — a move's detail is reported and kept in
  // the journal, this never is.
  function tellAbout(machine, key, about) {
    const p = procs.get(`${machine}|${key}`);
    if (p) (p.about = { ...p.about, ...about }), say();
  }
  // ITS STEPS, in order (12-25, owner: "can we click on each item to see what is the list of action it does and what wrong
  // with it?"): what a process under way is doing now, in a person's words, said by whoever does it. On the page only.
  function step(machine, key, what) {
    const p = procs.get(`${machine}|${key}`);
    if (p?.s === "doing" && p.steps.at(-1)?.what !== what) p.steps.push({ what, at: Date.now() });
  }
  // Put away (a failure the person has read).
  const putAway = ids => {
    for (const id of ids) procs.delete(id);
    say();
  };

  // ONCE PER CHANGE: `last(machine, key, event, why, move)` — true when this STEP (nothing moved) repeats the last one of
  // the SAME step recorded for its key with the same reason, whatever other steps came between (a check that says three
  // things each pass says each once); a MOVE of the key forgets its steps (after it, each is said again). One rule, for
  // the page's record (`transition`) and the journal across pages (`keep`).
  // (`to`, given — `[device, state]`, the journal's own rule: a MOVE repeating the last move of its key on that device,
  // same event into the same state, is a repeat too; without it, every move is new.)
  function repeats() {
    const said = new Map(); // `${machine}|${key}` → Map(step → why)
    const moved = new Map(); // `${machine}|${key}|${device}` → its last move's `${event}|${state}`
    return (machine, key, event, why, move, to) => {
      const k = `${machine}|${key}`;
      if (move) {
        said.delete(k);
        if (!to) return false;
        const [device, state] = to;
        const mk = `${k}|${device ?? ""}`;
        const was = moved.get(mk);
        moved.set(mk, `${event}|${state}`);
        return was === `${event}|${state}`;
      }
      const steps = said.get(k) ?? new Map();
      if (steps.get(event) === String(why ?? "")) return true;
      said.set(k, steps.set(event, String(why ?? "")));
      return false;
    };
  }
  const lastStep = repeats();
  function transition(machine, key, event, detail = {}) {
    const m = MACHINES[machine];
    if (!m) throw met("lifecycle", new Fault("bug", `lifecycle: no machine "${machine}"`));
    const ev = m.events[event];
    const from = at(machine, key).s;
    if (!ev) throw met("lifecycle", new Fault("bug", `lifecycle: ${machine} has no event "${event}"`, { d: { from } }));
    if (ev.from !== "*" && !ev.from.includes(from))
      throw met("lifecycle", new Fault("bug", `lifecycle: ${machine} ${event} from ${from}`, { message: `${machine}: "${event}" is not allowed from ${from}`, d: { from, event } }));
    // (A guard sees the event's detail and where the key stands — its state and the detail it moved there with.)
    const ok = ev.guard ? ev.guard(detail, at(machine, key)) : true;
    if (ok !== true) throw met("lifecycle", new Fault("refused", `lifecycle: ${machine} ${event} refused`, { message: `${machine}: ${ok}`, d: { from, event } }));
    const to = ev.to ?? from;
    // ONCE PER CHANGE (`repeats`): a STEP — nothing moved — repeating the last of the same step of this key with the
    // same reason is not recorded again; a move of the key between them, or another reason, is.
    if (lastStep(machine, key, event, detail.why, !!ev.to)) return to;
    // (A STEP — no `to` — keeps the detail its state was entered with: what a state SAYS, e.g. a build's accounts, is set
    // only by a move into it. 10-31, k91: a step's detail replaced a build's account list, and it was kept as "cannot
    // say".)
    states.set(`${machine}|${key}`, { s: to, since: Date.now(), event, detail: ev.to ? detail : at(machine, key).detail });
    // (Whose session is open: owed moves are kept, and taken back, as that account's.)
    if (machine === "session" && to === "OPEN" && from !== "OPEN") adopt(detail.did);
    if (machine === "session" && to !== "OPEN") our.owner = null;
    if (m.journal) {
      // (Its ROW named as it is made — `row`: a batch written again after a failure puts the same rows, never a second.)
      const at = Date.now();
      pending.push({ row: `${at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, m: machine, key: String(key), from, to, event, at, v: String(ctx.shaOf?.(machine === "group" ? "keys" : "lifecycle") ?? "").slice(0, 12), ...detail });
      our.flushing ??= setTimeout(flush, 3000);
    }
    if (!m.quiet?.includes(event)) {
      // (WITH ITS WHY — 10-31: a space's keys "refused / unmapped / not placed" for 10 minutes, and no line said why.)
      ctx.log(`lifecycle ${machine}`, { what: `${String(key).slice(0, 12)}: ${from} → ${to} (${event})${detail?.why ? ` — ${String(detail.why).slice(0, 240)}` : ""}` });
      report(machine, key, from, to, event, detail);
    }
    dispatchEvent(new CustomEvent("craftworks:lifecycle", { detail: { machine, key, from, to, event, user: !!detail.user } }));
    progressOf(machine, key, from, to, detail);
    // A finished one-per-change machine (a save HELD) is not kept: the page may make thousands.
    if (m.forget?.includes(to)) states.delete(`${machine}|${key}`);
    for (const f of listeners.get(machine) ?? []) Promise.resolve(f(key, to, from, event, detail)).catch(e => met("lifecycle", e));
    return to;
  }

  our.transition = transition;

  // A JOB: `run()` every `every` ms (and once at the start, after `delay`), only while `needs()` says true; its why-not
  // otherwise (a string: the job is PAUSED with it, and resumes when it holds again). One run at a time; a run that
  // throws is met as a fault and the job goes on. `stop()` ends it for good. The page's jobs, as they stand: `jobs()`.
  const running = new Map();
  // `hidden`: ticks on time in a tab nobody looks at too, by a worker's clock — a page hidden 5 min has its own timers held
  // to one a minute (measured 12-26, Chromium: a 3 s clock at 21, 40, 100 s; the worker's every 3 s).
  function job(name, { every, needs = async () => true, run, delay = 0, hidden = false }) {
    if (running.has(name)) return running.get(name);
    let timer = null;
    let worker = null;
    let stopped = false;
    let ticking = false; // ONE tick at a time (a tick awaits its needs: another must not move the state meanwhile)
    const tick = async () => {
      if (stopped || ticking) return;
      ticking = true;
      try {
        await tickOnce();
      } finally {
        ticking = false;
      }
    };
    const tickOnce = async () => {
      if (at("job", name).s === "RUNNING") return;
      const ok = await Promise.resolve()
        .then(needs)
        .catch(e => `its needs could not be read: ${e?.message ?? e}`);
      if (stopped) return;
      const s = at("job", name).s;
      if (ok !== true) {
        if (s !== "PAUSED") transition("job", name, "pause", { why: String(ok).slice(0, 120) });
        return;
      }
      if (s === "PAUSED") transition("job", name, "resume", {});
      transition("job", name, "run");
      try {
        await run();
      } catch (e) {
        met(`job ${name}`, e);
      } finally {
        if (at("job", name).s === "RUNNING") transition("job", name, "done");
      }
    };
    // (The page's own clock where a browser gives no worker: held back in a hidden tab, never none.)
    const own = () => {
      worker = null;
      if (!stopped) timer ??= setInterval(tick, every);
    };
    const start = () => {
      tick();
      if (!hidden) return own();
      try {
        worker = new Worker(URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${every})`], { type: "text/javascript" })));
        worker.onmessage = tick;
        worker.onerror = own;
      } catch {
        own();
      }
    };
    if (delay) setTimeout(() => !stopped && start(), delay);
    else start();
    const handle = {
      now: tick,
      stop: () => {
        stopped = true;
        clearInterval(timer);
        worker?.terminate();
        transition("job", name, "stop", {});
        running.delete(name);
      },
    };
    running.set(name, handle);
    return handle;
  }
  // DELETE `what` (a kind: "item", "space", "device") through its machine: `fn()` does it; `ends` says how it ends
  // ("hidden" or "gone"). A refusal is recorded with why, and thrown on. `fn` is given `tell({ kind, title, text, space,
  // pub })`: what it is, told before it goes, for the list alone (`tellAbout`).
  // (Its key by the id's END: an item's starts with its account or space, so two of one place were one process — the second
  // of two at once failed as a move not allowed.)
  async function deleting(what, id, fn, ends = "gone") {
    const key = `${what}:${String(id).slice(-24)}`;
    transition("delete", key, "request", { what });
    try {
      const r = await fn(about => tellAbout("delete", key, about));
      transition("delete", key, ends, { what });
      return r;
    } catch (e) {
      tellAbout("delete", key, { why: ctx.say?.(e) });
      transition("delete", key, "refuse", { what, why: String(e?.message ?? e).slice(0, 120) });
      throw e;
    }
  }
  const jobs = () => [...running.keys()].map(n => ({ name: n, s: at("job", n).s }));

  // The move `event` names, only if it changes the state (a state found again each round is not a move).
  const become = (machine, key, event, detail = {}) => {
    const now = state(machine, key).s; // (an unknown machine: the table's bug fault)
    return MACHINES[machine].events[event]?.to === now ? now : transition(machine, key, event, detail);
  };

  const on = (machine, fn) => listeners.set(machine, [...(listeners.get(machine) ?? []), fn]);
  // A JOURNAL LINE once per change (the same rule as a step's, for what is only journaled): `what` logged under `tag`
  // when it differs from the last for `key`. Whether it was.
  const lastLine = new Map();
  const logOnce = (tag, key, what) => {
    if (lastLine.get(`${tag}|${key}`) === what) return false;
    lastLine.set(`${tag}|${key}`, what);
    ctx.log(tag, { what });
    return true;
  };
  // Where every process stands now (for the visit report): `{ machine: { key: state } }`.
  const snapshot = () => {
    const out = {};
    for (const [k, v] of states) {
      const [m, key] = k.split("|");
      (out[m] ??= {})[String(key).slice(0, 12)] = v.s;
    }
    return out;
  };

  // How many of a machine's processes stand in `s` now (a save OWED: what an update waits for).
  const count = (machine, s) => [...states].filter(([k, v]) => k.startsWith(`${machine}|`) && v.s === s).length;
  // (The old moves cleared out of the private items' table: a batch every 10 minutes until there are none.)
  job("journal: old moves cleared", { every: 600e3, delay: 90e3, needs: async () => !!(await (await ctx.require("space")).account()) || "nobody is logged in", run: () => clearOldMoves() });

  // (`accountsOf`: whom a build's state says it holds — the one reading, its guards' too; `names`: whether it names one.)
  return { MACHINES, accountsOf, names, state, count, transition, become, on, logOnce, snapshot, procs: () => [...procs.values()], putAway, step, tellAbout, job, jobs, deleting, journal, keepNow, carry, chosenName, afterReload, cameFromLogin };
}
