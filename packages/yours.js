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
//   await yours.note(ref, item)        // one made or changed here (null: gone)
//   await yours.keep(items, { kinds, since, whole, gone })   // the places read: the list made to match them
//                                      // (`gone(entry)`: its place was read, so an entry not in `items` is dropped)
const MOST = 8192; // a row at most this long: a bigger item without its text, then without its pictures (`cut`) — whole once its place is read
const MARK = "~";
const FIELDS = ["kind", "title", "body", "at", "edited", "aud", "private", "pub", "board", "files", "meta"];
export async function start(ctx) {
  const [space, storage] = await Promise.all([ctx.require("space"), ctx.require("storage")]);
  let table = null;
  const tableOf = async () => (table ??= (await space.account()) ? storage.table("yours") : null);
  addEventListener("craftworks:auth", () => (table = null));

  const rowOf = it => {
    const of = x => JSON.stringify(Object.fromEntries([...FIELDS, "cut"].filter(k => x[k] !== undefined && x[k] !== null && x[k] !== false && x[k] !== "").map(k => [k, x[k]])));
    // (A cover is 10 KB and more: what has one was in no list. What it is — its kind, its fields, its files' tags — stays.)
    const bare = { ...it, body: "", cut: true };
    const less = [it, bare, { ...bare, files: (it.files ?? []).map(({ preview, inline, ...f }) => f) }];
    return less.map(of).find(v => v.length <= MOST) ?? null;
  };
  const itemOf = row => {
    try {
      const v = JSON.parse(row.value);
      return v?.kind && v.at ? { ...v, ref: row.key } : null;
    } catch {
      return null;
    }
  };
  const entries = t => t.rows().filter(r => r.value && !r.key.startsWith(MARK)).map(itemOf).filter(Boolean);
  const markOf = (t, kind) => {
    const v = t.rows().find(r => r.key === MARK + kind)?.value;
    return v ? Number(v) : Infinity;
  };

  async function held(kinds, since = 0) {
    const t = await tableOf();
    if (!t || !kinds.every(k => markOf(t, k) <= since)) return null;
    return entries(t).filter(e => kinds.includes(e.kind) && e.at >= since);
  }

  // One write at a time: each compares with what the one before left.
  let queue = Promise.resolve();
  const inTurn = f => {
    const p = queue.then(f);
    queue = ctx.optional("yours: a write before", p, () => null);
    return p;
  };
  // (Only what differs is written; a table not read yet writes nothing: what differs is not known.)
  async function write(want) {
    const t = await tableOf();
    if (!t) return 0;
    const st = await t.decided();
    if (st?.s !== "present" && st?.s !== "absent") return 0;
    const now = new Map(t.rows().filter(r => r.value).map(r => [r.key, r.value]));
    const rows = want(t, now).filter(([k, v]) => (now.get(k) ?? null) !== v);
    if (rows.length) await t.putRows(rows, false);
    return rows.length;
  }
  const note = (ref, it) => inTurn(() => write(() => [[ref, it ? rowOf(it) : null]]));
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
  return { held, note, keep };
}
