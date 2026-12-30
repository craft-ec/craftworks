// A TABLE, a part of `storage` (packages/storage.js): the merge of its writers' feeds, and this node's own feed to write.

// A WRITE's ROWS KEPT TRACK OF, for `writeRows`. A change to a row (a function of this writer's own) is not always there word
// for word when this page looks: the node writes the same feed (a file's re-key, seconds after it is listed).
// - WRITTEN OVER, its change kept: asked of the row as it is now, it changes nothing. That is saved (12-29, a photo let in, 1
//   of 64 on a busy box: its row said who it was for, under the node's new key; "not saved here" was said).
// - LOST: where the node wrote several steps at once, the answer names a later one than this page's and says nothing of it.
//   Made again over the row as it is now, only while it is still the last word on that row: nothing asked of it here since,
//   no other device's version come over it, not taken out. A choice made later (who may see it, made narrower) is never gone
//   back over by an earlier one. A value that is no function is never written twice.
// (`own`: this writer, as the ids of its versions begin.)
const AGAIN = 4;
export function following(rows, last, own, mineNow) {
  const turn = {}; // (this write's own mark: another's is another object)
  const wrote = new Map(), over = new Map(), change = new Map(), had = new Set();
  for (const [key, value] of rows) {
    last.set(key, turn);
    if (typeof value === "function") change.set(key, value), mineNow(key) !== null && had.add(key);
  }
  // (A version of this writer's own, or none: nobody else's.)
  const theirs = id => (id && !id.startsWith(own) ? id : null);
  const made = key => {
    const now = mineNow(key);
    if (now !== null) had.add(key);
    wrote.set(key, String(change.get(key)(now)));
    return wrote.get(key);
  };
  const held = ([key, value]) => {
    const now = mineNow(key), f = change.get(key);
    if (!f) return value === null ? !now : now === String(value);
    return now !== null && (now === wrote.get(key) || String(f(now)) === now);
  };
  return {
    rows: rows.map(([key, value]) => [key, change.has(key) ? () => made(key) : value]),
    named: names => rows.forEach(([key]) => over.set(key, theirs(names.get(key)))),
    // IS IT ALL HERE, each change made again (`again(keys)`) where it is not? `read()`: the rows as they are now. False: not kept.
    async kept({ read, namedBy, again }) {
      for (let n = 0; ; n++) {
        read();
        const gone = rows.filter(r => !held(r)).map(([key]) => key);
        if (!gone.length) return true;
        if (n === AGAIN || !gone.every(key => change.has(key))) return false;
        const names = await namedBy(gone);
        if (!gone.every(key => last.get(key) === turn && theirs(names.get(key)) === over.get(key) && (mineNow(key) !== null || !had.has(key)))) return false;
        await again(gone);
      }
    },
  };
}

export const start = async ctx => our => {
  const {
    Fault, access, glue, core, dataChanged, WAIT, within, feed, nodeDoor, bytes, hex, enc, dec, UNGROUPED, problem,
    sealOwn, mergedNow, ownKeys, tail, capped, decoded, own, mergedRows, versionedRows, directory, writersOf, scopeOf,
    absentCatalog, pollBag, tables,
  } = our;

  function merged(name, sp, { lazy = false } = {}) {
    const scope = scopeOf(sp);
    const at = `${scope.key}/${name}`;
    // Opened already: as it is — or, opened LAZY and now wanted whole, every feed read whole.
    if (tables.has(at)) return lazy ? tables.get(at) : tables.get(at).then(t => (t.lazy ? t.whole().then(() => t) : t));
    const ready = (async () => {
      if (sp.kind === "account" && !sp.shared) throw new Error("this node does not hold the account's data key: log in once with the recovery words");
      // ITS KEYS ASKED FOR NOW, with the reads that say who writes it (its open asks the same, held or on their way by then:
      // `identity.heldKey`) — never one round trip after another.
      const keyOf = { catalog: !!scope.opts(name).catalogKey, space: scope.opts(name).space?.idBytes ?? null };
      if (!scope.opts(name).public) for (const ask of [() => access.key(name, keyOf), ...(UNGROUPED.has(name) || keyOf.catalog ? [] : [() => access.keyAt(name, -1, keyOf)])]) ctx.optional("storage: a table's key", Promise.resolve().then(ask), () => null);
      // ITS OWN FEED ASKED FOR as soon as its catalog places it, never after the other writers are known (the ACCOUNT's
      // tables: that is another table read first — 12-25, 310 ms an answer: 0.9 s before each of them). The open below joins it.
      const openOwn = c => (ownKeys.add(scope.self), tail(scope.self, name, { ...scope.opts(name), lazy, catalog: c }));
      const catalogAnswered = scope.catalogOf(scope.self).then(async c => (await c.answer(), c));
      if (sp.kind === "account") ctx.optional("storage: its own feed", catalogAnswered.then(openOwn), () => null);
      // (AN ACCOUNT's TABLE OPENS WITH THIS DEVICE's OWN FEED: who else writes it, the account's other devices, is another
      // table and their list read first. Theirs are gathered behind it, and its state says so until they are. 12-30, live
      // v524: with several devices, every table of a page waited for all of them.)
      const later = sp.kind === "account" ? scope.writers(name) : null;
      let writersUnread = !!later;
      if (later) ctx.optional("storage: the account's writers", later, () => []);
      const [mine, nowWriters] = await Promise.all([catalogAnswered, later ? [] : scope.writers(name)]);
      // A space: its WRITERS BAG says whose catalogs exist — only those are read (the account: its directory's nodes).
      const bag = scope.bag ? await ctx.optional("storage: scope.bag", scope.bag(), () => null) : null;
      // THIS DEVICE's catalog made but not in the bag (its listing, written after the make, failed): listed now.
      if (scope.bag && bag && scope.list && !bag.set.has(scope.self))
        ctx.background("storage: listing this device", mine.decided().then(st => st.s === "present" && scope.list([scope.self])));
      // THE WRITERS (`account::table_writers`, the node's too): the members' devices the bag lists (only those) and,
      // a public table, the open list's writers for it. (The account: its directory's nodes, no bag.)
      const named = bag?.pub ? [...bag.pub].filter(x => x.endsWith(`|${name}`)).map(x => x.split("|")[0]) : [];
      const others = scope.bag && bag ? JSON.parse(glue.CraftworksCore.table_writers(JSON.stringify(nowWriters), JSON.stringify([...bag.set]), JSON.stringify(named), !!scope.opts(name).public, scope.self)) : nowWriters;
      const listed = o => !scope.bag || (!!bag && others.includes(o));
      const lists = (cat, n) => own(cat).some(r => r.key === n);
      const all = [];
      // Another writer's feed that does not open here (sealed under a key this node lacks — a node that has not
      // recovered its epochs) is left out and COUNTED, never fatal: this node writes only its own feed, so nothing it
      // cannot see is written over. Its own feed must open.
      let unopened = 0;
      const failedOwners = new Set(); // writers whose feed did not open here: gathered again when keys arrive (R3)
      const opts = scope.opts(name);
      const theirs = (owner, known, cat = null) =>
        tail(owner, name, { known, ...(cat ? { catalog: cat } : {}), ...opts, lazy }).catch(e => {
          unopened += 1;
          failedOwners.add(owner);
          ctx.failed("feed not read", e, `${name}: ${owner.slice(0, 12)}…: ${e.message}`);
          problem(sp.id, `${name}: ${owner.slice(0, 8)}…'s feed not read (${e.message})`, sp, name, "feed");
          return null;
        });
      let rows = [];
      // (Its reader's ADMISSION, once given: `t.admit` — `mergedRows`.)
      let admitRule = null;
      const changed = [];
      const remerge = () => {
        rows = mergedRows(all.map(f => [bytes(f.owner), f.raw()]), admitRule);
        // (EVIDENCE OF A FEED BEHIND — `feed::named_behind`, the node's too: a version naming a step of another writer's
        // feed past the state held here — that feed's copy read, `node.versioned`.)
        // (A departed writer's capped view has no tail of its own here: never judged behind.)
        for (const [w, s] of Array.from(feed.named_behind_feeds(all.map(f => [bytes(f.owner), f.raw(), f.id ? core.tail_seq(f.id) : Number.MAX_SAFE_INTEGER])))) {
          const f = all.find(x => x.owner === w);
          if (f?.id) nodeDoor.versioned(hex(f.id), s, `(a version in another feed of ${name} names it)`);
        }
        for (const f of changed) f();
      dataChanged(); // (a view reads it again only once it is here)
      };
      // Wanted WHOLE (a lazy table, then everything asked of it): a feed that arrives after (another writer's, found
      // late) read whole too — opened as the table first was (lazy), its rows would never join what is read.
      let wantWhole = false;
      const take = f => {
        if (!f || all.includes(f)) return;
        all.push(f);
        f.onChange(remerge);
        remerge();
        if (wantWhole && f.lazy) ctx.background("storage: f.whole", f.whole?.().then(remerge));
      };
      // This node's: listed in its catalog once it is MADE (`tail`, by its catalog). The table opens once it is open.
      const me = await openOwn(mine);
      take(me);
      // The OTHER writers' feeds, in the background: each merged in as it arrives, never holding the table up. A writer
      // whose catalog is not there yet (a node that has not written here), or does not list this table yet, is asked
      // again — its catalog is followed once it exists, and a missing one is asked every 30 s — so what it writes later
      // arrives without a reload.
      const opened = new Set();
      const notOpened = new Map(); // writer → its open (a public table): asked again as the open writers list changes
      // THE OPEN WRITERS LIST as last pushed (the bag followed: `pollBag` hands each change here) — what names a writer's
      // public table to a reader that cannot read their catalog.
      let bagNow = bag;
      const namedOpen = o => !!bagNow?.pub?.has(`${o}|${name}`);
      // WRITERS STILL OPENING (a writer the list named after the table opened, its feed being read): the table's state
      // is unknown meanwhile (10-24, fx: a newcomer's read, A just named, A's feed not opened yet — "no posts").
      let writersOpening = 0;
      const gather = async o => {
        writersOpening += 1;
        try {
          return await gatherOne(o);
        } finally {
          writersOpening -= 1;
        }
      };
      const gatherOne = async o => {
        // A PUBLIC table is read by its NAME where the space's OPEN writers list names it (`listPublic`, written once it
        // is made — §2 "a listing names what is there") — FIRST, never only after the writer's catalog answers (10-24,
        // live: Wren's page waited on Ivvor's catalog, sealed with a key it lacks, and never opened Ivvor's key
        // operations) — or where its writer's catalog lists it. Never one neither names (§2 NO READ "IN CASE": 11-01's
        // read of every bag writer's public tables by name asked the tables nobody made, each a 60 s not-found). NOT
        // NAMED YET (the list read before the writer's listing landed): opened as the list names it, from the bag AS
        // PUSHED (`bagNow`, `pollBag`) — never a copy read before the push (11-01, k90: the open-list rule then missed
        // while its list read lagged, and newcomers were left unplaced).
        const pub = opts.public && sp.kind !== "account";
        const byName = async () => {
          if (!pub || opened.has(o) || !namedOpen(o)) return;
          opened.add(o);
          ctx.log("feed opened", { what: `${name}: ${String(o).slice(0, 8)}'s feed (the open writers list names it)` });
          take(await theirs(o, null));
        };
        // (Tried again as the open writers list changes — whatever its catalog: a newcomer cannot read one sealed with
        // keys it does not hold yet.)
        if (pub) notOpened.set(o, byName);
        await byName();
        if (opened.has(o)) return;
        // ITS CATALOG READ — EVERY OUTCOME SAID (FOUNDATION R5 "A WRITER FOUND LATE IS GATHERED AS ONE FOUND AT OPEN", G2c
        // 3c/3d.5): not opened, unanswered, not there, unreadable, there and listing this table (its feed opened), there
        // and not listing it yet (opened when it does) — never a silent stop (live upgrade gate on a63fd7c, 12-05: B's
        // page found A's device after its tables opened, and A's catalog-listed feeds never opened, nothing said).
        const who = `${name}: ${String(o).slice(0, 8)}'s catalog`;
        const c = await ctx.optional("storage: scope.catalogOf", scope.catalogOf(o), () => null);
        if (!c) {
          ctx.log("writer catalog", { what: `${who} did not open here: gathered again with the next writers check` });
          seen.delete(o);
          return;
        }
        await c.answer();
        const open = async () => {
          // Listed in its catalog — else, a PUBLIC table, named in the open writers list.
          if (opened.has(o)) return;
          if (!lists(c, name)) return byName();
          opened.add(o);
          ctx.log("feed opened", { what: `${name}: ${String(o).slice(0, 8)}'s feed (its catalog lists it)` });
          take(await theirs(o, true, c));
        };
        if (!onChangeOf.has(o)) (onChangeOf.add(o), c.onChange(() => ctx.background("storage: open", open())));
        if (pub) notOpened.set(o, open);
        const st = c.state?.s ?? "unknown";
        if (st === "unknown") {
          // UNANSWERED (the node silent past the read's wait): followed, and asked again by the door on its one backoff
          // (`node.contract`: an unanswered read is UNKNOWN, never "not there") — said; its listed feeds open as it lands.
          ctx.log("writer catalog", { what: `${who} not answered: asked again by the door until it answers` });
          silent.set(o, c);
          absentCatalog(c);
          return;
        }
        if (st === "absent") {
          // Listed, not there yet (being made as it was listed): asked again until it is. (A PUBLIC table named in the
          // open list was read by its name above, its writer's catalog missing or evicted — 10-23.)
          ctx.log("writer catalog", { what: `${who} not there yet: followed until it appears` });
          absentCatalog(c);
          return;
        }
        if (st === "unreadable") {
          ctx.log("writer catalog", { what: `${who} unreadable here (${c.state.why ?? "?"}): read again when its keys arrive` });
          sealedCatalogs.add(o);
          return;
        }
        found.add(o);
        if (!opened.has(o) && !lists(c, name) && !(pub && namedOpen(o))) {
          ctx.log("writer catalog", { what: `${who} (seq ${(() => { try { return c.tailNext() - 1; } catch { return "?"; } })()}) does not list ${name} yet: opened when it does` });
          // A TABLE OPEN HERE A CURRENT WRITER's CATALOG DOES NOT LIST YET — a STANDING WAIT (the node's `versioned::next`
          // too): the catalog's NEXT step looked for while the wait stands, rarely, and as its writer is seen writing
          // (`node.standing`: a lost push is all it is for), ONE wait a catalog however many tables wait on it; ended the moment the catalog
          // lists it (or the list names it open). Live, 12-07: k90 #3 / k92 #1 on c366b24 (the step listing it pushed and
          // lost — held behind for minutes); k90 r5 #2 on 8476bff (asked ONCE, not there yet, let go 8 min — A listed its
          // public acts in that step just after; B never placed by its own page).
          if (c.id)
            try {
              nodeDoor.versioned(hex(c.id), c.tailNext(), `(${name.slice(-12)} not listed yet — open here)`, () => (opened.has(o) || lists(c, name) || (pub && namedOpen(o)) ? null : c.tailNext()), o);
            } catch {}
        }
        await open();
      };
      // (Its catalog followed once per writer.)
      const onChangeOf = new Set();
      const silent = new Map(); // writer → its catalog, unanswered as it was gathered: what a write waits for (`othersRead`)
      const sealedCatalogs = new Set(); // writers whose catalog read unreadable: gathered again when keys arrive (R3)
      const found = new Set();
      // DEPARTED writers' feeds, capped where they stood when they left (a space's).
      const departedDone = new Set();
      // (Who they are and up to where: the one map, `writersOf`.)
      const gatherDeparted = async () => {
        if (!scope.departed?.(name)) return;
        const { byNode } = await writersOf(sp);
        for (const [node, w] of byNode) {
          const cap = w.caps?.[name];
          if (typeof cap !== "number" || node === scope.self || departedDone.has(node)) continue;
          departedDone.add(node);
          const cat = await ctx.optional("storage: scope.catalogOf", scope.catalogOf(node), () => null);
          await cat?.answer();
          const f = await theirs(node, true, cat);
          if (!f) continue;
          // ITS FEED AS A MEMBER, taken in UNCAPPED before it left, REPLACED by the capped one — beside it, every row
          // it wrote after leaving still merged (10-30, k88: A read a kicked B's later write; its cap was right, 1 of 3).
          for (let i = all.length - 1; i >= 0; i--) if (all[i].owner === node) all.splice(i, 1);
          take(capped(f, cap));
        }
      };
      // A WRITER GATHERED — ONE PATH, at the open and whenever one is found later (a bag push, a writers check): its
      // catalog read and its listed feeds opened alike, said once (FOUNDATION R5; before, one found after the open was
      // gathered only by the writers check, and a bag push gathered only writers the open had already named).
      const admit = (o, why) => {
        if (o === scope.self || seen.has(o)) return null;
        seen.add(o);
        if (why !== "open") ctx.log("writer gathered", { what: `${name}: ${String(o).slice(0, 8)} (${why})` });
        return ctx.background("storage: gather", gather(o));
      };
      const seen = new Set();
      const theOthers = async () => {
        try {
          const ws = await later;
          writersUnread = false;
          await Promise.all(ws.map(o => admit(o, "open")).filter(Boolean));
        } catch (e) {
          ctx.failed("feed not read", e, `${name}: who else writes it: ${e?.message ?? e}`); // (its next writers check asks again)
        }
      };
      const gathering = Promise.all([...(later ? [theOthers()] : others.filter(listed).map(o => admit(o, "open")).filter(Boolean)), gatherDeparted().catch(e => ctx.failed("feed not read", e, `${name}: departed writers: ${e.message}`))]);
      const settled = our.soon(gathering, name);
      // GATHERED: every listed writer's feed tried (not merely shown-after-WAIT.hint): what DECIDES on the table waits
      // for it (R5) — 10-13: the spaces list "decided" after 1.5 s while the other device's feed was still being read
      // read empty, and a recovered space showed "Not listed".
      let gathered = false;
      gathering.finally(() => (gathered = true));
      // New writers appear in the bag — read again now and then (one read for the whole space).
      if (scope.bag)
        pollBag(sp, scope, (set, b) => {
          if (b) bagNow = b;
          // (A public table: a writer the open list names for it NOW counts too — named after this table opened.)
          const pubNow = o => scope.opts(name).public && !!b?.pub?.has(`${o}|${name}`);
          set.forEach(o => (others.includes(o) || pubNow(o)) && admit(o, "the writers bag pushed"));
          // A PUBLIC table's writers found but not opened: the list may name it now (fx 10-18: named after this table
          // first looked, a newcomer read it only when the writer's catalog happened to change — or never).
          for (const [o, open] of notOpened) if (opened.has(o)) notOpened.delete(o);
          else ctx.background("storage: open public", open());
          ctx.background("storage: rewatch", rewatch());
        });
      if (scope.departed?.(name)) ctx.background("storage: scope.departedTable", scope.departedTable().then(d => d.onChange(() => ctx.background("storage: gatherDeparted", gatherDeparted()))));
      // A WRITER NEW since the table opened (a member's new device, a new member): gathered when the scope says so.
      // The bag AS HELD answers; read again only for a writer it does not list (10-15, owner's trace: every directory
      // change — each card read — read every space's bag again, one every ~5 s for as long as the page was open).
      // (Also when the WRITERS BAG changes — K8.3: a self-joiner's device names its account there, and its acts must be
      // read before the list names it; before, a bag change only gathered writers known when the table opened.)
      const rewatch = async () => {
        const now_ = await ctx.optional("storage: scope.writers", scope.writers(name), () => null);
        if (now_) writersUnread = false;
        const fresh = (now_ ?? []).filter(o => !seen.has(o));
        // (Said for the account's tables: a device that writes and is never read is seen where it stopped.)
        if (!sp?.id || sp.kind === "account") {
          const listed = (await directory()).rows().filter(r => r.key.startsWith("node:")).map(r => r.key.slice(5, 13));
          const held = await ctx.optional("storage: writers", (await ctx.require("membership")).writers(), () => null);
          ctx.log("writers checked", { what: `${name}: ${fresh.length ? `new writer(s) ${fresh.map(o => o.slice(0, 8)).join(", ")}` : "none new"} (${seen.size} read; directory ${listed.join(",")}; group ${held ? held.map(o => o.slice(0, 8)).join(",") : "?"})` });
        }
        if (!fresh.length) return;
        let b = scope.bag ? await ctx.optional("storage: scope.bag", scope.bag(false), () => bag) : null;
        if (b && !b.blind && fresh.some(o => !b.set.has(o))) b = await ctx.optional("storage: scope.bag", scope.bag(true), () => b);
        const now = fresh.filter(o => !scope.bag || b?.blind || b?.set.has(o));
        for (const o of now) admit(o, "found by the writers check");
        // A NEW WRITER of a space's table: read now, or not listed in its writers bag yet (read when it is) — said, so a
        // member's write that does not show is seen where it stopped (fx 10-17: one stopped here for minutes, unrecorded).
        // (ONE NOT LISTED IS ROUTINE: a device is listed once it has written here (`catalogOf`), and most of a member's
        // devices never do — it was reported as a fault by every page on every release, and named nothing wrong, 12-28.
        // One pushed out of a full list is `mendList`'s, which looks whether its catalog is there. Said in the page's log.)
        const waiting = fresh.length - now.length;
        if (waiting) ctx.log("writers checked", { what: `${name}: ${waiting} device(s) of its members have written nothing here yet` });
        if (now.length && sp?.id && sp.kind !== "account") (await ctx.require("lifecycle")).transition("group", sp.id, "writers-found", { table: name.slice(-12), fresh: fresh.length, read: now.length, waiting });
      };
      scope.watch?.(rewatch);
      ctx.log("table open", { what: `${name}: ${rows.length} row(s) from ${all.filter(f => !f.absent).length} feed(s)` });
      // A write in a space: its group brought current first, so what is written is sealed with the newest epoch's key
      // (never one a member removed since still holds).
      // A PAGE across the writers (phase 3, Reads): each feed's page, their versions merged, the newest `limit` rows
      // kept — each feed has at most `limit` keys at or past the page's last, so none is skipped — and where to go on.
      // `{ lo, hi, before, limit }` (keys as text; `before`: continue below that key).
      const timedAsks = new WeakMap(); // a feed's page being read (`pageOf`'s, joined) → { p: its answer named, late }
      const page = async ({ lo = "", hi = "", before = "", limit = 50 } = {}) => {
        // A writer's page not answered within WAIT.hint is NAMED (which table, whose feed, what range) — what holds a list.
        // (Per ASK, not per caller: a page already being read is joined — `pageOf` — and so is its naming and its late
        // answer's one word to the readers.)
        const timed = f => {
          const asked = f.page({ lo, hi, after: before, reverse: true, limit });
          if (timedAsks.has(asked)) return timedAsks.get(asked);
          const t0 = performance.now();
          const slow = setTimeout(() => ctx.log("page slow", { what: `${name}: ${f.owner.slice(0, 12)}…'s page [${lo || "start"}…${hi || "end"}] not answered in ${WAIT.hint / 1000} s` }), WAIT.hint);
          const p = asked.then(
            p => (clearTimeout(slow), performance.now() - t0 > WAIT.hint && ctx.log("page slow", { what: `${name}: ${f.owner.slice(0, 12)}…'s page answered`, ms: Math.round(performance.now() - t0) }), { f, p }),
            e => (clearTimeout(slow), ctx.failed("page slow", e, `${name}: ${f.owner.slice(0, 12)}…'s page failed: ${e?.message ?? e}`), null),
          );
          const ask = { p, late: false };
          timedAsks.set(asked, ask);
          return ask;
        };
        // The same rule as a read: the writers' pages that answered within WAIT.hint shown; a later one, when it comes,
        // tells the table's readers to read again (`onChange`) — ONCE for that ask, however many callers waited on it
        // (each re-read then answers from what the core holds; never an ask again of what the late answer brought).
        // (`late`: said with the rows, so no reader takes this page for all there is there.)
        let late = false;
        const pages = all.filter(f => !f.absent && f.page).map(f => {
          const ask = timed(f);
          return within(ask.p, WAIT.hint).then(x => {
            if (x !== undefined) return x;
            late = true;
            if (!ask.late) (ask.late = true), ask.p.then(got => got && changed.forEach(fn => fn()));
            return null;
          });
        });
        const got = await Promise.all(pages);
        const ok = got.filter(Boolean);
        const gone = [];
        const merged_ = mergedRows(ok.map(({ f, p }) => [bytes(f.owner), p.rows]), admitRule, gone).sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
        const out = merged_.slice(0, limit);
        const more = merged_.length > limit || ok.some(({ p }) => p.next);
        return { rows: out, next: more && out.length ? out.at(-1).key : null, gone, late };
      };
      // WHAT A WRITE of each of `keys` NAMES as the version it replaces (`feed::names`): the row's current one — the one
      // shown, or the DELETION that stands (12-28: what was written after another device's deletion named nothing, and the
      // deletion won) — held, or, a lazy table, read by its one key from every writer's feed.
      const namedBy = async keys => {
        const out = new Map();
        const from = feeds => {
          const gone = [];
          for (const r of [...mergedRows(feeds, admitRule, gone), ...gone]) {
            const stored = feeds.find(([w]) => our.hexOf(w) === me.owner)?.[1].find(([k]) => dec.decode(k) === r.key)?.[1];
            out.set(r.key, feed.names(bytes(me.owner), r.id, stored));
          }
        };
        const want = new Set(keys);
        from(all.map(f => [bytes(f.owner), f.raw().filter(([k]) => want.has(dec.decode(k)))]));
        if (t.lazy)
          for (const key of keys.filter(k => !out.has(k))) {
            const pages = all.filter(f => !f.absent && f.page).map(async f => [bytes(f.owner), (await f.page({ lo: key, hi: `${key}\u0000`, after: "", reverse: true, limit: 1 })).rows]);
            from((await Promise.all(pages.map(p => within(ctx.optional("storage: a row to write over", p, () => null), WAIT.ask)))).filter(Boolean));
          }
        return out;
      };
      // THIS ACCOUNT's OTHER DEVICES READ (its own tables), before a write: the version it goes over may be theirs, still
      // being read or put back (`copies`) — written without it, it starts a shorter chain, and the older one wins when it
      // comes (12-28). WAIT.ask at most: one nobody answers for, as it is; one whose COPY here is not back yet, nothing is
      // written over (its read says so).
      const othersRead = async () => {
        await gathering;
        for (const [o, c] of silent) if ((await c.decided()).s !== "unknown") (silent.delete(o), await gather(o));
        await Promise.all(all.map(f => f.decided?.()));
      };
      const copyNotBack = () => [...silent.values(), ...all].some(f => f.state?.copy);
      // `rows`: `[[key, value]]` (a null value deletes) — many rows in as few steps as the tail takes (`putRows`).
      // A CHANGE TO A ROW is a function `mine => value`: given THIS WRITER's OWN row as its feed holds it when the step is
      // made (its text, or null), asked again where the step is made again. The node writes the same feed (a file's re-key):
      // its step landing first, a value worked out before it went back over it (12-28: a file attached in a space kept its
      // old key for good).
      const asked = new Map(); // row key → the last write asked of it here
      const writeRows = async (rows, user = !!navigator.userActivation?.isActive) => {
        const track = following(rows, asked, me.owner, key => own(me).find(r => r.key === key)?.value ?? null);
        rows = track.rows;
        // (K8.3: no fresh MLS group read before a write — the table's newest key is checked below, its own only.)
        // A newer epoch just learned: the open tails move onto it before this is sealed — the ACCOUNT's tables too
        // (K8.5: a write right after a device was removed went out under the generation before, which the removed
        // device holds, and it read it — fx/fy 10-27; under MLS the account's writes waited on its group instead).
        // (Said from here: a node silent on these questions left the save in no list. 12-25.)
        const said = me.begin?.(user, rows);
        said?.tell?.("Asking your node for the key to lock it with");
        const versions = [];
        try {
          if (sp.kind === "account") {
            await within(ctx.optional("storage: this account's other devices read", othersRead(), () => null), WAIT.ask);
            if (copyNotBack()) throw new Fault("not-yet", `${name}: not saved, another device's part of it still being put back`, { message: `${name}: not saved — part of it was lost from the network and is still being put back; try again in a minute`, d: { app: name } });
          }
          await ctx.background("storage: sealNewest", sealOwn(our.hexOf(me.id), me));
          const names = await namedBy(rows.map(([key]) => key));
          track.named(names);
          for (const [key, value] of rows) versions.push([key, value, names.get(key)]);
        } catch (e) {
          said?.refused(e);
          throw e;
        }
        const out = await versionedRows(me, versions, user, said);
        // THE WRITE ENDS PLACED: merged in from this writer's own feed NOW — never left to a change its feed tells (one
        // told while a merge failed was taken as told already, and the table kept its rows: 11-26, k88 on v459, a kicked
        // member's write resolved and was on no board, its own included). A merge that fails here, or its own feed not
        // holding what it wrote, is this write's fault — said to whoever wrote, never a success. (A change to a row first
        // made again: `following`.)
        const again = gone => versionedRows(me, versions.filter(([key]) => gone.includes(key)), user);
        if (!t.lazy && !(await track.kept({ read: remerge, namedBy, again })))
          throw new Fault("bug", `${name}: written, not in its own feed here`, { message: `${name}: not saved here — what was written does not read back on this device`, d: { app: name } });
        return out;
      };
      const write = (key, value, user) => writeRows([[key, value]], user);
      const t = {
        app: name,
        lazy,
        page,
        // ITS READER's ADMISSION (`mergedRows`): `rule({ key, value, id, removes? }, all)` — true where that version may
        // be the row (`all`: the key's versions, best first); merged again now.
        admit: rule => ((admitRule = rule), remerge()),
        // A KEY's VERSIONS here, best first (`feed::ranked`) — what its admission judged (to see why a row reads as it does).
        versions: key => (Array.from(feed.ranked_feeds(all.map(f => [bytes(f.owner), f.raw()]))).find(k => dec.decode(k.key) === key)?.versions ?? []).map(x => ({ value: x.value == null ? null : dec.decode(x.value), id: x.id })),
        // THE ROWS TAKEN OUT here — a key whose best version is a deletion: `[{ key, id }]` (`id`: that deletion's).
        removed: () => Array.from(feed.ranked_feeds(all.map(f => [bytes(f.owner), f.raw()]))).filter(k => k.versions.length && k.versions[0].value == null).map(k => ({ key: dec.decode(k.key), id: k.versions[0].id })),
        // What each writer's feed is here (to see why a table reads as it does).
        feedsNow: () => all.map(f => ({ owner: f.owner.slice(0, 12), absent: !!f.absent, lazy: !!f.lazy, state: f.state?.s ?? null, info: f.info ?? null })),
        // THIS WRITER's own feed read whole (a lazy table: what it copies or checks of its own), the others as paged.
        ownWhole: async () => {
          await me.whole?.();
          remerge();
        },
        // A LAZY table wanted whole: every feed read whole, merged again.
        whole: async () => {
          t.lazy = false;
          wantWhole = true;
          await Promise.all(all.map(f => f.whole?.()));
          remerge();
        },
        // Every writer tried once (some may still arrive later): for what needs the whole table now (adopting a node's
        // rows before its removal).
        settled,
        rows: () => rows,
        // EACH WRITER's OWN rows, a key once for each who wrote it (`rows`: its current version alone): an act is its
        // writer's word, so another's row under its key never stands in for it (`roles`; the node's `rows_each`).
        each: () => all.flatMap(f => own(f)),
        // ITS HISTORY of one row, across every writer's feed: each version it had at each root a feed logged —
        // `[{ at, key, value, id }]` (text; `at`: when that tree was replaced), deletions left out.
        history: async key => {
          const k = enc.encode(key);
          // Each writer's feed BOUNDED (its old trees' blocks fetched from the network): one slow or missing never
          // holds the others — what came in time is shown, the rest named.
          const LIMIT = 20000;
          const per = await Promise.all(
            all.filter(f => !f.absent && f.history).map(async f => {
              const out = [];
              let timer;
              const hs = await Promise.race([
                ctx.optional("storage: f.history", f.history(k), () => []),
                new Promise(r => (timer = setTimeout(() => (ctx.log("history", { what: `${name}: ${f.owner.slice(0, 12)}…'s history not read in ${LIMIT / 1000} s` }), r([])), LIMIT))),
              ]).finally(() => clearTimeout(timer));
              for (const h of hs) {
                if (!h.value) continue;
                for (const r of decoded(Array.from(feed.merge_feeds([[bytes(f.owner), [[k, h.value]]]])))) if (r.value) out.push({ at: h.at, ...r });
              }
              return out;
            }),
          );
          return per.flat();
        },
        onChange: f => changed.push(f),
        // R5: its READ STATE — its own feed's, and UNREADABLE (never an empty "present") while a writer's feed did not
        // open here; DECIDED once its own feed is and every listed writer was tried.
        get state() {
          const own = me.state ?? { s: "unknown" };
          if (own.s !== "present" && own.s !== "absent") return own;
          if (!gathered || writersOpening || writersUnread) return { s: "unknown", why: "writers' feeds still being read" };
          // (Every other writer's feed ANSWERED too — not merely opened, shown after WAIT.hint: audit 10-13.)
          if (all.some(f => f !== me && f.state?.s === "unknown")) return { s: "unknown", why: "a writer's feed not answered yet" };
          // (A writer's feed there but SEALED here — a recovery before its keys arrived: never an empty "present", R5.)
          if (all.some(f => f !== me && f.state?.s === "unreadable")) return { s: "unreadable", why: "a writer's feed sealed here" };
          return unopened ? { s: "unreadable", why: `${unopened} writer feed(s) not read here` } : { s: "present" };
        },
        decided: async () => {
          await me.decided?.();
          await within(gathering.then(() => Promise.all(all.map(f => f.decided?.()))), WAIT.answer);
          return t.state;
        },
        // R3: the writers whose feed did not open here, GATHERED AGAIN (keys arrived since).
        retryFailed: () => {
          for (const o of [...sealedCatalogs]) (sealedCatalogs.delete(o), ctx.background("storage: gather", gather(o)));
          for (const o of [...failedOwners]) {
            failedOwners.delete(o);
            opened.delete(o);
            unopened = Math.max(0, unopened - 1);
            ctx.background("storage: gather", gather(o));
          }
        },
        // The tails it is built on (their ids, hex): what reopens it when one did not read.
        get built() {
          return all.map(f => our.hexOf(f.id ?? new Uint8Array()));
        },
        put: (key, value, user) => write(key, value, user),
        putRows: (rows, user) => writeRows(rows, user),
        // (WRITABLE now and the generation it writes with — this writer's OWN feed's: `canWrite`, `sealing`, as a tail's;
        // the own feed not open yet: not writable, none — 10-29 inventory: the bridge's and the file re-key's gates read
        // them on a merged table, which had neither, so one never wrote and the other never passed.)
        canWrite: () => !!me?.canWrite?.(),
        get sealing() {
          return me?.sealing;
        },
        // This writer's own feed written out now (`flushNow`): before an edit.
        flushOwn: () => me.flushNow?.(),
        remove: (key, user) => write(key, null, user),
        get sealed() {
          return me.sealed;
        },
        get info() {
          const i = all.map(f => f.info).filter(Boolean);
          return {
            rows: rows.length,
            pending: me.info?.pending ?? 0,
            flushed: i.some(x => x.flushed),
            legacy: i.reduce((n, x) => n + x.legacy, 0),
            unreadable: i.reduce((n, x) => n + x.unreadable, 0),
            writes: me.info?.writes,
            feeds: all.filter(f => !f.absent).length,
            unopened,
          };
        },
      };
      return t;
    })();
    tables.set(at, ready);
    // R4: a failed table is never kept; an open one is known by what it is built on (R3 reopens it with them).
    ctx.optional("storage: ready.then", ready.then(t => tables.get(at) === ready && mergedNow.set(at, t)), () => tables.get(at) === ready && tables.delete(at));
    return ready;
  }

  const openedNames = new Set(); // the account's tables this page asked for

  Object.assign(our, { merged, openedNames });
};
