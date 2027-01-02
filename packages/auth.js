// AUTH, a capability (no UI: the dialog is the `login` component): who is logged in, and the ways in. What an account
// IS (its key log, which account words hold, changing them) is the `identity` capability's; who its nodes are is the
// `membership` capability's.
// - `check()`: who is logged in, or null. Never a dialog.
// - `unlock(pin)`, `join(entropy, pin, { fresh })`: the two ways in (a PIN on this node; recovery words, which make this
//   node a member); `accept(answer)` turns an answer that opened a member into the session.
// - `logout()`: ends this app's session and starts the app again at home.
// Every change is announced as a `craftworks:auth` event (detail: the person, or null), so a page can switch views.
// - A MEMBER is one NODE's key in the account, kept by the identity delegate on that node and opened by a PIN. Every
//   browser on the node shares its members and sessions. One node can hold several members, of one person or of
//   several. Registering makes the recovery words and shows them ONCE; no node keeps them.
export async function start(ctx) {
  const id = await ctx.require("identity");
  const { glue, hex, bytes: hexBytes } = await ctx.require("node");
  // THE SESSION's lifecycle (FOUNDATION.md §3: `session`): recorded here (shadow — nothing gated on it yet).
  const life = await ctx.require("lifecycle");
  const fault = await ctx.require("fault");
  let current = null;
  let made = null; // the DID (hex) of an account this page registered

  const announce = () => dispatchEvent(new CustomEvent("craftworks:auth", { detail: current }));
  const opened = a => {
    current = {
      member: a.unlocked.member,
      did: glue.did_of(hexBytes(a.unlocked.did)),
      didBytes: hexBytes(a.unlocked.did),
      data: a.unlocked.data, // the account's data key (public, hex), or null
      // Made by this page just now: nothing of it is on the network yet, so there is nothing to read, only to create.
      fresh: made === a.unlocked.did,
    };
    ctx.log("logged in", { what: `${current.did.slice(0, 24)}… member ${current.member.slice(0, 12)}…` });
    if (life.state("session", "me").s !== "OPEN") life.transition("session", "me", "open", { fresh: current.fresh, did: current.did });
    announce();
    return current;
  };

  // Whether this page STARTED with nobody logged in (its first answer): a session opened later was a login made HERE
  // (a PIN, recovery words, a registration) — the loader's resume is for that alone, never for a visit.
  let startedOut = null;
  // NOBODY LOGGED IN, held as a session is (11-03, measured: an idle guest page asked its identity "who is logged in"
  // 24,600 times in two minutes — every view, on every data signal — and a node's delegate parks under that, refusing
  // the account's own writes; the owner's node refused 749 on 11-02). One ask shared by every caller; asked again when
  // it can have moved: this page's login (`opened`), its logout (a reload), or the page shown again (focus, a login made
  // in another tab of this node).
  let asking = null;
  let nobody = false;
  const askAgain = () => (nobody = false);
  addEventListener("focus", askAgain);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && askAgain());
  async function check() {
    if (current) return current;
    if (nobody) return null;
    const p = (asking ??= id.who());
    let w;
    try {
      w = await p;
    } finally {
      if (asking === p) asking = null;
    }
    // (Another caller of the same ask opened it: ONE login, announced once — 12-25, every page load announced it 5-6
    // times, each writing the account's devices contract and its copies again, unchanged.)
    if (current) return current;
    startedOut ??= !w.unlocked;
    if (!w.unlocked) nobody = true;
    return w.unlocked ? opened(w) : null;
  }

  // SOMEONE IS LOGGED IN AFTER ALL: the node had dropped the build's code, not its sessions. The page, drawn for a
  // visitor meanwhile (`identity.who`), starts again as theirs.
  id.whenHere?.(w => w?.unlocked && !current && ctx.background("auth: a session found", restart("this node has a session of the login build it fetched")));

  async function logout() {
    await id.lock();
    current = null;
    life.transition("session", "me", "lock", {});
    ctx.log("logged out", {});
    announce();
    // The app starts again, at home: every capability holds per-session things (grants asked, tables and their keys,
    // the account's group), and none of them may reach the next person to log in on this page.
    await restart("logged out", { home: true });
  }
  // THE SESSION STARTED AGAIN — the page's one reload of its own (FOUNDATION §3 `session`): what every capability holds
  // per session moved — a logout (home), the account's data key rotated (K8.7: its tables at new addresses, as a login
  // does). The journal kept first; the place kept otherwise (a resume, §3 — the drafts carry what was typed).
  async function restart(why, { home = false } = {}) {
    ctx.log("session", { what: `the session starts again: ${why}` });
    await ctx.background("auth: moves kept", life.keepNow());
    if (home) location.hash = "#/";
    location.reload();
  }

  // Log in with the PIN. A member made by an EARLIER build of the identity delegate is not in this one (a delegate's
  // secrets stay with its build): on a PIN this build does not know, the earlier builds are asked, newest first, and
  // the member the PIN opens there is moved here, so an update never costs anyone their login.
  // (`another`: the person said the account is none listed — "Another account": the PIN is not named from the lists.)
  // THE PIN ACCEPTED, THE LOGIN IS OVER (owner 12-25: "my login prompt still not close for very long time after login" —
  // 181 s: every earlier build walked, swept, then 60 s for the journal). It waits for ONE thing: an earlier build that
  // still holds this account's keys, which only the PIN opens and the reload forgets. Said while it lasts (`tell`). The
  // rest goes on after the reload (`houseKeep`).
  async function unlock(pin, did = null, { another = false, tell = () => {} } = {}) {
    const r = await unlock_(pin, did, another, tell);
    if (r.unlocked) nobody = false; // (a login made here: who is logged in is asked again)
    if (r.unlocked) {
      const who = did ?? glue.did_of(hexBytes(r.unlocked.did));
      // (Read already, as a rule: the dialog lists the accounts of every build. One slow to say is not waited for: the
      // housekeeping reads it, and says so if it holds this account.)
      const missing = ctx.optional("auth: keys missing", missingKeys(), () => null);
      // (Read already, as a rule: said only when it is waited for.)
      const looking = setTimeout(() => tell("Your PIN is right. Looking whether an earlier version on your node still holds your keys"), 800);
      await bounded(readAll("the earlier builds still holding this account"), READ_WAIT_MS, "reading the earlier builds").finally(() => clearTimeout(looking));
      if (r.movedFrom || ctx.identityPrior.some(p => holdsStill(p, who))) {
        tell("Your PIN is right. Bringing your keys over from the version before");
        await bounded(retireEarlier(pin, r.movedFrom ?? null, r.movedWhole ?? false, who), 120_000, "the retirement walk");
      }
      // (Not known within a second: the next login's, which waits for it — `noteMissing`. Until 1-02 no login did, a node that
      // reads the account's directory slowly never looked; nor did one whose earlier build still named the account.)
      let sought = null;
      const noted = Array.isArray((await ctx.optional("auth: parked", (keptOnce ??= keptHere()), () => new Map())).get(missingAt(who)));
      await bounded(missing.then(m => (sought = m)), noted ? 15_000 : 1000, "whether a key is missing");
      if (sought) {
        tell("Your PIN is right. Looking for an older key on your node, a minute at most");
        const said = { of: sought.gaps.length, found: 0, asked: [], cut: true }, t = Date.now();
        await bounded(seekKeys(pin, who, sought, said), SEEK_MS, "a missing key looked for in the earlier builds");
        sayAfter(said, Date.now() - t);
      }
    }
    return r;
  }
  // A KEY THIS ACCOUNT ASKED FOR IN VAIN (`storage`'s gaps), LEFT WITH THE ENTRY A WORDS LOGIN REPLACED (12-30: before the
  // words took its keys over, `keysBefore`): an earlier build still knows that entry. Looked for once for each newest
  // earlier build and each key more that is missing (SOUGHT, on the account's directory; cut off at SEEK_MS, closed half-way, or one not asked: twice more), at a PIN login:
  // the one moment the account's secret can be read, and the page forgets it as it loads again. Nothing missing: nothing asked.
  // (SEEK_MS was 10 s until 1-02: a slow node takes a minute to start a build put away. Kept under a name of its own since, so the
  // tries of that search don't count.)
  const SEEK_MS = 60_000, SEEK_BUILDS = 3, SEEK_AMONG = 8, SOUGHT = "sought-2";
  // THAT A KEY IS MISSING, kept beside the lists of accounts (`Park`), where a login reads it before the account is open.
  const missingAt = did => `missing:${did}`;
  async function noteMissing(did) {
    const kept = await (keptOnce ??= keptHere()), m = await ctx.optional("auth: keys missing", missingKeys(), () => undefined);
    if (m === undefined || !!m === Array.isArray(kept.get(missingAt(did)))) return;
    if (!m && !kept.has(missingAt(did))) return;
    if (!(await ctx.optional("auth: park", id.park(missingAt(did), m ? [] : null), () => null))?.parked) return;
    kept.set(missingAt(did), m ? [] : null);
    if (m) move(ctx.identityPrior[0], "seek", { why: `${m.gaps.length} key(s) asked for in vain, not looked for yet: the next PIN login looks` });
  }
  // WHAT A SEARCH CAME TO, in a health record of the page after the login's reload (numbers alone, and how each build took it).
  function sayAfter({ of, found, asked, cut, self }, ms) {
    const why = `looked for ${of} key(s) in ${Math.round(ms / 1000)} s${cut ? ", CUT OFF" : ""}: ${found} found; ${self ?? (asked.map((how, i) => `${i + 1}: ${how}`).join(", ") || "no earlier build asked")}`;
    life.afterReload("build", keyOf(ctx.identityPrior[0]), "seek", { why, found, of, cut, asked });
  }
  async function missingKeys() {
    const storage = await ctx.require("storage"), newest = ctx.identityPrior[0];
    if (!newest) return null;
    const gaps = Object.keys((await storage.upkeepMark("gaps")) ?? {});
    const [build, n, of] = gaps.length ? ((await storage.upkeepMark(SOUGHT)) ?? []) : [];
    const before = build === keyOf(newest) && of === gaps.length ? n : 0;
    return gaps.length && before < 3 ? { gaps, note: n => storage.setUpkeepMark(SOUGHT, [keyOf(newest), n, gaps.length]), before } : null;
  }
  // Newest build first, until every missing key is found. Proven by the account's own secret (`memberByWords`): never another
  // account's entry, and no PIN tried there. That entry's PIN there becomes the present one (never an older one again),
  // in one write: closed at any moment, the build is as a login with the words leaves it.
  async function seekKeys(pin, did, { gaps, note, before }, said) {
    await note(before + 1);
    const here = new TextDecoder().decode(await ctx.require("identity-build"));
    const me = (await id.handoverFrom(here, pin, did))?.handed;
    if (!me?.data) return void (said.self = "this build did not hand the account's secret");
    const names = (await id.namesFrom(here, pin, did))?.names;
    const data = hexBytes(names ? names + me.data : me.data);
    const nameOf = (space, e) => `${hex(space).slice(0, 16)}|${e}`, lacks = new Set(gaps);
    for (const [space, epochs] of await id.keysOfMember(null, did, pin, null, here)) for (const [e] of epochs) lacks.delete(nameOf(space, e));
    said.of = lacks.size;
    let whole = true, asked = 0;
    for (const prior of ctx.identityPrior.slice(0, SEEK_AMONG)) {
      if (!lacks.size || asked === SEEK_BUILDS) break;
      const k = said.asked.push("not answered yet") - 1;
      const { how, got } = await seekIn(prior, me.seed, did, pin, data);
      said.asked[k] = how;
      if (got) asked += 1;
      else if (how !== NOT_THERE) whole = false;
      if (!got) continue;
      const found = got.flatMap(([space, epochs]) => epochs.filter(([e]) => lacks.has(nameOf(space, e))));
      if (found.length) await handOver({ keys: got });
      said.found += found.length;
      ctx.log("earlier build", { what: `${keyOf(prior).slice(0, 12)}…: ${lacks.size} missing key(s) looked for with the entry before: ${found.length} there` });
      for (const [space, epochs] of got) for (const [e] of epochs) lacks.delete(nameOf(space, e));
    }
    // (One could not be asked, a build the node is still loading: the next PIN login looks again.)
    if (whole || !lacks.size) await note(3);
    said.cut = false;
  }
  // One build: registered again for this only where it was put away, and put away again after. `how` it took it, in words for
  // the record; `got`: its keys, where it was asked to the end.
  const NOT_THERE = "not there, no code to start it";
  async function seekIn(prior, mine, did, pin, data) {
    await going.get(prior);
    let r = await id.memberByWords(did, data, prior);
    let open = false;
    const away = !!r?.missing;
    if (away && !(await id.archived()).has(prior)) return { how: NOT_THERE };
    const back = away && !!(await id.registerPrior(prior)).registered;
    if (away && !back) return { how: "could not be started" };
    try {
      if (back) r = await id.memberByWords(did, data, prior);
      const on = back ? "started again" : "there";
      if (r?.silent || r?.missing) return { how: `${on}, no answer` };
      if (r === null) return { how: `${on}, can't read the question`, got: [] };
      const seed = r?.handed?.seed;
      if (!seed) return { how: `${on}, not this account`, got: [] };
      if (seed === mine) return { how: `${on}, present entry only`, got: [] };
      open = true;
      if (!(await id.setPinFrom(prior, hexBytes(seed), did, pin, data))) return { how: `${on}, entry before: not opened` };
      const got = await id.keysOfMember(null, did, pin, null, prior);
      const n = got.reduce((n, [, epochs]) => n + epochs.length, 0);
      return got.whole ? { how: `${on}, entry before: ${n} key(s)`, got: got.filter(([, epochs]) => epochs.length) } : { how: `${on}, entry before: keys not all answered` };
    } finally {
      if (open) await ctx.optional("auth: its session closed", id.lockFrom(prior), () => null);
      if (back) await id.unregisterPrior(prior);
    }
  }
  // Work on the earlier builds a login waits for, `ms` at most: what is left past it, and what failed, is said.
  async function bounded(work, ms, what) {
    let timer;
    await Promise.race([
      work.catch(e => ctx.log("earlier build", { what: `${what}: not finished: ${e?.message ?? e}` })),
      new Promise(res => (timer = setTimeout(() => (ctx.log("earlier build", { what: `${what}: still working after ${ms / 1000} s: the rest left` }), res()), ms))),
    ]).finally(() => clearTimeout(timer));
  }
  // EARLIER BUILDS ON THIS NODE — the `build` machine (FOUNDATION §3 "Earlier builds on a node"): each walk below reads
  // a build into it and acts only as it allows; none keeps its own conditions.
  const keyOf = prior => prior.split(":")[0];
  const at = prior => life.state("build", keyOf(prior));
  const move = (prior, event, d = {}) => {
    try {
      life.transition("build", keyOf(prior), event, d);
      return true;
    } catch (e) {
      ctx.log("earlier build", { what: `${keyOf(prior).slice(0, 12)}…: ${event}: ${e?.message ?? e}` });
      return false;
    }
  };
  // Whether an earlier build still NAMES the account and may be asked for it (B6): its keys are not all here yet.
  const READ_WAIT_MS = 3000;
  const holdsStill = (prior, did) => PIN_FROM.includes(at(prior).s) && life.names(at(prior), did);
  // Its accounts as its state says them: the list, or null — it cannot say whom it holds.
  const accountsAt = prior => life.accountsOf(at(prior));
  // The accounts kept here for the builds unregistered from this node (`Park`): build → DIDs, or null.
  const keptHere = async () => new Map(((await ctx.optional("auth: parked", id.parkedAccounts(), () => null))?.parked ?? []).map(x => [x.prior, x.accounts]));
  // THE LIST KEPT FOR A BUILD: this build's — else the one kept by the NEWEST earlier build that keeps one (12-24: each
  // build's `Park` was read by itself alone, so after the NEXT update an account only in an unregistered build was on no
  // list, and its PIN opened nothing). A build is unregistered by a newer one: those are read first (`readList`'s order).
  const parkedAsked = new Map();
  async function keptFor(prior, kept) {
    if (kept.has(prior)) return { accounts: kept.get(prior) };
    for (const newer of ctx.identityPrior.slice(0, ctx.identityPrior.indexOf(prior))) {
      await reads.get(newer);
      if (at(newer).s !== "LISTS" && at(newer).s !== "RETIRED") continue;
      const a = await ctx.cache(parkedAsked, newer, () => id.parkedFrom(newer), { silent: true });
      // (It keeps lists and did not answer: what it kept for this one is unknown, never "nothing".)
      if (a?.silent) return { silent: true };
      const x = (a?.parked ?? []).find(p => p.prior === prior);
      // (Kept HERE from now on: that build is unregistered itself after this login, and is asked no more.)
      if (x) return (await ctx.optional("auth: park", id.park(prior, x.accounts), () => null), { accounts: x.accounts });
    }
    return null;
  }
  // WHOM EACH SAID IT HOLDS, as it answered, for a list to SHOW at once (`accounts`' `seen`, told by `hear`) — never for a
  // login: what the machine holds of it waits for the newer builds (`keptFor`), one of which may not answer.
  const said = new Map();
  const hearing = new Set();
  const hear = () => hearing.forEach(f => f());
  // READ one build into the machine: whom it holds, as it answers (a RETIRED one stays so).
  async function read(prior, kept) {
    if (at(prior).s === "RETIRED") return;
    const ask = () => ctx.optional("auth: accountsFrom", id.accountsFrom(prior), () => ({ silent: true }));
    const late = at(prior).s === "SILENT";
    let a = await ask();
    // (A build silent before says TWICE that it cannot read the question: the first may be its late answer to another.)
    if (late && a === null) a = await ask();
    if (a?.silent) return void move(prior, "silent");
    if (!a?.missing && !Array.isArray(a?.accounts)) return void move(prior, "cannot-say", { accounts: null });
    if (a.accounts) (said.set(prior, a.accounts), hear());
    const k = await keptFor(prior, kept);
    if (a.missing && k?.silent) return void move(prior, "silent");
    if (a.missing) return void move(prior, k ? "kept" : "absent", { accounts: k?.accounts ?? null });
    // (B10: an account that LEFT it — the list kept here no longer names it, and a newer build holds it — is not its.)
    const gone = Array.isArray(k?.accounts) ? a.accounts.filter(d => !k.accounts.includes(d)) : [];
    const newer = gone.length ? new Set([...(await ownAccounts()), ...ctx.identityPrior.slice(0, ctx.identityPrior.indexOf(prior)).flatMap(p => accountsAt(p) ?? [])]) : null;
    move(prior, "lists", { accounts: a.accounts.filter(d => !gone.includes(d) || !newer.has(d)) });
  }
  // AN ACCOUNT HAS LEFT an earlier build (B10): its PIN there is not the one it has here, so nothing there is asked for it
  // again — kept so in the build's list, which a later login reads (`read`).
  async function leave(prior, did) {
    const accounts = accountsAt(prior);
    if (!Array.isArray(accounts) || !accounts.includes(did)) return;
    const rest = accounts.filter(d => d !== did);
    if ((await ctx.optional("auth: park", id.park(prior, rest), () => null))?.parked) move(prior, at(prior).s === "RETIRED" ? "closed" : "left", { accounts: rest });
  }
  // READ ONCE a login, eight at a time (FOUNDATION: a build not answering costs its 30 s once); the walks move what it
  // read. Each build once, whichever walk asks for it first (`reads`).
  let keptOnce = null;
  const reads = new Map();
  async function readList(list, why) {
    const t = performance.now();
    const kept = await (keptOnce ??= keptHere());
    const todo = list.filter(p => !reads.has(p));
    const n = todo.length;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (todo.length) {
        const prior = todo.shift();
        if (!reads.has(prior)) reads.set(prior, read(prior, kept));
        await reads.get(prior);
        hear();
      }
    }));
    await Promise.all(list.map(p => reads.get(p)));
    if (n) ctx.log("earlier build", { what: `${n} earlier build(s) read in ${((performance.now() - t) / 1000).toFixed(1)} s (${why})` });
    return kept;
  }
  const readAll = why => readList(ctx.identityPrior, why);
  // THE SILENT ONES READ AGAIN (B12), by the fault POLICY as the PIN walks ask them again: 10 s apart, 7 times, until none
  // is silent or `enough()`. (12-24, freenet 0.2.160: a node held v467's queue for 44 s — read once and given up after 30,
  // the accounts it holds were on no list.)
  const silentNow = () => ctx.identityPrior.filter(p => at(p).s === "SILENT");
  // NOT WHILE THE WORDS (or a registration) LOG IN (`joins`): they need nothing of a build that stays silent, and each ask
  // of one that freenet cuts off is another run of it, 5 to 10 s in which the node answers nobody (12-28, 1.0.0, v493's
  // build cut off at every run: a words login took 299 s, a registration's PUT was refused beside such a run).
  let joins = 0;
  async function readAgain(enough = () => false, seen = () => {}, tries = 7) {
    if (!silentNow().length || enough()) return;
    await fault
      .attempt("earlier build", "reading the earlier builds not answering yet", async () => {
        if (joins) throw new fault.Fault("not-yet", "a login with the words goes first");
        for (const [p, a] of parkedAsked) if ((await a)?.silent) parkedAsked.delete(p);
        for (const p of silentNow()) reads.delete(p);
        await readAll("the ones not answering before");
        seen();
        const n = silentNow().length;
        if (n && !enough()) throw new fault.Fault("not-yet", `${n} earlier build(s) not answering yet`, { d: { silent: n } });
        return null;
      }, { policy: { "not-yet": { tries, wait: () => 10000, report: "never" } } })
      .catch(fault.absentOnly);
  }
  // A BUILD KEPT AS "CANNOT SAY" THAT CAN (B12: unregistered while its list was never read — v467's logins did so, and
  // its accounts were on no list): registered again, read, its list kept. Newest first, and no further than the first
  // that truly cannot say: the question came with one build, and every newer one answers it.
  // STARTED ONLY TO BE ASKED, IT IS PUT AWAY AT ONCE (B14, 12-27, the publishing node: a build from October registered by
  // the login dialog, nobody logging in, was still waking and writing hours later), and one that truly cannot say is
  // asked once, not at every opening of the dialog (`askedKey`, kept beside the lists).
  // (Once at a time: a second list asked for meanwhile waits for the first's, or it would pass on to an older build.)
  let askingKept = null;
  const readKeptUnread = seen => (askingKept ??= readKeptUnread_(seen).finally(() => (askingKept = null)));
  async function readKeptUnread_(seen) {
    const kept = await (keptOnce ??= keptHere());
    for (const prior of ctx.identityPrior) {
      if (at(prior).s === "CANNOT_SAY") return void (await putAgain(prior));
      if (at(prior).s !== "UNREGISTERED" || accountsAt(prior) || !(await id.archived()).has(prior)) continue;
      if (kept.has(askedKey(prior))) return;
      // (Never marked in use: a mark is a login's, and says that this one must stay.)
      if (!(await revive(prior, { did: null }))) continue;
      if (at(prior).s === "CANNOT_SAY") return void (await putAgain(prior));
      const accounts = accountsAt(prior);
      if (!accounts) continue;
      await ctx.optional("auth: park", id.park(prior, accounts), () => null);
      ctx.log("earlier build", { what: `${keyOf(prior).slice(0, 12)}…: kept as one that cannot say, it lists ${accounts.length} account(s)` });
      seen();
      await putAgain(prior);
    }
  }
  // B14: A BUILD PUT AWAY ONCE AND ON THE NODE AGAIN goes again when no login uses it (`Using`, any page's — this one's
  // PIN walk too, `markedHere`): only one something is kept for (never one no sweep has judged), by the sweep's own rules.
  // A walk that wants it meanwhile waits (`reach`), and registers it again.
  const askedKey = prior => `asked:${prior}`;
  const going = new Map();
  function putAgain(prior) {
    if (going.has(prior)) return going.get(prior);
    const work = (async () => {
      const kept = await keptFor(prior, await (keptOnce ??= keptHere()));
      if (!kept || kept.silent) return;
      const says = at(prior).s === "CANNOT_SAY";
      const used = (await ctx.optional("auth: in use", id.inUse(), () => null))?.inUse;
      if (!used) return; // (not known: it stays)
      const gone = await sweepOne(prior, { archive: await id.archived(), inUse: () => used.includes(prior) || markedHere.has(prior) });
      if (gone && says && (await ctx.optional("auth: park", id.park(askedKey(prior), []), () => null))?.parked) (await keptOnce).set(askedKey(prior), []);
    })().catch(e => ctx.log("earlier build", { what: `${keyOf(prior).slice(0, 12)}…: not put away again: ${e?.message ?? e}` })).finally(() => going.delete(prior));
    going.set(prior, work);
    return work;
  }
  // NO STORE OF ITS OWN (FOUNDATION B7): the page runs in the node shell's frame, sandboxed without allow-same-origin —
  // localStorage, sessionStorage, IndexedDB, cookies and the Cache API all refuse (measured 11-25 on fx). What a login
  // knows of the earlier builds it reads from them: every build, once a login (`readAll`).
  // The builds THIS login marked in use (B3 holds another login's marks, never its own).
  const markedHere = new Set();
  // A BUILD READY TO BE ASKED WITH THE PIN for `did` (null: an account the login could not name) — as the machine
  // allows (`pin`: B1, B6; `may`: its detail — `gather`, `movedFrom` for the retirement walk), checked FIRST, before any
  // mark or call: registered here, or registered again from the archive (`revive`, B5); then marked IN USE (B3). Every
  // walk through here — never a check of its own beside it (11-01 audit: only the retirement walk checked before
  // marking, and the find walk marked every build it would then refuse).
  // (The states a PIN may go to: the table's own — `build.pin.from` — never a list kept here.)
  const PIN_FROM = life.MACHINES.build.events.pin.from;
  async function reach(prior, did, may = {}) {
    const d = { did, ...may };
    await going.get(prior);
    // (Nothing to ask there — not on the node, nothing kept: no mark, no ask. 10-31, fy: every walk marked every one
    // of ~160 builds in use, a call to the identity each — 13k page→delegate messages an hour.)
    if (!PIN_FROM.includes(at(prior).s)) return false;
    if (at(prior).s !== "UNREGISTERED" && !move(prior, "pin", d)) return false;
    markedHere.add(prior);
    await ctx.optional("auth: in use", id.using(prior), () => null);
    if (at(prior).s !== "UNREGISTERED") return true;
    if (!(await revive(prior, { did, gather: !!may.gather }))) return false;
    return at(prior).s !== "UNREGISTERED" && PIN_FROM.includes(at(prior).s) && move(prior, "pin", d);
  }
  // REGISTERED AGAIN from the archive (B5), and read.
  async function revive(prior, d) {
    if (!move(prior, "revive", { ...d, archived: (await id.archived()).has(prior) })) return false;
    if (!(await id.registerPrior(prior)).registered) return false;
    move(prior, "revived");
    await read(prior, await (keptOnce ??= keptHere()));
    return true;
  }
  // WHAT AN EARLIER BUILD HOLDS of the account, its session open there on `pin`: its keys (`moved`: null — not read yet;
  // else whether the handover read them whole), then each space's earlier epochs. Whether ALL of it was read (B11).
  async function gather(prior, pin, did, moved) {
    let whole = moved;
    if (moved === null) {
      const k = await id.moveKeysFrom(prior, pin, did, { epochsOnly: true }).catch(e => ({ said: e.message }));
      whole = !k.said && !!k.whole;
      move(prior, k.said ? "keys-not-read" : "keys-gathered", k.said ? { why: k.said } : { epochs: k.moved, spaces: k.spaces });
    }
    let kept = 0;
    let spaces = 0;
    for (const sp of (await ctx.optional("auth: spaces", (await ctx.require("space")).mine.strict(), () => ((whole = false), []))).filter(s => s.kind !== "account")) {
      const e = await id.epochsFrom(prior, sp.idBytes, 2 ** 24).catch(e => ({ said: e.message, silent: true }));
      if (e.silent) whole = false;
      kept += e.kept ?? 0;
      spaces += 1;
    }
    move(prior, "epochs-kept", { kept, spaces });
    return whole;
  }
  // The EARLIER builds' upkeep for this member, retired (an empty mandate each): every build stays on the node and
  // wakes every minute, and one the member left would act on its last mandate — admitting by stale rules, re-keying
  // under its own. Newest first, up to the first that does not hold this PIN: a member is in every build from the one
  // that made it (a handover keeps the PIN), and each wrong PIN counts against a build's tries — at most one here. A
  // build that answers nothing (still loading, or one that never runs) counted no try: passed over. In the background.
  // On the way, every earlier build holding the member hands the EPOCH KEYS this build lacks (`epochsOnly`): the member
  // may have been moved from an older one (a newer build slow to answer), and a key only a newer build got — a space's
  // later epoch — would otherwise be lost (seen: "no key here for epoch 17").
  // (`movedWhole`: every key of the build it moved from was read — `moveKeysFrom`.)
  async function retireEarlier(pin, movedFrom, movedWhole, did = null) {
    const t0 = performance.now();
    ctx.log("earlier build", { what: `the retirement walk begins (moved from ${movedFrom ? movedFrom.slice(0, 12) + "…" : "none"})` });
    // One earlier build: retired, its epoch keys this build lacks gathered — the handover's (`epochsOnly`), and every
    // space's MLS epochs asked by number (`epochsFrom`: an earlier build's handover walked only the numbers just below
    // its latest epoch — once a space's epochs were BeeKEM generations, its MLS epochs were left behind: v401 → v403,
    // 10-18, a channel unreadable after the PIN).
    const one = async prior => {
      // (Reached and asked only as the machine allows — B1, B6 — and marked in use only then: `reach`.)
      if (!(await reach(prior, did, { gather: true, movedFrom: prior === movedFrom }))) return { missing: true };
      const accounts = accountsAt(prior);
      let whole = prior === movedFrom && movedWhole; // every key it holds of this account was READ (B11)
      const r = await id.retireFrom(prior, pin, did).catch(e => ({ said: e.message }));
      // (ITS LIST, if it was never read — it answers now: kept as "cannot say", the OTHER accounts there were on no list
      // after its unregistering, 12-24. Still not read: said, and the sweep leaves it for the next login.)
      if (r.retired && at(prior).s === "SILENT") await read(prior, await (keptOnce ??= keptHere()));
      if (r.retired) move(prior, "retired", { accounts: accountsAt(prior) ?? accounts, unread: at(prior).s === "SILENT" });
      else if (r.silent) move(prior, "silent");
      else if (!r.missing) move(prior, "stopped", { why: r.said ?? null });
      if (r.retired) {
        whole = await gather(prior, pin, did, prior === movedFrom ? whole : null);
        // ITS OLD PIN THERE replaced by one nobody knows (B11) — last of all, and only once every key there was read.
        // Then the account has left that build: a PIN asked there again would be a wrong one, and count a try.
        // …ONCE, whichever kind of build it is: one that keeps its PIN (`kept`) was left on the list, and EVERY later login
        // registered it again and read all its keys anew (12-25).
        if (whole && did) {
          const c = await id.closePinFrom(prior, pin, did).catch(e => ({ said: e.message }));
          if (c.replaced || c.kept) await leave(prior, did);
          if (!c.kept) ctx.log("earlier build", { what: `${keyOf(prior).slice(0, 12)}…: the account's PIN there ${c.replaced ? "replaced by one nobody knows" : `NOT replaced (${c.said})`}` });
        }
        // ITS LAST ASK THERE: the session this walk opened, closed (12-24: a node gone back to that build was logged in).
        await ctx.optional("auth: its session closed", id.lockFrom(prior), () => null);
      }
      // (A WRONG PIN there is this account's older one, B10: it opened this build. One try there, never one a login —
      // five lock v467 and older for EVERY account on the node.)
      if (r.wrong && did && (await ownAccounts()).includes(did)) await leave(prior, did);
      return r;
    };
    // Newest first, up to the first that does not hold this PIN. A SILENT one (an overloaded or still loading build —
    // exactly the one whose rounds must stop) is asked again by the fault policy, never passed over for good (10-18:
    // v401's build, overloaded, answered nothing, and kept running its rounds on the owner's node after the login).
    // FROM THE BUILD IT CAME FROM (`movedFrom`, the handover's): the builds newer than it never held this member — the
    // handover asked them first — and one of them saying "not here" ended the walk before the member's own build was
    // retired (10-20: a build published only to a test node, newer than the release before, stopped every retirement).
    let silent = [];
    const from = movedFrom ? ctx.identityPrior.indexOf(movedFrom) : -1;
    // (The account KNOWN: a build that lists its accounts and not this one is never asked — no PIN, no try; one that
    // cannot list them, from before the question, is walked as before.)
    await readAll("the retirement walk: every build");
    for (const prior of from > 0 ? ctx.identityPrior.slice(from) : ctx.identityPrior) {
      const r = await one(prior);
      if (r.silent) silent.push(prior);
      else if (!r.retired && !r.missing) break;
    }
    if (silent.length)
      await fault
        .attempt("earlier build", "retiring the earlier builds not answering yet", async () => {
          const still = [];
          for (const prior of silent) if ((await one(prior)).silent) still.push(prior);
          silent = still;
          if (silent.length) throw new fault.Fault("not-yet", `${silent.length} earlier build(s) not answering yet`, { d: { silent: silent.length } });
          return null;
        }, { policy: { "not-yet": { tries: 30, wait: () => 20000, report: "never" } } })
        .catch(fault.absentOnly);
    // Keys gathered: what reads with them is read again.
    dispatchEvent(new CustomEvent("craftworks:keys"));
    ctx.log("earlier build", { what: `the retirement walk ends after ${((performance.now() - t0) / 1000).toFixed(1)} s` });
    // (Those retired here only, before the mark this page put on them is another page's: the rest is `houseKeep`'s.)
    await sweep(did, { retired: true });
  }
  // AFTER A LOGIN, in the page it loads again, behind everything (FOUNDATION "A login ends at its PIN"): every build read,
  // the sweep. Cut short, it goes on at the next visit: the sweep takes the oldest builds first, so while any of the
  // newest 8 is still registered it is not done — 8 asks a visit, not 160.
  // (NOT DONE while a login's mark holds one back — this very login's, its page gone with the reload: the sweep again at
  // the job's next run. 12-27, private nodes: tried once a page, it left the build it had registered for good.)
  let housekept = false;
  let heldBack = [];
  async function houseKeep() {
    if (housekept || !current) return;
    housekept = true;
    const did = current.did;
    await noteMissing(did);
    if (!life.cameFromLogin && !heldBack.length) {
      const newest = ctx.identityPrior.slice(0, 8);
      await readList(newest, "whether an earlier build is still on this node");
      // (…and the one a login's list registers again to ask it: the newest kept as "cannot say", older than those.)
      const kept = await (keptOnce ??= keptHere());
      const unsaid = ctx.identityPrior.find(p => kept.has(p) && kept.get(p) === null);
      if (unsaid) {
        await readList([unsaid], "the newest one kept as \"cannot say\"");
        if (at(unsaid).s === "CANNOT_SAY") await putAgain(unsaid);
      }
      if (newest.every(p => ["ABSENT", "UNREGISTERED"].includes(at(p).s))) return;
    }
    // (Held back at the run before: read again — the login using it may have changed what is kept for it.)
    if (heldBack.length) keptOnce = null;
    for (const p of heldBack) reads.delete(p);
    await readAll("the housekeeping: every build");
    // (ONCE more, not seven times: nobody waits on this, a build silent now is read by the next login, and one that is
    // stuck runs its whole backlog again at every ask, the login's own work waiting behind it — 28 Dec, private nodes:
    // the first save beside a stuck build took four minutes.)
    await readAgain(undefined, undefined, 1);
    // NEVER PASSED OVER QUIETLY: one that still holds this account — silent as the PIN was given — is the next login's.
    for (const prior of ctx.identityPrior.filter(p => holdsStill(p, did))) move(prior, "owed", { why: "it still holds keys of this account: the next login reads them" });
    heldBack = await sweep(did);
    housekept = !heldBack.length;
  }
  life.job("earlier builds put away", { every: 600e3, delay: 45e3, needs: () => !!current || "nobody is logged in", run: houseKeep });
  // THE SWEEP (FOUNDATION B2–B5): every earlier build the machine lets go, unregistered — its accounts (or "cannot
  // say") kept here first; eight at a time. Answers those a login's mark held back. Measured 10-30 on fz: 41 builds nobody retired, 670 ms a wake-up each, starved
  // every build on the node.
  // (`retired`: only those this login's walk retired. Oldest first: `houseKeep` tells by the newest whether it is done.)
  async function sweep(did = null, { retired = false } = {}) {
    const t = performance.now();
    const archive = await id.archived();
    const busy = new Set(((await ctx.optional("auth: in use", id.inUse(), () => null))?.inUse ?? []).filter(p => !markedHere.has(p)));
    if (!retired) await readAll("the sweep: every build");
    const todo = ctx.identityPrior.filter(p => (retired ? at(p).s === "RETIRED" : life.MACHINES.build.events.sweep.from.includes(at(p).s)));
    let gone = 0;
    const held = [];
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (todo.length) {
        const prior = todo.pop();
        if (await sweepOne(prior, { archive, inUse: () => busy.has(prior), did })) gone += 1;
        else if (busy.has(prior) && archive.has(prior)) held.push(prior);
      }
    }));
    ctx.log("earlier build", { what: `${gone} earlier build(s) unregistered in ${((performance.now() - t) / 1000).toFixed(1)} s (${archive.size} archived)` });
    return held;
  }
  // ONE BUILD UNREGISTERED, as the machine allows — the sweep's, and `putAgain`'s. Whether it went.
  async function sweepOne(prior, { archive, inUse, did = null }) {
    const accounts = accountsAt(prior);
    // (Not read: nothing is kept for it — "cannot say" kept in its place would hide whom it holds.)
    const unread = !!at(prior).detail?.unread || !!(parkedAsked.has(prior) && (await parkedAsked.get(prior))?.silent);
    const kept = !unread && !!(await ctx.optional("auth: park", id.park(prior, accounts), () => null))?.parked;
    if (!move(prior, "sweep", { unread, archived: archive.has(prior), inUse: inUse(), kept, did })) return false;
    if (!(await id.unregisterPrior(prior)).gone) return false;
    move(prior, "unregistered", { accounts });
    return true;
  }
  // THE ACCOUNTS ON THIS NODE, each with the build holding it (`prior`: null — this one): what a login lists, so a PIN
  // goes only to the build that holds the account chosen (10-30, measured on fy: one login asked ~30 earlier builds
  // with its PIN; each holding another account counted a wrong try, most were locked). A build from before the
  // question lists nothing: its accounts are reached by "another account" (the PIN asked of each, as before).
  // In order: this build's, then the earlier builds' newest first (each account under the newest build listing it).
  // `seen(list)`: what is known so far, as it is — this build's, then with the newest earlier builds' — for a page to
  // show while the rest are read (a node with ~160 of them: up to a minute after an update), each build's as it answers:
  // one that answers nothing holds back its own alone (28 Dec 2026: the newest was cut off at every ask, and what the
  // others list came only once its 30 s were over).
  // `wanted`: an account a login names — no more is waited for than the newest build naming it. `once`: each build asked
  // once, a silent one not again.
  async function accounts(seen = null, wanted = null, o = {}) {
    let tell = null;
    try {
      return await accounts_(seen, wanted, o, t => hearing.add((tell = t)));
    } finally {
      hearing.delete(tell);
    }
  }
  async function accounts_(seen, wanted, { once = false }, heard) {
    const own = await ownAccounts();
    const listed = (at = accountsAt) => {
      const out = new Map(own.map(did => [did, null]));
      for (const prior of ctx.identityPrior) for (const did of at(prior) ?? []) if (!out.has(did)) out.set(did, prior);
      return [...out].map(([did, prior]) => ({ did, prior }));
    };
    const tell = () => seen?.(listed(p => accountsAt(p) ?? said.get(p)));
    heard(tell);
    if (seen) {
      seen(own.map(did => ({ did, prior: null })));
      await readList(ctx.identityPrior.slice(0, 8), "the accounts on this node: the newest builds first");
    }
    // (Each build read into the machine: its own list, or the one kept here when it was unregistered — B2.)
    await readAll("the accounts on this node: every build");
    tell();
    // (Found: listed, and no newer build is silent — it may name it too, B8.)
    const found = () => {
      const a = wanted && listed().find(a => a.did === wanted);
      return !!a && !silentNow().some(p => !a.prior || ctx.identityPrior.indexOf(p) < ctx.identityPrior.indexOf(a.prior));
    };
    if (!once && !found()) await readAgain(found, tell);
    if (!found()) (await readKeptUnread(tell), tell());
    return listed();
  }
  const ownAccounts = async () => (await ownRead()) ?? [];
  // …null when this build did not answer: a login must know (B13), a list shows what it has.
  const ownRead = async () => (await ctx.optional("auth: accounts", id.accounts(), () => null))?.accounts ?? null;
  // WHETHER AN ACCOUNT MAY BE HERE THAT NO LIST NAMES: a build a PIN may go to that cannot say whom it holds (B1, B6).
  // After `accounts()`. Without one, "an account from an earlier version" is nothing a person can have.
  const unnamed = () => ctx.identityPrior.some(p => PIN_FROM.includes(at(p).s) && accountsAt(p) == null);
  // …and one that did not answer: an account it holds is not on the list, and may be when it is read again (B12).
  const unread = () => silentNow().length > 0;
  // THE ACCOUNT A LOGIN NAMES WHEN THE PERSON PICKED NONE (FOUNDATION B1, B7): the one the NEWEST build listing accounts
  // lists — this build first, then the earlier builds newest first (`accounts`' order): the account used last on this
  // node. That build lists several, or no build lists any: none (the person picks). No store: derived from the lists.
  const namedOf = list => {
    const top = list.filter(a => a.prior === list[0]?.prior);
    return top.length === 1 ? top[0].did : null;
  };
  async function unlock_(pin, did = null, another = false, tell = () => {}) {
    // ONE ASK of an earlier build: what it said (`silent`: not answering yet — a build the node is still loading).
    // (Reached and asked only as the machine allows — B1: no PIN to a build naming other accounts.)
    const askFor = async (prior, who) => ((await reach(prior, who)) ? ctx.optional("earlier build", id.handoverFrom(prior, pin, who), null) : { missing: true });
    const askOnce = prior => askFor(prior, did);
    // The member an earlier build hands over, moved here with its keys (the account's group, the epochs it could read)
    // before anything reads a table.
    const moveIn = async (prior, h, who) => {
      tell("Your PIN is right. Moving your login to this version of Craftworks");
      const bytes = x => (x ? hexBytes(x) : new Uint8Array(0));
      // The account's seeds: its NAMES seed first, where that build keeps one apart from the data seed (K8.7, after a
      // rotation) — `names ‖ data`; else the one seed.
      const handed = h.handed.data ? await id.namesFrom(prior, pin, who) : null;
      if (handed?.silent || handed?.refused) throw new Error(`the earlier build did not give the account's names seed (${handed.refused ?? "no answer"}): log in again in a moment`);
      const names = handed?.names ?? null;
      const seeds = names ? new Uint8Array([...bytes(names), ...bytes(h.handed.data)]) : bytes(h.handed.data);
      const p = await id.provision(bytes(h.handed.seed), bytes(h.handed.did), pin, seeds);
      // (The data seeds it replaced: what was sealed to them before a rotation still opens here.)
      if (p.unlocked && handed?.old?.length) await ctx.optional("auth: dataOldKeep", id.dataOldKeep(handed.old), () => null);
      ctx.log("member moved", { what: `from the earlier build ${prior.slice(0, 12)}…: ${p.unlocked ? "logged in" : JSON.stringify(p)}` });
      p.movedFrom = prior;
      if (p.unlocked) {
        tell("Your PIN is right. Moving your keys to this version of Craftworks");
        const k = await id.moveKeysFrom(prior, pin, who).catch(e => ({ moved: 0, said: e.message }));
        p.movedWhole = !k.said && !!k.whole;
        ctx.log("member moved", { what: `its keys: ${k.group ? "the account's group and " : ""}${k.moved} epoch(s), ${k.spaces ?? 0} space(s), this device's member seed ${k.seed ?? "not asked"}${k.said ? ` (${k.said})` : ""}` });
      }
      return p;
    };
    // THE MEMBER TAKEN only when no build NEWER names its account (FOUNDATION B8, the `take` guard): it is taken from that
    // one, when it is PICKED (11-06, v458, the owner's first login: the find walk took the member from a build the v457
    // login had retired, and the sweep unregistered the v457 build that held it). A PIN given for an account the login
    // could not name that opens one the node LISTS is not that one's login: passed over, nothing said (12-24).
    const ix = p => ctx.identityPrior.indexOf(p);
    const take = async (prior, h) => {
      const who = glue.did_of(hexBytes(h.handed.did));
      const newest = ctx.identityPrior.find(p => life.names(at(p), who));
      // NEVER ONE THIS BUILD HOLDS (B13): its PIN here is the only one it has — an earlier build may still have the one its
      // words cancelled, and taking the member there would set that PIN again.
      const own = await ownRead();
      if (!own) return { slow: true };
      if ((newest && ix(newest) < ix(prior)) || own.includes(who)) return { missing: true };
      return move(prior, "take", { did: who, newer: null }) ? moveIn(prior, h, who) : { missing: true };
    };
    // AN ACCOUNT CHOSEN: its PIN to the ONE build holding it — this one, or the earlier one that lists it (the newest:
    // `accounts`). Never to another (a wrong PIN there counts against a build that holds someone else).
    // A CHOSEN ACCOUNT NO BUILD LISTS: its PIN is not sent to this build (it holds nothing of it), and no "wrong PIN" is
    // made of it: the find walk, then `missing` (11-27, gate107-1: B's account held only by a candidate build this one's
    // history never had — this build, listing 6 others, counted B's right PIN as wrong).
    // THE PIN IS THE CHOSEN ACCOUNT's, OR IT IS WRONG (12-24: another account's PIN logged that person in instead): each
    // build is asked for that account (`identity.unlock`, `askPin`), and nothing says whose else the PIN is.
    if (did) {
      // (This build's own list first: an account on it needs no earlier build read.)
      // (Not answered: not "not here" — an earlier build would be asked, B13.)
      const own = await ownRead();
      if (!own) return { slow: true };
      if (own.includes(did)) return id.unlock(pin, did);
      const held = (await accounts(null, did)).find(a => a.did === did);
      if (held) {
        tell("Checking your PIN with the earlier version that saved this account");
        const h = await askOnce(held.prior);
        return h?.handed ? take(held.prior, h) : (h ?? { missing: true });
      }
    }
    // NOT CHOSEN (the login's list not drawn yet when the PIN came — 11-06, v458: every build read, 45 s), and not
    // "another account": the account NAMED FROM THE LISTS (FOUNDATION B1) — the one the form preselects (`namedOf`);
    // its PIN to the newest build naming it, as if chosen. A wrong PIN there is a wrong PIN: no find walk ("another
    // account" is the person's to say). None nameable while some build lists an account: the person picks.
    if (!did && !another) {
      const list = await accounts();
      const who = namedOf(list);
      if (who) {
        const prior = list.find(a => a.did === who).prior;
        ctx.log("earlier build", { what: `the account not chosen: named from the lists (${who.slice(0, 24)}…, the newest build listing accounts lists it alone)${prior ? `, asked of ${prior.slice(0, 12)}…` : ""}` });
        if (!prior) return id.unlock(pin, who);
        const h = await askFor(prior, who);
        return h?.handed ? take(prior, h) : h?.silent ? { slow: true } : (h ?? { missing: true });
      }
      if (list.length) return (ctx.log("earlier build", { what: `the account not chosen and not nameable (${list.length} listed): the person picks` }), { choose: true });
    }
    // THE FIND WALK — only for an account NO build lists: "another account", one named that none lists (a chosen one
    // that is listed went to its build above), or none listed at all (B1, B6).
    await readAll("an account no build was named for (the find walk): every build");
    // Newest first, each once; the SILENT ones asked again, 10 s apart, for a minute — a slow node compiles a build in
    // about that (10-12: every earlier build of the owner's node was passed over at once, and the login went to the
    // recovery words — a new member without the account's keys).
    let silent = [];
    // THE BUILDS ON THIS NODE FIRST, then those registered again (FOUNDATION B1 note): the build an account last used is
    // still here (10-31, gate93-2: A's own build answered late, and the walk registered 35 others again — each asked the
    // PIN — before reaching it).
    const here = p => !["UNREGISTERED", "ABSENT"].includes(at(p).s);
    for (const [i, prior] of [...ctx.identityPrior.filter(here), ...ctx.identityPrior.filter(p => !here(p))].entries()) {
      tell(`Looking for this account in the earlier versions on your node: ${i + 1} of ${ctx.identityPrior.length}`);
      const h = await askOnce(prior);
      const r = h?.handed ? await take(prior, h) : null;
      if (r && !r.missing) return r;
      if (h?.silent) silent.push(prior);
    }
    // The silent ones asked again by the fault POLICY (one retry mechanism: `attempt`) — `not-yet`, 10 s apart, a minute.
    if (silent.length) {
      tell(`Asking again the ${silent.length} earlier version${silent.length === 1 ? "" : "s"} that did not answer`);
      const got = await fault
        .attempt("earlier build", "asking the earlier builds not answering yet", async () => {
          const still = [];
          for (const prior of silent) {
            const h = await askOnce(prior);
            const r = h?.handed ? await take(prior, h) : null;
            if (r && !r.missing) return r;
            if (h?.silent) still.push(prior);
          }
          silent = still;
          if (silent.length) throw new fault.Fault("not-yet", `${silent.length} earlier build(s) not answering yet`, { d: { silent: silent.length } });
          return null;
        }, { policy: { "not-yet": { tries: 7, wait: () => 10000, report: "never" } } })
        .catch(fault.absentOnly);
      if (got) return got;
    }
    // Not "wrong": an earlier build never answered — the PIN may well be right.
    if (silent.length) return { slow: true };
    // (Asked nowhere: the chosen account is on no build this one knows — not a wrong PIN.)
    return { missing: true };
  }

  // This node as a member of the account the words hold. Kept across a retry with another PIN, so one attempt
  // mints one member key.
  //
  // WHICH account: new words (`fresh`, just made) hold their own inception's. Typed words hold either their own
  // inception's (an account's original words) or the one their whoami names (words rotated in): both are asked AT
  // ONCE and the first that answers wins, so the one that does not exist never holds the login up. Neither: refused
  // (no account has them — a typo never makes an empty account).
  // A PIN SET ANEW (a words login of an account saved on this node) CANCELS THE ONE BEFORE (12-24: it is set anew because
  // someone may know the old one). In this build the identity does it: an account has one PIN. In an EARLIER one the
  // account's member there is given the new PIN — by its key, which this build hands on the account's words, or the newest
  // earlier build naming the account does. A build from before that question (v467) hands a member on its PIN alone: one
  // still only there keeps its old PIN THERE — never asked again by this page, which finds the account in this build.
  async function memberBefore(did, data) {
    const from = async prior => (await ctx.optional("auth: the member before", id.memberByWords(did, data, prior), () => null))?.handed ?? null;
    // (This build's own list not answered: it may hold it, and is asked — taken for "not here", the old PIN stayed there.)
    const own = await ownRead();
    const here = !own || own.includes(did) ? await from(null) : null;
    if (here || own?.includes(did)) return here && { ...here, prior: null };
    // (ONCE: a build silent now keeps its old PIN there, as v467 does; this build has the account from here on, and is
    // the one asked.)
    const prior = (await accounts(null, did, { once: true })).find(a => a.did === did)?.prior;
    const there = prior && (await reach(prior, did)) ? await from(prior) : null;
    return there && { ...there, prior };
  }
  // THE KEYS THE MEMBER BEFORE HOLDS, for the one the words make: read BEFORE it is made (12-30, live: a restore on the
  // same node left them with the entry before it, where no page can ask for them again; the new one waited for others to
  // hand them, and one that nobody else had did not come). By its key, given the PIN the person just chose; in an
  // earlier build, the PIN set there (`cancelOldPins`). Nothing where it is the one made already (a try again).
  async function keysBefore(before, did, pin, replaced) {
    if (before.seed === hex(joining.member)) return;
    const set = before.prior ? replaced.find(r => r.prior === before.prior)?.pin : pin;
    const got = set ? await ctx.optional("auth: the keys of the member before", id.keysOfMember(hexBytes(before.seed), did, set, joining.data, before.prior), () => []) : [];
    joining.keys.push(...got.filter(([, epochs]) => epochs.length));
  }
  // …kept by it, for reading: each group's newest first, then from the oldest (the ones others are least likely to have).
  // (Bounded: the login loads the page again after it; the rest comes as others' answers do.)
  async function handOver({ keys }) {
    const t = performance.now();
    const inOrder = epochs => [...epochs].sort((a, b) => a[0] - b[0]).map((_, i, all) => all.at(i - 1));
    let n = 0;
    await bounded(Promise.all(keys.map(([space, epochs]) => id.keepLacking(inOrder(epochs), space).then(k => (n += k)))), 30_000, "the keys of the member before");
    ctx.log("after login", { what: `${n} key(s) of ${keys.length} group(s) taken over from the member before in ${((performance.now() - t) / 1000).toFixed(1)} s` });
  }
  // Where: every earlier build naming the account, one unregistered registered again for it (v467 under a newer build that
  // names the account too: its data still opens on the old PIN). The member retired there as after a PIN login: its upkeep is this build's.
  // BEFORE this build is given the new PIN: a page closed half-way leaves the old one opening the account here only, and
  // the words set it again — after it, this build has a new member, and the key of the one the old PIN opens THERE is gone.
  async function cancelOldPins(before, did, pin, data, done) {
    await readAll("a PIN set anew: every build");
    for (const prior of ctx.identityPrior.filter(p => life.names(at(p), did))) {
      if (at(prior).s !== "RETIRED" && !(await reach(prior, did))) continue;
      const set = await ctx.optional("auth: the old PIN there", id.replacePinFrom(prior, hexBytes(before.seed), did, pin, data), () => null);
      // (Said of THAT member: one the account had there before its words made another here keeps its own PIN.)
      ctx.log("earlier build", { what: `${keyOf(prior).slice(0, 12)}…: the PIN there of the account's member held here ${!set ? "NOT replaced" : set.pin === pin ? "is the new one" : "replaced by one nobody knows"}` });
      if (!set) continue;
      await ctx.optional("auth: its session closed", id.lockFrom(prior), () => null);
      done.push({ prior, ...set });
    }
  }
  // …and once this build has the member: retired there, and what a build that keeps no PIN of it still held is read —
  // the last time it can be; then the account has left it (B10, B11).
  async function retireReplaced(done, did) {
    for (const { prior, pin, alone } of done) {
      const accounts = accountsAt(prior);
      const gone = await ctx.optional("auth: retired there", id.retireFrom(prior, pin, did), () => null);
      if (gone?.retired && at(prior).s !== "RETIRED") move(prior, "retired", { accounts });
      if (gone?.retired && alone && (await gather(prior, pin, did, null))) await leave(prior, did);
      await ctx.optional("auth: its session closed", id.lockFrom(prior), () => null);
    }
  }
  let joining = null;
  const joined = [], withLogin = [];
  // (`did`: the account the person said is theirs — words that open another are refused before anything is made.)
  async function join(entropy, pin, how = {}) {
    joins += 1;
    try {
      return await join_(entropy, pin, how);
    } finally {
      joins -= 1;
    }
  }
  // (`tell`: each step as it begins, in a person's words.)
  async function join_(entropy, pin, { fresh = false, own = false, did = null, tell = () => {} }) {
    if (!joining || joining.entropyHex !== hex(entropy) || joining.wanted !== did) {
      const member = crypto.getRandomValues(new Uint8Array(32));
      tell(fresh ? "Making your account" : "Finding your account on the network from your words");
      const a = await id.accountOf(entropy, { fresh, own, did });
      joining = { entropyHex: hex(entropy), wanted: did, entropy, did: a.didBytes, data: a.data, member, keys: [] };
    }
    const who = glue.did_of(joining.did);
    if (!fresh) tell("Looking whether this account is already saved on your node");
    const before = fresh ? null : await memberBefore(who, joining.data);
    const replaced = [];
    if (before) tell("Replacing the PIN this account had here, and reading the keys it had");
    if (before) await bounded(cancelOldPins(before, who, pin, joining.data, replaced), 60_000, "the old PIN in the earlier builds");
    if (before) await keysBefore(before, who, pin, replaced);
    // (What goes with the login: made while the words are here; not made — said, and the login goes on.)
    const node = id.publicOf(joining.member);
    tell("Making this device's own key");
    const also = await Promise.all(withLogin.map(f => ctx.optional("auth: what goes with the login", f({ entropy: joining.entropy, did: joining.did, node, fresh }), () => () => {})));
    tell("Saving your account and its PIN on your node");
    const r = await id.provision(joining.member, joining.did, pin, joining.data, () => also.forEach(f => f()));
    if (r.unlocked) {
      nobody = false; // (a login made here: who is logged in is asked again)
      // Only a REGISTRATION makes an account that has nothing on the network yet; a words login opens one that does.
      if (fresh) made = r.unlocked.did;
      if (joining.keys.length) tell("Putting back the keys this account had here");
      if (joining.keys.length) await handOver(joining);
      // While the words are still here: whoever needs them to act for the account (the `keys` capability: this node
      // joins the account's MLS group). A failure there is reported, never a failed login.
      // …and to the health bag (`account-recovery`): a recovery that failed is a report, never only a trace line.
      tell(fresh ? "Making your account's keys and saving them on the network" : "Getting your account's keys from the network");
      for (const f of joined) {
        const got = await f({ entropy: joining.entropy, did: joining.did, node, fresh }).catch(e => {
          const why = e?.message ?? String(e);
          ctx.log("after login", { what: why });
          ctx.background("auth: health", ctx.require("health").then(h => h.report({ k: "account-recovery", s: "", why: `failed: ${why}`.slice(0, 160), d: { fresh: !!fresh } })));
          return { keysLost: why };
        });
        // (Said to the person before the page loads again: `login`.)
        if (got?.keysLost) r.keysLost = got.keysLost;
      }
      // (Bounded, and waited for: the login loads the page again at once.)
      if (replaced.length) tell("Logging this account out of the earlier versions on your node");
      if (replaced.length) await bounded(retireReplaced(replaced, who), 60_000, "the earlier builds whose PIN was replaced");
      joining.member.fill(0);
      joining.entropy.fill(0);
      joining.data.fill(0);
      joining = null;
      // (A WORDS LOGIN or a REGISTRATION sweeps too — in the background: it has no retirement walk to finish before the
      // page loads again, and nobody waits on it (10-31, remove-control-bk: a registration held 20 s by its sweep, the
      // page reloaded under the next step). Cut short by the reload, the next login sweeps.)
      ctx.background("auth: sweep", sweep());
    }
    return r;
  }

  return {
    loggedInHere: () => !!current && startedOut === true,
    check: ctx.total("auth.check", () => null, check), accept: opened, unlock, accounts, unnamed, unread, namedOf, join, logout, restart, houseKeep, current: () => current, identity: id,
    // `fn({ entropy, did, node, fresh })`, called after a words login or a registration, before the words are wiped.
    onJoined: f => joined.push(f),
    // `fn({ entropy, did, node, fresh })` → `() => {…}`: what it asks of the identity right behind the login (`provision`'s `also`).
    onJoining: f => withLogin.push(f),
  };
}

