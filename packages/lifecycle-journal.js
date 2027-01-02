// THE JOURNAL, a part of `lifecycle` (packages/lifecycle.js): the moves of the machines marked `journal`, kept in the
// account's tables of their day, carried over the login's reload, and read back.
export const start = async ctx => our => {
  const { repeats } = our;

  // THE JOURNAL: moves of `journal` machines, batched — APPENDED to the account's table of their DAY (`moves-<yyyymmdd>`),
  // never removed: a rolling window (each move a row put and the oldest removed) cost 2.4× the tree blocks and 2.85× the
  // bytes of appending alone (`data`'s journal_cost, 10-20: "putting journal's tree" was 4 h of waits in a day's
  // reports). Read: today's and yesterday's. At most DAY_CAP a day (past it, said once and not kept).
  // ITS OWN TABLES: until 10-20 it wrote into `journal` — the PRIVATE ITEMS' table (`items`): its pruning to the newest
  // 500 rows would have removed a person's oldest private items past 500, and its rows grew their every flush.
  const DAY_CAP = 3000;
  const dayOf = ms => new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
  const movesOf = async day => (await ctx.require("storage")).table(`moves-${day}`);
  let capSaid = null;
  const pending = [];
  our.flushing = null;
  // THE JOURNAL's ONE WRITE AT A TIME (`flush`): a batch taken out of `pending` is in flight until `keep` settles, and
  // the next flush waits for it — so `keepNow` (which awaits `flush`) never says "kept" while an earlier batch is still
  // being written. (12-12, gate on d547f8c: the 30 s retry took B's backlog — its login's `retired` among it — out of
  // `pending` at 21:51:07.31; the unlock's `keepNow` at 21:51:07.99 flushed only the 3 moves after it, saw `pending`
  // empty and said kept; the login reloaded the page at 21:51:09.05 with the backlog never written.)
  let writing = Promise.resolve();
  // ACROSS THE LOGIN's RELOAD the moves owed are CARRIED, never waited for (12-25, the owner's login: 60 s of its 181
  // were spent asking again whether they were kept). The page has no store (sandboxed: sessionStorage throws, 11-25), but
  // its frame keeps its NAME through a reload: read and emptied as this page starts, and taken only by the session of the
  // account they are of. No secret is ever in it. A page closed before they are written loses the record alone: what
  // they recorded is done, or is done again by the next login.
  const CARRY = "craftworks:carried:";
  let inFlight = [];
  let carried = null;
  if (String(globalThis.name ?? "").startsWith(CARRY)) {
    try {
      carried = JSON.parse(globalThis.name.slice(CARRY.length));
    } catch {}
    globalThis.name = "";
  }
  const cameFromLogin = !!carried;
  our.owner = null; // the DID of the session open now (`session` machine, its "open" move)
  function adopt(did) {
    our.owner = did ?? null;
    const c = carried;
    carried = null;
    if (!our.owner || c?.did !== our.owner) return;
    called ??= c.called ?? null;
    if (c.after?.length) setTimeout(() => c.after.forEach(x => our.transition(...x)));
    if (!c.moves?.length) return;
    pending.unshift(...c.moves);
    ctx.log("lifecycle", { what: `${c.moves.length} move(s) carried over the login's reload` });
    our.flushing ??= setTimeout(flush, 3000);
  }
  // THE NAME CHOSEN AT SIGN-UP (public: it goes on their card), the same way: `login` gives it, `header` puts it on the
  // card once the account is open, and gives it up (null) when it is there.
  let called = null;
  const chosenName = (...given) => (given.length && (called = given[0] || null), called);
  // A MOVE SAID BY THE PAGE AFTER that reload (`afterReload(machine, key, event, detail)`): its health record is sent by a page that
  // stays, where one sent just before the reload was lost with the page (1-02).
  const after = [];
  const afterReload = (...move) => void after.push(move);
  // …named just before that reload (`login`).
  function carry() {
    if (our.owner) globalThis.name = CARRY + JSON.stringify({ did: our.owner, moves: [...inFlight, ...pending], ...(after.length ? { after } : {}), ...(called ? { called } : {}) });
  }
  function flush() {
    our.flushing = null;
    const run = writing.then(async () => {
      const batch = (inFlight = pending.splice(0));
      if (!batch.length) return;
      try {
        await keep(batch);
        retryMs = 3000;
      } catch (e) {
        // NOT KEPT YET is never DROPPED: the batch goes back in front, tried again (3 s, doubling to 30 s) — 10-31, gate: a
        // write refused while the account's keys came in step dropped 109 moves, a retirement among them. (Restored 11-01:
        // left to the next flush trigger, a login's retirement was never written — release100, gate 1.)
        pending.unshift(...batch);
        ctx.log("lifecycle", { what: `${batch.length} move(s) not kept in the journal yet (tried again in ${retryMs / 1000} s): ${e?.message ?? e}` });
        our.flushing ??= setTimeout(flush, retryMs);
        retryMs = Math.min(retryMs * 2, 30000);
      } finally {
        inFlight = [];
      }
    });
    writing = run;
    return run;
  }
  let retryMs = 3000;
  async function keep(batch) {
    // (`device`: which of the account's devices made the move — never a move's own fields, e.g. a decider's `by`.)
    const device = await thisDevice();
    for (const day of new Set(batch.map(e => dayOf(e.at)))) {
      const t = await movesOf(day);
      const room = DAY_CAP - t.rows().length;
      const these = batch.filter(e => dayOf(e.at) === day);
      if (room < these.length && capSaid !== day) (capSaid = day), ctx.log("lifecycle", { what: `the journal of ${day} is full (${DAY_CAP} moves): later moves not kept` });
      // (A BACKGROUND write, never the person's save — said so: a click while it ran made it look like theirs, and its
      // refusal was shown as "Not saved", 10-20.)
      // ONCE PER CHANGE ACROSS PAGES: a STEP (nothing moved) the same as the last one recorded for its key — by any page
      // of this account, any load — is not written again (10-22: a refused key tree re-recorded by every page load,
      // dozens an hour, identical).
      // (The SAME rule as `transition`'s, `repeats`: per machine, key AND step — 11-05, v457: a space's key check said
      // keys-unmapped, keys-refused and keys-waiting each pass, identical; a rule keyed by the last step of the key
      // alone saw each one follow a different one, and wrote all three every ~3 s — 237 moves in 25 minutes.)
      // ONCE PER KEY'S STATE: a MOVE into the state the journal last recorded this key in ON THIS DEVICE, by the same
      // event, is recorded already — a page loaded again starts each machine afresh and walks into the same states
      // (12-23, gate on 67d5390: every page load moved 159 builds never on this node UNKNOWN → ABSENT, 160 of a login's
      // 167 moves). Another device's move is its own: recorded.
      const last = repeats();
      for (const r of [...t.rows()].filter(r => r.value).sort((a, b) => (a.key < b.key ? -1 : 1))) {
        try {
          const x = JSON.parse(r.value);
          last(x.m, x.key, x.event, x.why, x.from !== x.to, [x.device, x.to]);
        } catch {}
      }
      const fresh = these.filter(e => !last(e.m, e.key, e.event, e.why, e.from !== e.to, [device, e.to]));
      // ONE WRITE for the batch (`putRows`: as many rows a step as the tail takes) — never a step a move: a login's
      // moves one step each outran the unlock's bound (12-23, gate on 67d5390: 167 steps, 63 s; the reload lost the
      // retirement).
      const rows = fresh.slice(0, Math.max(0, room)).map(({ row, ...e }) => [row ?? `${e.at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, JSON.stringify({ ...e, device })]);
      if (rows.length) await t.putRows(rows, false);
      // (What was kept, said — 10-31, gate93-2: a retirement missing from the journal and nothing said where it went.)
      ctx.log("lifecycle", { what: `${Math.min(fresh.length, Math.max(0, room))} move(s) kept in the journal of ${day} (${these.length - fresh.length} repeated steps skipped): ${[...new Set(fresh.map(e => `${e.m}:${e.event}`))].slice(0, 12).join(", ")}` });
    }
  }
  // THE OLD MOVES out of the private items' table (`journal`, before 10-20): only rows shaped as a move (its machine,
  // event and time — never an item's), 64 a visit, so the private table holds private items alone again.
  async function clearOldMoves() {
    const t = await (await ctx.require("storage")).table("journal");
    await t.settled;
    const isMove = r => {
      try {
        const v = JSON.parse(r.value);
        return typeof v?.m === "string" && typeof v?.event === "string" && typeof v?.at === "number" && v.kind === undefined;
      } catch {
        return false;
      }
    };
    const old = t.rows().filter(r => r.value && isMove(r)).slice(0, 64);
    for (const r of old) await t.remove(r.key, false);
    return old.length;
  }
  // THE JOURNAL WRITTEN NOW (not 3 s later): before what starts the session again (`auth.restart`). (A login carries what
  // is owed over its reload instead: `carry`.)
  // `true` once nothing is owed (the moves kept), else false — the caller decides whether to wait on it.
  // (After every batch before it — `writing`: one in flight is waited for, never counted as kept. Bounded, `KEEP_WAIT_MS`:
  // a write that does not settle says "not kept yet" and the caller decides.)
  const KEEP_WAIT_MS = 20000;
  async function keepNow() {
    clearTimeout(our.flushing);
    our.flushing = null;
    let timer;
    const settled = await Promise.race([flush().then(() => true), new Promise(r => (timer = setTimeout(() => r(false), KEEP_WAIT_MS)))]);
    clearTimeout(timer);
    return settled && pending.length === 0;
  }
  // The journal's moves (`machine`; `key`: one process's), oldest first.
  // `fresh`: the table read again from the network first (a guard deciding by it — never a short read).
  async function journal(machine = null, key = null, { fresh = false } = {}) {
    const now = Date.now();
    const ts = await Promise.all([dayOf(now - 86400e3), dayOf(now)].map(movesOf));
    await Promise.all(ts.map(t => t.settled));
    if (fresh) await Promise.all(ts.map(t => t.reread?.()));
    return ts
      .flatMap(t => t.rows())
      .filter(r => r.value)
      .map(r => {
        try {
          return JSON.parse(r.value);
        } catch {
          return null;
        }
      })
      // …and the moves not written yet (they are flushed a few seconds after): this device's own, as it made them.
      .concat(await pendingMoves())
      .filter(e => e && (!machine || e.m === machine) && (!key || e.key === key))
      .sort((a, b) => a.at - b.at);
  }
  // THIS DEVICE (its member key, the first 16 hex): what a journal row names as the one that made a move.
  async function thisDevice() {
    return String((await ctx.optional("lifecycle: auth.check", (await ctx.require("auth")).check(), () => null))?.member ?? "").slice(0, 16);
  }
  async function pendingMoves() {
    const device = await thisDevice();
    return pending.map(e => ({ ...e, device }));
  }

  Object.assign(our, { pending, cameFromLogin, adopt, chosenName, afterReload, carry, flush, clearOldMoves, keepNow, journal });
};
