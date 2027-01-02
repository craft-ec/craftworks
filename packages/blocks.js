// BLOCKS, a service: the ONE door for tree blocks — fetching them (raced, and rebuilt from parity when they are
// missing) and putting them. Every table's tree goes through here; nothing else asks the node for a block.
//
// A FETCH RACES (the owner's rule 11, sdk#303; the SDK engine's `race_get`): a block, and every other block of its
// sibling group once it has not come within WAIT.hint (at once, when it is answered not there): whichever comes
// first ends it — the block itself, or any k of its group, from which the core rebuilds it and keeps it only if it
// hashes to the id asked for. A slow or silent block costs that moment, and a lost one is not waited on. (All asked at
// once until 12-29: ten asked for each one read, and a node new to them, taking each in, was what the page waited for.) Each block is asked ONCE however many reads want it. A block no held node
// names a group for (a root written before root parity) is asked alone.
//
//   const blocks = await ctx.require("blocks");
//   await blocks.fetch(tailIdHex, [blockContractHex, …], "notes")   // all held, or throws
//   await blocks.put([[name, frames], …], "notes")                   // all accepted, or throws
//   await blocks.probe(contractHex, "notes")                          // on the network? (keeping counts them)
//   blocks.address(contractHex)                                        // its address as the node names it (base58)
// A contract's address as the NODE's log writes it (base58 of its 32 bytes): a failure here found there, one to one.
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const base58 = hex => {
  let n = BigInt(`0x${hex}`);
  let out = "";
  while (n > 0n) (out = B58[Number(n % 58n)] + out), (n /= 58n);
  for (let i = 0; i < hex.length && hex.slice(i, i + 2) === "00"; i += 2) out = `1${out}`;
  return out;
};
export async function start(ctx) {
  const { Fault, attempt } = await ctx.require("fault");
  const { core, glue, hex, ask, get: nodeGet, WAIT } = await ctx.require("node");
  const bytes = (await ctx.require("node")).bytes;

  // What this page did: blocks read, and how many of them were rebuilt from their group.
  const stats = { read: 0, rebuilt: 0 };

  // ONE GET PER BLOCK, through the node's one door (`node.get`): a request stays until the node answers it (the block —
  // then HELD by the core for every table — or "not there"), and every race that wants that block joins it. A block
  // the node answered "not there" is not asked again for LOST_FOR, twice that after the next, to an hour: nothing is looked up
  // over and over known not to be there.
  const LOST_FOR = 5 * 60 * 1000;
  const lostFor = n => Math.min(LOST_FOR * 2 ** (n - 1), 3600e3);
  // (`afresh`: asked again whatever was answered — a tree its writer has just named, its blocks still on their way:
  // `storage`'s `openAgain`, a few tries on a backoff. THE BLOCK ITSELF a run of them, its group once more: what is on its way
  // lands whole. 12-30: each of 7 rounds, of every new root, asked all 9 pieces of every block long lost.)
  const [AFRESH, AFRESH_GROUP] = [6, 2];
  // (THE BLOCK ITSELF FIRST: urgent, what a page waits for; its group behind it, in the places left, and only while the
  // race is on. 12-29, a visitor's Home: one queue for both, 935 gets waited in it up to 56 s, most for races won already.)
  const get = (b, what, afresh = 0, how = {}) => nodeGet(b, what, { ...how, match: x => x.block === b || (x.kind === "get-failed" && x.id === b), forget: n => (n <= afresh ? 0 : lostFor(Math.max(n - afresh, 1))) });

  // A PIECE OF A GROUP THAT GAVE NO ANSWER in its time rests: a minute, then twice as long each time, ten at most. The block itself is asked each time it is
  // wanted. (1-2, members whose node answers in 30 s and more: one block that did not come was asked for with its whole group at each of a list's
  // 7 tries, some 60 searches of 30 s each in 5 minutes, and those kept the node from what it could have answered.)
  const quiet = new Map(); // block → { at, n }
  const rests = b => quiet.has(b) && Date.now() - quiet.get(b).at < Math.min(60_000 * 2 ** (quiet.get(b).n - 1), 600_000);
  globalThis.addEventListener?.("craftworks:node-back", () => quiet.clear()); // (silent for want of a connection)
  const piece = (g, what, afresh, wanted) =>
    rests(g)
      ? Promise.resolve({ kind: "get-failed", id: g, waited: true })
      : get(g, what, afresh, { wanted }).then(a => {
          // (Given up because the race was won meanwhile: nothing is known of it.)
          if (!a?.waited) quiet.delete(g);
          else if (wanted()) quiet.set(g, { at: Date.now(), n: (quiet.get(g)?.n ?? 0) + 1 });
          return a;
        });

  // (A block LOST — neither it nor enough of its group came back — is remembered ONCE, by the door: each "not there"
  // above, for LOST_FOR. A race of it again answers at once from that; no second memory of the loss here — R4.)
  // One block, raced against its group. Resolves "direct" or "rebuilt"; rejects when neither can happen.
  // ONE RACE per table and block at a time: a walk that wants a block already raced for joins that race (a table's
  // update walks its tree again while the first walk still waits — never a second race for the same block).
  // (A TREE THAT NEEDED A GROUP ONCE does not wait again: the ids of a level are known only when the one above is read, so
  // a tree with a lost block on each level would wait WAIT.hint for every one of them, one after another — and so would a
  // save, which reads its tree first. From the first block rebuilt on, that tree's groups are asked at once.)
  const mended = new Set(); // tail
  const racing = new Map(); // `${tail}/${b}` → Promise
  function race(tail, b, what, afresh) {
    const k = `${tail}/${b}`;
    if (!racing.has(k)) racing.set(k, raceOnce(tail, b, what, afresh).finally(() => racing.delete(k)));
    return racing.get(k);
  }
  // (WHAT ONE RACE BRINGS SETTLES EVERY RACE THAT WANTED IT: races of one group start apart, and the later one's own
  // members may be the silent ones while the rest of the group is here already. 12-29, a private space with 6 of 48
  // pieces unanswered: its posts were listed when an ask gave up, after 30 s.)
  const waiting = new Map(); // member (hex) → the settles of the open races it belongs to
  const came = id => [...(waiting.get(id) ?? [])].forEach(f => f());
  // LATE, FOR THIS NODE: three times the slowest of its last blocks, from 0.4 s to WAIT.hint. On a fast one a silent
  // block's group is asked before the page it is on counts as late; on a slow one a block merely on its way is not asked
  // for ten times over. (The slowest, not the usual: a node that has some of a table answers those at once, and the rest
  // comes from the network all the same.)
  const taken = []; // ms, the last 16
  const lateAfter = () => (taken.length < 4 ? WAIT.hint : Math.min(WAIT.hint, Math.max(400, 3 * Math.max(...taken))));
  function raceOnce(tail, b, what, afresh) {
    let group = [];
    // NAMED: a group holds it — perhaps with nothing of it left to ask (every member held here already: owner 10-07,
    // such a block was declared lost, never rebuilt). Not named: asked alone.
    let named = false;
    try {
      group = Array.from(core.tail_group(bytes(tail), b));
      named = true;
    } catch {
      // No group names it: asked alone.
    }
    // (Every race recorded: how it ended — or that it has not: a page's measure.)
    const rec = { b: b.slice(0, 8), what, group: group.length, at: Math.round(performance.now()), end: null };
    races.push(rec);
    // READERS REPAIR: the block itself answered NOT THERE (not merely slow) and its group rebuilt it — this read puts it
    // back (in the background), so a table heals as it is read, as files do.
    let absent = false;
    let repaired = false;
    const repair = () => {
      if (repaired || !absent || rec.end !== "rebuilt") return;
      repaired = true;
      try {
        const p = core.tail_keep_put(bytes(tail), b);
        if (p) ctx.background("blocks: put", put([p], `repairing ${what}`).then(() => ctx.log("block repaired", { what: `${what}: block ${b.slice(0, 12)}… was not there; rebuilt from its group and put back` })));
      } catch {}
    };
    return new Promise((resolve, reject) => {
      let open = 1 + group.length;
      let answered = 0; // of its group: how many came
      let silent = 0; // of it and its group: how many the node gave no answer for (never "not there")
      let done = false;
      let asked = false; // its group
      const end = () => {
        done = true;
        for (const g of group) if (waiting.get(g)?.delete(settle) && !waiting.get(g).size) waiting.delete(g);
      };
      const settle = () => {
        if (done) return;
        let held = false;
        try {
          held = named ? core.tail_rebuild(b) : false;
        } catch {}
        if (held) {
          end();
          rec.end = "rebuilt";
          if (asked) mended.add(tail); // (not when others' answers were simply first: that tree is well)
          repair();
          resolve("rebuilt");
        } else if (open === 0) {
          end();
          rec.end = "lost";
          // In FULL — the node's address (base58) too — and its group: what can be followed in the node's log.
          ctx.log(silent ? "block not answered" : "block not found", { what: `${what}: block ${b} (node: ${base58(b)}) — ${silent ? `${silent} of ${1 + group.length} not answered; ` : ""}${named ? `its group: ${group.length} asked, ${answered} answered` : "no group names it (asked alone)"}; ${group.map(g => base58(g)).join(", ")}` });
          // (WHAT IS KNOWN, no more: 12-31, live: "not on the network" was said of pieces two other nodes had, by a page whose own node
          // answered nothing in time. This node alone was asked; it may come later.)
          reject(new Error(`${what}: block ${b.slice(0, 12)}… ${silent ? `has not come: this node did not answer in time for ${silent} of the ${1 + group.length} pieces that could give it` : `was not found by this node, nor enough of its group to rebuild it`}`));
        }
      };
      const askGroup = () => {
        clearTimeout(late);
        if (done || asked) return;
        asked = true;
        settle(); // (enough of it may be here already: brought by other races, or by an earlier read)
        if (done) return;
        for (const g of group)
          piece(g, what, afresh && AFRESH_GROUP, () => !done).then(a => {
            open--;
            if (a?.kind !== "get-failed" && a?.kind !== "tail-unreadable") (answered += 1), came(g);
            else if (!a || a.waited) silent += 1;
            settle();
          });
      };
      for (const g of group) (waiting.get(g) ?? waiting.set(g, new Set()).get(g)).add(settle);
      const late = setTimeout(askGroup, lateAfter());
      const t0 = performance.now();
      get(b, what, afresh && AFRESH, { urgent: true, wanted: () => !done }).then(a => {
        open--;
        if (a.kind !== "get-failed" && a.kind !== "tail-unreadable" && taken.push(performance.now() - t0) > 16) taken.shift();
        if (a.kind === "get-failed") a.waited ? (silent += 1) : (absent = true);
        if (done) return repair();
        // REFUSED: the node sent bytes that are not this block (the core says why) — a miss, never a win: its group
        // may still rebuild it.
        if (a.kind === "tail-unreadable") {
          ctx.log("block refused", { what: `${what}: block ${b} (node: ${base58(b)}) — ${a.said}` });
          askGroup();
          return settle();
        }
        if (a.kind !== "get-failed") {
          end();
          rec.end = "direct";
          // Forget the race: the block itself is held. Another read of the same block (two tails sharing a tree: a
          // table and its moved copy) may have forgotten it already — never a throw here, or this read waits forever.
          if (group.length)
            try {
              core.tail_rebuild(b);
            } catch {}
          resolve("direct");
          came(b);
        } else {
          askGroup();
          settle();
        }
      });
      if (mended.has(tail)) askGroup();
    });
  }

  // EVERY FETCH RECORDED (a page's measure): which table, which blocks, and who asked (the call chain) — so a tree
  // fetched more than once per version is named where it is asked.
  const calls = [];
  const races = [];
  async function fetch(tail, ids, what, { afresh = false } = {}) {
    const t0 = performance.now();
    const chain = (new Error().stack ?? "").split("\n").slice(2, 9).map(l => l.trim().replace(/^at /, "").replace(/\(?blob:[^)]*\)?/g, "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" < ");
    calls.push({ what, tail: String(tail).slice(0, 12), ids: ids.map(b => b.slice(0, 8)).join(","), at: Math.round(t0), chain });
    // Said by the read that RACES: one joining races already running (every page of a feed waiting on the same block)
    // says nothing — 10-25, one Home load: 851 fetches joined 467 races, each logged as a read of its own.
    const starts = ids.some(b => !racing.has(`${tail}/${b}`));
    const how = await Promise.all(ids.map(b => race(tail, b, `reading ${what}'s tree`, afresh)));
    if (!starts) return;
    const rebuilt = how.filter(h => h === "rebuilt").length;
    stats.read += ids.length;
    stats.rebuilt += rebuilt;
    ctx.log("tree read", {
      what: `${what}: ${ids.length} block(s), ${ids.length - rebuilt} arrived first, ${rebuilt} from their group first (rebuilt, verified)`,
      ms: Math.round(performance.now() - t0),
    });
  }

  // PUT a flush's blocks: every one accepted, or the first refusal thrown. (`last`: behind every other write; `bulk`: behind what a person waits for, until `moved` is asked; `own: false`: waited for, never gone on with; `quiet`: only this node need hold it — `node.ask`.)
  async function put(puts, what, { last = false, quiet = false, own = true, bulk = false, moved = null } = {}) {
    // (REFUSED with no reason, "operation_error", it is sent again, twice: the same block again changes nothing, and the refusal names
    // nobody, so it may be another request's. 12-30, live: two flushes of a table given up so, `node.js` lostRead.)
    const one = async (key, frames, n) => {
      const said = await ask(frames, x => (x.kind === "put" && x.key === key) || x.kind === "refused", `putting ${what}'s tree`, WAIT.save, null, { last, quiet, bulk, moved, block: true, own: !own ? null : hex(glue.CraftworksCore.id_bytes(key)) });
      if (n < 2 && said.kind === "refused" && /operation_error/.test(said.said)) throw new Fault("not-yet", "putting a tree block", { message: said.said });
      return said;
    };
    const said = await Promise.all(puts.map(([key, frames]) => attempt("blocks", "putting a tree block", n => one(key, frames, n), { policy: { transient: { tries: 1 }, "not-yet": { tries: 3, wait: n => 300 * 3 ** n } } })));
    const refused = said.find(s => s.kind === "refused");
    if (refused) throw new Fault("refused", "putting a tree block", { message: `a tree block was refused: ${refused.said}`, d: { said: String(refused.said).slice(0, 80) } });
  }

  // KEEP (phase 4): is the block in contract `c` (hex) on the network? Its GET answered with a state (true) or not
  // found (false). The state is not kept: a probe only counts.
  async function probe(c, what) {
    const a = await nodeGet(c, what, { match: x => (x.kind === "got" && x.id === c) || x.block === c || (x.kind === "get-failed" && x.id === c) });
    core.take_got(c);
    return a.kind !== "get-failed";
  }

  return { fetch, put, probe, address: base58, stats: () => ({ ...stats }) , calls: () => calls.slice(), races: () => races.map(r => ({ ...r, open: performance.now() - r.at })) };
}
