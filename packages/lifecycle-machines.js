// EVERY PROCESS's STATES, a part of `lifecycle` (packages/lifecycle.js moves by it): what each machine may move to, from
// where, on what condition, and what the page says meanwhile. A table: nothing here runs by itself.
export const start = async ctx => our => {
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
      progress: { BUSY: "Waiting for the login part of Craftworks on your node to answer. This page opens by itself when it does: no need to reload it." },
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
        seek: { from: "*" }, // (a key asked for in vain, looked for in the earlier builds: under the newest one's name)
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

  Object.assign(our, { accountsOf, names, MACHINES });
};
