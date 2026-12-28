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
  const fault = await ctx.require("fault");
  const { Fault, met } = fault;

  // THE MACHINES. `events`: event → { from: [states] | "*", to, guard?(detail) → true | why-not }.
  // PROGRESS, the ONE way a running process shows on the page (owner 10-13: "can the progress bar become one
  // implementation and standard for all lifecycle?"): `progress: { STATE: text | (key, detail) => text }` — said while
  // the process is in that state; `after` (ms): only once it has lasted that long (a quick step never flickers);
  // `ended: { STATE: { text } }` — it FAILED, with this said until it is put away; `{ text, ms, then }` — still working for
  // `ms` more, then done with `then` said; `kept`: a finished one stays on the list, in
  // `tasks`' words for it done (its text is the one it was under way with). The list: `procs()`, said by `tasks`.
  // A BUILD's accounts as its state says them (`build` machine): the list, or null when it cannot say whom it holds.
const accountsOf = at => (at.s === "LISTS" || at.s === "UNREGISTERED" || at.s === "RETIRED" ? at.detail?.accounts ?? null : null);
const names = (at, did) => !!did && Array.isArray(accountsOf(at)) && accountsOf(at).includes(did);
const pinMay = (at, did) => !Array.isArray(accountsOf(at)) || names(at, did);
const MACHINES = {
    // THE SESSION (who this page is for). OPEN_KEYLESS: logged in, but the account's keys did not come — it must not
    // write to the card, key packages, welcomes or asks (gated from phase 4), and says "keys not recovered".
    session: {
      initial: "GUEST",
      events: {
        open: { from: ["GUEST", "LOCKED", "OPEN", "OPEN_KEYLESS", "REMOVED"], to: "OPEN" },
        keyless: { from: ["GUEST", "LOCKED", "OPEN", "OPEN_KEYLESS"], to: "OPEN_KEYLESS" },
        lock: { from: "*", to: "LOCKED" },
        removed: { from: "*", to: "REMOVED" },
      },
    },
    // THIS RELEASE's LOGIN BUILD on this node, as the page waits for it (`identity`): BUSY — it has not answered for a few
    // seconds (waiting on the network, or being compiled); the page waits, and opens by itself.
    "login-build": {
      initial: "READY",
      progress: { BUSY: "Your node is still busy with your login. This page will open by itself, so there is no need to reload it." },
      events: { busy: { from: ["READY"], to: "BUSY" }, ready: { from: ["BUSY"], to: "READY" } },
      quiet: ["busy", "ready"],
    },
    // THE ACCOUNT's KEYS THIS DEVICE WAITS FOR (`keys.writable`): LOST — its key channel is nowhere on the network, and
    // comes back from another device's copy; UNLISTED — this device was never added to the account.
    "account-keys": {
      initial: "READY",
      progress: {
        LOST: "Waiting for your account's keys. They can't be found on the network right now. Open Craftworks on another device where you're logged in, and leave it open for a few minutes.",
        UNLISTED: "This device was not fully added to your account. Log out, then log in again with your recovery words.",
      },
      events: {
        lost: { from: ["READY", "UNLISTED"], to: "LOST" },
        unlisted: { from: ["READY", "LOST"], to: "UNLISTED" },
        ready: { from: ["LOST", "UNLISTED"], to: "READY" },
      },
    },
    // THE ACCOUNT'S KEY GROUP, on this device. Only a REGISTRATION makes a group, and only where the node answered the
    // account's channel is not there; a words login walks the channel's history and joins.
    account: {
      initial: "NONE",
      journal: true,
      progress: {
        CONFIRMING_CHANNEL: "Recovering your account (1 of 4): finding your account's keys…",
        WALKING: "Recovering your account (2 of 4): opening your keys…",
        JOINING: "Recovering your account (3 of 4): adding this device…",
        CREATING: "Setting up your account's keys…",
      },
      ended: {
        MEMBER: { from: ["WALKING", "JOINING", "CREATING"], text: "Recovering your account (4 of 4): opening your spaces and tables — keep this page open a minute", ms: 90000, then: "Your account is ready on this device" },
        JOIN_FAILED: { text: "Recovery stopped — try the recovery words again" },
      },
      events: {
        login: { from: "*", to: "CONFIRMING_CHANNEL" },
        walk: {
          from: ["CONFIRMING_CHANNEL"],
          to: "WALKING",
          // (K8.6: a words login opens the generations' escrows the channel holds, then writes its credential — no group
          // joined, so nothing it reads can make a second one.)
          guard: d => !d.fresh || "only a words login opens the account's escrows",
        },
        create: {
          from: ["CONFIRMING_CHANNEL"],
          to: "CREATING",
          // (…and only on a channel ANSWERED ABSENT — R1, as the comment above says; 11-01 audit: the guard checked `fresh`
          // alone, so a registration meeting a channel present or not decided made a second group.)
          guard: d => (!d.fresh ? "only a registration credentials a new account's first device" : d.channel !== "absent" ? `the account's channel is ${d.channel ?? "not read"}, not absent: nothing is made over it` : true),
        },
        join: { from: ["WALKING"], to: "JOINING" },
        joined: { from: ["JOINING"], to: "MEMBER" },
        made: { from: ["CREATING"], to: "MEMBER" },
        fail: { from: ["CONFIRMING_CHANNEL", "WALKING", "JOINING", "CREATING"], to: "JOIN_FAILED" },
        loaded: { from: ["NONE", "MEMBER", "JOIN_FAILED"], to: "MEMBER" },
        removed: { from: "*", to: "REMOVED" },
      },
    },
    // A GROUP (a space's, on this device — FOUNDATION §3 `group`): where its keys stand as upkeep finds it each round —
    // HELD (current, on the owner's branch), BEHIND, OFF_BRANCH, NOT_HELD, UNREADABLE, STUCK (behind its own commit),
    // REMOVED — and every STEP its keys take (an entry by itself, a commit and why, one skipped by the list check, a
    // log written or mended, history handed), each kept and reported: what moved an epoch is never unknown.
    group: {
      initial: "UNKNOWN",
      journal: true,
      // Steps that are routine (still kept in the journal): not each a health report.
      quiet: [], // (the steps' own: below)
      events: {
        // (K8.6 — the space's BeeKEM tree: this device placed in it, or not; put out. MLS's ahead / behind / off-branch /
        // stuck-own-commit gone with MLS, 11-01.)
        held: { from: "*", to: "HELD" },
        "not-held": { from: "*", to: "NOT_HELD" },
        unreadable: { from: "*", to: "UNREADABLE" },
        removed: { from: "*", to: "REMOVED" },
        // THE STEPS (a thing done, nothing changed): the one list, page and node (`rules::steps`) — added below.
      },
    },
    // A REQUEST TO JOIN (owner 10-17: "requests are not hanging"), keyed by the space: asked; then CANCELLED by the asker,
    // REJECTED by one who may invite, or MEMBER — let in, or in by a code, the open door or a level, entered by itself.
    // Every move reported.
    join: {
      initial: "NONE",
      journal: true,
      events: {
        ask: { from: "*", to: "REQUESTED" },
        cancelled: { from: "*", to: "CANCELLED" },
        rejected: { from: "*", to: "REJECTED" },
        joined: { from: "*", to: "MEMBER" },
      },
    },
    // AN OPEN APP (a body component): opening → open → closed, or failed (reported; the rest are quiet — they ride in
    // the visit's snapshot).
    app: {
      initial: "CLOSED",
      progress: { OPENING: key => `Opening ${key}…` },
      after: 4000,
      quiet: ["opening", "open", "closed"],
      events: {
        opening: { from: "*", to: "OPENING" },
        open: { from: ["OPENING"], to: "OPEN" },
        failed: { from: "*", to: "FAILED" },
        closed: { from: "*", to: "CLOSED" },
      },
    },
    // A DELETE (an item, a space left, a device removed): one path — asked, then HIDDEN (still on the network, no
    // longer shown: a tail can hide, not erase) or GONE (forgotten), or REFUSED with why.
    delete: {
      initial: "NONE",
      journal: true,
      progress: { REQUESTED: (_, d) => `Deleting${d?.what ? ` ${String(d.what).slice(0, 40)}` : ""}…` },
      ended: { REFUSED: { text: (_, d) => `Not deleted${d?.what ? `: ${String(d.what).slice(0, 40)}` : ""}` } },
      kept: true,
      events: {
        request: { from: "*", to: "REQUESTED" },
        hidden: { from: ["REQUESTED"], to: "HIDDEN" },
        gone: { from: ["REQUESTED"], to: "GONE" },
        refuse: { from: ["REQUESTED"], to: "REFUSED" },
      },
    },
    // A SAVE (FOUNDATION §3 `save`, one per change): OWED while it is on its way, HELD once the network took it, REFUSED
    // with its fault. THE ONE PLACE "Saving…" and "Not saved" are said (the header's tasks) — for the person's own saves (`user`);
    // background writes (drafts, records, upkeep) move it quietly. A refusal is reported; a save held is forgotten.
    // `owed()`: what an update waits for (page `UPDATING`).
    save: {
      initial: "NONE",
      quiet: ["owe", "held"],
      after: 600,
      kept: true,
      progress: { OWED: (_, d) => (d?.user ? "Saving…" : null) },
      ended: { REFUSED: { text: (_, d) => (d?.user ? `Not saved: ${String(d.why ?? "").slice(0, 100)}` : null) } },
      forget: ["HELD"],
      events: {
        owe: { from: "*", to: "OWED" },
        held: { from: ["OWED"], to: "HELD" },
        refuse: { from: ["OWED"], to: "REFUSED" },
      },
    },
    // THE PAGE (FOUNDATION §3 `page`): no shutdown state — closed at any time. RESUMING puts back what the last page
    // left (drafts); HIDDEN sends what is owed; UPDATING (a newer version) waits for `save` to owe nothing.
    page: {
      initial: "BOOTING",
      quiet: ["resume", "run", "hide", "update"],
      events: {
        resume: { from: ["BOOTING"], to: "RESUMING" },
        run: { from: ["BOOTING", "RESUMING", "HIDDEN", "RUNNING"], to: "RUNNING" },
        hide: { from: ["RUNNING", "RESUMING"], to: "HIDDEN" },
        update: { from: "*", to: "UPDATING" },
      },
    },
    // AN EARLIER IDENTITY BUILD on this node, as a login finds it (`auth`): RETIRED (its upkeep stopped; what it held
    // of this account's keys gathered here — each a step), SILENT (not answering yet: asked again), NOT_HERE (this
    // node never ran it: quiet, kept in the journal), STOPPED (it answered, and holds no member on this PIN: the walk
    // ends there). 10-18: which builds a login retired was in no report.
    build: {
      // FOUNDATION §3 "Earlier builds on a node": every walk over earlier builds (the login's list, its PIN walk, the
      // retirement walk, the sweep) moves this machine and acts only as it allows. A move's detail `accounts`: the
      // build's DIDs, or null — it cannot say whom it holds.
      initial: "UNKNOWN",
      journal: true,
      quiet: ["lists", "cannot-say", "absent", "kept", "pin"],
      events: {
        // ITS ANSWER (asked whom it holds).
        lists: { from: ["UNKNOWN", "LISTS", "SILENT"], to: "LISTS" },
        "cannot-say": { from: ["UNKNOWN", "CANNOT_SAY", "SILENT"], to: "CANNOT_SAY" },
        silent: { from: ["UNKNOWN", "LISTS", "CANNOT_SAY", "SILENT"], to: "SILENT" },
        // NOT ON THIS NODE: unregistered with its accounts kept here (`kept`), or never here / nothing kept (`absent`).
        kept: { from: ["UNKNOWN", "LISTS", "CANNOT_SAY", "SILENT", "ABSENT", "UNREGISTERED"], to: "UNREGISTERED" },
        absent: { from: ["UNKNOWN", "LISTS", "CANNOT_SAY", "SILENT", "ABSENT"], to: "ABSENT" },
        // B1: a PIN only to a build that cannot say whom it holds, or names the account (`did`; null: a login that
        // could not name it — then only one that cannot say).
        // (…and B6: the retirement walk's — `gather` — only to the build it moved from, or one naming the account.)
        pin: { from: ["LISTS", "CANNOT_SAY", "SILENT", "UNREGISTERED"], guard: (d, at) => (!pinMay(at, d.did) ? "it names other accounts: no PIN there" : d.gather && !d.movedFrom && !names(at, d.did) ? "the retirement walk asks only the build it moved from, or one naming the account" : true) },
        // REGISTERED AGAIN (from the archive): B5's code there, B1 for the PIN it is for, B6 when it is the retirement
        // walk's (`gather`) — then only one naming the account. `revived` once it is: its answer read again.
        revive: { from: ["UNREGISTERED"], guard: (d, at) => (!d.archived ? "its code is not archived" : !pinMay(at, d.did) ? "it names other accounts" : d.gather && !names(at, d.did) ? "the retirement walk registers again only a build naming the account" : true) },
        revived: { from: ["UNREGISTERED"], to: "UNKNOWN" },
        // B8: THE MEMBER TAKEN from this build (it handed it over) only when no build NEWER than it names the account
        // (`newer`: the newest such, found by the walk in the machine's own states) — a member another build moved on
        // from is stale there (11-06, v458, the owner's login: the member taken from a build the v457 login had retired,
        // while the v457 build listed the account).
        take: { from: ["LISTS", "CANNOT_SAY", "SILENT"], guard: d => (d.newer ? `a newer build (${String(d.newer).slice(0, 12)}…) names the account: the member is taken from it` : true) },
        retired: { from: ["LISTS", "CANNOT_SAY", "SILENT"], to: "RETIRED" },
        // THE SWEEP: B5 archived, B3 not in use, B4 not silent (its `from`), B2 its accounts (or "cannot say") kept
        // here first; B9 never one naming the account this login opened that it did not retire (`did`: the retirement
        // walk's sweep — the member there is the account's, its keys not gathered); `unregistered` once the node answered.
        // B12: nor one whose list was never read (`unread`, of a RETIRED one), or that did not say what it kept for others.
        sweep: { from: ["LISTS", "CANNOT_SAY", "RETIRED"], guard: (d, at) => (d.unread ? "whom it holds, or what it kept, was not read" : !d.archived ? "its code is not archived" : d.inUse ? "a login on this node is using it" : at.s !== "RETIRED" && names(at, d.did) ? "it holds the account logged in here and this login did not retire it" : !d.kept ? "its accounts were not kept here" : true) },
        unregistered: { from: ["LISTS", "CANNOT_SAY", "RETIRED"], to: "UNREGISTERED" },
        // B10: AN ACCOUNT LEFT it (its PIN there is not its PIN here): its list without that account, kept first.
        left: { from: ["LISTS"], to: "LISTS" },
        // (…B11: the same of one RETIRED, its PIN there replaced after its keys were read.)
        closed: { from: ["RETIRED"], to: "RETIRED" },
        // Steps of a retirement (nothing moves).
        stopped: { from: "*" },
        // (Found after a login, by the housekeeping: it still names the account and was not asked — the next login's.)
        owed: { from: "*" },
        "keys-gathered": { from: "*" },
        "keys-not-read": { from: "*" },
        "epochs-kept": { from: "*" },
      },
    },
    // A BACKGROUND JOB (upkeep, sync, the usage flush, keeping): runs every `every` ms only while what it NEEDS holds;
    // PAUSED (with why) while it does not. Its moves are QUIET (10-13: every guest page reported upkeep paused, "nobody
    // is logged in" — ×25 of noise): where each job stands rides in the visit's snapshot; only a stop is reported.
    job: {
      initial: "IDLE",
      quiet: ["run", "done", "pause", "resume"],
      events: {
        run: { from: ["IDLE"], to: "RUNNING" },
        done: { from: ["RUNNING"], to: "IDLE" },
        pause: { from: ["IDLE", "RUNNING"], to: "PAUSED" },
        resume: { from: ["PAUSED"], to: "IDLE" },
        stop: { from: "*", to: "STOPPED" },
      },
    },
  };

  // THE GROUP's STEPS from the one list (`rules::steps::ALL`, the node's names: `core.group_steps`).
  const { glue } = await ctx.require("node");
  for (const [name, quiet] of JSON.parse(glue.group_steps())) {
    MACHINES.group.events[name] ??= { from: "*" };
    if (quiet) MACHINES.group.quiet.push(name);
  }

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
  let flushing = null;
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
  let owner = null; // the DID of the session open now (`session` machine, its "open" move)
  function adopt(did) {
    owner = did ?? null;
    const c = carried;
    carried = null;
    if (!owner || c?.did !== owner) return;
    called ??= c.called ?? null;
    if (!c.moves?.length) return;
    pending.unshift(...c.moves);
    ctx.log("lifecycle", { what: `${c.moves.length} move(s) carried over the login's reload` });
    flushing ??= setTimeout(flush, 3000);
  }
  // THE NAME CHOSEN AT SIGN-UP (public: it goes on their card), the same way: `login` gives it, `header` puts it on the
  // card once the account is open, and gives it up (null) when it is there.
  let called = null;
  const chosenName = (...given) => (given.length && (called = given[0] || null), called);
  // …named just before that reload (`login`).
  function carry() {
    if (owner) globalThis.name = CARRY + JSON.stringify({ did: owner, moves: [...inFlight, ...pending], ...(called ? { called } : {}) });
  }
  function flush() {
    flushing = null;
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
        flushing ??= setTimeout(flush, retryMs);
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
    clearTimeout(flushing);
    flushing = null;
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
    if (machine === "session" && to !== "OPEN") owner = null;
    if (m.journal) {
      // (Its ROW named as it is made — `row`: a batch written again after a failure puts the same rows, never a second.)
      const at = Date.now();
      pending.push({ row: `${at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, m: machine, key: String(key), from, to, event, at, v: String(ctx.shaOf?.(machine === "group" ? "keys" : "lifecycle") ?? "").slice(0, 12), ...detail });
      flushing ??= setTimeout(flush, 3000);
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
  return { MACHINES, accountsOf, names, state, count, transition, become, on, logOnce, snapshot, procs: () => [...procs.values()], putAway, step, tellAbout, job, jobs, deleting, journal, keepNow, carry, chosenName, cameFromLogin };
}
