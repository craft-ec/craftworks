// SPACE, a capability: the SHAPE of an object with members — a group chat, a server and its channels, a community, a
// company, and YOUR ACCOUNT, the first. It defines what a space IS, once; the capabilities that apply to spaces take
// one: `membership` (who belongs), `keys` (its MLS group: epochs, escrow), `ordering` (its logs), `storage` (its
// members' feeds and tables), and later `roles`, `governance`, `administration`, `moderation`, `access`, `index`.
// A group chat, a Discord server, a Facebook group or a subreddit is a space CONFIGURED: its access, how one joins,
// its roles, its content and what indexes it.
//
// A space is:
// - `id`: what names it (your account: its DID).
// - `governance`: the root that admits members — whose signature makes a credential count (your account: the owner
//   keys of its key log, `{ kind: "key-log" }`).
// - `self`: the writer key its feeds are written under here — this device's (a DID is a space's member; each of its
//   devices writes its own feed on its behalf, and the DID's card says which devices are its: `directory.devices`);
//   `shared`: the space's shared key (your account: its data key — its directory and its channel).
// - `tables`: the names of its own tables — `catalog` (each writer's tables), `members` (credentials and removals,
//   gossiped), `channel` (its group's pointer and commits). Named once, by the identity (its rules name them too).
//
// A SERVER (the first space made by people, Discord's): made by one person, who owns it (`governance: { kind: "owner",
// owner: <DID>, nonce }`). Its id PROVES its owner: the id is sha-256 of the owner and a nonce drawn at making, so no
// member can claim another (`space.owner(sp)`: the owner, if the id proves it). Its group is its members' nodes; its tables are named `x<first 12 hex of its id>-<name>`. The spaces
// a person belongs to are listed in their account's table `spaces` (`<id>` → `{ kind, name, owner, at }`).
//
//   const space = await ctx.require("space");
//   const account = await space.account()   // the logged-in account as a space, or null
//   await space.mine()                      // the spaces this person belongs to
//   await space.create("server", name)      // a new server: made here, listed in the account
//   space.tableOf(sp, "channels")           // a space's own table's name
//   space.channel(server, id, name)         // a CHANNEL: a sub-space of the server
//   space.board(sp)                         // its BOARD: posts beside its messages (same members and roles)
//   await space.owner(sp)                   // its owner's DID, if its id proves it (else null)
//   await space.leave(sp)                   // out of this person's list (on every device of the account)
//   await space.left()                      // the ids taken off that list (a Set)
//   space.shown(sp)                         // how it is shown: `name#abc123` (names are not unique)
//
// A CHANNEL is a SUB-SPACE: it has a `parent` and inherits what it does not set itself. A channel that inherits the
// server's access has no group of its own — its group, scope and keys are the server's, and its messages are its own
// table in the server. (A channel that narrows access — private, a moderators' room — gets its own members and group:
// with roles.)
// How a space is SHOWN, everywhere: its name and the start of its id — `Makers#30fe18` (names are not unique; the id
// is), as people are (`pat#8r4orC`).
const shown = sp => `${String(sp?.name ?? "").trim() || "space"}#${String(sp?.id ?? "").slice(0, 6)}`;
// A space's TABLE names, and its BOARD (the room its posts are in).
const tableOf = (sp, name) => `x${sp.id.slice(0, 12)}-${name}`;
function board(sp, { pub = false, outside = false } = {}) {
  const name = pub || outside ? "pub-board" : "board";
  return Object.freeze({ kind: "board", id: `${sp.id}/${name}`, name: sp.name, parent: sp, inherits: true, messages: tableOf(sp, name), scope: sp, outside });
}
// IN AN APP's FRAME (FOUNDATION §3, "THE FRAME RUNTIME"): the same pure helpers beside the host's proxy.
// A GROUP (a person's circle, a channel's readers — `groups`): a space of its own, never listed as one.
const isGroup = sp => !!(sp?.circle || sp?.group);
// SHARED (a space, not the person's own): a pure check — in a frame too, never a proxied call (10-30, a person's Drive:
// through the proxy it was a Promise, always true, so their own drive read as the space `null`).
const shared = sp => !!sp && sp.kind !== "account";
// MADE BY `did` (its owner; a channel's: its space's) — a pure check, a frame helper too (10-30: through the proxy a
// Promise, always true — every circle "made by me" in Form, Vote and Wiki).
const madeBy = (sp, did) => !!did && (sp?.parent ?? sp)?.governance?.owner === did;
export function frame() {
  return { shown, tableOf, board, isGroup, shared, madeBy };
}

export async function start(ctx) {
  const { Fault } = await ctx.require("fault");
  const auth = await ctx.require("auth");
  const { glue } = await ctx.require("node");
  const tables = Object.freeze(JSON.parse(glue.account_tables()));

  const SPACES = "spaces";
  const hex = (await ctx.require("node")).hex;
  const bytes = (await ctx.require("node")).bytes;
  // A space's own table: the identity's rule for names is 1–32 of a–z 0–9 - _.

  // WHO is here: the logged-in person's id, or null for a GUEST (a public page opened by anyone). The one way every
  // package asks — never `account().id` (a guest has no account).
  const me = async () => (await account())?.id ?? null;
  // A GUEST asked to do what needs someone logged in (write, send, make): the ONE refusal, and what is thrown. Asked by
  // the person (a click or key just now — the browser's own `userActivation`), it asks the page to log in (`login`
  // answers: its dialog, the page started again once someone is in); background work (a loop's write) only fails.
  // (`theirs`: false where the caller knows it is not the person's — a table's own write, just after some click.)
  const loginNeeded = theirs => {
    if (theirs !== false && navigator.userActivation?.isActive) dispatchEvent(new CustomEvent("craftworks:login-needed"));
    return new Fault("login-needed", "nobody is logged in");
  };

  async function account() {
    const s = await auth.check.strict();
    if (!s) return null;
    return Object.freeze({
      kind: "account",
      id: s.did,
      idBytes: s.didBytes,
      governance: Object.freeze({ kind: "key-log", did: s.didBytes }),
      self: s.member,
      shared: s.data,
      fresh: s.fresh,
      tables,
    });
  }

  // A space from its row in the account's `spaces`.
  function made(id, v, acc, self = acc.self) {
    // A DIRECT conversation someone else began is with WHO MADE IT, as its id proves — never whom its notice or its row says.
    const other = v.kind === "direct" && v.owner && acc && v.owner !== acc.id ? v.owner : (v.with ?? null);
    const sp = { kind: v.kind, id, idBytes: bytes(id), name: v.name, with: other, circle: v.circle ?? null, group: v.group ?? null, governance: Object.freeze({ kind: "owner", owner: v.owner, nonce: v.nonce ?? null }), self, since: v.at ?? null };
    sp.tables = Object.freeze({ catalog: tableOf(sp, "tables"), members: tableOf(sp, "members"), channel: tableOf(sp, "log") });
    // A space that is itself a conversation (a direct one): its messages, in its own scope.
    sp.messages = tableOf(sp, "messages");
    sp.scope = sp;
    return Object.freeze(sp);
  }

  // A CHANNEL of a server: a sub-space inheriting the server's access (its group, members, keys and scope).
  // `item`: the channel ITEM (`items`, kind `channel`) — its own rule for who may post in it.
  function channel(server, id, name, item = null) {
    return Object.freeze({ kind: "channel", id: `${server.id}/${id}`, name, parent: server, inherits: true, messages: tableOf(server, `c${id}`), scope: server, item });
  }

  // A space's BOARD: its posts (Reddit's), beside its messages — a sub-space like a channel: the same group, members,
  // roles and moderation, its posts in the space's own table `board`. Every space has one (a server, a group, a
  // direct conversation).
  // Its PUBLIC board (`pub-board`: written in the clear — anyone reads; its members write), when the board reads in
  // public; `outside`: the same seen by someone not in the space (`sp`: its description, { id, name, governance }).

  // (`here`: what is known NOW, for a list shown while it grows: `complete` says whether every device's was read.)
  async function mine({ here = false } = {}) {
    const acc = await account();
    if (!acc) return [];
    const storage = await ctx.require("storage");
    const t = await storage.table(SPACES);
    // DECIDED before it is read as the list (R5): a page opened straight at a space found nothing in a list shown before
    // its answer, and never looked again (10-13: a space's chat by a direct link showed no channel).
    // (How long that took is a wait of its own in the page's record: 01-02, v531's said Chat was late, not for what.)
    const began = performance.now();
    const st = here ? t.state : await t.decided?.();
    if (!here) (await ctx.require("node")).waited("every device's list of spaces", performance.now() - began);
    // COMPLETE only when every device's list was read (R5): an incomplete list is never the answer "not in it".
    const complete = storage.decided(st);
    return Object.assign(
      t
      .rows()
      .map(r => {
        try {
          return made(r.key, JSON.parse(r.value), acc);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name)),
      { complete },
    );
  }
  // ONE SPACE of this person's, by id — and "not one of theirs" (null) only once their list is COMPLETE (R2): while a
  // device's list is still being read (a recovery: its keys just arrived), it waits for the list to CHANGE, `wait` ms at
  // most — then, still incomplete, it is STILL ARRIVING (`not-yet`), never "not one of theirs" (10-13: a recovered
  // device's space Home said "Not listed" while the other device's list was still arriving).
  async function find(id, { wait = 60000 } = {}) {
    const end = Date.now() + wait;
    const t = await (await ctx.require("storage")).table(SPACES);
    // (LISTED HERE ALREADY, by any of their devices: that is its answer. Only "not one of theirs" needs every device's list.
    // 12-30, live v524: a space's page waited for each of the person's devices, one after another.)
    const listed = async () => {
      const acc = await account();
      const row = acc && t.rows().find(r => r.key === id && r.value);
      return row ? made(id, JSON.parse(row.value), acc) : null;
    };
    const here = await ctx.optional("space: listed here", listed(), () => null);
    if (here) return here;
    let told = () => {};
    const coming = new Promise(r => (told = r));
    t.onChange(() => ctx.optional("space: listed here", listed(), () => null).then(sp => sp && told(sp)));
    for (;;) {
      const l = await Promise.race([mine(), coming.then(sp => [sp])]);
      const sp = l.find(s => s.id === id);
      if (sp || l.complete) return sp ?? null;
      const left = end - Date.now();
      if (left <= 0) throw new Fault("not-yet", "still arriving", { message: "this person's spaces are still arriving" });
      // (A wait for the list's change — bounded, never a re-read on a clock.)
      const moved = await new Promise(r => {
        const timer = setTimeout(() => r(false), left);
        t.onChange(() => (clearTimeout(timer), r(true)));
      });
      if (!moved) throw new Fault("not-yet", "still arriving", { message: "this person's spaces are still arriving" });
    }
  }

  // A space someone else made, JOINED here: listed in the account (its group is `keys`').
  async function record(id, v) {
    const acc = await account();
    const t = await (await ctx.require("storage")).table(SPACES);
    // (Never in it before, as far as their list says: this device wrote nothing there, so its catalog is not looked for.)
    if ((await t.decided?.())?.s === "present" && !t.rows().some(r => r.key === id) && !(t.removed?.() ?? []).some(x => x.key === id)) madeHere.add(id);
    await t.put(id, JSON.stringify({ ...v, at: v.at ?? Date.now() }));
    return made(id, v, acc);
  }

  // JUST JOINED, AND ITS KEYS NOT ALL HERE YET (`since`: when it was listed; one of their own making waits for nobody):
  // this person's node waits for a member's to answer. (An hour at most: what is still locked then is no joining.)
  const JUST_JOINED_MS = 3600e3;
  async function awaited(sp) {
    if (!sp) return false;
    const [life, storage, mine] = await Promise.all([ctx.require("lifecycle"), ctx.require("storage"), me()]);
    const locked = storage.lockedIn(sp.id) > 0, held = life.state("group", sp.id).s === "HELD";
    if (sp.since > Date.now() - JUST_JOINED_MS && !madeBy(sp, mine)) return !held || locked;
    // (…or THIS DEVICE JUST LOGGED IN with the recovery words: every space's keys come to it anew, one's own spaces too.
    // Asked of the journal only while something is locked. 12-30, live: nothing said why a restored account's Chat was empty.)
    return locked && !held && (await loggedInAt()) > Date.now() - JUST_JOINED_MS;
  }
  // When this device was added to the account by the recovery words (0: not of late; asked again after a while — its
  // record may be on its way to the journal), read once a page.
  let loggedIn = null;
  const loggedInAt = () => (loggedIn ??= (async () => {
    const [life, acc] = [await ctx.require("lifecycle"), await account()];
    const here = String(acc?.self ?? "").slice(0, 16);
    return Math.max(0, ...(await life.journal("account")).filter(e => e.event === "joined" && (!e.device || e.device === here)).map(e => e.at));
  })().then(at => (at || setTimeout(() => (loggedIn = null), 15000), at)).catch(e => ((loggedIn = null), Promise.reject(e))));

  // SOMETHING IN IT NOBODY CAN OPEN HERE (`storage.lostIn`): in `table` (default: where its posts and channels are).
  const lost = async (sp, table = tableOf(sp, "board")) => (await ctx.require("storage")).lostIn(sp.id, table);

  // A space as it would be listed, before it is (to join its group first).
  const describe = async (id, v) => made(id, v, await account());

  // MADE BY `did` (its id proves who made it: a circle's, a group's, a level group's maker — never handed on).
  // The id an owner's space has with a nonce.
  const idOf = async (owner, nonce) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`craftworks space\0${owner}\0${nonce}`))));
  const owner = async sp => {
    const g = (sp.parent ?? sp).governance;
    return g?.owner && g.nonce && (await idOf(g.owner, g.nonce)) === (sp.parent ?? sp).id ? g.owner : null;
  };

  // A NEW space: its id from its owner (this person) and a nonce, its group made by this node (its first member), then
  // listed in the account.
  const madeHere = new Set(); // (the spaces this page made or joined first: nothing of this device's was there before)
  async function create(kind, name, extra = {}) {
    const acc = await account();
    if (!acc) throw loginNeeded();
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
    const v = { kind, name, owner: acc.id, nonce, at: Date.now(), ...extra };
    const sp = made(await idOf(acc.id, nonce), v, acc);
    // (No MLS group — K8.3: its keys are its BeeKEM tree, made just below.)
    madeHere.add(sp.id);
    // ITS LISTS MADE FIRST, empty: from its listing on, this page, its node and whoever is let in ask for them.
    const { within, WAIT } = await ctx.require("node");
    await within(ctx.optional("space: its lists", (await ctx.require("index")).makeSpace(sp), () => null), WAIT.hint, null);
    await (await (await ctx.require("storage")).table(SPACES)).put(sp.id, JSON.stringify(v));
    // ITS BEEKEM TREE (K7): its NODE asked at once — the owner's node makes it (`decide::create`, G2c 3b: the page makes
    // none), members added as the list names them.
    ctx.background("space: members tree", ctx.require("members").then(m => m.group(sp).reconcile()));
    ctx.log("space", { what: `${kind} “${name}” made: ${sp.id.slice(0, 12)}…` });
    // CHAT is always on in a space (owner 10-13: chat, mail and contact are its BASE — `roles`): its first channel made.
    // (A GROUP has none: a channel's readers' own "general" stood beside the space's channels — 12-30.)
    if (kind === "server" && !isGroup(extra))
      await (async () => {
        const c = await (await ctx.require("conversation")).channels(sp);
        await c.settled;
        if (!c.list().length) await c.add("general");
      })().catch(e => ctx.failed("space", e, `${name}: its first capabilities not enabled: ${e?.message ?? e}`));
    return sp;
  }

  // LEAVE: out of the space — a `leave` act (whoever may remove then takes this person's nodes out of the group, and
  // its files re-key: a leaver reads nothing newer, like one removed) — and out of this person's list. The owner hands
  // the space on first; theirs is only the list.
  async function leave(sp) {
    if (sp.kind === "server") {
      const r = await ctx.optional("space: of", (await ctx.require("roles")).of(sp), () => null);
      const me = (await account())?.id;
      // Naming its devices (written by one of them), so what this person wrote stays theirs once they are out.
      const nodes = await ctx.optional("space: devices", (await ctx.require("directory")).devices(me), () => []);
      if (r && !r.left && r.role(me) && r.role(me) !== "owner") await r.act({ act: "leave", did: me, nodes });
    }
    // LEFT ON PURPOSE, marked (the account's `keypacks`, kept once): a space whose list still names this person — an owner
    // alone in it — is never put back as one its list lost (`upkeep`'s spaces known of).
    await (await (await ctx.require("storage")).table("keypacks")).put(`left:${sp.id}`, String(Date.now()));
    await (await (await ctx.require("storage")).table(SPACES)).remove(sp.id);
    ctx.log("space", { what: `left ${sp.kind} “${sp.name}”` });
  }

  // FORGET: out of this person's list without a word to the space — they are out of it already (removed or banned:
  // its group says so), so it is no longer theirs to list.
  async function forget(sp) {
    await (await ctx.require("lifecycle")).deleting("space", sp.id, async tell => {
      tell({ title: sp.name });
      return (await (await ctx.require("storage")).table(SPACES)).remove(sp.id);
    });
    ctx.log("space", { what: `removed from ${sp.kind} “${sp.name}”: no longer listed` });
  }


  // THE SPACES TAKEN OFF THIS PERSON's LIST (left, forgotten), by its own rows: a space merely not listed is not one.
  const left = async () => new Set(((await (await ctx.require("storage")).table(SPACES)).removed?.() ?? []).map(x => x.key));

  // A GROUP (a person's circle, a channel's readers — `groups`): a space of its own, never listed as one.
  // SHARED: a space others are in (every kind but the account's own).
  return { madeHere, shared, isGroup, account: ctx.total("space.account", () => null, account), me: ctx.total("space.me", () => null, me), loginNeeded, tables, mine: ctx.total("space.mine", () => [], mine), find: ctx.total("space.find", () => null, find), awaited: ctx.total("space.awaited", () => false, awaited), lost: ctx.total("space.lost", () => false, lost), create, record, describe, idOf, madeBy, tableOf, channel, board, owner: ctx.total("space.owner", () => null, owner), leave, forget, left, shown };
}
