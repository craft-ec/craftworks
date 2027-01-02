# Foundation: lifecycles and faults

Status: BUILT, phases 1 to 8 of §7 (written as a design for review, 2026-10-12). The parts called "What was wrong"
describe the code of that time (41c9b43), and the patches it replaced are listed in §6. Still only a
design: apps published by other people, what an app may do shown before it is installed, and settings each app declares
itself (they are one list in `app-settings`).

Every capability and app stands on two things that were decided ad hoc, call site by call site:
**every process has a lifecycle** (§1 the mechanism, §2 the read machine, §3 the others), and **every failure is a
fault** — the failure edge of any machine (§4). The 10-12 recovery failure on the owner's node was both at once: a
channel read that had not ended was taken as absent (§2), the account's group was created by an inline `if` with no
guard (§3), and the outcome existed only as a trace line (§4). This document makes each one a single mechanism with one
owner, enforced at the lowest shared layer.

Audit sources (read-only, 10-12): storage door, session/key lifecycle, error handling. Line references are to the tree at
41c9b43.
The two longest parts are in files of their own; their § numbers, which the code's comments use, are as they were:

| File | § | What |
|---|---|---|
| [foundation/reads.md](foundation/reads.md) | 2 | the read machine, its rules R1 to R6 |
| [foundation/page.md](foundation/page.md) | 3 | a login, a visitor, a new account, large writes, a page's first load, earlier builds on a node |
| [foundation/rounds.md](foundation/rounds.md) | 3 | the login program's rounds, and work lists |
| [foundation/keys.md](foundation/keys.md) | 3 | members and keys: the design |
| [foundation/keys-rules.md](foundation/keys-rules.md) | 3 | members and keys: who receives, the invariants, the flows, the order of work |

## 1. Lifecycles: one mechanism for every process

Every process the system runs — the page, a session, the account's key group, a space membership, an open app, a read,
a save, a delete, a background job — has a lifecycle: it starts, runs, ends, and can fail on the way. Each one gets a
state table held as DATA in one module, and one function moves it from state to state. No module keeps its own flags.

### What was wrong (October 2026)

No process had a written lifecycle. Each one was decided inline and learned through ad-hoc events
(`craftworks:auth`, `craftworks:keys`) or a page reload:

| Process | Then (41c9b43) |
|---|---|
| **Page** boot / update / shutdown | Boot is the loader's sequence; an update reloads when "nothing would be lost", judged by a scan for typed text (loader.js:474-478); shutdown has no handler except usage's flush (usage.js:146-147) |
| **Session** login / unlock / logout | Inline in auth.js (:55, :98-113, :139); a words login whose keys failed still opens a session |
| **Account key group** | Inline in keys.js (:102, :346, :366, :424, :468, :480); `keep()` writes `e/0`/`info` whenever the channel as read lacks them |
| **Space membership** | Inline in conversation.js (:858, :876) and upkeep.js (:31, :53) |
| **App** open / close | Close is `slots[slot].replaceChildren()` (loader.js:225): no unmount, so an app's subscriptions, listeners and timers outlive it |
| **Save** | An in-memory queue per tail (storage.js:488-527); a tab closed mid-save loses it with nothing said; the quiet-flush timer dies with the tab |
| **Delete** | Four separate removals (items.js:910, space.js:166, keys.js:461, identity.js:112), each with its own steps; none reports |
| **Background jobs** | 14 `setInterval`s in 9 packages, 4 of which ever clear one; upkeep runs for a session whose keys did not come |

The 10-12 damage chain, from the code path: a words login whose join fails still opens a session; with no account keys
its upkeep re-puts the card's key packages (directory.js:128, upkeep.js:31-34) — the card then flips between this node's
and the original devices' — and it asks members to welcome it again (conversation.js:858-877); a member's `readd`
replaces the person's entry in a space's group (conversation.js:120-123), which can drop the original devices from that
space (upkeep.js:53-54). `keep()` writes `e/0` and `info` whenever the channel *as read here* lacks them (keys.js:102):
that is how the stray group got into the owner's channel.

### The mechanism

`packages/lifecycle.js`:

```js
define(machine, { states, events: { [event]: { from: [...], to, guard? } }, persist?: true })
transition(machine, key, event, detail)  // check from + guard → (persist) → emit → one health report; illegal → `bug` fault (§4)
lifecycle.state(machine, key)            // what every module asks instead of keeping its own flags
lifecycle.on(machine, fn)                // replaces craftworks:auth / craftworks:keys and the reload
scope(owner)                             // timers, listeners, subscriptions, reads tied to a process; all released on its end
```

- Every transition emits exactly one report (`lifecycle-<machine>`) with from/to and the event's detail (§4 POLICY).
- A process's work runs in its `scope`: when the process ends (app closed, session locked, page hidden) its timers stop,
  its subscriptions drop and its in-flight reads are abandoned. No bare `setInterval` or `addEventListener` outside one.
- A process may start only when the processes it depends on are in the right state (the gate column below); the gate
  is checked by `transition`, not by the caller.

## 2. The read machine

In [foundation/reads.md](foundation/reads.md).

## 3. The other machines

| Machine | States | Gate / rule |
|---|---|---|
| **page** | `BOOTING → RESUMING → RUNNING ⇄ HIDDEN`, `UPDATING` | No shutdown state (see below). `RESUMING` restores what the last page left; `UPDATING` waits for **save** to have nothing owed; `HIDDEN` sends everything owed |
| **session** | `GUEST → UNLOCKING \| HANDING_OVER \| RECOVERING \| REGISTERING → OPEN \| OPEN_KEYLESS → LOCKED \| REMOVED` | `OPEN_KEYLESS` is derived on every load (logged in, the account's keys not held here) and blocks every write to the card, key packages, welcomes and asks; the page says "keys not recovered" and offers recovery again |
| **group** (per space's BeeKEM tree, on this device) | `UNKNOWN → HELD ⇄ NOT_HELD`, `UNREADABLE`, `REMOVED`; its steps (`rules::steps`: `keys-reconciled`, `keys-not-placed`, `keys-short`, …) | ONE machine for EVERY group: `HELD` — the tree places this device; `NOT_HELD` — it does not (moved by `members` after each reconcile, on a change only); `REMOVED` — put out by the list (upkeep). Every STEP its keys take (a reconcile and why, a tree made or entered, an operation refused or waiting) a step of this machine — kept in the account's JOURNAL and reported. (MLS's `BEHIND`, `OFF_BRANCH`, `STUCK` gone with MLS, K8.6; the account's group is the **account** machine's) |
| **member** (per REQUEST, on each decider: a page, or the node — `by`) | `SKIPPED{why} → ADMITTING → WELCOMED`, `KEPT{why}` (sent later), `FAILED{why}` | admitted ONLY with the key the person's REQUEST carries (and only if that key's credential is theirs, by their key log); any member who may (no turns since 10-30, c7f51cb: whoever may acts at once); never again for the same request — no member re-adds anyone on its own (the loop that drained cards and ran a space to epoch 478). The node's decisions are moves of this machine too (`identity::Decided`, moved by the page's `absorb`) |
| **join** (per REQUEST, on the asking device) | `ASKED → WAITING{why} → MEMBER`, `FAILED{reason} → ASKED (a new request)` | every request carries ITS OWN key package, made by this device for it (its secret kept in the account: any device of it opens the welcome) — the right key to the right invite by construction; one TOLD it is in, BEHIND, OFF the owner's branch or whose welcome did not open asks in again itself with a new key. No key packages on the card. `join` and `member` share the REQUEST's key (`q:<its key's tag>`): every move one health report, so one person's request is read whole from anywhere |
| **app** (per open app) | `OPENING → OPEN → CLOSED`, `FAILED{fault}` | `OPENING` needs page `RUNNING` and, for login-only apps, session `OPEN`; `CLOSED` ends its scope at once — its changes were already saved as made |
| **save** (per change) | `EDITING → OWED → PREPARED → SENT → HELD`, `REFUSED{fault}`, `RETRYING` | Every change is saved as it is made (below); `OWED` only on a decided tail (§2 R1); `RETRYING` by §4 POLICY; the page shows "saving…/saved/not saved" from this state, one place. ANSWERED IS NOT HELD (11-26, `tail::Writer::landed`, `storage` `step`): the node answers "updated" to a delta its tail contract IGNORED (not the exact next step on what it holds — another writer's step at that seq reached it first); a step is HELD only when the contract's summary given with the answer (`seq ‖ body hash`) is not BELOW it nor another body AT it — else it is a fork: read again, built again on what the network has (k95, v460: fy's step 52 of the account's channel 171 ms before fx's; fx's 52 and the 28 steps after it, each answered "updated", none kept — a page opened afresh found the network at 52, 5 of fx's generations unreachable) |
| **delete** (per object) | `REQUESTED → HIDDEN → GONE`, `REFUSED{fault}` | one path for items, spaces, devices and files; who may delete is the object's rule (roles), checked in `REQUESTED`; `GONE` only where the network can forget (a tail can hide, not erase — said to the person) |
| **job** (per background task) | `IDLE → RUNNING → IDLE`, `PAUSED`, `STOPPED` | upkeep, renew, sync, usage flush, heartbeat: each declares the states it needs (e.g. upkeep needs session `OPEN` + account group `MEMBER`) and is `PAUSED` otherwise; `HIDDEN` pauses jobs that only serve the screen |
| **build** (per EARLIER identity build on this node, as a login reads it) | `UNKNOWN → LISTS{accounts} \| CANNOT_SAY \| SILENT \| ABSENT`, `RETIRED`, `UNREGISTERED{accounts \| cannot say}` | The table below ("Earlier builds on a node"). Every walk over earlier builds (the login's list, its PIN walk, the retirement walk, the sweep) moves this machine and asks only what its state allows — none keeps its own conditions |

A VIEW draws a read that answered before its screen was put in place once it is there (10-23: held data answers in 0 ms, the answer was dropped as if the screen had closed — a space's Board came back after 11–41 s; now ~120 ms). A VIEW never takes away what it shows while a re-read is still arriving (10-23, owner: "if it show the first time, why it hide and show again?"): an arriving read with fewer entries, or a "not yet", leaves the drawn screen until the read answers.

A person's MESSAGE or COMMENT is a save they wait on: held by the ONE outbox (`outbox`), its box empty at once and the
message in the list, "Sending…", until it is HELD; REFUSED, it stays there with why, to send again under the same id, also
after leaving the room and coming back (10-22: a refusal 2 minutes later lost it; 12-29: the text kept in the box instead
went out twice with what was typed after it). Anything else sent (a mail) goes through the ONE action (`theme.action`).
The JOURNAL
keeps each change ONCE across pages: a step (nothing moved) the same as the last of THAT STEP recorded for its key, with
the same reason, is not written again, by any page or load, whatever other steps came between; a move of the key starts
it afresh (10-22: one refused key tree recorded dozens of times an hour; 11-05, v457: a check saying three steps each
pass — each after a different one — wrote all three every ~3 s, 237 moves in 25 minutes). A WRITE checks the newest key
of the table it writes only — the walk over every open table is the keys' event's (10-22, measured live: a chat send
waited ~20 s while each table open on the page asked the identity for its key, one after another).

More of them in [page.md](foundation/page.md), [rounds.md](foundation/rounds.md), [keys.md](foundation/keys.md) and
[keys-rules.md](foundation/keys-rules.md).

### Apps are installed, not built in

The apps are one list written into the publisher (publish/src/apps.json), served as one site in one page
with one combined `uses` and full trust in each other. The permission boundary already exists one level up: the identity
delegate grants data per **(site, table)** (identity/src/lib.rs:989-997, `access.js`), and a site outside the home asks.

The app machine makes each app what a separately published site already is, and the home site the OS that runs it:

- **An app is a package with its own manifest**: name, icon, routes, `uses` (the tables it asks for), version = its
  hash. Built-in apps are written the same way: one path, nobody special.
- **Installed apps are a table** in the account (on the network, so they follow the person's devices). Install =
  add its manifest hash; uninstall = remove it and revoke its grants; its data stays the person's until they delete it
  (the delete machine). Updates: name → newest hash, the person told what changed in `uses`.
- **Each app runs in its own sandboxed frame** and reaches the system only through one message API — the capabilities
  (storage, items, spaces, files, people…) as the OS's calls. It cannot read another app's tables, the session or keys.
- **Grants are per app**, through the delegate grant that already exists (the app's hash in place of the site's): one
  prompt at install for its `uses`, the rest asked when first used.
- **Anyone can publish an app**: it is a contract like any page; a catalog of apps is a catalog (already a capability).

- **The OS and the apps (10-15).** The OS is what every app stands on, and stays in the page: Home, Settings, the
  account, Spaces and a space's home, the App Store, Tag (search across every kind), Contacts, Chat and Mail (the
  groups and their keys), and the reports desk. Everything else is an APP and runs framed:
  Paste (framed already), then Wiki, Vote, Forms, Notes, Board, Blog, Videos/Audio/Images/Books,
  Captions, Drive, Bundles. `tools/app-check.mjs` holds the line: an app module not framed fails the build unless it
  is on its NOT-YET list, which only shrinks (an app moved is taken off it in the same change).
- **THE FRAME RUNTIME — one implementation, two hosts (10-15; as iOS/Android: the UI frameworks are shared libraries
  loaded into every app's process, privileged work goes through system services checked against the app's permissions,
  pickers run outside the app).** A frame runs the page's own loader and `ctx`: UI and PURE packages (theme, kinds,
  cards, the editor and renderer, an item's pure helpers) are loaded into the frame by their hash — the same bytes as
  the page's, never a frame version; STATEFUL capabilities (items, storage, space, files, identity, roles) stay in the
  host and `ctx.require` in the frame returns a PROXY whose calls cross the bridge, each checked against the app's
  grants (the manifest's `framed`: module → grants; `packages/apphost.js mountCtx`, `packages/frame-runtime.js`). THE
  BRIDGE carries what a phone's IPC parcel does: data by value (structured clone — a Map stays a Map, a total read's
  `.state` kept) and a function by reference, both ways (a handle whose calls come back to the host — a place's steps;
  a callback the frame passes, called back there; a Promise; an element as a place on the page). ONE CALL PATH: host
  data is an awaited call — a caller never uses a host answer as a value; PURE code (a capability's helpers, its
  constants) runs in the frame from the module's own bytes (`frame(cap, ctx)`) — never a second implementation. A
  SHARED RULE (vote-tally, wiki-pages, blog-press, editions, moderation) and BACKGROUND WORK (keep, video-studio) are
  the host's. A WRITE only on the person's gesture, FAIL-CLOSED: an exact set of read names passes. SYSTEM SURFACES the
  host draws: an app's settings in a space (in its place), an item's editions (a sheet: money never in a frame), the
  person menu; `theme.ask` is the one way to ask (no browser dialogs — a frame has none). GRANTS are what the code
  reaches (`tools/app-check.mjs`, `--fix`). Done 10-16: all ten apps framed. The audience and publish pickers stay in
  the app (10-16): they show only what its grants already give it (a space's roles and members) — a host-drawn copy
  would protect nothing. GRANTS ARE CALL BY CALL (10-16): `capability.method`, every call its code makes (app-check;
  the bridge refuses any other, said in the trace). WHAT IT MAY LIST is its own kinds: `items.list` / `items.inPlaces`
  of its apps' `needs` domains (by policy domain) and what the manifest declares it `reads` (Drive "*", Captions video and
  audio, Video and Audio captions and bundles, their playlists) — an item by its REFERENCE is any kind's (holding it is the permission). Choosing among
  the person's own is a SYSTEM PICKER (the editor's ＋ Insert, a form's From Drive: `insert-panel`; "Add to a bundle":
  `apphost.pickSheet`): the
  app is given the one chosen, never the list (a bundle or a playlist: the host adds to it itself, or makes a new one, and
  the app is told its name). Phase 8 complete.
- **System controls are SYSTEM PICKERS.** A frame cannot draw the host's elements, and a copy of a control inside the
  frame would be a second implementation. So an app ASKS (`api.pick("audience", { space, kind })`, `api.pick("files",
  …)`, `api.pick("sort")`): the system shows its own control above the frame, the person chooses, the value comes
  back. The item page (votes, comments, actions) is already drawn this way, under the frame.

Cost: one frame per open app and messages instead of calls; packages shared by hash so a capability is loaded once per
frame at most. Order: after the lifecycle mechanism (phase 3), as part of the app machine (phase 5) — the boundary is
drawn once, where `OPENING`/`CLOSED` already are.

### Close at any time

People close tabs; they do not shut down. So no machine has a shutdown step and nothing is kept only for one: the page
may vanish between any two instructions, and what was there comes back when it is opened again — as a Mac restores its
windows after sleep.

- **Save on change.** A change is saved as it is made: settled actions (a post, a vote, a setting) are written at once,
  as today; text being typed is written to the account's private **drafts** table after a short pause (~2 s) and at
  once when the page goes `HIDDEN` — the last moment a browser reliably gives (`pagehide`/`unload` are not run on
  phones or when a tab is killed). A draft is replaced by the real write when it is sent, and deleted with it.
- **Drafts live on the network**, encrypted for the account (a sandboxed page has no local store, and a draft on the
  network follows the person to their other devices — open the same thing there and the text is there).
- **Resume, not restart.** `RESUMING` reads where the person was (the route is already in the address), the drafts for
  what is open, and owed saves the last page could not send (they are drafts until `HELD`), and puts them back.
- **An update is a resume.** `UPDATING` no longer guesses whether typed text would be lost: everything is a draft
  already, so the page reloads and resumes in the same place.
## 4. Faults: the failure edge of every machine

A fault is not a process; it is how any transition fails. Every machine's failure state (`FAILED{fault}`,
`REFUSED{fault}`, `unreadable{why}`) carries one of these kinds, and one table decides what happens next.

### What was wrong (October 2026)

Errors are plain `Error(text)`; the cause lives in the text. ~558 swallow points (`.catch(() => null|{}|[])` 497, empty
`catch` 29, constants ~32) turn failures into "absent" — including the health reports themselves (`index.health(...)
.catch(() => {})` everywhere, loader.js:38). The loader classifies by a regex over log words (loader.js:51) and keys a
report by a hash of its message (:31): rewording a message changes its identity. ~194 sites show `e.message` to people.
Retries are a dozen private loops (statement 40 rounds, files 3, keep 3, keys 6×10 s, auth 3, node reconnect every 2 s
forever) and two different "ask" timeouts (15 s default vs `WAIT.ask` 30 s); none looks at what kind of failure it is.

### The structure

`packages/fault.js`, loaded by the loader:

```js
const KINDS = ["refused-expected", "login-needed", "not-yet", "absent", "sealed", "transient", "refused", "cancelled", "extension", "bug"];
class Fault extends Error { constructor(kind, what, { cause, d = {}, retry } = {}) { … } }
const classify = e => (e instanceof Fault ? e : new Fault("bug", e?.message ?? String(e), { cause: e }));

const POLICY = {                       // ONE table: retries and reporting by kind
  transient:  { tries: 4, wait: n => Math.min(5e3 * 2 ** n, 3e5), report: "final" },
  "not-yet":  { tries: 6, wait: () => 1e4, report: "final" },
  sealed:     { tries: 1, report: "always" },   // d: { epochs, held }
  refused:    { tries: 1, report: "always" },
  bug:        { tries: 1, report: "always" },
  "refused-expected": { report: "never" }, "login-needed": { report: "never" },
  extension:  { report: "never" }, absent: { report: "never" }, cancelled: { report: "never" },
};

attempt(source, what, fn, { policy })  // run → classify → retry by POLICY[kind] → report ONCE with diagnosis → throw
present(el, fault)                     // one wording per kind: "Join to open", "Log in to do that", "Still arriving…"
absentOnly                             // .catch(absentOnly): null for absent/not-yet, rethrows everything else
```

- Origins throw kinds, not text: `node.ask` → `transient {ms, reconnecting}`; a node refusal → `refused`; blocks lost →
  `absent`; access "no key for epoch N" → `sealed {epochs}`; `where` → `refused-expected`; the session gate →
  `login-needed`; extension stacks are classified, not regex-skipped.
- The collector reports through `classify` → `POLICY[kind].report`, keyed `kind|source|what` (`what` a stable label,
  the changing details in `d`): `fail()`, the error/rejection listeners, a package that does not load, and `attempt`.
  The match on log words ("failed", "could not" …) stays only until the apps throw faults themselves (build order 7),
  then goes. Mechanisms keep their own report names
  (`join-failed`, `account-recovery`) by throwing a `Fault` with `d`.
- A report that cannot be written is retried as `transient` and said in the trace — never swallowed.
- One `ask` timeout (`WAIT.ask`); private loops become per-call `policy` overrides.
- A failure that is HANDLED (not thrown on) is handled in one place, never by a call site's own fallback (owner
  10-13: "if it is one machinery, why still multiple implementations?"). Three forms, all in the loader, all reporting
  by kind (absent / not yet / slow / logged out / cancelled / an expected refusal are not reported one by one):
  - a capability's READ is TOTAL — `ctx.total(what, empty, read)` at its export: it never throws, gives its natural
    empty value (null, [], false) carrying its read state where it can (`.state: { s: unknown | unreadable | failed,
    why }`), so callers use the value and never catch it (items, space, roles, directory, index, files, keys, auth,
    bundles, vouch, person, recovery, membership, usage, captions, drive, conversation, keep, storage, `where`'s read);
    a DECISION that must not act on "unknown" (a join, a removal, a claim, a copy) reads `.strict` — the same read,
    throwing its fault, so the step stops (services read strict; views read total);
  - a best-effort WRITE (a mark, a notice, a record) — `ctx.background(what, promise)`: its value when it works,
    reported when it fails, never stopping the flow;
  - an OPTIONAL step (a browser codec, a package a site may lack, an internal read with a fallback) —
    `ctx.optional(what, promise, fallback)`.
  The build refuses anything else (`tools/failure-check.mjs`, run by build.sh): no `.catch(() => v)`, no
  `.then(f, () => v)`, no `ctx.quiet` in any package but the loader and framed apps (whose boundary is the frame API).

### Health: outcomes, not only errors (owner 2026-10-12)

An error collector hears only what throws. A page that never finishes, a login whose keys did not come, a space that
reads empty say nothing by themselves — and a person rarely knows what to report. So until the owner declares the
ecosystem stable, every page reports how it WENT, success included (sealed to support, never content; read with
`tools/health-watch`):

- **`visit`** — one per page load: sent when its first page settles (`#1`) and again when it is hidden with something
  new (`#2`…, at most every 5 min). Guest or member; for a member, how many spaces read; time to the first page; each
  page opened and its OUTCOME — `drawn` (settled: no work left, no placeholder, and in how long), `late` (settled
  after the stuck mark), `stuck`, `said` (a refusal shown) or `failed`; the faults met, by kind; reconnects to the node.
- **`stuck`** — at once, when a page is still working after 20 s: which components, and the oldest questions to the
  node still waiting.
- **Waits** — every question to the node is timed by what it was (ids taken out): how many, how many SLOW (≥ 3 s),
  never answered, the longest, the total; and the time spent QUEUED behind the get cap. Each visit carries its worst;
  health-watch sums them across visits, most time lost first — what stalls, what blocks, what to optimize.
- **Lifecycles** (§1) add their states as they land: a session that ended `OPEN_KEYLESS`, an account group
  `JOIN_FAILED`, a space `WELCOME_FAILED` are outcomes in the visit even when nothing threw.
- The hourly heartbeat (`seen`, members' spaces) stays.

Three faults of December were found in a person's pasted log, not here; what each lacked (12-25):

- **A report needs no login.** `health` is a service of its own over `bags` and the node; as a part of `index` it waited
  for the login build, so a page stuck on a busy one sent nothing. A login being CHECKED is the node's time and can be
  `stuck`; only the open dialog is the person's. A report the node does not take is tried again (5 tries), dated when it
  happened.
- **Each step of the start** (`steps`: loader, manifest, connected, busy, asked, identity, login, page), so a slow start
  names its slow part.
- **Every save by its table** (`saves`: made, slow, refused, longest; `unansweredSaves`: over a minute), and a visit is
  sent for one that went wrong while the page is still open. The same report again within the hour is COUNTED
  (`again`, `repeats`), never dropped without a word.
- **The node's answers** (`lat`: how many took up to 0.1, 0.3, 1, 3, 10, 30 s, and longer; `unanswered`) and what it
  **refused**, by its own words and the question that heard it, counted where a refusal arrives: many name nobody.
- **Reports go together** (`health`, GATHER_MS): each is a read of the day's bag and a PUT with the bag's code, so what a
  page reports within seconds is one item, `{ k: "many", r, v, list }`, and the bag is not read again after it.
- **Ready means its content is there**: an app in its own frame says when what a person came for is on the screen
  (`ctx.contentIn`: something drawn, nothing loading, no view waiting for its first read); until then its page is not
  settled, and past 20 s it is `stuck`. `in`: a space's page or Discover's. Also `blocked` (ms the browser could not answer
  the person) and `large` (writes over 64 KiB, each with its contract's code).
- **Never content, held to**: what a failure was doing (`ctx.failed`'s third argument) names spaces, files and people, and
  an address names a space or a person: both stay in the trace. A report carries the step, the page's route and the
  error's own words.
- The person sees the same numbers: the trace's **Health** tab, with a copy to send (it opens on a page that never got
  past its login). `health-watch` prints **the releases side by side**, and `--json` gives every report to query.
- **Where it opens from** (owner 12-25): the header, beside notifications, mentions and tasks; "See what's wrong" on a
  page that is stuck (20 s) or failed; and a task in the list, at that task's own lines (`ctx.openTrace({ from, to, find, what })`).
- **"Report a problem" stands beside it** in each of those places (`report`'s one form): what it is about is the words
  the page itself shows, and its log is that page's or that task's time. No button where the site's packages never came;
  a form that does not open leads to the trace, where the log can be copied. The trace and the task list always hold it,
  with "Your reports" (`#/reports/all`) once someone is logged in; nothing of it is in Settings (owner 12-25).
- **A task says its steps** (owner 12-25): whoever does the work says what it is doing now, in a person's words
  (`lifecycle.step`, `task.update({ step })`); the list shows them with their times, and the store's own words for a
  failure. A `not-yet` fault names what is still on its way (`d.still`). A save is OWED from the moment it is asked, not
  from its turn. "Try again" only where the one row is all that was asked (`tasks.js` `WHOLE`), and never over a newer one.

## 5. No migration, no reset (owner 2026-10-12, 10-13)

Craftworks is in beta: the foundation lands with NO migration code — no converters for older accounts, spaces or acts.
And NO reset (10-13): Freenet deletes nothing, and a change that moves every address (a new code epoch) only makes old
data unreachable to the new app, not gone — while a new identity build alone (10-04) moves no address at all and leaves
old data readable by nothing that understands it. So the network stays as it is: the new code reads existing data (an
older space's apps turned on by name still count), and what cannot be opened — a listing pointing at a space or post
under keys nobody holds — is a READ STATE (§2): left out of what is shown, and counted in health. The owner's damaged
account stays usable from its other devices, or a new one is made; its guards (§3 account group) keep a stray group from
happening again.

## 6. Shipped patches this replaces

| Patch | Becomes |
|---|---|
| storage `channel()` reads without the directory (4bf650c) | R2 |
| keys: page restart after a join (4bf650c) | R3 |
| keys: wait for the channel, 6 × 10 s; logs read fresh, 2 × 5 s (41c9b43) | R1 `decided()` |
| keys: a words login never makes a group (41c9b43) | account-group guard `CREATING ⇐ REGISTERING ∧ absent` |
| keys/auth `account-recovery` reports (48ceed4) | account-group transition reports |
| loader: extension stacks skipped, `expected` refusals (f9d7c64, 8c2d17e) | §4 `extension`, `refused-expected` |
| statement page 40 rounds (8ca546a) | §4 per-call `policy` |

## 7. Build order — lowest layer first, each phase its own gate

1. **Faults**: `fault.js`, the loader collector, `node.ask`/`WAIT` (one timeout), `blocks`/`index` throwing kinds.
2. **Reads**: `state`/`decided()` in `tailAt` + R1 (closes every create-on-unknown at once), then R2.
3. **Lifecycle mechanism** + **account group** (taking over keys.js:290-376 and :102); **session** in shadow first.
4. **Gates and jobs**: `directory.publish`, asking in (`askIn`) and upkeep become **jobs** gated on account
   group `MEMBER`; **group** with failure reasons; every `setInterval` moved into a scope.
5. **Page, app, save, delete**: save on change with the drafts table, resume on open (an update is a resume), unmount
   on close, save states shown from one place, one delete path.
6. **R3/R4/R5/R6**: caches, re-open on key arrival, merged tables; one door that reads each contract once and then
   follows it; remove the reload and the polling loops.
7. **Apps**: `absentOnly` for reads, `present()` for messages; retire the private retry loops.
8. **Desktop** (ARCHITECTURE §1): apps installed (each its own manifest, an installed-apps table, per-app grants;
   their own frames and the system API before any app not ours is offered); Home screen, App Store, Spaces and Settings apps; a space's enabled capabilities
   (`enable`/`disable` acts in place of `app`); apps' `needs`/`can use` in manifests; each app's own space
   sidebar and settings schema; the header's space and app dropdowns, the rail and `spaces-panel` retired.
9. **Leftovers** (§5): listings that point at what cannot be opened left out of Discover and the directory, counted in health.

Each phase: a test with a negative control (the old behaviour fails it), the full-recovery check on fx/fy (a fresh
account with a handle, its own space, a message: recovered with no reload), then a release.
