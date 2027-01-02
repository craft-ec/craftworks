# Rewards: paid demand

> NOT IN THE TREE since 12-28 (owner: "remove all proof of storage and token code from the release. we'll create separate
> token system later on"). The code it describes is in git, last at 03c8a850; kept here for the design.

Owner, 2026-10-07: CONTRIBUTION, not subscription — anyone gives any amount (a donation), whenever they like, and it
is shared among the people whose content they used and the people whose machines carry it, by what THEY used that
month. Nothing is paid out of thin air: every reward is someone's contribution. (First written 2026-10-06 as a
monthly subscription; the split, statements, ledger and payout are the same — only the amount is the giver's.)

**The token has 8 decimals (owner, 2026-10-07):** 0.00000001 is its smallest amount; every share is rounded to it.

**Split PER DAY (owner, 2026-10-07).** A contribution is spread evenly over a WEEK (7 days) or a MONTH (30
days, the default) — the giver's choice and each day's slice is split by what the giver used THAT day. Contributions that overlap add up on the
days they share (10 over a month and 7 over a week: 1.33 a day for the week, then 0.33). A day with no use sends
its slice to the network. Statements and the ledger are the sum of the days.

## 1. The rule

**A reward is a share of a real payment, never a share of a pool.** Each contributor's contribution is split by what
*that contributor* used. A contributor can only direct their own money, so paying yourself (watching your own videos,
fetching your own pieces) moves your money back to you and earns nothing. There is no "points" pool to inflate.

## 2. The split of one contributor's month

| Share | To | Measured by |
|---|---|---|
| Creators (default 60%) | the owners of the items this contributor read, watched or listened to | the contributor's own usage record (§3) |
| Carriers (default 30%) | the keepers who held and served what this contributor read (§4) — a file with no keeper (but the contributor): its share to its item's CREATOR (owner 2026-10-07) | keepers' claims now, proofs before pay |
| Network (default 10%) | upkeep of what nobody pays for yet: the free tier, the demo, shared infrastructure | — |

The percentages are part of the token contract's published rules (changed only through its own governance), the same
for everyone and not any party's choice.

**Example.** A pays $10. A watched 3 h of Ana's videos and 1 h of Ben's; those files were 9 GB and 3 GB of data for A;
three keepers proved equal shares of Ana's files. Creators' $6: Ana $4.50, Ben $1.50 (by time). Carriers' $3: Ana's
files $2.25, Ben's $0.75 (by data), Ana's split $0.75 to each of her three keepers (by pieces proved). Network $1.
Nothing goes to A's own account or nodes; a file A never touched earns nothing from A.

## 3. Creators: the contributor's own record

Each contributor's pages keep a **usage record** in the contributor's own table (`usage`, sealed like any table):
item → its TIME, per day, in ONE unit for every kind (owner, 2026-10-06): seconds — what played, for a video or
an audio; the time its page was in front of the person (shown, focused, with an input in the last 2 minutes), for
everything else (a note, a paste, a picture, a book). Also kept: opens, and the data its files brought. The
contributor's own pages sum it (every page writes its own rows, §3a) into weights and SPLIT THEIR OWN CONTRIBUTION by them (the split is user-centric: a contribution follows
only its payer's use, so nobody needs anyone else's record), signed by the contributor's account and published as a
**statement** — one per DAY (owner 2026-10-07: each contribution starts and ends on its own day, so the cutoff is the
day, never a month): RUNNING until its grace day is over (a day's use on another device may arrive after midnight:
12-25), then FINAL, never written again; a month or any span is just the sum of its days. **FINAL BY THE DATE, for everyone (owner 2026-10-08: "everyone must be able to finalize"):**
a day is final once it has been over for a GRACE day, whether or not its contributor ever comes back — their last row
for it stands as written (a page that closed used nothing after it), and a day their contribution covers with NO row
had no use, so its share went to the network (§2). Within the grace only the contributor's own page may finalize it,
from its whole record; after it, nobody writes it again. No usage record is made public for this: the card's
contributions and the rows already published are enough.

- Unfakeable by others: only the contributor's account signs its statement; nobody can add usage to someone else's.
- Self-dealing is zero-sum (§1). A creator buying contributions to watch their own work gets back less than they paid
  (the carriers' and network shares).
- Privacy: for now, PUBLIC (owner 2026-10-07: everything public, no central party) — a statement shows what its
  contributor used, as the time counts beside views do. The confidential version is §5's.

## 3a. How use is counted, and who may read it (reviewed 2026-12-25)

ONE COUNTED USE: a second of TIME on another person's item, on one UTC day, in the counting account's own record — what
played, for a video or an audio, else its page in front of an active person. Bytes per file are counted beside it, for
the keepers' share alone. Opens and views are never paid.

| Count | Where | Who reads it | May it pay |
|---|---|---|---|
| The record: `d:<day>:<item>#<page>`, `r:<day>:<file>#<page>` | the account's own sealed table `usage` | its account | yes, through its statement |
| The statement: a row a day | the account's public tail `statements` | anyone | yes: it splits its author's own money |
| Views and time, on a public item | the item's TALLY (its space's, for a space's item), by a mark that says nobody | anyone | never |
| Views and time, on an item only members read | the space's room, by name | its members | never |
| Votes, saves, shares, comments, on an item | each person's public profile, or the space's room, by name | anyone who reads the item | never |

- **Nothing lost:** each open page writes its own rows, each its whole running total, and readers add them up. Before,
  every page read one row, added to it and wrote it back. Measured on two private nodes (freenet 0.2.180): 40 s and 30 s
  counted on two devices at once kept 30; 25 s and 20 s in two tabs kept 20; a write refused once kept nothing. Now 70,
  45 and all of it (`tools/release-probes/k111-usage.mjs`, `tools/usage-count.test.mjs`).
- **A public total is its giver's own word.** Nothing bounded it: a made-up 10^12 s would have been added in as given. Now it is bounded by
  the time since the item was made (`signals`' `most`), which makes a false one smaller, not true.
- **THE TALLY (`core::tally`, `index.about`/`tallied`/`markOn`):** who used a public item is counted in the item's
  own list (an item of a public space: in the space's), one 44-byte entry a person: which item, the viewer's MARK, the
  day they first viewed it, and the time in seconds, from 5 on, rounded down (`core::tally::round`: to 5 s under a minute, 10 s
  under ten, then a minute; onlyabrak, 2027-01-02: a Short of under a minute was never counted. Before, a power of two of
  minutes in 39 bytes: both are read, and a page from before reads the minutes of a new one). The public count is for
  showing; what is ever paid by is the payer's own sealed record, kept in tenths of a second however short. A reader has the count from that one list, with no
  profile opened. It continues past a full bag (`bags.chained`), so it has no limit at 1,024: a feed reads its first 4
  bags (the views found there with a "+" when there are more), the item's page up to 64. Entries cannot be taken back, so
  another is added when the person stops and their time grew by a quarter, and while they go on only as it doubles past a
  minute; a public time can be a fifth behind. What a closed page did not say, their next one does (`usage` `caughtUp`).
  EVERY PUBLIC ITEM's LIST IS MADE WITH IT, empty, listed in Discover or not, and a public space's when it opens
  (`items.submit`, `roles`); what is from before is looked over by its author's page, a few at a time (`items.settleLists`).
  So whoever reads one asks for something that is there; for an item "only you" nothing is asked. Any login build can write it.
  Before, a pointer named each viewer and every reader opened every viewer's profile: with 1,024 made-up viewers a reader
  sent 1,090 messages, against 62 with one; with a tally of 1,101, 64 (`k112-tally`, two private nodes, freenet 0.2.180).
  Still so: comments and votes are found by opening the profiles pointed to, so made-up pointers still cost a reader.
- **NEVER WHO VIEWED (owner 2026-12-25: "can we keep out the who view because of privacy? using hash instead?"):** a
  hash of the account would hide nobody, since accounts are public and can all be hashed and compared. The mark is
  BLAKE3 of the item with a SECRET: the key of an account table (`viewer-marks`), which only the account's own devices
  can derive. So it is the same on all of a person's devices (one view), different on every item (two of a person's views
  cannot be matched), and compared with nothing public. No account, device, signature, hour or data in the entry; no row
  about a view, its time or data in anybody's public profile, and no pointer to one.
  - *What it costs:* anyone can write made-up entries, and a person can have any number of marks: a public count is a
    hint and no more. It never pays and never makes reputation.
  - *What still tells:* a node near the one that writes an entry can see where it came from, and an item with one known
    reader has one obvious viewer. The day and the coarse time are readable. A device taken out of an account still knows
    the secret, so whoever holds it can find that account's marks. Votes, saves, shares and comments are by name: a
    person's own act. In a space's members-only room, its members see each other's views.
  - *What is already out:* entries under a name from before 12-25 (the rows in profiles, the pointers in lists) stay
    counted, and cannot be taken out of the network by us.
- **LATER: THE REPUTATION VIEW SCORE (owner 2026-12-25: "perhaps the reputation system can be use to mitigate fake
  view inflation? it wont be absolute view count but a metric?"; "i'm thinking of 'reputation view score' instead of number of view from people with
  reputation"). Status: DESIGN, nothing built but its room in the entry**
  (`tally::MORE`: a proof after the entry; a reader that does not know it counts the entry as it stands).
  - *The proof:* each account publishes one more key, V = vG, `v` from the same secret as its mark. A reader takes the
    keys of the accounts whose reputation is past the gate in one reputation statement (the RING). A viewer adds the tag
    T = v·H(item) and a one-out-of-many proof that ONE key of that ring made it (Groth–Kohlweiss / Triptych; no trusted
    setup), over the entry's own bytes. The tag repeats for the same person and item (counted once), matches nothing on
    another item, and names nobody. Made and checked by pages: no login build change.
  - *What it costs,* from the scheme's size (32·(8 + 3·log2 n) bytes) and the curve arithmetic alone, timed in wasm on the
    Linux box, a phone taken as several times slower: ring of 128, 0.9 KB, about 30 ms to make; of 1,024, 1.2 KB, about
    0.3 s; of 8,192, 1.5 KB, about 6 s. Checking 1,000 proofs of one ring of 1,024 together: about 0.8 s, and 1.2 MB to
    fetch — so in a list of their own, read by an item's page, not by a feed.
  - *Whom it hides among:* the ring, no more. With ten accounts past the gate it says "one of these ten", for good. So
    none is made while the ring is under 128, and one proof an item for each person: proofs from several rings would
    narrow it down.
  - *Levels, 1, 2 or 4 points,* for reputation from the gate, twice it, four times it. In proportion, so splitting one
    account's reputation over several gains nothing; capped at 4, so a few high ones do not decide it. Each level is a
    ring of its own and exists only with 128 accounts in it; until then its accounts prove the level below. The proof
    says which level. The score is the plain SUM of the points.
  - *Why not exact weights, even hidden* (the owner asked): reputation is public, so an exact weight names its account. A
    sealed weight can be proven true (a commitment beside the tag, about the same size and time), but (1) somebody must
    open the total: only a committee could, and one that opens totals can open single views; (2) two totals a view apart
    are that view; (3) the total itself names people: 128 simulated accounts with weights to three decimals, the total
    alone fitted one set of viewers only, the true one, in 100% of cases at one view, 95% at two, 13% at three; with
    levels, 0%.
  - *Time does not count:* it is the viewer's own word. *Reputation changing later* changes nothing: whose view it was is
    not known, so it keeps the points it was made with.
  - *The rings:* one a month from an accepted reputation statement, kept for good (an old proof is checked against its
    own). An account's FIRST key stands: with a new one a month it could be counted again on the same item.
  - *One scheme for both:* a set of keys, a tag, a message — a payment split without its payer's name (TOKEN) can use it.
  - *What it is worth:* a fake costs a real person's vouch, not a new account. It does not stop people with reputation
    from agreeing to view, nor say that anybody watched.
  - *Shown:* the plain count stays ("1,204 views"); beside it "View score 86" once a level exists and the item has at
    least one such view. Before that nothing: never "0", which would call a new post unwatched. If ranking ever uses views
    (it does not now), it uses the score.
- **The STATEMENT names whom an account used, not what:** a contributor's row a day splits it over makers and carriers,
  under the contributor's name (§3). No item is in it. An account with no contribution publishes none. To hide whom, too,
  the contract would have to check a split it cannot read: not designed.

## 4. Carriers: keepers who prove they hold

Freenet does not tell a reader which node answered (a get may be answered by any node that cached it on the way), so
bandwidth cannot be paid per answer: **pay the holders, weighted by demand** (owner 2026-10-06). And Freenet does not
keep data forever — a node holds a bounded number of contracts and drops the least recently read first, so a file
nobody reads lately loses pieces across the network — so something must KEEP it.

**ONE FUNNEL (owner 2026-10-10: "it is just one single funnel. paid demand also flow through the same funnel"):** a node
KEEPS WHAT IT IS ASSIGNED — (1) its ARC: the pieces Freenet places near its ring position; (2) files BELOW THEIR TARGET
copies: assigned by a beacon rendezvous each node computes for itself (`BLAKE3(beacon ‖ node ‖ piece)` ranks, no
coordinator), until healthy again — within the storage limit its owner sets (0: it keeps nothing and only pays).
LISTINGS ARE UNSIGNED (anyone can list an address key nothing serves, at any size), so the limit is spent only on
what the keeper's OWN read FOUND (`standing::assign::fill`, `files::found`: every generation rebuildable at the listed
size): found files first, then unread ones, absent ones never (absent holds a day) — a fake costs one generation's
reads, never a found file's place; which keepers a file has (the rendezvous) is untouched. The
`keep` capability re-reads the assignment (READ ONLY — a keeper only keeps; healing is every reader's, during its read);
the node's STANDING RECORD proves it (one challenge queue); and every payout reads that one proof: $CRAFT ISSUANCE
(TOKEN §7d) for each proven epoch, by reputation share, and PAID DEMAND — a contributor's carrier share — to the nodes
proving pieces of the files that contributor used, **never to the contributor's own nodes** (§1). (Replaces "the users
are the keepers — keep what you used", 10-06: cold files had no keepers, and keeping was tied to viewing. What one views
is still cached by Freenet as ever; it is just not a category of its own.) A node that only hosts (views nothing) earns
for what it proves; an account that only pays keeps nothing. The money follows the PROOF, never the viewer.

- **The keeper's copy is the node's own, held by RE-READING it** (no second store, no node change, no renewal
  traffic). Measured 2026-10-07 on freenet 0.2.142, same set-up as below: the keeper got A and B once, then fetched 60
  others in batches of 10, re-reading A after each batch (answered locally in 2-9 ms); 94 evictions followed — A was
  never evicted after its first get, B (never re-read) was evicted 2 s after its get. Freenet evicts unsubscribed
  contracts least-recently-read first, so a piece re-read more recently than the node's churn stays; a re-read of a
  piece that WAS evicted is an ordinary get, which fetches it back. A SUBSCRIPTION also holds (below) but renews every
  piece over the network every 2 minutes (`SUBSCRIPTION_RENEWAL_INTERVAL`; Freenet's own #3763 "renewal storm") —
  ~330 messages/s for 10 GB of 256 KiB pieces — so keepers re-read instead.
- Earlier measurement, the contribution: Measured
  2026-10-06 on freenet 0.2.139, a gateway plus a keeper node with `--max-hosting-storage` 1 MiB and 64 KiB contracts:
  the keeper subscribed to A and only got B, then fetched 60 others; 84 evictions followed, B among them (got
  10:48:00, evicted 10:48:02), A not. With the gateway stopped, the keeper answered A from its own store in 0.3 ms;
  B did not answer in 30 s. Freenet orders eviction by subscriber count (`ring/hosting/cache.rs`): a subscribed
  contract goes last, and still goes as a last resort if the node stays over its limit with nothing else to drop —
  a keeper keeps its claim inside its node's storage limit. A copy stays as long as it is not evicted; while the
  keeper's page is open its contribution puts the copy last in line, and its proofs show it is still there.
- **Proof of holding — a continuous, deterministic random queue** (as ZephCraft's HealthScan: a small slice every
  cycle, never one big daily round; `craftec/docs/CRAFTOBJ_DESIGN.md` §HealthScan, rendezvous by
  `BLAKE3(node_id ‖ cid ‖ epoch)`). At a cadence still to be tuned (§6), the network's **beacon** (the beacon contract, TOKEN §5a) turns over —
  known to nobody beforehand —; each keeper's queue is its ASSIGNED pieces ranked by `BLAKE3(beacon ‖ node id ‖ piece)`, and it
  answers the head of that queue — a slice sized so the queue covers a set share of its claim over time (the share and pace to be tuned, §6) — with
  `hash(piece ‖ beacon ‖ node id)`, within that beacon's window. Deterministic: anyone recomputes which pieces were due
  and checks a sample against the public pieces. Random: nobody knows the next slice before its beacon. The node id
  makes every keeper's answer its own (none can copy another's); a slice not answered in its window earns nothing.
- **Why holding beats fetching on demand:** the challenge grows with the claim, so a keeper that deletes and re-fetches
  pieces only when challenged ends up re-fetching the whole file once per pass of its queue (at, say, 1% a day: every 100 days), forever — bandwidth costs more than
  disk, so receive-and-delete costs more than keeping. Bandwidth is the overhead of carrying, never the thing paid;
  honest keeping is the cheapest way to answer. (Stronger, if ever needed: a copy unique per keeper, slow to make.)
- **What it pays for is durability:** Freenet routes a get by ring position, not to keepers, so a keeper answers only
  the gets that pass through it. Carrier pay is pay for keeping copies alive, weighted by the demand on them.
- **Share:** a contributor's carrier share goes to the keepers of the files *that contributor* used, each in proportion
  to `pieces of those files it proved held × that contributor's data for those files` (the usage record's bytes, §3).
  A keeper of files nobody pays to use earns nothing; a keeper of a hit earns most.
- **Seen beside the usage:** next to an item's watch time, opens and data, the usage record shows **who hosts it**
  (the keepers proving its files) — the viewer sees where their carrier share goes, the owner sees who carries their
  work.
- **Everyone gets their turn:** on the global network every node eventually takes part in hosting (Freenet places data
  across the ring), so carrying pay spreads across participants over time rather than pooling at a few servers.
- **Its arc** (owner 10-09, TOKEN §7a): a node proves what FREENET PLACED on it — anything PUT,
  hosted near the node's ring location by the core's own placement — by the same queue, as part of its assignment, so
  data nobody read lately is still kept. The node never chooses what counts.
- Healing is every reader's (files heal on read: a missing fragment is made again by whoever reads it), paid or not; a keeper
  does not repair — it KEEPS, so that a reader finds enough to read and heal from.
- Exact per-answer bandwidth pay would need the node to name the peer that delivered each piece (a node change, and
  even then only the last hop): not planned.


## 4a. What is signed, what is provable

| Data | Signed by | Provable? | Used to pay |
|---|---|---|---|
| Usage record (time, data, opens) | the contributor's account (its own table) | its author is; its content is the contributor's claim | via the statement |
| Monthly statement (running, then final) | the contributor's account; PUBLIC now, encrypted to its recipients later (§5) | the same: a claim about their own money only | yes |
| Keeper proofs | the keeper's node | yes: anyone recomputes `hash(piece ‖ beacon ‖ node id)` from the public piece | yes |
| Node → account | the node, vouched for by the account's node list | yes | yes |
| Public tally (per-item totals) | anyone may add | no | never: display only |

A contributor's claims only steer their own contribution (§1): misreporting can move it, never mint it or take another's.

## 5. Paying and settling

- **No treasury, no central party (owner 2026-10-07).** Nothing settles but arithmetic anyone can redo:
  - **Contribution:** any amount, in the token, to a token contract, which itself records it (account → month,
    amount) — no one signs it.
  - **Split:** each contributor's own pages split that contributor's contribution (§2, §3) into signed, PUBLIC DAILY
    statements (their account's public tail `statements`, a row per day): running, then final by
    the date for everyone (§3). A contributor is listed in the bag `statements <month>` of every
    month a contribution spans WHEN IT IS MADE, and their card keeps every contribution not yet settled (running, or
    ended since the start of last month), so anyone settles their days with no page of theirs ever open again.
  - **Ledger:** anyone sums the statements (and the keepers' claims, later proofs) — the same result for everyone; a
    creator or keeper sees their PENDING earnings at any time from the running statements.
  - **Payout:** the token contract pays each contributor's contribution out as their final statement says, IN THE TOKEN — any
    amount, however small: no minimum, nothing carried over. It checks only that a statement's amounts add up to its
    contribution and none is negative (it cannot pay out more than came in).
- **Later, confidential (the real implementation):** the same flow with the amounts hidden. Each contributor encrypts
  each amount under its RECIPIENT's key with additively homomorphic encryption, plus a proof that the amounts add up
  to the contribution and are not negative (as confidential token transfers do); the token contract adds the ciphertexts per
  recipient and checks the proofs, and only the recipient decrypts its own total (its pending view). No key reads a
  statement and no one settles. What stays visible: that a contributor sent something to a recipient, unless entries
  are padded or mixed.
- **What contributing unlocks (owner, 2026-10-06): the private.** Public data is open on Freenet — any client, ours or a
  custom one, reads it free (its pieces are at public addresses, its key travels with the item), and the usage
  record runs only in our pages. So a contribution never gates the public: it unlocks **contributor-only items** (an
  item's key sealed to that month's contributors, as a space's keys are sealed to its members — a client without one gets
  ciphertext), and supports creators. **The public benefits along the way:** a contributor's contribution is split by
  everything they used, public items included, so public creators earn from contributors' viewing, public files are
  kept alive by keepers contributors pay, and the network share carries the free readers.
- **Free tier:** no contribution, no statement; usage is carried by the network share and by keepers' goodwill. A reader who
  bypasses our pages costs no one their pay (no contribution, nothing to split) — only unpaid load, as any free use.

## 5a. Levels, gated items, paying for one item (owner, 2026-10-07)

- **NOT OFFERED YET (owner, 2026-12-25): "pro and vip roles comes with paid which we don't have the method released yet.
  we should gate them together."** One switch, `LEVELS_OPEN` in `packages/kinds.js`, off until a contribution is a real
  payment: no composer offers PRO or VIP, no name shows a badge, the Wallet has no Contribute or Earnings, and a preview
  contribution is refused. What was already made for a level stays sealed to it, its members stay in.

- **Levels: FREE, PRO, VIP**, by what a person is giving NOW — the sum of their active contributions' daily shares
  (§ Split per day), as a month: PRO from 5 tokens a month, VIP from 20 (placeholders, one place to change). A level
  lasts while its contributions run (a week or a month each), and ends with them: nothing to renew or cancel. Public,
  computed from the contributions' record by anyone — no tier table, no admin (Handcraft's tiers live in a database and
  its pass "signature" anyone can recompute: not repeated here).
- **Contributions are PUBLIC and a level is a BADGE (owner, 2026-10-07):** each person's running contributions are on
  their public card (`directory`: only their account writes it, anyone reads it), so anyone computes their level; every
  name drawn shows it — ⭐ PRO, 💎 VIP. (Self-stated until the token: the token contract's record replaces the card's.)
- **LIVE, THE LEVELS ARE PAID (owner 10-10):** a contribution is a real token payment escrowed to the contribution program
  (TOKEN §7), the level computed from those payments (anyone verifies) — the self-stated card number goes. AT LAUNCH in
  WREN (everyone receives it from the daily allowance by reputation, so levels are reachable from day one; $CRAFT from
  issuance is locked as stake); LATER in $CRAFT, once spendable $CRAFT circulates — the switch at an announced epoch
  (TOKEN §7d, rule versions). PRICED BY A REFERENCE, never fixed by anyone (owner: "the rate also should be equiv to the
  swap rate. and eventually will settle to rate in USD"): the threshold carries over at the MARKET RATE between the
  tokens — the token's own pool's clearing price, TIME-WEIGHTED over many epochs (one trade cannot move a level); and
  when a token is worth pricing in money, thresholds are stated in USD (or another currency) and converted by a rate
  OBSERVED on the network — a pool against a USD-backed token where one exists, else a price the WITNESSES report (each
  committee member reports; the stake-weighted MEDIAN counts; a report far from it forfeits its fees — a price lot
  of 16 per epoch, on by itself from ≥ 48 live stakers, TOKEN §7d). A change of reference unit only at an announced
  epoch. THRESHOLDS ABOVE THE ALLOWANCE (owner 10-10): free WREN must not make everyone VIP — PRO at 2× and VIP at 5×
  the MEDIAN account's monthly allowance (relative: they follow the network's size); contributing allowance WREN is
  still real money reaching creators and keepers (the bootstrap subsidy), but a level means adding one's own.
- **An item's minimum level** (creator's choice: everyone, PRO, VIP): the item ENCRYPTED, its key sealed to the people at
  that level — never one server secret that decrypts everything (Handcraft's `CONTENT_ENCRYPTION_SECRET`).
- **Paying for one item:** in the token, to its creator; the buyer gets the item's key sealed to them.
- **Who hands over a key (owner, 2026-10-07): the existing groups and upkeep — no new mechanism.** Each creator's PRO
  and VIP are GROUPS (as circles: friends, followers), a gated item sealed to the group's key. Joining is the existing
  ASK → ADMIT flow, and admitting needs no page open (the identity delegate, woken every minute, admits askers); the
  group's rule is "members may invite", so ANY current member's node admits a person whose public card shows the level
  — the creator need never be online. A lapsed level: removed by any member (anyone verifies it from the card), the
  group moving to a new key. Honor system, accepted: a malicious member could admit a non-contributor, but honest
  members' nodes remove whoever's card does not show the level on their next tick.
- **Built (2026-10-07; the identity build changed for it once, owner's say):** the level rule is ONE function
  (`craftworks_gov::level_from`: the page through the core, the identity delegate directly). A creator's gated post is
  SEALED in their level group (`circles.level`: join policy `level:pro|vip`) with a public TEASER (`meta.gate`); a
  reader at the level who opens it asks in (bag `level <group>`); any member's page — or the creator's node with no
  page open (the delegate reads the asker's card) — lets them in (`admitted`, code `level`); a member whose card falls
  below is taken out by any member (`lapsed`: not a ban). Posts gated before this are still the page-only gate.

## 6. What is open, and the proposal for each

- *Central trust:* none (§5) — the token contract only checks arithmetic; statements are public now, encrypted to
  their recipients later.
- *Sybil contributors:* cannot mint money (every reward is a real contribution); they only cost the network share, which is
  bounded by the free tier's limits.
- *A creator who is also a keeper:* allowed; each share is earned separately and both are bounded by real contributions.
- *Paid pinning (cold files nobody watches):* the owner pays keepers directly to hold them, by the same proofs (§4).

- *Proof tuning (concept only — to discuss and detail):* the queue's shape is decided (continuous, deterministic,
  random per beacon, bound to the node id); its numbers are not. To settle: the beacon's source and cadence (minutes
  is likely too often); the share of a claim covered per day and so the length of a pass; the answer window; the cost
  to a keeper (reads, hashes, writes of answers to the network) and to checkers at network scale; who checks and how
  many samples; what a missed slice costs (that window's pay only, or the claim's month); behaviour for nodes that
  sleep (home machines: offline is not lost); and where answers are written (one contract per keeper, the bag, a
  log).

## 7. Build order

1. Usage record in the contributor's table (no money: shows "your month" to the user) — BUILT. Per-item TIME and DATA
   shown as public counts beside views (owner 2026-10-06: as a view count for now; a confidential roll-up replaces it).
2. Keep what you watched (re-read daily, read only, within a limit) — BUILT; TO CHANGE (10-10, one funnel): re-read the
   node's ASSIGNMENT (its arc + under-target files by rendezvous) instead of what was watched.
3. Keepers bag: claims of who keeps which file — BUILT (claims, unsigned, public). SUPERSEDED 10-10 by the one funnel
   (§4): what a node keeps is its ASSIGNMENT, proven by its standing record; the bag stays only as a display hint.
   TAKEN OUT of the page 2026-12-28 (storers are not paid, owner 2026-12-25): no claim is written and none is read
   ("kept by N people" named uploaders only, since viewers stopped claiming); the claims made before stay.
4. Public DAILY statements (today running, earlier days final), the ledger anyone sums and each one's pending view
   (Usage app: "Your earnings") — BUILT 2026-10-07, in shadow mode (computed, not paid) for a few months to calibrate
   the split; carriers' shares from CLAIMS; a day that does not add up is left out of every sum. No treasury (§5).
5. PROOFS, only before money moves (owner 2026-10-07: skip until rewards pay — a claim is enough to show who keeps
   what; a proof only stops paying a false one). Planned so they cost the network almost nothing: computed during the
   keeper's existing daily re-read (no extra gets), one small write per keeper per day (about 13 KB for 10 GB kept:
   ~1% of its pieces × 32 bytes), the beacon contract's height as the beacon (TOKEN §5a), checked for free
   by readers who fetch a challenged piece anyway and by a monthly sample at settlement. A receive-and-delete keeper
   pays by fetching ~1% of its claim every day; an honest one pays nothing on the network.
6. Payouts.
