// DIRECTORY, a capability: every person's public CARD — found from their DID alone: DID → their key log (its address
// comes from the DID) → their account's data key → their card, a public tail under it. Nobody else can write it; anyone
// reads it. A card holds a HANDLE (a name to show — not unique: a person is their handle AND their id), the DID's KEY
// PACKAGES (MLS: with one, anyone adds this person to a conversation while they are away — the person, never a device),
// the account's INBOX key (what is sealed to it only the account's nodes open: `index`'s inbox), and its DEVICES'
// credentials (each signed by an owner key of the DID's key log: where a device writes on the DID's behalf in a space,
// readers learn it is that DID's).
//
//   const directory = await ctx.require("directory");
//   await directory.card(did)                 // { did, handle, inbox, … }, or null
//   await directory.publish({ handle })       // this person's handle
//   await directory.setContributions(list)    // this person's contributions, PUBLIC on their card (rewards §5a)
//   await directory.setRiver(owner, { vk, sig }) // their key in a River room, PUBLIC on their card (null: taken off)
//   await directory.levelOf(did)              // their level now, from their card: { id, name } ("free"|"pro"|"vip")
//   await directory.vouchedOf(did)            // "vouched" | "wide" | null: the mark beside their name (`reputation`)
//   await directory.handle(did)               // their handle, or null (each card read once per page)
//   directory.shown(did, handle)              // how a person is SHOWN everywhere: `pat#8r4orC`
//   await directory.name(did)                 // the same, their handle looked up
//   await directory.publicOf(did, name)       // any public tail of theirs (`card`, `mail`: only their account writes it)
//   await directory.dataKey(did)              // their account's data key (hex) as their key log names it, or null
//   await directory.devices(did, fresh?)      // their devices' keys (hex), each credential checked against their key log
//   directory.devicesWhy(did)                 // why their devices read empty here (null: they did not)
//   directory.onName(did, fn)                 // `fn()` once their name is known (it was not when it was asked for)
//   directory.onDevices(did, fn)              // their devices changed (their card moved)
//   await directory.listMe(on)   directory.isListed()   // shown in DISCOVER (Contacts' public view), or not
//   await directory.listed()                  // the people shown in Discover: [did] (each one's card says so)
// How a person is SHOWN, everywhere: their handle and the start of their id — `pat#8r4orC` (handles are not unique;
// the id is). Without a handle: `#8r4orC`.
const shown = (did, handle) => `${handle ?? ""}#${String(did).replace(/^did:craftec:/, "").slice(0, 6)}`;
// A person's NAME ON A PAGE — the one way one is drawn: an element showing what is known now (never waited on),
// its text replaced when their card is read.
// With their BADGE (rewards §5a): ⭐ PRO, 💎 VIP — their level now, from their public contributions (none while levels
// are not offered: `levelOf`).
const BADGE = { pro: " ⭐ PRO", vip: " 💎 VIP" };
// And their VOUCHED mark (docs/REPUTATION.md §8), when it is read: after the name, which never waits on it.
const VOUCHED = { vouched: ["vouched", "Vouched for: connected to others here by people who vouch for them"], wide: ["vouchedwide", "Vouched for by people from several separate groups"] };
const nameElOf =
  (ctx, { name, levelOf, vouchedOf, known = () => null, onName = () => {} }) =>
  (did, tag = "span", props = {}) => {
    const e = Object.assign(document.createElement(tag), props, { textContent: shown(did, known(did)) });
    const draw = e => ctx.background("directory: Promise.all", Promise.all([name(did), ctx.optional("directory: levelOf", levelOf(did), () => null), ctx.require("theme")]).then(([t, lv, theme]) => {
      if (t.startsWith("#")) onName(did, (x => () => x.deref()?.isConnected && draw(x.deref()))(new WeakRef(e))); // (not known yet: drawn again once it is)
      e.replaceChildren(...theme.named(t), BADGE[lv?.id] ?? "");
      return ctx.optional("directory: vouchedOf", vouchedOf(did), () => null).then(v => {
        if (!VOUCHED[v]) return;
        const [icon, title] = VOUCHED[v];
        e.append(theme.h("span", { className: `cw-vouched${v === "wide" ? " wide" : ""}`, title, role: "img", ariaLabel: title }, theme.icon(icon)));
      });
    }));
    draw(e);
    return e;
  };
// A person's MARK (`theme.face`: their name's first letter on their own colour), `size` px, filled once their name is read.
const faceElOf =
  (ctx, { name, known = () => null }) =>
  (did, size = 36) => {
    const e = document.createElement("span");
    e.style.cssText = `display:inline-grid;flex:none;width:${size}px;height:${size}px`;
    const draw = (theme, t) => e.replaceChildren(theme.face(t, did, { size }));
    ctx.background("directory: face", ctx.require("theme").then(async theme => (known(did) && draw(theme, known(did)), draw(theme, await name(did)))));
    return e;
  };
// IN AN APP's FRAME (FOUNDATION §3, "THE FRAME RUNTIME"): the same helpers over the host's proxy (`cap`) — a name
// shown at once by its id, then as read.
export function frame(cap, ctx) {
  return { shown, nameEl: nameElOf(ctx, { name: cap.name, levelOf: cap.levelOf, vouchedOf: cap.vouchedOf }), faceEl: faceElOf(ctx, { name: cap.name }) };
}

export async function start(ctx) {
  const auth = await ctx.require("auth");
  const storage = await ctx.require("storage");
  const space = await ctx.require("space");
  const { core, glue, bytes, dataChanged } = await ctx.require("node");
  const { Fault } = await ctx.require("fault");
  const idlogCode = await ctx.require("idlog-wasm");
  const CARD = "card";
  const RIVER = "river/";

  const didBytes = (await ctx.require("node")).didBytes;
  // An account's public keys, from its key log (read first).
  async function keysOf(did) {
    const b = didBytes(did);
    if (!(await auth.identity.readKeyLog(b))) return null;
    return core.idlog_keys(idlogCode, b);
  }



  const read = t => {
    const rows = t.rows();
    return {
      handle: rows.find(r => r.key === "handle")?.value ?? null,
      inbox: rows.find(r => r.key === "inbox")?.value ?? null,
      // Their MEMBER for groups (BeeKEM: written by its node — `account_round::own_member` — read by `members`): `{ cred, leaf }` as JSON, or null.
      beekem: rows.find(r => r.key === "beekem")?.value ?? null,
      // Their CONTRIBUTIONS (rewards §5a, PUBLIC — owner 10-07): [{ at, amount, days }], what their level is made of.
      contrib: (() => {
        try {
          const list = JSON.parse(rows.find(r => r.key === "contrib")?.value ?? "[]");
          return Array.isArray(list) ? list.filter(c => c && Number(c.amount) > 0 && Number(c.days) > 0 && Number(c.at) > 0) : [];
        } catch {
          return [];
        }
      })(),
      // The account's devices' credentials (hex), as its key group has them.
      nodes: (() => {
        try {
          const list = JSON.parse(rows.find(r => r.key === "nodes")?.value ?? "[]");
          return Array.isArray(list) ? list.filter(x => typeof x === "string") : [];
        } catch {
          return [];
        }
      })(),
      // Whether the list of who VOUCHES for them is made (the same: looked up only then). (Not `vouches`: a table's name, and the
      // card's row of that name says where that table is.)
      vouchable: rows.find(r => r.key === "vouchable")?.value === "1",
      // Whether the account HAS a devices contract (its own word, written once it put one): readers look it up only then
      // — an absent contract is never searched for.
      hasDevices: rows.find(r => r.key === "devices")?.value === "1",
      // Their keys in RIVER's rooms, where they chose to say so (`river`: { room's owner: { vk, sig } }; each only the
      // account's half — the River key's is `sig`, checked there).
      river: Object.fromEntries(
        rows.filter(r => r.key.startsWith(RIVER) && r.value).flatMap(r => {
          try {
            return [[r.key.slice(RIVER.length), JSON.parse(r.value)]];
          } catch {
            return [];
          }
        }),
      ),
      // The members the account REPLACED (K8.7: its data key rotated): each one's credential as it was (`beekem-was/<n>`).
      was: rows.filter(r => r.key.startsWith("beekem-was/") && r.value).map(r => r.value),
    };
  };

  // A person's public tail `name`, under their account's data key: whatever is in it, their account wrote.
  async function publicOf(did, name, opts = {}) {
    // Nobody (a guest's "me"): an empty table — nothing there.
    if (did == null) return storage.empty(name);
    const me = await space.account.strict();
    const id = typeof did === "string" ? did : glue.did_of(did);
    if (me?.id === id) return storage.publicTail(name, me.shared, opts);
    const k = await keysOf(did);
    return k ? storage.publicTail(name, k.data, opts) : null;
  }

  // A WRITE CREDENTIAL's public table (`circles` writes it, `roles` checks it): named by its token alone — 32 hex,
  // a table's whole name (a name is at most 32 bytes: `cred-<token>` never fit).
  const credTable = (owner, token) => publicOf(owner, String(token), { unlisted: true });

  // (`sure`: only a read DECIDED whole and current — `present` — else null: what a decision against someone stands on;
  // 10-30, a level's lapse, which once waited a takeover in case a read came short.)
  async function card(did, { fresh = false, sure = false } = {}) {
    const t = await publicOf(did, CARD);
    await t?.answer?.();
    if (fresh) await ctx.background("directory: t?.reread", t?.reread?.());
    if (!t || t.absent) return null;
    if (sure && (await t.decided?.())?.s !== "present") return null;
    // (`seq`: the card's sequence as read here, and `rowKeys` its rows — what a reader that finds no member says it read.)
    return { did: typeof did === "string" ? did : glue.did_of(did), ...read(t), seq: (() => { try { return t.tailNext() - 1; } catch { return null; } })(), rowKeys: t.rows().filter(r => r.value).map(r => r.key), state: t.state?.s ?? "?" };
  }

  // THIS person's card: its handle, its inbox, its devices. (Its MEMBER for groups — `beekem` — is its NODE's to write:
  // G2c 3c/3d.4, `account_round::own_member`; no page writes it.)
  async function publish({ handle } = {}) {
    await (await ctx.require("keys")).mustWrite("the card");
    const sp = await space.account.strict();
    if (!sp?.shared) throw new Error("this node does not hold the account's data key");
    const t = await storage.publicTail(CARD, sp.shared);
    if (handle != null && read(t).handle !== handle) await t.put("handle", handle);
    // Shown at once, everywhere on this page.
    if (handle != null) handles.set(sp.id, Promise.resolve(handle));
    // The inbox key, and the (empty) inbox made now: nobody ever waits on an inbox that does not exist yet.
    if (!read(t).inbox) {
      const k = await auth.identity.inboxKey();
      if (!k.inboxKey) throw new Error(`no inbox key here: ${k.refused ?? JSON.stringify(k)}`);
      await (await ctx.require("index")).makeInbox();
      await t.put("inbox", k.inboxKey, false); // (this and the two below: the page's own upkeep, never the person's save)
    }
    if (!read(t).vouchable) {
      const index = await ctx.require("index");
      await index.openPointers(index.vouchesFor(sp.id));
      await t.put("vouchable", "1", false);
    }
    await putNodes(t);
    return { did: sp.id, ...read(t) };
  }

  // THIS person's CONTRIBUTIONS on their card (PUBLIC: anyone computes their level from them — `usage.levelFrom`).
  async function setContributions(list) {
    const sp = await space.account.strict();
    if (!sp?.shared) throw new Error("this node does not hold the account's data key");
    const t = await storage.publicTail(CARD, sp.shared);
    await t.put("contrib", JSON.stringify(list.map(c => ({ at: c.at, amount: c.amount, days: c.days }))));
    levels.delete(sp.id);
  }
  // A person's LEVEL now, from their card's contributions (once per page per person): what is SHOWN of them, so none
  // while levels are not offered. (Who may open what is `usage`'s and the identity's, unchanged by it.)
  const levels = new Map();
  async function levelOf(did) {
    if (!(await ctx.require("kinds")).LEVELS_OPEN) return { id: "free", name: "Free" };
    return ctx.cache(levels, did, () => Promise.all([card(did), ctx.require("usage")]).then(([c, u]) => u.levelFrom(c?.contrib ?? [])), () => ({ id: "free", name: "Free" }));
  }

  // The account's DEVICES on the card: the credentials its key group holds now (rewritten when they change: a device
  // joined or was removed).
  async function putNodes(t) {
    const st = await ctx.optional("directory: ready", (await ctx.require("keys")).ready(), () => null);
    const creds = (st?.members ?? []).map(m => m.cred).filter(Boolean).sort();
    if (!creds.length) return;
    // And into the account's DEVICES contract (a grow-only set: the union is kept) — where readers count them; the
    // card's mark with it (`devicesPut`). WRITTEN ONLY WHEN IT CHANGES (12-25: every page load sent it again): not when
    // the card names these credentials and the contract, READ here, holds every one — a contract absent, unread or short
    // of one is still written, so what a failed write left out is put on the next load.
    const named = JSON.stringify(creds) === JSON.stringify(read(t).nodes.slice().sort());
    const me = await auth.check();
    const there = named && me && (await ctx.optional("directory: the devices contract", devicesRead(glue.did_of(me.didBytes)), () => null))?.whole;
    if (me && !there) await devicesPut(me.didBytes, creds.map(bytes)).catch(e => ctx.failed("card", e, `the account's devices: ${e.message}`));
    if (named) return;
    await t.put("nodes", JSON.stringify(creds), false);
  }

  // THE ONE DOOR THAT MAKES THIS ACCOUNT's DEVICES CONTRACT (`identity.addDevices`) — and its card's `devices` MARK
  // after it, every time (FOUNDATION §2 "A LISTING NAMES WHAT IS THERE"): the mark is what every reader, page and node,
  // reads the contract by (`devicesRead`, the node's account round); written only by `publish` — which waits on this
  // device being placed — a device credentialed and reloaded before its card said so read its devices from a card
  // naming none, KEYLESS for good, and its card never written (11-06, remove-control-bk: "the account's keys are not
  // held on this device", 6 min). The card is the account's public tail under its data key: no tree place needed.
  // `what`: the credentials to add, or a put the identity prepared (a words change, a removal: credentialed again on
  // the new key). `mine`: this device's own credential among them — kept by its identity (`deviceCredKeep`), what it
  // lists itself again by (`keys`' heal) with no read of an unmarked contract.
  async function devicesPut(didB, what, { mine = null } = {}) {
    if (Array.isArray(what)) await auth.identity.addDevices(didB, what);
    else await auth.identity.putDevices(didB, what);
    if (mine) await auth.identity.deviceCredKeep(mine, { now: true });
    const sp = await space.account.strict();
    if (sp && sp.id !== glue.did_of(didB)) return; // (another account's: not this card's to mark)
    if (!sp?.shared) throw new Error("the card's devices mark not written: this node does not hold the account's data key");
    const t = await storage.publicTail(CARD, sp.shared);
    if (!read(t).hasDevices) await t.put("devices", "1", false);
  }

  // A person's HANDLE, read once per page (a name to show; the id is what makes them them).
  // Kept while known: NOT when there is none yet (a card read before its name was set — a new person's own page — would
  // otherwise show no name until a reload), and dropped when their card changes (the node pushes it).
  const handles = new Map();
  const knownHandles = new Map(); // did → the handle last read (shown at once on the next draw)
  const watchedCards = new Set();
  // NOT KNOWN when it was asked for (their key log or card not found yet: someone met just now), and known since: told once.
  // Both are followed (`onDevices`), so asked for again until found. (12-30, k156: a person whose key log was not there at
  // the first ask was shown by their code for good: nothing asked again until something was pressed.)
  const unnamed = new Map(); // did → [fn]
  const onName = (did, fn) => (knownHandles.has(did) ? fn() : unnamed.has(did) ? unnamed.get(did).push(fn) : unnamed.set(did, [fn]));
  function handle(did) {
    if (!handles.has(did)) {
      const p = ctx.optional("directory: card", card(did).then(c => c?.handle ?? null), () => null);
      p.then(h => {
        if (h == null) return;
        knownHandles.set(did, h);
        const told = unnamed.get(did);
        if (told && unnamed.delete(did)) told.forEach(f => f()), dataChanged();
      });
      handles.set(did, p);
      p.then(h => h == null && handles.get(did) === p && handles.delete(did));
      if (!watchedCards.has(did)) {
        watchedCards.add(did);
        onDevices(did, () => (handles.delete(did), unnamed.has(did) && handle(did)));
      }
    }
    return handles.get(did);
  }

  // (Asked for when a name is drawn, not at the start: `reputation` reads through this one.)
  const vouchedOf = async did => (await ctx.require("reputation")).level(did);
  const name = async did => shown(did, await handle(did));
  const nameEl = nameElOf(ctx, { name, levelOf, vouchedOf, known: did => knownHandles.get(did), onName });
  const faceEl = faceElOf(ctx, { name, known: did => knownHandles.get(did) });

  // A person's DATA key, from their key log (once per page): what signs their member's credential in a space.
  const dataKeys = new Map();
  function dataKey(did) {
    return ctx.cache(dataKeys, did, () => keysOf(did).then(k => k?.data ?? null), null);
  }

  // A person's DEVICES: the keys their card's credentials name, each checked against their key log (a credential signed
  // by a key the log never named counts for nothing). Once per page, or again when asked (`fresh`: a device may have
  // joined since).
  const deviceSets = new Map();
  // A person's devices CHANGED (their card moved: a device added or removed): `fn(did)`. Their card is followed once,
  // and the devices read again on its next change.
  const deviceWatch = new Map(); // did → [fn]
  // (NOT THERE YET is followed, never dropped — R6: their key log not held yet, the door follows IT, and when it appears
  // their card is followed. 11-01: a member whose card was read before it existed was never watched, and held as "no
  // card" on a clock.)
  function onDevices(did, fn) {
    if (!deviceWatch.has(did)) {
      deviceWatch.set(did, []);
      const fire = () => {
        deviceSets.delete(did);
        for (const f of deviceWatch.get(did)) f(did);
      };
      const follow = async () => {
        const t = await publicOf(did, CARD);
        if (t) return void t.onChange(fire);
        const node = await ctx.require("node");
        const off = node.onContract(await auth.identity.keyLogId(didBytes(did)), () => {
          off();
          fire();
          ctx.background("directory: their card followed", follow());
        });
      };
      ctx.background("directory: their card followed", follow());
    }
    deviceWatch.get(did).push(fn);
    if (soonWrong.has(did)) fn(did); // (`devicesSoon` had answered short before this one watched)
  }
  // WHY a person's devices read EMPTY (`devicesWhy`): an empty list is not "no devices" — their key log, devices contract
  // or card may not have been read here — and what shows it (a member's key state) must say which.
  const deviceWhy = new Map();
  // AN ACCOUNT's DEVICES CONTRACT, READ ONLY WHERE LISTED — the page's one reader of it, the node's rule
  // (`account_round`, FOUNDATION §2 "NO READ IN CASE"): their key log, their CARD, and their devices contract only where
  // the card's `devices` mark lists it — or where THIS PAGE put it (`identity.devicesMade`: this account's own, made
  // here). Never "in case": an unmarked card names the devices itself (its `nodes`). A listed one the node answered
  // NOT THERE is DECIDED ABSENT under that card (and what this page made): not asked again until either changes (each
  // GET of a contract nobody made is a 60 s not-found on the node — 11-06). What is read is resolved by the core, the
  // node's one resolution (`account::device_creds` / `devices_step`): `creds` — their card's credentials (bytes; null:
  // no card read) — `marked` and `asked` are its inputs. → null: their key log is not there.
  const devicesAbsent = new Map(); // DID hex → the card (and this page's makes) its devices contract was absent under
  async function devicesRead(did, { fresh = false } = {}) {
    const b = didBytes(did);
    if (!(await auth.identity.readKeyLog(b))) return null;
    const c = await card(did, { fresh });
    const made = auth.identity.devicesMade(b);
    const marked = !!c?.hasDevices || made > 0;
    const under = `${made}|${JSON.stringify(c)}`;
    const k = (await ctx.require("node")).hex(b);
    let held = false; // (the devices contract itself read here)
    if (marked && devicesAbsent.get(k) !== under && !(held = await auth.identity.readDevices(b))) devicesAbsent.set(k, under);
    const creds = c ? (c.nodes ?? []).map(bytes) : null;
    // EVIDENCE OF THE DEVICES CONTRACT BEHIND (VERSIONED COPIES of a set, FOUNDATION §2 — G2c 3c/3d.7; the node's
    // `Reading::resolved` too): their CARD names a credential (written from their account's tree) that their devices
    // contract as held here lacks — that credential read from its copy V(devices, device ‖ key) and taken; the devices
    // read again when it lands (`onDevices`: their key log / card followed; the copy's UPDATE tells the node's followers).
    let lack = null;
    if (marked && creds?.length) {
      const node = await ctx.require("node");
      const devicesCode = await ctx.require("devices-wasm");
      // (Evidence only: a lack that cannot be judged here asks nothing, and the read stands.)
      try {
        lack = core.devices_lacking(devicesCode, idlogCode, b, creds);
      } catch {}
      for (const e of Array.from(lack?.elements ?? [])) node.versionedElement(lack.id, devicesCode, "devices", lack.params, e, "(their card names it)");
    }
    // (`whole`: the contract, read here, holds every credential the card names.)
    return { card: c, creds, marked, asked: marked, whole: held && !!lack && !lack.elements.length };
  }
  function devices(did, fresh = false) {
    if (fresh || !deviceSets.has(did))
      deviceSets.set(
        did,
        (async () => {
          // THE ONE STEP (`craftworks_account::devices_step`, the node's too): what to read next, and what a failed read
          // means. Here only the reading (`devicesRead`): their key log, their card, their devices contract where listed.
          const r = await devicesRead(did, { fresh });
          const devicesCode = await ctx.require("devices-wasm");
          const s = JSON.parse(core.account_devices_step(devicesCode, idlogCode, didBytes(did), r?.creds ?? null, !!r?.marked, !!r?.asked));
          if (s.unread) unread(did, s.unread, p);
          else deviceWhy.delete(did);
          return s.devices ?? [];
        })().catch(e => (unread(did, `reading their devices: ${String(e?.message ?? e).slice(0, 80)}`, p), [])),
      );
    const p = deviceSets.get(did);
    return p;
  }
  // THEIR DEVICES NOT READ (R4 — a cache holds objects, never failures; G2c 3c/3d.5): SAID (once per reason) and NOT
  // KEPT — the next ask reads them again, and their card / key log followed (`onDevices`) tells the watchers when it
  // lands. Before, an unread read was kept as "no devices" until their card next changed: live upgrade gate on 82a575a,
  // 12-06, B's reloaded page never counted A's device a writer of a space A owns — 1 writer device for 10 minutes, every
  // feed of A's unopened, nothing said.
  function unread(did, why, p) {
    if (deviceWhy.get(did) !== why) ctx.log("devices unread", { what: `${String(did).slice(0, 12)}: ${why} — read again when asked or when their card or key log lands` });
    deviceWhy.set(did, why);
    if (deviceSets.get(did) === p) deviceSets.delete(did);
    if (!deviceWatch.has(did)) onDevices(did, () => {});
  }
  // A SPACE's LIST NAMES DEVICE `w` AS THEIRS, and their devices as read here do not (1-2, 1.0.0: a friend logged in on a
  // new node while this one was off; the space's list was brought up to date, their own devices were as before, and what
  // the new one wrote was nobody's): their devices once more as the other nodes have them (`bags.lookOver`), the watchers told. At most
  // `NAMED` devices a person and page (anybody in the space can write anything in its list).
  const NAMED = 3;
  const namedHere = new Map(); // did → Set(w)
  async function listedAs(did, w) {
    const seen = namedHere.get(did) ?? new Set();
    if (seen.has(w) || seen.size >= NAMED) return;
    namedHere.set(did, seen.add(w));
    if ((await devices(did)).includes(w)) return;
    (await ctx.require("bags")).lookOver(`devices ${did}`, async () => {
      const had = (await devices(did)).length;
      await auth.identity.devicesNewest(didBytes(did));
      const now = await devices(did, true);
      if (now.length === had && !now.includes(w)) return;
      ctx.log("read", { what: `the devices of ${did.slice(-8)}: this node's copy was old, the newest is here now` });
      if (!deviceWatch.has(did)) onDevices(did, () => {});
      for (const f of deviceWatch.get(did)) f(did);
    });
  }
  // THEIR DEVICES WITH NO WAIT ON THE DEVICES CONTRACT: as read, where that is done; else those their CARD names (the
  // core's own answer where the contract holds none: signed on the key log's current key), the contract still being read
  // behind. It says another set: the watchers are told (`onDevices`), as when their card moved. 12-30, live: one member's
  // devices contract unanswered held every table of the space for 30 s, and one not there for 4 to 5 s on every load.
  // (For who MAY write in a space, read again on each telling. What is written down once, a removal's devices, waits.)
  const soonWrong = new Set(); // DIDs whose card said fewer or others than their devices contract
  const soonFor = new WeakSet(); // reads (`deviceSets`) already compared with what the card said
  async function devicesSoon(did) {
    const { within } = await ctx.require("node");
    const p = devices(did);
    const read = async ms => {
      const d = await within(p, ms, null);
      return d && (d.length || !deviceWhy.has(did)) ? d : null;
    };
    const now = await read(0);
    if (now) return now;
    const c = (await auth.identity.readKeyLog(didBytes(did))) ? await card(did) : null;
    const named = c ? JSON.parse(core.account_devices_step(await ctx.require("devices-wasm"), idlogCode, didBytes(did), c.nodes.map(bytes), false, false)).devices ?? [] : [];
    const met = await read(0);
    if (met || !named.length) return met ?? p;
    if (!soonFor.has(p)) {
      soonFor.add(p);
      const sorted = l => l.slice().sort().join();
      ctx.background("directory: their devices, read behind their card", p.then(d => {
        if (!d.length || sorted(d) === sorted(named)) return;
        soonWrong.add(did);
        for (const f of deviceWatch.get(did) ?? []) f(did);
      }));
    }
    return named;
  }
  const devicesWhy = did => deviceWhy.get(did) ?? null;
  // (`devicesLate`: gone on without them, their key log or card slow to come; said as any other "not read", until it is.)
  const LATE = "not answered yet";
  const devicesLate = (did, late) => (late ? deviceWhy.has(did) || deviceWhy.set(did, LATE) : deviceWhy.get(did) === LATE && deviceWhy.delete(did));
  // EVERY DEVICE they have had (their devices contract: a grow-only set — `craftworks_account::devices_ever`), current
  // or dropped: what a dropped one wrote before is still theirs (`storage.writersOf`, up to where it stood).
  async function devicesEver(did) {
    // Read only where their card LISTS a devices contract (owner 10-25: never a read "in case" — `devicesRead`). A card
    // NOT READ yet is not "no devices" (11-01 audit: a moderation check got an empty list while it was still arriving) —
    // still arriving.
    const r = await devicesRead(did);
    if (!r) return [];
    if (!r.card) {
      const st = await (await publicOf(did, CARD))?.decided?.();
      if (st && st.s !== "absent") throw new Fault("not-yet", "still arriving", { message: "their card is still arriving" });
      return [];
    }
    if (!r.marked) return [];
    const devicesCode = await ctx.require("devices-wasm");
    return Array.from(core.account_devices_ever(devicesCode, idlogCode, didBytes(did)));
  }
  // …AND WITH A MOMENT's WAIT AT MOST (`WAIT.hint`, once while one read goes on): what was read of them last, or none (a
  // departed row then says it alone). Read later, and another set: the watchers are told, as by `devicesSoon`.
  const everRead = new Map(); // DID → the last read whole
  const everLate = new Set(); // DIDs whose read is past its moment
  async function devicesEverSoon(did) {
    const { within, WAIT } = await ctx.require("node");
    const p = devicesEver(did).then(d => (everRead.set(did, d), d));
    const d = await within(p, everLate.has(did) ? 0 : WAIT.hint, null);
    if (d) return d;
    const given = everRead.get(did) ?? [];
    if (!everLate.has(did)) {
      everLate.add(did);
      ctx.background("directory: every device they had, read behind", p.finally(() => everLate.delete(did)).then(d => {
        if (d.slice().sort().join() !== given.slice().sort().join()) for (const f of deviceWatch.get(did) ?? []) f(did);
      }));
    }
    return given;
  }

  // DISCOVER's people: whoever chose to be shown. A pointer in one public bag says where to look; their own CARD says
  // whether they still want it (row `listed`): a bag keeps its pointers, so leaving is the card's word.
  const PEOPLE = "discover:people";
  async function listMe(on) {
    const sp = await space.account.strict();
    const t = await storage.publicTail(CARD, sp.shared);
    await t.put("listed", on ? "1" : "");
    if (on) await (await ctx.require("index")).begins.add(PEOPLE, { did: sp.id });
  }
  // THIS PERSON's key in one of River's rooms on their card, public (`river` makes and reads it); null: not any more.
  async function setRiver(owner, v) {
    await (await ctx.require("keys")).mustWrite("the card");
    const t = await storage.publicTail(CARD, (await space.account.strict()).shared);
    await t.put(`${RIVER}${owner}`, v ? JSON.stringify(v) : "");
  }
  const isListed = async () => {
    const sp = await space.account.strict();
    return (await storage.publicTail(CARD, sp.shared)).rows().some(r => r.key === "listed" && r.value === "1");
  };
  async function listed() {
    const dids = [...new Set((await ctx.optional("directory: pointers", (await ctx.require("index")).begins.read(PEOPLE), () => [])).map(p => p.did).filter(d => typeof d === "string" && d.startsWith("did:craftec:")))];
    const ok = await Promise.all(dids.map(d => ctx.optional("directory: publicOf", publicOf(d, CARD).then(t => !!t?.rows().some(r => r.key === "listed" && r.value === "1")), () => false)));
    return dids.filter((_, i) => ok[i]);
  }

  // THE PEOPLE a shown name (`pat#8r4orC`) may be of, among those shown in Discover — names are not looked up anywhere
  // else: [did]. The code picks them; their card's handle must be the name.
  async function named(text) {
    const [, handle, code] = /^\s*(.*?)\s*#([1-9A-HJ-NP-Za-km-z]{6})\s*$/.exec(String(text)) ?? [];
    if (!code) return [];
    const near = (await (await ctx.require("index")).begins.read(PEOPLE)).map(p => p.did).filter(d => typeof d === "string" && d.startsWith(`did:craftec:${code}`));
    const cards = await Promise.all([...new Set(near)].map(d => card(d)));
    return cards.filter(c => c && (!handle || c.handle === handle)).map(c => c.did);
  }

  return { credTable, named, listedAs, onName, card: ctx.total("directory.card", () => null, card), publish, setContributions, setRiver, levelOf, vouchedOf, devicesEver: ctx.total("directory.devicesEver", () => [], devicesEver), devicesEverSoon: ctx.total("directory.devicesEverSoon", () => [], devicesEverSoon), handle: ctx.total("directory.handle", () => null, handle), shown, name, nameEl, faceEl, publicOf: ctx.total("directory.publicOf", () => null, publicOf), dataKey, devices: ctx.total("directory.devices", () => [], devices), devicesSoon: ctx.total("directory.devicesSoon", () => [], devicesSoon), devicesWhy, devicesLate, devicesRead, devicesPut, onDevices, listMe, isListed: ctx.total("directory.isListed", () => false, isListed), listed };
}
