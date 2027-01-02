// KEEP, a service (started by the header, on every page, after the page is up): the LIFECYCLE of this person's data
// (phase 4) — what keeps it on the network with no server. A table's ASSET is every block its current tree reaches;
// KEEPING it asks each block (its HEALTH: per group, WHOLE / DEGRADED / DAMAGED), puts again only those that do not
// answer (rebuilt from their group) and puts the tail's signed state again (`storage` tables' `keep`).
// DUE, with no job list: a table this node writes is due when its record in the account's table `keep` is missing or
// older than a day. One table at a time, in the background, while any page of the account is open — and the Storage page
// keeps them all at once on a click.
// NO FILE IS KEPT (owner 12-28: "leave them to freenet. it is not meant to be as archival system. use it as such."), public
// or private, one's own or others': nobody's node reads one again to keep it. Any 16 of a generation's 24 pieces rebuild
// it, whoever opens it has its pieces from then on, and makes again those that were gone. One nobody opens fades.
//
//   const keep = await ctx.require("keep");
//   await keep.status()      // [{ name, at, groups, blocks, whole, degraded, damaged, missing, put, unmade, ms }]
//   await keep.now()         // every table kept now; their records, and `.copies` { of, known, copies, room: [name], not: [name], pieces: [name], other }
//   keep.onRun(f)            // f({ at, done, of, name, copies, known, end, bad, result }) as it goes; what it gives stops that
//   await keep.goOn()        // where it is, or what the last one came to; one a closed page left is gone on with. null: none yet
//
// PAGE OPEN OR NOT (12-24): a freenet node since 0.2.175 keeps at most 8,192 contracts nobody subscribes to, those read
// least let go first. So what a pass read here is handed to this node's identity (`identity.keepOnNode`: the ids, as a
// list per table, and the app itself), which reads each again once a day. Bounded there
// (`KEPT_MAX`): a list that does not fit is not kept (`onNode: false` in its record). A new login build has none of them
// (`by`, the build a list was handed to): each is due again. The tables' HEADS go in two lists at once (`keepHeads`;
// the catalogs' by themselves, the node follows those): a head is one contract with one state, and nothing makes it again
// (12-26: a board, a channel and an account's directory lost, every node full). So is a BAG, a key log, a device list
// (`keepBags`).
//
// COPIED TOO (`copies`, 12-28): the same lists of THIS PERSON's OWN — never a file — are handed to
// the copies delegate, which puts back what is found nowhere any more: the catalogs and what the account is found by, the
// heads, the bags, then the tables' blocks (daily with the table's keeping, and once a page has moved its tree). And last,
// what this account's OTHER DEVICES wrote, as open here (`copySiblings`), and a SHARE of what OTHERS wrote in this person's
// spaces (`copyOthers`): each member's node holds some of it, so a member whose nodes are gone is put back by the rest.
export async function start(ctx) {
  const copies = await ctx.require("copies");
  const RANK = { catalogs: 0, heads: 1, bags: 2, blocks: 3, siblings: 3, siblingBlocks: 4, others: 5 };
  // (A list not taken is handed again at a later turn: `keepHeads` and the rest hold what they said only once it is.)
  const copied = (name, rank, ids, how) => ctx.optional("keep: copied", copies.hand(name, rank, ids, how), () => false);
  const [storage, space, files] = await Promise.all(["storage", "space", "files"].map(n => ctx.require(n)));
  // A TABLE: a DAY (owner 10-07, measured: a block of `spacekeys` put 10-06 08:03 was evicted from the owner's node at
  // 19:30, its table last kept 10-04 — a week between keeps let it go unnoticed; a keep rebuilds a missing block from
  // its group and puts it back while the group is still there).
  const TABLE_EVERY = 86400000;
  const RETRY = 3600000; // one that failed: due again after this
  const records = async () => {
    const t = await storage.table("keep");
    await t.settled;
    return t;
  };
  const dec = new TextDecoder();
  const read = r => {
    try {
      return JSON.parse(typeof r.value === "string" ? r.value : dec.decode(r.value));
    } catch {
      return null;
    }
  };

  async function status() {
    return (await records()).rows().map(read).filter(r => r?.name);
  }
  // Its record, by the table's contract id (a space's feed and the account's table may share a name).
  const node = await ctx.require("node");
  const hexOf = node.hex;
  const idOf = t => hexOf(t.id);
  // Handed to this node (PAGE OPEN OR NOT, above): the record says whether it took the list. An identity that does not
  // know the request, or no session: not kept so, said once by its record.
  const identity = await ctx.require("identity");
  async function onNode(name, { ids, ...rec }) {
    if (rec.error) return rec;
    const a = ids && await ctx.optional("keep: on this node", identity.keepOnNode(name, ids), () => null);
    return { ...rec, onNode: a?.kept === true, by: identity.build };
  }
  // EVERY TABLE's HEAD this node writes: those opened here, and those with a record (newest first), handed as they change.
  const HEADS = 1024;
  const PEOPLE = 64; // the members of one space whose key logs and devices are handed, at most
  const OTHERS = 256; // past this many bags and heads, no more tables that others' catalogs name are handed
  let headsKept = "";
  let heads = new Map(); // (…and what was handed: a table's id → its name, and what the account is found by)
  let singly = [];
  // (A write CREDENTIAL's table, `circles`, is named by its token, which says nothing to a person: 12-30, live, "not kept: b404a081…".)
  const called = name => (/^[0-9a-f]{32}$/.test(name) ? "what lets a friend or follower comment" : name);
  async function keepHeads() {
    const rows = (await records()).rows().filter(r => /^[0-9a-f]{64}$/.test(r.key)).map(r => [r.key, read(r)]).sort((a, b) => (b[1]?.at ?? 0) - (a[1]?.at ?? 0));
    const all = new Map([...(await storage.own()).map(t => [idOf(t), t.app]), ...rows.map(([id, r]) => [id, r?.name ?? ""])]);
    if (!all.size) return;
    // (With the catalogs, the first of them: this account's key log, its devices and its inbox.)
    const me = await space.account.strict();
    const { inbox } = await singles();
    const itself = [...(await identity.contractsOf(me.idBytes)), inbox];
    heads = new Map([...all].filter(([, name]) => !isJournal(name)));
    singly = itself;
    const said = JSON.stringify([itself, [...all].sort()]);
    if (said === headsKept) return;
    const [cats, rest] = [itself, []];
    for (const [id, name] of all) (isCatalog(name) ? cats : rest).push(id);
    const kept = [await onNode("catalogs", { ids: cats }), await onNode("heads", { ids: rest.slice(0, HEADS) })];
    single = cats.length + Math.min(rest.length, HEADS);
    const both = [await copied("catalogs", RANK.catalogs, cats), await copied("heads", RANK.heads, rest.filter(id => heads.has(id)).slice(0, HEADS))];
    if (kept.every(k => k.onNode) && both.every(Boolean)) headsKept = said;
  }
  // WHAT ELSE IS ONE CONTRACT WITH ONE STATE (12-26, every node full: 2 of 20 bags and a device list gone for good): the
  // bags of each space this person is in, its members' key logs and device lists, the bags of their own public items
  // (comments, votes), and whatever this page wrote into. Only what is known to be there: found or written here, or made with
  // its item. And the heads of what OTHERS WROTE in those spaces, as this page has them open (12-26: a member's feed, its
  // own node gone, was on none of four full nodes 45 min after they started): last, past the rest.
  // NOTED by the node (`identity` `KEPT_BAGS`): what is handed goes before what it had, the oldest let go — so all of it,
  // in this order, whenever something is new.
  const singles = async () => {
    const [index, bags] = await Promise.all(["index", "bags"].map(n => ctx.require(n)));
    return { index, bags, inbox: await index.inboxId() };
  };
  const bagsKept = new Set();
  const bagsAt = new Map(); // a space's id → its bags' ids
  let turn = 0;
  async function keepBags() {
    const { index, bags } = await singles();
    const [conversation, yours] = await Promise.all(["conversation", "yours"].map(n => ctx.require(n)));
    const didBytes = (await ctx.require("node")).didBytes;
    const all = new Set();
    const own = new Set(); // (…and of them this person's own: copied.)
    const mine = await space.mine.strict();
    for (const sp of mine) for (const id of await ctx.cache(bagsAt, sp.id, () => index.spaceBags(sp))) if (bags.found(id)) all.add(id), own.add(id);
    // (Its members: one space a turn. One not read here yet: at a later one.)
    const sp = mine[turn++ % mine.length];
    if (sp) {
      const dids = await ctx.optional("keep: a space's members", conversation.members.strict(sp), () => []);
      for (const did of dids.slice(0, PEOPLE)) for (const id of await identity.contractsOf(didBytes(did))) all.add(id);
    }
    for (const id of [...identity.contractsPut(), ...bags.wrote()]) all.add(id), own.add(id);
    for (const ref of (await yours.open()).slice(0, HEADS)) {
      const id = await index.pointersId(ref);
      all.add(id), own.add(id);
    }
    await copyBags([...own]);
    for (const t of await storage.others()) all.add(idOf(t));
    // (Those its members' catalogs name and no page has open: up to OTHERS in all, read as often as this person's own.)
    for (const sp of mine) for (const id of await storage.namedByOthers(sp)) if (all.size < OTHERS) all.add(id);
    const ids = [...all].slice(0, HEADS);
    if (ids.some(id => !bagsKept.has(id)) && (await onNode("bags", { ids })).onNode) for (const id of ids) bagsKept.add(id);
  }
  const bagsCopied = new Set();
  async function copyBags(ids) {
    const fresh = ids.filter(id => !bagsCopied.has(id));
    if (fresh.length && (await copied("bags", RANK.bags, fresh, { add: true }))) for (const id of fresh) bagsCopied.add(id);
  }
  // NOT ALL FITS (12-29): the delegate takes `copies.room` contracts and lets go of the rest by rank, then as they come —
  // tables cut in half, and nobody told. So WHOLE TABLES give way, the largest first (the most tables stay whole), the
  // page's own journals before any other; a catalog never. Counted from what is open here and, for the rest, the records
  // (`tree`: its pieces when last kept). One left out is let go of, its record says so (`room: false`), and the Storage
  // page names it; its head is copied all the same.
  const sizes = async () => {
    const of = new Map();
    for (const r of (await records()).rows()) {
      const v = read(r);
      if (v?.tree && /^[0-9a-f]{64}$/.test(r.key) && !letGone.has(r.key)) of.set(r.key, { n: v.tree, name: v.name ?? "" });
    }
    for (const t of await storage.own()) if (t.blocksNow() && !isJournal(t.app)) of.set(idOf(t), { n: t.blocksNow().length, name: t.app });
    return of;
  };
  let single = 0; // (what is no table's tree: heads, catalogs, bags, as last handed)
  // THE LIFECYCLE's JOURNALS ARE NOT COPIED (12-29): a table a day, hundreds of pieces each, of which only today's and
  // yesterday's are ever read, and one lost loses the record alone (`lifecycle-journal`). One node's 50 of them took most of
  // the room there is. Those copied before are let go of (`leave`); until then they count, and give way before any other.
  const isJournal = name => /^(moves-\d{8}|here)$/.test(name); // (and who has a document open now: `presence`)
  const journal = v => isJournal(v.name);
  const letGone = new Set(); // the journals of which nothing is copied any more, as far as this page knows
  // A TABLE's COPIES LET GO OF, `STEP` pieces a question: the delegate removes two files a piece, each a write of the node's
  // own store, and freenet stops it after 5 s with nothing noted — asked again, it begins anew (12-29, a busy node: about 100
  // files a second; of 2,116 files 645 were left after three tries). Its list is handed shorter each time, under the root it
  // has. Asked first whether the delegate has it at all: some of it copied, or listed and waiting for a place (such a piece
  // costs as much to drop; 12-30, 834 of them at once: cut off).
  const STEP = 48;
  const ADDED = 1024; // (`copies/src/lib.rs` LIST_MAX: what a list handed with `add` is cut to)
  async function letGoOf(id, t, rank) {
    const [root, ids] = [t?.rootNow(), t?.blocksNow() ?? []];
    if (ids.length > STEP) {
      let some = false;
      for (let i = 0; i < 8 && !some; i++) some = await copies.has(ids[Math.floor((i * ids.length) / 8)]);
      some ||= ids.length > ADDED || (await copies.shorten(`t/${id}`, rank, [], { add: true, root })) !== 0;
      for (let n = ids.length - STEP; some && n > 0; n -= STEP) {
        if ((await copies.shorten(`t/${id}`, rank, ids.slice(0, n), { root })) === null) return false;
        if (going) said_({});
      }
    }
    return copies.letGo([`t/${id}`]);
  }
  // (ONE AT A TIME, whoever asks: the button's run and the minute's own, each at its own length of the list, put
  // back what the other had dropped, and the next step dropped hundreds at once: cut off, 12-30.)
  let before = Promise.resolve();
  const letting = (id, t, rank = RANK.blocks) =>
    (before = before.then(async () => letGone.has(id) || ((await ctx.optional("keep: copies let go", letGoOf(id, t, rank), () => false)) && (isJournal(t?.app ?? "") && letGone.add(id), true))));
  async function leave(t, rank) {
    const id = idOf(t);
    if (letGone.has(id)) return true;
    const r = read((await records()).rows().find(r => r.key === id && r.value) ?? { value: "null" });
    if (r?.copied === copies.build && r.tree === 0) return !!letGone.add(id);
    return letting(id, t, rank);
  }
  async function noRoom() {
    const of = await sizes();
    let left = copies.room - Math.max(single, of.size) - bagsCopied.size;
    const rest = [];
    for (const [id, v] of of) isCatalog(v.name) ? (left -= v.n) : rest.push([id, v]);
    rest.sort(([, a], [, b]) => journal(a) - journal(b) || a.n - b.n);
    return new Map(rest.filter(([, v]) => (left -= v.n) < 0));
  }
  const NONE = "no room";
  const NEVER = "never copied";
  const out = new Set(); // the tables let go of for want of room, by this page
  // A TREE COPIED as it is now, with its root (the copy of its head moves with it): where it moved since it last was.
  const rootAt = new Map(); // a table's id → the root copied
  async function copyTree(t, rank, again = false) {
    const [id, root, ids] = [idOf(t), t.rootNow(), t.blocksNow()];
    if (!ids) return false;
    if (isJournal(t.app)) return (await leave(t, rank)) && NEVER;
    if (rank === RANK.blocks) {
      const no = await noRoom();
      // (LET GO, not handed empty: an emptied list is kept beside it until its head's copy moves, and its places with it.)
      for (const [x, v] of no) {
        if (out.has(x)) continue;
        // (A journal no page has open: opened, for its pieces' names.)
        const at = async () => (await storage.own()).find(t => idOf(t) === x);
        let one = await at();
        if (!one && journal(v)) one = await ctx.optional("keep: a journal opened", storage.table(v.name).then(async t => (await t.settled, at())), () => null);
        if (await letting(x, one)) out.add(x), rootAt.delete(x), journal(v) && letGone.add(x);
      }
      if (no.has(id)) return NONE;
    }
    if (!again && rootAt.get(id) === root) return true;
    out.delete(id);
    if (!(await copied(`t/${id}`, rank, ids, { root }))) return false;
    rootAt.set(id, root);
    return true;
  }
  // THE HEAD's COPY of an earlier tree (12-30, live: every piece of now copied, and "7 more, of an earlier version"): the
  // delegate looked at the head while this node had it not, or before its new tree was copied. Until it moves, the earlier
  // tree's pieces are listed beside it, and a lost table would come back as it was then.
  const behind = (t, has) => !!has.head && !!t.rootNow() && !has.head.includes(t.rootNow());
  // WHAT IS NOT COPIED OF IT, HELD HERE WHILE IT IS (12-30, live): the delegate copies what this node HAS as it looks, and a 1.0.0 node
  // with 8,192 contracts nobody follows deletes a new one within milliseconds, a page's own write too: 23 pieces stood uncopied for
  // ten minutes, read and written again and again. A followed one stays: `node.holding`. true: all of it is copied.
  const filling = new Map(); // (the button's run and the minute's own at one table: one goes, both have its answer)
  const fill = (t, rank) => ctx.cache(filling, idOf(t), () => fillOne(t, rank).finally(() => filling.delete(idOf(t))));
  async function fillOne(t, rank) {
    const ids = t.blocksNow();
    if (!ids) return false;
    const lacks = async () => {
      const has = await copies.held(idOf(t));
      return has ? [...(behind(t, has) ? [idOf(t)] : []), ...ids.filter(id => !has.has(id))] : [idOf(t), ...ids];
    };
    const not = await lacks();
    if (!not.length) return true;
    for (let k = 0; k < not.length; k += node.HOLD)
      await node.holding(not.slice(k, k + node.HOLD), "a piece, for its copy", async n => {
        if ((await copyTree(t, rank, true)) !== true) return;
        // (A look takes 512 of all it knows, and copies 64.)
        for (let c, i = 0; i < 1 + Math.ceil((c?.known ?? 0) / 512) + Math.ceil(n / 64); i++) {
          c = await copies.look();
          if (!c || c.copies >= c.known) break;
        }
      });
    const left = await lacks();
    ctx.log("copies", { what: `${t.app}: ${not.length} piece(s) without a copy held here for it, ${not.length - left.length} copied` });
    return !left.length;
  }
  // (By the minute's turn: a table once for each tree it had, a few a turn.)
  const filled = new Map(); // a table's id → the root it was done for
  async function fillSome() {
    let n = 3;
    for (const t of await storage.own()) {
      const [id, root] = [idOf(t), t.rootNow()];
      if (isJournal(t.app) || out.has(id) || !rootAt.has(id) || filled.get(id) === root || n-- <= 0) continue;
      filled.set(id, root);
      await fill(t, rankOf(t));
    }
  }
  const rankOf = t => (isCatalog(t.app) ? RANK.heads : RANK.blocks);
  async function copyMoved() {
    for (const t of await storage.own()) await copyTree(t, rankOf(t));
  }
  // (AT ONCE after a page's flush, not at the next turn: the page may close, and its head is copied without it.)
  let soon = null;
  addEventListener("craftworks:flushed", () => {
    soon ??= setTimeout(() => {
      soon = null;
      ctx.background("keep: a moved tree copied", copyMoved().then(() => copies.look()));
    }, 1000);
  });
  // THIS ACCOUNT's OTHER DEVICES' tables open here: their heads, and their trees.
  let siblingHeads = "";
  async function copySiblings() {
    const ts = await storage.siblings();
    if (!ts.length) return;
    const heads = ts.filter(t => !isJournal(t.app)).map(idOf).sort().slice(0, HEADS);
    if (heads.length && heads.join() !== siblingHeads && (await copied("siblings", RANK.siblings, heads))) siblingHeads = heads.join();
    for (const t of ts) await copyTree(t, RANK.siblingBlocks);
  }
  // WHAT OTHERS WROTE in this person's spaces, as open here (read by nobody for this): each table's head with its tree, a
  // list of a table under its space's name (`o/<space>/t/<table>`), the first to give way. Freenet follows 256 contracts for
  // a delegate and a table is hundreds, so following is no way to keep them. Where not all fits, the
  // delegate takes whole tables in an order of its own: another member's device holds others.
  const share = new Map(); // a table's id → the root handed
  let leftSaid = "";
  async function copyOthers() {
    // (A space LEFT, by its own row: one merely not listed now is not left.)
    const left = [...(await space.left())].sort();
    if (left.length && left.join() !== leftSaid && (await ctx.optional("keep: a space left, its copies let go", copies.letGo(left.map(id => `o/${id}/`)), () => false))) (leftSaid = left.join()), share.clear();
    const mine = new Map((await space.mine.strict()).map(sp => [hexOf(sp.idBytes), sp.id]));
    const me = new Set(await storage.siblings());
    // (Those not handed yet first: a table that moves all the time takes no other's turn.)
    const ts = [...(await storage.others())].sort((a, b) => share.has(idOf(a)) - share.has(idOf(b)));
    for (const t of ts) {
      if (me.has(t) || !t.spaceId || !mine.has(hexOf(t.spaceId))) continue;
      const [id, root, ids] = [idOf(t), t.rootNow(), t.blocksNow()];
      if (!ids || share.get(id) === root) continue;
      if (await copied(`o/${mine.get(hexOf(t.spaceId))}/t/${id}`, RANK.others, [id, ...ids], { root })) return void share.set(id, root); // (one a turn: each contract is asked how it is made)
    }
  }
  // THE APP ITSELF, once a version a page: every node that uses it keeps it.
  let appKept = false;
  async function keepApp() {
    if (appKept || !ctx.sitePieces) return;
    const { CraftworksCore } = (await ctx.require("node")).glue;
    const ids = (await ctx.sitePieces()).map(a => hexOf(CraftworksCore.id_bytes(a)));
    await onNode("app", { ids });
    appKept = true;
  }
  // ONE table kept — given up once nothing of it MOVED for LIMIT: a table whose blocks the network lost can take any time to
  // load or ask; it is said so and left due (tried again later), never holding up the tables after it. (Not LIMIT in all, 12-29:
  // a day's journal of 478 blocks moved all the time, and was left out.)
  const LIMIT = 120000;
  const LONGEST = 900000; // …and this in all
  const movedAt = new Map(); // a table's id → when its keeping last moved: one given up goes on, and the next try waits for it
  // (`quick`, the button's: only its CURRENT tree asked, which is all that is copied. The old versions' pieces, looked for on the
  // network seconds each, made most of a run: 12-29, 30 to 45 a minute, a table of 1,252 pieces over 4 minutes. They stay the
  // daily keeping's: `full`, when that last was, 0 never.)
  async function keepOne(t, { quick = false, on = () => {}, note = async (id, r) => (await records()).put(id, JSON.stringify(r)) } = {}) {
    const last = quick && read((await records()).rows().find(r => r.key === idOf(t) && r.value) ?? { value: "null" });
    const had = last && !last.error && last.onNode !== undefined && last.by === identity.build ? last : null; // (what this node was handed with it stays)
    const full = had ? (had.full ?? had.at) : 0;
    let stop;
    const [id, t0] = [idOf(t), Date.now()];
    movedAt.set(id, t0);
    const out = await Promise.race([
      t.keep({ history: !quick, on: x => (movedAt.set(id, Date.now()), on(x)) }),
      new Promise((_, no) => (stop = ctx.every(null, 5000, () => (Date.now() - movedAt.get(id) >= LIMIT || Date.now() - t0 >= LONGEST) && no(new Error(`${t.app}: not kept in ${Math.round((Date.now() - t0) / 60000)} min (its blocks may be missing): tried again later`))))),
    ])
      .catch(async e => {
        // (Its KEY NOT HELD HERE: that is no failure to try again, and what the page's reads asked for and said already. 1-02.)
        if (locked(t)) return { locked: true };
        // (Copied all the same, as far as it is open here: a long table on a slow node is never asked whole within LIMIT.)
        await ctx.optional("keep: copied", copyTree(t, rankOf(t)), () => false);
        // Its own table: this node holds it, so never lost — asked again within the hour.
        await ctx.background("keep: put", note(idOf(t), { name: t.app, at: Date.now(), error: e?.message ?? String(e) }));
        throw e;
      })
      .finally(() => stop());
    if (!out) return out;
    if (out.locked) {
      // (What was noted of it stays, its pieces' number with it: its copies keep their room.)
      const had = read((await records()).rows().find(r => r.key === id && r.value) ?? { value: "null" });
      const rec = { ...had, name: t.app, at: Date.now(), error: "its key is not on this device", locked: true };
      ctx.log("kept", { what: `${t.app}: ${rec.error}, kept once it comes` });
      if (!had?.locked) await note(id, rec);
      return rec;
    }
    const { ids, ...asked } = out;
    const rec = had ? { ...asked, full, onNode: had.onNode, by: had.by } : { ...(await onNode(`t/${idOf(t)}`, out)), ...(quick ? { full } : {}) };
    const c = await copyTree(t, rankOf(t), true);
    Object.assign(rec, { copied: c ? copies.build : undefined, tree: c === NEVER ? 0 : t.blocksNow()?.length ?? 0, ...(c === NONE ? { room: false } : {}) });
    await note(idOf(t), rec);
    return rec;
  }
  // CATALOGS first: what every other reader needs to find the rest (a space's `x…-tables`, the account's directory).
  // (The account's key channel with them: without it no device is given a key.)
  const isCatalog = name => name === space.tables.channel || /(^|-)tables$|^catalog$/.test(name);
  const catalogFirst = ts => [...ts].sort((a, b) => Number(isCatalog(b.app)) - Number(isCatalog(a.app)));
  // WHAT THIS NODE WAS HANDED OF FILES (pages before 12-28: every file of one's own and of one's spaces, `f/…`, and what
  // one played, `w/…`: the rows of the account's table `kept`) LET GO: it filled the room the tables and the app need.
  // Once a login build on each node (`let/<its key>`: a new build has none of it).
  async function letGo() {
    const t = await records();
    const me = `let/${(await space.account.strict()).self}`;
    if (read(t.rows().find(r => r.key === me && r.value) ?? { value: "null" })?.by === identity.build) return;
    const played = await storage.table("kept");
    await played.settled;
    const names = new Set([...t.rows(), ...played.rows(), ...(played.removed?.() ?? [])].map(r => r.key).filter(k => /^[fw]\//.test(k)));
    for (const sp of [null, ...(await space.mine.strict()).filter(s => s.kind === "server")]) for (const row of await files.rows(sp)) names.add(`f/${sp?.id ?? ""}/${row.id}`);
    // (No answer: the rest at a later turn.)
    for (const name of names) if (!(await identity.keepOnNode(name, []))) return;
    await t.put(me, JSON.stringify({ by: identity.build, at: Date.now() }));
  }
  // SEALED WITH A KEY NOT HELD HERE: none of its pieces can be named, so there is nothing to keep but its head (`keepHeads`) until the
  // key comes, and then it is due at once. Not tried meanwhile (owner 12-30: ask only for what is there).
  const locked = t => !!t.lockedNow?.();
  async function due() {
    const held = new Map((await records()).rows().map(r => [r.key, read(r)]));
    const all = await allKey();
    const stale = (k, every) => {
      const r = held.get(k);
      // (A failed attempt is not a keep: "not found" can be a search that missed — asked again within the hour.)
      // (Kept before this node's login build took it, or any list: due now, its list handed over with it.)
      return !r || r.locked || (!r.error && k !== all && (r.onNode === undefined || (r.onNode && r.by !== identity.build) || r.copied !== copies.build)) || Date.now() - (r.full ?? r.at) > (r.error ? RETRY : every);
    };
    return { tables: catalogFirst((await storage.own()).filter(t => !locked(t) && stale(idOf(t), TABLE_EVERY))), all: stale(all, 7 * TABLE_EVERY) };
  }

  // A TABLE NOBODY OPENED (a space not visited for months): keeping keeps what this page opened (`storage.own`), so once
  // a WEEK, with nothing else due, every table this node writes is opened — the account's and each space's, as the
  // Storage page reads them — and is due from then on. Noted per NODE (`every/<its key>`): each writes its own feeds.
  // (EVERY one, 12-29: until then another app's tables and every conversation but a server's were passed over, `all/…`: a
  // document not opened since had no copy. And noted once none of them is due any more, not as they open: a page closed
  // before its turn came left the rest for a week.)
  const allKey = async () => `every/${(await space.account.strict()).self}`;
  let opened = false;
  // Those that did not open, or that this site has no key of: their names.
  async function openEvery() {
    const [mine, spaces] = [await storage.describe({ all: true }), await storage.describeSpaces({ all: true })];
    opened = true;
    return [...mine.filter(t => t.closed).map(t => t.name), ...spaces.flatMap(s => (s.failed ? [s.space.name ?? s.space.kind] : s.tables.filter(t => t.closed).map(t => t.name)))];
  }
  async function openAll() {
    if (opened) await (await records()).put(await allKey(), JSON.stringify({ at: Date.now() }));
    else await openEvery();
  }

  // THIS PERSON's WEBSITES (`sites`): once a day on each node (`sites/<its key>`) looked for, put back where the network
  // lost one, and handed to its login build, a new build at once. Until then only opening Builder looked. Told by the
  // account's own list of tables, so one with no website has nothing read for it.
  let sitesSeen = false;
  async function keepSites() {
    if (sitesSeen) return;
    sitesSeen = true;
    if (!(await storage.has("sites"))) return;
    ctx.background("keep: a website's large pictures", node.idle().then(async () => (await ctx.require("sites")).resume()));
    const [t, me] = [await records(), `sites/${(await space.account.strict()).self}`];
    const had = read(t.rows().find(r => r.key === me && r.value) ?? { value: "null" });
    if (had?.by === identity.build && Date.now() - had.at < TABLE_EVERY) return;
    await node.idle();
    const sites = await ctx.require("sites");
    if (!(await sites.look())) return;
    await t.put(me, JSON.stringify({ by: identity.build, at: Date.now() }));
    ctx.background("keep: the large pictures of websites", sites.lookOutside());
  }

  let running = false;
  let lastCopies = "";
  let said = false;
  // THE ACCOUNT's KEY CHANNEL: its NODE writes it, so no page opens it but a words login's, and the directory never lists
  // it — so it was neither kept nor copied, the one table a new device gets every key from (12-27, live: gone, and a
  // words login got none). Opened here, it is kept, copied and put back with the rest.
  // (Read before it is handed; and RECORDED once read, so a page that finds it gone still names it: a list without it
  // would let its copy go just when it is needed.)
  const openKeys = () => keysOpened().catch(e => ctx.failed("keep", e, `the account's key channel not opened: ${e?.message ?? e}`));
  async function keysOpened() {
    const t = await storage.table(space.tables.channel);
    await t.answer();
    await t.settled;
    if (t.absent) return;
    const r = await records();
    if (!r.rows().some(x => x.key === idOf(t) && x.value)) await r.put(idOf(t), JSON.stringify({ name: t.app, at: 0, error: "not kept yet" }));
  }
  async function tick() {
    if (running || !(await space.account.strict())) return;
    running = true;
    try {
      await openKeys();
      await goOn().catch(e => ctx.failed("keep", e, `what was begun is not gone on with: ${e?.message ?? e}`));
      await letGo().catch(e => ctx.failed("keep", e, `files not let go of on this node: ${e?.message ?? e}`));
      await keepApp().catch(e => ctx.failed("keep", e, `the app not kept on this node: ${e?.message ?? e}`));
      await keepHeads().catch(e => ctx.failed("keep", e, `the tables' heads not kept on this node: ${e?.message ?? e}`));
      await keepBags().catch(e => ctx.failed("keep", e, `the bags not kept on this node: ${e?.message ?? e}`));
      await copyMoved().catch(e => ctx.failed("keep", e, `a table's blocks not copied: ${e?.message ?? e}`));
      await copySiblings().catch(e => ctx.failed("keep", e, `another device's tables not copied: ${e?.message ?? e}`));
      await copyOthers().catch(e => ctx.failed("keep", e, `others' tables not copied: ${e?.message ?? e}`));
      const c = await ctx.optional("keep: the copies", copies.look(), () => null);
      if (c && JSON.stringify(c) !== lastCopies) ctx.log("copies", { what: `${c.copies} of ${c.known} copied, ${Math.round(c.bytes / 1024)} KB; ${c.missing} not on this node now; ${c.back} put back so far${c.full ? `; no room or not yet for ${c.full}` : ""}` });
      lastCopies = JSON.stringify(c);
      if (c && c.copies < c.known) await fillSome().catch(e => ctx.failed("keep", e, `what is not copied not held here for it: ${e?.message ?? e}`));
      // Its records unreadable here (no grant for them on this site yet, say): said once, and tried next time.
      const d = await due().catch(e => {
        if (!said) ctx.failed("keep", e, `not keeping yet: ${e?.message ?? e}`);
        said = true;
        return { tables: [], all: false };
      });
      if (d.tables[0]) await keepOne(d.tables[0]).catch(e => ctx.failed("keep", e, `${d.tables[0].app}: ${e?.message ?? e}`));
      else if (d.all) await openAll().catch(e => ctx.failed("keep", e, `not every table opened: ${e?.message ?? e}`));
      // (Last: the round's own copying first, as a large site's reading and sending takes the node a while.)
      await keepSites().catch(e => ctx.failed("keep", e, `this person's websites not looked for: ${e?.message ?? e}`));
    } finally {
      running = false;
    }
  }
  // THE COPIES MADE, waited for: asked how far it is, the delegate makes the next ones. Until all are, or none was added
  // over a whole look at them (`STILL` questions); then, where some are not, WHOSE. null: no answer.
  const STILL = 24;
  const fault = await ctx.require("fault");
  async function copiesMade(onProgress) {
    await keepHeads();
    await keepBags();
    await copySiblings();
    // (A look with nothing new is asked again a moment later. And one question left unanswered: 12-29, 0.2.160 executed it,
    // and its answer never came.)
    const again = { "not-yet": { tries: STILL, wait: () => 250, report: "never" }, transient: { tries: 3, wait: () => 0, report: "final" } };
    let c = null;
    const more = was => async () => {
      const now = await copies.look();
      if (!now) throw new fault.Fault("transient", "the copies delegate did not answer");
      c = now;
      onProgress({ copies: c.copies, known: c.known });
      if (c.copies < c.known && c.copies <= was) throw new fault.Fault("not-yet", "no more pieces copied yet");
      return c.copies < c.known;
    };
    const made = async () => {
      while (await ctx.optional("keep: the copies", fault.attempt("keep", "the copies made", more(c?.copies ?? -1), { policy: again }), () => false));
    };
    await made();
    if (!c) return null;
    // WHOSE IS NOT WHOLE: pieces the node gave no answer for as they were handed (`short`), or that the delegate has not.
    const left = t => copies.short(`t/${idOf(t)}`).size + ["catalogs", "heads", "siblings"].some(l => copies.short(l).has(idOf(t)));
    const lacking = async () => {
      const no = new Map([...(await noRoom())].filter(([, v]) => !journal(v)));
      const some = c.copies < c.known || c.known >= copies.room; // (else all that was handed is copied)
      const out = [];
      for (const [ts, whose, rank] of [[await storage.own(), ""], [await storage.siblings(), " (another device's)", RANK.siblingBlocks]])
        for (const t of ts) {
          if (isJournal(t.app) || locked(t) || no.has(idOf(t)) || (!left(t) && !some)) continue;
          const has = left(t) ? null : await copies.held(idOf(t));
          // (Its tree not open here: which its pieces are is not known, so never said to be whole.)
          if (!has || behind(t, has) || !t.blocksNow()?.every(id => has.has(id))) out.push({ t, name: `${t.app}${whose}`, n: left(t), rank: rank ?? rankOf(t) });
        }
      return { no, out };
    };
    // HELD HERE, READ AND HANDED AGAIN, twice (12-29: 0.2.160 lost an answer; 1.0.0 did not hold 6 of a table's 95 at the delegate's
    // look, and it looks again only in 5 minutes, or at once when handed). First what is on the network, no more (`fill`); then
    // the whole table asked for, and what is nowhere put again. Not where there is no room.
    let { no, out: not } = await lacking();
    for (let i = 0; i < 2 && not.length && c.known < copies.room; i++) {
      for (const { t, rank, name } of not) {
        onProgress({ name, again: true });
        if (i || !t.blocksNow()) await ctx.optional("keep: read again", node.within(Promise.resolve(t.keep?.({ history: false })), LIMIT), () => null);
        if (!(await ctx.optional("keep: held for its copy", fill(t, rank), () => false))) await copyTree(t, rank, true);
      }
      await keepHeads();
      if (copies.short("siblings").size) siblingHeads = "";
      await copySiblings();
      onProgress({ name: null, again: false });
      await made();
      ({ no, out: not } = await lacking());
    }
    const short = not.reduce((n, x) => n + x.n, 0);
    const lost = await ctx.optional("keep: which pieces", whichPieces(c.known - c.copies, not), () => null);
    // (THOSE OF NO TABLE AS IT IS NOW are not missing: every table's tree and head were looked at, above. An earlier version's,
    // or another account's of this node, which has its own page. Said to be missing, a person could do nothing about them.)
    if (lost?.other) ctx.log("copies", { what: `${lost.other} piece(s) without a copy are of no table of this account as it is now: not counted` });
    return { known: c.known, copies: c.copies, of: c.known - (lost?.other ?? 0) + short + [...no.values()].reduce((n, v) => n + v.n, 0), room: [...no.values()].map(v => v.name), not: not.map(x => x.name), pieces: lost?.names ?? [], other: lost && lost.other !== null ? 0 : null, full: c.known >= copies.room };
  }
  // WHICH PIECES the delegate has no copy of, past the tables named (12-29, live: "1,613 of 1,614 pieces", and nothing said of
  // the one): the heads of tables not open here, what the account and its spaces are found by, others' tables. `other`: those that
  // are none of these, so of no table as it is now (an earlier version's, another account's); null: not all could be asked within ASKING.
  const ASKING = 60000;
  async function whichPieces(n, not) {
    const names = [];
    if (not.length || n <= 0) return { names, other: 0 };
    const until = Date.now() + ASKING;
    const open = new Set([...(await storage.own()), ...(await storage.siblings())].map(idOf));
    const lone = [
      ...singly.map(id => [id, "what your account is found by"]),
      ...[...heads].filter(([id]) => !open.has(id)).map(([id, name]) => [id, `${called(name) || "a table"} (not open here)`]),
      ...[...bagsCopied].map(id => [id, "a list in one of your spaces"]),
    ];
    for (const [id, name] of lone) {
      if (n <= 0) break;
      if (Date.now() > until) return { names, other: null };
      if (!(await copies.has(id))) names.push(name), (n -= 1);
    }
    for (const t of await storage.others()) {
      if (n <= 0) break;
      if (!share.has(idOf(t))) continue;
      if (Date.now() > until) return { names, other: null };
      const has = await copies.held(idOf(t));
      const lacks = has ? (t.blocksNow() ?? []).filter(id => !has.has(id)).length : 1;
      if (lacks) names.push(`${t.app} (another member's)`), (n -= lacks);
    }
    return { names, other: Math.max(0, n) };
  }
  // EVERY TABLE KEPT NOW (the Storage page's button). ONE RUN a page, whoever asks: it goes on while the person is on other
  // pages, and says how far it is to whoever looks (`state`, `onRun`). NOTED for this node (`now/<its key>`) as it begins and
  // as it ends: a page closed or reloaded in between left nothing to see (owner 12-29: "i'm not sure if it is still in
  // progress"), so the next one goes on (`goOn`) with the tables not kept since it began.
  const NOTED = 60000;
  const nowKey = async () => `now/${(await space.account.strict()).self}`;
  const watching = new Set();
  // { at, from: gone on with, done, of, name, blocks: { done, of } of that table, again: a second try, moved: when it last did,
  //   copies, known, end, bad: [name], result }
  let state = null;
  let going = null;
  const said_ = x => {
    state = { ...state, ...x, moved: Date.now() };
    // (Whoever looks never stops the run.)
    for (const f of watching)
      try {
        f(state);
      } catch (e) {
        ctx.failed("keep", e, `how far it is not shown: ${e?.message ?? e}`);
      }
  };
  const now = () => (going ??= everyTable(Date.now()).finally(() => (going = null)));
  async function everyTable(at, from = 0) {
    state = null;
    said_({ at, from });
    // THE RECORDS TOGETHER, once a minute and at the end (12-30, live: one a table, and the table `keep`, a table kept and copied like
    // the rest, was filed anew 18 times in a run, 23 pieces each, as slow as they are on a full node).
    const owed = new Map();
    let paid = Date.now();
    const pay = async () => {
      if (!owed.size) return;
      const rows = [...owed];
      (owed.clear(), (paid = Date.now()));
      await (await records()).putRows(rows);
    };
    const note = async (id, r) => (owed.set(id, JSON.stringify(r)), Date.now() - paid >= NOTED && (await pay()));
    try {
      await (await records()).put(await nowKey(), JSON.stringify({ at }));
      // (Every table opened first: pressed on a page just up, `storage.own` knew of none, and "0 of 0 kept" said nothing.
      // EVERY one, 12-29: what other apps wrote and what was not open was left out.)
      await openKeys();
      let closed, tables, missing;
      const kept_ = new Map(); // a table's id → its record; null: not there
      const bad = t => (r => r === undefined || (r?.error && !r.locked) || r?.damaged)(kept_.get(idOf(t)));
      // THOSE NOT KEPT ARE TRIED AGAIN at the end, twice (12-29, live: two runs of 31 tables left out one and two, never the
      // same ones: a question the node did not answer in time).
      for (let round = 0; round < 3; round++) {
        if (round && !tables.some(bad) && !closed.length && !missing.length) break;
        said_({ name: null, blocks: null, again: round > 0 });
        closed = round ? await ctx.optional("keep: opened again", openEvery(), () => closed) : await openEvery();
        ({ tables, missing } = await storage.ownAnswered());
        // (The journals' copies let go of first: the room is the others'.)
        if (!round) for (const t of [...tables, ...(await storage.siblings())]) if (isJournal(t.app)) await copyTree(t, tables.includes(t) ? rankOf(t) : RANK.siblingBlocks);
        const ts = catalogFirst(tables).filter(bad);
        const before = tables.length - ts.length;
        for (const [i, t] of ts.entries()) {
          said_({ done: before + i, of: tables.length, name: t.app, blocks: null });
          const had = from && !round ? read((await records()).rows().find(r => r.key === idOf(t) && r.value) ?? { value: "null" }) : null;
          // (Gone on with: one kept since it began is not read again; its tree is handed all the same.)
          if (had && !had.error && had.at >= at) await copyTree(t, rankOf(t)), kept_.set(idOf(t), had);
          else kept_.set(idOf(t), await keepOne(t, { quick: true, note, on: blocks => said_({ blocks }) }).catch(e => ({ name: t.app, error: e?.message ?? String(e) })));
        }
      }
      await pay();
      const kept = [...[...kept_.values()].filter(Boolean), ...closed.map(name => ({ name: called(name), error: "not opened" })), ...missing.map(name => ({ name: called(name), error: "not found" }))];
      said_({ done: tables.length, name: null, blocks: null, again: false });
      kept.copies = await ctx.optional("keep: the copies made", copiesMade(said_), () => null);
      const end = { end: Date.now(), of: kept.length, bad: kept.filter(k => (k.error && !k.locked) || k.damaged).map(k => called(k.name)), locked: kept.filter(k => k.locked).map(k => called(k.name)), result: kept.copies };
      said_(end);
      await (await records()).put(await nowKey(), JSON.stringify({ at, ...end }));
      return kept;
    } catch (e) {
      await ctx.optional("keep: the records", pay(), () => null);
      said_({ end: Date.now(), error: e?.message ?? String(e) });
      throw e;
    }
  }
  // What this node's last run came to, or how far this page's is; one another page left unfinished, gone on with here.
  async function goOn() {
    if (going || state) return state;
    const key = await nowKey();
    const r = read((await records()).rows().find(x => x.key === key && x.value) ?? { value: "null" });
    if (going || state || !r) return state ?? r;
    if (r.end) return r;
    going = everyTable(r.at, Date.now()).finally(() => (going = null));
    ctx.background("keep: gone on with", going);
    return state;
  }
  const onRun = f => (watching.add(f), () => watching.delete(f));
  // After the page has settled; then one due table a minute.
  // (A JOB: every minute, two minutes after the page is up, while someone is logged in.)
  (await ctx.require("lifecycle")).job("keep", { every: 60000, delay: 120000, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => tick() });
  return { status: ctx.total("keep.status", () => [], status), now, goOn, onRun };
}
