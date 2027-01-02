// NODE, a service: the connection to this machine's freenet node, started once, the first time a package asks for it.
// It gives callers `{ core, ask, listen, url }`: the wasm core (framing), one way to send frames and wait for an answer,
// and `listen(fn)` for what the node sends unasked (a followed contract that changed).
// It needs `core-glue`, `core-wasm` and `identity-build` (which build of the identity delegate the core talks to).
export async function start(ctx) {
  const { Fault } = await ctx.require("fault");
  const glue = await ctx.require("core-glue");
  await glue.default({ module_or_path: await ctx.require("core-wasm") });
  ctx.log("core started", { what: "wire framing (wasm)" });

  // HEX (`identity::hex`, every crate's and every package's): bytes ↔ lower-case hex.
  const hex = b => glue.hex_of(b instanceof Uint8Array ? b : new Uint8Array(b));
  const bytes = h => glue.bytes_of(String(h));
  // A fresh random id: `n` random bytes as hex (every package's new ids).
  const newHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
  // A DID as bytes (a DID string, or bytes already).
  const didBytes = did => (typeof did === "string" ? glue.did_bytes(did) : did);

  // The node that served this page — at its own origin, so a gateway on https (try.freenet.org) is reached over wss —
  // unless `?node=` names another on this machine.
  const other = ctx.params.get("node");
  const core = new glue.CraftworksCore(new TextDecoder().decode(await ctx.require("identity-build")));
  const url = other
    ? glue.ws_url(location.hostname, Number(other))
    : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/v1/contract/command?encodingProtocol=native`;

  // THE CONNECTION, and its RECOVERY: a socket that closes (the machine slept, the network changed, the node
  // restarted) is opened again, every 2 s until it is; a question asked meanwhile waits for it (its own deadline still
  // runs). Once back, the page is told (`craftworks:node-back`): what it followed was the old socket's — the door
  // (below) follows each contract again, read once; the page stays.
  const waiters = [];
  const listeners = [];
  const notThere = new Map(); // id → { at, n }: what the node said is not there, the last time and how often (`get`); put, it is there
  const late = []; // (what the main connection was asked and nobody waits for any more: its answer may still come)
  let ws = null;
  let up = null; // a promise: the socket open now
  // (An answer is one of what was asked on ITS connection, `side`: a refusal names nobody.)
  // A READ THE NODE LOST AS IT CAME (12-30, live, a full 1.0.0 node): what it fetched it deleted within milliseconds, and says so
  // without a key, the contract named in its words alone, which the core drops. It went to the first question waiting: a save read as refused
  // (`keep`'s tree, twice in one run), and the read itself waited its whole time out. So the contract is read out of the words,
  // and that read, whoever's it is, asked again at once, `LOST_TRIES` times: another node had it a moment ago. Never anybody else's answer.
  const LOST_READ = /local store lookup failed for ([1-9A-HJ-NP-Za-km-z]{40,44})/;
  const LOST_TRIES = 4;
  const lostRead = ev => {
    const name = ev.data.byteLength < 2048 && LOST_READ.exec(new TextDecoder("latin1").decode(ev.data))?.[1];
    if (!name) return null;
    let n = 0n;
    for (const c of name) n = n * 58n + BigInt("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".indexOf(c));
    return n.toString(16).padStart(64, "0");
  };
  const heard = (side = null) => ev => {
    answering();
    const said = JSON.parse(core.take(new Uint8Array(ev.data)));
    if (said.kind === "partial") return;
    said.bytes = ev.data.byteLength;
    const lostId = said.kind === "refused" ? lostRead(ev) : null;
    if (lostId) {
      const w = waiters.find(w => w.side === side && w.frames && w.match({ kind: "get-failed", id: lostId }));
      noteRefused("a read the node lost as it came", w ? w.what : "(no question waiting for it)");
      if (!w || (w.lost = (w.lost ?? 0) + 1) > LOST_TRIES) return;
      return void setTimeout(() => waiters.includes(w) && sendOn(w, true), 100 * 2 ** w.lost);
    }
    if (said.kind === "put" && notThere.size) notThere.delete(glue.hex_of(glue.CraftworksCore.id_bytes(said.key)));
    const i = waiters.findIndex(w => w.side === side && w.match(said));
    // (THE ANSWER TO AN EARLIER ASKING of the same: no sign of how soon the later one was begun, `overtook`.)
    const gone = side ? -1 : late.findIndex(match => said.kind === "put" && match(said));
    if (gone >= 0) late.splice(gone, 1), (said.late = true);
    if (said.kind === "refused") noteRefused(said.said, i >= 0 ? waiters[i].what : "(no question waiting for it)");
    if (i >= 0) {
      const [w] = waiters.splice(i, 1);
      if (!side && !said.late) passed(w.sentAt);
      w.resolve(said);
    } else if (listeners.length) for (const f of listeners) f(said);
    else ctx.log("node said", { what: JSON.stringify(said).slice(0, 160) });
  };
  // ONE THAT DOES NOT OPEN (a line or a gateway that swallowed its first packets: neither open nor failed for up to minutes, and
  // all the page waited for it) is not waited out: closed after SLOW_OPEN_MS and begun anew, the last with no end. (Never one
  // beside it: a browser opens one connection at a time to a host, so the second only waits behind the first.)
  // (2027-01-02) BUT NOT ONE THAT WAITS BEHIND WHAT THIS PAGE SENT: a browser whose node is at the far end of one tunnel has one line for everything, and with
  // large writes still on it an opening took 4 to 30 s. Given up at 5 s it began again at the line's end, for minutes
  // (onlyabrak's page; a tunnel of 210 ms and 2 Mbit/s the same). So with bytes still under way (`line`) it has
  // four times what they should take, and the 5 s, up to BEHIND_MS.
  const SLOW_OPEN_MS = [5000, 10000, 20000];
  const BEHIND_MS = 45000;
  const behind = () => (line.out ? Math.min(BEHIND_MS, Math.round(SLOW_OPEN_MS[0] + (4 * FILL * line.out) / line.fits)) : 0);
  const open = (side = null) =>
    new Promise((resolve, reject) => {
      const begin = n => {
        // (The first: the one the loader opened while this was still coming, `ctx.earlySocket`; one from before has none.)
        const s = (!side && !n && ctx.earlySocket?.(url)) || new WebSocket(url);
        s.binaryType = "arraybuffer";
        if (side) side.ws = s;
        const take = heard(side);
        s.onmessage = side ? ev => ((side.heard = performance.now()), take(ev)) : take;
        const wait = side ? null : SLOW_OPEN_MS[n] && Math.max(SLOW_OPEN_MS[n], behind());
        const timer = wait && setTimeout(() => {
          s.onopen = s.onerror = null;
          s.close();
          ctx.log("node", { what: `the connection did not open in ${Math.round(wait / 1000)} s: begun anew (${onTheWay()})` });
          begin(n + 1);
        }, wait);
        s.onopen = () => (clearTimeout(timer), resolve(s));
        s.onerror = () => (clearTimeout(timer), reject(new Error(`could not connect to ${url}`)));
        if (s.readyState === 1) s.onopen();
      };
      begin(0);
    });
  let lost = false;
  function watch(s) {
    s.onclose = e => {
      if (s !== ws) return;
      // (WHY, for the next record that says it: the code — 1006, cut off with no word from the node — and how long nothing had been heard.)
      ctx.log("node lost", { what: `the connection to the node closed: opening it again (${[`code ${e?.code ?? "?"}`, e?.reason, `last heard ${Math.round((performance.now() - heardAt) / 1000)} s before`, onTheWay()].filter(Boolean).join(", ")})` });
      lost = true;
      stand("lost");
      up = (async () => {
        for (;;) {
          await new Promise(r => setTimeout(r, 2000));
          try {
            ws = await open();
            bounded = true; // (another freenet version, maybe)
            tries = late.length = 0;
            watch(ws);
            ctx.log("connected", { what: `${url} (again)` });
            // What was asked on the lost socket, asked AGAIN on this one (its answer would never come on the old one —
            // each question waited out its whole deadline, audit 10-13). A get, a put of a signed state, an update:
            // each the same again.
            // (A connection that opened IS its answer, silent before or not. Waited for another, `areYouThere` had nothing left
            // to ask, all held here being stale by then, and the page asked nothing more for good: 01-02, a line gone 10 minutes.)
            heardAt = performance.now();
            stand("ok");
            const again = handOver();
            if (again) ctx.log("connected", { what: `${again} question(s) asked on the lost connection sent again` });
            dispatchEvent(new CustomEvent("craftworks:node-back"));
            return ws;
          } catch {}
        }
      })();
    };
  }
  // SIDE CONNECTIONS, for large writes alone (12-29): freenet since 0.2.180 runs 4 of ONE connection's at a time and does not
  // even store the fifth until one is over, up to 75 s where another node is silent (24 at once, one node silent: on this node
  // after 77 s, over several connections at once). So where the main one has 4, a large write
  // goes over one more: SIDES beside the main one, no more — that bound is there so that one app does not take the
  // node from the others. Closed after a minute without any. One that closes or does not open: its writes go on the main one.
  const SIDES = 2;
  const RUNS = 4;
  // A NODE WITHOUT THAT BOUND (0.2.160) IS KNOWN BY ITS ANSWERS, no page being told a version: one of the main connection's
  // large writes answered while RUNS sent before it still wait, and go on waiting for SURE. So one more than it may run is sent
  // there; from the first such answer on all go over the main one, as many as the page ever sends. (SURE, 12-30: 1.0.0 gives up on
  // the four of a silent node in one moment, and the next one's answer came before theirs: 32 at once behind stuck ones
  // from then on. And those handed over together it begins in any order: so only ones sent AHEAD of it, by as long, count.)
  // TRIED ON PURPOSE (12-29, 12-30): with a silent node the four wait for minutes and nothing may come after them. So once one has waited
  // STUCK, one of `goods` is sent there again, the last blocks of tables answered at once: the same again changes nothing. Every
  // AGAIN_MS another of them, three on their way at most: one alone may lie by the silent node itself (0.2.160 then went unknown
  // for minutes, and a photo took 205 s); a node with the bound holds them back. And AT ONCE one a side connection had answered
  // while the main one is stuck: that one does not lie by the silent node.
  let bounded = true;
  const STUCK = 5000;
  const SURE = 2000;
  const AHEAD = 1000;
  const AGAIN_MS = 10000;
  const goods = [];
  let tries = 0; // (so far, and on their way)
  let trying = 0;
  let proving = false;
  let next = null;
  const main = { busy: 0, sent: [] };
  // (12-30) A SIDE CONNECTION ONLY WHILE THE MAIN ONE'S WRITES ARE STUCK: with nobody silent the node answers in well under a second,
  // and more at once only slow each other: 1.0.0 counts a write's time as the piece's cost, and deleted new pieces for it.
  const SLOW = 3000;
  // (And it HAS them: still on the way there, `line`, another connection only waits behind the same bytes.)
  // (Counted from when it arrived, `passed`; where nothing can tell, from when it was sent.)
  const waitsSince = it => it.there ?? (smallest() ? Infinity : it.at);
  const stuck = () => main.busy >= RUNS && performance.now() - waitsSince(main.sent[0]) >= SLOW;
  // (…and nothing stuck, twice what it runs is handed to it of what nobody waits for (`urgent` false), until one is answered ahead of
  // four older ones or TRIALS of them were not: a node with the bound, which gets no more than it runs from then on. Never what somebody waits
  // for: held back there behind four stuck ones it would be given up before the node began it.)
  const TRIALS = 24;
  let trials = 0;
  // (WHAT WAITS ON THE SIDE ONES TAKES NONE OF THE MAIN ONE'S PLACES (12-30, live, 0.2.160 behind a tunnel): the main one free again, four on a
  // side one that was dead filled the four allowed in all, and nothing was sent for 90 s, again and again: a website of 11 pictures took over an hour.)
  const sides = [];
  const aside = () => sides.reduce((n, s) => n + s.busy, 0);
  const atOnce = urgent => (stuck() ? main.busy + SIDES * RUNS : aside() + (!urgent && trials < TRIALS ? 2 * RUNS : RUNS));
  const leave = side => {
    const i = sides.indexOf(side);
    if (i < 0) return;
    sides.splice(i, 1);
    clearTimeout(side.idle);
    clearTimeout(side.opening);
    // (Its writes are the main one's from now on, sent there now.)
    for (const it of side.sent.splice(0)) (it.on = main), (it.at = performance.now()), (it.more = false), (main.busy += 1), main.sent.push(it);
    for (const w of waiters) if (w.side === side) (w.side = null), sendOn(w);
    side.ws?.close();
    largeSlot.look();
  };
  // A SIDE ONE THAT IS DEAD (12-30, the same hour): not open after OPEN_MS, or nothing at all heard on it since a write was sent there that
  // this node, asked over the main one, does not have (`goneOn`); has it, the side one is asked for the same: no answer, and it is dead too, its
  // answers lost. Kept, each next stop gave it four more. Its writes go over the main one.
  const OPEN_MS = 5000;
  const alive = async (side, since, here) => {
    if (!side || !sides.includes(side) || side.heard > since) return;
    if (here) await ctx.optional("node: a side connection", asked(plainGet(here), isIt(here), "is a side connection alive", OWN_ASK_MS, null, side), () => null);
    dead(side, since);
  };
  const dead = (side, since) => {
    if (!side || !sides.includes(side) || side.heard > since) return;
    ctx.log("node", { what: `a side connection does not answer: its ${side.busy} write(s) go over the main one` });
    leave(side);
  };
  // (ANY write sent there, a file's piece too, which nobody looks for on the node (2027-01-02: five pieces and a file's index stood on a dead
  // one for their whole 90 s): nothing heard WAIT.own after it has left, and it is asked for the smallest contract held here.)
  const listensStill = (side, since) => setTimeout(() => {
    if (!sides.includes(side) || !side.busy || side.heard > since) return;
    if (line.holds(since)) return listensStill(side, since);
    const one = smallest();
    if (one) ctx.background("node: a side connection", alive(side, since, one));
  }, WAIT.own);
  function openSide() {
    const side = { busy: 0, sent: [], ws: null, up: null, idle: null, opening: null, heard: 0 };
    side.opening = setTimeout(() => dead(side, 0), OPEN_MS);
    side.up = open(side).then(s => (clearTimeout(side.opening), (s.onclose = () => leave(side)), s));
    ctx.background("node: a side connection", ctx.optional("node: a side connection", side.up, () => leave(side)));
    sides.push(side);
    return side;
  }
  const leastBusy = () => {
    if (!bounded || !stuck()) return main;
    const best = sides.reduce((a, b) => (!a || b.busy < a.busy ? b : a), null);
    if (best && best.busy < RUNS) return best;
    return sides.length < SIDES ? openSide() : main;
  };
  const lookLater = from => { for (const [f, ms] of [[() => largeSlot.look(), SLOW], [tryIt, STUCK]]) setTimeout(f, Math.max(0, ms + 50 - (performance.now() - from))); };
  // A large write sent where there is room: `f(side)`, null the main connection.
  // (`block`: the same again changes nothing, so it may be the one `tryIt` sends.)
  // (`trial`: `tryIt`'s, no large write's place taken for it, so not counted as one: `atOnce` would let one more go for it, and one more for that.)
  async function onLeastBusy(f, block = false, at = leastBusy(), trial = false) {
    const it = { at: performance.now(), more: at === main && at.busy >= RUNS, on: at };
    if (!trial) at.busy += 1;
    at.sent.push(it);
    if (bounded && at === main && at.busy >= RUNS) lookLater(main.sent[0].there ?? main.sent[0].at);
    clearTimeout(at.idle);
    if (at !== main) at.up.then(() => listensStill(at, performance.now()), () => {});
    try {
      const said = await f(at === main ? null : at);
      if (it.more) trials += 1;
      if (block && said.kind === "put" && performance.now() - it.at < SLOW) {
        goods.push(f), goods.length > 3 && goods.shift();
        if (it.on !== main && stuck() && !proving) (proving = true), sendAgain(f).then(() => (proving = false));
      }
      if (bounded && at === main && said.kind === "put" && !said.late) overtook(main.sent.filter(x => it.at - x.at >= AHEAD));
      return said;
    } finally {
      const on = it.on; // (`leave` may have moved it)
      if (!trial) on.busy -= 1;
      on.sent.splice(on.sent.indexOf(it), 1);
      if (sides.includes(on) && !on.busy) on.idle = setTimeout(() => leave(on), 60000);
    }
  }
  const overtook = older => older.length >= RUNS && setTimeout(() => {
    if (!bounded || older.filter(x => main.sent.includes(x)).length < RUNS) return;
    bounded = false;
    ctx.log("node", { what: "it takes large writes without a bound: all over the one connection" });
    largeSlot.look();
  }, SURE);
  function tryIt() {
    if (next || !bounded || main.busy < RUNS || performance.now() - waitsSince(main.sent[0]) < STUCK) return;
    next = setTimeout(() => ((next = null), tryIt()), AGAIN_MS);
    if (!goods.length || trying >= 3) return;
    trying += 1;
    sendAgain(goods[tries++ % goods.length]).then(() => (trying -= 1));
  }
  // (Never the same one twice at a time: the answer to the first would be taken for the second's.)
  const resent = new Set();
  const sendAgain = f => {
    if (resent.has(f)) return Promise.resolve();
    resent.add(f);
    return ctx.background("node: is it without a bound", ctx.optional("node: is it without a bound", () => onLeastBusy(f, false, main, true), () => null)).then(() => void resent.delete(f));
  };
  // (A question's frames, on its connection as it is when it opens: moved to the main one meanwhile, `leave` sent them there.)
  const sendOn = (w, again = false) => {
    const side = w.side;
    if (again) w.on = null;
    lookAfter();
    if (!held())
      ctx.optional("node: sent", (side ? side.up : up).then(s => {
        // (Given up meanwhile, or the node gone silent: not sent, or not yet.)
        if (w.side !== side || w.on === s || held() || !waiters.includes(w)) return;
        w.on = s;
        w.sentAt = performance.now();
        for (const f of w.frames) s.send(f);
        onTheLine(w.frames);
        w.gone?.();
      }), () => null);
  };
  // HOW MUCH THE LINE HOLDS (2027-01-02). Everything between page and node goes over one line, and where that is slow (an ssh tunnel, a
  // home's way up) large writes stand on it in a row, whatever is asked next behind them all: a tap 24 s, a new connection never
  // (`BEHIND_MS`). So no more is handed over than it carries in about FILL: `out`, the bytes sent and not known to have
  // ARRIVED. The node reads a connection in order, so an answer says that all sent before its question has. While large ones are
  // under way a small question is asked for that (`gauge`: the smallest contract held here, one at a time), and the time it
  // takes says how much fits, `fits`. Not by the write's own answer: that comes when other nodes have it, up to 75 s later.
  const FILL = 1500;
  const QUICK = 600; // (nothing stood before it: room for twice as much)
  const LEAST = 256 * 1024;
  const line = { out: 0, fits: 1024 * 1024, sent: [], full: () => line.out >= line.fits && !!smallest(), holds: at => !!line.sent.length && line.sent[0].at <= at + 100 && !!smallest() }; // (`at`, a write's: noted a moment before its bytes are sent)
  // (For the record: what was sent and has not arrived, and what waits for an answer or for a connection.)
  const onTheWay = () => `${Math.round(line.out / 1024)} KB on the way, ${main.busy} large write(s) sent, ${waiters.filter(w => !w.on).length} of ${waiters.length} question(s) not sent yet`;
  let lastSmall = null;
  const smallest = () => {
    let best = null;
    for (const [id, x] of reads) if (x.s === "HELD" && (!best || (x.said?.bytes ?? 1e9) < best.n)) best = { id, n: x.said?.bytes ?? 1e9 };
    // (A new connection, and what was held is being read again: the last one.)
    return (lastSmall = best?.id ?? lastSmall);
  };
  const bytesOf = frames => frames.reduce((n, f) => n + (f.byteLength ?? f.length ?? 0), 0);
  function onTheLine(frames) {
    const n = bytesOf(frames);
    line.out += n;
    line.sent.push({ at: performance.now(), n });
    if (n > LEAST / 4) gauge();
  }
  // (What was sent before `at` has arrived.)
  function passed(at) {
    if (!line.sent.length || !(line.sent[0].at < at)) return;
    while (line.sent.length && line.sent[0].at < at) line.out -= line.sent.shift().n;
    for (const it of main.sent) if (!it.there && !line.holds(it.at)) it.there = performance.now();
    if (bounded && main.busy >= RUNS) lookLater(main.sent[0].there);
    roomAgain();
  }
  const roomFor = [];
  const roomAgain = () => {
    largeSlot.look();
    while (roomFor.length && !line.full()) roomFor.shift()();
  };
  let gauging = false;
  function gauge() {
    const id = !gauging && ws.readyState === 1 && !held() && smallest();
    if (!id) return;
    gauging = true;
    const before = line.out;
    const at = performance.now();
    ctx.background("node: how full the line is", ctx.optional("node: how full the line is", asked(plainGet(id), isIt(id), "how full the line is", WAIT.ask), () => null).then(a => {
      gauging = false;
      if (!a) return line.out && gauge();
      const ms = performance.now() - at;
      if (ms > QUICK) line.fits = Math.max(LEAST, Math.round((before * FILL) / ms));
      else if (before >= line.fits / 2) line.fits = Math.min(line.fits * 2, 32 * 1024 * 1024);
      roomAgain();
      if (line.out > LEAST / 4) gauge();
    }));
  }
  // WHETHER THE NODE ANSWERS (onlyabrak, 2027-01-02: a node that had stopped answering, and a page that stood at "Reading the file
  // 0%" and went on asking it: 455 looks for a write, each thing again after every wait). `standing()`: { s, ms it has been so, tries }
  //   "ok"      it answers, or nothing is asked of it
  //   "slow"    something has waited QUIET, and nothing at all was heard from it meanwhile
  //   "silent"  nor did it answer, in SURELY, what it can answer by itself: a contract this page reads from it (one question
  //             open may be for the network, and quiet for that long)
  //   "lost"    its connection closed, and is not open again
  // SILENT, NOTHING MORE IS HANDED TO IT (`held`): every question waits here with its own clock, and one given up is never sent.
  // (Sent, they stood in its queue, and it did them all as it came back: 323 questions and 5 MB in 80 s, on a new account.) One
  // is asked of it every AGAIN_MS; the first word heard, whatever it is, and what still waits goes (`craftworks:node-standing`).
  const QUIET = 10000;
  const SURELY = 5000;
  let heardAt = performance.now();
  let stands = { s: "ok", at: performance.now() };
  let asks = { at: 0, n: 0 };
  const held = () => stands.s === "silent";
  const howNode = () => ({ s: stands.s, ms: Math.round(performance.now() - (stands.s === "ok" ? stands.at : Math.min(stands.at, heardAt))), tries: asks.n });
  const stand = s => {
    if (s === stands.s) return;
    ctx.log("node", { what: s === "ok" ? `it answers again, after ${Math.round(howNode().ms / 1000)} s` : { slow: "nothing heard from it for a while: asked whether it is there", silent: "it does not answer: nothing more is asked of it until it does", lost: "its connection is closed" }[s] });
    stands = { s, at: performance.now() };
    dispatchEvent(new CustomEvent("craftworks:node-standing", { detail: howNode() }));
  };
  // (`whenAnswers()`: when it does, at once where nothing says it does not.)
  const whenAnswers = () => {
    const no = () => ["silent", "lost"].includes(stands.s);
    return new Promise(r => {
      if (!no()) return r();
      const on = () => no() || (removeEventListener("craftworks:node-standing", on), r());
      addEventListener("craftworks:node-standing", on);
    });
  };
  const handOver = () => {
    // (THE SMALL ONES FIRST: what a page shows and what a tap waits for. Then the large ones, as there is room: all at once they filled the new
    // connection as they had the last one.)
    const due = waiters.filter(w => !w.side && w.on !== ws);
    const large = [];
    for (const w of [...waiters]) if (w.side || w.on !== ws) bytesOf(w.frames ?? []) > LARGE ? large.push(w) : sendOn(w);
    ctx.background("node: large writes again", (async () => {
      for (const w of large) {
        if (line.full()) await new Promise(r => roomFor.push(r));
        if (waiters.includes(w)) sendOn(w);
        await up;
      }
    })());
    return due.length;
  };
  function answering() {
    heardAt = performance.now();
    if (stands.s === "ok" || stands.s === "lost") return;
    stand("ok");
    asks = { at: 0, n: 0 };
    handOver();
  }
  const areYouThere = () => {
    const one = [...reads].find(([, x]) => x.s === "HELD")?.[0];
    // (Nothing held: the oldest small question that waits, again. Never nothing, or a silent node is never heard again.)
    const small = w => !w.side && w.frames?.reduce((n, f) => n + (f.byteLength ?? 0), 0) <= LARGE;
    const frames = one ? plainGet(one) : (waiters.find(small)?.frames ?? []);
    if (ws.readyState === 1) for (const f of frames) ws.send(f);
    asks = { at: performance.now(), n: asks.n + 1, sure: !!one };
  };
  // (Looked at while something waits, or it is not known to answer: no clock on a quiet page.)
  let looking = null;
  const lookAfter = () => {
    if (looking) return;
    looking = setTimeout(() => ((looking = null), look(), (waiters.length || stands.s !== "ok") && lookAfter()), 1000);
    looking.unref?.(); // (a test outside a browser ends without it)
  };
  const look = () => {
    const now = performance.now();
    const waited = waiters.reduce((ms, w) => Math.max(ms, now - w.at), 0);
    if (stands.s === "ok" && waited > QUIET && now - heardAt > QUIET) (stand("slow"), areYouThere());
    // (Nothing read from it yet, so nothing to ask: as long as a question for the network may take.)
    else if (stands.s === "slow" && now - asks.at > (asks.sure ? SURELY : WAIT.ask)) stand("silent");
    else if (stands.s === "silent" && now - asks.at > AGAIN_MS) areYouThere();
  };
  const listen = f => listeners.push(f);
  ws = await open();
  watch(ws);
  up = Promise.resolve(ws);
  ctx.log("connected", { what: url });

  // THE WAITS — one policy for every read here: `ask`, an answer a page needs now (a block, a piece, a tail it reads);
  // `answer`, an answer that will be KEPT (a table's place noted, a bag made — "not there" on a real network takes a
  // minute or more, and silence is never kept); `show`, how long a page waits on what it can show without (another
  // writer's feed, a place in a list) before showing what it has, the rest merged as it comes; `hint`, a fact that only
  // spares work (a space's writers bag), never waited on longer.
  // `save`: a write's answer comes from the end of a chain of nodes, and a silent one there costs the node 15 s and then
  // 60 s before it answers "kept" (freenet 0.2.160 and 1.0.0, 12-29: 75.1 s). Given up at 60 s, a write that was kept read as failed.
  const WAIT = { hint: 1500, show: 5000, ask: 30000, save: 90000, answer: 120000, own: 8000 };
  // WITHIN a wait (one of `WAIT`'s): `p`'s value, or `dflt` once `ms` passed first — `p` itself goes on (what comes
  // later is the caller's to merge). The one race against a wait.
  const within = (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]);
  // Send frames and wait for the first answer `match` accepts. Never silent: a timeout is a `transient` fault with its
  // reason (`ms`, and whether the node was being reconnected to). `ms`: WAIT.ask unless said.
  // `signal` (an AbortSignal): no longer wanted — taken off the list at once (a race won by another: its losers), a
  // `cancelled` fault.
  // WAITS RECORDED (owner 10-12: "those long waits also need to be recorded, so we know what stalls, what blocks and
  // what can be optimized"): every question's time to its answer, by what it was (its label with ids taken out) —
  // how many, how many SLOW (over SLOW_MS), the longest, the total, how many never answered. The visit report carries
  // the worst (`waits()`); never content.
  const SLOW_MS = 3000;
  const LOG_MS = 10000;
  const stats = new Map();
  // (An id is hex, or a contract's in base58; both taken out.)
  const label = what => String(what).replace(/[0-9a-f]{8,}|[1-9A-HJ-NP-Za-km-z]{32,}/gi, "…").replace(/\d{2,}/g, "#").slice(0, 60);
  // HOW FAST THE NODE ANSWERS, all of it (12-25): every answer counted by how long it took — up to each of LAT's ms, and
  // over the last — so two releases, or two freenet versions, are compared by their share of slow answers.
  const LAT = [100, 300, 1000, 3000, 10000, 30000];
  const lat = Array(LAT.length + 1).fill(0);
  let unanswered = 0;
  let large = 0; // writes over LARGE sent (each carries its contract's code)
  // WHAT THE NODE REFUSED, by its words and the question that heard it. A refusal often names nobody (0.2.180's large
  // writes, a delegate's full queue): counted here, where it arrives, however the question it reached took it.
  const refused = new Map();
  const noteRefused = (said, what) => {
    // (The core's own shape around a refusal's words and code taken off.)
    const plain = String(said ?? "no reason given").replace(/^Refused \{ said: "(.*?)", code: "(\w+)".*$/s, "$1 ($2)");
    const k = `${label(plain)} | ${label(what)}`;
    if (refused.size < 40 || refused.has(k)) refused.set(k, (refused.get(k) ?? 0) + 1);
  };
  const note = (what, ms, timedOut = false) => {
    const k = label(what);
    const x = stats.get(k) ?? { n: 0, slow: 0, max: 0, total: 0, timeouts: 0 };
    x.n += 1;
    x.total += ms;
    x.max = Math.max(x.max, ms);
    if (ms >= SLOW_MS) x.slow += 1;
    if (timedOut) x.timeouts += 1;
    stats.set(k, x);
    // A SLOW ANSWER SAID AS IT HAPPENS (owner 10-25: "put more log, don't assume"): what waited, and how long — the
    // trace names every wait over LOG_MS, not only the totals the visit report carries.
    if (!timedOut && ms >= LOG_MS) ctx.log("slow answer", { what: `${what}: answered after ${(ms / 1000).toFixed(1)} s` });
  };
  const waits = (top = 8) =>
    [...stats]
      .filter(([, x]) => x.slow || x.timeouts)
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, top)
      .map(([what, x]) => ({ what, ...x, total: Math.round(x.total), max: Math.round(x.max) }));
  const answered = ms => (lat[LAT.findIndex(x => ms <= x) >= 0 ? LAT.findIndex(x => ms <= x) : LAT.length] += 1);
  // The node's part of a visit report: answers by how long they took, never answered, refused, and what waits now.
  const answers = () => ({
    lat: [...lat],
    unanswered,
    large,
    refused: Object.fromEntries([...refused].sort((a, b) => b[1] - a[1]).slice(0, 8)),
    open: inFlight().slice(0, 3).map(w => ({ what: label(w.what), ms: w.ms })),
  });
  const asked = (frames, match, what, ms, signal, side = null, gone = null) =>
    new Promise((resolve, reject) => {
      const w = { match, what, frames, side, gone, at: performance.now(), resolve: v => (clearTimeout(t), answered(performance.now() - w.at), note(what, performance.now() - w.at), resolve(v)) };
      // Timed out: no longer waited for — taken off the list (left on it, it would match a late answer meant for
      // another, and count as in flight for ever: `idle` would never come).
      const t = setTimeout(() => {
        const i = waiters.indexOf(w);
        if (i >= 0) waiters.splice(i, 1);
        if (!w.side) late.push(match), late.length > 200 && late.shift();
        unanswered += 1;
        note(what, ms, true);
        reject(new Fault("transient", what, { message: `${what}: no answer from the node in ${ms / 1000} s${lost ? " (reconnecting to it)" : ""}`, d: { ms, reconnecting: lost } }));
      }, ms);
      waiters.push(w);
      signal?.addEventListener("abort", () => {
        clearTimeout(t);
        const i = waiters.indexOf(w);
        if (i >= 0) waiters.splice(i, 1);
        reject(new Fault("cancelled", what, { message: `${what}: no longer wanted` }));
      });
      sendOn(w);
    });

  // GETS AT ONCE, capped — ONE limit for every get any package makes (files' pieces, tables' blocks): racing asks many
  // together, and past what the node answers they come back refused or late (measured 2026-10-06: a file read with
  // ~144 gets in flight left 294 of 433 pieces unanswered; capped at 32, 68). `slot(f, { urgent })`: f run when a place
  // is free. URGENT (what a page needs NOW: the fragment playback reaches next) goes first and may use every place;
  // the rest (prefetch, keeping) at most half — so what is needed never waits behind a queue of what is merely wanted.
  // `wanted()`: asked as its turn comes; no longer (a race already won), it gives its turn up unsent.
  // THE URGENT IN TURNS (`of`: what each is for, a table or a file): a free place goes to the one with the fewest under way,
  // of those the one that waited longest. (12-30: a tree's few blocks are asked for level by level, and each level stood
  // behind the hundred of another table asked for just before.)
  // (`max(urgent)`, `maxBackground()`: how many now.)
  const places = (kind, max, maxBackground) => {
    let running = 0;
    let background = 0;
    const urgentQ = [];
    const backgroundQ = [];
    const can = urgent => running < max(urgent, running) && (urgent || (!urgentQ.length && background < maxBackground()));
    const take = urgent => (running++, urgent || background++);
    const under = new Map(); // `of` → how many of it are under way
    const next = () => urgentQ.splice(urgentQ.reduce((a, w, i) => ((under.get(w.of) ?? 0) < (under.get(urgentQ[a].of) ?? 0) ? i : a), 0), 1)[0];
    const begun = of => under.set(of, (under.get(of) ?? 0) + 1);
    const over = of => (under.get(of) > 1 ? under.set(of, under.get(of) - 1) : under.delete(of));
    const grant = () => {
      while (urgentQ.length && can(true)) {
        const w = next();
        (take(true), begun(w.of), w());
      }
      while (backgroundQ.length && can(false)) (take(false), begun(backgroundQ[0].of), backgroundQ.shift()());
    };
    const place = async (f, { urgent = false, wanted = () => true, moved = null, of = "" } = {}) => {
      if (can(urgent) && !(urgent ? urgentQ : backgroundQ).length) (take(urgent), begun(of));
      else {
        // QUEUED behind the cap: how long, recorded as its own wait (what blocks, not what the node is slow at).
        const q0 = performance.now();
        // (`moved(up)`: given what puts it among the urgent ones, should somebody come to need it now.)
        await new Promise(r => {
          r.of = of;
          (urgent ? urgentQ : backgroundQ).push(r); // `grant` took the place for it
          if (!urgent)
            moved?.(() => {
              const i = backgroundQ.indexOf(r);
              if (i < 0) return;
              backgroundQ.splice(i, 1);
              urgent = true;
              urgentQ.push(r);
              grant();
            });
        });
        note(`queued for a ${kind} (${urgent ? "urgent" : "background"})`, performance.now() - q0);
      }
      try {
        return wanted() ? await f() : undefined;
      } finally {
        running--;
        over(of);
        if (!urgent) background--;
        grant();
      }
    };
    place.look = grant; // (what `max` goes by has changed)
    return place;
  };
  const slot = places("get", () => 32, () => 16);

  // LARGE WRITES AT ONCE, capped (12-25): since 0.2.180 freenet runs 4 of one connection's PUTs over 64 KiB at a time
  // (state, contract code and params together: every file piece and every table's first PUT), queues 64 and refuses the
  // rest — a refusal that names nobody (`client_put_admission.rs`). It went to the first question waiting, so a write
  // that landed read as refused and the one refused was waited on for its whole 60 s (k104-saved; a 12 MB
  // upload, 72 pieces at once: 62 s, a post saved meanwhile 60 s). So never more than the node queues, and the page's own queue has no
  // clock: a question's wait starts when it is sent. `bulk` (a file's pieces) leaves places for a save made meanwhile,
  // which goes first. `last` (the lifecycle journal's: nobody waits for it): two at a time (8 where the node has no bound), behind everything — the node
  // runs 4 of a connection's in the order they came, so one handed over is already ahead of the person's next save (12-29, live:
  // the journal's were 80 of a visit's 148 waits, and a silent peer holds each of the 4 places for up to 75 s).
  const LARGE = 64 * 1024;
  // (12-29) NO MORE THAN IT RUNS, 4 on each of the three connections (and the one that tells whether it has that bound at all): what is queued in the node is not stored yet, and its
  // time to answer runs all the same: with 32 handed over and a silent node taking 75 s of each place, writes were given up
  // that the node had not begun (k167 on 1.0.0). Here in the page's queue the person's own go first, and no clock runs.
  // (12-30) And while none is `stuck` only the main connection's (`atOnce`), `largeSlot.look` asking again when one may be.
  // (And none while the line is full: `line`; the next once the last is sent, so that its bytes count.)
  let handed = 0;
  const largeSlot = places("large write", (urgent, running) => (line.full() || running > handed ? 0 : bounded ? atOnce(urgent) : 32), () => (!bounded ? 24 : atOnce(false) - (stuck() ? 3 : 0)));
  const lastSlot = places("write nobody waits for", () => (bounded ? 2 : 8), () => (bounded ? 2 : 8));
  const ask = (frames, match, what, ms = WAIT.ask, signal = null, { bulk = false, last = false, own = null, quiet = false, moved = null, block = false, begun = null } = {}) => {
    let sent = null;
    const out = new Promise(r => (sent = r));
    let on = null; // (the side connection it went over, and when)
    let since = 0;
    const send = side => ((on = side), (since = performance.now()), begun?.(), sent(), asked(frames, match, what, ms, signal, side, onSent));
    let onSent = null;
    let free = null; // (gone on with, on a node without the bound: its place is given back, the node keeps no place for it)
    const freed = new Promise(r => (free = r));
    const goOn = answer => (own ? goneOn(own, what, frames, out, answer, () => (bounded || free(), !quiet), found => alive(on, since, found && own), () => since) : answer);
    if (frames.reduce((n, f) => n + (f.byteLength ?? 0), 0) <= LARGE) return goOn(send());
    large += 1;
    const answer = new Promise(give => {
      const placed = () => {
        let on = false;
        const gone = () => on || ((on = true), (handed += 1), largeSlot.look());
        onSent = gone;
        setTimeout(gone, 200); // (waiting for a connection: the others need not)
        const a = onLeastBusy(send, block);
        give(a);
        return Promise.race([Promise.allSettled([a]), freed]).finally(() => (on ? (handed -= 1) : (on = true)));
      };
      ctx.background("node: a large write", last ? lastSlot(() => largeSlot(placed)) : largeSlot(placed, { urgent: !bulk, moved }));
    });
    return goOn(answer);
  };

  // GONE ON WITH BEFORE ITS ANSWER (`own`: the contract a PUT makes, hex; 12-29): the node holds a write in milliseconds and
  // answers when the last of a chain of nodes has, up to 75 s later where one is silent. So a write not answered WAIT.own after
  // it was SENT is looked for on this node, and found there it is answered `{ kind: "put", onItsWay: true }`: it holds here, and
  // that no other node has said so yet is TOLD (`onItsWay`: `sending` asks again until one has; not with `quiet`). Its place among the large
  // writes stays taken until the real answer on a node that has it in hand as long (1.0.0), and is given back on one without that bound. (Asked too soon the question goes out to the
  // network and waits there itself: so WAIT.own first, and never waited on longer than OWN_ASK_MS.)
  const OWN_ASK_MS = 4000;
  const onWay = [];
  // (The answer to a GET of it, whatever read takes it in: a table open here answers with its view, a block with its table's.)
  const isIt = id => x => x.kind !== "changed" && (x.id === id || x.block === id);
  const goneOn = (own, what, frames, out, answer, free, alive, sentAt) => {
    const over = Promise.allSettled([answer]);
    const here = out.then(async () => {
      while ((await within(over, WAIT.own, "late")) === "late") {
        // (Still on its way there: not looked for yet.)
        if (line.holds(sentAt())) continue;
        const a = await ctx.optional("node: is it here", asked(plainGet(own), isIt(own), "looking for a write on this node", OWN_ASK_MS), () => null);
        if (!a || a.kind === "get-failed") {
          alive(false);
          continue;
        }
        alive(true);
        letGo(own);
        if ((await within(over, 0, "late")) !== "late") break;
        notThere.delete(own); // (as an answered one: what was looked for before it was put is there now)
        ctx.log("write on its way", { what: `${what}: on this node, no other has said so yet: gone on with` });
        if (free()) for (const f of onWay) f({ id: own, what, frames, answer });
        return { kind: "put", onItsWay: true };
      }
      return answer;
    });
    return Promise.race([answer, here]);
  };

  // HELD WHILE `f` RUNS (12-30): contracts `ids` (hex, HOLD at most) read and FOLLOWED over a connection of their own, closed as `f` ends. A 1.0.0 node
  // with 8,192 contracts nobody follows deletes the next one as it comes, within milliseconds: what must be on this node a moment
  // longer, for its copy, is followed that long. (It has no unfollowing but the connection's end, and takes 500 a connection.)
  // → how many came. The rest: not found, or no answer.
  const HOLD = 400;
  async function holding(ids, what, f) {
    const side = { ws: null, up: null };
    side.up = open(side).then(s => (side.ws = s));
    try {
      const came = await Promise.all(ids.map(id => ctx.optional("node: held a moment", slot(() => asked(core.frames_follow(bytes(id))[1], isIt(id), what, WAIT.ask, null, side)), () => null).then(a => (letGo(id), !!a && a.kind !== "get-failed"))));
      const n = came.filter(Boolean).length;
      if (n) await f(n);
      return n;
    } finally {
      side.ws?.close();
    }
  }

  // IDLE: nothing asked of the node for WAIT.hint (the one wait policy's) — what BACKGROUND work waits for before each
  // step (unread counts, upkeep, keeping), so a page's own reads never queue behind it.
  // At most `cap` (10-07, measured on Wren's page on B: never 1.5 s with nothing asked — upkeep never started, so its node
  // never learned which spaces to keep): background work then goes ahead, and says so.
  const idle = (quiet = WAIT.hint, cap = 30000) =>
    new Promise(resolve => {
      const t0 = performance.now();
      let since = waiters.length ? 0 : performance.now();
      const check = () => {
        if (waiters.length) since = 0;
        else if (!since) since = performance.now();
        else if (performance.now() - since >= quiet) return resolve();
        // (Not while it is silent: nothing would reach it.)
        if (performance.now() - t0 >= cap && !held()) {
          ctx.log("node", { what: `never idle for ${Math.round(cap / 1000)} s (${waiters.length} asked, the oldest ${inFlight()[0]?.what ?? "?"}): background work goes ahead` });
          return resolve();
        }
        setTimeout(check, 100);
      };
      check();
    });

  // ASKED ONLY FOR WHAT IS THERE (onlyabrak, 12-30: "asking for things that have been created only"; a page left open an hour had
  // asked 149 addresses 2,988 times and got "not there" each time, 21 of them about a hundred times): an answer "not there"
  // is remembered, each one longer than the last — 30 s, 1, 2, 4 … 30 min — and what may be made any time (`standing`) is
  // looked for as rarely, once nothing else is asked, nobody waiting for it.
  const RARELY = (n, first = 30e3, most = 30 * 60e3) => Math.min(first * 2 ** Math.max(n, 0), most);
  const lately = (at, ms) => Date.now() - at < ms;

  // THE DOOR (FOUNDATION §2 R6): every contract that can change is read here, ONCE, and then FOLLOWED — the first GET
  // subscribes, the node pushes each change, the core keeps the copy (`held_state`, a tail's view). Its read state, per
  // contract: UNKNOWN (not asked, or silent) → ASKED → HELD; ABSENT (the node answered not found); STALE (the
  // connection was lost: what it followed may have moved). A read of a HELD contract answers `{ held: true }` with no
  // GET — whatever the caller calls the read. ABSENT is asked again only here, on the one backoff (5 s, each
  // three times the last, to 15 min), and only while someone follows it (`onContract`). Every GET is said in the trace with its reason (`first`,
  // `stale`, `absent again`): a page's reads are counted where they are made.
  //   contract(hexId, what, { frames, match, ms }) → `{ held: true }` | the node's answer (`get-failed`: absent)
  //   onContract(hexId, fn)   fn(said) on each push, and when an absent one appears
  //   changed(hexId)          this page wrote it: read again on the next ask (its own write's answer is not a push)
  // A GET that does not follow (an immutable contract's; a changing one read past the follow budget): its frames.
  const plainGet = idHex => core.frames_get(bytes(idHex))[1];
  const reads = new Map(); // hexId → { s, p, said, n, at, fns, timer, frames, match, what, followed }
  const AGAIN = n => Math.min(5000 * 3 ** n, 900000);
  // (`seldom`: read again and again by whoever shows it, and most likely never made — asked again after 10 min, then twice that, to 2 h.)
  // (NO ANSWER is not "not there", nor is it for what is KNOWN TO EXIST (`made`: the key log and the card of a person whose id is
  // held) — the node has not found it yet, and a name waits for it: 5 s doubling to 5 min, and for that to 30 min.)
  const askAgainAfter = r => (r.made && !r.silent ? RARELY(r.n, 5000) : r.silent ? RARELY(r.n, 5000, 300e3) : r.seldom ? RARELY(r.n, 600e3, 2 * 3600e3) : AGAIN(r.n));
  // THE FOLLOW BUDGET (10-24): the node lets one connection follow at most 500 contracts, and has no unsubscribe — past
  // it every subscription is refused, the page's own included (fx, measured: 150–635 refused a minute). Followed BY
  // INTENT: what a member reads (its account's, its spaces') is followed; what is read from OUTSIDE (Discover, a public
  // space one is not in) is READ — fetched without following, kept, read again on the next ask after FRESH — and never
  // spends the budget (fx: a Discover over hundreds of public spaces had spent it, and a newcomer's join was never
  // pushed to the space's owner). Past FOLLOW_BUDGET even a member's read is READ. A new connection, a new budget.
  const FOLLOW_BUDGET = 400;
  const FRESH = 60e3;
  let following = 0;
  const isAbsent = said => said.kind === "get-failed";
  function contract(hexId, what, { frames, match, ms = WAIT.ask, follow: wanted = true, seldom = false, made = false }) {
    let r = reads.get(hexId);
    if (!r) reads.set(hexId, (r = { s: "UNKNOWN", n: 0, fns: new Set() }));
    Object.assign(r, { frames, match, what, seldom, made });
    if (r.s === "HELD") return Promise.resolve({ held: true });
    // (READ, not followed: fresh enough answers from the copy — unless a reader now wants it FOLLOWED and the budget
    // allows: then read again, following.)
    const upgrade = r.s === "READ" && wanted && following < FOLLOW_BUDGET;
    if (r.s === "READ" && !upgrade && Date.now() - r.at < FRESH) return Promise.resolve({ held: true });
    if (r.s === "ASKED") return r.p;
    if (r.s === "ABSENT" && Date.now() - r.at < askAgainAfter(r)) return Promise.resolve(r.said);
    const why = r.s === "UNKNOWN" ? (r.silent ? "not answered, asked again" : "first") : r.s === "STALE" ? "stale" : upgrade ? "followed now" : r.s === "READ" ? "not followed, read again" : "absent again";
    r.n = r.s === "ABSENT" || r.silent ? r.n + 1 : 0;
    r.s = "ASKED";
    r.gets = (r.gets ?? 0) + 1;
    // (Followed while the budget lasts — a subscription asked is spent, answered or not.)
    // (FOLLOWED BY INTENT: a reader from OUTSIDE — Discover, a public space one is not in — never asks it; a member's
    // read does, while the budget lasts.)
    const follow = r.followed || (wanted && following < FOLLOW_BUDGET);
    if (follow && !r.followed) (r.followed = true), (following += 1);
    if (why !== "first") ctx.log("read", { what: `${what} (${why})` });
    r.p = ask(follow ? frames() : plainGet(hexId), match, what, ms).then(
      said => {
        r.said = said;
        r.at = Date.now();
        r.silent = false;
        r.s = isAbsent(said) ? "ABSENT" : follow ? "HELD" : "READ";
        if (r.s === "ABSENT" && r.fns.size) again(hexId);
        return said;
      },
      // UNANSWERED (the node silent past the read's wait): UNKNOWN — never "not there" — and, followed, asked again on
      // the same backoff as ABSENT (G2c 3c/3d.5: a writer's catalog found late and unanswered once was never asked
      // again — its listed feeds never opened, nothing said).
      e => ((r.s = "UNKNOWN"), (r.silent = true), r.fns.size && again(hexId), Promise.reject(e)),
    );
    return r.p;
  }
  const askedAgain = r => r.s === "ABSENT" || (r.s === "UNKNOWN" && r.silent);
  // ABSENT (or UNANSWERED) and followed: asked again on the backoff until it appears (then its followers are told), or
  // nobody follows.
  function again(hexId) {
    const r = reads.get(hexId);
    if (!r || r.timer) return;
    r.timer = setTimeout(async () => {
      r.timer = null;
      if (!r.fns.size || !askedAgain(r)) return;
      const said = await ctx.optional("node: contract again", contract(hexId, r.what, r), () => null);
      if (said && !isAbsent(said)) for (const f of r.fns) f(said);
    }, askAgainAfter(r));
  }
  function onContract(hexId, fn) {
    let r = reads.get(hexId);
    if (!r) reads.set(hexId, (r = { s: "UNKNOWN", n: 0, fns: new Set() }));
    r.fns.add(fn);
    if (askedAgain(r)) again(hexId);
    return () => r.fns.delete(fn);
  }
  // (Its copy dropped too: the core's steps then want it read, and the door reads it — never a step on the old state.)
  // DATA CHANGED (FOUNDATION §3 `view`): one signal for every view — a followed contract pushed, or this page wrote
  // one — at most once per 150 ms (`craftworks:data`).
  let dataT = null;
  const dataChanged = () => (dataT ??= setTimeout(() => ((dataT = null), dispatchEvent(new CustomEvent("craftworks:data"))), 150));
  const changed = hexId => {
    dataChanged();
    core.take_got(hexId);
    const r = reads.get(hexId);
    if (r && r.s !== "ASKED") r.s = "STALE";
  };
  // READ AGAIN by this page and found changed: its followers told, as by a push.
  const tellFollowers = hexId => {
    for (const f of reads.get(hexId)?.fns ?? []) f({ kind: "changed", id: hexId });
    dataChanged();
  };
  // A PUSH: the core holds the new state (a tail's view, or `held_state`); the contract is HELD, its followers told.
  listen(said => {
    const hexId = said.kind === "changed" ? said.id : said.kind?.startsWith("tail") ? said.id : null;
    const r = hexId && reads.get(hexId);
    if (!r) return;
    if (r.s !== "ASKED") r.s = "HELD";
    for (const f of r.fns) f(said);
    dataChanged();
  });
  // The connection lost and back: its subscriptions were the old socket's, and what was followed may have moved — each
  // HELD contract read again ONCE (followed again), its answer handed on as a push is (its tables, bags, followers
  // take it). No page reload (10-15).
  addEventListener("craftworks:node-back", () => {
    // (A new connection: a new follow budget — what was followed is followed again first.)
    following = 0;
    for (const [, r] of reads) r.followed = false;
    const back = [...reads].filter(([, r]) => r.s === "HELD");
    for (const [, r] of back) r.s = "STALE";
    if (back.length) ctx.log("read", { what: `the node is back: ${back.length} followed contract(s) read again once` });
    for (const [hexId, r] of back)
      // (In the GETs' places, those a page needs now before them: each answer brings the whole contract, and hundreds at once filled the way down.)
      ctx.background("node: follow again", slot(() => contract(hexId, r.what, r), { of: "followed" }).then(said => {
        if (said?.held || isAbsent(said)) return;
        for (const f of listeners) f(said);
      }));
  });

  // READ a contract (its 32-byte id) so the core holds its state (`held_state`): true when the node has it. Through the
  // door: read once, then followed. `absent: true`: a contract the node does not have is marked "read, not there"
  // (`core.not_there`), so the core's steps tell it from "not read yet".
  // ONE GET of an IMMUTABLE contract (a tree block, a file's piece) — the one door: ONE request per id however many ask
  // at once, through the one cap on gets (`slot`); a "not there" remembered `forget` ms, or `forget(n)` ms after the n-th
  // (nothing looked up twice that is known not to be there — a wait that ran out is not remembered; put from here, it is there). `match`: which answer is its (default: its id's).
  // `wanted()`: still needed as its turn comes (a tree block's race may be won by then); needed by none who asked, it is
  // not sent, and answers as one not answered. Asked URGENT while it waits its turn, it goes among the urgent ones.
  // `begun()`: told as it is SENT (at once where it is on its way already): a wait for the answer starts there, not in the queue.
  const oneGets = new Map(); // id → { p, asks: [wanted], up, dropped }
  function get(idHex, what, { match = null, forget = 0, urgent = false, wanted = () => true, begun = null } = {}) {
    const no = notThere.get(idHex);
    if (no && lately(no.at, typeof forget === "function" ? forget(no.n) : forget)) return Promise.resolve({ kind: "get-failed", id: idHex });
    const had = oneGets.get(idHex);
    // (Joined: sent if any of them still needs it.)
    if (had && !had.dropped) {
      had.asks.push(wanted);
      if (urgent) had.up?.();
      had.sent ? begun?.() : begun && had.begun.push(begun);
      return had.p;
    }
    const e = { asks: [wanted], begun: begun ? [begun] : [], sent: false, up: null, dropped: false, p: null };
    const toldSent = () => ((e.sent = true), e.begun.forEach(f => f()));
    const send = () => (toldSent(), ask)(plainGet(idHex), match ?? (x => (x.kind === "got" || x.kind === "get-failed") && x.id === idHex), what, WAIT.ask);
    const still = () => e.asks.some(w => w()) || ((e.dropped = true), false);
    e.p = ctx
      .optional("node: get", slot(send, { urgent, of: what, wanted: still, moved: up => (e.up = up) }), () => null)
      .then(a => a ?? { kind: "get-failed", id: idHex, waited: true })
      .then(a => (a.kind !== "get-failed" ? notThere.delete(idHex) : a.waited || notThere.set(idHex, { at: Date.now(), n: (notThere.get(idHex)?.n ?? 0) + 1 }), a))
      .finally(() => oneGets.get(idHex) === e && oneGets.delete(idHex));
    oneGets.set(idHex, e);
    return e.p;
  }

  // HOW A CONTRACT IS MADE, asked with its state (`copies`: for whoever PUTs it with no page open): whether it came; the
  // core keeps it until it is told (`frames_copies_made`).
  const whole = (idHex, what) =>
    ctx
      .optional("node: whole", slot(() => ask(core.frames_get_whole(bytes(idHex)), isIt(idHex), what, WAIT.ask)), () => ({ kind: "get-failed" }))
      .then(a => (letGo(idHex), a.kind !== "get-failed"));

  // A GET MADE FOR THE NODE ALONE (its delegate's, `identity`): its state let go here, unless this page reads the
  // contract too — a little later, whoever joined the same GET having taken it.
  const letGo = idHex => void setTimeout(() => !reads.has(idHex) && core.take_got(idHex), 5000);

  // VERSIONED COPIES — THE READ RULE, the page's one door (FOUNDATION §2 "VERSIONED COPIES"; `data::behind` in the core,
  // the node's `versioned::want` the same rule): tail `idHex` held here below a step `named` some record names — its
  // COPY V(id, named) read (a plain GET: never held, so the network answers, never this node's stale copy) and, got,
  // taken into the tail here and UPDATEd on this page's node (merged there by the tail's contract, its subscribers told:
  // its delegate too). Not there: asked again on the one backoff (5 s doubling), `TRIES` times, then said and let go (after that asked once at a time) —
  // freenet's own heal (its summary heartbeat) is then what is left. Evidence-driven only: nothing behind, nothing asked.
  const wantedCopies = new Map(); // tail id hex (a set's: `id|element`) → { named, n, timer }
  // A COPY LET GO (not there after its asks): not asked again for `COPY_GONE_MS` — a step nobody had made when it was
  // asked may be made later; evidence that stands (a writers check every 20 s) would otherwise ask it on a loop, each
  // ask a network search (the node's `versioned::GONE_FOR`, 8 wake-ups). Let go again, twice as long, to 2 h.
  const goneCopies = new Map(); // `key@named` → { at, n }: when let go, how often
  const COPY_TRIES = 4;
  const COPY_GONE_MS = 8 * 60000;
  // A COPY TAKEN (a copy read's, a standing wait's): this page's node's copy UPDATEd with it, and its listeners and
  // followers told as a push tells them.
  async function tookCopy(key, label, frames) {
    ctx.log("read", { what: `${label}: read from its copy — its node's copy updated` });
    dataChanged();
    const idHex = key.split("|")[0];
    // (ITS FOLLOWERS TOLD, as a push tells them — the core holds the new state: live k90 #4 on 120de5a, B's page took
    // A's catalog's next step from its copy at 09:48:40 and its tables waiting on that catalog heard nothing until
    // 09:54:34.)
    // A tail's view — what a push carries — to every listener (`storage`'s tails settle it), and its followers.
    let said = { kind: "changed", id: idHex };
    if (!key.includes("|"))
      try {
        said = JSON.parse(core.tail_view(bytes(idHex)));
      } catch {}
    for (const f of listeners) f(said);
    const r = reads.get(idHex);
    if (r) {
      if (r.s !== "ASKED") r.s = "HELD";
      for (const f of r.fns) f(said);
    }
    await ctx.optional("node: a copy's update", ask(Array.from(frames), x => x.kind === "updated" && x.key === glue.CraftworksCore.id_name(bytes(idHex)), `the copy of ${label} into its node`), () => null);
  }
  // ONE READ LOOP for a copy, tail or set: `copy` its V (hex), `take` its answer into this page's copy (→ the UPDATE's
  // frames, or null: not the version named — a miss).
  function copyRead(key, named, why, label, copy, take) {
    const w = wantedCopies.get(key);
    if (w && (typeof named !== "number" || w.named >= named)) return;
    const gone = goneCopies.get(`${key}@${named}`);
    if (gone && lately(gone.at, RARELY(gone.n - 1, COPY_GONE_MS, 2 * 3600e3))) return;
    const e = { named, n: gone ? COPY_TRIES - 1 : 0, timer: null };
    wantedCopies.set(key, e);
    ctx.log("read", { what: `${label}: held without ${why} — its copy ${copy.slice(0, 8)} read` });
    const attempt = async () => {
      if (wantedCopies.get(key) !== e) return;
      const a = await get(copy, `the copy of ${label}`);
      const frames = a.kind === "got" ? take() : null;
      if (frames) {
        wantedCopies.delete(key);
        await tookCopy(key, label, frames);
        return;
      }
      e.n += 1;
      if (e.n >= COPY_TRIES) {
        wantedCopies.delete(key);
        goneCopies.set(`${key}@${named}`, { at: Date.now(), n: (gone?.n ?? 0) + 1 });
        ctx.log("read", { what: `${label}: its copy not there after ${gone ? "one more ask" : `${e.n} asks`} — left to freenet's own heal` });
        return;
      }
      e.timer = setTimeout(() => ctx.background("node: a copy asked again", attempt()), RARELY(e.n - 1, 5000));
    };
    ctx.background("node: a copy read", attempt());
  }
  // A STANDING WAIT (G2c 3c/3d.7; the node's `versioned::want` with `standing` has a faster rule of its own,
  // `data::standing_again_ms`): a wait on a tail's NEXT step, which nobody may have made. The tail is FOLLOWED, so a step
  // made is pushed here; this is only for a push that was lost (live k90 r5 #2 on 8476bff: A listed its public acts just
  // after B's one ask, the push lost, and B was never placed by its own page). So it LOOKS RARELY (`RARELY`: at once, then
  // 30 s, 1, 2, 4 … 30 min after each "not there"), only while the node has nothing else to do (`idle`) — and soon again
  // when its writer `of` is SEEN WRITING elsewhere (`stir`, each at most every `STIR_MS`). Until 12-30 it looked every 30 s
  // for ever: a device that never writes a table that is open here has nothing to list, and was asked a hundred times an hour.
  // `stands()`: the step it waits on now (the tail's next), or null — the wait ended (what it waited for is read). ONE
  // wait a tail however many wait on it (their `stands` together: it stands while any does).
  const standingCopies = new Map(); // tail id hex → { fns, named, n, timer, of, step, stirred }
  const STIR_MS = 5 * 60e3;
  const stir = owner => {
    for (const e of standingCopies.values())
      if (e.of === owner && e.n > 1 && e.timer && !lately(e.stirred, STIR_MS)) {
        clearTimeout(e.timer);
        Object.assign(e, { n: 0, stirred: Date.now(), timer: setTimeout(e.again, 2000) });
      }
  };
  function standing(idHex, why, stands, of) {
    const had = standingCopies.get(idHex);
    if (had) return void had.fns.add(stands);
    const e = { fns: new Set([stands]), named: null, n: 0, timer: null, of, stirred: 0, again: () => ((e.timer = null), ctx.background("node: a standing wait", step())) };
    standingCopies.set(idHex, e);
    const label = `${idHex.slice(0, 8)} (a standing wait ${why})`;
    const step = async () => {
      await idle();
      if (standingCopies.get(idHex) !== e) return;
      let named = null;
      for (const f of [...e.fns]) {
        let at = null;
        try {
          at = f();
        } catch {}
        if (typeof at === "number") named = Math.max(named ?? 0, at);
        else e.fns.delete(f);
      }
      if (named === null) {
        standingCopies.delete(idHex);
        ctx.log("read", { what: `${label}: ended — nothing asked again` });
        return;
      }
      if (named !== e.named) {
        if (e.named !== null) e.n = 0;
        e.named = named;
      }
      // (Held at the step waited on already — a push, a copy: no GET; its waiters read it, and judge again next time.)
      const { copy, take } = tailCopy(idHex, named);
      if (copy) {
        if (e.n === 0) ctx.log("read", { what: `${label}: seq ${named} — its copy ${copy.slice(0, 8)} read while the wait stands` });
        const a = await get(copy, `the copy of ${label} seq ${named}`);
        const frames = a.kind === "got" ? take() : null;
        if (frames) {
          e.n = 0;
          await tookCopy(idHex, `${label} seq ${named}`, frames);
          // (Its waiters judge the step taken at once: listing what they wait for, the wait ends; else the next step.)
          return void (e.timer = setTimeout(e.again, 0));
        }
        e.n += 1;
      }
      if (standingCopies.get(idHex) === e) e.timer = setTimeout(e.again, RARELY(e.n - 1));
    };
    ctx.background("node: a standing wait", step());
  }
  // THE READ RULE for a tail (`data::behind`): its copy to read for step `named` (null: held — nothing behind), and its
  // take.
  function tailCopy(idHex, named) {
    const copy = core.versioned_wanted(bytes(idHex), named);
    return { copy, take: () => core.versioned_take(bytes(idHex), copy, named) };
  }
  function versioned(idHex, named, why, stands = null, of = null) {
    if (stands) return standing(idHex, why, stands, of);
    const { copy, take } = tailCopy(idHex, named);
    if (!copy) return;
    copyRead(idHex, named, `seq ${named} ${why}`, `${idHex.slice(0, 8)} seq ${named}`, copy, take);
  }
  // A SET's WRITE's COPIES — the page's one door for them (G2c 3c/3d.7, `account::versioned`; the node's
  // `versioned::wrote_element` too): each element a write of set `idHex` (`kind`, `params`, the `state` its PUT carries)
  // also PUT as `V(id, element)` — not waited on: a copy is for a reader behind, never for this write.
  function setCopies(idHex, kind, params, state, what) {
    // (A copy is never the write's: one that cannot be made — no state, no Sealed code — is said, and the write stands.)
    let copies = [];
    try {
      copies = Array.from(core.set_versioned_puts(bytes(idHex), kind, params, state) ?? []);
    } catch (e) {
      ctx.log("write", { what: `${what}: its copies not made (${e?.message ?? e})` });
    }
    for (const [cname, cframes] of copies)
      ctx.background("node: a set write's copy", ctx.optional("node: a set write's copy put", ask(Array.from(cframes), x => x.kind === "put" && x.key === cname, `${what}: its copy`, WAIT.save), () => null));
  }
  // A SET's or a BAG's (G2c 3c/3d.7 — `data::behind_element`, the node's `versioned::want_element`): contract `idHex`
  // (`kind`: "devices" | "writers" | "bag"; `params`: its params) as held here LACKS `element` (hex) a record names — its
  // copy V(id, element) read and, got, taken (a one-element state, merged by the set's union) and UPDATEd on this node
  // (`code`: the set's contract code — its UPDATE names it).
  function versionedElement(idHex, code, kind, params, element, why) {
    const copy = core.versioned_wanted_element(bytes(idHex), kind, params, bytes(element));
    if (!copy) return;
    copyRead(`${idHex}|${element}`, element, `${element.slice(0, 8)} ${why}`, `${idHex.slice(0, 8)} element ${element.slice(0, 8)}`, copy, () => core.versioned_take_element(code, kind, params, copy, bytes(element)));
  }

  async function read(id, what, { absent = false, ms = 30000, made = false } = {}) {
    const hexId = hex(id);
    const said = await contract(hexId, what, { frames: () => core.frames_follow(id)[1], match: s => (s.kind === "got" || s.kind === "get-failed") && s.id === hexId, ms, made });
    if (said.held) return true;
    if (said.kind !== "got" && absent) core.not_there(id);
    return said.kind === "got";
  }

  // `drop()`: close the connection as a sleep or a network change does (to see the recovery work).
  // WHAT IS IN FLIGHT now — each request's label and how long it has waited (ms): to see what a page waits on.
  const inFlight = () => waiters.map(w => ({ what: w.what, ms: Math.round(performance.now() - w.at) })).sort((a, b) => b.ms - a.ms);
  return { hex, bytes, newHex, didBytes, core, glue, ask, within, get, whole, holding, HOLD, letGo, read, versioned, stir, versionedElement, setCopies, contract, onContract, onItsWay: f => onWay.push(f), changed, tellFollowers, dataChanged, gets: () => new Map([...reads].map(([k, r]) => [k, { s: r.s, gets: r.gets ?? 0, what: r.what }])), slot, listen, url, drop: () => ws.close(), WAIT, idle, busy: () => waiters.length, standing: howNode, whenAnswers, inFlight, waits, waited: note, answers };
}
