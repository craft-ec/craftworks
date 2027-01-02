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
//   (`chain`, `chained` with `list: <its name>`: a list that began with the first thing put in it — LISTS BEGUN, below)
//   bags.wrote()                                     // the ids (hex) of the bags this page wrote into
//   bags.found(id)                                   // whether this page read that bag and it was there
export async function start(ctx) {
  const { core, glue, ask, WAIT, within, contract, changed: wrote, bytes, setCopies, idle, tellFollowers, onContract } = await ctx.require("node");
  const bagCode = await ctx.require("bag-wasm");
  const Core = glue.CraftworksCore;
  const enc = new TextEncoder();

  const refAddress = async ref => Core.inbox_address(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`craftworks pointers ${ref}`))));

  // What this page wrote into, and what it found (`keep`: a bag is one contract, handed to the node to be kept).
  const wroteTo = new Set();
  const there = new Set();
  const nearFull = new Set(); // the bags read here with little or no room left
  const making = new Map(); // the bags this page is making now (an empty one put): its node's answer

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
    // (MADE, empty: who reads it on this page meanwhile waits for that, or its node is asked for what is still on its way to it.)
    const put = () => {
      const p = sent();
      if (!payload.length) {
        const over = () => void (making.get(idHex) === made && making.delete(idHex));
        const made = p.then(over, over); // (a failure is its maker's to say)
        making.set(idHex, made);
      }
      return p;
    };
    const sent = () => ask(frames, x => (x.kind === "put" && x.key === name) || x.kind === "refused", what, WAIT.save);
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
  // `newest`: a list somebody else's message, invitation or device waits on: looked over once against the other nodes (below).
  // `seldom`: most likely never made (a month gone by with nothing listed): "not there" is believed for 10 min and longer.
  // Through the DOOR (`node.contract`, FOUNDATION §2 R6): read once and followed — every bag, so its copy is never
  // stale; a held bag answers from the copy with no GET (`follow` kept for its callers: every read follows now).
  async function read(address, what, { show = false, follow = false, strict = false, absent = false, seldom = false, newest: asNewest = false } = {}) {
    const id = Core.bag_id(bagCode, address);
    const full = (async () => {
      if (making.has(id)) await within(making.get(id), WAIT.answer, null);
      const said = await ctx.optional("index: ask", contract(id, what, { frames: () => core.frames_follow(bytes(id))[1], match: x => (x.kind === "got" || x.kind === "get-failed") && x.id === id, ms: WAIT.answer, seldom }), () => ({ kind: "silent" }));
      if (said.held || said.kind === "got") {
        there.add(id);
        if (asNewest && !lists.has(id)) lookOver(id, () => newest(id, address, what));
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

  // A LIST AS THE OTHER NODES HAVE IT, ONCE (1-2, Freenet 0.2.160 to 1.0.3, private nodes): a node that was off learns what changed in the lists
  // it follows only as its neighbours compare 64 of all they share with it every 5 minutes, in turn: with 600 held, 9 of 10 followed
  // lists were old after minutes, and every read, every follow, is answered from the node's own old copy. A friend's new
  // device was not in the space's writers list, and its messages did not show. A PUT does compare: the node reconciles it
  // with another holder and takes what it lacks (all 32 old ones within 10 s) — so the list is PUT once, EMPTY, which adds nothing.
  // Only a list FOUND here (one not there is its owner's to make), once a page, and once more after the node or the computer was away;
  // when nothing else is asked, and not before the node has neighbours (a PUT 10 s after its start reached nobody).
  const NEIGHBOURS = 30e3, AWAY = 5 * 60e3;
  const lists = new Map(); // id → { run, done }
  let up = Date.now(), looking = null, ticking = false, quiet = false; // (`up`: since when the node is known to answer)
  const lookSoon = () =>
    (looking ??= setTimeout(() => {
      looking = null;
      ctx.background("bags: as the other nodes have them", (async () => {
        // (Once: after that a put of its own on its way would be what it waits for.)
        if (!quiet) await idle(WAIT.hint, 10e3);
        quiet = true;
        // (Together, as many as `last` lets through: one put behind a neighbour that went away is answered after 30 s and more.)
        await Promise.all([...lists.values()].filter(l => !l.done).map(l => ((l.done = true), ctx.optional("bags: a list as the other nodes have it", l.run(), () => null))));
      })());
    }, Math.max(1000, up + NEIGHBOURS - Date.now())));
  const away = () => {
    up = Date.now();
    quiet = false;
    clearTimeout(looking);
    looking = null;
    for (const l of lists.values()) l.done = false;
    if (lists.size) lookSoon();
  };
  // `run()`: puts the list `id` once more, empty, and takes what came. (A person's devices, too: `directory.listedAs`.)
  function lookOver(id, run) {
    if (!ticking) {
      ticking = true;
      addEventListener("craftworks:node-back", away);
      // (The computer slept: this timer stood still with it.)
      let ticked = Date.now();
      ctx.every(null, 30e3, () => {
        if (Date.now() - ticked > AWAY) away();
        ticked = Date.now();
      });
    }
    lists.set(id, { run, done: false });
    lookSoon();
  }
  async function newest(id, address, what) {
    const said = () => held(address, id).map(String).sort().join("|");
    const before = said();
    const [, frames] = core.bag_add(bagCode, address, new Uint8Array(0));
    const name = Core.id_name(bytes(id));
    await ask(frames, x => (x.kind === "put" && x.key === name) || x.kind === "refused", `${what}, as the other nodes have it`, WAIT.save, null, { last: true, quiet: true });
    wrote(id);
    await read(address, what);
    if (said() === before) return;
    ctx.log("read", { what: `${what}: this node's copy was old, the newest is here now` });
    tellFollowers(id);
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
  // WHO FILLS A BAG MAKES THE NEXT, empty: a reader goes on past a full one, and nobody looks for a bag not made.
  // `next`: an epoch nobody may have begun yet (tomorrow's), made by one in 16 of those who add to this one, the first among them.
  async function chained(addressOf, epoch, item, what, { sure = true, strict = false, list = null, next = null } = {}) {
    const want = item.join(",");
    const has = items => items.some(i => i.join(",") === want);
    const state = list ? await begun(list) : "begun";
    const done = async () => (state === "begun" ? null : mark(list));
    for (let k = 0; k < 64; k++) {
      const address = await addressOf(epoch, k);
      // (Nobody began it: not looked for. What is put there makes it.)
      const items = state === "none" && k === 0 ? [] : await read(address, what, { strict });
      if (has(items)) return done();
      if (full(items)) continue;
      await drop(address, item, what);
      if (next !== null && items.length % 16 === 0) ctx.background("bags: the next list", drop(await addressOf(next, 0), new Uint8Array(0), what));
      if (!sure) return done();
      const kept = await read(address, what, { strict }).catch(e => {
        if (e?.kind === "not-yet") return null;
        throw e;
      });
      if (kept && full(kept) && k < 63) await drop(await addressOf(epoch, k + 1), new Uint8Array(0), what);
      if (kept === null || has(kept) || !full(kept)) return done();
    }
    throw new Error(`${what}: its bags are full`);
  }
  async function chain(addressOf, epoch, what, { strict = false, seldom = false, list = null } = {}) {
    const state = list ? await begun(list) : "begun";
    if (state === "none") return [];
    const out = [];
    for (let k = 0; k < 64; k++) {
      const address = await addressOf(epoch, k);
      const items = await read(address, what, { strict, seldom, absent: true });
      if (state === "unknown" && k === 0) ctx.background("bags: whether a list was begun", settle(list, items === null ? "none" : there.has(Core.bag_id(bagCode, address)) ? "begun" : null));
      out.push(...(items ?? []));
      if (!items || !full(items)) break;
    }
    return out;
  }

  // LISTS BEGUN (onlyabrak, 1-2: "never query item that is not available on the network because freenet cannot differentiate
  // data that is available or data that is not"). A list that begins with the first thing put in it (a month's, a catalog's
  // names) is named in ONE list, `lists begun`, by whoever began it; who reads asks that one, and then only for those it
  // names. So a month with nothing in it costs nobody a search of the whole network (k201: 250 such lists in a walk through
  // the apps), and no empty list is kept by anybody.
  //   { l: name }         it is begun
  //   { l: name, no: x }  somebody looked for it and it was not there. Three said so: not asked for any more.
  // Up to MARKED's month lists were begun without being named here: one of those, unnamed, is looked for as before, and what
  // came of it is said here for everyone (a list found is named, whoever said it was not there). So is every list while this
  // one does not answer: nothing is hidden for want of it. Each mark is a claim, as everything in a bag is.
  const BEGUN = "lists begun";
  const MARKED = "2027-01"; // (the last month with lists begun by pages that named none)
  const SAID_NO = 3;
  const marks = new Map(); // name → { begun, no: Set }
  const markOf = name => marks.get(name) ?? marks.set(name, { begun: false, no: new Set() }).get(name);
  const begunAt = (_, k) => refAddress(k ? `${BEGUN} #${k}` : BEGUN);
  let marksRead = null; // the read of them
  let marksFollowed = false;
  const readMarks = () =>
    (marksRead ??= ctx.optional("bags: the lists begun", async () => {
      const id = Core.bag_id(bagCode, await begunAt(0, 0));
      if (!marksFollowed) marksFollowed = true, onContract(id, () => ((marksRead = null), ctx.background("bags: the lists begun", readMarks())));
      let more = false;
      for (const p of await chain(begunAt, 0, "the lists begun", { strict: true })) {
        let m = null;
        try {
          m = JSON.parse(new TextDecoder().decode(p));
        } catch {} // (anyone's to add to)
        if (typeof m?.l !== "string") continue;
        const of = markOf(m.l);
        if (m.no) of.no.add(String(m.no));
        else if (!of.begun) (of.begun = more = true), began(m.l);
      }
      if (more && marksSaid) changed.forEach(f => f());
      marksSaid = true;
      return true;
    }, () => ((marksRead = null), false)));
  let marksSaid = false;
  // `fn` once `name` is there to be followed: at once where it is, or may be; else when somebody begins it.
  const waiting = new Map(); // name → [fn]
  async function whenBegun(name, fn) {
    if ((await begun(name)) !== "none") return fn();
    (waiting.get(name) ?? waiting.set(name, []).get(name)).push(fn);
  }
  const began = name => {
    const fns = waiting.get(name) ?? [];
    waiting.delete(name);
    for (const f of fns) f();
  };
  // Whether `name` is there to be asked for: "begun" | "none" | "unknown" (asked as if it were).
  async function begun(name) {
    const said = markOf(name);
    if (said.begun) return "begun";
    const known = await within(readMarks(), WAIT.hint, false);
    if (said.begun) return "begun";
    if (!known) return "unknown";
    return said.no.size >= SAID_NO || (/\d{4}-\d{2}$/.exec(name)?.[0] ?? "") > MARKED ? "none" : "unknown";
  }
  const say = async m => chained(begunAt, 0, enc.encode(JSON.stringify(m)), "naming a list begun");
  async function mark(name) {
    if (markOf(name).begun) return;
    await say({ l: name });
    markOf(name).begun = true;
    began(name);
  }
  // (Not there, said by a node that has neighbours, and once a page.)
  const saidNo = new Set();
  async function settle(name, as) {
    if (as === "begun") return mark(name);
    if (as !== "none" || saidNo.has(name) || Date.now() - up < NEIGHBOURS || !(await readMarks()) || markOf(name).begun) return;
    saidNo.add(name);
    await idle(WAIT.hint, 60e3);
    const no = Math.random().toString(36).slice(2, 8);
    await say({ l: name, no });
    markOf(name).no.add(no);
  }
  ctx.background("bags: the lists begun", readMarks()); // (on its way while the page is being drawn: nothing waits for it later)

  return { drop, read, lookOver, chained, chain, begun, mark, settle, whenBegun, refAddress, wrote: () => [...wroteTo], found: id => there.has(id), onChange: f => changed.push(f) };
}
