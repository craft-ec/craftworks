# Members and keys: who receives, the invariants, the flows

§3 of [FOUNDATION.md](../FOUNDATION.md), continued: the second half of [keys.md](keys.md), from the middle of its rule 5 (every entry checked against the list).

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
