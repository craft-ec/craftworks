# Craftworks architecture

Settled with the owner, 2026-09-28. This is the shape everything is built to; code that does not match it is a bug.
Where the code is today and what is next: [Implementation plan](#implementation-plan) (and `.claude/feature-progress.md`).
Every process's lifecycle (page, session, keys, spaces, apps, reads, saves, deletes, jobs) and every failure's handling: [FOUNDATION.md](FOUNDATION.md).

## 1. The one division: capabilities and apps

Every package is exactly one of two kinds.

- **A capability** has no UI. It defines a **shape** (what a kind of thing is) or a **rule** (what may be done to things),
  once, for every object it applies to. Capabilities never know which app uses them.
- **An app, page or component** is UI only. It composes capabilities and owns no data model of its own. An app is a
  LENS over the one global data set: two apps over the same data are two views, never two copies (Board and Blog are
  the same posts, as a feed and as articles; Chat and Board on one space share its members, roles and bans). A new app
  adds a view, never a store or a mechanism.

**The desktop (owner 2026-10-12; replaces the rail of 09-29).** Craftworks is an operating system's shell and every
app is installed in it (FOUNDATION.md §3, "Apps are installed"): you open an app, as on iOS, iPadOS or macOS. There is
no space dropdown and no app dropdown.

- **Home screen**: widgets, what is going on in the apps, and any app put beside them (owner 12-28: "make home as widget
  instead of repeated the same app browser"); a dock; notifications (`activity`), and a status bar (account, node).
  Opening an app fills the screen; Home is always one step away. `home-widgets` says what each widget reads and shows,
  `home-board` where each thing lies and how large: an ordered list on a grid of 12, 8 or 4 columns, kept for the account
  (`edge.prefs`: `home`, and `home-phone`, the same things in a phone's own order and sizes).
- **App browser** (`app-browser`, opened by the dock): the whole page, every app installed and, in a second tab, every widget. An app or a widget
  picked up in it shows Home and the dock: dropped on the dock an app is pinned, dropped on Home either is placed. Each
  has a button for it too. The apps open are in the dock only.
- **App Store** (an app): the catalog of apps, ours and anyone's; install, uninstall, update; each app's `uses` shown
  before it is installed.
- **Spaces** (an app): make, join and find spaces; a space's members, roles, invites and bans; and the space's
  **enabled capabilities** — the one list its owner maintains: the domains that live in it (`roles`' `DOMAINS`: text,
  video, audio, image, book, caption, note, file, chat, form, wiki, vote) and the features on them (comments,
  reactions, mail, contact), each with its read/write policy. Its BASE is always on and never turned off (owner
  2026-10-13): contact (its members — there from the first one), chat and mail (the basic ways to reach it; Form's
  answers go by mail). Enabling and disabling are the space's acts (`enable`, `disable`,
  replacing `app`), so roles decide who may. A SHARED space is made and joined by invite: one governance log every app
  on it reads. The PERSONAL space is the person, not an entry here.
- **Settings** (an app): the system's — account, devices, each app's permissions, node, appearance.
- **Apps respect the space's selection and compose from it.** An app's manifest names the capabilities it needs and
  those it can use. It shows a space when the space enables what it needs, and draws only what is enabled (no comment
  box where comments are off). No app is ever added to a space: an app installed later, ours or anyone's, works on
  every space that enables what it needs, and a capability disabled disappears from every app at once.
- **Spaces inside an app are the app's.** There is no switcher of spaces: each app shows them in its own terms and
  layout (owner 2026-10-13) — Chat a RAIL of spaces (Discord's), Board and Blog a subtle "in: …" GROUP line (Reddit's),
  Contact every space's people in one list. A space's Home is the Spaces app's page for it (capabilities and their
  rules, people, settings), never a way into its apps. SETS are BUNDLES: an item of its own (kind `bundle`, its own
  capability) naming members of ANY kind in order — an album, a course, a collection; not tags — kept per group by the
  Bundle app and added to from any item's page. A PLAYLIST is a bundle made to be played (`meta.playlist`, 12-25), not a
  second kind of set: songs, podcasts and videos together, listed in Audio and Video too; `bundle-view` is how any
  bundle looks and plays, on its one page (`item-page`). One list of where an app can be (`places`) feeds
  them all; the loader draws none. A SHARED view never crosses spaces; the PERSONAL view may gather across every space
  the person is in (Board's Feed, unread across spaces). Messages is personal only: conversations between equals — who
  needs governance makes a space.
- **An app defines its own settings and its space configuration**: a settings schema in its manifest, its settings
  inside the app. A space's values are the space's `config` acts, so roles decide who may change them; `app-settings`
  is the one renderer of those schemas, not a page holding every app's fields.

**An app's three views.** An app declares (in its manifest) up to three views, each optional — PERSONAL (the account's
space), SHARED (a given shared space) and PUBLIC (HOME, at `#/discover/…`: the ownerless public network). Capabilities never know the
view: they take a SCOPE (the account, a shared space, or the public index — bags that public spaces and posts list
themselves in), so one lens points at three scopes and no view gets a store of its own. Discover has no owner and no log:
what shows there is filtered by the reader's own blocks and the signed moderation lists they follow.

**Your own items, one private list** (12-25, `packages/yours.js`): an app's page of one's own things (`items.feed`
`{ yours: true }`, a library) is drawn at once from the account table `yours`, sealed and the same on every device,
instead of after every space the person is in has been opened. It is an INDEX, never a store: items stay where they are.
Making, editing, moving or removing one updates it; the places themselves are still read behind it, once a page, and
their answer replaces the list's and corrects it. An item is dropped only when it was REMOVED: its place
holds the person's own deletion of it (`content`'s `removedBy`), it moved, or they left the space. One not found, or a place
that does not answer, drops nothing: nodes can lose an item, and the list is then the one record left of it. While a place has not answered, what
the list has there stays shown. A kind is answered from the list only from the time its `~<kind>` mark says it is
whole; an item over 8 KB is listed cut (no cover, then a short text), and is not edited from there. What OTHERS wrote in one's spaces has no such
list: a page cannot see it while closed. Checks: `tools/yours-list.test.mjs`, `k109-yours`, `k115-lost-items`.

**The feed last shown** (12-25, `yours.home`, account table `home`): Audio's and Video's Home (`items.feed` `{ open: true }`)
hold everything one may open, so every space is read before they are whole: with 20 spaces and 310 ms an answer, 16.7 s
before anything showed. Its newest 40 items are kept as they were last read, others' too, private to the account: shown at
once (6.7 s there: the account's own tables are read first), still arriving, then corrected as each place answers. An entry
leaves by the same rule as above, or hidden by a moderator there; never because it was not found. Check: `k116-home-list`.

**A few from each place** (12-25, `items.front`): Audio's and Video's Home is not one list of the newest, which one busy
space filled by itself. Each place is a part of its own (yours, each space you are in, the people and spaces you follow, those the
public lists name lately), and only its newest 12 at most are read, ten places at a time. `media-browse` makes the rows
of them: one that mixes them, a place giving one in turn (`media-catalog`'s `spread`); a row for a space with enough for one; whom you
follow. Popular, a few names of each catalog and a genre's own list are read as their row comes near. What it was made of
is kept in the account table `front` (`yours.front`) and shown first on the next page. "Everything" is still the one feed by
time. Check: `k117-many-places`.

**A feed is read by NUMBER** (12-25, `items.feed` `{ count }`; the feed bar asks 20 at a time, more as the end is scrolled
to): New is the newest so many whenever they were made, never a span of days. Each place says down to what time it holds
every item; only the one that holds least far is read further (a space's next page, the public lists' month before), until
that many are known to be the newest — then only what holds them is opened, their comments and votes read. While a place
has not answered yet, nothing older is read in its stead. An item that arrives late goes where its time puts it; one removed
leaves its place to the next. Hot, Best, Rising, Top and Popular need every item of their period to rank it: they keep the
period and show 20 of it at a time. Pages that sort a whole library (albums, artists) read it all. Check: `k113-by-number`.

**What shows first waits for nothing it does not show** (12-25): a person's posts are drawn from the newest page of their
profile (`items.profilePosts` `soon`; `content.in` pages a public tail as it does a space's), said as still arriving; the
rest of the profile, whom one follows and who answered are read behind it, once, and then the feed is given whole, with
its counts. A ranked feed waits for them. Whatever looks something up in a profile, or changes it, asks for it read whole
(`profileRoom`). What a feed needs is asked for together, by the page's address, while the app is still being drawn (whom
one hides, one's own list, Home's list of this month): the feed joins those reads. A table's keys are asked for beside the
reads that say who writes it, and stay held when the account's node looked and changed nothing. Checks: `k113-by-number`,
`tools/identity-held.test.mjs`.

**A page's first seconds are round trips, not work** (12-30, 238 ms an answer: 14 questions one after another, 5 s before a
page's own tables were open). So the loader opens the connection to the node while the code still comes, and `node` takes
it (`ctx.earlySocket`; a loader from before has none, and `node` opens its own); whether the node has the login build and
who is logged in are one question; a table is asked for WITH its keys (`storage-tail.js`: its address is known, the read
joins the ask); one's private posts are asked for beside the public ones. What a table needs next never waits behind the
many blocks of another: the places for gets go round (`node.js` `places`). Checks: `tools/node-first-seconds.test.mjs`,
`tools/identity-held.test.mjs`.

**Behind the page, every space the person is in** (12-25): what is unread first (`activity.scan`), five spaces at once,
each five when the node is idle; one slow to answer holds the next five for WAIT.show at most. Then the page's rounds
(`upkeep`: each space's state here, its health, public copies), one space at a time. The newest key of every open table,
asked again when keys move, is asked three at a time (`storage.sealTables`): never all the identity's places. The page still
opens every space itself; only a list its node keeps would spare it that. Check: `k114-unread`.

A capability that applies to things applies to **every** kind of thing: moderation moderates a post, a comment, a vote or
a label alike; governance decides who controls one note or a whole company.

**Items: one structure, composed per app (owner 09-30).** A SPACE is the place (personal: your profile, public or
only you; shared: its room, public while it reads in public) — shown in each app's own words (Board: a community,
Videos: a channel). An ITEM stands on its own; its KIND says what it is (`kinds`, after handcraft's content
architecture: domain derived ← kind with its fields ← context = tags ← bundles later) — `post`, `video`, `movie` …
are SIBLINGS, never parent and child. ATTACHING kinds are about another item (`in`): a `subtitle` on a video, and
comments on anything. VOTES, public copies and the feed are the same for every kind (`items`). EDGES are a person's
links to things (follow a person — their personal space — or a shared space; pin = save; block). An APP is a lens on
a domain: Board shows posts, Videos the video kinds, Subtitles the subtitles.

## 2. Primitives (on the network, or on the node)

| Primitive | Is | Used for |
|---|---|---|
| **Block** | immutable, content-addressed | tree nodes, parity (erasure), attachments |
| **Tail** | one writer's signed sequence | a table's head and newest rows |
| **Log** | an ordered, self-certifying chain of signed events | an account's key log (the DID); an object's or space's log of acts |
| **Register** | one signed value | whoami (words → DID), site versions |
| **Set** | small owner-signed items | not used (the account's devices are in its devices list) |
| **Bag** | unordered pointers ranked by proof of work, no signer | every index: inbox, directory, comments; work lists (FOUNDATION §3 "Work lists") |
| **Site** | a web container of erasure-coded pieces | app delivery |
| **Delegate** | node-local secrets | identity; the keys of the account's groups |

## 3. Capabilities

The ones everything else rests on. The whole list of packages is `publish/src/packages.rs`, and of apps
`publish/src/apps.json`.

### Object shapes

| Capability | Shape |
|---|---|
| `content` | an authored item with its own identity: note, post, comment, message, document |
| `edge` | *me → object*, a small value: pin, label/tag, like, vote, follow, save, block, mute |
| `space` | an object with members: a chat, a group, a community, a company, **your account** |
| `index` | pointers to objects: inbox, directory, comments on a post |

### Over any object

| Capability | Rule |
|---|---|
| `governance` | who holds authority over an object; inherited from its container (realm → space → object), overridable per object |
| `roles` | named permission sets through which authority is held: built-in, or defined in one space (no ready-made sets to pick from: dropped by the owner, 2027-01-02) |
| `access` | who may read (holds the key) and write (a role that permits it); a site acts only with the person's grant |
| `membership` | who belongs: joining, leaving, inviting, removing. Your account's members are its devices (one list; each credential names its node key) |
| `administration` | an object's settings and policies |
| `moderation` | acts on objects (hide, remove, label) and on actors (mute, ban) |
| `ordering` | one agreed order of entries on an object: positions 0, 1, 2 …; one entry per position; a lost tie is told, re-reads, retries. A position is a snapshot number, a membership version. Several TYPES by who writes and how a tie is decided, composed per object: `tail` (one line, lowest entry wins a tie — built), `dag` (a space's members, each in their own feed, at once: each entry names the entries its writer had seen and is timed after them, so the time order is causal and a missing entry is known; nobody loses a tie — the space's acts; built), `witnessed` (k of a known witness set co-sign; later) |

### Underneath

| Capability | Owns |
|---|---|
| `node` | the connection to this machine's freenet node |
| `identity` | what an account IS: its DID and key log, which account words hold, changing the words; and the identity delegate on this node — members (node keys), PINs, sessions, signing, the kept secrets of each group's generations; and UPKEEP with no page open (node ≥ 0.2.139 wakes it every minute, with the person's Background grant): it admits askers into spaces by the MANDATE the page hands it (crate `delegate`, built as identity.wasm) |
| `auth` | sessions, PIN login, recovery words, changing words (no UI: the dialog is `login`) |
| `keys` | the account's devices (its devices list) and table keys per generation of the account's BeeKEM tree, handed to granted sites; escrow of each generation to the recovery words. No MLS code since K8.6 6c: an account's MLS-era history is read from what the identity kept (epoch secrets, the saved state's signer seed and credential) and the words' escrow chain. The identity delegate is the vault — it keeps the member seed and the epoch secrets, and derives table keys for granted sites |
| `storage` | tables: tail + tree, one sequence per writer merged by readers, sealed nodes, catalog, range and change-only reads |
| `blocks` | the one door for tree blocks: fetch raced against parity, rebuild, put |
| `keep` | lifecycle: re-publishing signed states, retention, flushing when quiet, health |
| `copies` | this person's OWN records held apart from the node's cache by a small delegate of its own (`copies/`; no key, no PIN, so no new login build): the account's catalog, key log, devices and inbox, its tables' heads, its bags, its tables' blocks — and what their other devices wrote into the same tables — never a file. LAST, giving way to all of that: a share of what OTHERS wrote in this person's spaces, as open on a page (at most 1,024 contracts; where not all fits, whole tables in an order of each device's own, so members hold different ones), let go when the space is left. Not by following: freenet follows 256 contracts for a delegate, ends none, and past that drops the quietest without a word. The lifecycle's journals (`moves-<day>`) are not copied: only today's and yesterday's are ever read, a lost one loses the record alone, and 50 of them filled the 4,096 places; what an earlier page copied of them is let go of in small steps (freenet stops the delegate after 5 s, and it begins anew). A head and its tree's blocks are one set: a head's copy never moves ahead of its blocks'. It looks at them every five minutes, page open or not, follows the first of them on the node, and PUTs from its copy what is found nowhere on two askings ten minutes apart (each device waits its own time more). The contract's merge decides: an older copy undoes nothing newer. PUT BACK BEFORE WRITING (`copies.back`, called by `storage`): a page that finds a table's head or its blocks gone has its copies handed to it, puts them itself (as a carried write is: freenet to 0.2.160 does not serve a page what a delegate put, #6409), blocks first, and reads again, so a write goes on top of it, never beside it; while that is undecided the write is refused, nothing written over. A write to an account's table also waits for its other devices' feeds to be read. FREENET TAKES 4 asks and 10 PUTs of a delegate's run and drops the rest with no word. At most 40 MB and 4,096 contracts; what is hardest to make again goes first |
| `mute` | how much this person wants to hear of a place — a space (its channels and board), one channel, a conversation: everything, mentions only, or nothing (no notification, nothing in the bell, no count). Theirs alone, on every device (`edge.prefs`, a row for each place); a channel without a choice of its own follows its space. Asked by `activity` before it counts or tells |
| `river` | the rooms of River (Freenet's own group chat) this person is in, kept with their account: each room's identity (River's "Export identity" text, as it came) a row of the account's sealed table `river`, the room followed and handed to `copies`. A room lives under the hash of River's room program, so each new version of it moves every room: River's signed pointer says which is current, the program is read from the network (from a room already there), taken only if its hash is the one signed, run in the page with no import but its input buffer, and makes the moved state itself — no release of ours, and never a room written by our older copy of River's code (it drops what it does not know). River's code is a wasm package of its own (`river/`, LGPL-3.0, its own workspace), loaded with the first room. A ROOM ANYONE CAN JOIN (River's `public_admission`; `river/src/open.rs`): joined by River's room link with a key made here and no invite. Until somebody accepts them, a person is a NEWCOMER (`guest`): in no list of members, their entry in the room signed by themselves with a proof of work (done in 12 ms slices in the page, kept in their row, done again when the room asks for another), and gone with their last message; the room keeps their newest two. Any member may accept one (from then on their row holds the member's identity), the owner or a deputy the owner named removes one, and the owner opens or closes the room. FINDING PUBLIC ROOMS (`find`, `#/chat/river/find`): River's own Discover list, kept and signed by Atlas (Freenet's directory): Atlas's signed pointer says which contract holds it now, every record is checked under Atlas's key by River's own reader (`river/src/atlas.rs`), and as in River only rooms Atlas marks as fit for everyone are shown. One is READ BEFORE IT IS JOINED (`peek`, `#/chat/river/see/<owner>`) with a key made for the look, in memory alone. An owner asks for their open room to be listed (`listed`); Atlas decides. JOINING by an invite: its key, which its sender has too, only lets in a new one, made here and kept first. WRITING: the message (a delta, signed in the page) is tried on this page's copy by the room's own program, sent only if it is in it and nobody's record lost anything, then read back; one at a time in each room. A PRIVATE ROOM is opened in the page with the keys this member holds (their invite's, and those the room holds for them); what is written goes under its newest key or is refused, never in the open. A member's record publishes the half of a key the owner seals the next room key to: put right by itself where it lacks it (`mend`), as is a name that waited for the newest key. DIRECT MESSAGES (`direct(owner, member)`, `#/chat/river/<room>/<member>`): sealed to the receiver, who alone can open one or take it out, so the words of those sent are kept in the account's table `river-sent`, saved before they go. RUN (`river/src/run.rs`): a room is made here (`create`: its key kept first, its first state passed through the room's program), its name and limits set, people invited (`invite`; `sendInvite`, in a direct message of another room) and removed by River's own rule of who may. A member's own record (`own`) carries their name there and their DEPUTIES (River's word: who may remove whom the one who named them may); the owner's, the reader's own and those of whoever stands above the reader in the line of invites are marked, listed after the owner. From a private room its owner removes somebody and makes its next key IN ONE DELTA; one removed by somebody else gets the next key at the owner's next look at the room, as do members the keys they lack (`mend`). `talk(owner)` gives a room to Chat's `room` as its `source`, the same list and composer without files, cards or a space's settings. A NAME LINKED (`link(owner, on)`, off until chosen): the person's public card names their River key (`directory.setRiver`) and that key signs their account; a pointer in the public bag `river:<owner>` says whose card to read, and each change adds one, so open pages read the card again. Readers show the Craftworks name only where both halves hold; nothing of it is in the room. Only a key made here or the owner's can be linked (an invite's own is its sender's too). `river-page` is Chat's page of them (`#/chat/river`) THE BELL reads the rooms as places like any conversation (`places`, `activity`): each room and each member's direct messages, their read marks in the room's own row; a mention and an answer to one's own message are among the mentions. What the browser tells of a room is kept in its row too (`notify`): all, mentions and answers (as it starts), or nothing (then not in the bell either). A NAME THAT READS AS THE OWNER's OR A DEPUTY's, on somebody else, has a warning beside it (`names.rs`, River's own comparison: letters of other alphabets, marks nobody sees; names nobody chose are nobody's). An invite is also a QR code of its bare code, as River's app draws it (`qr.rs`). |
| `message-search` | SEARCH inside Chat messages: every conversation, channel and River room `activity` watches, compared on the page. What is typed is never sent, put in an address or a record, or kept. Earlier messages are read a page at a time by `content`'s `back()` (always where least far was looked, so all is known from one day on), apart from what a room holds; it stops by itself at 50 found or 20 pages, and goes on when asked. Its UI: `chat-search` (`#/chat/search`, a button in each room's title bar, a group in the search at the top) |

## 4. Apps, pages, components (13)

| Kind | Items |
|---|---|
| App shell | `wrapper`, `loader`, `trace` |
| Components | `theme`, `header`, `footer`, `app-browser`, `login`, `pin-drag`, `label-menu` |
| Pages | `home`, `account`, `notes`, `chat` |

**`theme`** is the one place the look is decided: design tokens as CSS variables (colours, surfaces, lines, accent,
spacing, radius, type, shadows), light and dark (following the system), and base styles for text, buttons and inputs.
The app's manifest names its theme and the loader applies it before anything mounts. Every other component and page
uses the tokens, never its own colours or sizes — so a new look, or a second theme, is one package.

## 5. Decisions the shape rests on

- **Identity.** The DID is the id of the account's first key event (`did:craftec:<base58>`); keys rotate under it by a
  self-certifying key log (each event reveals the key the one before committed to). Recovery words can be changed; the
  DID and the data stay. People are shown as **handle + id**: handles are not unique.
- **Your account is a space** whose members are your nodes. Its log is the key log.
- **A DID is the member; a device is a way to sign in** (owner, 2026-09-28). Every other space knows PEOPLE: its group
  has one member per DID, whose keys are the ACCOUNT's — kept sealed in the account's storage, so any device logged in
  to the account uses them (as it uses the data key). Adding a device is logging in; removing one refreshes the
  account's member in each space (from a device that remains), so the removed one reads nothing newer. Two devices
  changing a space at once: both changes merge. WRITING stays per device (every writer
  its own feed): a DID's devices write their own feeds in a space on its behalf; the DID's card lists its devices'
  credentials (signed by an owner key of its key log), so readers gather every member's devices and attribute what
  they wrote to the DID. (Measured 2026-09-29: one DID-wide feed written by two devices lost writes both ways.)
- **Ordering.** Shared state changes by acts in an ordered log; an act counts only if its signer's role allowed it at
  that point. A space's ACTS are a DAG (`ordering`'s `dag`, owner 10-07): each names what its writer had seen and is
  timed past it, so a member whose clock is behind never has an act replayed before the grant it rested on, and a reader
  that lacks an act another names knows it; `gov` replays them, the same for everyone. The KEYS follow that list: each
  group has a BeeKEM tree (`groups`), whose operations every member writes in its own feed. Changes made at once merge,
  so there is no single line to lose a place in. Whoever the list names is placed in the tree, and whoever it no longer
  names is taken out, by any member's page or, with every page closed, by a member's node (FOUNDATION §3 "Members and
  keys"). Limits: a writer can still claim an early time or name nothing (honour, as before); a clock more than an hour
  ahead is not followed. Later, when needed: witnessed snapshots (a known witness set, quorums that intersect).
- **Roles are per space** (holding a role never crosses spaces); definitions are built-in or local.
- **Confidentiality.** Every private table is sealed, with a key derived from the group's current key and the table's
  name. The group is a space's members (one per DID), or your account's devices; its keys are a BeeKEM tree, and each
  change of them is a GENERATION. BeeKEM replaced MLS, which needs one agreed order of commits that no server here could
  give ([proposals/members-and-keys-beekem.md](proposals/members-and-keys-beekem.md)). Your account's generations are
  also escrowed to the recovery words, so the words alone recover history.
- **Newcomers read what came before them** (owner, 2027-01-02: "By design, newcomers can always read what was written
  before they join"). Whoever joins a space can read what its members could read before, for as long as the network has
  it: each generation carries the way back to the earlier ones. It is the same in every space, and there is no setting.
- **Sealing covers whole tree nodes**, so keys stay ordered inside sealed blocks (range reads work) and counts and shape
  are hidden. Each block (node, value, parity) is sealed whole and lives in a **Sealed** contract at a keyed hash of
  its id, so only the account can name it; the tree library is untouched (it works on the blocks in the clear). The
  tail's rows are sealed one by one; a flush opens them into the tree. Rows and blocks carry which key sealed them
  (a generation's, or an earlier MLS epoch's for what is from before), and are only ever sealed over to a newer key.
- **Federated data.** Nobody writes into another's store: a message, comment or reaction is content in the **author's**
  table plus a **pointer** in the target's index (sealed for private use). A group's data is one table per writer,
  merged by readers.
- **Writers: every writer its own feed** (Scuttlebutt's lesson). A writer — a node now, a member of a space later —
  writes only its own tails, one per table, under its own key; nobody writes another's. A reader merges the feeds of
  the writers that count.
- **Versions are causal** (Matrix's lesson). Every row carries its id (writer, the feed's sequence) and the id of the
  version it replaces, so readers order versions without a clock; a delete is a version too. Concurrent versions are
  settled the same way everywhere: the longer chain, then the higher id.
- **Membership is self-certifying and gossiped** (Nostr's lesson). A node's credential is signed by the account's owner
  key and checked against the key log; a removal is signed by the member that made it. Each node lists every node and
  removal it knows in its own feed; a reader starts from its own node and takes the union, so no single writer can hide
  a node or a removal. A removal first moves the removed node's winning rows into the remover's feed, then the
  removed node's feed stops counting. In a SPACE, a person who departs (removed, banned, or left) keeps what they
  wrote: before the commit that takes their nodes out, the member making it records where each of their feeds stands
  (the space's table `departed`: node → its feeds' last sequence), and every reader counts those feeds up to there —
  nothing after, since a departed node still holds older epochs' keys.
- **A person is shown as `handle#id`** everywhere (owner): the handle from their card and the start of their DID —
  handles are not unique, the id is. One definition (`directory.shown`); no page formats a person itself.
- **Indexes are one shape** with a visibility — public (directory, tag index, comments) or sealed (inbox) — as edges
  are (public tags, private labels).
- **The public catalogs** (`catalog`, by the schemas in `kinds`): each item type declares which of its fields are browsed
  by (artist, album, writer, genre, year …), and a public item is listed under each. One list per name, shared by every
  type that has the field (a book and its audiobook: one writer), never one per month and never one for two fields
  together: a page that wants both reads two lists and compares `ref`s. An entry is `{ ref, kind, at }` and nothing else,
  as anyone may add one and nobody can take one back; the item itself, opened, says whether it belongs. Addresses are
  `catalog/1/<catalog>/<key>`, the names of a catalog at `catalog/1/names/<catalog>`; a new format is a new number. A list
  goes on into further bags when one is full and is read from its end (`index` `bag.long`). A large one is in PARTS, which
  its own address lists before anything is put in them, so a page of any version finds every part: names by first letter,
  genre, category, year, platform, format and license by item type. Not catalogued: a photo's place (it would say who was
  where), an ISBN (one book), numbers within an album or show. Private, unlisted, PRO/VIP and members' items never are.
  How a name is written into its key (`norm`: letter case, accents' composition, quotes and dashes made one, other
  scripts' marks kept) is part of the ADDRESS, so a change to it needs a new number too.
- **Tags** (`tags`, over `items`, `kinds` and `catalog`): to a post, an article or a file what a genre is to a song. A tag is
  one word, its author's, on the item (`meta.tags`; `items.normalTags` says what one is, in any script), and every kind has
  the catalog `tag`, by the schema as any other: `catalog/1/tag/<key>`, in parts by item type. `norm` makes the key, so two
  tags that differ in an accent alone share a list, and each page shows its own. An adult item is on no tag's list, and
  what is private is on none. A list only claims: the item, opened, says its tags. The #words of a text become its tags
  when it is published. A list is filtered by a tag in its own address (`…/t/<tag>`, Board and Blog). A person's own tags,
  in their order, are one list of their account (`edge.prefs` "tags", 20 at most): first over Board's and Blog's front
  pages, each of the first four with a row, and read into Following, where a followed tag's public items stand beside
  those of who is followed. Tags in use are drawn from what a page has read, so they carry no count.
- **Content ratings** (`kinds.RATINGS`, `rating`; 12-31): what an item is said to hold, by its uploader. Mature (strong
  language, graphic violence, gambling, alcohol, drugs) is shown with an "18+" mark; Adult (explicit sexual acts, nudity,
  erotic media) is hidden from whoever has not chosen to see it. Kept as tags, first among the item's: `nsfw` for both and
  `nsfw-mature` beside it for Mature, so a page that knows only the first hides both. They are no words: on no list of tags,
  never offered or followed. One rule says what a person is shown (`items.rule`, from `edge.prefs` "nsfw" and "mature";
  one's own is always shown), and every feed, page, player, playlist and the bell ask it. A feed says how many it hid
  (`state.hidden`), and the list says so with a way to the setting. Hate and crimes are not a rating: they are reported.
- **Reports to the moderators** (`report-item`, `moderators`, `moderation-desk`, `moderation-page`; 01-02): a public item can
  be reported for hate, for harm or crimes, or for a wrong rating. A report alone hides nothing. A moderator's decision is a
  signed row in their own public table `decisions` (`post:<ref>`: hide, dismiss or open; why, their words, when), and the
  newest of a moderator stands. What is hidden so is in no list, and its link says it was removed; its uploader still sees
  it, reads why, and can ask for another look. Nothing is deleted. WHO MAY DECIDE is one rule in one place
  (`moderators.holders`): the first moderator, named by the build (`moderators-config.json`; `null`: none of this is
  offered), and those in that one's signed public table `moderators`. Whoever is taken off it: their standing decisions are
  taken over by the first one, in their name. A report is one item in a chained bag per month (`content reports <YYYY-MM>`),
  sealed to each moderator's inbox key and to its reporter; a moderator named later reads only what comes after. A
  person's own lists (`moderation`: hide, flag) are apart from this and unchanged.
- **Statistics** (`usage`, `item-stats`, `site-stats`, `statistics-page`, `bar-chart`; 2027-01-02). `usage.onPage` is an item
  page's one call, in every app and in an app's own frame: viewed, opened, its time. The seconds are kept exact in the person's
  own sealed table, and told without a name to the item's list (REWARDS §3a), which every public item has from the moment it is
  made. `item-stats` shows one item's numbers to everyone (its ⋯ menu, the count of views, an app's own tools, Studio).
  `site-stats` adds up everything public, for moderators alone and on their own page: it reads the public lists and each item's
  list, a few at a time beside the rest, daily for what is recent and weekly for what is not, and keeps what it read in the
  moderator's own sealed table. Nothing more is collected for it, and it never touches health reports or the support key.
- **Titles: several uploads of one film, book or comic** (`media-catalog` `titles`). The lists `film`, `work` and `comic`
  are by the title's name, so a title's page finds every upload of it. The key is the name without its edition or year
  ("Tide (Director's Cut)" → "tide": `nameOfTitle`), which is part of the ADDRESS as `norm` is. Nothing records which
  uploads belong together, and nobody owns a title: each page groups what it reads. Two are one where the name, a maker
  and a film's year (to within one) or a comic's issue agree; one that leaves something out keeps its own card and is
  offered as "Possibly the same". First plays, of those this person knows (theirs, followed, friends, their spaces), then
  of all: the film itself before another cut, the best picture the screen shows, the first made; never by views. One of
  another length than the rest is last. An album, a show or an audiobook is one uploader's whole, others' only for what
  it lacks.
- **Requests: what people look for** (`requests`, `request-page`). A request is an item (kind `request`, public, in its
  maker's profile) with what an upload of it would have (`meta.of`: the kind, and that kind's fields) and no file. Each
  person's is their own; "I want this too" makes one's own, withdrawing removes it, and nobody owns the request for a film.
  Those for the same thing (`media-catalog` `wants`: kind, name, part, and a maker and year that agree or are left out)
  are one line, ordered by how many accounts ask. One list for each kind, `catalog/1/wanted/<kind>`, whose entries also
  carry what they ask (`q`: `askOf`), so they are put in turn without opening anybody's; what is SHOWN is counted from the
  requests themselves, reckoned from sixteen of them where more ask. It counts accounts, which one person can have several
  of: a sign, never a vote. An upload that is what one of them asks is listed there too, by its uploader's own page, and
  the request then says it is here; who asked may say it is not that (`meta.not`, in their own request) and counts as still
  looking. The entry's format is permanent as the address is; the rule of what is the same thing is not.
- **Who keeps the catalogs.** A list is on the network only while some node holds it, and a node drops what it was not
  asked for once it holds too many. So once a day each owner's page reads the lists its own items belong in, writes what is
  missing again (the names and the parts too), and hands their ids to its node to keep (`identity.keepOnNode`), which
  reads them daily with no page open. It also lists public items of others found in no list, a few authors at a time.
- **Nothing is asked for that a record does not say exists.** A "not there" costs the network a whole search (a minute
  or more on a real network), so every read follows a record: a table's place in its writer's catalog (never made / at
  its blinded name), a space's writers in its sealed writers bag, a public space's act writers in its acts bag, a public
  item in Discover's bag of its domain and month (continued in further bags when it is full: `index` `discoverAddress`),
  an answer to one in that item's bag. Where no record says yet, the
  thing is asked ONCE, the node's answer waited for (`node`'s `WAIT.answer`), and the answer recorded — a bag the node
  answers is not there is made, empty, by that reader; silence is never recorded. A page never waits on what it can
  show without (`WAIT.show`): the rest is merged as it comes. One bag read (`index`), one table read (`storage`), one
  wait policy (`node`).
- **Durability.** Immutable blocks are erasure-coded (every node's children and the root's group of one) and read by a
  race against their group. Changing contracts (tails, logs) are kept by re-publishing their signed states.
- **Grants.** A site gets a table's key only with the person's grant (once per site, for all the kinds it uses); the
  home site needs none.

## 6. Files and media

**Bytes.** A file is cut into CHUNKS — 16 KiB to 256 KiB, the file's size ÷ 16 within those bounds, so every file
codes about 16 of them — each ENCRYPTED (XChaCha20-Poly1305, its nonce from the key and the chunk's place), then CODED:
RLNC (random linear network coding) over GF(2⁸), in GENERATIONS of 16 chunks. A generation's first 16 fragments are
its chunks as they are (systematic: a healthy file reads with no decoding, and ONE chunk reads alone — a seek fetches
just the chunk it needs); further fragments are random combinations, and any 16 independent ones rebuild it. Rateless:
more are minted whenever one is slow or refused. Each fragment carries its coefficients, so fragments a keeper mints
later, from the ciphertext it holds (no key), need no format change. Files up to 16,000 bytes are not coded at all: they
ride INLINE in the item (tables already keep values larger than that with parity; one row holds at most 64 KiB, words and seal included, so several count together: `attachments.rides`).

**Addresses and the index.** Every fragment lives in a `sealed` contract at an ADDRESS only the key gives (a keyed hash
of the key, the generation and the fragment's number): nobody without the key can name a file's pieces or count them.
The INDEX — codec, size, chunk size, and per generation the fragments stored and their hashes — is a TREE of sealed
pieces (a root listing index pieces), so a file has NO size limit; the upload streams six generations at a time (one waits on its slowest put), and the
index goes up LAST, listing exactly the fragments stored — a file is readable only once complete, and an upload
RESUMES (same key, same fragments, same addresses: only the missing are sent). The REFERENCE is `{ key, root hash,
size, name, type, preview }`: every index piece and fragment is checked against it the moment it arrives.

**Reading.** Raced both ways: a generation's fragments are asked at once and decoded on the first 16 valid,
innovative ones; uploads send all at once and replace a slow one by a new fragment. Downloads stream a generation at a
time (to disk for large files) and resume by generation.

**Deduplication.** The key is derived from the content: a PUBLIC file's from its content alone (the whole network
dedups it); any other file's from its content and its SPACE's dedup salt (a secret in the space's sealed table; the
account is the personal space) — members' uploads dedup, and nobody outside can test whether a file is in it.

**Text and media inline.** What a person writes at length (a post, a comment) is MARKDOWN (`markdown`, Grid's
renderer: the source escaped first, so the only markup is the rules'). A file is written where it shows —
`![name](file:KEY)`, KEY naming one of the ITEM's own files (its id; a small inline file: a hash of its bytes) — so a
file shows only to who reads the item. An image shows its preview, then loads once in view; a video or an audio shows a
COVER (its poster or album cover, ▶, its length) and loads only when played. Video and audio written inline go through
the media pipeline (`video-studio`: streamed, a cover, a video id), so their subtitles, lyrics and transcripts are found
by that id — ONE lookup (`caption-store.tracksFor(item, file)`) and ONE view (`media-view`: a cover until played, the player,
its tracks, "💬" to add or edit, an audio's lines in time) for a Videos or Audio item and for media inline in a post, so
the same video shows the same tracks wherever it shows. Videos and Audio have a public view (Discover), as Board. The editor (`md-editor`, Reddit's): RICH TEXT by default —
formatted as it reads, media shown as itself — with Markdown as the alternative (the choice kept); what is kept is always
Markdown. ONE way in, ＋ Insert (`insert-panel`): an upload, something written or saved, or a file from this device, each
DISPLAYED (`![name](file:KEY)`, `![title](item:REF)`) or ATTACHED as a card at the same place (`[name](file:KEY)`,
`[title](#/app/…/p/REF)`: `text-card` writes, reads and draws them), changed by pressing it; posts, comments and messages (Chat, Messages: compact,
Enter sends, "@" mentions) are written and edited in it.

**Uploading.** One form (`publisher`), in an app's frame or over an editor; the work is the page's (`publishing`), so it goes on
when the app is left, each file a task in the header's list (`tasks`). A book is opened in the app's frame and only stored by
the page. It is Studio's page for every kind (`#/studio/up/<type>`, owner 12-29); the apps' Upload buttons and their old
addresses open it.

**A draft: every upload not published yet.** From the moment a file is chosen its details are kept in the account's own table
`uploads` (`upload-drafts`: `d/<id>`, and `d/<id>/<part>/<n>` for a long text, a cover or captions, since a row holds 64 KiB),
so they are there on any device. A closed tab, a refresh or a crash stops the WORK, not the draft: Studio lists it with how
much is sent, and Continue asks for the same file (known by its size and the hash of its start, middle and end), for a browser
opens no file by itself once its page is gone. What is stored of a file is kept by `files` in the same table, `<key>/<n>` for
each 16 of its generations and by the piece, written every 2 seconds at most; only what is not there is sent. The rows stay
until the item is posted (`files.sent`), so a page closed in between sends nothing again. While something is sent the browser
asks before the tab is closed, and an app update waits (`drafts.holds`).

**Access.** A file belongs to a SPACE (the account: the personal space), and its current key has ONE owner: the row
`k/<id>` of the space's table `files` — `{ key, root, b (its burn hash), x (its burn secret), h (the content's
hash), pub, app, n (the salt it is keyed under; -1: public) }`, sealed like every row with the space's newest epoch. A reference names the file by `id` (its
first root) and `in` (its space); the key it carries is only what a reader outside the space uses (a public copy, a
mail). So who reads a file is who reads its space's rows — the space's policies and epoch keys — and changing the key
changes every reference at once. A file brought from another space (attached or saved from another Drive) is ADOPTED:
listed at once with the key it has, then COPIED under this space's salt.

RE-KEYING, as traditional access control expects, with no job list to keep: a row is due when its key is not the
one its space calls for, and the table says which —
- a member REMOVED, banned or LEAVING (a `leave` act; whoever may remove then takes the leaver's nodes out of the
  group, as a leaver cannot commit their own removal): the next member to see it — once the removal is in the group
  and its tables write with the newest epoch — writes a new salt (`salt`: `{ s, n + 1, removals }`); every salted row
  under an older `n` is due;
- a read policy NARROWED (a board no longer read by anyone), or a post made private: its public rows are due;
- an adopted row (keyed by another space) is due until copied; a row with no `h` (from before) is hashed first.

Any member's page works the due rows, triggered by the table, the roles and a new epoch (members' nodes on their
wake-up, with no page open, are the next step): each generation read under the old key and coded under the new — a
key DERIVED from `h` and the salt, so two members doing the same row make the same fragments at the same addresses (a
step resumes and needs no claim) — the row changed last. Rows only move forward (`n` up, public to salted), so a
member on an older view never undoes one. The OLD pieces are then BURNED: every file piece is a `piece` contract
whose first write names the sha-256 of a burn SECRET (from the space's salt and the key; kept in the file's row;
public files name zero and are never burned), and the re-keyer puts `BURNED ‖ hash ‖ secret` to each old piece —
root, index, fragments — once no row still names that key; the contract takes it only for its own hash, for good, and
the burn reaches nodes that already held the piece. Files from before burning (the `sealed` contract) only fade. A member out of a space keeps the
files they uploaded (their page adopts them into their own space and copies them); what they saved before stays — as
with any access control.

**Video — the basic first (the VIDEOS app, owner 09-30).** A video is a FILE as uploaded, with a poster frame and its
duration taken in the browser at upload. Like Board, in both places: YOUR videos (your channel — each public, on
your profile, or only you) and a SPACE's (any space that adds the Videos app: its members', and public exactly while
its `videos` app reads in public). A video is a row of the place's table `videos` (`{ ref, title, about, poster,
duration, at }`, the file's reference as `files` makes it). Playing: an MP4 by BYTE RANGE — MediaSource fed by mp4box.js, which fragments
it on the fly — the range read as the file's chunks (a seek reads only the chunks it lands in); any other container
(or a browser without MediaSource) loads whole. What follows is where it goes once the basic works.

**Captions — data of their own, like Drive's files (built; owner 09-30, reworked 12-24).** A caption is `content` of
the attaching kind "caption": its language and name, its lines a WebVTT file (never in the row), and what it is FOR — the
MEDIA's ID, fixed at upload from the original's key (public: the content alone, so the same video anywhere has one id;
private: salted by its space, so only its readers can name it); a video kept as it was uploaded: its file's own id. KEPT
where its author chooses — with the video, their own, or a team's space — and FOUND by the media's id in the places the
viewer can READ (the video's own, theirs, the spaces they are in, the people they follow): access control and privacy
decide what loads, and nothing else is asked. The post's own captions come first, then the like ones made elsewhere.
- NEVER READ MORE WIDELY THAN ITS VIDEO: a caption's row names its file and the file's key. So one kept elsewhere is
  written as its video is read (`items.attach`), and when a video moves or its audience changes its author's own captions
  go with it (`share` calls `caption-store.carry`). Others' captions stay theirs: only its author changes a caption;
  anyone else makes their own version, or a translation.
- LOADED beside the media, not after it: the list at once, and only the lines of the one shown. The one shown is the
  language this person chose last (`caption-store.prefs`, on every device), else their browser's.
- DRAWN by the player (`media-view`, in `player-chrome`): over the picture and above its controls, with a menu for the
  language, the size and Off; the same lines as a transcript under it, where a click plays from a line.
- AN AUDIO plays as a video does (12-25): the same controls (`player-chrome`), on its cover, in one square size wherever
  it is — its page, a post, the editor — before and while it plays; no cover: its icon there. Its speed is on the bar.
- ITS QUALITY (1-02): a song is made in AAC 96 kbps and 192 kbps (160 from a source of less, and one version of 128
  where that is little: a file is never made larger than it is worth), and a FLAC, where its uploader asks, as it is too:
  its own packets copied (`video-copy`), so the same FLAC is stored once. Chosen on its cover, under the line; kept for the
  next song, a phone's apart from a computer's. Automatic follows the link and is never the FLAC, which is many times the
  data. Each is named by what it measures (`kinds.soundName`: “AAC 192 kbps”, “FLAC 16-bit, 44.1 kHz”), never small or high. What a slow link can't bring in time comes from the version under it, as a video's does.
- WHAT PLAYS goes on whatever app is open (`now-playing`, the page's; 12-25). An app's frame ends when it is left, so an
  audio always plays in the PAGE, and a cover in a frame shows and drives it; a video plays on its page, driven from there
  the same way, and goes on in the page once that page is left (`lend`, `takeBack`). One thing plays at a time, in one
  queue for all of them. `player-window` shows it: ONE SMALL WINDOW, the same for a song, a podcast and a video — the cover
  or the picture, the controls, the queue —, on a phone a card over the dock; from it, the full player or the item's page.
  ONE SET OF CONTROLS: no window where the cover or picture of what plays is on the screen with its own. Its QUEUE is
  the list it was opened from (`list`), changed by hand (play next, add, move, take out, shuffle, repeat); an item one may
  not open is passed over. A playlist plays whole (`playAll`), in order or shuffled, and the queue can be kept as one: what
  it holds stays under each item's own audience, so another person sees “Not available to you” in the place of one they
  may not open, never its name. Where one stopped in a long one is a preference of the account (`playing`, the last 40).
- AN AUDIO's are something to READ (`read-along`, 12-24), beside its cover on its page: LYRICS, each line large, the one
  sung now standing out; or a TRANSCRIPT, in paragraphs by who speaks and where they pause, each with its time, with a
  search. Both follow what plays until the reader scrolls, and a press on any words plays from there. WITH NO TIMES
  (typed, pasted, or in the file's own tags) they are plain text, kept verse by verse under a `NOTE no times`, never lit
  by a guess; the editor sets the times as it plays, one press a line. Over a picture there is no text without times.
- MANAGED in the CAPTION app: yours by what each is for, one whose video is gone moved to another; an editor with the
  player beside the lines. What is not saved is kept as the account's own draft (`caption-store.keepDraft`).
`caption-store` owns the data and the text formats (WebVTT, SRT, LRC or plain lines in; WebVTT or SRT out).

**Media apps: one page, a domain each (built).** VIDEOS (`#/videos`: video, movie, TV episode, music video, short) and
AUDIO (`#/audio`: music, podcast, audiobook) are ONE page (`media`) whose route names the domain; its sub-types filter
the list. Audio is made like video (renditions in AAC, fragmented, streamed and seekable; its cover and tags — title,
artist, album, year, genre, embedded lyrics — taken from the file). The timed text of an item is ONE capability named
for what it is on: CAPTIONS on a video, LYRICS on a song or a music video, a TRANSCRIPT on a podcast or an audiobook
(`kinds.attachLabel`); for audio it is shown in time beside the player (the line playing lit; a click plays from it).

**Download (built, owner 2027-01-02).** `media-download`, on a film's and a song's page: every quality is an MP4 of its
own with its sound, listed with its size, and the original where it was kept. Read in blocks into Blobs (never whole in
memory), for whoever can play it. A browser saves a file only soon after a press: a long one ends with "Save it".

**Studio: where a person manages what they uploaded (built).** `studio` (`#/studio`), beside the media apps, which are
where it is watched, heard and read. Every video, song, picture and book a person made is in one list, whatever place it
is in (`items.feed` { yours }), found by a word and narrowed by who sees it, where it is and what it lacks. One opened:
its details, cover, tags, who sees it and who may comment, its captions, its PARTS, its numbers.
ITS PARTS (`upload-parts`, `parts-panel`; owner 2027-01-02): each quality, the original, the timeline's pictures, its
captions, each with its state; what needs its person stands first in Studio's list. Ticked ones are REPAIRED from what is
left (`files.mend`, no file), or UPLOADED from a file they choose: the same one (compared whole; only what is missing is
sent) or another (`media-parts.again`: each made part marked `src`, the rest stays; once all are from one file the manifest
is that file's). All of it from another file goes as an upload does (`publishing` { replace, only }): the item stays, with
its address, comments and counts, and the old one plays until the new one is as good (`atLeast`). A plan is shown before
anything is sent (`video-studio.plan`). Also what others wrote on them, answered there, and
the numbers of all: the counts everyone sees, never who (owner 12-25). It has no way of its own to change anything: the
form is `media-details`' (the same one the item's page and the library open), who sees it is `audience`'s and `share`'s.
MANY AT ONCE are changed by `bulk`, in the page and not the app: an app's frame gets 16 writes for a click, and a press
that deletes or shows much is confirmed by the page itself. Each item is read again before it is changed, for a list's
copy may be cut short.

**Settings are the CONTENT's, not the app's.** In a space, what may be read or written is set per DOMAIN (text,
video, subtitle …: `kinds.policyDomain`), so any app — one per domain, or one showing every domain (a Handcraft-like
app) — shows under the same rules; a setting from before under an app's name (board, videos, subtitles) stands for its
domain until the domain has its own. What attaches to an item in the same place follows that item.

**One placement (10-21).** WHERE an item is and WHO reads it is decided ONCE — `items.route` when it is made, and
`items.placeOf(item)` for everyone after: its place (a space, a group, or a person's own), whether it is read from
outside, whether it is public (a space's item by its room's one rule — its OWN audience and its kind's domain; a person's
by not being private), and `table(name)`: the container of any table kept for it, beside it (`content.table` opens it —
a space's members table, its `pub-` table, a person's public tail or their account's). Everything kept FOR an item — a
document's changes, its files, comments, votes, signals, sections, ballots, captions — is kept and judged there, never
by a test of its own: an attached row is public exactly when the ROOT item it is about is (its audience, not the row's);
one about an item ELSEWHERE (a full reference) is its own root; a root not yet read is not public yet. The policy
engine (`roles`) is one; this is the one SUBJECT it is asked about. (Found 10-21: codoc, files, comment files,
captions, Drive and the board's public copies each answered it themselves — comments on a members-only item went
public, a doc made private kept its text public, files of narrower audiences stayed readable by the whole space.)
WHAT IS SAID ABOUT AN ITEM STOPS BEING PUBLIC WITH IT (12-24: a post made private left the comments and votes on it in
their writers' public tails). Only a row's writer can move it, so each person's page does it for their own
(`items.settleSaid`): the author's at once, as the audience changes; another's as the change reaches their open page (a
space's item), else when their page next opens (`items.settleAll`, from `upkeep`), which also finds what an earlier
version left public. UNTIL THEN another person's comment stays readable by whoever holds its address. Another person's
item gone from their public tail, read whole, counts as no longer public — made private and deleted look the same.

**Answered or arriving (10-22).** A table read is the place's ANSWER only when every feed it is built on had the node's
answer (rows, or "not there") — not silence (`storage`: a table's `answered()`, a room's, the feed's). A feed whose
places have not all answered and read nothing is STILL ARRIVING (`not-yet`), never "nothing here": the shared view
draws "Still arriving…" and reads again as feeds answer. (Found 10-22, live: a space's board read empty for 15 s, its
feeds silent, and every app drew it as no posts until the next redraw — the public post on Home all the while.)

**One room, one reader (10-22).** Every read of a place goes through ONE room per place, opened once a page: a space's
items by `roomItems` (Home, the space's feed, `get`, a place's list, outsiders), any other container's — a channel, a
conversation — by `items.room` (Chat, Activity). Apps differ only in the view they compose over it (Chat and Mail
keep their own views); reopening a place draws what its room holds at once.
A room is ANSWERED only once every writer's feed was TRIED (a feed still opening is not yet in it: 10-22, a space's
page read its room as answered and empty, its post seconds away). THE PUBLIC SPACES are one held list a page
(`items.publicSpaces`, `where.spacesFor`): given at once once decided, read again behind it — never a second read
for Find spaces beside the side panel's. The Spaces app lists every one of them, whatever apps it has (`find-spaces` `all`, 12-30).

**Video — the pipeline (built).** At upload, in the uploader's browser (no server encodes here): Mediabunny (WebCodecs)
reads any common file and writes each RENDITION as a FRAGMENTED MP4 (CMAF: ~4 s fragments, a key frame every 2 s),
one file each, its fragments indexed by byte range and time; a MANIFEST names them with a poster, a scrub strip
(a sprite of frames). A LEAN ladder — every byte is the uploader's upload and the
network's keeping: ONE EFFICIENT family at full quality up to the source's height (4K included), the one the device
encodes in HARDWARE, measured (AV1 + Opus where it can; else HEVC + AAC — Macs, iPhones, most GPUs), and H.264 + AAC
only at 720p and 360p as the safety net; a device with no efficient hardware encoder makes an H.264 ladder alone.
Every size is counted by the SHORTER side (`kinds.linesOf`), so an upright film of 1080×1920 has every step one of 1920×1080
has. UPRIGHT FILMS: a Short is what its uploader called one, or a plain upright video of three minutes at most
(`kinds.isShort`); Shorts stand upright in a row and on a page of their own, and in a frame of the other shape a film's
picture stands whole over itself, blurred (`theme.framed`). Its page has the player at its own shape, as high as the window.
COPIED, NOT ENCODED, where the source already suits streaming (12-29, `video-copy`): 8-bit H.264, HEVC or AV1 with
AAC (or Opus beside AV1), a key frame at least every 12 s, at most twice the ladder's rate for its size. Its packets are
repackaged as they are and that IS the full-quality rendition: the same bytes on every device (encoding never is), so
the same film is stored once, under one address, and uploading it again puts back what an older entry lost. No other
full-quality version is made: beside H.264 only 720p and 360p ones that take half its rate or less, beside HEVC and AV1
both. The original is not stored too; the smaller ones are made from the copy. The item names a second, bare manifest
(`base`: nothing in it of this upload), which the player falls back to when its own is gone. For this an upload also
asks once more for the fragments refused at first (`files` `store`): the same file, the same root. Not covered: what has
to be encoded, and entries from before this whose pieces are gone.
GIVEN OUT ONCE ENOUGH IS STORED (12-29, `files` `store`): any 16 of a part's 24 pieces rebuild it, so an upload waits for 20
of them (18 once 10 s have passed) in every part, and for the whole index, not for the slowest piece. The rest goes on in the
background; its row in `uploads` says `late` until all of it is stored, and the uploader's next page finishes it
(`finishLate`, for a week). A reader who meets one missing puts it back too. The index names the first pieces either way, so
the root is the same as any other upload's.
ITS COVER is chosen from its own pictures (onlyabrak, 2027-01-02; `cover-picker`): at upload up to 24 key frames of the
picked file (`video-studio.frames`), for a film already up those of its strip, the one chosen then read from the film
itself, as the strip's are 160 px wide. One's own picture can be uploaded instead; none chosen, a frame near its start
stays. WHAT WAS LEFT PART WAY ("Continue watching", Home's Continue) can be taken off that list (`left-off`): where it
was left is forgotten (`now-playing.forget`), with an Undo in its place until the list is drawn again.
THE LOWEST FIRST, ALL FROM THE PICKED FILE (owner, 2027-01-02): the upload makes its smallest H.264 rendition and posts;
the rest is PENDING in the manifest and made one after another, lowest first, in the page the file was picked in (a lease
in the account's table `encodes`, with its progress), each done rendition a new manifest and the item's file replaced.
Nothing is read back from the network, and the original is not stored (only where asked, the last of all). Meanwhile an
update waits and the browser asks before the tab is closed. Closed all the same, the film stays in what was made, and its
page in Studio takes the same file again (`goOn`; the manifest's `from` knows it by its size and samples). Renditions are
written into Blobs, never whole in memory (past 2 GB that failed). ITS SOUND: the first track the browser can decode, the
main one first; AC-3 and E-AC-3 by `mediabunny-ac3`, the picture still copied where it can be (its bytes then not the same
everywhere, so not `copied`, and no `base`). A film whose sound can't be read at all (DTS, TrueHD) is refused. PLAYING: MediaSource; the family the
browser plays SMOOTHLY (MediaCapabilities: AV1, HEVC, else H.264) whose ladder reaches the screen; the rendition
switched at fragment boundaries by measured throughput; a seek reads the fragment holding that time.

Checking fragments a keeper mints later (not listed in the index) needs homomorphic hashes over a prime field —
Pedersen commitments — and comes with keepers as a new codec version the index names. Files are outside every table's
tree (the tree holds the reference only); keeping them alive follows the references (phase 4, Lifecycle).

## 7. App domains (owner 2026-10-11)

What comes after today's apps (roadmap row 13), decided in conversation with the owner on 10-11.

**Two shapes of app.** Every app is a lens over one place (personal space, a shared space) and gathers across places;
how "global" works depends on its shape:
- COLLECTION apps — each item has ONE author (Board, Video, Audio, Image, Book, Paste): global is a GATHERING of
  everyone's own items (Board's feed: your spaces' boards and the profiles you follow; the media apps' channels you
  follow; Discover). Nobody owns the whole. (Docs, Sheets, Slides, Mail and Studio have no public view. Note and Drive
  show publicly only what someone made public.)
- SHARED-OBJECT apps — one thing edited by many (Wiki, Docs, Sheets, Vote): ownership decides who edits. NOBODY EDITS
  ANOTHER PERSON'S PAGE.

**Wiki** (federated, as Ward Cunningham's Federated Wiki):
- YOUR wiki: only you edit. Others FORK a page into their own wiki, or send a SUGGESTION you accept or decline.
- A SPACE's wiki: the space owns its pages; members whose role may edit do (Wikipedia-like, under the space's rules:
  who edits, approves, reverts); others suggest. A page is stored as SECTIONS (one row each): two editors of different
  sections never collide; two of one section are both kept and shown as a conflict — nothing is lost silently. Every
  edit signed by its author; the history shows who changed what. Real-time co-editing (a CRDT) is not needed here.
- No wiki shared by everybody (dropped by the owner, 2027-01-02): a wiki is a person's or a space's. "Everyone"
  lists the public pages of all of them, each opened in its own wiki.
- STATUS (live): YOUR wiki and a SPACE's BUILT — app `wiki` over `wiki-pages`
  (no store of its own: a page is an item of kind `wiki`, unique per wiki by its normalized title; each section one
  writer's latest version, a `wiki-section` item attached to it; a version names the hash it was written over and the
  conflict heads it settles, so heads, conflicts and suggestions are computed alike by every reader). Who edits a
  space's: its `edit` policy on the `wiki` domain (Settings → Wiki); others suggest. [[links]] (missing ones to create),
  what links here, an index tree, history and restore (storage's per-item history), copy with lineage, propose back.
  Its look is `wiki-look` (12-31): a search box on every page (titles and text, `wiki-pages.search`), a front page that leads
  in (where to start, every page by letter, pages linked to and not written), a page's contents beside it.

**Shared items** (the foundation under Docs, Sheets, Slides — and usable by Notes, Wiki pages, Drive files): an item is
yours alone, a SPACE's (edited under its roles — built), or SHARED WITH CHOSEN PEOPLE: its own small group (a tiny space
for one item — the machinery of audiences, whose "chosen people" are already their own encrypted group) with an OWNER,
EDITORS and VIEWERS; sharing adds to the group, revoking takes out (reads nothing new); ownership can be handed on (an
item's identity is not its owner). Today audiences give READERS only; editors per item are new. One sharing piece,
built once, for every app.

**Live co-editing** (Docs, Sheets, Slides): a CRDT. Each editor's device appends its changes to its OWN FEED in the
document's table — storage already gives each writer its own feed and readers merge them, the shape a CRDT needs; every
page applies all feeds' changes and all reach the same document, also after editing offline. Who edits: the space's
roles or the shared item's editors; each change signed by its device. LIVE: changes travel as contract updates to the
other editors' nodes, the path a Chat message takes — Chat's delivery delay is how live it feels (NOT YET MEASURED:
measure Chat between two nodes before committing; seconds = live, much slower = near-live). Cursors and presence
(`presence`): an edit says where its writer is, in its own row; the rest is one short-lived row a device, written over, outside
the document (the space's `here` table: never filed, never copied), sent only while somebody else is there. Feeds compacted into snapshots now and then; history kept. Per app: DOCS a
text CRDT with formatting; SHEETS a key per cell (latest write wins per cell), rows and columns inserted as a list CRDT,
formulas recomputed on each page; SLIDES an ordered list of slides, each a small document. Open decision: ONE library
for all three — Yjs or Loro (JS) or Automerge (Rust, compiles to wasm, fits the core).

**CRDT is not consensus** (owner 10-11; the rule "weakest coordination per problem"): a CRDT answers "how do we all
reach the same state?" — every edit kept, the same set of edits gives the same result in any order, no one waits for
anyone. CONSENSUS answers "which of several conflicting options wins?" — a quorum must agree. MERGE where everything can
be kept (text, cells, lists, wiki edits, the storage feeds); AGREE only where one option must win: the token (witnesses
by lot sign k-of-n — no double spend), reward statements (a committee signs one root), and Vote's finalization (fixed at
a snapshot).

**Productivity queue** (none needs the token; each a lens a space turns on, telemetry from the one collector, row 9):
1. WIKI — as above.
2. BLOG — a LENS over Board's posts (no new store): article layout (cover, reading column, reading time, contents),
   a blog home (an author's or a space's posts as articles, newest and by tag), drafts and scheduled publishing,
   subscribe = follow, a space as a PUBLICATION (several authors, editors approving, by roles).
   STATUS (live): built — `blog` (UI) + `blog-press` (its states, kept in the posts' `meta`).
   A DRAFT is a post "only you" (the `journal`) flagged `meta.blog.draft`; SCHEDULED = its `due`, published by
   whichever page of the author's is open (`upkeep`'s tick) — none open then: the next page that opens publishes it.
   EDITORS = who may `moderate`; with the space's `blog`/`approval` = editors, a member's article goes first as a
   members-only review copy, an editor's "✅ Approved"/"❌ Declined" comment decides, the author's page publishes.
   STEPPED UP (12-24, live): a blog's FRONT — title, tagline, header picture, theme (classic,
   magazine, minimal), categories, About — is `config` acts of the app `blog` in a space, the person's public table
   `blog` for their own; a CATEGORY is a name for a tag (old posts are in it at once, no post changes). Category, tag,
   About, search and writer pages; the articles before and after one. `blog-manage`: posts, writers, comments, look,
   stats. `blog-write`: the Docs editor, its text kept as Markdown (`doc-editor`'s toDoc / toMarkdown).
3. FORMS — collecting information: surveys, sign-ups, applications; a form builder (field types, required, choices);
   answers SEALED to the form's owners; a results table and export.
   STATUS (live): built — `form` app + `form-fields` (pure: fields, validation, summaries, CSV);
   a form is an item (kind `form`, fields/open/once/editable in `meta`), its audience who may answer. A RESPONSE IS A
   MAIL (owner 10-11; `conversation.mail` as it is, no channel of Forms' own): to the space's address `space:<id>` for a
   space's form (space mail: its owner and admins read it — an admin added later reads all of it, one removed nothing
   new, as Mail), to the maker for a personal form (a circle's too); body structured `{ kind: "form-response", form,
   by, at, answers }`, checked on reading (names this form, and its respondent = the mail's proven sender). A space
   form needs the space's mail ON: the builder offers its owner the switch, tells anyone else to ask. Results = that
   mailbox's responses to the form (table, per-field counts, CSV with formula cells made inert); the respondent's copy
   = their Sent mail (the former `forms` table and per-owner `seal_to` fan-out removed).
4. VOTE — collective decisions: quick POLLS (one question, results) and PROPOSALS with DELEGATION (liquid democracy:
   delegate to another member, transitive; a direct vote overrides it; delegation persistent until revoked or replaced;
   delegation and votes as signed append-only statements, highest sequence wins, a deterministic tie-break; cycles
   resolve to no vote; a depth limit within the related-contract limit — the client walks the graph, the contract
   verifies; a finalized result names an immutable snapshot and later changes never rewrite it; transparent in v1).
   The ELECTORATE is a space's members, one account each (admission is the gate). OUTCOMES ACT: a passed proposal
   writes the space's own acts (grant a role, change a rule, elect a moderator; spend a space treasury once the token is
   live). The visual delegation graph is a requirement. (Polls live here, not in Forms: a poll is a vote.)
   STATUS (live; page JS only): built — `vote` (UI) + `vote-tally` (records and
   the one tally, pure; `tools/vote-tally.test.mjs`). No store of its own: every record is an ITEM in its writer's own
   feed — a POLL (kind `poll`: options, single/multiple, open/closed, results live or after close in `meta`), a
   PROPOSAL (kind `proposal`: an optional outcome act and a quorum), a BALLOT (attached `ballot`: `seq`, `choice`), a
   DELEGATION (kind `delegation` in the space: `seq`, `to`; null revokes) and a FINALIZATION (attached `tally`); all
   three records are written under the `vote` policy action (`kinds.action`). Per account the highest `seq` counts, a
   tie to the lower SHA-256 record hash; eligibility is the item's `vote` rule (`roles.mayWrite`) and, in a space,
   membership. Resolution: direct overrides delegation; chains followed to the first direct vote, at most 10 hops; a
   cycle, a chain ending without a vote or leaving the electorate counts nothing. FINALIZE (proposer or admin): result
   + electorate + inputs' hashes + one hash over them; the earliest valid one stands, readers re-check it over exactly
   its inputs ("verified" / "partial" / "mismatch" / "forged"). OUTCOMES: grant (owner), assign a composed role
   (`roles`), set a policy (`apps`; read: owner) — applied as the space's own act, tagged with the proposal, when a
   member who may do it presses Apply, never by a page opening it: the recorded result must check over the proposal's own
   quorum, and that page's own count over the members there are now must pass too. Each vote is for the proposal AS IT WAS
   WORDED (`whatOf`): changed afterwards, earlier votes don't count. Limits (v1): delegation global per space; the electorate a
   finalization names is the finalizer's view of the members then; a poll's "results after close" is a display rule
   (records are readable by its readers); a ballot's time is its writer's claim (a closed poll's cut-off is honour; a
   proposal's is the finalization's snapshot); at most 3000 inputs per finalization.
5. SHARED ITEMS (owner, editors, viewers per item: a group per item, `groups`), then the document CRDT in core (one
   Rust library, page and node alike), then DOCS, SHEETS and SLIDES on it with live co-editing (above) — each app built
   once, on the shared pieces (owner 10-20: no single-author Slides first, built again co-edited). Sheets with a formula
   engine and CSV/XLSX import and export; Slides with a presenter view, themes and PDF export.
   STATUS (live): built — shared items (`share`), the document (`codoc`, on Automerge), Docs, Sheets and Slides, edited
   together, each editor seeing who else is there and where (`presence`, `beside`); copies downloaded as Word, Markdown, Excel, CSV and PowerPoint, and printed. A slide is edited as it looks,
   not as Markdown; the presenter view shows the speaker the notes, the next slide and the time, the audience the slides in a
   window of their own. Word, Excel, PowerPoint, CSV, Markdown and text files open in them (`office-open`; read in the page,
   what has no place is said). Sheets: several sheets, 161 functions, `$` references, rows and columns inserted and
   deleted for everybody at once (each row and column has a lasting name, which formulas are kept by: `sheet-book`), up to
   100,000 rows and 702 columns. NOT built: pictures, charts, merged cells and frozen rows.

**Commerce — RESALE of editions (after the token is released and stable):** selling a copy you own, ON THE ITEM'S PAGE
(owner 10-10: no separate shop): "sell for X" escrows the copy into a SWAP and posts the offer to the item's public
offers bag; the item page lists offers (copy, price, Buy); a buy crosses the deal; ROYALTIES are the token's (§1b/§1c
of TOKEN.md: the creator, and holders when the edition shares them); unsold offers refund after their window; the
wallet shows your copies, offers and an item's price history. One-time owners keep seller and buyer unlinked.

## Implementation plan

Each phase: build → the private node (all three sites) → published through B → committed. Status as of 2027-01-02
(release 536). Rows 1, 2c, C1 and 8 name MLS, as they were built then: BeeKEM has replaced it since (§5).

| # | Phase | Capabilities | What it delivers | Status |
|---|---|---|---|---|
| 0 | **Restructure to the shape** | all | packages renamed/split to §3–4: `data` → `storage`, `auth` → `auth` + `login`, grants → `access`, `pins` + `tags` → `edge` + components `pin-button`, `label-menu`, `timeline` → `trace`; no behaviour change | done |
| 0b | **Theme** | `theme` | the tokens and base styles; every component and page moved onto them; dark mode everywhere | done |
| 1 | **Keys and sealing** | `keys`, `identity`, `storage` | MLS in the core; your account as an MLS group of your nodes; table key = export(epoch, table); escrow to the words; sealing of whole tree nodes (Sealed contracts at keyed addresses); tables sealed today by row are sealed over; a removed node forgets its member | done |
| S | **Space, the shape** | `space` | what a space IS, once: id, governance root, this node's writer key, its shared key, its own tables' names (named by the identity); your account is the first; `storage`, `membership`, `keys`, `ordering` take the space instead of hard-coding the account | done |
| 2a | **Feeds and merge** | `storage`, `identity` | every node writes its own feed per table (its node key signs); rows carry id + the version they replace; readers merge causally; the shared-key tail read as the oldest writer | done |
| 2b | **Membership and removal** | `membership`, `keys` | owner-signed node credentials and member-signed removals, gossiped in each node's feed; removal moves the removed node's winning rows, then drops its feed | done |
| 2c | **Ordering per epoch** | `ordering`, `keys`, `identity` | the account's commits keep ONE sequence (MLS has no forks), but each epoch's sequence is its own tail under a key derived from that epoch's secret — only the nodes in the group at that epoch sign it, so a removed node writes no later epoch's; a words-joiner walks from epoch 0 (escrowed to the words at registration) through each epoch's next-epoch escrow; the data key signs only tables from before feeds and that first pointer | | done |
| C1 | **Groups per space** | `identity`, `keys`, `storage`, `space`, `content` | the identity keeps each space's group state and epochs (the account's where they always were); `mls` admits a space's members by their accounts' credentials; one set of log rules for every group; storage over a SCOPE (the account, or a space: its group's members write, each space table sealed with its epoch keys); a CHANNEL is a sub-space inheriting its server; `content` is the shape of an authored item; the Chat page (Discord layout) makes a server and posts in it | done |
| M | **Private messaging** (owner: the foundation of messages) | `directory`, `index`, `conversation`, `space`, `content` | a person's public card (handle + id, their nodes' key packages, the inbox key); the inbox (a `bag`: sealed items, admitted by work, no signer); `conversation` kinds direct / group / mail (only where the mechanism differs) — direct: a two-person space, the welcome in the other's inbox, each person's messages in their own feed; mail: the mail in the sender's public tail `mail` (only their account writes it: the proof of who sent it), sealed to each recipient's inbox key, a pointer in each inbox, kept by the recipient in their `mailbox` | done (direct, mail) |
| C4 | **Roles and moderation** | `roles`, `moderation`, `space`, `content`, `keys` | a space's id proves its owner (sha-256 of owner + nonce); built-in roles owner / admin / member; authority changes by ACTS in the space's `acts` table, replayed in one order by every reader, each counted only if its signer could (the signer = the feed's writer node → its account, from the group's credentials); moderation hides any object (a message, a channel) and removes a person (their nodes out of the group: a new epoch); `content`'s author is its row's writer, hidden items left out | done |
| C3 | **Invites, governance UI** | `roles`, `conversation`, `index`, `space`, `server-settings`, `join-asks` | invite CODES as acts (expiry, uses; revoke); a joiner drops a request in the bag the code names; any member who may invite admits askers when online (`admitted` act) — and, with no page open, their node's identity delegate does (the mandate: codes in force, bans, members, the group; its admissions written as acts by the next page); ownership TRANSFER act; leave = out of the person's own list; Server settings: overview/ownership/leave, members & roles, channels, invites, moderation log; a request to join rings in the bell of whoever may let them in (`join-asks`: the space's requests followed) until the Invites page has shown it | done |
| F | **Files and media** (§6) | `files`, `storage`, `content` | a file as encrypted 256 KiB chunks, RLNC-coded in generations of 16 (24 fragments), raced reads, an index checked against its reference; attachments in Messages, Chat, Mail and Board; streaming reads; Drive | done — a removed person's space has its files re-keyed by a member's node with every page closed too (freenet #5542 held this up until 0.2.146) |
| 3 | **Reads** | `storage`, `blocks` | range (latest N, older pages) and change-only reads: item ids sort by time; a feed's page walks only its path (`data::Open::page`); a LAZY table reads no tree at open and pages across its feeds; Chat rooms and unread counts read paged; changes fetch only changed blocks (content-addressed, cached); lists are TIME WINDOWS (as Grid's: New by date a month at a time; Hot, Best, Rising, Top over today / the week / the month, counts over the same window) | done |
| 4 | **Lifecycle** | `keep` | re-publishing, retention, flush when quiet, health; blinded table names — FLUSH WHEN QUIET: a tail's rows go into its tree (erasure-coded) once writing has stopped a minute or two, not only at 32 rows; PUBLIC tails (a card, a board's public copies, a profile) flush too, into a tree IN THE CLEAR (Block contracts named by their ids, no key), so a public table grows past what one tail holds (256 KiB); KEEP (`keep`): a table's ASSET is every block its current tree reaches, in its coded groups; keeping asks each block (HEALTH per group: whole / degraded / damaged), puts each one again (re-published where there, made again where not — a member from what the page holds, parity coded again from its group) and puts the tail's signed state again; due when the account's table `keep` has no record newer than a day, one table at a time while a page is open; Account → Storage shows each table's last keep and health, and keeps all at once on a click; FILES are not kept (owner 12-28: "leave them to freenet"): any 16 of a generation's 24 pieces rebuild it, a reader holds what it read and makes again what was gone, and one nobody opens fades — Drive, the upload page and Storage say so, and a file that is gone says it is; BLINDED TABLE NAMES: an account's or a space's table lives at `t/~<30 hex>` — its name keyed-hashed under its own table key (`blind_name`), so hosting nodes can tell neither which table a tail is nor, by a shared prefix, which feeds are one space's; the identity signs a blinded label only with the name it stands for (and that name's grant); a table from before is MOVED by its writer on its next open — its state re-signed as the first step (the table key addresses its tree, so nothing is copied) — and read where it was by the others until then; only a node's answer makes a table new (silence keeps it where it was). By name still: catalogs, members, channels, epoch logs, public tails | done |
| 5 | **Rules over objects** | `ordering`, `governance`, `roles`, `access`, `membership`, `administration`, `moderation`, `space` | the Log for objects and spaces; acts and their rules; spaces | done — governance acts (gov), roles composed per space, moderation (hide, ban, remove, leave), audiences (admins, a role, chosen people), policies inherited space → domain → item, each interaction's own rule |
| 6 | **Shapes** | `content`, `edge` | notes as content; pins, labels, likes, votes as edges | done — notes as content; pins, labels; votes, views, saves, shares, reactions and tags as SIGNALS (one catalog: `signals`) |
| 7 | **Index** | `index` | the Bag: inbox (sealed pointers), directory (public, handle + id), comments | done — inbox, directory, comments, public listings and pointers (bags), Discover |
| 8 | **Chat** | `chat` page | a space + its MLS group + content (messages) + index (inbox) | done — direct, group and mail conversations; a space's channels, each with its readers and posters |
| 9 | **Privacy and observability** | all | padding, sealed senders, no time-sortable ids in private spaces; health in `trace`/`account`; ANALYTICS: view counts (one entry per viewer per item, as Grid's tally — deduped, windowed like the feeds, public item counted publicly, private item only among its readers) and the feed bar's Popular | observability done (signals counted, windowed, on the buttons; Popular; hide and flag; NSFW by choice); HEALTH TELEMETRY (10-11): one collector in the loader for every package and app — uncaught errors, rejected promises, packages that fail to load, failure log lines, apps opened in the heartbeat — into the day's health bag sealed to support (live v378), beside the mechanisms' own reports (keys, joins, reads, witness); privacy hardening not started |
| 10 | **When needed** | `ordering`, `roles`, `keys` | witnessed snapshots; enterprise escrow | — |
| 11 | **Global analytics** | `signals`, `index`, `keep` | network-wide counts every reader agrees on, as the basis of usage QUOTAS and REWARDS: each signal also one entry in a public per-item TALLY (one per person; private items under a per-item alias that cannot be linked across items); QUALIFIED counts (standing: account age, proof of work, later stake or payment) beside the raw ones; quotas on resources held and served (bytes per account), not on engagement; each period SETTLED by independent checkers running the same pure function over the public tallies and signing the result | TAKEN OUT 12-28 with the token and proof of storage (owner), except usage counts, daily statements and vouching; a separate token system comes later. Before that: built in shadow mode — usage record, keepers, DAILY statements final by the date for everyone, ledger, levels and gated items (REWARDS.md); contributions still self-stated until the TOKEN (docs/TOKEN.md: own standard, owner chains, no sequencer — designed, related-contract validation measured) |
| 12 | **Compute (craftvm)** | `identity`, delegates | programs in nodes (delegates): bots, workflows, services — their clock the node's wake-ups | not started — no longer blocked: a delegate's new contracts reach the network since freenet 0.2.146 (#5542) |
| 13 | **App domains** | all | the apps beyond today's: their kinds, looks and rules declared, built on the one frame | built: Wiki, Blog, Forms, Vote (§7 items 1–4), shared items, Docs, Sheets and Slides edited together (item 5, and what it still lacks), plus Book, Video, Studio, Bookmarks, Builder and Templates; NOT built: edition resale after the token |
| 14 | **Templates** | all | an app made from another's shape | — |

Built already (in the shape since phase 0): identity with rotatable keys (key log contract `idlog`), PIN
logins moved across delegate builds, per-site grants, tables (tail + tree, flush, catalog), erasure with raced reads and
rebuild (`blocks`), row sealing (replaced in phase 1), pins, tags, Notes.
