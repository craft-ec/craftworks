// FILES MEND, a part of `files`: WHETHER A FILE IS STILL THERE, and putting back what is not. Asked for by its person alone
// (`upload-parts`), never on a clock: a file is the network's to hold (owner 12-28), and each piece looked for is a read.
//   look(ref)    a few places across it, eight pieces or so in all: quick, and enough to tell a file that is there from one that is not
//   mend(ref)    every piece it lists: what is gone is made again from the rest and put. Where too few are left to make it from,
//                only the file itself has it: `there` says what need not be sent again (`put`'s `from`)
//   begun()      uploads stopped part way, by their file's name: how much of each is stored
//   isFile(ref, file)   whether `file` is, to the last byte, what was stored (null: nothing says)
// A PIECE COUNTS AS GONE ONLY WHEN IT WAS ASKED FOR THREE TIMES and answered "not there" last: a full node may drop one in the
// moment it came, and a silent node says nothing of any (`unknown`).
const PAUSE = [0, 2000, 5000];
const PLACES = 8;
const AT_ONCE = 3;
const RECENT = 24 * 3600e3; // (what an upload noted as stored before that may be gone again)

export const start = async ctx => our => {
  const { core, glue, storage, open, places, fetchState, silent, putOne, hex, bytes, GEN, EXTRA, SLICE } = our;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const parsed = v => { try { return JSON.parse(v); } catch { return null; } };

  // THE PIECE: its bytes; null: not there; undefined: no answer.
  async function piece(f, g, j, what, rounds = PAUSE.length) {
    const id = core.file_fragment_id(f.key, g, j);
    for (let n = 0; n < rounds; n++) {
      if (n) await wait(PAUSE[n]);
      const st = await fetchState(id, what);
      if (st) return st;
    }
    return silent.has(id) ? undefined : null;
  }
  // `f` of each in `list`, a few at once; over as soon as `stop()`.
  async function each(list, n, f, stop = () => false) {
    const left = [...list];
    await Promise.all(Array.from({ length: n }, async () => {
      while (left.length && !stop()) await f(left.shift());
    }));
  }
  // (An index not read: gone — null — or nothing known of it.)
  const lost = e => (e?.kind === "gone" ? null : (ctx.log("files", { what: `not looked at: ${e?.message ?? e}` }), "unknown"));
  // OPENED at the first of its places that answers: { p, f }, or { s }: "gone", "unknown".
  async function reached(ref) {
    let s = "gone";
    for (let n = 0; n < PAUSE.length; n++) {
      if (n) await wait(PAUSE[n]);
      s = "gone";
      for (const p of await places(ref)) {
        const f = await open(p).catch(e => ((s = lost(e) ?? s), null));
        if (f) return { p, f };
      }
    }
    return { s };
  }
  const listed = (f, g) => f.listed(g).catch(e => ({ s: lost(e) ?? "gone" }));
  const kOf = (f, g) => Math.min(GEN, f.plan.chunks - g * GEN);

  // ONE PLACE looked at: "whole"; "thin": some of it gone, enough left to read it; "gone"; "unknown".
  async function placeOf(f, g, what, n) {
    const all = await listed(f, g);
    if (all.s) return all.s;
    const any = [...all].sort(() => Math.random() - 0.5).slice(0, n).map(([j]) => j);
    const got = await Promise.all(any.map(j => piece(f, g, j, what)));
    if (got.every(Boolean)) return "whole";
    let [here, gone] = [got.filter(Boolean).length, got.filter(x => x === null).length];
    const k = kOf(f, g);
    // (Once round for these: what is asked is whether enough of them are here.)
    await each(all.filter(x => !any.includes(x[0])), 6, async ([j]) => {
      const st = await piece(f, g, j, what, 2);
      if (st) here++;
      else if (st === null) gone++;
    }, () => here >= k || gone > all.length - k);
    return here >= k ? "thin" : gone > all.length - k ? "gone" : "unknown";
  }
  const spread = (gens, n) => (gens <= n ? Array.from({ length: gens }, (_, g) => g) : [...new Set(Array.from({ length: n }, (_, i) => Math.round((i * (gens - 1)) / (n - 1))))]);
  // → { s: "whole" | "thin" | "part" | "gone" | "unknown", looked, lost }   (places looked at, and those gone)
  async function look(ref) {
    if (!ref || ref.inline) return { s: "whole", looked: 0, lost: 0 };
    const { f, s } = await reached(ref);
    if (!f) return { s, looked: 0, lost: 0 };
    const at = spread(f.plan.gens, PLACES);
    // (A short file has few places: more than one piece of each, or a place half gone is missed as often as not.)
    const a = Math.min(4, Math.ceil(PLACES / at.length));
    const said = [];
    await each(at, AT_ONCE, async g => said.push(await placeOf(f, g, `${ref.name}: whether it is there`, a)));
    const n = s => said.filter(x => x === s).length;
    return { s: n("gone") === at.length ? "gone" : n("gone") ? "part" : n("unknown") ? "unknown" : n("thin") ? "thin" : "whole", looked: at.length, lost: n("gone") };
  }

  // ONE PLACE mended: every piece it lists asked for; what is not there made again from the others and put.
  async function mendPlace(p, f, g, out) {
    const what = `${p.name}: looked through to be repaired`;
    const all = await listed(f, g);
    if (all.s) return void (all.s === "gone" ? out.lost : out.unknown).push(g);
    const d = new glue.FileDecoder(f.key, f.plan.size, g, JSON.stringify(all));
    const found = [];
    let answered = true;
    await Promise.all(all.map(async ([j, h]) => {
      const st = await piece(f, g, j, what);
      if (st === undefined) answered = false;
      if (!st) return;
      // (Kept by the decoder only while it needs more; one that is not what its index says is as good as gone.)
      const good = d.done() || (await ctx.optional("files: a piece looked at", async () => d.add(j, st), () => null));
      if (good) found.push([j, h]);
    }));
    out.there[g] = found.sort((a, b) => a[0] - b[0]);
    const away = all.filter(([j]) => !found.some(x => x[0] === j));
    if (!away.length) return;
    if (!d.done()) return void (answered ? out.lost : out.unknown).push(g);
    // (No burn hash known: a piece's first write names it, so none is made up.)
    if (!p.b) return void (out.refused += away.length);
    const plain = d.plain();
    await Promise.all(away.map(async ([j, h]) => {
      if (await putOne(core.file_mint(f.key, f.plan.size, g, plain, j, bytes(p.b)), `repairing ${p.name}`)) out.back++, out.there[g].push([j, h]);
      else out.refused++;
    }));
    out.there[g].sort((a, b) => a[0] - b[0]);
  }
  // → { s: "whole" | "part" | "gone" | "unknown", back (pieces put back), refused, lost, of (places), from: { key, stored } }
  // `onProgress({ done, size })`: how much of it is looked through.
  async function mend(ref, { onProgress = () => {} } = {}) {
    if (!ref || ref.inline) return { s: "whole", back: 0, refused: 0, lost: 0, of: 0, from: null };
    const { p, f, s } = await reached(ref);
    if (!f) return { s, back: 0, refused: 0, lost: 0, of: 0, from: null };
    const gens = f.plan.gens;
    const out = { there: Array.from({ length: gens }, () => []), lost: [], unknown: [], back: 0, refused: 0 };
    let n = 0;
    // (Mostly gone: the rest is not asked for piece by piece, each a search of the network. The file has it all.)
    const hopeless = () => out.lost.length > 12 && out.lost.length * 2 > n;
    await each(Array.from({ length: gens }, (_, g) => g), AT_ONCE, async g => {
      await mendPlace(p, f, g, out);
      onProgress({ done: Math.min(f.plan.size, ++n * f.plan.chunk * GEN), size: f.plan.size });
    }, hopeless);
    const lost = out.lost.length + (gens - n);
    return { s: lost === gens ? "gone" : lost ? "part" : out.unknown.length || out.refused ? "unknown" : "whole", back: out.back, refused: out.refused, lost, of: gens, from: { key: p.key, stored: out.there } };
  }

  // WHERE AN UPLOAD AGAIN GOES ON FROM: what was just seen to be stored (`from`, under the same key), else what this account's
  // upload noted lately. An older note is not believed: what it names may be gone.
  const progressFrom = (prog, keyHex, from) => ({
    ...prog,
    read: () => {
      if (from.key === keyHex && from.stored) return JSON.stringify({ key: keyHex, stored: from.stored });
      const had = parsed(prog.read() ?? "null");
      return had && Date.now() - (had.at ?? 0) < RECENT ? JSON.stringify(had) : null;
    },
  });

  async function begun() {
    const ups = await storage.table("uploads");
    await ups.settled;
    return ups.rows().filter(r => r.value && !r.key.includes("/")).flatMap(r => {
      const v = parsed(r.value);
      if (!v?.name || !v.size || v.full || v.late) return [];
      const plan = JSON.parse(glue.file_plan(v.size));
      return [{ name: v.name, size: v.size, at: v.at ?? 0, done: Math.min(1, (v.n ?? 0) / Math.max(1, plan.chunks + plan.gens * EXTRA)) }];
    });
  }

  // ITS CONTENT's HASH, a slice at a time.
  async function hashOf(file, onProgress = () => {}) {
    const h = new glue.FileHasher();
    for (let at = 0; at < file.size; at += SLICE) {
      h.update(new Uint8Array(await file.slice(at, at + SLICE).arrayBuffer()));
      onProgress({ done: Math.min(at + SLICE, file.size), size: file.size });
    }
    return hex(h.finish());
  }
  async function isFile(ref, file, { public: pub = false } = {}) {
    if (file.size !== ref.size) return false;
    const h = ref.h ?? (await places(ref))[0]?.h ?? null;
    if (!h && !pub) return null;
    const got = await hashOf(file);
    return h ? got === h : hex(glue.file_key(bytes(got), new Uint8Array(0))) === ref.key;
  }
  return { look, mend, begun, hashOf, isFile, progressFrom };
};
