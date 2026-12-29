# The node's rounds and work lists

§3 of [FOUNDATION.md](../FOUNDATION.md), continued: what the login program does with no page open, one table a round, and how nodes share that work.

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
