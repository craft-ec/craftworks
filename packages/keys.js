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
// and the words walk over the channel's escrow chain (`e/<epoch>`, each commit's escrowed next secret) at a words login
// (`preTree`) and when the words change. A device from before the tree carries the credential its saved MLS state names into the devices list once.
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
      const home = await auth.identity.deviceMember(joinSeed ?? crypto.getRandomValues(new Uint8Array(32)), { now: true }).catch(e => ({ refused: e?.message ?? String(e) }));
      if (!home?.deviceMember) return;
      life.transition("account", ME, "login", { fresh: !!fresh });
      try {
        return await enroll({ entropy, did, node, fresh, seed: bytes(home.deviceMember.seed) });
      } catch (e) {
        if (COMING.some(lifeIs)) life.transition("account", ME, "fail", { why: String(e?.message ?? e).slice(0, 120) });
        throw e;
      }
    })));
  async function credentialOf({ entropy, did, node, seed }) {
    await keyLog(did);
    const member = (await ctx.require("members")).deviceMember(seed);
    return { member, cred: core.device_credential(idlogCode, did, entropy, typeof node === "string" ? bytes(node) : node, bytes(String(member))) };
  }
  // WHAT ONLY THE WORDS GIVE GOES WITH THE LOGIN ITSELF (12-29: a page closed within seconds of a words login had written
  // no credential yet, and the words were gone with it: logged in, on no account, for good): asked right behind it
  // (`identity.provision`'s `also`), no answer waited for — this device's member seed; its CREDENTIAL, by which the next
  // page lists it (`listAgain`); and the words' encryption seed, with which its own rounds open the account's escrows.
  // (`joinSeed`: the one seed this login gives for its member, `onJoined`'s ask below too: a node takes asks sent together
  // in any order, and keeps the first seed it is given — another one there made the credential name a member nobody holds.)
  let joinSeed = null;
  auth.onJoining(async ({ entropy, did, node, fresh }) => {
    const seed = (joinSeed = crypto.getRandomValues(new Uint8Array(32))), enc = fresh ? null : glue.CraftworksCore.account_words_enc(entropy);
    const { cred } = await credentialOf({ entropy, did, node, seed });
    const id = auth.identity;
    return () => ctx.background("keys: kept with the login", Promise.all([id.deviceMember(seed, { now: true }), id.deviceCredKeep(cred, { now: true }), enc && id.accountEscrowsOpen(enc, [])]));
  });
  async function enroll({ entropy, did, node, fresh, seed }) {
    // (KEPT AGAIN FIRST, before anything is read: what went with the login itself — `onJoining` — may have been refused.)
    const { cred, member } = await credentialOf({ entropy, did, node, seed });
    await auth.identity.deviceCredKeep(cred, { now: true });
    // THE CHANNEL's TREE LOST (blocks found nowhere; 12-27, live): this device is ENROLLED ALL THE SAME, without the keys
    // kept there. Its credential is what another device of the account places it by, once the channel is back (`copies`);
    // ended here instead, it had none, and nothing could ever finish it. The person is told (`login`, `account-keys`).
    let lost = null;
    const channel = await storage.table(CHANNEL).catch(e => {
      if (fresh || e?.kind === "sealed") throw e;
      lost = String(e?.message ?? e).slice(0, 160);
      ctx.log("account keys", { what: `the account's key channel cannot be read, this device is added without its keys: ${lost}` });
      return { rows: () => [], state: { s: "unknown" } };
    });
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
    if (!fresh && !lost && !channel.rows().length)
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
    // (A NEW ACCOUNT's inbox and the list of who vouches for it, made before anything asks for them.)
    if (fresh) ctx.background("keys: a new account's lists", ctx.require("index").then(i => i.makeAccount(glue.did_of(did), did)));
    // THE ACCOUNT TREE's GENERATIONS FROM THE WORDS (K8.5): every escrow in the channel (`g/<n>`, sealed to the
    // account's encryption key) — BEFORE the walk, so every table a device sealed with a generation reads here at once
    // (fx 10-26: a second device joined by MLS held only epoch 0, and the account's directory, resealed with the tree's
    // generation, did not read: "tables: not saved"). OPENED AND HELD BY THE IDENTITY (G2c 3d — this page opened each
    // and held it with its own `EpochHold`): the rows as read and the words' encryption seed handed over.
    if (!fresh) {
      const escrows = channel.rows().filter(r => r.key.startsWith("g/") && r.value && Number.isInteger(Number(r.key.slice(2)))).map(r => [Number(r.key.slice(2)), r.value]);
      // (NONE THERE: handed over all the same — the identity opens them itself once the channel is back.)
      const n = await auth.identity.accountEscrowsOpen(glue.CraftworksCore.account_words_enc(entropy), escrows);
      if (n) (ctx.log("account keys", { what: `${n} generation(s) of the account's tree recovered from their escrows (opened by the identity)` }), dispatchEvent(new CustomEvent("craftworks:keys")));
    }
    // …AND THE EPOCHS FROM BEFORE THE TREE (12-26, live: an account last used on v441 logged in with its words and listed
    // no space — its own tables are sealed with MLS epochs, `e/` in the channel, and 9be36177 had left them unopened).
    if (!fresh && !lost) {
      const old = await ctx.optional("keys: the epochs before the tree", preTree(entropy, channel), () => null);
      if (old?.epochs.length) {
        // (Not kept: the login goes on as before — said, never a login that stops here.)
        const n = await ctx.optional("keys: the epochs before the tree kept", auth.identity.accountEpochsKeep(old.epochs), () => null);
        ctx.log("account keys", { what: `${old.epochs.length} epoch(s) from before the account's tree opened with the words, ${n ?? "none kept: its identity did not answer"}${n == null ? "" : " new here"}; the walk ended: ${old.stop}` });
      }
    }
    // THIS DEVICE LISTED, by its credential.
    if (!fresh) life.transition("account", ME, "join", { channel: chState });
    // (Its devices contract, and the card's mark that lists it — `directory.devicesPut`, the one door.)
    await (await ctx.require("directory")).devicesPut(did, [cred], { mine: cred });
    readyShared = null;
    dispatchEvent(new CustomEvent("craftworks:devices"));
    life.transition("account", ME, fresh ? "made" : "joined", { member: String(member).slice(0, 12) });
    ctx.log("account keys", { what: `this device's credential written (member ${String(member).slice(0, 12)}…): the account's tree places it` });
    ctx.background("keys: health", ctx.require("health").then(h => h.report({ k: "account-recovery", s: "", e: 0, why: `${fresh ? "registered" : "credentialed"}: member ${String(member).slice(0, 12)}`, d: { fresh: !!fresh, channelRows: channel.rows().length, ...(lost ? { lost } : {}) } })));
    // PLACED by the account's tree (after this turn of the queue): its NODE asked (G2c 3d — the round places it, or a
    // placed device's node adds it).
    setTimeout(() => auth.identity.decide().catch(e => ctx.failed("account keys", e, `placing this device: ${e.message}`)));
    if (!fresh) dispatchEvent(new CustomEvent("craftworks:keys"));
    // Every account has a CARD from the start (its inbox, its devices).
    setTimeout(() => ctx.require("directory").then(d => d.publish()).catch(e => ctx.failed("account keys", e, `the card: ${e.message}`)));
    return { keysLost: lost };
  }

  // THE EPOCHS FROM BEFORE THE ACCOUNT's TREE, with the words: from the channel's START, each epoch's secret from its
  // escrow, then its log's commit, which carries the next one's. An account made on the tree has none: nothing is read.
  // `{ epochs: [[epoch, secretHex]…], stop }`, as far as the logs were read — one that broke off is said, never thrown away.
  async function preTree(entropy, channel) {
    const openEscrow = hex => glue.CraftworksCore.account_escrow_open(entropy, bytes(hex));
    const epochs = [];
    let e = Math.max(0, Number(channel.rows().find(x => x.key === "start")?.value ?? 0) || 0);
    const first = channel.rows().find(x => x.key === escrowKey(e))?.value;
    if (!first) return { epochs, stop: "none in the channel" };
    try {
      for (let secret = openEscrow(first); ; e += 1) {
        epochs.push([e, hexOf(secret)]);
        const log = await storage.log(CHANNEL, glue.epoch_log_public(secret), { follow: false });
        // (Every epoch's maker made its log: one with no row is not read yet — asked again before it ends the walk.)
        await ctx.optional("keys: an epoch's log", attempt("account keys", "reading an epoch's log", async n => {
          if (n) await ctx.background("keys: log.reread", log.reread?.());
          if (!log.rows().length) throw new Fault("not-yet", "an epoch's log still empty", { d: { epoch: e } });
        }, { policy: { "not-yet": { tries: 3, wait: () => 5000, report: "never" } } }), () => null);
        const entry = await commitFrom(e, secret);
        if (!entry) return { epochs, stop: log.rows().length ? `epoch ${e} is the newest` : `epoch ${e}'s log not read` };
        const { next } = parse(entry);
        if (!next) return { epochs, stop: `epoch ${e}'s commit carries no next secret` };
        secret = openEscrow(next);
      }
    } catch (x) {
      return { epochs, stop: `epoch ${e}: ${x?.message ?? x}` };
    }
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
  // THE CREDENTIAL KEPT HERE, of this device's MEMBER: another's (a login cut between its two asks: the seed refused, the
  // credential kept) would list a member nobody holds, never placed.
  async function ownCred(seed) {
    const cred = await auth.identity.deviceCred();
    return cred && cred.toLowerCase().includes((await ctx.require("members")).deviceMember(bytes(seed))) ? cred : null;
  }
  // ITS OWN CREDENTIAL HELD, ITS CARD NOT LISTING IT (11-06): a login whose page was closed before it was written
  // (`enroll` keeps it first), the card unmarked, or its devices contract without this device — a mark that never landed,
  // or an account from before every make marked it. The device KNOWS it is credentialed: its identity keeps its own
  // credential (`deviceCred`), so it lists itself again through the one door (`directory.devicesPut`: the contract, then
  // the card's mark) — never a read of an unmarked devices contract "in case". Once a page. → whether it did.
  async function listAgain(s, node, seed) {
    if (healed.has(node)) return false;
    healed.add(node);
    // (Not answered: asked again on the next read.)
    const own = await ctx.optional("keys: this device's credential", ownCred(seed), () => (healed.delete(node), null));
    if (!own) return false;
    await (await ctx.require("directory")).devicesPut(s.didBytes, [bytes(own)]);
    ctx.log("account keys", { what: "this device's own credential not on its account's card: listed again (its devices contract and the card's mark)" });
    return true;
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
      const node = String(s.member).toLowerCase();
      // (NONE READ: not read here yet, asked again on the next read — or never made, by a registration cut short.)
      const d = (await devicesNow(s.didBytes)) ?? ((await listAgain(s, node, home.deviceMember.seed)) ? await devicesNow(s.didBytes) : null);
      if (!d) return null;
      let me = d.devices.findIndex(x => x.node === node);
      if (me < 0 && (await listAgain(s, node, home.deviceMember.seed))) {
        const again = await devicesNow(s.didBytes);
        if (again) (d.devices = again.devices), (d.seq = again.seq), (me = d.devices.findIndex(x => x.node === node));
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
        if (!COMING.some(lifeIs) && life.state("session", ME).s !== "OPEN_KEYLESS") life.transition("session", ME, "keyless", { why: NOT_LISTED });
        return null;
      }
      if (!COMING.some(lifeIs) && !lifeIs("MEMBER")) life.transition("account", ME, "loaded", { epoch: d.seq });
      // (Its own credential, as the devices list has it, KEPT by its identity once a page — what the heal above lists it
      // by: a device credentialed before its identity kept one has it from here on.)
      if (!kept.has(d.devices[me].cred)) {
        kept.add(d.devices[me].cred);
        ctx.background("keys: this device's credential kept", auth.identity.deviceCredKeep(bytes(d.devices[me].cred), { later: true }));
      }
      status = { epoch: d.seq, me, members: d.devices.map((x, index) => ({ index, key: x.node, member: x.member, cred: x.cred })), removed: false };
      // THE DATA KEY ROTATED (K8.7: a removal elsewhere): this device stays — its new seed from the account's channel,
      // sealed with a generation of the tree it reaches (in the background: the tree read first). Until then the old
      // key reads what it always read and writes nowhere anyone reads.
      // (Its outcome always SAID: a quiet kind — not yet, slow — is otherwise dropped unseen, 10-28: a resume that never
      // finished left no line.)
      if (s.data && d.data && String(s.data).toLowerCase() !== String(d.data).toLowerCase())
        ctx.background("keys: the new data key", adoptUntil(d.since ?? d.seq, d.data).catch(e => (ctx.log("account keys", { what: `the new data key not taken yet: ${e?.message ?? e}` }), Promise.reject(e))));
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
  // WAITING FOR THEM, SAID in the header (12-27, live: 16 minutes, 12 saves refused, no word why): this device not on the
  // account at all, or its channel lost.
  const awaiting = (why, how) => {
    const s = life.state("account-keys", ME).s;
    if (why ? s === "READY" : s !== "READY") life.transition("account-keys", ME, why ? how : "ready", why ? { why: String(why).slice(0, 160) } : {});
  };
  const LOST = /channel is not there/;
  const NOT_LISTED = "this device holds no credential of the account";
  const keyless = () => life.state("session", ME).s === "OPEN_KEYLESS";
  async function writable() {
    if (!(await auth.check())) return "nobody is logged in";
    await ctx.optional("keys: ready", ready(), () => null);
    const a = life.state("account", ME).s;
    const s = life.state("session", ME).s;
    if (s === "OPEN_KEYLESS") awaiting(NOT_LISTED, "unlisted");
    if (a !== "MEMBER" || s === "OPEN_KEYLESS") return `the account's keys are not held on this device (account ${a}, session ${s})`;
    // PLACED by the account's tree (K8.6): a device credentialed but not yet placed reads, and writes nothing — as its
    // NODE says (G2c 3d: `Decided.placed`; asked — the account's round run in the request — only while it has not said
    // so, as the page's own tree was synced only while it did not place it).
    const tree = await ctx.optional("keys: the account's tree", ctx.require("members").then(m => m.account()), () => null);
    if (tree && !tree.placed()) await ctx.optional("keys: the account's tree asked", tree.reconcile(), () => null);
    const why = tree?.said()?.why ?? "";
    awaiting(!tree?.placed() && LOST.test(why) ? why : null, "lost");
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
      auth.identity.keysMoved(null);
      ctx.log("account keys", { what: `the account's new data key kept by its node (key log ${seq}): the session starts again on it` });
      await auth.restart(`the account's data key moved (key log ${seq})`);
      return true;
    })().finally(() => (adopting = null)));
  }

  // THE DATA KEY ROTATED HERE (K8.7: this page removed a device, the key log's new event naming `seed`'s key): the
  // account's tables move to the new key BY ITS NODE (G2c 4a — `account_round::move_shared`: read under the old key,
  // written under the new, the new seed sealed for the devices that stay, the key kept once every write is taken and
  // carried); this page only ASKS (`adoptData`: its `Decide` runs the round) until its identity holds the head's key,
  // then starts again on it. Not finished in time: said, and the next read of the key log asks again.
  // (ASKED UNTIL KEPT, one loop a page — whichever began it: the removing page's `rotated`, or `ready` on any load that
  // finds the key log on another key. Live k87-resume on 46f07a8 + the follow fix, 12-14: the page reopened after a
  // removal asked once at its first read — "not kept here yet" — its node kept the key 70 s later, and the page wrote on
  // the old key until the probe's end, every card and directory write refused NotThisKey.)
  let adoptLoop = null;
  const adoptUntil = (seq, head) =>
    (adoptLoop ??= attempt(
      "account keys",
      "the account's tables moved to the new key by its node",
      async () => {
        if (!(await adoptData(seq, head))) throw new Fault("not-yet", "the account's tables not moved to the new key yet", { message: `the account's tables not moved to the new key yet (key log ${seq}): asked of its node again` });
      },
      { policy: { "not-yet": { tries: 30, report: "never" } } },
    ).finally(() => (adoptLoop = null)));
  const rotated = (seq, seed) => adoptUntil(seq, glue.data_public(seed));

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
    );
    // (Its NODE takes it out of the account's tree — G2c 3d: asked here, its round run in the request.)
    const said = await auth.identity.decide();
    ctx.log("account keys", { what: `a node removed (${String(gone?.key ?? "?").slice(0, 12)}…): key log at ${st.epoch}, ${st.members.length} node(s); the account's tree: ${String(said?.why ?? "asked").slice(0, 160)}` });
    // (The card and the account's tables move with the data key next — by its NODE, `rotated` — and the page loads
    // again: no card written here under the old key meanwhile, 10-28 review.)
    return st;
  }

  // How many epochs are in escrow for the words.
  // Every epoch is escrowed: the first from the channel, each later one with the commit that made it.
  async function escrowed() {
    const st = await ctx.optional("keys: ready", ready(), () => null);
    return st && !st.removed ? st.epoch + 1 : 0;
  }

  // A REGISTRATION CUT SHORT, its device's credential never kept: the account has no card (answered, not silence).
  async function neverMade() {
    const me = await space.account.strict();
    if (!me?.shared || (await ownCred(await deviceSeed()))) return false;
    return (await (await storage.publicTail("card", me.shared)).decided?.())?.s === "absent";
  }
  async function notListed() {
    awaiting(NOT_LISTED, "unlisted");
    const out = await (await ctx.require("theme")).ask(null, { text: "This device was not fully added to your account, so your spaces can't open here. This can happen when the page is closed right after logging in. Log out, then log in again with your recovery words.", ok: "Log out" });
    // (Listed while it was read — another page of this node, or a slow answer: nothing to log out for.)
    if (out && !(await ready())) await auth.logout();
  }
  // Once the account's keys are ready here: its CARD is current — its inbox and its devices' credentials.
  const cardReady = () =>
    ctx
      .require("directory")
      .then(async d => {
        const me = await space.account.strict();
        if (me) await d.publish(); // writes only what is missing or changed: the inbox, the devices' credentials
        // (THIS ACCOUNT's MEMBER for groups is its NODE's to write — after a rotation too, at the card's new address —
        // in the round that reads the card without it: G2c 3c/3d.4, `account_round::own_member`.)
      })
      .catch(e => ctx.failed("account keys", e, `the card: ${e.message}`));
  const start = () =>
    ready()
      .then(async st => {
        if (st) return void (!st.removed && setTimeout(cardReady));
        // ON NO ACCOUNT, and nothing kept here to list it by (a login cut short before 12-29): SAID, once a second look
        // 15 s later finds it so too — only the words mend it.
        if (await auth.check()) setTimeout(() => ctx.background("keys: this device not listed", ready().then(async x => !x && (keyless() || (await neverMade())) && notListed())), 15000);
      })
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
  return { deviceSeed, rotated, ready: ctx.total("keys.ready", () => null, ready), writable, mustWrite, remove, escrowed: ctx.total("keys.escrowed", () => null, escrowed), onChange: f => watchers.push(f) };
}
