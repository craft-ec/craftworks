// BAGS, a service: the one read and the one write of a `bag` contract (an unordered set of items at an address), for
// everything kept in one — inboxes, lists, pointers (`index`), and the day's reports (`health`). It needs the node and
// nothing else: NO LOGIN, so a report is written while the login build is busy (12-25: `health` was part of `index`, which
// waits for the login — a page stuck on its login could tell nobody).
//
//   const bags = await ctx.require("bags");
//   await bags.drop(address, payload, what)          // an item in (a PUT the hosts merge)
//   await bags.read(address, what)                   // its items, as stored
//   await bags.chained(addressOf, epoch, item, what) // an item into an epoch's CHAINED list
//   await bags.chain(addressOf, epoch, what)         // every item of one
//   await bags.refAddress(ref)                       // the bag of a named thing
//   bags.wrote()                                     // the ids (hex) of the bags this page wrote into
//   bags.found(id)                                   // whether this page read that bag and it was there
export async function start(ctx) {
  const { core, glue, ask, WAIT, within, contract, changed: wrote, bytes, setCopies } = await ctx.require("node");
  const bagCode = await ctx.require("bag-wasm");
  const Core = glue.CraftworksCore;
  const enc = new TextEncoder();

  const refAddress = async ref => Core.inbox_address(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`craftworks pointers ${ref}`))));

  // What this page wrote into, and what it found (`keep`: a bag is one contract, handed to the node to be kept).
  const wroteTo = new Set();
  const there = new Set();
  const nearFull = new Set(); // the bags read here with little or no room left

  // Drop an item (bytes) into the bag at `address`: a PUT the hosts merge.
  // `copy`: VERSIONED COPIES of a bag (FOUNDATION §2, G2c 3c/3d.7 — `node.setCopies`, the node's
  // `versioned::wrote_element` too): `{ kind, params }` — each element this write carries also PUT as `V(bag, element)`
  // (its one-element state), named as a reader names it: a space's WRITERS list by the writer it lists (a reader whose
  // copy of the bag lacks a writer that wrote reads it from there — sim enter seed 36). Only where a reader can name the
  // element: the node's history asks and answers name theirs in its key operations (`history_round::ASK_ROW`); a page's
  // own sends here (a friend, an invite, a circle's credential) are named nowhere yet — no copy (FOUNDATION, residual).
  async function drop(address, payload, what, { copy = null, sure = false } = {}) {
    // INTO A LIST READ HERE AND NEAR FULL: read again first when its copy is gone (each write of this page drops it), so
    // the entry is made over what the list holds (`bags::over`). (12-27, live: of 8 listings put back in a row, the
    // first knew the list was full; 4 of the others went with the least work, and one went in a second time.)
    // `sure`: an item for a PERSON (an invite, a notice): their inbox read first, whatever is known of it. (12-29: one full
    // by its bytes, 256 KB of long history answers — the node refused every invite, or took it and dropped it unsaid.)
    if (sure || nearFull.has(Core.bag_id(bagCode, address))) await read(address, what);
    let [idHex, frames, state] = core.bag_add(bagCode, address, payload);
    const name = Core.id_name(bytes(idHex));
    if (copy && payload.length) {
      core.set_sealed_code(await ctx.require("sealed-wasm"));
      setCopies(idHex, copy.kind, copy.params, state, what);
    }
    const put = () => ask(frames, x => (x.kind === "put" && x.key === name) || x.kind === "refused", what, WAIT.save);
    let said = await put();
    // REFUSED: most likely FULL BY ITS BYTES, which this page had not read. Read, and sent once more over what it holds.
    if (said.kind === "refused" && payload.length) {
      wrote(idHex);
      if ((await read(address, what)).length) {
        [idHex, frames, state] = core.bag_add(bagCode, address, payload);
        if (copy) setCopies(idHex, copy.kind, copy.params, state, what);
        said = await put();
      }
    }
    if (said.kind === "refused") throw new Error(`${what}: the node said ${said.said}`);
    wroteTo.add(idHex);
    wrote(idHex); // the door's copy is the old one: read again on the next ask
  }

  // THE ONE BAG READ: a bag's items as stored (bytes). It waits for the node's ANSWER. A BAG IS MADE ONLY BY ITS OWNER
  // (FOUNDATION §3 R7) — the account its inbox (`makeInbox`), the inviter its invite's bag before the code is handed
  // out (`openRequests`), a thing's owner its pointer bag (`openPointers`) — never by a reader: a bag the node answers
  // NOT THERE reads empty (`absent: true` — null, for a caller that waits for it and reads again on its backoff).
  // (11-03, k68 d1, DEBUG: B's first read of the invite's bag found it on no peer, and B's node MADE its own empty copy —
  // an island the inviter's bag never reached; B's join read it empty. Silence makes nothing either.)
  // `show`: THE ONE RULE OF EVERY READ (a table's too, `storage`): what is held is returned after at most WAIT.hint,
  // and `onChange` fires when the node's answer brings more — for what is only SHOWN (a list on a page). Without it
  // (what DECIDES: whose catalogs to read, a pointer dropped once): the answer, waited for.
  const changed = [];
  const held = (address, id) => {
    try {
      const items = Array.from(core.bag_payloads(address, id) ?? []);
      if (items.length >= 1000) nearFull.add(id); // (a bag keeps 1,024)
      return items;
    } catch {
      return [];
    }
  };
  // `follow`: the GET subscribes this node to the bag — its copy kept current by the network (a node answers a GET from
  // its own copy when it holds one, and an unsubscribed copy goes stale: a space's writers list read from it missed
  // what members announced since).
  // `strict`: NO ANSWER throws ("no answer: …") instead of reading as empty — for what must not be decided over a bag
  // that did not answer (a statement, an assignment, a scan cursor): silence is not "nothing there".
  // `seldom`: most likely never made (a month gone by with nothing listed): "not there" is believed for 10 min and longer.
  // Through the DOOR (`node.contract`, FOUNDATION §2 R6): read once and followed — every bag, so its copy is never
  // stale; a held bag answers from the copy with no GET (`follow` kept for its callers: every read follows now).
  async function read(address, what, { show = false, follow = false, strict = false, absent = false, seldom = false } = {}) {
    const id = Core.bag_id(bagCode, address);
    const full = (async () => {
      const said = await ctx.optional("index: ask", contract(id, what, { frames: () => core.frames_follow(bytes(id))[1], match: x => (x.kind === "got" || x.kind === "get-failed") && x.id === id, ms: WAIT.answer, seldom }), () => ({ kind: "silent" }));
      if (said.held || said.kind === "got") {
        there.add(id);
        return held(address, id);
      }
      if (said.kind === "get-failed" && absent) return null;
      // (Silence is not "empty": a strict read says it is still arriving — the view's "Still arriving…", R4.)
      if (said.kind === "silent" && strict) throw Object.assign(new Error(`no answer: ${what}`), { kind: "not-yet" });
      return [];
    })();
    if (!show) return full;
    const early = await within(full.then(x => ({ x })), WAIT.hint, null);
    if (early) return early.x;
    ctx.background("index: full.then", full.then(x => x.length && changed.forEach(f => f())));
    return held(address, id);
  }

  // ANY OPEN BAG by its address (a registry: the epoch's vouches): add an item (with its work), read its items.
  // A CHAINED list (`bag::chained`) — an epoch's items in bags
  // k = 0, 1, …: DROP into the first with room, read back (over a cap a bag keeps its most-worked items: not kept →
  // the next); READ k = 0.. up to the first with room. `addressOf(epoch, k)` names the list (an address, or its promise).
  // FULL by count or by bytes (`Core.chained_full`: the contract's one rule — a few big items fill a bag by bytes).
  const full = items => Core.chained_full(items);
  // `sure: false`: the node's word that it took it is enough (a report) — the bag is not read a second time.
  // `strict`: a bag that does not answer is not one with room (it throws: nothing dropped, asked again by the caller);
  // silent only AFTER the drop, the node took it — never dropped again in the bags after.
  // (Only past a FULL bag: one not full keeps what it is given, so a read back without it is an older copy — asked before
  // the drop, by another writer of this page. 12-25, four uploads at once: 120 of 1,400 went on to bags after one with
  // room, where no reader looks.)
  async function chained(addressOf, epoch, item, what, { sure = true, strict = false } = {}) {
    const want = item.join(",");
    const has = items => items.some(i => i.join(",") === want);
    for (let k = 0; k < 64; k++) {
      const address = await addressOf(epoch, k);
      const items = await read(address, what, { strict });
      if (has(items)) return;
      if (full(items)) continue;
      await drop(address, item, what);
      if (!sure) return;
      const kept = await read(address, what, { strict }).catch(e => {
        if (e?.kind === "not-yet") return null;
        throw e;
      });
      if (kept === null || has(kept) || !full(kept)) return;
    }
    throw new Error(`${what}: its bags are full`);
  }
  async function chain(addressOf, epoch, what, { strict = false, seldom = false } = {}) {
    const out = [];
    for (let k = 0; k < 64; k++) {
      const items = await read(await addressOf(epoch, k), what, { strict, seldom });
      out.push(...items);
      if (!full(items)) break;
    }
    return out;
  }
  return { drop, read, chained, chain, refAddress, wrote: () => [...wroteTo], found: id => there.has(id), onChange: f => changed.push(f) };
}
