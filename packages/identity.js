// IDENTITY, a capability: who an account IS, and this node's part in it.
// - The ACCOUNT: its DID names its KEY LOG (the id of its first event); the log's keys rotate under it, the recovery
//   words hold its current key. `accountOf(words)` says which account words hold (their own inception's, or the one
//   their whoami names) and puts its log; `readKeyLog(did)`; `changeWords(did, old, new)`.
// - The IDENTITY DELEGATE on this node: it holds the members (node keys) and signs for them, keeps each app's
//   SESSION until it logs out, and keeps the account's keys (MLS state, epoch secrets). The node tells it which app
//   asks, so no token lives in the page. Every call answers with the delegate's own answer (`{ unlocked }`, …).
export async function start(ctx) {
  // No space named: the account's own group.
  const NONE = new Uint8Array(0);
  // AT MOST 4 ASKS IN FLIGHT PER DELEGATE BUILD, the rest waiting here in order: freenet holds 8 pending requests for a
  // delegate busy with network work and REFUSES the rest ("pending queue full while parked") — 11-03, the owner's first
  // v455 login (a new identity build: the handover, the sweep, every space's keys held again) sent hundreds at once,
  // 72 were refused, the page did not load. Waiting here, nothing is refused.
  const LANE_LIMIT = 4;
  // WHAT A PAGE WAITS FOR GOES FIRST (12-30, live v522: Chat 19 s, Drive 11). A build answers ONE question at a time, 0.3 s
  // each on a busy node, and a page's keys come one table after another: with upkeep's own questions (each space's round, the
  // node's writes) in every other place, each key waited out four of them. So those are asked one at a time, and only
  // while nothing else is asked or waits; after LATER_MOST all the same.
  const LATER_MOST = 3000;
  const lanes = new Map(); // delegate key → { n, q, later: [], one }
  // (What this build tells unasked — the reads it waits on, `FIRST_ID` — may come in the message of an answer, and a
  // message a question took reaches no listener: heard here, `toldFirst`.)
  let toldFirst = () => {};
  const inLane = (key, f, later = false) => {
    const l = lanes.get(key) ?? (lanes.set(key, { n: 0, q: [], later: [], one: false }), lanes.get(key));
    const next = () => {
      while (l.n < LANE_LIMIT && l.q.length) l.q.shift()();
      const due = l.later[0];
      if (!due || l.one || l.n >= LANE_LIMIT || (l.n && performance.now() < due.by)) return;
      l.later.shift();
      l.one = true;
      due.run();
    };
    const most = later === true ? LATER_MOST : later;
    return new Promise((res, rej) => {
      const run = () => {
        l.n += 1;
        Promise.resolve()
          .then(f)
          .then(res, rej)
          .finally(() => {
            l.n -= 1;
            if (later) l.one = false;
            next();
          });
      };
      if (later) l.later.push({ run, by: performance.now() + most }), l.later.sort((a, b) => a.by - b.by), setTimeout(next, most + 10);
      else l.q.push(run);
      next();
    });
  };
  const laneAsk = (key, ...args) => laneAsks(key, false, args);
  const laneAsks = (key, later, args) => inLane(key, () => ask(...args).then(said => (key === "this" && toldFirst(said), said)), later);
  // THE KEYS OF TABLES, ASKED FOR TOGETHER: what waits for a place goes in the next message, up to `MOST_KEYS` of them.
  // (12-30, 20 spaces and 238 ms an answer: 80 keys, one a message and four messages at a time, held each page's
  // opening up for 5 s. The node keeps few messages for a busy build, and does not mind how much one asks.)
  const MOST_KEYS = 16;
  // (ANOTHER SPACE's tables, while the page open is one space's: they go along with what the open page asks, and by
  // themselves only when nothing else is asked. 12-30: Chat asked for its messages' key behind four other spaces'.)
  const keyAsks = []; // { id, frames, what, res, rej }
  const keysLater = [];
  // (…and the page's own journal's, `moves-<day>`: nobody waits for it.)
  const journal = table => /^moves-\d/.test(table);
  const elsewhere = table => journal(table ?? "") || /^[0-9a-f]{64}$/.test(ctx.space ?? "") && /^x[0-9a-f]{12}-/.test(table ?? "") && !table.startsWith(`x${ctx.space.slice(0, 12)}-`);
  const isAnswered = id => s => s.kind === "identity" && s.answers.some(a => a.id === id);
  const askKeys = async (later = false) => {
    if (!later && !keyAsks.length) return;
    const some = keyAsks.splice(0, MOST_KEYS);
    some.push(...keysLater.splice(0, MOST_KEYS - some.length));
    if (!some.length) return; // (gone with those before)
    try {
      const one = some.length === 1;
      const said = await ask(one ? some[0].frames : core.frames_together(some.flatMap(x => [...x.frames])), isAnswered(some[0].id), one ? some[0].what : `the keys of ${some.length} tables`);
      toldFirst(said);
      // (Each its own answer; one without is asked again by itself: `call`'s policy.)
      for (const x of some) {
        const a = said.answers.find(a => a.id === x.id);
        if (a) x.res(a.answer);
        else x.rej(new fault.Fault("transient", x.what, { message: `${x.what}: not answered with the others` }));
      }
    } catch (e) {
      some.forEach(x => x.rej(e));
    }
  };
  const askKey = ([id, frames], what, table) =>
    new Promise((res, rej) => {
      const later = elsewhere(table);
      (later ? keysLater : keyAsks).push({ id, frames, what, res, rej });
      inLane("this", () => askKeys(later), later);
    });
  // Ask an EARLIER build (`<key>:<code hash>`) one of the handover questions: its answer, or null (a build from before
  // the question answers nothing readable; a node that never ran it answers nothing at all).
  async function askPrior(prior, [id, frames], what, as = x => x) {
    const key = prior.split(":")[0];
    const said = await ctx.optional("identity: ask", laneAsk(key,
      frames,
      // (Id 0: a build that cannot read the question. IT said so, or it is another's answer — 12-24, k93: two builds asked
      // at once, the older's "0" was taken for the newer's, and the login form listed no account.)
      s => (s.kind === "identity" && s.answers.some(a => a.id === id || (a.id === 0 && s.delegate === key))) || (s.kind === "delegate-missing" && String(s.delegate).includes(key)),
      `asking an earlier identity build for ${what}`,
      30000,
    ), () => ({ kind: "silent" }));
    // No answer in time (the node still loading that build — a compile can take a minute): said so, never taken for
    // "it does not know this PIN".
    // (EVERY ASK and its answer, in the trace — 10-30: an earlier build locked by wrong PINs, and nothing said which
    // ask had cost it a try.)
    const told = r => (ctx.log("identity: earlier build", { what: `${key.slice(0, 12)}… asked for ${what}: ${r && typeof r === "object" ? Object.keys(r)[0] + (r.wrongPin ? ` (${JSON.stringify(r.wrongPin)})` : "") : String(r)}` }), r);
    if (said.kind === "silent") return told({ silent: true });
    // NOT ON THIS NODE (it never ran that build): said at once, and nothing to ask again.
    if (said.kind === "delegate-missing") return told({ missing: true });
    return told(as(said.kind === "identity" ? said.answers.find(a => a.id === id)?.answer ?? null : null));
  }
  // A PIN ASK OF AN EARLIER BUILD, FOR THE ACCOUNT PICKED (`did`): `ask` — `unlock`, `handover`, `keys`, `spaces`,
  // `names`. ONE PIN IS ONE ACCOUNT's (owner 12-24): asked by account where the build reads that
  // (`ForAccount`). A build from before (v467 and older: null, unreadable, no try counted) finds a member by its PIN
  // alone: asked so, and what it says of ANOTHER account is a wrong PIN here — the same answer as one nobody has, with no
  // count (it counts one and not the other), in the trace too. `did` null: an account the login cannot name.
  const byPinAlone = new Set(); // the builds that read no account in a PIN ask
  async function askPin(prior, ask, pin, did, what) {
    if (did && !byPinAlone.has(prior)) {
      const a = await askPrior(prior, core.frames_pin_from(prior, ask, pin, node.didBytes(did)), what);
      if (a !== null) return a;
      byPinAlone.add(prior);
    }
    return askPrior(prior, core.frames_pin_from(prior, ask, pin, undefined), what, a => {
      const whose = a?.handed?.did ?? a?.unlocked?.did;
      return a?.wrongPin || (did && whose && glue.did_of(node.bytes(whose)) !== did) ? { wrongPin: {} } : a;
    });
  }
  // A member's PIN IN AN EARLIER BUILD set, on its key: whether it was. (One another account has there is told as asked.)
  async function setPinFrom(prior, seed, did, pin, data) {
    let ok = false;
    await askPrior(prior, core.frames_provision_from(prior, seed, node.didBytes(did), pin, data), "a new PIN there", a => ((ok = !!a?.unlocked), a?.unlocked || a?.refused === "PinTaken" ? { asked: true } : a));
    return ok;
  }
  // …to one nobody knows: it, or null.
  async function pinUnknownFrom(prior, seed, did, data) {
    const unknown = node.hex(crypto.getRandomValues(new Uint8Array(32)));
    return (await setPinFrom(prior, seed, did, unknown, data)) ? unknown : null;
  }
  const node = await ctx.require("node");
  const { core, glue, ask } = node;
  // THE ARCHIVED BUILDS (`identity-archive`, published with each release): the earlier builds whose code this release
  // carries — the ones a page may unregister from its node and register again when an account they hold logs in.
  // None from a release without it.
  let archive = null;
  const archived = () =>
    (archive ??= ctx
      .optional("identity: the archive", ctx.require("identity-archive").then(b => new Set(JSON.parse(new TextDecoder().decode(b)))), () => new Set())
      .then(s => (s.size || (archive = null), s)));
  // AN EARLIER BUILD REGISTERED AGAIN from its archived code (its secrets were kept on the node's disk). `{ registered }`
  // or what the node said.
  async function registerPrior(prior) {
    const t = performance.now();
    const code = await ctx.optional("identity: archived build", ctx.require(`identity-wasm@${prior.split(":")[1]}`), () => null);
    if (!code) return { said: "its code is not in this release" };
    // (Matched by ITS key: every frame from the node meets every waiter, and an unregister is answered the same way.)
    const key = prior.split(":")[0];
    const reg = await ctx.optional("identity: register an earlier build", laneAsk(key, core.frames_register_prior(prior, code), s => s.kind === "registered" && s.delegate === key, "registering an earlier identity build", 180000), () => ({ kind: "silent" }));
    ctx.log("identity: earlier build", { what: `${prior.slice(0, 12)}… registered again: ${reg.kind} after ${((performance.now() - t) / 1000).toFixed(1)} s` });
    return reg.kind === "registered" ? { registered: true } : { said: reg.said ?? reg.kind };
  }
  // Registering compiles the delegate on the node (2.9 MB): a slow node takes a minute — the owner's answered at 64 s
  // (10-13) while the page had given up at 30 s and failed. Waited for as long as it takes, up to 3 minutes.
  // REGISTERED ONLY WHEN THE NODE LACKS THIS BUILD (owner 10-25: a page waited 22 s on every load while the node
  // compiled a delegate it already held): asked first; a node that answers it holds it, and nothing is sent.
  // EACH STEP SAID, with its time (owner 10-25: identity took 110 s and nothing said where): the question, its answer
  // (or none), the registration and how long the node took to answer it.
  // SILENCE AND A REFUSAL ARE A BUSY BUILD, never a missing one (12-24, v468, the owner's reload after a login: "Could
  // not load"). A build waiting on the network runs nothing for up to 75 s, wait after wait (four took over 6 minutes);
  // the node keeps 8 requests for it and refuses the rest, naming nobody. A build it lacks, it says so at once. So the
  // question WAITS longer than one such wait — asked again sooner it takes a second of the 8 places — a refusal is asked
  // again on a pause, for as long as it takes, and the page says so (`busy`) and opens by itself.
  const fault = await ctx.require("fault");
  const thisKey = core.identity_key();
  const BUSY = { wait: 80000, said: 8000, again: n => Math.min(2000 * 2 ** n, 10000) };
  let waiting = 0;
  // (Said by `lifecycle`, the one way a running process shows — before the first page by its loading screen; never waited for.)
  const busy = on => ctx.background("identity: said busy", ctx.require("lifecycle").then(l => (on ? waiting > 0 : waiting === 0) && l.state("login-build", "this").s !== (on ? "BUSY" : "READY") && l.transition("login-build", "this", on ? "busy" : "ready", {})));
  // One question, `ask1` tried until it answers; `busy` once it has lasted `BUSY.said`.
  // (`quiet`: nobody is kept from their page by it.)
  async function patiently(what, ask1, { quiet = false } = {}) {
    if (!quiet) waiting += 1;
    let told = false;
    const t = quiet ? 0 : setTimeout(() => ((told = true), busy(true)), BUSY.said);
    const again = { tries: Infinity, wait: BUSY.again };
    try {
      return await fault.attempt("identity", what, ask1, { policy: { transient: again, "not-yet": again } });
    } finally {
      clearTimeout(t);
      if (!quiet) waiting -= 1;
      if (told && !waiting) busy(false);
    }
  }
  // WHO IS LOGGED IN, asked of this build: `{ answer }`, or `{ missing: true }` where the node lacks it.
  // THE QUESTION AS FRAMES (`frames_who` is `[id, frames]`, as every identity ask): sent whole it was an id and an array
  // — nothing the node reads — and every load waited its 10 s, then registered (12-18/12-19, v466: "asking whether the
  // node holds this identity build" never answered 7 of 7; the owner's node logged only the Register after it). Its
  // answer is THIS ask's (any answer of this build — a session or "none" — says the node holds it), or the node's
  // "no such delegate" naming this build. (A refusal names nobody: another ask's costs this one a pause.)
  async function askWho(what) {
    const [id, frames] = core.frames_who();
    const said = await laneAsk("this", frames, s => (s.kind === "identity" && s.answers.some(a => a.id === id)) || (s.kind === "delegate-missing" && String(s.delegate) === thisKey) || s.kind === "refused", what, BUSY.wait);
    if (said.kind === "refused") throw new fault.Fault("not-yet", what, { message: `${what}: the node is too busy to take it (${said.said})` });
    return said.kind === "identity" ? { answer: said.answers.find(a => a.id === id).answer } : { missing: true };
  }
  const t0 = performance.now();
  const secs = () => `${((performance.now() - t0) / 1000).toFixed(1)} s`;
  ctx.log("identity", { what: `asking the node whether it holds this build (${thisKey.slice(0, 16)}…)` });
  let silent = 0;
  let refused = 0;
  // THE FIRST ANSWER SERVES THE FIRST "WHO IS LOGGED IN" (12-30): it is the same question, and every page asked it twice, one
  // after the other. Once only, and never where the session may have moved since: another ask of the build, or the page
  // shown again (a login made in another tab: `auth`'s own rule).
  let first = null;
  for (const e of ["focus", "visibilitychange"]) addEventListener(e, () => (first = null));
  const takeFirst = () => {
    const a = first;
    first = null;
    return a;
  };
  // Whether the node LACKS it, asked: `false`, `"said"` by the node, or `"silent"`.
  async function lacks() {
    // (Silent through two whole waits: registered all the same — a node that answers nothing to a build it lacks.)
    const held = await askWho("asking whether the node holds this identity build").catch(e => {
      if (fault.classify(e).kind !== "transient" || (silent += 1) < 2) throw e;
      return null;
    });
    ctx.log("identity", { what: held?.answer ? `the node answered "identity" after ${secs()}` : held ? `the node answered "delegate-missing" after ${secs()}` : `no answer (${secs()}): registering` });
    silent = 0;
    first = held?.answer ?? null;
    return held?.answer ? false : held ? "said" : "silent";
  }
  // (`sure`: the node said it lacks it.)
  async function register(sure) {
    // (The build's code, 3.2 MB, fetched only here: a node that holds the build is never sent it, so no page brings it.)
    const code = await ctx.require("identity-wasm");
    const r0 = performance.now();
    const reg = await laneAsk("this", core.frames_register_identity(code), s => s.kind === "registered" || s.kind === "refused", "registering the identity delegate", 180000);
    ctx.log("identity", { what: `registering answered "${reg.kind}" after ${((performance.now() - r0) / 1000).toFixed(1)} s` });
    // (Refused again and again by a node that says it lacks the build: not busy, and said as it is.)
    if (reg.kind !== "registered") throw new fault.Fault(sure && (refused += 1) >= 8 ? "refused" : "not-yet", "registering the identity delegate", { message: `the node refused the identity delegate: ${reg.said}` });
  }
  // A NODE THAT LACKS THE BUILD HAS NOBODY LOGGED IN, AND NO PAGE WAITS FOR ITS CODE (12-29, a newcomer's first visit on a
  // slow network: 4 to 15 s of an empty screen for 3.2 MB only a login uses). `who` says so at once, the page opens for a
  // visitor, and the code is fetched behind it (`BEHIND`) — or by the first ask that needs the build: every one waits
  // for it (`call`). A node that says nothing at all may hold a session: its page waits, as before.
  const NOBODY = { refused: "NoSession" };
  // After the page is drawn: what it shows comes first. (At 4 s it took the pictures' place on a slow connection: they
  // came 2 to 8 s later.)
  const BEHIND = 15000;
  let here = !(await patiently("opening the login build", async () => {
    const l = await lacks();
    if (l === "silent") await register(false);
    return l === "said";
  }));
  let opening = null;
  const whenHere = []; // told who is logged in, once the build is here: a build dropped by its node keeps its sessions
  const opened = () =>
    here ||
    (opening ??= (async () => {
      let asked = true;
      await patiently("fetching the login build", async () => {
        if (!asked && !(await lacks())) return;
        asked = false;
        await register(true);
      }, { quiet: true });
      const w = await patiently("asking who is logged in", async () => {
        const said = await askWho("asking who is logged in");
        if (said.missing) throw new fault.Fault("not-yet", "the login build", { message: "the node does not have the login build yet" });
        return said.answer;
      }, { quiet: true });
      here = true;
      ctx.log("identity", { what: `the login build is here after ${secs()}` });
      for (const f of whenHere) f(w);
    })().catch(e => ((opening = null), Promise.reject(e))));
  ctx.log("identity ready", { what: `${thisKey.slice(0, 16)}…${here ? "" : ": not on this node yet, fetched behind the page"}` });
  if (!here) {
    let drawn = false;
    ctx.on?.(e => {
      if (e.step !== "page ready" || drawn) return;
      drawn = true;
      setTimeout(() => ctx.background("identity: the login build fetched", opened()), BEHIND);
    });
  }

  // Put one of the account's contracts (its key log, a whoami); read one by its 32-byte id (true: the core holds it).
  async function put(p, what) {
    // SENT AGAIN, the same state, when the node says no more than "operation_error" (12-28, 1.0.0: a registration ended on
    // one, 5 s after it was pressed, beside a delegate the node was cutting off — the refusal names nobody, and may be
    // another request's). Twice, a pause between: one that landed after all is answered as put.
    const once = async () => {
      const said = await ask(p.frames, s => (s.kind === "put" && s.key === p.id) || s.kind === "refused", what, node.WAIT.save);
      if (said.kind === "refused" && /operation_error/.test(said.said)) throw new fault.Fault("not-yet", what, { message: `the node refused ${what} (${said.said})` });
      return said;
    };
    const said = await fault.attempt("identity", what, once, { policy: { transient: { tries: 1 }, "not-yet": { tries: 3, wait: n => BUSY.again(n + 1) } } });
    if (said.kind !== "put") throw new Error(`the node refused ${what} (${said.said})`);
    // Written here: the door's copy is the old one — read again on the next ask.
    if (p.idBytes) {
      wrote.add(node.hex(p.idBytes));
      node.changed(node.hex(p.idBytes));
    }
  }
  // What this page put of an account's contracts, and what it found (`keep`: each is one contract, handed to the node).
  const wrote = new Set();
  const there = new Set();
  const get = async (id, what, ms, made = false) => {
    const got = await node.read(id, what, { ms, made });
    if (got) there.add(node.hex(id));
    return got;
  };
  const codes = () => Promise.all(["idlog-wasm", "register-wasm", "devices-wasm"].map(n => ctx.require(n)));
  const logOf = async did => glue.CraftworksCore.idlog_id((await codes())[0], did);

  // The account's key log, read so the core holds it: true if the network has it.
  // (`ms`: how long its answer is waited for — `node.WAIT.answer` where "not there" is what a person is told.)
  const readKeyLog = async (did, { ms } = {}) => get(await logOf(did), "reading the account's key log", ms, true);

  // `{ events, changes }` of the account's key log (read now).
  async function keyLogInfo(did) {
    if (!(await readKeyLog(did))) return null;
    return core.idlog_info((await codes())[0], did);
  }

  // THE FIRST EVENT of an account's key log: what proves to the login build that the seeds given with it are the
  // account's (`provision`). From the log just made or opened here (`accountOf`), else read, a few seconds at most.
  // (By its BYTES: read by its text it failed each time, "expected 32 bytes", v500 — a move by PIN had no proof.)
  const firstEvents = new Map(); // did → bytes
  async function firstEvent(didBytes) {
    const did = glue.did_of(didBytes);
    if (firstEvents.has(did)) return firstEvents.get(did);
    const got = await ctx.optional("identity: the key log's first event", (async () => (await readKeyLog(didBytes, { ms: 5000 }), core.first_event((await codes())[0], didBytes)))(), () => null);
    if (got?.length) firstEvents.set(did, got);
    return got ?? new Uint8Array(0);
  }

  // WHICH ACCOUNT words hold: either their own inception's (an account's original words) or the one their whoami names
  // (words rotated in) — both asked AT ONCE, the first that answers wins, so the one that does not exist never holds
  // the way in up. `null`: no account has these words.
  async function heldBy(entropy) {
    const [, registerCode] = await codes();
    const plan = core.words_plan(registerCode, entropy);
    const own = readKeyLog(plan.inceptionDid).then(ok => (ok ? plan.inceptionDid : Promise.reject()));
    const named = get(plan.whoamiId, "asking which account these words hold").then(async ok => {
      const d = ok && core.whoami_did(registerCode, entropy);
      if (!d || !(await readKeyLog(d))) throw new Error("none");
      return d;
    });
    return ctx.optional("identity: Promise.any", Promise.any([own, named]), () => null);
  }
  // The ACCOUNT words open: new words (`fresh`: a registration) their own inception's, made now — words the person
  // BROUGHT (`own`) refused if some account has them already (words drawn here are 128 random bits: never asked);
  // typed words the account that holds them — refused if none does (a typo never makes an empty account). The log is put (again: re-publishing a signed log keeps it on the network). `{ did, didBytes,
  // data }` — data: the data key's seed.
  // (`did`: the account they must be the words of — another's are refused here, nothing put.)
  async function accountOf(entropy, { fresh = false, own = false, did: wanted = null } = {}) {
    const [idlogCode, registerCode] = await codes();
    const plan = core.words_plan(registerCode, entropy);
    const held = fresh && !own ? null : await heldBy(entropy);
    if (fresh && held) throw new Error("these words already open an account: log in with them instead");
    if (!fresh && !held) throw new Error("no account has these recovery words: check them, or register to make a new account with them");
    const did = fresh ? plan.inceptionDid : held;
    if (wanted && glue.did_of(did) !== wanted) throw new Error("those are the recovery words of a different account");
    const a = core.join_account(idlogCode, entropy, did);
    firstEvents.set(a.did, a.first);
    await put(a.log, "the account's key log");
    ctx.log("account", { what: a.did });
    return { did: a.did, didBytes: a.didBytes, data: a.data };
  }

  // CHANGE THE RECOVERY WORDS: `old` (the current words, typed again) hands the account to `fresh` (new words, shown
  // once). The log gets its two rotations, the new words their whoami. Whoever holds something sealed for the old words
  // seals it again for the new ones first (`onWordsChanged`: the `keys` capability's escrows). Afterwards the old words
  // open nothing; the account's nodes stay its members.
  // The account's DEVICES (`creds`: the credentials of the devices it has now) are credentialed again under the new
  // words, into its devices contract: on the new key they alone count (owner 10-09).
  const wordsChanged = [];
  // (`devices`: THE ONE DOOR that writes the account's devices contract and its card's mark — `directory.devicesPut`,
  // given by the caller: identity is below the directory; 11-06, written here directly it left the card unmarked.)
  async function changeWords(did, old, fresh, creds, devices) {
    if (typeof devices !== "function") throw new Error("changing the words: no door for the account's devices (directory.devicesPut)");
    const [idlogCode, registerCode, devicesCode] = await codes();
    if (!(await readKeyLog(did))) throw new Error("this account has no key log yet: log in once with its recovery words first");
    const c = core.change_words(idlogCode, registerCode, devicesCode, did, old, fresh, creds);
    for (const f of wordsChanged) await f({ old, fresh });
    // The LOG first: the re-issued credentials are signed by its new key, which the devices contract checks them
    // against (put before it, they would not validate). Then the devices: from then on only they count.
    await put(c.log, "the account's key log");
    await devices(c.devices);
    await put(c.whoami, "the new words' account");
    ctx.log("recovery words changed", {});
  }

  // DEVICES (`craftworks-devices`: one contract per DID, a grow-only set of its device credentials — a removed or
  // stolen device cannot delete one, nor credential itself again without the words).
  // READ ONLY WHERE LISTED (FOUNDATION §2 "NO READ IN CASE"): its card's `devices` mark lists it, or THIS PAGE put it
  // (`devicesMade`: made, so never asked "in case" — what the account knows of itself before its card says so) —
  // through `directory.devicesRead`, the one reader.
  const devicesOf = async did => core.devices_put((await codes())[2], (await codes())[0], did, []).idBytes;
  const readDevices = async did => get(await devicesOf(did), "reading the account's devices");
  const made = new Map(); // DID hex → how many times this page put its devices contract
  async function putDevices(did, p) {
    await put(p, "the account's devices");
    made.set(node.hex(did), (made.get(node.hex(did)) ?? 0) + 1);
    // VERSIONED COPIES of the devices set (FOUNDATION §2, G2c 3c/3d.7 — `node.setCopies`): each credential put also as
    // `V(devices, device ‖ its signing key)`, its one-credential state — a reader whose copy lacks a device a record names
    // (its own tree placing it) reads it from there, never waits on freenet's heal.
    core.set_sealed_code(await ctx.require("sealed-wasm"));
    node.setCopies(node.hex(p.idBytes), "devices", p.params, p.state, "the account's devices");
  }
  const devicesMade = did => made.get(node.hex(did)) ?? 0;
  // Each device adds the account's credentials it holds (the node keeps the union).
  async function addDevices(did, creds) {
    const [idlogCode, , devicesCode] = await codes();
    await putDevices(did, core.devices_put(devicesCode, idlogCode, did, creds));
  }
  // REMOVE A DEVICE with the WORDS (owner 10-09): the key rotates and the devices that stay (`keep`: their
  // credentials) are credentialed again — the removed one stops counting everywhere.
  async function removeDevice(did, words, keep, newData, devices) {
    if (typeof devices !== "function") throw new Error("removing a device: no door for the account's devices (directory.devicesPut)");
    const [idlogCode, , devicesCode] = await codes();
    if (!(await readKeyLog(did))) throw new Error("the account's key log is not on the network");
    const c = core.remove_device(idlogCode, devicesCode, did, words, keep, newData);
    // THE ROTATION BEGUN (K8.7), kept BEFORE the key log is put: a page stopped midway finishes it on its next load.
    const pend = await call(() => core.frames_data_pending(newData, c.seq), "keeping the rotation begun");
    if (!pend?.dataPending) throw new Error(`the identity would not keep the rotation: ${pend?.refused ?? JSON.stringify(pend)}`);
    // The LOG first (the re-issued credentials are signed by its new key), then the devices.
    await put(c.log, "the account's key log");
    await devices(c.devices);
    ctx.log("device removed", { what: "the account's key and data key rotated; the devices that stay credentialed again" });
    return { seq: c.seq };
  }

  // An epoch's key kept here (the account's group or a space's): `craftworks:keys`, so what was sealed with it and
  // could not be opened before is opened now (`storage`). It names its SPACE (hex; none: the account's group) — a
  // space's tables follow only their own (10-15: one space's history walk, 43 keys kept, had every other space read
  // its writers again on each).
  const keysTold = space => dispatchEvent(new CustomEvent("craftworks:keys", { detail: space?.length ? { space: node.hex(space) } : {} }));
  const keysChanged = space => r => {
    if (r?.mlsSaved) keysTold(space);
    return r;
  };
  // ONE ASK of this build's delegate, through the one retry table (`fault.attempt`, FOUNDATION §4 — its per-call
  // policy): not answered (transient), asked again with fresh frames (`make`), twice more, 2 s then 4 s apart — a
  // delegate parked on the network refuses what comes while its queue is full, and the page hears nothing (10-31,
  // k87-three: "keeping the rotation begun" refused on fy). `once`: a request that must never run twice — a PIN counted
  // (unlock, provision), a prompt to the person (grant).
  const ONCE = { transient: { tries: 1 } };
  const AGAIN = { transient: { tries: 3, wait: n => 2000 * 2 ** n } };
  // HOW MUCH THIS PAGE ASKS of its identity, by kind (names left out: "the key of “…”"), carried by the heartbeat
  // (`callCounts`, taken and reset) — what makes a session's load is read from the health bag, not guessed (11-04: the
  // owner's v456 login, ~1,500 asks an hour).
  const counts = new Map();
  const counted = what => {
    const k = String(what).replace(/“[^”]*”/g, "“…”").slice(0, 48);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  };
  const call = (make, what, ms, { once = false, key = false, later = false } = {}) =>
    (counted(what), (first = null), fault.attempt("identity", what, async () => {
      if (!here) await opened();
      const [id, frames] = typeof make === "function" ? make() : make;
      if (key) return askKey([id, frames], what, key);
      const said = await laneAsks("this", later, [frames, isAnswered(id), what, ms]);
      return said.answers.find(a => a.id === id).answer;
    }, { policy: once ? ONCE : AGAIN }));
  // THE KEYS THIS PAGE HOLDS (FOUNDATION §2 R2 "a read already asked is not asked twice", for keys): the ONE holder of
  // a table's key, every caller through it (`tableKey`, `tableKeyAt` — `access.key`/`keyAt`, and through them the
  // storage's open, `sealNewest`, `rekey`/`epochKeys`, the reopen, `index`, `diagnose`). A key asked once is held and
  // answered from here — its "no key for that epoch" too — until it CAN change, and only a call through this capability
  // changes one: a generation held, kept or marked to write with in a space, a handover's (that space's keys dropped:
  // `moved(space)`), a grant or a revoke (the account's: `moved("")`), a login, a logout, a forget, a rotation, the node
  // asked to follow now (every key dropped, and what was handed: `moved()`); and what the
  // node did on its own, said here by its reader (`keysMoved`: upkeep's "history-received", each decision it absorbs).
  // An ask in flight when its space moves is answered to its asker and never kept. (11-25, v459, the owner's page: 1,136
  // "the key of …" asks in 65 minutes, ~30 identity requests a minute idle — every `craftworks:keys` walked every open
  // table, asking the delegate each one's newest key again and every epoch it could not open, with nothing changed;
  // tools/page-cost-gate's owner-shaped page.)
  let era = 0; // every key: bumped by `moved()`
  const spaceEra = new Map(); // space hex ("" the account's) → bumped by `moved(space)`
  const eraOf = sp => `${era}.${spaceEra.get(sp) ?? 0}`;
  const keysHeld = new Map(); // `${space}|${table}|${epoch}` → { era, p }
  const spaceOf = space => (!space?.length ? "" : typeof space === "string" ? space.toLowerCase() : node.hex(space)); // (bytes, or a hex id: `diagnose` names it so)
  const moved = (sp = null) => {
    if (sp == null) (era += 1), keysHeld.clear(), handed.clear();
    else spaceEra.set(sp, (spaceEra.get(sp) ?? 0) + 1);
  };
  const heldKey = (sp, table, epoch, ask) => {
    const k = `${sp}|${table}|${epoch}`;
    const at = eraOf(sp);
    const h = keysHeld.get(k);
    if (h && h.era === at) return h.p;
    const drop = () => keysHeld.get(k)?.p === p && keysHeld.delete(k);
    // (Kept only an ANSWER — a key, or the delegate's refusal; no answer, or its space moved meanwhile: asked again.)
    const p = ask().then(
      r => ((eraOf(sp) !== at || !(r?.tableKey || r?.refused)) ? drop() : (keysHeld.get(k).r = r), r),
      e => (drop(), Promise.reject(e)),
    );
    keysHeld.set(k, { era: at, p });
    return p;
  };
  // A GENERATION HANDED TO THE IDENTITY ONCE (an earlier build's, at a handover: `keep`): the same secret for the same
  // epoch of the same space again is not sent again — its answer is the one it had (11-25: a history answered again, a
  // walk repeated, sent every epoch it carried again). Another secret for it (a fork healed) is sent, and moves its space.
  const handed = new Map(); // `${how}|${space}|${epoch}` → { secret hex, p }
  const handOnce = (how, epoch, secret, space, ask) => {
    const sp = spaceOf(space);
    const k = `${how}|${sp}|${epoch}`;
    const s = typeof secret === "string" ? secret : node.hex(secret);
    const h = handed.get(k);
    if (h && h.secret === s) return h.p;
    moved(sp);
    const p = ask().then(
      r => (moved(sp), r?.refused && handed.get(k)?.p === p && handed.delete(k), r),
      e => (moved(sp), handed.get(k)?.p === p && handed.delete(k), Promise.reject(e)),
    );
    handed.set(k, { secret: s, p });
    return p;
  };
  // A call that changes keys: `sp` the space it moves (null: every key), before it is sent and once it is answered.
  const changing = (sp, p) => (moved(sp), p.finally(() => moved(sp)));
  // THE ACCOUNT's NODE ASKED TO LOOK (`decide`, once a page load, while its first tables open): most often it changes
  // nothing, and every key just asked was asked again, twice a table. What its answer SHOWS unchanged stays held: a
  // key of a named generation (its secret never changes), and the newest one's where it is the one the node marks to
  // write with. The rest, and all of it when it did not answer, is dropped as before. (A data key taken: `adoptData`.)
  // (A SPACE's node asked to look, the same: 12-30, Chat: each space's round, asked as the page opens, dropped the keys of
  // the tables just opened there, and each was asked for again, behind everything else.)
  const looking = (p, of = "") =>
    p.then(
      r => {
        const was = eraOf(of);
        const still = [...keysHeld].filter(([k, h]) => {
          const [sp, , epoch] = k.split("|");
          return sp === of && h.era === was && h.r?.tableKey && (epoch !== "-1" || (r?.decided?.writing != null && String(h.r.epoch) === String(r.decided.writing)));
        });
        moved(of);
        for (const [, h] of still) h.era = eraOf(of);
        return r;
      },
      e => (moved(of), Promise.reject(e)),
    );
  // ONE READ PATH (FOUNDATION §3 R7): the node reads for itself — this page reads nothing for it, follows nothing for
  // it, and says it no state (the page's word was a second answer to "what is X now", stale on its own clock).
  // THE PAGE CARRIES ITS NODE's WRITES — the one interim relay, freenet #6409 (FOUNDATION §3 "A SOLE HOLDER's WRITES
  // ARE CARRIED BY ITS PAGE"; gone once freenet hosts a delegate's PUT): freenet 0.2.146 serves this node's pages what a CLIENT put here, not what its
  // DELEGATE put, so a write the node made with no other holder (the account's one device re-keying its own files) is
  // also listed for this page. PURE IO, no decision: each PUT as the node gave it (`core.frames_carry` — its bytes, the
  // page's contract code; no byte made here) through the one put (`ask`, as an upload's pieces), then SAID done once its
  // node acknowledged it (`Carried` — what waited on it, a burn, goes then); asked again until it lists none. One at a
  // time.
  let carrying = null;
  const carryForNode = () =>
    (carrying ??= (async () => {
      core.set_piece_code(await ctx.require("piece-wasm"));
      core.set_sealed_code(await ctx.require("sealed-wasm"));
      core.set_block_code(await ctx.require("block-wasm"));
      core.set_tail_code(await ctx.require("tail-wasm"));
      core.set_bag_code(await ctx.require("bag-wasm"));
      let done = [];
      for (let n = 0; n < 64; n++) {
        const puts = (await call(() => core.frames_carried(JSON.stringify(done)), "the node's writes to carry", undefined, { later: true }))?.carry ?? [];
        if (!puts.length) return;
        const put = await Promise.all(puts.map(async c => {
          const [id, frames] = core.frames_carry(c.kind, c.params, c.state);
          const x = await ctx.optional("identity: a write carried for the node", ask(frames, x => (x.kind === "put" && x.key === id) || x.kind === "refused", "a write carried for the node", node.WAIT.save), () => null);
          return x?.kind === "put" ? c.id : null;
        }));
        done = put.filter(Boolean);
        ctx.log("identity", { what: `carried ${done.length} of ${puts.length} write(s) for the node${done.length < puts.length ? " — the rest at the next ask" : ""}` });
        if (!done.length) return;
      }
    })().finally(() => (carrying = null)));
  // THE PAGE ASKS THE NETWORK FOR ITS DELEGATE (FOUNDATION §2; 12-25, the owner's first login on v472: 7 minutes): a
  // delegate's own network read stops every request to it until it ends. So what it needs and its node lacks is told here
  // (with an answer, or asked: `firstReads`), GOT once by this page — its node holds it then — and only THERE or NOT THERE
  // said back: the delegate reads the node's copy itself. One not answered in time is not said: got again when told again.
  const FIRST_ID = 0xffffffff; // the id it is told under unasked (`craftworks_identity::FIRST_ID`)
  const getting = new Map(); // id hex → resolved once said
  let gotten = []; // [id, there]: said one question at a time, all that came meanwhile in the next
  let saying = null;
  const sayGot = got => {
    gotten.push(got);
    return (saying ??= (async () => {
      while (gotten.length) await firstReads(gotten.splice(0));
    })().finally(() => (saying = null)));
  };
  const getFor = ids =>
    Promise.all(ids.map(id => {
      if (!getting.has(id)) {
        // (A tree block a table here waits on too is answered as that table's view, naming the block: matched by either.)
        const got = node.get(id, "a read for the node", { match: x => (x.id === id || x.block === id) && (x.kind === "got" || x.kind === "get-failed" || String(x.kind).startsWith("tail")) });
        const said = got.then(a => (a.waited ? ctx.log("read for the node", { what: `${id.slice(0, 8)}: not answered in time` }) : sayGot([id, a.kind !== "get-failed"])));
        getting.set(id, ctx.background("identity: a read for the node", said.finally(() => {
          getting.delete(id);
          node.letGo(id);
        })));
        ctx.background("identity: reads for the node", stillHere());
      }
      return getting.get(id);
    }));
  const getNow = ids => void (ids?.length && ctx.background("identity: reads for the node", getFor(ids)));
  let askedAt = -Infinity;
  // (HEARD WHILE IT GETS: a page silent for seconds is asked whether it is there, `first.rs`.)
  let beating = null;
  const stillHere = () =>
    (beating ??= (async () => {
      while (getting.size) {
        await node.within(Promise.all(getting.values()), 700, null);
        if (getting.size) await readsHere();
      }
    })().finally(() => (beating = null)));
  const firstReads = async (said = []) => {
    askedAt = performance.now();
    getNow((await call(() => core.frames_first_reads(JSON.stringify(said)), "what the node waits for"))?.firstReads);
  };
  // Before what makes the delegate read much (a mandate, a decision): it knows a page gets for it.
  const readsHere = async () => void (performance.now() - askedAt > 600 && (await ctx.optional("identity: reads for the node", firstReads(), () => null)));
  // (Told unasked, the page answers at once, hidden or idle: the delegate asks a silent one so whether it is still there,
  // `first.rs` `tells`, and reads from the network itself, every request waiting behind it, when no answer comes.)
  toldFirst = said => {
    const wanted = said.answers?.find(a => a.id === FIRST_ID)?.answer?.firstReads;
    if (!wanted) return;
    getNow(wanted);
    ctx.background("identity: reads for the node", readsHere());
  };
  node.listen(s => s.kind === "identity" && s.delegate === thisKey && toldFirst(s));
  // THE NODE DECIDES, IN THIS REQUEST (`Decide`): its round run on what the node reads itself (the space's keys may
  // move in it: `changing`, as any call that moves them).
  // (A space the node is NOT HANDED — its mandate does not name it yet, a space made a moment ago: said by the identity
  // (`unmandated`), the mandate handed again by upkeep at once, `craftworks:mandate`.)
  const UNMANDATED = "unmandated";
  const DECIDE_ROUNDS = 8;
  async function decide(space, why) {
    const sp = spaceOf(space);
    await readsHere();
    const ask = () => (why === "look" ? p => looking(p, sp) : p => changing(sp, p))(call(() => core.frames_decide(space, crypto.getRandomValues(new Uint8Array(32)), why), why === "write" ? "the node deciding before a write" : why === "rotate" ? "the node changing this device's key" : "the node deciding", undefined, { later: why === "look" && (sp ? LATER_MOST : 1000) })).then(r => r?.decided ?? null);
    // (THE NODE's WRITES CARRIED NOW: a round in this request made a contract only this node holds — `Decided.carry`;
    // carried in the request's wake, never only at the carry tick 30 s away — live k93 on bccc310: the node made the
    // space's catalog, the page logged out 1.2 s later, NEW on the same node read it "not there".)
    const carry = d => (d?.carry && ctx.background("identity: carry now", carryForNode()), d);
    // (Its round runs on as this page gets what it waits for: asked again then, `DECIDE_ROUNDS` at most, each waited
    // for no longer than a page waits to show something — what it still lacks goes on being got.)
    let d = carry(await ask());
    for (let n = 0; d?.wanted?.length && n < DECIDE_ROUNDS; n++) {
      if ((await node.within(getFor(d.wanted), node.WAIT.show, null)) === null) break;
      d = carry(await ask());
    }
    if (String(d?.why ?? "").startsWith(UNMANDATED)) dispatchEvent(new CustomEvent("craftworks:mandate", { detail: { space: sp } }));
    return d;
  }
  // THE MARK, AS THE NODE SETS IT (G2c 3b): the write WAITS FOR THE NODE's DECISION while it can still reach one — asked
  // again while it marks none (its round may read again what it holds stale — the answer, given after the round, names
  // the reads, `decide` answers them — or wait on its own write's answer, or on a mandate just handed), WITHIN
  // `WAIT.answer` (the write's one bound); NEVER refused for a short picture alone. Past it: what the node last said,
  // and how long it was asked (live k95-long-tree on 16c3391, 11-29: refused after 30 tries, "its picture is short", a
  // node still reading). (`marked`: whether the identity holds a mark now — the caller seals with it.)
  async function writing(space, marked, wait = node.WAIT.answer) {
    let last = null;
    const sp = spaceOf(space);
    // (The bound is the write's one wait — `within`'s, as storage bounded it — never a clock deciding a read.)
    let over = false;
    const bound = setTimeout(() => (over = true), wait);
    // (Asked again by the one retry table — `not-yet`, no count: until marked or the bound — paced on the node, a hint's
    // wait, so its next round can have run.)
    const asked = fault
      .attempt("identity", "the node's generation to write with", async () => {
        last = await decide(space, "write");
        if (await marked(last)) return last;
        if (over) return { ...last, writing: null, why: `${last?.why || "the node marked no generation to write with"} — still undecided after ${Math.round(wait / 1000)} s of asking` };
        throw new fault.Fault("not-yet", "no generation to write with yet", { message: last?.why || "the node has marked none yet", d: { why: String(last?.why ?? "").slice(0, 80) } });
      }, { policy: { "not-yet": { tries: Infinity, wait: () => node.WAIT.hint, report: "never" } } })
      .finally(() => clearTimeout(bound))
      .then(d => (ctx.log("node decides", { what: `${sp.slice(0, 6) || "account"}: asked before a write — its mark ${d?.writing ?? "none"}` }), d));
    return ctx.optional("identity: the node's generation to write with", asked, () => (last ? { ...last, writing: null } : { writing: null, why: "its keys did not answer" }));
  }
  // (A PAGE HOLDS NO GENERATION — G2c 3c/3d: `EpochHold` is refused, the node's rounds hold what their trees reach and
  // its history step what it is handed; a words login's escrows are opened by the identity, `accountEscrowsOpen`. An
  // EARLIER BUILD's keys are carried by `keep` — `EpochKeep`, held only, the mark untouched — at a handover.)
  const keep = (epoch, secret, space) => handOnce("keep", epoch, secret, space, () => call(() => core.frames_epoch_keep(epoch, secret, space), "keeping an earlier epoch's key"));
  // KEYS AN EARLIER BUILD HANDED (`epochs`: [epoch, secret hex]) of one group, kept here: only those this build LACKS, a few
  // at a time (12-25, the owner's login: 96 keys it already had, each sent and waited for alone: 64 s behind the PIN).
  // How many were kept.
  async function keepLacking(epochs, space) {
    if (!epochs.length) return 0;
    const own = space?.length ? core.frames_epoch_secrets : core.frames_account_epoch_secrets;
    const ask = () => (space?.length ? own.call(core, space, Number.MAX_SAFE_INTEGER) : own.call(core, Number.MAX_SAFE_INTEGER));
    // (Not answered: every one is sent, as if none were held.)
    const held = new Map((await ctx.optional("identity: keys held here", call(ask, "the keys held here already"), () => null))?.epochs ?? []);
    const todo = epochs.filter(([e, s]) => held.get(e) !== s);
    const n = todo.length;
    await Promise.all(Array.from({ length: LANE_LIMIT - 1 }, async () => {
      for (let x; (x = todo.shift()); ) await keep(x[0], node.bytes(x[1]), space);
    }));
    return n;
  }
  return {
    // This page's asks since the last call, by kind — the 8 most: `{ kind: n }` (counts reset).
    callCounts: () => {
      const top = Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]).slice(0, 8));
      counts.clear();
      return top;
    },
    // THIS build's key (the delegate's, as `identity_prior` names an earlier one before its `:`): where a member logged
    // in here is held (`auth`'s record of the build holding each account).
    buildKey: () => core.identity_key(),
    // Whether the node has the build; `f(who)` once one it lacked is there.
    here: () => here,
    whenHere: f => void whenHere.push(f),
    accountOf,
    readKeyLog,
    // The id (hex) of an account's key log: what the door follows until it appears (`node.onContract`).
    keyLogId: async did => node.hex(await logOf(did)),
    keyLogInfo,
    changeWords,
    readDevices,
    devicesMade,
    // An account's KEY LOG and DEVICES, by their ids (hex), those this page found or put; every one it put.
    contractsOf: async did => [await logOf(did), await devicesOf(did)].map(id => node.hex(id)).filter(id => there.has(id) || wrote.has(id)),
    contractsPut: () => [...wrote],
    // (The devices contract's writes — credentials, or a prepared put — for `directory.devicesPut` ONLY, the one door.)
    addDevices,
    putDevices,
    removeDevice,
    // Whether these are the account's CURRENT words; whether any account has these words.
    wordsOpen: async (did, entropy) => (await readKeyLog(did)) && core.words_open((await codes())[0], did, entropy),
    wordsTaken: async entropy => !!(await heldBy(entropy)),
    // `fn({ old, fresh })`, called while the words change, both in hand; an error stops the change.
    onWordsChanged: f => wordsChanged.push(f),
    // A new member on this node: its key minted here and the account's data key, handed to the delegate once, never
    // kept by the page. (`also()`: what its member is to keep, asked right behind the login and once more as it is
    // answered — a node may take the first before the session is there. Kept so even if the page is closed then.)
    provision: async (seed, did, pin, data, also = () => {}) => {
      const send = first => {
        const asked = changing(null, call(() => core.frames_provision(seed, did, pin, data, first), "adding this node", undefined, { once: true }));
        also();
        return asked.then(r => (r?.unlocked && also(), r));
      };
      const kept = data?.length ? firstEvents.get(glue.did_of(did)) : null;
      const r = await send(kept ?? new Uint8Array(0));
      // (REFUSED AS NOT THE ACCOUNT's: something else is kept here under its name. Its key log's first event proves the
      // seeds, read only now: no login waits for it, or fails by it, that needs none.)
      if (r?.refused !== "NotTheAccount" || !data?.length || kept) return r;
      const first = await firstEvent(did);
      const proven = first.length ? await send(first) : null;
      return proven?.unlocked ? proven : r;
    },
    // (`did`: the account picked — the PIN is that account's, or a wrong one.)
    unlock: (pin, did) => changing(null, call(() => core.frames_unlock(pin, node.didBytes(did)), "unlocking with the PIN", undefined, { once: true })),
    lock: () => changing(null, call(() => core.frames_lock(), "logging out")),
    // This node's member forgotten (key, PIN, grants, group state, every epoch's secret): for a removed node.
    forget: () => changing(null, call(() => core.frames_forget(), "forgetting this node's member")),
    // (Every page waits on it: as patient as the start's, the build may be busy again — `askWho`.)
    // (A build the node lacks: nobody.)
    who: async () => {
      if (!here) return NOBODY;
      const known = takeFirst();
      if (known) return known;
      const what = "asking who is logged in";
      counted(what);
      return patiently(what, async () => {
        const said = await askWho(what);
        if (said.missing) throw new fault.Fault("absent", what, { message: `${what}: the node no longer has this login build` });
        return said.answer;
      });
    },
    sign: (params, seq, valueHash, space = NONE, table = "") => call(() => core.frames_sign(params, BigInt(seq), valueHash, space ?? NONE, table), "signing"),
    // A VOUCH signed by this node's member, the account's device (`VouchSign`: the home site only, a message under the
    // vouch domain).
    vouchSign: message => call(() => core.frames_vouch_sign(message), "signing a vouch"),
    // Leave to write one of the account's tables. The node may ask the person (its own prompt, which waits up to a
    // minute), so this waits longer than any other call.
    grant: tables => changing("", call(() => core.frames_grant(tables), `asking for ${tables.map(t => `“${t}”`).join(", ")}`, 90000, { once: true, later: tables.every(journal) })),
    grants: () => call(() => core.frames_grants(), "listing the apps with access"),
    // The key that seals a table (generation 0): only for a site the person allowed that table.
    // (HELD here once asked: `heldKey`.)
    tableKey: table => heldKey("", table, "g0", () => call(() => core.frames_table_key(table, 0), `the key of “${table}”`, undefined, { key: table })),
    // The account's SAVED MLS STATE on this node (its pre-tree history, home only — K8.6 6c: nothing writes one any
    // more but the hand-over below): a device from before the tree reads its credential from it (`keys.ready`).
    // `space`: a space's id (bytes) — its own group — or none: the account's.
    mlsLoad: (space = NONE) => call(() => core.frames_mls_load(space), "reading the group's keys"),
    // The space's EARLIER epochs' secrets held here (below `below`): `[[epoch, secretHex]…]` — for a member let in later.
    epochSecrets: (space, below) => call(() => core.frames_epoch_secrets(space, below), "the space's earlier keys").then(r => r?.epochs ?? []),
    // The ACCOUNT's pre-tree (MLS) epochs kept here, `[[epoch, secretHex]…]` oldest first: what the `m/` copies of the
    // account tree's generations are sealed and opened with (K8.6 6c — no MLS code).
    accountEpochSecrets: (below = 2 ** 24) => call(() => core.frames_account_epoch_secrets(below), "the account's earlier keys").then(r => r?.epochs ?? []),
    // A WORDS LOGIN's ESCROWS (G2c 3d — keys.js `enroll` opened each and held it with a page `EpochHold`): the channel's
    // `g/<n>` rows (`[[n, hex]…]`) and the words' encryption seed handed to the identity, which opens and holds each.
    accountEscrowsOpen: (enc, escrows) => changing("", call(() => core.frames_account_escrows_open(enc, JSON.stringify(escrows)), "opening the account's escrows")).then(r => r?.escrowsHeld ?? 0),
    // THE ACCOUNT's PRE-TREE (MLS) EPOCHS opened with the words (keys.js `preTree`), `[[epoch, secretHex]…]`: those this
    // build lacks, held for reading only — as an earlier build's are at a handover. How many were kept.
    accountEpochsKeep: epochs => keepLacking(epochs, NONE).then(n => (n && keysTold(), n)),
    // THE NODE DECIDES (G2c, FOUNDATION "ONE PICTURE, ONE DECIDER"): `space`'s round (none: the account's tree) run in
    // this request; `write`: this device is about to write. What it said (`{ seq, placed, writing, why, wanted }`, as of
    // its last round), the reads it waits on answered first. The page decides nothing and never sets the mark.
    decide: (space = NONE, { write = false, rotate = false, salt = false } = {}) => decide(space, write ? "write" : rotate ? "rotate" : salt ? "salt" : "look"),
    // THE GENERATION TO WRITE WITH, as the NODE marks it (G2c phase 3a): `Decide { why: write }` — its round makes the
    // tree clean, resolves concurrent heads and marks, in that request — then `marked(said)` asks whether the identity
    // holds a mark now (storage: its `sealNewest`; default: what the answer — given after the round — said); asked again
    // while none, within `wait` (`WAIT.answer`): never refused for a short picture alone. What the node said last.
    writing: (space = NONE, marked = d => d?.writing != null, wait) => writing(space, marked, wait),
    // A table's key in an MLS epoch (-1: the newest this node holds).
    // (HELD here once asked, its "no key" too: `heldKey` — asked again only once its space's keys can have changed.)
    tableKeyAt: (table, epoch = -1, space = NONE) => heldKey(spaceOf(space), table, epoch, () => call(() => core.frames_table_key_at(table, epoch, typeof space === "string" ? node.bytes(space) : space), `the key of “${table}”`, undefined, { key: table })),
    // KEYS MOVED where this page did not move them (the node's upkeep kept a space's history, decided for a group):
    // that space's held keys dropped (`space`: hex; none: every key).
    keysMoved: space => moved(space == null ? null : String(space).toLowerCase()),
    revoke: (app, table) => changing("", call(() => core.frames_revoke(app, table), "removing an app's access")),
    // The account's INBOX key (its public half, for its card), and opening items sealed to it (the home site only).
    inboxKey: () => call(() => core.frames_inbox_key(), "reading the inbox key"),
    // The DID's member for spaces (the same on every device of the account): its MLS seed and keys, its credential.
    spaceMember: () => call(() => core.frames_space_member(), "the account's member for spaces"),
    // THIS DEVICE's member in the account's tree (K8.6): its seed, kept by the identity (`fresh`: drawn here, kept the
    // first time; a device with an account MLS state keeps its signer's).
    // (Asked again when unanswered, as before cc9f3f0: a seed kept by the first ask is what the second returns — 11-01,
    // node check run 4: asked once, a removal's ready() read null while the delegate was busy.)
    deviceMember: fresh => call(() => core.frames_device_member(fresh), "this device's member in the account's tree"),
    // THIS DEVICE's OWN CREDENTIAL kept by its identity (`DeviceCredKeep`: its own only), and read back — hex or null.
    deviceCredKeep: cred => call(() => core.frames_device_cred_keep(cred), "keeping this device's credential"),
    deviceCred: async () => (await call(() => core.frames_device_cred(), "this device's credential"))?.deviceCred ?? null,
    // A rotation begun here and not finished: `{ data, seq }` (hex seed), or null.
    dataPendingRead: async () => (await call(() => core.frames_data_pending_read(), "a rotation begun here"))?.dataPending ?? null,
    // UPKEEP with no page open: the inbox the delegate watches at each wake-up, and what it has done.
    // With it, the page's randomness and time: the delegate has neither of its own.
    upkeepWatch: inbox => call(() => core.frames_upkeep_watch(inbox, crypto.getRandomValues(new Uint8Array(32)), Date.now()), "handing upkeep the inbox", undefined, { later: true }),
    upkeepStatus: () => call(() => core.frames_upkeep_status(), "upkeep's status", undefined, { later: true }),
    // THE NODE's DEBUG TRACE: every request its rounds sent, every answer, every decision (the last 3000 lines).
    upkeepTrace: () => call(() => core.frames_upkeep_trace(), "the node's debug trace"),
    // THE ACCOUNTS a build holds (no PIN): this one's, and an earlier build's (null: a build from before the question).
    accounts: () => call(() => core.frames_accounts(), "the accounts on this node"),
    accountsFrom: prior => askPrior(prior, core.frames_accounts_from(prior), "its accounts"),
    // AN EARLIER BUILD's ACCOUNTS kept HERE before it is unregistered (the login lists them; choosing one registers it
    // again), and the ones kept: `[{ prior, accounts }]`.
    // (`dids` null: it cannot say whom it holds — kept as such.)
    park: (prior, dids) => call(() => core.frames_park(prior, dids), "keeping an earlier build's accounts"),
    // AN EARLIER BUILD IN USE by this login (FOUNDATION B3): the sweep on another page leaves it registered meanwhile.
    using: prior => call(() => core.frames_using(prior), "marking an earlier build in use"),
    inUse: () => call(() => core.frames_in_use(), "the earlier builds in use"),
    // …and the ones an EARLIER build kept for those it unregistered itself (null: a build from before the question).
    parkedFrom: prior => askPrior(prior, core.frames_parked_accounts_from(prior), "the accounts it kept"),
    // THE SESSION this page opened in an earlier build, closed (its last ask there): a node gone back to that build asks
    // for the PIN (12-24: it was still logged in).
    lockFrom: prior => askPrior(prior, core.frames_lock_from(prior), "closing its session"),
    parkedAccounts: () => call(() => core.frames_parked_accounts(), "the earlier builds' accounts kept here"),
    upkeepCodes: (bag, tail, idlog, sealed, piece, block, devices) => call(() => core.frames_upkeep_codes(bag, tail, idlog, sealed, piece, block, devices), "handing upkeep the contracts"),
    upkeepMandate: (me, spaces) => readsHere().then(() => call(() => core.frames_upkeep_mandate(me, JSON.stringify(spaces)), "handing upkeep the mandate")),
    // The groups this page loaded (space ids, hex): no longer reported as moved.
    upkeepAck: groups => call(() => core.frames_upkeep_ack(JSON.stringify(groups)), "telling upkeep what was loaded"),
    // The node's writes this page carries (interim — `carryForNode`).
    carryForNode,
    // What the delegate waits for this page to get (THE PAGE ASKS THE NETWORK, above): asked while a page is open.
    firstReads: () => firstReads(),
    // WHAT THIS NODE KEEPS BY READING IT, a day apart (`keep.js`): list `name` whole, `ids` (hex) — none: kept no longer.
    // `{ kept, all, most }`. One the node lacks waits on no network while a page is open: this page gets it (above).
    // (`build`: which login build this is — a new one was handed none of the lists.)
    build: thisKey.slice(0, 12),
    keepOnNode: (name, ids) => call(() => core.frames_keep(name, new Uint8Array(ids.flatMap(i => [...node.bytes(i)]))), "what this node keeps"),
    // THE FOLLOWER NOW: the node runs its round at once (the one place a space's keys follow its member list).
    followNow: () => changing(null, call(() => core.frames_follow_now(Date.now()), "asking the node to follow now")),
    inboxOpen: items => call(() => core.frames_inbox_open(items), "opening the inbox"),
    publicOf: seed => glue.CraftworksCore.public_of(seed),
    // A PIN SET ANEW WITH THE WORDS (12-24) cancels the one before in the earlier builds' data too. The account's member on
    // its words (`data`: its seeds), here or in an earlier build — `{ handed }`; null: a build from before the question
    // (v467 and older: it gives a member on its PIN alone).
    memberByWords: (did, data, prior = null) =>
      prior ? askPrior(prior, core.frames_member_by_words(prior, node.didBytes(did), data), "the account's member") : call(() => core.frames_member_by_words(undefined, node.didBytes(did), data), "the account's member here"),
    // …and that member's PIN in an earlier build REPLACED: by one nobody knows first — taken whatever the other accounts
    // there have — then, only where the build asks for the account, by the new one, so an account still opens there with
    // the PIN its person knows. One that finds a member by its PIN ALONE (`byPinAlone`: v467 and older) keeps the first
    // (FOUNDATION B11), and so does one that did not say which it is. `{ pin, alone }`: the PIN it has now; null: not
    // replaced.
    replacePinFrom: async (prior, seed, did, pin, data) => {
      const unknown = await pinUnknownFrom(prior, seed, did, data);
      if (!unknown) return null;
      const known = await askPin(prior, "unlock", unknown, did, "a session"); // (settles `byPinAlone`: nothing asked it a PIN yet)
      const alone = byPinAlone.has(prior);
      return { pin: !alone && known?.unlocked && (await setPinFrom(prior, seed, did, pin, data)) ? pin : unknown, alone };
    },
    // …BY ONE NOBODY KNOWS, for good (FOUNDATION B11): its member there keeps its seeds (no `data` brought: the ones held
    // stay). `{ replaced }`; else why not. Only a build that finds a member by its PIN ALONE (`byPinAlone`: v467 and older,
    // five tries for the whole node, one taken back by any right PIN); one that asks for the account keeps its PIN.
    closePinFrom: async (prior, pin, did) => {
      if (!byPinAlone.has(prior)) return { kept: true };
      const h = await askPin(prior, "handover", pin, did, "the member");
      if (!h?.handed) return { said: h?.silent ? "no answer" : "its member not handed" };
      return (await pinUnknownFrom(prior, node.bytes(h.handed.seed), did, new Uint8Array(0))) ? { replaced: true } : { said: "the PIN was not replaced" };
    },
    // HANDOVER: ask an earlier build (`<key>:<code hash>`) for the member `pin` opens there in the account `did` (`askPin`). `{ handed }` with its keys,
    // or its refusal, or `{ missing: true }` when this node never ran that build.
    // A member's KEYS from an earlier build (its group state, every epoch's secret), kept here: after `handoverFrom`,
    // so an update keeps its place in the account's group. A build from before this answers nothing it can read.
    // A member's KEYS from an earlier build, kept here: its account group (state, every epoch's secret), then each of
    // its SPACES' groups — so an update keeps its place in every group. A build from before either answers nothing it
    // can read: that part is simply not moved.
    // `{ epochsOnly }`: an OLDER build's keys GATHERED (the member came from another): only the epoch secrets this
    // build lacks — never its group state, which may be older than the one held here (a group rolled back).
    moveKeysFrom: async (prior, pin, did, { epochsOnly = false } = {}) => {
      const bytes = node.bytes;
      // One group into this build: every epoch's secret, then its state with the newest one.
      // (Each KEPT — held for reading, `EpochKeep`: an earlier build's newest may be a generation reached while its tree
      // placed one the list puts out; the generation to WRITE with is marked by this build's NODE, at its next round —
      // FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS". The MLS state with its newest MLS epoch:
      // generations, 2^24 and up, are not its.)
      const keepGroup = async (mls, epochs, space) => {
        await keepLacking(epochs, space);
        const newest = epochs.filter(([e]) => e < 2 ** 24).reduce((a, x) => (!a || x[0] > a[0] ? x : a), null);
        if (mls && newest && !epochsOnly) await changing(spaceOf(space), call(() => core.frames_mls_save(bytes(mls), newest[0], bytes(newest[1]), space), "keeping a group's keys"));
        // (Told AT ONCE, not when the walk that gathers them ends — 11-06, v458: keys gathered at 17:27, the page told
        // only at the retirement walk's end, its space unreadable until a reload.)
        if (epochs.length) keysTold(space);
      };
      // (`whole`: every part was ANSWERED — a build silent at one still holds what was not read.)
      const ks = await askPin(prior, "keys", pin, did, "the member's keys");
      const k = ks?.handedKeys;
      if (k) await keepGroup(k.mls, k.epochs, NONE);
      // THIS DEVICE's MEMBER SEED (K8.6: the seed its credential names, kept by that build's delegate) — carried FIRST,
      // before this build mints one (10-27: an account made on v450 lost its seed at the upgrade and was never placed in
      // its tree again). Not from an older build gathered (`epochsOnly`): only the one the member moved from.
      let seed = null;
      let whole = !ks?.silent;
      if (!epochsOnly) {
        // (Its session there first — `DeviceMember` answers the session's member; the PIN opens it, as a retirement does.)
        await askPin(prior, "unlock", pin, did, "a session");
        const dm = await askPrior(prior, core.frames_device_member_from(prior, crypto.getRandomValues(new Uint8Array(32))), "this device's member");
        const d = dm?.deviceMember;
        if (d?.seed) seed = (await call(() => core.frames_device_seed_keep(bytes(d.seed)), "keeping this device's member"))?.deviceMember ? "kept" : "refused";
        if (dm?.silent || seed === "refused") whole = false;
      }
      const ss = await askPin(prior, "spaces", pin, did, "the member's spaces");
      if (ss?.silent) whole = false;
      const sp = ss?.handedSpaces ?? [];
      // (A space's epochs only — K8.6: no MLS space group is kept; its tree's generations are among its epochs.)
      for (const x of sp) await keepGroup(null, x.epochs, bytes(x.space));
      return { moved: k?.epochs.length ?? 0, group: !!k?.mls, spaces: sp.length, seed, whole };
    },
    // RETIRE an earlier build's upkeep for this member: its PIN there, then an empty mandate — a build the member left
    // still wakes every minute and would act on the last mandate it held. `{ retired }`, or why not (`silent`: it
    // answered nothing, so no try was counted there).
    retireFrom: async (prior, pin, did) => {
      const u = await askPin(prior, "unlock", pin, did, "a session");
      if (u?.missing) return { missing: true, said: "not on this node" };
      if (!u?.unlocked) return { silent: !!u?.silent || !u, wrong: !!u?.wrongPin, said: u?.silent || !u ? "no answer" : u?.wrongPin ? "not a member there" : JSON.stringify(u) };
      const m = await askPrior(prior, core.frames_retire_upkeep_from(prior), "retiring its upkeep");
      // TAKEN: its upkeep answer — or one in its own build's layout (an earlier build's fields differ: answered, not
      // refused). A refusal or no answer: not retired.
      if (!m?.upkeep && m !== "unreadable") return { said: m?.silent ? "no answer" : JSON.stringify(m) };
      return { retired: true };
    },
    // A space's EPOCH SECRETS an earlier build holds (unlocked there first: `retireFrom`), below `below`, kept here when
    // this build lacks them — the MLS epochs a handover from it left behind (10-18). How many kept, or why not.
    epochsFrom: async (prior, space, below) => {
      const a = await askPrior(prior, core.frames_epoch_secrets_from(prior, space, below), "a space's earlier keys");
      const e = a?.epochs;
      if (!Array.isArray(e)) return { said: "no answer", silent: !!a?.silent };
      const kept = await keepLacking(e.filter(([n, s]) => typeof n === "number" && typeof s === "string"), space);
      // (Told: `keysChanged` tells only of an answer that saved — called with none, it told nothing, 11-06.)
      if (kept) keysTold(space);
      return { kept, there: e.length };
    },
    // UNREGISTER an earlier build from this node (`core.frames_unregister_prior`: every build stays registered and wakes
    // every minute, and all of them share one node-wide wake-up budget — 10-30, fz: 41 builds starved the current
    // one). Its secrets stay on the node's disk. `{ gone }`, or what the node said.
    unregisterPrior: async prior => {
      const s = await ctx.optional("identity: unregister", laneAsk(prior.split(":")[0],
        core.frames_unregister_prior(prior),
        // (The node answers an unregister as it answers a registration: an empty delegate response naming the key —
        // measured 10-30 on fw, `Registered(<key>)`. Matched by that key alone: every frame meets every waiter.)
        s => s.kind === "registered" && s.delegate === prior.split(":")[0],
        "unregistering an earlier identity build",
        30000,
      ), () => ({ kind: "silent" }));
      const r = s.kind === "registered" ? { gone: true } : { said: "no answer in 30 s" };
      ctx.log("identity: earlier build", { what: `${prior.slice(0, 12)}… unregistered: ${r.gone ? "yes" : `no (${r.said})`}` });
      return r;
    },
    handoverFrom: async (prior, pin, did) => (await askPin(prior, "handover", pin, did, "the member")) ?? { missing: true },
    archived,
    registerPrior,
    // The account's NAMES seed an earlier build keeps (K8.7: not the data seed after a rotation), or null — a build from
    // before answers nothing it can read, and holds one seed.
    namesFrom: async (prior, pin, did) => {
      const a = await askPin(prior, "names", pin, did, "the account's names seed");
      // (Not answered — a build still loading — is not "no names seed": said, so the login does not go on with the
      // wrong one; 10-28 review.)
      // (Refused by a build that KNOWS the request — the same PIN it just took: not "no names seed" either. A build from
      // before answers only an unreadable request, under another id: null.)
      return a?.silent ? { silent: true } : a?.refused ? { refused: a.refused } : (a?.handedNames ?? null);
    },
    // The data seeds an earlier build kept as replaced, kept here (what was sealed to them still opens).
    dataOldKeep: old => changing(null, call(() => core.frames_data_old_keep(old), "keeping the account's replaced data keys")),
  };
}
