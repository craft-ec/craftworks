# Login, first load, large writes, earlier builds

§3 of [FOUNDATION.md](../FOUNDATION.md), continued: what a page does as it opens, and what it asks of the login program.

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
after a sign-up. So `node.ask` sends **at most 13 large writes at once** (4 on each of up to three connections and one that shows whether the node has
that bound: answered before four older ones, it has none, and then 32 go over the one; 10 or 24 of them a file's pieces, so a save made
during an upload goes ahead), the rest in the page's own queue, whose wait counts against no deadline. Small writes are
never held. Gate `tools/node-large-writes.test.mjs`.

**A silent node further on** (12-29). A write is on one's own node in milliseconds; its answer comes from the end of a chain
of nodes. One silent there costs up to 15 s (freenet's question before the write) and then 60 s, and only then the node
answers "kept": 75.1 s and 74.2 s in both live nodes' logs, 73.0 s with one of four private nodes stopped. So every write
waits `WAIT.save` = **90 s**, longer than the node does (60 s before: a write that was kept read as failed). On 1.0.0 such a
write holds one of the 4 places meanwhile, and the lifecycle journal's own tree was 80 of 148 waits in a visit: it goes
**two at a time (8 on a node without that bound), behind every other write** (`node.ask` `last`).

**Gone on with before the answer** (12-29). A table's pieces, and a table's first write, not answered 8 s after they were
sent are looked for on one's own node, and gone on with once it holds them (`node.ask` `own`). That says nothing of other
nodes, and nor does freenet's own answer when it comes late ("kept" too when every node it tried was silent). So `sending`
counts what no other node has said it has within 25 s, says so in the header's list, asks before the page is closed, and
sends it again, four at a time, those not taken going to the back: after five such rounds in a row that nobody took anything
of, with pauses growing from 30 s, this page stops (one pause for all: with every neighbour silent it sent hundreds of pieces
five times each, k167). Then a round once after 2 min, 10 min, 1 h, 6 h, 1 day and 3
days from whichever page of the account is open (the table `unsent`, each round noted before it is sent). After the last it is
said that it is on one's own node alone, with "Try again". Not for files: what is
published for others waits for what `files.put` asks. Gates `tools/sending.test.mjs`, `tools/release-probes/k167-silent-node.mjs`.

**What waits behind an upload** (12-29). With one silent neighbour a large write can hold its place for a minute, and
freenet 1.0.0 runs four at a time. A photo's 26 pieces stood behind the page's own filing, 70 and more blocks of its
tables. So what nobody waits for goes last (`blocks.put` `last`, `bulk`): the journals, `uploads`, `unsent`, the copies of a
tree's earlier versions, a keep's puts, and a quiet flush, unless a save waits behind it: then it moves up (`hurry`). An upload on
such a node can still take minutes, since its own pieces wait for the silent neighbour. Measured by
`tools/release-probes/k169-upload-speed.mjs`.

### A table's waiting rows, full by bytes (12-25)

A table's writes wait in its tail and go into its tree at 32 rows (`data::FLUSH_AT`), or once it is quiet for one to two
minutes. The tail also holds at most 262,144 bytes. Rows with a small picture (a song's cover, a photo's preview) reach
that first: 40 photos picked at once stopped after 20, and every later save of that table was refused. A public table stayed
so on every page opened later, since its quiet flush waits for a write there. So a write the tail refuses as full
**flushes and is made again, once**; several rows over the limit on an empty tail go in halves. Nothing that waited is
dropped, and a table a page left full takes its next save. Gate `tools/storage-full.test.mjs`.

**The publisher** (`put_all`, publish/src/sending.rs) holds itself to 64, under the 68 the node takes. That was not enough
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
- **B15** a key asked for in vain is looked for in the earlier builds, at a PIN login (12-30: a login with the words left the
  keys with the entry before it, which an earlier build still knows). Only where one is missing (`gaps`), once for each new
  build and each key more missing (tried twice more when cut off): the newest eight, until three were asked to the end, a
  minute at most — a slow node takes that long to start one put away (10 s until 1-02) — and the dialog says so. The page
  forgets the PIN as it loads again, so it cannot wait for the spaces. That a key is missing is kept beside the lists as
  `missing:<did>` by the housekeeping: a login that finds it waits up to 15 s to read which, any other 1 s. The entry there is
  proven by the account's own secret, never by trying a PIN; its PIN there becomes the present one; the build is put away
  again (`auth.seekKeys`; closed half-way, B14 puts it away). **What it came to is a health record** of the page after the
  reload (`lifecycle.afterReload`): how many keys, found, cut off or not, what each build answered — no key, no id.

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
