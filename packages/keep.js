// KEEP, a service (started by the header, on every page, after the page is up): the LIFECYCLE of this person's data
// (phase 4) — what keeps it on the network with no server. A table's ASSET is every block its current tree reaches;
// KEEPING it asks each block (its HEALTH: per group, WHOLE / DEGRADED / DAMAGED), puts again only those that do not
// answer (rebuilt from their group) and puts the tail's signed state again (`storage` tables' `keep`).
// DUE, with no job list: a table this node writes is due when its record in the account's table `keep` is missing or
// older than a day (a file: a week). PRIVATE FILES too (`files.keep`): every coded file of the account and of each space
// this person is in that not everyone may read — each piece asked (HEALTH per generation), a generation not whole
// rebuilt and its missing fragments made again.
// One table or file at a time, in the background, while any page of the account is open — and the Storage page keeps them all at once on a click.
// PUBLIC MEDIA IS THE NETWORK's TO HOLD (12-28; owner: hosting gigabytes ourselves "is not how freenet works"): nobody's
// node reads a public file again to keep it, not its uploader's either. Any 16 of a generation's 24 pieces rebuild it,
// whoever opens it has its pieces from then on, and makes again those that were gone. A file nobody opens fades.
//
//   const keep = await ctx.require("keep");
//   await keep.status()      // tables: [{ name, at, groups, blocks, whole, degraded, damaged, missing, put, unmade, ms }]
//                            // and files: [{ file: id, space, at, pieces, gens, whole, degraded, damaged, missing, put }]
//   await keep.now()         // every table kept now; their records
//
// PAGE OPEN OR NOT (12-24): a freenet node since 0.2.175 keeps at most 8,192 contracts nobody subscribes to, those read
// least let go first. So what a pass read here is handed to this node's identity (`identity.keepOnNode`: the ids, as a
// list per table, file, and the app itself), which reads each again once a day. Bounded there
// (`KEPT_MAX`): a list that does not fit is not kept (`onNode: false` in its record). A new login build has none of them
// (`by`, the build a list was handed to): each is due again. The tables' HEADS go in two lists at once (`keepHeads`;
// the catalogs' by themselves, the node follows those): a head is one contract with one state, and nothing makes it again
// (12-26: a board, a channel and an account's directory lost, every node full). So is a BAG, a key log, a device list
// (`keepBags`).
export async function start(ctx) {
  const [storage, space, files] = await Promise.all(["storage", "space", "files"].map(n => ctx.require(n)));
  const EVERY = 7 * 86400000; // a FILE kept longer ago than this is due
  // A TABLE: a DAY (owner 10-07, measured: a block of `spacekeys` put 10-06 08:03 was evicted from the owner's node at
  // 19:30, its table last kept 10-04 — a week between keeps let it go unnoticed; a keep rebuilds a missing block from
  // its group and puts it back while the group is still there).
  const TABLE_EVERY = 86400000;
  const RETRY = 3600000; // one that failed: due again after this
  const TRIES = 3; // failures in a row before it is called lost
  // A failure's record: how many in a row (`tries`), and LOST once there are TRIES.
  const failed = async (key, rec) => {
    const was = read((await records()).rows().find(r => r.key === key) ?? { value: "null" });
    const tries = (was?.error ? (was.tries ?? 1) : 0) + 1;
    return { ...rec, tries, ...(tries >= TRIES ? { lost: true } : {}) };
  };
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
    return (await records()).rows().map(read).filter(Boolean);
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
    if (kept.every(k => k.onNode)) headsKept = said;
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
    const mine = await space.mine.strict();
    for (const sp of mine) for (const id of await ctx.cache(bagsAt, sp.id, () => index.spaceBags(sp))) if (bags.found(id)) all.add(id);
    // (Its members: one space a turn. One not read here yet: at a later one.)
    const sp = mine[turn++ % mine.length];
    if (sp) {
      const dids = await ctx.optional("keep: a space's members", conversation.members.strict(sp), () => []);
      for (const did of dids.slice(0, PEOPLE)) for (const id of await identity.contractsOf(didBytes(did))) all.add(id);
    }
    for (const id of [...identity.contractsPut(), ...bags.wrote()]) all.add(id);
    for (const ref of (await yours.open()).slice(0, HEADS)) all.add(await index.pointersId(ref));
    for (const t of await storage.others()) all.add(idOf(t));
    // (Those its members' catalogs name and no page has open: up to OTHERS in all, read as often as this person's own.)
    for (const sp of mine) for (const id of await storage.namedByOthers(sp)) if (all.size < OTHERS) all.add(id);
    const ids = [...all].slice(0, HEADS);
    if (ids.some(id => !bagsKept.has(id)) && (await onNode("bags", { ids })).onNode) for (const id of ids) bagsKept.add(id);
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
    await (await records()).put(idOf(t), JSON.stringify(rec));
    return rec;
  }
  // CATALOGS first: what every other reader needs to find the rest (a space's `x…-tables`, the account's directory).
  const isCatalog = name => /(^|-)tables$|^catalog$/.test(name);
  const catalogFirst = ts => [...ts].sort((a, b) => Number(isCatalog(b.app)) - Number(isCatalog(a.app)));
  // Every coded file where this person reads: the account's, and each space's (null: the account). `open`: anyone may read it.
  async function allFiles() {
    const out = [];
    for (const sp of [null, ...(await space.mine.strict()).filter(s => s.kind === "server")]) for (const row of await files.rows(sp)) out.push({ sp, row, key: `f/${sp?.id ?? ""}/${row.id}`, open: row.pub ?? row.n === -1 });
    return out;
  }
  const privateFiles = async () => (await allFiles()).filter(f => !f.open);
  // WHAT THIS NODE WAS HANDED OF PUBLIC MEDIA (pages before 12-28: every file of one's own, and what one played — the
  // rows of the account's table `kept`) LET GO: it filled the room the tables and the app need. Once a login build on each
  // node (`let/<its key>`: a new build has none of it); then only a file made public since, by its record.
  async function letGo() {
    const t = await records();
    const me = `let/${(await space.account.strict()).self}`;
    const done = read(t.rows().find(r => r.key === me && r.value) ?? { value: "null" })?.by === identity.build;
    const had = new Set(t.rows().filter(r => r.key.startsWith("f/") && r.value).map(r => r.key));
    const open = (await allFiles()).filter(f => f.open).map(f => f.key);
    const names = open.filter(k => !done || had.has(k));
    if (!done) {
      const played = await storage.table("kept");
      await played.settled;
      names.push(...[...played.rows(), ...(played.removed?.() ?? [])].map(r => r.key).filter(k => k.startsWith("w/")));
    }
    for (const name of new Set(names)) {
      // (No answer: the rest at a later turn.)
      if (!(await identity.keepOnNode(name, []))) return;
      if (had.has(name)) await t.remove(name);
    }
    if (!done) await t.put(me, JSON.stringify({ by: identity.build, at: Date.now() }));
  }
  async function keepFile({ sp, row, key }) {
    let timer;
    const out = await Promise.race([files.keep(sp, row), new Promise((_, no) => (timer = setTimeout(() => no(new Error(`not kept in ${LIMIT / 60000} min: tried again later`)), LIMIT)))])
      .catch(e => ({ id: row.id, at: Date.now(), error: e?.message ?? String(e) }))
      .finally(() => clearTimeout(timer));
    let rec = { ...(await onNode(key, out)), file: row.id, space: sp?.id ?? null };
    delete rec.id;
    if (rec.error) rec = await failed(key, rec);
    await (await records()).put(key, JSON.stringify(rec));
    return rec;
  }
  async function due() {
    const held = new Map((await records()).rows().map(r => [r.key, read(r)]));
    const all = await allKey();
    const stale = (k, every) => {
      const r = held.get(k);
      // A FAILED attempt is not a keep. "Not found" can be a search that missed (asked again within the hour) or a
      // loss (no node holds it — this one neither): after TRIES failures it is LOST, said so, and never asked again.
      if (r?.lost) return false;
      // (Kept before this node's login build took it, or any list: due now, its list handed over with it.)
      return !r || (!r.error && k !== all && (r.onNode === undefined || (r.onNode && r.by !== identity.build))) || Date.now() - r.at > (r.error ? RETRY : every);
    };
    return { tables: catalogFirst((await storage.own()).filter(t => stale(idOf(t), TABLE_EVERY))), files: (await privateFiles()).filter(f => stale(f.key, EVERY)), all: stale(all, EVERY) };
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
  let said = false;
  async function tick() {
    if (running || !(await space.account.strict())) return;
    running = true;
    try {
      await letGo().catch(e => ctx.failed("keep", e, `public files not let go of on this node: ${e?.message ?? e}`));
      await keepApp().catch(e => ctx.failed("keep", e, `the app not kept on this node: ${e?.message ?? e}`));
      await keepHeads().catch(e => ctx.failed("keep", e, `the tables' heads not kept on this node: ${e?.message ?? e}`));
      await keepBags().catch(e => ctx.failed("keep", e, `the bags not kept on this node: ${e?.message ?? e}`));
      // Its records unreadable here (no grant for them on this site yet, say): said once, and tried next time.
      const d = await due().catch(e => {
        if (!said) ctx.failed("keep", e, `not keeping yet: ${e?.message ?? e}`);
        said = true;
        return { tables: [], files: [], all: false };
      });
      if (d.tables[0]) await keepOne(d.tables[0]).catch(e => ctx.failed("keep", e, `${d.tables[0].app}: ${e?.message ?? e}`));
      else if (d.files[0]) await keepFile(d.files[0]);
      else if (d.all) await openAll().catch(e => ctx.failed("keep", e, `not every table opened: ${e?.message ?? e}`));
    } finally {
      running = false;
    }
  }
  // EVERY table and private file kept now, saying how far it is (`onProgress({ done, of, name })`).
  async function now({ onProgress = () => {} } = {}) {
    const out = [];
    // (Every table opened first: pressed on a page just up, `storage.own` knew of none, and "0 of 0 kept" said nothing.)
    await storage.describe();
    await storage.describeSpaces();
    const ts = catalogFirst(await storage.own());
    const fs = await privateFiles();
    const of = ts.length + fs.length;
    let done = 0;
    for (const t of ts) {
      onProgress({ done, of, name: t.app });
      out.push(await keepOne(t).catch(e => ({ name: t.app, error: e?.message ?? String(e) })));
      done += 1;
    }
    for (const f of fs) {
      onProgress({ done, of, name: `file ${f.row.id.slice(0, 8)}` });
      out.push(await keepFile(f));
      done += 1;
    }
    return out.filter(Boolean);
  }
  // After the page has settled; then one due table a minute.
  // (A JOB: every minute, two minutes after the page is up, while someone is logged in.)
  (await ctx.require("lifecycle")).job("keep", { every: 60000, delay: 120000, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => tick() });
  return { status: ctx.total("keep.status", () => [], status), now };
}
