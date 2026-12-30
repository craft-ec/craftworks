// YOURS, a service: ONE PRIVATE LIST of what this person made, wherever they put it — their own posts, private items, and
// what they wrote in each space — kept in their account's table `yours` (sealed; the same on every device). A page of
// one's own things (a library) is drawn from it at once, instead of after every space they are in has been opened
// (12-25, 120 songs in 8 spaces, 310 ms an answer: 15 s). It is an INDEX, never a store: each item stays where it is, and
// `items` reads the places behind what the list gave and corrects it (`keep`).
// A row: the item's reference → what a list draws of it. `~<kind>` → from when on (ms) the list holds EVERY item of that
// kind: without it the list is not an answer, and the places are read as before.
//
//   const yours = await ctx.require("yours");
//   await yours.held(kinds, since)     // the items listed ([{ ref, kind, title, … }]), or null: not whole for these
//   await yours.some(kinds, since)     // those listed, whole or not (never "all of them")
//   await yours.newest(kinds, n)       // how far back the newest n go: { since, more }, or null: not held that far
//   await yours.note(ref, item)        // one made or changed here (null: gone)
//   await yours.open()                 // the references of those that are public, newest first
//   await yours.keep(items, { kinds, since, whole, gone })   // the places read: the list made to match them
//                                      // (`gone(entry)`: it was removed; one merely not found stays listed)
// …and THE FEED LAST SHOWN (`yours.home`, table `home`): the newest of everything this person may open — their spaces', whom
// they follow, the public's (`items.feed` { open }: Audio's and Video's Home) — as it stood when it was last read. With
// 20 spaces and 310 ms an answer that feed took 16 s, every space opened first (12-25). The same rows and rules; others'
// items too, so each with who made it (`by`); only the newest `HOME` of a set of kinds.
//   await yours.home.last(kinds)       // the entries, newest first ([]: none kept)
//   await yours.home.saw(items, { kinds, gone })   // the feed as read: these the newest; an older entry stays unless `gone(entry)`
// …and what HOME was made of, a few from each place (`yours.front`, table `front`; `items.front`): the same two.
const MOST = 8192; // a row at most this long: a bigger item is listed CUT (`cut`: no cover, then a short text), whole once its place is read
const MARK = "~";
const HOME = 40;
const FIELDS = ["kind", "title", "body", "at", "edited", "aud", "private", "pub", "board", "files", "meta"];
export async function start(ctx) {
  const [space, storage, kindsOf, { WAIT, within }] = await Promise.all(["space", "storage", "kinds", "node"].map(n => ctx.require(n)));
  const LISTS = { yours: null, home: null, front: null };
  const tableOf = async name => (LISTS[name] ??= (await space.account()) ? storage.table(name) : null);
  addEventListener("craftworks:auth", () => ((LISTS.yours = LISTS.home = LISTS.front = null), fresh.clear()));

  const rowOf = (it, fields = FIELDS) => {
    const kept = Object.fromEntries(fields.filter(k => it[k] !== undefined && it[k] !== null && it[k] !== false && it[k] !== "").map(k => [k, it[k]]));
    const v = JSON.stringify(kept);
    if (v.length <= MOST) return v;
    // (Its covers go first — most of what is long: a preview is 10 to 20 KB — then its text.)
    const bare = { ...kept, cut: true, ...(kept.files ? { files: kept.files.map(({ preview, inline, ...f }) => f) } : {}) };
    for (const x of [bare, { ...bare, body: String(kept.body ?? "").slice(0, 500) }]) {
      const v = JSON.stringify(x);
      if (v.length <= MOST) return v;
    }
    return null;
  };
  const itemOf = row => {
    try {
      const v = JSON.parse(row.value);
      return v?.kind && v.at ? { ...v, ref: row.key } : null;
    } catch {
      return null;
    }
  };
  // MADE OR CHANGED HERE, listed at once, whatever the table still waits for (12-25: a song just uploaded was not in the
  // library until its write had gone through): ref → its row (null: gone), kept until it is written.
  const fresh = new Map();
  const entries = t =>
    [...t.rows().filter(r => !fresh.has(r.key)), ...[...fresh].map(([key, value]) => ({ key, value }))]
      .filter(r => r.value && !r.key.startsWith(MARK)).map(itemOf).filter(Boolean);
  const markOf = (t, kind) => {
    const v = t.rows().find(r => r.key === MARK + kind)?.value;
    return v ? Number(v) : Infinity;
  };

  // THE LIST, READ: a table is given before its rows are here, and one asked then holds nothing, not even its marks: every
  // place was read instead, and waited for (12-30, 20 spaces and 238 ms an answer: Drive 4 s later). Waited for, a moment.
  const listRead = async () => {
    const t = await tableOf("yours");
    if (t && !t.rows().length) await within(t.decided(), 2 * WAIT.hint);
    return t;
  };
  async function held(kinds, since = 0) {
    const t = await listRead();
    if (!t || !kinds.every(k => markOf(t, k) <= since)) return null;
    return entries(t).filter(e => kinds.includes(e.kind) && e.at >= since);
  }

  // …and THOSE LISTED, whole or not: what a page shows while the places are read, said as still arriving.
  async function some(kinds, since = 0) {
    const t = await listRead();
    return t ? entries(t).filter(e => kinds.includes(e.kind) && e.at >= since) : [];
  }

  // How far back the newest `n` of these kinds go, as far as the list holds them all: { since, more }, or null.
  async function newest(kinds, n) {
    const t = await listRead();
    if (!t) return null;
    const mark = Math.max(...kinds.map(k => markOf(t, k)));
    const ats = entries(t).filter(e => kinds.includes(e.kind) && e.at >= mark).map(e => kindsOf.dated(e.at)).filter(at => at >= mark).sort((a, b) => b - a);
    if (ats.length >= n) return { since: ats[n - 1], more: mark > 0 || ats.length > n };
    return mark === 0 ? { since: 0, more: false } : null;
  }

  // One write at a time: each compares with what the one before left.
  let queue = Promise.resolve();
  const inTurn = f => {
    const p = queue.then(f);
    queue = ctx.optional("yours: a write before", p, () => null);
    return p;
  };
  // (Only what differs is written; a table not read yet writes nothing — null: what differs is not known.)
  async function write(want, name = "yours") {
    const t = await tableOf(name);
    if (!t) return null;
    const st = await t.decided();
    if (st?.s !== "present" && st?.s !== "absent") return null;
    const now = new Map(t.rows().filter(r => r.value).map(r => [r.key, r.value]));
    const rows = want(t, now).filter(([k, v]) => (now.get(k) ?? null) !== v);
    if (rows.length) await t.putRows(rows, false);
    return rows.length;
  }
  const note = (ref, it) => {
    const row = it ? rowOf(it) : null;
    fresh.set(ref, row);
    // (Written, or already so; a table not decided keeps it here: the places read next correct the list.)
    return inTurn(() => write(() => [[ref, row]])).then(n => (n !== null && fresh.get(ref) === row && fresh.delete(ref), n));
  };
  const keep = (items, { kinds, since = 0, whole = false, gone = () => false }) =>
    inTurn(() =>
      write(t => {
        const here = new Set(items.map(it => it.ref));
        return [
          ...items.map(it => [it.ref, rowOf(it)]),
          ...entries(t).filter(e => kinds.includes(e.kind) && e.at >= since && !here.has(e.ref) && gone(e)).map(e => [e.ref, null]),
          ...(whole ? kinds.filter(k => markOf(t, k) > since).map(k => [MARK + k, String(since)]) : []),
        ];
      }),
    );

  // THE FEED LAST SHOWN.
  const listed = (t, kinds) => t.rows().filter(r => r.value).map(itemOf).filter(e => e && kinds.includes(e.kind)).sort(kindsOf.newer);
  const lastShown = name => {
    const last = async kinds => {
      const t = await tableOf(name);
      if (!t) return [];
      // (A slow node: the table given empty before it was read — "none kept", and Home waited for its places. 12-25.)
      if (!t.rows().length) await t.decided();
      return listed(t, kinds);
    };
    const saw = (items, { kinds, gone = () => false }) =>
      inTurn(() =>
        write(t => {
          const here = new Set(items.map(it => it.ref));
          const kept = listed(t, kinds);
          const all = [...items, ...kept.filter(e => !here.has(e.ref) && !gone(e))].sort(kindsOf.newer).slice(0, HOME);
          const stay = new Set(all.map(e => e.ref));
          return [...all.filter(e => here.has(e.ref)).map(it => [it.ref, rowOf(it, ["by", "place", "cut", ...FIELDS])]), ...kept.filter(e => !stay.has(e.ref)).map(e => [e.ref, null])];
        }, name),
      );
    return { last, saw };
  };
  // The references of the PUBLIC ones, newest first, as far as they are listed (`keep`: each has a bag of its own).
  async function open() {
    const t = await tableOf("yours");
    await t?.settled;
    return t ? entries(t).filter(e => e.pub || (!e.board && !e.private)).sort(kindsOf.newer).map(e => e.ref) : [];
  }
  return { held, some, newest, note, open, keep, home: lastShown("home"), front: lastShown("front") };
}
