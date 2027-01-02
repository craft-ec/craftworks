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
//   await index.bag.chained(addressOf, epoch, item, what) // an item into an epoch's CHAINED list (`bag::chained`)
//   await index.bag.chain(addressOf, epoch, what)         // every item of an epoch's chained list
//   await index.bag.long.add(name, items)   // a LONG LIST, by its name: added to at its end …
//   await index.bag.long.read(name, k)      // … and read from it: { items, before } — its newest bag, then `before`
//   await index.about(ref)                           // who has something about it, and its tally: { from, tally, more }
//   await index.tallied(ref, item, { s, day })        // this person's entry in it: a mark, never who
//   index.tallyRound(s)                              // a time (seconds) as an entry says it: from 5 s on, rounded down
//   await index.markOn(item)                         // this person's mark on it (null: a guest, or no key)
//   await index.watch(ref, fn)                       // fn() whenever its bag changes (the node pushes it)
//   await index.openSpaces()   // that list made, if nobody has (by the page of a public space's owner)
//   await index.spaces()   // DISCOVER's list of public spaces: a space's description ({ id, name, kind, governance })
//                          // in one public bag; each a claim (the id proves its owner: `space.owner`) — written by its
//                          // owner's NODE (`acts::listing`, G2c 4a)
export async function start(ctx) {
  const auth = await ctx.require("auth");
  const space = await ctx.require("space");
  const { core, glue, onContract } = await ctx.require("node");
  // (The one bag read and write: `bags`, which `health` shares.)
  const { drop, read, chained, chain, refAddress, onChange, mark, whenBegun } = await ctx.require("bags");
  const bagCode = await ctx.require("bag-wasm");
  const Core = glue.CraftworksCore;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const { bytes, hex: hexOf } = await ctx.require("node");
  const didBytes = (await ctx.require("node")).didBytes;

  // This account's own inbox, made (empty) — before anyone is told where it is.
  async function makeInbox() {
    const sp = await space.account.strict();
    await drop(Core.inbox_address(sp.idBytes), new Uint8Array(0), "making the inbox");
  }

  // WHAT A NEW ACCOUNT IS READ BY, made (empty) as it is: its inbox, and who vouches for it. And A NEW SPACE: its writers and
  // its work, which its own node follows from the first moment. Nothing waits on the answers: what asks comes after them.
  const makeAccount = (did, idBytes) => Promise.all([drop(Core.inbox_address(idBytes), new Uint8Array(0), "making the inbox"), openPointers(vouchesFor(did))]);
  const makeSpace = async sp => Promise.all([drop(await sealedAddress(sp, "writers"), new Uint8Array(0), "making the space's writers list"), workPost(sp)]);
  const vouchesFor = did => `vouches for ${did}`; // (its address: never changed once people have vouched)

  const inboxId = async () => Core.bag_id(bagCode, Core.inbox_address((await space.account.strict()).idBytes));

  // SEND: `item` (JSON) sealed to the recipient's inbox key (from their card), dropped in their inbox.
  // A NOTICE between two people (a friend request, its yes, its end, a follow) goes SIGNED by this device: `node`, `sig`.
  async function send(did, item) {
    const card = await (await ctx.require("directory")).card(did);
    if (!card?.inbox) throw new Error("that person has no card with an inbox yet");
    if (NOTICES.has(item.kind)) item = { ...item, ...(await signed(did, item)) };
    const sealed = Core.seal_to(bytes(card.inbox), enc.encode(JSON.stringify(item)), crypto.getRandomValues(new Uint8Array(32)));
    await drop(Core.inbox_address(didBytes(did)), sealed, "sending to an inbox", { sure: true });
  }

  const NOTICES = new Set(["friend", "friend-yes", "unfriend", "follow", "unfollow"]);
  // (Unsigned ones count until pages all sign them — `identity::NOTICE_SIGNED_SINCE_MS`, the nodes' too; after it an old
  // request alone is still shown: it waits for this person's own yes.)
  const SIGNED_SINCE = Core.notice_signed_since();
  const messageOf = (from, to, it) => Core.notice_message(from, to, it.kind, Number(it.at) || 0, String(it.cred ?? ""));
  async function signed(did, item) {
    const me = await auth.check.strict();
    if (!me || glue.did_of(me.didBytes) !== item.from) throw new Error("a notice is sent in one's own name");
    const a = await auth.identity.vouchSign(messageOf(me.didBytes, didBytes(did), item));
    if (!a?.signed) throw new Error(`this node did not sign (${a?.refused ?? "no answer"})`);
    return { node: hexOf(bytes(me.member)), sig: hexOf(bytes(a.signed)) };
  }
  // WHETHER A NOTICE in this account's inbox is its sender's own: signed to this account by a device the sender's account
  // has now. (Their devices not read here: not yet — looked at again the next time.)
  async function isFrom(it) {
    if (!it?.from) return false;
    if (!it.sig) return Number(it.at) < SIGNED_SINCE && (it.kind === "friend" || Date.now() < SIGNED_SINCE);
    try {
      const me = await space.account.strict();
      if (!Core.notice_ok(bytes(it.node), bytes(it.sig), messageOf(didBytes(it.from), me.idBytes, it))) return false;
    } catch {
      return false; // (not a device, a signature or an account: nobody's)
    }
    return (await (await ctx.require("directory")).devices(it.from)).includes(it.node);
  }

  // ANY INBOX: an item sealed to a key given (a space's mail key, from its owner's record); and one read, opened with a
  // key held here. A person's own inbox is `send` / `inbox` (their key is their identity's).
  async function sendTo(address, boxPublic, item) {
    const sealed = Core.seal_to(boxPublic, enc.encode(JSON.stringify(item)), crypto.getRandomValues(new Uint8Array(32)));
    await drop(address, sealed, "sending to an inbox", { sure: true });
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
    const payloads = await read(Core.inbox_address(sp.idBytes), "the inbox", { show, newest: true });
    if (!payloads.length) return [];
    const r = await auth.identity.inboxOpen(payloads, { later: true });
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
  // …FOLLOWED: `fn` on each change the node pushes (somebody asked, or took it back). Returns what stops it.
  const watchRequests = async (code, fn) => onContract(Core.bag_id(bagCode, await codeAddress(code)), fn);
  // (The invite's bag as a JOINER reads it: null while it is NOT THERE — its inviter makes it before handing out the
  // code; the joiner reads again on its backoff, never makes it.)
  const invite = async code => {
    const p = await read(await codeAddress(code), "an invite's bag", { absent: true });
    return p === null ? null : parse(p);
  };

  // A THING's POINTERS (comments and votes on a post: `posts`): a public bag at an address its ref gives, so anyone who
  // knows the thing finds it. A pointer is plain and unsigned: it says where to look, the reader checks what is there.
  const openPointers = async ref => drop(await refAddress(ref), new Uint8Array(0), "making a pointer bag");
  // …made unless it is there (a public space's from before every list was made, by its owner).
  // No answer throws: nothing is decided on silence. Whether it had to be made.
  async function ensurePointers(ref) {
    if ((await read(await refAddress(ref), `the bag of ${ref}`, { absent: true, strict: true })) !== null) return false;
    await openPointers(ref);
    return true;
  }
  const point = async (ref, item) => drop(await refAddress(ref), enc.encode(JSON.stringify(item)), "pointing");
  const pointers = async (ref, { show = false, strict = false } = {}) => parse(await read(await refAddress(ref), `the bag of ${ref}`, { show, strict }));
  // WHAT AN ITEM's (or a space's) LIST SAYS: who has something about it in their profile (`from`: comments, votes), and
  // its TALLY — an entry per person who used it, by a mark that says nobody (`core::tally`: `{ about, viewer, s,
  // day }`; REWARDS §3a), which needs no profile read. One list for both (one read), CONTINUED past a full bag as Discover's is: its first bag
  // at the address it always had. `bags`: how many of it are read (a long LIST of items: the first few — `more` says
  // there are more; an item's page: all).
  const partAddress = (ref, k) => refAddress(k ? `${ref} #${k}` : ref);
  async function about(ref, { show = false, bags = 64 } = {}) {
    const items = [];
    let more = false;
    for (let k = 0; k < bags; k++) {
      const part = await read(await partAddress(ref, k), `the bag of ${ref}`, { show });
      items.push(...part);
      more = Core.chained_full(part);
      if (!more) break;
    }
    const from = parse(items).map(p => p.from).filter(d => typeof d === "string" && d.startsWith("did:craftec:"));
    return { from: [...new Set(from)], tally: Core.tally_read(items), more };
  }
  const pointAbout = (ref, item) => chained(partAddress, ref, enc.encode(JSON.stringify(item)), "pointing");
  // THIS PERSON's MARK on an item (owner 12-25: a view never says whose): from a secret their own devices alone hold — the
  // key of an account table nobody keeps, the same on each of them and unmoved by a key change (`TableKey`; so a device
  // taken out of the account still knows it). Null: a guest, or no key — nothing told.
  const markSecret = async () => {
    const k = (await auth.check.strict()) ? await (await ctx.require("access")).key("viewer-marks") : null;
    return k?.key ? bytes(k.key) : null;
  };
  const markOn = async item => {
    const secret = await markSecret();
    return secret && Core.tally_viewer(secret, item);
  };
  // …and their ENTRY in the tally of `item`, kept in the list of `ref` (the item's own, or its space's). `day`: the day
  // they first viewed it (none: today).
  const today = () => Math.floor(Date.now() / 86400000);
  async function tallied(ref, item, { s = 0, day = today() } = {}) {
    const secret = await markSecret();
    if (!secret) throw new Error("no key here to mark a view with");
    await chained(partAddress, ref, Core.tally_entry(item, secret, day, Math.min(Math.round(s), 0xffffffff)), "counting a use");
  }
  // A THING's BAG WATCHED: followed (this node subscribed: its copy kept current), `fn` run each time the node says it
  // changed, and when one NOT THERE yet appears (the door asks again on its backoff: `node.onContract`). 12-25, k112: a
  // space's list read before anybody had used the space was never looked at again — its open page showed no view from
  // outside until a reload.
  // (`list`: one that began with what was first put in it (`bags`, LISTS BEGUN): followed once somebody has.)
  async function watch(ref, fn, { list = false } = {}) {
    if (list) {
      let now = true;
      await whenBegun(ref, () => (ctx.background("index: watch", watch(ref, fn)), now || fn()));
      return void (now = false);
    }
    const address = await refAddress(ref);
    onContract(Core.bag_id(bagCode, address), fn);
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
    // (An OPEN entry's nonce from what it says: the same entry, the same bytes, however often a device lists itself —
    // 12-27, a list of 1,024 entries, half of them bare listings. The node's too, `write::bag_item`.)
    const plain = enc.encode(JSON.stringify(item));
    const out = glue.bag_seal(k.key, k.epoch, plain, k.epoch === OPEN ? glue.bag_open_nonce(plain) : crypto.getRandomValues(new Uint8Array(12)));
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
  // THE BAGS OF A SPACE, by their ids (`keep`: those there are kept): its inbox, its writers and work lists, its public acts',
  // its outsiders', and the one of who asks to join.
  async function spaceBags(sp) {
    const open = (await ctx.require("conversation")).bagOf("open", sp.id);
    const at = [Core.inbox_address(sp.idBytes), sealedAddress(sp, "writers"), sealedAddress(sp, "work"), refAddress(`acts ${sp.id}`), refAddress(`space:${sp.id}`), codeAddress(open)];
    return (await Promise.all(at)).map(a => Core.bag_id(bagCode, a));
  }
  async function spacePointers(sp, name) {
    const access = await ctx.require("access");
    const keys = new Map();
    const out = [];
    // What could not be opened, by the epoch it was sealed with (said: a bag read empty because no key opens it looks
    // the same as an empty bag).
    const unread = new Map();
    let raw = 0;
    for (const p of await read(await sealedAddress(sp, name), `the space's ${name}`, { follow: isOpen(name), newest: name === "writers" && !!sp.self })) {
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
  // A MONTH's key (UTC `YYYY-MM`) — the one: the Discover bags', usage's, statements' (`at`: now) — and the
  // month `n` before one.
  const monthOf = (at = Date.now()) => new Date(at).toISOString().slice(0, 7);
  const monthBefore = (m = monthOf(), n = 1) => {
    const [y, mo] = m.split("-").map(Number);
    return new Date(Date.UTC(y, mo - 1 - n, 1)).toISOString().slice(0, 7);
  };
  // THE FIRST MONTH there can be a list of: nothing here was made before it. (12-29: a list with few in it was looked for
  // in 24 months, most of them from before there was a Craftworks, each a search of the whole network for nothing.)
  const FIRST_MONTH = "2026-09";
  // How many months the lists go back, this one among them; at most 24.
  const monthsKept = () => {
    const [[y, m], [fy, fm]] = [monthOf(), FIRST_MONTH].map(x => x.split("-").map(Number));
    return Math.min(24, Math.max(1, (y - fy) * 12 + m - fm + 1));
  };
  const discoverBag = (domain, month) => `discover:${domain}:${month}`;
  // …CONTINUED when it is full (`chained`): a bag holds 1,024 pointers and past that keeps those with the most work,
  // whoever wrote them, so a month with more lost some of everybody's. Its first bag is at the address it always had (a
  // page from before reads and adds to that one); the next are `… #1`, `… #2`. A full bag never has room again (nothing
  // is taken out of one), so what a page from before adds to a full one ends no chain.
  const discoverAddress = domain => (month, k) => refAddress(k ? `${discoverBag(domain, month)} #${k}` : discoverBag(domain, month));
  const discoverPoint = (domain, at, ptr) => chained(discoverAddress(domain), monthOf(at), enc.encode(JSON.stringify(ptr)), "listing a public item", { strict: true, list: discoverBag(domain, monthOf(at)) });
  const discoverPointers = async (domain, months, { strict = false } = {}) => (await Promise.all(months.map(async m => parse(await chain(discoverAddress(domain), m, `the bag of ${discoverBag(domain, m)}`, { strict, seldom: m < monthOf(), list: discoverBag(domain, m) }))))).flat();
  // The months a window covers (newest first): `since` ms to now.
  const monthsSince = since => {
    const out = [];
    const d = new Date();
    d.setUTCDate(1);
    for (let i = 0; i < monthsKept(); i++) {
      out.push(d.toISOString().slice(0, 7));
      if (d.getTime() <= since) break;
      d.setUTCMonth(d.getUTCMonth() - 1);
    }
    return out;
  };

  // A LIST THAT BEGINS WITH WHAT IS FIRST PUT IN IT, by its name (a month's statements): asked for once it is begun.
  const begins = {
    add: (name, item) => chained((_, k) => partAddress(name, k), 0, enc.encode(JSON.stringify(item)), name, { list: name }),
    read: async name => parse(await chain((_, k) => partAddress(name, k), 0, name, { list: name })),
  };

  const SPACES = "discover:spaces";
  // CONTINUED past a full bag, as a month's list is (12-25: past 1,024 spaces the one bag kept the most-worked items and
  // the rest were in no Discover): the first where it always was, the next `… #1`, `… #2` (the node's too:
  // `acts::listing_address`). A page from before reads the first.
  const spacesAddress = (_, k) => partAddress(SPACES, k);
  // (Strict: the list of public spaces never read as empty when the node has not answered — 10-22, Board's panel drew 0
  // and kept it while Discover, drawn again, showed 2.)
  const spaces = async () => parse(await chain(spacesAddress, 0, "the public spaces", { strict: true, list: SPACES }));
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
        if (items === null) return drop(address, new Uint8Array(0), "making the public spaces' list").then(() => k === 0 && mark(SPACES));
        if (items.length < NEXT_AT && !Core.chained_full(items)) return;
      }
    })().catch(e => {
      spacesMade = null;
      throw e;
    }));
  // FULL by count or by bytes (`Core.chained_full`: the contract's one rule — a few big items fill a bag by bytes).
  const full = items => Core.chained_full(items);
  // A LONG LIST (`long(name)`): a chained one READ FROM ITS END — the newest shown without reading what came before, and
  // added to without reading it either (a genre's songs: 100 bags). Its bags are `<name>/0`, `<name>/1`, …; which is the
  // last is in a small bag beside them (`<name>/last`: a mark `{ k }` for each bag begun after the first), read only
  // where the first is full. A mark is a claim, as every item is (`below`).
  // Whoever fills a bag makes the next, empty, and marks it: nobody waits on a bag that is not there.
  const longAt = (name, k) => refAddress(`${name}/${k}`);
  const LAST = 4096; // (a chain as long as its marks name: 4 million items)
  const bagsOf = name => {
    const at = async (k, o) => read(await longAt(name, k), name, o);
    // (A bag is begun when the one before it is full: marked falsely, it is not — the chain's end is then looked for below.)
    const begun = async (k, o) => k === 0 || full(await at(k - 1, o));
    async function below(k, o) {
      if (await begun(k, o)) return k;
      let [lo, hi] = [0, k];
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (await begun(mid, o)) lo = mid;
        else hi = mid;
      }
      return lo;
    }
    async function last(o) {
      if (!full(await at(0, o))) return 0;
      const marks = parse(await at("last", o)).map(m => m?.k).filter(k => Number.isInteger(k) && k > 0 && k < LAST);
      let k = await below(Math.max(1, ...marks), o);
      while (k < LAST && full(await at(k, o))) k += 1;
      return k;
    }
    // Bags AT THE VERY TOP filled and marked by whoever would end the list there: it goes on where it stood, at the end of
    // the bags filled one after the other from the first. (Read from the top, a bag not begun leads down to them: `below`.)
    async function lowest(o) {
      let k = 1;
      while (k < LAST && (await begun(k, o))) k *= 2;
      return below(Math.min(k, LAST - 1), o);
    }
    return { at, last, below, lowest };
  };
  // ADDED: `items` (JSON), each once in the bag it lands in. `fresh`: nobody made this list yet, as far as is known — it
  // is written without being looked for first (a bag that is not there costs the network a whole search). Answers with the
  // bag each is in.
  async function longAdd(name, items, { fresh = false } = {}) {
    const { at, last, lowest } = bagsOf(name);
    const texts = items.map(x => enc.encode(JSON.stringify(x)));
    const where = new Map(); // an item's bytes → its bag
    const settle = (is, k) => (left = left.filter(i => !(is.has(i.join(",")) && where.set(i.join(","), k))));
    let left = [...texts];
    let k = fresh ? 0 : await last({ strict: true });
    let blind = fresh;
    for (let tries = 0; left.length; tries++) {
      if (tries > 64 + items.length) throw new Error(`${name}: not kept`);
      const there = blind ? [] : await at(k, { strict: true });
      if (!blind && full(there)) {
        k = k < LAST ? k + 1 : await lowest({ strict: true });
        continue;
      }
      settle(new Set(there.map(i => i.join(","))), k);
      // (Some at a time: none goes into a bag that was filled by the ones before it.)
      const now = left.slice(0, blind ? 1 : 32);
      blind = false;
      const address = await longAt(name, k);
      await Promise.all(now.map(i => drop(address, i, name)));
      const kept = await at(k, { strict: true });
      settle(new Set(kept.map(i => i.join(","))), k);
      if (now.length && k < LAST && full(kept)) {
        await drop(await longAt(name, k + 1), new Uint8Array(0), name);
        await drop(await longAt(name, "last"), enc.encode(JSON.stringify({ k: k + 1 })), name);
      }
    }
    return texts.map(i => where.get(i.join(",")) ?? 0);
  }
  // ONE BAG as it is, for whoever put something there (`k`: what `add` answered), and the ids of the bags it is found by
  // (hex: what a node is told to keep).
  const longBag = async (name, k) => parse(await bagsOf(name).at(k, { strict: true }));
  const longIds = async (name, k) => (await Promise.all((k ? [0, "last", k - 1, k] : [0]).map(x => longAt(name, x)))).map(a => hexOf(bytes(Core.bag_id(bagCode, a))));
  // READ: its newest bag (`k` null), or bag `k`: `{ items, k, before }` — `before`: the bag older than it, or null.
  async function longRead(name, k = null, { strict = false } = {}) {
    const { at, last, below } = bagsOf(name);
    const o = { strict };
    k = k === null ? await last(o) : full(await at(k, o)) ? k : await below(k, o);
    let items = parse(await at(k, o));
    // (Just begun: the one before it is the newest with anything in it.)
    if (!items.length && k > 0) items = parse(await at(--k, o));
    return { items, k, before: k > 0 ? k - 1 : null };
  }
  const bag = { long: { add: longAdd, read: longRead, bag: longBag, ids: longIds }, add: (address, payload, what = "adding to a bag") => drop(address, payload, what), read: (address, what = "reading a bag", opts = {}) => read(address, what, opts), chained, chain };
  // REPORTS (`health`): sent by their own service, which needs no login — told here whose they are, once this page knows.
  const reports = await ctx.require("health");
  reports.whose(() => space.account());
  const health = reports.report;
  return { bag, begins, addressOf: refAddress, inboxId, spaceBags, pointersId: async ref => Core.bag_id(bagCode, await refAddress(ref)), onChange, send, isFrom, inbox: ctx.total("index.inbox", () => [], inbox), sendTo, inboxWith, makeInbox, makeAccount, makeSpace, vouchesFor, request, requests: ctx.total("index.requests", () => [], requests), invite, openRequests, openPointers, ensurePointers, openSpaces, point, about: ctx.total("index.about", () => ({ from: [], tally: [], more: false }), about), pointAbout, tallied, markOn, tallyAbout: item => Core.tally_about(item), tallyRound: s => Core.tally_round(s), pointers: ctx.total("index.pointers", () => [], pointers), watch, watchRequests, spaces: ctx.total("index.spaces", () => [], spaces), health, spacePoint, workPost, watchSpace, spacePointers: ctx.total("index.spacePointers", () => [], spacePointers), discoverPoint, discoverPointers: ctx.total("index.discoverPointers", () => [], discoverPointers), monthOf, monthsKept, monthBefore, monthsSince, OPEN };
}
