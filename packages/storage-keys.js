// WHAT READS AND WHAT DOES NOT, a part of `storage` (packages/storage.js): a read's epoch keys asked for, what is sealed
// with a key not held said per space, writes moved onto the newest epoch, and everything opened again when keys arrive.
export const start = async ctx => our => {
  const { space, access, core, glue, bytes, hex, CATALOG, settle, table } = our;

  // REFUSING: set by `keys` when the group says this node was REMOVED from the account. From then on it writes
  // nothing — not even sealing rows over, which would take them out of reach of the nodes that remain.
  our.refusing = null;

  // Tails holding rows sealed with an epoch this node had no key of when read: `id` → { app, epochs }. When a key
  // arrives (`craftworks:keys`: the identity kept an epoch — this node caught up, or joined, or another device of the
  // account moved the group), they are given it and read again: a device added while this page is open is read.
  const unkeyed = new Map();
  // A space table's ALTERNATE keys: another branch's key of a FORKED epoch (MLS, before the tree), as this table's key in
  // that epoch — kept HERE (K8.6: no MLS group holds them, and the identity holds ONE secret an epoch), READ from the
  // space's `keys-history` (`a<epoch>~<tag>`, epoch below 2^24) once a space (`readAlternates`), so what was written on
  // any branch reads. (The bridge's other rows — the MLS epochs, a dropped tree's generations — are the node's to hold:
  // `keys_round::cross_bridge`, G2c 3b; this page writes no bridge row.)
  const alternateKeys = new Map(); // space id → [{ epoch, secret }]
  function keepAlternates(sp, list) {
    const had = alternateKeys.get(sp.id) ?? [];
    const seen = new Set(had.map(a => `${a.epoch}~${a.secret}`));
    const add = list.filter(a => !seen.has(`${a.epoch}~${a.secret}`));
    if (!add.length) return 0;
    alternateKeys.set(sp.id, [...had, ...add]);
    dispatchEvent(new CustomEvent("craftworks:keys", { detail: { space: sp.id } }));
    return add.length;
  }
  const alternatesRead = new Set(); // space ids whose `keys-history` was read for its alternates
  async function readAlternates(sp) {
    const t = await table(space.tableOf(sp, "keys-history"), sp);
    await t.settled;
    const list = [];
    for (const x of t.rows()) {
      const e = x.value && x.key.startsWith("a") ? Number(x.key.slice(1).split("~")[0]) : NaN;
      if (Number.isInteger(e) && e < 2 ** 24) list.push({ epoch: e, secret: String(x.value) });
    }
    return list.length ? keepAlternates(sp, list) : 0;
  }
  async function alternates(id, app, sp) {
    // (Read once a space, in the background: its rows arriving say `craftworks:keys`, and its tables read again.)
    if (!alternatesRead.has(sp.id)) (alternatesRead.add(sp.id), ctx.background("storage: a space's alternate keys", readAlternates(sp)));
    const lost = alternateKeys.get(sp.id) ?? [];
    for (const l of lost) core.tail_epoch_key_also(id, l.epoch, bytes(glue.epoch_table_key(bytes(l.secret), app)));
    return lost.length;
  }
  // WHAT DOES NOT READ here, per space (`problemsIn`): a table with no key for an epoch, a sealed one that does not
  // open, another member's feed that fails — what this page reports into the space (`conversation.reportReads`), so any
  // member sees it on Members & roles without asking for a log. Cleared when it reads after all.
  const problems = new Map(); // space id (hex) → Map(what → when)
  const problemKinds = new Map(); // `${space}|${what}` → its kind
  const spaceKey = x => (!x ? null : typeof x === "string" ? x : hex(x));
  // What settles WHY a read fails (into the report, so it can be resolved from the report alone — never a key, never
  // content): the epoch the failure names; whether this page holds that epoch's key for the table; the tree's newest
  // generation here and whether it places this account; the other branches' epochs it keeps keys of.
  async function diagnose(spObj, table, why) {
    const e = Number((/epoch (\d+)/.exec(why) ?? [])[1]);
    const d = { ep: Number.isFinite(e) ? e : null };
    if (!spObj) return d;
    const tree = (await ctx.require("members")).group(spObj);
    const gens = (await tree.generationNumbers()).map(Number);
    d.at = gens.length ? Math.max(...gens) : null;
    d.placed = tree.placed();
    d.lost = (alternateKeys.get(spObj.id) ?? []).map(l => l.epoch).slice(-8);
    if (d.ep != null && table) {
      const k = await (await ctx.require("access")).keyAt(table, d.ep, { space: spObj.id }).catch(e => ({ why: e?.message ?? String(e) }));
      d.held = !!k?.key;
      if (!k?.key) d.heldWhy = String(k?.why ?? "").slice(0, 60);
    }
    return d;
  }
  // A SPACE's EPOCH NOBODY GAVE (its key asked for before, and never come): asked for again later and later, 10 minutes
  // doubling to a week, on the account's directory (`upkeepMark`) — never on every visit. (12-30, live: four epochs of an
  // old space, two from before its tree, asked for and reported on nearly every visit for days: whoever held them is gone.)
  // This is the ASK and the REPORT alone: the identity is still read each time, and keys that come are told and used
  // (`craftworks:keys`), whenever that is.
  const GAP_MIN = 10 * 60000, GAP_MAX = 7 * 86400000, GAPS = "gaps";
  let gaps = null, gapsKept = null, gapsMoved = false;
  // (Written down together once the page is quiet, the hundred due last.)
  async function keepGaps(all) {
    while (gapsMoved) {
      await (await ctx.require("node")).idle(undefined, 30000);
      gapsMoved = false;
      await our.setUpkeepMark(GAPS, Object.fromEntries(Object.entries(all).sort((a, b) => b[1][1] - a[1][1]).slice(0, 100)));
    }
  }
  const gapsNow = new Map(); // `${space}|${epoch}` → whether it is due, once a page
  const gapDue = (space, epoch) =>
    ctx.cache(gapsNow, `${space}|${epoch}`, async () => {
      if (!(await (await ctx.require("space")).me())) return true;
      gaps ??= our.upkeepMark(GAPS).then(v => ({ ...(v ?? {}) }));
      const all = await gaps, key = `${space.slice(0, 16)}|${epoch}`;
      const [n, next] = all[key] ?? [0, 0];
      if (next > Date.now()) return false;
      all[key] = [n + 1, Date.now() + Math.min(GAP_MIN * 2 ** n, GAP_MAX)];
      gapsMoved = true;
      gapsKept ??= ctx.background("storage: keys asked for in vain", keepGaps(all)).finally(() => (gapsKept = null));
      return true;
    });
  // WHAT NOBODY GAVE (`lostIn(space, table)`): that table, or a writer's list of tables, sealed with an epoch's key asked
  // for more than once, 10 minutes apart at least, and not come — what a page left empty says (`where.unread`).
  async function lostIn(sp, table) {
    const k = spaceKey(sp), all = (await gaps) ?? {};
    return [...(problems.get(k)?.keys() ?? [])].some(w => {
      const [, app, epoch] = /^(\S+): no key for epoch (\d+)/.exec(w) ?? [];
      return !!app && (app === table || app === CATALOG || app.endsWith(`-${CATALOG}`)) && (all[`${k.slice(0, 16)}|${epoch}`]?.[0] ?? 0) > 1;
    });
  }
  // `kind`: "key" (this device holds no key for the table at all — its keys UNREADABLE here), "history" (an earlier
  // epoch's key not given: its node asks the members), "sealed", "feed" (another member's feed failing: theirs).
  const problem = (sp, what, spObj = null, table = null, kind = "sealed") => {
    const k = spaceKey(sp);
    if (!k) return;
    const m = problems.get(k) ?? new Map();
    problemKinds.set(`${k}|${String(what).slice(0, 160)}`, kind);
    const w = String(what).slice(0, 160);
    // New here: also into the day's public health bag (`index.health`, once a kind per space per hour), with what
    // settles its cause.
    // (An epoch's key asked for in vain before: reported when it is asked for again, `gapDue`.)
    const epoch = kind === "feed" ? null : (/epoch (\d+)/.exec(w) ?? [])[1];
    const due = () => (epoch == null ? true : ctx.optional("storage: a key asked for before", gapDue(k, epoch), () => true));
    if (!m.has(w))
      ctx.background("storage: diagnose", Promise.resolve(due()).then(yes => yes && diagnose(spObj, table, w)
        .catch(e => ({ diag: String(e?.message ?? e).slice(0, 60) }))
        .then(d => ctx.require("index").then(ix => ix.health({ k: "cannot-read", s: k.slice(0, 6), why: w, d })))));
    m.set(w, Date.now());
    problems.set(k, m);
  };
  const solved = (sp, prefix) => problems.get(spaceKey(sp))?.forEach((_, w, m) => w.startsWith(prefix) && m.delete(w));
  async function epochKeys(idHex, epochs, app) {
    const spaceId = our.spaceOfTail.get(idHex) ?? null;
    // (All asked for at once: they go in one question.)
    for (const e of epochs) ctx.optional("storage: an epoch's key", access.keyAt(app, e, { catalog: app === CATALOG, space: spaceId }), () => null);
    for (const e of epochs) {
      const k = await access.keyAt(app, e, { catalog: app === CATALOG, space: spaceId });
      core.tail_epoch_key(bytes(idHex), e, k.key ? bytes(k.key) : new Uint8Array(0), false);
      const u = unkeyed.get(idHex) ?? { app, epochs: new Set() };
      if (k.key) (u.epochs.delete(e), solved(spaceId, `${app}: no key for epoch ${e}`));
      else {
        u.epochs.add(e);
        ctx.log("table sealed", { what: `${app}: no key here for epoch ${e} (${k.why})` });
        // (An EPOCH's key not here is its HISTORY — its node asks the members — never this device's keys unreadable.)
        problem(spaceId, `${app}: no key for epoch ${e} (${k.why})`, null, null, "history");
        // A space's epoch this identity was never given (its history): the IDENTITY noted it as it answered no key
        // (`TableKeyAt`), and the NODE asks the space's members for it (G2c 3c — `history_round::gaps`); this page only
        // asks its node now (`members`, `craftworks:key-missing`), and reads this table again when the key arrives
        // (`craftworks:keys`).
        // (An ACCOUNT table's epoch — a generation of the account's tree its node has not reached yet — asked the same
        // way, `space: null`: G2c 3d, the page holds no account tree to tell its tables.)
        const said = () => dispatchEvent(new CustomEvent("craftworks:key-missing", { detail: { space: spaceId ? spaceKey(spaceId) : null, epoch: e } }));
        if (!spaceId) said();
        else ctx.background("storage: a space's key asked for", ctx.optional("storage: a key asked for before", gapDue(spaceKey(spaceId), e), () => true).then(due => due && said()));
      }
      if (u.epochs.size) unkeyed.set(idHex, u);
      else unkeyed.delete(idHex);
    }
  }
  // A TABLE's TREE AS IT STANDS: its root, its blocks' contracts (null where it is not all here), and why none can be named here:
  // its key was asked for and is not held (null once it is). Never a throw: 1-02, live, one such table of a space ended the
  // minute's whole round of copying (`keep`), every minute for days, and every other table was left uncopied with it.
  const treeNow = id => {
    const asset = () => {
      try {
        return core.tail_asset(id);
      } catch (e) {
        return { locked: e?.message ?? String(e) };
      }
    };
    return {
      rootNow: () => core.tail_root(id),
      blocksNow: () => asset().groups?.flatMap(g => g.slots.map(([, c]) => c)) ?? null,
      lockedNow: () => asset().locked ?? null,
    };
  };
  // WRITES MOVE ONTO THE NEWEST EPOCH: an open tail seals with the epoch current when it opened; when the group has
  // moved since (a node removed: it holds the older epochs), what is written from now on is sealed with the newest.
  let resealing = null;
  // ONE PASS AT A TIME, and keys arriving DURING a pass run ONE MORE after it (`resealAgain`): never joined into the
  // pass in flight, which asked some tables before the keys came (11-25, k94 on fz: an account's tree made mid-pass;
  // the tables the pass had already asked kept "no generation to write with" and every write to them was refused).
  let resealAgain = false;
  // A WRITE SEALS ITS OWN TABLE (`sealOwn`: the table object it writes — 10-22, measured: a chat send waited ~20 s
  // while every table open on the page asked the identity for its newest key, one after another; the walk over all of
  // them is the keys' event's, below). Never a lookup by its id: the table open under that id may be ANOTHER object
  // (12-08, k94-keys-late #3 on c2d4b87: `spaces` left behind by a reopen while its write held it; the write sealed the
  // new one, its own stayed "no generation to write with" for good).
  const sealOwn = (idHex, t) => sealTables([[idHex, t]]);
  const sealNewest = () => {
    if (resealing) return (resealAgain = true), resealing;
    resealing = sealTables(our.live).finally(() => ((resealing = null), resealAgain && ((resealAgain = false), sealNewest())));
    return resealing;
  };
  // (THREE TABLES AT ONCE, each sealed as its own answer comes — never the identity's four places, so what a person does
  // is asked beside it. 12-25, 20 spaces open and each answer 310 ms away: one after another, a keys event kept the node
  // busy for 25 s, and what waits for an idle node — every other space's unread — with it.)
  const sealTables = tables => {
    const left = [...tables];
    const three = async () => {
      for (let x; (x = left.shift()); ) await sealTable(x);
    };
    return Promise.all([three(), three(), three()]);
  };
  const sealTable = async ([idHex, t]) => {
    const w = t?.sealing;
    if (!w) return;
    const e = await ctx.optional("storage: access.keyAt", access.keyAt(w.app, -1, { catalog: w.catalog, space: w.space }), () => ({}));
    // NO GENERATION TO WRITE WITH (the mark cleared: the tree places one the list puts out): nothing written until
    // the node marks one (asked by the next write: `identity.writing`).
    if (!e.key) {
      // (WHY none, kept: a write still unmarked names it — `identity.writing`'s wait never said what refused it.)
      w.why = String(e.why ?? "no key");
      if (w.epoch !== -1) (core.tail_no_writing(bytes(idHex)), (w.epoch = -1), (w.key = null));
      return;
    }
    w.why = null;
    // ANOTHER generation to write with — the mark moves either way (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE
    // WHO SEALS": a clean tree's current one may be below one held to read) — or the SAME epoch with another key (a
    // fork healed: the winner's key for that epoch).
    if (e.epoch === w.epoch && e.key === w.key) return;
    core.tail_epoch_key(bytes(idHex), e.epoch, bytes(e.key), true);
    const healed = e.epoch === w.epoch;
    if (healed && w.sp) await ctx.background("storage: alternates", alternates(bytes(idHex), w.app, w.sp));
    w.epoch = e.epoch;
    w.key = e.key;
    ctx.log("table sealing", { what: `${w.app}: writes now with epoch ${e.epoch}${healed ? " (its winning key: a fork healed)" : ""}` });
  };
  addEventListener("craftworks:keys", () => sealNewest());
  // THE TABLES WAITING FOR AN EPOCH's KEY given it when keys arrive (R3) — ONE pass at a time, and keys arriving DURING
  // a pass run another after it (`rekeyAgain`): never dropped (11-06, v458, the owner's first page after login: a
  // keys event coming while a pass still asked the busy identity was dropped, and the space stayed unreadable until a
  // reload). A table read UNREADABLE for that epoch (its "no key" is the core's answer until the core is given the
  // key: a read again alone never opens it) opens in place; one whose open FAILED so (R4: not kept) is opened anew by
  // the page (`craftworks:reopen`).
  let rekeying = null;
  let rekeyAgain = false;
  const rekey = () => {
    if (!unkeyed.size) return;
    if (rekeying) return void (rekeyAgain = true);
    rekeying = (async () => {
      let gone = 0;
      for (const [idHex, u] of [...unkeyed]) {
        await ctx.background("storage: epochKeys", epochKeys(idHex, [...u.epochs], u.app));
        if (unkeyed.has(idHex)) continue;
        const t = our.live.get(idHex);
        if (!t) {
          if (waiting.delete(idHex)) (tails.delete(idHex), (gone += 1));
          continue;
        }
        if (t.lazy) {
          t.poke();
          continue;
        }
        const v = await ctx.optional("storage: settle", settle(JSON.parse(core.tail_view(bytes(idHex))), u.app), () => null);
        if (v?.tail) {
          ctx.log("table opened", { what: `${u.app}: the epoch key arrived` });
          waiting.delete(idHex);
          solved(t.spaceId, `${u.app}: unreadable`);
          t.took(v.tail);
        }
      }
      if (gone) (ctx.log("tables reopened", { what: `${gone} table(s) whose open failed unreadable: opened again with the key` }), tellReopen(gone));
    })().finally(() => ((rekeying = null), rekeyAgain && ((rekeyAgain = false), rekey())));
  };
  addEventListener("craftworks:keys", rekey);

  our.saves = 0; // this page's saves, numbered (each its own `save` process)
  const tails = new Map(); // id hex -> Promise<tail> (opened once per page)
  // R3 (FOUNDATION.md §2): what did NOT read here — UNREADABLE (sealed with a key not held), or opened with NO KEY —
  // is not terminal: when keys arrive (`craftworks:keys`, or the account's group turns member) every such tail leaves
  // the caches, with the merged tables and the directory built on it, and the page is told to show what it is on again
  // (`craftworks:reopen`): opened anew, with the keys now held. No reload.
  const waiting = new Set(); // id hex of tails read unreadable
  const mergedNow = new Map(); // at → the merged table, once open
  let reopenedAt = 0;
  our.reopenPasses = 0; // passes begun (an open that ends keyless after one began during it asks again: `tailAt`)
  async function reopenAfterKeys() {
    our.reopenPasses += 1;
    // UNREADABLE ones: read again IN PLACE — a table that opens now changes, and whoever reads it draws again. A space
    // table first takes its space's alternates as they are NOW (another branch's keys a member handed over the bridge).
    for (const idHex of [...waiting]) {
      const t = our.live.get(idHex);
      if (t?.sealing?.sp) await ctx.optional("storage: alternates", alternates(bytes(idHex), t.sealing.app, t.sealing.sp), () => 0);
      ctx.background("storage: live.get", t?.reread());
    }
    // A merged table's writer feeds that did not open: gathered again (merged in as they arrive).
    for (const m of mergedNow.values()) m.retryFailed?.();
    // Opened with NO KEY: left behind only when its key is held NOW (its key is set when it opens) — one still without
    // a key stays as it is (never a loop of reopening what cannot open).
    const out = [];
    const how = []; // per table left behind: whether its open had ENDED (k94 on c2d4b87: one dropped mid-open, inferred)
    for (const [idHex, t] of [...our.live]) {
      if (!t.keyless?.()) continue;
      const k = await ctx.optional("storage: access.key", access.key(t.app, { space: t.spaceId }), () => ({}));
      if (k.key) (out.push(idHex), how.push(`${t.app}: its open ${t.opening?.() ? "still running" : "ended"}`));
    }
    if (!out.length) return 0;
    for (const idHex of out) (tails.delete(idHex), our.live.delete(idHex), waiting.delete(idHex), unkeyed.delete(idHex));
    for (const [k, p] of [...our.opening]) ctx.background("storage: p.then", p.then(t => out.includes(our.hexOf(t.id)) && our.opening.get(k) === p && our.opening.delete(k)));
    for (const [at, m] of [...mergedNow]) if (m.built.some(id => out.includes(id))) (our.tables.delete(at), mergedNow.delete(at));
    if (our.directoryTail && out.includes(our.hexOf(our.directoryTail.id))) (our.directoryOpen = null), (our.directoryTail = null);
    ctx.log("tables reopened", { what: `${out.length} table(s) opened before their key was held: opened again with it (${how.join("; ")})` });
    tellReopen(out.length);
    return out.length;
  }
  // The page shown again (at most every 30 s): its components open them anew. One asked inside the 30 s is told at
  // their end, never dropped (a second table's key arriving just after the first's reopened nothing).
  let reopenOwed = null;
  function tellReopen(n) {
    const wait = reopenedAt + 30000 - Date.now();
    if (wait <= 0) return void ((reopenedAt = Date.now()), dispatchEvent(new CustomEvent("craftworks:reopen", { detail: { tables: n } })));
    reopenOwed ??= setTimeout(() => ((reopenOwed = null), tellReopen(n)), wait);
  }
  let reopenTimer = null;
  const reopenSoon = () => (clearTimeout(reopenTimer), (reopenTimer = setTimeout(reopenAfterKeys, 500)));
  addEventListener("craftworks:keys", reopenSoon);
  ctx.background("storage: ctx.require", ctx.require("lifecycle").then(l => l.on("account", (_, to) => to === "MEMBER" && reopenSoon())));

  // THE KEY A GROUPED TABLE IS WRITTEN WITH. The NODE marks its generation, and says it with the key: given, nothing here
  // waits for the page's own look at the account's devices, which goes on behind; what it moves comes by `craftworks:keys`.
  // No key given: that look first, a login still being placed. (12-30, live v524: the devices took up to 8 s, and every
  // table with them.)
  async function newestKey(app, catalog, spaceId) {
    const ask = () => access.keyAt(app, -1, { catalog, space: spaceId });
    const e = await ask();
    if (spaceId || catalog) return e;
    const placed = ctx.require("keys").then(k => k.ready());
    if (e.key) return ctx.background("storage: the account's devices", placed), e;
    await placed;
    return ask();
  }

  Object.assign(our, {
    unkeyed, keepAlternates, alternates, problems, problemKinds, spaceKey, problem, solved, lostIn, epochKeys, treeNow, sealOwn,
    newestKey, sealNewest, tails, waiting, mergedNow, reopenSoon,
  });
};
