// FILES NOTES, a part of `files`: WHAT OF AN UPLOAD IS STORED, WRITTEN DOWN, so that a page closed in the middle goes on from there: where it
// is kept (the account's table `uploads`), and how often. What is stored is `files.js`'s.
//   `over`: drafts posted or thrown away; `noting`: draft → its uploads' notes under way here.
export const start = async ctx => our => {
  const { storage, over, noting } = our;
  // IN PARTS (a row holds 64 KiB: one row for the whole of it was refused past the first 150 MB of a file, and from there
  // nothing was remembered): the upload's own row, and `<key>/<n>` for each PART_GENS of its generations, only those that
  // changed written. (`made` on a part: an older page lists none of them. A row from before has its `stored` in it.)
  const PART_GENS = 16;
  const uploadsProgress = async keyHex => {
    const ups = await storage.table("uploads");
    await ups.settled;
    const rows = () => ups.rows().filter(r => r.value && (r.key === keyHex || r.key.startsWith(`${keyHex}/`)));
    const parsed = v => { try { return JSON.parse(v); } catch { return null; } };
    const has = new Map(rows().map(r => [r.key, r.value]));
    return {
      read: () => {
        const own = parsed(has.get(keyHex));
        if (!own) return null;
        const stored = [...(own.stored ?? [])];
        for (const [k, v] of has) if (k !== keyHex) parsed(v)?.stored?.forEach((x, i) => x && (stored[Number(k.slice(keyHex.length + 1)) * PART_GENS + i] = x));
        return JSON.stringify({ ...own, stored });
      },
      write: async v => {
        const { stored, at, ...own } = JSON.parse(v);
        const rows = Array.from({ length: Math.ceil(stored.length / PART_GENS) }, (_, n) => [`${keyHex}/${n}`, { made: true, stored: stored.slice(n * PART_GENS, (n + 1) * PART_GENS) }]);
        const moved = [...rows, [keyHex, { ...own, at, n: stored.reduce((n, s) => n + (s?.length ?? 0), 0) }]].map(([k, x]) => [k, JSON.stringify(x)]).filter(([k, x]) => has.get(k) !== x);
        if (!moved.length) return;
        await ups.putRows(moved); // (together: one save, not one each)
        for (const [k, x] of moved) has.set(k, x);
      },
      // (`full`: kept until what it is for is posted — `sent` — so that a page closed in between sends nothing again.)
      done: async full => {
        if (full) return ups.put(keyHex, JSON.stringify({ ...parsed(has.get(keyHex)), full: true, late: undefined, at: Date.now() }));
        await gone(ups, rows());
      },
    };
  };
  const gone = async (ups, rows) => rows.length && ups.putRows(rows.map(r => [r.key, null]));
  // WHAT IS STORED, REMEMBERED: one write waits at most, saying what is stored when its turn comes.
  // PIECES are remembered as they are stored, not whole generations alone: six at a time are on their way, all of a
  // file of 25 MB, and a page closed then had sent them for nothing. (Each is a save of its own, that goes to other nodes as any:
  // a film's were one a second, 281 in 19 minutes, beside its pieces (onlyabrak, 2027-01-02). So RECORD_MS apart at first, then a tenth of
  // the time it has taken so far, RECORD_MOST at most: a tab closed without a word sends that much again, and one put away or
  // closed in good order says it then.)
  const RECORD_MS = 2000;
  const RECORD_MOST = 30000;
  const going = new Set(); // the notes of the uploads under way here
  const leaving = () => going.forEach(n => n.left());
  globalThis.addEventListener?.("pagehide", leaving);
  globalThis.document?.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && leaving());
  function notesOf(u) {
    const { extra, prog } = u;
    let recording = Promise.resolve();
    let waiting = false;
    const began = Date.now();
    let last = began;
    let unsaid = false; // (stored since the last one)
    const tag = () => ({ ...extra, ...(u.late ? { late: u.late } : {}), ...(over.has(extra.draft) ? { draft: undefined, made: true } : {}) });
    const said = () => JSON.stringify({ key: u.keyHex, name: u.name, size: u.size, type: u.type, stored: u.stored, at: Date.now(), ...tag() });
    const record = () => ((unsaid = false), (last = Date.now()), waiting) || ((waiting = true), (recording = recording.then(() => ((waiting = false), ctx.background("files: prog.write", prog.write(said()))))));
    const finished = () => prog.done(!!extra.draft && !over.has(extra.draft));
    if (extra.draft) noting.set(extra.draft, [...(noting.get(extra.draft) ?? []), () => recording]);
    const gap = () => Math.min(RECORD_MOST, Math.max(RECORD_MS, (Date.now() - began) / 10));
    return {
      record,
      now: () => ((unsaid = true), Date.now() - last > gap() && record()),
      left: () => unsaid && record(),
      settled: () => recording,
      finished,
      done: () => (recording = recording.then(() => ctx.background("files: prog.done", finished()))),
    };
  }
  return { uploadsProgress, notesOf, going, gone };
};
