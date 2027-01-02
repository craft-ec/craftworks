// WHO WRITES, AND WHERE IT IS LISTED, a part of `storage` (packages/storage.js): the account's directory, each writer's
// catalog of its tables, a space's writers as its acts say them, and the bag its devices are listed in.
export const start = async ctx => our => {
  const {
    space, Fault, core, glue, onContract, Core, feed, nodeDoor, bytes, hex, enc, dec, CATALOG, CHANNEL, ANY_GRANT,
    whenListedIn, tail, table,
  } = our;

  // A feed's own current rows, merged alone: `[{ key, value, id }]` (text; its deletes left out).
  const decoded = rows => rows.map(r => ({ key: dec.decode(r.key), value: dec.decode(r.value), id: r.id }));
  const own = t => decoded(Array.from(feed.merge_feeds([[bytes(t.owner), t.raw()]])));
  // A space's table anyone reads (its own name starts `pub-`), and whose writers an OPEN list names.
  const isPublicTable = name => /^x[0-9a-f]{12}-pub-/.test(name);
  // MERGED ROWS (`feed`): each key's current version — or, where the table's READER ADMITS versions (`t.admit(rule)`),
  // the first version it admits, best first (`feed::ranked`: the same order), so a version it refuses never displaces
  // the one it names (10-20: a viewer's edit replaced a shared note). A DELETE is judged against the version it removes
  // (`removes`: the next one this reader admits) — refused, the row stands.
  // (`gone`, a list: filled with the rows TAKEN OUT, `{ key, id }` — a deletion that stands, its version's id.)
  const mergedRows = (feeds, admit = null, gone = null) => {
    if (!admit && !gone) return decoded(Array.from(feed.merge_feeds(feeds)));
    const out = [];
    for (const k of Array.from(feed.ranked_feeds(feeds))) {
      const key = dec.decode(k.key);
      const vs = Array.from(k.versions).map(x => ({ key, value: x.value == null ? null : dec.decode(x.value), id: x.id }));
      // (Each judged with the key's versions beside it — `all`, best first: whose the row is is its OLDEST version's.)
      for (let i = 0; i < vs.length; i++) {
        const v = vs[i];
        if (v.value != null) {
          if (!admit || admit(v, vs)) out.push(v);
          else continue;
          break;
        }
        const removes = vs.slice(i + 1).find(x => x.value != null && (!admit || admit(x, vs)));
        if (!removes || !admit || admit({ ...v, removes }, vs)) {
          gone?.push({ key, id: v.id });
          break;
        }
      }
    }
    return out;
  };
  // A CATALOG's tables: its rows but `HERE` — the row a member's catalog of a space is made with, the first time it
  // opens the space, so a catalog that is not there means a member never there (never asked for it in vain).
  const HERE = "~here";
  const listedIn = cat => own(cat).filter(r => r.key !== HERE);
  // HAS the account a table of this name? What its catalogs say, the table never opened nor its key asked for. A catalog
  // not read (R2) may list it: yes.
  async function has(name) {
    const sp = await space.account.strict();
    if (!sp) return false;
    const cats = await Promise.all([sp.self, ...(await writers(sp.self))].map(catalogOf));
    await Promise.all(cats.map(c => c.answer?.()));
    return cats.some(c => placeOf(c, name) !== "unlisted");
  }
  // ONE CATALOG MODEL. A catalog is a writer's list of its tables, COMPLETE: a table it does not list it has none of
  // (never looked for). A node's holds versions; the account's DIRECTORY (its channels and nodes) and a person's CARD
  // (their public tables) hold plain rows.
  const plain = cat => cat?.isDirectory === true || cat?.plainCatalog === true;
  // A table's PLACE, the one reader of it: "unlisted" (not listed: none), "none" (listed, never made), "blinded" (at
  // its blinded name), "listed" (a table found by its name: there) — or "unknown": R2 (FOUNDATION.md §2), "not
  // listed" is an answer only when the catalog was READ (present, or answered absent); a catalog silent or unreadable
  // lists nothing either way.
  // DECIDED (R5, the one rule — `space.mine`'s too): no state kept (a table read whole), or the node answered present
  // or absent. Anything else (unknown, unreadable) is never the answer "not in it".
  const decided = st => !st || st.s === "present" || st.s === "absent";
  // THE DIRECTORY IS COMPLETE ONLY AS IT WAS FOUNDED (12-26, every node full: the directory's head let go, its page answered
  // "not there"; it made a new one, and everything the lost one listed was "never made" — the account opened empty): one
  // without its founding row (`CATALOG`, `at`: put with the account) says what it lists, never what the account has none of.
  const founded = cat => {
    if (!cat?.isDirectory) return true;
    try {
      return !!JSON.parse(cat.rows().find(r => r.key === CATALOG)?.value ?? "{}")?.at;
    } catch {
      return false;
    }
  };
  const decidedCatalog = cat => decided(cat?.state) && founded(cat);
  const placeOf = (cat, n) => {
    if (!decided(cat?.state)) return "unknown";
    const r = (plain(cat) ? cat.rows() : own(cat)).find(x => x.key === n && x.value);
    // (`data::catalog_place`, the node's too.)
    return r ? Core.catalog_place(r.value) : founded(cat) ? "unlisted" : "unknown";
  };
  // NOTE a table's place in a catalog this account writes, the one writer of it: "blinded", "none" or "listed".
  const notePlace = (cat, n, p) => {
    if (placeOf(cat, n) === p) return Promise.resolve();
    const v = Core.catalog_value(p, Date.now());
    return plain(cat) ? cat.put(n, v) : versioned(cat, n, v, own(cat).find(r => r.key === n)?.id);
  };
  // "NOT THERE" OF A TABLE THAT WAS MADE is one node's word, and a node cut off from the others, whose own copy it deleted, says it too.
  // Written at once, the one new row stood in the place of all there was once the others were reached again (12-31, k186: 1 row
  // of 60 left). So it is not written until the node has said so for GONE_FOR, over reloads too (`upkeepMark`, let go after GONE_OVER
  // unasked; `alone`: the directory and the catalogs, known to the page alone, as the marks are kept in the first).
  // MADE: its catalog or this account's card LISTS it (noted once a node took it), or its identity signed MANY steps. (Not from the second on: a
  // table whose first saves no node took, its page then loaded again, was signed that far and never made.)
  // Never made: written at once. AN OLDER COPY PUT BACK in its place by this page (`copies`): the steps after it are the others' too.
  const [GONE_FOR, GONE_OVER, GONE, MANY] = [3600e3, 3 * 3600e3, "gone", 8];
  function goneGuard({ app, idHex, listed, alone }) {
    let [absent, older, since, failed] = [false, false, null, 0]; // (`failed`: the last step this page signed while it was not there that did not land)
    let marked = false; // by this page: taken away again once it is found
    const mark = async at => {
      const all = (await our.upkeepMark(GONE)) ?? {};
      await our.setUpkeepMark(GONE, Object.fromEntries([...Object.entries(all).filter(([k, v]) => k !== idHex && Date.now() - v[1] < GONE_OVER).slice(-50), ...(at ? [[idHex, at]] : [])]));
    };
    const found = () => ((since = null), marked && ((marked = false), ctx.background("storage: a table found again", mark(null))));
    const made = async () => !!(typeof listed === "function" ? await listed() : listed);
    async function check(step = 0) {
      if (!older && (!absent || (step && step <= failed) || !(step >= MANY || (await made())))) return;
      const now = Date.now();
      let from = (since ??= now);
      if (!alone) {
        const marks = (await ctx.optional("storage: when a table was gone", our.upkeepMark(GONE), () => null)) ?? {};
        const [at, last = 0] = marks[idHex] ?? [];
        if (at && now - last < GONE_OVER) (marked = true), (from = Math.min(from, at));
        if (now - from < GONE_FOR && now - last >= 60000) (marked = true), ctx.background("storage: when a table was gone", mark([from, now]));
      }
      if (now - from >= GONE_FOR) return;
      throw new Fault("not-yet", `${app}: not saved, what is there not found`, { message: `${app}: not saved — this node does not find what is already saved there${step ? ` (signed through step ${step})` : ""}: not written over`, d: { app, still: "Your node can't find what is already saved there, so nothing was written over it. It may be cut off from other nodes" } });
    }
    return { made, check, read: is => ((absent = is), is ? (since ??= Date.now()) : older || found()), putBack: () => ((older = true), (since ??= Date.now())), failed: seq => absent && (failed = Math.max(failed, Number(seq) || 0)) };
  }
  // A write to a feed, as a VERSION replacing `after` (the id of the version current where it is written).
  // (`user`: the person's own save — said by the `save` machine; carried from the merged table's put.)
  const versioned = (t, key, value, after, user) => versionedRows(t, [[key, value, after]], user);
  // MANY VERSIONS in as few steps as the tail takes (`putRows`): `[[key, value, after]]`.
  // (`value` a function: called as each step is made — a step made again asks it again.)
  const versionedRows = (t, rows, user, said) => {
    const made = value => (value === null ? undefined : enc.encode(typeof value === "function" ? value() : value));
    return t.putRows(rows.map(([key, value, after]) => [key, () => feed.version(bytes(t.owner), t.tailNext(), after ?? "", made(value))]), user, rows, said);
  };

  // THE DIRECTORY: the account's shared catalog (its data key). Its rows: its channels and public tables found by name,
  // and `node:<key>` for every node that has feeds; its `CATALOG` row keeps upkeep's marks. Made with the account.
  our.directoryOpen = null;
  our.directoryTail = null; // the directory, once open: a catalog of plain rows (a node's catalog: versions)
  const dirWatchers = new Set();
  function watchDirectory(fn) {
    dirWatchers.add(fn);
    if (our.directoryTail) our.directoryTail.onChange(fn);
    else ctx.background("storage: directory", directory());
  }
  function directory() {
    const p = (our.directoryOpen ??= (async () => {
      const sp = await space.account.strict();
      const d = await tail(sp.shared, CATALOG, { known: sp.fresh ? false : null, catalogKey: true });
      d.isDirectory = true; // (Its own mark: one a caller still holds after it was opened again is no other catalog.)
      await d.answer();
      if (d.absent && sp.fresh) await d.put(CATALOG, JSON.stringify({ at: Date.now() }));
      our.directoryTail = d;
      // EVERY DIRECTORY WATCHER on the directory as it is NOW, and told once (it may list new devices): a directory
      // REOPENED when keys arrive (`reopenAfterKeys`) is a new tail — a watch kept on the old one heard nothing more
      // (fx 10-26, K8.5: the account's tree kept a generation, the directory reopened, and an open table never read a
      // second device's feed).
      for (const fn of dirWatchers) (d.onChange(fn), ctx.background("storage: directory watcher", Promise.resolve().then(fn)));
      return d;
    })());
    // R4: a directory that did not open is asked again next time.
    ctx.optional("storage: p", p, () => our.directoryOpen === p && (our.directoryOpen = null));
    return p;
  }
  // Whether the directory lists `name`: not listed (false) is never looked for; listed (null) is read.
  const inDirectory = (d, name) => (["none", "unlisted"].includes(placeOf(d, name)) ? false : null);
  async function listInDirectory(key) {
    const d = await directory();
    if (d.rows().some(r => r.key === key)) return;
    await d.put(key, Core.catalog_value("blinded", Date.now())); // made new: at its blinded name
  }

  const makingHere = new Set();
  // A WRITER's CATALOG feed: the tables it has a feed of. Known to exist once the directory lists its node.
  async function catalogOf(writer) {
    const d = await directory();
    // Not listed — never made — only when the directory was READ (R2); otherwise it is read.
    const notListed = decidedCatalog(d) && !d.rows().some(r => r.key === `node:${writer}`);
    // (LISTED BY THIS PAGE, which makes it next: nothing to look for yet, and it follows what it makes.)
    const t = tail(writer, CATALOG, { known: notListed ? false : null, catalogKey: true, beforeCreate: () => (makingHere.add(writer), listInDirectory(`node:${writer}`)) });
    return notListed ? whenListedIn(d, () => !makingHere.has(writer) && d.rows().some(r => r.key === `node:${writer}`), t) : t;
  }
  // The other writers whose feeds count: the nodes the directory lists, those the account's group holds (where it is
  // kept; elsewhere every listed node, until membership is gossiped in the feeds).
  async function writers(me) {
    const d = await directory();
    const listed = d.rows().filter(r => r.key.startsWith("node:")).map(r => r.key.slice(5));
    const members = await ctx.optional("storage: writers", (await ctx.require("membership")).writers(), () => null);
    // EVIDENCE OF THE DIRECTORY BEHIND (VERSIONED COPIES, FOUNDATION §2 — G2c 3c/3d.7): the account's tree places a
    // device the directory as held here does not list — a device lists itself in the directory as it makes its catalog,
    // so a step this copy lacks names it: the directory's NEXT step read from its copy (`node.versioned`), and again past
    // it while the evidence stands. (Live k87-rot #1 on 85a5de0: fx's directory held at seq 3 for 2.5 min — fy's listing
    // at seq 4 pushed to fx's node and lost — while its tree had placed fy: fy's pins feed never opened.)
    const unlisted = (members ?? []).filter(k => k !== me && !listed.includes(k));
    // (Evidence only: never the writers' answer — a copy that cannot be asked leaves it as it is.)
    if (unlisted.length && d.id)
      try {
        nodeDoor.versioned(hex(d.id), core.tail_seq(d.id) + 1, `(the account's tree places ${unlisted.map(k => k.slice(0, 8)).join(",")}, its directory does not list it)`);
      } catch (e) {
        ctx.log("read", { what: `the directory's next step not asked: ${e?.message ?? e}` });
      }
    // (A directory not whole — `founded`: the group's word, whoever it lists.)
    return (members && !founded(d) ? members : listed).filter(k => k !== me && (!members || members.includes(k)));
  }

  // A CHANNEL: one shared tail, listed in the directory before it is made.
  async function channel(name) {
    const sp = await space.account.strict();
    // The DIRECTORY is not asked: a node that just logged in with the words cannot open it yet — it is sealed with the
    // account's epoch keys, which this very channel's escrows give it (10-12: every words login on a new node failed
    // here — "tables: its tree is sealed with a key this page does not hold"). The channel is keyed by the account's
    // data key, which the words give.
    // So the directory never decides that the channel is ABSENT: a sealed directory reads as empty on such a node, and
    // "not listed" made it start a SECOND group for the account (fx/fy 10-12: "this node created the account's group"
    // instead of joining it). The channel is always read for what it is.
    // A REGISTRATION's channel cannot exist yet (the account was made this moment): known absent, never waited on
    // (audit 10-13: on a slow node the long read ended undecided and the new group was never made) — until its NODE,
    // which alone makes it, has decided on the account (below): read from then on.
    const t = tail(sp.shared, name, { known: sp.fresh && channelMadeFor !== sp.shared ? false : null, beforeCreate: () => ctx.background("storage: listInDirectory", listInDirectory(name)) });
    if (sp.fresh) await directory(); // (made with the account)
    return t;
  }
  // THE CHANNEL ITS NODE MADE, READ (12-23, k95-long-tree on c5842068: the page that registered kept the channel as
  // assumed absent until it was loaded again — no key change of its node seen, and words changed on that page would
  // have found no escrow to seal again). The node's first decision on the account (`craftworks:node-decided`) ends the
  // assumption: opened once more as unknown, which reads and follows it (`tailAt`, R4). The page's reads for its node
  // had filled it unseen until they went (919dd75); the directory never lists it (no page makes it).
  let channelMadeFor = null; // the account (its data key) whose node decided on it here
  addEventListener("craftworks:node-decided", ({ detail }) => {
    if (!/^0+$/.test(String(detail?.space ?? ""))) return;
    ctx.background("storage: the channel its node made", space.account.strict().then(sp => {
      if (!sp?.fresh || channelMadeFor === sp.shared) return;
      channelMadeFor = sp.shared;
      return channel(CHANNEL);
    }));
  });
  // THE SPACE's MEMBERS and their CURRENT devices: the group's members whose credential is really their DID's (signed
  // by the data key its key log names — a credential names any DID it likes), each DID's devices (`directory.devices`:
  // the one resolution). → { members: [{ did, key, index }], devices: [[did, nodes]], nodes }.
  // A SPACE's LIST as its acts say it (`roles.setRoster`, each replay): the accounts whose devices write there (K8.1,
  // 10-22 — the list, not the MLS group, is who is in a space). Each change tells the space's scope (`craftworks:roster`):
  // a new member's feeds gathered, their acts replayed, the list widened until nobody new is named.
  const rosters = new Map(); // space id → [did], sorted
  function setRoster(id, dids) {
    const next = [...new Set(dids)].sort();
    if (rosters.get(id)?.join(",") === next.join(",")) return;
    rosters.set(id, next);
    if (bags.has(id)) ctx.optional("storage: mend list", bags.get(id).then(b => b.mend()), () => null);
    dispatchEvent(new CustomEvent("craftworks:roster", { detail: { space: id } }));
  }
  // THE TABLES JUDGED ROW BY ROW (the acts by the replay, key operations by our check): read from every device the
  // writers bag names with its account, its devices confirming it — a self-joiner's `join` act is read before the list
  // names it (K8.3: no MLS entry brings their feeds in any more). Every other table: the list's.
  // (A space's `about` too — each row its description, taken only where its owner and nonce prove the id (`upkeep`):
  // read by an account whose list lost the space, before any list of it is read here — 12-09, the owner's gate-2.)
  const SELF_JUDGED = /-(acts|pub-acts|pub-keyops|about)$/;
  const lateOnes = new Map(); // people gone on without (DID) → the spaces told once their devices are here
  async function currentWriters(sp, name = "") {
    const directory = await ctx.require("directory");
    let listed = rosters.get(sp.id) ?? [];
    if (SELF_JUDGED.test(name)) {
      const b = await ctx.optional("storage: writersBag", writersBag(sp), () => null);
      const named = [...new Set(b?.dids?.values() ?? [])].filter(d => !listed.includes(d));
      // (One whose card does not name the device: their whole list a moment at most, and the space's watchers told if it does
      // later. Someone who left names no device, and their list was waited for as long as nobody answered.)
      const { within, WAIT } = nodeDoor;
      const ok = await Promise.all(named.map(async d => {
        const holds = ws => ws.some(w => b.dids.get(w) === d);
        if (holds(await directory.devicesSoon(d))) return true;
        const whole = directory.devices(d).then(holds);
        const now = await within(whole, WAIT.hint, null);
        if (now === null) ctx.background("storage: a named writer, read behind", whole.then(it => it && dispatchEvent(new CustomEvent("craftworks:roster", { detail: { space: sp.id } }))));
        return !!now;
      }));
      listed = [...listed, ...named.filter((_, i) => ok[i])];
    }
    // WHOSE DEVICES are read (`account::reading_dids`, the node's too): the listed, the owner.
    const dids = JSON.parse(glue.CraftworksCore.reading_dids(JSON.stringify(listed), sp.governance?.owner ?? undefined));
    // (Never held up by one of them: `devicesSoon`, whose watchers are told when the rest is read.)
    // (…NOR BY ONE WHOSE KEY LOG OR CARD IS SLOW: after a moment the list goes on without them, said so (`devicesWhy`: it is
    // not whole), and the space is told when they come. 12-30: a space's page waited for the slowest of all its people.)
    const sets = await Promise.all(dids.map(async d => {
      const { within, WAIT } = nodeDoor;
      const read = directory.devicesSoon.strict(d);
      // (Its owner's are waited for: its rules start with them, and a visitor, who knows nobody else, was told "for its
      // members" of an open space.)
      if (d === sp.governance?.owner) return read;
      const now = await within(read, lateOnes.has(d) ? 100 : WAIT.hint, null);
      if (now) return now;
      directory.devicesLate(d, true);
      if (!lateOnes.has(d)) lateOnes.set(d, new Set());
      const spaces = lateOnes.get(d);
      if (!spaces.has(sp.id)) {
        spaces.add(sp.id);
        ctx.background("storage: a member's devices, read behind", read.finally(() => (spaces.delete(sp.id), spaces.size || lateOnes.delete(d), directory.devicesLate(d, false))).then(() => dispatchEvent(new CustomEvent("craftworks:roster", { detail: { space: sp.id } }))));
      }
      return [];
    }));
    const devices = dids.map((d, i) => [d, sets[i]]);
    return { members: dids.map(did => ({ did })), devices, nodes: [...new Set(sets.flat())] };
  }
  // WHO WROTE A SPACE's ROWS — THE ONE MAP (owner 10-16: "any question about access should be centralized"): its
  // members' current devices and its DEPARTED writers (a member put out, or a device dropped from its account — the
  // space's `departed` table), combined by the core (`space_writers` = `craftworks_account::writers`, the node's too):
  // `{ members, byNode: Map(node → { did, caps }) }` (`caps`: a departed writer's — counted up to there).
  // From OUTSIDE (`roster`: the DIDs its public acts name; `departedRows`: its `pub-departed`): the same rule.
  // `name`: a table's — a self-judged one (the acts) maps the writers bag's named devices too (K8.3).
  async function writersOf(sp, { roster = null, departedRows = null, name = "" } = {}) {
    const directory = await ctx.require("directory");
    const cur = roster ? { members: [], devices: await Promise.all(roster.map(async d => [d, await directory.devicesSoon(d)])) } : await currentWriters(sp, name);
    const rows = departedRows ?? (await (async () => {
      const t = await our.merged(space.tableOf(sp, "departed"), sp);
      await t.settled;
      return [...t.rows(), ...t.each()]; // (its current rows, then each writer's own: `account::departed_row` chooses)
    })());
    // (WHOSE a departed device was: every device its account has had, asked only of the accounts these rows name whose
    // devices are known here. Not read: the row says it alone, as before.)
    const named = new Set(rows.filter(r => r.value).map(r => (/"did":"(did:[^"]+)"/.exec(r.value) ?? [])[1]));
    const ever = await Promise.all(cur.devices.filter(([d]) => named.has(d)).map(async ([d]) => [d, await ctx.optional("storage: every device they had", directory.devicesEverSoon(d), () => [])]));
    const departed = rows.filter(r => r.value).map(r => [r.key, r.value, r.id?.slice(0, 64) ?? null]);
    const list = JSON.parse(glue.CraftworksCore.space_writers(JSON.stringify(cur.devices), JSON.stringify(departed), JSON.stringify(ever)));
    return { members: cur.members, byNode: new Map(list.map(w => [w.node, { did: w.did, caps: w.caps }])) };
  }

  // A SCOPE: a space seen from this node — who writes in it, where each writer lists its tables, how its tails open.
  // The account: the directory names its nodes, their catalogs are account tables. Another space: its GROUP's members write, each listing the space's tables in its own catalog
  // feed of the space; every tail of it is the space's (sealed with its epoch keys, signed in it).
  function scopeOf(sp) {
    if (sp.kind === "account")
      return {
        key: "account",
        self: sp.self,
        opts: name => ({ catalogKey: ANY_GRANT.has(name) }),
        writers: () => writers(sp.self),
        // New nodes of the account: listed in its directory.
        // New devices: the directory lists them, AND the account's group holds them (`writers`) — either can come
        // second, so both are watched (fx 10-26: the directory changed before the group took the second device in;
        // nothing checked again when it did, and its rows were never read).
        // (And the MEMBERS table — whose rows `membership.writers` reads: a device's credential arriving there is a writer
        // NOW; 10-30, k87-rot: fy's row arrived after fx's pins table checked its writers, and nothing checked again.)
        watch: fn => (
          watchDirectory(fn),
          ctx.background("storage: keys watch", ctx.require("keys").then(k => k.onChange(fn))),
          ctx.background("storage: members watch", ctx.require("space").then(s => table(s.tables.members)).then(t => t.onChange(fn)))
        ),
        catalogOf,
      };
    return {
      key: sp.id,
      self: sp.self,
      // A PUBLIC table of the space (its own name starts `pub-`: a public board, the public acts): written in the
      // clear, so anyone reads it; still signed in the space (only its members write it).
      opts: name => ({ space: sp, public: isPublicTable(name) }),
      // Its WRITERS BAG: who has a catalog here (`index`'s sealed bag of the space). Its writers are read from it.
      bag: fresh => writersBag(sp, fresh),
      list: ws => listWriters(sp, ws),
      // Its WRITERS NOW: every current device of every member (`writersOf`'s current part) — this device's siblings too.
      writers: async name => (await currentWriters(sp, name)).nodes.filter(k => k !== sp.self),
      // New writers: a member's devices changed (their card), or the members did (the group moved).
      // New writers: the LIST changed (`craftworks:roster`), a listed account's devices did (their card), or — while
      // migrating — the MLS group moved.
      watch: fn => {
        const mine = e => !e.detail?.space || e.detail.space === sp.id;
        addEventListener("craftworks:keys", e => mine(e) && fn());
        ctx.background("storage: async", (async () => {
          const directory = await ctx.require("directory");
          const watched = new Set();
          const each = async () => {
            for (const d of (await currentWriters(sp)).members.map(m => m.did)) if (!watched.has(d)) watched.add(d), directory.onDevices(d, fn);
          };
          await each();
          addEventListener("craftworks:roster", e => e.detail?.space === sp.id && (fn(), ctx.background("storage: watch", each())));
        })());
      },
      // This device's catalog listed in the space's writers bag once it is MADE: a listed catalog is one that is there.
      catalogOf: w =>
        tail(w, sp.tables.catalog, {
          space: sp,
          // (A space this page made: nothing of this device's was there, so none to look for. Its node may make it first, for
          // the key operations it writes: this page's own first write then says so (`WouldFork`), and it is read.)
          ...(w === sp.self && space.madeHere?.has(sp.id) ? { known: false } : {}),
          ...(w === sp.self ? { afterCreate: () => listWriters(sp, [w]).catch(e => ctx.failed("storage", e, `${sp.name ?? sp.id}: listing this device as a writer: ${e?.message ?? e}`)) } : {}),
        }),
      // DEPARTED writers (removed, banned, left): the space's table `departed` — written by the member who took their
      // nodes out of the group, BEFORE the commit — gives each node's feeds' last sequence then (`heads`), and what
      // they wrote up to there still counts; nothing after (they keep older epochs' keys). The table itself: none.
      departedTable: () => our.merged(space.tableOf(sp, "departed"), sp),
      departed: name => name !== space.tableOf(sp, "departed"),
    };
  }

  // A writer's catalog not there yet (a device that has not written here): asked again, soon at first (it may be
  // writing now), then less and less often, to every 15 min — each ask of a missing contract is a whole network search
  // (6 s to over a minute on the node). ONE poll per catalog, however many tables wait on it (each follows its changes).
  // Followed through the door (R6): the door alone asks again on its backoff, and says when it appears.
  const polled = new Set();
  function absentCatalog(c) {
    if (polled.has(c)) return;
    polled.add(c);
    const stop = onContract(our.hexOf(c.id), () => ctx.background("storage: c.reread", c.reread().then(() => !c.absent && (polled.delete(c), stop()))));
  }

  // A TABLE: the merge of its writers' feeds, and this node's feed to write.
  // A SPACE's WRITERS BAG (`index`'s sealed bag): the members' devices that have a catalog there — each listed BEFORE
  // its catalog is made (`catalogOf`), so it is the whole list: nobody's catalog is asked for before they have one.
  // Read once per space (again when asked).
  const bags = new Map(); // space id → Promise<{ set }>
  const copied = new Set(); // `space|writer` listed again with the space's own key
  const workListed = new Set(); // space ids whose work list this page made for a space from before work lists
  // AN ENTRY PUSHED OUT OF A FULL LIST IS PUT BACK (12-27: a bag keeps 1,024 entries, the most worked, and says nothing of
  // what goes). Gone with a device's `{ w, did }`: whose device it is, so a device or a member new here never read that
  // account's `join` — "not saved: its keys are not ready to write with", for good, its bare entry there or not. Whoever
  // reads the list and knows the space's members puts it back (the same bytes from everyone: `index.spacePoint`): each
  // member's device named without its account, or read in the list before and gone now; and, the list FULL, one not in
  // it at all whose catalog here is there (looked for once a page: elsewhere a device not listed has none, and a feed
  // nobody made is a 60 s not-found).
  // …AND READ AGAIN UNTIL IT IS SEEN THERE: put back while others are still being added, it can go out again before
  // anyone read it there (12-27, k140: put back at the 14 bits its copy asked for, gone within half a second as the list
  // rose to 15, and never tried again: a new device and a newcomer refused for good). Looked for 15 s after, each wait
  // twice the last, 6 times; seen there, it is as new.
  const seenListed = new Set(), mended = new Map(); // `space|writer`; `space|writer|did` put back by this page → { n, until }
  const MEND_AGAIN = 15000, MEND_MOST = 6;
  const mending = new Map(); // space id → looks still to come (what a look needed was not read: again, 15 s to 2 min apart)
  async function mendList(sp, b) {
    if (!sp.self || !(b.set.has(sp.self) || seenListed.has(`${sp.id}|${sp.self}`))) return; // (its own can be the one gone)
    for (const w of b.set) seenListed.add(`${sp.id}|${w}`);
    const [index, directory] = [await ctx.require("index"), await ctx.require("directory")];
    const name = sp.name ?? sp.id.slice(0, 8), short = [];
    // (WHO: the list as replayed here, and, the list full, whom the node's tree places: a page opened since reads no
    // `join` of an account pushed out either, but its node placed it while it could.)
    const placed = b.full ? await ctx.optional("storage: mend list", ctx.require("members").then(m => m.group(sp).accounts()), () => []) : [];
    if (b.full && !placed.length) short.push("whom its node places");
    for (const did of new Set([...(rosters.get(sp.id) ?? []), ...placed])) {
      const devices = await directory.devices(did);
      if (!devices.length) short.push(`the devices of ${did.slice(-8)}`);
      for (const w of devices) {
        const at = `${sp.id}|${w}|${did}`;
        if (b.named.has(`${w}|${did}`)) { mended.delete(at); continue; }
        const waits = () => performance.now() < (mended.get(at)?.until ?? 0);
        if (waits()) continue;
        if (!seenListed.has(`${sp.id}|${w}`)) {
          if (!b.full) continue;
          const st = await ctx.optional("storage: mend list", scopeOf(sp).catalogOf(w).then(c => c.decided()), () => null);
          if (st?.s !== "present") { short.push(`${w.slice(0, 8)}'s catalog (${st?.s ?? "unread"})`); continue; }
          if (waits()) continue; // (another look at the same time)
        }
        const n = (mended.get(at)?.n ?? 0) + 1, wait = MEND_AGAIN * 2 ** (n - 1);
        mended.set(at, { n, until: n < MEND_MOST ? performance.now() + wait : Infinity });
        await index.spacePoint(sp, "writers", { w, did, ...(b.list ? { list: true } : {}) }).then(
          () => {
            ctx.log("storage", { what: `${name}: ${w.slice(0, 8)} of ${did.slice(-8)} put back on its list${n > 1 ? ` (time ${n}: it did not stay)` : ""}` });
            if (n < MEND_MOST) setTimeout(() => mended.has(at) && bags.has(sp.id) && ctx.optional("storage: mend list", writersBag(sp, true), () => null), wait + 500);
          },
          e => (mended.delete(at), short.push(`${w.slice(0, 8)}'s listing`), ctx.failed("storage", e, `${name}: putting ${w.slice(0, 8)} back on its list: ${e?.message ?? e}`)),
        );
      }
    }
    const left = mending.get(sp.id) ?? 4;
    if (!b.full || !short.length || left <= 0) return;
    ctx.log("storage", { what: `${name}: its full list looked over short: ${short.slice(0, 4).join(", ")}` });
    mending.set(sp.id, left - 1);
    setTimeout(() => bags.has(sp.id) && ctx.optional("storage: mend list", bags.get(sp.id).then(b => b.mend()), () => null), 15000 * 2 ** (4 - left));
  }
  // A DEVICE THE LIST NAMES WITH ITS ACCOUNT that is nobody's here, neither now nor one put out: this node may hold that
  // account's devices as they were before it was off (`directory.listedAs`).
  async function namedByList(sp, b) {
    if (!sp.self || !b.dids.size) return;
    await nodeDoor.idle();
    const [directory, { byNode, members }] = [await ctx.require("directory"), await writersOf(sp)];
    const here = new Set(members.map(m => m.did));
    for (const [w, did] of b.dids) if (!byNode.has(w) && here.has(did)) await directory.listedAs(did, w);
  }
  // A FRESH read shared: one in flight, or one done in the last few seconds, answers every table that asks (each open
  // table asked on every key or device change: a dozen identical reads at once).
  const freshAt = new Map(); // space id → when its last fresh read began
  function writersBag(sp, fresh = false) {
    if (fresh && bags.has(sp.id) && performance.now() - (freshAt.get(sp.id) ?? -1e9) < 4000) return bags.get(sp.id);
    if (fresh) freshAt.set(sp.id, performance.now());
    if (fresh || !bags.has(sp.id))
      bags.set(
        sp.id,
        (async () => {
          const t0 = performance.now();
          const index = await ctx.require("index");
          const items = await index.spacePointers.strict(sp, "writers");
          // `blind`: entries no key here opens — who they name is unknown here, so they are skipped and said (never
          // "read every device": a feed nobody made is a 60 s not-found, owner 10-25).
          const b = { set: new Set(items.map(i => i?.w).filter(w => typeof w === "string")), blind: (items.unread ?? 0) > 0, pub: new Set(items.filter(i => typeof i?.w === "string" && typeof i?.pub === "string").map(i => `${i.w}|${i.pub}`)), dids: new Map(items.filter(i => typeof i?.w === "string" && typeof i?.did === "string").map(i => [i.w, i.did])), named: new Set(items.filter(i => typeof i?.did === "string").map(i => `${i.w}|${i.did}`)), list: items.some(i => i?.list), full: items.length + (items.unread ?? 0) >= 1000, mend: () => ctx.background("storage: mend list", mendList(sp, b)) };
          b.mend();
          ctx.background("storage: devices its list names", namedByList(sp, b));
          ctx.log("storage", { what: `${sp.name ?? sp.id.slice(0, 8)}: writers bag — ${b.set.size} writer(s)${b.blind ? `, ${items.unread} entr(ies) not opened here: skipped` : ""}`, ms: Math.round(performance.now() - t0) });
          // A writer listed only under an EPOCH (before the list was sealed with the space's own key): listed again as
          // every member reads it, by whoever reads it now — once per page and writer.
          for (const w of b.set)
            if (!copied.has(`${sp.id}|${w}`) && !items.some(i => i?.w === w && i.sealedAt === index.OPEN)) {
              copied.add(`${sp.id}|${w}`);
              index.spacePoint(sp, "writers", { w }).catch(e => (copied.delete(`${sp.id}|${w}`), ctx.failed("storage", e, `${sp.name ?? sp.id.slice(0, 8)}: listing ${w.slice(0, 8)} for every member: ${e?.message ?? e}`)));
            }
          // A SPACE MADE BEFORE WORK LISTS: no listing says its list is there (`list`), and a node's ask on a list not
          // there is lost (a delegate never makes a bag). A member's page makes it, once per page and space.
          if (sp.self && b.set.has(sp.self) && !b.list && !workListed.has(sp.id)) {
            workListed.add(sp.id);
            ctx.background("storage: work list", listSelf(index, sp, sp.self, null));
          }
          return b;
        })().catch(e => (bags.delete(sp.id), Promise.reject(e))),
      );
    return bags.get(sp.id);
  }
  // A writer's PUBLIC table named in the space's OPEN writers list (`{ w, pub }`): what a reader whose catalog read is
  // sealed to it (a newcomer, before it holds the space's epochs) looks at — only what is listed is looked up.
  async function listPublic(sp, w, app) {
    const b = await writersBag(sp);
    if (b.pub?.has(`${w}|${app}`)) return;
    await (await ctx.require("index")).spacePoint(sp, "writers", { w, pub: app });
    b.pub?.add(`${w}|${app}`);
  }
  // WHETHER A WRITER MADE ITS PUBLIC TABLE `app`, as the open list says: no only where it names others of theirs and not this
  // one (its page names all it made; one not named at all may not have been back since). (`onPublic`: when the list changed.)
  // (Seen from outside, a space is its listing: no more than its id.)
  const withId = sp => (sp.idBytes ? sp : { ...sp, idBytes: bytes(sp.id) });
  const onPublic = (sp, fn) => pollBag(withId(sp), { bag: fresh => writersBag(withId(sp), fresh) }, fn);
  async function madePublic(sp, app) {
    const b = await ctx.optional("storage: writersBag", writersBag(withId(sp)), () => null);
    const named = new Set([...(b?.pub ?? [])].map(x => x.split("|")[0]));
    return w => !named.has(w) || b.pub.has(`${w}|${app}`);
  }
  // THIS DEVICE LISTED in the space's writers bag, the space's WORK LIST made FIRST (`item(did)` posted on it, or empty):
  // a node reads the list again only when the writers bag moves (`work::follow`), so the listing comes after what it is
  // to find — and says the list is there (`list`).
  async function listSelf(index, sp, w, item) {
    const acc = await space.account();
    if (!acc?.id) return item ? index.spacePoint(sp, "writers", { w }) : undefined;
    const list = await index.workPost(sp, item?.(acc.id)).then(() => true, e => (ctx.failed("storage", e, `${sp.name ?? sp.id.slice(0, 8)}: its work list: ${e?.message ?? e}`), false));
    if (list || item) await index.spacePoint(sp, "writers", { w, did: acc.id, ...(list ? { list } : {}) });
  }
  async function listWriters(sp, ws) {
    const index = await ctx.require("index");
    const b = await ctx.optional("storage: writersBag", writersBag(sp), () => ({ set: new Set() }));
    for (const w of ws)
      if (!b.set.has(w)) {
        // (THIS device's listing names its account too — K8.3: a self-joiner's acts are read before the list names it.)
        // (…with ITS ADMIT on the space's work list: every member's node follows the list — the join an arrival there,
        // whoever's node runs first; the node closes it once its list names the joiner — `history_round::work_listed`.)
        if (w === sp.self) await listSelf(index, sp, w, did => ({ kind: "admit", target: `${did}|${w}`, reads: [] }));
        else await index.spacePoint(sp, "writers", { w });
        b.set.add(w);
      }
  }

  // The bag FOLLOWED (R6): each change the node pushes hands its set to every table of the space that waits on new
  // writers — one follow for the whole space, however many tables; never read again on a timer.
  const bagPolls = new Map(); // space id → [fn]
  function pollBag(sp, scope, fn) {
    if (bagPolls.has(sp.id)) return void bagPolls.get(sp.id).push(fn);
    const fns = [fn];
    bagPolls.set(sp.id, fns);
    ctx.background("storage: bag follow", ctx.require("index").then(index => index.watchSpace(sp, "writers", async () => {
      // (A PUSH: the bag moved — read from the copy it brought, never a fresh read begun before it and shared for a few
      // seconds, which can answer the list as it stood and leave a writer the push named unopened.)
      freshAt.delete(sp.id);
      const b = await ctx.optional("storage: scope.bag", scope.bag(true), () => null);
      if (b) for (const f of fns) f(b.set, b);
    })));
  }

  const tables = new Map(); // scope + name -> Promise<table>

  Object.assign(our, {
    decoded, own, isPublicTable, mergedRows, listedIn, has, decided, placeOf, notePlace, goneGuard, versionedRows, directory,
    inDirectory, listInDirectory, catalogOf, writers, channel, setRoster, currentWriters, writersOf, scopeOf,
    absentCatalog, writersBag, listPublic, madePublic, onPublic, pollBag, tables,
  });
};
