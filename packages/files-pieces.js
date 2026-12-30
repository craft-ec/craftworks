// FILES PIECES, a part of `files`: HOW ONE PIECE IS READ — once, however many need it, and sooner once somebody needs it now —
// when it counts as late, and what of a film is kept for the next range. Which pieces make a file is `files.js`'s.
export const start = async ctx => our => {
  const { core, nodeGet } = our;

  const silent = new Set(); // the pieces whose last ask had no answer
  // One GET: the state, taken (a file's pieces are read once, never kept in the core), or null. A piece's state is
  // `LIVE ‖ burn hash ‖ piece` (its piece given back), or burned (none: as good as missing); `raw`: as stored.
  // `root`: the file it is a piece of — its bytes reported (`craftworks:bytes`: `usage` counts the data used).
  const fetched = (root, st) => root && st && dispatchEvent(new CustomEvent("craftworks:bytes", { detail: { root, bytes: st.length } }));
  // ONE ANSWER FOR ALL WHO ASKED (12-30, live, a 4K film): the state is TAKEN from the core, once. Whoever had joined the same
  // request (a part first read ahead, then needed at once) found nothing, took all 24 of its pieces for "not there", read them all
  // again 2 s later, and put 8 of them "back": 32 parts and 335 writes in 7 minutes, while the film ran out of what was
  // read ahead. So the answer itself carries the state.
  // (`keep`: a piece read ALONE is kept a while: the next range often needs its whole generation.)
  const held = new Map(); // a file's piece → its state as stored, the latest HELD
  const HELD = 48;
  const hold = (id, st) => {
    held.set(id, st);
    if (held.size > HELD) held.delete(held.keys().next().value);
  };
  async function fetchState(idHex, what, { raw = false, urgent = false, root = null, wanted, begun, keep = false } = {}) {
    const as = st => (!st || raw ? st : livePiece(st));
    if (held.has(idHex)) return as(held.get(idHex));
    // An answer that came LATE (after an earlier ask gave up) is kept by the core: taken now, not asked again.
    // Measured 2026-10-06: a 4K play logged hundreds of pieces arriving after their ask's deadline, each then asked again.
    const late = core.take_got(idHex);
    if (late) return fetched(root, late), keep && hold(idHex, late), as(late);
    // Through the node's one door for an immutable read (`node.get`: one request per piece, its one cap on gets).
    // (NOT THERE three times — a read's rounds — it is not asked for again for 30 s, then 1, 2 … 10 min.)
    const said = await nodeGet(idHex, what, { urgent, wanted, begun, forget: n => (n < 3 ? 0 : Math.min(30e3 * 2 ** (n - 3), 600e3)) });
    if (said.kind === "got" && !said.state) {
      said.state = core.take_got(idHex);
      fetched(root, said.state);
    }
    if (keep && said.state) hold(idHex, said.state);
    said.waited ? silent.add(idHex) : silent.delete(idHex);
    return as(said.state ?? null);
  }
  // HOW LONG A PIECE USUALLY TAKES, from sent to here (the middle one: up a step for a slower, down for a quicker, so the few
  // that take for ever don't count for more), and so when one is LATE: on a slow line every piece takes seconds, and asking
  // for spares then only made the line slower.
  let usual = 500;
  const took = ms => (usual = Math.min(5000, Math.max(100, usual * (ms > usual ? 1.08 : 1 / 1.08))));
  const lateAfter = () => Math.min(6000, Math.max(800, 2 * usual));
  // THE PIECES ONE READ ASKS FOR (`how`: { urgent }): `how.hurry()` once somebody needs it now, and what still waits its turn
  // goes among the urgent ones (never asked twice). `wanted`: still needed as its turn comes.
  function asker(ref, how, wanted, keep = false) {
    const open = new Map();
    how.hurry = () => {
      for (const [id, what] of open) nodeGet(id, what, { urgent: true, wanted });
    };
    return async (id, what, begun = () => {}) => {
      let at = 0;
      open.set(id, what);
      const st = await fetchState(id, what, { urgent: how.urgent, root: ref.root, wanted, keep, begun: () => ((at = performance.now()), begun()) });
      open.delete(id);
      if (at && st) took(performance.now() - at);
      return st;
    };
  }
  // A piece's state `LIVE ‖ burn hash ‖ piece`: the piece (burned, or another shape: none).
  const livePiece = st => (st[0] === 2 && st.length > 33 ? st.subarray(33) : null);

  // Each kept with whether it was asked URGENT: one first asked in the background (a prefetch, waiting its turn) and needed
  // now is HURRIED (`asker`), never read a second time. Let go: of the older half, one that was needed already (the oldest
  // was, more than once, the very next one a film needed: read ahead, and not asked for since).
  const once = (map, cap, k, make, urgent) => {
    const had = map.get(k);
    if (had) {
      (map.delete(k), map.set(k, had)); // (the latest used: the last to go)
      if (urgent && !had.how.urgent) (had.how.urgent = true), had.how.hurry?.();
      return had.p;
    }
    const entry = { how: { urgent } };
    entry.p = make(entry.how).catch(e => {
      if (map.get(k) === entry) map.delete(k);
      throw e;
    });
    map.set(k, entry);
    if (map.size > cap) {
      const old = [...map].slice(0, -cap >> 1);
      map.delete((old.find(([, e]) => e.how.urgent) ?? old[0])[0]);
    }
    return entry.p;
  };

  return Object.assign(our, { fetchState, livePiece, asker, lateAfter, once, silent });
};
