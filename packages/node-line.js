// NODE LINE, a part of `node`: HOW MUCH THE LINE HOLDS (2027-01-02): what was sent to the node and has not arrived, how much fits, and when
// there is room for more. What is sent, and over which connection, is `node.js`'s.
//   `reads()`: what this page reads from the node; `small(id, what)`: one such contract asked for; `answers()`: whether a question can be
//   asked now; `arrived()`: more has arrived; `room()`: there may be room again.
export const start = async ctx => our => {
  const { reads, small, answers, arrived, room } = our;
  // Everything between page and node goes over one line, and where that is slow (an ssh tunnel, a
  // home's way up) large writes stand on it in a row, whatever is asked next behind them all: a tap 24 s, a new connection never
  // (`BEHIND_MS` in node.js). So no more is handed over than it carries in about FILL: `out`, the bytes sent and not known to have
  // ARRIVED. The node reads a connection in order, so an answer says that all sent before its question has. While large ones are
  // under way a small question is asked for that (`gauge`: the smallest contract held here, one at a time), and the time it
  // takes says how much fits, `fits`. Not by the write's own answer: that comes when other nodes have it, up to 75 s later.
  const FILL = 1500;
  const QUICK = 600; // (nothing stood before it: room for twice as much)
  const LEAST = 256 * 1024;
  const line = { out: 0, fits: 1024 * 1024, sent: [], FILL, full: () => line.out >= line.fits && !!smallest(), holds: at => !!line.sent.length && line.sent[0].at <= at + 100 && !!smallest() }; // (`at`, a write's: noted a moment before its bytes are sent)
  let lastSmall = null;
  const smallest = () => {
    let best = null;
    for (const [id, x] of reads()) if (x.s === "HELD" && (!best || (x.said?.bytes ?? 1e9) < best.n)) best = { id, n: x.said?.bytes ?? 1e9 };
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
    arrived();
    roomAgain();
  }
  const roomFor = [];
  const roomAgain = () => {
    room();
    while (roomFor.length && !line.full()) roomFor.shift()();
  };
  let gauging = false;
  function gauge() {
    const id = !gauging && answers() && smallest();
    if (!id) return;
    gauging = true;
    const before = line.out;
    const at = performance.now();
    ctx.background("node: how full the line is", ctx.optional("node: how full the line is", small(id, "how full the line is"), () => null).then(a => {
      gauging = false;
      if (!a) return line.out && gauge();
      const ms = performance.now() - at;
      if (ms > QUICK) line.fits = Math.max(LEAST, Math.round((before * FILL) / ms));
      else if (before >= line.fits / 2) line.fits = Math.min(line.fits * 2, 32 * 1024 * 1024);
      roomAgain();
      if (line.out > LEAST / 4) gauge();
    }));
  }
  // Resolved as there is room.
  const roomOnIt = async () => line.full() && new Promise(r => roomFor.push(r));
  return { line, smallest, bytesOf, onTheLine, passed, roomOnIt };
};
