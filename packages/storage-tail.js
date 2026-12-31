// ONE TAIL, a part of `storage` (packages/storage.js): one writer's feed of one table, opened once a page, read whole or by
// pages, written a step at a time, followed, and flushed into its tree.
export const start = async ctx => our => {
  const {
    HISTORY, daysFor, rootFirst, rowFacts, fault, Fault, auth, space, access, WAIT, core, within, wrote, contract,
    onContract, dataChanged, ask, tailCode, Core, blocks, feed, bytes, filedAfter, enc, CATALOG, CHANNELS, UNGROUPED,
    progress, settle, pageOf, unkeyed, alternates, spaceKey, problem, solved, epochKeys, sealOwn, newestKey, tails, waiting,
    reopenSoon, live, spaceOfTail, ownKeys, opening, opensLog, byNameTable, blinded, whenListed,
  } = our;

  // (Each opener's INTENT: a member's open — every one but an outside reader's, `follow: false` — has the shared tail
  // followed.)
  function tail(owner, app, opts = {}) {
    return Promise.resolve(tailOf(owner, app, opts)).then(t => (opts.follow !== false && t?.follow?.(), t));
  }
  function tailOf(owner, app, opts = {}) {
    const inSpace = opts.space ?? null;
    const byName = byNameTable(app, opts);
    // A table found by its NAME: only whether its catalog lists it (not listed or never made: not looked for).
    if (byName) {
      const { catalog: cat = null, ...rest } = opts;
      // A PUBLIC table of a space (`pub-…`): also named in the space's open writers list by its writer (`listPublic`).
      const pubIn = opts.public && inSpace?.id ? inSpace : null;
      const listPub = () => (pubIn ? our.listPublic(pubIn, owner, app) : Promise.resolve());
      // (One of this account's own: its catalog notes it, then the open list names it — both once it is MADE.)
      const made = { ...rest, ...(cat && ownKeys.has(owner) ? { beforeCreate: null, afterCreate: () => our.notePlace(cat, app, "blinded").then(listPub) } : {}) };
      if (!cat) return tailAt(owner, app, app, made);
      return cat.answer().then(async () => {
        const place = our.placeOf(cat, app);
        if (place === "unlisted" || place === "none") {
          // Not in a catalog this reader opens — but named in the space's OPEN writers list: read by its name (a newcomer
          // before it holds the epochs the catalog is sealed with: fx 10-17, a node's key operations never read).
          // A PUBLIC table is read by its name whatever its writer's catalog or the open list say (10-23): it is in the clear
          // and judged by what it holds — found through a catalog sealed with its writer's newest generation, the key
          // operation that would give that generation could never be read (Craftworks: the owner's own operations waited
          // for ever on a predecessor in a feed no catalog this page opens listed).
          // …only where its writer NAMED it there (`listPublic`): never read "whatever they say" (owner 10-25).
          if (pubIn && !ownKeys.has(owner) && (await ctx.optional("storage: writersBag", our.writersBag(pubIn), () => null))?.pub?.has(`${owner}|${app}`)) return tailAt(owner, app, app, made);
          return whenListed(cat, app, tailAt(owner, app, app, { ...made, known: false }));
        }
        // One of this account's own, made before the open list named public tables: named there now (once a page).
        if (pubIn && ownKeys.has(owner)) ctx.background("storage: listPublic", listPub());
        return tailAt(owner, app, app, { ...made, listed: ownKeys.has(owner) });
      });
    }
    const k = `${owner}|${app}`;
    if (!opening.has(k))
      opening.set(
        k,
        (async () => {
          const label = await blinded(app, inSpace);
          if (!label) return tailAt(owner, app, app, opts); // no key here: nothing of it reads either way
          const { catalog: cat = null, ...rest } = opts;
          // Its PLACE (its writer's catalog), and whether this node notes it (its own catalog only).
          const sp = await space.account.strict();
          const ours = owner === sp?.self || owner === sp?.shared || ownKeys.has(owner);
          if (cat) await cat.answer();
          const place = cat ? our.placeOf(cat, app) : opts.known === false ? "unlisted" : "unknown";
          const note = p => (cat && ours ? our.notePlace(cat, app, p).catch(e => ctx.failed("storage", e, `${app}: noting its place: ${e?.message ?? e}`)) : Promise.resolve());
          // Its first write here makes it at its blinded name, listed once it is made.
          const made = { ...rest, ...(cat && ours ? { beforeCreate: null, afterCreate: () => our.notePlace(cat, app, "blinded").then(() => rest.afterCreate?.()) } : {}) };
          // Not looked for: not listed.
          if (place === "unlisted") return cat ? whenListed(cat, app, tailAt(owner, app, label, { ...made, known: false })) : tailAt(owner, app, label, { ...made, known: false });
          // MARKED NEVER MADE — one of this account's own: looked for ONCE at its blinded name, and listed again where it
          // is there (owner 10-07: a made table, `spacekeys`, was marked "none" by one failed read — its tree missing a
          // block its group could rebuild — and was never read again). Another's: not looked for.
          if (place === "none") {
            if (!(ours && cat)) return cat ? whenListed(cat, app, tailAt(owner, app, label, { ...made, known: false })) : tailAt(owner, app, label, { ...made, known: false });
            const t = await tailAt(owner, app, label, { ...made, wait: WAIT.answer });
            await t.answer?.();
            if (!t.absent) {
              await note("blinded");
              ctx.log("storage", { what: `${app}: marked never made, but it is there — listed again` });
            }
            return t;
          }
          // READ WHERE ITS CATALOG SAYS — its blinded name, the ONE place a table is read. A table its catalog says was
          // MADE is never marked "never made": a failed read means not read NOW (a block, the node, the network).
          return tailAt(owner, app, label, { ...made, wait: ours && cat ? WAIT.answer : WAIT.ask, listed: ours && place === "blinded" });
        })().catch(e => (opening.delete(k), Promise.reject(e))),
      );
    const p = opening.get(k);
    return opts.lazy ? p : p.then(t => (t.lazy ? t.whole().then(() => t) : t));
  }

  function tailAt(owner, app, label, { known = null, catalogKey = false, beforeCreate = null, afterCreate = null, sealWith = null, space: inSpace = null, public: open = false, lazy = false, wait = WAIT.ask, follow = true, listed = false } = {}) {
    // FOLLOWED (the door's budget, R6): unless every opener so far reads it from OUTSIDE (`follow: false`); a member's
    // open turns it on (`t.follow()`), never off.
    let follows = follow;
    // The space: an object (a table of a space: its group keeps it current) or its id's bytes (an epoch log).
    const spaceId = inSpace?.idBytes ?? inSpace;
    // Its label: its name, or its blinded name (then its writes are signed by the name, which the identity checks).
    const blindedAs = label !== app ? app : "";
    const idHex = core.tail_open(tailCode, bytes(owner), label);
    // Opened already: as it is — or, opened LAZY and now wanted whole, read whole.
    if (tails.has(idHex)) {
      const had = tails.get(idHex);
      // OPENED AS NEVER MADE (`known: false`, an assumption) and now asked for as unknown: READ (R4 — an assumption
      // never outlives the next open that does not make it).
      if (known !== false) ctx.background("storage: had.then", had.then(t => t.assumed && t.askNow()));
      return lazy ? had : had.then(t => (t.lazy ? t.whole().then(() => t) : t));
    }
    const id = bytes(idHex);
    const name = Core.id_name(id);
    const isJournal = /^moves-\d{8}$/.test(app); // (the lifecycle's: its writes go behind every other, `node.ask`)
    const ownList = app === "unsent"; // (`sending`'s own list, for this node's next page: never noted in it itself)
    const last = isJournal || ownList || app === "uploads"; // (their trees behind every other write; `uploads`: how far an upload is, noted every 2 s: its blocks took every place before the pieces themselves, k168)
    let rows = [];
    let lastRaw = null; // its rows as stored, as last read (`raw`)
    let rawFailed = false;
    const changed = [];
    let queue = Promise.resolve(); // one write at a time: each builds on the step before it
    let keeping = Promise.resolve(); // …and one keeping of this table
    const t = {
      app,
      owner,
      id,
      spaceId,
      blinded: !!blindedAs,
      absent: false,
      took: tail => took(tail),
      rows: () => rows,
      // (WRITABLE now: a group-sealed table with a generation to write with — none: a write would wait, then be refused.)
      canWrite: () => !t.sealing || t.sealing.epoch !== -1,
      // ITS ROWS AS STORED, as last READ: a tree that turns unreadable here (another writer's feed sealed past the keys
      // this page holds — a member kicked reads its old space on) answers what it read before, never a throw (the core's
      // error, a bare string). 11-26, k88 on v459: the kicked B's board merged its own write with A's feed, A's tree sealed
      // with the generation after the kick; the merge threw, the board's rows stayed as they were, B's write vanished.
      raw: () => {
        try {
          const r = core.tail_raw(id);
          if (r) (lastRaw = r), (rawFailed = false);
          return r ?? [];
        } catch (e) {
          if (!rawFailed) (rawFailed = true), ctx.log("table unreadable", { what: `${app}: its rows as last read kept (${e?.message ?? e})` });
          return lastRaw ?? [];
        }
      },
      onChange: f => (changed.push(f), () => changed.includes(f) && changed.splice(changed.indexOf(f), 1)),
      // `value`: bytes, text, or a function giving the bytes at the moment of writing (a version names the feed's
      // next sequence, so it is made in the write's own turn).
      // (`user`: asked by the person — a click or key just now — so said on the save line; background writes are not.)
      put: (key, value, user = !!navigator.userActivation?.isActive) => enqueue([[key, value]], user, [[key, value]]),
      // MANY ROWS in as few steps as the tail takes (`write`): `[[key, value]]`, each as `put` takes it.
      // (`plain`: the rows as they read, where `rows` are versions made at the moment of writing.)
      putRows: (rows, user = !!navigator.userActivation?.isActive, plain = rows, said = undefined) => enqueue(rows, user, plain, said),
      begin: (user, rows) => begin(user, rows),
      remove: (key, user = !!navigator.userActivation?.isActive) => enqueue([[key, ""]], user, [[key, ""]]),
      tailNext: () => core.tail_next(id),
      // Ask again (a tail that was not there: its writer may have made it since).
      reread: () => read(),
      // Taken for never made, and asked for after all: UNKNOWN until its answer.
      askNow: () => ((t.assumed = false), (st = { s: "unknown" }), (answer = read())),
      // Its tree did not open (`e`): asked again until it does (`openAgain`, below).
      openAgain: e => openAgain(e),
      // LAZY (phase 3, Reads): its tree read only by PAGES — the blocks on a page's path, never the whole tree.
      lazy,
      page: o => pageOf(idHex, app, o),
      poke: () => changed.forEach(f => f()),
      // Wanted WHOLE after a lazy open: read whole — unless it is not there yet (a view would mark it made, and its
      // first write would then skip listing it in the catalog: a table nobody finds after a reload).
      // ONCE: every caller after the first shares that read (several wanted it whole at once: each read the tree again).
      whole: () => {
        if (!t.lazy && wholeRead) return wholeRead;
        t.lazy = false;
        return (wholeRead = t.absent
          ? Promise.resolve()
          : view().catch(e => {
              // (As a first read whose tree did not open: never "present" with nothing in it — asked again until it opens.)
              wholeRead = null;
              if (e?.kind === "sealed") (st = { s: "unreadable", why: e.message }), waiting.add(idHex);
              else (st = { s: "unknown" }), openAgain(e);
              throw e;
            }));
      },
      // KEEP it (phase 4, Lifecycle): see `keep` below.
      // (AFTER the saves made before it, and BESIDE those made since — in their queue only for its last step, below. 12-29,
      // live: a block "not found" takes 4 s, and a post, an upload's row waited for a whole table's.)
      keep: how => (keeping = Promise.all([ctx.background("storage: keeping", keeping), ctx.background("storage: queue", queue)]).then(() => keep(how))),
      // ITS TREE's BLOCKS as it stands (their contracts; null where it is not all here), and its root.
      rootNow: () => core.tail_root(id),
      blocksNow: () => core.tail_asset(id).groups?.flatMap(g => g.slots.map(([, c]) => c)) ?? null,
      // WRITTEN OUT NOW (what is waiting in the tail, into the tree): before an EDIT, so the version it replaces is
      // in a tree — and its root logged — and every edit leaves the one before in its history.
      flushNow: () => (queue = ctx.background("storage: queue", queue).then(() => core.tail_pending(id) > 0 && flush())),
      // ITS HISTORY of one row: its value at each root the table had (`[{ at, root, value }]`, oldest first; `at`: when
      // that tree was replaced, `value`: bytes, or null — no such row then, or sealed with a key not held here). The old
      // trees' blocks on the row's path fetched as any read's.
      history: async key => {
        const k = typeof key === "string" ? enc.encode(key) : key;
        const out = [];
        // Within the retention, whenever it is read (the log is pruned only by the next flush: a table not written
        // again keeps older entries, never shown).
        const since = Date.now() - daysFor(inSpace) * 86400e3;
        // The CURRENT tree too: a row changed since the last flush (in the tail) had its tree's value before that
        // change — an earlier version as much as a logged root's (its `at`: now — replaced by what the tail holds).
        const now = core.tail_root(id);
        const roots = [...core.tail_root_log(id), ...(now ? [[Date.now(), now]] : [])];
        for (const [at, root] of roots) {
          if (at < since) continue;
          try {
            const going = progress();
            for (let round = 0; ; round++) {
              const r = core.tail_value_at(id, root, k);
              if (!r.fetch && !r.keys) {
                out.push({ at, root, value: r.value });
                break;
              }
              if (!going(r.keys ? { kind: "tail-keys", epochs: r.keys } : { kind: "tail-need", blocks: r.fetch })) throw new Error(`its ${r.keys ? "key" : "blocks"} did not arrive`);
              // (Its tree may be under an EARLIER key than the table's now: that one asked for, as any read's.)
              if (r.keys) await epochKeys(idHex, r.keys, app);
              else await blocks.fetch(idHex, r.fetch, app);
            }
          } catch (e) {
            ctx.failed("history", e, `${app}: a version not read: ${e.message}`);
          }
        }
        return out;
      },
      // The first read to its end (the node's answer, or its silence past the read's wait): what a DECISION waits for.
      answer: () => ctx.background("storage: answer", answer ?? Promise.resolve()),
      // A MEMBER opened it too: followed from now on (the door's budget allowing), so read once more — the door follows
      // only with a read. (12-30: someone who had seen a public space and then joined it, in one page: nothing read its
      // acts again, and a role, a removal reached them only with a reload.)
      follow: () => {
        if (follows) return;
        follows = true;
        const again = () => read();
        ctx.optional("storage: followed from now on", t.answer().then(again, again), () => null);
      },
      // ITS READ STATE (FOUNDATION.md §2, the read machine): `{ s: "unknown" }` (not asked, silent, or shown before
      // its answer), `{ s: "absent" }` (the node ANSWERED not found, or the catalog that would list it says none),
      // `{ s: "present" }`, `{ s: "unreadable", why }`. `absent` above is what a page SHOWS; this is what a DECISION
      // reads.
      get state() {
        return st;
      },
      // DECIDED: the first read's end; still unknown (the node silent), asked once more with the long wait
      // (WAIT.answer). Never reports unknown as anything else.
      decided: () => decide(),
    };
    let answered = false; // the last read had the node's answer (the tail, or "not found"), not silence
    // THE STEP ON ITS WAY (sent, not answered): `lost` once the node pushes ANOTHER writer's step in its place.
    let sending = null;
    t.pushed = () => sending && core.tail_landed(id, sending.seq, sending.hash) === false && (sending.lost = true);
    let listedHere = false; // its listing (`afterCreate`) ran to its end from this page
    let stopAbsent = null; // ABSENT and followed: the door asks again until it appears
    let st = { s: "unknown" }; // the read state (FOUNDATION.md §2)
    let tookAs = null; // the tail's view as last taken (`took`): the same again tells nobody
    let deciding = null; // the second, long read of an undecided tail (shared)
    let longReadAt = 0; // when the last long read ended still undecided (not tried again within a minute)
    async function decide() {
      await t.answer();
      if (st.s !== "unknown") return st;
      if (Date.now() - longReadAt < 60000) return st;
      deciding ??= read(WAIT.answer)
        .catch(e => ctx.failed("table not decided", e, `${app}: ${e?.message ?? e}`))
        .finally(() => ((deciding = null), st.s === "unknown" && (longReadAt = Date.now())));
      await deciding;
      return st;
    }
    let wholeRead = null; // the read that made it whole (shared by every later `whole()`)
    let answer = null; // the first read, to its end: what a decision waits for
    // Each open's PHASES (ms from its start): what a page's measure reads (`opens()`).
    const ph = { app, t0: performance.now() };
    const mark = k => (ph[k] = Math.round(performance.now() - ph.t0));
    opensLog.push(ph);
    const ready = (async () => {
      // THE TABLE'S KEY: the table is sealed, so reading it needs its key, and the key comes only with the person's
      // grant for this site (asked NOW: the node prompts the first time). No grant: nothing of the table reads here.
      // The catalog's key comes with any grant: listing a table is part of using it.
      // A PUBLIC tail (a person's card): in the clear, no key.
      if (open) core.tail_public(id);
      // ASKED FOR WITH ITS KEYS, not after them (12-30, 238 ms an answer: every table of a page's opening waited its key, then
      // its newest epoch's, then the table, each a round trip). The table's address is known here, and the read below
      // happens whatever the keys say: it joins this one ("the door": one GET), or finds it held and opens it with the
      // keys come meanwhile. Not one taken for never made (`known: false`): that is not asked for.
      const grouped = !open && !sealWith && !UNGROUPED.has(app) && !catalogKey && !app.endsWith(`-${CATALOG}`);
      if (known !== false) ctx.optional("storage: a table asked for with its keys", askTable(wait), () => null);
      if (grouped) ctx.optional("storage: a table's newest key asked for with it", access.keyAt(app, -1, { catalog: catalogKey, space: spaceId }), () => null);
      const k = open ? {} : sealWith ? { key: sealWith } : await access.key(app, { catalog: catalogKey, space: spaceId });
      mark("key");
      t.sealed = !!k.key;
      // (Read now: its "no key" said before is solved.)
      if (k.key) (solved(spaceId, `${app}: no key (`), core.tail_seal(id, bytes(k.key)));
      else if (!open) (ctx.log("table sealed", { what: `${app}: no key here (${k.why}): nothing of it reads` }), problem(spaceId, `${app}: no key (${k.why})`, null, null, "key"));
      // WRITES are sealed with the account's newest EPOCH (a node removed from the account then reads nothing written
      // after): the group brought current first. Not a channel (a node reads the MLS channel before it has any epoch),
      // and the catalog not after the group (the group's channel is found through it). No group here: the table's key.
      // (A space's catalog is named in that space — `x<id>-tables`: a catalog all the same.)
      if (k.key && grouped) {
        // (SEALED BY THE GROUP: its table key reads what came before, never written with — `data::Open::group_sealed`.)
        core.tail_group_sealed(id);
        // (A space's: its tree's generations reach the identity as it reconciles — held, `members.keepGenerations` —
        // and writes move onto the one the NODE marks as it moves: `sealNewest`. K8.6: nothing waits on an MLS group.)
        const e = await newestKey(app, catalogKey, spaceId);
        mark("group");
        mark("epoch");
        if (e.key) core.tail_epoch_key(id, e.epoch, bytes(e.key), true);
        else ctx.log("table sealed", { what: `${app}: no generation to write with yet (${e.why}): written once its group's tree is clean` });
        // Kept: when a newer epoch arrives (the group moved: a node removed, one added), writes move onto it.
        t.sealing = { app, catalog: catalogKey, space: spaceId, sp: inSpace?.id ? inSpace : null, epoch: e.key ? e.epoch : -1, key: e.key ?? null };
        // A space's LOST BRANCH (`keys`' heal: this node's commits another beat): its epochs' keys read with, as
        // alternates — what was written there stays readable, and is sealed over to the winner's.
        if (inSpace?.id) await ctx.background("storage: alternates", alternates(id, app, inSpace));
        mark("alternates");
      }
      if (known === false) {
        core.tail_absent(id);
        t.absent = true;
        t.assumed = true; // absent by the caller's word, not the node's: read when asked for without it
        st = { s: "absent" };
        answer = Promise.resolve();
      } else {
        // SHOWN within WAIT.hint, DECIDED on the answer — the one rule of every read: what is held is shown after at
        // most WAIT.hint (no answer yet: shown as not there), and the table changes when the node answers; whatever
        // decides from it (a write, a place noted, a catalog read) waits for the answer (`t.answer()`).
        answer = read().finally(() => mark("read"));
        const shown = await within(answer.then(() => true), WAIT.hint, false);
        if (!shown) {
          t.absent = true;
          ctx.log("table shown before its answer", { what: `${app}: shown after ${WAIT.hint / 1000} s as held; merged when the node answers` });
        }
      }
      // Rows under an older key: sealed over now, a batch per step (in the write queue), where this node signs the tail.
      // NEVER THE ACCOUNT's CHANNEL (G2c 3d: its node's account round alone flushes it and writes its rows — a page
      // only reads it). Live k95-long-tree on 70109b6, twice: fy's page, its open of the channel queued behind a slow
      // tree read, found the tree fx's NODE had just flushed sealed under another key than its own writes' (`rekey`) and
      // BUILT IT AGAIN WHOLE — 45 blocks, seq 24, its history step seq 25, signed by fy's identity — a second writer of
      // the channel beside fx's node, and fy's own node's picture short of "seq 25 its identity signed" from then on.
      const sp = await space.account.strict();
      if ((legacy > 0 || reseal) && (owner === sp?.self || owner === sp?.shared) && !CHANNELS.has(app)) queue = ctx.background("storage: queue", queue).then(sealOld);
      // Rows a page left in this node's own tail (it closed before its quiet flush): flushed once quiet here. A public
      // tail only after a write here (its writes need the person's grant, which a read of it does not show).
      else if (!open && (owner === sp?.self || owner === sp?.shared) && !CHANNELS.has(app) && !t.absent && core.tail_pending(id) > 0) whenQuiet();
      return t;
    })();
    tails.set(idHex, ready);
    live.set(idHex, t);
    spaceOfTail.set(idHex, spaceId ?? null);
    // R4: a failed open is never kept — the next asks again.
    ctx.optional("storage: ready", ready, () => tails.get(idHex) === ready && (tails.delete(idHex), live.delete(idHex)));
    // A TABLE STILL OPENING IS NEVER KEYLESS (never left behind by a reopen): `t.sealed` is set only once its key
    // answers, so a pass during the open took it for keyless and dropped it while its caller held it (12-08, k94 #3 on
    // c2d4b87, the page's own words: "spaces: its open still running"). One that ENDS keyless after a pass ran during
    // its open (its key asked before the keys came) is asked again then — never kept keyless because the pass skipped it.
    let openEnded = false;
    const passesAtOpen = our.reopenPasses;
    ctx.background("storage: open ended", ready.finally(() => (openEnded = true)).then(() => t.keyless() && our.reopenPasses !== passesAtOpen && reopenSoon()));
    t.opening = () => !openEnded;
    t.keyless = () => !open && openEnded && !t.sealed;

    const allowed = () => (catalogKey || spaceId ? Promise.resolve(true) : access.allowed(app));
    // EVERY WRITE IS A SAVE (FOUNDATION §3 `save`): OWED, then HELD or REFUSED with its fault's words — the lifecycle
    // says it in ONE place (`tasks`) and reports a refusal; an update waits for nothing to be owed.
    // (`said`: the fault's OWN words, for the report — `why` is what a person reads, one wording a kind. 12-24, v467: a
    // save refused ×12 was reported as "Your node did not answer in time", and nothing said which step or why.)
    const saidOf = e => [e?.message ?? e, e?.cause?.message ?? e?.cause].filter(Boolean).map(x => rootFirst(String(x))).join(" ← ").slice(0, 300);
    // `rows`: what is written, for the person's own save — WHAT it is (a kind, a title, the first words: `rowFacts`), which
    // `tasks` names in the header. On the page only: a refusal's report never carries it.
    // `run`: the write itself, saying its STEPS as it goes (`telling`: the save under way in this table's queue — one at a
    // time — or null for one the person did not make). `again`: the same save once more, offered where it was refused.
    // (OWED from the moment it is asked, not from its turn: one behind a write the node is silent on was nowhere. 12-25.)
    let telling = null;
    let behind = 0;
    // (`begin`: a save said before its turn is asked for — a merged table asks the node for its key first.)
    const begin = (user, rows) => {
      const key = `${app}#${++our.saves}`;
      const lc = ctx.require("lifecycle");
      ctx.background("storage: save owed", lc.then(l => l.transition("save", key, "owe", { user, what: app, ...(user ? { rows: rowFacts(rows) } : {}) })));
      return {
        tell: user ? what => ctx.background("storage: save step", lc.then(l => l.step("save", key, what))) : null,
        held: () => ctx.background("storage: save held", lc.then(l => l.transition("save", key, "held"))),
        refused: (e, again = null) => ctx.background("storage: save refused", lc.then(l => (l.transition("save", key, "refuse", { user, what: app, kind: e?.kind ?? "bug", why: ctx.say(e), said: saidOf(e) }), user && l.tellAbout("save", key, { again })))),
      };
    };
    const saving = (run, said, again) => {
      if (behind) said.tell?.("Waiting for the save before it");
      behind += 1;
      const turn = ctx.background("storage: queue", queue).then(() => ((telling = said.tell), run())).finally(() => ((telling = null), (behind -= 1)));
      return turn.then(v => (said.held(), v), e => (said.refused(e, again), Promise.reject(e)));
    };
    // INTO THE QUEUE. Said again (`again`), only the rows nothing newer was written over since: never an older value over
    // a newer one.
    let count = 0;
    const hurry = []; // (what a flush when quiet still has to send: ahead, once a save waits behind it)
    const newest = new Map(); // row key → the last save asked of it
    function enqueue(rows, user, plain, said = begin(user, plain)) {
      const n = ++count;
      hurry.splice(0).forEach(up => up());
      for (const [k] of rows) newest.set(k, n);
      const again = () => {
        const still = rows.map((_, i) => i).filter(i => newest.get(rows[i][0]) === n);
        return still.length ? enqueue(still.map(i => rows[i]), true, still.map(i => plain[i])) : Promise.resolve();
      };
      return (queue = saving(() => write(rows), said, again));
    }

    // Read it and follow it. None on the network: its first write is a PUT. No answer at all: the same as none, so
    // it opens empty; a first write the network then refuses resets it and reads it again.
    // Through the DOOR (FOUNDATION §2 R6): read once and followed; a HELD tail answers from the core's copy (its view,
    // with whatever keys are held now) — no GET. `again`: this page knows its copy is wrong (a write refused, its tail
    // reset): read from the node.
    let absentSince = null; // when it was first said not to be there, with no other answer since
    const fromCopy = () => ctx.optional("storage: a lost table's copy", ctx.require("copies").then(c => c.back(idHex)), () => false);
    function askTable(ms) {
      return contract(idHex, `reading ${app}`, { follow: follows, made: app === "card", frames: () => core.tail_get(id)[1], match: x => (x.kind === "tail" || x.kind === "tail-need" || x.kind === "tail-keys" || x.kind === "tail-unreadable" || x.kind === "get-failed") && x.id === idHex, ms });
    }
    async function read(ms = wait, { again = false, afresh = false, putBack = false } = {}) {
      if (again) wrote(idHex);
      let said;
      try {
        said = await askTable(ms);
        if (said.held) said = JSON.parse(core.tail_view(id));
        answered = true;
      } catch (e) {
        // SILENT: shown empty, but UNKNOWN — never "not there" (R1: nothing is made over a table not answered for).
        return undecided(e.message);
      }
      function undecided(why) {
        ctx.log("table not found yet", { what: `${app}: ${why}; shown empty, not decided` }); // (counted in the visit's waits)
        answered = false;
        if (st.s === "unknown") t.absent = true;
        // FOLLOWED AND UNANSWERED: the door asks it again on its backoff (`node.contract`, R6) — read when it answers, as
        // an absent one is (G2c 3c/3d.5: a writer's card or catalog unanswered once was never read again — its devices
        // and feeds never opened, nothing said).
        if (follows && !stopAbsent) stopAbsent = onContract(idHex, () => ctx.background("storage: an unanswered read answered", read().then(() => answered && !t.absent && (stopAbsent?.(), (stopAbsent = null)))));
      }
      // The tail is there: its tree must load too. A tree that does not is an error, never an empty table (that
      // would write over rows it could not see).
      // LAZY: the tail's own state is enough (its pages read the tree when asked).
      if (t.lazy && said.kind !== "get-failed") {
        t.absent = false;
        st = said.kind === "tail-unreadable" ? { s: "unreadable", why: said.said } : { s: "present" };
        if (said.kind === "tail") took(said.tail);
        // (Its tree still to read: its readers told only when the tail's view CHANGED — `took`'s rule.)
        else if (JSON.stringify(said) !== tookAs) {
          tookAs = JSON.stringify(said);
          for (const f of changed) f();
          dataChanged(); // (a view reads it again only once it is here)
        }
        return;
      }
      // NOT THERE, and this device holds a copy of it (`copies`): LOST, not new. Put back first and read again — so a write
      // goes on top of what was there, and an older version never comes back over it (12-28). Not back yet: UNKNOWN, which
      // nothing is written over.
      if (said.kind === "get-failed" && !putBack) {
        const back = await fromCopy();
        if (back === null) {
          st = { s: "unknown", copy: true };
          return undecided("its copy still being put back");
        }
        if (back) {
          ctx.log("storage", { what: `${app}: gone from the network, put back from this device's copy` });
          return read(ms, { again: true, afresh: true, putBack: true });
        }
      }
      // Asked and not there: a network search spent (seconds, on a real network) — named, so what is asked for no
      // reason shows.
      if (said.kind === "get-failed" && answered) ctx.log("asked, not there", { what: `${app} (${label === app ? "by name" : "blinded"}, ${owner.slice(0, 8)}…)` });
      // UNREADABLE (the node answered; this page cannot open it): said at once — never waited on until the read's end.
      if (said.kind === "tail-unreadable") {
        t.absent = false;
        t.unreadable = said.said;
        st = { s: "unreadable", why: said.said };
        waiting.add(idHex);
        ctx.log("table unreadable", { what: `${app}: ${said.said}` });
        problem(spaceId, `${app}: unreadable (${said.said})`);
        return;
      }
      if (said.kind !== "get-failed")
        try {
          said = await settle(said, app, { afresh });
        } catch (e) {
          // (Blocks of its tree LOST, and copied here: put back, as a lost head is.)
          if (e?.kind !== "sealed" && !putBack && (await fromCopy()) === true) return read(ms, { again: true, afresh: true, putBack: true });
          // There, but its tree did not open here (a key not held: unreadable; blocks not arriving: still unknown).
          if (e?.kind === "sealed") (st = { s: "unreadable", why: e.message }), waiting.add(idHex);
          else openAgain(e);
          throw e;
        }
      t.absent = said.kind !== "tail";
      st = said.kind === "tail" ? { s: "present" } : { s: "absent" };
      waiting.delete(idHex);
      absentSince = said.kind === "tail" ? null : (absentSince ?? Date.now());
      if (said.kind === "tail") took(said.tail);
      else {
        core.tail_absent(id);
        // ABSENT AND FOLLOWED (a member's read): asked again on the door's one backoff until it appears, then read —
        // the way an absent catalog is (`absentCatalog`). 10-30, k87-rot: fx opened fy's pins feed as fy's first write
        // was still on its way ("asked, not there") and never asked again — fy's row never read until a reload.
        if (follows && !stopAbsent)
          stopAbsent = onContract(idHex, () => ctx.background("storage: an absent feed appeared", read().then(() => !t.absent && (stopAbsent?.(), (stopAbsent = null)))));
      }
    }

    // A TREE NOT ALL HERE YET IS ASKED AGAIN (12-23, k95-long-tree: the node flushed the account's channel, its page was
    // told of the new root before its blocks reached where a page reads them; "not there" was kept for `LOST_FOR` and
    // nothing asked again — the table stood still until the page was loaded anew). Followed tables only, one run of
    // asks at a time, its blocks asked afresh: 2 s doubling to 30 s, then left to its next step.
    let openingAgain = null;
    function openAgain(why) {
      if (!follows || t.lazy || why?.kind === "sealed" || openingAgain) return;
      const notYet = e => new Fault("not-yet", `${app}: its tree not all here yet`, { message: e?.message ?? String(e), d: { app } });
      openingAgain = ctx
        .optional("storage: a tree asked again", fault.attempt("storage", `${app}: its tree`, async n => {
          if (!n) throw notYet(why);
          await read(wait, { afresh: true }).catch(e => Promise.reject(e?.kind === "sealed" ? e : notYet(e)));
        }, { policy: { "not-yet": { tries: 7, wait: n => Math.min(2000 * 2 ** n, 30000), report: "never" } } }), () => null)
        .finally(() => (openingAgain = null));
    }

    // How long a step the identity signed, not yet on the network as read here, is waited for before it counts as
    // never landed (a page closed between signing and sending).
    const FORK_WAIT = 30000;
    // "NOT THERE" OF A TABLE THAT WAS MADE is one node's word, and a node cut off from the others, whose own copy it deleted, says it too.
    // Written at once, the one new row stood in the place of all there was once the others were reached again (12-31, k186: 1 row
    // of 60 left). So it is not written until the node has said so for GONE_FOR, over reloads too (`upkeepMark`, let go after GONE_OVER unasked).
    // MADE: its catalog lists it, or its identity signed past its first step, other than steps this page saw fail as it made it.
    // A table never made is neither: written at once.
    const [GONE_FOR, GONE_OVER, GONE] = [3600e3, 12 * 3600e3, "gone"];
    let failed = 0; // the last step this page signed for it while it was not there, that did not land
    async function notGone(step) {
      if (!t.absent || !(listed || step > 1) || (step && step <= failed)) return;
      const now = Date.now();
      absentSince ??= now;
      let since = absentSince;
      // (The directory and the catalogs: known to this page alone, as the marks are kept in the first.)
      if (!catalogKey) {
        const marks = (await ctx.optional("storage: when a table was gone", our.upkeepMark(GONE), () => null)) ?? {};
        const [at, last] = marks[idHex] ?? [];
        if (at && now - last < GONE_OVER) since = Math.min(since, at);
        if (now - since < GONE_FOR && !(now - last < 60000))
          ctx.background("storage: when a table was gone", our.setUpkeepMark(GONE, Object.fromEntries([...Object.entries(marks).filter(([k, v]) => k !== idHex && now - v[1] < GONE_OVER).slice(-50), [idHex, [since, now]]])));
      }
      if (now - since >= GONE_FOR) return;
      throw new Fault("not-yet", `${app}: not saved, what is there not found`, { message: `${app}: not saved — this node does not find what is already saved there${step ? ` (signed through step ${step})` : ""}: not written over`, d: { app, still: "Your node can't find what is already saved there, so nothing was written over it. It may be cut off from other nodes" } });
    }
    // EVERY STEP of this tail (a write, a flush, a replace) signed through here. A step the identity refuses as a FORK
    // (it signed this tail further than this page holds): the network read again (`step`), the step prepared again.
    // Caught up — written on what it holds. The node ANSWERED and holds less — those signed steps never landed (or were
    // lost — none arrived in FORK_WAIT): this step goes past them, as a whole state. The node silent — nothing is overwritten on a guess: try again
    // once it answers. Another page of this account writing the same table at once (two tabs, a phone beside a
    // desktop on one node) is a fork every time either moves: caught up, tried again — after a short wait of its own
    // so the two do not meet again in step. (10-15: a flush refused `WouldFork { last_seq: 47 }` had no such path; and
    // two fx pages writing one table lost 7 of 97 writes — one try again was all a write had.)
    async function signed(prepare, doing) {
      let past = null;
      for (let attempt = 0; ; attempt++) {
        let p = await prepare();
        if (past != null) p = core.tail_skip(id, past) ?? p;
        try {
          return void (await step(p, doing));
        } catch (e) {
          if (e.forkedAt == null && t.absent) failed = Math.max(failed, Number(p.seq) || 0);
          if (e.forkedAt == null || attempt >= 16) throw e;
          // NOT YET SEEN is not NEVER LANDED: the other page's step is on its way to this node. Read again until it
          // arrives (10-15: going past at once wrote this page's whole state over steps that had landed — two fx pages
          // writing one table lost 41 of 97 rows, silently).
          telling?.("Another page or device of yours saved there first: starting again from the newest");
          const t0 = Date.now();
          // (OR ITS COPY HERE IS NEWER than what is there — everything lost, and an older copy of another device's put back
          // first, 12-28: not here in the first seconds, this device's copy is put once, and the contract keeps the newer.)
          let copy = false;
          for (let wait = 250; core.tail_next(id) <= e.forkedAt && Date.now() - t0 < FORK_WAIT; wait = Math.min(wait * 2, 4000)) {
            await new Promise(r => setTimeout(r, wait));
            if (!copy && wait >= 2000) copy = await fromCopy();
            await read(undefined, { again: true, afresh: copy === true });
          }
          if (core.tail_next(id) > e.forkedAt) {
            await new Promise(r => setTimeout(r, 50 + Math.random() * 250 * Math.min(attempt + 1, 4)));
            continue;
          }
          if (past != null) throw e;
          if (!answered || copy === null) throw new Error(`${app}: your node has written this further than it can read back right now — try again in a minute`);
          await notGone(e.forkedAt);
          ctx.log("write", { what: `${app}: the identity signed through step ${e.forkedAt}, the network holds step ${core.tail_next(id) - 1} and nothing past it arrived in ${FORK_WAIT / 1000} s: written past it` });
          past = e.forkedAt;
        }
      }
    }

    // ROWS UNDER AN EPOCH WHOSE KEY IS NOT HERE (`unkeyed`: read as absent — right for reading another's history,
    // never for WRITING this one): nothing written, nothing flushed, until the key arrives. A flush rebuilds the tree from
    // the rows this page reads, so it dropped every row it could not (10-18, fx: after an update that left epoch 0
    // behind, a space's catalog was flushed with one row of six — its acts, board and keys unlisted, the space empty).
    const sealedBelow = doing => {
      const u = unkeyed.get(idHex);
      if (u?.epochs.size) throw new Fault("sealed", `${app}: ${doing}, rows under epoch(s) ${[...u.epochs].join(", ")} not readable here yet`, { message: `${app}: ${doing} — part of it is sealed with a key this device does not hold yet; it is saved once the key arrives`, d: { app, epochs: [...u.epochs] } });
    };
    // One write of `rows` (`[[key, value]]`): prepared by the core, signed by the identity delegate with this tail's key,
    // sent as one delta a STEP — as many rows a step as the tail takes before its flush is due (`data::FLUSH_AT`), so
    // N rows cost N / FLUSH_AT steps, never N (12-23, gate on 67d5390: a login's 167 journal moves written one step each
    // took 63 s; the unlock's 60 s bound reloaded the page with its retirement unwritten).
    async function write(rows) {
      if (!(await allowed())) throw new Error(`this app may not change your “${app}”: allow it when your node asks`);
      if (our.refusing) throw new Error(our.refusing);
      // R1 (FOUNDATION.md §2): written only on a DECIDED table — made only where the node answered it is not there,
      // never over one it did not answer for (that would write over rows it could not see).
      telling?.("Asking your node what is there now");
      const now = await t.decided();
      if (now.s === "unknown") throw new Fault("not-yet", `${app}: not saved, its table not read yet`, { message: `${app}: not saved — your node has not answered whether it exists yet; try again in a moment`, d: { app, still: "Your node has not answered yet what is already saved there" } });
      if (now.s === "unreadable") throw new Fault("sealed", `${app}: not saved, its table unreadable here`, { message: `${app}: not saved — ${now.why}`, d: { app } });
      if (now.s === "absent" && listed) await read(undefined, { again: true }).then(() => notGone(0));
      sealedBelow("not saved");
      if (t.refuse) throw new Error(t.refuse);
      // NO GENERATION TO WRITE WITH (a group-sealed table): THE NODE ASKED (G2c phase 3a, FOUNDATION "ONE PICTURE, ONE
      // DECIDER" — `Decide { why: write }`: its round makes the tree clean, resolves concurrent heads, and MARKS the
      // generation to write with; this page decides nothing and never sends the mark), within WAIT.answer; then sealed
      // with what the identity holds. Still none: refused, naming the node's case — never sealed with a key one put out
      // holds (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS"). (A space's table its space's; the account's,
      // and a space's catalog, the scope it seals in.)
      // A SPACE THIS ACCOUNT WAS PUT OUT OF (its `group` REMOVED here — its list says so, the space forgotten, its node
      // no longer handed it): refused AT ONCE, never waiting on a mark its node will not set for it (G2c 3b, k88-join-kick
      // on fy: B, kicked, waited 120 s on "unmandated" — its node had judged it put out and cleared its mark).
      if (t.sealing?.space && (await ctx.require("lifecycle")).state("group", spaceKey(t.sealing.space))?.s === "REMOVED")
        throw new Fault("sealed", `${app}: not saved, this account is out of its space`, { message: `${app}: not saved — this account is not a member of its space any more (put out, or it left)`, d: { app } });
      if (t.sealing && t.sealing.epoch === -1) {
        telling?.("Waiting for your node to pick the key to lock it with");
        // (Marked: sealed with it — `sealNewest`, asked after the round its `Decide` ran.)
        // (It WAITS for the node's decision while the node can reach one — within WAIT.answer, `identity.writing`'s one
        // bound: never refused for a short picture alone; past it, the node's case named — G2c 3b, live k95-long-tree.)
        // (Still unmarked HERE while the node answers a mark — or the table this write holds not the one sealed: SAID,
        // once per change — live k94 on cf22cd6: 79 asks, the node's mark and this page's refusal never named.)
        let saidUnmarked = null;
        const marked = async d => {
          await sealOwn(idHex, t);
          if (t.sealing.epoch !== -1) return true;
          const s = `${app}: the node's mark ${d?.writing ?? "none"}; its key here: ${t.sealing.why ?? "not asked"}${live.get(idHex) === t ? "" : " (this write's table is not the one open: reopened)"}`;
          if (s !== saidUnmarked) ctx.log("table sealing", { what: (saidUnmarked = s) });
          return false;
        };
        const said = await auth.identity.writing(t.sealing.space ?? undefined, marked, WAIT.answer);
        await sealOwn(idHex, t);
        if (t.sealing.epoch === -1) {
          const why = said?.why || "the node marked no generation to write with";
          // (LET IN, and what the others changed not all here: said as that, never the round's own account of it — a
          // person was shown its member ids and counts, 28 Dec 2026. The whole of it stays in the log, `why` above.)
          const words = why.startsWith("keys-not-placed") ? "you are in this space, but some of its changes have not reached your node yet, so nothing can be saved here. Your node keeps asking for them; try again in a few minutes" : `its keys are not ready to write with (${why}); try again in a moment`;
          throw new Fault("not-yet", `${app}: not saved, no generation to write with (${why})`, { message: `${app}: not saved — ${words}`, d: { app, still: "Your node has not said yet which key to lock it with" } });
        }
      }
      // A LISTING NAMES WHAT IS THERE: everything OTHERS read by — its writer's catalog, the space's writers list, its
      // open list, a person's card — names it only AFTER it is made (`afterCreate`): a listed contract is one that is
      // there (owner 10-25: a writer listed with tables it never made was asked by every reader, each a 60 s not-found;
      // 11-05, the owner's node: catalogs noting public tables before a make that never came parked the identity
      // delegate 11 times in 15 min). Only what this account reads for ITSELF (its directory) is noted before
      // (`beforeCreate`). Its own catalog not noting it yet, this device opens it as new — which it is. A listing that
      // did not land after the make is written again with this page's first write of it (each listing step is a
      // no-op once it holds). THE WRITE ENDS LISTED: it resolves once its listing is written, never before — a page
      // closed right after its first write otherwise left a table made and listed nowhere, for good (11-06, k86-mls:
      // fx's `pins` made, the page gone 44 ms later, its catalog row never written; fy never found the row).
      const making = now.s === "absent";
      if (making && beforeCreate) telling?.("Making a place for it");
      if (making && beforeCreate) await beforeCreate();
      const valueOf = value => (typeof value === "function" ? value() : typeof value === "string" ? enc.encode(value) : value);
      for (let i = 0; i < rows.length; ) {
        // (The rows this step takes: up to the tail's flush — at least one.)
        let these = rows.slice(i, i + Math.max(1, Core.flush_at() - core.tail_pending(id)));
        const save = () =>
          signed(() => {
            const kv = these.map(([key, value]) => [enc.encode(key), valueOf(value)]);
            return kv.length === 1 ? core.tail_prepare(id, kv[0][0], kv[0][1]) : core.tail_prepare_rows(id, kv);
          }, "saving to");
        // FULL BY BYTES before its rows are due (12-25: songs with their covers, 9 KB a row — the 28th was refused, and so
        // was every one after it, on every page opened later): flushed, and this step made again; one of several rows still
        // over the limit on an empty tail goes in halves. (Said two ways: the second where the rows alone fit and their
        // framing does not — 36 songs picked at once met it.)
        for (let flushed = false; ; ) {
          try {
            await save();
            break;
          } catch (e) {
            if (!/flushed into its tree first|not a step the tail takes/.test(String(e?.message ?? e))) throw e;
            if (!flushed && core.tail_pending(id)) (flushed = true), await flush();
            else if (these.length > 1) these = these.slice(0, Math.ceil(these.length / 2));
            else throw e;
          }
        }
        if (i === 0 && afterCreate && (making || !listedHere)) telling?.("Listing it, so it can be found");
        if (i === 0 && afterCreate && (making || !listedHere))
          await Promise.resolve()
            .then(afterCreate)
            .then(
              () => (listedHere = true),
              e => ctx.failed("storage", e, `${app}: listing it: ${e?.message ?? e}`),
            );
        i += these.length;
        // FLUSH once the tail is long: its rows into the tree, the tail emptied (in this write's turn of the queue).
        if (Core.flush_due(core.tail_pending(id))) await flush().catch(e => ctx.failed("flush failed", e, `${app}: ${e.message}`));
      }
      t.absent = false;
      st = { s: "present" };
      whenQuiet();
    }
    // FLUSH WHEN QUIET (phase 4, Lifecycle): rows still in the tail once writing has stopped for a while go into the
    // tree — erasure-coded, so they outlive this one tail contract. Each write starts the wait again.
    let quiet = null;
    function whenQuiet() {
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        if (core.tail_pending(id) > 0) queue = ctx.background("storage: queue", queue).then(() => core.tail_pending(id) > 0 && flush(true)).catch(e => ctx.failed("flush failed", e, `${app}: ${e?.message ?? e}`));
      }, filedAfter(app)); // spread: tables quiet together do not flush together
    }
    // ONE STEP of this tail, the one way a tail moves: the prepared step signed by the identity delegate, sent (the
    // first as a PUT, then one delta each), and confirmed. Refused anywhere — by the identity or by the node — it never
    // landed: what this page holds is dropped and the tail read again, so the next step builds on what the network has.
    async function step(p, doing) {
      const t0 = performance.now();
      telling?.("Signing it with your login");
      const r = await auth.identity.sign(p.params, p.seq, p.valueHash, spaceId ?? undefined, blindedAs);
      let refused = r.signed ? null : `the identity said ${r.refused ?? JSON.stringify(r)}`;
      let kind = null;
      // THE TAIL MOVED WHILE IT WAS SIGNED (another writer's step pushed between prepare and commit — 11-26, k95 on fy:
      // the node's account round wrote the channel, `tail_commit` found its signature no longer covers the step, and the
      // write was dropped as REFUSED): not landed — read again and built again on what the network has, as a fork is.
      let commit = null;
      if (!refused) {
        try {
          commit = core.tail_commit(id, r.signed, Date.now());
        } catch (e) {
          core.tail_reset(id);
          await read(wait, { again: true });
          throw Object.assign(new Error(`the write was refused: ${e?.message ?? e} (the table moved while it was signed)`), { forkedAt: p.seq - 1 });
        }
      }
      const mine = (sending = refused ? null : { seq: p.seq, hash: p.valueHash, lost: false });
      if (!refused) {
        // A WRITE IS SPACED (FOUNDATION; `data::update_wait`, the node's too): an UPDATE within 100 ms of this page's last
        // one of the tail is HELD to the gap's end, then sent as its own delta — freenet drops a second UPDATE of one
        // contract from one sender inside 100 ms and never repairs it (live k92, 12-02: B's card seq 3).
        if (commit[0] === "held") {
          ctx.log("write spaced", { what: `${app} seq ${p.seq}: held ${Math.round(commit[1])} ms after this page's last update of it` });
          await new Promise(res => setTimeout(res, commit[1]));
          commit = core.tail_send_held(id, Date.now());
        }
        const [k, frames] = commit;
        kind = k;
        // VERSIONED COPIES (FOUNDATION §2): this step's copy put beside it — `core.tail_versioned_put`, the one rule (the
        // node's `write::signed_with` too). Not waited on: a copy is for a reader behind, never for this write. (The
        // lifecycle JOURNAL — `moves-<day>`, ~275 steps a probe — has none: no record anywhere names its steps, so no
        // reader is ever behind one by evidence, and each copy is one more contract a node holds: nodes evict by count.)
        const copy = isJournal || ownList ? null : core.tail_versioned_put(id);
        // (Its waiter matches ITS OWN put by name — a bare "put" matcher took the step's own answer: live k87-rot on 4411bbf,
        // "saving to pins: no answer from the node in 60 s".)
        if (copy) ctx.background("storage: a step's copy", ctx.optional("storage: a step's copy put", ask(Array.from(copy[1]), x => x.kind === "put" && x.key === copy[0], `${app}: its copy at seq ${p.seq}`, WAIT.save, null, { last: true }), () => null));
        const ok = k === "put" ? "put" : "updated";
        const send = () => ask(frames, x => (x.kind === ok && x.key === name) || x.kind === "refused", `${doing} ${app}`, WAIT.save, null, { quiet: ownList, own: k === "put" ? idHex : null });
        telling?.("Sending it, and waiting for your node to say it is kept");
        let said;
        try {
          said = await send();
        } catch (e) {
          // NO ANSWER: landed or not, nobody knows — this page holds the step as taken, and built on it the next write was
          // refused as well, only the third going through (28 Dec, private nodes). What the network has is read again, and
          // the next write is built on that; this one is said to have failed.
          core.tail_reset(id);
          await ctx.optional("storage: read again after a write with no answer", read(wait, { again: true }), () => null);
          throw e;
        }
        // A TABLE THE NODE MADE A MOMENT AGO (a new space's `files`, made with its salt): a node with no peer connected
        // refuses a client's UPDATE of what only its delegate put ("not hosted"), until this page has carried it
        // (`identity.carryForNode`, freenet #6409). So: carried now, and THE SAME SIGNED STEP sent again — never dropped,
        // which left the next write waiting FORK_WAIT for a step that was never sent (12-25: a first upload refused, the
        // next 33 s). Twice: a carry already under way may have listed before the table was made. (A step that had
        // landed after all — the refusal names nobody — is ignored by the contract and answered as landed.)
        for (let n = 0; n < 2 && k !== "put" && said.kind === "refused" && /operation_error/.test(said.said); n++) {
          ctx.log("write sent again", { what: `${app} seq ${p.seq}: the node refused it, its own new tables carried first` });
          await ctx.optional("storage: the node's writes carried before a write", auth.identity.carryForNode(), () => null);
          telling?.("Your node refused it: sending it again");
          said = await send();
        }
        if (said.kind === "refused") refused = `the node said ${said.said}`;
        // ANSWERED IS NOT LANDED: the node answers "updated" to a delta the contract IGNORED — a step on a base it no
        // longer holds, another writer's step at this seq having reached it first (11-26, k95: fy's step 52 of the
        // account's channel 171 ms before fx's; fx's 52 and its 28 steps after, each answered "updated", none kept — a
        // page opened afresh found the network at 52). The contract's summary with the answer says (`tail_landed`):
        // not landed is a fork — read again and built again on what the network has, as one the identity refuses.
        // (Or the node PUSHED the other step before it answered, `sending.lost`: the summary may be of a later one.)
        else if (k !== "put" && (mine.lost || (said.summary && core.tail_landed(id, p.seq, p.valueHash, said.summary) === false))) {
          const held = said.summary ? `summary ${said.summary.slice(0, 24)}` : "no summary";
          ctx.log("write refused", { what: `${app} seq ${p.seq}: answered "updated", not kept — the node holds another step (${held}${mine.lost ? "; pushed before the answer" : ""}): built again on it`, ms: Math.round(performance.now() - t0) });
          core.tail_reset(id);
          await read(wait, { again: true });
          throw Object.assign(new Error(`the write was refused: ${app} seq ${p.seq} answered but not kept — the node holds another writer's step (${held})`), { forkedAt: p.seq - 1 });
        }
        // MADE HERE by a PUT (which does not subscribe): read once through the door, so this page follows it — another
        // page's or device's writes then reach it (10-15: a table made here never heard of them, and after a reconnect
        // nothing followed it again).
        else if (k === "put") ctx.background("storage: follow what was made", read(wait, { again: true }));
      }
      ctx.log(refused ? "write refused" : "written", {
        what: `${app} seq ${p.seq}${refused ? `: ${refused}` : ` as ${kind === "put" ? "a PUT" : "an UPDATE (one delta)"}`}`,
        ms: Math.round(performance.now() - t0),
      });
      if (refused) {
        core.tail_reset(id);
        await read(wait, { again: true });
        const err = new Error(`the write was refused: ${refused}`);
        const fork = /WouldFork \{ last_seq: (\d+) \}/.exec(refused);
        if (fork) err.forkedAt = Number(fork[1]);
        throw err;
      }
      await view();
    }

    let legacy = 0;
    let reseal = false;
    // WHAT IT LAST TOOK (the tail as its view said it): a read that answers the same — a held contract read again, a
    // `fresh` card read — CHANGES nothing, and its readers are not told (FOUNDATION §3 R7: a check runs on a change to
    // its own inputs). 11-05, v457: a space's key check read a listed account's card fresh each pass; the read fired the
    // card's change, its watch asked for the check again, and the check ran every ~3 s for >10 minutes, identical.
    // (`tookAs`: declared with the read state, above.)
    function took(tail) {
      const as = JSON.stringify(tail);
      const same = as === tookAs && st.s === "present" && !t.absent;
      tookAs = as;
      // Rows arrived (pushed, or read): it exists now, whatever an earlier read found.
      t.absent = false;
      st = { s: "present" };
      if (same) return;
      legacy = tail.legacy ?? 0;
      reseal = !!tail.rekey;
      t.info = { rows: tail.rows.length, pending: tail.pending, flushed: !!tail.root, legacy, unreadable: tail.unreadable ?? 0, writes: tail.writes };
      rows = tail.rows;
      // (A reader that THREW was not told: the next take of this same view tells them again — never "taken already".)
      try {
        for (const f of changed) f();
      } catch (e) {
        tookAs = null;
        throw e;
      }
      dataChanged(); // (a view reads it again only once it is here)
    }
    async function view() {
      if (t.lazy) return void t.poke();
      const v = await settle(JSON.parse(core.tail_view(id)), app);
      took(v.tail);
    }

    // SEAL OVER the rows under an older key (the table's key, an earlier epoch, a lost branch's): 16 rows a step, each
    // sealed with the newest key and its old copy deleted in that same step, signed like any write. A tree under
    // another key than writes' (`rekey`) is built again whole under it by a flush.
    async function sealOld() {
      if (our.refusing) return;
      let n = 0;
      for (let round = 0; round < 64; round++) {
        const p = core.tail_migrate(id, 16);
        if (!p) break;
        await step(p, "sealing");
        n += 1;
      }
      if (n) ctx.log("sealed", { what: `${app}: rows under an older key, sealed over in ${n} step(s)` });
      if (reseal || Core.flush_due(core.tail_pending(id))) await flush();
    }

    // KEEP (phase 4, Lifecycle): the table's ASSET — every block its current tree reaches, in its groups — each block
    // ASKED (its health: a group is WHOLE with all its blocks there, DEGRADED with at least its k, DAMAGED below), then
    // PUT again (re-published where it is there; repaired — made from what is held, parity coded again — where it is
    // not), then the tail's signed state put again, that alone in the write queue. A FLUSH MAY MOVE THE TREE meanwhile: every
    // block of the new one was just put by it, and one of the old one's that can no longer be made is nothing lost.
    // (`history: false`: the current tree alone.)
    // (`on({ done, of })`: how many of its blocks were asked, and at each step before: whoever waits sees that it moves.)
    async function keep({ history = true, on = () => {} } = {}) {
      await t.answer();
      if (t.absent) return null;
      const t0 = performance.now();
      if (t.lazy) await t.whole();
      // Its groups: the current tree's.
      const assetOf = async () => {
        let a = null;
        for (let round = 0; round < 64; round++) {
          a = core.tail_asset(id);
          on({});
          if (a.need) await settle({ kind: "tail-need", id: idHex, blocks: a.need }, app);
          else if (a.keys) await settle({ kind: "tail-keys", id: idHex, epochs: a.keys }, app);
          else break;
        }
        if (!a?.groups) throw new Error(`${app}: its tree did not finish loading`);
        return a.groups;
      };
      // ITS HISTORY's: those only its logged roots reach, within the retention. A block LOST (neither it nor enough of its
      // group is there) is passed over and counted: it costs what only it reaches, never the rest of the history (12-24,
      // v467: one lost block of an old tree stopped a table's whole history being kept).
      const historyOf = async () => {
        const since = Date.now() - daysFor(inSpace) * 86400e3;
        const lost = new Set();
        const going = progress();
        for (;;) {
          const a = core.tail_history_asset(id, since, [...lost]);
          if (a.groups) return a;
          on({});
          if (!going(a.keys ? { kind: "tail-keys", epochs: a.keys } : { kind: "tail-need", blocks: a.need })) throw new Error("it did not finish loading");
          if (a.keys) await epochKeys(idHex, a.keys, app);
          else await Promise.all(a.need.map(b => ctx.optional("storage: an old block", blocks.fetch(idHex, [b], app), () => lost.add(b))));
        }
      };
      const root = core.tail_root(id);
      const current = await assetOf();
      // ITS HISTORY kept too (every version it can read back) — never holding up the current tree's keeping.
      const old = !history ? { groups: [], lost: 0, expired: 0, unkeyed: 0 } : await historyOf().catch(e => (ctx.failed("history", e, `${app}: its history not kept: ${e.message}`), { groups: [], lost: 0, expired: 0, unkeyed: 0 }));
      const older = old.groups;
      if (old.lost || old.unkeyed) ctx.failed("history", new Error(`${app}: ${old.lost} old block(s) not there, ${old.unkeyed} version(s) under a key not held here; the rest of its history kept`));
      const out = { name: app, at: Date.now(), groups: current.length + older.length, history: older.length, lost: old.lost, unkeyed: old.unkeyed, expired: old.expired, blocks: 0, whole: 0, degraded: 0, damaged: 0, missing: 0, put: 0, unmade: 0 };
      // (What the node keeps of it with no page open, `keep.js`: every block, and the tail itself.)
      out.ids = [idHex, ...[...current, ...older].flatMap(g => g.slots.map(([, c]) => c))];
      const of = [...current, ...older].reduce((n, g) => n + g.slots.length, 0);
      // (Four groups at a time: a piece not here is looked for on the network up to half a minute, and one group after the other
      // a table of 1,252 pieces took 3 minutes for 15 such, 12-29, 1.0.0.)
      const left = [...current, ...older];
      const one = async g => {
        on({ done: out.blocks, of });
        const there = await Promise.all(g.slots.map(([, c]) => blocks.probe(c, `keeping ${app}`)));
        const present = there.filter(Boolean).length;
        const parity = g.slots.length - g.k;
        out.blocks += g.slots.length;
        out.missing += g.slots.length - present;
        out[present - g.k >= parity ? "whole" : present >= g.k ? "degraded" : "damaged"] += 1;
        // Only what did not answer is put (rebuilt from its group where needed): re-putting every block read floods the
        // node until its own reads fail (measured on files 2026-10-06: 256 of 433 unanswered re-putting all, 0 reading).
        const puts = [];
        g.slots.forEach(([b], i) => {
          if (there[i]) return;
          const p = core.tail_keep_put(id, b);
          if (p) puts.push(p);
          else if (core.tail_root(id) === root) out.unmade += 1;
        });
        await blocks.put(puts, `keeping ${app}`, { bulk: true });
        out.put += puts.length;
      };
      await Promise.all([0, 1, 2, 3].map(async () => { for (let g; (g = left.shift()); ) await one(g); }));
      on({ done: of, of });
      const said = await (queue = ctx.background("storage: queue", queue).then(() => ask(core.tail_keep_state(id), x => (x.kind === "put" && x.key === name) || x.kind === "refused", `keeping ${app}`, WAIT.save)));
      if (said.kind === "refused") throw new Error(`${app}: its state was refused: ${said.said}`);
      out.ms = Math.round(performance.now() - t0);
      ctx.log("kept", { what: `${app}: ${out.blocks} block(s) in ${out.groups} group(s) — ${out.whole} whole, ${out.degraded} degraded, ${out.damaged} damaged; ${out.put} put again (not answering)${out.unmade ? `, ${out.unmade} not made here` : ""}${out.lost ? `; ${out.lost} old block(s) lost` : ""}`, ms: out.ms });
      return out;
    }

    // FLUSH: the tree's new blocks PUT first (a tail must never name a root whose blocks are not there), then the step
    // naming the new root, signed like any write.
    // A TREE STEP (a flush, a replace): its blocks loaded and put, then the step — prepared again whole on a fork.
    // `quietly`: nobody waits for it: behind what a person waits for, with a file's pieces, until a save of this table does (`hurry`).
    async function treeStep(make, doing, quietly = false) {
      let made = null;
      await signed(async () => {
        for (let round = 0; round < 16; round++) {
          const f = make();
          if (f.need || f.keys) {
            await settle(f.need ? { kind: "tail-need", id: idHex, blocks: f.need } : { kind: "tail-keys", id: idHex, epochs: f.keys }, app);
            continue;
          }
          try {
            await blocks.put(f.puts, app, { last, quiet: ownList, own: !isJournal, bulk: quietly && !behind, moved: up => hurry.push(up) });
          } catch (e) {
            core.tail_reset(id);
            await read(wait, { again: true });
            throw e;
          }
          return (made = f);
        }
        throw new Error("the tree did not finish loading");
      }, doing);
      return made;
    }
    async function flush(quietly = false) {
      sealedBelow("not flushed");
      telling?.("Filing what was saved before it");
      const t0 = performance.now();
      // ITS HISTORY: the root this flush replaces, and the log as it is BEFORE it (a flush drops the log).
      let was, prior;
      const f = await treeStep(() => ((was = core.tail_root(id)), (prior = core.tail_root_log(id)), core.tail_flush(id)), "flushing", quietly);
      hurry.length = 0;
      dispatchEvent(new CustomEvent("craftworks:flushed")); // (`keep`: its tree copied with its head)
      ctx.log("flushed", { what: `${app}: ${f.puts.length} tree block(s) put, the tail emptied (seq ${f.seq})`, ms: Math.round(performance.now() - t0) });
      // …then the replaced root LOGGED (its history: kept for the retention — every row as it was then reads back).
      if (was) {
        const now = Date.now();
        // The space's retention (0: Off — the log pruned to nothing, the replaced root not kept).
        const days = daysFor(inSpace);
        const l = core.tail_log_root(id, prior, was, now, now - days * 86400e3, days ? HISTORY.roots : 0);
        if (l) await step(l, "keeping its history").catch(e => ctx.failed("history", e, `${app}: its history not logged: ${e.message}`));
      }
    }

    return ready;
  }

  // A feed as it stood at sequence `cap`: its versions up to there (`feed::within_cap`, the node's too).
  const withinCap = (v, cap) => !!v && feed.within_cap(v, cap);
  const capped = (f, cap, cappedPages = new WeakMap()) => ({
    owner: f.owner,
    raw: () => (f.raw() ?? []).filter(([, v]) => withinCap(v, cap)),
    // (A page joined underneath is joined here too: the same ask, the same promise — `pageOf`.)
    page: o => {
      const asked = f.page(o);
      const had = cappedPages.get(asked);
      if (had) return had;
      const p = asked.then(p => ({ ...p, rows: p.rows.filter(([, v]) => withinCap(v, cap)) }));
      cappedPages.set(asked, p);
      return p;
    },
    whole: () => f.whole?.(),
    // (Not read whole yet: a table wanted whole reads this one whole as it joins — `take`. Unsaid, a departed writer's
    // posts, found after a board was read whole, never showed: 12-25, k122.)
    get lazy() {
      return f.lazy;
    },
    answer: () => f.answer?.() ?? Promise.resolve(),
    decided: () => f.decided?.() ?? Promise.resolve(f.state ?? { s: "unknown" }),
    onChange: fn => f.onChange(fn),
    get absent() {
      return f.absent;
    },
    get state() {
      return f.state;
    },
    get info() {
      return f.info;
    },
  });

  Object.assign(our, { tail, withinCap, capped });
};
