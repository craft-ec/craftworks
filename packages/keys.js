// KEYS, a capability: the account's DEVICES and their keys on this node (K8.6) — WHO the account's devices are is its
// devices LIST (credentials on the key log's current key); each generation of the account's TREE (`members.account`)
// is where its table keys come from — the tree is its NODE's (G2c 3d: the page asks and shows). The identity delegate
// keeps this device's member seed and each epoch's secret, and gives table keys to granted sites.
//
// - After a registration or a words login (`auth.onJoined`, while the words are in hand): the tree's generations are
//   opened from their escrows (`g/`) by the identity, and this device's CREDENTIAL written — the node's tree places it.
// - Whenever the page opens: the devices list is read (`ready`); a device removed forgets everything.
// - A removal elsewhere rotated the data key: adopted by the node (`adoptData` asks it); one begun here: finished.
// THE PRE-TREE HISTORY (an account's MLS epochs, K8.6 6c — no MLS code here): the epoch secrets the identity keeps,
// and the words walk over the channel's escrow chain (`e/<epoch>`, each commit's escrowed next secret) when the words
// change. A device from before the tree carries the credential its saved MLS state names into the devices list once.
// Only the account's home site runs it (the delegate keeps the member for the home site only).
//
//   const keys = await ctx.require("keys");
//   await keys.ready()        // { epoch, members, me } once current; null if not the home site or no devices list yet
export async function start(ctx) {
  const auth = await ctx.require("auth");
  const storage = await ctx.require("storage");
  // THE ACCOUNT'S GROUP on this device moves only through its lifecycle (FOUNDATION.md §3: `account`): made only by a
  // registration on a channel answered absent, joined only by walking a channel read with its group info.
  const life = await ctx.require("lifecycle");
  const { Fault, attempt } = await ctx.require("fault");
  const ME = "me";
  const lifeIs = s => life.state("account", ME).s === s;
  // The account's keys here at last: a session that was KEYLESS is open.
  life.on("account", (_, to) => to === "MEMBER" && life.state("session", ME).s === "OPEN_KEYLESS" && life.transition("session", ME, "open", { keys: "arrived" }));
  // The space whose group this is (the account): its channel's name.
  const space = await ctx.require("space");
  const CHANNEL = space.tables.channel;
  // The pre-tree history's commits, each in its MLS epoch's own log (the `ordering` capability's `tail`).
  const ordering = await ctx.require("ordering");
  const { core, glue } = await ctx.require("node");
  const idlogCode = await ctx.require("idlog-wasm");
  // The account's key log, as the core read it.
  const keyLog = async did => {
    if (!(await auth.identity.readKeyLog(did))) throw new Error("the account's key log is not on the network");
    return core.idlog_state(idlogCode, did);
  };
  const hexOf = (await ctx.require("node")).hex;
  const bytes = (await ctx.require("node")).bytes;
  const escrowKey = e => `e/${String(e).padStart(12, "0")}`;
  const parse = e => JSON.parse(e);

  let status = null; // the group as this page holds it
  const watchers = []; // told the group's status whenever it changes (`membership` gossips its members from it)
  const told = st => {
    for (const f of watchers) Promise.resolve(f(st)).catch(e => ctx.log("account keys", { what: e?.message ?? String(e) }));
  };
  let busy = Promise.resolve();

  // THE ACCOUNT's PRE-TREE HISTORY (K8.6 6c — no MLS code): each MLS epoch's log (`c/`, its own tail under a key from
  // the epoch's secret) holds the commit that moved the group FROM that epoch, with the next epoch's secret in ESCROW
  // (`next`, sealed to the words). What the words walk over when they change (below); nothing commits to it any more.
  // (READ, NOT FOLLOWED: a contract nobody will change — §2 R5.)
  const epochLog = secret => ordering.open({ type: "tail", table: CHANNEL, prefix: "c/", owner: glue.epoch_log_public(secret), sealWith: undefined, follow: false });
  // The commit that moved the account's group FROM epoch e: its epoch log's first entry.
  const commitFrom = async (e, secret) => (await epochLog(secret)).from(e)[0]?.entry ?? null;

  // ENROLLED with the words (K8.6 — no MLS group made or joined): a REGISTRATION or a WORDS LOGIN opens every generation
  // of the account's tree from its escrow (a words login), then writes THIS DEVICE's CREDENTIAL — its node key and its
  // member in the tree (the seed its delegate keeps), signed by the key log's current owner key — into the account's
  // devices contract. The tree then places it: the maker of the root (a registration), a placed device's node, or its
  // own node entering it by itself (the account's round — G2c 3d).
  auth.onJoined(({ entropy, did, node, fresh }) =>
    (busy = busy.then(async () => {
      // Only the home site keeps this device's member: anywhere else, nothing to do.
      const home = await auth.identity.deviceMember(crypto.getRandomValues(new Uint8Array(32))).catch(e => ({ refused: e?.message ?? String(e) }));
      if (!home?.deviceMember) return;
      life.transition("account", ME, "login", { fresh: !!fresh });
      try {
        await enroll({ entropy, did, node, fresh, seed: bytes(home.deviceMember.seed) });
      } catch (e) {
        if (COMING.some(lifeIs)) life.transition("account", ME, "fail", { why: String(e?.message ?? e).slice(0, 120) });
        throw e;
      }
    })));
  async function enroll({ entropy, did, node, fresh, seed }) {
    const channel = await storage.table(CHANNEL);
    // The CHANNEL as the NETWORK has it (a words login: its escrows), read to a decision first — for a words login read
    // again for up to a minute while it still shows nothing.
    let chState = (await channel.decided?.())?.s ?? "unknown";
    // (A REGISTRATION makes the account's group only on a channel answered ABSENT — R1, the `create` guard: not decided
    // yet, read again — the one table's tries — before it is judged.)
    if (fresh && chState !== "absent" && chState !== "present")
      chState = await ctx.optional("keys: the channel decided", attempt(
        "account keys",
        "reading whether the account's channel is there",
        async n => {
          if (n) await ctx.background("keys: channel.reread", channel.reread?.());
          const s = (await channel.decided?.())?.s;
          if (s !== "absent" && s !== "present") throw new Fault("not-yet", "the account's key channel not decided yet", { d: { state: s ?? "unknown" } });
          return s;
        },
        { policy: { "not-yet": { tries: 7, report: "never" } } },
      ), () => chState);
    if (!fresh && !channel.rows().length)
      await ctx.optional("keys: attempt", attempt(
        "account keys",
        "reading the account's key channel",
        async n => {
          if (n) await ctx.background("keys: channel.reread", channel.reread?.());
          if (!channel.rows().length) throw new Fault("not-yet", "the account's key channel still empty", { d: { state: channel.state?.s ?? chState } });
        },
        { policy: { "not-yet": { tries: 7, report: "never" } } },
      ), () => null);
    life.transition("account", ME, fresh ? "create" : "walk", { fresh: !!fresh, channel: chState });
    // THE ACCOUNT TREE's GENERATIONS FROM THE WORDS (K8.5): every escrow in the channel (`g/<n>`, sealed to the
    // account's encryption key) — BEFORE the walk, so every table a device sealed with a generation reads here at once
    // (fx 10-26: a second device joined by MLS held only epoch 0, and the account's directory, resealed with the tree's
    // generation, did not read: "tables: not saved"). OPENED AND HELD BY THE IDENTITY (G2c 3d — this page opened each
    // and held it with its own `EpochHold`): the rows as read and the words' encryption seed handed over.
    if (!fresh) {
      const escrows = channel.rows().filter(r => r.key.startsWith("g/") && r.value && Number.isInteger(Number(r.key.slice(2)))).map(r => [Number(r.key.slice(2)), r.value]);
      const n = escrows.length ? await auth.identity.accountEscrowsOpen(glue.CraftworksCore.account_words_enc(entropy), escrows) : 0;
      if (n) (ctx.log("account keys", { what: `${n} generation(s) of the account's tree recovered from their escrows (opened by the identity)` }), dispatchEvent(new CustomEvent("craftworks:keys")));
    }
    // THIS DEVICE's CREDENTIAL, signed with the words.
    if (!fresh) life.transition("account", ME, "join", { channel: chState });
    await keyLog(did);
    const member = (await ctx.require("members")).deviceMember(seed);
    const cred = core.device_credential(idlogCode, did, entropy, typeof node === "string" ? bytes(node) : node, bytes(String(member)));
    // (Its devices contract, and the card's mark that lists it — `directory.devicesPut`, the one door.)
    await (await ctx.require("directory")).devicesPut(did, [cred], { mine: cred });
    readyShared = null;
    dispatchEvent(new CustomEvent("craftworks:devices"));
    life.transition("account", ME, fresh ? "made" : "joined", { member: String(member).slice(0, 12) });
    ctx.log("account keys", { what: `this device's credential written (member ${String(member).slice(0, 12)}…): the account's tree places it` });
    ctx.background("keys: ctx.require", ctx.require("index").then(ix => ix.health({ k: "account-recovery", s: "", e: 0, why: `${fresh ? "registered" : "credentialed"}: member ${String(member).slice(0, 12)}`, d: { fresh: !!fresh, channelRows: channel.rows().length } })));
    // PLACED by the account's tree (after this turn of the queue): its NODE asked (G2c 3d — the round places it, or a
    // placed device's node adds it).
    setTimeout(() => auth.identity.decide().catch(e => ctx.failed("account keys", e, `placing this device: ${e.message}`)));
    if (!fresh) dispatchEvent(new CustomEvent("craftworks:keys"));
    // Every account has a CARD from the start (its inbox, its devices).
    setTimeout(() => ctx.require("directory").then(d => d.publish()).catch(e => ctx.failed("account keys", e, `the card: ${e.message}`)));
  }

  // NEW WORDS: every escrow sealed again for them (the old words open nothing after the change), and from now on escrows
  // are sealed for them.
  auth.identity.onWordsChanged(({ old, fresh }) =>
    (busy = busy.then(async () => {
      const home = await auth.identity.mlsLoad();
      if (home.refused) return;
      const channel = await storage.table(CHANNEL);
      // (The account's own seal — `account::escrow_open`/`escrow_seal` through the core: no MLS code, K8.6 6c.)
      const reseal = hex => hexOf(glue.CraftworksCore.account_escrow_reseal(old, fresh, bytes(hex), crypto.getRandomValues(new Uint8Array(32))));
      const openEscrow = hex => glue.CraftworksCore.account_escrow_open(old, bytes(hex));
      const rows = channel.rows().filter(x => x.key.startsWith("e/"));
      // The walk starts from the first escrow AS IT WAS (sealed for the old words) — read before it is sealed again —
      // at the channel's START (a repaired account: the epoch the walk of a words login begins at, `walk`).
      let e = Math.max(0, Number(channel.rows().find(x => x.key === "start")?.value ?? 0) || 0);
      const first = rows.find(x => x.key === escrowKey(e))?.value;
      for (const row of rows) await channel.put(row.key, reseal(row.value));
      // And every epoch log's escrowed next secret, walking with the old words.
      let n = rows.length;
      let secret = first ? openEscrow(first) : null;
      while (secret) {
        const entry = await commitFrom(e, secret);
        if (!entry) break;
        const c = parse(entry);
        // RESEALED IN PLACE: the row the entry was read from (`rules::ordering`: `c/<e>~<tag>`) — 10-15: this wrote a
        // bare `c/<e>`, which no reader takes, so the escrow stayed sealed for the old words.
        const log = await storage.log(CHANNEL, glue.epoch_log_public(secret));
        const rowKey = log.rows().find(x => x.value === entry && x.key.startsWith(glue.ordering_position_prefix("c/", e)))?.key;
        if (!rowKey) throw new Error(`epoch ${e}'s commit row not found to reseal`);
        await log.put(rowKey, JSON.stringify({ ...c, next: reseal(c.next) }));
        secret = openEscrow(c.next);
        e += 1;
        n += 1;
      }
      // And the account TREE's generation escrows (`g/<n>`): what a words login recovers the tree's generations from
      // (above). One that does not open with the old words was sealed for the new ones already (written after the change).
      for (const row of channel.rows().filter(x => x.key.startsWith("g/") && x.value)) {
        let again = null;
        try {
          again = reseal(row.value);
        } catch {
          continue;
        }
        await channel.put(row.key, again);
        n += 1;
      }
      ctx.log("account keys", { what: `${n} escrow(s) sealed again for the new words` });
    })));

  // THE ACCOUNT ON ITS TREE (K8.6 — no MLS group): WHO ITS DEVICES ARE is the DEVICES LIST (credentials on the key
  // log's CURRENT key: `account_devices_now`); this device is the account's when its node holds one, and WRITES for it
  // once the account's tree places it (`writable`). REMOVED: its node held a credential once and holds none on the
  // current key (the key rotated without it) — it forgets everything. Only the home site holds this device's member
  // (`deviceMember` refuses elsewhere). `epoch`: the key log's `seq` (it moves with every removal).
  const devicesCode = await ctx.require("devices-wasm");
  const COMING = ["CONFIRMING_CHANNEL", "WALKING", "JOINING", "CREATING"];
  // (Its devices contract read ONLY where its card's mark lists it, or this page put it — `directory.devicesRead`, the
  // node's rule; else the card names them. 11-06: read on every check, mark or not, a contract nobody made was a GET
  // the node searched for 60 s each time.)
  async function devicesNow(didB) {
    const d = await (await ctx.require("directory")).devicesRead(didB);
    if (!d) return null;
    const r = core.account_devices_now(devicesCode, idlogCode, didB, d.creds, d.marked);
    return r ? JSON.parse(r) : null;
  }
  // READY, SHARED: one check, every read waiting on it, until the devices list changes (`craftworks:keys`, a login).
  let readyShared = null;
  let toldAs = "";
  let followed = null;
  const carried = new Set(); // nodes whose MLS group's credentials were carried into the devices list (once a page)
  const healed = new Set(); // nodes this page listed again from their own credential (once a page)
  const kept = new Set(); // credentials (hex) this page had its identity keep
  function ready() {
    if (readyShared) return readyShared;
    const p = (busy = busy.then(async () => {
      const s = await auth.check.strict();
      if (!s) return null;
      const home = await auth.identity.deviceMember(crypto.getRandomValues(new Uint8Array(32))).catch(e => ({ refused: e?.message ?? String(e) }));
      if (!home?.deviceMember) return null; // not the home site
      // READ AGAIN when the account's devices change (another device credentialed or removed: its card moves) — fx/fy
      // 10-27, a device added after this page read the list was never a writer here, and its rows were never merged.
      if (followed !== s.did) {
        followed = s.did;
        ctx.background("keys: devices followed", ctx.require("directory").then(d => d.onDevices(s.did, () => ((readyShared = null), ctx.background("keys: devices changed", ready())))));
      }
      const d = await devicesNow(s.didBytes);
      if (!d) return null; // the devices list not read here yet: asked again on the next read
      const node = String(s.member).toLowerCase();
      let me = d.devices.findIndex(x => x.node === node);
      // ITS OWN CREDENTIAL HELD, ITS CARD NOT LISTING IT (11-06): the card unmarked, or its devices contract without
      // this device — a mark that never landed (a page closed between the contract's put and the mark), or an account
      // from before every make marked it. The device KNOWS it is credentialed: its identity keeps its own credential
      // (`deviceCred`), so it lists itself again through the one door (`directory.devicesPut`: the contract, then the
      // card's mark) — never a read of an unmarked devices contract "in case". Once a page.
      if (me < 0 && !healed.has(node)) {
        healed.add(node);
        const own = await ctx.optional("keys: this device's credential", auth.identity.deviceCred(), () => null);
        if (own) {
          await (await ctx.require("directory")).devicesPut(s.didBytes, [bytes(own)]);
          ctx.log("account keys", { what: "this device's own credential not on its account's card: listed again (its devices contract and the card's mark)" });
          const again = await devicesNow(s.didBytes);
          if (again) (d.devices = again.devices), (d.seq = again.seq), (me = d.devices.findIndex(x => x.node === node));
        }
      }
      // A DEVICE FROM BEFORE THE TREE: its credential is in its saved MLS state (made at its join), maybe never put in
      // the devices contract (fx/fy 10-27, a v446 device: no credential there, so never current, never placed) — carried
      // there once (the contract counts only those on the current key). Read from the state with no MLS code (K8.6 6c:
      // `identity::mls_credential`); each such device carries its own.
      const mlsState = me < 0 && !carried.has(node) ? await ctx.optional("keys: the saved MLS state", auth.identity.mlsLoad(), () => null) : null;
      if (mlsState?.mlsState) {
        carried.add(node);
        const cred = glue.CraftworksCore.mls_state_credential(bytes(mlsState.mlsState));
        if (cred) {
          await (await ctx.require("directory")).devicesPut(s.didBytes, [cred], { mine: cred });
          ctx.log("account keys", { what: "this device's credential from before the account's tree carried into its devices list" });
          const again = await devicesNow(s.didBytes);
          if (again) (d.devices = again.devices), (d.seq = again.seq), (me = d.devices.findIndex(x => x.node === node));
        }
      }
      if (me < 0) {
        const ever = [...core.account_devices_ever(devicesCode, idlogCode, s.didBytes)].map(x => String(x).toLowerCase());
        // A ROTATION BEGUN HERE (`DataPending`): the list on the key log's new key is being written by this very device —
        // its own credential among those it reissues — so its absence there is the write not read back yet, never a
        // removal: nothing forgotten, the list read again on the next read (live k87-three on 2375: fy, removing fx,
        // read the devices "stale" right after its key log rotated, judged itself removed and forgot everything).
        if (ever.includes(node)) {
          const pending = await ctx.optional("keys: a rotation begun here", auth.identity.dataPendingRead(), () => null);
          if (pending?.data) {
            ctx.log("account keys", { what: "this device not on its devices list's new key yet — its own rotation is being written: read again" });
            return null;
          }
          return forget();
        }
        // Not credentialed here (yet): the session KEYLESS — said, never left looking logged in.
        if (!COMING.some(lifeIs) && life.state("session", ME).s !== "OPEN_KEYLESS") life.transition("session", ME, "keyless", { why: "this device holds no credential of the account" });
        return null;
      }
      if (!COMING.some(lifeIs) && !lifeIs("MEMBER")) life.transition("account", ME, "loaded", { epoch: d.seq });
      // (Its own credential, as the devices list has it, KEPT by its identity once a page — what the heal above lists it
      // by: a device credentialed before its identity kept one has it from here on.)
      if (!kept.has(d.devices[me].cred)) {
        kept.add(d.devices[me].cred);
        ctx.background("keys: this device's credential kept", auth.identity.deviceCredKeep(bytes(d.devices[me].cred)));
      }
      status = { epoch: d.seq, me, members: d.devices.map((x, index) => ({ index, key: x.node, member: x.member, cred: x.cred })), removed: false };
      // THE DATA KEY ROTATED (K8.7: a removal elsewhere): this device stays — its new seed from the account's channel,
      // sealed with a generation of the tree it reaches (in the background: the tree read first). Until then the old
      // key reads what it always read and writes nowhere anyone reads.
      // (Its outcome always SAID: a quiet kind — not yet, slow — is otherwise dropped unseen, 10-28: a resume that never
      // finished left no line.)
      if (s.data && d.data && String(s.data).toLowerCase() !== String(d.data).toLowerCase())
        ctx.background("keys: the new data key", movedOn(d.since ?? d.seq, d.data).catch(e => (ctx.log("account keys", { what: `the new data key not taken yet: ${e?.message ?? e}` }), Promise.reject(e))));
      const as = JSON.stringify(status);
      if (as !== toldAs) (toldAs = as), told(status);
      return status;
    }));
    readyShared = p;
    // A null ("not here yet") is never kept as the answer: the next read asks again (as a space's group's, below).
    ctx.optional("keys: p.then", p.then(s => !s && readyShared === p && (readyShared = null)), () => readyShared === p && (readyShared = null));
    return p;
  }
  addEventListener("craftworks:devices", () => (readyShared = null));

  // WRITES FOR THE ACCOUNT — its card, its acts, its entries into spaces — only from a device whose
  // session is OPEN and whose account group is a MEMBER (FOUNDATION.md §3: a KEYLESS session writes none of them; on
  // 10-12 one re-put the card's key packages and asked members to welcome it again, which dropped the original devices).
  // `writable()`: true, or why not.
  async function writable() {
    if (!(await auth.check())) return "nobody is logged in";
    await ctx.optional("keys: ready", ready(), () => null);
    const a = life.state("account", ME).s;
    const s = life.state("session", ME).s;
    if (a !== "MEMBER" || s === "OPEN_KEYLESS") return `the account's keys are not held on this device (account ${a}, session ${s})`;
    // PLACED by the account's tree (K8.6): a device credentialed but not yet placed reads, and writes nothing — as its
    // NODE says (G2c 3d: `Decided.placed`; asked — the account's round run in the request — only while it has not said
    // so, as the page's own tree was synced only while it did not place it).
    const tree = await ctx.optional("keys: the account's tree", ctx.require("members").then(m => m.account()), () => null);
    if (tree && !tree.placed()) await ctx.optional("keys: the account's tree asked", tree.reconcile(), () => null);
    if (!tree?.placed()) return `this device is not yet placed in the account's tree${tree?.said()?.why ? ` (${tree.said().why.slice(0, 120)})` : ""}`;
    return true;
  }
  async function mustWrite(what) {
    const ok = await writable();
    if (ok === true) return;
    const a = life.state("account", ME).s;
    const coming = ["CONFIRMING_CHANNEL", "WALKING", "JOINING", "CREATING"].includes(a);
    throw new Fault(coming ? "not-yet" : "refused", `${what}: not written, the account's keys not held here`, { message: `${what}: not written — ${ok}`, d: { account: a, session: life.state("session", ME).s } });
  }

  // REMOVED: the group says this node is out of the account. It FORGETS its member at once — key, PIN, grants, the
  // group's state and every epoch's secret — so a lost or stolen node that comes online again gives nothing away,
  // and the app starts again logged out. The account is untouched: the recovery words bring the node back.
  async function forget() {
    life.transition("account", ME, "removed", {});
    life.transition("session", ME, "removed", {});
    storage.refuse("this node was removed from your account: it cannot change it");
    const r = await auth.identity.forget().catch(e => ({ refused: e?.message ?? String(e) }));
    ctx.log("account keys", { what: r.loggedOut ? "this node was removed from the account: it has forgotten everything it held" : `this node was removed, and could not forget: ${r.refused ?? JSON.stringify(r)}` });
    status = { removed: true, members: [], epoch: status?.epoch ?? 0 };
    if (r.loggedOut) {
      await (await ctx.require("theme")).ask(null, { text: "This node was removed from your account, so it has forgotten your account's keys. To use it again, log in with your recovery words.", ok: "Log out" });
      await auth.logout();
    }
    return status;
  }

  // THE KEY LOG NAMES ANOTHER DATA KEY: a rotation THIS device began and did not finish (its pending seed is the head's:
  // finished now), else one elsewhere — adopted.
  async function movedOn(seq, headData) {
    const p = await ctx.optional("keys: a rotation begun here", auth.identity.dataPendingRead(), () => null);
    if (p?.data && glue.data_public(bytes(p.data)) === String(headData).toLowerCase()) {
      ctx.log("account keys", { what: `a rotation begun here (key log ${p.seq}) not finished: finishing it` });
      return rotateData(p.seq, bytes(p.data));
    }
    return adoptData(seq, headData);
  }
  // A ROTATED DATA KEY (K8.7) adopted by a device that stays: its NODE opens the seed the key log's `seq` names from the
  // channel and keeps it (the account's round — G2c 3d: this page opened it from its own tree, `openData`); this page
  // ASKS it (`decide`) and, once the identity holds the head's key, the session starts again on it (`auth.restart`).
  // Once a page at a time; said when it cannot yet.
  let adopting = null;
  function adoptData(seq, headData) {
    return (adopting ??= (async () => {
      const said = await auth.identity.decide();
      const now = (await auth.identity.who())?.unlocked?.data;
      if (String(now ?? "").toLowerCase() !== String(headData).toLowerCase()) {
        ctx.log("account keys", { what: `the account's data key moved (key log ${seq}): not kept here yet — its node: ${String(said?.why ?? "nothing said").slice(0, 160)}` });
        return false;
      }
      ctx.log("account keys", { what: `the account's new data key kept by its node (key log ${seq}): the session starts again on it` });
      await auth.restart(`the account's data key moved (key log ${seq})`);
      return true;
    })().finally(() => (adopting = null)));
  }

  // THE DATA KEY ROTATED HERE (K8.7: this page removed a device, the key log's new event naming `seed`'s key): the new
  // seed sealed for the devices that STAY (`k/<seq>`, the tree's generation made by the removal's key change); every
  // table the old key addressed READ, the new seed KEPT, the tables WRITTEN at their new addresses; then the page loads
  // again on the new key. A removed device keeps the old key: what it writes there nobody reads.
  // ONE ROTATION AT A TIME on a page (as `adoptData`): the key log's check and the removal both finish it — measured
  // 11-06 (k85-two, every run since v457): two at once each moved the account's tables.
  let rotating = null;
  function rotateData(seq, seed) {
    return (rotating ??= rotateDataNow(seq, seed).finally(() => (rotating = null)));
  }
  async function rotateDataNow(seq, seed) {
    const step = what => ctx.log("account keys", { what: `rotation (key log ${seq}): ${what}` });
    // THE REMOVED DEVICE OUT OF THE TREE FIRST (10-28 review: a page stopped after the key log, before the tree's
    // removal, resumed and sealed the new seed with a generation the removed device still reached): its NODE takes it
    // out — the remover's node stays on the old channel while this rotation is pending (G2c 3d) — and nothing is
    // sealed while its tree places a device the list no longer holds (`Decided.placed`, the node's stray gate).
    step("the account's tree asked of its node");
    const me = await auth.check.strict();
    const log = await keyLog(me.didBytes);
    // (Asked again a few times — its removal written, a staying device added, the round that reads them back says so —
    // before the rotation is left for the next load, `movedOn`. The node's gate: its tree places EXACTLY the devices
    // list — its answer to a move of no rows says whether it would seal the seed now.)
    await attempt(
      "account keys",
      "the account's tree placing exactly the devices that stay",
      async () => {
        const said = await auth.identity.decide();
        const c = said?.placed ? await auth.identity.accountChannelClean([], seq, seed, log) : { rows: [], why: said?.why };
        if (!c.rows?.length) throw new Fault("not-yet", "the account's tree does not place exactly the devices that stay yet", { message: `the account's tree does not place exactly the devices that stay yet: the new key not sealed (asked again) — ${String(c.why ?? "").slice(0, 160)}` });
      },
      { policy: { "not-yet": { tries: 10, report: "never" } } },
    );
    // (Written under the new key BEFORE it is kept — the identity signs with a rotation's pending key — so `DataKeep` is
    // the one commit: a page stopped before it does all of this again on its next load, each step the same. The channel
    // goes CLEANED by the node — what the remover vouches for, the new seed sealed in it for the devices that stay:
    // `identity.accountChannelClean`.)
    step("the tables moving to the new key");
    const move = await storage.moveShared();
    const moved = await move.write(glue.data_public(seed), seq, async rows => {
      const c = await auth.identity.accountChannelClean(rows, seq, seed, log);
      if (!c.rows?.length) throw new Error(`the account's channel not moved yet: ${c.why || "its node said nothing"} (asked again)`);
      return c.rows;
    });
    step(`${moved} table(s) moved: the new key kept`);
    const r = await auth.identity.dataKeep(seed);
    if (!r?.unlocked) throw new Error(`the identity would not keep the new data key: ${r?.refused ?? JSON.stringify(r)}`);
    ctx.log("account keys", { what: `the account's data key rotated (key log ${seq}): its new seed sealed for the devices that stay; ${moved} table(s) moved to the new key (${move.tables.join(", ")})` });
    await auth.restart(`the account's data key rotated (key log ${seq})`);
  }

  // REMOVE a node (lost, stolen, retired), after `membership` rotated the key log with the words and credentialed the
  // devices that stay (K8.6 — no MLS commit): the devices list read again (it no longer holds the removed one), and the
  // account's tree takes it out with one key change — its NODE's round (G2c 3d) — so it reads nothing written after.
  // (Through the DELETE machine: a device removed is gone from the account's tree.)
  const remove = index => life.deleting("device", `account#${index}`, () => removeNow(index));
  async function removeNow(index) {
    const before = await ready();
    if (!before) throw new Error("the account's keys are not held on this site");
    const gone = before.members.find(m => m.index === index);
    readyShared = null;
    dispatchEvent(new CustomEvent("craftworks:devices"));
    // (Read again a few times: the list on the new key is this device's own write, read back in a moment.)
    const st = await attempt(
      "account keys",
      "the account's devices after the removal",
      async () => {
        readyShared = null;
        const r = await ready();
        if (!r) throw new Fault("not-yet", "the account's devices not read after the removal yet");
        return r;
      },
      { policy: { "not-yet": { tries: 10, report: "never" } } },
    ).catch(() => null);
    if (!st) throw new Error("the account's devices did not read after the removal");
    // (Its NODE takes it out of the account's tree — G2c 3d: asked here, its round run in the request.)
    const said = await auth.identity.decide();
    ctx.log("account keys", { what: `a node removed (${String(gone?.key ?? "?").slice(0, 12)}…): key log at ${st.epoch}, ${st.members.length} node(s); the account's tree: ${String(said?.why ?? "asked").slice(0, 160)}` });
    // (The card and the account's tables move with the data key next — `rotateData` — and the page loads again: no
    // card written here under the old key meanwhile, 10-28 review.)
    return st;
  }

  // How many epochs are in escrow for the words.
  // Every epoch is escrowed: the first from the channel, each later one with the commit that made it.
  async function escrowed() {
    const st = await ctx.optional("keys: ready", ready(), () => null);
    return st && !st.removed ? st.epoch + 1 : 0;
  }

  // Once the account's keys are ready here: its CARD is current — its inbox and its devices' credentials.
  const cardReady = () =>
    ctx
      .require("directory")
      .then(async d => {
        const me = await space.account.strict();
        if (me) await d.publish(); // writes only what is missing or changed: the inbox, the devices' credentials
        // …and THIS ACCOUNT's MEMBER for groups (`members.me`: written when it changed — after a rotation, the new one
        // at the card's new address, at once: 10-29 live, waiting for the first space to load, every space stayed
        // unwritable until it did — its old member still placed, its new one on no card).
        if (me) await (await ctx.require("members")).me();
      })
      .catch(e => ctx.failed("account keys", e, `the card: ${e.message}`));
  const start = () =>
    ready()
      .then(st => st && !st.removed && setTimeout(cardReady))
      .catch(e => ctx.log("account keys", { what: e?.message ?? String(e) }));
  start();
  addEventListener("craftworks:auth", e => {
    if (!e.detail) status = null;
    else start();
  });

  // THIS DEVICE's ACCOUNT-TREE MEMBER SEED (K8.6): kept by the identity — its MLS signer's where it has one (the key its
  // credential names), else one drawn here once.
  const deviceSeed = async () => {
    const r = await auth.identity.deviceMember(crypto.getRandomValues(new Uint8Array(32)));
    if (!r?.deviceMember) throw new Error(`this device has no member in the account's tree: ${r?.refused ?? JSON.stringify(r)}`);
    return bytes(r.deviceMember.seed);
  };
  return { deviceSeed, rotateData, ready: ctx.total("keys.ready", () => null, ready), writable, mustWrite, remove, escrowed: ctx.total("keys.escrowed", () => null, escrowed), onChange: f => watchers.push(f) };
}
