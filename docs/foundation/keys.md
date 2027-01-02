# Members and keys: the design

§3 of [FOUNDATION.md](../FOUNDATION.md), continued: one member list, and keys that follow it. It goes on in [keys-rules.md](keys-rules.md).

> Written when each group's keys were an MLS group. BeeKEM has replaced MLS since (K8,
> [members-and-keys-beekem.md](../proposals/members-and-keys-beekem.md)). The one member list, requests and the rules
> below stand; where the text says MLS group, external commit or epoch log, it is now the group's BeeKEM tree, in which
> any member's page or node places whoever the list names.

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
   tests). WHAT ONLY THE WORDS GIVE GOES WITH THE LOGIN ITSELF (12-29): the credential was made after the escrows were
   read, seconds later; a page closed before that left a device logged in and on no account for good, the words gone.
   Now it is made BEFORE the login is sent and kept by the identity (`DeviceCredKeep`, with the member's seed and the
   words' encryption seed) as the login is answered; the next page lists the device by it (`keys.listAgain`, only a
   credential naming the member held here). A device stuck so before then holds nothing to be listed by: the page SAYS
   it, and logging in with the words again mends it. (k161-cut-login.) A device REMOVED: the key log rotated with the words and the kept devices credentialed again (as before),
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
