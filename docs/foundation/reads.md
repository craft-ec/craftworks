# The read machine

§2 of [FOUNDATION.md](../FOUNDATION.md): a contract is read once, then followed; what is not known yet is never taken for absent.

## 2. The read machine

A read is a process like any other: it is asked, it waits, it ends absent, present or unreadable, and an unreadable read
starts again when its keys arrive. `ReadState` below is that machine's state, and R1–R5 are its guards. It comes first
among the machines because every other machine's guards ask it ("only when the channel is `absent`").

### What was wrong (October 2026)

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
    wake-ups (the page: 8 minutes, then twice that, one ask each, to 2 h) — and when that runs out the rounds that read X judge again (`versioned::woke`): the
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
- **ASK ONLY FOR WHAT IS THERE (onlyabrak, 12-30: "asking for things that have been created only").** For every app: a read
  names something some record says was made. What may be made any time (a list's next version) is PUSHED to whoever follows
  it; it is looked for only against a lost push, rarely (`node.standing`: at once, then 30 s, 1, 2 … 30 min; soon after its
  writer is seen writing), when the node is idle. A "not there" is remembered, each longer than the last (`node.get`
  `forget`), across tables and rounds, until this page puts the piece. Nothing a person does waits for such a read. Live, one
  page in an hour: 2,988 reads answered "not there", 21 addresses about 100 times each. A page left open 12 minutes: 397
  before, 125 after; in its last six, 154 and 18.
  NOTHING BEGINS WITHOUT BEING SAID (onlyabrak, 1-02: "never query item that is not available on the network because freenet
  cannot differentiate data that is available or data that is not"). Three ways, in this order: (1) MADE with what it belongs
  to (a new account's inbox and list of vouches, `index.makeAccount`; a space's writers and work lists, `index.makeSpace`);
  (2) SAID by its parent (a card's `vouchable`, a space's open writers list for public tables, its join policy for requests, a
  River room's `links`); (3) a list that begins with its first entry (a month's, names, reports) is named in LISTS BEGUN
  (`bags.begun`/`mark`/`settle`; `index.begins`, `watch(…, { list: true })`): one list read first, and only what it names asked
  for. No empty list is made for it. Unnamed: a month after `MARKED` is not there; an older one is asked for as before, and
  what came of it said for everyone (three who did not find it: not asked for again). That list unanswered: all asked for as
  before. `MARKED` is the last month in which pages that name nothing were live: raise it if the release is later. Checked by
  `k201-only-what-exists`, over every app: 536 asked for 356 things nobody had made, 492 times (250 months' lists).
  A table whose KEY is asked for in vain is none of this page's work until the key comes (`lockedNow`): its pieces can't be named,
  so `keep` passes it over and says so once. (1-02, live: it threw, every minute, and no other table was copied meanwhile.)
- **R6 — Read once, then followed (owner 10-15: "we should not be making unnecessary calls … not using the same data
  already available").** Every contract that can change (a tail, a bag, a key log, a register) is read through ONE door,
  `node.contract(id)`, which keeps its read state per contract: `UNKNOWN → ASKED → HELD`, `ABSENT`, `STALE`. The first
  read SUBSCRIBES; a push keeps the core's copy current (`HeadChanged` stores the state for every contract, not only
  tails) and fires `node.onContract(id)`. A read of a `HELD` contract answers from that copy — no GET, whatever the
  caller calls it (`fresh`, `strict`, a re-read on an event). `ABSENT` — and a read the node left UNANSWERED (12-05, G2c 3c/3d.5:
  `UNKNOWN`, never "not there") — is asked again only by the door (not there: 5 s, each
  three times the last, to 15 min; no answer: 5 s doubling to 5 min) while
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
  opened from outside and then by a member is followed from the member's open on. So is one whose rules refused
  someone outside, a page or a Join (`roles`: `openLater`, `followed`): its public acts and the bag that names their
  writers were read once, perhaps while the space was still being opened to all. A new connection starts a new
  budget, what was followed followed again first.

Callers: `const st = await t.decided(); if (st.s === "absent") create…; else if (st.s !== "present") wait`.
`ordering.tail.from()` returns `undefined` on unknown; `commitFrom` passes it through.
