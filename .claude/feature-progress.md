# Reads: once, then followed (FOUNDATION §2 R6) — started 10-15

Owner 10-15: "we should not be making unnecessary call … i feel like we are getting the data new all the time";
"do the whole fix" (no release of the 4f6804d patches on their own).

Phases (each: build, fx probe with a control, commit):
- [x] 1 core: a pushed change of ANY followed contract stores its state (`HeadChanged` → `got`), not only tails.
- [x] 2 node: `node.contract(id)` — the one door, read state per contract (UNKNOWN/ASKED/HELD/ABSENT/STALE),
      subscribe on first read, HELD answers from the copy, ABSENT re-asked by the door's one backoff, reconnect → STALE,
      `onContract(id, fn)`; `node.read` and `take_got` callers moved onto it.
- [x] 3 index: bags through the door (inbox, requests, pointers, sealed bags, chains); watchers from `onContract`.
- [x] 4 storage: tails through the door; `reread`/`writersBag(fresh)`/`pollBag`/`absentCatalog` retired.
- [x] 5 build check `tools/read-check.mjs` (GET doors, take_got, backoff, fresh flags) with a positive control.
- [~] 6 fx probe: reload 37 contracts / 46 GETs (repeats: an absent catalog on the door's backoff, the health bag's
      own read-back); frames sent per reload 155 → 117 vs old; other-space key events: bag reads 5 → 0; two-page write
      race 97/97; admission with A's page open + loop check pass. OPEN: A's node never let C in with A's page closed —
      the pre-door control fails the same on the crowded fx (≈ a dozen accounts), so not the door; whether 2de2571
      (live v392) or crowding: settle with a delegate test (N members on one node, wake-ups until each is served).
- [x] 7 R3: no reload for keys or a reconnect. Tables opened before their keys reopen in place (`showAgain`); a node
      that comes back has the door read each followed contract ONCE (re-subscribed, answer handed on as a push); a table
      made here by a PUT is read once through the door so the page follows it. fx (drop.mjs): connection dropped, the
      other page writes — new: no reload (window marker kept), 22 contracts read again once, the row arrives in 5 s;
      old: the page reloaded (marker lost). Write race 97/97 again. Kept on purpose: log out, a login, a newer version,
      the trace's "newest" button.
- [x] 8 R4/R5: `ctx.cache` (loader) — the one per-page cache: a failure forgotten, fallback answered; 11 caches moved
      onto it (items ×3, directory ×2, roles ×2, usage ×2, markdown, video-player, index); read-check bans a cache kept
      by hand (HEAD: 9 sites). Roles' view carries R5 `state`/`decided`; Discover leaves an unread space out NOW without
      remembering it. fx: ctx.cache forgot a failure and read again (made 2); reload probe unchanged (38 / 47).
- [x] 9 Phase 4 (FOUNDATION §7.4): a timer is a lifecycle JOB (background work) or a view's clock (`ctx.every(el,
      ms, fn)`, stops when its element leaves). Header's ⏳ box drawn on change (files.onUploads, studio.onQueue) — no
      3 s / 30 s polls; loader's version check a job ("newest"); tokens' queue a job; apphost, usage, video ×2, theme on
      ctx.every. tools/job-check.mjs (HEAD: 7 files). fx: an upload row → header badge in 2 ms (old: 29.9 s).
- [x] 10 Phase 5: `save` machine (per change: OWED → HELD | REFUSED, forgotten once HELD) moved by storage on every
      write — the lifecycle pill is the ONE place "Saving…"/"Not saved" is said (the loader's own line and the
      `craftworks:save` event are gone); a refusal is reported. `page` machine (BOOTING → RUNNING ⇄ HIDDEN, UPDATING); an
      update waits for no save owed. Found: a merged table's put dropped `user` (a space's saves never said "Saving…"
      unless the click was still live) — carried through now. caption + app-settings on theme.action (the one button
      feedback). fx v747: a refused save → "Not saved: …" in the pill, owed 0, refused 1, page RUNNING.
- [x] 11 Phase 7: the named private loops (§4) — statement's 40 rounds are a step loop (kept), files' rounds a race,
      keep's `tries` a record, keys already on `attempt`; auth's earlier-build ask had TWO retry layers (attempt ×3 inside
      a 6 × 10 s loop) → one `attempt` with the `not-yet` policy, `.catch(fault.absentOnly)`. 19 places showed a fault's
      raw message to people → `ctx.say` (its kind's words); failure-check fails a raw message shown (HEAD: 19). fx v748:
      13 changed pages open with no error.
- [~] 12 Phase 8 (apps in their own frames): DRAWN (421535d) — FOUNDATION §3 says which pages are the OS and which
      are apps; system controls are SYSTEM PICKERS; tools/app-check.mjs ratchet (10 apps not yet framed). NOT BUILT: a
      rich app (wiki, notes, board, blog, forms, media, drive) builds on `md-editor`/`markdown` (files, cards, mentions,
      the publisher dialog — host capabilities a sandboxed frame cannot reach: no host blobs, no host elements). Moving
      them needs a FRAME-SIDE KIT first: rich text, file views and embeds that work inside a frame (data URLs, a host
      bridge for capability calls per the app's declared `uses` — where per-app GRANTS live, an identity-build change).
      Order: the kit + bridge → Vote (smallest: audience picker only) → Forms → Wiki → Notes/Board/Blog → media/Drive.
- HANDOVER 10-15: committed since v392 and not released — 4f6804d e3c7f83 72115b3 c8613f3 01499cd b75248f fb328b9
  df6018d 421535d. The identity build moved (762eb343…, 72115b3): a release asks everyone's PIN once. fx = v748.
- [ ] 13 Phase 8 (frames), the plan (FOUNDATION §3 "THE FRAME RUNTIME"): 8.1 runtime (in-frame loader by hash, ctx,
      host proxies, grants per app) · 8.2 pure splits (item helpers) + name cache · 8.3 pickers (person menu, audience,
      files, publish) · 8.4 apps one at a time, Vote first. Measured: UI code's sync capability calls — space.shown 29,
      directory.nameEl 19, kinds.* ~30, items pure helpers ~25, person.open 6; the rest async (proxied).
      DONE 10-15: 645940a runtime.js (helpers, both hosts) · 5137525 frame runtime (mountCtx, proxies, grants) ·
      3f65f98 trust split · 38bb7d4 menu + gesture · 62ce196 Vote framed (bridge parcel, frame() helpers, fail-closed
      gestures, vote-tally host-side) · c68952c ALL TEN APPS FRAMED (one call path, frame() pure parts, host rules,
      system surfaces, theme.ask, grants computed by app-check). fx v793: 22 framed pages, 7 flows, 25 OS pages.
      efde90d grants narrower (index, storage gone; app-settings host-side); pickers stay in the app (decided).
      fx v794 framed: Drive upload, image post, form made + answered — pass. Untested framed: video upload/encode,
      caption editing, the editions sheet. NEXT: per-call grants (a files picker); release (identity unchanged, no PIN).
      c777e2b framed media (watch time, small videos encoded, captions on id-less videos) · 78a8ab7 grants call by
      call · (this) lists scoped to an app's kinds + two system pickers. PHASE 8 COMPLETE (fx v804: every probe, 0
      calls refused).
      b9f4951 admission: a JOIN from a held account let in again, once per request (the owner's Ivvor's New Space
      deadlock: "in the group already" ×10 in the live health bags). RELEASED v398 (10-16) = b9f4951, tmp/release19,
      identity 762eb343 → 0d016a24 (PIN once). NEXT: watch the owner's join to f5697a in health; the full-recovery
      check; task #37 (group machines); then shared items.
- Live: v397 (ed44f42) — every screen a view, one menu door, side panel, Discover first.
- [x] Found on the way: 72115b3 — a stalled round that goes on let the next person's start a wake-up late (2de2571,
      live v392): 13 people, 52 wake-ups a turn → 39. Not settled on fx (crowded): fx serves ~a dozen accounts.
Done before (4f6804d, kept): key-history walk stops at the first held epoch; key events name their space.

# Auth, identity and data — progress

Owner (2026-09-27): build auth, identity and data together, to the end design (ARCHITECTURE §4, in
~/dev/craftworks-archive/craftworks-docs). Auth supports: this device + PIN, import/export keys, keycraft. As any
website, auth is asked for only when a page or component needs it.
Owner (2026-09-27, later): email does not work. First login: "log in with this device" + set a PIN; later, the same
device + the same PIN opens the same account. Adding a second device: pairing with device id + PIN (below).

## Design (end state)
- **identity delegate** (on each node): holds THIS DEVICE's key; signs records in the Register's one signed format,
  only for its own key; never two different values at one seq; an app may sign only records named under its own
  site id (origin rule); local tools any.
- **Data**: each device writes its own tail(s) + prolly tree per app; an identity's data = the overlay of its devices.
- **DID** (did:craftec:<owner-seat id>): owner seat Register (owner keyset, identity entry) + member Set (admit /
  retire acts, scopes) + profile row. Recovery = the words (below).
- **Members, by device + PIN:** the DID is the ACCOUNT; a MEMBER is one device key admitted to it, opened on its
  device by a PIN. "Log in with this device" mints a member key (and, for a new person, the DID), the person sets a
  PIN; the identity delegate stores key + DID + PIN hash + home app as ONE record. One device holds many members
  (a shared computer): each PIN opens its own member, of the same DID or of different people's. No two members on a
  device share a PIN (a refused taken PIN counts as a guess). 5 wrong PINs in a row lock PIN unlock on the device;
  a member's key file sets its PIN anew. Each app unlocks its own session (random token in page memory). BUILT in
  identity/ (13 tests).
- **Auth** = ways to get a member into a DID: register with this device, log in with recovery words, device id + PIN
  pairing (a member on another device), import a key file, keycraft (pinned surface).
- **Device id + PIN (pairing, a second device):** device id = an admitted device's public key. On it, "add a device" shows a one-time
  PIN (its identity delegate stores it with a try counter). The new device encrypts {its own key, PIN} to that public
  key and writes it to the admitted device's inbox. Only that device's delegate can open it: it checks the PIN (a few
  tries, then the PIN is void) and admits the new key to the member Set and answers with the DID; the new device stores it with its own key and sets its
  own PIN. The PIN is never checkable offline, so a
  6-digit PIN is enough. No server, no email; the admitted device must be online.
- **Recovery words = the account** (owner 2026-09-27): registering makes BIP39 words (12; 24 accepted). The owner key
  is derived from them (SLIP-0010 ed25519, m/44'/25458'/0'), the DID is its seat, so the words alone name the account
  (no vault, nothing to guess offline, no DID to remember). A wallet's existing words work too (a different key at our
  own path). The identity delegate keeps the words' entropy with the member; the Account page shows them on request.
  Log in with words = this device becomes a new member of that DID, with its own PIN. BUILT (core/src/account.rs).
- **Auth dialog:** Login | Register tabs. Login: this device (PIN), or recovery words. Register: this device (PIN
  only; the words come with the account). Sessions are the app's on this device, kept by the delegate until logout
  (a reload stays logged in). BUILT.
- **Session members:** a public computer's member is admitted as class "session"; logout retires it in the member Set
  and deletes its key from that computer's identity delegate (needs a Forget request: TODO).
- Passkeys: impossible in freenet's app frame (measured 2026-09-27: opaque origin).

## Phases (each: build → private node → publish through B → commit)
- [x] A. identity delegate (members by PIN, sessions, sign with seq guard + origin rule) + page `identity` + `auth`
  dialog (asked only by pages that need it) + first login makes the DID (owner seat; the vault was replaced by recovery words the same day). Verified on a
  private node (create, wrong PIN counted, same PIN reopens, a 2nd person on the same device gets another DID);
  published through B as app site v5. Pages must connect to the host they were served from (localhost ≠ 127.0.0.1).
- [x] B0. member list on the network: a SET under the owner key (owner-only), one owner-signed item per member (key =
  member key, payload MB01 ‖ class ‖ device name). Register and words-login admit this device (PUT merges = union, so
  two devices joining at once never conflict; a Register list would have forked). The seat now names the owner key
  (`ST01 ‖ owner`, at seq 2 so the first seats' seq-1 records are replaced, not forked), so DID → seat (checked:
  that key's seat must be the DID) → owner → member Set. Account page lists the devices. Verified on the private
  node: register → 1 device; words-login → 2 devices, same DID. The Set crate links with default-features off (no
  contract imports in the page wasm).
- [x] B. data: each device's own feed per table (tail + tree, sealed per epoch), merged; subscribed (built through the
  storage/feed work; see "Two devices, one account").
- [-] C. pairing without the words — DROPPED (owner 09-30): words or account id + recovery passphrase.
- [x] D. auth dialog (Login: this node's PIN · words · passphrase; Register). KEY FILE DROPPED (owner 09-30): the
  identity's `Export` is refused (`Why::Retired`; the variant kept for the wire order), the page API removed. What the
  key file did — reopen a node LOCKED by wrong PINs — the words do now: a new member of an account that has one here,
  bringing its data key (checked against `ACCOUNT_CHECK ‖ DID`, a one-way check written at provisioning). Test + a
  planted bug turning two red.
- [ ] E. keycraft — LATER (owner 09-30).
- [-] F. device id + PIN pairing — DROPPED with C.
- [x] G. the sites publish under the node's signer (loader, craftworks, test/alt sites; B's).

## 2026-09-28 — reviewed against freenet's dapp-builder skill (github.com/freenet/freenet-agent-skills)
- DID = the owner's public key (`did:craftec:<base58>`), never a contract address (an address moves with every code
  release; "identity must not be a contract key"). The seat is gone; DID → member Set is derived.
- Recovery words are shown ONCE at registration and kept by no node (a node's disk can be copied; the words are the
  owner and cannot be rotated). Account page no longer shows them.
- The identity delegate: one gate before any request — only a web app the node attests is served (`None` and other
  delegates refused; "own tools" removed). Members keep the account's DATA key (m/44'/25458'/1'). `Handover {pin}`
  gives a member to the next delegate version (its home app, counted as an unlock try): delegate secrets stay with
  the delegate key and freenet never migrates them, so every future re-key needs this. The page-side walk over
  predecessor delegates is built when the first successor ships (nothing before this build can answer).
- Data is per ACCOUNT per app: one tail under the data key, label `site id ‖ app`, so any node of the account reads
  and writes it; Notes is its own package (/notes). Deltas go as `UpdateData::Delta` (wire `frame_update_delta`,
  sdk#576, pinned 615c9d5): a delta sent as a State is refused ("invalid put") — that was the lost second note.
  A refused write resets the local table and re-reads it.
- [x] B. data (tail per account per app, live) — verified on the private node: register, two notes, reload → both.
- [x] B2. flush the tail into the prolly tree (SDK `tail::flush_into`, freenet-prolly 17d67d8 = the SDK's pin). Tree
  blocks in Block contracts, PUT before the step naming the root; reads walk catalog → tail → root → blocks.
  FLUSH_AT = 32 rows. Verified private node: 33 notes → "flushed: 2 tree block(s), tail emptied (seq 33)";
  reload → "tree read notes: 1 block", 34 rows. B app v28.
- [x] B2b. erasure for the tree. Every node's children are coded by freenet-prolly (a short group stands alone), and
  every parity block a flush makes is PUT (test: the root lists parity, all of it put; control: a one-leaf tree lists
  none). The ROOT — the one block no parent covers, so a one-leaf tree's only block — gets its group of one
  (`engine::repair::root_parity`, 8 blocks), ids in the tail's own `\0root-parity` row beside the root, kept out of
  the tree. READ repairs: a block whose GET fails is rebuilt from its group (`engine::repair::find_group`/`rebuild`,
  verified against its id). Tests: a lost root of a one-leaf tree and a lost leaf of a 192-row tree are rebuilt, rows
  whole; controls repair nothing. Live (private node): a flush put 19 blocks (leaves, root, 8 child parity, 8 root
  parity), the node took the step, reload read 67 rows. NOT exercised live: a real missing block (no way to delete
  one from a node) — the repair path is proven in the core tests only. The TAIL itself is one mutable contract:
  freenet's hosting replicates it; no parity.
  RETENTION evidence (KEEPER §11(c) run 3, engineer1, archived KEEPER.md not updated): 10 blocks PUT 2026-09-26T23:24Z
  to a private node on Hetzner; present 10/10 at +1h, +6h, +24h; batched AskHeld 1 op 224/286/281 ms; one-per-op
  median/max 249/329, 240/388, 249/291 ms. Node dir 38M → 98M → 285M over the day (the node's own data, not the
  blocks); host disk 67–69%. So an unrepaired single copy survived a day on a node that stayed up; it says nothing
  about a node going away, which is what parity is for.

## 2026-09-28 — data belongs to the account; sites get the person's grant
- Owner: another developer's front end (or another address for the same app) must show the same data intact.
- Tables are the ACCOUNT's, by kind (`notes`, `pins`, …): a tail under the data key labelled `t/<table>`; no site
  in the label. Any site the person allows reads and writes the same table.
- GRANTS in the identity delegate, per member (person), per site, per table. The first time a site asks, the NODE
  prompts ("Delegate says: Allow this app to read and write your “notes” on this node?"), naming the asking site from
  its own records — a site cannot fake the answer. The member's home site is granted without a prompt. The Account
  page lists grants ("Apps with access") and removes them. A "no" stands for that page; reading needs no grant.
- Verified on the private node with three addresses of the app: a note written at the home address is read at a
  second address; the node's prompt named the second site; after Allow its note appeared at the home address live;
  Remove + "Don't allow" → its writes refused, no re-prompt.
- Open: tables are public (readable by anyone who knows the data key) until encryption; pins/labels as ONE relations
  layer with query() is next.

## Batch grants (2026-09-28)
- [x] A site asks ONCE for every kind of data its manifest `uses` (["notes","pins"]): one node prompt
  "Allow this app to read and write your “notes” and “pins”…"; only tables not yet held are named; a table outside
  `uses` is asked on its own; removal stays per table. Delegate `Grant{tables}` (1–16 names), `Granted{tables}`.
  Verified on the private node (craftworks-alt): one prompt naming both, "allowed: notes, pins", note PUT + pin PUT,
  no second prompt. Published through B (app v24, loader v8). The delegate re-keyed: members log in once with words.
- [x] Account CATALOG (table `tables`): pages read the catalog, fetch only listed tables, open unlisted ones empty
  with NO read and list them on first write; registration creates the catalog (session `fresh`); accounts from before
  the catalog read tables as before and list what they find. Delegate: catalog writable by home site or any site with
  some grant (re-key). Verified private node: new account → "tables: new", PUT; pin → pins PUT + listed; reload →
  tables 2 rows, pins 1 row. B app v26. The prolly tree joins each catalog entry when flush lands.
- [x] Handover walk: manifest `identity_prior` (from contracts/identity-history, appended by publish per new build);
  a PIN the current build does not know is asked of earlier builds newest first, the member provisioned here.
  Verified private node: PIN 556000 (made by 826bb69's build) → "member moved from AP3BuSjF…", its note back.
- [x] Catalog completeness: only a catalog made at registration is `complete`; a later one (older account) never
  hides unlisted tables; a table is listed BEFORE its first write.
- [x] Publish: a piece a peer refuses (peers with a full disk budget: 166 MiB / 128 MiB) is a missing piece, retried,
  judged by k-of-n — not fatal. B app v27, loader v9.
- [x] BLOCKS package: the one door for tree blocks (fetch, put), out of data.js. Fetch RACES (rule 11, sdk#303): a
  block and its whole group asked at once, first of {the block, any k of its group} wins, rebuilt blocks verified
  against their id; each block asked once. Live (private node): reads mixed "arrived first" and "from their group
  first (rebuilt, verified)" — the rebuild path now runs on real network blocks, not only in tests; 67 rows, a write
  after. B app v33.

## Rotatable identity (2026-09-28) — DID = hash of the inception event, keys rotate under it
Why: today DID = owner public key, derived from the words; new words = new DID and new table addresses. A DID must be
a stable "phone number" whose keys rotate (KERI-style self-certifying key event log).
- [x] I1. `contracts/idlog` contract (own workspace, freenet-contracts' reproducible build): params = DID; state = the
      event chain. Inception {K0, next=H(K1), data pub, enc pub (X25519), vault}; Rotation n {prev, K_n revealed ==
      committed, next=H(K_{n+1}), data, enc, vault, sig by K_n}. Valid = verifies from the DID. Merge = longer valid
      chain; same-position equivocation → lowest hash. Tests incl. controls (wrong key, broken commitment, forks).
- [x] I2. core: per-epoch keys from words (owner m/44'/25458'/0'/i', enc /2'/i'), data seed from the original words
      (/1'), vault = data seed sealed to the epoch's enc key; build inception / rotation; resolve a chain; whoami
      Register (key → DID) for words that were rotated in.
- [x] I3. page: register writes the log (PUT); words login resolves DID (whoami, else inception), opens the vault,
      provisions; members Set under the CURRENT owner key; Account: DID shown, "Change recovery words" (two
      rotations + whoami + re-admit this node).
- [x] I4. publish idlog.wasm (SHA256SUMS); verify private node (register, rotate words, log in with NEW words on a
      fresh member: same DID, same notes; OLD words refused); B; commit.
Out of scope now: recovery quorum (guardians), data-key rotation (moves tails), handles (@name → DID).
  Verified (private node, test site): register → DID CQGVSX… (id of the inception); a note; Account → "Change recovery
  words" (old words typed, new shown once) → "Done", same DID; log out; NEW words on a fresh member (new PIN) → same
  DID, the note there, Your nodes = 2 (the first re-admitted under the new owner key); OLD words → "these recovery
  words were replaced by newer ones". idlog.wasm ea00f4e8… (reproducible: two builds, same hash), node accepted it.
  Members from before the log: Account says "log in once with your recovery words (and a new PIN)"; that login puts
  the inception (same data key → same tables, same member Set). All three private sites + B (app v34) published.

## Messaging track (order agreed 2026-09-28): 1 seal own tables → 2 inbox per DID → 3 spaces (governance, membership,
## ordered space log) → 4 MLS + chat → 5 moderation/access → 6 discovery → 7 privacy hardening → 8 keep/health
- [x] 1. SEALED TABLES. Table key = derive(data seed, generation, table) inside the identity delegate; given (TableKey)
  only to the home site or a site granted that table (catalog: any grant) — so a grant now covers READ too. Rows:
  key sealed deterministically (same row → same bytes: updates/deletes find it), value XChaCha20-Poly1305 bound to
  its sealed key; both prefixed [1, generation]. Plaintext rows from before: read, sealed over 16 per step, plaintext
  deleted in the same step (no doubles); a write to an old row drops its plaintext too. Tests: stored state and tree
  blocks hold no plaintext (control: plaintext rows DO show), no key / wrong key read nothing, migration leaves no
  plaintext value. Live: old note sealed over, new note sealed, reload reads both; alt site DENIED → "no key here:
  nothing of it reads", 0 notes (the stale build there showed the rows as ciphertext garbage — proof they are sealed).
  NOT hidden yet (step 7): row count, sizes, table names in their addresses. Old TREE BLOCKS written in plaintext
  before sealing stay on the network (immutable); only what is written from now on is sealed.

## ARCHITECTURE (2026-09-28): docs/ARCHITECTURE.md is the shape — capabilities vs apps; 18 capabilities, 10 apps/pages/
## components. The messaging track above is superseded by its Implementation plan (phases 0–10); next: phase 0.
- [x] PHASE 0 (restructure): `data`→`storage`; `auth` split into `auth` (capability: check, accept, unlock, join, logout,
  nodes, changeWords) + `login` (component: the dialog, `session({tab})`); grants and table keys → `access`; `pins` +
  `tags` → `edge` (pins, labels, adoptPinnedField) + components `pin-button`, `label-menu`; `timeline`→`trace`; notes'
  legacy-pin migration → edge. Tables unchanged (pins, tags, notes). Verified private test site: Home pin, Notes pin +
  label (persist on reload), Account (DID, nodes, grants), logout → dialog → wrong PIN message → login. All sites + B.
- [x] PHASE 0b (theme): packages/theme.js tokens (light + dark), loader applies manifest.theme first; header, footer, home, login, pin-button, label-menu, notes on tokens (only the note palette, which is data, keeps its colours). Screens checked light + dark.
- [ ] PHASE 1 (keys and sealing). MLS library: mls-rs 0.56 (spike: builds for wasm32, 362–698 KB; OpenMLS needs a
  newer getrandom backend with no gain). mls-rs forces getrandom's JS backend and reads Date.now() through JS on wasm,
  so it cannot run inside a delegate without patched crypto deps → the protocol runs in the page's core; the
  delegate is the vault (state + epoch secrets; table keys for granted sites). SINCE 09-30 the crates are vendored and
  patched (no forced JS randomness, a host clock): MLS runs in the identity delegate too, for upkeep (admitting with
  no page open).
  - [x] 1a core `mls`: the account group — create; a node JOINS BY ITSELF with the words (external commit from the
    published group info; credential signed by an owner key of the key log, any owner the log ever had); remove a node;
    epoch secret → table key; save/load one blob. Tests: two nodes share one secret; a removed node's secret no longer
    matches; save/load; a stranger cannot join (control); after a words rotation old nodes stay and the new owner
    admits.
  - [x] 1b delegate as vault: MlsSave/MlsLoad (home only), epoch secrets kept per member, TableKeyAt(table, epoch)
    for granted sites (one derivation, `epoch_table_key`, shared with mls). 19 identity tests.
  - [x] 1c the account's MLS channel: account table `mls` (`info` + `c/<epoch>`; one writer sequence = one order;
    sealed with the words-derived key so a new node can read it). `keys` capability: created at registration, joined
    by itself on a words login (external commit), caught up on a PIN login. MLS SPLIT OUT of the core: crates
    `account` (shared) and `mls` (own wasm package, loaded by `keys` only); core wasm now wasm-opt'd: 717 KB (was
    1.36 MB), mls 695 KB. build.sh inlines wasm-bindgen snippets (mls-rs's Date.now). Live: register → created epoch 0;
    words login → joined epoch 1/2; PIN login → "2 commit(s) applied: epoch 2". FIXED: logout now reloads the app —
    per-page grant/table/group caches leaked into the next session (a new member's commit was refused NotGranted);
    only a REGISTRATION marks the account new (a words login used to, treating an existing catalog as absent).
    OPEN: a member that only ever logs in by PIN and never joined can't join without the words (Add by another member
    comes with spaces).
  - [x] 1d escrow: each epoch's secret sealed to the account's encryption PUBLIC key (key log head) as `e/<epoch>` in
    the mls channel — only the words open it (a removed node, holding no words, cannot). A node joining with the words
    recovers every earlier epoch into its delegate (EpochKeep, home only). Changing the words re-seals every escrow for
    the new words and escrows after that go to them; before applying commits a node reloads the group with the current
    key log (a join signed by the new owner is accepted). Tests: escrow opens with the words only (control: other
    words), after a rotation with the new words only. Live: register → join (1 epoch recovered) → change words
    (2 re-sealed) → NEW words join (2 recovered) → first node by PIN applies both joins.
  - [x] Account page surfaces the keys: Your nodes has Remove on every other node (an MLS removal committed through
    `ordering`; a raced removal reloads and asks again); Security (words changes from the key log, epoch + node count,
    epochs in escrow); Storage (per table: rows, sealed, tail/tree; blocks read/rebuilt this page — another app's table
    is listed by name, never opened, so no prompt). A REMOVED node learns it from the commit (mls `removed`, kept across
    saves), applies nothing after it, and the page says so. Live: register → words join → remove the first node (epoch 2,
    3 escrowed) → first node by PIN: "This node was removed…", same after a reload.
  - [x] 1e sealing: rows sealed with the account's newest EPOCH key (TableKeyAt; header `[2, epoch]`), the `mls`
    channel with the table's own key (`[1, 0]`); readers ask the identity for each epoch they meet (`tail-keys`). Whole
    tree blocks sealed (`seal_block`) in the new SEALED contract (contracts-src/sealed, first write wins, 81 KB) at
    `block_address(table key, cid)`; the tree holds rows in the clear inside (flush opens the tail's rows), marker row
    `\0sealed-tree`. No freenet-prolly change (the ARCHITECTURE "hook" replaced in place). A tree from before is read
    from Block contracts and rebuilt whole, sealed, by the next flush; rows sealed over UPWARD only. A node that knows
    it was removed writes nothing (it had still sealed a catalog row over). Tests: removal (no epoch 2 → old rows only,
    new tree unreadable; controls both ways), upward-only, tree-from-before rebuilt. Live: register → 33 notes → flush →
    reload reads the sealed tree; words-join 2nd member (epoch 0 via escrow) → remove the 1st → note at epoch 2 → 1st
    by PIN reads 32 old notes, not the new one, and cannot write; 2nd reads everything.
    OPEN: a removed node still holds the account's DATA key (tail signing) — writers per space in phase 2.
  - [x] Removed node FORGETS: the identity's `Forget` (home only) wipes the member — key, PIN, grants, MLS state, every
    epoch's secret — and `keys` calls it the moment the group says this node was removed, then logs out (storage
    refuses writes from then). Test: everything naming the member is gone, another member on the node untouched, a
    non-home site refused. Live: register A → words-join B → remove A → A by PIN: forgotten, its PIN opens nothing; B
    at epoch 2. FIXED: storage asking `keys` before a write deadlocked keys' own writes (no group for a new account)
    — now keys tells storage to refuse instead. Changing the recovery words is NOT part of it: the words never reach
    a node.
  - [x] `HandoverKeys`: an update moves a member's MLS state and epoch secrets with it (after `Handover`, on its PIN,
    home only). Builds before it answer unreadably: 0 moved (dev accounts only — owner OK'd losing keys this once).
  - [x] `ordering` capability (packages/ordering.js): one agreed order per object, several types behind one interface
    (`tail` built: the account's nodes share one key, the table's write sequence decides; `log` for spaces and
    `witnessed` later). keys' commits now go through it (append at the epoch it moved from; taken → join again).
    Live: register → join → PIN catch-up unchanged.
- [x] PHASE 0c (capabilities doing their own work): membership = the MLS roster (credentials name the node key;
  `membership.nodes()`); the member Set RETIRED (code, bindings, set.wasm, dependency) — one list of nodes; key log,
  which-account-words-hold and changing words moved from `auth` into `identity` (auth keeps sessions and the ways in);
  the Account page's grants through `access` (grants, revoke); storage's three sign-send loops → one `step()`.
  Core wasm 569 KB. Live: register → note → words join (Account: 2 nodes, this one marked) → change words → new-words
  node (2 epochs recovered) → first node by PIN (3 nodes) → note still there.

## PHASE 2 — writers and merge (Scuttlebutt feeds + Matrix causality + Nostr self-certifying membership)
Design in docs/ARCHITECTURE.md (decisions: writers/versions/membership; plan rows 2a–2c). Owner: implement over
capabilities, one source of truth, everything composes, no duplicate code, packages not the core.
- [x] 2a feeds and merge:
  - `feed` package (own crate + wasm, 72 KB): a row as a VERSION (id = writer + feed seq, `after` = the version it
    replaces, a delete is a version); MERGE = heads, longest chain then highest id; rows from before feeds are the
    oldest version; a version naming another writer is refused; cycles neither hang nor win. 5 tests + a core test of
    two real feeds through a sealed tree (edit, flush, delete).
  - identity: a member's own key signs its own feed of a table (grant rules unchanged); data key still signs the
    shared tails (channels, tables from before feeds) until 2c.
  - core: back to tails + sealing only (`tail_raw` rows as stored, `tail_next`); no feed rules in it.
  - storage: two layers — ONE TAIL (read/settle/keys/write/flush/seal-over, parametrised by its writer key) and a
    TABLE (the writers' feeds merged through `feed`). Existence never guessed: each writer's CATALOG feed lists its
    tables (listed before made); the shared DIRECTORY lists nodes with feeds (`node:<key>`) and tables from before
    feeds. `membership.writers()` says whose feeds count. Another writer's unreadable feed is skipped and counted
    (Storage shows it); only the own feed must open. Channels (`mls`) stay one shared tail.
  - keys: each commit row carries the group info after it (a joiner starts from the newest commit even when the node
    that committed died before publishing `info` — FOUND live: a words join committed, failed before publishing, and
    every later join looped "the group kept moving"; that dev account (HK8k) stays stuck: its only member lost its
    state across delegate builds).
  - Live: B writes → directory `node:`, catalog feed PUT, notes feed PUT, merged shows it. D registers + note, E by
    words: sees D's note, edits it (one note, E's version); D by PIN sees E's edit, deletes; E sees it gone.
  - Live (fresh account): F registers, G and H by words (3 nodes, epoch 2); H writes a note; F by PIN reads it.
- [x] 2b membership and removal:
  - the credential (format + check) moved from `mls` into `account` (one source; mls re-exports); `account::members`
    = credentials checked against the key log, minus removals by nodes still in, in epoch order (lower remover key
    first within an epoch). Test incl. a stranger's credential, a non-member's removal, mutual removal both orders.
  - identity: `members` table read with ANY grant (like the catalog), written by the home site only. Test.
  - membership: gossips in each node's own `members` feed (`n/<node>` credentials it knows, `x/<node>` its removals);
    `writers()` = BFS from this node + the directory over the UNION of members feeds (not a merge: a removal can't be
    overwritten), then the account's rule via the core. `keys` only reports status changes (`onChange`).
  - removal (membership.remove): group removal (keys) → `storage.adopt(node)` (its current rows rewritten in this
    node's feeds) → `x/<node>` told.
  - Live: P registers, Q and R by words; R reads P's and Q's notes (credentials gossiped); P removes R: "4 row(s)
    adopted", removal told; after a reload P's notes come from 1 feed and include R's note. Q removed earlier and,
    logging in by PIN, forgot itself (its PIN opens nothing).
  - OPEN: in the first removal run (two browser scripts overlapped) Q's note was NOT adopted; the page's trace was
    lost to the overlap — cause unknown; the clean rerun adopted correctly. Re-test on the next removal.
- [x] S space, the shape (owner: "no spaces capability? where is the shape defined?"): `space` defines what a space
  is (id, governance `{ kind: "key-log" }`, self, shared, tables named ONCE by the identity: CATALOG, MEMBERS, CHANNEL
  via `account_tables()`); the account is the first. storage/membership/keys take it; membership applies the rule of
  the space's governance. Spaces compose membership, roles, governance, access, administration, moderation, ordering,
  keys, storage, index — a group chat / Discord / Facebook group / subreddit is a space CONFIGURED. Live: P moved to a
  new delegate build carrying "the account's group and 4 epoch(s)" (HandoverKeys, first live), notes + account intact.
- [x] 2c ordering per epoch: a commit from epoch e goes in e's LOG (tail under `epoch_log_key(secret e)`, signed by
  the identity for the home site only, for an epoch whose secret it holds), carrying the info after it and the next
  epoch's secret in escrow; whoever makes an epoch makes its log (known new: no 30 s GET); a node catching up walks
  log → commit → next log, keeping EVERY epoch it passes; a words-joiner walks from the channel's pointer (`e/<L>` +
  `info`, after the commits from before epoch logs) opening each escrow with the words. The data key now signs only
  the channel's pointer and tables from before feeds. FIXED live: a joiner could not sign the log it joins at
  (EpochKeep now advances the newest mark; test); catch-up kept only the last epoch (now each). Live: S registers,
  T/U/V/W by words walk and join (epochs 1–5, earlier epochs recovered), S by PIN walks to epoch 5 with epoch 4's key;
  S removes U through epoch 2's log (adopted 2 rows, removal told), T follows to epoch 3; P (account from before
  epoch logs) unaffected. OPEN: S lacks epoch 1 (missed before the fix) until T's rows are sealed over upward.

## Messaging (owner 2026-09-28: Discord-style group chat first; then "we need private messaging first — the foundation")
- [x] C1 groups per space + a server that works for its maker: identity keeps MLS state/epochs per space (`space: None`
  = the account's, under its old keys; SPACES list; Forget clears all; tests); `mls` Rule { Account | Space } (a space
  admits nodes of any account by their owner-signed credential; `create_space` reuses the node's account credential;
  test); `keys.group(sp)` over one `logsOf` set shared with the account (space logs sealed with each epoch's own key,
  signed in the space); storage over a SCOPE (account | space: group members write, space tables sealed with its
  epochs, address key `identity::space_table_key`); `space.create/mine/tableOf/channel` (a channel = sub-space
  inheriting the server); `content` capability (authored item shape; author-only edits); Chat page (Discord layout).
  Live: server “Craft” made in 0.8 s (group, log, listed), #general, a message posted and there after a reload.
  Bugs fixed on the way: `tail`'s `space` option shadowed the capability; the account group passed an empty space id.
- [x] M private messaging (M1–M5 done) — `conversation` kinds: direct, group, mail (owner: broadcast/thread are NOT kinds —
  roles and relations compose them; reddit/facebook/twitter are social content, not messaging)
  - [x] M1 mls: key packages (secrets in the node's saved state; old states load), add → (commit, welcome), join a
    space from a welcome (space checked BEFORE joining: a wrong welcome cannot use up the key package). Test across
    two accounts.
  - [x] M2 directory: a person's public CARD (handle + a key package per node), a public tail under their account's data
    key, found from the DID alone (key log head: data + enc keys, `idlog_keys`); core public tails (in the clear, never
    flushed; test); own card listed in the directory before made. Account page "Your card". Live: "sam" published with
    1 node key, read back from the network. OPEN: someone else's missing card costs the 30 s GET.
  - [x] M3 inbox: `bag` contract (contracts-src/bag, 121 KB: unordered set at an address, admitted by 12 bits of work,
    union merge, over the cap the most work stays; tests); `identity::seal_to/open_with` = the ONE seal-to-public-key
    (escrow now uses it, same format); the account INBOX key from the data seed (every node has it, in the delegate);
    delegate `InboxKey`, `InboxOpen` (home only; test); core `inbox_address`, `seal_to`, `bag_add/bag_id/bag_payloads`;
    `index` capability (inbox: send to a DID, list mine); the card carries the inbox key and publishing makes the empty
    inbox (never a GET of a missing one).
  - [x] M4 `conversation` (kinds direct | group | mail; direct built): start = card → a two-person space, each of their
    nodes added by its key package, one welcome per node in their inbox, a "started" system item; accept = join from
    the welcome, list it, post "joined", renew this node's key package (one use each). Storage now opens a table on its
    own feed and merges other writers as they arrive (a writer not there yet is asked again every 30 s; `settled` for
    adopt) — no table waits on a person who has not written yet.
  - [x] M5 Chat page: "✉ Direct messages" (list, + New message by id), rooms for channels and conversations alike,
    handles from cards. Live: sam → pat: pat's node welcomed from the card; pat opens Chat, joins (epoch 1), sees
    "hi pat", replies "hi sam"; sam sees "joined" and "hi sam"; names shown as sam/pat.
  - [x] Apps separated (owner): Messages (✉, direct conversations, no member list) and Chat (servers only), both on the
    `room` component (one conversation's messages + composer); people shown as `handle#id` everywhere
    (`directory.shown`/`name`; owner: "user identification always show username#id"). Live: Messages lists
    pat#8r4orC, the conversation shows sam#EAsepm / pat#8r4orC, a message sent from it; Account "Published as sam#EAsepm".
  - OPEN: a space's group (a server, a conversation) is not carried by HandoverKeys: the next delegate build loses it
    (this build change lost S's server "Craft"). Next to fix, before more spaces are relied on.
- [x] C3 invites (codes, join request, a member adds: live S→code→P admitted by S's open Chat), C5 → REPLACED (owner 09-28): one member per DID in a space, its keys the account's (devices only sign in) (C4 roles/moderation: done, plan step 5)
- OPEN: a space's group state is not carried by HandoverKeys yet (the next delegate build loses space groups).
- OWNER ASKED (published size): manifest 54 KB lists every piece of every package; plan: one hash per package (pieces
  derived), split per page. Not done yet.
- [x] Mac-style top bar for every app (owner): the header draws the app's MENU from `ctx.actions[route]` — sub-page links
  (`{ label, href, on }`), actions, ending actions at the right (`end`: Log out); the loader routes a page by its longest
  route prefix and gives the rest as `ctx.sub` (`#/account/nodes`); loader v14. Account split into Card, Nodes,
  Security, Storage, Apps, Recovery (only the open one runs). Live: bar "⌂ Account Card Nodes Security Storage Apps
  Recovery … Log out", each sub-page alone.

## Plan (owner 2026-09-28 "continue with the fixes and implementation")
1. [x] spaces carried across delegate builds: `HandoverSpaces` (each space's state + epoch secrets; test); the page asks
   earlier builds through ONE helper (`askPrior`: handover, keys, spaces). LIVE CHECK PENDING: needs a later delegate
   build with this one as the prior (this build lost the spaces made before it, once more: "Craft", sam↔pat).
2. [x] every account gets a card at registration (and each node joining with the words adds itself); 4 key packages
   per node, one picked at random per conversation, a fresh set on accepting (older secrets kept). Live: U registered
   → card by itself; sam and pat each started a conversation with U while U was away; U opened Messages → joined both.
3. [x] manifest split: the root names each package by kind + sha256 only, and each page's needs; each package's entry
   (its pieces) is its own file of the site `p/<sha16>.json`, read only when needed, the page's asked at once; publish
   skips a package whose hash is already live. 54 KB → 8.2 KB. (Derived piece addresses were NOT possible: the loader
   fetches pieces over the node's web path, whose addresses hash their content.) Measured: needs are 39–40 of 40 per
   page — login pulls the whole keys/storage graph — so today's gain is the 7× smaller manifest and parallel entry
   reads, not fewer bytes per page. Loader v15. Live: messages, notes, chat, account/storage load.
4. [x] server invites by id (Chat's top bar: Invite; `conversation.invite` = the same `welcome` as a direct
   conversation). A space's HISTORY: each epoch log's `open` row carries the epoch before's secret, so a joiner walks
   back and keeps every earlier epoch (`logsOf.history`) — without it U joined "Crafters" and saw no channels (written
   at epoch 0, before U). Live: S made "Guild", posted, invited U; U kept 1 earlier epoch, saw #general + S's
   message, replied; S saw the reply. (Crafters, made before the fix, stays unreadable to U: dev data.)
   UI with it (owner): theme `loading(label)` placeholder — the loader's per component, rooms/channel lists/inbox
   check their own, "start of" only once every feed was tried (`content.settled`); "page ready" in the trace, not the
   footer; welcome page (Craftec · Craft The Future, one stop centre for everything Freenet; apps' `about` in the
   manifest); the app SHELL — the window never scrolls, header and footer fixed, body scrolls, full width;
   home's apps centred; footer one line. Loader v16.
   People by `name#abc123` (`conversation.person`): matched among the people this account knows (its conversations,
   its servers' members); a stranger needs the full id (a 6-character prefix locates no card). Invite and New message
   take either. Live: Google#H33CU9, #8r4orC, pat#8r4orC resolved; nobody#ZZZZZZ refused.
5. [x] roles and moderation (`roles`, `moderation` packages). A space's id is sha-256(owner, nonce): the owner is
   proven, not claimed (servers from before have none: nobody holds rights there — dev data). Acts (`grant`, `remove`,
   `hide`) in the space's `acts` table, replayed by (at, id), each counted only if its signer's role allowed it then;
   a row's signer is its feed's writer node → account (group credentials; removed nodes stay attributed). Owner: all;
   admin: invite, channels, hide, remove members; member: post, invite. Chat: roles in the member list, Make admin /
   member, Remove (their nodes out: one commit each), channel add/delete gated, a message's Delete / Remove. Content's
   author = the row's writer (never the claimed `by`). A removed node sees "You were removed". Live (Anvil): S owner,
   U + P invited; P (member) had no channel controls; S made U admin; U added #news, hid P's "spam", removed P, posted;
   S saw all of it; P saw the removal. Ordering by the signer's claimed time: witnessed ordering is the documented
   later step (ARCHITECTURE §5 Ordering).
6. [x] mail (`conversation.mail`, the Mail page /mail: Inbox · Sent · Compose; Reply). A mail lives in its SENDER's
   public tail `mail` (their account's data key: only they write it — who sent it is whose tail it is in, never what it
   says), sealed to each recipient's inbox key; a pointer {from, key} in each recipient's inbox; the recipient opens
   and keeps it in `mailbox` (private; the sender may later drop old rows). `directory.publicOf(did, name)`: any
   public tail of a person (the card is one). Live: P mailed S and U (S typed as sam#EAsepm); S read it and replied;
   P got the reply.
7. [x] Stale sites. MEASURED on the owner's node (7509, site B8Y3…): a GET answers from the node's copy; a GET that
   subscribes answered in 3 ms from the old copy and changed nothing; and after it, a real new version published via
   B (v68) had not reached the node 5 min later. So following does not keep a node current (why: unknown — needs
   per-hop traces from both nodes). Fixed by RELAY (`publish-craftworks relay <from> <to> <site>…`: the site's
   contract + signed state from B, PUT into the node — the contract checks the signature): 7509 now serves the
   current 9.6 KB manifest (all six pages) and its package entries. The page side: the loader follows both sites on
   every load and re-reads the node's manifest every minute and on focus; a newer one → "A newer version is ready ·
   Reload" (live: 39 s after a publish to the private node). "Get the newest" in the trace's Stack tab. Loader v20.
   OPEN: a node the network never updates stays stale until a relay — publish.sh could relay to the owner's node
   after each publish (owner's say).

## One member per DID in a space (owner 2026-09-28: "a DID is the member; a device only signs in")
- [x] P1 identity: `SpaceMember` — the DID's member key (derived from the data seed: the same on every device), its
      credential signed by the DATA key (checked against the DID's key log by anyone), and Sign allows that key (a
      space's feed is the DID's). Tests.
- [x] P2 mls: a member from (seed, credential); key packages and their secrets exportable (shared by the account's
      devices); create/join/load a space as the DID. Tests.
- [x] P3 pages: `keys.group` state + key packages in the account table `spacekeys` (any device loads the newest; the
      epoch log's order settles two devices); storage's space scope writes as the DID; `roles` maps writer → DID
      verified against the key log (closes: a credential's DID was never checked); card `kp` per DID; one welcome.
- [x] P4 live (Kiln, test v85, new identity delegate): U's card republished with the DID's key packages on load; S
      made Kiln ("made the space's group: epoch 0"), invited U (one welcome); U joined at epoch 1 as its DID, kept 1
      earlier epoch, read S's message, replied; S read the reply. Members: one per DID. (Multi-device not exercised:
      one node per test account; the shared state path is the one every device takes.)
- [x] P5 removing a device refreshes the DID's member in each space (fbc9c20: `keys.remove` → each space's `g.refresh()`).

## People and group conversations (owner 2026-09-28)
- [x] `edge.people`: follow · friend · asked · declined · hide · block (one table, one mechanism). Friend requests via the
      inbox (both asked, or accepted → friends both sides). Block: welcomes, mail, requests refused; hide/block: their
      items unseen (content filters).
- [x] roles: remove (back by invite/code, which clears it) vs ban (never, until unban); invites record `added`.
- [x] `person` menu from any name (rooms, Chat members): Message (reuses the DM; opens `#/messages/<id>`), friend,
      follow, hide, block; in a space by role: role selector (owner), Remove, Ban/Unban.
- [x] Messages: group conversations (`conversation.group`, kind "group"; several people in New message), friend requests
      at the top. Live: S → pat's menu, Message opened the DM; S made "Trio" with U and P (both joined, U posted);
      P accepted S's friend request; U hid S in Kiln (3 → 2 messages).
- [x] Contacts app (Home): the one `people-list` component (requests, friends, following, hidden, blocked; names open
      `person`) + Find by name#id/id. Messages stays conversations only (owner). Mail names open `person`.
      Friends: unfriend clears both sides (a notice); a request counts if newer than its last answer (`answered`, stamped
      at what it answers), a yes if newer than the ask; inbox items read in the order made. Live (test v93): S unfriended
      P, asked again (S: "requests you sent"), P accepted → friends on both sides.

## Managed account key (owner 2026-09-28: WAX-style; no always-on server)
- [x] Measured: a passkey for rp `localhost` (Edge → iCloud Keychain) has PRF, gives the same secret in Edge and Safari,
      and syncs to the owner's iPhone. `127.0.0.1` is not a relying party. The app iframe cannot use WebAuthn (no
      publickey-credentials-* grant; opaque origin). Email OTP/magic link needs an always-on service: not taken.
- [x] Upstream: freenet/freenet-core#5764 filed (shell-brokered passkeys, PRF bound to the contract). Implementation
      pushed to onlyabrak/freenet-core:feat/shell-passkey-5764 (bridge + host-owned bar + binding; unit test 17 checks,
      mutation-verified; Playwright: bridge reachable in all 3 engines, bound PRF in chromium; 59 passed locally, 2
      webkit failures identical on main). The repo auto-closes feature PRs without an approved issue: OPEN THE PR when
      #5764 is approved. Worktree: jobs tmp fc-passkey (delete after the PR).
- [ ] Our side: the account key sealed on the network, opened by words / passphrase now, by the passkey PRF when the
      shell supports it; PIN for daily use; passkey step-up for account acts.

## Two devices, one account (2026-09-29) — measured on a private 3-node network (A gateway, B, C; same binary)
- [x] Words login on a second device: the same account. Mail: one copy on each device. DM from Y: both devices join
      once, no duplicate.
- [x] FIXED: a tail sealed under an epoch this node had no key for yet (a device joined while the page was open) was
      never retried — `craftworks:keys` (identity, on each epoch kept) re-opens it. Notes B→A: missing → live in 3 s.
- [x] FIXED: a space's feed was the DID's, written by both devices → lost writes both ways (measured). Now each
      device writes its own feed; the card lists the devices' credentials (`directory.devices`, key-log checked);
      space writers = every member DID's devices; roles map device → DID. Live: B→A and A→B immediate, Y saw both
      (one after its 30 s re-read), both attributed to X. Messages written under the old DID-wide feed (test
      servers Kiln, Anvil) are no longer read: dev data.
- [x] The identity's `SpaceMember.writer` (DID-wide feed key) dropped (901e47f).
- [x] A space table open before a member's device first writes: now re-gathered on the member's card change (item 4).

## Queue 1–4 (owner 2026-09-29: "Proceed with 1-4")
- [x] 1a unread + notifications (`activity`): read marks in the account table `reads`; counts on Messages, Chat
      channels + rail, Home icons (the manifest's `counts`); a shell notification for a new message not on screen
      (tag = its route; a click opens it). `conversation.channels(server)`: one home for a server's channels (Chat
      uses it). Live (two-node private net): Home badge 1→2, notification in 3 s with the DM's route, list badge 2→0
      on opening, Home cleared.
- [x] 1b replies (`re`, a quote), reactions (their own rows keyed item+emoji+author, gathered onto the item),
      @mentions (suggested while typing; a message mentioning you stands out). Live X↔Y: quote, 👍 chip, mention highlighted.
- [x] 1c edit (inline, "(edited)"); the newest 60 shown, earlier on asking. FIXED on the way: an end-aligned grid
      made the top of a long room unreachable (flex column + margin-top:auto). Live: 60 of 71 → 71, from the top.
- [x] 2a recovery by passphrase (`recovery`; `account::passphrase_seal`: Argon2id 64 MiB ×3, XChaCha20-Poly1305, DID
      as associated data) in the account's public tail `recovery`; set in Account → Security (the words once); login
      "Use a passphrase" (id + passphrase → the words' entropy → auth.join). New words drop the copy. Passkey: a second
      copy sealed with its PRF once #5764 lands. Live: set 1.2 s; wrong passphrase refused; new device B logged in as
      Z in 2 s and read Z's note.
- [x] 2b removing a device refreshes the DID's member in every space: after an account `remove`, the open tails move
      to the newest epoch (`storage.sealNewest`), the card is republished, and every space's group commits an MLS
      update (`Account::update`, test `a_members_update_leaves_a_stale_copy_behind`). Space writes catch up with a fresh
      epoch-log read and `sealNewest` before sealing. Live (private net A/B/C): Y's DM after A removed B → A sees it,
      B does not; Y sealed with epoch 2.
      Recovery copy moved from its own public tail to the card row `recovery`. (Rows missing from the separate `recovery`
      public tail on other nodes: measured 09-29, not reproduced — see Housekeeping.)
- [x] 3 social content (`posts`; page BOARD since owner 09-29 "Reddit style", below; "Posts" in the person menu): posts,
      comments and votes are `content` in the AUTHOR's public tail `posts` (content's public container: the tail's owner
      is the author); a vote = reaction ▲/▼ with `item` = the post's ref `<did>/<id>`; a comment/vote on another's post
      drops `{from}` in the post's public pointer bag (`index.point`, made at post time), resolved by the reader. Feed =
      own + followed tails. Live (private net): post 0.8 s; Y followed → feed at once; Y's vote + comment via UI; A (not
      following Y) found both through the bag (score 1, 1 comment).
- [x] BOARD (owner 2026-09-29: Social renamed Board, Reddit-style). Posts have a title and a BOARD (`b/<name>`, content
      `in`); submitting drops `{from}` in the board's pointer bag (`board:<name>`), so a board lists posts of people
      the reader never followed. Home = follows + own + joined boards (joined = pins `board:<name>`). Sort Hot (Reddit's
      log-score + time) / New / Top. Post page `#/board/p/<ref>`: comment TREE (a comment's `re` = parent, `in` = post),
      votes on comments, fold, reply; side panel = the post's board (Join, Create post). Live (17573, S and P): S
      submitted to a new board (0.8 s); P found it through the board's bag (1.3 s), joined, voted, commented, replied
      nested; S saw the tree and score 1.
- [x] SPACE = MESSAGES + BOARD + NOTES (owner 2026-09-29: "they are literally the same spaces"; "space have multiple
      capabilities composed in it"; "each account has personal space"). The ownerless b/name boards are gone: a BOARD is
      a space's (`space.board(sp)`, table `board` in the space: its members write, its roles and moderation apply, a
      moderator's Remove hides). Every space has one — server, group, direct. A space's NOTES: its table `notes`
      (`#/notes/s/<id>`; pins and labels stay the person's, ref `notes:<space>/<key>`). The PERSONAL space (the account):
      Messages = your conversations, Board = your profile (public tail `posts`, what followers see), Notes = your notes.
      SPACE APPS (owner: "it is apps for that space, like Teams"): `space-apps` component (shared) — ONE dropdown in the
      top bar of every page on a space, `<space> · <app> ▾` (owner: switching is a suite's move, kept out of the way),
      listing the space's apps and, for owner/admins, "Add or remove apps…" (a dialog). Which apps a space has is
      governance: an `app` act ({ app, on }) in the space's acts, counted if the signer may `apps` (owner, admin);
      `roles.apps()` = Messages + those on (a space nobody changed has Board and Notes). A space without Board is left
      off Board Home; without Notes, its notes page says so. Header: `menu` action kind (links, and actions as buttons —
      a `#` link is the loader's). Live (17573): S (owner) removed Notes → S's and P's (member, no manage entry) menus
      showed Messages · Board; the notes page said it has none; S added it back. New board on Board = a new server (with #general, so Chat shows it). Live (17573): S made a board, posted,
      invited; P joined by code on Board, commented; S (owner) removed it; Chat shows the same server; P's note in the
      server's notes seen by S, not in P's own notes; every top bar shows the three places; panel 2 members.
      OPEN: an old S↔P direct conversation (from before per-device feeds) opens with no feeds on P — old test data.
- [x] 4 upkeep. NEW WRITERS: an open table's writers were fixed at open and `directory.devices` cached per page, so a
      member's new device (or a new member) was never seen without a reload. Now `directory.onDevices(did)` (the
      member's card followed) and the group moving (`craftworks:keys`) re-gather writers into every open table; the
      account scope follows its directory. An absent catalog is polled ONCE per catalog (5 s, 10 s, 20 s, then 30 s).
      Live: V's new device (passphrase) wrote in the DM; Y's open page had it without a reload.
      PRUNE: key-package batch ids carry their time; a batch retired (the next one made) over a week ago is dropped
      (live: 10-day-retired dropped, just-retired kept). Mail ids carry their time; the sender's sealed public copies
      older than 30 days are dropped after each send (live: 40-day row dropped, recent kept).

## Spaces rail (owner 2026-09-29, agreed shape; ARCHITECTURE §1)
- [x] R1 rail: Personal (default) · Discover · shared spaces · create/join; the manifest declares each app's views
      (personal / shared / public) and every Home composes from them; each space's Home lists its apps; shared-space
      settings (members, roles, invites, bans, apps) on its Home; routes `#/s/<id>/<app>`; folds on phones
- [x] R2 apps scoped to the space selected: Chat (channels only; its server rail gone), Board (CONFINED: a shared
      space's board = its own posts only; personal = your own posts only, your profile — no aggregate feed, no "Your
      boards"; following keeps a person in Contacts, their profile one click away), Notes; the space-apps dropdown and
      cross-app links gone
- [x] R3 Messages personal only: direct and group conversations without roles, moderation or owner; no Board or
      Notes on conversations
      DONE 09-29 (R1–R3 together: the rail made Chat's own rail and the dropdown throwaway). Loader v21: side slot
      (layout `side: ["rail"]`, a grid beside the body), `/s/<id>/…` sets `ctx.space` (`/s/<id>` = page `/space`).
      `rail` (Personal, shared spaces with unread, + make/join), `space-home` (apps: add/remove by owner/admin — Chat
      added makes #general —, members, Invite, Settings), header APP SWITCHER (owner: "the dropdown change of app on the
      header menu": a shared space's Home + the apps it uses; Personal: Home + personal-view apps). A NEW space has no
      apps (owner: "most basic home and settings, without chat even"): `roles.apps()` counts only `app` acts that turned
      one on — old test spaces need their apps re-added. Manifest `views` per app; personal Home lists personal-view apps.
      Board confined (`#/board` = your posts, `#/s/<id>/board` = the space's). Conversations: no moderation, no role menu
      (content `governed` only for servers). `space-apps` deleted. Live (17573, S): rail S A C F G K M2 M9 +; + made
      "Studio" with no apps; Add Chat → #general; Add Board; switcher Home · Chat · Board; Studio post on its board only;
      Makers switcher Home·Notes → Home·Notes·Chat·Board after adding; DM with P: no Remove on P's messages.
- [x] R2b Board's personal view gains FEED (owner: "app composes that in personal space view"): boards of every
      space you are in + profiles you follow; a shared view never crosses spaces, the personal view may (it is you).
      Done: `#/board/feed` (top bar Feed · Your posts · Create post); a space's post opens in its space (the rail follows).
      Live: Feed listed Studio's, Makers' and profile posts; a Studio post opened in Studio.
- [x] R4 per-app settings: Chat (channels, who may post), Board (rules, who may post), Notes (who may edit)
      A `config` act ({ app, key, value }) in the space's log, by who may `apps` (owner, admin); `roles.config()` and
      `roles.allows(app, did, key, at)` — AS IT WAS when the item was made (a change never hides what came before).
      Readers enforce: content leaves out a message/post by someone not allowed then (Chat's channels, Board's
      posts; comments and votes stay open to members); Notes leaves out such notes. Composers say so ("Only admins
      post here"; Notes' composer hidden). `app-settings` component (shared): a dialog of fields; Chat adds its
      channels (add, rename, delete) — the space's Settings lost its Channels tab. FIXED on the way: the header asked
      `login.session()` (opens the login dialog) — two stacked login dialogs when logged out; now `auth.check()`.
      Notes checked the space's apps before its log was read (race) — now awaits it. Live (17573): S set all three to
      admins, rules, added #news; P: chat composer "Only admins post here", board rules + no Create post, notes
      composer hidden, P's earlier note/post still shown; reverted.
- (after R2) Feed: a personal-space lens over the boards of the spaces you are in (Reddit's Home).
- [x] P1 PUBLIC READ per app (Board first): Board settings "Who may read" (owner only: `config` read, counted only
      for the owner). Public posts go to the space's `pub-board` table — written in the clear (storage: a space table
      named `pub-…` is unsealed, still signed in the space: only members write); members read both boards as one room
      (`posts.boardRoom`: a post goes where the board reads now; a comment/vote beside its post), so earlier posts stay
      members-only. The space's governance goes public with it: acts in `pub-acts` (read by roles with the sealed ones,
      one per key); `r.publish()` (owner) copies the counted acts and a `member` act per member (the ROSTER). From
      OUTSIDE (`roles.ofPublic(desc)`): writers found from the owner (the id proves them) + the roster, each DID's
      devices from its card, their `pub-acts` and `pub-board` tails read by address (`storage.readOnly`: no catalog, no
      keys); content's `outside` container; outsiders cannot post or vote. Live (17573): Studio public → P (not a
      member) read "Public hello" in 2 s, not the members-only posts, post refused; Makers public → P (member) posted
      public → an outside view counted P as member and listed P's post.
- [x] P2 DISCOVER: 🧭 second on the rail (`#/discover`, loader v22: `ctx.space` "discover"); its Home (space-home)
      lists the apps with a public view and the public spaces; header switcher: Discover · Home + public-view apps.
      Public spaces list themselves (`index.listSpace`: one public bag "discover:spaces", the space's description) when
      the owner makes the board public; readers keep one per id, each proved by its id (`space.owner`). Board's public
      view: `#/discover/board` (every public board, Hot/New/Top), `…/b/<id>` (one), `…/p/<ref>` (read-only: members
      comment and vote). Live (17573): Studio + Makers listed; P saw both in Discover, the global feed with both public
      posts, a post read-only.
- [x] P3 OPEN JOIN: the space's own setting `config` space/join ("invite" | "open"; owner, admins — on its Home). An
      open space's join requests go in the bag its id names (no code); a member who may invite welcomes them
      (`conversation.admit`), recorded `admitted` code "open" — counted only while the space was open. Discover shows
      Join on an open public space (read from its public acts), "Open in your space" once in. FIXED: the replay
      crashed on an open admission (no invite to count it on) — P's roles, so its board, failed to load. Live (17573):
      S opened Studio; P joined from Discover; S's Studio Home admitted P; P: Studio on the rail, 2 members, its
      public + members-only posts, Create post.
- [x] P4 MODERATION LISTS (Discover's only moderation: nobody owns it). A person's list = their public tail `modlist`
      (only their account writes it), entries `person:<did>` | `post:<ref>` | `space:<id>`. Each reader applies their
      own and those of whom they chose (edge relation `modlist`: person menu "Use their moderation list"). Discover's
      Board and public-space list leave out what any applied list flags; "Flag post" / "Flag author" on Discover posts;
      Discover's Home shows your list's size and whose lists you apply. Live (17573): P flagged S's public post → gone
      for P; S applied P's list → gone for S too; S un-applied.
- [x] Discover's Home = app tiles only, like every Home (owner: "home for discover is aggregate for all apps"). The
      public-spaces directory is Board's public view (side panel, Join); moderation lists are the person's settings:
      Account → Moderation (your entries with Remove, the lists you apply with Stop applying).
- [x] PERSONAL BOARD AUDIENCE PER POST (owner: "perhaps that is per post instead"): Create post on your profile asks
      "Who sees it": 🌐 Everyone (the public tail `posts`) or 🔒 Only you (sealed account table `journal`); your
      profile room is both as one (`posts.profileRoom`), a comment/vote on a private post stays in the journal (no
      pointer). Live (17573): P posted one of each + a private comment; P's board showed both (🔒 marked); P's public
      tail held neither the private post nor its comment; S saw only the public one.
- [x] ACCESS AS INHERITED POLICIES (owner: "like RLS in access control, a setting that is inherited"). `policy` acts
      { path, action, who } in the space's log (by who may `apps`; `read` owner-only), actions read/post/comment/vote/
      edit/join, who anyone/members/admins/owner/nobody/inherit; the effective policy walks the path (`chat/<channel>`
      → `chat` → space "") to the default (members); time-aware. `roles.allows(action, did, path, at)` is the one check:
      content (a message/post → post, comment → comment, reaction → vote), notes (edit), board (read/post/comment/vote),
      joining (join: anyone = open). Old `config` settings replay as policies — their defaults as INHERIT (a first cut
      made them explicit "members" overrides that beat a space-level policy: found by the test). One dialog
      (`app-settings` = Permissions): space Home → Permissions (join, post, comment, vote, edit); Chat settings (post +
      each channel's own); Board settings (read, post, comment, vote, rules); Notes settings (edit). Live (17573):
      Makers space post=admins → Chat and Board inherit; #news override members → P posts in #news, not #general
      ("Only admins post here"), not on the board, still comments; reverted.
- [x] CHAT'S PUBLIC VIEW = a directory (owner: chat public/discover before contacts; content stays members'): an OPEN
      space (join: anyone) is public — its acts published (who is in, how to join) and listed in Discover; `#/discover/
      chat` lists open spaces with Chat (name#id, members, apps; Join / Open). Board's Discover list = public boards
      only. Live (17573): Studio + Makers open → both in the directory; Board's list the public boards.
- [x] Housekeeping: PUBLIC-TAIL ROW LOSS measured (private 2-node net, X on A writes, Y on B reads): a new tail's
      3 rows seen by Y at once; a later row pushed within 8 s; a card row read; and a tail Y opened BEFORE it existed
      got X's rows by push in 3–9 s. NOT reproduced (the earlier recovery-tail loss was on older code); mail's public
      tail uses the same path. Found + fixed: a tail opened absent stayed `absent` after rows were pushed (took()).
- Housekeeping: dropping `SpaceMember.writer` = an identity.wasm change (NOT the frozen signer): each device re-logs
  via the handover from the prior build (HandoverSpaces never live-checked) — bundle it with the next real identity
  delegate change (owner told 09-29).
- [x] UPKEEP on every page (`upkeep`, started by the header): welcomes accepted + askers admitted every 30 s from any
      page (was only Chat / a space's Home — a joiner on Discover never finished joining). Live: newbie joined Makers
      from Discover; S on Home only let them in; Makers on newbie's rail 3 s later, directory "Open".
- [x] NO PAGE OPEN AT ALL (owner "go ahead" 09-29) — built, live on private 0.2.139 nodes, and PUBLISHED 09-30: owner
      said upgrade both → owner's node (launchd ec.craft.freenet-node, ~/.local/bin/freenet; old kept as
      freenet-0.2.138.bak) and B (freenet-blob.service, /usr/local/bin/freenet; old kept as freenet-0.2.138.bak) on
      0.2.139, each restarted once; 17573 on 0.2.139 with its own webapp cache. Published: 17573 craftworks-test v151,
      craftworks v116, craftworks-alt v86; B site v112 (178/180 pieces). Owner's node serves the new manifest. Each
      person answers the node's "run in the background" card once, and logs in once (the delegate's handover).
      History: step 1 DONE (901e47f) — identity on freenet-stdlib 0.12.1, manifest
      NodeStarted + Background + wakeup `upkeep` 60 s, SpaceMember.writer dropped; handover live across 2 builds incl.
      spaces (first live check of HandoverSpaces). Node 0.2.138 shows the Background consent card on first run ("run
      when installed / each start, tab closed") — so NOT published to the owner's sites until upkeep does real work.
      Slice 2a DONE: the delegate on WakeupFired subscribes + GETs the inbox; live on a v0.2.139 private node
      (binary in jobs tmp fn139, node net139 :17681): 1 → 4 wake-ups in 3 min with the app tab CLOSED, inbox read.
      NOTE: the consent card must be answered (no answer = nothing stored, asked again at next registration).
      [superseded by the replan below] 2b: accept welcomes in the delegate — open inbox items (key is here), MLS join (openmls into the delegate),
      write the account's `spaces` + `spacekeys` rows (tail prepare/sign/PUT from the delegate: GET/PUT/UPDATE are
      available to delegates). 2c: admit askers. Then publish (owner's node + B need ≥ 0.2.139).
      PORT P1 DONE: MLS builds for the delegate with NO browser imports — vendor/ patched mls-rs 0.56.0 (no forced
      getrandom "js", no wasm-bindgen dep) + mls-rs-core 0.27.0 (`time::set_clock`: the host's clock; the page registers
      Date.now in `mls::client`). Probe (create_group, custom getrandom): 415 KB, zero imports. mls tests 5/5, build.sh
      import gate ok. Next P2: delegate randomness (seed from the page + ratchet) and clock (page-handed time /
      wake-up count). Then P3 table reads, P4 table writes, P5 accept, P6 admit, P7 coexistence, P8 live + publish.
      PORT P2 DONE: `UpkeepWatch { inbox, seed, now }` — the page stirs upkeep's randomness POOL (ratcheted per draw,
      next pool stored before the draw is returned; nothing drawn before a stir) and sets its CLOCK (page time + 60 s
      per wake-up since). Live on net139: clock 1790695519 at hand-over → 1790695699 after 3 wake-ups vs real
      1790695687 (+12 s: wake-ups fire a little early; fine for MLS lifetimes). getrandom's custom hook (identity
      delegate build only, feature freenet-main-delegate) comes with MLS in P5.
      REPLANNED 09-29 (value first): ADMIT is the half that stalls (an asker waits for an inviter's page); ACCEPT is the
      joiner's own page, and the joiner is the one waiting with it open. So the delegate does ADMIT first. Admit needs:
      governance replay, the space's acts feeds read, the requests bag, the asker's card, MLS add + commit, the welcome
      sealed to the asker's inbox, an `admitted` act written. Each piece moves into Rust ONCE, used by page and delegate.
      PORT P3 DONE: GOVERNANCE in Rust — crate `gov` (the replay, policies, invites; pure, `now` from the caller), the
      page's roles.js calls it through the core (`Governance`); its own replay deleted. Unit tests 11 (a planted ban bug
      turns one red). DIFFERENTIAL vs the former JS replay (verbatim from HEAD, run twice = its settled answer): 8 seeds
      × 4000 random logs, ~400k rows, ~54k counted acts, ZERO differing fields. Two deliberate changes found by it: (1) a
      removal's named nodes are learned in one pass (JS: by row order until its next replay — same settled answer);
      (2) grant/remove/ban naming nobody no longer count (JS stored `undefined`; the page never writes them). Live on
      net139 (0.2.139): new space, app, open join, board post admins-only, invite code: every answer right, Home and
      Permissions dialog right, no console errors. Harness: jobs tmp gov-diff.py + gov-old.cjs + gov example `replay`.
      NOT on the owner's sites: publishing ships the new identity delegate (consent card) — held until the port lands.
      NEXT P4: table READS in Rust for the delegate (a space's acts: feeds of each writer, epoch keys, merge) — core
      `data::Open` + `feed::merge` driven by delegate messages. [SUPERSEDED: see P4 below — no table reads in the
      delegate: the page hands it a MANDATE per space.]
      P4 (design, 09-30): the delegate ADMITS from a MANDATE the page hands it each tick (per space: open?, live codes
      with uses left, bans, members, MLS state, name/kind/governance) — no space-table reads in the delegate. Its own
      admissions are kept in its secrets (dedupe, uses) and written as `admitted` acts by the next page. Staleness
      accepted: a ban by another admin while every page is closed can still be admitted until a page runs; a removal
      fixes it. Delegate I/O per admission: GET the requests bag; GET the asker's key log (→ data key) and card (key
      package, inbox) — node 0.2.139 fetches unseen contracts for a delegate (#5542, checked in v0.2.139 source); MLS
      add; UPDATE the epoch log (commit), PUT the next epoch's log ("open"); seal the welcome to the asker's inbox.
      P4a DONE: `data` is its own crate (core re-exports it) and free of freenet-stdlib: the SDK moved the pure ids
      (register_params, block_state/_of_state) into contract-keys (sdk PR #577, merged f079914; wire re-exports; its
      one-writer control moved with it); craftworks pinned to f079914. Core builds the stdlib container when it sends.
      The identity delegate now links data + mls-rs + the getrandom hook (upkeep's pool) and passes the import gate.
      Live on net139: new space (PUT), acts + a note (UPDATEs), read back after reload, no console errors.
      P4b-P7 DONE (09-30) — ADMIT WITH NO PAGE OPEN, LIVE: the delegate's entry is its own crate `delegate/` (built as
      identity.wasm, 1.17 MB, imports only the node's 3 secret functions); identity a library; mls page bindings behind
      `page`, account's PUT builders behind `puts`, bag/idlog readers without stdlib (both contracts rebuild
      byte-identical). identity holds upkeep's records (codes, mandate, admissions, member, epoch helpers,
      `invite_address`/`inbox_address` — ONE home; index.js/core use them; Node-SHA256 known answer pinned). The engine
      `delegate/src/upkeep.rs`: a round per wake-up when no page handed the mandate over for 2 wake-ups — request bags →
      key log → card → MLS add → commit into epoch e's log (taken: stop) → next epoch's log → welcome sealed to their
      inbox → recorded. Tests: 3 (a whole round against the real pieces: the asker's own member JOINS from the welcome;
      banned/page-present/expired; commit position taken) — two planted bugs each turn one red. Page: upkeep absorbs
      first (adopts the delegate's newer group, writes `admitted` acts at their time, acks), then admits, then hands the
      mandate over; a mandate older than the delegate's group is refused (stale) — no epoch rolled back.
      LIVE (two 0.2.139 private nodes, A gateway net139 :17681 + B net139b :17682): A's page CLOSED; a new person on B
      asked to join open space Gov 323 → joined after 42 s. A's delegate said "admitted (epoch 1)" (wake-up 5); A's page
      reopened: group epoch 1 adopted, ONE `admitted` act (code open, the delegate's time), members owner + new member
      on both nodes.
      KNOWN LIMITS: [per-member since 09-30, see below] a ban made while every inviter page is closed is not seen until a page hands a new mandate over;
      ACCEPT on the joiner's side stays page-side (the joiner is the one with a page open).
      BANS HOLD (09-30): moderation.enforce() on every upkeep tick of someone who may remove — anyone banned still in the
      group (admitted late by the delegate) taken out. Live: ban act alone → next tick: epoch 1→2, 2→1 members.
      JOIN STATUS (09-30, owner: "left as Join and that is confusing"): component `join-button` (Join → Requested ✓,
      when, what happens next → Open), used by Board's and Chat's Discover views; requests kept in the account's table
      `asks` (every device; gone once in); the rail's code form lists requests by code still waiting. Live on B:
      Requested survived a reload, turned Open by itself when A's delegate admitted (A's page closed).
      CONSOLE 404s FIXED (09-30): pieces 404'd because my test nodes shared the per-user webapp cache
      (~/Library/Caches/The-Freenet-Project-Inc.freenet/webapp_cache, 64 MiB LRU, per-process locks): cross-process
      sweeps left `.hash` markers with missing/empty dirs → the node never re-unpacks → 404 forever. Test nodes now run
      with FREENET_WEBAPP_CACHE_DIR per node; 6 broken shared entries repaired (marker removed → re-unpack). 544/544
      pieces served, no console errors. 17573 still on the shared cache (owner uses it: restart asked). Upstream: the
      node trusts the marker without checking the dir (report only with the owner's say + traces).
      PER MEMBER (09-30): a household shares a node — mandate, admissions, moved groups, stale, said and the page tick are
      each member's (the session's); a wake-up runs the first member whose page is away. Tests 4 (+ shared node: both
      pages open → nothing; one away → only theirs; a planted "ignore the tick" bug turns two red). Welcomes name the
      request they answer (`code`); accepting one clears that request only (older welcomes: every code request). Live:
      B asked by a one-use code with A's page closed — listed as waiting across a reload, joined, the welcome named
      the code, the waiting line gone.
      NEXT: publish — needs the owner's node and B on ≥ 0.2.139 (the owner's call) and the Background grant on each.
- [x] HOMES ALIKE: `app-icons` (one tile: icon, name, pill, pin or "+ Add") for the personal Home, a space's Home and
      Discover's; a space's Chat pill = its unread. Live: newbie saw Chat "1" on Makers' Home, matching the rail.
- [x] Discover's Contacts view: people who chose to be shown (339afd9). NO public Chat (owner 09-29: Discord has none; its
  Discovery is a directory — Discover's Home lists public spaces with Join). A Discord-style preview channel would be a
  Chat setting later if wanted.
- (parked, owner 09-29) Blog: a lens over profile posts.
- (later, owner 09-29) TENANTS: a tenant = a top-level space holding spaces (sub-spaces inherit its members and admins;
  policies: who creates spaces, apps allowed, guests). Personal tenant = today's personal space; business tenants
  onboard companies. Rail gets a tenant switcher. Open: company-issued (managed) identities vs own accounts; what a
  leaver's content leaves behind. R1 builds the rail tenant-shaped (Personal first).

## Files and media (owner 2026-09-30: next after joining; then Reads, then Lifecycle) — ARCHITECTURE §6
Design (owner 09-30: RLNC, not RS): encrypt-then-code; 256 KiB chunks; generations of 16, 24 fragments (16
systematic + 8 coded, GF(2^8), coefficients in each fragment); sealed contracts at key-derived addresses; an index of
fragment hashes checked against the reference `{ key, index hash, size, name, type }`. Homomorphic checks (Pedersen)
come with keepers as a new codec version.
- [x] F1 core: crate `files` (pure, builds for wasm): adaptive chunks (size/16 in 16–256 KiB), XChaCha per chunk,
      systematic RLNC over GF(2^8) (16 per generation, 8 coded, `mint` for more, coefficients in each fragment), content
      keys (public: content alone; else + the space's salt), key-derived addresses, the index as a tree (leaves of 192
      generations, inner levels of 7000: no size limit), `Decoder` (checked against the index, incremental elimination),
      `read_chunk` (a seek). Tests 11 (any 16 of 24 in the worst order, 15 not enough, a minted replacement, forged
      fragment/index/key refused, redundant recognised, one chunk alone, same content+space = same file (dedup,
      resume), another space/public differ, a short last generation from coded fragments only, an inner index level,
      pieces fit a sealed contract); planted bugs (no hash check; coded = a copy) turn 1 and 3 red.
- [x] F2 capability `files` (page) + core bindings: put (content hash in 4 MiB slices, key from the space's salt or
      public, a generation at a time: 24 fragments at once, a fragment not stored replaced by a minted one, progress in
      the account's `uploads` → resume, index last), get / stream (a generation raced: every listed fragment at once,
      decoded on the first 16 valid), chunk (a seek), inline ≤ 64 KiB; `core.take_got` so fragments never pile up in
      the core. LIVE on 17573 (one node): 20 MiB (81 chunks, 6 generations) up 6.4 s, down 0.25 s, same SHA-256, chunk
      21 exact, inline round-trips. TWO NODES (fx gateway :17691 + fy :17692, 0.2.139, own webapp caches, a rehearsal
      site EckhKs… via PUBLISH_KEY_SEED — a fresh node's signer holds no site key): up on X 49.5 s, down on Y 0.7 s,
      same SHA-256, a seek on Y 8 ms; no console errors. Y's speed likely = fragments already propagated to it by X's
      PUTs (its only peer): correctness across nodes proven, network fetch time not measured.
- [x] F3 attachments: component `attachments` (📎 picker: sent as picked with progress, the item waits; an image's WebP
      thumbnail ≤ 320 px made here and kept in the reference; show: images by thumbnail → full in a dialog, other files
      name · size · Download, video Play); `content` items carry `files`; wired into the room (Chat, Messages), Board
      posts (public where the post is public) and Mail (sealed in the mail). LIVE on 17573: a 43 KB PNG on a profile
      post (inline, thumbnail, full view), a 300 KB file in a Chat channel (coded; downloaded byte-identical), a mail to
      self with a 300 KB file shown in Sent; no console errors.
- [x] F4a VIDEOS app, the basic (owner 09-30: name "Videos"; basic first, commercial packaging later): upload (file
      as is + poster + duration), a space's/your list, watch page streaming MP4 by byte range (MSE + mp4box.js from the
      archived craftworks-video.js), whole-file fallback. gov APPS += videos.
      Built as a LENS (owner: "maybe it is content kind?", "refer handcraft"): `kinds` = handcraft's layers (domain
      derived ← kind with its fields ← context = tags ← bundle later); a video is a `posts` item of a video-domain kind
      (video, movie, episode, music-video, short) with `meta`; Videos lists that domain, Board the posts. Channel-first
      (owner: YouTube/TikTok have no spaces; spaces are a side effect). Likes = the post vote; subscribe = follow edge.
      17573: 5.3 MB 720p H.264 uploaded as a Movie (year 2026), feed card with poster + 0:20, watch STREAMS by range
      (mode stream), seek to 15 s plays to the end, like ▲ 1, comment shown, 0 console errors.
- [x] FOLLOW is uniform (owner 09-30 "make it uniform, nothing new"): a follow names a SPACE — a person's DID is their
      personal space; a shared space's id with its public description in the edge (`people.about`). The feed (Board's
      and Videos') reads every followed space; Follow beside Join on a public space; Contacts lists followed spaces.
      fx/fy: B (not a member) followed A's public space → its post in B's feed in 5 s.
- [x] F4 VIDEO PIPELINE (owner 09-30: "full pipeline goes along", "encoding on the user node in the background with
      progress", "h264+h265 both is not efficient", "4K"): video-studio (Mediabunny 1.61.0 MPL-2.0, WebCodecs) →
      fragmented-MP4 renditions + manifest (fragment index, poster, scrub strip, subtitles); LEAN ladder = one
      efficient hardware family (AV1 if hw else HEVC) to the source (4K) + H.264 720/360 net; fast post + background
      pending (lease `encodes`, progress on the video, per-device capability); original released unless kept;
      adaptive player (MediaCapabilities family by screen reach, throughput switching, fragment seeks). Measured M4
      Max: VideoToolbox HW encoders = H.264/HEVC/ProRes/JPEG, NO AV1; Chrome 154: HEVC+AV1 4K decode smooth. 17573:
      4K 10 s clip → posted 12 s, ladder done 32 s, 24.7 MB total (source 26 MB, released), plays HEVC 2160p.
      Fixed on the way: a manifest inline in the item row overflowed it (now always coded, `inline: false`).
- [x] SUBTITLES as data (owner 09-30): attaching kind "subtitle" (`kinds.attaching`), posts.attach/attached/editItem,
      `subtitle-store` (of/add/update/remove, WebVTT⇄SRT), Videos composes tracks, SUBTITLES app (#/subtitles: yours,
      for/<item>, e/<ref> editor + export). Manifest subtitles migrated on the author's watch. 17573: migrated 2
      (manifest 0 left), edit saved + SRT export correct, paste-add "Español", 0 errors.
- [x] SUBTITLES BY VIDEO ID, kept anywhere (owner: "like drive … mapped to videos cross spaces by video id"; "read and
      loading is based on access control and privacy"): manifest `vid` (from the original's key: public global,
      private space-salted), subtitle `meta.for`, `items.attach(..., { place })`, `subs.of` = with-the-video ∪ the
      feed's places filtered by id. SETTINGS per content domain (`kinds.policyDomain`, legacy app-named fallback;
      owner: "posts→Board is just current implementation"). 17573: same id for the space copy; a team-kept and an
      own-kept track show on both copies. NOT measured: a non-member's view across two accounts (by construction).
- [x] AUDIO + sub-types (owner 09-30: "same for audio … lyric for song … podcast … video app handle various sub-type?"):
      `media` page = Videos + Audio by route; sub-type chips; studio audio path (AAC fragmented, cover + tags from the
      file via Mediabunny, id by files.keyOf); `kinds.attachLabel` (Subtitles / Lyrics / Transcript); timed text in sync
      for audio; speed for podcasts/audiobooks. 17573: tagged MP3 → prefilled, AAC 160 streamed, cover, lyrics lit at
      3 s and 8 s, click seeks; chips filter. ACCESS measured fx/fy: A sees both tracks, B (follows A, not in the private
      space) sees only the public one.
- [x] F4 video (old plan line): CMAF segments, renditions (AV1+Opus, H.264+AAC), remux (mp4box) or WebCodecs encode, MediaSource ABR,
      poster + scrub strip, subtitles. — 10-08: SUPERSEDED by "F4 VIDEO PIPELINE" above (built: fMP4 + manifest, lean
      ladder AV1|HEVC + H.264 720/360, WebCodecs/Mediabunny, adaptive player, poster + scrub, subtitles as data).
- [x] F5a DRIVE (owner 09-30: every uploaded file is in Drive; attach from Drive; choose any space's Drive):
      `drive-store` (a `drive` table per space, the account's included: rows = references + when, folder, from; every
      upload lists in yours and in its space's), the Drive app (personal + shared views, a chooser of every Drive,
      folders, upload into the folder open, open/download, Move, Remove from Drive; in-app dialogs, no browser
      prompts), the 📎 picker (From this device / From Drive with the same chooser), "Save to Drive" on a file someone
      shared; `gov` APPS gains "drive". LIVE on 17573: upload in Drive, New folder, Move into it, the chooser listing
      every space, attach from Your Drive into a space's chat with a device file, the device file listed in both Drives;
      no console errors.
- [ ] F5b ACCESS like traditional access control (owner 09-30: "fix the gaps … re-key in the background, queued,
      trigger based"). ARCHITECTURE §6 Access rewritten. Phases:
  - [x] R1 one owner of a file's key: `k/<id>` rows in the space's `files` table; refs carry `id` + `in`; readers
        resolve through the row. Drive-page uploads follow the space's read policy.
  - [x] R2 due rows re-keyed by any member's page (derived from the table: salt `n`, pub vs policy, adopted, no `h`);
        salt rotated when a removal is in the group; adopt on cross-space attach / Save to Drive; a post made private.
  - [x] R3 own uploads kept on removal (the removed page copies them into its own space); public copies carry the
        current key.
  - [ ] R4 the delegate works due rows on wake-up (no page open). Owner 10-05: "Build it fully" (told: ~1,850 lines of
        page logic to port, one identity change). PHASES (each: build, test, commit):
    - [x] (10-05, tests 2/2 + a cap mutant caught) R4a SPACE TABLE READER in the delegate (`delegate/src/table.rs`, a pure step machine like upkeep): writers =
          each member's DEVICE keys (key log → card `nodes` → credentials; a page writes a space under its member key);
          the writers bag (sealed with epoch 0's `bag-writers` key, AES-GCM) narrows whose catalogs are asked; each
          writer's catalog `x<id12>-tables` → table listed (blinded: `blind_name(space_table_key)`) → its feed tail →
          tree blocks (Sealed) → epoch keys (`identity::epoch_secret`) → `feed` merge → rows; `departed` caps. Tested
          against a scripted network with feeds written by the real data/feed crates. NOTE: identity.wasm 1.19→1.58 MB
          and its hash moves with these deps — NOTHING is published until R4e (packages/build holds the new one).
    - [x] (10-05: `delegate/src/write.rs`, `identity::upkeep_sign_space` through the page's fork guard, `data::prepare_rows`;
          test: first write lists bag+catalog then PUTs the feed, a version over another's row, flush past 32, guard; a
          listing mutant caught) R4b WRITER: this member's own feed of a table from the delegate (writers bag + catalog listing first when
          new), rows as feed versions, signed with `space_writer`, sealed with the newest epoch held.
    - [x] (10-05: `delegate/src/rekey.rs`; rank checked against the page's rankFor values; rotate waits for the group to
          move; control without a removal. KNOWN GAP: the page checks each credential's signer against the DID's key log,
          upkeep trusts the MLS roster) R4c DUE + ROTATE in Rust: `acts`/`pub-acts` replayed by `gov` → removals; the group without them; salt
          rotated (upkeep randomness); due rows as `file-keys.js`; the same rank/takeover hash as pages.
    - [x] (10-05: `delegate/src/recode.rs`; test: a 5 MiB file, 3 fragments lost, re-keyed salt 0→1, read whole under
          the new key, old pieces burned with the row's secret — old reference reads nothing; an old-key mutant caught.
          Left to a page: rows with no content hash, indexes deeper than one level) R4d RECODE: a generation per step (GET fragments → decode → encode under the new key → PUT pieces), index and
          root, row changed, old pieces burned; progress `p/<id>` shared with pages; a budget per wake-up.
    - [~] R4e WIRING + LIVE: wake-ups run re-key rounds after admissions (live: rounds read every space, say what is due).
          BLOCKED BY THE NODE (measured 10-05 on fx, node log): a delegate's PutContractRequest of a NEW contract is stored
          on its own node and broadcast only to interested peers — none for a new piece (BROADCAST_NO_TARGETS, giving
          up); every client GET (its own node's page too: no local interest) answers NotFound. Same on 0.2.140/141;
          freenet #5542 open. So the re-keyed rows pointed at pieces nobody could read (big-file3/4 on fx lost that way).
          NOW: `upkeep::NEW_CONTRACTS_REACH_THE_NETWORK = false` — upkeep writes only to contracts already there (the
          salt rotation into an existing feed); a file's new pieces, a new feed, a flush's blocks: left to a page, said
          ("left to a page — its new pieces would stay on this node"). Test + gate mutant. Live: big-file5 left to a page.
          Turn the const on when a delegate PUT reaches the network.
    - [x] (10-05) EARLIER BUILDS' UPKEEP RETIRED: every identity build stays registered and wakes every minute; a build
          the member left acted on its last mandate (live: an older build re-keyed big-file5 after the new one left it to
          a page). On a PIN login the page hands each earlier build (newest first) an Unlock + an EMPTY mandate, up to
          the first that does not hold the PIN (one wrong try at most; a silent build is passed over). Live fx: 7 builds
          retired. Builds from before the fresh start (other Request layout) are not in identity-history: not asked.
  - [x] R5 leaving a space removes the leaver's nodes from its group (a leave = a removal): gov `leave` act + `gone`
        set (test 12/12), moderation.enforce takes out gone DIDs' nodes (upkeep, every 30 s on an admin's page).
  - [x] R6 BURN old pieces at re-key: new `piece` contract (contracts-src/piece, 2 tests; wasm d48911c4…), first
        write names sha-256(burn secret); BURNED state for good; refs/rows carry `b`, rows keep secret `x`; old
        `sealed` files still read (no `b`). fx/fy: B read 300 KB (its node cached it), A removed B → re-key 27 s,
        old root BURNED on both nodes, B's old ref "not found", members read the new copy. Found + fixed: two salts
        made at once in one page (worker + upload) — creation serialized; secret kept in the row.
    Also fixed on the way: a removed member ignored welcomes to a space still listed (re-invite never worked); an
    inviter could reuse a spent key package from a stale card (table `keypacks`); ban/leave acts name nodes; any
    member (not only admins) takes gone members' nodes out of the group; per-row owner rank + takeover, progress in
    the space table. fx/fy: B rejoined, uploaded, left → own file copied in 12 s; A: B out, salt rotated.
    FIXED (was pre-existing): a space table read only the CURRENT group's devices, so all a departed member wrote
    vanished for everyone. Now the member taking their nodes out records where each feed stands (space table
    `departed`, before the commit) and readers count those feeds up to there. fx: B left RK2 → A's fresh page still
    sees B's file row (re-keyed, read 92160 B); B then wrote after leaving (its feed at seq 2, cap 1) → not counted. Also space RK on fx: re-invites after the
    spent-package welcome never open (WelcomeKeyPackageNotFound) while fresh spaces RK2/RK3 invite fine — cause unknown.
    Verified (09-30): 17573 — rotate stand-in re-keyed in 3 s, bytes equal via the old ref; board public→members
    re-keyed in 8 s; adopted copy in 3 s. fx/fy two accounts — A removes B: salt 0→1 and the file re-keyed 4 s
    after, A reads by id alone; B: left, the new row unreadable, its salt view 0.

## Phase 3 READS (owner plan 09-30: files+media → Reads → Lifecycle) — ARCHITECTURE row 3
Uses what freenet-prolly already has (rev 17d67d8: `range`/`range_with` + `frontier_of` fetch only a range's blocks;
`diff` between roots; `aggregate` counts). Nothing new in the tree.
- [x] R3a time-ordered item ids (`content`): `t` ‖ ms base36 (9) ‖ 8 hex — sorts after old hex ids and `r-` reactions.
- [x] R3b `data::Open::page` (lo/hi/after/reverse/limit; tree walked only along the page's path; tail merged in the
      span covered; per-row-sealed legacy trees read whole and cut) + core `tail_page`. Test: latest 20 of 600 rows
      fetched 7 blocks, a whole read 136; pages chain to all 600 in order (data tests 14/14).
- [x] R3c storage LAZY tails/tables (no tree read at open, pushes only poke), `table.page` across feeds (each feed's
      top N, merged, top N kept, `next`), write looks up the key's current version on a lazy table; `content.in(c,
      { paged })` with `older()`/`hasMore()`, reactions by `r-<id>-` ranges, refresh of what is held on change. Chat
      rooms and ACTIVITY (unread counts: it used to read every channel and board whole at startup) read paged.
      Board/items still read whole (Top needs every post). BUG found by the test and fixed: upgrading a lazy tail that
      is not on the network yet marked it made, so its first write skipped the catalog listing (a table no reload
      finds) — whole() now leaves an absent tail absent.
- [x] R3d CHANGE-ONLY: already so — blocks are content-addressed and cached per open tail, so a new root reuses
      every held block and only changed nodes are fetched; a lazy table's readers re-page what they hold.
- [x] R3e LISTS BY TIME WINDOW (owner: "top … bound by time: today, week, month"; "refer to how grid implemented
      this"): Grid's feeds — New (date, a month at a time, auto-older on scroll), Hot (ups+downs+comments), Best
      (net+comments), Rising (interactions per hour of age), Top (net votes or comments) over Today/This week/This
      month, COUNTS windowed too, plus a client SORT (time/votes/comments ▲▼). A window = a key range (ids sort by time).
      Laziness kept: lists default bounded; the subtitle lookup reads only spaces using Subtitles + profiles; public
      copies sync reads only this writer's own feed whole. 17573: all 4 boards stay lazy after Board + Videos; a vote
      now tops "Top today".
- [x] R3f ONE FEED BAR for every content app (owner: "implement the same across all content app. video and audio
      too"): `feed-bar` component (feed/window/top-by/sort ▲▼, New's auto-older) used by Board, Videos, Audio and
      Subtitles. 17573: all four show it; Top adds window + top-by; a sort adds direction; 0 errors.
- [x] R3g ATTACHED ITEMS UNBOUNDED BY WINDOWS (owner: "browsing subtitle can use that but loading subtitle for
      video/audio should not limit by time"): what attaches to an item (tracks, comments) is always newer than it, so
      `attached`, `thread`, `get` and the team-space track search read from the item's time on (the earlier of the
      item's and its manifest's `at`: a later copy still finds older tracks) — complete, never a list window, never the
      place whole. Items from before time ids: the place whole. 17573: a new video's track found, get works, board
      stays lazy; legacy-id videos fall back to whole (as they must).
- Verified 17573: a 150-message channel opens with the newest 50 (lazy: no whole read), pages back to all 150 in
  order, "Load earlier" in Chat, a new message live; Board and Videos unaffected; 0 errors.
- [ ] VIEW COUNTS → roadmap row 9 (owner 09-30: "cover later under observability and analytics"). Shape noted in
      ARCHITECTURE row 9: one entry per viewer per item (Grid's tally: deduped), windowed like the feeds, counted
      where the item's access allows; adds Popular to the feed bar. Not built; the feed bar has no Popular until then.

## Phase 4 LIFECYCLE (owner "Proceed" 09-30, after Reads) — ARCHITECTURE row 4
- [x] L4a FLUSH WHEN QUIET: a tail with rows flushes 1–2 min after its last write (spread so tables quiet together do
      not flush together), and on open for sealed tails this node writes (rows a closed page left). 17573: a note's row
      flushed ~60 s after the write; ~30 tables with leftover rows flushed on open.
- [x] L4b PUBLIC TREES: a public tail (card, profile `posts`, a board's public copies, public acts) could never flush
      (sealed blocks need a key) — so it stopped taking rows at the tail's 256 KiB. Now it flushes into a tree IN THE
      CLEAR (Block contracts named by their ids, no SEALED_TREE mark; readers already read such trees). A public tail
      flushes only after a write here (its writes need the grant a read does not show). Test: data
      `a_public_tail_is_readable_by_anyone_and_flushes_in_the_clear`. Two-node: A wrote 40 profile posts → A's `posts`
      flushed:true pending:0 (42 rows in the tree); B (outside, following) read all 40.
- [x] L4c KEEP: `data::Open::asset` (every group the current tree reaches) + `stored` (a block as put: members from
      what is held, parity coded again, sealed with the deterministic nonce) — test: a READER makes every block of a
      300-row table byte-for-byte as the writer put it (+ control: a group not held makes nothing). `storage` tail
      `keep()`: probe every slot (health per group), put every block again, put the tail's state again. `keep`
      service: due = no `keep` record newer than 7 d, one table a minute while a page is open; Account → Storage
      shows Kept + Health and "Keep all now". The identity's grant limit rose 16 → 32 tables (`uses` is 17 with
      `keep`; 17 was refused whole as BadTable). 17573: 40 tables kept in 25 s, all whole, every block put, 0 unmade;
      `uploads` FAILS: a tree block gone from the node and too little of its group to rebuild (data lost before
      keeping existed — shown as failed, never hidden). Missing-block repair is proven by the unit test only (a
      single node holds everything it was given).
- [x] L4d FILES KEPT: `files.keep(sp, row)` asks every piece (root, index, each generation's listed fragments), puts
      each back as stored (`core.file_keep`; a burned piece never), health per generation (whole/degraded/damaged);
      the `keep` service keeps the account's and every space's coded files on the same weekly clock (`f/<space>/<id>`
      records); Storage shows a Files line naming any needing attention. 17573: the 4 files still there kept whole
      (11–12 pieces each, ~0.4 s); 80 of 84 file rows have NO ROOT on the node — see FINDING.
- FINDING (measured 09-30, the 17573 node's own log): the node EVICTS by CONTRACT COUNT, not bytes — "resident-overhead
  pressure": ~1 MiB estimated per hosted contract against 12.5 % of spare memory (`--hosting-mem-share`, budget
  ~1.6 GB) → a cap of ~1,600 contracts, while state was 37 MB of a 1 GiB byte budget. 4,365 contracts evicted since
  09-28 (343 in the last hour), unsubscribed and least-recently-used first: file fragments and tree blocks (one
  contract each; a small table's tree alone is 9 — its root + 8 root parity). Tails survive (subscribed). A 100 KB
  file is ~12 contracts, a 4K video hundreds. So on ONE machine, data beyond ~1,600 contracts is lost, whatever
  keeping does. Options for the owner: raise the node's `--hosting-mem-share` (config, the owner's node), and/or
  fewer contracts per file/tree (packing — the 09-27 ruling said packs were not worth it; this is new evidence).
- [x] L4e BLINDED TABLE NAMES (see the design below): identity `blind_name` + `Sign.table` (test
      `a_blinded_label_signs_only_with_its_name_and_grant`); data `adopt` (test `a_table_moves_to_a_new_label_in_one_step`:
      60 rows — tree 40, tail 20 — read at the new label); storage opens the blinded label, MOVES its own legacy tables
      (one whole signed step), reads others' where they are. fx: 23 tables moved on first open (files 22 rows before
      and after, spaces 7); a note written, read back at the blinded label after a reload; two accounts: A made a
      space, B joined and read A's post from A's blinded board feed.
- [x] RE-INVITE fixed for real: B's `spacekeys` was GONE from the network (evicted under the old contract cap) while
      its card still offered 4 key packages → every welcome failed; and a second welcome to a DID still in the group
      failed `DuplicateLeafData`. Now: no batch held → upkeep makes a fresh set and puts it on the card; welcoming
      again takes the DID's old entry out of the group first. fx: B renewed, A re-invited, B joined.
- UPSTREAM (09-30): measured a fresh node (fill example, f2ad0b8): immutable one-module contracts cost ~0.107 MiB
  marginal RSS each, vs the node's 1 MiB constant; posted on freenet-core#5647 (issuecomment-5907919358). Owner's
  call: keep small raced pieces (no packing); the count cap is the node's accounting. Until upstream changes it, nodes
  run with a higher `--hosting-mem-share`.

## Markdown + inline media (owner 09-30: "md for text editor like grid; edit post and comment; image/video/audio inline")
- [x] `markdown` (Grid's renderer, escape-first; `file:KEY` names the item's own files), `md-editor` (toolbar, preview,
      🖼 inline media, grows with its text), attachments picker `media: true` (video/audio through `video-studio`:
      streamed, poster / album cover, video id), covers until played (owner: "like youtube"), subtitles by the file's
      video id (`subtitle-store.forFile`, lyrics tag as fallback). Board: posts and comments in Markdown, Edit for
      one's own. A: post with heading/bold/italic/code/link/list/quote + image + video + audio rendered; covers only
      (0 video elements before a click); both played through the pipeline; editor 110→379 px for 17 lines.
- [x] FORK RECOVERY (owner 09-30: "set a handle on a new ID on another node … WouldFork { last_seq: 3 }"): the identity
      signed a tail's steps the page could not read back (never landed, lost, or the read went unanswered). A write it
      refuses as a fork now reads the network again: caught up → written on it; the node ANSWERED and holds less → the
      step goes past `last_seq` as a WHOLE state (`data::Open::skip_to`; a delta must be the exact next step, a higher
      whole state replaces a lower); the node silent → a clear "try again", never a guess that could drop rows.
      Test `a_write_skips_past_steps_the_network_never_saw`. A: network at 47, identity signed 48–49 unsent → the
      write went out as 50, read back 50 with its row.

## L4e BLINDED TABLE NAMES — design (09-30, owner: "do all 1-4")
Today a tail's params carry its label in the clear: `t/notes` under the account key, `t/x<space12>-board` under a
member's key — hosting nodes read what each table is, and every member's feeds of a space share the space prefix (who
is in which space links). Design:
- LABEL `t/~<hex16>` = keyed hash of the table's name with a BLINDING KEY by scope — account tables: from the data
  key (the account's devices); a space's tables: from the space id (its members); public tails: from the owner key
  (findable by anyone who can name the owner — obfuscation only, as they must be).
- The identity signs by the NAME: a sign request carries the plain table; the identity recomputes the blinded label
  and checks it is the params' label, then checks the grant by name (as now).
- MOVE, not copy: a table's tree blocks are addressed by its TABLE KEY (from its plain name, unchanged), so the
  writer's first step at the blinded label is its old state re-signed (root, pending rows, parity ids) — ONE signed
  step per table per writer. Readers open the blinded tail; absent → the legacy one, read-only, until its writer moves.
- Phases: B1 label + blinding keys (data, core, identity), a table moved on its writer's next open; B2 readers'
  fallback; B3 the delegate's reads (card, bags) by the new labels; then the old names stop being written.
- [x] (4c) RE-INVITE FAILURE (RK): the delegate, admitting with no page open, picked ANY key package on the card — not
      the account's record of used ones (`keypacks`), nor recording its own — so page and delegate could spend one
      twice; the second welcome then fails `WelcomeKeyPackageNotFound`. Now the mandate carries the spent tags
      (`identity::kp_tag`, the page's SHA-256 tag), the delegate skips them and those it used since, reports each
      one it uses (`Admitted.kp`), and the page records it before acknowledging. Tested: identity (spent kept, tag =
      page's); a live two-account admission-with-no-page run is still to do.
- [x] (2) WAKE-UPS measured (fx): 14 in 15.00 min at the 60 s floor + jitter — none refused, at most one skipped.

## 2026-10-03 — no lookups of what is not there (3b8cdcd)
- Owner's node log: a not-found GET costs 6.5 s to 115 s (60 s per-peer attempt deadline); the page waited 30 s per
  table, blinded-then-legacy in series (rail 17 s on `spaces`, `reads` 2×30 s).
- Catalog rows carry `b:1` (blinded); others' feeds open where their catalog says; members make their space catalog
  (`~here`) on first open; missing catalogs polled 5 s→5 min; epoch history walked once per device; activity scans
  spaces in parallel. Trace line `asked, not there` names every not-found read.
- fx second load: page ready 0.4 s; only not-founds left = B's two never-made space catalogs (B down; stop once B
  opens the new build). Open: spaces still open ~2 s each in series in the background (cause unmeasured).

## 2026-10-03 — Index-first reads, public participation, settings in one place (owner's request)
Rule: nothing reads a table its writers' data does not say exists; every write and read complies with policy.
Design source: ARCHITECTURE §1 (Discover = the public index: bags public spaces and posts list themselves in) and §5
(federated data: content in the author's table + a pointer in the target's index, sealed for private use).
- [x] 1a SPACE WRITERS BAG (fx: 10 spaces' bags complete, page ready 0.46 s, member catalogs no longer searched): a sealed bag per space listing the members who have a catalog there (dropped once, on first
      write / backfilled on load); readers gather only listed writers; one bag poll replaces N catalog polls.
- [x] 1b DISCOVER BAG (fx: Discover 47 items <1.5 s from bags; real net via B: 59 s first visit — bags searched once then made — 1.5 s after; public acts' writers bag added, empty until an owner/admin loads, old walk until then): public posts/videos/audio drop a pointer {writer, table, item} in a public per-kind, per-month
      bag; Discover reads the bag and only the tails it names; authors and members backfill missing pointers; drop the crawl.
- [x] 2a NOTES AND DRIVE ON `content` (owner: why don't they follow the same path?): a note an item of kind `note`
      (text, tags, pin), a Drive entry an item of kind `file` (its ref, folder); old rows converted ONCE by upkeep's
      migration (never on a page load), then only items read — so authorship, edits, removal, moderation, policy come
      from one place. Owner 10-03: the SAME structure as every app — a note or an uploaded file can be private,
      members-only or PUBLIC (space policy as ceiling), listed in Discover, with comments/votes; Notes/Drive only lenses
      (note colour/archived, file folder in `meta`). One upload door: `files` + Drive's catalogue (a video/audio post
      references the same file).
      DONE NOTES: notes are items of kind `note` (own domain, own policy); the page reads/writes `items`; audience picker
      in the composer (yours start Only you, a space's Members); migration v4 brings old notes over (time, colour,
      archive, pins, labels; `meta.from`). ONE POLICY RESOLVER in roles (policyIn/allowsIn: domain → setting from before
      → space) used by items and content (content checked every board item against "board"; now each its domain's).
      fx: 2 notes brought over (private, journal); new private note → journal; edit kept one card; Board/Discover
      unchanged (49/48, no notes). Found + fixed: a form reset put the picker back on Everyone (a note made public).
      DONE DRIVE: entries are items of kind `file` (an empty folder: `folder`) — drive-store keeps its API over `items`;
      the Drive page's audience picker; migration v5 brings the old catalogues over (time, folder, source; `fid`).
      Lists without vote tallies (`withVotes: false`) for Notes/Drive; the Drive selector no longer waits on every
      space's roles (first load 4 s → 178 ms). fx: 10 entries brought over, uploads listed, Notes intact.
      DONE first part (47e3f2d): Drive files an upload from another app in its TYPE's folder (/Videos /Audio /Images
      /Documents /Files: `kinds.ofType`, `kinds.domainName`); uploads made in Drive stay where put; migration v3.
- [x] ONE AUDIENCE PICKER (owner 10-03; DONE: `audience` component, items `audience`/content `aud`; fx: members-only
      post in a public space on its board, absent from Discover and its outside view; public control listed in both): the one choice of who sees an item, for every app (Board, Videos, Audio,
      Notes, Drive) — today two copies (board.js:396, media.js:318). Personal space: Only you / Friends / Followers /
      Everyone; a shared space: Members / Public (its policy the ceiling: members-only = members post and read, nobody
      makes it public). Stored by one rule in `items`.
- [x] EDIT BY POLICY (owner 10-03; DONE with Notes — content.mayEdit, kinds.collaborative, creator kept as `by`): who may edit an item is the space's `edit` policy, in the one item model, for
      every app (Notes stay collaborative; Board inherits the same shared model) — and an APP may ENFORCE stricter
      (e.g. Board: author-only). An item keeps its creator (`by`) when another member edits it; the editor is recorded.
- [x] FRIENDS and FOLLOWERS audiences (DONE as CIRCLES — `circles`: a hidden owned space per audience, members synced by
      upkeep; follow notices; picker Everyone/Followers/Friends/Only you. fx one account: circle made, post in own feed, not
      in Discover, not on the rail. NOT YET TESTED with a second person (no second test account: 17573 is the owner's).) (owner 10-03: "add friend/follow option"): an item sealed to a KEY shared with
      just those people — one per audience, held like a space's epoch key (handed to each through their inbox; a new
      key on a removal, so a removed friend/follower reads nothing written after). Friends = the mutual friends
      (`edge` friend). Followers = the people who follow you. A follow NEVER needs approval: following drops a notice
      in the followed person's inbox, and their upkeep adds the follower to the followers key by itself (a reader must
      be known to be sealed to; the inbox notice makes them known). Fully automatic — no setting (owner 10-03).
- [x] READ AND WRITE SET APART, as a database's (owner 10-03; DONE: `roles.mayWrite` the one check for both kinds of
      space, `roles.credToCite`; picker's "Who may comment and vote"; circles issue unlisted `cred-<token>` tables. fx one
      account: rule set, author comments, counts unchanged. NOT YET TESTED with a second person.): each item's READ audience and its WRITE (comment,
      vote) audience are separate settings — anyone / followers / friends / members / only its author — in a personal
      or a shared space. No server checks a write: a write limit is VERIFIED BY EACH READER (as `content` checks
      authors against policy now). So a writer must be PROVABLY allowed: a space's member by its member credential; a
      FRIEND or FOLLOWER by a CREDENTIAL that is a signed TABLE WRITE like every other (no new identity operation, no
      signer change): the owner's node writes, per friend/follower, an UNLISTED public table of the owner's account at
      a random name (`cred-<token>`) whose row names the holder's DID; the token is handed to the holder (through the
      circle); a comment/vote cites it; a reader reads that table and checks it names the writer. Never listed (card,
      catalog): not enumerable. Removed: the owner clears it — later writes stop verifying. (Superseded: sealing restricted comments inside the circle, which hid them from
      public readers — the owner: "in a database, write members-only, read public".)
- [x] ONE ACCESS CONTROL, PERSONAL SPACE TOO (DONE 10-05: the personal space's policies are `policy` ACTS on its owner's
      card replayed by the core's `Governance` — inherited (Everything you post → each app → the item) and TIME-AWARE
      (profile threads and counts judge each comment/vote at its own time); gov `who` gains followers/friends/author
      (no space role passes them); `items.writeCred` applies the full rule (Only you closed nothing before). Old
      `policy:` card rows count as acts at time 0. fx: B commented, A set Everything → Only you: B's box closed
      ("Only its author comments here"), the earlier comment kept, one sent after not counted; A set Image → Anyone:
      box back. Test account A left with Everything=Only you, Image=Anyone.) (owner 10-03: "replicate access control for vote/comment for personal
      space … same access control across all, not a separate implementation"): the personal space governed by the SAME
      `roles` model as a shared space — an acts log the account signs; policies per app/domain/item for read, post,
      comment, vote; `r.allows(action, who, path)` the one check everywhere (comments.js today skips it for a profile:
      anyone). Only the GROUPS a policy names differ: a shared space's members/roles, the personal space's
      friends/followers/only you (the same groups the audience picker seals to).
- [x] ONE IMAGE CAPABILITY + MEDIA DOMAINS DECLARED ONCE (DONE: `image-studio`; `kinds.media()`/`mediaOf` — a new domain
      such as BOOKS/COMICS (owner: "as per handcraft") is one entry: its types, label, icon, maker, viewer) (owner 10-03: "image will unify with image capability / app"): an image's making
      (thumbnail; sizes) moves out of `attachments` into one capability, as `video-studio` is for video/audio — used
      by the Images app and every editor alike.
- [x] IMAGES APP (owner 10-03; DONE 222be95: `#/image` on the one media page — a wall (photostream, Following, Saved,
      Discover, a space's), the picture whole on its page (preview first, then the file; click: actual size), kinds
      chosen on upload with their fields, filed in Drive /Images, its rules in Settings. fx: A uploaded a Photo, B opened
      it from Discover at 800 px with comments): a lens on the image domain (public view like Flickr), as Videos is YouTube's and Audio
      Spotify's — same `items`/`content` path, its Drive folder /Images. Its kinds (owner 10-03): IMAGE (the general one, as Videos'
      `video`), with PHOTO and ARTWORK
      (already `kinds`' image domain, with their fields), chosen on upload as Videos' movie/episode/short are.
- [x] BOOKS APP (owner 10-04 "Also for Book kinds app"; DONE 3c30610): `#/book` on the one media page — a shelf of covers;
      book + comic now their own domain `book` (its rules in Settings, Drive /Books). Formats: PDF (PDF.js 6.4.299 vendored,
      its worker on the page: a module worker from bytes does not start in the app's no-origin frame), EPUB and CBZ (own
      `zip` reader, DecompressionStream). `book-studio` makes (cover from page 1 / cover image, title+author prefilled)
      and opens; `book-view` reads: page or spread, right-to-left for manga, EPUB chapters in a fully sandboxed frame
      (pictures as data: URLs, styles inline), A−/A+, full screen, place kept per book on the device. A PDF is a book
      only when made one in Books (a PDF attached elsewhere stays a document). fx: A uploaded PDF/CBZ/EPUB, B read all
      three from Discover (PDF fits the screen; spread 1–2/3–4/5; EPUB ch 2 at 120%).
- [x] 2  PUBLIC PARTICIPATION: policy `anyone` for post/comment/vote per app; an outsider's comment/vote lives in their
      own public tail + a pointer in the post's bag; readers accept it only if the policy at its time allowed it.
      PER-POST AUDIENCE (owner): the author picks public / members for each post, the space+app policy the ceiling
      (path `board/p/<id>`); comments and votes follow the post's audience. PER-POST COMMENT/VOTE (owner): the author also
      sets who may comment and who may vote on that post (anyone / members / admins / owner / nobody), within the space's
      ceiling and never wider than who reads it — e.g. a public post with members-only or admins-only comments.
      ONE IMPLEMENTATION (owner: every app inherits it): policies by path in `roles` (item path `<app>/p/<id>`), enforced
      in `content` (Board, Videos, Audio, Chat, Messages) — Notes and Drive call the same `roles.allows` for their items;
      Chat keeps per-channel policy (`chat/<channel>`).
      10-08 CHECKED in code and LIVE (fy owner, fx outsider, new public space "PP test" #51d676, board read/comment/
      vote = anyone): fx finds the public post in Discover, comments + votes (kept in fx's profile, pointed) → fy sees
      ▲1 💬1. GAP FIXED: a space's post could only say "as the space allows" or "only you" — now also its members /
      admins / owner (audience picker); and an item's own rule is now held WITHIN its space's (`roles.mayWrite`: the
      writer passes both — a post narrows who may, never widens). Live: post with "Its members" → fx sees "Only the
      space's members comment here", no composer, ▲ disabled ("Not yours to vote on").
- [x] 3  SETTINGS: a Settings app in every space (575130b, a4e8c5a); apps' own settings links removed (d0e6aa5).

- Test account on fy (17692, site EckhKsQW…): PIN 731731; words juice bulk shy trend need book heavy curtain old network arrange disagree (made 2026-10-03, outsider tests).

## CHAT AS A REGULAR APP (owner 10-03: "items them"; personal space gets its own Chat; Message/Mail/Contact stay global)
- [x] 1. CHANNELS ARE ITEMS (kind `channel`, domain `chat`) in shared spaces — `conversation.channels(server)` the one
      place: lists channel items (title = name, `meta.cid` = its message table's id, so no message moves), add/rename/
      remove = items submit/edit/remove; made only by who may make channels (as before). A channel's WHO MAY POST = its
      own rule (`meta.write.post`, via `roles.mayWrite`) else the space's Chat policy (path `chat`). Owner/admin node
      MIGRATES the old `channels` table (with each `chat/<cid>` policy → `meta.write.post`), then sets the act
      `config chat.channels = "items"`: readers stop opening the old table once that act is read.
- [x] 2. SETTINGS: Chat section's channel rows edit the items (name, who may post) — no `chat/<id>` path policies.
- [-] 3. PERSONAL CHAT: REMOVED (owner 10-08: "no such need" — a profile shows no chat, nobody to join). Built as
      channel items in the personal space (e9c344b), reverted. Kept from that work: `index.watch` (a bag followed, new
      writers by the node's push) — the spaces' outsiders read by it. Open question to the owner: conversations (direct,
      group) as items of the personal space, as a space's channels are — not built.
      Found on the way (da9de36, kept): Chat in a space without Chat on offered channels with nowhere to live.

## SPACE GROUP FORKS (owner 10-03: "detect and heal"; no single committer — owners are often offline)
Cause (measured on 7509): two nodes committed from the same epoch at once (auto-admission on every owner/admin page
and delegate since 09-29/30); each node's append saw only its own write (local view) and moved on → two "epoch N"
with different secrets; each epoch's log is addressed by its secret, so the branches never meet. Readers on one branch
cannot open blocks sealed on the other ("block … is not what was asked"), the catalog then counts as absent → the
writer's whole part hidden (Ivvor ↔ onlyabrak in Craftworks and Ivvor's Space).
- [x] ordering: each entry under its own key (`c/<n>~<tag>`), position's entry = lowest; fresh reread after append.
- [x] (a5db5a4) HEAL only what this node committed itself (own `change`, adopted upkeep commit) — never a commit received from
      another (a removed member's late entry for an old epoch must not roll anyone back): snapshot before own commit,
      lost if the log's entry for that epoch is another → restore, apply the winner, REDO the intent (unless satisfied;
      a removal never undone).
- [x] (a5db5a4; every group switch too: a262c33) NO DATA LOSS: the losing branch's epoch secrets kept (spacekeys `<at>~lost`); data crate: per-epoch ALTERNATE
      keys (read only; rows opened with one are stale → resealed under the winner's key by `migrate`).
- [x] (a5db5a4: `storage.sealNewest`) Stale sealing after heal: `sealNewest` switches on a different key, not only a higher epoch.
- [x] (d95ad33: branch announced per epoch in the writers list; a member on the owner's branch re-adds one on another,
      once per divergence; the welcome taken only onto the owner's branch. LIVE 10-05: onlyabrak opens Ivvor's space whole)
      EXISTING forks (no snapshot from before them): the space's owner re-adds members found on another branch
      (remove + add + welcome); their node records its branch keys before joining.
- Test account on fx (17691), made 2026-10-03 for the fork test after the identity rebuild logged the old fx account out (its PIN unknown): PIN 818818; words lobster patrol future pumpkin monkey senior solve trend airport unit notice eye.

## One app frame (owner 2026-10-04): every app the same behaviour for free
Owner: "we should use just one implementation and every app should get the same behavior for free"; "looks stay per
capability — shared capability component that can be used across apps". An APP = its kinds + layout + its own extras.
- [x] 1. `where` (packages/where.js): whose place (mine/space/person/discover), THE read, links, standard tabs
      (landing · app extras · Discover). Every app on it; no app reads ctx.space / `u/` itself (grep).
- [x] 2. `cards` (9929f16: video/audio, note, file looks; embed any item `item:REF`; attachments; pageOf carries place. Board's posts and Caption's rows on `cards.card` — checked 10-05): each KIND's look (domain: text, video, audio, note, file, caption) — card (lists) + full (item page,
      media-view for media). Mixed lists (Discover, a person's space, Drive) render each item by its kind.
- [x] 3. One ACTIONS component (actions.js; Board, comments, Video on it; Save on every kind; Saved tab standard via `where`; Video's broken Saved fixed): vote/like, comment, share, save, hide, remove, edit — ONE may-check (items.mayWriteOn;
      Board's roles.allows copy goes).
- [x] 4. (10-05) One COMPOSER: `publisher.form` makes written items too (`kinds.written()`: text, note — title, the one
      editor, who sees it; from outside a public board: public) beside the media ones; Board's own composer deleted (its
      Create post is the form). Insert → NEW: Post · Note · Image · Video · Audio · Book in any editor (`publisher.dialog`,
      the editor's space and audience), embedded where the caret was. One ITEM PAGE was already shared (Board, media).
      Live fx: a post with a note made from Insert (embedded after its text); a comment with an image made from Insert.
      Note app keeps its in-place note editor (editing, not a second composer); Drive's upload and Chat's channel are their
      apps' own acts (a file into a folder, a channel).
- [x] 5. (10-05) Copies deleted: a space's public description and "read from outside" have one owner
      (`items.publicSpace`, `items.outsideOf`) — Board's descOf/outsideFor, Media's outsideOf, where's saved read,
      conversation, spaces-panel, space-home. `discovering()` is `where`'s; votes() is `actions`' only. Server settings'
      nav "null" (a hosted page has no Close) fixed.
Settings app in every space: DONE 10-04 (575130b, a4e8c5a — Account is the personal space's Settings; a space's
settings a page; a tile on every Home; no header Account link).
Step 1 done: Board, Video/Audio, Note, Drive, Caption, Contact on `where` (Chat with its rework). Uncommitted on fx/17692 only: personal
Chat circle tabs (to be replaced: channels with an audience, person Chat via `where`).

## Roles composed per space; channels and conversations as one (owner 2026-10-04)
- [x] Roles composed by admins (gov `role`/`assign` acts; permissions ⊆ the maker's; rules name `role:<id>`; one Roles
      column with Admin built in; every app's rule dropdown offers them).
- [x] READ by a role (admins, owner): one GROUP per space and audience (`groups`, circles on it too), any kind —
      posts, videos, files, a channel; kept in step by upkeep; a member removed reads nothing new and sees it no more.
      DONE 10-05: named people as an audience (`list` act, ff0678d); a group's maker offline → the space's admins in it
      keep it after 10 min (b4658b1). Drive uploads to the audience chosen (10-05): before, only public-or-not was
      passed, so "Admins only" became all members. fx: A uploaded admins-only + members files in History test; B (member)
      saw only the members' one. Note: the same bytes uploaded again fold into the existing entry (its audience kept).
- [x] Conversations (direct, group) = your personal Chat's channels; Message merged into Chat (old links forward);
      Friends/Followers channel work dropped. Fixed with it: a paged room missed a late feed's earlier items.

## 2026-10-04/05 session (handover)
Done (commits on main):
- Restored IDs (same words as before the fresh start): card key packages checked against held batches, renewed
  (ef40e4a, 69bc477, 6c68b36); a welcome reads the card fresh (d0e6aa5); welcome-again / renew-keys asks; join
  queue no longer poisoned by one failed op (d53b204) — THE cause of "welcomes never open" for old IDs.
- Late joiners: history walk awaits each log (49bd1bf); welcomes carry earlier epoch secrets, gaps asked of admins
  (a38358f; identity 8ff955b6 — members hand over on PIN).
- Settings app (575130b, a4e8c5a); headers one order, create on the right (6f…); full-width layout; Drive asks
  who sees each upload; cards: a name opens a person/space card, Open → their home; outsider space Home; About;
  spaces panel: Discover spaces + Requested with status; Invites tab: waiting / let in lately / Let in.
- Board's rules are the text domain's (d5b1304) — spaces saved public before must be re-saved once.
- Writers bag fresh reads shared; tail.whole once (measured: tree blocks never fetched twice).
- Named-people lists; audiences kept by admins while the maker is away.
Mail spaces in "To" DONE 10-05 (5 pages): To is chips picked by name from `conversation.mail.addresses()` (people
followed/friends + spaces whose mail is on — yours and public listed), typed name#abc/ids still taken; `#/mail/to/<ref>`
opens the composer to them; ✉ Mail on a person's card and on a space's card (when its mail is on). fx: A turned on
History test's mail; B picked "🏠 History test" (its other spaces, mail off, not offered), sent; A read it in the space's inbox.
Open: F5b R4 (the delegate works due re-key rows
on wake-up). Group-fork rows were done 10-03/04 (a5db5a4, d95ad33, a262c33), ticked 10-05.
Test nodes 17691/17692: fresh accounts, PIN 246810 (older test accounts' PINs above are void).
Late-joiner history CONFIRMED live 10-05: after Ivvor reloaded + PIN, onlyabrak sees Ivvor's New Space whole (apps shown).

## Item observability: SIGNALS, reactions, labels, tags, NSFW (owner 10-05)
Owner: "the whole item observability as one implementation … save, share … tags … composable and inherited like
policy"; "save counted, shown like TikTok"; "tags to all kinds"; "react only on chat — extend to all kinds"; "labels
for individual sorting, tags for global categorization, a setting to view NSFW or not".
- [x] S1 `signals` catalog (packages/signals.js): vote, view, save, share, tag, react — mark, value (once/updown/many),
      policy ACTION (inherited as policy: view/save/share by who may READ, vote/react/tag by who may vote), counted,
      point, activity. ONE writer `items.signal`, ONE tally (`counts`, `signaled`), content's check by signal action.
- [x] S2 counts on the buttons (TikTok): ☆ Save N, ↗ Share N, 👁 N; card line " · 3 views · 1 save"; Popular sort +
      Views reorder; Hot/Rising from the catalog's activity signals. Live: ★ Saved 1, ↗ Share 1, 👁 1 (B's view from Discover, outside).
- [x] S3 REACT on every kind: the react signal = any emoji (Chat's rows as they are); chips with counts + picker in
      the one action bar; Chat reads its emoji list from `signals`. Live: 👍 1 kept across a reload.
- [x] S4 LABELS on every kind (private, one account list): one key `item:<ref>` (label-menu), Notes' `notes:` rows
      moved once; 🏷 Label in the action bar; chips on every card look.
- [x] S5 TAGS (public, global): author's `meta.tags` set in the one composer (written + media) and on edit; #chips on
      cards and the item page; `#/tag/<t>` lists every kind with it (feed + Discover); `items.list({ tag })`.
- [x] S6 NSFW: `nsfw` tag + "Adult content" box in the composer; Settings → "Show NSFW content" (edge.prefs, every
      device, off by default); lists hide NSFW (own always shown); item page gate "Show anyway"; 🔞 badge when shown.
- [x] S7 LOGIN KEYS fix: a member moved from an OLDER build (a newer one slow) lost later epochs (B: "no key for epoch
      17"); the retire walk now gathers EPOCH keys only (never group state) from every build holding the PIN.
- [x] S8 Live: A posts in History test; B (17692) views, reacts, saves, shares, labels; A sees counts; tag page;
      NSFW hidden/shown by the setting. Then review, commit, publish to all sites.
      Live 10-05 (fx A, fy B): A — 👍 1, ★ Saved 1, ↗ Share 1, label "watch-later" on a post; tags cooking/travel → the
      card's #chips → `#/tag/cooking` lists it; A's own NSFW post shown to A. B (outside, Discover) — setting off: the
      adult post left out, opening it shows the gate, Show anyway opens it; Settings → Content on → listed, 🔞 #spicy.
      A sees B's view (· 1 view, 👁 1) after a reload. S7: B's walk gathered keys from 3 builds. B's remaining "no key
      for epoch N" is CORRECT (A removed B from those spaces in the re-key tests); B's spaces list still names spaces it
      was removed from — open, separate.
- [x] S9 (10-05) HIDE and FLAG, the same six everywhere: hide (private, everywhere) / flag (public list, Discover) a
      post, an author or a space — ⋯ on every item (`actions.more`), a person's card (Hide everything they post · Flag
      author · Block), a space's card (Hide space · Flag space). One API: `moderation.lists` isHidden/setHidden,
      isFlagged/setFlagged, hiddenList. Settings → Moderation lists both (Hidden by you · Flagged) with undo.
      Live fx: Hide author → their 5 Discover posts gone; Settings → Moderation → Show again → back.
- [x] S10 (10-05) PERMISSIONS PER SIGNAL: react, save, share, tag are policy actions of their own (gov ACTIONS 7 → 11,
      test + mutant; identity 5dea06e6, PIN once), each unset = its parent (save, share → read; react, tag → vote) at
      item, domain and space level (`roles`). Every settings section (space, each app, Everything you post) lists them
      from the catalog with "Default (as who may …)"; the composer's "Who may interact" + Customize each. React hidden
      where not allowed. Live: Card test Board "Who may react: Admins" → B (outside) has no React on its posts,
      React still on profile posts.
- [x] S11 (10-05) ONE CATALOG for every interaction's permission: comment joins `signals` (kept as an item, declared
      for its rule), comment and vote declare `openWhereRead`; settings sections, the composer's Customize and roles'
      public-participation default all read `signals.interactions()` — nothing per interaction written elsewhere. gov
      test reads packages/signals.js: every action it names must be a gov ACTION (control: a renamed action fails).
      Live fx: Card test settings list comment · vote · save · share · react · tag in one order with their defaults.
- [x] S12 (10-05) Loose ends: spaces this account was removed from leave its list (upkeep: `keys.group().removed()` →
      `space.forget`; live fy: B's 6 removed spaces gone — each checked: A's member list has only A); NSFW gated in
      embeds and filtered in Saved (`items.visible`); Images wall shows tags; OTHERS' TAGS (＃ Tag, the tag signal: chips
      "#greeting 1", the tag page finds them); a Discover space read that fails is said, never an empty list.
      MEASURED: outsiders' views reach an open page LIVE (no reload: "· 1 view" within ~30 s, same document) — the
      earlier "needs a reload" was B's first pointer to the space.
- [x] ARCHITECTURE plan table brought to 10-05: 5–8 done, 9 observability done / privacy not, 11 Global analytics
      (proposed: tallies, qualified counts, resource quotas, settled periods — awaiting the owner's two decisions),
      12 Compute, 13 App domains, 14 Templates.

## HISTORY in the storage layer (owner 10-05: "records on prolly tree… history"; baseline 7 days and 20 versions;
## premium a higher ceiling later; personal and shared spaces the same; every kind)
Today a tail row is replaced in place and a flush replaces the root: old versions sit in unreferenced blocks, unkept.
- [x] H1 data crate (new fns only — the identity delegate links this crate; its hash must stay 5dea06e6): `root()`,
      `value_at(root, key)` (prolly::read::get through the same Step/Need loop), `pending_rows_without(key)`,
      `asset_at(root)` for keep.
- [x] H2 ROOT LOG: after each flush, the replaced root (+ when) appended to a reserved row of the table, pruned to
      7 days; flush-when-quiet ignores that row (no flush loop). A version = the state after a quiet period (edits
      within one are one version) — honest grain without a flush per keystroke.
- [x] H3 KEEP also keeps the blocks every logged root reaches, until it ages out.
- [x] H4 items.history(ref): each member's feed walked root by root → [{ at, by (the feed's writer), value }],
      consecutive duplicates folded, newest 20; History view (item page, note) with Restore.
- [x] H5 Retention a space setting (5d49af7) (≤ the plan's ceiling: baseline 7 d / 20 v); premium ceiling with payments.
A table RESEALED (an epoch moved, a fork healed) keeps its history (12-24; before, its older trees were looked for at the
new key's addresses, where they never were): every logged root carries its tree's key id and two of its root's parity ids
(`\0root-found`, `data/src/history.rs`), and each old block is asked for, rebuilt and put back where ITS tree has it.

## 2026-10-05 session
- [x] History H1–H4 live (2ca407d): flush logs replaced root (7 d), keep keeps logged roots' blocks, items.history, 🕘 History + Restore. H5 (retention as a space setting) open. Not yet tested live.
- [x] Key catch-up on load: a member behind the owner's branch asks every member; any member on the branch answers (5e8eccb, 8198d25). Awaiting TinyIvvor's test.
- [x] Publisher confirms pieces served (re-put if not); loader never replays a failed cached piece (d2fe15c). Test nodes run with their own HOME (shared webapp_cache clobbering).
- [x] Mentions one way (person:DID links → card; inbox notices checked against the item), shared links open from any address/custom domain, header search + 🔔 + @ (9a663d8).
- [x] Live 10-07 22:30 (fx→fy): a mention notices fy (🔔 1, @ 1), the notice opens the conversation at the message, highlighted; a note's History shows the version before the edit with Restore. (Typed `[..](person:..)` is escaped by the composer — mentions come from the @ list.)
- [ ] F5b R4 delegate re-keys: BUILT (R4a–d); R4e BLOCKED BY THE NODE (freenet #5542: a delegate's PUT of a new contract stays local). Nothing to build until the node fixes it; flip `upkeep::NEW_CONTRACTS_REACH_THE_NETWORK` then.
- [x] Your node log: contracts HQk7zGRQ…/J4bh5TcQ… (10-07, measured): J4bh gone; HQk7 a public contract relayed by the node, NOT ours (68 "Invalid update" deltas from peers in 12 h, resynced) — nothing of ours to fix.

## Owner decisions 2026-10-06
- Notes votable: YES. Every kind the same capabilities (votes, comments…): DONE in kinds PARTS (uncommitted with this batch).
- Drive files become items, the same row as every item: YES — how an app composes/views is its theme's. TODO (after style work).
- Key/read chips: DEBUG ONLY — behind Settings → Content "Show diagnostics" (pref `diagnostics`).
- Analytics/rewards: PAID DEMAND — users pay a monthly subscription; distributed among content owners and bandwidth providers. Design doc TODO.
- Live checks: History seen; restore, notifications, mentions not checked by owner — owner flags issues separately.

## Sequence (owner: in order)
- [x] 2 Style: outside overrides moved into their components; build check (tools/style-check.mjs: no cross-package styling,
      no duplicate class names)
- [x] 3 Cascade layers (10-06): `@layer base, apps, components, templates` declared once in the theme; every package's CSS
      in its layer (28 style blocks + 13 in-template <style>); `body` prefixes dropped. The boot page (wrapper/index.html)
      in a lowest `boot` layer — unlayered, its `body { max-width: 900px }` had capped the whole app.
- [x] 4 Strip each app's own buttons/headings/widths → theme parts; screenshot each app at phone width — 10-07: theme part `.cw-flat`, used by the header (19 other packages' flat-button rules still their own: each tuned); PHONE (390 px) checked: Home, Board, Chat, Note, Drive, Mail, Settings, Video. Fixed: header on two rows (app actions + search below, the header sets --cw-bar to its height), nothing wraps or runs off; Chat one pane with Back. 10-08: Usage, Contact, Image, Audio, Book, Paste, Caption seen at 390 px — bodies fit; the header's first row wrapped where the app had an action (Paste: "@" on a row of its own) and its tabs ran under the edge unseen (Image "Di…", Usage's Reward): the app's action now on the second row, the tabs faded at the edge while more are past it. The 19 packages' flat-button rules KEPT (owner 10-08: no change where nothing improves): each sets its own size, colour, shape; .cw-flat on them would add a hover some do without.
- [x] 5 Remaining live checks (10-07, see the 10-05 session's list)
- [x] 6 Identify node-log contracts HQk7…/J4bh… (10-07: J4bh gone; HQk7 is a public contract the owner's node relays to ~40 peers — not ours; 68 'Invalid update' deltas from other peers in 12 h, each answered by the node's own ResyncRequest)
- [x] Catch-up made SAFE and back on (10-06, 241d8df): asked after 10 min behind in a page (page memory: the app frame
      has no localStorage), the ask carries epoch+branch; answered only when confirmed behind (ask + device announcements).
- [x] Drive files as items (already items in drive-store); 10-06: feed tiles open the file's page (bar + Open/Move…).
- [x] FEEDS without the action row (owner 10-06): note/video/audio/image/book/drive tiles; the row on the item's page
      (a note's: its editor).
- [x] Rewards design: docs/REWARDS.md (user-centric split of each subscriber's fee; keepers by possession proofs;
      treasury pass + monthly ledger; shadow mode first).
- [x] PASTE app (10-06): kind `paste` (note family; meta language/expires/unlisted), #/paste composer + your pastes,
      item page with `highlight` (per-family tokenizer, text in spans), raw view + download; unlisted = public, never in
      Discover (profile submit + space sync both skip). fx: rust paste coloured, raw exact, Discover 0.

## Video / storage hardening (10-06)
- Upload 6 generations in flight (a402b1a: 56 KB/s → link speed); playback chunks at once, 4 fragments ahead, raced
  generations, 2 s hedge; ONE cap on gets (node.slot: 32, urgent first, background ≤16); late answers taken; a fragment
  late/failed raced from lower renditions, a moment none can give skipped and jumped (d1fce88).
- keep reads and REPAIRS (deterministic fragments re-made; tested byte-identical), never re-puts what answers; readers
  repair files (f6e1ab1) and tables (blocks: a block "not there" rebuilt from its group is put back).
- Measured: from B 428/433 pieces of a 360p rendition answer in 1st try (p50 0.9 s), the "unanswered" were slow gets;
  the 3 "missing" fragments of the probe were never listed (upload replaced them with higher numbers).
- Player chrome on the picture (timeline + frames, settings: quality/speed, CC, sound, full screen); FreenetTube demo
  at DkG6Jqkc… (demo/tube) with the contracts tree live.

## Rewards track (10-06/07) — docs/REWARDS.md is the design
- [x] Step 1 usage record: Usage app `#/usage` (per month/item: time, data, opens; own table `usage`). One unit for
      every kind: time played, else time on the item's page (shown, focused, input in last 2 min). 7f22402, a11f34a.
- [x] Time/data as PUBLIC counts beside views (signal kind `sum`: each person's running total; owner: as view count
      for now, confidential roll-up later — signed per-person entries show who spent how long). 7f22402.
- [x] Step 2 keep what you watched: `keep.watched` (from `usage.track` file refs), table `kept`, re-read a day apart
      via files.keep, limit in Usage app (default 512 MB, oldest dropped). Tested fx: 4 files noted, re-read 12/12 and
      5/5 whole within 4 min. 3e826cb. Measured basis: re-read piece survives 94 evictions, control evicted (6c618c7);
      subscriptions ruled out (2-minute renewal per piece).
- [x] Step 3 keepers bag (claims, monthly, public) + read-only keeper pass. 2379ad9.
- [x] FINAL BY THE DATE, by anyone (owner 10-08: "only the contributor can finalize its own account … we need everyone
      to be able to finalize"): a day final once over + a grace day — the contributor's last row stands; a covered day with
      no row → its share to the network; the contributor's page writes only within the grace. Contributors listed in every
      month's bag their contribution spans when it is MADE; the card keeps contributions not yet settled. No usage made
      public. fy, page clock set to 10-11 06:00 (fx untouched since today): 10-08 "final" (its running row as written),
      10-09 "final" 7.83333333 all to network, 10-10 still open. CONTROL (HEAD, same clock): 10-08 "running", 10-09 absent.
- TOKEN STANDARD (owner 10-08: own token on Freenet, blockchain BEHAVIOUR not its method; no authority/sequencer —
  memory craftworks-token-behavior-not-blockchain). Step 1 SPIKE `tools/related-spike` (a lock and a fill, one code):
  fx/fy private 2-node net, freenet 0.2.142 — A fill citing a missing lock: REFUSED "missing related contract" (60 ms);
  B lock LOCK on fx → fill on fy: ACCEPTED (72 ms); C lock NOPE → fill: REFUSED "invalid put" (15 ms); D both on fy:
  ACCEPTED (60 ms). So validation reads another contract's state and decides by it. FETCH over the network, shown too:
  fy STOPPED, lock written on fx alone (a lone gateway never acked its PUT: 90 s), fy restarted (no trace of the lock),
  then the fill on fy: the lock "initial state installed" at 10:28:52.544 — the fill's validation fetched it from fx —
  and the fill ACCEPTED, 100 ms end to end. Still to measure: the same on the real network (latency, a far lock). Source
  limits (0.2.135): depth 1, ≤10 related, 10 s. Next: docs/TOKEN.md for review.
- TOKEN STEP 3 (10-08): contract core BUILT — `contracts-src/token` (one code: definition + account chain), `genesis`/
  `send`/`receive`/`burn`, carried balances, cell-wise merge (lowest hash between different writers; two writer entries
  freeze the chain, earliest fork wins), receives among the last 9 entries checked against their senders (+ the
  definition = 10 related), work (16 bits) on receives. 18 tests; mutants: 8 killed, 1 showed a dead check (post-fork
  sends are structurally absent) → removed. Live fx/fy: definition ✓, A genesis+send ✓, B's receive on fy ✓ (75 ms,
  fetched def + A), double receive REFUSED, receive of a missing send REFUSED, two writer sends at seq 2 via fx and
  fy → both nodes the SAME frozen chain in ≤5 s. Deviation: no accumulator yet (whole chain scanned; needed once
  pruning exists). Next: step 4 — the beacon contract, then the real network.
- TOKEN STEP 4 (10-08): BEACON BUILT — `contracts-src/beacon`: sequential blake3 steps, points published in the
  fraud window (F steps), sampled re-run of the newest step, fraud proofs (one segment re-run), merge from the UNION
  of known steps with bounded candidates (lowest heights first; orphans wait). Found while testing: a merge that
  discards the losing step is order-dependent (a proof later removes the fake AND the honest step it beat) → union;
  a window-based candidate drop lets a racing fake push the honest step out → lowest heights; dropping orphans
  loses honest steps built on a fake's true output → kept. 12 tests, 7 mutants killed. Live fx/fy: extension ✓,
  fake past the sample ✓ (first try), proof → both nodes back to the honest chain in ≤5 s; REAL step K=1.07e9:
  61.5 s, 65 KB, accepted in 1.2 s. Not yet: entropy mix. Next: real network (finality margin) — or step 5.
- TOKEN REAL NETWORK (10-08): second node started temporarily on B (lock held, removed after); 5 rounds: related
  fetch + accept 4.4/62.3/11.3/8.1/8.6 s (62 s unexplained), equivocation converged on both nodes 4.9–5.8 s. Margin
  set to 10 beacon steps. A fresh node on this Mac (phone hotspot, 172.20.10.x) made no connection in 3 min while the
  owner's node held 37 — cause not measured. Next: step 5 (allow/spend, offer/fill/lock/claim/refund).
- TOKEN STEP 5a (10-08): ALLOWANCES — `allow(spender, limit)` (owner; replaces, 0 revokes), `spend(to, amount)` signed by
  the SPENDER (Auth::Delegated), within allowance and balance; receivable like a send; an owner entry and a spender
  entry at one seq settle by lowest hash (never a freeze). 25 tests; 5 mutants killed. Live fx/fy: allow 200 → spend
  150 via fy → received via fx; spend 51 (50 left) REFUSED. Allowances scanned from the chain (with the accumulator:
  carried once pruning exists). Next 5b: locks/offers/fills/claims/refunds — needs APPEND rules (time vs the beacon).
- TOKEN STEP 5b (10-08): SWAPS + APPEND RULES built and live (see TOKEN §9 step 5). Found while building: a claim
  needs its fill's token carried (one related round: the lock and the fill read at once); update_state needs the
  definition and the beacon in one round → the network's one beacon in every chain's params. Spike first: update_state
  related round trip measured (guard: LOCK taken, NOPE refused). Next: multisig, ids, vesting — or wallet verification
  (step 6, required before value).
- TOKEN STEP 6 (10-08): wallet verification built + live (TOKEN §9 step 6). Owner: "if zk can solve it, why a half
  measure?" → the fix belongs in the contract: recursive validity proofs. Next: zk spike (prove + verify one transfer
  on our rules; proving time native/laptop, proof size, verify time in contract WASM under the 5 s budget).
  zk then SHELVED on cost (TOKEN §9 step 6): the receiving wallet is the gate.
- TOKEN FOUNDATION list (owner 10-08): [x] 1 prune cut on prolly (writer + contract + wallet across cuts) — BUILT +
  LIVE 10-09 (TOKEN §2, §9 step 7); [x] 2 chain owner = DID via idlog — BUILT + LIVE 10-09 (TOKEN §1, §9 step 8: Writer entries with the account's node credential, rotation revokes, recovery outranks a stolen device); entries name the key seq);
  [x] 3 mint + supply bag + authority chain + freeze — BUILT + LIVE 10-09 (TOKEN §1a, §9 step 9):
      [x] 3a key sets (k-of-n) + the AUTHORITY CHAIN (contract kind 3; changes signed by the set they replace; dropped
          for good; an update's new changes stamped within the margin)
      [x] 3b MINT entry (anyone appends, with work; once each by its nonce, in the received set); Definition.mint /
          .freeze (none = fixed supply / never frozen)
      [x] 3c the SUPPLY SHARD (kind 4, per EPOCH 4096 heights; only mints signed by the mint set of their stamp; a Mint
          entry needs its mint already there). Found building it: a replaced mint key could PUT a never-made past
          shard from scratch (no "now" on a first PUT) → every mint change SEALS the shards since the last one
      [x] 3d FREEZE LIST (kind 5; records per account, later seq wins); the append rule refuses a frozen owner's new
          debits. Measured live: the node takes ONE related round only ("depth>1 not supported") → every token has
          an authority chain and freeze list made with its definition; a debit reads the list in its one round
      [x] 3e live fx/fy (`token-live mint`): 14 steps as designed
      [x] 4 multisig owners — BUILT + LIVE 10-09 (TOKEN §1, §9 step 10): Signer = Device | Set; Members entries;
          Auth::Multi; no key log for a set's chain
      [x] 5 ids (NFT/1155) + royalties — BUILT + LIVE 10-09 (TOKEN §1b, §9 step 11): a chain per (token, item,
          owner), Tok refs; unique items made by their mint; lock fee + fill royalty rule + creator claim. Deviation
          from the old §1b text (one chain per owner, amounts per id): a 1155 batch is one send per item, not atomic
      [ ] STORAGE PROOFS (before 6; TOKEN §7a) — in parts:
          [x] sdk/ in repo (d8daf2f): outside code as path deps; devices + token re-keyed, identity new hash
          [x] wire: node-self (location, hosted ids+sizes) + connected peers (a58d81f); live fx/fy ~210 ms
          [x] the core's location hash ported and matched live (fx 0.596280, fy 0.487930)
          [x] standing crate (2ee3673): ring_of_addr (core's own, live-matched), arc, Attest/located/Bind, Holdings,
              challenge, Answer, check — 6 tests, mutants killed (2 equivalent)
          [x] page-io build fix (5376efd) — a58d81f broke the workspace build (lesson: build --workspace before commit)
          [ ] keeper loop in the page (keep.js): attest peers, bind, answer challenges each beacon tick
          [x] standing records (594fc06) + seal/16-pick replica answers (sealing measured 243 ms/256 KiB native)
          DECIDED 10-09 (owner): witness weight = EARNED STAKE — keeper rewards land locked as witness stake, grow with
              time, burned on equivocation; storage proofs pay keepers (weak guarantee fine there). Order: keeper
              payouts (REWARDS) → reward locks as stake → witness lot by stake.
          [ ] standing per location (ramp), read by witnesses
      FOUNDATION COMPLETE 10-09 (owner: "we just need the foundation build"). ROLLOUT items, not foundation — build
      when the token rolls out: witnesses run by page/delegate (drawn, re-check, sign); the app showing and verifying
      payments; the network beacon extended by open pages; the beacon's ENTROPY MIX (outputs are a hash chain from a
      fixed seed — computable ahead by a fast machine, so committees could be known early; must land before value moves);
      equivocation watchers appending Slash; a record of past beacon outputs (old lots, >600 steps); the keeper loop,
      standing contract and reward payouts; refusing far back-dated entries; pools, lending (these and the entropy mix / output history / equivocation
      detection / standing contract are contract work to build now — owner 10-09; only the page/delegate RUNNING them is
      rollout).
      ECONOMICS (owner decides, later): supply, initial allocation and its vesting, keeper reward size and source,
      reward→stake lock, fees.
      [x] 9 BEACON MIX + LOT DELAY — BUILT 10-09: each step carries its extender's fresh mix (start(prev, height, mix));
          the contract always re-runs the newest step's first segment (a lied mix refused at once); tools extend with
          fresh entropy. The witness lot is drawn at stamp + margin + 2 (`lot_of(stamp, margin)`, margin from the
          entry's own token: `Source.definition`), so a writer cannot choose its committee by stamp or delay. Beacon 13
          tests, 4 mutants killed; token 95 tests, 3 mutants killed. Residual (recorded in TOKEN §5a): parallel mix
          grinding by an extender, a faster core's lead. beacon.wasm 92300b2a, token.wasm 65f67643.
          LIVE fx/fy: beacon-live fake caught + honest step back on both nodes; token-live witness on these contracts:
          every honest entry 16/16, the buried fake and its payment refused by all, 3's wallet Ok(16) in 34 ms, burn ACCEPTED.
      [ ] 18 APPS OUT OF THE TOKEN (owner 10-09: "are not swap and lending supposed to be separate contracts? in
          solana it is… it is not the underlying token foundation" → "refactor and don't build lending"). The token
          keeps only what a token is; apps are their own contracts over ONE generic ESCROW:
          [x] 18a ESCROW in the token (`escrow.rs`): `Escrow { program, terms, amount }` (owner-signed debit), `Unescrow`
              (its refund, once, as the program's verdict says) and `Payout` (a verdict line, once, to its recipient),
              both checked against the program's state read in the same round (`Extra.program`; `programs_from`). Every
              program's state begins with a standard SECTION (escrows, refunds, pays) whose rule — per token, refunds +
              payouts within what was escrowed — any reader checks; witnesses also check every listed escrow is a real,
              ACCEPTED escrow to THAT program of that amount (`wallet::program_backed`). No cut over an open escrow.
              113 tests; 16 mutants killed (1 after an other-program case). Live with 18b (the first program).
          [x] 18b POOLS as their own contract (`contracts-src/pool`, pool.wasm f289a5b7): one contract per batch; state =
              the standard section (orders as escrows, listed with their TERMS hash) + the orders; no verdict before the
              settle height (beacon read), exactly the clearing after; orders merge until settle, nothing after; two
              settled copies → more orders. The section now carries each escrow's terms hash, and witnesses check it
              against the escrow's own terms (a program cannot list anyone's escrow on terms they did not sign). Pool 2
              tests, 10 mutants killed; token 113. LIVE fx/fy (`token-live pool`): escrows 300 A / 500 B; batch listed;
              a verdict before settle REFUSED, at settle ACCEPTED (250 A for 500 B at 2); a release claiming 10 more
              REFUSED; all four releases/payouts ACCEPTED; a second payout REFUSED; 1: 750 A / 500 B, 2: 250 A / 500 B.
              (First live run refused everything: I had deployed a token wasm built before the terms-hash change —
              the local check on the node's bytes passed, which pointed at the deployed code. Rebuild before every run.)
          [x] 18c SWAPS as their own contracts: an order book = a pool batch (one maker, many takers — fair, no queue
              jumping); a DIRECT DEAL between two parties = `contracts-src/swap` (swap.wasm e61650df): both escrow → the
              verdict CROSSES them; one alone → refunded from deadline + GRACE; a verdict once taken is NEVER replaced
              (a refund paid out then a crossing would pay out of an escrow already gone — caught while writing it).
              2 tests; 9 mutants killed (1 after a canonical-order case). LIVE fx/fy (`token-live deal`): deal 1
              crossed (1 got 500 B, 2 got 300 A), all four releases/payouts ACCEPTED; deal 2: a refund before the
              cutoff REFUSED, at it ACCEPTED, 1's 300 A back; 1: 700 A / 500 B, 2: 300 A / 500 B.
          [x] 18d the app-specific bodies REMOVED from the token (Order/Settle/Bought, Offer/Lock/Fill/Claim/Refund; the
              pool/registry kinds; clear.rs → the pool crate). Found doing it: an app that ignored a royalty would
              STRAND an item (the token refuses the item's payout, the seller's payment still goes) — so the swap and
              the pool read both tokens' definitions (related) and pay the creator's fee out of the seller's proceeds
              (`escrow::royalty_fee`, rounded up, one copy); the token's generic rule no longer counts the sold token
              coming back to a seller as proceeds. token.wasm bc0a0ccb, pool.wasm e7552af4, swap.wasm a59005df.
              Token 92 tests, swap 3, pool 9; mutants on the royalty rule: 4 killed, 1 equivalent survivor (the
              creator's exclusion from sellers — its proceeds count as its own fee). LIVE fx/fy: nft (sale through a
              deal: crossing without the fee REFUSED, with it ACCEPTED; item→T, 95 B→M, 5 B→creator; outsider REFUSED),
              deal and pool re-run unchanged; regression modes basic/allow/vest/cut/witness re-run (see commit).
          NOT building lending (owner).
      [x] 19 EDITIONS (TOKEN §1c) — DONE 10-10 (owner: collection → editions → copies; per-edition royalty). An edition
          is a definition (its own royalty, so swap/pool pay it unchanged) + cap, collection, item, version;
          Ids::Numbered (copy n = numbered_item); capped tokens mint by NUMBER into records of 1,024 made on demand
          (supply::record_of; owner: minting on demand must scale past 1M — first built as one shard for all time,
          capped at 1,024 mints, replaced the same day); admitted in stamp order; a mint change's FRONTIER record
          sealed, none past it back-dated; Body::CappedMint. Item authorship checked app-side (the
          token cannot read a feed's credentials). token.wasm 18710494, pool 8fb6d07c, swap d7ab3996 (rebuilt: they
          decode definitions). 94/9/3 tests; 16 mutants killed. LIVE fx/fy `editions` as in TOKEN step 16.
          token.wasm/pool/swap rebuilt again in 20 (below).
      [x] 20 HOLDERS' ROYALTY (TOKEN §1c) — DONE 10-10 (owner: the seller's own copy gets no cut). Royalty recipient
          HOLDERS (numbered, cap ≥ 2); apps pay the fee unchanged; each other copy's holder claims fee/(cap−1) by
          Body::HolderPayout (copy chain cited, edition definition read by id, once per copy+fee, sold copies none);
          witnesses: program backed + the copy chain's last entry accepted. No escrow-to-program change was needed: the
          fee stays in the sale program and the holders claim straight from its section. token.wasm 73f93a2c, pool
          8220e0a2, swap fcce67fa. 95 tests; 10 mutants killed. LIVE fx/fy `holders` as in TOKEN step 17.
          NOT BUILT: fractional ownership (not ordered).
      [x] 21 ESCROW RECLAIM (TOKEN §4.5) — DONE 10-10: Escrow.until + Body::Reclaim; chain checks time (timed) and
          open escrow only; witnesses check the program did not take it, and refuse programs listing a reclaimed
          escrow (a node refuses updates naming a missing related contract — measured). token 413edcab, pool 15905a43,
          swap fcce67fa. 96 tests. Collections: NO verified-collection mechanism (owner 10-10: the collection is a
          Craftworks item, its metadata inherited, ownership checked app-side) — documented in §1c.
      [x] 22 NON-TRANSFERABLE (soulbound) — DONE 10-10: Definition.soulbound; no send/spend/allow/escrow/vest; burn ok.
          token d9fc2478, pool 880cdd3a, swap add7796e. 97 tests; 5 mutants killed. LIVE fx/fy `soulbound`.
      [x] 23 TRANSFER FEES — DONE 10-10: Definition.transfer_fee (bps, most, collector); paid ON TOP by the sender on
          send/spend/escrow/vest (receivers and program payouts whole); Body::FeeClaim by the collector, once, after
          the margin. token 3f2034f1, pool 03c48c2b, swap 24f8e3f8. 98 tests; 13 mutants killed. LIVE fx/fy `fees`.
          Foundation list from the 10-10 audit now done (reclaim, soulbound, fees; collections = Craftworks items).
      [x] 24 PAUSE (whole-token freeze) — DONE 10-10 (owner: "the last foundation"): freeze::EVERYONE in the freeze
          list. token 33d859a2 (pool/swap unchanged). 100 tests. LIVE fx/fy `pause`.
          Foundation COMPLETE per the 10-10 audit. Open only: confidential amounts (big, not asked).
      [x] 25 AUDIT 10-10 — four parallel reviewers; ~25 findings verified; fixed: authority extend-only, payout re-take
          after cut, holders share (sale-bound, holder at sale), one verdict per program (release names verdict,
          payouts gated), pool verdict kept, supply held-mints + every record sealed, witness freeze + taken place,
          finality on overrides, small rules (reclaim time, definition checks, HOLDERS chain, debit nonce, related cap,
          swap pays-nothing). Open residuals listed in TOKEN step 22.
      [x] 26 AUDIT GAPS (same day): witness current-key rule, spend within margin, cut history for payout witnesses,
          contract checks cut trees from seq 0. Then payouts name their verdict + Body::FalseVerdict (owner: content
          hash makes it unframeable). Then mint credits carry their signed mint + Body::FalseMint, and freeze changes
          seal the freeze list (a back-dated pause refused). Audit: nothing open in the rules.
      [ ] 27 WALLET CORE (owner agreed 10-10: before the shop) — user-side token logic on the existing account and
          device keys; library + fx/fy, no release. Crate `wallet/` (main workspace), TOKEN §7c.
          [x] W1 DEBITS: Wallet::debit (writer handover, fee on top, place-derived nonce, stamp never below, checked by
              the token's walk). 2 tests; 4 mutants killed (1 after a lagging-beacon case).
          [x] W2 COLLECTING: Wallet::collect — receives, vesting steps, fee claims, releases (verdict-named), payouts,
              reclaims, mints (numbered copies too), stake releases; once final, once each; 5 tests (each output through
              the token's check); 10 mutants (1 equivalent check removed, 1 killed after a pending-verdict case).
              token.wasm 3fab0d85 (unbonding_of made pub).
          [x] W3 CUTS: Wallet::cut + Held.blocks/whole; collect across cuts (whole-history dedup, absence proofs,
              sender-history presence proofs). 6 tests; 5 mutants (1 equivalent block merge removed).
          [x] W4: Wallet::genesis, is_value (witness acceptance); token-live `wallet` mode LIVE fx/fy end to end.
              7 tests; mutants killed.
      [x] 27 WALLET CORE — DONE 10-10 (W1–W4). Next: 28 SHOP over it.
      [x] 27b SOLD ON DEMAND — DONE 10-10 (owner: "allow mint without owner for on demand"): `Definition.sale`, paid
          mints (no signature; the payer's chain read by the record), records of 7, `CappedMint.record`, `FalseMint`
          for an unpaid copy, `Wallet::buy` (W5); LIVE `token-live ondemand`. Spill (10-10): a payment for a record a race filled buys a copy in the next
          (`spill_ok`, `wallet::remint`); live ACCEPTED/REFUSED as expected.
      [ ] 29 $CRAFT KEEPER ISSUANCE + REPUTATION (owner 10-10: "lets build it. and method to monitor the
          distribution"; design TOKEN §7d). Phases:
          [x] K1 DESIGN — TOKEN §7d + §6 `keepers` row: reputation = gate, proven keeping = amount (flat per account per
              epoch, halving), KeeperMint in the keeper's own chain citing its standing contract, locked as stake,
              witnesses check the gate, the epoch issuance bag + monitor page.
          ORDER (owner 10-10, after the design review — TOKEN §7d "REVISED", "Gaps closed"):
          [ ] V1 VOUCH REGISTRY + EPOCH STATEMENT: vouches registered per epoch; reputation from the epoch-start
              snapshot (ramp, decay); the statement (reputation, keeper shares, WREN allowance) — one number set.
              [x] V1a `reputation_at(roots, vouches, height)`: the SNAPSHOT (later vouches unseen) and the RAMP (¼ a
                  standing epoch, full after 4) — measured 31.9 / 63.8 / 95.6 / 127.5 (×10⁻³) by epoch.
              [x] V1b-1 the SIGNED VOUCH: `reputation::item` (from, to, at, on; signed by a device of `from` under
                  identity's VOUCH_DOMAIN — `TokenSign` now signs SIGN_DOMAINS = token entries + vouches), verified
                  against the voucher's key log; `standing(items, now)` folds items to the vouches standing (latest
                  per pair; a re-vouch keeps its first height). 12 tests; 9 mutants (1 explained: the account check
                  is redundant with the key-log check).
              [x] V1b-2 THE REGISTRY, LIVE fx 10-10: the page signs a vouch (TokenSign, vouch domain), stores the signed
                  item as its public vouch row, drops it into the epoch's registry bag (`index.bag`, the existing bag
                  contract); reputation crawls signed items, RELAYS what a registry lacks (anyone relays), computes
                  `reputation_from_items` as of the beacon height (each item verified by its key log). Measured on fx:
                  A's panel "Vouched ✓"; `token-ops registry` epoch 0 → "45caba3e → 1ead752b at 407 vouch, 1 item".
                  The old unsigned `reputation_compute` removed; `account_device` shared by editions and vouches.
              [x] V1b-3a THE STATEMENT, computed: `reputation::statement` — `shares` (THE one pot split: by weight, capped,
                  rounded down, the rest never paid — keeper issuance, witness slice, WREN allowance), `compute` (keepers
                  past the gate who kept; the allowance to everyone past the gate; never the roots), its TREE through
                  `engine::repair::build_tree` (moved there from the token's cut: one way to build a whole tree), a line
                  provable from the root. prolly now implements `Blocks` for a plain block map (the token's private
                  `Store` wrapper removed). 15 reputation tests; 6 mutants killed. Measured: one account's weight split
                  over 100 fakes pays 1,000 against 1,000.
              [x] V1b-3b PUBLISHED, LIVE fx 10-10: `packages/statement.js` (started by the footer: every open page
                  publishes the current epoch's statement if nobody has) reads every vouch registry up to the epoch,
                  `core.statement_build` (reputation as of the epoch's start; `reputation::GATE` the one gate), puts the
                  tree's blocks through the BLOCKS door (`Core::public_block_put`, sharing `block_put` with tables) and
                  posts the root (`statement::Posted`) in the epoch's statement bag. Measured: `token-ops statement`
                  epoch 0 → root c108264c…, 8 parity, 1 posted — by an open page, unprompted.
              [x] V1b-3c(i) WITNESSES SIGN THE STATEMENT ROOT — LIVE fx 10-10 (v544): `reputation::statement::build`
                  is the ONE statement computation (it was inline in the page core's binding: a witness tool would
                  have needed a second copy); `ROOTS` are bytes (the DID text in a comment; the core turns them to text
                  for the page). Each epoch's statement is witnessed at `witness_place(epoch)` (seq 0, the root as
                  the entry), drawn at `lot_height` (two steps past due); `tokens::statement_accepted` (the core's
                  acceptance, generalised: `accepted_at` a place); the allowance's VERDICT is built, and a PAYOUT
                  collected, only under an ACCEPTED root. `token-net` `witness_statement` recomputes the statement
                  (registries + key logs) and signs the posted root only if it is the one it computes;
                  `token-ops witness` does it each tick. Tests: no verdict before the root is signed, 3 of 6 short, 4
                  builds it; an unfunded epoch none. Measured: Wren's witness signed epoch 1's statement (root
                  c108264c…).
              [ ] V1b-3c(ii) decay (activity). Was: decay, the statement — THE STATEMENT IS A PUBLIC PROLLY TREE in Block contracts (as a public
                  table's tree: did → reputation, share), witnesses sign its ROOT, a claim cites its entry with a prolly
                  proof — no new contract, no new tree (owner 10-10: "we doesn't use our craftworks prolly tree and
                  block contract?").
          [x] DEDUP — DONE 10-10: prolly CAN prove "the k-th key" (a presence proof + a count proof of what lies below:
              node counts are committed) — but MEASURED 20–40× larger: per pick ~9 KB (100 ids), ~11 KB (1,000), ~20 KB
              (25,000) against 224–480 B for a merkle path; an answer (16 picks) 141–305 KB vs ~4–8 KB, several an epoch
              per node. Two jobs, not one: a prolly tree is for KEYED MAPS that change; a FIXED LIST sampled by POSITION
              wants a path. So the positional proof MOVED into the SDK beside the tree — `freenet_prolly::list` (root,
              path, verify; hash domains unchanged, so every holdings root is the same), the standing crate re-exports
              it; one home, its test moved with it. standing/token/pool/allowance wasm rebuilt (their pins updated:
              they link freenet-prolly — every token id moved again, free before release).
          [x] W  WALLET APP — LIVE fx/fy 10-10 (site v530): its own app `#/wallet` (👛, System; `wallet-app`), the
              account's table `tokens`. Core `wallet.rs` (view, send — the creator's genesis first —, receive: worked
              credits, `pending` = sends inside their margin) over `core/src/tokens.rs` (the steps every token action
              shares, moved out of editions: Step/Ctx/Device/Put, `holding` + `begin`); `Definition::contracts` the ONE
              list of a token's three contracts (page, token-ops, token-live). Page side: `packages/tokens.js` (run /
              putAll / now / device, moved out of editions.js). Receive: an inbox note (`index.send`, kind "token")
              names the sender; retried each time the beacon advances while a send is pending (`beacon.onHeight`).
              NO TOKEN MAKING in the app (owner 10-10: "user will flood with new token") — issuers use token-ops.
              ONE CLOCK: `tokens` takes its beacon from the `beacon` service (`tokens-config` = `{ pay }` only — it
              named a second, throwaway beacon that stopped: a send never became final); a chain's params use the
              TOKEN's beacon (`Definition.beacon`); a page writes only tokens on its own clock ("another clock"
              refused, received per token so one such stops no other). token-live `BEACON_SEED` serves on the pages'
              beacon; `seed_file` moved into node-io. Measured on fx/fy: A added P (5980cdbc…), sent 25 to B → A 975;
              B's wallet (fy) listed P from the note and took 25.
          [x] P  PRIVATE HOLDINGS — STEALTH CHAINS (owner 10-10; TOKEN §7f; before A: the allowance pays to wallets).
              No contract change (a 1-of-1 multisig owner). Phases:
              [x] P1 STEALTH KEYS — BUILT 10-10 (`wallet::stealth`): seed → scan/spend keys; `pay` (R, P, owner =
                  set_id({1,[P]})); `find` (R → P and b + h); `OneTime::sign` (ed25519 by P, hazmat raw_sign); prime-
                  order points only. End to end against the token's rules: Alice's stealth chain (the token's creator)
                  begins, takes its genesis, sends to Bob's one-time owner; Bob's chain receives (worked) and spends —
                  no DID anywhere; another key's set, or a forged signature, refused. 3 mutants killed (no small-order
                  guard; spend without h; h without the scan secret — this one first SURVIVED: the test never checked
                  that finding needs s, i.e. that a holder of the card alone cannot link; now it does).
                  Recovery (owner asked): the `wallet` table is an account table — its keys escrowed to the recovery
                  words (ARCHITECTURE `keys`), so words alone restore the seed; payments re-found by scanning, and the
                  found list kept in the same table.
              [x] P2 PAYMENTS BAG — BUILT 10-10 (`wallet::stealth`): `Announce` (token, from, nonce, to, R — nothing
                  naming either account; "CWPA"), `payments_address(epoch, k)`, `Keys::scan` (compute and compare: one
                  point multiplication an announcement). Bags CHAIN (a bag holds ≤ 1,024 items — one per epoch would cap
                  the network at 1,024 payments an epoch): a sender drops into the first bag with room (`ROOM` = the
                  bag crate's ITEMS_MAX − 64) and reads back that it was kept; a scanner reads k = 0.. until one is not
                  there. (The bag I/O is the page's: P3/P4.)
              [x] P3a WALLET CORE SIGNS STEALTH CHAINS — BUILT 10-10: `Device::set()` (default None); a one-time key is a
                  device whose set is {P}: handover = `Members`, signer = the set, auth = Multi. Tested: genesis, send,
                  collect, spend through `Wallet` on stealth chains, all taken by the token; DID devices unchanged (11
                  wallet tests); 2 mutants killed (always Sig; Writer for a set). No change outputs: a chain holds a
                  balance, the rest stays in the source chain.
              [x] P3b CORE — BUILT 10-10 (`core::wallet`): `private` (a token's found chains and their sum),
                  `send_private` (from as few stealth chains as pay it, largest first, each debit to a fresh one-time
                  owner, signed by the one-time keys — no delegate), `receive_private` (worked credit from the
                  announced chain; `pending` inside the margin); a DID chain's `send` now pays a one-time owner too.
                  Bindings: `stealth_public`, `stealth_payments_address`, `stealth_scan`, `wallet_private`,
                  `wallet_send` (card keys → announce), `wallet_send_private`, `wallet_receive_private`. Tested: A's DID
                  chain pays B's card; only B's scan finds it; pending, then received; B pays A's card back from the
                  stealth chain (taken by the token); A finds and receives it; neither stealth owner is a DID.
              [x] P4 PAGE + LIVE fx/fy 10-10 (site v531): `wallet-app` — the seed(s) in the account table `wallet`
                  (`seed/<fp>`; racing devices keep both, every seed scanned, the card names the first), the card's PAY
                  KEYS (`directory.setPay`, `card(did).pay`), send = pay the card (private chains of one seed when they
                  hold enough, else the DID chain), announce into the epoch's payments bags (first with room, read
                  back), receive = scan from the last epoch scanned (found rows `found/<to>`), retried on beacon
                  advance while pending. Totals shown as "N private (k chains) · M on your id". Inbox-note receiving
                  and its binding removed. `Core.standing_epoch()` now the one epoch length (vouch, statement, wallet —
                  two hard-coded 1024s gone). Measured on fx/fy: B opened Wallet (seed written, card seq 77 with pay
                  keys); A (fx) sent 10 P privately → A 965; B (fy) scanned, found it, received: "10 private (1 chain)
                  · 25 on your id"; B sent 4 back from the stealth chain (its first spend by the one-time key, taken)
                  → B "6 private · 25 on your id"; A found it pending, received it on the next height → "4 private ·
                  965 on your id". 969 + 31 = 1,000.
          [ ] Q  A DID CHAIN HOLDS ONLY STAKE (owner 10-10; TOKEN §7f) — no contract change (every payee is an owner id):
              [x] Q1 EDITIONS PRIVATELY — LIVE fx/fy 10-10 (v535): `new_edition(payee)` (genesis, sale payee and
                  royalty = the author's fresh one-time owner, `purse.payee`, kept with its edition); `of_item` checks
                  the item only (authorship = the item's own `meta.editions`); `buy` from one of the buyer's stealth
                  chains, the copy minted to that one-time owner (`Bought.to`); `collect_copy` worked, no key log
                  needed; `sales(edition)` = each paid mint as an announcement — the purse takes them into the payee
                  chain. The private wallet moved to ONE place: `tokens.purse` (seeds, found, card keys, announce,
                  scan + receive + sales, pay, shield, payee) — Wallet and Editions both use it. Measured: A made
                  "Bronze" (5, 10 P, 10%); B bought #1 → "4 of 5 left · you hold #1"; A's Wallet took the sale → 979
                  private (3 chains); B 21; 1,000 in all. Found live: a random drawn per signing round (never matched
                  what was signed: "too many rounds") — one random per run; sale bytes passed as hex; a "null" child.
                  Older test editions (made before `keepers` joined the definition) no longer decode — dev data.
              [x] Q2 WALLET — LIVE fx/fy 10-10: send pays from private chains only (every seed's); the DID chain's
                  spendable shown "on your id" with "Move N to private" (`purse.shield`: a payment to the own card).
                  Measured: A moved 965 → "969 private (2 chains)"; B moved 25 → "31 private (2 chains)".
              [~] Q3 token-ops make-token: genesis to the creator's one-time owner — NOT POSSIBLE from a tool: a genesis
                  is signed by its owner, a one-time key derives only from the account's wallet seed (its private
                  table), and the page makes no tokens (owner 10-10). So a genesis stays on the issuer's DID and the
                  issuer moves it to private (Q2 "Move to private" — measured). WREN's treasury stays public on purpose.
              [ ] Q4 witness fees' spendable part to a one-time owner (with F).
          [ ] A  WREN DAILY ALLOWANCE (decision 6 — escrow + program; payouts to each DID's chain, the wallet moves them
              to private: the statement already makes what a DID is owed public, and a claim naming a private key would
              link the same way while needing every claimant's key log — more than a contract's 10 related reads):
              [x] A1 THE PROGRAM — BUILT 10-10 (`contracts-src/allowance`, allowance.wasm 122,183 B, 7cdd3961…): one
                  contract per standing epoch (`Params { token, epoch }`); state = the escrow SECTION + the statement
                  ROOT + each payout's PROOF; verdict = each line's allowance paid to its DID (proven under the root,
                  `pay_key(epoch, did)`), every escrow's rest refunded; empty or a verdict, never replaced. Root
                  correctness and escrow reality: witnesses' (as every program). POT 59.26 WREN an epoch (1,000 a day
                  at B's 5 s step), CAP 2%. 2 tests; 2 mutants killed (no proof check; rest left locked); a test that
                  first could not reach the line check (an overpay broke the escrow total first) rewritten.
                  DECIMALS (owner 10-10, micro payments): `token::DECIMALS = 9` (Solana's), `UNIT` — not 18 (owner
                  asked): amounts are u128 and a split multiplies by a weight ≤ 10¹² — at 18 the full supply (10²⁷)
                  × 10¹² = 10³⁹ passes u128 (3.4×10³⁸) and `saturating_mul` pays wrong; at 9 the headroom is 10⁸; token-ops
                  make-token makes 9-decimal tokens (supply in whole tokens); the Usage preview 9 too. token.wasm
                  unchanged (4079c5a3…). WREN (0 decimals) is re-minted with 9 at A3 (nothing given out yet).
              [x] A2 PAGE — BUILT 10-10: `core::allowance` (`verdict`: the treasury's escrows to the epoch's program
                  found in its chain + the statement's owed lines → the program state + the treasury's release, all
                  worked; `payout`: an account's into its DID chain); `statement_build` sets the pot and returns each
                  owed line's proof; `statement.js` computes the statement once an epoch, posts it if missing, then
                  builds the allowance verdict if funded and undecided; the purse collects each recent epoch's payout
                  and MOVES IT TO PRIVATE (never the token creator's: the treasury stays public). `tokens-config`
                  `{ pay, allowance }`; `allowance-wasm` published. `run` now ends on a `done` that is null (it took
                  `done: null` for no answer). Core test: escrow → verdict (2 lines) → release (the rest back) → a
                  payout, once; nobody else paid; a decided program not rebuilt; an unfunded epoch no verdict — every
                  chain taken by the token with the program read.
                  DECIMALS CAPPED AT 9 in the token (owner 10-10: "18 doesn't have enough buffer, so what is the
                  point?") — 63c2b4a; token/pool/swap wasm rebuilt, every token id moved (fx test tokens remade).
              [ ] A3 B: WREN re-minted (9 decimals); Wren funds upcoming epochs (escrow each POT, `until` past the
                  epoch + margin), as a B service; reclaims what no verdict took.
              [~] A4 LIVE fx (v536) — the REFUND path: `token-live serve` with ALLOWANCE=1 made a 9-decimal test token
                  whose treasury (test account 1) escrowed epochs 0–2's pots (ACCEPTED); an open fx page (no service)
                  logged "epoch 0: the allowance's verdict and release put (0 owed)" — both puts accepted by fx (the
                  release checked by the token against the verdict). fx/fy have no reputation (the only root, Wren, is
                  the main network's), so no line is owed there: the PAYOUT path is proven by the core test only, and
                  goes live on the main network once Wren has vouched for someone.
          [ ] WT WITNESSES LIVE (before anything is value; owner 10-10 "proceed"): stake is $CRAFT, none exists yet — the
              bootstrap is the decided BASELINE (Wren) until 6 live stakers.
              [x] WT1+WT2 SEATS — BUILT 10-10 (`witness::seats`, `accepted`): drawn seats min(16, live), Wren's BASELINE
                  key (`witness::BASELINE` = its tool device's public key eb514408…, `token-ops key` prints a seed's
                  public half) a stakeless seat below 6 live, ⌈⅔⌉ of the seats needed (0 live: Wren alone; 3: 3 of 4;
                  6+: no baseline, 4 of 6; 16: 11). 116 token tests (a small-network one, with Wren's real key where
                  the seed is held); 3 mutants killed. No contract bytes changed (acceptance is the wallet's and
                  witnesses').
              [x] WT3 A WITNESS RUNNER — LIVE fx 10-10 (v537): entries reach witnesses by the WITNESS QUEUE
                  (`wallet::queue`: `Queued { token, owner, seq }` in the epoch's chained bags — `wallet::chained`, the
                  one chained-bag rule, payments' too); every token-chain put a page makes carries its new entries'
                  queue items (`chain_put_obj`: seqs past the state the core read) and `putAll` drops them; one
                  chained drop in `tokens.js` (payments + queue). `tools/token-net`: the tools' ONE network view of
                  the token (chains, definitions, key logs, claims, witness bags, beacon outputs — with the OUTPUTS LOG
                  for heights the beacon no longer keeps —, stake, programs, freeze lists, the queue) and `witness()`
                  (lot, seat, may_witness, sign, drop). `token-ops witness …` runs it. Measured on fx: Wren's key
                  (baseline, no stakers) signed A's DID chain seq 0–2 (writer, genesis, move-to-private) in order by
                  induction, then A's new private chain's receive (seq 0). Found live: a chain's first entry is drawn
                  at its epoch's first step, which the beacon's state (newest 600 steps) no longer held — the lot read
                  "not drawn" forever; now read from the outputs log.
              [x] WT4 WALLETS COUNT ONLY ACCEPTED — LIVE fx/fy 10-10 (v540): `tokens::accepted` (the page core's
                  acceptance step: the lot's output from the beacon or its outputs log, the epoch's claims, the entry's
                  witness bag, the signers' stake — each a "want" round — then `witness::accepted`); `receive_private`
                  takes a payment only once its debit is ACCEPTED, else `unwitnessed` with WHY (logged by the purse);
                  the DID-to-DID `receive` (an unchecked credit, unused by the page) REMOVED. Test lot (`tokens::
                  testlot`): six real stakers (signed pool chains staking before epoch 1, signed claims — the baseline
                  unseated: no private key needed), a beacon and outputs log, `witness()` signing as the drawn
                  committee; tests: 0/3 signatures refused, 4 accepted, 6 counted; a private receive pending →
                  unwitnessed (with why) → taken; a sale taken only once its payment is witnessed. Mutant (no acceptance
                  check) killed. The Wallet RECEIVES ON EVERY BEACON ADVANCE while open (it scanned only on opening:
                  found live — a payment made with the page open never arrived). Measured: A paid B 7, 5, 3 privately;
                  Wren's witness (fx) signed each debit; B's open Wallet (fy) took the 3 in 25 s without a reload —
                  "15 private (3 chains)".
          [x] WALLET HISTORY + STATUS (owner 10-10: "why wallet UI is so basic, no transaction history, transaction
              status") — LIVE fy (v541): a token list opening each token's page (`#/wallet/t/<id>`: balance and where
              it is, send, move to private, HISTORY newest first — sent (to whom), moved to private, received
              (private), sales of your editions — each with its STATUS chip: settling (inside the margin), waiting for
              witnesses (why in its title), accepted ✓ N). Core `wallet::status` (one stage reader from the
              announcement: the debit's amount and stamp, then `tokens::accepted`), tested at every stage. The purse
              records sends (`sent/<announce>`: kind, to, at) and stamps found payments. Measured: B's page showed its
              three receipts +7 +5 +3, each "accepted ✓ 1" (Wren's baseline signature).
          [x] A CHAIN PAYS ONCE (owner 10-10: "make that default — balance to another private account") — LIVE fx
              (v543): `send_private` moves each paying chain's REST to a fresh address of the wallet's own in the same
              write (the most that leaves its fee room; dust under min_send stays) — whoever a chain paid learns an
              address that pays nobody else. The purse keeps the rest found at once and announces it (the account's
              other devices); history hides it; the balance counts payments found and not yet taken as "arriving"
              (it read 0 while the rest awaited its witnesses). Tested: B pays A 30 of 100 — B's chain left 0, the 70
              at an address only B's scan finds, not the one A was paid at. Measured: A sent 2 then 1 — history
              "Sent to #34kdzZ" settling → accepted ✓ 1; balance 983 → 982, never 0.
          [x] KA KEEP THE ASSIGNMENT 10-10: `standing::assign` — each registry file's keepers = top COPIES=3 of the
              epoch-before's listed keepers by BLAKE3(keeper key ‖ address key) (no beacon in the rank: the assignment
              holds across epochs, a leaving keeper moves only its own files); a keeper takes its files in rank order
              within its Usage limit. keeper.js computes it each epoch → `keep.assign`; keep re-reads assigned files a
              day apart (`files.keepAt`: read only, by address key; record `a/<key>` with missing indexes); holdings
              add their found pieces (from the next epoch: holdings fix at the epoch's first tick). Live fy (B) v554:
              epoch 3 "29 assigned"; "assigned file 7f16d7f1…: 111/111 piece(s) answered". OPEN: give-to-get cannot be
              enforced (registry entries name no uploader — by design, privacy); assigned and watched each use the full
              limit (no shared budget yet); the ring ARC part dropped (needs the blocked node query).
          [ ] F  WITNESS FEES on every token: a set fee per debit, split among its signers, claimed in their chains.
          KEEPER ISSUANCE ORDER (10-10, after reading the state: the keeper loop is NOT built — nothing produces
          standing records yet): K0a the KEEPER LOOP in the page (commit holdings, answer challenges into its standing
          contract; the delegate's half with a release) → K0b a KEEPERS REGISTRY per epoch (who kept is findable) → K0c
          the statement's `kept` from it (KEEP_MIN answers, bound to the account) → K2 rework (amount = the statement
          line, proven under the root; appended by anyone) → K3 witness gate → K4–K6. $CRAFT decimals 9 (doc said 6).
          [x] K0a KEEPER LOOP 10-10: the node refuses NodeQueries from web apps (freenet-core "Blocked NodeQueries
              from contract web app") → a page's keeper is named by its MEMBER KEY (hex; standing PEER_MAX 32→64,
              standing.wasm 47f3a4ca) and proves only what CRAFTWORKS keeps: holdings = pieces (`files.pieces`) of the
              files `keep` keeps whole (`keep.holdings(epoch)`, fixed per epoch in table keep `h/<epoch>`). keeper.js:
              after login, open once an epoch, answer every sampled height since the last (catch-up; the beacon read
              into the core first — beacon.js takes its reads out). Live fx v549: epoch 1 holdings 15 files / 776
              pieces committed; height 1753 answered (16 pieces sealed in the worker, signed). Owner 10-10: domain is
              ours only; next a FILES REGISTRY (root, size, epoch; per-bag size sums; renewed by keep; give-to-get base
              copies) → K0b keepers registry → KA assignment by BLAKE3(beacon ‖ keeper key ‖ root) (arc dropped: needs
              the blocked query); target = base copies (issuance) + paid copies.
          [x] FILES REGISTRY 10-10: `wallet::registry` Listed{address key, size} ("CWFL") in chained bags per standing
              epoch; live = this epoch + last (holders re-list each epoch). `files::address_key` (every piece address,
              opens nothing) + `fragment_at`; core `registry_pieces(ak, size)` = k+EXTRA fragments per generation (a
              keeper's piece list without the file key). One chained door: `index.bag.chained/chain` (tokens.js moved
              onto it; `stealth_room` → `chained_room`). keeper.js lists own whole files each epoch; `keeper.network(e)`
              → Usage › Kept "Network: N files · bytes". Live fx v550: "1 file(s) listed · 105 KB".
          [x] K0b KEEPERS REGISTRY 10-10: `reputation::keepers` Keeper{did, cred, key_seq} ("CWKP") in chained bags per
              standing epoch; `listed(items, log_of)` → (did, record key) verified by identity's `credential_node`.
              The chained rule moved to its bag: `craftworks_bag_contract::chained` (bag.wasm f5c35985 and allowance.wasm
              7cdd3961 unchanged; wallet re-exports). keeper.js lists itself each epoch; Usage › Kept shows keepers.
              Live fx v551: "1 file(s) listed · 105 KB · 1 keeper(s) this epoch".
          [x] K0c STATEMENT KEPT 10-10: `standing::record::{kept, KEEP_MIN=4, kept_accounts}`; statement e counts
              keepers listed in e-1 whose record has holdings + ≥4 answered heights. Page (`statement_build`) and
              witnesses (token-net `kept`, token-ops reads standing.wasm beside token.wasm) — one rule. Record name
              owned by `standing::keeper_peer` (core keeper fns and beacon-step's sealed_hash derive it; JS no longer
              names it); record id `standing_contract::Params::keeper(..).id(code)` (standing.wasm 47f3a4ca unchanged).
              Live fx v552: "epoch 2: … 1 account(s) kept the epoch before". Fixed: allowance verdict with nothing
              escrowed resolved `{}` → `v.puts.length` threw (v553).
          [x] KA follow-ups 10-10: every logged-in account with limit > 0 registers as a keeper (holdings or not); every
              holder re-lists the files it keeps whole (own, watched, assigned) — a file stays listed while anyone keeps
              it. Live fy epoch 4: "57 file(s) (29 assigned), 3375 piece(s); 57 file(s) listed".
          [x] BOOTSTRAP (owner 10-10): keeper pot ungated while < KEEPERS_GATED_FROM (1000) accounts kept; weight =
              rep + GATE floor; lines for zero-rep keepers; allowance stays gated. TOKEN.md gate paragraph reconciled.
          [!] TOKEN RE-KEY FOUND 10-10: token.wasm changed be2d1f2d → 3431346f (552e20f, prolly list move) → d4dd92e2
              (c7464fb, identity STANDING_DOMAIN) — the token contract links identity + prolly, so every chain moved
              address; fx/fy test chains intact under be2d1f2d (`token-ops chains` with the old wasm: all found).
              Wallet status now says why ("its chain (…) is not on the network").
          [x] FROZEN CONTRACTS 10-10 (owner: "proceed"): contracts/FROZEN pins token.wasm d4dd92e2 + signer.wasm
              f9fc78b0; contracts-src/build.sh refuses other bytes unless CONTRACT_VERSION_BUMP=<name> (owner's say);
              publish refuses a mismatch. Controls: token rebuild from today's source REFUSED (874e8b2e — the standing
              crate's later changes would have re-keyed a third time); bag rebuild copies; a tampered token.wasm
              refused at publish. OWNER 10-10: "nothing deploy yet. no need to bump. we'll do migration on first production
              deployment" → token.wasm UNPINNED until then (FROZEN keeps the signer; a note holds the token's place),
              rebuilt from source 874e8b2e. OWNER 10-11: NO MIGRATION ("Nothing really being used by user") — the
              release re-keys the token contracts; $CRAFT and WREN start fresh on the main network (no "moved" entry).
          [x] K2 KEEPER MINT = STATEMENT LINE 10-10: `Body::KeeperMint { epoch, root, proof, amount }` — amount exactly the
              chain owner's keeper line under `root` (`reputation::statement::line_proven`, now the allowance's check
              too); appended by anyone with work; once per epoch; stamped once the epoch began. The contract no longer
              reads standing records (its second KEEP_MIN=6 gone; token no longer links the standing CONTRACT crate).
              `Keepers { rate, half_life, start }` = the epoch POT. token.wasm b338db70, allowance.wasm 55e03278.
          [x] K3 WITNESS GATE 10-10: `wallet::statement_accept` in `may_witness` — a KeeperMint is witnessed only under
              the root ACCEPTED for its epoch. Test: unwitnessed → refused; another root accepted → refused; its root →
              signed.
          [x] K4 ISSUANCE 10-10: `wallet::craft` — $CRAFT's ONE definition (MAX 1e9, 9 decimals, POT 61,035/epoch,
              HALF_LIFE 8192; genesis 0, no authority: anyone puts it) and `keeper_pot(e)` = 90% of the pot, cap 2%;
              both statement builders (page, token-net) use it. `keeper::mint` (core): a keeper line of an ACCEPTED
              statement → a worked KeeperMint on the DID's $CRAFT chain (+ $CRAFT's contracts if absent) → witness
              queue. statement.js mints EVERY keeper line of the last 3 epochs (anyone's: a keeper offline is paid).
              Fixed on the way: (1) the witness read the queue by SUPPLY epoch (4096), pages write it by STANDING
              epoch (1024) — the witness now reads standing epochs; (2) page and witness computed the statement 2
              heights in and disagreed on `kept` (records still settling) — `statement::SETTLE` = 32 heights for both,
              lot at SETTLE+2, and a page posts its own root beside another's. Live fx/fy v559: "epoch 5: 2 keeper
              line(s) minted as $CRAFT stake"; Wren SIGNED $CRAFT 08e08556…/45caba3e (A) seq 0 and …/1ead752b (B) seq 0.
          [x] K5 $CRAFT IN THE WALLET 10-11: `wallet::View` + staked + its keeper mints (epoch, amount, stamp); the wallet
              lists $CRAFT first (`craft_id`), its total counts stake ("staked (locked: earned by keeping)"), its history
              "Earned by keeping" per epoch; Send hidden when nothing is spendable. Live fx v561 (A): CRAFT 2,441.40625
              staked = epochs 5 + 7 × 1,220.703125 (each the 2% cap: two keepers; the rest never minted).
          [x] K6 ISSUANCE MONITOR 10-11: statement_build's `issuance` {keepers, total, top, pot}; `statement.issuance(e)`;
              Usage › Kept "$CRAFT issuance" — the last 5 epochs: keepers paid, minted, % of the pot, largest share.
              Live fx v562: epochs 5–8 "2 · 2,441.406 · 4.44% · 50%", epoch 4 "0". OPEN: the split by LINEAGE (needs the
              reputation tree's lineage per line), below-gate claims (none possible now: the statement pays only kept
              lines; a witness signing a mint under another root is refused by K3).
          WITNESS COMPLETENESS (10-11, owner order: after keeper issuance): S1 domains + guarded signing → S2 staking
              (writer entry on the $CRAFT chain, StakeClaim, claims registry; pool = $CRAFT) → S3 the page's witness
              loop → fees F → liveness lapse.
          [x] S1 10-11: identity CLAIM_DOMAIN (in SIGN_DOMAINS) + WITNESS_DOMAIN (NOT: only `WitnessSign`), one owner
              of both message forms (`claim_message`, `witness_message`; token's StakeClaim/WitnessSig call them).
              `Request::WitnessSign { chain, seq, entry }`: home site only, the place saved before the signature,
              another entry there refused (`Why::Equivocation`) — the TOKEN §7d rule. Page door `identity.witnessSign`.
              Test: same entry → same sig; another → Equivocation; TokenSign refuses a witness message. token.wasm
              ad470883.
          [x] S2 10-11 (unit-tested; live with S3 — once stakers claim, a committee needs 2 signatures and Wren's
              baseline alone no longer suffices): the lot's POOL is $CRAFT (page: `craft_id`; witness tool: pool
              `craft`). `Wallet::adopt` (this device made the chain's writer); `keeper::claim` — staked $CRAFT claimed for
              the next open claims epoch (supply epochs; frozen LEAD before), key = member key, signed via TokenSign
              (CLAIM_DOMAIN); `keeper_claim` binding; keeper.js claims once a standing epoch. Test: claim holds, the
              lot's stake check finds the key (stake_at keys), claimed once.
          [~] S3 10-11 (unit-tested; live check pending: claims take effect at claims epoch 3 = height 12,288 on fx):
              core `witness::entry` — THE WITNESS RULE (`may_witness`) over what the page read, wants collected and
              asked first; `Verdict { NotSeated | Refused(why) | Sign { chain, seq, entry } }`; `out_at` shared.
              packages/witness.js: every 4 heights, this and last standing epoch's queue → seated + rule holds →
              `identity.witnessSign` → the witness bag. Test: B's receive — all six drawn stakers Sign its exact hash;
              an unclaimed key NotSeated. Live so far: the new $CRAFT (82e7a9ab: token.wasm ad470883 re-keyed it)
              minted again for epoch 8, Wren signed 82e7a9ab…/45caba3e seq 0; `keeper::claim` quiet while $CRAFT absent.
          [x] F WITNESS FEES 10-11 (unit-tested; published to fx after the S3 live check — token.wasm 84325c4d re-keys
              $CRAFT): `wallet::fees::count` — the ONE count (page `witness::signed`, tool `Reader::signed`): each
              signature on an epoch's queued entries by a key SEATED for its place, once per seat, to its claimant.
              Statement Line + `witness` (64 bytes), Pots.witness = `craft::witness_pot` (10%, cap 2%), roots never.
              KeeperMint + `fee` = the line's witness, credited SPENDABLE (keeper amount still locked); witness-only lines
              mint. Wallet: "Earned by witnessing" rows. Tests: statement 3:1 split + cap + root never; count 4 seated,
              stranger and other-entry sigs nothing, a place once; mint 40 locked + 30 spendable, wrong fee refused.
              OPEN: statement-place signatures not yet counted (only queued entries).
          [x] EXPLORER 10-11 (owner: "more transparent … less prose. like a block explorer"): `#/explorer` (System) —
              tables only: Clock (height, standing/claims epoch, next claims epoch, entrants close), Statements (roots
              posted, accepted n / waiting why, keepers paid, $CRAFT minted), Witness lot (claims epoch c and c+1:
              account, stake, key, this node), Witness queue (token, owner, seq, entry kind, stamp, signatures,
              accepted / waiting / missing), Registries, This page (keeper, witness). Bindings `clock`, `queued_read`,
              `claims_registry_id`, `claims_read`, `entry_status`, `statement_status`. Refreshed every 8 heights. Live
              fx v565 at 9,688: showed the re-keyed claims (no entrants) and old chains "not on the network". Fixed: an
              unreadable chain was "seated, refused" — now not seated (v566).
          [x] APPS RESTRUCTURED 10-11 (owner: "wallet, usage and explore … not structured"): one question each —
              WALLET = money (Tokens · Contribute · Earnings: the contribution level/split and ledger moved in from Usage);
              NODES (replaces Usage; `/usage` opens it) = the account's machines and their work (Nodes: account row from
              its statement lines + the witness seat; per node from its OWN standing record — pieces, bytes, answered
              this/last epoch, last answer, seat · Keeper: this node's limit and kept files · Data used: the month);
              EXPLORER = the public network only ("This page" removed). Duplicates removed (network line and issuance
              lived in Usage too). Bindings `keeper_record_id`, `standing_read`; statement `paid` lines. Live fx v567.
          [x] PER-NODE LIMIT 10-11: `limit/<member key>` in the account's `kept` table (fallback: the old account-wide
              row, then the default); `keep.limits(keys)`; Nodes shows each node's. Live fx v568: "512.0 MB" carried over.
          [x] SEAT NODE 10-11: only the account's node that answered the most challenges last epoch (ties: lowest key)
              claims — every node computes it from the public records (before: every node claimed, the registry's merge
              kept a hash-random one). Multi-node not tested live (fx/fy accounts have one node each).
          [x] Q4 FEES PRIVATE 10-11: the wallet's receive pass shields any spendable $CRAFT on the DID chain (witness fees)
              to a private address, like the allowance; the keeper share stays there locked (the lot's weight).
          [x] STATEMENT FEES 10-11: `fees::count(queued, statements, reads)` — a statement root's seated signers count
              too, only where the root reached the committee's need (the baseline's seat counts toward it, earns
              nothing). Page passes the epoch before's posted roots; the tool reads them. Test: 4 signers of the
              accepted root counted once each; a root 2 signed pays nothing. Live fx v570.
          [x] DECAY 10-11 (code + tests; contracts rebuilt and published after the live S3 check — Line grew, token.wasm
              re-keys $CRAFT): `reputation::decay` (full ≤ DECAY_AFTER=30 absent epochs, then halving per DECAY_HALF=30),
              `reputation_active` (each vouch × its voucher's decay). Statement Line + `active` (72 bytes) carried from the
              previous ACCEPTED statement (`statement::lines` reads its public blocks; `fees::statement_accepted` picks
              it, page and tool alike) and refreshed by the epoch before's activity (kept, witnessed, vouched:
              `active_of`). Tests: decay steps; an absent voucher's vouchee gets less, its own reputation does not;
              active carried/refreshed; 300 lines read back from blocks, a withheld root asked for.
          [~] BACKGROUND KEEPER + WITNESS (#3, owner 10-11 "proceed 1-5"): the identity delegate runs them with no page open.
              [x] 3a 10-11: the rules (tokens, wallet, editions, allowance, keeper, witness) moved to crate
                  `craftworks-rules` (pure: no node library) — core re-exports them; the delegate links them (it cannot
                  link core: freenet-stdlib 0.10's unconditional `__frnt_set_id` export collides with its 0.12). Core's
                  page bindings behind a default `page` feature. identity.wasm 9f74563 (1.84 MB).
              [x] 3b 10-11 (unit-tested; publish + live check next — identity changes: everyone enters their PIN):
                  the delegate's WITNESS round (`delegate/src/witness_round.rs`): the home page hands a WitnessMandate
                  over (token, idlog, bag, beacon code, beacon, pool; lists the member for upkeep, ticks); each wake-up
                  the next member in turn whose page is away reads beacon + queue (standing e-1, e), runs
                  `witness::entry` (the page's rule) per item, signs through the SAME guard as the page
                  (`upkeep_witness_sign`) and PUTs the signature into the entry's witness bag. The queuing page makes
                  each entry's empty witness bag (core `bags` on a chain put): a delegate's new contracts do not
                  propagate (freenet #5542). Test: a drawn staker, page open → no round; away → one signed put,
                  verified; next wake-up → nothing (settled).
              [x] 3c 10-11 LIVE (fy's page closed: its record gained an answer at 12572, made by its delegate): the KEEPER MANDATE (`Request::KeeperMandate`: standing +
                  beacon codes, beacon, the epoch the page opened, its hosted pieces) and the delegate's keeper round
                  (`delegate/src/keeper_round.rs`, on the shared `reads.rs` round): with the page away it opens a new
                  epoch on the same holdings, finds each sampled height since the last, SEALS ONE PIECE A WAKE-UP
                  (seconds each, by design; kept needs KEEP_MIN answers an epoch, no per-height deadline) and puts the
                  answer as an UPDATE whose delta is the merged record (no code in the delegate). Signs only
                  STANDING_DOMAIN (`upkeep_standing_sign`). Test: page open → nothing; away → one seal a wake-up, the
                  answer holds and checks against the real seal; answered once.
              [x] 3d 10-11 LIVE (fx and fy pages both signed epoch 12's root 149381c0) STATEMENTS WITNESSED BY PAGES (found: only Wren's tool signed statement roots — "no one must
                  stay online" broken): `witness::seated` (one seat check, entries and statements), `witness::statement`
                  (the root THIS page computed, signed at `witness_place(e)` when seated); witness.js signs it through
                  `witnessSign` (equivocation guard: one root per epoch per member).
          [x] DEDUP 10-10 (owner: "ensure there is no duplicated method/foundation/primitive"): identity's
              `credential_node` is the ONE credential rule (token writer + keeper mint + signed vouch); `node.read` the
              page's ONE GET-into-core (identity, editions, beacon); `tools/node-io` the tools' ONE put/get/container and
              the beacon's standard params (token-live, token-ops, beacon-live, health-watch).
          [ ] K3 WITNESS GATE: may_witness checks the reputation gate for a KeeperMint.
          [ ] K4 ISSUANCE BAG: claims listed per token per epoch.
          [ ] K5 PAGE: claim each finished epoch (needs the page's standing answers running).
          [ ] K6 MONITOR: the issuance page (per epoch: paid, total, concentration, by lineage, below-gate).
      [ ] 28 EDITIONS ON THE ITEM PAGE (was "shop"; owner 10-10: no separate app — buying and selling are embedded in
          the item kinds app) — sell an edition on demand over the wallet core. Phases (10-10, all local):
          [x] S1 CORE — DONE 10-10: `core::editions` (edition read over its records, `buy`, `collect_copy`,
              `copies_of`) as steps want/sign/done; `wallet::Asking` (a device that signs by asking the delegate, one
              round per entry); bindings `edition_read/buy/collect/chain_id`, `beacon_height`, `not_there`.
          [x] S2 DELEGATE — DONE 10-10: token entry messages carry `ENTRY_DOMAIN` (owned by identity);
              `Request::TokenSign { message }` signs one with the member key, home site only (`NotAnEntry`, `NotHome`,
              `NoSession` refused). Credential + key seq come from the account's devices contract. Full-release item.
          [x] S3 FINDING — DONE 10-10: the item lists its editions in its own `meta.editions` (hex ids; only its author
              writes the row; edited by the existing item edit, merging meta). `editions::item_id(ref)` is the ONE
              derivation of an item's 32-byte token id; `of_item` shows an edition only if it names this item and its
              creator is the item's author. Bindings `edition_item_id`, `edition_of_item`.
          [x] S4 ITEM PAGE — BUILT 10-10 (not yet run in a browser: S5): `packages/editions.js`, placed by
              item-page before the comments. Reads `meta.editions`, shows each edition the item shows (name, numbered
              or copies, left of cap, royalty, the viewer's copies), Buy (pay + paid mint, then collect), and for the
              author a form (name, price, copies, numbered, royalty %) → `edition_create` puts + `items.editItem`
              with `meta.editions` appended. Set up by `editions-config` (`{ beacon, pay }`; default `{}`: no section).
              A buyer that created the pay token begins its chain with the genesis in the same put.
          [x] S5 LIVE fx/fy — DONE 10-10 (site EckhKsQW… v520, editions-config from `token-live serve`: a ticking
              beacon + pay token P whose creator is B): A (fx, did 5hSRce…) on its post "Count test" made editions
              Gold (10) and Silver (5) through the form; B (fy, did 34kdzZDX… = 1ead752b…) pressed Buy on Silver:
              its P chain began (genesis) and paid, the paid mint went into record 0, copy #1 collected — every entry
              signed by fy's TokenSign; B's page then read "4 of 5 left · you hold #1", and A's node on fx "4 of 5".
              Found live: a stray "null" child (fixed); a "no money" refusal that named nothing — it now names the
              buyer, the token, its chain and the token's creator (it showed the test had the wrong DID).
          NEXT (not built): the item's author sees sales/earnings; B's P balance shown; resale through the swap.
      [x] 18 APPS OUT OF THE TOKEN — DONE 10-09. NEXT: NFT = Craftworks item (mint names the item id, optional version
          pin, the token the owner of record; a standard "Craftworks items" token, only the item's owner mints, once).
      [x] 17 BATCH-AUCTION POOLS (TOKEN §5) — in parts:
          [x] 17a CLEARING (`clear.rs`): limit orders (an LP's curve = a ladder of them, built by its client), ONE
              uniform price maximising matched A, ties → smaller imbalance → lower price; short side whole, long side
              pro rata (rounded down, the rest to the earliest); buyers pay ceil, sellers get floor (B dust stays in the
              batch). 6 tests; 10 mutants killed (2 after tie cases, one found by search).
          [x] 17b the POOL (kind 8, state = params) + ORDER entry (a debit held for (pool, epoch), stamped before close)
              + SETTLE (refund, once, from settle) + BOUGHT (credit in the other token's chain, once, cites the order)
              + the ORDER REGISTRY (kind 9) frozen at settle; no cut over an open order. 108 tests; 13 mutants killed.
          [x] 17c THE WITNESS RULE for settlements: `wallet::batch` (the registry's pointers that are an ACCEPTED Order
              of this pool and epoch, in the chain of the token its side gives — anything else skipped alike by
              everyone; a failed read → that witness does not sign) cleared; `Settle`/`Bought` only as that clearing.
              110 tests; 7 mutants killed (2 after a membership test).
          [x] 17d LIVE fx/fy (`token-live pool`): pool + two orders + registry ACCEPTED; an order at the close and a
              settlement before settle REFUSED; a pointer after settle ignored (2 held); cleared at 2 (250 A for 500 B);
              all four settlements ACCEPTED; a second purchase REFUSED; balances 1: 750 A / 500 B, 2: 250 A / 500 B —
              both tokens conserved. (Witness recomputation itself: unit-tested; live witnessing needs the staking
              setup of the witness mode.)
      [x] 17 BATCH-AUCTION POOLS — DONE 10-09.
      [x] 16 REPRODUCIBLE CONTRACT BUILDS — FIXED 10-09: token and standing were NOT reproducible — the same commit built
          in two checkouts gave two hashes (standing d4a58a72 / 87552c5a vs 09cfdbc8 committed; token ff19c4ca vs
          caed367c). Measured cause: location, not content — no path is in the bytes (strings diff shows code layout
          only), the path remaps had no effect, but two checkouts built from ONE fixed path gave identical bytes (Cargo's
          metadata for path dependencies at the repo root carries their absolute path). Fix in contracts-src/build.sh:
          rsync the sources to /tmp/craftworks-contract-build (a lock keeps builds apart) and build there. Verified: a
          second checkout gives token bcc27cbf / standing 43fe3f2f, identical; beacon (no root deps) unchanged
          c7b91ff4. Token re-keyed (dev mode). devices.wasm will change on its next rebuild — tied to the full
          release; signer.wasm frozen, never rebuilt. vest / misdeed / operators re-run live on the new bytes: same.
      [x] 15 STANDING CONTRACT — BUILT + LIVE 10-09: `contracts-src/standing` (own workspace, standing.wasm 09cfdbc8), one
          per peer (params: the beacon's code + id, the peer); its record checked FROM SCRATCH against the beacon and,
          for heights it no longer keeps, its OUTPUTS LOG — all read in one round; copies merge record by record. 1 test
          on a REAL beacon (an answer older than its keep: from the log); 4 mutants killed (1 after a recent-only case).
          LIVE fx/fy (`BEACON_START=2040 token-live standing`): beacon to 2752 (keeps 2153..), a record of 12 answers
          (1 past the keep) ACCEPTED on Y; one answer moved and re-signed REFUSED. Payout amounts wait on economics.
      [x] 14 THE WATCH (equivocation detection) — BUILT + LIVE 10-09: `wallet::equivocations(bag sigs, registry claims)`
          → (staker, the Slash to append). 99 tests; 3 mutants all EQUIVALENT (the key filter is an optimisation —
          `equivocation` checks the signatures itself; ed25519 is deterministic, so one key signing one entry twice gives
          the same bytes). LIVE fx/fy (witness mode): the watcher read 18 signatures at a place (16 honest + 2 by staker
          20 on other entries), found staker 20, its burn ACCEPTED, stake 50 → 0. Running it continuously = rollout.
      [x] 13 BACK-DATED ENTRIES — BUILT 10-09: a witness signs no entry stamped more than an epoch (FRESH) behind the
          beacon (an older epoch's committee is known: back-dating would choose it); accepted entries stay accepted.
          98 tests; 3 mutants killed. Witness-side only: token.wasm unchanged (caed367c).
      [x] 12 LOT HARDENING — BUILT + LIVE 10-09: CLAIMS REGISTRY per (pool, epoch) (kind 7) frozen LEAD (512)
          steps before the epoch: no selective claiming after an output is known; the lot fixed by the PLACE —
          predecessor's stamp + margin + 2, floored at the entry's epoch's first step — so two entries at one place
          share one committee (a fork gets no friendly committee); one try an epoch remains. accept takes the
          predecessor; cited() returns each cited entry's predecessor. 97 tests; 8 mutants + 1 re-run, all killed.
          LIVE fx/fy (`BEACON_START=3544 token-live witness`: a test beacon started just before the freeze, so the run
          waits 110 s, not 10-40 min; the first try from height 1 ran out of its 40 min at 3470 on a loaded machine):
          16 claims registered at 3550 (freeze 3584); a claim after the freeze changed nothing (16 held); every honest
          entry drawn 16 / signed 16; the buried fake and its payment refused by all; 3's wallet Ok(16) in 30 ms; the
          equivocating staker burned. token.wasm caed367c.
      [x] 11 BEACON OUTPUTS LOG — BUILT + LIVE 10-09: one contract per 4096 heights (beacon wasm, kind
          LOG 0x4c), filled from the beacon's FINAL steps, a held height never changed; token-live's ticker records it;
          readers fall back to it past the beacon's keep. Found: without it an account idle past the beacon's keep could
          never be witnessed again (the predecessor's lot unverifiable). Beacon 14 tests; 6 mutants killed (1 after a
          duplicate-height case was added).
          LIVE fx/fy (`token-live outputs`): beacon fast-forwarded to 700 (keeps 102..=701); heights 1, 2, 50, 99 read
          from the log and 300, 650 from the beacon — 6 of 6 exactly as computed; a forged output for 50 changed nothing;
          one for 4000 (never held final) REFUSED. beacon.wasm c7b91ff4.
      [x] 10 WITNESS MISDEED BURN — BUILT + LIVE 10-09: `Body::Misdeed` (key, its signature, the signed credit): the node
          reads the cited chain and, where it can say (unfrozen, held back to the debit's stamp), finds no debit → stake
          and unbonding burned. One home for "the debit a credit cites": `debit_for` (contract, wallet, misdeed). 96
          tests; 9 mutants + 3 re-runs after precise cases, all killed. LIVE fx/fy (`token-live misdeed`): a misdeed over a
          REAL receive REFUSED; over the buried FAKE ACCEPTED, stake 600 → 0. token.wasm 014d49a9.
      [x] 8 OPERATORS / setApprovalForAll (TOKEN §1b) — BUILT + LIVE 10-09: operators list per (token, owner), spans
          kept, append only extends the past; spends by an operator on at their stamp; read only when needed. 94 tests,
          20 mutants killed. token.wasm 6f0d1dca. NEXT (contract/mechanism, buildable now): beacon entropy mix → beacon
          output history → refuse far back-dated entries → equivocation detection → standing contract → batch-auction
          pools → pooled lending.
      [x] 7 VESTING (TOKEN §4a) — BUILT + LIVE 10-09: Vest (debit of the schedule now) / Vested (anyone appends a step
          once the beacon reaches it, once, exactly as scheduled; never taken back). Found live: a first copy skipped the
          time rule (an early claim ACCEPTED on a fresh chain) → time rule from scratch + the witness applies all timed
          rules (`timed`, shared with append_check) at the entry's own stamp and refuses stamps ahead of the beacon.
          91 tests; 20 mutants killed. token.wasm 026fd3d2. Not built: setApprovalForAll (one approval for all items).
      [x] 6 WITNESSES BY LOT, weighted by EARNED STAKE (TOKEN §7a) — owner 10-09: "foundation first", the token's
          issuance designed later; built generic (any locked stake), keeper rewards plug in as its source later:
          [x] 6a STAKE entry (6219feb) (part of a chain's balance locked as witness stake; released after a delay) + burn on a
              fraud proof (one key, two witness signatures at one place)
          [x] 6b the DRAW — public lot (no global total for a VRF): stake claims, exponential-race tickets in
              fixed point, the k lowest; measured 100/200/700 → 9.7/20.1/70.1%, seven sybils of 100 → 69.3%
          [x] 6c WITNESS SIGNATURES (5b6f469) (an entry counts once enough drawn witnesses signed; each signer's stake
              read from its chain)
          [x] 6d wallets verify by witness signatures; checkpoints + vouches removed — `wallet::accept` (one entry's
              committee signatures; lot = claims of its stamp's epoch, beacon output at stamp+1), `wallet::may_witness`
              (the INDUCTION rule: the chain UP TO the entry passes the contract check — so its citations are checked in
              full, not only the last RECENT — not forked; predecessor accepted; every cited entry accepted),
              `wallet::cited`, bag codecs for stake claims + witness sigs. Found in self-review and fixed: checking the
              whole chain let a buried receive of a REAL accepted send to someone else through (test added). Committee
              16 / need 11 = placeholders. 83 tests; 7 mutants, 6 killed; 1 survivor explained (the receive-pick
              predicate in `cited` — the prefix's contract check refuses a mismatch first). token-live: `wallet` mode
              removed (6e adds `witness`); `cut` step 11 now reads A's chain whole across its cut. token.wasm 8008e8f9.
              Open for 6e: should a witness refuse an entry stamped far behind the beacon (old-stamp first copies
              have a committee known in advance)? A cut's witnesses must audit its history (`cut::whole`+`audit`) in
              their `holds`.
          [x] 6d2 stake bound to its keys and its epoch (found preparing 6e): a claim's key must be one its chain's stake
              burns for (writer, or `Carried.retired` — writer keys retired while staked, carried by cuts, cap 16);
              stake read as held before the claims' epoch (`wallet::stake_at`), so acceptance never changes later;
              UNBOND = 2 epochs. 86 tests; 12 mutants + 3 re-runs, all killed (retire-always showed a redundant
              condition: removed). token.wasm 5a32b9ea.
          [x] 6e LIVE fx/fy (`token-live witness`, 10-09): 16 stakers received and staked 50 each in a pool token (16/16
              ACCEPTED); beacon fast-forwarded to epoch 1 (height 4098) in 1347 s (~3 steps/s); 16 stake claims in the
              stakers bag; in token A every entry of 2's chain (7) and 3's receive drawn 16 / signed 16 into its witness
              bag; 4's buried fake receive REFUSED by every member ("a receive whose send is not in its sender's chain"),
              5's receive of its 3000 refused too ("not witnessed"); 3's wallet accepted its 300 from the bags alone —
              Ok(16), 16 stake chains read, 30 ms; 5's wallet refused; staker 20's double signature burned on Y (stake now
              0, still 50 as counted for epoch 1). Run on token.wasm 5a32b9ea; the commit's 9f0b0919 adds only the bag
              address helpers (`wallet::stakers_bag` / `witness_bag`), no contract rule.
              Notes: the epoch wait (4096 steps) dominates any live test — start a test beacon near a boundary if it
              matters; claims bag cap 1024 items per epoch (enough now); beacon keeps 600 steps, so an OLD entry's lot
              output needs a record of past outputs before wallets verify old entries.
      (was: backed by PROVED STORAGE — superseded by earned stake, see TOKEN §7a)
          first; closes prevention of double spends, receiver-only history checks, partition fill/refund
          — and REMOVES checkpoints + vouches outright (owner 10-09: no token is live, no old history to keep)
  rule. Later, separate programs: distribution, staking, pools, keeper issuance.
  Found while building 1: a sender's cut broke the receiver's recent receives (re-validated from scratch, no evidence
  in them) → new citations strict at update, old ones lenient (TOKEN §2). Open: a fresh PUT can carry an unshown
  receive hidden by a cut — the wallet refuses it (TOKEN §8 item 5).
  Owner 10-09: "prolly trees are traversable; if not available, never make a network request" (a 60 s wait is what
  we built to avoid) → history + received set built WITH PARITY, the cut carries root parity; the wallet never fetches
  (`Fail::Need`). Next with the page wallet: the core's tree-by-root session for `blocks.fetch` (TOKEN §8 item 4).
- [ ] Proofs: DEFERRED until rewards pay (owner 10-07); low-cost plan in REWARDS §7 item 5. Next on the track: treasury
      pass + statements + shadow ledger (REWARDS §7 item 4).
- Decisions recorded in REWARDS: carriers = holders weighted by demand; users are the keepers; never paid to own
  account/nodes; a pass buys the private (public stays free); §4a what is signed vs provable.
- Nodes: all on freenet 0.2.142; 7509 + B `--hosting-mem-share 0.5`; B also `--max-hosting-storage 8589934592` (owner 10-07 22:40: the default 512 MiB was full at ~3,070 contracts, a publish evicted 440/h and accepted pieces went unserved; drop-in zz-hosting-storage.conf).
- Upstream: #5750 updated (head c5f584be) + reply; #5828 opened for #5785; both await maintainer CI approval (owner:
  do not ask). Unanswered-GET report uploaded from B: code 6YRSRD (9 unanswered + 9 NotFound of 100 small, listed in
  the report message).

## Level groups — real encryption for PRO / VIP (owner 10-07; REWARDS §5a "Who hands over a key")
Reuse groups (circles) + ask/admit + delegate upkeep; any member admits; honor system; lapsed removed by any member.
- Identity changed for this (owner 10-07: "do both"): 5dea06e6 → 3c186609 (44f170bf went to fx/fy only, before the
  review's fix: `lapsed` counted in ANY space against anyone but the owner — now level groups only, never an admin;
  an unknown level reaches nobody). On fx/fy a PIN login handed the member over (earlier builds' upkeep retired, keys
  gathered). Published to the 3 sites + B: everyone logs in once with their PIN.
- DELEGATE path measured: a new account at PRO asked with fy's page closed → fy's delegate admitted it (code `level`,
  epoch 2) and it read the sealed post in 41 s. Earlier, fx's ask failed at the delegate's key-log read ("no key log")
  while fy's page read fx's card — cause unknown; the delegate now says which (none answered / N bytes unread).
- [x] L1 not needed: admitters read the asker's card (contributions are on it).
- [x] L2 Per-creator PRO / VIP groups (`groups.of("level:pro")`), policy "members may invite"; made when a creator first
      gates an item.
- [x] L3 A gated item SEALED into its creator's level group (audience `level:pro` / `level:vip`, as role:/list:/circles).
- [x] L4 A reader at the level ASKS to join the creator's group (existing request bag) on opening a gated item.
- [x] L5 Admission checks the asker's card level — page upkeep (JS) and the identity delegate (Rust `delegate/`, no page).
- [x] L6 Lapsed members removed by any member (page + delegate), the group moving to a new key.
- [x] The picker's note says sealed now. Tested on fx/fy: fy's VIP post → teaser + sealed in "VIP of #34kdzZ"; fx (VIP)
      opened it → asked → fy's page let fx in → fx read the sealed body. Lapse: gov tests only (not run live).

## MLS + DAG, composed (owner 10-07: "evaluate the design and make it work") — ARCHITECTURE §3 `ordering`, §5 Ordering
Evaluation (from the code): acts were sorted by the writer's claimed time (gov replay), so a member whose clock is
behind had an act replayed before the grant it rested on (gov test `a_clock_behind_drops_an_act_a_causal_time_keeps_it`
shows the drop); a missing act was invisible; history was one `prev` per epoch (Ivvor's space: one row cut all of it);
and the add path committed BEFORE recording its act (against "acts decide, MLS carries out"). gov and the delegate are
untouched (identity stays 5dea06e6).
MEASURED on fx/fy (DAG test 06:43): re-adding a removed member churned the group (epochs 12 → 17 in two minutes): asks
to "welcome again" about welcomes from before the removal waited while the member was out, then each was answered once
they were back (a remove + an add each, making more dead welcomes and asks). Fixed: the inviter keeps the tag of its
newest welcome per person and space; an ask about an older one is marked answered and not acted on. After it: one dead
welcome (a key package on fx's card offered by its other device muxrky2j, not held by this one — fx renewed its card),
then joined at 35 with 35 earlier epochs kept; epoch 33's row "prev+8 back".
- [x] `ordering` type `dag` (replaces the planned `log`): deps = heads seen (≤8), at = max(now, latest counted + 1),
      a clock >1 h ahead not followed; only COUNTED acts move the clock (review: a refused row could push it).
- [x] roles: every act / published member act stamped; `r.missing()`; trace "acts N (M naming what they saw)".
- [x] keys: open rows carry `back` (e-2…e-9, from the epoch before's own row: on its branch); history walks every link,
      nearest wins, crosses broken rows, reports the highest gap; mend adds `back` to rows that lack it.
- [x] conversation.invite: the `added` act first, then the welcome; stale welcome-again asks dropped (newest tag kept).
- [x] (Corrected: `muxrky2j` is a key-package BATCH id, not a device.) The dead welcomes on re-add, measured: after a
      removal fx retried welcomes it had already joined (spent packages) and two inbox passes (chat + upkeep) could take
      one welcome at once. Fixed: accept() one at a time; a welcome tried once per page (retried only if not dead);
      only each space's newest welcome tried; a joined welcome marked done. Measured after: remove → 36, re-add → 37,
      joined with 37 earlier epochs (one epoch each way; before: 12 → 17).
- [x] Reconcile (owner 10-07: any node advances any request; the delegate commits too): `conversation.reconcile` —
      in by the acts, not in the group → added, members who may invite taking turns (`ordering.turn`, moved from
      file-keys: one ranking), 10 min back-off; `letIn` act-first. Dry run first: fx/fy all 0 to add; Wren's spaces:
      Craftworks 5/5, Ivvor's New Space acts 1 / group 5, Ivvor's Space 1 / 7 — 0 to add (Wren reads few of Ivvor's
      acts: hypothesis, the history gap). Control: invite faulted after its act → reconcile "2 in, holds 1, 1 to add"
      → added at epoch 39, then 0 to add.
- [x] Commits as pure reconciliation (10-08, 8ba49e6): redo removed; a lost change is not replayed: removals come
      back by `moderation.enforce` from the acts, adds by `conversation.reconcile`; a refresh owed is a `${at}~refresh`
      mark, tried once per page until its commit lands. Snapshots kept for heal, no intent. fy WA test: Remove #2dk5VD →
      "1 member(s) removed: epoch 4", group 1 member at epoch 4, every table writing at epoch 4. B published (971 served).
- Next (not built): witnessed ordering when a claimed time must not be trusted.

## Owner's spaces lost after the identity change (10-07) — measured cause and fixes
- Cause (owner node log): a spacekeys tree block (3tE9PKK…) PUT 10-06 08:03 reached no peer ("could not take the
  stream … reporting success"), evicted 19:30; NotFound since. Our code then: (1) core tail_group errored when every
  group member was already held → page took "no group" → declared lost, never rebuilt; (2) a rebuilt block was never
  put back (tail_keep_put looked the contract id up as a cid); (3) one failed read marked the table "never made"
  forever; (4) tables kept only weekly. All four fixed (076680d, 222da0c); owner's old table reads whole again (187
  rows; 2ad6db93 + cd856115 rebuilt and put back). Owner moved to spacekeys-2 (mark, e59e66b) before the real cause was
  found; Craftworks via a re-welcome, RedFox by copying its row from the old table.
- Upstream: service report VT2SJW from the owner's node (PUT reported success with no downstream copy, then evicted;
  counts 68 / 1091 / 1067 per day 10-05..07). Share the code with the Freenet team on Matrix.

## 10-08 01:41 UTC — daily statement turned final (measured on fy)
- 2026-10-07: final once fx and fy pages republished after midnight (creator 3.5, keeper 1.75, ledger 7.83333333 — the
  same numbers as while running); 2026-10-08 running. A day is final in the ledger only when EVERY contributor's
  statement for it is (each page republishes a minute after load, then hourly).

## Devices: a stolen device cut off for real (owner 10-09: "first" — removal asks the words)
Measured 10-09: (1) a credential under the OLD key still counts after a word change (account::members: true);
(2) the card's device list is the data key's — any device rewrites it (fx: devices 1 → 0 by one put).
Design (no prompt for existing users): devices count only on the key log's CURRENT key; removing a device asks the
words and ROTATES the key (same words' next key), re-issuing credentials for the devices that stay; changing words
re-issues too; the device list lives in a DEVICES contract per DID (grow-only set of credentials, each signed by a key
of the DID's log; merge = union; nobody can delete one) — readers count those on the current key.
- [x] A devices contract (contracts-src/devices) + 4 tests, 5 mutants killed; devices.wasm 133,863 B
- [x] B account: `rotate` (same words), `reissue`, members on the current key only (the measured gap now refused)
- [x] C core: devices_put / account_devices / remove_device; change_words re-issues
- [x] D pages + delegate: readers (directory.devices, the delegate's re-key rounds) on the devices contract, the card
      only until one exists; each device adds its credentials; remove-device asks the words (rotate + re-issue: the
      LOG first, then the devices — put the other way the new-key credentials do not validate); change-words re-issues.
      Identity f73ea7d3 → 94190d1e (everyone enters their PIN once).
- [x] E LIVE fx/fy 10-09: one account on two devices (both see 2); fx removed fy with the words (341 ms) → devices:
      fx only; fy then put its old credential into the devices contract and rewrote the card → still fx only.
      (On the way: a two-device account works on fx/fy only when a test logs in as the UI does — logged out, join,
      accept, staying on the page; tests that skipped that made two groups or a locked first device. A catalog-sealing
      change made then was measured unneeded with the right flow, and dropped.)
- [x] F token writers: a `Writer` entry already takes the account's device credential (the same format, checked
      against the key log) — nothing new in the contract; the page wallet names its device's credential from the
      devices contract when it moves into the app. The token's own instance-id copy replaced by contract_keys::instance.
- LIVE 10-09, change words on fx (two-device account): 288 ms; the new words open it, the old do not; both devices
  still count, from fx and from fy (re-issued under the new key).

- EPOCH CLIMB (10-09, owner: "Craftworks#0cce26 doesn't have changes but epoch keeps on changing"): #HLt27K behind at
  46 of 56; its page asked up to 12 members to welcome it again on every load and EVERY member answered with a re-add
  (one commit each); it never caught up. Fix f9fbc48: welcomed again ONCE per epoch it asks from (writers record with
  the epoch), the repair ask answered by one member in turn, the delegate skips a stuck ask already answered past that
  epoch. HOTFIX LIVE (site v369): the page half only (conversation.js, upkeep.js) on the live base 354c60f — identity
  unchanged (94190d1e), no PIN; the delegate half ships with the next full release. OPEN: why #HLt27K cannot apply a
  welcome. Also found: SHA256SUMS was stale for token/devices since 5f32f7c/d8daf2f (would refuse the next publish) —
  updated.

- TELEMETRY HOTFIX LIVE 10-11 (site v373 on B8Y3…, owner: "more telemetry so you can investigate and monitor"; dfeda6a
  ported): hourly `seen` heartbeats (account prefix, version, each space's e/oe/on/unread), `member-keys` from
  observers with the cause (devices read or why not, announcements, writers size), "devices not read" no longer shown
  as "keys not announced", failed health writes logged, real account ids (were all "did:craf"), chained day bags.
  THE LIVE BASE (measured from its manifest, all 102 packages): wasm = a 354c60f build (core ce935ce9 was NOT
  reproducible — fetched from its pieces with `publish/examples/join_package`; mls 537d5ef6, identity 94190d1e,
  devices 30140424 = 354c60f's), page JS = 0a4f258 + this hotfix (conversation, index, directory, members-list,
  upkeep; `ROOM = 960` in index.js: the live core has no `chained_room`). Published with PUBLISHED_MANIFEST = the live
  manifest: 97 "already published", 5 sent. Not run on a private node first (the base identity differs from fx/fy's);
  the same code ran on fx/fy from main (v572/573).

- 10-11 STATEMENT ROOTS DIFFERED (3 roots for epoch 12): each page left the OTHER node's keeper out. Fixes: the
  statement build reads every keeper record fresh (`statement_build(..., fresh)`), a record that does not answer is
  asked again and the build refuses rather than post (no "read, not there" from silence), each build logs
  `computed root …, K kept of L listed (read …; not there …)`. ALSO FOUND: v571–574 were published to fx WITHOUT
  BEACON_CONFIG/TOKENS_CONFIG — the pages extended a new beacon from 0 (statements of epoch 0). Use
  `$CLAUDE_JOB_DIR/tmp/pub-fx.sh`. After v575: fx posted 149381c0 listing BOTH keepers (72-byte lines: the core
  carries decay; the published token.wasm is pre-decay → mints from it fail until decay is published).
- Wren's token-ops witness stopped at its 2 h limit 10-11 ~09:30 (not restarted: statements now witnessed by pages).

## AUDIT 10-11 (4 reviewers: token contracts, identity+delegate, design gaps, page/core) — fix phases
- [x] A 10-11 (tested; each fix's negative control run except the epoch window — its unfixed form hangs; contracts
      NOT published yet: re-keys $CRAFT, held until the claims-epoch-4 live check)  (small, clear): KeeperMint in the cut's received set (replay after cut); a forked chain's stake counts 0 (burn
      escape); chained readers continue past a byte-full bag; statement build refuses on a SILENT bag read; payment
      announcements kept for retry; delegate witness round keeps "not yet" entries (only settles NotSeated when drawn);
      PIN tries counted per target not reset by another member's unlock; epoch_log/Forget/HandoverKeys bounded.
- [x] B 10-11 (B2 8fe24a8, B3 7e84a53, B4 8922125; tested, controls run): allowance verdicts only under the epoch's
      accepted root (statement terms on the escrow); a member's witnessed places carried to its next build + retire
      clears its mandates; node-wide upkeep settings are the upkeep site's; saturating clock.
      MOVED TO C: stake counts only WITNESSED entries (acceptance recurses through other stakes: needs a design — where
      the recursion is cut, caching); TokenSign place guard (a guard alone wedges a wallet whose signed entry was never
      put: the wallet must re-send what it signed at a place).
- [x] C1 VALID STAKE 10-11 (built: `wallet::valid_stakers` one rule for pages, delegate and Wren's tool; tested — an
      unwitnessed staker drops out, its negative control run; the test lot's stakers are baseline-signed under a
      test-only `testlot` baseline key, absent from every real build — checked in the wasm) (TOKEN §7a "VALID STAKE", designed 10-11): `V(E)` = claims whose staker's pool chain at E's
      start stakes ≥ the claim with its key, is not forked, and has its last pre-E entry ACCEPTED under V(E′) (E′ its
      lot's epoch < E); cached per epoch. Every lot (seated, accepted_at, fees, statement_accept, wallet stake_of) draws
      over V(E). Fixes: fake stake (self-made mint / deep forged receive) and seat stuffing / baseline removal.
- [x] C2a 10-11 CLAIM REPLACEMENT closed: a registry holds one claim per (staker, key); `valid_stakers` takes the
      first per staker its stake answers for (test with a forger key sorting first; control run).
- [ ] C2b REGISTRY FILL (open, design): 4096 forged owners fill a registry so real claims cannot enter; one shared
      contract cannot rank claims it cannot check. Direction: a claim lives in the staker's OWN pool chain (a writer-
      signed entry, witnessed like any other), and the lot's index is a chained pointer bag of staker DIDs (a flood
      costs readers only, each pointer filtered by `valid_stakers`).
- [x] C3 10-11 LISTING + CLAIMS WITH NO PAGE OPEN (owner rule "nobody must stay online"): the keeper mandate carries
      the account (DID, device credential, key seq, codes, seat); the delegate's keeper round lists the account in each
      epoch's keepers registry (tested) and, on the seat node, claims its $CRAFT stake with `keeper::claim` (the rules'
      tested step; the delegate path is NOT unit-tested — it needs minted stake in a delegate fixture). The page makes
      the next 8 epochs' keepers bags while open (a delegate's new contracts do not propagate).
- [x] C4 10-11 RECORD CROWDING closed: a keeper's record (named by its key) binds that key alone
      (`standing::keeper_key`); a stranger's binding refused (test; control run). Re-keys standing.wasm at publish.
- [x] C5 10-11 VOUCH REGISTRY CHAINED (one bag an epoch: anyone with more work evicted every real vouch): chained bags
      (`bag::chained`, new domain — fx/fy's earlier vouches are left behind), page relay/read, token-net, token-ops.
- [x] C6 10-11 TOKENSIGN PLACE WINDOW (was B5): a token entry's place (seq + prev hash) kept with its wake-up; another
      entry there refused for 2 wake-ups (`PlaceBusy`: the racing tab reads again and builds the next) — after it, an
      entry never put does not wedge the wallet. Page TokenSign and the delegate's claim signing share it (test; control).
- [x] C7 10-11 DECAY NOT RESET BY ONE MISSED STATEMENT: activity carried from the newest ACCEPTED statement within
      CARRY_BACK = 8 epochs (page core + Wren's tool, one constant). NOT unit-tested (wasm-only binding): the live roots
      agreeing on fx/fy is the check.
- [x] C8 10-11 GATE SCHEDULE: the reputation gate halves with every issuance halving (`Pots::halvings` from
      `wallet::craft::halvings`; page core and Wren's tool). The halvings count is tested; the gate's effect on a
      statement is not (a test needs a reputation just under the gate).
- [x] C9 10-11 FORGET stops the member's upkeep (members list, all mandates) — tested.
- [x] C10 10-11 WITNESS SIGNATURES NOT EVICTABLE (a place's generic bag: 16 junk items of ~16 KiB with more work than a
      signature's evicted all 11 genuine ones — measured on the old bag): their own container, a token-contract kind
      (`witness::Params` = code, pool, beacon, the lot's CLAIMS EPOCH, chain, seq). It takes a signature only if it
      verifies over the place under its key AND that key is the baseline's or one of the epoch's claims REGISTRY (read
      as a related contract by the update; not needed when only the baseline's is new — the bootstrap); each key keeps
      its 2 lowest entries. Bounded by the registry, so nothing taken is ever evicted. Readers all go through
      `Params::sigs` (`rules::tokens::witness_sigs`); `Source/StakeReads/fees::Reads.sigs` take the claims epoch; the
      chain writer makes the empty container (core `witnesses`), pages PUT, the delegate UPDATEs. Test: 8,256 sybil
      signatures + forged/replayed ones + an equivocator's extras offered — every genuine signature stays, the proof
      too (control: registry rule off → 8,268 taken, unbounded). A held signature is never dropped by a merge (a node whose registry copy lags a claim would have). Re-keys token.wasm at publish. Follows C2b: if claims
      leave the registry, this gate follows them.
- [x] C11 10-11 DELEGATE ROUND STATE CHEAP: a round's secret is its index only, each state read its own secret written
      once (was: every answer re-serialized every state read); the witness round's settled list holds 32-byte item
      hashes, looked up through a set, written only when one is added (test: an answer never rewrites earlier states;
      an ended round's are blanked).
- [x] C12 10-11 STORAGE ANSWERS AUDITED BY LOT (agent): `standing::record::kept_audited` — 2 answers per kept keeper
      drawn at the next statement's lot, one pick each re-sealed from its piece; junk hashes → not kept (test; control).
      Known: Wren's token-net fails a keeper on a piece read that does not answer (liveness only: Wren then refuses the
      page's root that epoch); partial holders pass ~f² of epochs.
- [x] 10-11 v579 on fx: token/allowance/standing rebuilt (re-key), pay 2e1a823f / allowance 2f327949 (serve), Wren's
      witness restarted on the new binary (pool craft). Live recheck pending.
- [x] 10-11 JOIN STUCK "Requested" WHILE A MEMBER (owner in Ivvor's New Space, measured as Wren: listed a member,
      "keys not announced"; Wren behind 256 of 460, welcome for a package "offered by muvu9mfo, not held").
      (1) An OPEN space's `admitted`/`added`/`member` acts are PUBLIC (were sealed: the asker, reading only public acts,
      never learned it was let in, so a failed welcome was never asked for again); the owner's page publishes an open
      space's roster once a page. (2) "Let in ✓" on the join control. (3) Telemetry: `join-waiting`,
      `join-asked-again`, `admit-failed`, `reconcile` (pending), `reconcile-failed`, `welcome-again-failed`.
      (4) Welcome-again loop bounded (agent's read-only root cause: L1 re-added a group member on every failed welcome,
      no turn, no per-epoch gate — 460 epochs): asks carry the asker's epoch, a member is re-added once per epoch
      (`welcomedAgain`/`markWelcomed`); a welcome for a package this account JOINED by already (duplicate) is never
      asked about (`joined-kp:`); asks sent after the card is renewed; a join saves the group before dropping its
      package from the batch. fx/fy v581: fy outside an open space saw its admission in the PUBLIC acts
      (`join-asked-again` ced654 08:33), then joined. NOT DONE: welcomers sharing used-package tags (agent fix 3),
      resend-after-commit outbox (fix 6), member nodes honouring others' re-adds (delegate, needs wasm).
      LIVE HOTFIX v374 (10-11, B8Y3…): the same 5 packages (keys, conversation, roles, upkeep, join-button) on the live
      base tree (0a4f258 + v373), checked against the live manifest (only those 5 differed of 83 JS); 97 already
      published, 5 sent, identity unchanged. Ivvor's New Space unblocks once its owner's page runs v374 (publishes
      the roster) — then askers' pages see they were let in and ask again, once per epoch.
      v375/v376 (10-11): (5) a request in a listed space's door bag missing from the account's `asks` copy is put back
      and handled (Wren in Craftworks: "Requested" from the bag, never asked again); (6) `admit` answers a LET-IN
      member still in the group (an entry from a lost key package) whose request is newer than its admission: one
      re-welcome per request, inviters in turn, skipped when its device announced keys after the request (fx v583
      re-added fy who was in; fixed in v584, fy recovered). Live: Wren's page "request found … kept again", "let in …
      asked again" (09:04); the owner's page must load v376 to answer.
      v377 (10-11): shared used-package tags (writers pointers + `shared:` rows, into the node's mandate `spent`) and the
      welcome resend outbox — fx v588 ran clean; live sent conversation + upkeep only (100 already published).
- [x] 10-11 STRANDED ENTRIES (fx v584: $CRAFT chains' first entries never witnessed): (a) token-net cached a failed
      definition read for the process's life — Wren's witness started before $CRAFT's definition existed and refused
      every $CRAFT entry ("the token's definition not read"); now only reads are kept. (b) An entry still unaccepted when
      its queue ages out (witnesses read only this epoch's and the last) is queued again by its page (`toqueue/` kept
      until `entry_status` says accepted; a 5-minute pass). fx v585: epoch 18's seq 0 and allowance seq 5–6 re-queued
      into epoch 21, Wren signing them.
- [ ] C (design first): claims registry backed by stake (seat stuffing / replacement); registries chained + per-voucher
      caps; standing answers checked against pieces; record crowding; listing + claims with no page open; Wren
      baseline dependency; gate schedule; lineage cap; misdeed reputation; rule versions.
- [x] 10-11 STATEMENTS WITNESSED WITH THE PAGE CLOSED (local, not published): the delegate's witness round
      (`delegate/src/witness_statement.rs`) builds a seated epoch's statement by `rules::statement::build` over its read
      rounds and signs it only where its root is POSTED (page's encoding: `witness::statement_at` + `Params::state`,
      shared `witness_round::sign_into`); mandate + standing/Block code hashes; posting page makes the empty container;
      audit seals spread 1 keeper/call, verdicts kept in secrets, round paused/resumed. Tests: same root as the page
      path, signed on wake 2 (paused on 1); posted root differs → none (control: comparison disabled → it signs).
- [x] 10-11 V(E) FIXED AT THE FREEZE (local, not published; wedge measured: late stake acceptance grew V(5), unaccepted an epoch-20 statement a KeeperMint cited): witness sigs sign `at` (beacon height), container reads the beacon and refuses `at` ahead of it or back across a freeze by > AT_SLACK=16, keeps the earliest `at`; `valid_stakers` counts only sigs below `claims::frozen_at(E)` (`witness::accepted_before`). Tests + controls in token (container) and rules (wedge regression, pre-freeze valid).
- [x] 10-11 WELCOME PACKAGES SHARED + WELCOME OUTBOX (local, page JS only, not published): each welcome names its key package tag in the space's writers list (`{ w, welcomed, kp }`; node admissions absorbed with their `kp`), `welcome` skips tags any member used (this space fresh + every server space mirrored as `keypacks` `shared:<tag>`, also handed to the delegate's mandate as spent; health `welcome-pkg-shared`); a send failing after the commit is kept (`outbox:<space>|<did>|<tag>`) and resent by upkeep (2 min doubling to 1 h, give up after a day; health `welcome-send-failed`). Test: `node --test tools/welcome-packages.test.mjs` (5 pass; control with the exclusion removed: 3 fail). No node run.
- [x] 10-11 MISDEED REGISTRY → REPUTATION (local, not published): chained bag per epoch of self-proving EQUIVOCATION proofs (`rules::misdeed`, credential binds key→DID); every statement builder reads registries < E through `statement::Inputs::misdeeds` (core/statement.js, delegate, token-net); cheat rep 0 + never earns, direct vouchers charged DAMP·ramp/n for 30 epochs (`reputation::misdeed`); `token-ops misdeed --post`. Statement roots change; token.wasm bytes change on rebuild (reputation crate linked). False credit/mint/verdict not standalone: open (TOKEN §8).
- [x] 10-11 SUPERSEDE a wedged tail (TOKEN §3d; local, token.wasm NOT rebuilt): `Body::Supersede{from}` appended by the owner voids an unaccepted tail once `may_supersede` (past FRESH + a freeze past AT_SLACK) and no witness signed any of it; state rolls back to before `from`; voided entries never witnessed/cited/collected; page auto-supersedes from its witness queue (`wallet_supersede`), re-takes voided credits; delegate only witnesses (shared `may_witness`). Open: partially-signed tails, observer-dependent "no signature" (§8 item 7).

## App domains (owner 10-11) — docs/ARCHITECTURE.md §7 is the design
- [ ] WIKI: own (only you edit; fork / suggest), space (roles edit; sections as rows; conflicts kept); GLOBAL = one
      OWNERLESS COMMONS (anyone edits behind a reputation gate, full history, disputes and rules by Vote) — after Vote.
- [x] 10-11 WIKI personal + space (local, page JS only, not published, no node run): `wiki` app + `wiki-pages` (pages by title, sections as per-writer versions with base/merges hashes → heads, conflicts kept, suggestions accept/decline, history/restore, copy with lineage, propose back; `edit` policy on domain `wiki`). Tests: `node --test tools/wiki-pages.test.mjs` (27 pass; control with conflict detection removed: 4 fail; with merge carry removed: 1 fail) and `tools/wiki-flow.test.mjs` (in-memory service flow; fails with carry removed). Global commons not built (seam: `wiki-pages.of` refuses it).
- [ ] SHARED ITEMS: owner + editors + viewers per item (a small group per item), for Docs/Sheets/Slides/Notes/Wiki/Drive.
- [ ] CO-EDITING: CRDT over per-writer feeds; first MEASURE Chat delivery delay between two nodes; choose Yjs/Loro/Automerge.
- [ ] BLOG: a lens over Board's posts — article layout, blog home, drafts/scheduling, subscribe = follow, publications.
- [x] FORMS (10-11, local, not published, no node run): `packages/form.js` + `form-fields.js`; a response is a MAIL (owner 10-11) — to `space:<id>` (space mail, its owner+admins) for a space form, to the maker for a personal one; structured body checked against the sender; results = that mailbox; own copy = Sent mail (per-owner `seal_to` + table `forms` removed); results/summaries/CSV. Test: `node --test tools/form-fields.test.mjs` (12 pass; controls: addressing always to the maker → 1 fail, sender check removed → 1 fail).
- [x] BLOG (10-11, local, page JS only, not published): `#/blog` lens over Board's posts — article view (cover, reading column, reading time, contents, byline, tags, comments), homes (yours, a person's, a space's, Discover; newest, by tag), drafts = private posts flagged `meta.blog`, scheduled = published by `upkeep` on any open page, publication approval by editors' comments; `node --test tools/blog-press.test.mjs` (10 pass; controls: fences not skipped → 1 fail, non-editor ✅ counted → 1 fail). No node or browser run.
- [ ] FORMS: builder, answers sealed to owners, results and export (no polls — those are Vote's).
- [ ] VOTE: polls; proposals with transitive delegation, direct override, cycles, depth limit, snapshot finalization;
      electorate = a space's members; outcomes write the space's acts; delegation graph view.
- [x] 10-11 VOTE (local, page JS only, not published, no node or browser run): `vote` app + `vote-tally` — polls and a space's proposals as items, ballots/delegations/finalizations as append-only items (highest seq, tie by SHA-256 hash), direct > delegation, depth 10, cycles nothing, finalize = result + inputs' hashes (re-checked by readers), outcomes as the space's own acts (grant/assign/policy) by whoever may; delegation screen and SVG graph. Test: `node --test tools/vote-tally.test.mjs` (13 pass; 8 mutants each killed: direct override, cycle detection, depth off-by-one, hash tie-break, seq, finalization recount, poll close cut-off, poll eligibility).
- [ ] SLIDES (Markdown decks), then DOCS and SHEETS after the co-editing decision (one editor vs a CRDT).
- [ ] RESALE of editions on the item page — after the token is released and stable.
- [x] Telemetry: one collector in the loader for every app (live v378).
- [x] 10-11 WIKI, BLOG, FORMS merged and published to fx (v592–v600). Measured on fx: a wiki page created (links,
      history, what-links-here); Blog's Discover lists real posts as articles; a public form made by fx, answered by fy
      (as MAIL to the maker), results table read by fx. Found and fixed on the way: Wiki "nullnull" (null children);
      the shared AUDIENCE/ITEMS rule dropped an explicit "anyone" (items followed the author's own policy — fx's
      `comment: author` — while the control said "Anyone"): now one pure rule `audience.writeRule/withWrite`, test
      tools/write-rules.test.mjs with control; LIVE v379 (audience + items only). Forms: answers gated by the form's
      rule (comment door) and its mailbox address, refusals logged with their measured reason.

## Live release v380 (2026-10-12) — everything but the token
- Site craftworks v380, loader v37, through B (signer 2.3 s once B's beacon service was stopped; 1252/1262 pieces).
- Tree: main 22a2830 with CRAFTWORKS_TOKEN=off, devices.wasm (3014…) and mls wasm (537d…) = live's bytes (build drift,
  no source change); SHA256SUMS aligned in the release worktree ($CLAUDE_JOB_DIR/tmp/release).
- Verified on the live manifest: devices/mls/idlog/bag/feed/tail/register/sealed unchanged; no Nodes/Wallet/Network;
  login-only pages caption, chat, contact, drive, mail, note, settings.
- B: craftworks-beacon.service stopped and disabled (owner 10-12). fx/fy moved to B (/opt/craftworks-test, fresh,
  started only by $CLAUDE_JOB_DIR/tmp/fxfy.sh up) — MOVED BACK LOCAL the same day: this link (~100 KB/s up) made pages time out; fxfy.sh now starts the local pair on demand.
- Token: not released; most epochs still post a second root with an unwitnessed entry.
- Live v381 (2026-10-12, loader v38): main f18965c, token off, from release worktree release2 with devices.wasm, mls wasm
  AND identity.wasm = v380's bytes (identity f6108b6e kept: no PIN prompt; the statement fix in the delegate is idle
  with the token off). Carries: guest views not counted, extension errors filtered, Chat opens a late channel, the
  address bar follows the app (+ tab title), Vote member parts hidden from outside. 1189/1262 pieces, every package
  rebuildable; site/manifest 200.
- [x] 10-12 C2b CLAIMS IN OWN CHAINS + LIVENESS (local, not published): `Body::Claim` in the staker's pool chain, chained stake-pointer bags (CPU prefilter), signatures container admits a claim-writer key named with its staker, claim witnessed only on a standing answer that epoch, claimed in the window before the freeze (page + delegate); claims.rs gone, token/pool/swap.wasm re-keyed (TOKEN §7a, §8.6).
- Live v382 (2026-10-12, loader v39): release3 = main 4bf650c, token off, devices/mls/identity = v380 bytes (no PIN
  prompt). Carries the recovery fix: a words login on a new node joins the account (the key channel is no longer
  ruled absent by the sealed directory — that made fy create a SECOND group) and the app starts again once, keys in
  place. Proven on fx/fy (fresh account with a handle, its own space, a chat message): joined + 1 earlier epoch
  recovered, handle, space, message — no manual reload; also on the release tree itself before publishing.
  Also carries 8c2d17e (reports name the site; members-only refusal not a fault). 1179/1263 pieces.
- Live v387 (2026-10-13, loader v42): release7 = main 6161bac, token off, every wasm = v384's but core (repair).
  v385 had reload-looped on the owner's slow node (resume guard < load time) and was reverted (v386 = v384 content).
  Carries v385's content + the visit resume fix, ACCOUNT REPAIR (a forked account: the owner's 10-12 words login on a
  slow node made a second group, overwrote the channel's e/0+info and sealed the directory over — Settings > Security
  > Repair account keys on the ORIGINAL login; guarded to logins whose directory does not read), slow-node fixes
  (identity registration 3 min, earlier builds asked patiently, reconnect reload once/10 min, single draft flush,
  re-send on reconnect, …) and a 3-reviewer audit's fixes. Proven on fx/fy on the release tree: a v384 account
  upgraded (space, message, desktop, paste, frame, secret, bundles, recovery), and a reproduced fork repaired (fork
  login refused; after the original's repair a new device's words login joined the original group: space + message).
  Live manifest = the fx-proven one (139 packages, 0 differ). Old Mac node runs on 127.0.0.1:7511 for the owner's
  repair (old PIN there → Repair; then words on Hetzner).
- Live v385 (2026-10-13, loader v40): release6 = main c2b0a8e, token off, contracts/devices + packages/build (core,
  mls, identity …) = release5's bytes — every wasm package identical to v384 (no PIN prompt). Carries FOUNDATION 1-8,
  the desktop (dock, app viewer, Space app), apps in frames (Paste, sample), bundles (public, with editions when the
  token is on), drafts without secrets, failures handled in one place (total/strict/background/optional + build
  check). Verified on fx from the release tree (v686): recovery complete, paste. Live manifest after publish = the
  fx-verified manifest (139 packages, 0 differ); site/manifest 200.

## FOUNDATION (owner 10-12) — docs/FOUNDATION.md is the design; full reset at the end (no migration)

Build order (FOUNDATION §7):
- [x] 1. Faults + health outcomes — `packages/fault.js` (kinds, POLICY, attempt/met/absentOnly/say; one report per
      failure however many places it reaches); loader reports through it (`fault` package registered in the publisher);
      origins typed: node.ask (transient / cancelled, default WAIT.ask), login gate (login-needed), where (refused-expected),
      blocks.put (refused), storage reads (sealed, not-yet). HEALTH OUTCOMES (owner: "not only an error collector"):
      `visit` per page load (each page's outcome loading/drawn/late/stuck/said/failed/login + settle ms, faults by kind,
      reconnects, member/spaces), `stuck` at 20 s with what it waits on, node WAITS (slow ≥3 s, never answered, queued
      behind the get cap) summed in `tools/health-watch` ("slow waits, most time lost first").
      Verified: tools/fault.test.mjs 7/7 (control: a retry-every-kind mutant fails); health-watch tests 3/3; fx v642 +
      loader v19: 4 visits read back (/ 493 ms, /board 689, /chat 607, /wiki 682 settled). Not yet seen live: a `stuck`
      report and a `sealed` fault (the /board sealed failure of v641 did not recur on the next load).
      Kept until 7: the log-word matcher (apps still only log failures). Not released to live yet; not committed.
- [x] 2. Read machine, R1 + R2 — every tail has `state` ({unknown|absent|present|unreadable}) and `decided()` (first
      read's end; still unknown → read again with WAIT.answer). A SILENT read no longer marks the tail absent in the core
      (`core.tail_absent` only on the node's "not found"). R1: `write` needs a decided table — unknown → `not-yet` fault,
      unreadable → `sealed`; `beforeCreate`/a create only on `absent`. R2: `placeOf` says "unknown" for a catalog not
      decided; `catalogOf` reads (not "never made") when the directory is not decided. Capped feed views pass state through.
      Verified on fx v645 (live probe `tmp/pw/r1.mjs`: node answers dropped, a write to a fresh table): REFUSED as
      not-yet after 150 s, state stayed unknown; CONTROL with phase-1 storage: went ahead to sign the write (a create over
      a table it never read) — "signing: no answer". Full recovery (make on fx, words on fy): name, space, message, no
      reload. Telemetry fixes found by these runs: stuck watched from the page's START (a 32 s mount was "drawn"), a
      login wait not counted as stuck (loader v21).
      SEEN, for phase 6: fx (the account's first device) reads `tables` as sealed after fy joined (epoch moved) — /chat,
      /board fail until a reload once the key arrives (same on v641, before phase 2). R3 + a failed app retrying fixes it.
- [x] 3. Lifecycle mechanism + account group + session — `packages/lifecycle.js` (MACHINES as data; `transition`
      checks from-states and guards: illegal → `bug`, guard no → `refused`, both thrown; one `lifecycle-<machine>` report
      per move; `on`, `snapshot` → the visit's `life`). ACCOUNT in keys.js: login → CONFIRMING_CHANNEL (channel
      `decided()`), then `create` (guard: fresh ∧ channel absent) or `walk` (guard: not fresh ∧ present ∧ info) → JOINING
      → MEMBER; `fail` → JOIN_FAILED; `loaded`; `removed`. `keep()` writes e/0 + info ONLY in CREATING. SESSION (shadow,
      nothing gated yet): open (auth), keyless (keys.ready with no group held), lock, removed; KEYLESS → OPEN when the
      account turns MEMBER. Verified: tools/lifecycle.test.mjs 4/4 (control: the create guard removed fails 2);
      fx v646 + loader v22: registration CONFIRMING→CREATING(channel absent)→MEMBER, words CONFIRMING→WALKING(present,
      info)→JOINING→MEMBER epoch 1 / 2 nodes; recovery complete (name, space, message). NOT built (later): COMMITTING
      for device removal, MEMBER_PARTIAL_HISTORY; space machine (phase 4).
- [x] 4. Gates and jobs — `keys.writable()`/`mustWrite(what)`: the account's writes (card `publish`/`renew`, requests
      made again, stuck asks, asks to be welcomed again) only from an OPEN session whose account group is MEMBER (else
      `refused`, or `not-yet` while joining). `lifecycle.job(name, {every, needs, run, delay})`: runs only while needs
      hold, PAUSED with why otherwise (pause/resume/stop reported, each run quiet); upkeep (needs writable), activity,
      keep, video leases, usage flush + statements moved onto jobs. SPACE machine (recorded): HELD/BEHIND/OFF_BRANCH/
      NOT_HELD/UNREADABLE/REMOVED from upkeep's selfState each round (`become`: only on change), WELCOME_FAILED{reason:
      account-keys-unreadable | not-past | package-not-held | branch}. Verified: lifecycle tests 6/6; fx v647: recovery
      complete; gate probe on fy — card written while keys held, then session KEYLESS: publish and renew REFUSED,
      upkeep job PAUSED. Left as they are: UI tickers (header, theme, video player — tied to their elements).
- [x] 5. Page/app/save/delete — `packages/drafts.js`: every text field in the body saved as typed (2 s pause, at once
      when hidden) to the account's `drafts` table and put back into an empty field when opened again; dropped when sent
      (Enter, submit, a button of its component) or emptied by the app; never a password/PIN/words field, anything in a
      dialog, header or search. An update is a resume (drafts flushed, then reload; only an open dialog holds it). Each
      body component gets `ctx.signal` (aborted when replaced) and an `app` machine (opening/open/closed quiet, failed
      reported). One SAVE line in the loader for writes the person asked for (saving… / not saved: the fault's words).
      DELETE machine + `life.deleting()`: items (hidden), spaces left, devices removed (gone), refusals recorded.
      Verified on fy (v650/652): typed in a space chat, tab closed, opened again → text back; sent → opened again, box
      empty. CONTROL (send/sweep handling removed): the sent text came back. Full recovery complete (v652).
      Moved to phase 8: installed apps (manifests, installed table, frames). FOUND (pre-existing, for phase 6): a space's
      chat opened by a DIRECT link shows no channel — chat.js `at()` reads `space.mine()` before the spaces table is
      decided, finds nothing, never looks again (same on the phase-4 build).
- [x] 6. R3/R4/R5 — R4: a failed tail, merged table or directory open is never cached; a tail opened as never made
      (`known:false`) is READ when asked for without that assumption. R3: on `craftworks:keys` / the account turning MEMBER,
      unreadable tails are read again IN PLACE (what reads them redraws); tails opened with no key are dropped only when
      their key is now held (no reopen loop), with the merged tables and directory built on them, and the page RESUMES
      (drafts flushed, reloaded where it was — every capability cache built on them fresh), at most every 30 s. R5: merged
      tables have `state` (unreadable while a writer feed did not open) and `decided()`. `space.mine()` waits for the
      spaces table to be decided (fixes a space's chat by direct link showing no channel). A page that failed sealed /
      not-yet / transient is shown again after a pause (4 tries). The reload after a words join is gone (keys event).
      Verified on fx/fy v654: words recovery complete — name, space home, chat message — and the page was NOT reloaded
      (marker survived); fx after the join: /chat and /board load (before: sealed until a reload); direct-link chat shows
      the channel and message (v653). The first try (v653) looped re-showing the page on every keys event (keyless tables
      reopened while still keyless) — fixed before commit.
- [x] 7. Apps on faults — `ctx.failed(step, e, what)` (the trace line + a report by the fault's kind) in place of the
      127 `ctx.log(…${e.message}…)` failure lines across 37 packages; the loader no longer reads log lines for words
      ("failed", "could not"). `ctx.say(e)` for 26 messages shown to people (a kind's words — log in, still arriving, not
      answered — else the error's own; plain refusals keep theirs). The private retry loops on `fault.attempt`: the
      channel wait and the epoch-log reads (keys), an earlier identity build's silence (auth). NOT converted: the ~546
      `.catch(() => null|[]|{})` reads (each needs its own judgment; R1 keeps writes safe) and statement.js's 40 rounds
      (token work). FIXED while checking: merged tables decided only once every writer's feed was gathered (a recovered
      space read "Not listed" — its list decided after 1.5 s); the visit report never waits on the spaces list (phase 6
      made it wait up to 120 s: pages closed before reporting); one job tick at a time (a resume from RUNNING, reported
      ×11 — control: the old runner fails the race test). Verified on fx/fy v656–657: recovery complete without reload,
      visits arrive, no lifecycle bugs; tests 14/14.
- [x] 8. Desktop — a space keeps its ENABLED CAPABILITIES (`roles.enabled/enable/capabilities/base`; carried by the
      existing `app` act naming the capability — no core change); chat, mail, contact are its BASE (always on, never
      off — owner 10-13); each app's manifest names what it `needs` and `roles.apps()` derives from that. SPACES app
      (`#/spaces`: your spaces, make, join; `#/spaces/<id>`: its capabilities, the apps that show it, its settings).
      INSTALLED apps (`installed` table; every app until removed; system apps always) and the APP STORE (`#/store`);
      Home shows the installed ones. Header: the app's name only — no space dropdown, no app dropdown. WHERE an app is
      is the APP's own (`places`: one list; Chat draws a Discord rail, Board and Blog a subtle "in: …" line; Video,
      Audio, Book, Wiki … show spaces in their own terms with no switcher; Contact lists every space's people). FIXED:
      grants asked in batches of ≤32 (the identity delegate refuses a longer list WHOLE: the 33rd table broke every
      write); a merged table's writer feeds that failed before keys arrived are gathered again (recovery read the space
      as "Not listed"). Verified on fx/fy v660–661: recovery complete without reload; Store remove → Home drops it →
      install back; Spaces app (base always on; enabling wiki → Wiki shows it); chat rail, board line, no picker,
      Contact's space sections. NOT built: apps in their own frames and apps not ours (the Store's catalog is the site's).
- [x] 9. Leftovers (no reset, owner 10-13) — Discover's listed spaces shown only if their public acts read and one
      counts (`items.publicSpaces`; once a page per space); hidden ones counted (`leftover` health report). fx: 3 of 8
      hidden — exactly the 3 with 0 acts AND no public description (two independent checks agree); the 5 that open
      shown. People listings already dropped unopenable cards. Also fixed: "@layer …" text shown to people in three
      places (contact's post count, account's block line, the delete confirm) — left by an earlier stylesheet edit.

## After the foundation (owner 10-13: work through 2–5 before releasing the new structure)
- [x] 2. Leftovers — Discover lists only spaces that open (727f78f).
- [x] 3. From the telemetry (fx): R4 one layer up — the loader no longer keeps a package whose load/start failed, and
      `edge` (pins, labels, people, prefs) and `moderation` lists no longer keep a failed table open (a label-menu that
      failed as a recovery's keys arrived failed Board and Chat until a reload: `lifecycle-app OPENING>FAILED`,
      `sealed label-menu`). `space.find(id)`: "not one of yours" only once the list is COMPLETE (space Home and Chat; a
      recovered device's Home said "Not listed" while the other device's list arrived). Job pause/resume quiet (×25 guest
      noise). Verified v664: two words recoveries complete, Board and Chat on the recovered device, no fault reports.
- [x] 4. Apps in their own frames — `apphost.js`: a page published as BYTES runs in a sandboxed srcdoc frame (own
      opaque origin; CSP `connect-src 'none'` set before its code; its module a data: URL) with the SYSTEM API by
      messages, the page enforcing each call: its OWN rows (the account's `appdata` table, keys `<app>/…`), places,
      where, go(#/…), say. `sample-app` (🧪 Sample, Developer) proves it. fx v665–669: its row kept across a reload;
      another app's row in `appdata` NOT seen; from inside — fetch, WebSocket to the node, the page's DOM: blocked; an
      unknown call refused. Network control: with connect allowed in our CSP the frame is STILL blocked — Freenet's
      gateway CSP on the app page allows only the node (`connect-src http://127.0.0.1:<port>`; even the outer page cannot
      reach a CORS-open server) and the node refuses the frame's opaque origin; our CSP's own effect is not separately
      shown. NOT done: built-in apps moved into frames (they hand each other DOM and live objects — needs serializable
      capability APIs first); the App Store offering apps not ours (a catalog of published app packages).
- [x] 5. Silent reads counted — `ctx.quiet(make)`: a read's `.catch` keeps the SAME fallback it had, but a failure
      that is not absent / not yet / logged out / cancelled / an expected refusal is reported by kind (`swallowed`).
      460 sites in 75 packages converted (not: sequencing `queue.catch(() => {}).then`, optional `require`, health
      itself, code without `ctx`, the token files). fx v670: recovery complete, 11 page loads all drawn, ONE swallowed
      failure surfaced (sealed `tables` on /chat while a recovery's keys arrived). Test stubs gained failed/quiet/say.
      SUPERSEDED 10-13 (owner: "if it is one machinery, why still multiple implementations?" → "implement before
      release"): `ctx.quiet` removed. Capability reads TOTAL at their export (`ctx.total`, empty value + `.state`),
      their callers' catches dropped (152 by hand + 41 by codemod); every other fallback rewritten by an AST codemod
      to `ctx.background` (220) or `ctx.optional` (231), incl. the raw `.catch(() => v)` / `.then(f, () => v)` sites
      that were never counted; tools/failure-check.mjs (build.sh) refuses any new one (positive control: 484 sites on
      the pre-change tree). Found on fx: a TDZ in the loader's `retries` (bbd3d0c) failed /chat once per visit →
      declared before the first show. apphost's frame toolkit classes renamed (cw-app-card/-loading: style-check
      failed at HEAD). 86 tests; fx v684 / loader v38: recovery complete (no reload, message back), paste, frame
      boundary, secret not kept, bundles public list, desktop.
      Review (10-13) found decisions acting on a failed read as an empty one (re-join an already-joined space, a ban
      act with no nodes, every Drive file re-keyed, a month's claim marked done unclaimed): `ctx.total(...).strict`
      throws as before — 257 sites that relied on the throw at HEAD (aligned per callee, per file, against HEAD;
      every service call without a fallback, and handlers that used the error) + 5 decision sites that already fell
      back to empty at HEAD (file-keys pass, readd stale, departed, claimOwn). 86 tests; fx v685/loader v39: all probes.
- [x] App-owned structure (owner 10-13: "the space app only manages capability; the view is the app's") — every app
      lists its GROUPS in its own menu (`where.tabs`: yours + each space enabling what it needs; Contact opts out — all
      spaces' people in one list); a member's space Home is the Spaces app's page (capabilities, people, settings).
      SETTINGS split: a capability's RULES (who may read/post/edit/comment …) beside its switch in the Spaces app
      (`app-settings.capabilityPage`); an app's OWN settings inside the app (Board's rules, Blog's approval, Chat's
      channels — `…/settings` in its menu, `where.settings`); the Settings app keeps the space-wide section. SETS are
      BUNDLES: one item kind `bundle` (its own capability), members of any kind in order (`bundles.js`), the BUNDLE app
      keeps them per group, "Add to a bundle" on every item's page. (A side-table `collections.js` and per-domain bundle
      kinds were built and replaced the same day: tags ≠ sets; sets cross capabilities.) Spaces panel removed.
      Verified fx v671–672: space Home → Spaces app; a capability's rules shown; Wiki's menu lists the space; Board and
      Chat settings in-app; Contact without group tabs; a words recovery complete; a bundle across a note and a post —
      added from their pages, reordered, one taken out.
- [x] Apps into frames, 1: PASTE (owner 10-13: every app framed; the system — loader, header, Home, Spaces, Settings,
      Store, capabilities — stays in the page). `apphost` v2 system API: where/read/get/submit/edit/remove (only the
      app's manifest `kinds`), pageOf/linkOf, tabs (its menu), go, copy, say, own rows, lib (a pure library's data:
      `highlight`), route and change events; toolkit `api.ui` (h, loading, card, action); the theme copied in; the frame
      sized to its content; the ITEM PAGE is the system's, drawn under the frame for `…/p/<ref>`. Paste rewritten on the
      API alone, published as bytes. fx v673: framed; 15 languages via lib; a paste saved → its system page under the
      frame with Raw / Copy link; raw view; listed; making a note from Paste's frame REFUSED.
- [x] RELEASE AUDIT (10-13: 4 reviewers — storage/keys/lifecycle, loader/faults/telemetry, desktop/apps, frame
      security — plus release mechanics). FIXED: drafts would have kept RECOVERY WORDS (account fields without a secret
      name; never live) — no field of the account, settings or login screens is drafted, names/ids/placeholders/labels
      checked; a framed app could send data out by a POPUP — sandbox scripts+forms only, writes and copy need the
      person's own click/key (the page's user activation), audience allowlist, level/gate/write/editions/members never
      set by an app, remove only your own, a call budget a second, row caps, a frame that navigates away is closed;
      merged table decided only once every writer's feed ANSWERED, and UNREADABLE while one is sealed (a recovery read
      "Not listed"); upkeep.tick checks it may write (called directly by Chat and a space's Home); a registration's
      channel opens known absent (a slow node left the group unmade); a long read undecided not retried within a
      minute; swallowed transient/not-yet failures not reported one by one, ids out of report keys; a failed `index`
      load no longer silences reports; the keys-arrived resume at most once a minute (window.name); Board's post rule
      read in the text domain; older app acts count their apps' needs (and turn off with them); bundle tools for its
      author only; app settings pages refused to non-admins by address too; the dock skips token packages a site
      lacks. MECHANICS: token-off build idle (no load failures); no grant prompt for the 3 new tables (home app);
      core/MLS/identity wasm unchanged (no re-login); release must be built from a clean worktree at HEAD (the tree holds
      uncommitted token edits). Verified fx v683: recovery complete without reload, framed Paste and Sample, frame
      boundary, drafts never keep words (control: a plain field is kept).

## ONE OWNER PER FACT — the duplicate sweep (owner 10-16: "continue the fix until completed")
Audit 10-16 (two sweeps, file:line in the session): most facts HAVE one owner; copies grew beside it. Fix = delete
each copy onto its existing owner + a build check per owner. Only gap with no owner: writer → person, up to when.
- [x] 1 WRITERS (26b4fd4, fx v809 proven; NOT RELEASED): `departed` (space table) = the one record of a writer that stopped being a member's (member removed,
      OR device dropped from the account — new), with its heads; `storage` scope `writersOf` = the one map (current
      devices ∪ departed), used by roles (act authors) and storage (feeds); outside readers via `pub-departed`; the
      account's page records its own former devices it finds (repair: owner's Craftworks space, 57 acts by b262cd…).
      + build check: no writer map built outside it. Rust delegate reader (table.rs) on the same record.
- [x] 2 LIVE BUGS (734a463; NOT RELEASED): delegate write.rs bag_item → table::seal_writers_item (OPEN); tag.js merge order; loader.js:547
      raw follow → the door.
- [x] 3 ACCESS COPIES onto Governance/roles (6e1ea69; access-check): act-permission table copies (roles.js:380, vote-tally.js:268),
      hand role checks, vote ownerAt/adminAt, creator-as-owner checks, who-reads (file by app vs post by domain),
      bans/lapsed replays, credential byte parsing → identity::read_credential.
- [x] 4 MECHANICS onto their owners (node.get one door for immutable GETs, read-check budget moved with it; node.within; index.monthOf/monthBefore; keys.current on fault.attempt; files/conversation/book-studio memos on ctx.cache — a failed leaf read was kept for the page's life; storage.signed's fork protocol kept as its own, not a plain retry): node reads (blocks/files/loader) → node door; retries → fault.attempt;
      timeouts → WAIT; Map caches → ctx.cache; months → index.monthOf.
- [x] 5 REFS/COUNTS/KEYS/NAMES (r.mayTakeOut = Gov::may_take_out for two rank tables; items.refOf for 10 hand-built refs; directory.shown for chat names; counts already items.tally; the sealing key already one derivation in identity — page via the delegate, node direct: nothing to move; access-check extended): refs → items pure + one builder; table names → space.tableOf/table_name;
      counts → items.tally; ranking → RANK; sealing key choice (write.rs vs JS); names → directory.shown.

## MEMBERS AND KEYS (FOUNDATION "Members and keys", d85f8dc) — supersedes task #37 and every join/catch-up patch
- [x] G1 `rules::members::follow` + `Mls::follow` (several in/out, one commit) + core binding — 5b4d3ec.
- [x] Design: lifecycle mapping 07257c3; the 11 flows walked, 3 gaps closed 4dc0160; ONE executor = the node (5dacf9b
      + in place: the node reads the list from the acts, the page asks it to run now).
- [ ] G2a ONE act stamp: `Gov::stamp`/`Gov::missing` (gov, tested) bound on core `Governance`; roles uses it; the JS
      `ordering` dag deleted. Verify on fx (acts written/read), commit.
- [ ] G2b NODE follower round (upkeep.rs, per space): Reading of acts (as rekey_round) → gov roster/codes/bans/admitters
      → bags + writers → `admission::decide` → `admitted` acts written (write::rows + Gov::stamp) → `members::follow`
      → key checks (KeyLog/Card) → ONE commit (Log/Commit/Next) → welcomes → answered. Runs page open or not.
      `Request::Follow` (run now). Mandate keeps only space/name/kind/owner/nonce/channel/state. Tests: the 11 flows.
- [ ] G2c PAGE: no admit/welcome/resend/stuck/catch-up/repair paths (conversation, keys add/readd/remove, upkeep.js,
      membership remove, moderation); "my key" on the group conditions; asks the node to run now; group-check.
      fx: the 11 flows, one with every page closed.
- [~] (SUPERSEDED 10-17: the ask/answer layer is deleted) G2d REVIEW ROUND 1 (independent reviewer, 10-16) + fx v812 — every finding fixed before commit:
  BUGS
  - [x] fx: page STUCK after its own delegate's commit (same leaf): adopt the delegate's group before "stuck" (keys.js current)
  - [x] fx: a listed member's junk key took their entry out → members::In carries its own stale entries (test added)
  - [x] H1 "my key" never posted by a keyless member (page listed check reads its own group) → no page listed check (the node's follow decides)
  - [x] H2 guards::standing ignores re-adds → built on gov's `gone` (the replay's own answer)
  - [x] H3 listed person's OLD join key re-adds a working member → a listed person's join key only when they hold no entry
  - [x] H4 unguarded re-ask paths (askStuck let-in-never-in; failed welcome with a code) → through myKey
  - [x] M5 my key waits forever after a refused key → the follower writes refusals into the writers list (an answer); mykey row cleared on join; per device
  - [x] M6 transient read error → not-held → re-add; `u` counts other members' feed failures → why = no state; unreadable = own epoch gaps only
  - [x] M7 moderation.enforce rewrites departed heads every tick → once per member's devices
  - [x] M8 remove "not in this space" by leaves → by the list; mineKey = any held kp → only this device's my-key tags
  DUPLICATES → their one owner
  - [x] who may let in (role perm / may_invite / passes_did) → gov may_invite (the replay's) everywhere
  - [x] turn wait (admission / members / lapse) → one guards::my_turn
  - [x] key once + ask once composed in admission, members, core → one guards::fresh; welcomed parsing one core helper; waitingIn passes the real spent
  - [x] "listed" four forms → gov roster (replay) only; drop redundant bans filter
  - [x] letIn/invite duplicate + ban re-check → one list-entry function + standing guard
  - [x] level-group detection regex (conversation, roles) → gov level_of via core
  - [x] keyStatus/selfState branch classification → guards::group_state
  - [x] key tag in JS (keys.holdsTag sha) → core admission_tag
  - [x] bag names JS vs Rust → one bag_name via core
  - [x] upkeep::now repeats woke's STUCK test → one running()
  LIFECYCLE / GUARDS
  - [x] node per-key skips only in plan text → `member` moves; decided buffer 32 → 128
  - [x] guard logic outside guards.rs: self-skip, listed check, unlisted my-key drop → guards::listed / guards::not_self
  - [x] admission Entry::Again dead → removed (chats send joins)
  - [x] core space_member_of unused second "theirs" → deleted
  - (also: one spentTags; problems by kind — unreadable = own key gaps; group_state unknown/ahead; refusals answered in the writers list)
  - [x] review rounds 2–6 fixed (see commit message); fx v814/v816 all four rows passed (traced)
  - [x] ROUND 6 → DESIGN CHANGE (10-16): re-adds BOUNDED BY CONSTRUCTION — `guards::readd`: no entry → always; holds an
        entry → once per READD_EPOCHS (16), by its last welcome's epoch (writers list `epoch`). Device side only "one
        unanswered at a time" (`post_key`); its record = its newest member-bag item. Per-device code removed (a space's
        member credential is the account's). Follower reports its next turn (`next`); the page asks then.
  - [x] fx out of background slots (Freenet: 64 background delegates per app; every build a new delegate) — measured in
        the fx log; fx data moved to fx/data.capped-1016, delegates+secrets restored, db fresh. RELEASE ITEM: old builds
        must give back their background slot (retire), or users lose wake-ups after 64 releases.
  - [ ] REVIEW ROUND 7 clean + fx v818 (follow + closed-page, traced) → commit
  OPEN DESIGN (bring to owner before code): signed answers — writers-list `welcomed`/`refused` and member-bag asks are
  unauthenticated (forgeable by anyone with the space id); the "welcome leads onto the space's real key history" guard;
  a follower on a losing fork re-adding (now bounded by readd).
- [~] (SUPERSEDED 10-17 by D1–D6 below) G3 EVERY kind on the delegate round: direct chat, group chat, audience, circle, account devices, level lapses; page add/readd/remove deleted for all; build check.
- [~] (SUPERSEDED 10-17 by D6) G4 release (one PIN); Ivvor's 7 written to the record; DONE only when live health shows all 7 current.
UNRELEASED on main (live = v398 b9f4951): batch 2 734a463, batch 1 26b4fd4 (fixes the owner's Craftworks space
missing from Discover once released and opened — its dropped device recorded by the `departed devices` job).

## ONE GROUP, SELF-ENTRY (10-17, FOUNDATION "Members and keys" — The design (10-17)) — owner: "complete A and B"
Why: 8 review rounds patched an invented ask/answer layer; MLS external commits (already our account's join) make it
unnecessary. Kept from 10-16: Gov::stamp, gov out_acts/may_be_added/standing, guards whole/list_for/turn/takeover,
group_state/on_branch, delegate acts reading + Remove side, follow lifecycle events. Deleted: my-key, answers, readd
windows, post_key/once/fresh/answered, follower adds, admission request decisions.
- [x] D1 core: one `enter` (`mls::enter_with`: the account's words join + a space's listed entry, own old leaf out),
      `apply_checked` + `entry_ok` over a `List` (EVER listed, a proof by `Gov::admits`, `may_be_taken_out`), the proof
      in the entrant's own leaf (ext 0xF0A1), `rules::ordering::order`; gov `admits`/`join_proof`/`ever_*`/`reject`.
- [x] D2 page: door `door-<e>` (open key), info parts + `ih` announcements (owner always, others only where none),
      catch-up over epoch log ∪ door with the list check (deferred until the list reads whole), `enterNow` from
      AUTHENTIC info only (owner by the space id, or a listed member; never its own); stuck/off-branch/not-held enter;
      the ask/answer layer deleted (my key, welcomes, key packages, admit, waitingIn, resend, askStuck).
- [x] D3 node: follower removes only (unlisted + not admitted by its leaf's proof; the acts' put-out always), by turn
      with `due_since`; catch-up by the same rule; owner's node publishes its info once an epoch; a page's FollowNow
      takes over another member's round; randomness armed before a commit. group-check: no add/welcome/key request.
- [x] D4 self-service `join` act (code proof bound to the DID, open door, level); requests: requestJoin, cancelJoin,
      letIn, reject (`reject` act + notice checked against the public acts); every waiting request shown (with why one
      is out); join modes anyone / ask / members; invite acts never published.
- [x] D5 chats (direct/group: listIn + tell), audiences + circles (`groups.keep` writes the list by the roster), PRO/VIP
      (gate carries the group's owner/nonce; entered with the level proof; lapse → follower out).
- [x] Ivvor's report: the space's own settings shown (Space app → Overview → Settings): Visibility Private/Public, Join.
- [x] Review 10-17 (independent, vs I1–I8): 4 critical + 7 important fixed (join/reject acts, codes published, proof
      entries never removed, forged info; I5 by ever-sets; member removals limited; committer index; door bounded…).
- [x] fx v827 traced (`pw/enter.mjs`): join by code 41 s (listed), re-entry (one entry), spent code skipped, invite,
      removal one commit, request rejected then let in — 6/6. Found on the way: info bytes as hex; node randomness not
      armed; own-list guard too strict; another member's round blocking; removed requester hidden.
- [~] D6 RELEASED 10-17 as live v399 (loader v50) from f139ba8, clean worktree; 49 packages changed incl. identity. OPEN: Ivvor's space repair + live health 7/7. Was: D6 release (owner's say: identity build moves — a PIN once; old builds retired); Ivvor's space: its 7 written to
      the acts (owner's page), each device enters by itself; done when health shows 7/7.
Then B: sweep batches 3–5 (section ONE OWNER PER FACT).
- FIXED (fx v829/v832 → v833, 10-17): an open page did not read a newcomer's acts feed for minutes. Measured by the
  new journal steps: after `applied 0>1`, no `writers-found` until an unrelated group change 5 min later — the
  identity's `craftworks:keys` fired inside the save, before the group's status was reset, so the tables re-read the
  OLD members. Now the group signals its own member change after its status (`keys` `status`). v833 ×2: writers-found
  within 1 s of applied; listed 12 s / 31 s; 6/6 both. Telemetry: `writers-waiting` and `follow-dropped` REPORTED.
- Ivvor 10-16 19:32 (live v398): "can't get 2 other IDs accepted; can't tell how to make a new space public; manual
  invite codes don't look like working". IDs/codes: the ask/answer layer this redesign deletes (self-entry). Public:
  the Space app's space-level settings had NO Read — public reading was per app only. FIXED (uncommitted): space
  settings "Who sees it" (read, owner only, inherited by every app); Anyone → published + listed in Discover; a space
  taking requests ("ask") counts as public too (`Gov::is_public`).

- [x] RELEASED 10-18/19: v406 (delegate abb53e8f: lifecycle build moves, BeeKEM-space round fix, fork keys over the
      bridge) and v407 (delegate D3ya6fwC… = 156f624a build: KEY TREES MADE BY THE SPACE CREATOR ONLY, d025e71; tree
      diagnostics 07328a6). Found live via the owner's page (owner OK to use it, 10-19): Craftworks' tree rooted by
      HLt27K, RedFox's by a non-owner — the owner placed in neither, nobody ever added (any listed page reading no ops
      made a root). Gate x3 PASS. Open: one gate run of 7 lost an account's own epoch 0 after a same-build relogin
      ("another branch's") — not reproduced since; Ivvor (owner's space) catalog reads 0 rows — cause unmeasured.
- [x] 10-18 later: v404 ran for NOBODY on the owner's node — auth/identity/members 0 of 9 pieces from it (its page ran
      v403's code: its login walked v403's build list, v401's build kept running). Republished as v405 (= v404 + reports
      keep `~previous`); still 0/9 there. Cause MEASURED: the owner node's GET reached B in 66 ms, B sent Found, the
      owner node never got it (31/31); a fresh Mac node got 71/73. `systemctl restart freenet-owner` → 52/55; owner's
      page then ran v405 (fetched v405's index pieces 15:23), relogin 15:46 retired DwjFt (silent 15:46→15:58+).
- [x] Committed, NOT released (next delegate build abb53e8f = PIN once): a4c850e node never follows a BeeKEM space as
      MLS on an empty keyops read (stalled f5697a); af1cea3 lifecycle `page previous` + `build` machine + journal kept
      before the login reload; 7d6042f bridge carries every branch's key of a forked MLS epoch (alternate path not
      exercised by a test); 997a2a3 docs/RELEASE.md + tools/upgrade-gate + tools/find-check.sh; a70198c wording.
      Upgrade gate on fx (live code → candidate): PASS (RETIRED: yes ×2, every read, write crossed 21 s, 0 failures).
- [ ] Wren live check: logged in on v405 (moved from FhFdPsT9), card has its BeeKEM member; NOT yet in the spaces'
      trees (Craftworks needs generation 66409767) — re-check after the key round's 1 h re-ask.
- [x] RELEASED 10-18 as live v404 (loader v52) from release25 = b3a6726 + 6fbab05 + 3b302be + 64a31de + f8656f7 + 286ac9a; identity UNCHANGED (efdeaff8: no PIN). ROOT of the owner's v403 trouble: v403's identity_prior LACKED v401's build (release worktrees start from the committed identity-history, never committed by rule) → the owner's login moved from an older build, v401's keys and build left behind. v404: the full history (83), identity_build named, publish refuses a dropped build; login AWAITS retiring earlier builds + gathering their keys (each space's MLS epochs asked by number; was killed by the login reload); storage never writes/flushes over rows whose key is not here (a flush had dropped 5 of 6 catalog rows on fx). UPGRADE GATE (fx, v401 accounts → candidate): channel, acts, board, epochs [0,1], catalog 6/6, DM, writes both ways, 0 delegate failures. NEXT: the owner logs in again (recovery ~≤2 min); delegate epoch index (bdbbdca) with the next delegate build; smaller releases.
- [x] RELEASED 10-18 as live v403 (loader v52) from b3a6726: the node's keys round reads only the CARDS it still needs (cards-only read, members learned per space, at most 8 a round, one not asked again within the hour) — CONFIRMED cause of the v401 delegate failing ~1/3 of requests (fx, 20 cardless listed accounts: 86 per-round cap hits with v401's delegate, 0 with the second read off, 8 with the fix); the tree saved only on change, the page's reconcile every 10 min. Identity efdeaff8 (a PIN once), delegate Hi2J5JYc…; previous = v402. Findable from the owner's node 1382 of 1395 after 4 placements (13 not; every package rebuildable). TO CHECK: the owner's node's delegate failures once the owner logs in on it.
- [x] RELEASED 10-18 as live v402 (loader v52) from da94b78: the PUBLISHER checks every piece FINDABLE FROM ANOTHER NODE (FIND_WS = the owner's node, read-only GETs) and re-places a lost one with a SALT (a second file in its container: new address, same `piece` bytes — proven fx: served by fy, 200, the piece's bytes). Findable rounds 898 → 973 → 1084 → 1143 of 1391; 247 still not after 4 placements; remote peers kept refusing ("disk budget exceeded": 364 MB, 282 MB budgets). After: the owner's node rebuilds all 142 packages (1264 of 1270 pieces served; identity 44 of 44). CAVEAT: the check's GETs cached pieces on the owner's node — others' nodes may still miss some. ROOT (measured on v401): 1,392 contracts / 48 MB for 14.1 MB of data; 1,098 of them are 9 copies of 122 tiny packages (~2 MB) — NEXT: bundle the small packages (~320 contracts). previous = v400 (tmp/previous22). Identity unchanged (e5b9ca7c).
- [x] RELEASED 10-18 as live v401 (loader v51) from a5dae04 (K1–K7, members and keys on BeeKEM beside MLS; lifecycle reports), clean worktree tmp/release22 with its own publisher; identity e5b9ca7c (a PIN once); PREVIOUS_SITE carried (v400). Pieces: 1386 of 1401 accepted (2 refused: B's DISK BUDGET exceeded — 233 MB asked of 140 MB; 13 unanswered) — every package still rebuildable (lowest `ordering` 7 of 9, any 1). Live from B as a guest: loads, Discover video 14 / audio 4; exactly ONE reload in 5 min (previous → v401), then steady. FOUND: a cold browser cannot fetch the /video page's 131 packages within READY_MS (20 s) even from B — every first visit runs `previous` and reloads ~1 min later; `previous` should run only when pieces are MISSING, not slow. OPEN: B's disk budget.
- [x] RELEASED 10-17 as live v400 (loader v51): HOTFIX from f139ba8 + 1c30ef4 (a release spreading) + c3ed744 (Permissions page) + 54e953e (Discover/media feeds: `refOf` shadowed in items — every profile item's reference wrong). Worktree tmp/release21, its own publisher; identity unchanged (31e8e8b2: no PIN). Live from B as a guest, Discover: video 0→14, audio 0→4, image 0→1, book 0→2, post 0→2. NOT in it: 338ea76 (delegate: identity moves) and K1–K6. Next release: set PREVIOUS_SITE (it said none: no fallback while spreading).

## After v399 (10-17) — work that needs nobody
- [x] 1 A RELEASE STILL SPREADING (owner's node 503'd 51 new pieces for minutes after v399): the manifest carries the
  version before as `previous` (publisher, `PREVIOUS_SITE` from `tools/previous-site.sh`; its entries kept on the site);
  the loader fetches the page's packages first (`fetchable`, 20 s) and runs `previous` when it cannot, asking again every
  30 s and taking the served one once it can. fx: control (no previous, footer pieces 503) footer never shown; with
  previous: the version before ran in 25 s, the served one taken 30 s after unblocking. RELEASE STEP: run
  `tools/previous-site.sh <live site http base> <dir>` and publish with `PREVIOUS_SITE=<dir>` — the publisher prints
  "previous: NONE" when it is missing.
- [ ] 2 owner offline: any listed member's node publishes the group info
- [ ] 3 forks at scale: 4 members committing at once
- [ ] 4 door junk cap

## K — Members and keys on BeeKEM (owner 10-17: "if that fit the design, go on"; docs/proposals/members-and-keys-beekem.md)
Why: MLS forks without a commit orderer (its Delivery Service); DMLS leaves fork resolution open; witness voting
(`mls/tests/witnessed.rs`) never forked but stalled on split votes. BeeKEM (Ink & Switch Keyhive, causal order only,
concurrent changes merged) proven in a randomized simulation of our situation and our flows. The E/anchor work is on
branch set-aside/anchor-10-17 (not main).
- [x] K1 vendor keyhive @ 585e6fc (beekem 0.5.0, keyhive_crypto 0.2.1, keyhive_codec 0.1.0) in vendor/, beekem a
      workspace member; our simulation + flow tests beside upstream's: `cargo test --release -p beekem --lib` 95 pass.
      wasm32: beekem's std build needs getrandom's source from the consumer (the page: js; the delegate: custom) — as
      mls-rs today; proven in K2. (Upstream's no_std build does not compile — not used.)
- [x] K2 crate `groups` (done 10-17; tests 6 with controls; wasm: as a PAGE package — `page` feature, the browser's randomness, never in the core, as MLS — and inside the delegate with its own randomness hook; the identity build moved 31e8e8b2 → 5ffa7c47: a PIN once at the next release; group-check: the MLS no-add rule scoped to the MLS layer, a new ONE-DOOR-TO-BEEKEM rule, control exit 1). Was: our check before BeeKEM (signer listed, add/remove naming its act's hash), operations' wire
      form, keys from a replay; built into core (page wasm) and delegate (wasm, custom randomness); tests.
- [x] K3 (10-17, fx v854: A makes the space's tree, adds B; B merges every device's operations through our check — 3 applied, 0 refused — and is PLACED in 31 s). Found and fixed: cards read fresh; the card reader dropped its new field; membership acts PUBLIC (gov::moves_entries — a newcomer checks the add of itself). Large operations (a row holds 64 KB): as PUBLIC FILES of the space (`files` — the one door for blobs), the row naming the file, read back and checked against the key; proven on fx v857 with EVERY operation forced through a file (B placed). INTERMITTENT, cause NOT measured: in 2 of 4 runs B refused its own add for 6+ min ("an add no act allows"); suspect B's view of the acts depends on finding A's feed through the MLS group (K4 takes writers from the list and cards); the refusal now carries what it saw (act known?, acts, target mapped). Was: K3 storage: each member's operations as its own feed (one writer), merged in causal order (page and node).
- [x] K4 (10-17, fx v858): a space's content keys from BeeKEM GENERATIONS — the storage's epoch-key machinery unchanged; a generation's number = its update's depth × 2^24 + 3 hash bytes (the newest the highest), its secret the update's root secret; `members` hands every reached generation to the identity (epochKeep). A wrote a row with epoch 48930215 (a generation), B read it. Vendored beekem patched (CRAFTWORKS PATCH: current/reachable generations, an operation's depth). MLS spaces untouched (both coexist until K7/K8). Was: K4 page, spaces: create, reconcile to the list (add + rotate, remove + rotate), content keys from the replayed root
      (tables' epoch keys → update generations), invitations/history.
- [x] K5 (10-18, fx v865): the NODE keeps a BeeKEM space to its list with every page closed — `delegate/src/keys_round.rs` after the follower's read: a second read by everyone the list ever named (their cards), the tree rebuilt from `pub-keyops` (every leaf derives — K6), our check (gov::entry_move, one rule with the page), generations kept as epochs, from a WHOLE read: add listed / remove put-out + one key change, written by `write::rows`. fx: A listed B and closed its page; A's node: "1 added, one key change"; B placed (applied 3, refused 0). Found on the way: (1) `write::rows` sealed+blinded a PUBLIC table (unreadable) — fixed at the writer; (2) the node read a card kept in tree blocks as memberless — card blocks fetched, an unread card is a SHORT read; (3) a newcomer opened `pub-…` tables with 0 feeds: the writer's catalog is sealed to it — a public table is now named in the space's OPEN writers list (`{ w, pub }`) and opened from there. Limit: an operation over a row (~270 members) is left to a page.
- [x] K6 (10-17, done before K5 — the node needs it to change keys): one leaf per account; a key change's leaf secret is DERIVED from the account's member seed and the heads it follows (never drawn), so every device and the node derives it on merging the account's own update — nothing handed between devices. Test with controls (a device before the change cannot read; another account derives nothing); mutation (derivation off) fails it.
- [x] K7 (10-18, fx v866): EVERY SPACE onto BeeKEM (every kind is a space; the account's own stays as it is). A tree made with a new space and by the first listed member opening an old one; ONE plan `Group::reconcile` (page binding and node) — adds NAME the act that let them in ("listed now" alone broke replay after a removal: the K5 test caught it), removals the act putting them out; the page reconciles every 2 min (`members` started with the background services); THE BRIDGE: MLS epoch secrets into `keys-history` (sealed with the newest epoch), crossed by whoever the tree places. fx: A made a space (tree), listed B → A's page added B; B read a row written after at once and the first channel (MLS epoch 0, before the tree) through the bridge in 94 s. OPEN: Ivvor's live space moves when a member's page opens it after the release. REPORTED (10-18): every key step a `group` lifecycle move — page keys-tree-made/-reconciled/-in-step(quiet)/-short/-refused/-waiting/-unmapped/-bridged/-crossed, node follow-keys-* (before, the node's new steps were no event: relaying one threw); each said once per change. INTERMITTENT, cause NOT confirmed: 1 of 5 fx runs left B unplaced 10 min (its `pub-keyops` opened with 0 feeds, A's never opened); a public table's skipped writers now retried as the open writers list changes; 2 of 2 runs passed after (4 of 5 overall) — not proof; the journal now says each run's steps.
- [ ] K8 the MLS group layer and its entry machinery removed (group-check enforces).
Each phase: built, tested with controls, proven on fx, committed. Not decided: the upstream report (owner's say).

## RELEASED v409 (10-19) — page and node on one implementation
- Code a2f42a8 (main, pushed), built in tmp/release41; identity (delegate) c73a8b4e7b41ad83 (2,907,772 B, wasm-opt'd).
  site craftworks version 409, loader version 54; previous carried (79 entries).
- Gate: the upgrade test v408 → candidate PASS ×3 (old build retired, DM and rows read, fx/fy failed=0).
- Delivery (find-check through the owner's node): 142 packages, UNREBUILDABLE 0 (1135 of 1386 pieces).
- Wren on B: unlocked, D3ya6/3tBtbu retired, reads Craftworks (general), writes and reads a row. Ivvor's New Space's
  `tables` unreadable (no key) — known before this release (health reports, 3 accounts); its repair is D6.
- What moved: the duplicates inventory (.claude/duplicates-inventory-2026-10-19.md) worked through. Open: the node's
  rounds as transition tables (a redesign, not a copy).

## Release v410 (2026-10-20) — 4db84571a61f
- Contents: v409 health fixes (e67b927), Ivvor diagnosis + reporter keeps epochs (43a941f), node rounds as tables (18a910b),
  publish takes every identity build from the live manifest + gate passes PREVIOUS_SITE (53357fd).
- Gate on 0.2.146: release43 at 18a910b FAILED 3/3 ("A's unlock did not open A's account": main's identity-history lacked
  v409's build EkuMwc6X, appended only in release41's worktree). After 53357fd, with that faulty history kept: PASS 3/3
  (run 1 took 1 build from the site before).
- Live: 1383/1383 pieces findable from the owner node at publish; find-check 1386/1386, UNREBUILDABLE 0; Wren logged in
  on the new identity build (3d2f3b76), wrote and read back.
- Nodes: B, owner node, fx/fy on freenet 0.2.146 (0.2.147 rejected: 451/3,091 streamed PUTs lost on fx/fy).

## Shared items → Docs, Sheets, Slides (owner 10-20: "build the shared items … no duplicate implementation")
Structure (ARCHITECTURE §7 "Shared items" + "Live co-editing", reordered 10-20): a shared item is a GROUP (`groups`,
key `item:<id>`); owner = the group's owner (`transfer`), editors = a composed role holding the `edit` policy (readers
check it: content.js `R.mayWrite` at the edit's time), viewers = members; sealed by the key tree. Edits are rows in each
editor's own feed (storage); the document type is ONE CRDT library in Rust in core (page and node alike); snapshots
are files (erasure). Freenet merges each contract's state commutatively — the transport — not a text/list/cell type.
- [x] S1 `share` capability (packages/share.js, a HOST capability with a frame helper button): with / people / setRole /
      revoke / handOn / groups / open; the item moved into its group (`item:<id>`, role `editor` holding `edit` and
      `post`); "👥 Share with…" in the one actions bar; "Shared" tab in `where` (every app). fx/fy probe (pw/share.mjs)
      11/11: share, B edits, A reads, B made viewer refused, B's earlier edit stands, B's FORGED versions (an edit, a
      version claiming the note) pass over on A, revoke. Control with content's admission off: fails at 4b only.
  FOUND ON THE WAY (pre-existing, every space): a member who may not edit a note/file/folder overwrote it (a refused
  edit re-attributed to its writer won the merge, judged by the note's own old `at`). Fixed at the shared layer:
  `feed::ranked` (every version best first; first = merge's) → `storage` `t.admit(rule)` (first admitted version is
  the row; a refused delete leaves it) → content's rule (owner = the key's oldest version; an edit only by a role held
  AT ITS TIME — gov `held_history`/`passes_did_at`; unknown oldest writer: only it stands; re-judged on acts and on
  writers learned, roles `onWriters`). Known limit kept: a writer's own claimed time (`at`) can be backdated.
- [x] S1a SPACE RULES (owner 10-20: "if a file or directory is set to private, private to the person who made it in the
      space; shared only with space members if the space says so, with people outside if it allows"): "🔒 Only you" in
      a space → its own group `item:<space>/<id>` (`share.privateIn`, the space named in the key an invite carries);
      space setting `share`/`with` (The space → "Share with": members only (default) / members and people outside);
      `share.with` refuses non-members by name under members-only; only the author or the space's admins share a space's
      item; `keepAll` (lifecycle job, 10 min) takes whoever left the space off every shared item from it (`groups.keep`).
      fx/fy probe pw/share2.mjs 9/9; control (rule check + keep off): fails at 2 and 4 only; pw/share.mjs regression PASS.
- [x] S1b FOLDERS: a folder shared → everything under its path moves into its group (`drive-store.folderInto`: in a
      space this person's own, or all for its admins — others' said); a file uploaded, added, made or moved into a
      shared folder goes into its group (`folderGroup`: the deepest shared folder of a path) and inherits its people
      and roles; moved out, back to the place. A Drive lists its place's shared groups (a space's: those naming it;
      yours: those naming none). ONE way an item changes place: `share.moveTo` — its FILES adopted there first
      (`files.adopt`; before, a shared item's files stayed keyed to the old place, unreadable to who it was shared
      with — notes passed only for having none). fx/fy pw/share3.mjs 8/8 (100 KB files: keyed, not inline); control
      (folderGroup/folderInto off): fails at 3 and 4 only; share.mjs and share2.mjs regressions PASS.
- [x] S2 the CRDT — LIBRARY CHOSEN: Automerge 0.12.0 (scout 10-20: the only one that builds as a plain Rust dependency on
      wasm32 with no JS — Loro hard-codes wasm-bindgen getrandom + Date.now; +962 KB; no move op: a slide's position a
      field). Vendored vendor/automerge-0.12.0 (crates.io sha256 2fb84913…); crate `doc` (craftworks-doc): create (the
      maker's first change: the text object) / load(rows, any order) / apply / splice / mark / marks / save / heads,
      UTF-16 positions; 4 native tests (every order and duplicates → one text and marks; a row ahead of its base waits;
      snapshot + later rows; emoji = 2 units). Its OWN package (`doc-glue` + `doc-wasm`, 1,306,806 B after -Os) — NEVER
      in the core (2,655,440 B unchanged): only what co-edits loads it.
- [x] S3 DOCS (`codoc` host capability + `docs` framed app, kind `doc`, domain `doc`, collaborative): each editor's
      changes rows of its OWN feed in the item's table `doc-<id>` (keyed by their hash; a burst batched into one row —
      concatenated changes load as one: tested), admitted by `edit` at the row's time; the document MOVES with its item
      (`share.moveTo`: a snapshot seeded as the new table's first row). fx/fy pw/share4.mjs 8/8: create, share, B reads,
      A and B type AT ONCE → both "Hello, dear world!", viewer refused, the Docs page shows it to B read-only.
      FOUND ON THE WAY (shared layers): `items.get` answered "not there" for a shared item whose maker's feed was not
      found yet (R4) — now its place settled, then looked for until it shows or 15 s; the side panel listed GROUPS (a
      shared item's, audiences') as spaces — `space.isGroup` filtered; the app door's READS list lacked `state` (a framed
      read refused without a gesture, and Docs' `fail` showed nothing: `ctx.say` awaited in a frame); `ctx.view` `hold`
      held the editor's FIRST drawing (held only while on screen). Regressions share/share2/share3 PASS.
- [ ] S4 Sheets; S5 Slides — each on S1+S2 (Slides: a slide's position a field — Automerge has no move).

## Next (owner 10-20), in this order
1. v412 release (gate running): Docs word processor, journal fix, copy through the host, onMove, Not-saved fix.
2. ONE FEED (owner: "all app and capability need to use the single feed for all"): `feed(source, { kinds, sort,
   window })` — a feed is a history of items composed from its SOURCE: Home (global public items), Yours (your
   personal space's and what you wrote in shared spaces), Saved, Following, Friends, Shared (with you), a space's, a
   person's. Reading, shown/hidden, order, windows and paging ONE implementation; pointedPosts/boardPosts/profiles
   become readers behind sources, never chosen by a page. Seen live: Craftworks' public post "First?" on its board but
   not in the public feed for Wren (the reverse on the owner's page) — two readers judging one post.
   SIDEBAR the same in every app: Home · Yours · Saved · Following · Friends · Shared · Spaces · Discover (PUBLIC SPACES
   with the app's capability enabled — not items) · ＋ New.
3. Sheets and Slides (built, not yet on fx): test, commit. Close (×) beside the app name (built).
4. BLOG stepped up (Blogger/WordPress): a space = a blog of several writers (Visibility public, Join invite only,
   Approval by editors — all exist). New: FRONT PAGE (header: name, description, cover; theme: classic / magazine /
   minimal; cards, categories, About, author pages, search); POST PAGE (reading layout, next/previous); ADMIN (Posts:
   published / drafts / scheduled / awaiting approval; Writers; Comments; Appearance; Settings; Stats from signals);
   WRITER's EDITOR = doc-editor (save draft, submit, publish, schedule).

## 10-21: built on fx (v1031), committed — not yet released
- [x] Sheets + Slides (office-app; sheet-grid, slide-deck; doc crate CELLS map), close × beside the app name.
- [x] WHO SEES IT after making (share.setAudience → share.relocate over items.route, the one routing). A public doc of a
      person's own space keeps its changes in the maker's PUBLIC TAIL (directory.publicOf) — before, each reader opened
      a table of their own and read it empty. Gap: a public SPACE doc read from outside is still unreadable (codoc
      needs the space's public read).
- [x] ONE FEED items.feed(source); where's pages Yours/Following/Friends/Saved/Shared/Home read through it; Board,
      Blog, Video, Bundle lost their own Following. SIDE PANEL Home · Discover (public spaces with the app:
      where.spacesPage) · You · Spaces, in every app.
- [x] Apps fill like Chat (no padding, no overscroll containment); apps grouped by category (Home, App Store, ▦
      browser: app-icons.byCategory); dock Home | pins | last 4 opened | browser.
- Next: release (owner's say), then Blog stepped up (plan above).

## 12-24: BLOG stepped up — built, private nodes only, not published (branch claude/project-thread-qy5apu)
- [x] FRONT: classic / magazine / minimal, header (name, tagline, picture), categories (a name for a tag), About, writer
      pages, search; ARTICLE: reading layout, contents, previous / next. Kept in the space's `config` acts (app `blog`), a
      person's own in their public table `blog`. No second store; the text stays Markdown.
- [x] MANAGE: posts (published / drafts / scheduled / in review), writers, comments, look, stats. WRITE: the Docs editor.
- [x] Old blogs open after the upgrade; an old article's title edited leaves its text byte for byte.
- [x] Shared: `ctx.stay(href)` (the address changed, the app not reloaded); pictures over 8 KB stored as pieces (an item
      is ONE row, 64 KiB sealed); a visitor's link waits for the space's public acts (`publicSpace`, `wait`).
- Owed (shared, another thread): a member who joined by invite code is not counted by a reader outside (the invite is
  sealed), so their public posts do not show to visitors; check Blog as a visitor again after it. The Discover listing
  is marked done before its PUT is known to have landed.

## 10-21: ONE PLACEMENT (owner: "you are patching things up… look at how everything fits together")
Audit found ~9 placement rules (items row, board public copies, codoc, files by app name, comment files, captions,
Drive, publisher, per-app audience defaults) — policy engine one, its SUBJECT chosen per caller. Design: ARCHITECTURE §7
"One placement": items.route decides once; items.placeOf(item) answers everyone after; attached data follows its root.
- [x] P1 items.placeOf + board public copies by the ROOT's audience+domain (leak: comments on members-only items public).
- [x] P2 codoc on placeOf + content.table; codoc.clear on move (leak: made-private doc kept its text public). A public
      space doc now readable from outside (needs the space LISTED — listing is done by the Settings page's handler, not
      the policy act: app-settings.madePublic + conversation; a raw act leaves it unlisted — note for P5/cleanup).
      Space docs made public BEFORE this read empty now (their rows are in the members table) — dev mode, not migrated.
      fx: placement.mjs 7/7, share5 PASS.
- [x] P3 files follow their item: items.uploadPlace (before making: a whole space's item in it; narrower audiences
      your own account first) and items.placeFiles (after every make/edit/move/comment/attach: adopted where the item
      is, public exactly when it is). Picker, publisher, Drive, comments, item page, Blog, captions ask; relocate's and
      Drive folders' own adopts deleted. Captions never more public than their video. fx files-place 6/6 + regressions.
- [x] P4 file re-key by the item's domain: placeFiles writes the row's `dom` (kinds.policyDomain of its item);
      rules::rekey::subject(dom, app) — ONE rule, page (core wasm) and delegate both call it; rows from before keep
      their app. Identity build changes (delegate): the release needs the upgrade gate. Note: this repo is NOT kept
      rustfmt-clean (cargo fmt --check fails on many untouched files) — never run rustfmt on whole files here.
- [x] P5 one default: audience.initialFor(kind, space) — in a space as its setting reads that kind (public, else
      members); yours as the kind is (kinds.yoursStartsAs: docs/sheets/slides/notes/files/wiki/bundles/chat private,
      posts/media/polls/forms public). Pickers start on it; codoc.create, bundles, wiki-pages, Drive folders and the
      publisher use it; every app's own default deleted. fx defaults 5/5 + regressions.
REMAINING from the audit (not built): what is attached is LEFT BEHIND on a move (comments, votes, saves, Discover
pointers, bundle members, wiki sections, ballots, captions) — the fix is an item keeping its id when its audience
changes (ARCHITECTURE §7 one placement, point 3); circle file keys never rotate on unfriend (file-keys passes the
account, which never rotates); a space made public is listed only by the Settings page's handler, not the act.

## 10-22: C1–C3 (owner: "continue to complete all")
- [x] C1 a space made public is listed by its act (roles.act + an hourly owner job; Settings/join handler copies gone).
- [x] SECURITY (found finishing C2): a member REMOVED from any BeeKEM-tree space read on — content is still sealed by
      the MLS group (until K8) and the node's follower, for a tree space, followed the tree only (upkeep.rs: the tree
      branch never reached the MLS catch-up). Fix: Round.mls_owed — next_space runs the MLS follow-out after the tree.
      fx: ordinary space, matched epochs 1/1 → 2 in 20 s, B reads nothing after (before: 1 → 1 in 300 s, B read on);
      circle unfriend: B reads nothing after. Likely LIVE in v412 → release soon (identity build changes: gate).
- [x] C2 circle file keys: files land in the circle (P3); file-keys rotates only once no one put out holds a place in
      the key group (it rotated under an epoch the removed still held).
- [x] C3 an item keeps its identity: an audience of the same place is changed WHERE IT IS (items.setAudienceHere —
      space anyone↔members by the row's aud; yours public↔private by moving the row under its own id), its doc text
      carried; a real move (group, circle) leaves a POINTER (meta.movedTo, items.get follows; lists hide it) and the new
      item's `was` brings its old thread. share's own placeOf (which misread circles) folded into items.placeOf.
      fx: identity 13/13, regressions PASS.

## 10-22: v413 RELEASED (siteV 1e48716c61c2, identity 6a1d4a95…, main e1d1b3c)
Gate ×3 from v412 PASS (retired yes, delegate failures 0); live findable 1508/1508; owner node 1509/1509, unrebuildable
0; Wren moved to the new build (6dP6Ss and 2dkD91 retired), wrote and read back. Carries: the removal security fix,
one placement (P1–P5, C1–C3), Sheets/Slides, one feed + side panel, layout, grouped apps, dock.
Next: Blog stepped up (plan above); K8 (MLS beside the tree caused the removal bug); key-tree short-read test owed.

## 10-22: v414 RELEASED (siteV 6919fcaacb8d, main 7a88c30) — public spaces one answer, Settings read whole, app settings in the Space app, x closes the dock entry, one side panel per app. Gate 3/3 from v413.
Next (owner to choose): K8 groundwork — new spaces still seal with MLS epochs (fx: circle epoch 1, a space 1→2 on removal), the K4 write switch to tree generations not in effect; measure before removing MLS. Or Blog.

## 10-22: v415 RELEASED (siteV a117e034b3b0, main 1e8d67d): reads answered or arriving (storage→room→feed; shared view re-reads), readsAnyone/isPublic reads at the frame bridge (Board panel 3→0), one room per space (Home and the space view share it), Board panel = where.spacesFor.
K4 measured (fx 10-22): the tree has NO generations (g.generations() empty) — no key change is ever made, so storage keeps sealing with MLS; and A keeps a stale cached "no member yet" for B (card has it 40 s later) so B is never added. identity.epochKeep now rejects a refusal (was counted as kept).

## K8 — RETIRE MLS (owner 10-22: "new process should ditch mls totally"; BeeKEM replaces it, no fallback)
Inventory (10-22, 40+ sites): MLS still provides (1) a space's WRITERS (storage.currentWriters ← MLS group creds) — which
feeds every table and BeeKEM's own pub-keyops read; (2) roles members/left/whole/nodesOf; (3) removal (node follow-out,
file-keys gate, moderation count, rekey_round space_of); (4) space create/enter/mandate (no MLS snapshot → no node
upkeep); (5) writes awaiting keys.group(sp).ready; (6) the ACCOUNT group (devices: account epochs, escrow/words, devices
contract, writable gate); (7) lost-branch keys kept in keys.js (the bridge reads them).
Phases (each: build → fx tests → commit → gate 3/3 → release):
- [x] K8.1 (10-22, fx 19/19: placement 5, chat 3, removal 3, unfriend 3, relist 4; delegate 37/37 — storage.setRoster/currentWriters from the list ∪ MLS-while-migrating; roles group = list; node
      readers = kept list ∩ carded ∪ MLS-while-migrating ∪ owner; delegate 37/37) A space's writers and members from its LIST (acts roster → each DID's devices), not the MLS group: storage
      currentWriters/writersOf, roles members/whole/nodesOf/membersText, node readers() + rekey_round space_of.
- [x] K8.2 (10-23, fx: remove-control 3/3, unfriend 3/3 — salt rotated in 15 s, relist 4/4, placement 5/5, chat 3/3) Removal through BeeKEM only: tree placed→false = left (space.forget, roles.left); file-keys gate on the tree;
      moderation's "still in" count from the tree; node follow-out's MLS commit dropped.
- [x] K8.3 (page part v432; node part v433 10-24: mandate names every space, node short-list merge — identity 2911734 B, owner PIN once. fx joincode 6/7: run 1 right after publish never placed B, cause unmeasured — no diagnosis armed then; 6 later runs with it armed all passed) Spaces without MLS: create/join make no MLS group; writes do not wait on it; the node mandate carries every
      space (no MLS snapshot); upkeep group_state machine on the tree.
      ALSO: a self-joiner lists itself by its own `join` act in its own feed — read today only because it enters MLS.
      Without MLS the writers bag must carry each device's DID so self-judged tables (acts, pub-acts, pub-keyops) are
      read from every bagged device (gov/our check judge them) before the writer is listed.
- [x] 10-24 IVVOR's DM (health reports + owner-node read): Ivvor last online 10-22 12:07–14:17 UTC (build d67a1b2),
      DM sealed 38816386, Ivvor held [3]. Cause: the DM tree's root (13328d36e1f4) on NO feed (checked 7388a5ca's,
      22b6aa9b's, Mac cc84a536's and Ivvor's b262cd31's feeds on 7509/7510) — the owner's add/update wait on it everywhere;
      the owner's saved tree holds it. Fix: `Group::unpublished` — a held operation no feed holds, admitted by the check,
      written again (page, whole list). fx lostroot: root back in 15 s, B placed 36 s, reads 51 s; CONTROL (fix off):
      root never back, B never placed ("26064094: no key here") — Ivvor's failure reproduced. No identity change.
      Live: the owner opens once on their usual browser (holds the root) → Ivvor placed on next visit.
      v434 live, but the owner's page loaded the merged saved row — 7388a5ca's EMPTY tree; device 22b6aa9b's version
      (placed, 38816386) holds the root. Fix (v435): load after the account table settles; republish from every saved
      version (`t.versions`). fx lostroot PASS again.
      v435 LIVE; verified on the owner's node: DM sync republished 1 (the root), rows 2→3; a fresh read places the
      owner, generation 38816386, Ivvor held. Ivvor placed on their next visit.
- [~] 10-24 IVVOR's SPACES (as Wren, unlocked after v433): Ivvor's New Space f5697a — Ivvor's pub-keyops feed ON B
      (501 B) yet Wren's page read 0 feeds: `gather` awaited the writer's sealed catalog before the public by-name open.
      Fix (v436): public tables opened by name first. Ivvor's Space 0abe9f (owner CxdiuHjP): no pub-keyops feed from any
      of 7 known writers — whether a tree was ever made there is UNMEASURED.
      v436 LIVE (gates 3/3): Wren reads Ivvor's 7 key operations, all applied; placed, generations 43825365, 75007387,
      114351403; Ivvor held. Left: MLS epochs 494/169 (Wren never given — Ivvor's page bridges them on its next visit);
      Ivvor's Space has no tree — only its creator CxdiuHjP makes it, on its next visit.
      fx: joincode 6/6, lostroot 7/7, space-first2 1 fail then 3 passes.
- [x] 10-24 ONE READ STATE (owner: "is it structural? … design should fit into overall design"): the `answered()`
      check and `arriving` mark beside the read machine's `state` deleted everywhere (storage, content, items, where,
      runtime, the frame bridge); `ctx.stated` / `ctx.least` the one mark and combination; a table's state unknown
      while writers open, the list is not whole, a listed account's devices are unfound, or rows wait on a key — each
      ≤ KEY_WAIT 2 min; `tools/read-check.mjs` fails a second mark (control: a planted `answered: () => true` fails it).
      fx: joincode-first 2/2, space-first2, joincode, lostroot, quick PASS. CONTROL on v436: the first-read case PASSES
      there too (its not-yet fault already reached the view as `unknown`) — the "no posts" runs chased today were the
      TESTS reading the old mark; this is the structural cleanup, plus the outside room's frozen state and unfound
      devices counted. v437 LIVE 10-24 (gates 3/3, manifest 1a475c63556e).
- [-] K8.4 DROPPED (owner 10-24: "we can just drop support. any lost messages during this time is benign … as long
      future won't happen again"). Measured first (owner's node / Wren): Craftworks, Ivvor DM, Wren DM carried whole;
      RedFox DM (owner MLS-only, unlisted; history missing epoch 5) and Ivvor's New Space (495 + 1 lost) not — accepted.
      Ivvor's Space ABANDONED (owner 10-24). No carry-over code: the bridge and every "while migrating" path go at K8.6.
- [x] 10-24/25 v438: (1) FOLLOW BUDGET BY INTENT — the node allows 500 follows a connection, no unsubscribe; fx
      measured 150–635 refused/min (v437) vs 0 (budget). Member reads followed ≤ 400; outside reads (readOnly) never
      follow, re-read after 60 s; an outside-then-member tail is followed from the member's open. (2) NOT MIGRATED, NOT
      SHOWN (owner): `roles.unlisted` → upkeep forgets the space; Discover/outside opens need a key-operation tree.
      (3) Discover LIVE BUG (6Ef7qZ 10-23, reproduced as Wren on v437: 0 of 7 public spaces): readOnly decided before its
      writers' feeds arrived → "members only"; now unknown while opening (capped feeds keep their state too). (4) the
      held public-space lists given at once, re-read behind. fx (tokens off, as live): joincode ×2, joincode-first,
      lostroot, behind, remove-control-bk, space-first2 ×2, quick PASS; 0 refusals.
      v438 LIVE but measured as Wren: Discover stayed "unknown" for good (one silent writer's feed held readOnly) and
      Ivvor's Space stayed listed (a counted rejection named Wren). v439: readOnly sets a silent writer aside after
      KEY_WAIT; `unlisted` by `gov::entry_move` (moved in/out), never by any act naming one. fx tokens-off: joincode,
      joincode-first, space-first2, remove-control-bk, quick PASS.
      v439 LIVE; owner 10-25: "it should not wait 2 min. it either is there or not and should be traversable" — v440:
      every clock-based read state REMOVED (KEY_WAIT on unkeyed rows, list-whole, unfound devices, readOnly writers);
      the list-not-whole rule kept with NO clock (the list decides); OUTSIDE reads traverse what the index LISTS — public
      acts, departed record and key operations from the `acts <space>` bag's writers, never every member device. fx
      (tokens off): space-first2, joincode-first, quick, remove-control-bk, behind PASS; joincode-door2 1 fail / 6 pass.
      v440 LIVE: Discover (as Wren) lists 4 public spaces — Craftworks, Ivvor's New Space, bible, IvvorsThirdSpace —
      decided; Ivvor's Space and radio395 hidden (no tree). Wren's own list still held Ivvor's Space: its sealed MLS acts
      never read whole, so `unlisted` never set. v441: a member's space with no BeeKEM tree (`members.hasTree`, decided
      and empty) is forgotten too. fx tokens-off: chat-room, joincode-first, remove-control-bk, space-first2, behind,
      quick PASS.
      v441 LIVE (gates 3/3) — verified: Wren's list drops Ivvor's Space (and stays dropped on a fresh load); the
      owner's list is Craftworks, Ivvor, Wren (RedFox's DM gone); Discover lists Craftworks, Ivvor's New Space, bible,
      IvvorsThirdSpace (decided), Ivvor's Space and radio395 hidden.
      OPEN (pre-existing, seen 10-24 morning too): join by code ~1 in 4 — B's `join` act IS in its pub-acts, B's own
      replay does not count it (myJoin 0) and A never lists B. Instrumented (`pw/joincode-aside.mjs`: A's acts door
      states, B-side rows/saves); not reproduced in 4 runs since. Unmeasured cause.
      OPEN (tokens, not live): `statement.js` audit reads (~594 key logs/records a page on fx) follow through the door
      and spend the budget — its `node.read(...)` should pass `{ follow: false }` (file holds others' uncommitted token
      work: not staged here). fx with tokens ON fails joins until then.
- [x] 10-25 v442 — PAGE LOAD + newcomer kept. Health: start median 6 s on 10-17, 50–90 s from 10-18/19 — the D6 gate
      (`fetchable`: every package of a page fetched before it starts, to fall back to `previous`) — owner's Board trace:
      77 s of 107 in that gate. Removed: the page runs the version served at once, each package fetched when required,
      never an older one (owner: "fallback is not the solution"). `raceK` asked pieces through a window of 4 widened by
      an answer or a second — every piece now asked at once (loader/sdk/served.js; noted in tools/sdk-racing-parts.sh).
      Identity delegate registered only when the node answers it lacks this build (the trace: 22 s compiling a held
      build every load). The list-not-whole hold on a space's tables REMOVED (it kept Craftworks' Board "still
      arriving"). v441 regression fixed: a newcomer's space dropped as `unlisted` (its own join not counted yet —
      upkeep now records WHY it drops a space: "unlisted (list of 1, whole)"): an act moving one in that is PRESENT, its
      author from its feed, keeps it; `hasTree` reads the owner's own feeds. fx: joincode-kept 4/4 (1 setup timeout),
      quick, chat-room PASS. Loader v31.
- [x] 10-25 v443 — NO READ IN CASE (902adca; manifest ac9fb3001266, site v443, loader v62; gates 3/3). Measured on the
  owner's node log: identity's 110 s = RegisterDelegate queued 99.5 s behind the identity delegate PARKED on its own
  upkeep GETs (contracts nobody made: a devices contract, writers' pub-acts/log/pub-keyops → 60 s not-found each), then
  ran in 3 ms; the delegate's minute wake-up skipped 23–25×/hour all day. Freenet queues every request to a parked
  delegate (#5544). Fix in the one rule (account): a blind writers-bag entry is skipped (never "every device"); the
  devices contract is read only where the card's `devices` mark lists it (page devicesEver too). Logs: identity steps
  with times, any node answer ≥ 10 s. NEXT: after the owner's login on v443, re-read the node log for parks/skips.
- [x] 10-25 v444 — APP FRAMES DRAW AGAIN (c32bc81; manifest c0be758647dd; gates 3/3 incl. the new draw check).
  Since v437 every app frame called ctx.stated on its boot answer (before the runtime was installed), threw, drew
  nothing: Home/Board/every app blank while every read answered (owner: "no discover home page loaded"). My checks read
  items.feed from the page, never the screen. Gate now runs tools/upgrade-gate/frames.mjs (Home, Board, Discover must
  draw text, no page error); control on v443 FAILED with the same error. Owner's node after v444: Home + Board draw;
  Discover decided by 60 s (Craftworks, Ivvor's New Space — the two public spaces with Board).
- [x] 10-26 v445 — A LISTING NAMES WHAT IS THERE (cd5311a; manifest 5b105c590dba; gates 3/3 + frames). After v443 the
  owner's delegate still skipped 10–16 wake-ups/h: a writer (45120963) listed in Wren#BZ6QnL's bag with pub-acts/pub-
  keyops it never made; the page also read listed writers' public tables whatever their catalog said. Now: bag and
  open-list entries written AFTER the make (own catalog still notes before); public tables read only where listed;
  the delegate keeps a listed tail found absent (`Reading::absent`, keyed by the listing's state hash) until that
  listing changes (test + mutation). NEXT: re-read the owner node log for skipped wake-ups after their v445 login.
- [x] 10-26 v446 — THE NODE FOLLOWS NO MLS (4019e5b, K8.6 first step; manifest b2a89a819c87; gates 3/3 + frames).
  After v445 the owner's delegate still hit PARK_WORK_BUDGET (23:00 ×2, 01:00 ×3; 02:00: 7 page requests failed
  "no response received from handler") on 56WU… = the NEXT MLS epoch's log of Wren#BZ6QnL, read every round by the
  MLS catch-up/follow-out. Removed both; a space with no tree said `not-migrated`. MLS-follower tests replaced by
  `an_mls_era_space_is_not_followed`. The catch-up/follow-out code is unreachable now, deleted with the rest of K8.6.
  NEXT: one full hour of the owner node log on v446 with no probe loads: parks, skips, failed requests.
  d135a31 (tree read logged once per race) rides in v446 too.
- [x] 10-26 v447 — K8.5 phases 2–3 LIVE (a3bf3c3; manifest b97f4db9cd6d; gates 3/3 + frames; identity changed: one
  PIN entry). The account's tree beside MLS: made by the first device to run it, devices added by reconcile, the
  account's tables sealed with its generation, each device's own resealed once; words login opens the `g/` escrows;
  a device without the words reads through `m/<n>/<epoch>`. NEXT: owner's devices after login (tree made? each placed?
  `keys-reconciled` journal); phase 4 (node reconcile, device removal, writable gate) before K8.6.
- [x] 10-27 v448 — K8.5 DEVICE REMOVAL (026a65d; manifest ab35d067b75f; gates 3/3 + frames; identity changed: one
  PIN entry). A removed device is taken out of the account's tree and reads nothing written after (fx/fy k85-two
  PASS); upgrade v447 → v448 with a device back without the words (k85-mls) PASS. NEXT: node reconcile of the account
  tree (before K8.6), writable gate by the tree.
- [x] 10-27 v449 — THE NODE KEEPS THE ACCOUNT's TREE (17e0334; manifest cd0a77e7b80c; gates 3/3 + frames; the first
  publish failed on "Network is unreachable" to the server, re-run after). fx/fy k85-node PASS (placed in 320 s with every
  page closed). NEXT: writable gate by the tree; then K8.6 (MLS removed).
- [ ] K8.5 The ACCOUNT group off MLS — DESIGN written 10-26 (FOUNDATION "THE ACCOUNT's GROUP ON BEEKEM"). Phases:
  - [x] 1. `groups::AccountCheck` (members = devices; listed = current; add only current, remove only not current;
        root = lowest current device that wrote) + `the_accounts_tree_follows_its_devices_list` (controls for each;
        mutation `allows` → true fails it). Escrow needs nothing new: `account::escrow_seal` seals to the key log's
        encryption key (any device), `escrow_open` with the words.
        DESIGN CORRECTED: no per-device feed (the account directory is sealed with the keys a words login recovers) —
        ops `o/<hash>`, signed leaves `d/<member>`, escrows `g/<n>` in the account's CHANNEL (data key, words-readable).
        A device's member = its credential's group key (MLS signer seed: `an_mls_signer_seed_gives_its_credential_key`)
        — existing credentials already bind member ⇄ device. Added: `Account::signed_leaf` / `leaf_checks` (+test,
        controls), `account::device_members` (+test: removed device's key not current), `BeeList::account` (page glue).
  - [x] 2. (released with 3 as v447) `members.group(sp, sub)`: the account is a second SUBJECT of the one tree
        routine (`members.account()`): device seed from the MLS signer (`keys.deviceSeed`), ops/leaves/escrows in the
        channel, `BeeList.account`, escrow per generation (`core.account_escrow`), resealOwn once. Words login opens
        every `g/` escrow first. Lowest placed device alone resolves concurrent heads. Fixed on the way (pre-existing):
        account tables now re-check writers when the account group changes; `membership.writers()` recomputed when the
        directory's devices change (was cached for good); directory watchers survive a reopened directory.
        fx: `pw/k85-phase2.mjs` PASS (fresh account: tree, generation sealing, reload); `pw/k85-two.mjs` PASS (fx makes,
        fy by the words, fx adds fy, both read each other, no key changes over a minute — before the resolve rule: >15
        generations in 90 s). Control `NO_TREE=1` on v446 PASS. fx reads fy's row ~100 s after (membership timing).
  - [x] 3. words login opens every `g/` escrow before its walk; a device WITHOUT the words reads through `m/<n>/<epoch>`
        (generations sealed for the account's current MLS epoch, `keys.mlsNow`) until placed. Saved tree PER DEVICE
        (`g2/account/<member>`: a shared row handed fy fx's leaf secrets — found by the upgrade probe, fixed).
        fx/fy: `pw/k85-mls.mjs` (v446 → candidate, fx makes the tree alone, fy back with its PIN only: reads via MLS
        epoch, not placed) PASS; k85-phase2 PASS; k85-two PASS (fx reads fy's row in 10 s).
  - [~] 4. DEVICE REMOVAL done (fx/fy `pw/k85-two.mjs` PASS: fy removes fx with the words → fx out of the tree, a new
        generation, fy's tail writes with it, fx reads nothing after). Three fixes found by measuring: authors judged
        by EVER-credentialed devices (`device_members_ever`); cards for every device with a leaf; account writes
        move onto the newest key first (`sealNewest` was skipped for account tables). Harness: checks on a removed
        device bounded (a removed device's `keys.mlsNow` waits for ever). STILL: node upkeep reconciles the account
        tree (before K8.6); writable gate by the tree.
    - [x] 4a. delegate keys: `mls::signer_seed_of` (the device's member seed from the saved MLS state, test),
          `identity::upkeep_account_mls`, `identity::upkeep_sign_channel` (data key, fork guard; test: signed, same
          step again ok, different step refused, other authority refused)
    - [x] 4b. `delegate::account_round` (reads::Round pattern): key log + devices + channel (and its blocks) read,
          tree rebuilt through AccountCheck as this device (MLS signer seed), generations kept (`keep_epoch` None —
          again after its own key change), placed: reconcile (every leaf a card), lowest placed resolves heads
          (`rotate_seeded`), own `d/` leaf, `g/` + `m/` escrows; one channel step signed with the data key
          (`write::signed_with` + `upkeep_sign_channel`); a channel due a flush left to a page. Shared: `groups::op_info`
          (page glue uses it), `identity::upkeep_account`, `identity::account_epoch_secret`. Tests (`account_tests`):
          the node adds a current device (B placed from the channel alone, every generation `g/`+`m/`, kept, escrow
          opens with the words, again: nothing written) + control (B not current: not added); mutation (reconcile off)
          fails it. Delegate 33/33.
    - [x] 4c. wired into the wake-up (`account_round::woke`/`replied` in the delegate entry). fx/fy `pw/k85-node.mjs`
          PASS: fx makes the tree, its page CLOSES; fy by the words writes its leaf; fx's NODE places fy in 320 s; fy
          reads fx's row. Two fixes found by the run (read from the node's own `account-tree` record): the account's
          channel is `identity::CHANNEL` ("mls"), not a space-style name; a member is enlisted for upkeep at its inbox
          watch (an account in no space was never served).
  - [ ] 5. K8.6 — MLS removed
- [ ] K8.6 MLS REMOVED — DESIGN 10-27 (FOUNDATION "MLS REMOVED (K8.6)"). Phases:
  - [ ] 6a. the account on its tree alone: writable = placed; device seed kept by the delegate (MLS signer's if any);
        registration/words login write the device credential, no MLS group; removal re-credentials from the devices
        list; no MLS rows; node round seed from the delegate; `m/` under the last MLS epoch
        - [x] piece 1 (10-27): device seed kept by the delegate (`Request::DeviceMember`; MLS signer's if any, else a
              fresh one); node round per member, ungated, recorded (`accountTree`); a RETIRED member never served, a
              build every member left reads nothing at a wake-up. Found: fx skipped the newest build's wake-ups ~20 min
              after publish — the node-wide duty budget spent by 46 woken builds (freenet 0.2.146 `duty_available`;
              its own bucket was full). Owner node: v448 (AD1L28KH) skipped ~15/h on its own budget. fx: k85-two PASS,
              k85-node PASS on the first run after publish; delegate 35/35 (retired test killed both mutants).
        - [x] piece 2 (10-27): the account on its tree alone — `keys.ready` from the devices list
              (`account_devices_now`), writable = placed, registration/words login write the device credential
              (`account::device_credential`), a current unplaced device ENTERS BY ITSELF (groups tests: self-entry, and
              a concurrent add converges), removal = rotation + the tree's reconcile (no MLS commit), `mlsNow` frozen
              read-only, `repairAccount` + storage repair helpers removed, MLS-era credentials carried into the devices
              list. Found on fx: a device added later was never a writer (status not re-read → `onDevices`); a
              re-issued credential never replaced the told one (`membership.tell`). fx: k86-reg PASS (no MLS rows),
              k85-two PASS (words login, placed, both read, removal), k86-mls PASS (v446 → new: fy without words reads,
              carried, enters, writable), k85-node PASS (now trivially: fy enters by itself).
              Left for 6c: core `tail_replace`/`data::Open::replace` (dead now).
        - [x] 10-27 release v450 gates 1–2 FAILED "an account did not retire the old build": `DeviceMember` had been put in
              the MIDDLE of `Request` and `Answer` (bincode index = place), so every answer an earlier build gave the
              handover/retirement read as another variant. Moved LAST; test pins the v449 indices of what an earlier
              build is asked and answers (control: the committed order fails it).
- [x] 10-27 v450 — K8.6 6a THE ACCOUNT ON ITS TREE ALONE LIVE (702e43e; manifest 503a5ac9f764; gates 3/3 + frames;
  identity changed: one PIN entry). Gate note: "holds epoch 0 again" (a space's MLS epoch 0) timed out in gate 1 without
  failing it — spaces made on v449 are on the tree; content checks all passed. NEXT: 6b (spaces off MLS).
  - [ ] 6b. spaces off MLS: sealing/reading by generations only; MLS space group, bridge, alternates removed. PLAN (map 10-27):
        - [x] b1 node: `rekey_round::space_of` builds its roster from the mandate's MLS state — a tree-only space (every
              space since K8.3) is UNLOADABLE, its files never re-keyed with pages closed (LIVE BUG): roster from the list
              kept (`roster_kept`) and the tree; the dead MLS follower in `upkeep.rs` (catch_up…follow_out, Moved,
              held, door/epoch log, mls_owed) and `readers`' MLS leaves removed; mandate state unused
        - [x] b2 page: the tree's dropped generations kept as epochs (`epochKeep`); `storage.alternates` reads forked
              MLS keys from `keys-history` (`a<e>~`) — no `keys.group(sp).lost/keepLost`; `bridge` writes no MLS rows
        - [x] b3 page: every other `keys.group(sp)` caller onto the tree or removed (storage seal wait, currentWriters,
              upkeep enter/adopt/mandate state, conversation selfState/keyStatus/enter/history-gap, roles learn/
              nodesOf/setList, moderation holdsKeys, removeNow's space refresh); `keys.group`/`setList`/`logsOf`'s space
              parts/`auditChains` deleted
        - [x] b4 (page part) identity: MlsSave/MlsLoad space form, HandoverSpaces MLS state, UpkeepAck, upkeep groups/moved/stale —
              answers kept decodable (variants stay, NEW LAST); then fx/fy probes + gates → v451
        - 10-27 6b built: keys.js 1173 → 593 lines (no `group`/`setList`/`spacekeys`/`auditChains`); upkeep, conversation
              (`keyStatus`/`selfState` on the tree, MLS self-entry gone), roles (no `learn` of MLS, no `setList`/`nodesOf`),
              moderation, storage (no seal wait, no MLS writers, own alternates), members (bridge/crossBridge without
              MLS), identity hand-over (space epochs only), group-check (MLS space entry BANNED; positive control fires).
              Node: re-key roster from the kept list (test with control), dead MLS follower deleted (36/36). fx:
              remove-control-bk PASS (out of the tree 15 s after the act; B reads nothing after), k85-two PASS, upgrade
              gate v450 → new PASS. NOT probed: the node's file re-key with every page closed (unit test only).
              Left for 6c: `logsOf`'s space parts, `provOf`/`keyEvents`, the identity's space MLS requests
              (MlsSave/Load space, HandoverSpaces state, UpkeepAck, upkeep groups/moved/stale), dead rules steps
              (UNLOADABLE, MOVED_MEANWHILE, LOG/COMMIT/NEXT_REFUSED, INFO_*), core `tail_replace`.
        - 10-27 release v451 gates 0/3 "a read failed" (B's DM missing): an account REGISTERED ON v450 kept a fresh device
              seed only that build's delegate held; the hand-over carried its keys, not the seed, so the next build minted
              another — the credential named neither, the device was never placed, the upkeep job (needs writable) never
              ran, the DM never accepted. Fix: the hand-over unlocks the earlier build and asks its `DeviceMember`, kept
              here by `DeviceSeedKeep` (appended LAST; another seed refused) BEFORE this build mints one. Test + control.
## KEYS SOUND — before the Blog (owner 10-27: "no point in doing blog if the keys is not right — the foundation of
## everything"; "don't dismiss keys if more issues crop up … fix the cause rather than patching"). NOT a closed list: every
## key hole found is fixed AT ITS CAUSE, here, before the Blog starts.
- [ ] 1. Key OPERATIONS authenticated: each one's signature verified, once per device (held ones skipped first), page and
        node — one place (`groups::Group::merge`). A forged operation refused (test + control). (10-27: nothing verified
        them; the check judged the signer an operation NAMES.)
- [ ] 2. K8.7 A REMOVAL TAKES BACK EVERYTHING (FOUNDATION, design 10-27). Map (10-27): the data seed carries write
        authority (card, directory, channel, public tails), the account's MEMBER in every space (leaf secrets derived
        from it — a removed device reads every space's new content), the inbox seal key. Phases:
        - [x] (1) item 1 built + fx-verified 10-27/28: `Group::merge` verifies each new operation's signature
              (held skipped first); test + control + mutation; fx k85-two, remove-control-bk, k86-reg PASS
        - [x] H3 (found 10-28, a hole of its own): an ADD's leaf was never checked against the leaf its member
              PUBLISHED — an insider could plant a leaf it held in another's place and read on after its own removal.
              `Check::leaf_of` (cards' / signed `d/` leaves), page and node; test + control + mutation
        - [x] BeeKEM measured: a key change made concurrently with one's own removal reads nothing after (test)
        - [x] R1 two seeds: vault `names ‖ data`; identity keeps both; names/base keys/ACCOUNT_CHECK from names
        - [x] R2 rotation in the removal's event; the new seed to the devices that stay (channel `k/<seq>` sealed with the
              removal's generation); `DataKeep`
        - [x] R3 data-addressed tables follow the head: card, directory, channel, public tails copied; readers follow
        - [x] R4 space member swap: card names the new member; trees take the old out, the new in
        - [x] R5 inbox seal key rotates; old seeds kept
        - [x] WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS (10-28, after three reviews of history-judged admission —
              C1/C2, N1, F1–F5, then 2 criticals + a fork + O(N²) non-convergence: every rule reading an op's
              predecessors or what was offered with it read evidence the sender chooses; every "listed now" rule forked
              fresh merges). REPLACED all of it: (a) admission by FIXED FACTS only — signature, signer ever let in, the
              add's act / ever-credentialed device, the published leaf (card unknown: waits), removal's act, one root,
              no current device → all wait; (b) a generation is WRITTEN with only from a CLEAN tree (`Group::writable`:
              nobody placed whom the list puts out now — `Check::in_now`); every other generation HELD for reading
              (identity `EpochHold`/`EpochWrite`, appended; page `keepGenerations`, node `keep_generations`); a placed
              rogue reads nothing (not written for), the reconcile takes it out. Also: only a placed device removes one;
              founder not listed by being founder; `placed()` replays pending first; the measure test asserts.
              groups 30 (`not_written_for` helper: precondition a current generation exists — W1–W3 survived until
              it did), identity 51, delegate 38; mutations W1–W9 red
        - [x] 4th review (10-28) on the seal-side rule — all fixed at cause: CRITICAL `m/` bridge sealed every new
              generation (incl. the removal's and the data seed's) with the frozen MLS secret a removed device holds →
              written only while no device ever credentialed is out (`account::mls_bridge_open`, page + node); node
              sealed with the newest epoch held → the identity's mark (`Reading::writing`); no mark → storage/node fell
              back to the TABLE key (space id-derived / names seed) → group-sealed tails never write with it
              (`data::Open::group_sealed`), a write first makes the tree clean (`readyToWrite`) else refused; handover +
              MlsSave raised the mark → held only; kick window (last clean gen held by the kicked) → mark CLEARED when not
              clean; card-dropping kicked member never removable → `Group::known` kept with the tree (save v2, old saves
              load); offline lowest device stalled writes → any device resolves heads on write; open tables follow the
              mark down; file re-key gate on the writable generation. groups 31, identity 51, data 20, delegate 40;
              mutations X1–X8 red.
        - [x] 5th review (10-28) — fixed at cause: CRITICAL the key store (`beekem`) group-sealed → its own saves waited
              on the generation they made (fresh registration, words login, every account at the upgrade) → keyed by the
              DATA seed, ungrouped (`identity::KEYSTORE`); a write from inside the group's queue never waits on it;
              adder's own add never recorded → recorded at every add offered (held too); GRP2 broke v451 devices and
              rollback → tree save stays v1, `kn/` row beside; node re-key salt ungated → `clean_at`; node marked from a
              tree left short / forgot a card's earlier member → whole merges only, earlier members kept; short reads
              leave the mark (page = node); `EpochKeep` holds. groups 31, identity 52, delegate 43; Y1–Y6 red.
        - [x] STATE 10-29 GREEN on fx/fy/fz (seal-side rule a33ec1e + this commit): k85-two, k87-rot, k87-resume,
              k87-three PASS on the final tree; upgrade gate v451→candidate PASS (RETIRED yes ×2, reads across the
              upgrade, 0 delegate failures). What had held the runs red was NOT the keys code alone: (a) publishes failed
              unseen — every package re-sent (no PUBLISHED_MANIFEST), PUTs of held pieces unanswered, a script showing
              only its last line; probes ran older builds; (b) the private nodes (up since 10-24) had stopped
              propagating: each served its own copy of the site — restarted, a publish reached every node in 34 s;
              (c) a `node` shadowing bug in a keys.js change (removed: its negative control passed without it). Now:
              the delegate's secret store says NOT FOUND apart from a failure (any other failure traps — the trap path
              unexercised: no way to inject a node store failure here); `merge_all` says what each waiting operation
              waits on (page trace `keys-waiting`); the rotation says each step and its outcome; the gate publishes
              only what is not up. Probes pin every page to its own node's manifest (tmp/pw).
              TESTING (decided 10-29): on the private nodes, not an offline harness (a fake node is only as correct as
              itself); every state that writes covered by a probe there before a release. 10-29 set, all PASS on this
              build: k86-reg (registration), k85-two (second device by words, writes both ways, removal), k87-rot /
              k87-resume / k87-three (rotation, interrupted, three devices), remove-control-bk (removed device),
              k86-mls (v446 pre-tree device upgraded, no words), k88-join-kick (NEW: two accounts, invite join, writes
              both ways, kick — the kicked one reads nothing after, its writes not read), upgrade gate v451→candidate.
              Every probe page is pinned to the build just published (k86-mls had registered its "old" phase on the
              newer build — its earlier pass/fail said nothing about v446).
        - [ ] OPEN: a member→account binding the member cannot erase (fresh devices wait on a card-dropping kicked
              member's history; saved trees + node cache handle it)
        - [x] R6 probes (11-03, k87-rot): removed device writes nothing read, reads nothing after (account + spaces); stayers go on;
              offline catch-up; words login after
        - built 10-28 (unit-tested; fx probe k87-rot pending): account `Seeds`/`rotate_data`/`beekem_superseded`;
          identity names seed (Member tag 2, Provision 64 B, TableKey/Sign/ACCOUNT_CHECK by names, channel by data),
          `DataKeep`/`DataOldKeep`/`HandoverNames`/`HandedNames` (appended LAST), old seeds kept and open the inbox;
          groups `Check::superseded` + `retire_superseded` (no act for a replaced member; history still authored);
          page: removal draws a seed → `rotateData` (seal `k/<seq>/<n>` with the post-removal generation, read the
          data-addressed tables, keep, write them at the new address, card member → `beekem-was/<seq>`, reload);
          stayers adopt (`adoptData`), the NODE adopts with every page closed (test + control); spaces: superseded read
          from cards, retired by any placed member, an unplaced listed account enters by itself (page)
- [x] 3. (11-03: k87-rot extended — removed fx reads nothing after in the account and the space, its writes after are
        not read, fy and a words login after (fz) read before and after; found + fixed: the removal adopted the removed
        device's rows AFTER its feed stopped counting — never ran, its earlier rows lost for the stayers; now adopted
        first, 174 rows on fx→fy; k87-rot 20/20 PASS) A removed device reads nothing written after: account and spaces (probes k85-two, remove-control-bk) + the
        forged/rogue-writer cases of (1)–(2).
- [x] 4. (11-03 v454: k85-node, k90-kick-closed PASS in the release probes) Every page CLOSED, the node: places a new device (k85-node), takes out a removed one, re-keys a space's files
        after a removal. 10-29 k90-kick-closed PASS on fx/fy/fz (probes-k90u): A's node took B out (+1 s), re-keyed
        the file under a new salt and burned 23 old pieces (one wake-up), C on fx read its 200 000 bytes whole. Causes
        fixed on the way, each READ from the node's own trace (`UpkeepTrace`, new): the node's account in its check;
        self-joiners read from the bag; the card-reader race; a tree a removal left ROOTLESS is due its key change
        (`Group::rootless`/`due`, page and node); a re-key starts on the answer that marks the tree clean (`run_now`,
        not the next wake-up); NO re-key turns (`rules::rekey::plan`: the same pieces whoever makes them — the
        2-minute takeover timer gone); `NEW_CONTRACTS_REACH_THE_NETWORK` = true (measured on 0.2.146). 10-30 (k90w): the
        re-key no longer waits for an open page (same pieces, so beside it) and begins when the clean generation MOVES
        — B out at +0 s, files re-keyed at +60 s (the next wake-up; was +120 s). A page cannot tell the node it is
        going: a frame sent from `pagehide` never reached it (measured on fz; a synthetic pagehide did) — dropped.
        OPEN: k85-node not re-run; release not cut.
- [ ] 5. Upgrades keep everything (keys, device seed, spaces, history): the three gates on every release.
- [x] 6. (11-03 c6fabe4; + g/ escrows resealed on a words change c770f94) 6c: MLS code removed but the migration pieces; no dead MLS path in page, node or identity.
- Also: old builds' wake-up cost on nodes; the node rebuilds its trees every round (unmeasured — measure, then fix the
  cause); crypto crates' opt-level (with 6c's identity build).

- [x] 11-05 v457 LIVE (fc6ae40; manifest 9d36bde0f28c, read back from B: 200; gates 3/3 v456→v457; release probes 12/13 in
  the chain + k90 re-run PASS after its probe asked again (ceef02d: a single read after a reload proved nothing) = 13/13 on
  this build; delegate refusals on the test nodes during the chain: 0; 1587/1587 findable; identity changed: one move,
  paced). Carries: rounds per space on their inputs, the whole-delegate COST GATE in the build (idle 0 writes, per-event
  writes flat 10→20 accounts, red on each whole-node fallback), delegate writes only into held bags, departed caps,
  pump carry, only the clean space re-keyed, inbox opened on change.
- [x] 11-04 v456 LIVE (3d3e4fd; manifest 97434e5f2923, read back from B: 200; gates 3/3 v455→v456; delegate refusals on the
  test nodes during the chain: 0; release probes 12/13, 199/199 findable; identity changed: one PIN entry, paced by the
  4-per-build lane). EXCEPTION, owner-visible: k68-erase FAILED in the chain — measured: fx's node never listed C (its
  kept roster at w150 named A only), C's join act not delivered from fz to fx in 4 min: row 39 (freenet delivery), which
  v455 has worse (its node answers no history ask). Published for the owner's load error (11-03 14:53, 72 refused).
- [x] 11-03 v455 LIVE (manifest c51f0e411ea3, read back from B: 200; gates 3/3, release probes 11/11, 333/333 findable;
  identity changed: one PIN entry). KEYS SOUND 3–6: removal probes (k87-rot R6) + adopt-before-removal fix; 6c MLS code
  removed with the m/ copies kept (sealed with the last kept MLS epoch, no MLS code); g/ escrows resealed on a words
  change; loader runs only the runtime its manifest names (live v454 "ctx.held is not a function"); app-host handles
  held until released (gate "this step is gone"); a page knows its own space member (k90 "card not read").
- [x] 11-03 v454 LIVE (2d4e6e7; manifest ae60a00b9f49, read back from B: 200): the node works with every page closed
  (door, change-driven rounds, follow by intent) + the 11-01 audit fixes. Gates 3/3, release probes 11/11, 2830/2830
  findable; signer unchanged. Account channel stays ONE per account (per-device feed rejected again, see K8.5 note:
  data belongs to the account; WouldFork is refused-and-retried, no measured failure).
- [x] 10-29 v453 LIVE (241ed95; manifest 1203657bc368; gates 3/3, release probes 8/8, 43/43 findable, delivery
  1499/1507 unrebuildable 0; identity changed: one PIN entry). v452 left the owner's MLS-era device holding a device
  seed its credential does not name (82e94b9a; credential 5a08c2ab) — never placed in the account's tree, every account
  write refused. Fix: the MLS signer's seed FIRST where the member holds MLS state; a minted seed gives way to the
  carried one; the hand-over logs the seed outcome. The replay (k89, v446→v451→v452→v453) did NOT reproduce the
  break — how v452 got the wrong seed is unmeasured; the fix covers the measured END STATE (identity test).
  OWED: the owner unlocks on v453 → read their account (owner-keys) — placed, writes go through.
- [x] 10-29 v452 LIVE (8033e2f; manifest d8e6edfa02b3): keys seal-side rule; gates 3/3, probes 8/8, 222/222 findable.
- OLD SPACES (owner 10-29): Ivvor's New Space is NOT repaired — users make a new space instead (its key holes date
  from the MLS era: Ivvor's own page held 114351403 but not 43825365). New spaces must have no such issue. Craftworks'
  3 waiting operations (owner's device 7388a5ca) are NOT lost ones: `diagnose()` 10-29 — every predecessor on a feed;
  they are built on a stray ROOT (1c58cbc2, by HLt27K) the creator rule (10-19) refuses — an old-era branch, so they
  wait for good. Not a way a new space stalls: each device merges only what the same fixed check admits. The waits now
  say "built on a REFUSED operation" (they said "not held", read as lost).
- VERSIONS (owner 10-29): no semver while this is a beta — the site's version counter only; semver from the first
  stable build (MAJOR = the identity build changes: hand-over + one PIN entry).
- [x] 10-27 v451 — K8.6 6b SPACES OFF MLS LIVE (90cac6c; manifest bb211bf5db0a; gates 3/3 + frames; identity changed:
  one PIN entry). Carries the device-seed hand-over fix for accounts made on v450. NEXT: 6c (MLS code removed).
  - [x] 6c. (11-03 c6fabe4) MLS code removed (delegate requests, dead catch-up, `mls` crate + wasm); KEPT as pre-tree history: seed
        parse, kept epochs, the words walk over `e/` escrows

## 10-23: releases v422–v427 (K8.1 + BeeKEM repairs, all gate 3/3)
- v422 K8.1 members/writers from the list (identity build change: owner re-entered PIN).
- v423 BeeKEM short list merges what the check takes (deferred, never refused).
- v424 view keeps what it shows while a re-read arrives; members.diagnose().
- v425 a space's public tables read by NAME (Craftworks: member view 0 posts → 1; list whole).
- v426 diagnose names a waiting op's predecessors (beekem_op_info).
- v427 from a whole list the tree is the fresh merge; a refused branch dropped, its generations carried as lost.
  Craftworks root cause: the owner's page took HLt27K's stray root before the creator rule; ops b5351265→909f888a→
  f5552791 built on it; generation 104120349 seals the owner's OTHER device (22b6aa9b) catalog. Proven only when
  that device opens v427 (owner asked).
- Open: K8.2 stashed ("K8.2 removal through BeeKEM (untested)"); navigation re-fetch ("read once, held" standard);
  node keys_round has no short-list/rebuild rule yet (page only).

## v454 KNOWN ISSUES — one list, each with its status (owner 10-31: "why the fuck we are not managing all known issue and
## let debt pass through?"). Nothing ships with an OPEN row; every row closes by a fix or by a measurement saying why not.
| # | Issue (measured / found) | Status |
|---|---|---|
| 1 | The current build's account rounds ran for every member on every wake-up: ~1.7 s a minute against its 0.6 s budget, wake-ups skipped, a kick waited 15 min (fz, duty charges logged) | FIXED 530bb35 — rounds on a change to the account's contracts or every 10 wake-ups; 0.25 s/min, 0 skips; k90 PASS |
| 2 | Builds released before 530bb35 still poll every wake-up (their code cannot change); fz with 41 never-retired probe builds starved every build (670 ms a wake-up each) | DESIGNED — only RETIRE (needs the PIN) or UNREGISTER stop an old build waking; an account nobody logs in to never retires. FOUNDATION §3 "Earlier builds on a node": the `build` machine (B1–B6), every walk through it; model test in tools/lifecycle.test.mjs (red with B1's guard removed). Verified by the chain + k91 |
| 3 | Unregister/archive/re-register/park/in-use mechanism (d3efa69, b01e437): not in the design, every later round fixed its damage | REPLACED — the same act now written into the design first and driven by the one `build` machine (row 2), not conditions spread over the walks |
| 4 | My earlier runs UNREGISTERED old builds on the test nodes fx/fz (41 on fz, ~30 on fx): their accounts can no longer be handed over there, the nodes no longer "lived in" | FIXED 10-31 — registered back from the archive: fx 65, fy 65, fz 46, fw 8 (every answer `Registered`) |
| 5 | A login whose account a build did not list in time walked EVERY build with its PIN (k86-mls: tries spent, a build locked) | FIXED (uncommitted) — the PIN goes only to a build that cannot list its accounts, or lists this one; the retire walk gets the account's DID |
| 6 | Publisher sent every piece at once (2,350 → fx's queue full, the node serving nothing 3 min) and took a package as "up" by its hash (pieces missing: 22 of 220 packages on fx) | FIXED d3efa69/b01e437 — 64 PUTs and GETs in flight; "up" only when the node serves every piece |
| 7 | Gate 4b waited 300 s per account on every run (gate86 too) for "epoch 0", which no space has since K8.6 | FIXED b01e437 — waits for the login to retire the old build |
| 8 | Probes decided "logged in" by a button looked for before auth started (k86-mls) | FIXED 530bb35 — by auth, in all probes and the gate |
| 9 | k90 checked the files' re-key when the tables went quiet, before the node's re-key pass | FIXED (uncommitted) — waits for the node's own `files-rekeyed` |
| 10 | k87-three matched a node-trace line left by an earlier run | FIXED d3efa69 — only lines after the page closed |
| 11 | `UpkeepTrace` answered to a client with no app origin (local tools): trace lines readable by anything on the node's socket | DECIDED 11-01 — kept: the probes and node-io read node traces with no app; the trace holds ids, steps and times, no secrets; every node listens on 127.0.0.1 |
| 12 | #68 member→account binding the member cannot erase | FIXED 11-03 — the add carries its binding (every merger binds who it placed); the node answers history asks in its own step; a bag made only by its owner; an unanswered ask asked again. k68-erase (new probe; control FAIL without it) 3/3 PASS back to back, A's page closed |
| 13 | #56 verify the remaining reported breakages after the fixes | DONE 11-03 — saves/inbox refused: the owner node's identity delegate parked by a guest page's 24,600 "who is logged in" asks (fixed: held); reactions: k92-react PASS; file keys: old MLS-era spaces (owner 10-29: not repaired); history blocks: past versions only, current trees read |
| 14 | `node --test tools/lifecycle.test.mjs` never exits (its tests pass; a job timer keeps the process up) — the same with HEAD's lifecycle.js | FIXED — the file ends when its tests have (a job's interval and the journal's retry are page timers); 16 pass, exit 0; a failing test exits 1 |
| 15 | A lifecycle STEP replaced its state's detail: a build's account list lost after any step (k91: kept as "cannot say"), and B1's guard read the step's detail | FIXED — a step keeps its state's detail (`lifecycle.transition`); exact test red on the old code; the model test's oracle keeps its own record |
| 16 | Two login dialogs on one page (`session()` and a guest's login-needed each opened one; only the second was guarded): remove-control-bk | FIXED — one dialog at a time in `dialog()` itself |
| 17 | Seven more probe copies decided "logged in" by the button before auth started (variable `F`, missed by row 8's fix): k86-mls | FIXED — every copy, matched by any variable name; 0 left |
| 18 | The retirement walk asked builds that cannot say whom they hold with the PIN (k91: a wrong try on v446); fz has 35 builds LOCKED by walks | FIXED — B6: it asks only the build moved from and builds naming the account (design, machine guard, model test) |
| 19 | The probes' spray check flagged every wrong try, also where B1 allows one (the FIND walk for an account no build lists) | FIXED — `pinOnListing`: a wrong try counts only on a build that lists (or had kept) accounts not naming the account |
| 20 | A registration / words login waited up to 120 s on the sweep before its reload (remove-control-bk: the page reloaded under its next step) | FIXED — their sweep runs in the background |
| 21 | Probes published the card once, right after registering — refused before the account's tree placed the device (remove-control-bk: "no card yet"); two probes (k86-reg, remove-control-bk) keep their own `until` beside trace.mjs's | FIXED — every probe waits for the card written (11 copies). One `until` (trace.mjs, with every / each / said); the two probes wrap it to null — FIXED 11-01 |
| 22 | A journal write that failed DROPPED its moves (flush took the batch, logged "not kept", gone); a reload with moves owed lost them (gate92-1: 109 moves, A's retirement among them — RETIRED: NONE) | FIXED — a failed batch goes back in front and is tried again (3 s doubling to 30 s); owed moves survive a reload (session storage, kept per account, taken back only by the same account's session); a login waits (≤60 s) for its moves kept. Test red on the old code |
| 23 | Two lifecycle tests checked the MLS-era account table ("a channel answered absent", "its info") and failed since K8.6 changed it — failing on HEAD too, unnoticed because the file never exited | FIXED — rewritten to the K8.6 table (a registration credentials the first device; a words login never creates) |
| 24 | The FIND walk (an account no build lists) registered 35 builds again and asked each the PIN before the account's own, still on the node (gate93-2: A's own build answered late) | FIXED — it asks the builds on the node first (design B1 note + auth); 3/3 gates PASS after, both accounts' retirements in the journal each run |
| 25 | fx (3 days up) stopped completing PUTs: 1,207 "put: attempt timed out" in an hour (fy 43, fz 31, fw 0); the publisher's own PUTs refused there too — every join probe failed (B never placed) | FIXED by restarting fx (same arguments, under the realnet lock); its PUT volume had FALLEN under the new code (6.3k/4.9k an hour vs 11-12k), so not load from it; k88 PASS after |
| 26 | A registration's "Next" left the dialog unchanged once (k88 after fx's restart); the dialog logged nothing | FIXED — measured: the run's tag was `r469` ($RANDOM < 1000), its PIN `r4691` five characters, under the field's 6: the browser refused the submit (no submit reached the handler — the new submit log). run.sh pads the tag to five digits |
| 27 | A lifecycle log line said from → to and the event, never why (a space's keys "refused / unmapped / not placed" for 10 min, nothing said why) | FIXED — each line carries its why |
| 28 | Every walk marked all ~160 builds "in use" (an identity call each) before knowing whether it would ask them: fy took 13,224 page→delegate messages in an hour | FIXED — a build is marked in use only when it will be asked (its state answers, and B1/B6 allow the PIN) |
| 29 | Node PUTs time out under hours of probe load (fx 1,217/h at 18h, 379/h 2.5 h after a restart; fy 666/h at 20h; 0 in the gate hours); not tracked to delegate churn (fx 88 registrations at 19h, 0 timeouts) nor to our PUT volume (fy: 1.4k→3.6k own PUTs during k87's re-sealing) | CLOSED 11-03 — the v454 and v455 chains restarted the nodes before their probes: 11/11 both; the test nodes' 1 GiB cache filled (eviction from 19:00 UTC 11-02, a k87 stall with it) — budget raised to 4 GiB |
| 30 | A page's call to its identity delegate was REFUSED while the delegate was parked with its queue full (freenet: 8 pending, notifications included) — the page heard nothing for 30 s: k87-three's "keeping the rotation begun" on fy, the removal lost (4 refusals in that minute, fy's log) | FIXED — `call` asks again when unanswered (fresh frames, twice more, 2 s / 4 s); never for a PIN-counting request (unlock, provision) |
| 31 | k90 read C's view of the re-key once, 11 s after the node's `files-rekeyed` (C held the new salt and a pending row; the file's row and pieces still on their way) | FIXED — C's view and its read of the bytes waited for, bounded (120 s) |
| 32 | k87-three (release98): fz's account round stopped ("a block of the account's channel is not there") and was tried again only at the 10-wake-up deadline — the removal waited past the probe | FIXED fa0b49b — a stopped round is tried again after 1, 2, 4, then every 8 wake-ups (test `a_stopped_account_round_is_tried_again_backing_off`); release99 to confirm |
| 33 | k90 (release98): B and C never placed in the space's tree — A's page read their cards before they were written and held "no card" for 10 min (`CARD_ASK_AGAIN_MS`); the probe's "tree places A, B and C" passed on `placed:false` rows | FIXED fa0b49b — the page asks again from 15 s, doubling to 10 min (`members::card_due` misses); `directory.card` re-reads a card not decided present; release99 to confirm. CLOSED 11-03: k90 passed in the v454 and v455 chains (8/8 rows); the remaining self-card wait fixed (a page knows its own member) |
| 34 | gate102-1 (v455): Discover board "this step is gone" — the app host kept 4,000 handles and dropped the oldest; a guest's board made 4,000 in 3 min (measured on fx) and lost live ones | FIXED — a handle held until the frame's proxy is collected (FinalizationRegistry → `release`), one id per send (a reused id was released under a later send: measured); 5 min on fx: 0 errors, 283–9,595 held |
| 35 | The Discover board asks `roles.ofPublic` for every post on every redraw: 2,395 calls in 5 min as a guest (15 posts × a redraw every ~2 s on `craftworks:data`), ~48 handles each | FIXED 11-03 — each public space's answer held per app until THAT space's roles change (`where.spaceAnswer`, `pr.onChange`); handles one id per function with counted releases. fx, 2 min idle on Discover Board: 265,000 bridge sends → under 5,000; board draws, 0 errors |
| 36 | Node rounds starved: freenet's duty budget (10 ms/s per delegate) spent in secret-store writes (6–12 ms each, ~40% unchanged) — fx skipped 26–28 wake-ups an hour | FIXED 11-03 — unchanged writes skipped; a run's writes kept once at its end; 0 skipped wake-ups on fx since |
| 37 | A reader that found a bag absent MADE it (empty): an island the writer's item never reached (invite joins, history answers) — measured with freenet built with DEBUG | FIXED 11-03 — a bag made only by its owner; a reader re-reads on a backoff |
| 38 | e1: the space's keys round stalled on a lookup the trace counted but did not name | FIXED 11-04 — cause measured (g1, DEBUG): `door::pump` stopped at 32 copy-answers per call and DROPPED the rest unsent (a device GET never left); now sent/carried, a waiting round gives way once a pass (tests red on both mutants) |
| 39 | fx's accepted PUT of C's inbox never reached fz in x3/z2 with 3 ring connections each (freenet side; trace tmp/upstream-2de64592.txt, not filed) | FIXED 11-04 — cause measured at DEBUG (freenet 0.2.146): a DELEGATE's PutContractRequest is BY DESIGN a local upsert + broadcast to the contract's followers (contract.rs:1758 "stores locally AND … BroadcastStateChange"), not a routed PUT — into a contract its node does not hold it makes a local copy nobody follows. Correct use: a delegate reads a bag through the door (held + subscribed) before writing into it, never writes one it does not hold. k68-erase 6/6 back to back on the release binary. Not a freenet bug (owner 11-04); nothing filed |
| 40 | v456 chain: k68 FAIL once (C's join act not on fx in 4 min); then measured on test nodes: rounds starved under load — GET answers rewrote the round's whole state, the wake-up re-ran rounds, one unread contract / history ask / door due / files round marked the WHOLE node (old idle accounts re-run every pass), a departed writer first asked as current read uncapped | FIXED 11-04 (5b3c9f3…2e349ac on main edfbf1b): an answer writes only itself; rounds run per space on their own inputs' change; the keys round merges only new ops (saved tree); departed caps applied however a feed was asked. Release 1915 on fx/fy AS THEY STAND (no reset): k68-erase 6/6, 0 skips; 5-min rest 0; 15-min idle 0 |
| 41 | k87-three failed in 5 chains incl. fix1 (11-04 10:48): fy's account journal refused ("no generation to write with") from its self-entry into the account tree until the remove timed out; passing runs reach keys-in-step within ~6 s | OPEN — cause unmeasured: fix1 kept page traces only (probes-fix1/k87-three-trace). Since b2933cf every failing probe saves every node's delegate trace + node logs, so its next failure is read, not re-caught |
| 42 | v457 chain (1921): k68 FAIL — the v457 delegate starved after the chain's earlier probes: a removal's clean tree set the files round due for EVERY member's every space; every wake-up re-opened every inbox item ever sent | FIXED 11-04 (3e999d0): only the clean space re-keyed; inbox opened only when its state or the keys tried change. 13-probe chain on the build: 12/13 (k91 harness crash, fixed 8c30004), 0 skips; k91 alone PASS |
| 43 | v459 chain: k87-three FAIL (fz's node never adopted the removal's key); v458's tree fails the same on today's fz — PRE-EXISTING. fz's node had 18–23 members on the identity build; the session ENLISTED at login (no tick), its account round read once at the next wake-up UNFOLLOWED (`door::follows`: 16 most recent by handover tick) — GETs without +sub — the page's handover came ~45 s later; the round begins only on a change to a contract it read, and nothing it read was subscribed: never begun again. Intermittent: needs >16 members on fz's build AND the first round to read before the removal's key log moved (v458 run 2 PASSED: its first round, w3120, read after it). Also k91/k93 FAIL: run.sh fed PARKED_OLD=v458, the SAME identity build as the candidate | FIXED — account_round `woke` begins a round again once its member is followed since it read unfollowed (test `a_round_read_unfollowed_begins_again_once_followed`, fails on e539770); run.sh resolves k91's OLD / k93's MID to a distinct identity build (IDENTITY_OLD, else PARKED_OLD, else the newest built sibling below) |
| 44 | k93 through run.sh with a distinct MID (v458): the unnamed login cannot name X — fw lists 9 accounts under v458 (earlier probes'), and the B7 record is NEVER kept: the app frame is sandboxed without allow-same-origin, `recordHeld`'s localStorage write throws, swallowed (measured on fw). By B1 the PIN then goes nowhere: k93's precondition (X the one listed, or recorded) cannot hold on fw | OPEN — k93 says it as its own check ("the login can name X") and keeps the browser from MID to NEW; B7 needs a record the frame can keep (node-side) — a design decision |

## AUDIT 11-01 — every commit 10-24 → 02ee209 against FOUNDATION + CLAUDE.md (4 reviewers, spot-checked)

Why the release never converged: the design names one door per concern; the code keeps second paths beside it, and
the build checks (read-check, failure-check) match spellings in `packages/*.js` only — Rust, timers, hand caches with a
time, and short reads all pass. Each probe found one bypass; each fix (mine included, fa0b49b) often added another.

| # | Class | Site at HEAD | Design rule it breaks |
|---|---|---|---|
| A1 | clock beside the door | members.js memberRead + rules card_due (CARD_KEEP/ASK_AGAIN/FIRST_AGAIN); conversation.js levelsRead (10 min); items.js pubHeld + where.js spacesHeld (60 s, twice) | R4, R6 |
| A2 | clock beside the door (node) | account_round.rs AGAIN + PASS_AT; keys_round card_due; upkeep EVERY pass | R5 absent-until-listing-changes (`absent_of` exists, unused here) |
| A3 | private retry | identity.js `call` (re-sends grant etc.); lifecycle.js journal owed queue + backoff (re-writes kept moves); auth.js unlock 2 s poll defeating it; identity.js 10 s re-register deadline | §4 one POLICY/attempt; §3 save/job |
| A4 | waits by clock | storage.js write `within(WAIT.ask/answer)` → refused after up to 150 s | R5 nothing decided by a clock |
| B1 | node not subscribed | table.rs follower GETs all `subscribe:false`; notification re-GETs every feed, `new_state` dropped | §3 follow round, R6 push keeps copy |
| B2 | absent forever | catalog entry written before the tail (notePlace) → node `absent_of` keyed by an unchanging listing | R5 "a listing names what is there" |
| B3 | read in case | storage.js gatherOne opens every writer's public table by name; keys.js follows the next MLS epoch log | R5; FOUNDATION :582-588 contradicts :132 |
| C1 | written twice | account-tree rules members.js ↔ account_round.rs (leaf parse, root writers, resolver, escrow derivations); re-key clean gate file-keys.js ↔ rekey_round (they disagree); MLS bridge members.js ↔ account::mls_bridge_open; waiting_why ↔ diagnose; hasTree ↔ items.opens (hasTree can forget a migrated space); devicesEver ↔ devices_step; build-state lists in auth.js ↔ lifecycle table; contract codes delegate ↔ UpkeepCodes | §3(1) one implementation; one owner per fact |
| C2 | two writers race | file salt rotated by page AND node, each its own random salt | one writer per row |
| D1 | short read taken as answer | items.js/roles.js acts-bag `[]` on failure → "not public"; storage.js moveShared/channelAt copy unanswered tails as empty; directory deviceSets `.catch(()=>[])` | ONE READ STATE, R2 |
| D2 | machine outside its table | create guard ignores chState; group machine states never fired, keyStatus a string; keys.js location.reload ×2, members.js busy counter | §1, §3, R3 |
| D3 | symptom patch | retirement-walk pre-check only on one path (find walk still marks every build); seed `DeviceMember{fresh}` mints on lookup; sweep after the 120 s race | §3 build B6, §3(5) |
| E1 | gate passes while broken | read-check scope/patterns; failure-check misses `.catch(e=>…)`; upgrade-gate draw check counts "Could not be read"; k85 "removed reads nothing" passes on ERR; k88 passes on NO SPACE; k90 `rekeyed` `.every` on no file row | gates must be able to fail |
| E2 | grant hole | framed `mailbox` grant exposes mail.send/prune; one click unlocks writes for 2 min | grants call by call |
| F1 | dead / stale | directory.card re-read branch (fa0b49b, never runs); keys.js ~200 lines MLS; previous-version fallback (index.js ~previous, lifecycle `previous`, RELEASE PREVIOUS_SITE); served.js hand-edited vs SDK test; storage `opening` map; WRITES_DECLARED; FOUNDATION stale: follow-round table, :176 group row, :466-488 MLS, :481 account round, :177/:664 turns | reconcile in place |

Order of work: E1 first (the checks must fail on every class above, incl. Rust), then A→D by class, each class
removed onto its existing door in one change, then F1, then the release chain.

### Audit fix progress (11-01)
- [x] E1 checks: read-check/job-check/failure-check fail on every class (59671e7); gates able to fail (b982a70)
- [x] A1 page: cards followed, lists/crawl `ctx.held`, lost-block memo gone (71d8c63)
- [x] Design: FOUNDATION R7 the node's door (measured: freenet 0.2.146 300 ops/min/delegate, 256 subscriptions,
      subscriptions kept across restart; fx k90 595 ops/min, 228 refused, 75 members served)
- [x] N1 node door (193d040, 011ae72): held, subscribed once, within 140 ops/wake-up (freenet answers a refused GET as
      not there); blocks content-addressed with their own backoff and a due wake-up
- [x] N2 (081607d): rounds begin on a change only; account round's change-while-out mark; node card clock gone
- [x] N3 (61d8ce7): 16 most recent members within 30 days followed
- [x] Check fix (7dc2f2a): the committed tree failed its own job-check (statement.js); ratchet fails on growth only
- [x] A3 (cc9f3f0): identity.call + journal on fault.attempt; journal rows named at queue time (partial-failure dupes,
      mutation-checked); login's 60 s poll gone; lifecycle.test exited 0 with a failure — counts its own now
- [x] A4 (0bcd01c): app-settings / items.get / space.find / roles / storage decide / fork wait: no clock decides a read;
      fault.attempt marks what it reported (double reports); wiki-flow test stub missing audience since 10-21
- [x] E2 (695b33f): mailbox granted to all 13 framed apps via frame helpers → only Form; gesture credit ≤16 writes
- [x] D2 reloads (2075412): data key rotation → auth.restart (the session's one reload)
- [x] C2 (7d97c90): one next salt from the writing generation's secret (page and node made random ones)
- [x] D1 (fff753d): moveShared/channelAt/acts-bag/devicesEver — a read not decided is not empty
- [x] B2 (9502ea5): a listed table not there retried on the door's backoff before decided absent
- [x] D3 + hasTree (43b5a13): reach checks the pin guard before marking; owed sweep survives reload; hasTree from every writer
- [x] B3 (8727479): MLS logs read unfollowed; public tables by name only where named; build.sh parses every package
- [x] C1 part (91b4d9a): account sealing keys derived once (rules)
- [x] D2 (d6791fa): create guard needs channel absent; group machine moved HELD/NOT_HELD; MLS states gone
- [x] F1 part (03948d0): the carried previous version gone
- [x] Node check #1 (build 7dc2f2a): k90 FAIL — node never took B out (refused the removal: its list still had B);
      offline repro by routing follow tests through the door → door kept its copy after the node's own writes (34d6de0);
      B2 (listed feed decided absent) also in that build. Trace now shows door's real GETs (bce799b).
- [x] Node checks #2–#5 → fixes/reverts through 2d4e6e7; run 5: k88/k90/k87-three PASS
- [x] 5aacbeb identity register by answer; group.idle no self-wait. dafd37f stale turn/MLS text. e8ed0c2 trace ring.
      bda6e78 MLS bridge rule one. 3a52f38 diagnose reads merge_all. 8a27e5b codes one source. 70e330a account_inputs one.
      2c715ed one probe until. loader/sdk/served.js: one documented local change (race all), kept by
      tools/sdk-racing-parts.sh; its source is the external SDK repo — DECIDED.
- Left (was): members busy counter; identity 10 s re-register deadline; storage write within() waits; C1 rest (account
  tree rules page/node, mls bridge, waiting_why/diagnose, UpkeepCodes); F1 rest (keys.js MLS dead code, served.js,
  WRITES_DECLARED, storage opening map, stale FOUNDATION :466-488 MLS and turns :177/:664); node trace cost; rows 11, 21
- [ ] B2 absent keyed on a listing written after the make; B3 reads in case; C*/D*/E2/F1 per the audit table
- [x] 11-26 v459 LIVE (18e7977; manifest 5e5246fd18e3; gates 3/3 v458→v459 with fx/fy failed=0 park=0; probes 14/15 in the
  chain + k68 3/3 on the candidate; 116/116 findable; test-node refusals 0). Fixes: the member from the NEWEST build
  holding it (B8) and no build naming the account swept before retirement (B9) — the owner's 11-06 login took the
  member from retired AD1L28 and unregistered gZHr (k93 reproduces on v458, passes on v459); late keys reopen tables
  (sealNewest / rekey lost wakeups, keys told at once; k94); a kicked member's write never vanishes (raw() keeps rows
  as last read, a merged write ends placed or refused; k88 5/5); k87-three: a round read unfollowed runs again once
  followed (identity build changed: one PIN entry); NO BROWSER STORE — the app frame is sandboxed (measured 11-25):
  v458's B7 held-build record and login LAST never stuck; removed, the login names its account from the newest
  listing build or a pick; build.sh refuses any store use; run.sh gives probes distinct earlier identity builds.
  OPEN (measured, pre-existing): k68-erase intermittent (5/30 since 11-04) — A's identity delegate skips wake-ups
  (duty budget spent) after a wake-up opened 9 history-asks, so a newcomer's history ask waits past the probe.
  NEXT: history-ask cost; then freenet 0.2.165 test (stdlib unchanged; check #6188 origins, #6298 ContractQueueFull,
  streamed-PUT loss that kept us on 0.2.146); then delegate-to-delegate handover (#6335/#6340).
- [x] 11-06 v458 LIVE (2ce7fe3; manifest c45a872abe4f; gates 3/3 v457→v458 each with fx/fy failed=0 park=0; probes 13/13;
  711/711 findable; test-node refusals 0). Commits: a99bc18 login asks the recorded build; 3dd4321 page asks joined,
  took() on change, journal step once; 4abc5ed listing after make, listed-absent decided once; 8344889 node devices by
  the card mark; c757b04 page devices by the mark + page cost gate in build.sh; cbc6a53 write awaits its listing (k86-mls),
  devices contract + card mark together (remove-control-bk); 9d44c49 every devices write through devicesPut, a device
  relists itself; 2ce7fe3 one rotation at a time (tables moved twice in every k85-two since v457) + k85-two reload race.
  OPEN: absent decisions restart per build (≥15 GETs once per release on the owner node); relisting heal not run live.
  NEXT: read the owner node log after their next login (PIN→in time, refusals, parks).
- [x] 11-06 v458 — LOGIN STALL after the first login on v457 (owner node log 11-05 10:40–11:17 UTC, page trace).
  Measured: PIN→logged in 84 s (136.4→220.1 s); 200 earlier builds walked one ask each (44.8 s); after login the
  identity delegate parked 11× in 15 min (PARK_WORK_BUDGET, unresolved network ops) and the node refused 65 page
  requests (queue full); 5,188 identity requests 10:40–10:59. Page loops: storage `page()` re-asked open ranges
  (late answer → onChange → identical asks stacked); group check of 0cce26 re-ran every 3 s unchanged; journal
  moves-20261105 written to step 237. Delegate: listed public tables not there (≥15 for the owner) retried 6× on
  the backoff, each a 60–75 s not-found park. A page reload at 11:17:36 cleared the page's backlog (refusals 65→4).
  Fixes (3 parallel worktrees): (1) catalog notes a table only after it is made; a listed table NOT THERE decided
  absent at once; (2) one in-flight page ask per range, group check on input change, journal skips identical moves;
  (3) login asks the build recorded as holding the account. Then: page-side cost gate, gates 3/3, probes, a
  measured first login after upgrade on fx (<10 s PIN→in, 0 refusals, 0 parks).

## v460 — LIVE 2026-11-28 (manifest 32cbf7307cfb, tree 3a5501f)
Gates 3/3, probes 16/16, owner node serves 32cbf7307cfb. Since v459:
- 61a7bf5 identity holds a table key once asked (idle key asks 914→0)
- 4e92d8c page reads first (not-there GETs 16→0); 6d5cd47 door reads never dropped
- 0a40900 history burst bounded (inbox once per wake-up, ANSWERS_A_WAKEUP=3)
- a484be4 own key change never dropped; c433937 saved tree = ops no feed holds; 7146921 tail UPDATE ≠ step held; b13cd0e waiting op re-merged
- 21c74d7 a node-made re-key is read back by another node (maker's own page could not read local-only pieces on 0.2.146)
- 2cfae1b the admitting round answers the newcomer's history ask (k68 1/3 fail → 5/5)
- 3a5501f a removal is one key change: put-out member writes no key op; a round naming an unread account reconciles nothing (k90 ~1/3 fail → 5/5)
Open: owner-node log after their login; fx wake-up gaps; ~4 min concurrent key-change delay; 98 signing asks; freenet 0.2.165 two-node propagation (unknown cause); delegate→delegate handover (#6335/#6340). Disk 99% (16 GiB free).

## v461 — LIVE 2026-11-28 (manifest 7126e9967563, tree 5c94fb9)
Gates 3/3, probes 16/16 first run, owner node serves 7126e9967563. Since v460:
- ebe2789 with a page open the delegate makes no network read; the page reads and hands state back (owner login: 4×75 s parks, 3 refusals → offline owner-shape gate 27 → 0 delegate reads)
- 45a8208 an account no build lists is "missing", never a wrong PIN; upgrade gate uses only its own run's accounts
- 16e4c01 an empty/short read never clears the writing mark; the page sends the mark from its tree, no cached copy
- 05cfdaf a self-entering member asks its history in the same step; b1789d6 gate polls the DM on both builds
- 48b0a7d login dialog fits the screen (accounts list scrolls)
- 5c94fb9 gate waits for the page after a reload
NEXT (owner 11-28): finish G2c — ONE implementation of gathering + completeness + key decisions, on the node; the page asks and shows. Every page decision path in members.js/keys.js listed and folded. Then the Blog.

## v462 — LIVE 2026-11-28 (manifest 6f354ec13b80, tree 9c4a8f7)
Gates 3/3, probes 16/16 (k93 PASS), owner node serves 6f354ec13b80. Since v461:
- 23b506c a page is open while it asks (door/page = wake-up of the last page request), not by its mandate alone; first reads on their own 30 s job. Owner v461 log: page open, delegate judged it closed → 4 GETs parked ×2, 14 refusals. Owner-shape gate (page open, mandate late): 60 parkable ops → 0; control page away 60.
- 9c4a8f7 gate: A writes to B only once A reads B's card with its inbox (reload lost the card publish).
NEXT: owner-node log after their login on v462; then G2c (one implementation of key decisions, on the node).

## G2c — ONE IMPLEMENTATION OF KEY DECISIONS, ON THE NODE (started 11-28; plan .claude/g2c-plan.md: 63 paths, 48 page / 15 node)
Rule (owner, repeated): one implementation; the node decides, the page asks and shows. Each phase released before the next removes a page path.
- [x] 1 (v463 LIVE 11-29, manifest dc7b6f242b07, 726e262+6cdabf4; gates 3/3, probes 16/16; sim 1000 seeds × 6 scenarios 0 violations, all invariants enforced) the picture: delegate/src/picture.rs builds a space's inputs once; deciding calls take a whole-picture proof (short = does not compile); sim harness (sim_tests.rs, 200 seeds, 4 invariants + negative control)
- [x] 2 (v464 LIVE 11-29, manifest bc507535e78e, 7d583da; gates 3/3, probes 16/16; sim 1000 seeds × 10 scenarios 0 violations; neg control caught in all 10) (MUST also cover, found in phase 1: node flushes its own pub-keyops (no Code::Block today — 32 pending → refused); heads rule waits on the lowest member's node; negative control now catches only kick+device-out — strengthen) node gains the page-only decisions (root/self-enter + history ask, heads, account saved tree, republish, departed, oversized ops) + Request::Decide
- [x] 3a (v465 LIVE 11-30, manifest 450c02352622, e5c00fe = 16c3391+81eec94+6b53227+e5c00fe; gates 3/3, probes 15/16 — k87-three FAIL measured as freenet 0.2.146 dropping fz as subscriber of fy's pins (fy: BROADCAST_NO_TARGETS ×7 after accepting fz's SUBSCRIBE), not ours; upstream report awaits owner's say) write path + mark via Decide; identity refuses page EpochWrite
- [x] v466 LIVE 12-13, manifest 585c6b1660c5, seed-carry 230c9c6; gates 3/3, probes 16/16, owner node serves it. Contents: distributed background work (re-key shares + takeover, history first responder), duty pacing calibrated, free work inside page requests, per-run journal segments, removal takeover by evidence, standing re-check every 3 wake-ups, REKEY_MS 15 min (owner 12-11), history ask names asker device, probe ids never repeat. Open: residual fx/fy skips after re-key work; recovered owner-alone server once; known-space re-ask ×20/load. Next: 3e, 4 (group-check lock), 5, Blog.
- [x] 3b (live in v466) space reconcile deleted from the page (check, syncNow, reconcileNow, follow triggers, 10-min job; bridge rows by measurement)
- [x] 3c (live in v466) history asks/answers/re-asks deleted from the page
- [x] 3d (live in v466) account tree off the page; words-login escrow into identity
- [ ] v467 NOT RELEASED 12-20 (release107 at 3535822 = 1aa0c34 + k-circles probe; live stays v466 585c6b1660c5). Gates 3/3 (gate108-1..3, failed=0 park=0 cap=0); probes107: k68-erase FAIL, k93-newest-member FAIL, the rest PASS (k-circles 146 s). k68: fx's page-close burst at w204 (49 GETs, "46 read(s) held for the duty budget") left the balance at the floor (w205–w207 "held … 3080/3087/3051 ms, floor 3100"); the placing round's key-log reads (9f881a32, accaa078) were held, the round "stalled … drop" at w207, and C was added at w211, 9 min 11 s after the join (limit 5 min). k93: NEW's first read of the space's tables catalog (by name, member 1f55ffe9), which MID wrote on fw 85 s before, was answered "asked, not there" 11 ms after login, and the probe's one read was "MISSING" (v466 probes106: unanswered for 30 s, then 1 row). Skips since 12:39: fz 2 (14:47:02, 14:48:53, candidate G5X4K4T8), others 0; WASM timeouts 0. NEXT: fix both, then rerun the chain.
- [x] k-circles release probe (3535822): A follows B → B's node writes follower + cred-followers, A's node holds credin-followers (same token), B's circle `added` A; unfollow takes all three back. 2/2 before the chain (follower 120/35 s, held 90/25 s, removed 65/5 s) + 1/1 in probes107.
- [ ] 3e re-key, departed writes, key status off the page
- [ ] 4 lock: page wasm decision bindings removed; group-check bans them (mutant control)
- [ ] 5 FOUNDATION/progress in place, release, owner-node log after login

## 2026-12-24 history kept past a key change and a loss (branch only: not merged, not released)
v467's health after login: the history of two spaces' `messages` not kept, a block of each "not on the network".
- [x] Old trees found under their own key (`\0root-found`; `ROOT_LOG` unchanged: v467 pages read it, and drop the new row
      when they flush — those roots are then taken to be under the current key, as before). Roots logged before this carry
      no key: until they age out (7 days) one from before a key change is still looked for in the wrong place.
- [x] An old root rebuilt from its logged parity; a leaf or node from its group in that tree.
- [x] KEEP: a lost old block passed over and counted (`lost`, `unkeyed`, `expired` in its record), the rest kept; roots
      past the retention not kept. A refused save's report carries the fault's own words (`said`).
- [x] Tests: `cargo test -p craftworks-core --lib`, `cargo test -p craftworks-data --features history`,
      `node --test tools/storage-history.test.mjs`. The identity delegate's build is byte-identical (no PIN).
- [ ] Private nodes: a table written, its epoch moved, its history read and kept on another node.
- Not shown: that a key change is what happened to the two live blocks. The refused save of `x0cce…-about`: cause unknown.

## 2026-12-27 tags made useful (branch only: not merged, not released; page only, no PIN)
onlyabrak: tags are to post, blog and board what categories are to media; the front pages "more dynamic with filter and customizable".
- [x] A tag in any script (`normalTags`: vowel signs, emoji, c++, c#), the catalog `tag`, the #words of a text.
- [x] `tags`: suggestions, chips and rows on Board and Blog, one's own in order, Follow, tags in search.
- [x] Tests: `node --test tools/tags.test.mjs tools/catalog.test.mjs`; probe `k144-tags`.
- Not done: a followed tag's old items ranked by all their votes (Hot, Best rank what was read); hiding a tag.
