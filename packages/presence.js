// PRESENCE, a service: WHO ELSE HAS A DOCUMENT OPEN TO EDIT, AND WHERE IN IT THEY ARE (`codoc`). Light on the network:
// - An EDIT says where its writer is, in its own row (`p`): while somebody types nothing more is sent.
// - The rest is a WORD: one row a device, written over each time, in a table of the document's space, `here` (never filed into a
//   tree, never copied: `storage-tail`). Said once as a document is opened; then only while somebody else is there: where one's
//   cursor went (MOVE apart at the least), and every BEAT that one is there still.
// - Nothing is asked for that nobody made: a device's `here` is in its catalog once it is made, as every table.
// - A PUBLIC document has no words, its edits alone: that somebody merely looks at a page is not for everyone to read.
// Shown: the document's EDITORS (`may`), each by who signed the row, never by what it says of itself; gone GONE after their last word.
// Clocks differ from one computer to the next: a word is timed by when it came here, and by its own only where it was here already.
//
//   const p = presence.of({ doc, device, me, author, may, say })   // one document open here; `say(word)`: written (null: it never is)
//   p.saw([{ id, at, p, out }], first)   // rows read: words, and edits; `first`: they were here before this page looked
//   p.edited(at)                         // an edit of this page's went out with where it is
//   p.here(at) → [{ id, who, at, on }]   // this person is there, at `at`; the others. Asked every second or so while it is open
//   p.left()                             // closed
export const STAY = 2000;
export const [BEAT, GONE, MOVE, LINGER, SKEW] = [40_000, 100_000, 3000, 300_000, 300_000];
const LONG = 250; // (the longest `p` taken: two cursors)

export function of({ doc, device, me, author, may, say = null, now = Date.now }) {
  const seen = new Map(); // device → { who, at (by its writer's clock), p, heard (by this one's), out }
  let opened = null; // (when `here` was first asked: a document only glanced at is not said)
  let [told, toldAt, mine, ask, company] = [null, 0, "", false, 0]; // (`told`: where this page last said it is; null: not said)
  const others = () => [...seen].filter(([, x]) => !x.out && now() - x.heard < GONE).map(([id, x]) => ({ id: id.slice(0, 16), who: x.who, at: x.p, on: x.at }));
  function saw(rows, first = false) {
    for (const { id, at, p = null, out = false } of rows) {
      const d = String(id ?? "").slice(0, 64);
      const had = seen.get(d);
      if (!d || d === device || !Number.isFinite(at) || (had && at <= had.at)) continue;
      const late = now() - at;
      if (first ? late >= GONE : Math.abs(late) >= SKEW) continue;
      const who = author(id);
      if (!who || who === me || !may(who, at)) continue;
      // (Somebody new, or back: told where this person is, or they would wait for the next BEAT.)
      if (!out && (!had || had.out || now() - had.heard >= GONE)) ask = true;
      const heard = first ? Math.min(now(), at) : now();
      if (!out) company = Math.max(company, heard);
      seen.set(d, { who, at, p: typeof p === "string" && p.length <= LONG ? p : null, heard, out: !!out });
    }
  }
  const tell = word => ((toldAt = now()), say({ d: doc, at: now(), ...word }));
  return {
    saw,
    others,
    edited: at => (toldAt = now()) && (told = mine = at),
    here(at) {
      mine = at ?? "";
      const since = now() - toldAt;
      // (LINGER: after an outage both see nobody, and would both fall silent for good.)
      opened ??= now();
      const due = (told === null && now() - opened >= STAY) || (told !== null && since >= MOVE && (ask || (mine !== told && others().length > 0))) || (told !== null && since >= BEAT && now() - company < LINGER);
      if (say && due) (told = mine), (ask = false), tell({ p: mine });
      return others();
    },
    left() {
      if (say && told !== null && others().length) tell({ out: 1 });
      told = opened = null;
    },
  };
}
export const start = async () => ({ of });
