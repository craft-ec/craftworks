// MESSAGE SEARCH, a capability: SEARCH through what people wrote in Chat — every conversation, channel and River room this person is
// in (`activity.talks`: the places the bell watches, their rooms read once a page). What is looked for STAYS ON THIS PAGE: the
// messages are brought here as they always are and compared here, so no node and no list is ever asked about a word; the words
// are not written in an address, a record or the log, nor kept once the page is closed. What this person may not see (taken
// out, hidden) is not among a room's messages, so never found. No UI: that is `chat-search`.
//
//   const messages = await ctx.require("message-search");
//   messages.held("red boat", { most: 4 })        // found now in what is held here, newest first: [{ id, at, by, name, mine, text, place }]
//   const s = messages.search(onChange)           // a search that goes back through what was written before (one page's)
//   s.set({ q, where })                           // `where`: "" everywhere | "space:<id>" | "direct" | "river" | a place's route
//   s.now()                                       // { results, found, looked, places, back, reading, late, known, full }
//   s.further()   s.close()                       // further back than it went by itself
//   messages.scopes(route)                        // [{ where, label }]: what `where` may be, each space and kind there is (and
//                                                 // the one place at `route`, where it is asked for)
//   messages.parts(text, q)                       // the text cut where a word was found: [{ text, hit }]
// What is found opens at `place.open(id)` (a sentence, where it cannot be).
const PAGE = 200; // messages read at a time, in one place
const ROUND = 20; // pages a search reads by itself, until it is asked to go on
const ENOUGH = 50; // found: it stops there too

export async function start(ctx) {
  const [activity, markdown, M] = await Promise.all(["activity", "markdown", "media-catalog"].map(n => ctx.require(n)));
  const wordsOf = q => M.norm(q).split(" ").filter(Boolean);
  // A message as it is compared: its words as they are read (a mention is a name, a link its text) and its files' names.
  const texts = new Map(); // id → { body, files, text, as }
  function textOf(m) {
    const { body, files = [] } = m, was = texts.get(m.id);
    if (was && was.body === body && was.files === files.length) return was;
    const text = [markdown.plain(body), ...files.map(f => f.name)].filter(Boolean).join(" · ");
    const now = { body, files: files.length, text, as: M.norm(text) };
    texts.set(m.id, now);
    return now;
  }
  // (Somebody else logs in, or nobody: nothing of it stays.)
  addEventListener("craftworks:auth", () => texts.clear());

  const isIn = (p, where) => !where || p.route === where || (where === "direct" ? !p.space && !p.river : where === "river" ? p.river : where === `space:${p.space}`);
  const placesIn = where => activity.talks().filter(p => isIn(p, where));
  // What a place holds here: its room's messages, and the earlier ones looked through.
  function said(p) {
    const all = new Map((p.room.back?.()?.list() ?? []).map(m => [m.id, m]));
    for (const m of p.room.list()) all.set(m.id, m);
    return [...all.values()].filter(m => m.kind === "message");
  }
  // The time down to which everything written in a place was looked at (0: all of it).
  // (A room that says it has no more may not have heard all its writers yet: the look back says when all there is was seen.)
  function floorOf({ room }) {
    const back = room.back?.();
    if (!back) return room.hasMore?.() ? (room.floor?.() ?? 0) : 0;
    return Math.min(back.floor(), room.hasMore() ? room.floor() : Infinity);
  }
  function match(places, words) {
    const found = [];
    let looked = 0;
    for (const place of places)
      for (const m of said(place)) {
        looked++;
        const { text, as } = textOf(m);
        if (words.length && words.every(w => as.includes(w))) found.push({ id: m.id, at: m.at, by: m.by ?? null, name: m.name ?? null, mine: !!m.mine, text, place });
      }
    return { looked, found: found.sort((a, b) => b.at - a.at) };
  }
  const searches = new Set(); // those open: told as anything changes where people talk
  activity.onChange(() => searches.forEach(f => f()));
  const held = (q, { where = "", most = Infinity } = {}) => match(placesIn(where), wordsOf(q)).found.slice(0, most);

  function search(onChange = () => {}) {
    let words = [], where = "", turn = 0, most = ENOUGH, reading = null, full = false, closed = false;
    const late = new Map(); // places whose earlier messages did not all answer → what had arrived then (more since: asked again)
    const isLate = p => late.has(p.id) && late.get(p.id) === p.room.back?.()?.turn;
    const left = () => placesIn(where).filter(p => floorOf(p) > 0 && !isLate(p));
    const tell = () => !closed && onChange();
    // BACK IN TIME: always where least far was looked, so that all is known from one day on, wherever it was written.
    async function goBack() {
      const mine = ++turn;
      full = false;
      for (let n = 0; words.length && mine === turn; n++) {
        const next = left().reduce((a, b) => (a && floorOf(a) >= floorOf(b) ? a : b), null);
        if (!next) break;
        if (n >= ROUND || match(placesIn(where), words).found.length >= most) {
          full = true;
          break;
        }
        reading = next;
        tell();
        const { turn: then } = next.room.back();
        const got = await ctx.optional("message-search: earlier ones", next.room.back().next(PAGE), () => ({ late: true }));
        if (got.late && mine === turn) late.set(next.id, then);
      }
      if (mine === turn) (reading = null), tell();
    }
    // (A message that came, a place found since: looked through too.)
    const changed = () => words.length && (reading || full || !left().length ? tell() : ctx.background("message-search: a search", goBack()));
    searches.add(changed);
    return {
      set({ q = "", where: at = "" }) {
        [words, where, most] = [wordsOf(q), at, ENOUGH];
        late.clear();
        turn++;
        reading = null;
        tell();
        ctx.background("message-search: a search", goBack());
      },
      further() {
        most += ENOUGH;
        late.clear();
        ctx.background("message-search: a search", goBack());
      },
      now() {
        const places = placesIn(where), { looked, found } = match(places, words);
        return { results: found.slice(0, most), found: found.length, looked, places: places.length, back: Math.max(0, ...places.map(floorOf)), reading, late: places.filter(isLate), known: activity.ready() && places.every(p => p.settled), full };
      },
      close: () => ((closed = true), turn++, searches.delete(changed)),
    };
  }

  function scopes(route = "") {
    const all = activity.talks();
    const one = all.find(p => p.route === route);
    const spaces = [...new Map(all.filter(p => p.space).map(p => [p.space, p.spaceName])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    return [
      ...(route.startsWith("#") ? [{ where: route, label: one && !one.with ? (one.space ? one.where : one.name) : "This conversation" }] : []),
      { where: "", label: "Everywhere" },
      ...(all.some(p => !p.space && !p.river) ? [{ where: "direct", label: "Your conversations" }] : []),
      ...spaces.map(([id, name]) => ({ where: `space:${id}`, label: name })),
      ...(all.some(p => p.river) ? [{ where: "river", label: "River rooms" }] : []),
    ];
  }

  // WHERE THE WORDS ARE in a text as written: compared letter by letter, as a capital or an accent makes no difference.
  function parts(text, q) {
    let as = "";
    const from = []; // each letter of `as` → where it is in `text`
    let i = 0;
    for (const c of text) {
      const n = /\s/.test(c) ? " " : M.norm(c);
      for (let k = 0; k < n.length; k++) from.push(i);
      as += n;
      i += c.length;
    }
    from.push(text.length);
    const hit = new Uint8Array(text.length);
    for (const w of wordsOf(q)) for (let at = as.indexOf(w); at >= 0; at = as.indexOf(w, at + w.length)) hit.fill(1, from[at], from[at + w.length]);
    const out = [];
    for (let a = 0, b = 0; a < text.length; a = b) {
      while (b < text.length && hit[b] === hit[a]) b++;
      out.push({ text: text.slice(a, b), hit: !!hit[a] });
    }
    return out;
  }
  return { held, search, scopes, parts };
}
