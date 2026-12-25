// INDEX, a capability: POINTERS to things, kept apart from the things. Its first kind is the INBOX: an unordered set of
// items (a `bag` contract) at an address every sender computes from the recipient's DID. Anyone may drop an item in —
// nobody writes into another's store: the item is a pointer (a welcome to a conversation, a mail), SEALED to the
// recipient's inbox key (on their card), so only their nodes open it — and it costs a little WORK, so a flood costs a
// lot. (Directories and comment lists — public indexes — come here too.)
//
//   const index = await ctx.require("index");
//   await index.send(did, { kind: "welcome", … })   // sealed to their inbox key, dropped in their inbox
//   await index.inbox()                             // this account's items, opened: [{ … }]
//   await index.sendTo(address, boxPublic, item)    // ANY inbox (a space's: `Core.inbox_address(space id)`), sealed to a
//                                                   // key given (the space's mail key)
//   await index.inboxWith(address, seed)            // ANY inbox, opened with a key this page holds (a space's mail key)
//   await index.request(code, { … })                // an item (plain) in the bag an INVITE CODE names
//   await index.requests(code)                      // the items in it: only who holds the code finds the bag
//   await index.openPointers(ref)                    // a THING's public bag, made (by its author, when it is made)
//   await index.point(ref, { from })                 // a pointer (plain) to where something about `ref` is: its bag
//   await index.pointers(ref)                        // the pointers in it (claims: the reader resolves each)
//   await index.bag.chained(addressOf, epoch, item, what) // an item into an epoch's CHAINED list (`wallet::chained`)
//   await index.bag.chain(addressOf, epoch, what)         // every item of an epoch's chained list
//   await index.about(ref)                           // who has something about it, and its tally: { from, tally, more }
//   await index.tallied(ref, item, { s, b })         // this person's signed entry in it
//   await index.watch(ref, fn)                       // fn() whenever its bag changes (the node pushes it)
//   await index.openSpaces()   // that list made, if nobody has (by the page of a public space's owner)
//   await index.spaces()   // DISCOVER's list of public spaces: a space's description ({ id, name, kind, governance })
//                          // in one public bag; each a claim (the id proves its owner: `space.owner`) — written by its
//                          // owner's NODE (`acts::listing`, G2c 4a)
export async function start(ctx) {
  const auth = await ctx.require("auth");
  const space = await ctx.require("space");
  const { core, glue, listen, onContract } = await ctx.require("node");
  // (The one bag read and write: `bags`, which `health` shares.)
  const { drop, read, chained, chain, refAddress, onChange } = await ctx.require("bags");
  const bagCode = await ctx.require("bag-wasm");
  const Core = glue.CraftworksCore;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const bytes = (await ctx.require("node")).bytes;
  const didBytes = (await ctx.require("node")).didBytes;

  // This account's own inbox, made (empty) — before anyone is told where it is.
  async function makeInbox() {
    const sp = await space.account.strict();
    await drop(Core.inbox_address(sp.idBytes), new Uint8Array(0), "making the inbox");
  }

  // SEND: `item` (JSON) sealed to the recipient's inbox key (from their card), dropped in their inbox.
  async function send(did, item) {
    const card = await (await ctx.require("directory")).card(did);
    if (!card?.inbox) throw new Error("that person has no card with an inbox yet");
    const sealed = Core.seal_to(bytes(card.inbox), enc.encode(JSON.stringify(item)), crypto.getRandomValues(new Uint8Array(32)));
    await drop(Core.inbox_address(didBytes(did)), sealed, "sending to an inbox");
  }

  // ANY INBOX: an item sealed to a key given (a space's mail key, from its owner's record); and one read, opened with a
  // key held here. A person's own inbox is `send` / `inbox` (their key is their identity's).
  async function sendTo(address, boxPublic, item) {
    const sealed = Core.seal_to(boxPublic, enc.encode(JSON.stringify(item)), crypto.getRandomValues(new Uint8Array(32)));
    await drop(address, sealed, "sending to an inbox");
  }
  async function inboxWith(address, seed, { show = false } = {}) {
    const payloads = await read(address, "an inbox", { show });
    return payloads
      .map(p => {
        try {
          return JSON.parse(dec.decode(Core.open_with(seed, p)));
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  async function inbox({ show = false } = {}) {
    const sp = await space.account.strict();
    const payloads = await read(Core.inbox_address(sp.idBytes), "the inbox", { show });
    if (!payloads.length) return [];
    const r = await auth.identity.inboxOpen(payloads);
    return (r.opened ?? [])
      .filter(Boolean)
      .map(h => {
        try {
          return JSON.parse(dec.decode(bytes(h)));
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  // AN INVITE CODE's bag: at an address only the code gives (the inbox's derivation over the code's hash — no DID is
  // 32 bytes of a hash of text). Its items are plain: whoever holds the code reads them (they name who asks, nothing
  // secret).
  const codeAddress = async code => Core.invite_address(String(code));
  const openRequests = async code => drop(await codeAddress(code), new Uint8Array(0), "making an invite's bag");
  const request = async (code, item) => drop(await codeAddress(code), enc.encode(JSON.stringify(item)), "asking to join");
  const parse = payloads =>
    payloads
      .map(p => {
        try {
          return JSON.parse(dec.decode(p));
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  const requests = async code => parse(await read(await codeAddress(code), "an invite's requests"));
  // (The invite's bag as a JOINER reads it: null while it is NOT THERE — its inviter makes it before handing out the
  // code; the joiner reads again on its backoff, never makes it.)
  const invite = async code => {
    const p = await read(await codeAddress(code), "an invite's bag", { absent: true });
    return p === null ? null : parse(p);
  };

  // A THING's POINTERS (comments and votes on a post: `posts`): a public bag at an address its ref gives, so anyone who
  // knows the thing finds it. A pointer is plain and unsigned: it says where to look, the reader checks what is there.
  const openPointers = async ref => drop(await refAddress(ref), new Uint8Array(0), "making a pointer bag");
  const point = async (ref, item) => drop(await refAddress(ref), enc.encode(JSON.stringify(item)), "pointing");
  const pointers = async (ref, { show = false, strict = false } = {}) => parse(await read(await refAddress(ref), `the bag of ${ref}`, { show, strict }));
  // WHAT AN ITEM's (or a space's) LIST SAYS: who has something about it in their profile (`from`: comments, votes), and
  // its TALLY — a signed entry per person who used it (`reputation::tally`: `{ about, did, s, b, at }`; REWARDS §3a),
  // which needs no profile read. One list for both (one read), CONTINUED past a full bag as Discover's is: its first bag
  // at the address it always had. `bags`: how many of it are read (a long LIST of items: the first few — `more` says
  // there are more; an item's page: all).
  const partAddress = (ref, k) => refAddress(k ? `${ref} #${k}` : ref);
  async function about(ref, { show = false, bags = 64, checked = false } = {}) {
    const items = [];
    let more = false;
    for (let k = 0; k < bags; k++) {
      const part = await read(await partAddress(ref, k), `the bag of ${ref}`, { show });
      items.push(...part);
      more = Core.chained_full(part);
      if (!more) break;
    }
    const from = parse(items).map(p => p.from).filter(d => typeof d === "string" && d.startsWith("did:craftec:"));
    return { from: [...new Set(from)], tally: Core.tally_read(items, checked), more };
  }
  const pointAbout = (ref, item) => chained(partAddress, ref, enc.encode(JSON.stringify(item)), "pointing");
  // THIS PERSON's ENTRY in the tally of `item`, kept in the list of `ref` (the item's own, or its space's): signed by
  // this device (the login build's `TALLY_DOMAIN`; one from before it refuses: no entry, said by the caller).
  async function tallied(ref, item, { s = 0, b = 0 } = {}) {
    const me = await auth.check.strict();
    const did = me.didBytes;
    // (To the HOUR: an entry is never taken back, and the minute someone watched is nothing a count needs.)
    const at = Math.floor(Date.now() / 3600000) * 60;
    const [secs, data] = [Math.min(Math.round(s), 0xffffffff), Math.round(b)];
    const a = await auth.identity.tokenSign(Core.tally_message(item, did, secs, data, at));
    if (!a?.signed) throw new Error(`this node did not sign a tally entry (${a?.refused ?? "no answer"})`);
    await chained(partAddress, ref, Core.tally_entry(item, did, bytes(me.member), secs, data, at, bytes(a.signed)), "counting a use");
  }
  // A THING's BAG WATCHED: followed (this node subscribed: its copy kept current), `fn` run each time the node says it
  // changed (its `changed`: what a followed contract that is not a tail pushes) — never read again on a timer.
  const watchers = new Map(); // the bag's address as the node names it → [fn]
  listen(said => said.kind === "changed" && watchers.get(said.key)?.forEach(f => f()));
  async function watch(ref, fn) {
    const address = await refAddress(ref);
    const key = (await ctx.require("blocks")).address(Core.bag_id(bagCode, address));
    if (!watchers.has(key)) watchers.set(key, []);
    watchers.get(key).push(fn);
    await ctx.background("index: read", read(address, `the bag of ${ref}`, { follow: true }));
  }

  // A SPACE's SEALED bag (`name`): at an address the space's id gives, each item sealed with the space's newest EPOCH
  // key (`epoch ‖ nonce ‖ AES-GCM`) — only members read it; a member removed reads nothing added after. Its size shows
  // to whoever knows the space's id, never what is in it.
  const sealedAddress = async (sp, name) => refAddress(`space ${glue.space_table_key(sp.idBytes, `bag-${name}`)}`);
  // A space's sealed bag FOLLOWED: `fn` on each change the node pushes (the door's copy current already).
  const watchSpace = async (sp, name, fn) => onContract(Core.bag_id(bagCode, await sealedAddress(sp, name)), fn);
  // Sealed with the space's newest epoch — or, for its WRITERS list, with the SPACE's OWN key (from its id: `OPEN`):
  // every member reads it whatever epochs they hold — behind, ahead, on another branch of a fork, or missing the
  // early epochs (10-07: sealed with epoch 0, a member whose history stopped above it read 0 writers, so no acts and
  // an empty space; one without epoch 0 sealed with its newest and listed itself again on every load). It names
  // devices and branches only. Entries sealed with an epoch (before) are still read by whoever holds that epoch.
  // OPEN BAGS (the space's own key): its writers list, and each epoch's DOOR (`door-<epoch>`: the group info, in parts,
  // and the entries of a device entering by itself — FOUNDATION "Members and keys" 4).
  // (The format, the open bags and their key: `identity::bag_*`, the node's too.)
  const OPEN = glue.bag_open_epoch();
  const isOpen = name => glue.bag_is_open(name);
  async function spacePoint(sp, name, item, { epoch = -1 } = {}) {
    const access = await ctx.require("access");
    const k = isOpen(name) ? { epoch: OPEN, key: glue.bag_open_key(sp.idBytes) } : await access.keyAt(`bag-${name}`, epoch, { space: sp.idBytes });
    if (!k.key) throw new Error(`no key of the space here (${k.why})`);
    const out = glue.bag_seal(k.key, k.epoch, enc.encode(JSON.stringify(item)), crypto.getRandomValues(new Uint8Array(12)));
    const address = await sealedAddress(sp, name);
    // (The WRITERS list's open items: copied by the writer each names — `account::versioned::Kind::Writers`.)
    const copy = name === "writers" && k.epoch === OPEN ? { kind: "writers", params: new Uint8Array([...address, ...sp.idBytes]) } : null;
    await drop(address, out, `the space's ${name}`, { copy });
  }
  // THE SPACE's WORK LIST (FOUNDATION §3 "Work lists"; the node's `work.rs` — one format): an item `{ kind, target,
  // reads }` posted OPEN (the space's own `bag-work-open` key: a joiner holds no key yet). A page's post is a client PUT
  // — hosted — so the joiner's page MAKES the list (a delegate never makes a bag); every member's node follows it.
  // No `item`: the list made, empty.
  async function workPost(sp, item = null) {
    if (!item) return drop(await sealedAddress(sp, "work"), new Uint8Array(0), "making the space's work list");
    const key = glue.space_table_key(sp.idBytes, "bag-work-open");
    const out = glue.bag_seal(key, OPEN, enc.encode(JSON.stringify(item)), crypto.getRandomValues(new Uint8Array(12)));
    await drop(await sealedAddress(sp, "work"), out, "the space's work list");
  }
  async function spacePointers(sp, name) {
    const access = await ctx.require("access");
    const keys = new Map();
    const out = [];
    // What could not be opened, by the epoch it was sealed with (said: a bag read empty because no key opens it looks
    // the same as an empty bag).
    const unread = new Map();
    let raw = 0;
    for (const p of await read(await sealedAddress(sp, name), `the space's ${name}`, { follow: isOpen(name) })) {
      const epoch = glue.bag_item_epoch(p);
      if (epoch === undefined) continue;
      raw += 1;
      // (An open bag's `OPEN` items open with the space's own key; anything else, with that epoch's.)
      const key = await ctx.cache(keys, epoch, () => (epoch === OPEN && isOpen(name) ? Promise.resolve(glue.bag_open_key(sp.idBytes)) : access.keyAt(`bag-${name}`, epoch, { space: sp.idBytes }).then(k => k.key || null)), null);
      const plain = key ? glue.bag_open(key, p) : undefined;
      try {
        if (!plain) throw new Error("no key opens it");
        // `sealedAt`: the epoch it was sealed with (an entry only this branch reads, or one every member does: `OPEN`).
        const v = JSON.parse(dec.decode(plain));
        out.push(v && typeof v === "object" ? { ...v, sealedAt: epoch } : v);
      } catch {
        unread.set(epoch, (unread.get(epoch) ?? 0) + 1);
      }
    }
    if (unread.size) ctx.log("index", { what: `${sp.name ?? sp.id.slice(0, 8)}: ${name} bag — ${raw} item(s), ${out.length} read; no key opens ${[...unread].map(([e, n]) => `${n} sealed at epoch ${e}`).join(", ")}` });
    // How many no key here opened: what it lists is not known to be all.
    out.unread = [...unread.values()].reduce((a, n) => a + n, 0);
    return out;
  }

  // DISCOVER's ITEMS (ARCHITECTURE §1: the public index — bags that public posts list themselves in): a public bag per
  // DOMAIN (text, video, audio) and MONTH (UTC `YYYY-MM`), each pointer naming exactly where its item is (`ref`, `kind`,
  // `at`, and its writer and table — `w`, `t`, `sp` — on a space's public board, or `did` on a profile). A reader reads
  // only the months it shows and only the tails named; each pointer is a claim it checks against what is there.
  // A MONTH's key (UTC `YYYY-MM`) — the one: the Discover bags', usage's, keepers', statements' (`at`: now) — and the
  // month `n` before one.
  const monthOf = (at = Date.now()) => new Date(at).toISOString().slice(0, 7);
  const monthBefore = (m = monthOf(), n = 1) => {
    const [y, mo] = m.split("-").map(Number);
    return new Date(Date.UTC(y, mo - 1 - n, 1)).toISOString().slice(0, 7);
  };
  const discoverBag = (domain, month) => `discover:${domain}:${month}`;
  // …CONTINUED when it is full (`chained`): a bag holds 1,024 pointers and past that keeps those with the most work,
  // whoever wrote them, so a month with more lost some of everybody's. Its first bag is at the address it always had (a
  // page from before reads and adds to that one); the next are `… #1`, `… #2`. A full bag never has room again (nothing
  // is taken out of one), so what a page from before adds to a full one ends no chain.
  const discoverAddress = domain => (month, k) => refAddress(k ? `${discoverBag(domain, month)} #${k}` : discoverBag(domain, month));
  const discoverPoint = (domain, at, ptr) => chained(discoverAddress(domain), monthOf(at), enc.encode(JSON.stringify(ptr)), "listing a public item", { strict: true });
  const discoverPointers = async (domain, months, { strict = false } = {}) => (await Promise.all(months.map(async m => parse(await chain(discoverAddress(domain), m, `the bag of ${discoverBag(domain, m)}`, { strict }))))).flat();
  // The months a window covers (newest first): `since` ms to now.
  const monthsSince = since => {
    const out = [];
    const d = new Date();
    d.setUTCDate(1);
    for (let i = 0; i < 24; i++) {
      out.push(d.toISOString().slice(0, 7));
      if (d.getTime() <= since) break;
      d.setUTCMonth(d.getUTCMonth() - 1);
    }
    return out;
  };

  // WHAT PAYS SOMEONE (TOKEN §7g): each contribution whose split names them, told to a public bag of theirs by who gives
  // it — in the month they were first named, continued when full. A claim: its contract says what it pays.
  const paidAddress = did => (month, k) => refAddress(`paid:${did}:${month}${k ? ` #${k}` : ""}`);
  const tellPaid = (did, params) => chained(paidAddress(did), monthOf(), enc.encode(JSON.stringify({ params })), "telling someone they are paid", { strict: true });
  const paidTo = async (did, month) => parse(await chain(paidAddress(did), month, "what pays an account", { strict: true })).map(x => x?.params).filter(p => typeof p === "string" && /^([0-9a-f]{2}){1,512}$/.test(p));

  const SPACES = "discover:spaces";
  // CONTINUED past a full bag, as a month's list is (12-25: past 1,024 spaces the one bag kept the most-worked items and
  // the rest were in no Discover): the first where it always was, the next `… #1`, `… #2` (the node's too:
  // `acts::listing_address`). A page from before reads the first.
  const spacesAddress = (_, k) => partAddress(SPACES, k);
  // (Strict: the list of public spaces never read as empty when the node has not answered — 10-22, Board's panel drew 0
  // and kept it while Discover, drawn again, showed 2.)
  const spaces = async () => parse(await chain(spacesAddress, 0, "the public spaces", { strict: true }));
  // …ITS BAGS MADE BY A PAGE when they are not there (a new network: nobody listed a space yet; or the last one is
  // filling). A public space is put in it by its owner's NODE (`acts::listing`), and a delegate never makes a bag — its
  // item waited on a list nobody made. The next is made from HALF of one, so no node waits on it. Once a page.
  const NEXT_AT = 512;
  let spacesMade = null;
  const openSpaces = () =>
    (spacesMade ??= (async () => {
      for (let k = 0; k < 64; k++) {
        const address = await spacesAddress(0, k);
        const items = await read(address, "the public spaces", { absent: true, strict: true });
        if (items === null) return drop(address, new Uint8Array(0), "making the public spaces' list");
        if (items.length < NEXT_AT && !Core.chained_full(items)) return;
      }
    })().catch(e => {
      spacesMade = null;
      throw e;
    }));
  const bag = { add: (address, payload, what = "adding to a bag") => drop(address, payload, what), read: (address, what = "reading a bag", opts = {}) => read(address, what, opts), chained, chain };
  // REPORTS (`health`): sent by their own service, which needs no login — told here whose they are, once this page knows.
  const reports = await ctx.require("health");
  reports.whose(() => space.account());
  const health = reports.report;
  return { bag, onChange, send, inbox: ctx.total("index.inbox", () => [], inbox), sendTo, inboxWith, makeInbox, request, requests: ctx.total("index.requests", () => [], requests), invite, openRequests, openPointers, openSpaces, point, about: ctx.total("index.about", () => ({ from: [], tally: [], more: false }), about), pointAbout, tallied, tallyAbout: item => Core.tally_about(item), pointers: ctx.total("index.pointers", () => [], pointers), watch, spaces: ctx.total("index.spaces", () => [], spaces), health, tellPaid, paidTo, spacePoint, workPost, watchSpace, spacePointers: ctx.total("index.spacePointers", () => [], spacePointers), discoverPoint, discoverPointers: ctx.total("index.discoverPointers", () => [], discoverPointers), monthOf, monthBefore, monthsSince, OPEN };
}
