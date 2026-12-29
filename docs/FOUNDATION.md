# Foundation: lifecycles and faults

Status: DESIGN for review (2026-10-12). Nothing here is built yet; the shipped patches it replaces are listed in §6.

Every capability and app stands on two things that today are decided ad hoc, call site by call site:
**every process has a lifecycle** (§1 the mechanism, §2 the read machine, §3 the others), and **every failure is a
fault** — the failure edge of any machine (§4). The 10-12 recovery failure on the owner's node was both at once: a
channel read that had not ended was taken as absent (§2), the account's group was created by an inline `if` with no
guard (§3), and the outcome existed only as a trace line (§4). This document makes each one a single mechanism with one
owner, enforced at the lowest shared layer.

Audit sources (read-only, 10-12): storage door, session/key lifecycle, error handling. Line references are to the tree at
41c9b43.

## 1. Lifecycles: one mechanism for every process

Every process the system runs — the page, a session, the account's key group, a space membership, an open app, a read,
a save, a delete, a background job — has a lifecycle: it starts, runs, ends, and can fail on the way. Each one gets a
state table held as DATA in one module, and one function moves it from state to state. No module keeps its own flags.

### What is wrong today

No process has a written lifecycle. Each one is decided inline and learned through ad-hoc events
(`craftworks:auth`, `craftworks:keys`) or a page reload:

| Process | Today (41c9b43) |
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

A read is a process like any other: it is asked, it waits, it ends absent, present or unreadable, and an unreadable read
starts again when its keys arrive. `ReadState` below is that machine's state, and R1–R5 are its guards. It comes first
among the machines because every other machine's guards ask it ("only when the channel is `absent`").

### What is wrong today

`storage` already knows "the node answered" apart from "absent" (`answered()`, `index.read`'s `got/get-failed/silent`),
but every public surface merges them before a caller sees them:

- a tail is shown `absent` after `WAIT.hint` before any answer (storage.js:429-431); a node that never answers ends as
  `absent` too (:455-460, :482); `answer()` swallows a failed or sealed read (:381);
- a sealed tree, rows sealed for an epoch not held, a missing table key all read as an ordinary (smaller or empty) table;
- merged tables have no answer at all: `settled` resolves after `WAIT.hint` regardless (:1346);
- `placeOf` says "unlisted" for a catalog that is merely unread (:740), and `known:false` follows.

So creates, overwrites and defaults run on data that has not arrived: `write()` creates on "absent" (:488-495);
"not listed ⇒ absent" chains through the directory (:253, :276, :786, :1287, :1292, :1297); `directory.publish()` re-puts
the card's key packages over an unread card (directory.js:120, :128); the epoch log writes its "open" row on silence
(keys.js:160); `ordering.tail.from()` returns "no newer commit" on rows not read (ordering.js:52); space mail makes a new
seed (conversation.js:1528); roles default an unread card policy to `"anyone"` (roles.js:413, :420) — permissive.

Failures are cached for the page's life: `tails` (:212/:443, and a `known:false` open frozen for every later open, :306),
`tables` (:1166), `directoryOpen` (:765), `opened` feeds (:1003), roles' card (roles.js:413), `keysName` (keys.js:514).
When keys arrive later, only tails in `unkeyed` are re-read (:191-210); rejected promises, frozen opens and decisions
already taken are not.

### The machine and its guards

One type on every tail and merged table:

```ts
type ReadState =
  | { s: "unknown" }                                   // not asked, silent, or shown before its answer
  | { s: "absent" }                                    // the node ANSWERED not-found (or held it with NO state — wire
                                                       // `GetFail::Empty`, 10-22), or a readable record says never made
  | { s: "present" }
  | { s: "unreadable"; need: { epochs?: number[]; tableKey?: true; grant?: true }; why: string };

t.state: ReadState           // now
t.decided(): Promise<ReadState>   // waits up to WAIT.answer; "unknown" is never reported as anything else
t.onState(fn)
```

- **AN ANSWER NAMES ITS CONTRACT** (10-22): the node holding a contract with an EMPTY state is an answer — nothing
  written there — never an unusable message naming nothing (the owner's node answered so for its own catalog in two
  conversations it had never written in: each read waited for ever, every write there refused "not answered yet", a
  message lost and a member never put back on a list).
- **R1 — No create or overwrite on unknown.** `write()` awaits `decided()`; `unknown`/`unreadable` throw a retryable
  `not-yet`/`sealed` fault (§4). `beforeCreate` and a PUT run only on `absent`. Enforced in `tailAt`, once.
- **R2 — "Not listed" is only an answer when the list was read.** `placeOf` returns `unknown` unless its catalog is
  `present`/`absent`; `known:false` comes only from `absent` or a readable "none". One change covers every directory and
  card lookup.
- **R3 — Unreadable is not terminal.** `unkeyed` becomes `waiting: Map<id, need>` (epochs, table key, grant). Key
  arrival (§1 events) re-reads exactly those; their state moves and subscribers redraw. No page reload. Every key KEPT
  tells the page at once (a handover's, a retirement walk's gathered epochs — never only at the walk's end), and a key
  arriving while a pass is still running — over the waiting tables, or over the open tables for the generation to write
  with (`sealNewest`) — runs ONE more after it: never joined into the pass in flight, never dropped (11-25, k94: an
  account's tree made mid-pass left a table the pass had asked before with no generation to write with; 11-06, v458, the
  owner's first page after login: a space's tables unreadable, "no key here; held none", its keys kept at 17:27 and the
  space unreadable until a reload). A table whose open FAILED unreadable (R4: not kept) is opened anew by the page
  (`craftworks:reopen`, told at the end of its 30 s spacing, never dropped).
- **R4 — Caches hold objects, never failures.** Every per-page cache of a read goes through `ctx.cache(map, key, make,
  fallback?)`: a failure leaves the map at once (asked again, it is made again) and answers the fallback or its fault —
  one implementation (`tools/read-check.mjs` fails a cache kept by hand); a later `known:null` open upgrades a
  `known:false` one. A view that cannot yet tell "none" from "not read" (roles' public acts, R5) says `unknown`, and is
  never remembered as "none".
- **R5 — A merged table is decided when its own feed and every listed writer's feed are**; a sealed or unread writer
  list makes it `unreadable`, never an empty `present`. A writer named since it opened, its feed still opening, keeps
  it `unknown` until that feed answers. A WRITER FOUND LATE IS GATHERED AS ONE FOUND AT OPEN (12-05, G2c 3c/3d.5): the
  open, a writers-bag push and a writers check all pass ONE door (`storage` `admit` → `gather`) — its catalog read and
  its listed feeds opened alike — and EVERY OUTCOME OF THAT CATALOG READ IS SAID (`writer catalog`: did not open,
  not answered — asked again by the door, as below; not there — followed until it appears;
  unreadable — read again with its keys; there and not listing the table yet — opened when it does). An UNANSWERED
  catalog is never taken for "not there": before, it was, and the door asks again only what the node ANSWERED not
  there — the writer was never gathered and nothing was said (live upgrade gate on a63fd7c, 12-05: B's reloaded page
  found A's device after its tables opened, "writers-found", and A's catalog-listed feeds never opened). Tests
  `tools/storage-late-writer.test.mjs` (9d8cf1e's storage: FAILS; control: a catalog answered at once, both) and
  `tools/node-door-silent.test.mjs` (the door's half, R6; 9d8cf1e's node.js: FAILS). A writer's feed that turns unreadable AFTER it was read (sealed past the keys held
  here — a kicked member's page) keeps its rows as last read and never fails the merge; a write to a merged table ends
  PLACED — merged from its own feed before it resolves — or is refused, never a success left out of the table (11-26,
  k88 on v459: the merge threw on the other feed, the kicked member's write resolved and showed nowhere). A list SHORT of whole never makes what was read unknown: what is listed and
  read is shown (10-25, live: a rule that held a space's every table "still arriving" while its list was short kept
  Craftworks' Board and Home empty, the list short for good). A read TRAVERSES WHAT IS LISTED — a catalog, the writers bag, the index — so
  every feed it waits on is there and answers; nothing is decided by a clock (owner 10-25: "it either is there or not
  and should be traversable. that is our design" — a read that needs a deadline is looking up something unlisted).
  NO READ "IN CASE", page or node: a writers-bag entry that does not open here names no one (skipped and said, never
  "every member's device"), and an account's devices contract is read only where its card's `devices` mark lists it
  (`account::table_writers`, `account::devices_step`) — the page's every reader too, through ONE (`directory.devicesRead`:
  the keys' ready, the account tree's check, a member's devices; or where this page put it), its devices otherwise its
  card's `nodes` (`account::device_creds`, through the core: no JS copy), a marked one not there decided absent until the
  card changes (11-06: the page read its own on every check, mark or not); another writer's public table is read by name only where its
  catalog or the open list names it. A LISTING NAMES WHAT IS THERE: everything others read by — a device's writers-bag
  entry, its catalog's row for a table, a public table's open-list entry, a person's card row — is written AFTER the
  contract is made (`afterCreate`), and a write resolves only once its listing is written (a page closed right after
  a first write left a table made and listed nowhere — 11-06, k86-mls); the card's `devices` mark is written after
  EVERY make of the account's devices contract, through one door (`directory.devicesPut`), never only by the card's
  publish, which waits on the device's place (11-06: a device reloaded before its card was marked read its devices
  from a card naming none — keyless, its card never written) — a words change and a removal too (identity is handed
  the door; the mark rides to the rotated card with its rows, `storage.moveShared`). A device KEEPS ITS OWN credential
  (its identity's `DeviceCredKeep`); finding itself not on the devices its card resolves to, it lists itself again
  through the same door, once a page — never a read of an unmarked contract; only what the account reads for itself (its directory)
  is noted before. Its own
  catalog not noting it yet, the device opens it as new, which it is; a listing that did not land after the make is
  written again with the page's first write of it, and a device whose made catalog is not in the bag lists it on its
  next page (11-05, the owner's node: catalogs that noted public tables before a make that never came listed ≥15
  `pub-` tables nobody made). A listed contract the node answered NOT THERE ONCE is DECIDED ABSENT: the node's upkeep
  keeps it (`Reading::absent`, with the state of what listed it) and asks again only when that listing changes — one
  GET per listing state, never a retry. An account's DEVICES contract its card marks is kept the same way under the
  ACCOUNT (`upkeep::decide_absent`), so its own tree round (`account_round`, which reads its card first) and every
  space reading that member ask it once per card state; and a batch of answers hands its NOT THERE answers to the
  rounds first, so the decision is made before another round of the batch reaches the same listing (11-06). Each GET of a contract nobody made is a 60 s not-found on the
  node; the identity delegate PARKS on its own GETs, and every request to it — a loading page's first — queues
  behind them (10-25, owner's node: registering waited 99.5 s behind upkeep's reads of absent feeds and an absent
  devices contract, then ran in 3 ms; its minute wake-up skipped 23–25 times an hour).
  THE PAGE ASKS THE NETWORK (12-25). A delegate's GET or SUBSCRIBE of a contract its node does not hold PARKS it until
  the operation ends, FOUND OR NOT, up to freenet's 75 s: it runs nothing else, 8 requests queue, the rest are refused. A
  new identity build starts with no decision and no copy, so its first login is when it reads most (v459: 15 page requests
  refused; v472, the owner's first login: five waits in 7 minutes, each with one operation unfinished, SUBSCRIBEs in the
  node's log). A SUBSCRIBE of a contract nobody has is the longest: its GET says NOT THERE in seconds, it tries ten peers.
  What the node HOLDS never leaves it and never parks. So, where a run's requests become the node's (`first.rs`, below the
  door: a round sees only a slower answer):
  - WHILE A PAGE GETS FOR IT (`first.rs` `here`: it spoke, and answered when last asked; `upkeep.js` speaks every 10 s, and
    `identity.js` every 0.7 s while it gets something) no GET of a contract the node lacks is sent (`get_contract_state` says whether it holds one). The ids are told to the page, with
    the answer of the run that wanted them (`FIRST_ID`) and to its own asks; the page GETs each once through its node
    (`identity.js` `getFor`, the plain GET's one door) and says only THERE or NOT THERE. THERE: the delegate reads the
    node's own copy (§3 ONE READ PATH: no byte taken from a page). NOT THERE: answered to the round as the network's
    "none". One not answered in time is not said, and got again: silence is never NOT THERE. A `Decide` whose round waits
    on such reads names them (`wanted`) and is asked again once they are here.
  - NOT THERE ENDS WHEN THE NODE HOLDS IT (`door::not_there_yet`): a contract read not there and made since by a page
    (a new account's card, asked for a moment before its PUT) is read at the next ask, whatever its backoff.
  - NOTHING IS SUBSCRIBED THAT THE NODE DOES NOT HOLD. Held, a contract to follow is subscribed just BEFORE its GET, so
    no change falls between its answer and its subscription (the other way round, on d90aad2f, the node kept a card's
    step 1 as current while its page wrote step 2). Not held: once its GET found it, then read once more, and a
    difference is taken as a notification; not there, its place is given back.
  - A SILENT PAGE IS ASKED BEFORE IT IS TAKEN AS GONE (12-26, `first::tells`). Told what is wanted (`FirstReads`,
    unasked; again at a wake-up when silent for 15 s), it answers at once, hidden or idle too; no answer
    in 5 s: gone, what was left to it goes out in the next run, until a page speaks again. A closing page cannot say so
    (its last message does not reach the node), and silence proves nothing: v475 took a page silent for 1.5 s as gone
    when a change came; the owner's node had just delivered nothing for 3.6 s, and the delegate then waited on the
    network for 64 s, twice, the open page's requests refused. A newcomer's ask just after the page closed would then wait
    for a wake-up (measured: 21 to 55 s, v475 2 to 25): its node asks once more after 6 s (`history_round::soon`).
  - A PAGE SAYS IT IS HERE FROM ITS LOGIN ON (12-27, `upkeep.js`, every 3 s), not only once its device is placed: a login
    by the words on v481 spoke only while it got something, was taken as gone after a read not answered in time, and waited
    9 minutes behind the login build's own reads (k139: 300 s of 420; with it, none).
  - THE DELEGATE'S OWN WAIT IS NOT THE PAGE'S SILENCE (12-27, `first::got`): it hears nobody while it waits, so after one
    of 5 s or more a page heard within 3 minutes is asked anew before anything more is read here. A tool's request asks
    no page: what it is answered reaches none.
  - THERE IS THE NODE'S WORD, not the page's (`first::there`): a contract the page got and its node did not keep is got
    again at once, twice, then once a wake-up; never read from the network here while a page is (12-28: the publishing
    node's open page unanswered for 15 and 38 s). The same for following what this node made and no longer holds
    (`lib.rs` `send`): with a page open its place is given back. A read of 5 s or more here is said in the trace, with
    how long since a page spoke.
  - NO PAGE: the network is asked as before, nobody waiting behind it; what a page that left did not say is let out by
    the next runs. The daily reading of what the node keeps (`kept.rs`) goes on either way: with a page open it reads
    what is held, and the page gets back what was let go; with none
    nothing is asked of the network: what was let go waits for a page's own pass (`keep.js`: tables and files) or a day's
    reading that finds a page open.
    IN ORDER, AND AGAIN AFTER A NODE's START (12-26): the app's two sites and what the account is found by — its directory,
    key log, devices, inbox, its spaces' catalogs — (followed too: never let go), the tables' heads and the bags (one
    contract, one state: nothing makes one again; each read four times after a start, for freenet weighs a contract's
    distance as well), the tables' blocks, the files, the app's packages last; a
    start (`NodeStarted`) begins the pass again, sites, heads and blocks at once. Four full nodes moved to 1.0.0 with no
    page open let go of the loader's site in 25 min, and of a board's head: a pass took 6.5 h, once a day.
    A DIRECTORY WITHOUT ITS FOUNDING ROW (`storage.js` `founded`) says what it lists, never what the account has none of:
    a page answered "not there" for a lost one makes a new one, and all the old one listed read as never made.
  NOTHING IS WRITTEN FROM AN OLD COPY (12-25, `write::signed_with`, the one place the node signs a tail: the card, the
  account's channel and tables, its feeds in spaces). A step built on a copy without the last one, sent as a whole state,
  takes that one's rows away. So, before a step is signed: (1) the node's own store is looked at in that very run
  (`Host::node_holds`, no request): a later step there, or another at the same place, and the write waits for a fresh
  read; (2) the identity signed further than the copy reads (a page's step on its way, or one that never landed): NOT YET
  SEEN IS NOT NEVER LANDED, as the page's own rule (`FORK_WAIT`): nothing is written for 2 wake-ups, the tail is read
  once more, and only still without that step is it written past; (3) a tail the node no longer holds says nothing, and
  is waited for afresh. The rounds that wanted the write run again after the read. Measured on d90aad2f (0.2.181): a new
  account's page listed `posts` on its card, the node wrote its own row over it from the step before, 10 accounts of 15.
  WHAT ELSE PARKS: a PUT or UPDATE whose contract asks a RELATED contract the store lacks. Tails, bags, sealed blocks and
  pieces ask none. An UPDATE of a
  contract the node does not hold is answered with an error at once.
  (History: 11-26 to 12-22 the page read first and handed its STATE over, two copies of a fact with two clocks; 919dd753
  removed the page's word and with it the rule, and v467 to v472 parked again. This keeps one read path and the rule.)
- **A WRITE IS SPACED (12-05, G2c 3c/3d.5).** freenet 0.2.146 DROPS a routed UPDATE that reaches a peer within 100 ms
  of the same sender's previous UPDATE of the same contract (`node.rs:1763-1772`, `update_rate_limit.rs:429-437`, class
  `request`) and never repairs it (`node.rs:1876-1881`) — live k92 (12-02, new-r1): B's card seq 2 and 3 sent 87 ms
  apart, seq 3 dropped at fx, fx never took B's card again. ONE RULE, ONE SENDER, ONE UPDATE OF A CONTRACT PER 100 ms
  (`data::update_wait`, `UPDATE_GAP_MS`): a later one is HELD to the gap's end and then sent AS ITS OWN DELTA. NEVER
  FOLDED INTO A WHOLE STATE: a whole tail absorbs by RANK, so it overwrites a step ANOTHER device wrote at that seq (the
  account's card and channel, a space feed: one data key, every device) where a delta is refused and the fork read
  again. (The first build of this rule sent the latest whole state; live k95-long-tree on 68089d8, 12-06, lost an
  operation of the account's tree for good — "1 predecessor on no feed read here" — in a run where both pages sent the
  shared card as whole states. The overwrite is the rank merge's, shown by the core test; that run's lost step was not
  traced further.) Already spaced: sent as it is (the rule adds no operation). The PAGE (`core`
  `send_spaced`/`send_held`, storage's one `step`: "write spaced") and the NODE (`door::spaced`: a run's output leaves
  together, so ONE UPDATE OF A CONTRACT A RUN and none within 100 ms of its last — by the run's clock,
  `door::set_now_ms` — a later step HELD in order, `door/spaced`, and sent by the first run past the gap). Measured on
  9d8cf1e (sim, 20 seeds, every scenario): a node's run sent two UPDATEs of one tail (`dd1927b5`, device-joins seed 4) —
  the second dropped (I-p). Not covered: a page and its own node's delegate updating ONE contract inside 100 ms (the
  node is the sender of both; no shared clock). Tests: core `a_second_update_within_the_gap_is_held_and_sent_as_its_delta`
  (held 13 ms after 87; the Tail contract's merge takes it on the step before and refuses it on a host that missed one;
  control: past the gap, at once); sim I-p (every UPDATE a node sends lands — the network's 100 ms drop always on,
  `sim_tests::emit`; control `NoSpacing`).
- **VERSIONED COPIES (12-06, G2c 3c/3d.6) — a reader behind a step some record names reads that step from a contract it
  never held.** THE GAP (freenet 0.2.146, read in its source): a node holding a copy of contract X with interest answers
  every client and delegate GET of X FROM THAT COPY (`client_events.rs:180-187`, `1142-1171`; no GET option forces a
  network read); a re-subscribe sends no state; a push it missed is healed only by the summary heartbeat (≥ 300 s, 64
  contracts a round — `node.rs:1872`, `3383`). A GET of a contract the node has NEVER held goes to the network, and a
  client UPDATE carrying a newer signed state is merged and tells local subscribers (`executor_impl.rs:2376-2414`).
  Measured: k85-two (fy's directory UPDATE `BROADCAST_NO_TARGETS` though fx subscribed; fx saw it 139 s later), k92 #3
  (B's history asks in A's inbox seen by A's node 328 s later), k87-rot/k90 tree gaps. THE RULE, ONE, page and node:
  - WRITE: every tail step either writer makes ALSO puts its whole new state as `V(X, seq)` — the SEALED contract's code
    (first valid state stays; no new contract code), params `data::versioned_address(X, seq)` (blake3 derive-key
    "craftworks 2026-12-06 versioned copy" over X's id ‖ seq), state X's state at that step. ONE write site each: the
    page's one step (`storage` `step` → `core.tail_versioned_put`), the node's one signer (`write::signed_with` →
    `versioned::wrote`, sent with the run's output). Self-verifying: a reader takes a copy only as X's state at the step
    named or past it (`data::tail_state_seq`: X's params, its signature) and only as an UPDATE of X, which X's own
    contract validates — a forged V is a miss, never a state. Not copied: the lifecycle journal (`moves-<day>`, ~275
    steps a probe) — no record names its steps, so no reader is ever behind one by evidence, and each copy is one more
    contract a node holds (nodes evict by count). VERSION per type: a tail — its seq. A SET or a BAG (12-06, G2c
    3c/3d.7 — one rule, `account::versioned`, `data::behind_element`): the ELEMENT's identity, as a reader names it from a
    record it holds — a devices contract: the device's node key and the key-log key its credential is signed by
    (`devices_element`; a rotation re-issues a credential: a new element, a new copy); a space's writers bag: the writer
    its open item lists; any other bag: the item's hash. V's state: a ONE-ELEMENT state of X (valid under X's own merge,
    a union); read, it is an UPDATE of X that adds it. Write sites, through the doors: the page's `node.setCopies` (from
    `index.drop` — a writers list's open item — and `identity.putDevices`), the node's `versioned::wrote_element` (its one
    writers-bag item, `write::rows`), each queued with the write. An INBOX item is NAMED by its putter where the inbox's
    owner reads (12-07): a history ask — an entry's first — and the first answer to each inbox write a row
    `inbox/<address>/<item hash>` on the putter's CARD (`history_round::ASK_ROW`; `owe`, then `card_step` in the same
    run) — the card every member's round reads of each listed account whatever the writers bag holds (first on the key
    operations' feed: sim long-feed seed 358 at 1000 seeds, the owner's bag lacked the asker, its feed never read) — and
    put `V(inbox, item)`; the owner's round reads a named item its inbox copy lacks from its copy (`picture::space`,
    `Reading::card_named`) and opens it at the next wake-up (live k92 #3: B's asks in A's inbox unseen 328 s). Sim: an
    inbox put unseen until freenet's heal; I-v (every named item held) and I-f (history entered by itself held) at the
    FIRST rest; control `NoNamed` caught (self-enter, join). A PAGE's own sends (a friend, an invite, a circle's
    credential — `index.send`) are named nowhere yet: still healed by freenet's heartbeat (said, not built).
  - READ (`data::behind` — one rule; the page's door `node.versioned`, the node's `versioned::want`): a reader holding X
    at `a` with EVIDENCE of `b > a` reads `V(X, b)` — never held, so the network answers — and takes it: into its copy
    (the page's tail; the node's door copy, merged by X's rank, `door::merge_copy`) and as an UPDATE of X on its own
    node (merged there, X's subscribers told). Evidence-driven only: nothing behind, nothing asked. EVIDENCE, every kind
    the code has: (1) a VERSION in any feed of a table naming the step it replaced in another writer's feed past the state
    held (`craftworks_feed::named_behind`, page `remerge` and node `picture::space`); (2) a state of X read before here
    (`picture::behind`); (3) this identity's own signed step of X (`picture::own_signed_unread`); (4) a STANDING picture
    that names a step without its seq — an operation waiting on a predecessor no feed read holds, this account not
    placed in, or not listed on, a space its mandate names (`versioned::next`: the feeds such a step is written in —
    key operations, acts, and the catalogs that list them — each its NEXT step `V(X, a+1)`; and the writers bag's copy of
    every member device it does not list; the round marked to judge again while it stands — 12-06: on 85a5de0 every feed
    read was probed, live k90 9 misses of files' and other tables' steps; asked once instead of on the backoff, a step
    made just after its one ask was never read at rest — sim kick seed 21, I-v — so the backoff stays);
    (5) A SET LACKING AN ELEMENT A RECORD NAMES (12-06): the writers bag as read not listing THIS device though its
    identity signed its catalog in the space (`picture::space`; sim enter seed 36 — the bag's push lost, C read only
    the others' feeds and entered over its own entry, never placed), a member's devices contract lacking a credential
    their card names (page `directory.devicesRead`, node `table::Reading::devices_lack`, the account round), the account's
    devices lacking this device's own credential on the key log's current key (`account_round`: judged without itself
    it took itself for gone) — `V(X, element)` read, the picture SHORT while it is wanted; the page's account directory
    (a TAIL) not listing a device the account's tree places (`storage.writers`: its next step read — live k87-rot #1 on
    85a5de0: fx's directory held at seq 3 for 2.5 min, fy's listing pushed and lost, fy's pins never opened). Bounded:
    a copy not there is asked `data::VERSIONED_TRIES` (4)
    times on the backoff (1, 2, 4 wake-ups; the page 5 s doubling), an ask unanswered 3 wake-ups is a miss, then SAID
    ("its copy not there after N asks — left to freenet's own heal") and not asked again for that step for `GONE_FOR` (8)
    wake-ups (the page: 8 minutes) — and when that runs out the rounds that read X judge again (`versioned::woke`): the
    evidence, if it stands, asks it again (sim self-enter seed 305 at 1000 seeds: a copy let go mid-round, its four asks
    unanswered, was never asked again — the node held a feed one step behind at rest). With a page open the page gets what the node lacks (§2 "THE PAGE ASKS THE NETWORK").
  - THIS NODE's OWN COPY: the state a node wrote, once its write is ANSWERED TAKEN (`node::put`/`updated` ok), is never
    read back as less — an answer below it, or NOT THERE for a contract it made, merges with it by X's rank
    (`versioned::own_over`, in `door::got`/`notified`); a write refused or still out is not (a step never landed is never
    built on — sim long-feed seed 9). (Live k94-keys-late r3 on e6ff36a: a fresh account's node PUT its channel with its
    first 4 rows, then its page's reads for it answered "not there" for 7 minutes — on 0.2.146 a delegate-made contract
    reaches its own node's client GETs only once another node has it, `upkeep::NEW_CONTRACTS_REACH_THE_NETWORK` — and
    the space's create was refused every time; not reproduced in 3 runs on c32cb9e — the trace ring had rolled over.)
  - RETENTION: a reader needs only the step named, and any later one serves it too: old V are never read again; being
    unsubscribed, a node evicts them first. COST (cost gate, owner shape, 16 min): the node's copies 5 puts, 11 140 B =
    696 B/min, of 1 167 B/min it writes in all (a copy is a whole state; a step a delta).
  - THIS NODE's OWN ELEMENT: a set element a node wrote (its writers-bag item), its write answered taken, is never read
    back as absent — an answer of X lacking it merges with it by X's union (`versioned::own_over`).
  - THE RESIDUAL, stated: a push lost of a step NO record names (a page's own inbox send; the last write of any contract
    with nothing after it and nothing standing that names it) is healed only by freenet's heartbeat. Sim (`sim_tests`, I-v):
    pushes dropped 1 in 10 and an inbox put unseen 300 s, never healed during the run; at the first rest (no heartbeat)
    no node holds less than a record it holds names; at the second (the heartbeat on) every invariant. Control
    `NoVersioned` (c32cb9e's node): caught in every space scenario.
- **A NODE's OWN WRITE GOES OUT IN THE RUN THAT DECIDES IT (12-02, G2c 3c/3d.4).** A write others need — a card's
  member, a key change, a binding, `departed`, a flush — is in the output of the very run that decided it, page open or
  not: writes pass the door (above; an UPDATE of a contract the node holds is a local upsert and a broadcast, it parks
  nothing — 0.2.146, measured 3a), and nothing a round decides waits for a later run, a wake-up or a page's next write.
  (The one wait: a write into a BAG this node does not hold is read first — `door::hold_first` — and sent the moment
  the read answers.) THIS ACCOUNT's MEMBER ON ITS CARD (`beekem`: `{ cred, leaf }`, what anyone adding it reads) is its
  NODE's: the account round that reads the card naming no member its data key signed writes it in that run
  (`account_round::own_member` — the head's card only, never over a member there, never on a card due a flush); no
  page writes it (group-check bans `setMember` and a page's `beekem` put). Measured on 8750b33 (k92 traces base3cd3,
  final3cd3): the page wrote it only in `keys.js` `cardReady` after `directory.publish`, which a fresh registration
  refuses ("not yet placed in the account's tree"), and the members job that also wrote it went with 3b — B's card
  named NO member in 5 of 6 runs (A's node "no member on its card" to the end; both k92 FAILs among them). (The "card
  member written a minute later by the node" read of those traces was two cards under one log name: A's card's pushes
  and B's own flush when quiet.) Account tests `g2c3cd4_the_node_writes_its_member_on_its_card_in_the_run_that_reads_
  it_missing` (page open and away; control: a member there, never written; `NO_OWN_MEMBER` — 8750b33 — none); sim I-o
  (every account scenario begins from a fresh card; control `NoOwnMember` caught in device-out). Live (12-05, a63fd7c,
  k92 ×5, all PASS): B's member on its card as fx reads it 8.5–13.7 s after B began registering (k92 `MEASURE`).
- **A PREDECESSOR NOT STORED COUNTS (12-06, G2c 3c/3d.6, `craftworks_feed` — the merge every page and node runs).** A
  feed keeps one value per key, so a writer replacing its OWN row drops the version it replaced; its new version, naming
  a predecessor no feed stores, counted a chain of 1 and tied with another writer's FIRST version of the row — the higher
  writer key won. Live k90-kick-closed r1 on 82a575a: newcomer C's page wrote a salt (n 0) in its own feed while the
  owner's feed did not read there yet; the owner's node re-keyed (salt n 1, replacing its own n 0); C read the re-keyed
  file row (n 1, only in the owner's feed) beside the salt n 0 for 120 s — C's key the higher (both passing runs: the
  owner's key the higher). A version naming a predecessor replaced something: it counts it (`unseen_counts`), whatever
  is no longer in view. Test `a_version_whose_predecessor_is_not_stored_outranks_a_first_version` (control: two first
  versions by id; negative control: the rule before reads n 0).
- **A WRITER GOING OVER ITS OWN VERSION NAMES WHAT THAT ONE NAMED (12-28, `craftworks_feed::names`, every page's write).**
  The version it goes over is dropped as the new one is stored, so naming it cut the chain there: with one row edited twice
  running on device A and twice running on device B, B's second version counted 2, as A's, and A's older text came back
  where A's key is the higher (private nodes, 0.2.160: every second write). Named so, a writer's next version stands where
  its last one stood. A row DELETED elsewhere: the deletion is named. Before a write on an account's table its other
  devices' feeds are read (`othersRead`). Test `what_was_written_last_is_shown_however_often_each_device_wrote` (control:
  one's own dropped version named). NOT in the node's own writes (`delegate/src/write.rs`), a login build's change.
- **ONE READ STATE, one mark (10-24).** What a read gives carries this state — `ctx.stated(value, state)` — and a read
  made of parts takes the LEAST decided of theirs (`ctx.least`: any `unknown` → `unknown`). Rooms, items, Discover's
  lists and an app's frame (across the host) pass it on; a failed part keeps its state (`ctx.total`), never a plain empty
  list. The view draws "Still arriving…" for `unknown` and reads again. No second mark beside it (an `arriving` flag, an
  `answered()` check): computed again at each layer and dropped by one, it drew "no posts" for a list still arriving
  (`tools/read-check.mjs` fails one).
- **Defaults deny.** A policy, card or role not read is `unknown` and treated as the narrowest choice, never "anyone".
- **R6 — Read once, then followed (owner 10-15: "we should not be making unnecessary calls … not using the same data
  already available").** Every contract that can change (a tail, a bag, a key log, a register) is read through ONE door,
  `node.contract(id)`, which keeps its read state per contract: `UNKNOWN → ASKED → HELD`, `ABSENT`, `STALE`. The first
  read SUBSCRIBES; a push keeps the core's copy current (`HeadChanged` stores the state for every contract, not only
  tails) and fires `node.onContract(id)`. A read of a `HELD` contract answers from that copy — no GET, whatever the
  caller calls it (`fresh`, `strict`, a re-read on an event). `ABSENT` — and a read the node left UNANSWERED (12-05, G2c 3c/3d.5:
  `UNKNOWN`, never "not there") — is asked again only by the door, on its one backoff (5 s doubling to 5 min) while
  someone follows it — a TAIL so read is read again when it answers (`storage` `read`), as an absent one is. ONE COPY
  PER CONTRACT (12-06, G2c 3c/3d.5): the core kept a contract's state in a TAIL when one was open and else as a plain
  read (`got`); a tail opened after a plain read of the same contract (a read its node holds, followed for it —
  `identity.followForNode`) held nothing, and the door's "held" answered it "present at seq 0, no rows". The core TAKES
  the held state into the tail as it opens (`Core::tail_open`; core test
  `a_tail_opened_after_a_plain_read_of_its_contract_holds_that_state`, negative control 82a575a's core). Live upgrade
  gate on 82a575a (12-06, gate2 and gate3): B's reloaded page read A's card so, counted A no device, and opened no feed
  of A's for 10 minutes ("its card read with no member — present at seq 0, rows none"). A person's DEVICES that did not
  read are SAID and NOT KEPT (`directory` `unread`, R4): read again on the next ask, their card or key log followed. A
  reconnect marks every `HELD` contract `STALE`: read again
  once, subscribed again. Work done once per device (the key-history walk) is never re-derived on load. Content-addressed
  reads (tree blocks, file pieces, the site) never change: read once per page, held. A PAGE of a tail being read is
  JOINED by an identical ask (its range, start, order and limit — `storage.pageOf`), and a late page tells its readers
  once; a held tail read again that answers the same tells nobody (11-05, v457: identical page asks stacked every
  1–2 s while the first were open, each a key ask, and the identity's queue filled).
  A KEY ASKED ONCE IS HELD (11-26): a table's key — its own, an epoch's, the newest to write with, and a "no key for that
  epoch" — has ONE holder on the page, the identity capability (`identity.tableKey`/`tableKeyAt`, every caller through
  `access.key`/`keyAt`: an open, `sealNewest`, `rekey`/`epochKeys`, the reopen, `index`, `diagnose`), which answers it
  from what it was told until it CAN change. Only a call through that capability changes one, and it drops what it may
  have changed: a generation held, kept or marked to write with, a handover's — that space's keys; a grant or a revoke —
  the account's; a login, a logout, a forget, a rotation, the node asked to follow now — every key. What the node does on
  its own is said to it by its reader (`identity.keysMoved`: upkeep's absorbed decisions, a history it kept). An ask in
  flight when its space moves answers its asker and is not kept. A generation HANDED with the same secret again (a
  history answered again, a walk repeated) is not sent again; another secret for it (a fork healed) is, and moves its
  space. So a `craftworks:keys` event, a walk over every open table, or a re-key pass with nothing changed asks the
  identity nothing (11-25, v459, the owner's page, 65 minutes: "the key of …" 1,136, "keeping a generation's key to
  read" 257; ~30 identity requests a minute idle — every keys event asked every open table's newest key and every
  epoch it could not open again). `tools/read-check.mjs` fails the
  build on a GET, a consuming `take_got`, a `backoff` or a fresh flag anywhere else.
  THE FOLLOW BUDGET (10-24): the node lets one connection follow at most 500 contracts and has no unsubscribe — past it
  every subscription is refused, the page's own included (fx, measured: a fresh account could not register; a Discover
  over hundreds of public spaces had spent them). FOLLOWED BY INTENT: what a member reads (its account's tables, its
  spaces') is followed, up to 400 a connection; what is read from OUTSIDE (Discover, a public space one is not in —
  `storage.readOnly`) is `READ` — fetched without following, kept, read again on the next ask after 60 s — and never
  spends the budget (fx: Discover had spent it, and a newcomer's join was never pushed to the space's owner). A tail
  opened from outside and then by a member is followed from the member's open on. A new connection starts a new
  budget, what was followed followed again first.

Callers: `const st = await t.decided(); if (st.s === "absent") create…; else if (st.s !== "present") wait`.
`ordering.tail.from()` returns `undefined` on unknown; `commitFrom` passes it through.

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

A person's SEND is a save they wait on: sent through the ONE action (`theme.action` — a comment, a chat message alike):
its text kept and "Sending…" said until it is HELD, cleared only then; REFUSED, the text stays with why (10-22: Chat
cleared the text at once and its refusal came up to 2 minutes later — the person gone, a message "lost"). The JOURNAL
keeps each change ONCE across pages: a step (nothing moved) the same as the last of THAT STEP recorded for its key, with
the same reason, is not written again, by any page or load, whatever other steps came between; a move of the key starts
it afresh (10-22: one refused key tree recorded dozens of times an hour; 11-05, v457: a check saying three steps each
pass — each after a different one — wrote all three every ~3 s, 237 moves in 25 minutes). A WRITE checks the newest key
of the table it writes only — the walk over every open table is the keys' event's (10-22, measured live: a chat send
waited ~20 s while each table open on the page asked the identity for its key, one after another).


### A busy login build (12-24)

A delegate waiting on the network runs NOTHING else, up to 75 s a wait, wait after wait (freenet 0.2.160; v468, the
owner's node after a login: four in 6 minutes, on subscribes peers did not answer; since 12-25 only with no page open, §2 "THE PAGE ASKS THE NETWORK"). Meanwhile the node keeps 8 requests
for it and refuses the rest, naming nobody ("operation_error"). So a page asking its login build reads **silence and a
refusal as BUSY, never as missing** — a build the node lacks, it says so at once. It waits 80 s for an answer (asked again
sooner, the question takes another of the 8 places), asks again on a pause after a refusal, registers only what the node
said it lacks (or after two whole waits of silence), says so on the page after 8 s (`lifecycle` machine `login-build`),
and opens by itself (`identity.js` `askWho`). Before: a Register after 10 s of silence, refused too — "Could not load".

### A login ends at its PIN (12-25)

The dialog closes as soon as the PIN is accepted and the page loads again. Measured on the owner's node (v469): 181 s
between the two. ONE thing may be waited for: an earlier build that still holds this account's keys, because only the PIN
opens it and the reload forgets the PIN. It is waited for once per account and build (B10), only the keys this build lacks
are sent (`identity.js` `keepLacking`), several at a time, and the dialog says so. Everything else goes on after the reload:

- **the journal** — the moves owed ride over the reload in the frame's `window.name` (`lifecycle.carry`; the one thing the
  sandboxed frame keeps), read and emptied by the page after it, taken only by that account's session. No secret goes in
  it, ever. It holds nothing once the page is closed: B7 stands.
- **the sweep** and reading the builds that were slow — `auth.houseKeep`, a job 45 s after the page opens, once a visit.
  Closed early, it goes on at the next visit (the sweep goes oldest first, so the newest 8 tell whether it is done). A
  build found still holding the account is said (`owed`), never passed over: the next login reads it.

Past 5 s the dialog says what it is waiting for and since when. A login build waiting on the network answers no PIN for up
to 75 s a wait ("A busy login build"): the page can only say that.

### A visitor (12-27)
Owner: "for public pages, the popup for login is obstructive … Login only to post / upload", and the logged-out Home "need to
be change the same as logged in layout with login / register because current logged out home can't navigate to public
pages of each app". So:
- NO PAGE OPENS THE LOGIN DIALOG BY ITSELF. It opens from a Log in button (`login.buttons`, `login.enter`) or when a visitor
  does what needs an account (`space.loginNeeded`, on their click or key). A write of the page's own asks nobody: a table's
  write says whether it is the person's (`put(key, value, user)`), a visitor's table (`guestTable`) too. (Counting what was
  watched is one: every 30 s, it opened the dialog on whoever had just clicked.)
- WHAT IS PUBLIC OPENS. The manifest's `access: "login"` names only apps with nothing for a visitor, and Chat's and
  Contact's own pages (their Discover is public). There, and where a page answers that it is for members
  (`refused-expected`), `login-page` stands in the page's place: what it is, Log in, Create an account.
- A VISITOR's HOME is laid out as anyone's: the widgets of what is public (those with nothing yet left out), and "All
  apps"; `ctx.entryOf(app, { guest })` opens each app's public side. The top bar has the two
  buttons where notifications, mentions and tasks are for someone logged in.
- NOTHING TYPED IS LOST AT A LOGIN: it starts the page again at the same address, so what would be typed first (a comment, a
  form's answers) is not offered to a visitor; a button there asks.
- Checked by `k142-visitor`.

### A new account's start (12-27)
The UI audit: a new account had no name, met every app at once, and found its own card only in an app's side panel. So:
- A NAME AT SIGN-UP, which may be left empty. The page starts again right after the account is made, before its card can be
  written: the name goes over that reload as the journal's moves do (`life.chosenName`, in `carry`; a name is public, no
  secret goes that way), and `header` puts it on the card.
- FIRST STEPS on Home for someone in no space: a name if there is none, join a space, make one, write a post. Each goes once
  done, all of them in a space or when put away (the account's `stepsDone`). Read decided only: spaces still arriving on a
  new device are not "no spaces".
- YOU in the top bar (your picture): your card, Settings, Log out, where a visitor has Log in.
- Checked by `k143-first-steps`.

### Large writes at once (12-25)

Since 0.2.180 freenet runs 4 PUTs over 64 KiB of one connection at a time (state, contract code and params counted: every
file piece, a table's first PUT), queues 64 and refuses the rest, naming nobody (`client_put_admission.rs`, their #6679;
0.2.160 has no such bound). A page sent 72 pieces for a 12 MB file, up to 144 for a larger one. A nameless refusal goes to
the first question waiting that takes one: a write that landed read as refused, and the one refused was waited on for its
60 s. Measured on v468, two private nodes: 12 MB in 62 s, a post saved meanwhile 60 s (0.2.160: 2 s and 1 s); k104-saved stopped the same way
after a sign-up. So `node.ask` sends **at most 32 large writes at once** (24 of them a file's pieces, so a save made
during an upload goes ahead), the rest in the page's own queue, whose wait counts against no deadline. Small writes are
never held. Gate `tools/node-large-writes.test.mjs`.

### A table's waiting rows, full by bytes (12-25)

A table's writes wait in its tail and go into its tree at 32 rows (`data::FLUSH_AT`), or once it is quiet for one to two
minutes. The tail also holds at most 262,144 bytes. Rows with a small picture (a song's cover, a photo's preview) reach
that first: 40 photos picked at once stopped after 20, and every later save of that table was refused. A public table stayed
so on every page opened later, since its quiet flush waits for a write there. So a write the tail refuses as full
**flushes and is made again, once**; several rows over the limit on an empty tail go in halves. Nothing that waited is
dropped, and a table a page left full takes its next save. Gate `tools/storage-full.test.mjs`.

**The publisher** (`put_all`, publish/src/main.rs) holds itself to 64, under the 68 the node takes. That was not enough
when the node's peers went silent: a large PUT holds its place for the 60 s the node waits for a peer, the publisher gave
up after the same 60 s and sent 64 again on top of what was still queued. Four empty 0.2.180 nodes, three of them stopped
for 75 s: 5 minutes, 5 of 1,527 pieces lost. So each try is **a connection of its own** (the earlier queue goes with
its connection), it waits 90 s, longer than the node does, and a refusal that names no piece takes its place out of the
window. The same fault then: every piece in, and no faster (the node's own 60 s waits, 4 at a time, are the time).
Releases before 10-31 (v446) send everything at once: publishing one of THOSE trees to an empty 0.2.180 node
loses pieces, whatever this tree does. Check `tools/cloud/publish-empty.sh`.

### A page's first load (12-25)

Measured with every answer 310 ms away, as the owner's node (his v468 trace), two private nodes, freenet 0.2.160, logged
in, Home: a first load 34.8 s and 820 requests, a repeat 11.9 s and 207; after the below 4.2 s and 3.1 s.

- **THE PACKS**: `pack-code` (every package of our own JavaScript, 3 + 8 pieces) and `pack-wasm` (the compiled code a
  logged-in page needs, 9 + 8), gzipped, named by `manifest.packs` with their entries (`publish/src/main.rs`). Both are
  asked for as the manifest is read; a package comes out of its pack, checked against its own sha256. Every package is
  still published by itself: a pack 10 s late or wrong, its packages are raced one by one as before (`loader.js` `fromPack`).
- **Nothing is sent that no page uses** (the two packs 4.0 MB to 2.3, on the wire). Our own JavaScript goes without its comments
  (`tools/strip-comments.mjs`, where a parser finds them; every line keeps its number, so a reported fault names the line
  in this repo). The login build's code, 1.35 MB, is in no pack: the core is made from the build's NAME (the package
  `identity-build`), and `identity.js` fetches `identity-wasm` only when the node says it lacks the build. That one load,
  the first on a node after a new build, takes about 0.8 s longer than with the code in the pack; every other is shorter.
  **No page waits for it (12-29)**: a node that says it lacks the build has nobody logged in, so `identity.who` answers so
  at once and the page opens for a visitor. The code is fetched 15 s after the page is drawn, or by the first ask that
  needs the build (Log in, Create an account), and every such ask waits for it. A session the node still held for that
  build is found then, and the page starts again as that person's. A node that answers nothing is waited for as before.
- **The bars and the page fill at the same time**: a side panel waiting on the login no longer keeps the page's body from
  starting; a bar that fails is filled again by itself and never fails the page.
- **The first screen** (`wrapper/index.html` `#boot`, moved by the loader's `first`): the page's shape at once, a bar that
  follows what arrived, words after 2.5 s, and after 3 min that it is taking unusually long and what the person can do,
  while it goes on being tried. A failure is said there with a button to load again.
- **THE RUNTIME IS IN THE APP's OWN SITE** (`runtime/<sha256>.js`), with the manifest that names its hash; `boot.js get`
  takes it there first.
  A node gets the app's site and the loader's apart, and either may stay behind (12-25, v470: the owner's node had the
  new app and the loader's site of v469, whose `runtime.js` was another; every page waited 120 s and failed). For
  an app's site from before that, the loader's site keeps the runtimes of v467 to v470 (`loader/runtime/`). Still apart is
  the loader itself: a new app must run on the loaders before it, and a new loader must run the apps before it.
- **A publish switches the app's site only once the loader's site is on every node asked** (`publish/src/main.rs`
  `holds`): the one published through, and those in `CHECK_NODES`. Otherwise it stops there and names the node.

### Earlier builds on a node (10-31)

Every identity build a node ever registered wakes every minute, all on ONE node-wide duty budget (freenet 0.2.146:
100 ms/s across delegates, 10 ms/s each; a wake-up finding either spent is skipped). Its code cannot change, and only
two things stop it: its member RETIRES it (a login on a newer build, with the PIN), or it is UNREGISTERED. An account
nobody logs in to again never retires its build — measured 10-30 on fz: 41 such builds, 670 ms a wake-up each,
starved every build, the current one woken 2 times in 10 minutes. So a login also UNREGISTERS the earlier builds nobody
on the node is using: their secrets stay on the node's disk, their code is ARCHIVED with every release
(`identity-wasm@<code hash>`, listed by `identity-archive`), and a login of an account one holds registers it again.
What the node keeps for this is the CURRENT build's, in its delegate: each unregistered build's account list
(`Request::Park`: its accounts, or that it cannot say), and the builds a login is using now (`Request::Using`, for 10 wake-ups).
A login READS the builds into the machine ONCE, eight at a time (a build not answering costs its 30 s once, not once
per walk — 10-31, gate: 161 builds read up to five times a login, 30–122 s each), and its walks move what it read.

**Invariants:**
- **B1** a PIN goes only to a build that cannot say whom it holds (`CANNOT_SAY`, `SILENT`, `UNREGISTERED{cannot say}`), or
  one naming the account (`LISTS`, `UNREGISTERED{accounts}`) (no try
  spent where it opens nothing; 10-30 and 10-31: builds locked by a walk's PIN). THE ACCOUNT is the one the person
  chose, and it is chosen BEFORE a PIN is asked (owner 12-24; until then the form preselected the one named from the
  lists): the dialog preselects none. **A PIN IS ONE ACCOUNT's** (owner 12-24: "why different account can't
  use the same PIN?"): two accounts here may have the same one, and nothing — an answer, a count, a log — says that a
  PIN is another's. The identity keeps each by account and PIN together, counts wrong tries by account (five lock that
  account alone; only its own right PIN takes one back, its words all), and
  keeps ONE PIN an account: its words set a new one, which cancels the old and ends every site's session it opened —
  in the earlier builds' data too, BEFORE this build has the new one (`auth.cancelOldPins`, B11; v467 and
  older give a member on the PIN alone: one only they hold keeps its old PIN there, where no page asks it), and takes a new member of an account already
  here only with that account's data key. Every PIN ask names the account (`Request::ForAccount`), an earlier build's
  too (`identity.askPin`). A build from before it (v467 and older) reads only the PIN: what it hands of another account
  is told as a wrong PIN, with no count (`tools/identity-pin.test.mjs`).
  A login by code that names no account goes to the one NAMED FROM THE LISTS (B7). Its PIN goes to the newest build naming it; a wrong PIN there is a wrong PIN
  (no find walk follows). None nameable while some build lists an account: the person picks. Only for an account NO
  build lists ("another account", one chosen that none lists, or none listed at all): the find walk, over builds that
  cannot say — never a PIN to a build that lists (11-06, v458, the owner's first login: the PIN came before the list,
  the find walk refused every build listing the owner and took the member from an older one that could not say).
  This build is no exception: a chosen account it does not list, while it lists others, is never its PIN's, and an
  account found on no build is `missing` ("not on this node's login"), never a wrong PIN — a wrong PIN only ever
  comes from the build that holds the account (11-27, gate107-1: B's member held only by a candidate build never in
  this one's history; this build, listing 6 others, counted B's right PIN as wrong — `tools/auth-walk.test.mjs`).
- **B2** an account a build lists is listed by the login after that build is unregistered (its list kept FIRST).
- **B3** a build ANOTHER login on this node is using (`Using`) is never unregistered (a login's own marks do not hold
  its own sweep: its walk is over by then — 10-31, gate: a sweep held back by its own walk's marks unregistered nothing).
- **B4** a `SILENT` build is never unregistered (what it holds is unknown).
- **B5** only an ARCHIVED build is unregistered (its code is there to register it again).
- **B6** the RETIREMENT walk asks (and registers again) only the build the member moved from and builds naming the
  account: one that cannot say whom it holds is left to the sweep, which stops its wake-ups — every PIN to it may open
  nothing and counts a try (10-31, fz: 35 such builds locked by walks; the keys of earlier builds came forward with
  each handover). The FIND walk (a login for an account no build lists — "another account") is the one walk that asks
  builds that cannot say: their code answers nothing else; once moved, the account is listed by the current build. It
  asks the builds still on the node FIRST and registers one again only after (the build an account last used is the
  one still registered — 10-31, gate93-2: 35 registered again and asked before the account's own).
- **B7** a login keeps NOTHING on the device: the page runs in the node shell's frame, sandboxed without
  allow-same-origin — localStorage, sessionStorage, IndexedDB, cookies and the Cache API all refuse (measured 11-25 on
  fx). Every login reads every build (once — above), and the account it names when the person names none is DERIVED
  from the lists: the one the NEWEST build listing accounts lists alone (this build first, then the earlier builds
  newest first — the account used last on this node); that build lists several, or none lists any: none (the person
  picks). (11-05 to 11-25: a record of the build holding each account, `craftworks.auth.held`, and of the account chosen
  last — both written to localStorage, both refused and swallowed: never kept in production; likely why the owner's
  login named no account and fell into the find walk.)
- **B8** the member is TAKEN (moved here) only from the NEWEST build naming its account (`take`): a build that handed it
  over while a newer one names that account is passed over: the account is listed, so it is logged in to by picking it
  (and a PIN given for an unlisted account that opens a listed one is said to open nothing — 12-24). A member is in every build from the one that made
  it to the newest it moved to; an older copy is stale — its epochs end where it was left (11-06, v458: the member taken
  from a build the v457 login had retired, while the v457 build listed the owner).
- **B9** the sweep never unregisters a build naming the account the login opened that the login did not retire (a member
  of that account whose keys were not gathered — 11-06, v458: the v457 build holding the owner's member swept). A sweep
  with no account named (a words login's) is as B2–B5; one cut short goes on at the next visit ("A login ends
  at its PIN").
- **B10** what a login leaves in an earlier build (12-24). **The session it opened there is closed** (`Lock`), its last ask
  there: a node gone back to that build asks for the PIN (measured: it showed the last account logged in). **An account
  whose PIN there is not its PIN here has LEFT that build** (`left`: its words set a new one here, and v467 and older
  give a member on its PIN alone): one try there, once — this build's kept list of that build is without it from then on,
  and no later login asks there for it. Before, each login of that account cost that build a try, and five lock v467 and
  older for EVERY account on the node. An account the kept list does not name that no newer build holds is still that
  build's. **A build that keeps its PIN (`kept`, B11) is left too, once every key there was read** (12-25: it stayed on the
  list, and every later login registered it again and read all its keys anew). **The kept lists go with an update**: each build keeps its own (`Park`), so a login reads those of the earlier
  builds too, the newest first, and keeps them here (before, an account only in an unregistered build was on no list
  after the NEXT update: only its words opened it). Nothing in an earlier build is ever erased.
- **B11** an account's PIN in a build that finds a member by the PIN ALONE (v467 and older: five tries for the whole node,
  one taken back by any right PIN) is REPLACED by one nobody knows, once every key it holds there was read by this login
  (`whole`: a build silent at any part keeps its PIN until a login reads it all); then the account has left it (B10). A
  build that asks for the account (`ForAccount`) keeps its PIN: a node going back one release opens with it. What it
  costs: back on v467 a moved account needs its recovery words. Its keys are still there, and its member's key — which
  the newer build hands on the account's PIN — sets a PIN there again. **A PIN set with the words puts no usable one
  there** (12-24; measured: a second change left the first changed PIN opening v467, a page closed within 2 s of a change
  the old one): the member this build holds has its PIN there replaced by one nobody knows FIRST, in every build naming
  the account, an unregistered one registered again for it; then this build gets the new PIN; then what was not read
  there yet is read on the unknown one (known to that page alone), and the account has left it. A page closed between
  leaves the old PIN opening the account in this build alone. Not reached: an account whose words were used here before
  any PIN login moved it (this build's member is another than v467's), and a build silent throughout; the trace says
  "NOT replaced" of the second.
- **B12** SILENT is not "nothing" (12-24, k91 on freenet 0.2.160: v467's queue was held 44 s, the page gave up after 30; its
  accounts were on no list, and the first login there kept it as one that "cannot say"). The login's LIST asks a silent
  build again as the PIN walks do (10 s apart, 7 times), its accounts shown as they come, and says when one never
  answered; a login that names its account waits no longer than for the newest build naming it. A login with the WORDS and
  a registration ask a silent build ONCE, and the list asks none while they run (12-28, freenet 1.0.0 cutting off every run
  of v493's build: a words login took 299 s, and each ask was another run in which the node answered nobody): they need
  nothing of it, and the old PIN there is one this build, now holding the account, never sends it. A build is unregistered
  only once its list was READ, and what it kept for others where that was asked (`unread`): "cannot say" is kept only
  for one that answered so. One already kept so is registered again and read by the list, the newest first, no further
  than the first that truly cannot say: every build newer than that one can.
- **B13** an account THIS build holds is opened by this build alone: its member is never taken from an earlier one, picked
  or not (its words may have cancelled the PIN an earlier build still has). This build's own list not answered is not
  "not here": the login says to try again, and asks no earlier build for the member.
- **B14** a build started only to be ASKED is put away at once (12-27, the publishing node: the login dialog, opened by a
  visitor, registered a build from October to ask whom it holds; nobody logged in, and it was still waking and writing
  hours later. Private nodes: after a login too — the housekeeping 45 s on found the list's own mark on it, B3, and ran
  once a page). The list registers it with NO mark (a mark is a login's), reads it, keeps its list or "cannot say", and
  unregisters it (`auth.putAgain`, by the sweep's own rules). One that truly cannot say is asked ONCE by each identity
  build, not at every opening (kept beside the lists as `asked:<build>`). **One left running is put away too** — by the
  list, and by a visit that is no login: the newest build kept as "cannot say" (what a list registers again; none older is
  asked), only when it was put away before, and not while any login's mark is on it, this page's or another's, nor when
  who uses it is not answered. A PIN walk that wants it meanwhile waits, and registers it again. **A sweep held back by a
  mark goes again** at the housekeeping's next run (10 minutes), until nothing is.

**Events** (the walk's answers and its acts; `—` impossible, `·` nothing). `take` (the member moved here from it) is a
step of `LISTS`, `CANNOT_SAY` and `SILENT`, refused where a newer build names the account (B8):

| State | answered: lists | answered: cannot say | no answer | missing | PIN asked (B1) | revived | retired | swept |
|---|---|---|---|---|---|---|---|---|
| `UNKNOWN` | → `LISTS` | → `CANNOT_SAY` | → `SILENT` | kept list → `UNREGISTERED`; none → `ABSENT` | — (asked first) | — | — | — |
| `LISTS` | · | — | → `SILENT` | kept list → `UNREGISTERED`; none → `ABSENT` | only naming the account | — | → `RETIRED` | archived, its list read (B12), not in use, not naming the account logged in (B9): list kept → `UNREGISTERED`; an account `left` it (B10): · without that account |
| `CANNOT_SAY` | — | · | → `SILENT` | kept → `UNREGISTERED`; none → `ABSENT` | yes | — | → `RETIRED` | archived, not in use: "cannot say" kept → `UNREGISTERED` |
| `SILENT` | → `LISTS` | → `CANNOT_SAY` | · | kept → `UNREGISTERED`; none → `ABSENT` | yes | — | → `RETIRED` | kept (B4) |
| `RETIRED` | · | · | · | · | — | — | · | archived, not in use: its list (or "cannot say") kept → `UNREGISTERED` |
| `UNREGISTERED` | — | — | — | · | naming the account, or kept as "cannot say" | archived → the state its answer gives | — | · |
| `ABSENT` | — | — | — | kept → `UNREGISTERED`; none · | — | — (no list: B1 cannot hold) | — | · |

### The node's rounds: one table each (10-20)

The node (the identity delegate, no page open) runs ROUNDS: a space's FOLLOW round (`upkeep`: its acts and key
operations read, the keys kept to the list — BeeKEM, or MLS for a space not moved yet), a space's FILES round
(`rekey_round`: a removal's new salt, each due file re-keyed), and the account's KEEPER and WITNESS rounds (`reads`).
Each is a state machine driven by answers that come back one at a time; prior art: Erlang's `gen_statem` (a
function per state over every event, an unexpected message handled explicitly, never dropped by a default) and a
correlated request/response (an answer moves only the step that asked for it).

**Invariants** (every cell below keeps them):
- **R1 one at a time**: one round of each kind on a node; a page asking (`FollowNow`) sets aside another member's follow
  round, never its own.
- **R2 an answer moves only the step that asked for it** (`waits_for` / `wants`): any other answer — late, duplicate,
  another round's, the wrong kind — moves nothing and refreshes nothing, its own cell in every state (no `_ =>`).
- **R3 every state leaves**: by its answer, or STUCK (`upkeep::stuck`: `STUCK` wake-ups or `STUCK_MS` of the node's
  time since it last MOVED, R2's answers only) and dropped at the next wake-up, the step recorded (`STALLED`).
- **R4 nothing changes from a short read** (`guards::whole`): applied what the check takes, nobody out, no key change.
- **R5 nothing is kept that is not published**: a generation is kept only when its operations can be written from
  here (`upkeep::creates`: on ≤ 0.2.141 a contract made on the node reached nobody — the change was a page's; on
  0.2.146 it reaches the OTHER nodes, never its own node's pages, until another node has taken it — "A NODE's NEW
  PIECES ARE TAKEN BY ANOTHER NODE", below).
- **R6 one record**: every outcome a named step (`rules::steps`), the page's lifecycle the same.
- **R7 THE NODE's DOOR (11-01) — read once, then followed, as the page's (§2 R6).** Every read a round makes goes
  through ONE door (`door`): a contract that can change is GOT SUBSCRIBED ONCE and its state HELD; a notification's new
  state replaces the held copy and MARKS the rounds that read it, begun at the next wake-up — one pass a wake-up at most
  (measured 11-01, node check run 4: a pass begun on every notification spent the delegate's duty budget, 10 ms/s, and
  freenet skipped every wake-up after for 20 minutes); a round reads the held copy — no GET. A content-
  addressed read (a tree block, a file piece) is held once got, never subscribed. NOT THERE: a block a head names is
  asked again on the door's one backoff (1, 2, 4, then every 8 wake-ups) while a round wants it; a LISTED contract (a
  writer's catalog, the bag or the open list names it — each written only once it is made, §2 R5) is DECIDED ABSENT
  at its first NOT THERE and asked again only when its listing (held, followed) changes — NEVER A TAIL THIS IDENTITY
  SIGNED A STEP OF (`upkeep::read_got`: a feed the node makes is listed first, then PUT — a round reading between the
  two found it listed and not there, and its PUT never moves the listing; live k88-join-kick and k90-kick-closed on
  70109b6: the node's own feed read "at seq 0, below seq 1 its identity signed" for `WRITE_OUT` wake-ups after "1
  binding(s) written") — the door never asks it again
  (11-05, the owner's node on v457: a listed contract asked 6 times on the backoff, ≥15 of them nobody made, parked the
  delegate 11 times in 15 min and the node refused 65 page requests, its queue full; the 11-01 retry stood in for a
  catalog that noted a table before its make). While a page of this node is open, a read
  of what the node lacks is GOT BY THE PAGE, then read here (§2 "THE PAGE ASKS THE NETWORK"). REFUSED by the node's budget: asked again at the
  next wake-up. Nothing else runs a round again — no pass every N wake-ups, no round's own retry clock.
  ONE ISSUE A CALL (11-26): what a wake-up's door lets go (`door::woke` — the reads past the last wake-up's budget, the
  first reads a page gone left) is handed back as the rounds' asks and ISSUED ONCE, with every other ask, by that
  wake-up's pump. Measured 11-26 (v460, 0a40900, node traces; 0 skipped wake-ups on fx/fy/fz/fw in both runs): issued
  in `woke` and again by the pump, the second issue took them for "asked, its answer on its way" — none went out, each
  lost `STUCK` wake-ups: fz's account round (k87-three) asked its 3 reads at wake-up 29 with the login's page just
  closed, they waited on the page, were let go at 30 and never sent — "reading 3 contract(s)" for good, the removal's
  data key never adopted by the node; fx's inbox (k68-erase) asked from wake-up 79, sent at 83 — C's history asks, in
  it from 04:33:46, opened at 04:37:19, 28 s before the probe's 4 minutes ended. Every trace of that build showed it
  (18 such reads on fx, 11 on fy, 9 on fz); the k68 run just before 4e92d8c (page reads first), 1. Gate:
  `cost_gate_first_reads_left_by_a_closed_page_go_out_at_its_wake_up` (4 reads unsent on 0a40900, all sent at the
  wake-up the page is gone now; control: none sent while it is open). AFTER (fx/fy, live): k87-three FAIL then 3 PASS
  (fz's node adopted the new key at its wake-up 34; the FAIL was fy's PAGE — its account tree rebuilt from feeds that
  lacked its own new generation, "a branch the check refuses dropped", and every write with it refused), k68-erase 3/3
  (C placed ~3.5 min after its join), k85-two and k88-join-kick PASS.
  WHY (measured 11-01, release98's node traces): freenet 0.2.146 allows a delegate's unprompted runs 300 network
  operations a minute (GET/PUT/UPDATE/SUBSCRIBE; 3000 node-wide) and 256 subscriptions; the rounds re-got every feed
  each pass — fx 595 operations in a minute, 228 refused, and the member those reads were for never placed. Its
  subscriptions are kept across a restart (freenet re-establishes them at boot). A REFUSED GET IS ANSWERED AS "NOT
  THERE" (freenet 0.2.146 `contract.rs` `admit_unprompted_ops`: `GetContractResponse { state: None }`, the same as a
  contract nobody made) — so the door SPENDS WITHIN THE BUDGET ITSELF: it counts its operations (a GET and its SUBSCRIBE
  are two) and asks at most `BUDGET` a minute, the rest kept wanted and asked as the minute rolls over; a "none" is then
  an answer, not a refusal. (Before it, a block, a feed and a card refused were each taken as not there — the block's
  round stopped, the feed decided absent until its listing changed, the card held "no card" ten minutes.)
  THE DUTY BUDGET IS SPENT IN THE SECRET STORE'S WRITES (measured 11-03, fx, the `spend` account — each run timed with
  the node's own clock, `freenet_time`): freenet 0.2.146 charges a delegate the WALL TIME of its notification runs, its
  resumed parked runs (every GET answer a round waited on) and its wake-up runs — 10 ms/s, a 10 s burst — and SKIPS a
  wake-up while that is spent (fx, the hour before: 24 of 27 wake-ups skipped; a newcomer's history ask was never
  answered with the member's page closed). Of a run's time nearly all is SECRET WRITES: ~6–12 ms each (the store's own
  persistence), a read ~0.02 ms — a GET answer ~140 ms (≈18 writes), a wake-up 0.2–1.6 s, a notification ~60 ms, a
  subscription's answer ~15 ms; ~40% of the writes were the same bytes again. So: A WRITE OF WHAT IS THERE IS NEVER
  MADE (the delegate's one store door, `Host::set_secret`: read first, equal — skipped); nothing a run only MEASURES
  is written in a release build (`spend` is a build feature, for measuring); and a round's state is written once a
  step, never rewritten unchanged. The budget is ~100 writes a minute for everything unprompted: a round that writes
  more than it changes stalls R7. AFTER (fx, skipped wake-ups an hour): 26 and 28 before → 3 with it, all three in a
  third probe run back to back (each run follows new accounts). A RUN's WRITES ARE HELD AND KEPT ONCE AT ITS END
  (`lib.rs` `flush`, behind `Host::set_secret`: a key written ten times in a run is written once, an equal value not at
  all; a run that traps keeps nothing). A RUN COMMITS IN ONE WRITE (12-10, `commit`): freenet 0.2.146 has no batch
  write and KILLS a run past 5 s (its epoch backstop) — written key by key, a kill mid-flush kept a PREFIX (live k90 on
  09084ec: a door entry kept without the list naming it; `door/e` Held before its copy `door/h`, the read "not there").
  So a run's changes are kept in ONE write, the JOURNAL's, read over the store for the keys it names: kept whole or
  not at all, every invariant that spans keys is old or new, never a mix — nothing to repair or replay. THE WRITE IS
  THE RUN's CHANGES, NOT THE JOURNAL (12-10: the whole journal, ~50 KB, rewritten by every run was 66–76% of a file
  piece's run on fz): the journal is a BASE (`identity_upkeep/journal`) and the SEGMENTS after it — a run's commit is
  ONE segment holding only what it changed (a key's value, or a door copy's entry let go), kept in a ring of
  `SEG_HARD` (24) slots each carrying its number (freenet 0.2.146 records every NEW secret key in its redb index and
  snapshots every overwrite: a slot is written over, never a key made or removed a run); a run reads the base, then
  the segments in order up to the first slot whose number is not the next. A COMPACTION writes the base (the whole
  journal, this run's changes in it, naming the next segment) in one write — every `SEG_SOFT` (8) segments when the
  run may spend (a page's request, or the duty budget high), every `SEG_HARD` whatever it is, or past 512 KB, its
  oldest entries written out to their own keys first (each the value it says: nothing read moves; ≤32 a run).
  Measured (gate `a_files_rekey_with_no_page_open_charges_its_runs_one_write_each`, 6adc7a6 → segments): a piece
  answer run's commit 20,770 → 136 B (its 19.5 KB copy apart, the same both ways); the whole re-key's commits
  8,371,960 → 982,292 B, 93 writes both ways; kill test: 800 runs, every prefix of every run's calls, old or new.
  One exception: a door's COPY (`door/h/<id>`, a state got — read only through its entry) goes to
  its own key before the commit; its entry rides in it. And the journal is the duty budget's lever: a run that changed
  N keys pays one write, not N (the history-ask burst's minute-0 wake-up 54 → 15 charged writes; a files re-key with
  no page open, through the node's entry points, 307 → 119 over its 89 runs). A RUN's WORK IS BOUNDED
  (`door::RUN_WRITES`, 120 keys): past it the door carries what it would answer from its copies to the next call
  (measured: a node of 20 accounts settling — one GET answer's run stepped every account's round, 473 keys, 2.8–5.7 s
  of writes at 6–12 ms — the kill's own range; bounded, the heaviest run 145 keys, gate
  `cost_gate_the_heaviest_runs_stay_far_under_freenets_five_seconds`). AND BY ITS TIME (`door::RUN_MS`, 1.5 s): a run can
  compute that long and write hardly anything — 12-28, freenet 1.0.0, a newcomer's node with three accounts in a space of
  19: 23 runs in a row killed at 5 s, each losing all it did and the next beginning the same work. A RUN IS ONE ANSWER: measured 11-03 (fx, a run counter in the trace) — a batch
  of GETs is answered on one fresh instance of the module (runs 1–4, then its SUBSCRIBEs 5–8), and a GET sent from
  within one of those runs is answered on ANOTHER fresh instance; nothing says an instance's last answer has come, so a
  write held past its run would be lost. A round waiting on N answers therefore still keeps its state N times — once
  each, not once a step. AFTER (fx, skipped wake-ups): 0 from 07:08 to 08:15 (four k68 runs, builds 1873–1876), against
  26 and 28 an hour before. The RELEASE build imports only the secret store (`identity.wasm: 3 import(s)`:
  get_secret_len, get_secret, set_secret); `freenet_time` comes only with `--features spend`. Not done: replaying a
  step's reading from the door's copies so a round's state is not rewritten per answer — it re-parses every earlier
  answer on each one, and it waits on a `spend` measure under load showing the per-answer round write still a large
  share of the budget (with 0 skipped, none shows it).
  ONE WRITE RULE FOR AN ITEM INTO A BAG, page `index.drop` and node `history_round`: a PUT of the bag's item. A WRITE
  ACCEPTED WHERE IT WAS SENT IS NOT DELIVERED FOR SURE, PUT or UPDATE — measured 11-03 (k68): a PUT of an answer into
  an inbox another node HOSTED was accepted where it was sent and never forwarded to the host in 2 of 6 runs (v2, x3:
  fx `PUT 2de64592 ok`; fz, the host, kept serving its own copy without it; no change reached it); sent UPDATE-first
  instead (build 1878), 1 of 2 runs failed — an invite's descriptor acknowledged as an UPDATE never reached the copy
  the joiner read, on a path the PUT had never failed — and an UPDATE went unanswered 60 s before its PUT. So no
  second path: delivery is the ASKER's. THE SENDER NEVER CHECKS ITS OWN COPY: its node serves the copy it wrote into,
  which holds the item already — the check would pass falsely.
  A FULL BAG LOSES ENTRIES UNSAID (12-27, live: a space's writers list of 1,024 entries, half of them one bare `{ w }`
  each): it keeps the most worked, never goes on to a second (only Discover's do), and nothing leaves it. With a device's
  `{ w, did }` gone, that account's `join` is read by nobody new: a new device and a newcomer were refused for good
  ("its keys are not ready to write with"; k140, v481, 3 of 3). THREE RULES: (i) an OPEN entry's nonce comes from what it
  says (`bags::open_nonce`), so the same entry is the same bytes however often written; (ii) an entry into a full bag is
  given more work than the least held (`bags::over`: the page's writes and the node's door's), so it stays — a near-full list read again before each of a page's writes, which drop its copy (`bags.js` `drop`; k141); (iii) what was pushed out of a writers list is put
  back by any member's page that knows whose device it is, from the list as it reads it or from its node's word (`Decided.accounts`: storage.js `mendList`),
  and AGAIN until it is read there (15 s after, then twice as long, 6 times: put back while others were still being added, it
  went out before anyone read it — k140 STAYS=1). RESIDUAL: a page or node gives at most 18 bits (`bags::WORK_MOST`), so a
  list whose least entry has 19 keeps nothing new; no version writes such entries.
  A BAG IS MADE ONLY BY ITS OWNER, before its address is handed out — the account its inbox (`makeInbox`, at
  registration), the inviter its invite's bag (`openRequests`, before the code is shown), a thing's owner its pointer
  bag (`openPointers`) — NEVER BY A READER: a bag read NOT THERE reads empty, and a reader that waits for it (a joiner
  its invite's bag) reads again after 15 s, 30 s, 60 s, 120 s, then says so. Measured 11-03 (k68 d1, freenet DEBUG):
  the inviter's node had no routing candidate ("total_locations=0 candidates=0"), so its PUT of the invite's bag
  ended there ("no next hop, finalizing at this node", announced to 0 peers); the joiner's node read it NotFound
  ("after 1 peer attempt") and — `index.read`'s old rule, "a bag answered not there is MADE, empty, by its first
  reader" — made its OWN empty copy and hosted it: two islands of one contract, joined 88 s later; the join had read
  the empty one. (x3 and z2's lost history answers were not this: fx and fz held 3 ring connections each throughout
  — fz's copy of C's inbox was its owner's.)
  THE BUDGET's BAR (11-04): freenet 0.2.146 charges a delegate's duty only for its wake-up, notification and
  resumed-parked runs (a page's request is never charged, parked or not — its resumed leg is not unprompted,
  `contract.rs:5697`). Its 10 s burst absorbs a LOAD BURST — k68's
  ~24 new contracts a run, each read once; what must hold is (i) the rounds never starved under it (k68-erase 6/6 back
  to back) and (ii) STEADY USE under it: a node idle with a logged-in page open, 0 skipped wake-ups and the charged
  spend per interval under 0.6 s on average. Measured (spend build, fx, 10 min idle with one page): a wake-up 20–43 ms
  and 4 writes (2 the measuring's own) — ~35 ms an interval; the first after a login 206 ms (one pass over the new
  account). A GET ANSWER's run writes only itself (its copy and entry, `door::got`); the rounds are DRIVEN when no ask
  is out — every kept answer taken together (`door::take_answered`) — and at every wake-up; a reading asks a whole level
  at once (measured: 509 of 613 door calls answered wholly from its copies, the rest 1–4 GETs — ~1.7 a drive). Only a
  run that DRIVES writes its trace lines (`door::loud`); the wake-up's spend is derived from its asks (no `door/spent`
  rewritten per request). A ROUND RUNS ON A CHANGE TO ITS OWN INPUTS: each space's round keeps what its reading took in
  (`identity_upkeep/inputs/`); a push marks only the spaces that read that contract (one no round read marks the node:
  a whole pass); a pass runs the marked. THE KEYS ROUND MERGES ONLY WHAT ITS SAVED TREE LACKS (`keys_round::tree_for`,
  `Group::save` — the page's saved trees the same): saved when a merge took something new; a saved tree holding what
  the read lacks is merged again from nothing, and said. Measured 11-04 (spend builds under k68): neither moved the
  charged spend much on fx (1–2 spaces a pass; wake-ups 124–898 ms, GET answers 1.3–1.6 s a busy interval) — the work
  is change-driven; they bound a node with many spaces. Release (1910): k68-erase 6/6 back to back, 2 skips in run 6;
  idle 15 min after it, 3 skips in its first 6 min (the burst's budget refilling), 0 after.
  A NODE's BACKGROUND WORK IS PACED (12-10, `duty`). WHAT IS CHARGED (0.2.146 source): per delegate a bucket of loop
  time, refilled 10 ms a second up to 10 s, a debt floored at −5 s (`delegate_capabilities.rs:688-690, 833-840`); a
  wake-up starts only while it is positive, else retried at 15 s three times and SKIPPED (`:807-821`, `contract.rs:
  5046-5062`). Each unprompted run is charged its WALL TIME on the node's loop (`contract.rs:5107-5126` wake-up,
  `:4540-4585`/`:5953-5983` notification, `:5697-5823` a resumed leg): every iteration of the run loop (`:1457`) — the
  delegate's own run on a fresh instance AND the node's work between two of them for what it sent: a PUT's or
  UPDATE's upsert inline (`:1769-1790`), a local GET, a subscription. MEASURED (spend build timing each run from its
  first instruction and every gap between runs, fz, k90 ×5 back to back on 9ed1d7e): a re-key window ~4.2 s on a fresh
  build (own time 3.1 s, the node's inline work 1.1 s: a PUT's upsert ~15 ms, an instance 2–3 ms), ~7 s by the 2nd as
  the node's accounts grew (a GET's answer 41–51 ms, a PUT's 38–41); the 4th run's window — the 3rd re-key and the
  next run's joins — ≥ 9.1 s in ~3 minutes: fz skipped 3 wake-ups (no wake-up for 8.5 min) and B and C were placed
  late (FAIL); the 5th skipped 4–6. Most of the charge is the delegate's OWN time (~80%); page runs — 683 in that
  window, 21 s of the delegate's time — cost nothing. THE RULE: the delegate ACCOUNTS ITS BUCKET (`duty::ran`: every
  unprompted run charged at its end its own wall time on the node's clock from its first instruction, its commit, an
  instance and the upserts of what it sent; a run that writes and sends nothing carries its time to the next that
  writes — an idle wake-up never writes for it; A NOTIFICATION IS CHARGED WHEN IT WRITES (12-20, `duty::ran`: a
  notification's carry is no longer unbounded — live fx 01:39:58, k90's page sent 35 requests at once, each a write
  to a feed this node follows, each coming back a NOTIFICATION freenet charged; the carry was lost with each fresh
  instance, so the ledger stood ~1 s over freenet's bucket and a wake-up's background went out at the reserve: the
  candidate skip at 01:40:20. Gate `a_page_bursts_notifications_are_charged_and_the_wake_ups_reserve_kept`: ledger =
  bucket, the write held; control `NOTIFIED_CARRIED`: 1 s over, admitted); 3 ms a second kept out of the refill for what no run
  of ours sees) and admits BACKGROUND work only while the
  balance after it — predicted — stays at the RESERVE (4.8 s: the next join and two wake-ups, measured): a file's piece reads, priced with the pieces they become and the file's end
  (`rekey_round::paced`, held in the round as GET ids and let out by a wake-up — never parked in the door's asked
  state, whose answers are taken together), a history ask asked again (`door::paced`; never a step's versioned copy — it goes with its step: sim heads-down I-v with it paced); a
  DEFERRABLE burn of old pieces only above 6 s. An answer to an ask, a round's reads and writes, a page's `Decide` are
  never held. (A first ledger charging each operation's predicted cost as it went read 0.6–0.9 s on fz while freenet
  never skipped: too pessimistic — a back-to-back run's re-key held past k90's window.) Gate
  `a_files_rekey_then_a_join_never_spends_the_duty_budget_past_its_reserve` (freenet's bucket modelled, each run charged
  as measured, the bucket at 8 s — measured at a re-key's start after a run's joins): re-keyed by the 2nd wake-up, the
  bucket never under the reserve, no wake-up skipped; control (nothing paced) 2.6 s.
  THE MODEL CALIBRATED (12-11, a spend build on 8d4486a, k90 ×5 back to back; each wake-up says the ledger's charge of
  the minute before beside freenet's as measured — every charged run's whole on the node's clock + an instance + the
  chain's inline gap before it — and a SHADOW of freenet's bucket kept by its own rule, `spend::calib`). The ledger
  charged 0.58–1.10 of the measured per run (commits past `FLUSH_US`, runs it never sees); the residual, ≤ 3.0 ms/s per
  node and run, is what is kept out of the refill (was 4, a guess: the ledger sat 0.6–2 s under the shadow at every
  hold). Each operation's price is its answer run's measured mean × 1.44 (the p95/mean of a part's bootstrapped charge:
  21 reads + 21 pieces, mean 1.85 s, p95 2.66 s): a read 72 ms, a 16 KB piece 54. THE RESERVE: the heaviest minute of
  each run on each node (its joins and the kick: 2.3–4.5 s) + two idle wake-ups at p95 (138 ms). Freenet's bucket, as
  the shadow kept it, never went under 4.3 s and skipped no wake-up: the re-key was held by the model alone.
  A FILES RE-KEY FINISHES IN TIME (12-11, `rekey_round::HELD_MAX_MS`, `duty::FLOOR_KEEP_US`). A part held for the budget
  goes, past a bound, once the balance after it stays at the FLOOR, not the reserve: two wake-ups' p95 (0.3 s) + what
  the ledger was MEASURED to miss of a part by freenet's own word (a first cut let a part out at the floor at 6.08 s, the
  ledger said 2.77 s after it, and freenet refused the delegate's next wake-up ~50 s later and 4 in all: 2.8 s) — 3.1 s
  — and only where the reserve would not take it a minute later (`duty::admits_floor`).
  A RUN's COMMIT IS CHARGED BY ITS WRITES (12-21, `duty::commit_charge`, `commit::plan`). freenet keeps each secret on
  its own, inside the run it charges; a run's commit is its door copies, then a segment — or, the journal past
  `JOURNAL_MAX`, up to 32 of its oldest entries written out and the base. The ledger counted every commit one write
  (`FLUSH_US`). MEASURED (spend build, per-write log, live k90 on 7fd97fa, 2453 writes): ~10.6 ms a write whatever its
  size; a re-key's runs make 2–3.5 (fz 12-20 21:20: 73 runs 191 writes, 2.19 s; the ledger 0.73 s — its minute 1.32 s
  under freenet's). aa96 (fz w72, a part at the floor, every put run ~550 ms): freenet refused 4 wake-ups while the
  ledger said 5.34 s. THE RULE: a charged run's commit is priced by the writes it will make (`commit::plan`, the same
  decisions `flush` then makes) at 11 ms each, charged in that commit — and what is kept out of the refill re-measured
  with it, 3 → 0 ms/s (on the commit-charging build, spend k90 ×3: measured − ledger −0.65 ms/s on A, −0.18 on C; at
  1.5 ms/s the release chain's k68 failed with fx and fy held at the floor for minutes); a part's and a held write's price carry the
  compactions the runs they wake will make (`duty::commit_outlook`); and the journal is written out past `JOURNAL_MAX`
  only by a run with room — free, or the balance at 9 s (`duty::WRITE_OUT_US`, above what a part at the floor and the
  burns need) — or by any past `JOURNAL_HARD` (1 MiB). Gate `a_rekey_burst_on_a_full_journal_is_charged_its_commits_
  and_skips_no_wake_up` (the aa96 shape: a part at the floor from 5.65 s, a 554 KB journal of 200 B entries; freenet's
  bucket charging each commit's writes at 10.6 ms): ledger never above the bucket, no wake-up skipped, re-keyed by the
  5th wake-up; control (7fd97fa's flat commit) 8.6 s above, wake-ups 8–11 skipped.
  ITS LIMIT IS 15 MINUTES (owner 12-11): a removal keeps RE-ENCRYPTING the existing files, paced under freenet's duty
  budget, shared by members, free while a page is open; a FILE RE-KEY's result (new salt, a node re-keyed, its bytes
  read back) is due within `REKEY_MS` (15 min) — placement, messages and every other cross-device result keep 5 min.
  ANOTHER MEMBER's share taken over, and a file another node re-keyed read back here, go at the floor at once (their
  owner had its time; a read back makes that node's pieces servable). A node's OWN share waits two wake-ups — the
  other member's node takes it over meanwhile, on its own budget — then the space is READ AGAIN once (`woke`): re-keyed
  by another node, it is read back, never re-keyed twice; still due, it goes at the floor. Its reads let out and answered NONE are asked again priced as ONE part — what the
  batch before still owed is void once a new batch comes (8d4486a kept it: fz "let out — 21" at w23, held again at w24
  at "4441 ms after what is owed", 6474 ms less 2033 owed by reads that never became pieces) — and wait for the door's
  not-there to come due (asked in the same chain, the door answers each none from its record: every round at once, the
  file not re-keyed). Gates `piece_reads_let_out_and_answered_none_are_priced_once_when_asked_again` (fails on 8d4486a:
  owed 3.8 s, more than a part) and `a_files_rekey_with_no_page_open_finishes_in_time_back_to_back` (ledger and bucket
  at the levels measured at a hold: own share at 5.65 s re-keyed by the 5th wake-up, the space read again first; taken
  over at 7.0 s by the 2nd; none skipped; control, no floor: the 9th / 7th).
  FREE WORK WHEN A PAGE IS OPEN (12-10, `duty::free`, `node::carry`). freenet charges no page's request NOR ANY LEG OF
  IT — each answer to what it sent, inline or resumed after a park, runs as the request did (`contract.rs:4680`
  `is_unprompted_run`, `:5357`, `:5697`); an unprompted run is handed the web app's inherited origin too
  (`runtime/delegates.rs:461-469`), so the delegate KEEPS the contracts a free run sent (`duty::sent`, with the answers
  each owes) and a run answering one is free in turn. A free run is never charged in the ledger and never held for the
  budget: its background goes out as its CHAIN takes it (`duty::CHAIN_OPS`, 48 — the page waits for its request's ONE
  answer until the chain ends, `:5380`, and freenet cuts a chain past 100 legs), the rest held for the next request. A
  file's PIECE READS are admitted by the budget in every run, free or not: sent out of a page's chain they shared
  freenet's four network operations a park with the page's own and came back "none" (live k90 on 388b38f, fz: 21 let
  out by a page request, "0 of 13 pieces found after 3 rounds", the file not re-keyed; 2 FAIL of 4) — with a page open
  the door hands them to the page, the legs their answers wake free. A page's request CARRIES the wake-up's background — the files re-key (a pass
  when due, its held reads), the history step — once a wake-up (`node::carry`); a wake-up with a page open leaves them
  to it. Gate `a_files_rekey_with_a_page_open_is_carried_free_by_its_requests` (the bucket at 6 s, a page asking twice
  a minute, reading what the door hands it): re-keyed and burned by wake-up 4, no wake-up skipped, the runs charged
  besides the wake-ups 0.55 s; control (no page open) 4.85 s, re-keyed by wake-up 4.
  A DELEGATE WRITES INTO A BAG ONLY ONCE ITS NODE HOLDS IT (`door::issue` → `hold_first`, every delegate PUT of a bag —
  history answers, writers-bag entries, every round's): not held, the write is kept PENDING and the bag READ through the
  door (GET + subscribe); the read landing HELD, the write goes — an upsert that merges into the copy the network holds;
  read NOT THERE, nothing is written (a bag is made by its owner — a delegate never makes one) and it is read again on a
  backoff (1, 2, 4, 8 wake-ups), `PUT_TRIES` (6) times, then let go and said. This is the CORRECT USE of a delegate's
  PUT, which is by design a local upsert then a broadcast (freenet `contract.rs:1758`) — not a freenet bug: into a
  contract its node does not hold, the upsert makes a new local copy ("Contract is new, storing initial state") and the
  broadcast reaches no holder of the real one. Measured 11-03 at DEBUG (row 39, 0.2.146): fx's history answer (513 B)
  sat in fx's own local copy of C's inbox while the real one, on fz and its replica fw, ended with C's asks alone; 1 run
  in 4. (The delegate's other writes — its member's own tails, content-addressed pieces and blocks — are made by their
  writer and pass as they are; a NEW one reaches the network only as below.)
  A NODE's NEW PIECES ARE TAKEN BY ANOTHER NODE (11-27, `rekey_round` `Taking`): a contract a delegate MAKES (a
  re-key's pieces — nobody follows them yet) is stored in its node alone (`BROADCAST_NO_TARGETS`), and freenet 0.2.146
  answers a CLIENT's GET from its node's store only for a copy with local interest (`client_events.rs:180`
  `should_serve_local_copy`; a delegate's upsert takes none) — so the maker's OWN pages route their GET to the other
  nodes, which answer NotFound; a GET from ANOTHER node is answered from the maker's store as the relay's fallback
  (`op_ctx_task.rs:3481`) and kept there, hosted. Measured (k90 on b13cd0e, private nodes): when C's node (fx) re-keyed
  the file (3 of 6 runs; placed then, its own key change marked clean — the salt and row sound: A's node read them, 0
  due), fx answered every piece's PUT ok ("Contract initial state installed", then `BROADCAST_NO_TARGETS … giving up`),
  and C's page on fx read "its root fc10337a… not on the node" for 2 min — fx's client GET "retry loop exhausted —
  returning NotFound", fy/fz/fw "all peers exhausted". A raw GET hours later: fx NOT FOUND, fy FOUND (87 ms, from fx's
  store), then fx FOUND. So EVERY OTHER NODE OF THE SPACE READS A RE-KEYED ROW's FILE ONCE (a row under a salt after the
  first, not due here, not held here — its root, index and every listed fragment, its bytes dropped; held by key in
  `identity_upkeep/rekey/taken/<space>`, a node's own re-key held at once; not found, asked again at the space's next
  pass, the door's backoff pacing its pieces) — AT MOST 4 OF ITS GETs OUT AT ONCE, each answer letting the next go,
  until every piece asked is back (freenet 0.2.146 sends at most `MAX_NETWORK_CONTRACT_OPS_PER_PARK`, 4, of a delegate
  run's GETs for contracts its node has not seen and answers the rest "none": the first build asked a part's 21
  fragments at once — fz refused 69, "part 1 could not be rebuilt (4 of 13 pieces found after 3 rounds)", k90 FAIL 3 of
  3 runs whose C's node re-keyed): then the maker's pages read it through
  them. Gate: `a_file_another_node_re_keyed_is_read_back_here_once` (b13cd0e: "files-read: … 0 file(s) due", the root
  never asked; controls: an upload and this node's own re-key never read back).
  A SOLE HOLDER's WRITES ARE CARRIED BY ITS PAGE (INTERIM, 12-14 — remove once freenet hosts a delegate's PUT; the
  upstream report is the owner's): with NO OTHER device of the group to read them (the account's own files, its tree
  placing this device alone; a space whose tree places this one leaf, the account no other device — `rekey_round::sole`;
  a tree not known here is not judged sole) nothing above ever hosts them, and the node's own pages read NotFound for
  good (live k87-rot 12-13/14: fy, the account's one device after fx's removal, re-keyed its own file; its page read the
  root NotFound 16 min). Freenet 0.2.146 (6c66170a) hosts what a CLIENT puts: its PUT comes back through the node's own
  loopback (`operations/put/op_ctx_task.rs:2700` `put_is_originator_loopback`) into `relay_put_store_locally` (`:2725`):
  `ring.host_contract(…, AccessType::Put)` (`:2811`) and `complete_host_formation` (`:2873` → `operations.rs:298-305`:
  announced, `NEIGHBOR_HOSTING: Added contract to locally hosted`, local hosting registered — local interest); a
  DELEGATE's PUT is only stored (`contract.rs:1758-1786`: `upsert_contract_state_deferrable`, no PutOp, no host), carries
  no flag to ask for one (freenet-stdlib 0.12.1 `PutContractRequest { contract, state, related_contracts, context,
  processed }`), and the delegate's own GET or SUBSCRIBE of it goes to the network (its local lookup,
  `contract.rs:2261-2268`, did not find it: measured 12-14, a SUBSCRIBE a wake-up after the PUT — fy "GET client: retry
  loop exhausted — returning NotFound" for 3 min). Measured side by side on fy 12-14: a client PUT of a fresh piece —
  "NEIGHBOR_HOSTING: Added contract to locally hosted", then a client GET "Returning locally cached contract state …
  has_local_interest=true" (1 ms); the re-key's delegate PUT — "Contract initial state installed", then every client GET
  "retry loop exhausted — returning NotFound" for 5 min. So such a write is ALSO listed for the node's pages
  (`door::page_carry` → `identity_upkeep/carry`; the delegate's PUT still made): a page asks (`Request::Carried`, upkeep's
  job every 30 s), PUTs each as given — its bytes, its kind's code (a piece, a sealed or public block, a feed's tail, a
  writers bag: the page's own `*-wasm` packages, the files the delegate builds in — only the kind is listed), PURE IO (`identity.carryForNode`, `core.frames_carry`;
  the group check fails a carry that computes) — through the one put an upload's pieces take, and says done what its
  node acknowledged; what must not come first WAITS on it (`door::after_page_carried`: the burn of the old pieces, the
  file's only copy its pages read until then) and is let out by the page's request (`door::page_carried`). A shared
  space's pieces are followed (next paragraph). Gates: `g2c4a_a_sole_devices_re_keyed_pieces_are_carried_by_its_page_and_burns_wait`
  (control `NO_PAGE_CARRY`: nothing listed, the new file never on the page's view, the old burned at once),
  `g2c4a_a_sole_devices_new_feed_is_carried_by_its_page` (a sole device's new own `files` feed — a TAIL — listed and carried),
  `a_spaces_rekey_burns_the_old_once_the_new_are_followed_or_carried`.
  WHAT A NODE MADE, IT FOLLOWS (12-24; INTERIM, with the carry — both go once no supported freenet lacks #6409's fix,
  a00fd75c, in no release at 0.2.180). From 0.2.161 (b7ba2671, #6285) a node serves OTHERS only a contract it hosts or
  uses, and a delegate's PUT is neither: "the other devices' reads host what this node put" stopped being true, and a
  shared space's re-keyed file, its old pieces burned at once, was readable nowhere. Measured on two private nodes
  (`tools/cloud/freenet-check.sh`): the other node reads 12 of 12 of a delegate's writes on 0.2.146, 0 of 12 on 0.2.165
  and 0.2.180; the delegate SUBSCRIBED to each right after its PUT, 12 of 12 on 0.2.146 and 0.2.180, its own client too.
  So `door::serve` (a shared space's re-keyed pieces and blocks) and every write listed for a page to carry take a
  subscription once their PUT is answered (`door::to_follow`, each run's last step, within the wake-up's cap) — only with
  NO PAGE OPEN: an open one carries them, and what it closed on uncarried is followed at the next wake-up
  (`door::made_uncarried`). Never given back (freenet keeps 256 a delegate, no unsubscribe: 300 followed at once on
  0.2.180, the oldest 44 no longer served; 96, their node restarted, all read), so at most `MADE_MAX` for files' pieces
  and `MADE_ROWS_MAX` for the rest, and only places a LOW read could have. Past that a sole holder's writes go out by the
  page's carry, and a shared space's file is NOT re-keyed here (`rekey_round::left_for_places`): left whole, its item on
  the space's list, for a node with places or once a page is
  open. A burn waits until the new pieces are followed or carried;
  an answer that never comes is waited on for 10 wake-ups.
  EVERY CONTRACT A NODE'S WRITE MAKES (`write::rows`: a new feed, the space's catalog, a writers-bag item, a flush's
  blocks — no other holder at the moment it is made, whatever the group) is listed too (`write::carried`), and a
  `Decide` answers `carry` while any is not said carried: the page carries in that request's wake, never only at the
  30 s job (live k93 on bccc310, fw: MID's node made the space's `tables` catalog in a `Decide`, MID's page logged out
  1.2 s later, and NEW's page on the same node read it NOT THERE — fw "GET client: retry loop exhausted — returning
  NotFound" in 41 ms; the row MID wrote never read on NEW). Gate `g2c4a_a_contract_the_node_makes_is_carried_by_its_
  page_at_once` (control `NO_WRITE_CARRY`). A PAGE's WRITE CAN COME BEFORE THAT CARRY (12-25, one private node with no
  peer, 0.2.180: a new space's `files` made by its node with the first salt, the page's upload row 0.3 s behind it): the
  node refuses the UPDATE ("cannot update contract on isolated node — not hosted", `operation_error` to the page). The
  step was dropped there, signed and never landed, so the first upload failed and the next waited FORK_WAIT (33 s). So
  `storage.js` `step` carries, then sends THE SAME SIGNED STEP again, at most twice; no other refusal is sent again.
  With a peer connected the UPDATE is taken and nothing is sent again. Gate `tools/storage-refused.test.mjs`. A STEP's
  VERSIONED COPY the node puts (`versioned::asks` — a Sealed PUT, a
  new contract) is listed the same way (`versioned::carry_copies`): `write::carried` listed the step's own PUT, never
  its copy, and a reader on another node behind the step stalled on a copy not there (live k68-erase on a63345e,
  12-21: feed 84d07c19's step 8 named by A's history, its copy 4535811c — fy w81 "in GOT 4535811c NOT FOUND", fz
  "4535811c(not there)" to the probe's end; C's merge "keys-short … 1 act(s) named, not held"). Each copy the node
  makes is said in its trace ("versioned: X seq N signed here — its copy V put, listed for its pages to carry"). Gate
  `g2c_a_step_copy_the_node_makes_is_carried_by_its_page` (control `NO_COPY_CARRY`: 1 copy stored, 0 carried).
  A RE-KEY's BURN WAITS ONLY ON ITS OWN NEW PIECES' CARRY (owner 12-21: the burn of the replaced pieces makes a removal
  effective, within 15 min): `door::after_page_carried` takes the burn's dependencies — the new pieces and blocks the
  re-key listed (`rekey_round::carry_new`, kept until carried) — and nothing else listed (a step's copy, another
  round's write) holds it. Gate `g2c4a_a_rekeys_burn_waits_only_on_its_own_new_pieces_carry` (26 new pieces carried,
  an unrelated copy still listed: burned; control `BURN_WAITS_ALL`, 1c0a35c's door: held behind the copy).
  THE COST GATE (`delegate/src/cost_gate_tests.rs`, in `cargo test`): the whole delegate — `node::*`, the functions
  freenet's messages call — on a node of 10 and of 20 accounts (3 BeeKEM spaces each), lived in: idle wake-ups write
  NOTHING and run no round; one change of each kind (an input, a history ask, an inbox item, a key change and its
  re-key, a contract nobody reads, a door due) writes the same at 10 and 20 accounts; and no GET reads a contract that
  nothing read names (answered NOT THERE without a catalog listing it). Red on each "mark everything" fallback. Its
  BURST GATE (`cost_gate_a_burst_of_history_asks_stays_under_the_refill`, each run's CHARGED writes counted as `flush`
  keeps them): 9 and 30 history asks at once, one notification each, then re-asks every minute — a notification
  charges 1 write, a wake-up at most the refill (60) and no more for 30 than for 9, every later minute and the run on
  average under the refill, each inbox item opened once, every listed asker answered by the 2nd wake-up; negative
  control: the inbox read on every notification fires it ("Members and keys" (f), "a burst of asks").
  THE PAGE's COST GATE (`tools/page-cost-gate.test.mjs`, run by build.sh): the page's real door, identity lanes,
  access, storage, directory and lifecycle against a fake node answering every GET and identity request past
  WAIT.hint, and NOT THERE for what nobody made — an open page lived in for 10 minutes of its clock, no user action:
  no identical ask sent while it is in flight, no GET of a contract no listing or card mark names, no listed contract
  answered NOT THERE asked again under the same listing, no readers told of a read answering the same, no journal row
  for a repeated step, no identity request or GET after the first minute. And the OWNER's SHAPE (11-25: its fake node
  had a handful of tables and one generation, and passed while the owner's page sent ~30 identity requests a minute
  idle): 4 spaces of 12 tables, 3 generations each, a handed-over history with a gap, the account's tables and its day
  journal, lived in idle for 10 minutes of keys events with nothing changed, history answers handed again and the
  files' re-key walk — identity asks after the first idle minute 0, printed by kind, by the page path that sent them and
  by table; and a new generation held mid-idle moves its space's writes onto it (held, not stale). Each with a negative
  control (that rule taken out of a copy of its package) that must fire.
  NOTHING A ROUND ASKS IS DROPPED (`door::pump`): the door answers from its copies at most `PUMPS` (32) levels a call;
  past that, what needs the network is SENT in that call and what its copies answer is CARRIED (`door/carry`) and
  answered first in the next call — the pass goes on where it stopped. Measured 11-03 (row 39, fx DEBUG): past the cap
  the rest was traced and returned unsent ("left for the next event", which never sent it); a round then waited on a
  devices lookup nobody asked ("ask GET 322b86a3", no "door: out GET [322b86a3]") until it stalled 3 wake-ups later.
  A CHAIN's READS END BEFORE FREENET ENDS THE CHAIN (`door::CALLS_MAX` 90, 12-28): a request and the answers to all it
  led to are one chain, stopped by freenet at 100 calls — what the last one asked dropped, the node never told. Past 90
  the rest waits in the door's queue for the next chain's first run (which call it is: kept in the delegate's context).
  WORK CARRIED AND NOTHING OUT ASKS FOR ITS NEXT CALL ITSELF (`door::again`, 12-28): an unprompted run that carries work
  and sends nothing gets no answer; with no page open and freenet skipping the wake-ups nothing called the node, and a
  round deeper than `PUMPS` levels never ended — each newcomer's ask began it again (full 1.0.0 nodes: two members' nodes,
  120 generations, no wake-up for 665 s, the newcomer without a key after 10 minutes). It asks for one contract it holds
  already; the answer is the next call, never a read. One out at a time, under the cap.
  A PAGE WAITS FOR NO LONG CHAIN (`door::CHAIN_MS` 2 s, `door/turn`, 12-28): freenet runs a delegate's chains one after
  another and hands a request's answer when its chain has ended, so a page's own work held its next requests (a newcomer's
  page: nothing heard for 14, 16 and 13 s in a row). A page's chain asks nothing more past 2 s, its operations queued; a
  request that waited behind one that left work begins THE PAGE's TURN, 2 s in which requests are answered and take up none
  of that work. The page's next word (every 3 s) goes on with it. Not for a hidden tab (it speaks once a minute), nor for
  unprompted chains (`duty`'s cap).
  A ROUND WAITING ON THE NETWORK GIVES WAY (`upkeep::woke`): one not moved since the last wake-up sends its space to
  the END of the pass and the next space begins in the same wake-up — its asks stay out at the door, so the pass,
  coming back to it, finds them answered from the copies; ONCE a pass (`identity_upkeep/gave-way`) — waiting again it
  is left, and dropped as stuck after `STUCK` wake-ups. (Row 39: the stalled round held the pass 3 wake-ups, and a
  newcomer's space — its join on fx's node, notified — never got its turn before the run ended.)
  AN ASK NOT ANSWERED IS ASKED AGAIN (the ASKER retries — the side that reads the host's copy; every ask/answer kind
  the same, a history ask first): while it is not answered, after 15 s, 30 s, 60 s, then every 120 s, at most six
  times — each a NEW ask (`at`), which each answerer answers once (`history:<space>|<from>|<below>|<at>`), so a
  re-ask gets a new answer. Not a clock on everything: only while an ask of this page is unanswered, and bounded.
  (k68 y1, 11-03: C's page asked again once and B's twice; the run passed.)
  FOLLOWED BY INTENT (as the page's, §2): a member is FOLLOWED while their page has used this node recently (its
  session's handover within `door::ACTIVE`, 30 days), the `FOLLOWED_MAX` (16) most recent — 16 subscriptions each of 256; a dormant member's contracts are not followed and
  cost nothing — their page's return (prompted, outside the budget) takes them up again. A member's account round READ
  while it was not followed subscribed nothing, so no change would begin it again: once its member is followed, the
  next wake-up begins it once more, its reads subscribed (11-25, k87-three on fz: the session enlisted at its login,
  its round read before the handover with 17 members more recent — the removal's new key never adopted with the page
  closed).

**Follow round** (`upkeep::Step`; events: the step's ANSWER — `Got` / `Put ok` / `Put refused` — a STRAY answer, a
WAKE-UP, a page ASKING):

| State | Got (its own) | Put / Updated (its own) | stray answer | wake-up | page asks |
|---|---|---|---|---|---|
| (none) | — | — | nothing | a REFUSED or due read asked again (R7); a held contract changed meanwhile → its rounds begin | its round begins |
| `Acts` (read) | read on; whole → cards needed → `Acts` (by list); none → reconcile | impossible (asks only GETs) | nothing (R2) | stuck → dropped (R3) | same member: left; other: set aside, its own begins |
| `KeyFileRead` | a part kept; whole → checked, kept by its key → next file, or reconcile | impossible | nothing | stuck → dropped | as above |
| `KeyFileWrite` | impossible | next part / the index / the root; stored → its row and listing → next file, or `Keys` | nothing | stuck → dropped | as above |
| `Keys{table}` | impossible | all answered → more rows → `Keys`; none → `ListFiles` (files written) or done; refused → done (`KEYS_REFUSED`) | nothing | stuck → dropped | as above |
| `ListFiles` | read on; whole → `Keys{files}` | impossible | nothing | stuck → dropped | as above |

**Files round** (`rekey_round::Step`):

| State | Got (its own) | Put / Updated (its own) | stray answer | wake-up |
|---|---|---|---|---|
| (none) | — | — | nothing | a held contract it reads changed (R7), or a removal's new key generation (`clean_now`) → `Reading` |
| `Reading` | read on; whole → a new salt (`Writing{Replan}`), a file due → `Recoding`, a row another node re-keyed → `Taking`, else done | impossible | nothing | stuck → dropped |
| `Recoding` | its read (`file_io::FileRead`) on | its write (`file_io::FileWrite`) on; stored → `Writing{Row}`; failed → next file | nothing | stuck → dropped |
| `Writing{after}` | impossible | all answered → `Replan`: read again; `Row`: old pieces burned, next file; refused → done | nothing | stuck → dropped |
| `Taking` | its read (`file_io::FileRead`) on; whole → held; whole or failed → the next row another node re-keyed, else done | impossible | nothing | stuck → dropped |

**The account round's reads** (`reads::Round`): `(none) → waiting{asked} → (none)`; an answer it asked for is taken, any
other nothing (R2); stuck → dropped.

A **model test** drives these over the real code with seeded random sequences — the real answers, duplicates, strays,
answers that never come, refusals — and checks R2 and R3 after every event; it fails on a tree where a stray answer
moves or refreshes a round.

### Work lists: any eligible node does the work (owner 12-22)

Owner: "every task that can be done by any node should be on a public list that all nodes work on — a work queue."
Background work is not a node's private schedule derived from what it happens to hold; it is ITEMS on a shared list,
and any node that can do an item does it. One list per scope, a **Bag** (§ARCHITECTURE 2):

- **The space's list** (`work:<space>`), items sealed to the space's current key, so only members' nodes read them
  (who was removed, which files re-key, is the space's business). Items: admit an asker; answer a history ask;
  re-key a file after a removal; place a member in the tree.
- **The account's list** (`work:<account>`), sealed to the account's own group: its devices' work (a device added,
  its card, its catalog).
- **The public list** (`work:public:<month>`): public work (Discover listings, health reports), readable by anyone.

**Item** = `{kind, target, the ids it reads}`; its id is the hash of those, so two nodes posting the same work post
one item. Whoever CAUSES work posts it, in the same run as its cause (a removal posts its files' re-keys; an asker
posts its history ask on its space's list instead of in one node's inbox). **Done** = a done entry with the item's id
and the id of its result; a node that reads it skips the item.

**No joiner is closed blind, and all in one write** (12-27): a new device whose history is still coming cannot read the
dones sealed at earlier epochs, so every joiner others had closed looked open to it: one done each, one write each, past
freenet's 60 background writes a minute into one contract. It closes none while an entry's epoch is not held here
(`Listed::unread`), and what one reading of the list closes goes as one write.

**A re-key's item names its salt itself**, by a hash, not by its number (12-23): two nodes that each saw one removal their
own way make two salts of one number until their trees merge. By number, the done of the re-key under the losing salt
closed the one under the salt that won, and the row stayed on a key whose pieces one node held.

**Taking** needs no lock and no claim. Each node works the open items it can do, ordered by
`hash(its node id ‖ item id)`, so different nodes start on different items; within the per-period cap (`duty::CAP`),
the rest at its next arrival or wake-up, or by another node first. Two nodes doing one item is harmless because its
result is the same: identical bytes (a re-key derives its pieces from the file, the new key and the file's id — no
random nonce — so two nodes write the same pieces) or a merge (BeeKEM operations, set unions). The re-key round's
`Taking` state (a row another node re-keyed) is this rule already.

**The cap saves up** (12-23): operations a wake-up period leaves unused are kept, up to six periods' (`duty::SAVED_MAX`, 78),
as freenet keeps the time unused, up to 10 s. A period's worth was lost before: a kick's file re-key with every page
closed waited over 5 wake-ups at 13 operations each (291 s) on a node freenet had charged almost nothing; now 23 s.
Steady work still goes at `duty::CAP` a wake-up. A notification's run takes two from what is saved, never from a
wake-up's own 13 (`duty::notified`): freenet charges it too, and joins with a kick in one minute overspent the bucket
(11.7 s charged, 2.6 s in debt) until it counted; the least left since is 2.4 s.
**It refills by the clock, not by the wake-ups that ran** (12-23): freenet refills by the clock, and skips wake-ups while a
delegate is in debt, but never a notification. Counted by wake-ups, a node in debt read a newcomer's asks for ten
minutes and sent none of the reads that let it in (k68 after eight probes). What waits is taken by the next
notification with room under the cap (`node::waiting`), not by a wake-up alone.

**Following**: a node subscribes to the lists of its spaces and its account — one contract each — not to every input;
an item's inputs are plain GETs when it is taken. A list's change is an arrival (R7): it runs at once.
**An ask's answer goes on the list too** (12-23): a history ask taken off the list is answered there, sealed to the asker's
inbox key, in ONE write with its done (`work::Entry::Answer`): both nodes follow the list already. Into the asker's inbox
it took nine operations of a period's 13 (the inbox read and followed, the put, its copy, its name on the card). An asker that
has heard nothing by its second re-ask posts that re-ask as an item of its own, and that one is answered into its inbox, copied
and named there (a lost push healed as before).

**A done says what it handed** (12-23): a history ask's done names the generations handed, and a member's node holding one
more below the ask's bound answers too (`work::Listed::covered`). Any done closed it before: a node that held one
generation answered first, and the members who held the rest, back later, never did (sim `enter`).

**A page makes the list, before the listing that leads to it** (12-23): a node never makes a bag, and reads a list not
there again only when the writers bag moves. So a joiner's page posts its admit first and lists itself after, saying the
list is there (`list`); in a space where no listing says so (made before work lists), the first member's page to read the
writers makes the list and lists itself again (storage.js `listSelf`). Without it every ask there was lost.

A space's list is followed once its writers bag is held. A space just made is served before its page has put that bag:
read NOT THERE, it is read again at the page's own requests (3, 6, 12, 24 s apart, four at most, `work::look_again`),
and in the run it lands the list is followed; not left to the next wake-up (12-23, live k68: B joined in between and
was placed up to 60 s later).

Replaces: history asks sent to named nodes (`asked of 2`), each node deriving its re-key work from its own copies, the
invite/stuck request bags (already this shape: they become the space list's admit items).

### Members and keys: one member list, keys that follow it (owner 10-16: "fix it")

Every encrypted thing — a space, a PRO/VIP group, a direct or group chat, an audience (a role, chosen people), a circle
(friends, followers), the account's own devices — is the SAME two parts: a MEMBER LIST, and the KEYS (an MLS group)
that let exactly those members read. Nothing else.

**What went wrong (measured, 10-16).** About 50 commits (10-03 → 10-16, releases v374, v377, v387, v398 …) patched
joining and catching up; none converged.

- **Two member lists, never forced to agree.** The space's RECORD (its acts: admitted / added / removed / banned —
  `gov` replays them into a roster) and the KEYS (who holds a leaf in the MLS group) were each changed on their own
  paths. Ivvor's New Space (`f5697a`), live 10-15/16: the keys at epoch 485; of its 7 members besides Ivvor, four hold
  keys 147–256 epochs old and three never announced any — none reads the space — and the record says the owner was
  never admitted while the keys hold them. Every patch tried to make the two agree after the fact.
- **Many mechanisms for one job.** Ask on every load; ask hourly; catch-up asks (turned off 10-06, back on the same
  day); repair welcomes; re-welcomes; a resend outbox; the stuck bag; the node's re-adds; the page's re-adds. They
  interact; their interaction ran Ivvor's space to epoch 485.
- **The same operation in several places.** Putting someone into the keys: 3 (`conversation.welcome`, the delegate's
  `upkeep.rs:666`, `keys.js:934`). Taking someone out: 2 (`moderation`, `membership`). Who belongs, per kind: an inline
  condition (`conversation.js:987`), PRO/VIP checked again on the node (`upkeep.rs:290`, `:651`).
- **Keys only by asking.** A member who cannot read must send the right KIND of request (join vs. again) — chosen by
  its own reading of the record; when the record and the keys disagree it sends the wrong one and waits for ever
  (`rules::admission` skipped it: "in the group already").

**What went wrong after (10-16, eight review rounds).** The first fix kept the ask/answer shape — a device that could not
read POSTED A KEY and a member's node ANSWERED by re-adding it — and wrapped it in rules (once, answered, windows,
turns, refusals, waits). Every round found new loops and dead ends in that layer; an audit against the invariants found
six of eight broken. The layer was invented: MLS already lets a member enter BY ITSELF (an EXTERNAL COMMIT from the
group's published info) — and this codebase already does so for the account's own group (`mls::Account::join`); the
spaces never did. Prior art agrees (MLS RFC 9420 external commits; Matrix's room-state DAG; Keybase's team sigchains;
DCGKA, Weidner–Kleppmann 2021): keys never wait on another member answering.

**The design (10-17).**

1. **ONE GROUP IMPLEMENTATION, every kind.** A space, a PRO/VIP group, a direct or group chat, an audience, a circle and
   the account's own devices are each an MLS group with the SAME operations, implemented once (Rust core; the page and
   the identity delegate through it):
   | Operation | MLS | Who does it |
   |---|---|---|
   | create | a new group | its maker |
   | ENTER / RE-ENTER | an EXTERNAL COMMIT from the group's published info — removing its own old entry in the same commit (`with_removal`) | the LISTED account's own device, by itself, whenever it cannot read (never held, another branch, stuck) — nobody else online, nobody answering |
   | follow the list OUT | a Remove of every entry whose account is not listed | any member who may, at once (`admission::turn` < 0: not one who may) |
   | bring current | apply the commits from the epoch logs | each device |
   A kind supplies only: WHO IS LISTED (below) and WHERE its group info is published. Nothing else differs.

2. **ONE MEMBER LIST per kind**, the only thing decided:
   | Kind | Its member list | How someone gets on it |
   |---|---|---|
   | a space | its acts' roster | self-service: an invite CODE (their entry carrying the code's proof bound to their DID — `gov::join_proof`; invite acts are never made public), the OPEN door (their own join act under the "anyone" policy); or MANUAL approval (a request, below) |
   | a PRO/VIP group | members whose card shows the level | self-service: entered with the level as its proof (the honor system); any member's node whose round reads their card short writes `lapsed` (at once, one row: `acts::lapsed`), and the follower takes them out |
   | a direct / group chat | its started / added acts | its maker, a member adding |
   | an audience | the role's / list's assignments | its maker's node and its admins', at once (`acts::kept`) |
   | a circle | the owner's friend / follower edges | the owner |
   | the account | its devices contract | the words (`membership`) |
   The REPLAY decides every entry (`gov`: the same on every node). Getting the keys then needs nobody: the listed device
   enters by itself (1).

3. **A REQUEST (manual approval only) never hangs** (owner 10-17): its own lifecycle, every one ending decided —
   | From | Event | To | By | Recorded |
   |---|---|---|---|---|
   | — | ask | REQUESTED | the asker | their signed request item |
   | REQUESTED | cancel | CANCELLED | the asker | their signed cancel item |
   | REQUESTED | let in | LISTED | one who may invite | a `let-in` act naming the request |
   | REQUESTED | reject | REJECTED | one who may invite | a `reject` act naming it (an optional reason the asker sees) |
   | LISTED | enter | MEMBER | the asker's own device | its external commit |
   One end per request (the replay orders a cancel and a decision that race); a new request after CANCELLED / REJECTED
   is new. Self-service entries have no REQUESTED step.

4. **WHERE AN ENTRY GOES, and the group info** (checked against the code 10-17: an epoch's log is written only with a
   key from that epoch's secret — a device that lost its keys cannot write it). Members' commits stay in their epoch
   logs. An external commit goes into the epoch's DOOR — an open bag per group and epoch (`door-<epoch>`, sealed with
   the group's open key from its id, as the writers list is). Position `e`'s entries = the epoch log's ∪ the door's, in
   ONE order (`rules::ordering::order`). The GROUP INFO of an epoch is put in its door in parts, announced in the writers
   list (`{w, epoch, branch, ih}`): the OWNER's always (its owner's node too, once an epoch, with every page closed),
   another member's only where no whole info is there yet (a door holds 256 KiB). A device enters only from AUTHENTIC
   info — signed by the space's OWNER (proven by the space's id) or, its list read whole, by a listed member; never its
   own account's (its own fork). HISTORY is unchanged: each epoch log's `open` row (prev / back secrets), written by any
   member reaching the epoch — the entered device then reads back.

5. **EVERY ENTRY CHECKED AGAINST THE LIST, above MLS** (one rule, `mls::entry_ok`, the page and the node alike), by
   answers that NEVER CHANGE as more acts are read (acts only grow — I5: every reader alike, whenever it reads; review
   10-17): the committer EVER listed and not banned, or entering by itself with a proof the acts admit (`Gov::admits`:
   uses, expiry, standing — one entering is listed by its own `join` act soon after, so a reader behind judges it as
   listed); everyone added the same; an entry takes out only its committer's own; a member's commit takes
   out only accounts the acts EVER put out or never listed (`Gov::may_be_taken_out` — no member removes a listed
   account on its own). A reader takes the LOWEST VALID entry at each position; an invalid one is skipped by everyone
   (an outsider's never holds a position: no jam). Nothing is skipped from a list not read whole (deferred: I6). A
   self-entrant's PROOF also rides its own leaf (a leaf extension): the follower keeps that entry while the acts admit
   it NOW (`Gov::admits`: never the banned, never one REMOVED — back only by an invite) and the acts have not put it
   out, until its own `join` act lists it.
   THE LIST IS ITS ACTS' — AND THE ACTS A LIST OWES ARE ITS NODES' (G2c 4a): a space made before 10-17 has no act
   listing its members; it is not migrated (owner 10-24) — its node says `not-listed`, and a never-listed account its
   tree places is a stray the list takes out (`Gov::may_be_taken_out`); no page carries a list over (`relist` deleted).
   The acts a list owes are written by a NODE from its round's whole picture, at once, never by a page: a public
   space's acts made public and the space listed in Discover (its owner's, `acts::published` / `acts::listing`); a
   level group's member whose card falls short `lapsed` (any listed member's, `acts::lapsed`); a share or an audience
   kept to its space (`acts::kept`, on the view the space's round keeps — the mandate names each group's key): a share's
   members no longer in the space removed (its owner's), an audience's members as who passes its `who` (its maker's
   and its admins' — the member put in told in their inbox; the space's admins made its admins by its maker's). Every
   eligible node acts at once: each act keyed by its member and the act it follows (`acts::key`), so all write one row.
   WHO JOINED BY A CODE, FOR A READER OUTSIDE (12-24): a `join` by a code is judged by its invite, and an invite is never
   public — so a visitor of a public space listed nobody who came in by one and read none of their public posts. The
   owner's node writes `vouched { did, join }` beside its copies (`gov::vouch`: the owner's word that this `join` counted;
   it names no code): it counts only from the owner, lets back in nobody put out, and says nothing to a reader who judges
   the join itself — members' lists and keys follow the join, as before. Joins from before are vouched for on the owner's
   next round; a space not public is vouched for nowhere.
   LISTED IN DISCOVER is said when SEEN there, never when sent (`keys_round::list_space`): sent again after 6 wake-ups,
   then 12, 24 … 60. The list (`discover:spaces`) is made by a page of a public space's owner when it is not there
   (`index.openSpaces`): a delegate makes no bag. "Seen" is this node's copy of it; what a peer missed is freenet's to heal.
   IT CONTINUES PAST ONE BAG (12-25: one bag keeps 1,024 items, the most-worked, so past that a space was in no
   Discover): `discover:spaces`, then `discover:spaces #1`, `#2` …, one rule for when a bag is full (`bag::chained`). The
   node looks for its space in each, in order, and writes to the first with room, read first; every day, so one a page or
   a node from before pushed out of a full first bag is listed again. The next bag is made by a public space's owner's
   page once the last holds 512. A page from before reads the first bag alone.
   BEEKEM ADMITS AT ONCE (K4, 10-22): a space's content is sealed with its BeeKEM generations (`BeeGroup.current`: a
   key change made when none is current). A newcomer is in within seconds, nothing called: entering a space (every way
   in, `conversation.enterSpace`) reconciles it — this account's member written on its card, the add of it merged as
   soon as it is written; and each space is reconciled again soon after its list, its key operations or a listed
   account's card changes (`members` follow). Measured on fx: placed 16–17 s after the invite, a generation-sealed
   message read 15 s after it was written (before: never in 15 min — the card's member waited for the 10-minute pass).
   WHO IS IN IS THE LIST (K8.1, retiring MLS): a space's members and writers are its acts' list — each listed account's
   devices (`storage.setRoster` from each replay; the node keeps the list it last read whole, `upkeep::roster_kept`,
   reading only carded accounts), widened as the acts name more — never the MLS group. While migrating (until K8.6)
   whoever the MLS group still holds and no act lists yet is read too, so a space made before the list acts loses
   no one's items.
   REMOVED IS THE LIST's WORD, THE KEYS FOLLOW IT (K8.2): this node is out of a space when the list's out-acts name its
   account and it is not listed again (`roles.left`; upkeep forgets the space) — never the MLS group's; a person put out
   is out of the keys once the BeeKEM tree no longer holds them (`members.holds`): the file re-key waits for that and
   for its table to seal with the newest generation; where their feeds stood is recorded while the tree (or, migrating,
   MLS) still holds them.
   A REMOVAL IS ONE KEY CHANGE PER REMOVING NODE, ON THE WHOLE TREE (11-27, page and node one rule; on the node every
   listed node takes the account out at once since 12-20, the merged graph's salt and record making them one —
   `SpacePicture::takes_out`, below; G2c phase 1 to 12-20 the remover's node alone). Two causes of a
   second one, both measured (k90-kick-closed on fz: 1 FAIL of 3 runs on 2cfae1b, and 1 of the 2 PASSes the same shape;
   the operations read back from the network): (1) THE PUT-OUT MEMBER WRITES NO KEY OPERATION (`Group::put_out`:
   `reconcile` does nothing, `due` is false, `members` makes no key change to write with): kicked B's page took ITSELF
   out (7324423f) 3 s after the kick — past where A's page had recorded B's key operations as standing (`departed`
   heads `pub-keyops: 1`, its removal seq 2; in both PASSes A's page held no such cap, so every reader took it) — and A's
   node built its second key change (1f7dd749) on it: C, reading B's feed to its cap, waited on it for good, and the
   new salt sealed with that change ("no key here for epoch 119504343") left the re-keyed file unread. What a put-out
   member writes counts for one reader and not another, so it writes nothing; its remover takes it out. (2) A ROUND
   THAT NAMES AN ACCOUNT IT DID NOT READ RECONCILES NOTHING (`upkeep::named_unread`, `keys_round`: its list SHORT, what
   names that account's acts WAITS — `ListCheck::short`): the node's round that first named newcomer C (its `join` act in
   C's own feed, unread) refused A's add of C ("no act allowing it") and took B out on the tree without it (e3cfc9dd on
   bad74b1d, beside A's add of C 6a9b4219 and its key change 9508287a); the round run again for C merged them — two
   heads — and made the second key change. Now that round merges and stops; the round run at once for C (below, "A
   SELF-JOINER IS READ…") takes B out on the newest head. (An account the round DID read — one just put out of the list —
   runs nothing again.) Offline: `groups` `a_member_put_out_writes_no_key_operation_and_its_removal_is_one_key_change`,
   `delegate` `a_round_that_names_an_account_it_did_not_read_takes_nobody_out_one_key_change` (both FAIL on 2cfae1b's
   rules: B's own removal written, a second key change due; "1 removed, one key change" then "0 removed, one key
   change", as live).
   NOT MIGRATED, NOT SHOWN (owner 10-24: "drop support … any lost messages during this time is benign"; "hidden
   totally … won't even appear as open"): no MLS-era history is carried over. A space whose list, read whole, never
   moved this account in or out (not listed, not its owner, no counted act letting it in or putting it out —
   `gov::entry_move`; an MLS-era member nobody listed) is
   taken out of this person's list as a removal is — on its NODE's word alone, `not-listed`, said from a WHOLE picture
   (`decide::not_listed`: no act there, counted or not, naming it; never of a space a whole picture of that node listed
   it in — the list drops an account only by an act putting it out). The page judges none of it (G2c 3c/3d.3, 12-02:
   the page's own `roles.unlisted` read a DM's list "whole" with its acts table open on 0 feeds while the writers bag
   named 2, and forgot a DM it was in — upgrade gate, k90 extra2); what the page holds naming the account (`namesMe`,
   a join just written) only KEEPS a space against an older word (`upkeep`; group-check bans `unlisted` on a page).
   So is a space with no BeeKEM tree
   at all (its NODE's latest word on it `not-migrated` — G2c 3b; before, `members.hasTree`, the page's own read: its key
   operations, read to a decision, hold none — an MLS-era space whose sealed acts a member without MLS keys cannot even
   read whole; live, Wren in Ivvor's Space); a public space whose key operations
   hold no tree is not listed in Discover and does not open from outside (`items.opens`). THE NODE FOLLOWS NO MLS
   (K8.6's first step, 10-26): its upkeep keeps a space to its list by the BeeKEM tree alone — no MLS catch-up or
   follow-out; a space with no tree is said `not-migrated` and not followed. The catch-up read the NEXT MLS epoch's log
   every round, a contract nobody made unless someone committed: on the owner's node a 60–75 s not-found that parked
   the delegate and failed the page's requests behind it. A newcomer is named by its own
   join or its invite, so never hidden. From OUTSIDE, a public space is read from what its index LISTS: its public acts
   (and departed record, and key operations — its creator, who writes the tree's root, writes its acts) from the
   writers its acts bag names (`acts <space>`; its writers bag is a member's to read) — never from every device of
   every member, most of which never wrote one (10-24/25, live: those
   lookups were silent, and Discover showed no public space, then stayed "still arriving"). Not decided while a listed
   writer's feed is still opening (`storage.readOnly`, as a merged table's).
   SPACES WITHOUT MLS (K8.3): a space made or joined makes no MLS group and no MLS entry; a write waits on no MLS
   read; the node upkeeps it too (its mandate names every space — one with no MLS group as an empty group, epoch 0,
   never loaded: its list and BeeKEM keys followed, no MLS catch-up). A SELF-JOINER (code, open door) has no key yet: its `join` act is public (a membership move), its device names
   its account in the writers bag, and the tables judged row by row (acts, public acts, key operations) read every bagged
   device its account's devices confirm — the replay then counts the join by its proof, the list names it, the tree
   places it. (fx: listed 21 s after a join by code, placed 66 s, the space's post read 81 s.)
   THE ACCOUNT's GROUP ON BEEKEM (K8.5, design 10-26 — the last thing on MLS). The same tree as a space's (`groups`),
   its id the account's (`tree_id` of the DID), its MEMBERS the account's DEVICES, not its accounts:
   - WHO IS IN IS THE DEVICES LIST: the account's current devices (`account::devices` — credentials in its devices
     contract signed under its key log's current key, the card's `nodes`). One owner of the fact; the tree follows it
     as a space's tree follows its acts. An operation is taken when its author is a current device, and it adds only
     current devices and removes only devices no longer current (the account's `Check`, as `ListCheck` is a space's).
   - A DEVICE's MEMBER is the key its credential already names (the field MLS's signing key fills): the device's
     BeeKEM member is derived from that key's seed (`groups::Account::of`), so every existing credential, signed by the
     owner key, already binds member ⇄ device — nothing new to sign. Its LEAF (what an add encrypts to) is published
     as a row signed by that member, so no other holder of the account's data key can put a leaf of its own in its place.
   - EVERYTHING IN THE ACCOUNT's CHANNEL (`log`, the one shared tail under the account's DATA key — readable with the
     words before any group key, which is why MLS's escrows live there): each operation `o/<hash>`, each device's
     signed leaf `d/<member>`, each generation's escrow `g/<n>`. Not a per-device feed listed in the account's directory:
     the directory is sealed with the very keys a words login comes to recover. Merged by every device as a space's
     operations are; republished from a saved tree (`unpublished`). The ROOT's maker (`AccountCheck::writers`): the
     authors of the root operations found there, the lowest current one taken.
   - SEALING: the account's tables are sealed with the tree's current GENERATION (numbered from `FIRST_GENERATION`,
     never an MLS epoch's number); a device is WRITABLE (the account `MEMBER`, the session `OPEN`) when it is placed.
   - RECOVERY WITH THE WORDS: whoever makes a generation ESCROWS its secret to the account's encryption key (its key
     log's head: `account::escrow_seal`) in the channel (`g/<n>`), beside the operation. A words login opens every
     escrow (`escrow_open`) — every generation held at once, every table read — then its credential is written (login,
     as now) and the tree places it: any placed device adds it (reconcile), or it enters by itself, its credential the
     proof. Never a second tree: a device makes the root only when no device feed holds an operation, read whole.
   - A DEVICE REMOVED (the delete machine: the key log rotated, the kept devices credentialed again): no longer current,
     the next reconcile takes it out with a new generation — it reads nothing written after. Its OPERATIONS STILL COUNT
     (`AccountCheck::ever`: an author is any device credentialed under any key the log has had — judged by the current
     list alone, the root it made went unauthorized and the removal never landed); an ADD is of a current device only,
     so a removed one never adds itself back. The reconcile is given EVERY device with a signed leaf (it takes out only
     a placed member it has a card for), and an account write moves onto the newest generation BEFORE it is sealed
     (`storage` write: the account's tables too — a write right after a removal went out under the generation before,
     which the removed device read; fx/fy 10-27: now it reads nothing written after).
   - CARRIED OVER (10-24 rule: MLS-era history is not carried — EXCEPT the account's own data, which is the person's):
     a device holding the account's MLS epochs makes the tree (or is placed), then reseals every table it writes under the
     current generation (`storage.resealOwn`) — each device its own. The MLS epochs it keeps still open what other
     devices have not resealed yet; K8.6 drops them.
   - CONCURRENT HEADS CONVERGE WITHOUT WAITING ON ONE NODE (12-20, below): heads after every membership change name
     one ELIGIBLE generation every device writes with, no key change; heads that do not are resolved by every placed
     device's node at once, and those key changes are all eligible — they converge. (Before: the LOWEST placed device
     at once, the others after their rank's wait — fx 10-26's storm, a generation every ~6 s, was each resolution
     leaving the tree rootless again.)
   - SAVED PER DEVICE, BY ITS NODE (`identity_account_tree/tree/<member>`, G2c phase 2 — the page's `g3/account/<member>`
     row went with its tree in 3d): its members are devices — a tree saved in one shared row handed a second device the
     first's leaf secrets (fx/fy 10-26; a space's tree is one member's).
   - ALSO SEALED FOR THE ACCOUNT's LAST MLS EPOCH (`m/<n>/<epoch>`: each generation under a key from the account's MLS
     epoch, frozen since K8.6 — read and never followed — written by the node that reconciles and holds it): a device
     from before the tree that comes back unplaced and without the words opens the generations — ITS NODE does
     (`account_round::open_mls_sealed`, G2c 3d; the page's `openMlsSealed` before) — and reads everything before anyone
     places it (fx/fy 10-26, the upgrade: PASS).
   - A WORDS LOGIN opens every escrow in the channel BEFORE its walk (`keys` enroll): every table sealed with a
     generation reads at once (fx 10-26: without it, a device joined through MLS held epoch 0 only, and the account's
     directory, resealed with the generation, did not read). THE IDENTITY OPENS AND HOLDS THEM (`AccountEscrowsOpen`:
     the rows as read and the words' encryption seed handed over — G2c 3d; the page opened each and held it itself).
     THEN THE EPOCHS FROM BEFORE THE TREE (`keys` `preTree`, 12-26): an account none of whose devices ran K8.5 has no
     generation at all — its lists are sealed with MLS epochs, its first the channel's `e/` escrow, each next one's in
     the epoch before's commit. Opened with the words and kept for reading, as an earlier build's at a handover, before
     this device lists itself (6a had dropped this walk from the login, 10-27 to 12-26: live, such an account's directory
     read sealed, so the device was never listed, no space showed and nothing it saved stayed; k124).
   - THE NODE's UPKEEP follows the account's tree as a space's (`keys_round::reconcile` with the devices list): a device
     added or removed while no page is open. Its member is THIS device's: the device seed the delegate KEEPS (`identity_device/`,
     set once — the signer seed of the account's MLS state if it has one, else a fresh seed the page stirs in:
     `Request::DeviceMember`; the page's `keys.deviceSeed` and the round read the same one); it reads the account's channel (the data key's tail, under its table
     key) and the devices list (key log, devices contract), merges, reconciles, escrows each new generation (`g/`, `m/`),
     keeps the generations as the account's epochs, and writes its rows to the channel signed with the data key behind
     the same fork guard as every upkeep step (`identity::upkeep_sign_channel`). Its channel is the identity's
     (`identity::CHANNEL`); every FOLLOWED member (R7: their page used this node recently) is served (an account in no
     space too), each its OWN round, begun when a contract it read changes (R7), its page open or not (as a space's
     follower: concurrent reconciles merge);
     how each member's round last went is in the upkeep status (`accountTree`). A RETIRED member (an empty mandate: the
     page moved to a newer build) is never served again, and a build every member left reads nothing at a wake-up: the
     node wakes EVERY build of the app it ever registered, every minute, all charged to one node-wide duty budget
     (freenet 0.2.146: 100 ms/s across delegates, 10 ms/s each; a wake-up that finds either spent is skipped). fx 10-27
     with 46 builds woken: the newest build's wake-ups were skipped for ~20 min after registering (its own budget full,
     so the node-wide one). fx/fy 10-27: a device back with every page of the account closed was placed by the node in 320 s. A device that comes back after another made the tree reads through `m/` meanwhile,
     and is placed once a placed device — or the node, R7 — reconciles. (`m/` is its ONLY way to the generations made
     before it was placed: a leaf placed later reaches only the generations after — 11-03, k86-mls: a v446 device with no
     words, placed and writable, read nothing fx had sealed before.)
   MLS REMOVED (K8.6, design 10-27), in three phases, each through the gates:
   (6a) THE ACCOUNT ON ITS TREE ALONE — WHO ITS DEVICES ARE is the devices LIST (`keys.ready`: credentials on the key
   log's current key, `account_devices_now` — no MLS group loaded; `epoch` the key log's `seq`); this device is the
   account's (`MEMBER`, the session `OPEN`) when its node holds one, and WRITES for it once the tree PLACES it
   (`keys.writable`); the list is read again whenever the account's card moves (a device added or removed elsewhere). A
   DEVICE FROM BEFORE THE TREE whose node is not in the list carries the credential its saved MLS state names into the
   devices contract once — read with no MLS code (`identity::mls_credential`; none from a state that says it was removed)
   (fx/fy 10-27: a v446 device had none there — never current, never placed). Its member SEED is kept by the delegate (`identity_device/`: a device with an MLS state keeps the
   seed its credential already names). A REGISTRATION or a WORDS LOGIN opens the generations' escrows (a words login),
   then writes this device's CREDENTIAL (`account::device_credential`: its node, its member, signed by the current owner
   key the words give) — no MLS group made or joined, no `info`/`e/` rows. The tree places it: the root's maker, a placed
   device's reconcile, or it ENTERS BY ITSELF — a current device the tree does not place adds its own leaf and changes
   the key (a words login with every placed device gone; added meanwhile by another too, both adds converge: `groups`
   tests). A device REMOVED: the key log rotated with the words and the kept devices credentialed again (as before),
   then the tree takes it out on its next reconcile — no MLS commit; a device whose node held a credential once and holds
   none on the current key forgets everything. The node's round takes the seed from the delegate; `m/` copies go on
   under the account's LAST MLS epoch — the highest below the first generation (2^24) whose secret the identity KEEPS
   (`identity::account_mls_epochs`; the page's `AccountEpochSecrets`), page and node one source, no MLS code (6c) —
   written only while the MLS bridge is open (`account::mls_bridge_open`: no device ever credentialed is out), and
   opened by a reader holding that kept epoch. The 10-13 repair (`repairAccount`: MLS group info re-pointed) is gone
   with it.
   (6b) SPACES OFF MLS — a space's tables seal and read with its tree's generations alone (nothing waits on an MLS group
   before sealing; writes move onto a newer generation as it arrives); there is no MLS space group (`keys.group`,
   `setList`, the `spacekeys` state, the self-entry and its retries, the node's moved groups adopted, the owner's
   branch/epoch announcements all gone; the build bans an MLS space entry on a page). A member's keys are the TREE's
   word, which is its NODE's (`keyStatus` from `Decided.accounts` — the accounts its whole picture names for the members
   its tree places, G2c 3e: the page reads no card to judge it; the `group` machine: held / not-held / unreadable). The bridge (`keys-history`) carries no MLS epoch
   any more and NO PAGE WRITES IT (G2c 3b): what it holds from before is CROSSED BY THE NODE, once a space
   (`keys_round::cross_bridge`: each MLS epoch `e<n>` and dropped tree generation `a<n>~` held by the identity), a forked
   MLS epoch's other branches read by storage as its own ALTERNATES (`storage.readAlternates` → `keepAlternates`: a
   second secret for one epoch number, which the identity does not hold). The NODE: its file re-key reads a
   space's members from the list it kept (`rekey_round::space_of` — before, from the mandate's MLS group, so every space
   since K8.3 was UNLOADABLE and never re-keyed with the pages closed); its dead MLS follower is gone; the mandate's
   `epoch`/`state` stay in the wire, always empty. An MLS-era space is not shown (K8.4's rule).
   A REMOVAL TAKES BACK EVERYTHING (K8.7, design 10-27 — before 6c and before any new feature). THE CAUSE: one 32-byte
   DATA SEED (`account::data_seed`, from the words; every device holds it) carries three powers, and a removal (the key
   log rotated, the devices that stay credentialed again) revoked none of them — (1) WRITE authority over everything
   addressed by the data key: the card, the account's directory, its channel (`mls`: the tree's operations, leaves,
   escrows), its public tails (posts, mail, modlist, statements, write-credential tables, public items); (2) the
   account's MEMBER in every space's tree (`space_member_seed(data)`; every later leaf `leaf_after(seed, heads)`), so a
   removed device could derive the account's current leaf in every space and read every space's new content; (3) the
   inbox's seal key (`inbox_seed(data)`). Operations are now also verified (above), but a power held is not a power
   checked. THE FIX — a removal ROTATES the data seed:
   - TWO SEEDS. The NAMES seed — the inception's data seed, never changing — keeps what only names and finds: every
     table's blinded label and base key (`table_key` — the account's channel's too: what is secret in it is sealed row
     by row, and a rotation must still open the channel it is moving), `ACCOUNT_CHECK`. The DATA seed rotates. The key log's
     VAULT seals both (`names ‖ data`, 64 bytes; a 32-byte vault is both the same seed), so words entered after any
     number of rotations reach both.
   - THE ROTATION is the removal's own key-log event (`account::rotate_data`, the remover holds the words): its `data` a
     fresh seed's public key, its vault both seeds for the current words. ONE COMMIT: the new seed is kept as PENDING
     (`DataPending`) before the key log is put; its key signs the moved tables before it is kept; `DataKeep` — last —
     commits and clears it. A page stopped midway finds its pending seed is the head's and does it all again (each step
     the same twice) — never sealing while the tree still places a device the list no longer holds, judged on the
     rotation's own head (a gate judged on an earlier head seals nothing). The NEW SEED to the
     devices that stay: a row of the NEW channel (`k/<seq>/<n>`, the rotation event's seq) sealed with the account
     tree's generation made by the removal's key change — the new channel is at the head's key's address (anyone of
     the account reads it: its table key is the names seed's) and only the new key writes it, so the removed device can
     neither read the seed (it is out of that tree) nor overwrite it. A device that stays reads that channel, merges its
     operations (behind by several rotations, it reaches the newest at once), opens the seed, checks it against the
     head (the page and the node — the identity's `DataKeep` takes what they give it) and keeps it; the replaced seeds
     stay kept (`DATA_OLD`) to open what was sealed to them. A PAGE that kept the new seed (it rotated, or adopted it)
     STARTS ITS SESSION AGAIN on it (`auth.restart` — the page's one reload of its own, as a login: every table it holds
     is at the old address; the journal kept first, the place and the drafts resumed).
   - WHAT MOVES. Everything addressed by the data key is found through the key log's head (`directory.keysOf`, the
     node's `log.head().data`): the remover copies the card, the directory, the public tails and the CHANNEL to their
     new addresses, and the old ones are read by nobody. The channel goes CLEANED (the old one a removed device can
     still write): ONLY what the remover can vouch for — every operation (each merge judges it), a leaf only signed by
     its member, each generation's escrow and `m/` copy MADE AGAIN from what its tree reaches (under the account's last
     MLS epoch, where it holds it), the pre-tree words escrows (`e/`, `info`, `start`) as they stood; anything else
     dropped. A removed device can still READ the new channel (the names seed and the head are its): every secret there
     is sealed row by row, so it sees the tree's shape and timing only — a row kind sealed with the table key alone
     must never be added to it. The account's SPACE MEMBER is the new seed's: its card names the new member (credential signed by the new
     data key — written by the node once it holds the new key and reads that card naming none, `own_member`), and every space's tree takes the account's OLD member out and the new one in (one member per account: a
     placed member whose account's card names another is out). The inbox seals to the new key; the old seeds are kept
     (`DATA_OLD`) to open what was sealed before.
   - A TREE SAVED BY THE OLD MEMBER loads for the new one UNPLACED (`Group::load`: the operations kept, the owner the
     new member with its own leaf — the old one's keys never used again), and it enters by itself (fx 10-28: the old
     owner loaded with the new signer failed every change, "Identifier not found").
   - PROVEN by probes: after a removal the removed device cannot write the card or the channel where anyone reads, does
     not read anything written after in the account or in any space; the devices that stay go on; a device offline
     during the removal catches up; a words login after it reaches everything.
   (6c) THE MLS CODE GOES — the delegate's MLS requests and dead catch-up, the `mls` crate, the wasm package. KEPT, named
   for what they are — the account's PRE-TREE HISTORY, which migration needs and which needs no MLS code: the signer seed
   read from a saved state (`identity::mls_signer_seed`) and its credential (`identity::mls_credential`, carried into
   the devices list), the epoch secrets the identity keeps (the hand-over still carries a saved state — `MlsSave`), and
   the words walk over the channel's escrow chain (`e/<epoch>`, each commit's escrowed next secret: opened and resealed
   with the account's own seal, `account_escrow_reseal`). An account none of whose devices ran K8.5 still migrates: its
   first device to load makes the tree from that seed, reads its tables with the kept epochs, and reseals them. The
   `m/` copies of each generation STAY (6a, the bridge rule and its key `mls_seal_key` unchanged): their MLS epoch is
   the last one the identity keeps, not one an MLS group catches up to. DONE 11-03 (build check: `group-check` bans MLS
   code on a page and in every crate).
   Phases (each through the gates): (1) the account's `Check`, signed leaves, the devices' members, in `groups`/
   `account`, tested alone; (2) the page makes or joins the tree beside MLS, seals new writes with the generation, reseals its own;
   (3) words login recovers from the escrows and is placed; (4) device removal and the writable gate by the tree; the
   node's upkeep; (5) K8.6 — MLS removed.
   A SHORT LIST STILL MERGES what the check takes (10-23): an operation taken on a short read is taken on the whole one
   ("ever listed" only grows — the entry rule above); one it does not take is DEFERRED, never refused. Merging nothing
   deadlocked a member one generation behind: the acts are sealed with the generation it lacked, so its list never read
   whole (live, Wren in Craftworks). The node merges a short list the same way (`keys_round::reconcile`): its
   generations kept, nothing reconciled until the list reads whole.
   AN OPERATION NO FEED HOLDS IS WRITTEN AGAIN (10-24): a device whose saved tree holds an operation the network's rows
   lack, and our check admits, writes it to its own key-operation feed, its author's signature as it was
   (`Group::unpublished`; from a whole list), from EVERY version of the account's saved tree (each device saves its
   own; the saved tree is read only once the account table has settled — a row not arrived yet was taken for no tree,
   and an empty one saved over another device's). A refused branch is never written again. (Live: the Ivvor DM's root was on
   no feed — the owner's own operations waited on it everywhere and Ivvor was never placed — while the owner's saved
   tree held it. fx: a root row emptied is written again in 15 s; B then placed and reading.)
   A PUBLIC TABLE IS READ BY ITS NAME (10-23): a space's `pub-…` tables (key operations, public acts, the public board)
   are in the clear and judged by what they hold — read by its name where the space's OPEN writers list names it
   (`listPublic`, written once the table is made, §2 "a listing names what is there"; a writer's page names its own
   older ones as it opens them), or where its writer's catalog lists it — never for every writer the bag lists (11-06:
   the 11-01 read of every writer's public tables by name, named or not, asked the ones nobody made — §2 NO READ "IN
   CASE"). A writer NOT NAMED YET is opened when the list names it, from the bag AS PUSHED (`storage` `bagNow`; a push
   never answered from a fresh read begun before it) — 11-01, k90: the open-list rule then missed while its list read
   lagged and left newcomers unplaced. Found through a catalog sealed with its writer's newest generation, the operation
   giving that generation could never be read (Craftworks: three of the owner's own operations waited for ever on a
   predecessor in its other device's feed, which no catalog the page opened and no open-list entry named). Read by
   name FIRST, never after the writer's catalog answers (10-24: Wren's page waited on Ivvor's catalog, sealed with a key
   it lacked, and never opened Ivvor's key operations in Ivvor's New Space — a feed on the network).
   THE TREE IS WHAT THE CHECK MAKES OF THE OPERATIONS (10-23): from a whole list every page merges every operation
   afresh — one tree on every device. A saved tree that reaches generations the fresh merge does not (a branch on an
   operation the check now refuses — a member's stray root taken before the creator rule) is dropped; the bridge carries
   what was sealed with its generations as lost alternates, so every member reads it (Craftworks: the owner's other
   device's catalog sealed with such a branch's generation, 104120349 — G2c 3b: a member lacking such a generation asks
   its history, `history_round` answers with every epoch held). AFRESH FROM WHAT IS HELD TOO (11-26,
   `Group::rebuilt`, page and node one rule): the fresh merge takes the network's operations AND every operation held
   here that no feed holds yet and our check admits (the ones written again, above) — never the network's alone — and a
   member reaches its OWN update's generation from its own leaf secret (`PathChange::root_secret_from_leaf`: the maker
   never holds a sibling's secret; before, a fresh tree reached it only where the merge happened to record it on the
   way — one order in six, its update concurrent with another member's). Only a branch the check REFUSES is dropped.
   (Measured, k87-three on fy, 11-26: a device's own key change dropped as "a branch the check refuses" — its removal's,
   249612588, 46 ms after it was made; 5 of fy's 7 rebuilds came right after its own operations were written again.)
   A REFUSED ROW SAYS WHICH LIMIT (`data::Open::row_refusal`): the tail's one-row (64 KiB), whole-tail (256 KiB) and key
   limits, with the sizes, or the key it writes with not held — never "too large?".
   A SAVED TREE HOLDS WHAT NO FEED HOLDS (11-26, `groups::Group::save_held` / `restore`, page; one rule): a group's row
   in the `beekem` table (`g3/<space>`, `g3/account/<member>`) is never the whole tree — only the operations this tree
   holds that no feed it read or wrote holds yet (a few: its own newest key change, not read back), and those a restore
   handed back until a feed holds them. Everything else is the network's: the tree is what our check makes of the
   operations (above), made again on load from the feeds and the account's seed (its own key changes' leaves derive
   from it, K6) — the same tree (generations, members, current generation; tested to 1000 operations). The WHOLE tree
   grew ~1.4 KB an operation (its operations graph 86%, the leaf and root secrets the rest) and passed the one-row
   limit at ~25 operations of a 3-device account (a87 measured ~21): every later save was refused, so a long-lived
   account — devices added and removed, rotations — and a space alike stopped saving. Measured (hex, as written): a
   3-device account at 21 / 100 / 1000 operations, whole 57 / 289 / 2928 KB, held 66 B (2.5 KB with one change not on
   a feed); a 10-member space at 100 / 1000, whole 413 / 4300 KB, held 66 B (3.9 KB). Not as a FILE out of line
   (pieces, as K5's key operations): that bounds the row, not the save — every change would upload the whole tree
   again, MBs, and a page would read it from the network before its keys. MIGRATION: a `g2/` row (any size — an
   account past the limit kept its last whole row) loads as it was when no `g3/` exists, and the next save writes
   `g3/`; `g2/` is left as written, for a build before (which reads it, as ever). What no feed holds is still found in
   every saved version of either form (`Group::saved_unpublished`) and written again (10-24). The NODE keeps its whole
   tree in its own store (`identity_keys/tree/`, no row limit): a saved tree spares its keys round a merge from empty
   (R7). Live: k95-long-tree (a 2-device account's key changed past the limit; every save taken, a page opened
   afresh restores the tree). Its first run (v460) lost no generation to the held form: the account's CHANNEL lost 28
   of fx's operation steps to fy's concurrent step 52, each answered "updated" (the save row above, "ANSWERED IS NOT
   HELD") — the fresh page restored exactly what the feed held (24 operations, 21 generations).
   AN OPERATION IS TAKEN ONLY SIGNED BY THE MEMBER IT NAMES (10-27): the check judges the issuer an operation NAMES, so
   its signature is verified first (`Group::merge`, page and node alike) — before, nothing verified it, and whoever could
   write where an operation is read (a listed member's device; for the account's tree any holder of its data key, a
   removed device too) could write a key change in another member's name. One already held is taken without a second
   judgement: each operation is verified once per device.
   WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS, NEVER BY WHAT AN OPERATION CLAIMS (10-28, after three reviews of
   history-judged admission: every rule that judged an operation by its predecessors, or by what was offered with it,
   read evidence its SENDER chooses — a kicked account built an add on its pre-kick view, a device never placed offered
   a removal of itself that never merged — and every rule that judged by who is listed NOW refused history and forked
   fresh merges; the walks cost O(N²) and stopped a 400-op tree converging). As MLS and Matrix: the sender of content
   decides who it is for. TWO RULES:
   (a) ADMISSION BY FIXED FACTS ONLY (`groups::admitted`, page and node): the signature verifies; the signer was EVER
   let in (`Check::ever_in` — an act, the founder's first placement; the account's tree: a device ever credentialed);
   an add names an act letting its target in (`Check::allows` — the account's tree: a device ever credentialed) and
   carries the leaf its member published (unknown: it waits); a removal names an act putting it out (a member its
   account replaced: none); one root, by the creator. AN ACT NOT READ YET IS A MISSING INPUT (11-26,
   `Check::act_unread`, `ListCheck::short`, page): on a list read SHORT an add or a removal naming an act not held here
   WAITS ("its act … not read yet (the list read short)") — never refused; read whole, an act not held is a fact and
   refuses (k68, v460 on fz: newcomer C, its acts sealed with a generation it lacked, refused A's add of B "no act
   allowing it" and said A's removal of B and key changes waited "for good" on a REFUSED operation; its merge was only
   ever waiting on its history). BUILT ON A ROOT REFUSED FOR GOOD: SET ASIDE, NEVER WAITED FOR (12-25,
   `groups::refused_for_good`, `MergedAll::aside`): a root not the owner's, or an operation whose signature does not
   verify, stays refused whatever is read later — so what is built on it is no more a reason to wait than it is. The
   merge is settled without it and the generation marked. (Live, Craftworks: three of the owner's operations on a
   member's stray root, made before the creator rule, counted as waiting; once a settled merge alone moved the mark the
   node marked none, and every sealed save in the space was refused, "Still arriving".) Every OTHER refusal rests on
   what was read (an act, a device, a card a lost push kept from here): what is built on it waits as before, its feeds'
   next steps asked. A WAITING OPERATION IS MERGED AGAIN WHEN WHAT IT WAITS ON ARRIVES (11-27, `members`
   `waitsFollowed`, page): a merge that left operations waiting follows the list (an act read: it reads whole) and the
   key operations (a predecessor) and merges again on their next change — a page that only READS the tree too, never
   left waiting until another caller asks; a reconciling page's follower (`follow`) does it by its own `soon`. Nothing
   waiting, nothing merges again. (v460 k90-kick-closed on fx: C's fresh page merged on a list read short, 1 act of 5 —
   its own add and A's operations after it waiting on act 49fb8ec0; the list read whole 97 ms later and nothing merged
   again: C read a tree placing A alone. Not 7146921's: its parent, refusing instead of waiting, failed the same way —
   members [A], list short 1 act, whole 270 ms later.) With no current device (the key log moved, the devices that stay
   not credentialed on its new key yet) the account's check judges nothing: all wait (`Check::whole`). Nothing judged
   by who is listed now, nothing by an operation's own history: no fork, no stall.
   (b) A GENERATION IS WRITTEN WITH ONLY FROM A CLEAN TREE (`Group::writable`): the tree places nobody the list puts
   out NOW (`Check::in_now` — a space: its account on the roster, its member not one its account replaced; the
   account's tree: a current device) — its current generation, then, is the one storage SEALS with (the WRITING MARK,
   set by the NODE alone: `decide::keep_generations` → `identity::write_epoch`; a PAGE's `EpochWrite` is REFUSED,
   `Why::NodeOnly`, the mark untouched — G2c phase 3a); every other generation reached is kept for READING only — HELD BY
   THE NODE (its rounds, its history step, a words login's escrows opened by the identity, `AccountEscrowsOpen`, a
   build's handed keys, `EpochKeep`); a PAGE holds none: its `EpochHold` is REFUSED, `Why::NodeOnly` (G2c 3c/3d — the
   last page hold, a history's keeping, CLEARED the node's mark: live k90-kick-closed run5) — the mark moves ONLY by
   the node, one rule. A tree placing
   one out CLEARS the mark: nothing is written — not even with the last clean generation, which a member just kicked
   held (10-28 review) — until the tree is clean again: a WRITE ASKS THE NODE to make it so (`identity.writing`:
   `Decide { why: write }` — its round takes them out, its removal then a key change; a removed member reads nothing
   after: BeeKEM, asserted — resolves concurrent heads as the writer's node, and marks; the reads its door waits on
   answered at once, asked again while it marks none), within WAIT.answer — the write WAITS FOR THE NODE's DECISION while
   it can reach one, never refused for a short picture alone (G2c 3b: before, 30 tries, `MARK_TRIES`) — else it is
   REFUSED naming the node's case and how long it was asked. A member placed by an operation it
   should not have made (re-added by its own pre-removal view, a device taken off the list) reads nothing sealed:
   nobody honest seals for it. Whose a placed member is stays known when its card stops naming it (`Group::known`,
   recorded at every add offered, held ones too, and saved BESIDE the tree — the tree's own save stays what every build
   reads; the node: the members a card named before, kept): it is still judged, and taken out by its account's act.
   ONE PICTURE, ONE DECIDER (G2c, 11-28; phase 1 built: the NODE's rounds). Every key decision of every group — a
   space's tree and the account's: an add, a removal, a key change, resolving heads, the writing mark, a history
   answer's roster, the re-key's members — is taken from ONE PICTURE of its inputs (`delegate::picture`: the acts, the
   key operations, the cards, the members bound by their adds, the key logs, the devices list, the writers bag),
   assembled once per round and carrying whether it is WHOLE and, if not, what it misses (`picture::Missing`: the list
   read short, an account the writers bag names unread, the devices unread, a tail read BEHIND a state this node already
   read or had its own write of taken, a tail its own write to is still out, a member the list and the cards name now
   whose feeds the round did not read, ITS OWN FEED read below the last step its identity signed — a page's write
   through the same fork guard: decided on, the node's write went past that step as a whole state from its read and
   dropped the page's operations, which other members had built on, their key changes waiting for good; a step that
   never landed is let go after `WRITE_OUT` wake-ups of reads below it). A READ TAKES ONLY THE ANSWERS IT ASKED: the
   writers bag once its members' devices are read (`Reading::bag_due`) — handed another round's answer of the bag
   first, a round knew no writer, read no feed, and judged the space "not migrated" (sim join seed 48). A KEY CHANGE
   ALONE — the members the list's, only the tree's root missing (concurrent heads): CONCURRENT HEADS CONVERGE WITHOUT
   WAITING ON ONE NODE (owner 12-20, `Cgka::eligible_head`, `decide::resolves_heads` — spaces and the account's tree,
   one rule). Of concurrent heads, the ELIGIBLE one is the update head whose ancestry holds EVERY add and remove of the
   graph — its path was encrypted on a tree that already placed every added member and blanked every removed one — the
   deepest, then the highest digest: every member reading the same graph names the same one and writes with it, NO key
   change (two pages' key changes at once: `concurrent_heads_are_resolved_by_one_node_once`, 0 node key changes). None
   eligible (a membership change concurrent with every head — two adds at once, each with its key change) is ROOTLESS:
   EVERY placed member's node makes the key change AT ONCE, on the graph it merged; each such key change holds every
   membership change, so all are eligible and the deepest wins — one generation, no further key change
   (`rootless_heads_are_resolved_by_every_placed_node_at_once_and_converge`: two nodes at once, one generation after 2
   passes, the lowest down or not; the rank's wait restored, 5). Before: the lowest placed member's node at once, rank k
   after k × `HEADS_WAIT` (3) of its own wake-ups — because every node resolving the same two heads at once made two
   heads again, 50 key changes in a row (sim self-enter seeds 5, 24): with no eligible head, each resolution left the
   tree rootless again; with one, it never does. NOTHING A NEWCOMER's PLACEMENT NEEDS WAITS ON ONE
   NODE, AND NO NODE PAYS FOR ALL (12-10, owner: a distributed system has no holding point — measured: k90 ×5 back to
   back on 9ed1d7e, every member's node re-keying the same file at once, each paying the whole ~7 s; fz skipped 3–6
   wake-ups and the newcomer's history answer came late). EVERY ELIGIBLE NODE ACTS AT ONCE, AND WHAT THEY MAKE
   CONVERGES (owner 12-20: no single-node dependence — a rank's wait was a holding point too): (1) A FILES RE-KEY IS
   EVERY NODE's (`rekey_round::share`): each member's node re-keys every due row as soon as it reads it due — the pieces
   come from the file and the salt alone, so two nodes write the same key and root — paced by each node's OWN duty
   budget (`HELD_MAX_MS`, `at_floor`), never by another member's rank. Burns follow whoever re-keyed (deferrable,
   `duty`). A page re-keys NO row of a space (G2c 3e) — only this person's own files (adopted, unhashed: no node twin
   yet). Gate `every_node_rekeys_every_due_row_at_once_and_the_pieces_converge` (6 files, 3 members): every file in the
   removal's first wake-up, the same key and root as a member of another list; control `SHARED` (12-10 to 12-20: the
   members ranked per row, the k-th's node after k × 60 s) — 3 of 6 before 60 s. (2) A HISTORY ASK IS ANSWERED BY
   EVERY MEMBER's NODE AT ONCE (`history_round::first_responder`): an epoch's secret is the same whoever hands it and
   the asker keeps each once (`kept_history`: "held already"); control `RANKED` (12-10 to 12-20, the first responder:
   the k-th after k × 45 s). A RE-ASK ASKS MORE: every member on the list as kept whose
   inbox key is known now (before: the first recipients again — all of them may be away). (3) A REMOVAL WAITS ON
   NO ONE NODE (owner 12-20; before, 12-10 to 12-20, its remover's node, and with that node away its one successor
   after the act was 15 min old and the evidence said so — `keys_round::takeover`, deleted): a put-out member the tree
   still places is taken out by EVERY listed node not put out, at once, on its own whole picture
   (`SpacePicture::takes_out`). Two removals of one member MERGE (BeeKEM: a Remove of a member a concurrent history
   removed is a no-op; the key changes after converge on the eligible head), the SALT is the merged graph's
   (`rekey::canonical`, below) and the DEPARTED RECORD the merged key operations' (below) — so no removal step needs
   one writer. Sim `kick-remover-down` (the owner kicks B, the owner's node away for good): B taken out by C at once;
   control `RemoverOnly` (the turn-taking, its takeover gone): "not removed at quiescence". I-a: at most one removal
   of a member per node. THE AUDIT — every "made by node X" a placement rests on, and its fallback: concurrent heads
   (the lowest placed; rank k × `HEADS_WAIT`); a removal (every listed node at once — (3)); a files re-key (every node at once before,
   paying the whole; (1)); a history answer (every recipient at once before; (2), and a re-ask reaches every listed
   member it can); an admission (any placed member's node reconciles — a key change, concurrent ones the heads' rule);
   the next salt (every node that holds the removal's generation, the merged graph's — (3)); a file read back on another node (every other
   member's node); a SPACE's first tree (its owner's node — nobody is in it yet, so nobody waits); an invite's bag (made
   by its inviter before its code is shown — nobody holds the code before). Sim `kick+join-down` (C's node away for
   good during a kick and a join): 200 seeds, 0 violations. A WRITE ANSWERED that its picture held out runs the
   rounds that read its tail again (`node::written_out`): a round that read its own write landed, its answer not yet
   in, was short and nothing ran it again — no contract changed after its read (sim self-enter seed 633). Every
   invariant of the simulation is ENFORCED (none open): 0 violations over 1000 seeds of each of its six scenarios
   (11-28; ten scenarios from phase 2, 11-29 — below; eleven with 3a.1's `own-long-run`, 11-29: 0 violations over 1000
   seeds of each; a seed past its budget, or a quiescence that never comes, FAILS with its seed). Its NEGATIVE CONTROL judges EVERY picture whole and is caught in
   EVERY scenario (phase 1's judged whole only one short of an unread named account or by a stale state, and was caught
   in two of six). A
   decision takes the picture's proof of wholeness (`picture::Proof`, made only by `picture::judge`; the mark a
   `picture::Settled`: whole and nothing waiting) and is made only in `delegate::decide`: a short picture merges and
   holds, and decides nothing (I6) — by type, not by a check each caller remembers (a `compile_fail` doctest; no other
   file of the delegate calls a deciding rule of `groups`). A REMOVAL IS MADE BY EVERY ELIGIBLE NODE (`SpacePicture::takes_out`,
   12-20 — 11-28 to 12-20 its remover's alone: every node taking a kicked member out made two removals and two salts
   for one kick, before the salt and the departed record were the merged graph's). A round stalled on a READ, or whose write was refused, runs again (its space marked; the account round
   begun again) — before, nothing marked it, its inputs unchanged, and a member added was never given the generation —
   and so does one stalled on a write whose TAIL STEP WAS NEVER SENT (a flush's tree blocks, a large operation's file:
   nothing of it lands to begin it again — sim long-feed seeds 439/617/728 at 1000 seeds, 11-29).
   THE NODE GAINED EVERY DECISION ONLY A PAGE MADE (G2c phase 2, 11-29; the pages still make theirs — removed phase by
   phase from 3a, never before the node's twin is live): THE TREE MADE by its creator's node (`decide::create`: its
   owner, else the lowest listed — one root; on a whole picture whose tree places nobody and whose merge waits on
   nothing; an operation stored as a FILE that did not read makes the picture short, `Missing::OpsUnread` — the first
   build made a second root over an unread one); a listed account ENTERING BY ITSELF (`decide::enter`: its own add naming
   its latest act, one key change, its binding — ONCE: never again while its own add of itself is on a feed and did not
   place it, never as a member its account REPLACED; fx 11-29, k90's run, a space an earlier probe's rotation left: the
   node's member was a superseded one and it entered every second wake-up, an add and a key change each time) and ASKING
   ITS HISTORY in that run (`history_round::ask`: its own
   account, the owner, the list — twelve at most — sealed to each one's inbox key; asked again at its node's wake-ups
   +1, +2, +4, +6, +8, +10 while no answer brings nothing new — an answer that brings epochs keeps it asked: an answerer
   back from an absence answers from what it held before it read; its own ask read back from its own inbox is never
   answered by itself); concurrent heads by the writer's node and never waiting on one (above); every operation the
   saved tree holds that NO FEED holds written again (`Group::unpublished`, space and account); WHERE A DEPARTED
   ACCOUNT's FEEDS STOOD recorded by the node that takes it out, beside its removal (`departed` and `pub-departed`, the
   page's row shape `{ did, heads, at }` from the feeds the round read of each of its devices — its acts, its key
   operations: the tables a key decision reads, the rest at once after — "A DEPARTURE's RECORD IS WHOLE", below; each table read before it is written, `Step::TableRead`; OWED until each
   write is taken, `identity_keys/departed-owed/` — written only in the removing round, a dropped read of `pub-departed`
   lost them in ~30 % of the simulation's kick seeds — THE RECORD TRAVELS WITH THE REMOVAL: each device's row also in
   the removal's own key-operations step, `d/<device>` (`members::departed_key`, the bytes owed); every node that removes
   records it, the act's time (`at`) the same on each; the RECORD is the merged key operations' `d/<device>` row
   (`feed::merge`, the same on every node reading the same feeds): each node owes it to `departed` + `pub-departed`
   while what it wrote there differs (`keys_round::departed_converge`, 12-20 — before, the remover's, its successor
   taking it over by the evidence: `departed_takeover`, deleted) — so two removers that read the feeds at different
   heads converge on one record, and a remover away before writing leaves nothing undone (sim
   `kick-remover-leaves-early`, `kick-remover-early-back`: I-g's one record per device as merged, exactly the
   member's devices; control `RemoverOnly`) — and since G2c 3e NO PAGE records them: `moderation`'s removal
   writes the act alone, its `enforce` and the upkeep tick's count of "put out, still in the tree" deleted);
   A DEPARTURE's RECORD IS WHOLE (12-25, live v472: a removed person's messages and posts gone from every page. A reader
   counts a departed writer's feed only where the record names it; since 11-29 the record named the key tables alone):
   the removal waits on nothing; the round run again at once reads EVERY feed the device's catalog lists for where it
   stands (`Purpose::Stand`: one state each, no block — a row's sequence is its step's) and writes `d/<device>` again
   with them all (`keys_round::stands`). The catalog's own sequence in it says it is whole: once so, never added to — a
   feed made later counts for nobody; what it named already is never raised. A listed feed not there holds it up for six
   readings, no more. A record from before this is made whole the same way, as its feeds stand then (test
   `what_a_removed_person_wrote_is_in_their_departure_record`, control `NO_STANDS`; probe k122). And such a row
   is judged by the roles its writer LEFT WITH: `content` judged who may post by the role held now, a person put out has
   none, so every item of theirs was refused even where its row was read (`Gov::passes_did_stood`, `roles`
   `passesWritten`; only for rows of the space's own tables, whose record says which are from before — an outsider's
   item, or anything done now, is judged by the role held now; test `one_put_out_is_judged_by_the_roles_they_left_with`);
   A DEVICE
   DROPPED FROM THE NODE's OWN ACCOUNT recorded departed by that node (G2c 4a; moderation.js `retire` + `storage.headsOf`
   before, deleted): the space round's reading takes its devices contract's ever-held less current devices, reads each the
   writers bag lists and no departed row caps for where it stands (`Purpose::Retired`, every listed feed at cap 0 — no
   row counts), and `keys_round::retire_dropped` owes `{ did, heads, at }` to `departed` + `pub-departed` (test
   `g2c4a_a_device_dropped_from_this_account_is_recorded_departed_by_its_node`, controls `NO_RETIRE_READ`, `NO_RETIRE`); the account's
   round merging from its SAVED tree (`identity_account_tree/tree/`, R7 — before, from empty every round); the ROTATION's
   gate (`decide::strays`: the tree places no device the devices list no longer holds — said in the account's
   `Decided.placed`); and its own PUBLIC feed FLUSHED (`data::Flush::placed`, the page's one placing: a public tree's
   blocks in Block contracts — before, only the sealed placing was the node's, and its own `pub-keyops` with 32 rows
   pending refused every write "a space table's tree is sealed"). Each has a simulation scenario or invariant (`create`,
   `enter` with I-f "a member that entered by itself holds every generation below its entry", `heads-down`,
   `long-feed`, I-g "a departure a node made is recorded") and a negative control that switches it off and is caught
   (`sim_negative_controls_of_each_phase_2_decision_are_caught`); the simulation's page stub asks `Decide`.
   THE PAGE ASKS IN ITS REQUEST (`Request::Decide { space, stir, why }`, the core's `frames_decide`; answered `Decided {
   seq, placed, writing, why, wanted }` whole to the page — ANSWERED AFTER THE ROUND IT RAN (G2c 3b, `node::decided_answer`
   in the delegate's entry: what this request decided and the reads its door waits on the page for now; before, the round
   before's — live k95-long-tree on 16c3391: "short" while this request's round was already reading its stale copy again,
   naming no read); `node::page_asked` runs that space's round, or the account's, at
   once — R1: another member's round set aside, its own left to go on, the space marked next): a node with no wake-ups
   still decides while a page is open (`a_node_with_no_wake_ups_decides_in_its_pages_requests`). Measured in freenet
   0.2.146's source: a CLIENT-driven run (a page's request) is NEVER charged to the delegate's duty budget nor admitted
   against its unprompted-operation allowances (`contract.rs` `is_unprompted_run`; its test
   `a_parked_client_run_is_not_charged_on_resume`) — a `Decide`'s round costs no wake-up; a notification's run IS charged,
   to the delegate only. Phase 3 on: the PAGE decides none of them — it ASKS (`Decide`), answers the reads the node waits
   on (§2 "THE PAGE READS FIRST"), stores what only a page can (none on 0.2.146: a node's new contracts reach the
   network — `upkeep::NEW_CONTRACTS_REACH_THE_NETWORK` — so it stores a large operation as a file itself), and SHOWS
   what the node said. A SPACE's TREE IS THE NODE's ALONE (G2c 3b, 12-01): the page keeps no tree of a space — no merge,
   check, reconcile, root, entry, binding, retirement, republish, generation held, bridge row, follow of its inputs or
   10-minute pass (members.js at e5c00fe; the build bans each, `tools/group-check.mjs` `SPACE_DECISIONS`, a mutant putting
   one back fails it — `tools/group-check.test.mjs`); `members.group(sp)` asks its node (`Decide` — on entering or
   making a space, before a write) and shows `Decided` (`placed`, `members`: the ids its tree places, `writing`). A SPACE
   MADE A MOMENT AGO is the OWNER's node's to give a tree: its key operations read WHOLE and empty, no epoch of it held
   (a space from before K8.6 holds its MLS epochs: not migrated) — before, the node said `not-migrated` and the page made
   the root. Each deleted page path has an offline test that the node ALONE reaches its result and fails with that twin
   switched off (`follow_tests::g2c3b_*`, the phase-2 tests); the simulation's page stub of this build decides nothing
   (I-e: the network unchanged by it), an OLD-BUILD tab (v465, still reconciling during the rollout) its own actor. A
   GENERATION THE NODE HOLDS IS TOLD TO THE PAGE's TABLES as the page's own hold was (`craftworks:keys`): a read finding
   no key for a space's epoch asks its node once per epoch and tells the tables when the identity then holds it, and
   every space the node decided on since the page last LOOKED (its own mark of the node's sequence — never the
   account's journal, which the account's OTHER devices write from their nodes' sequences) has its keys dropped and its
   tables told — live k87-rot on fz (2357, 2358): the node held the space's generation, the board read once before it
   was never read again — and a node answer naming a mark the page had not heard tells them too (k90-kick-closed on fx:
   C's page, loaded after the kick, read before its node's round held the new generation). A SPACE's FILES RE-KEY IS
   ITS NODE's ALONE (`rekey_round`; G2c 3b for the salt, 3e for the rest): a removal's new salt, every row due (the old
   salt's, one no longer read in public, one adopted from another space) and a row another node re-keyed taken — a page
   plans none of it, writes no salt and re-keys no row of a space, and `files` has no rotation (k90-kick-closed: with
   the tree the node's, C's page saw B out at once and wrote a salt 100 s before A's node wrote its own — two salts for
   one removal). ONE SALT PER REMOVAL, FROM THE MERGED GRAPH (`rekey::canonical`, owner 12-20 —
   before, one writer: the latest removal's remover's node or its taker-over by the evidence, `salt_takeover`,
   deleted): the salts are DEFINED by the merged key tree — `salt/0`, then for the k-th removal (BeeKEM's Removes in
   (depth, digest) order, a Remove of a member a concurrent kept one removed not counted: `Cgka::canonical_removals`)
   `next_salt(salt k-1, k-1, the secret of the generation holding removals 1..k)` (`Group::removal_chain`: the update
   whose ancestry holds them, the k-th's issuer's first, else the least by (depth, digest)). Whoever computes it writes
   the same rows, so EVERY node holding those generations writes them at once (the key tree clean first — the gate
   below); a node that salted from its local view (two removing one member, each its own key change first; nodes that
   read different removals first) writes the merged graph's over its own once it reads the merge, and a row keyed
   under a salt for the current number that lost is due again (`rekey::stale`). Never back: a table numbered past what
   this tree counts is a removal not merged here yet. The account's own files the same (`plan_own`, every device's
   node). Sim I-a's salts: none numbered past the removals anywhere, and at rest the salts AS THE READERS MERGE THEM
   are the merged tree's, numbered the removals' count — over `kick`, `kick-open`, `kick-two` (B and C put out, A's and
   D's nodes salting from different removal sets), `kick-remover-leaves`/`-back` (the remover away before its salt);
   controls `NoRotate` (no salt), `LocalSalt` (each node's local salt kept — the merged salt is not the tree's),
   `RemoverOnly` (the remover's turn — unsalted at rest): `one_salt_per_removal_with_two_nodes_pages_closed_and_open`,
   `two_nodes_removing_at_once_converge_on_one_salt_and_one_record`; the build bans `files.rotate(`, `file_rotation(`, a
   page's `plan.rotate`, `holdsKeys`/`enforce` and a page's departed write of a member put out (`FILES_DECISIONS`). Left on
   the page, no node twin yet (G2c Phase 4): this person's OWN files' re-key and the adoption of what they uploaded to a
   space they left (`file-keys`), a space's FIRST salt (its first upload, `files.salt`, made only from a table read
   whole), a device dropped from this account recorded departed (`moderation.retire`). A WRITE
   TO A SPACE THIS ACCOUNT WAS PUT OUT OF (its `group` REMOVED here) is refused at once, never waiting on a mark its node
   will not set (k88-join-kick on fy: B kicked waited 120 s on "unmandated"). A NODE's OWN KEY-OPERATIONS FEED READ NOT THERE
   below a step its identity signed is behind it (`Reading::own_steps` at seq 0 → `OwnSignedUnread`; k68-erase on fy: B's node
   entered a space into a feed it made, read it absent, and wrote its entry again 22 times, refused `WouldFork`). The
   ACCOUNT's TREE IS THE NODE's ALONE TOO (G2c 3d, 12-01): the page keeps no tree of the account — no merge, leaf,
   escrow, `m/` copy opened, key change, generation held, channel cleaned, seed opened or 10-minute job (members.js
   `accountTreeOf`/`account()` at 87c26f2; the build bans each, `tools/group-check.mjs` `NODE_DECISIONS`); `members.
   account()` asks its node (`Decide`) and shows `Decided` (`placed` — no device the list put out placed — `members`,
   `generations`); a key change of this device's own leaf is ASKED (`Decide { why: DECIDE_ROTATE }`) and made by the
   node from a settled picture. THE REMOVER's NODE TAKES THE REMOVED DEVICE OUT ON THE OLD CHANNEL: its rotation pending
   in the identity (`DataPending`) and named by the key log's head, it does not adopt (`account_round`), so the removal
   is made where the devices read it; the channel's MOVE to the new address is judged by the node
   (`Request::AccountChannelClean`, `account_round::clean_channel`: what the remover vouches for, each generation's
   escrow made again, the new seed sealed with THE GENERATION OF THE TREE ITS ROUND JUDGED ON THIS ROTATION's KEY-LOG
   HEAD to place exactly the devices list — `complete`: (head seq, generation); never a gate or a mark an earlier round
   left: live k87-rot on 4aabd8d, 12-01, the remover's node's last whole round had judged the head BEFORE the removal, its
   flag and mark stood, the seed was sealed with that generation, the removed fx's node opened it, kept the new data
   key and read the space as the account's new member — sim `device-out-seed`, I-m), the page doing the IO; a device that stays has its
   NODE adopt the new seed (the page asks and restarts once the identity holds it). THE NODE FLUSHES THE ACCOUNT's
   CHANNEL (its blocks put, the step naming the root at a later event ONCE EVERY BLOCK's PUT IS ANSWERED — one
   unanswered at a later wake-up sent again; sim device-joins seeds 291/398 at 1000 seeds: the step landed before its
   blocks, the node's own read found one NOT THERE and its round stopped for good): left to a page, its rows stopped at 32 pending. A PAGE
   NEVER SEALS IT OVER OR FLUSHES IT (`storage.js`: the channel excluded from `sealOld` and the quiet flush — live
   k95-long-tree on 70109b6, twice: fy's page found the tree fx's node had flushed under another key than its own
   writes' and built it again whole, seq 24 and its history step 25 signed by fy's identity, a second writer of the
   channel; fy's node's picture short of "seq 25 its identity signed" from then on). AN ACCOUNT TABLE READ SEALED WITH A
   GENERATION NOT HELD asks the account's NODE (`craftworks:key-missing`, `space: null` → `members` `Decide`) until its
   answer names it — again at each change of the account's channel, at most every 15 s, 20 asks — and then tells the
   account's tables (`craftworks:keys`): with no page tree nothing else tells them (live k95-long-tree on 17a0280: fy's
   node held fx's newest generation at 14:07:48, fy's `pins` stayed "no key here" past the probe's 4 minutes). MORE ROWS
   THAN ONE STEP HOLDS on a tail with none pending (operations its saved tree kept while a flush waited) are written
   `FLUSH_AT - 1` a step, the rest the next round's (sim device-joins seed 2: 37 waiting, "nothing to flush", for good).
   A REGISTRATION's CHANNEL is made by its node (a PUT of the tail, where no account generation is held: live k86-reg).
   THE PAGE THAT REGISTERED READS IT FROM ITS NODE's FIRST DECISION ON THE ACCOUNT (`craftworks:node-decided`,
   `storage`'s `channel`): until then known absent, never waited on. It had been filled only by the page's reads for its
   node, gone with ONE READ PATH: live k95-long-tree on c5842068, twice, that page saw no operation until it was loaded
   again, and words changed on it would have found no escrow to seal again.
   THE CHANNEL's FLUSH IS CARRIED BY THIS NODE's PAGES as every contract it makes (`write::carried`; the step that makes
   the channel too): none of its blocks was listed, and fx's own page, told of the new root, read them NOT THERE (live
   k95-long-tree 12-23, at the 12th key change). Gate `g2c3d_the_accounts_channel_flush_is_carried_by_its_page` (control
   `NO_WRITE_CARRY`). A FOLLOWED TABLE WHOSE TREE IS NOT ALL HERE YET IS ASKED AGAIN, its blocks afresh (`storage`
   `openAgain`: 2 s doubling to 30 s, 6 asks, then left to its next step): "not there" was kept 5 min (`blocks.js`) and
   nothing asked again, so the table stood still until the page was loaded anew (`tools/channel-node-only.test.mjs`).
   A REMOVAL reads the devices list FRESH before it credentials the devices that stay (`membership.remove`: live
   k87-three, a copy kept from before a device's credential dropped that staying device, which forgot everything — the
   page's tree used to refresh it by the way). A space's FILE SALT is made only from its table read whole (live
   k90-kick-closed: a newcomer reading the owner's feed sealed made a second salt, the node's new one merged under it).
   Live k87-three run5 (87c26f2): the account tree went 6 → 8 generations in a minute — both PAGES republished
   operations "no feed held" from their own saved trees beside their nodes, two heads. A SPACE's HISTORY IS THE NODE's
   ALONE (G2c 3c): below, (f). Measured why (10-27 → 11-28): every key fix
   of the month (16e4c01, 3a5501f, 05cfdaf, 2cfae1b, b13cd0e, 7146921, a484be4) was a page or a node deciding on a
   picture it had gathered and judged whole itself, the other deciding beside it on its own.
   MARKED ONLY FROM A WHOLE MERGE (nothing waiting) and a list read whole: a tree stopped short, or a list read short,
   leaves the mark as it is. ONE RULE MOVES IT (`Group::mark`, in the node's `decide` — G2c 3a: the page's gone): a clean tree's
   current generation WRITES it; only a tree that judges and finds the list puts out someone it reaches — a member it
   places, this device itself, or a generation one put out held (no current root: a removal before its key change,
   concurrent heads) — CLEARS it; a tree that does NOT PLACE THIS DEVICE while the list lists it (an empty or short read
   of the channel) judges nothing and LEAVES it (11-28, upgrade gate on v459: a fresh account's node round read its
   channel with no operation yet — its trace now names the channel, its seq and the round's age — built an empty tree
   and cleared the mark the page had set 7 s before; the page's own copy of the mark still named the generation, so
   its first space save found none and was refused "someone put out is still in its tree", nobody being out). The mark
   has ONE OWNER, the identity, and ONE SETTER, the node (G2c phase 3a): a page never computes or sends it — its write
   with no generation to write with asks `Decide { why: write }` and seals with what the identity then holds (its
   `sealNewest`, a request after the round the `Decide` ran); a space
   the node is NOT HANDED (its mandate does not name it — a space made a moment ago) is answered `unmandated`, and the
   page hands the mandate at once (`craftworks:mandate`). (G2c 3a's two rules for a PAGE's own tree — a write asking its
   node first after this page's key change, `identity.unasked`, and the identity CLEARING the mark when a page's hold
   was deeper — went with the page's last tree, G2c 3d: no page holds a generation, `EpochHold` refused; the last page
   hold, conversation.js `keepHistory`, cleared the node's mark for epochs the node held already — live k90-kick-closed
   run5, "mark cleared by a page's deeper generation 55634267".) And a
   SHORT space picture LETS GO its inputs the door holds from the page's word with no subscription
   (`door::let_go_page_copies`): the next round reads them from the page again — nothing else tells the door they
   changed (with a page open it reads nothing itself, and nothing notifies an unsubscribed copy). Live k88-join-kick,
   11-29: A's page wrote its kick into its acts and A's node decided "the list read SHORT" from the copy the page had said
   before, every round, for minutes, every write refused. SUCH A COPY IS CURRENT UNTIL WHAT CHANGES IT IS KNOWN (G2c 3b —
   no count, no clock; `door::issue`): THIS IDENTITY SIGNED A STEP OF IT for a page (`Request::Sign` notes its params —
   `identity::upkeep_take_page_signed`, the copy let go in the page's request, `door::page_signed`; the node's own write
   lets its copy go as it passes); (until G2c 3d: THE PAGE's TREE HELD A GENERATION THIS NODE DID NOT — `door::page_ahead`;
   no page holds one now); A ROUND FOUND IT BEHIND (a state this node read, or a step its identity signed); a short space
   picture of it; THE PAGE's OWN FOLLOW OF IT PUSHED A CHANGE (G2c 3a.3 — the copy is current only while the page follows
   it: `Decided.follow` names every copy the door holds so, identity.js `followForNode` follows each through the page's
   one door and SAYS IT AGAIN on each push, `door::page_changed` takes the word as a notification and the rounds that read
   it begin again; the node itself still reads nothing with a page open. Found by the simulation under the network's real
   model — notified only what a node SUBSCRIBED, every scenario since 3a.3: `a_node_with_no_wake_ups_decides_in_its_pages_requests`,
   A's copy of B's key operations never let go while the pages stayed open, two heads for good; control `NO_PAGE_FOLLOW`); or the page
   gone (subscribed at the next wake-up — only where a subscription can be taken, `door::subscribe_later`: past
   `SUBS_MAX` the copy is kept unfollowed and read when its round next asks, never re-read for nothing at the close —
   live k68-erase on bccc310, the close's 49 unfollowed reads spent the bucket and held the placing round; test
   `a_page_close_hand_over_does_not_hold_a_placing_rounds_reads`, control `HANDOVER_ANY`. The close's LOW word is that
   run's only: a read held for the budget is paced at the next wake-up by what it is worth — a decision input as a
   decision — live k68-erase on c265340, which kept it, held A's own inbox under the reserve four wake-ups with C's
   history ask in it; test `a_handed_over_decision_input_is_read_as_a_decision_after_its_first_run`. THE NODE's INBOX is
   never kept unfollowed: it takes a subscription above `SUBS_MAX`, within freenet's 256 (`door::inbox_slot`), and the
   wake-up asks it again while not followed — live k68-erase in the b429206 chain, fx at 240 subscriptions: the inbox
   among the close's "83 kept unfollowed", read from the page's last word, C's history asks opened 3 min late, after
   the probe's window; test `the_nodes_inbox_is_followed_whatever_the_subscriptions_held`, control `NO_INBOX_SLOT`.
   THE CLASS: a decision never reads a stale unfollowed copy — `door::held` answers a contract that can change only
   while followed, held from an open page's word, or got this wake-up or the one before (`FRESH`); otherwise none, and
   its reader asks it again (`door::held_copy`; `history_round::card_step` re-reads the account's card first). Freenet
   0.2.146 releases no subscription — a delegate's `UnsubscribeContractRequest` "is not implemented by this node yet
   (#5600)" and fails its run — so a delegate's 240 slots, once taken, stay taken for its build's life (fx after 8
   probes: 17 members, 15 spaces, 221 decision inputs + 19 low): past them, freshness is by reading, never by holding.
   Test `a_decision_never_reads_a_stale_unfollowed_copy_at_the_cap`, control `NO_FRESH_RULE`. A PAGE's CLOSE HANDS OVER
   ONLY THE SLOTS THERE ARE — each counted as it is planned (the inbox first, then decision inputs, then low ones); a kept
   copy is read again only when its round asks it. Measured (live k68-erase on
   the `spend-cap` build, 8 slots, 12-21): fx at 5, A's page closed — "83 subscribed now, 3 kept": 83 GETs for 3 slots,
   "46 not followed", reads held for the budget w45–w48 (43, 33, 27, 25) with the space round's key-log reads among
   them, C's history asks pending past the window. Test `a_page_close_hand_over_takes_only_the_slots_it_has`, control
   `HANDOVER_STATIC`. AND A RE-READ IS PACED LOW: a copy held unfollowed, read again,
   goes only above the reserve unless a placing round waits on it (`round_decides`) — the band down to the floor is the
   decisions' (live k68-erase r3, same build: the rounds' re-reads after the close, "5 + 1 + 3 + 2 + 4 not followed" at
   w19, took the reads' budget to the floor and the round placing C held its first reads w19–w22; test
   `at_the_cap_a_reread_never_takes_a_placing_rounds_band`, control `REREAD_DECISION`). AND A ROUND's ASK IS ANSWERED
   FROM A COPY GOT THIS WAKE-UP OR THE ONE BEFORE (`FRESH`, what `held` lets a decision read): a placing round's
   unfollowed inputs are read every other wake-up, not at every one — r3 again with the re-reads low: the round placing
   C re-read its 5–7 unfollowed inputs each wake-up (w20–w22, ~0.5 s of the reads' ~0.6 s a minute) and its first reads
   waited at the floor; test `at_the_cap_a_placing_rounds_inputs_are_not_read_again_each_wake_up` (12 inputs + 4 first
   reads: all current together at the first wake-up; control `REREAD_EACH_RUN`, never in 12 wake-ups)). Then it is read from the page again — and what the
   page signed or let go BEGINS THE ROUNDS THAT READ IT, as a notification of a change would (`node::page_asked`: sim
   own-long-run seed 885 at 1000 seeds — the page's last key change cleared the mark, its generation deeper, and with the
   page closed nothing began the account's round again: no mark at rest). And A PICTURE
   SHORT ONLY OF A STALE COPY IS SETTLED BY A READ, NOT A WAIT (`picture::reread`): the round reads exactly that contract
   again AT ONCE — in a page's `Decide` the door hands the read to the page and the request's answer names it, so the
   page reads it and the round decides in that same `Decide` sequence (the account's round asks its channel again in the
   round; a space's round runs again as it ends, `upkeep::again`) — once a `Decide` or a wake-up for a group: a read that
   comes back behind again (a step signed whose write has not landed) waits on what changes it, never chased read after
   read. Measured why (live k95-long-tree on 16c3391, v465, 11-29): before, such a copy was trusted for `SAID_FOR` (16)
   of the page's `Decide`s (a tuned number — trusted for ONE, every input was re-read at every one and with several
   writes asking at once a fresh space's picture stayed short, "their card not read", k87-three on 2299; never re-read
   unless short, the account's channel stayed at seq 11 below seq 16 its identity signed for five minutes, k85-two on
   2300); fx's page made 31 key changes of the account's tree, asking no `Decide` (its channel seq 7 → 77, each step
   signed by this identity), its node holding the channel at seq 7 from the page's word; the write after asked `Decide
   { why: write }` 30 times, every answer "its own feed read at seq 7, below seq 77 its identity signed" — the copy let
   go only once a round judged short, the round begun again only at the next wake-up, and the channel's flushed tree,
   read one block a `Decide`, ran past the 16 and the channel was let go again mid-read. Offline:
   `a_write_after_a_long_run_of_the_pages_own_steps_is_decided_in_its_ask` (fails on 16c3391; negative control: both
   rules off; each alone settles it); the simulation's `own-long-run` (the page's key changes and writes beside its node,
   I-i "no write refused while a read could settle its picture"; its control `NoReread` caught). The page's reads for the node never wait on
   themselves: a read is done once SAID, the reads named next go on their own (live k85-two on 2298: a node naming the
   same read again had each read await its own promise, and a fresh account's first write waited out WAIT.answer); a
   tree block a table of the page waits on too is matched by the `block` it names (the core answers it as that table's
   view — k87-three on 2301: never said, the node wanted a card's blocks 80 times). A MEMBER's CARD IS READ AS DEEP AS
   ITS TREE (G2c 3a.2, `table::Reading`): every level of blocks fetched, each named by the one above — a block fetched
   that does not take is a card that does not read, never asked again. Live k87-three on 81eec94: fy's own account card
   flushed at seq 25 into a tree past one level; fy's node fetched one level and read "its tree's blocks missing — still
   needs 1 block(s) after 1 fetched" 117 times, the new space's list SHORT every round, no generation marked, and the
   space's first writes waited past the probe's 120 s (`space.create` never returned: the probe's "NO SPACE" and the
   TypeError in `group()` are its missing id — no space was lost). Offline `k5_a_card_kept_in_a_deep_tree_is_read_whole`;
   sim `deep-card` (control `OneLevelCards`). An ACCOUNT round run with a page open
   is served UNFOLLOWED (`account_round::start`): the page read for it, nothing was subscribed — so the first wake-up
   with the page away begins it again, its reads subscribed (k87-three on 2301: recorded followed, never begun again, the
   removal's new key not adopted with fz's page closed; release106 passed the same probe on the same nodes). WHAT CAN
   CHANGE IS NEVER HELD AS CONTENT-ADDRESSED (G2c 3a.2, `door`): only a read its round DECLARES content-addressed
   (`door::content_addressed`: a tree block, a file piece) is held for good; every other contract can change — FOLLOWED
   once any ask subscribes it, and one read unsubscribed (a member not followed: "read, not followed", `door::can_change`
   from `reads::go`) is answered from its copy only while a page is open and nothing known changed it (the page's signed
   steps, its tree ahead, a short picture: each lets it go — never an answer not taken yet: let go there, it was
   answered NOT THERE and decided absent, sim `device-joins` seed 569 at 1000 seeds), READ AGAIN otherwise. Live k95-long-tree on 81eec94 (v465,
   11-29): fx's node read the account's key log and card at 16:48:26 for its member not followed yet (a fresh account
   before its mandate's first tick) and held both as content-addressed for good — every later `+sub` ask answered from
   that copy, never let go by the page's 30 key changes — so fy's device, credentialed at 16:48:49, never reached its
   check: the page's add of fy refused there, all 32 operations after it waiting, the merge never settled, no mark (the
   page's deeper generation cleared it at 16:48:53), every write refused after WAIT.answer (offline
   `a_device_credentialed_while_the_page_writes_reaches_the_node`, door `a_contract_first_read_unsubscribed_is_followed_once_asked_to_be`;
   sim `device-joins`, control `HeldForGood`). THE ACCOUNT's INPUTS ONLY GROW — the key log's events, the card's step,
   the devices list's credentials (the contract's merge is a UNION): one read below what this node already read is a
   STALE copy (`picture::account`, `StateBehind`), let go and read again with the channel, never judged by (sim
   `device-joins` seed 72 before it: a devices list answered from before B's credential, after one holding it, put B out
   — the node removed a current device). A write refused for no generation names the node's case —
   THIS round's: every account round that marks nothing records why, a whole picture whose merge waits too ("its tree's
   merge waits (N waiting: <what they wait on at the ROOT>)", `account_round::root_waits`), and a case recorded again
   becomes the LATEST (`identity::upkeep_decide` — before, a case already recorded was skipped wherever it stood: the
   k95 write's answers said "its own feed read at seq 30, below seq 31" for 2 min 47 s while its rounds read the channel
   whole at seq 85 and recorded nothing; step 31 had landed at 16:49:08) — or no answer in time. Deleted from the page (11-29): `members.generationToWrite`, `keepGenerations`'s
   `EpochWrite` and its `judged` copy, `readyToWrite`, `currentGeneration` (→ `writing`: the node's mark, its secret
   from the page's tree), storage's wait on the tree's queue and its readiness, the login's account readiness
   (`auth.unlock`), `identity.epochWrite` and the core's `frames_epoch_write`. AN EARLIER BUILD's PAGE (v463/v464)
   sends `EpochWrite` to ITS OWN build's identity (each build its own delegate — never this one): it marks there as it
   always did, writes on there, and its node's retired build decides nothing; this build's mark is its node's. The node's new SALT is sealed only once its tree was found clean at
   the generation written with, placing no account off the list now (`clean_at`) — the page's gate too. Left by design:
   a sealer acts on a kick once it has READ it — between the act reaching it and its reconcile, it seals as before.
   THE KEY STORE (`identity::KEYSTORE`, `beekem`: the saved trees, their leaf secrets) is keyed by the DATA seed — not a
   group's generation (a group's own state is saved there: waiting on it, a fresh registration's save waited on the
   generation the save was making — 10-28 review), and not the names seed (a removed device holds that for ever). A
   rotation moves its key: what was saved before reads no more, and the trees are merged afresh.
   (c) A TABLE SEALED BY A GROUP IS NEVER WRITTEN WITH ITS TABLE KEY (`data::Open::group_sealed`, page and node): that
   key — a space's from its id, the account's from the names seed — opens for anyone who names the space or ever held
   the account: it READS what came before any generation, nothing more. The NODE writes with the identity's mark too
   (`Reading::writing`), never the newest epoch it holds.
   (d) THE MLS BRIDGE (`m/`: a generation sealed with the account's last MLS epoch secret, for a device from before the
   tree) is written only while no device the account ever credentialed is out (`account::mls_bridge_open`, page and
   node): every device that was in the MLS group holds that secret, a removed one too — through `m/` it opened the
   generation after its removal, and the new data seed sealed with it (10-28 review). Closed, a device from before the
   tree enters it by itself.
   (e) THE BINDING TRAVELS WITH THE ADD (#68, 11-03): whose a member is (`Check::account_of`) and the leaf it
   published (`Check::leaf_of`) come from its CARD — which the member writes, and can rewrite without itself: a kicked
   member that did left a FRESH device's merge waiting on its history for ever (a saved tree and the node's learned
   members kept whose it was; a fresh one had nothing to judge it by). So whoever ADDS a member (a page's reconcile or
   add, a member entering by itself, the node's reconcile) writes beside the add, in its own key-operations feed, the
   member's card value as it read it: a row `b/<member hex>` (`rules::members::binding_key`) = `{ cred, leaf }` — the
   credential naming the DID and signed by its DATA key. Nobody but that feed's writer can erase it — so a binding only
   its own member wrote (a member that ENTERED BY ITSELF, the tree's founder among them: the root is its own add) is not
   enough: every MERGER (each member's page, the node) that places a member by an add it merged, and holds its card as
   read, writes the binding in ITS OWN feed when none is visible yet, or when that member entered by itself — once per
   merger and member, never again (`groups::bindings_owed`, page and node one rule; what it wrote is kept beside its
   state: `bd/<at>/<member>`, the node's `identity_keys/bound/`). A check takes it
   (`ListCheck::bind`, page and node one implementation) only for a member its cards do not name — a card read now
   wins — and only verified against the DID's KEY LOG (`account::beekem_bound`): signed by the data key its head names,
   the member is the account's; by a data key it named BEFORE, the member is one its account REPLACED (K8.7: superseded
   — still its history's author, taken out with no act, never in now); by a key the log never named, refused. The
   node keeps each account's data keys as it reads their key logs (grow-only, as the members a card named before), so
   checking a binding asks nothing new. Operations written before this carry none: they keep today's behaviour.
   (e2) A SHORT LIST STILL READS (12-25, live v472: a member's new device never opened a space someone was removed from,
   5 of 5 runs on private nodes). An act may be sealed with a generation MADE BY the very operation that names it: a
   member's `join`, in the sealed `acts` table, is written again with the keys of the change that placed them. A device
   that starts from the words holds none of them: the operation is refused for the act not held, the act stays unread
   for the generation not reached, and every later change waits on that one. So where the check did not take every
   operation, the node merges them in a tree of its own, thrown away after, with an act it does not HOLD taken as the
   operation says (`Group::readable`; an act it holds is judged as ever), and keeps the generations it reaches FOR
   READING ONLY (`keys_round::read_ahead`): one held already is not replaced, no mark, no tree kept, nothing decided on
   that read; the round runs again and the list, read by them, is judged WHOLE as before. Nobody reads more by it: each
   generation comes through the member's own leaf, so one taken out reaches nothing made after. It comes BEFORE the
   list is judged whole: an `acts` table sealed wholly with a later generation reads as EMPTY, a list "whole" with its
   owner alone, on which the new device made a key change of its own beside everyone's (simulation). AN ACCOUNT's OLDER
   DEVICE ANSWERS ITS NEW ONE's history ask too (`history_round::asked_here`: a node skips its own DEVICE's asks, not
   its account's — before, only another member's node could help). Test
   `sim_tests::a_members_new_device_opens_a_space_someone_was_removed_from`, probe k121-new-device.
   (f) A SPACE's HISTORY IS ITS NODE's (#68 live, 11-03; G2c 3c, 12-01: the page asks, re-asks, answers and keeps
   none — conversation.js's history-gap listener, `REASKS`, its `history-ask` answer judged by `r.members()` (the list as
   the page last replayed it, with NO whole test) and `keepHistory` (a page `EpochHold`, which cleared the node's mark —
   live k90-kick-closed run5) are deleted; each has a node twin with an offline test that fails with it off,
   `follow_tests::g2c3c_*`). A member whose tables are sealed with an epoch it was never given (`storage`: "no key for
   epoch e" — a newcomer placed after the generation that seals the acts, so its list reads SHORT and every add before it
   waits): the IDENTITY notes the key missing as it answers none (`TableKeyAt` → `identity::KEY_MISSING`), and the NODE
   ASKS the space's members for its history (`history_round::gaps`, at its wake-up and in the page's `Decide` — the page
   only asks its node, `craftworks:key-missing`) — once for each HIGHER bound (`below`: past the epoch missing, past every
   generation it holds; a later gap asks again, 11-03: asked once a page, a second gap was never asked and the newcomer
   was never placed), re-asked at `REASK_AT` of its wake-ups while unanswered; an ask whose owner's inbox key the node
   has not kept is made by the SPACE's ROUND with the keys its read learns (`gap_ask` — live k68-erase on 2373: a
   newcomer's short rounds kept none, its asks reached its own account alone). A MEMBER THAT ENTERS A SPACE's TREE BY
   ITSELF ASKS FOR THE HISTORY BELOW ITS ENTRY IN THAT SAME STEP (`decide::enter` → `history_round::ask`, bound past its
   entry generation), as an ADDED newcomer is handed it by its
   admitter in the admitting run (below) — never only once a read fails: what the members wrote before it entered is
   sealed with generations it never held, and nothing may read that table until long after (11-27, gate 3 on 3a5501f:
   A's reconcile found "no member on its card yet" for B, so did not add B, and sealed the DM's `up` row with an A-only
   generation; B entered by itself 9 s later and asked nothing; its first ask came from the read that FAILED 6 min
   later, after the upgrade, and the gate's read came before the answer). It is answered as any listed asker is: it is
   on the list before it can enter, so the node's wake-up that opens its ask answers it in that wake-up (`node::wakeup`:
   the inbox read before the history step), or — the node not having listed it yet — the round that lists it first
   (below). An ask is
   ANSWERED by one rule, page and node (`rules::history`: an ask is `{ kind: "history-ask", space, from, below }`; it is
   answered only when the asker is a member of the space's list now, with EVERY epoch secret held — past its bound too:
   a first gap names an early epoch and the tables are then sealed with a later one, and a member of the list now is
   owed every generation, as its placement would give it the newest (11-03, k68 live: a second ask was never answered)
   — once for each (space, asker, bound) — `history:<space>|<from>|<below>`), as `{ kind: "history", space, from, epochs, at }`
   sealed to the asker's inbox key (its card's `inbox`) in its inbox: the asker's NODE keeps it (`kept_history`, held —
   the mark untouched) whoever sent it. THE NODE ANSWERS (R7: it acts for its account with every page closed): it opens
   its account's inbox items with
   the identity's inbox keys (`identity::inbox_open`, the page's `InboxOpen` the same), keeps each ask pending, and the
   node answers it in ITS OWN STEP of every wake-up (`history_round::woke`) — never riding on the space's keys round
   (11-03, k68 e1: that round stalled on one device lookup and the newcomer's asks sat unanswered the whole run) —
   from what it KEEPS: the asker on the space's list as last read whole (`upkeep::roster_kept`), the epochs held, the
   asker's inbox key from its card (`keys_round::inbox_keys_kept`); the keys round's read widens both. AN ASK IS
   ANSWERED BY THE RUN THAT FIRST CAN: the wake-up's history step for an asker already on the kept list, and for an
   asker a round's read LISTS FIRST — the newcomer that round admits — THAT ROUND, in its own run (`upkeep::governance`
   → `history_round::listed`, answered in `keys_round::reconcile` → `history_round::entered`, under the same
   `ANSWERS_A_WAKEUP`; nothing written unless an asker entered); every other pending ask stays the step's, its one cap
   a wake-up (11-26). Before (11-27, k68-erase on fx, measured in all 5 failures of 10 runs on b13cd0e and its fix):
   C's asks pending at wake-up N, the round on its space gave way (writers bag or tails unanswered); at N+1 the history
   step ran FIRST, C not listed yet, then the round admitted C (`keys-reconciled: 1 added`, a key change); freenet then
   ran no wake-up of A's delegate to the probe's end ("Skipping a wake-up that could not start" once, ~1:45 after N+1 —
   the admitting round's run spent the duty budget), so C's answer, owed at N+2, came 3–5 min after its join (one dump:
   w26 01:05:20 → w27 01:10:52). Every PASS of the same 10: no skip, answered at N+2. The newcomer cannot read the act
   that admits it without its history — that act is written before its placement, sealed with a generation it never
   held — so the answer comes first, from the admitter, in the admitting run. A SELF-JOINER IS READ THE ROUND AFTER THE BAG
   FIRST NAMES IT (`upkeep::readers` ← `bag_named`: every account the bag names that the list as last read WHOLE does
   not hold — never judged against the round's own replay, short of every account it did not read: G2c 3c, live
   k90-kick-closed run5 on fz, B and C joined by a code 5 s apart, a round reading [A, B] named only C, the next [A, C]
   named only B, 89 rounds short in turn, A's tree placing A alone for minutes; `follow_tests::two_self_joiners_named_
   by_the_bag_are_read_in_one_round_and_both_added`, control `NAMED_BY_REPLAY`), so the round that first names it runs its space AGAIN as it ends
   (`upkeep::governance` → `next_space`, 11-26; marked for the next pass too, should it not end) — and reconciles
   nothing itself (its list short for the keys: "A REMOVAL IS ONE KEY CHANGE", 11-27): before, nothing ran
   it — its feeds were no input of a round that never read them, and its asks begin a round only the FIRST time (v460
   k68-erase on fx: C's first ask began a round whose readers predated C's join; it ended listing A alone, C's asks
   pending; fx then ran no wake-up for ≥2 min 18 s — from C's 3rd ask, read at w119, to the trace's end — and C gave up
   after 4 min. #2 on the fix's first half (a mark): ask read at w14 (≥106 s after it was made — w13 to w14 ≥106 s), the
   round gave way on the writers bag, ended at w15 naming C, the probe's 4 minutes out before w16. Why fx's wake-ups come
   ≥106 s apart is NOT measured: freenet logs a wake-up only when skipped). Not by the ASK naming its asker: reading an
   account only an inbox item names is a read nothing lists (the cost gate's "read only what is listed" refused it).
   Live (2115, fx/fy/fz): k68-erase 3/3 back to back, C placed 2:58, 2:57, 1:57 after its join; k95-long-tree 3/3. A BURST OF ASKS COSTS WHAT ARRIVED, NEVER A
   SKIPPED WAKE-UP (11-25, fx k68-erase, 5 of ~30 since 11-04: A's node read 9 asks arriving one by one — newcomer C's
   and a removed member's, each re-asked on the asker's backoff — then freenet skipped its next wake-ups, and C, asking
   5 times, waited past 4 min; what spent the budget on fx is not measured — the cost gate below measures what these
   asks charge; 11-26, v460, the same failure with NO wake-up skipped: A's inbox read lost to a door issue made twice,
   R7 "ONE ISSUE A CALL" — the skip was not shown to be the cause): (i) an inbox NOTIFICATION only keeps the door's copy (1 write) — the inbox is READ ONCE A WAKE-UP
   from that copy (`node::wakeup` → `inbox_read`), each item OPENED ONCE while the keys it opens with stand
   (`identity_history/seen2/`: their digests; before, every change read, traced and kept the inbox again and opened
   every item — ~5–7 writes a notification, items opened n²/2); (ii) ONE PENDING ASK AN ASKER A SPACE, its newest — a
   re-ask replaces the one it follows (before, a removed member's re-asks queued, one more pending each); its space's
   keys round begun only for a NEW asker the kept list or keys cannot answer (before, every ask began one); (iii) at
   most `ANSWERS_A_WAKEUP` (3) answers a wake-up (each a PUT through the door — its asker's inbox read and followed
   first, ~5 writes), the rest CARRIED pending, in order, to the next. Measured (cost gate, a node of 10 accounts, 6
   listed askers and one not, a burst then every asker asking again each minute; charged writes = distinct keys a run
   changes, as `flush` keeps them): BEFORE 5–7 a notification (274 for 51 asks), wake-ups 55 then 43 a minute, 1 326
   items opened for 51 asks (30 at once: the trace wrapped); AFTER 1 a notification, wake-ups 41 then 26 a minute — the
   same for a burst of 9 and of 30 — each item opened once, every listed asker answered by the 2nd wake-up, the
   unlisted one's ask pending once. A notification's one write (the door's copy) is the floor: 30 asks in one minute
   charge 30 + 41, past a minute's refill (~60 writes at 10 ms) — the 10 s burst absorbs it — while every minute after
   and the run on average stay under it. A stalled
   round names each lookup it waited on (whose, which step, which contract) — each asker ONCE, at its highest bound (two answers in one round carried one `at`, and the asker kept
   only one, 11-03), delivered as a PUT of the inbox bag's item (an UPDATE of an inbox this node never held was refused).
   A page and the node may both answer one ask: the asker keeps an epoch once. THE NODE KEEPS AN ANSWER TO ITS OWN
   ACCOUNT TOO (`history_round::kept_history`; 11-03, k68 live: the answer reached C's inbox, 856 B, and C's page never
   read it — a page reads its inbox from the copy it holds, and a copy the node fetched fresh is not pushed to it): each
   epoch of a space in its mandate not held yet is held, none held already replaced, once an answer
   (`history-kept:<space>|<from>|<at>`), said `history-received` — the page's `absorb` reads its keys again
   (`craftworks:keys`). AN ASK IS ANSWERED ONCE PER ASK (`history:<space>|<from>|<below>|<at>`): the asker ASKS
   AGAIN while it is not answered (R7, "an ask not answered is asked again"), each with a new `at`, and each re-ask is
   answered again by whoever holds the history, by a PUT into the asker's inbox (R7, "one write rule for an item into
   a bag"). Measured 11-03 (k68 x3, traced — each inbox item the node reads, opened or not and with
   which key; each answer's epochs and the key it is sealed to; each epoch kept): fx handed C every epoch C's tables
   lack (22519804 61522936 99585704 105099502), sealed to C's inbox key 64acb761 — `PUT 2de64592 ok` at 08:37:14; fz,
   which HOSTS C's inbox (made there 08:36:31), GOT it 46 s later at 853 B (C's own three asks, no answer) from its
   own copy, and no change of it came by 08:40:45: fx's accepted PUT was never forwarded to the host. 2 of 6 runs (v2,
   x3). The node logs of it: `tmp/upstream-2de64592.txt` (freenet's, not filed).
   AN ADD CARRIES THE LEAF ITS MEMBER PUBLISHED (10-28): an add names the added member's leaf key, and it is taken only
   if that is the leaf the member PUBLISHED (a space's: its card's, under the data key; the account's: its signed `d/`
   leaf) — unknown, it waits (`Check::leaf_of`, page and node). Before, an add carried any leaf: a listed member could
   plant a leaf it held in another's place and read on after its own removal.

6. **THROUGH THE LIFECYCLE**: `group` (HELD, BEHIND, OFF_BRANCH, NOT_HELD, STUCK; the `enter` step), `request` (the table
   in 3), the follower's `commit` step. No ask, no answer, no window, no timer.

**THE INVARIANTS — every rule derives from one; a change starts from a row, never from a symptom (owner 10-16:
"coordinated and synergized rules, not whack-a-mole"); a review checks the code against this table:**
| # | Always true | The one rule that keeps it (where) |
|---|---|---|
| I1 | Keys follow the list: an account holds an entry ⇔ it is listed | IN: the listed device enters itself (1); OUT: the follower's Remove (1); every commit checked (5) |
| I2 | A listed account without working keys gets them, needing nobody | its own external commit from the published info (1, 4) |
| I3 | Nobody unlisted gets keys | the check above MLS (5): an unlisted entry is skipped by every reader |
| I4 | Churn is bounded: a device enters only while it holds no usable state (never held, another branch, stuck) — entering gives it one, so it cannot repeat; BEHIND reads the logs; history gaps are asked of members, never re-entered | the `group` states (6) |
| I5 | Every node decides alike from shared data (the acts, the logs) | the replay (2), the lowest valid entry (5) |
| I6 | Nothing permanent from a short read | a removal only on a whole read of the list (`guards::whole`); an entry is the device's own, from its own read of its own listing |
| I7 | Actors at once agree (removals, re-keys) | no turns (10-30): what two do at once merges — concurrent key changes resolve in the tree, a re-key is the same pieces whoever makes it; its salts the merged graph's, the same bytes from every node (`rekey::canonical`, 12-20) |
| I8 | Requests never hang | the request lifecycle (3) |

**THE FLOWS (every one must hold before code):**
| # | Scenario | Flow |
|---|---|---|
| 1 | a new person joins by a code / the open door / a level | their own join act (proof) → the replay lists them → their device enters (external commit) |
| 2 | manual approval | request → let in (an act) → their device enters; or reject / cancel: ended |
| 3 | every other page closed | 1 and 2 need nobody else; a removal waits for any member (its node by turn) |
| 4 | a device that lost its keys / on another branch / stuck | it enters again by itself, its old entry out in the same commit |
| 5 | a member that missed commits | BEHIND → reads the logs |
| 6 | removed or banned | the act → off the list → a member's Remove; their own later external commit is skipped by every reader |
| 7 | a device dropped from an account | the account's list → out of the account's group |
| 8 | a PRO/VIP card falls below its level | off the list → Remove |
| 9 | Ivvor's space | the 7 written into the acts; each of their devices enters by itself on the new build's first load |
| 10 | an outsider posting commits | skipped by every reader (5) |

**Deleted** (each with its tests): the space-only join path and every ask/answer piece built 10-16 — "my key" and the
member bag, answers in the writers list, `guards::readd` / `post_key` / `once` / `fresh` / `answered`, the follower's
adds, `rules::admission`'s request decisions (the replay decides list entries), the per-kind admit paths in the page.
ENFORCED: `tools/group-check.mjs` — a second group implementation, an Add of another account's key, or a key request
anywhere fails the build.

**Order of work** (each: built, tested with a negative control, proven on fx traced, audited against the invariants):
- D1 the core (Rust): ONE `enter` (the account's words join and a space's listed entry), `entry_ok`, the ordered
  candidates of a position; tests with negative controls.
- D2 the page: the door, `info` in announcements, catch-up over both with `entry_ok`, enter on NOT_HELD / OFF_BRANCH /
  STUCK; the ask/answer layer deleted (page).
- D3 the node: its follower removes only, catches up by the same rule; its adds and answers deleted; group-check.
- D4 self-service list entries (code proof, open door, level) and the request lifecycle.
- D5 each kind's list on it (chats, audiences, circles, PRO/VIP).
- D6 release (a PIN once; old builds give back their background slot), then Ivvor's space — done when health shows all 7.

### Apps are installed, not built in

Today the 20 apps are one list written into the publisher (publish/src/main.rs:700), served as one site in one page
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
  MLS groups and their keys), and the reports desk. Everything else is an APP and runs framed:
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

### What is wrong today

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
