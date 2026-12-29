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
//   await keep.now()         // every table kept now; their records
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
  const hexOf = (await ctx.require("node")).hex;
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
  async function keepHeads() {
    const rows = (await records()).rows().filter(r => /^[0-9a-f]{64}$/.test(r.key)).map(r => [r.key, read(r)]).sort((a, b) => (b[1]?.at ?? 0) - (a[1]?.at ?? 0));
    const all = new Map([...(await storage.own()).map(t => [idOf(t), t.app]), ...rows.map(([id, r]) => [id, r?.name ?? ""])]);
    if (!all.size) return;
    // (With the catalogs, the first of them: this account's key log, its devices and its inbox.)
    const me = await space.account.strict();
    const { inbox } = await singles();
    const itself = [...(await identity.contractsOf(me.idBytes)), inbox];
    const said = JSON.stringify([itself, [...all].sort()]);
    if (said === headsKept) return;
    const [cats, rest] = [itself, []];
    for (const [id, name] of all) (isCatalog(name) ? cats : rest).push(id);
    const kept = [await onNode("catalogs", { ids: cats }), await onNode("heads", { ids: rest.slice(0, HEADS) })];
    const both = [await copied("catalogs", RANK.catalogs, cats), await copied("heads", RANK.heads, rest.slice(0, HEADS))];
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
  // A TREE COPIED as it is now, with its root (the copy of its head moves with it): where it moved since it last was.
  const rootAt = new Map(); // a table's id → the root copied
  async function copyTree(t, rank, again = false) {
    const [id, root, ids] = [idOf(t), t.rootNow(), t.blocksNow()];
    if (!ids) return false;
    if (!again && rootAt.get(id) === root) return true;
    if (!(await copied(`t/${id}`, rank, ids, { root }))) return false;
    rootAt.set(id, root);
    return true;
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
    const heads = ts.map(idOf).sort().slice(0, HEADS);
    if (heads.join() !== siblingHeads && (await copied("siblings", RANK.siblings, heads))) siblingHeads = heads.join();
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
  // ONE table kept — within LIMIT: a table whose blocks the network lost can take any time to load or ask; past it, it
  // is said so and left due (tried again later), never holding up the tables after it.
  const LIMIT = 120000;
  async function keepOne(t) {
    let timer;
    const out = await Promise.race([
      t.keep(),
      new Promise((_, no) => (timer = setTimeout(() => no(new Error(`${t.app}: not kept in ${LIMIT / 60000} min (its blocks may be missing): tried again later`)), LIMIT))),
    ])
      .catch(async e => {
        // Its own table: this node holds it, so never lost — asked again within the hour.
        await ctx.background("keep: put", (await records()).put(idOf(t), JSON.stringify({ name: t.app, at: Date.now(), error: e?.message ?? String(e) })));
        throw e;
      })
      .finally(() => clearTimeout(timer));
    if (!out) return out;
    const rec = await onNode(`t/${idOf(t)}`, out);
    rec.copied = (await copyTree(t, rankOf(t), true)) ? copies.build : undefined;
    await (await records()).put(idOf(t), JSON.stringify(rec));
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
  async function due() {
    const held = new Map((await records()).rows().map(r => [r.key, read(r)]));
    const all = await allKey();
    const stale = (k, every) => {
      const r = held.get(k);
      // (A failed attempt is not a keep: "not found" can be a search that missed — asked again within the hour.)
      // (Kept before this node's login build took it, or any list: due now, its list handed over with it.)
      return !r || (!r.error && k !== all && (r.onNode === undefined || (r.onNode && r.by !== identity.build) || r.copied !== copies.build)) || Date.now() - r.at > (r.error ? RETRY : every);
    };
    return { tables: catalogFirst((await storage.own()).filter(t => stale(idOf(t), TABLE_EVERY))), all: stale(all, 7 * TABLE_EVERY) };
  }

  // A TABLE NOBODY OPENED (a space not visited for months): keeping keeps what this page opened (`storage.own`), so once
  // a WEEK, with nothing else due, every table this node writes is opened — the account's and each space's, as the
  // Storage page reads them — and is due from then on. Noted per NODE (`all/<its key>`): each writes its own feeds.
  const allKey = async () => `all/${(await space.account.strict()).self}`;
  async function openAll() {
    await storage.describe();
    await storage.describeSpaces();
    await (await records()).put(await allKey(), JSON.stringify({ at: Date.now() }));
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
      // Its records unreadable here (no grant for them on this site yet, say): said once, and tried next time.
      const d = await due().catch(e => {
        if (!said) ctx.failed("keep", e, `not keeping yet: ${e?.message ?? e}`);
        said = true;
        return { tables: [], all: false };
      });
      if (d.tables[0]) await keepOne(d.tables[0]).catch(e => ctx.failed("keep", e, `${d.tables[0].app}: ${e?.message ?? e}`));
      else if (d.all) await openAll().catch(e => ctx.failed("keep", e, `not every table opened: ${e?.message ?? e}`));
    } finally {
      running = false;
    }
  }
  // EVERY table kept now, saying how far it is (`onProgress({ done, of, name })`).
  async function now({ onProgress = () => {} } = {}) {
    const out = [];
    // (Every table opened first: pressed on a page just up, `storage.own` knew of none, and "0 of 0 kept" said nothing.)
    await openKeys();
    await storage.describe();
    await storage.describeSpaces();
    const ts = catalogFirst(await storage.own());
    const of = ts.length;
    let done = 0;
    for (const t of ts) {
      onProgress({ done, of, name: t.app });
      out.push(await keepOne(t).catch(e => ({ name: t.app, error: e?.message ?? String(e) })));
      done += 1;
    }
    return out.filter(Boolean);
  }
  // After the page has settled; then one due table a minute.
  // (A JOB: every minute, two minutes after the page is up, while someone is logged in.)
  (await ctx.require("lifecycle")).job("keep", { every: 60000, delay: 120000, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => tick() });
  return { status: ctx.total("keep.status", () => [], status), now };
}
