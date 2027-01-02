// MEDIA CATALOG, a capability with no UI and no node: what a library of songs, podcasts, films and shows is BROWSED BY —
// its artists, albums, shows, audiobooks, genres, years, categories and people, made from the items a page has read
// (so a group holds only what this person may open). Pure: the same for the browse pages, an item's page, the public bags (`catalog`), the tests
// (`node --test tools/media-catalog.test.mjs`).
//
// AN ITEM's DETAILS are its `meta`'s (`kinds`: its kind's fields, what its author wrote) and, for a field nobody wrote,
// its FILE's own tags (`files[].tags`, read at upload: `video-studio`) — so what was uploaded before a kind had the
// field, or as plain "Audio", is found all the same. A field its author EMPTIED ("") stays empty.
// NAMES are one name whatever their case, accents and spacing ("Beyoncé", "BEYONCE").
//
//   const M = await ctx.require("media-catalog");
//   M.details(item)              // { artist, artists, album, albumArtist, track, disc, year, genres, categories, show, … }
//   const lib = M.of(items)
//   lib.groups("album")          // [{ by, key, name, sub, path, items, cover, at, year }] — by: a catalog's name (`kinds`)
//   lib.find("album", ["Nina Simone", "Pastel Blues"])   // the one at that address, or null
//   lib.unsorted                 // the items no artist, show, author, genre or category places
//   lib.titles("film")           // ONE FILM, BOOK OR COMIC, however many uploaded it: [{ key, name, year, path, item, versions, … }]
//   lib.titleOf(item)            // the title it is a version of, or null
//   M.titles(items)              // a row's items, one for each title: [{ key, item, versions, title }]
//   M.of(items, { trusts, tall })   // whose come first (`trusts(item)`), and the height a picture is shown at: which version plays
//   M.pathOf("artist", "Nina Simone")          // "artist/Nina%20Simone": after a place's address (`where`)
//   M.placesOf(item)             // [{ by, name, path, field }]: the pages this item is on (its artist's, its album's …)
//   M.askOf(item)                // what a request asks for, or what an upload is, said alike: { of, t, w, f }
//   M.wants([{ ref, at, q }])    // requests for the same thing together: [{ key, of, name, title, makers, asks, … }]
//   M.wantName(want)            // what it is called, whole: "The Pier S1 E3: Low Tide"
//   M.answers(want, q)           // an upload (`q`: its `askOf`) is what these ask for
// (It is part of the catalogs' ADDRESSES, `catalog`: what changes it is a new version of theirs. Case by way of the capital,
// ß as ss and one sigma; the accents of Latin, Greek and Cyrillic gone, the marks of every other script kept: there they
// are the vowels and the sounds, and two names without them are one; dashes, quotes and what cannot be seen made alike.)
export const norm = s =>
  String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f\u00ad\u200b-\u200f\u2060\ufeff]/g, "").toLowerCase().toUpperCase().toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ς/g, "σ").replace(/[’‘‛′`´]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐‑‒–—−]/g, "-").normalize("NFC").replace(/\s+/g, " ").trim();
const clean = s => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
const several = (s, re) => {
  const seen = new Set();
  return String(s ?? "").split(re).map(clean).filter(x => x && !seen.has(norm(x)) && seen.add(norm(x)));
};
// WHO MADE IT, apart: "A; B", "A feat. B" are two — never "&" or "," (Simon & Garfunkel; Tyler, The Creator).
export const artistsOf = s => several(String(s ?? "").replace(/[([]\s*(?=(?:feat|ft)\b|featuring\b)([^)\]]*)[)\]]/gi, " $1"), /\s*;\s*|\s+(?:feat\.?|ft\.?|featuring)\s+/i);
// The first whole number in it ("3/12", "S02"); null: none.
export const number = s => {
  const m = /\d+/.exec(String(s ?? ""));
  return m ? Number(m[0]) : null;
};
const yearOf = s => {
  const m = /(?<!\d)(1[0-9]{3}|20[0-9]{2})(?!\d)/.exec(String(s ?? ""));
  return m ? Number(m[1]) : null;
};

// (A podcast's file names its show as the album, an audiobook's the book: as the players that write them do.)
const AS = { podcast: { show: "album", host: "artist", category: "genre", genre: "" }, audiobook: { book: "album", author: "artist", chapter: "track" } };
// The file's tag that says a kind's field; what its tags say it is (null: they do not).
export const tagFor = (kind, field) => AS[kind]?.[field] ?? field;
export const kindOf = tags => (/podcast/i.test(tags?.genre ?? "") ? "podcast" : /audio ?book/i.test(tags?.genre ?? "") ? "audiobook" : tags?.artist && (tags.album || tags.genre) ? "music" : null);

// WHAT ONE FIELD OF IT SAYS: its author's word, else its file's tag.
const fieldOf = it => {
  const own = it?.meta ?? {};
  const tags = it?.files?.find(f => f?.tags)?.tags ?? {};
  return name => clean(own[name] ?? tags[tagFor(it?.kind, name)]);
};
export function details(it) {
  const f = fieldOf(it);
  const music = !["podcast", "audiobook", "movie", "episode"].includes(it?.kind);
  const artist = music ? f("artist") : "";
  return {
    artist,
    artists: artistsOf(artist),
    albumArtist: music ? f("albumArtist") : "",
    album: music ? f("album") : "",
    track: number(f("track")),
    disc: number(f("disc")),
    year: yearOf(f("year")),
    genres: several(f("genre"), /\s*[;,]\s*/),
    categories: several(f("category"), /\s*[;,]\s*/),
    show: ["podcast", "episode"].includes(it?.kind) ? f("show") : "",
    season: number(f("season")),
    episode: number(f("episode")),
    host: it?.kind === "podcast" ? f("host") : "",
    book: it?.kind === "audiobook" ? f("book") : "",
    author: f(it?.kind === "comic" ? "writer" : "author"),
    chapter: number(f("chapter")),
    directors: it?.kind === "movie" ? several(f("director"), /\s*[;,]\s*/) : [],
    authors: artistsOf(f(it?.kind === "comic" ? "writer" : "author")),
    issue: norm(f("issue")).replace(/^#\s*/, ""),
    people: it?.kind === "movie" || it?.kind === "episode" ? [...new Set([...several(f("director"), /\s*[;,]\s*/), ...several(f("cast"), /\s*[;,]\s*/)])] : [],
  };
}

// A TITLE's NAME, apart from the EDITION and the year said at its end: "The Long Tide (Director's Cut)" → "The Long Tide",
// "Director's Cut". Only what is plainly an edition: "(Part 2)" and "(Live)" are its name. (Part of the catalogs' ADDRESSES,
// as `norm` is: what changes it is a new version of theirs.)
const EDITION = /\b(cut|edition|version|deluxe|remaster(ed)?|restored|extended|expanded|uncut|unrated|uncensored|theatrical|unabridged|abridged|anniversary|translat(ed|ion)|annotated|illustrated|imax|4k|uhd|hd|\d{3,4}p|blu-?ray|dvd)\b/i;
const YEAR = /^(1[0-9]{3}|20[0-9]{2})$/;
export function nameOfTitle(s) {
  let name = clean(s);
  const said = [];
  let year = null;
  for (;;) {
    const m = /^(.*\S)\s*(?:\(([^()]{1,60})\)|\[([^[\]]{1,60})\])$/.exec(name) ?? /^(.*\S)\s+[-–—:]\s+((?:the\s+)?[\p{L}\p{N}'’ ]{0,40}\b(?:cut|edition|version|remastered|unabridged|abridged|extended|uncut|unrated))$/iu.exec(name);
    const end = clean(m?.[2] ?? m?.[3]);
    if (!m || !(YEAR.test(end) || EDITION.test(end))) break;
    if (YEAR.test(end)) year ??= Number(end);
    else said.unshift(end);
    name = m[1];
  }
  return { name, edition: said.join(", "), year };
}

const enc = encodeURIComponent;
export const pathOf = (by, ...names) => [by, ...names.map(n => enc(String(n)))].join("/");
const VARIOUS = "Various artists";
// WHAT IT IS BROWSED BY: the CATALOGS its kind's schema declares (`kinds`: which fields name one, and how), here with how a
// group's items stand (`order`) and what one of several parts is called (`name`, `sub`).
const inOrder = (...keys) => (a, b) => {
  for (const k of keys) {
    const x = k(a), y = k(b);
    if (x !== y) return x == null ? 1 : y == null ? -1 : x < y ? -1 : 1;
  }
  return 0;
};
const title = x => norm(x.it.title);
const number_ = { season: x => x.d.season, episode: x => x.d.episode, chapter: x => x.d.chapter };
const VIEW = {
  album: { order: inOrder(x => x.d.disc ?? 1, x => x.d.track, title), name: n => n[1], sub: n => n[0] },
  show: { order: inOrder(number_.season, number_.episode, x => x.it.at ?? 0) },
  book: { order: inOrder(number_.chapter, title), name: n => n[1], sub: n => n[0] },
  author: { order: inOrder(x => norm(x.d.book), number_.chapter, title) },
  person: { order: inOrder(x => -(x.d.year ?? 0), title) },
};
// A PART's names, read from an item's fields (`f`) as the schema says.
const READ = {
  credits: artistsOf,
  list: s => several(s, /\s*[;,]\s*/),
  text: s => (clean(s) ? [clean(s)] : []),
  title: s => (clean(s) ? [nameOfTitle(s).name] : []),
  // (An item's tags as they are kept, a list: `entriesOf`. Of an adult item, none.)
  tags: xs => (Array.isArray(xs) && !xs.includes("nsfw") ? xs.filter(t => typeof t === "string" && norm(t)).slice(0, 10) : []),
  year: s => (yearOf(s) ? [String(yearOf(s))] : []),
};
// Every entry a catalog has for it: each its parts' names ([["Nina Simone", "Pastel Blues"]]).
function namesIn(spec, f) {
  if (spec.parts.length === 1) return spec.parts[0].of.flatMap(k => READ[spec.parts[0].as](f(k))).filter(n => n !== VARIOUS).map(n => [n]);
  const names = spec.parts.map(p => p.or.flatMap(k => READ[p.as](f(k)))[0] ?? "");
  return names.at(-1) ? [names] : [];
}
const keyOf = names => names.map(norm).join("\n");
const nameOf = (by, names) => (VIEW[by]?.name ?? (n => n[0]))(names);

// A COMPILATION whose files name no album artist — three or more artists' numbered songs, no number twice, one album
// name from one uploader — is one album by "Various artists", not an album a song.
function compilations(all) {
  const by = new Map();
  for (const x of all) if (x.d.album && !x.d.albumArtist) (by.get(`${x.it.by}\n${norm(x.d.album)}`) ?? by.set(`${x.it.by}\n${norm(x.d.album)}`, []).get(`${x.it.by}\n${norm(x.d.album)}`)).push(x);
  for (const xs of by.values()) {
    const nos = xs.map(x => `${x.d.disc ?? 1}.${x.d.track}`);
    if (new Set(xs.map(x => norm(x.d.artists[0]))).size < 3 || xs.some(x => x.d.track == null) || new Set(nos).size < nos.length) continue;
    for (const x of xs) x.d = { ...x.d, albumArtist: VARIOUS };
  }
}

// AN ITEM THAT IS ALREADY THERE: the same song uploaded twice (its name and who made it) stands once in an album and on its artist's page,
// that of somebody trusted kept, else the first made; every copy is in the whole list.
const songOf = x => `${title(x)}\n${norm(x.d.artist)}\n${x.d.disc ?? 1}\n${x.d.track}`;
const older = (a, b) => (a.it.at ?? 0) - (b.it.at ?? 0) || (a.it.ref < b.it.ref ? -1 : 1);
const once = (xs, trusts) => {
  const first = new Map();
  for (const x of xs) {
    const k = songOf(x);
    const had = first.get(k);
    if (!had || trusts(x.it) - trusts(had.it) > 0 || (trusts(x.it) === trusts(had.it) && older(x, had) < 0)) first.set(k, x);
  }
  const kept = new Set(first.values());
  return xs.filter(x => kept.has(x));
};
// THE SAME ALBUM, SHOW OR AUDIOBOOK FROM SEVERAL PEOPLE: one person's is shown whole — of those trusted first, then who has
// the most of it, then the first made — and of the others' only what that one does not have. (Never a song from each: two
// rips, two narrators in turn.) `sources`: whose there are, where any part is there twice; else null.
const PART = {
  album: songOf,
  show: x => (x.it.kind === "episode" && x.d.episode != null ? `${x.d.season ?? 1}.${x.d.episode}` : `${x.d.season}.${x.d.episode}.${title(x)}`),
  book: x => (x.d.chapter != null ? `${x.d.chapter}` : title(x)),
};
function oneOfEach(by, xs, trusts) {
  const from = new Map();
  for (const x of xs) (from.get(x.it.by) ?? from.set(x.it.by, []).get(x.it.by)).push(x);
  const all = [...from].map(([who, xs]) => ({ who, xs, trusted: xs.some(x => trusts(x.it)), parts: new Set(xs.map(PART[by])), first: [...xs].sort(older)[0] }));
  all.sort((a, b) => b.trusted - a.trusted || b.parts.size - a.parts.size || older(a.first, b.first));
  const has = new Set();
  const kept = [];
  let twice = false;
  for (const s of all) {
    const mine = by === "album" ? once(s.xs, trusts) : s.xs;
    for (const x of mine) has.has(PART[by](x)) ? (twice = true) : kept.push(x);
    s.parts.forEach(p => has.add(p));
  }
  return { xs: kept, sources: twice ? all : null };
}

// A FEW FROM EACH: `n` of these, each place (`placeOf`) giving one in turn — its first, then its second … — so a busy one
// fills only what the others leave. In that order: the firsts, the seconds …
export function spread(items, placeOf, n = Infinity) {
  const by = new Map();
  for (const it of items) (by.get(placeOf(it)) ?? by.set(placeOf(it), []).get(placeOf(it))).push(it);
  const lines = [...by.values()];
  const out = [];
  for (let k = 0; out.length < n && lines.some(l => k < l.length); k++) for (const l of lines) if (k < l.length && out.length < n) out.push(l[k]);
  return out;
}

// MADE FOR the schemas (`kinds`): what each kind is browsed by is theirs to say.
export function make(kinds) {
  const newest = (a, b) => kinds.newer(a.it, b.it);
  const SPECS = kinds.catalogs();
  // …and back: `album/Nina%20Simone/Pastel%20Blues` → { by, names }, or null. (A broken escape: as it is written.)
  function readPath(sub) {
    const [by, ...rest] = String(sub ?? "").split("/");
    if (!SPECS[by] || SPECS[by].says || !rest.length) return null;
    const names = rest.map(x => { try { return decodeURIComponent(x); } catch { return x; } });
    // (A title's: its name is its list's; the rest says which of that name.)
    return SPECS[by].title ? { by, names: names.slice(0, 1), pick: names.slice(1) } : { by, names };
  }

  // THE ENTRIES a catalog has for an item (`d`: its details, where they were worked out over the whole — a compilation's
  // album artist), where its kind goes in that catalog.
  function entriesOf(by, it, d = null) {
    if (!kinds.catalogsOf(it?.kind).includes(by)) return [];
    const f = fieldOf(it);
    return namesIn(SPECS[by], name => (name === "tags" ? it.meta?.tags : name === "title" ? clean(it.title) : name === "albumArtist" && d?.albumArtist ? d.albumArtist : f(name)));
  }

  const TITLED = Object.keys(SPECS).filter(by => SPECS[by].title);
  // A TITLE's OTHER LIST: whoever made it has one too, and every upload that counts as this title names them. Nodes let go of
  // a list nobody reads, and one put back by one uploader has only theirs: what either list has is shown.
  const MAKERS = { film: "person", work: "author", comic: "author" };
  const madeBy = (by, maker) => (maker && MAKERS[by] ? { by: MAKERS[by], names: [maker] } : null);
  const named = (items, by, name) => items.filter(it => placesOf(it).some(p => p.by === by && p.key === keyOf([name])));
  function of(items, { trusts = () => false, tall = 1080 } = {}) {
    const all = (items ?? []).filter(Boolean).map(it => ({ it, d: details(it) }));
    compilations(all);
    const dOf = new Map(all.map(x => [x.it.ref, x.d]));
    const made = new Map(); // dimension → Map(key → group)
    const groupsOf = by => {
      if (made.has(by)) return made.get(by);
      const D = VIEW[by] ?? {};
      const m = new Map();
      for (const x of all)
        for (const names of new Map(entriesOf(by, x.it, x.d).map(n => [keyOf(n), n])).values()) {
          const k = keyOf(names);
          (m.get(k) ?? m.set(k, { by, key: k, spelled: new Map(), xs: [] }).get(k)).xs.push(x);
          const s = m.get(k).spelled;
          const as = JSON.stringify(names);
          s.set(as, (s.get(as) ?? 0) + 1);
        }
      for (const [k, g] of m) {
        // Its name as most write it.
        const names = JSON.parse([...g.spelled].sort((a, b) => b[1] - a[1])[0][0]);
        const { xs: one, sources } = PART[by] ? oneOfEach(by, g.xs, trusts) : { xs: by === "artist" ? once(g.xs, trusts) : [...g.xs], sources: null };
        const xs = one.sort(D.order ?? newest);
        const years = xs.map(x => x.d.year).filter(Boolean);
        m.set(k, {
          by,
          key: k,
          names,
          name: nameOf(by, names),
          sub: D.sub?.(names) ?? "",
          path: pathOf(by, ...names),
          items: xs.map(x => x.it),
          all: g.xs.map(x => x.it), // (every copy of a song uploaded twice)
          sources: sources?.map(s => ({ who: s.who, trusted: s.trusted, items: (by === "album" ? once(s.xs, trusts) : s.xs).sort(D.order ?? newest).map(x => x.it) })) ?? null,
          cover: [...xs].sort((a, b) => (b.it.counts?.view ?? 0) - (a.it.counts?.view ?? 0)).map(x => x.it.files?.find(f => f?.preview)?.preview).find(Boolean) ?? null,
          // (Every copy counts here: an album somebody else had uploaded already is new again, and holds the new copy's songs.)
          refs: new Set(g.xs.map(x => x.it.ref)),
          at: g.xs.reduce((t, x) => Math.max(t, kinds.dated(x.it.at)), 0),
          views: xs.reduce((n, x) => n + (x.it.counts?.view ?? 0), 0),
          year: years.length ? Math.max(...years) : null,
        });
      }
      made.set(by, m);
      return m;
    };
    // ---- TITLES. Two uploads are ONE only where what they say agrees: the name, who made it (one of them at least), a film's year
    // to within one, a comic's issue. One that leaves something out, and fits one title only, may be it (`maybe`) and
    // keeps its own card: a wrong match is worse than two cards.
    const some = (a, b) => a.some(x => b.some(y => norm(x) === norm(y)));
    // WHICH PLAYS: of those trusted first, then the film as it was made before other cuts of it, the best picture this
    // screen shows, the first made. (Never by views: they can be made up.) One much shorter or longer than the rest
    // is not the film: last, whoever's it is. (How long the film is, those trusted say, where any is: strangers' many cannot
    // make theirs the odd one.)
    function inTurn(xs) {
      const one = new Map();
      for (const x of xs) if (x.long > (one.get(x.it.by)?.long ?? 0)) one.set(x.it.by, x); // (a person counts once, by their longest: a trailer put up first is not the film's length)
      const said = [...one.values()].filter(x => x.trusted);
      const lengths = (said.length ? said : [...one.values()]).map(x => x.long).sort((a, b) => a - b);
      const usual = lengths[Math.floor(lengths.length / 2)] ?? null;
      for (const x of xs) x.odd = !!(usual && x.long && (x.long < usual * 0.6 || x.long > usual / 0.6));
      const seen = x => Math.min(x.height, tall);
      return xs.sort((a, b) => a.odd - b.odd || b.trusted - a.trusted || !!a.edition - !!b.edition || seen(b) - seen(a) || older(a, b));
    }
    const titled = new Map(); // by → its titles
    function titlesOf(by) {
      if (titled.has(by)) return titled.get(by);
      const { makers, year: dated = false, issue: numbered = false } = SPECS[by].title;
      const named = new Map(); // a name → what is under it
      for (const x of all) {
        if (!kinds.catalogsOf(x.it.kind).includes(by) || !clean(x.it.title)) continue;
        const t = nameOfTitle(x.it.title);
        const f = x.it.files?.find(f => f?.duration || f?.height) ?? x.it.files?.[0];
        const y = { it: x.it, d: x.d, name: t.name, edition: t.edition, makers: x.d[makers], year: x.d.year ?? t.year, issue: x.d.issue, trusted: !!trusts(x.it), long: f?.duration ?? 0, height: f?.height ? kinds.linesOf(f) : 0 };
        (named.get(norm(t.name)) ?? named.set(norm(t.name), []).get(norm(t.name))).push(y);
      }
      const out = [];
      for (const [key, ys] of named) {
        const full = x => x.makers.length && (!dated || x.year);
        const agrees = (c, x) => some(c.makers, x.makers) && (!dated || Math.abs(c.year - x.year) <= 1) && (!numbered || c.issue === x.issue);
        const may = (c, x) => (!x.makers.length || some(c.makers, x.makers)) && (!dated || !x.year || Math.abs(c.year - x.year) <= 1) && (!numbered || !x.issue || c.issue === x.issue);
        const here = [];
        for (const x of ys.sort(older)) {
          if (!full(x)) continue;
          const c = here.find(c => agrees(c, x));
          if (c) c.xs.push(x);
          else here.push({ makers: x.makers, year: x.year, issue: x.issue, xs: [x], maybe: [] });
        }
        const sure = [...here];
        for (const x of ys) {
          if (full(x)) continue;
          const fits = sure.filter(c => may(c, x));
          if (fits.length === 1) fits[0].maybe.push(x);
          here.push({ makers: x.makers, year: x.year, issue: x.issue, xs: [x], maybe: [], loose: true });
        }
        for (const c of here) {
          const xs = inTurn(c.xs);
          const first = xs[0];
          const pick = c.loose ? [`~${first.it.ref}`] : [c.makers[0], ...(numbered ? [c.issue || "-"] : dated ? [String(c.year)] : [])];
          const pictured = xs.find(x => x.it.files?.some(f => f?.preview)) ?? null;
          out.push({
            by,
            // (The same whoever looks and whatever else was read: a card is not made again for one more version.)
            key: c.loose ? first.it.ref : [by, key, ...pick.map(norm)].join("\n"),
            named: key,
            name: first.name,
            pick,
            path: pathOf(by, first.name, ...pick),
            makers: first.makers,
            year: dated ? first.year : null,
            issue: numbered ? c.issue : "",
            loose: !!c.loose,
            item: first.it,
            versions: xs.map(x => x.it),
            maybe: inTurn(c.maybe).map(x => x.it),
            cover: pictured?.it.files.find(f => f?.preview).preview ?? null,
            coverBy: pictured && pictured !== first ? pictured.it.by : null,
            about: new Map([...c.xs, ...c.maybe].map(x => [x.it.ref, { edition: x.edition, odd: x.odd, trusted: x.trusted, height: x.height, long: x.long }])),
          });
        }
      }
      titled.set(by, out);
      return out;
    }
    const titleBy = new Map(); // by → an item's ref → its title
    function titleOf(it) {
      const by = kinds.catalogsOf(it?.kind).find(by => SPECS[by].title);
      if (!by) return null;
      if (!titleBy.has(by)) titleBy.set(by, new Map(titlesOf(by).flatMap(t => t.versions.map(v => [v.ref, t]))));
      return titleBy.get(by).get(it.ref) ?? null;
    }
    // The one at an address: who made it and when as said there; else the one of that name most uploaded.
    function titleAt(by, name, pick = []) {
      const ts = titlesOf(by).filter(t => t.named === norm(name));
      const near = t => t.makers.some(m => norm(m) === norm(pick[0])) + (pick[1] !== undefined && (t.issue ? t.issue === norm(pick[1]) : Math.abs((t.year ?? 0) - Number(pick[1])) <= 1));
      if (pick[0]) return ts.find(t => t.pick.map(norm).join("\n") === pick.map(norm).join("\n")) ?? ts.filter(t => !t.loose && near(t) === pick.length)[0] ?? null;
      return ts.sort((a, b) => a.loose - b.loose || b.versions.length - a.versions.length)[0] ?? null;
    }
    const NAMED = { year: (a, b) => Number(b.name) - Number(a.name) };
    return {
      items: all.map(x => x.it),
      details: it => dOf.get(it.ref) ?? details(it),
      groups: by => [...groupsOf(by).values()].sort(NAMED[by] ?? ((a, b) => norm(a.name).localeCompare(norm(b.name)) || norm(a.sub).localeCompare(norm(b.sub)))),
      titles: by => titlesOf(by),
      titleOf,
      titleAt,
      find: (by, names) => groupsOf(by).get(keyOf(names)) ?? null,
      // The groups of `by` that hold any of these items (an artist's albums, a genre's artists).
      within: (by, its) => {
        const refs = [...new Set(its.map(i => i.ref))];
        return [...groupsOf(by).values()].filter(g => refs.some(r => g.refs.has(r)));
      },
      unsorted: all.filter(x => !x.d.artists.length && !x.d.show && !x.d.author && !x.d.genres.length && !x.d.categories.length && !x.d.people.length).map(x => x.it),
    };
  }

  // THE PAGES AN ITEM IS ON, by the field that names each (an item's page links its artist, its album …).
  // (The field a name stands in: a film's director, not its cast.)
  const fieldFor = (by, it, names) => {
    const { of: every, or, as } = SPECS[by].parts.at(-1);
    return every?.find(k => READ[as](fieldOf(it)(k)).some(n => norm(n) === norm(names.at(-1)))) ?? (every ?? or)[0];
  };
  function placesOf(it) {
    return kinds.catalogsOf(it?.kind).filter(by => !SPECS[by].says).flatMap(by => entriesOf(by, it).map(names => ({ by, names, key: keyOf(names), name: nameOf(by, names), path: pathOf(by, ...names), field: fieldFor(by, it, names) })));
  }
  // A ROW's ITEMS, one for each title, in the row's order: { key, item, versions, title } (what is no title's: itself).
  function titles(items, o) {
    const lib = o?.lib ?? of(items, o);
    const out = new Map();
    for (const it of items) {
      const t = lib.titleOf(it);
      const key = t?.key ?? it.ref;
      if (!out.has(key)) out.set(key, { key, item: t?.item ?? it, versions: t?.versions ?? [it], title: t && t.versions.length > 1 ? t : null });
    }
    return [...out.values()];
  }
  // ---- WHAT IS ASKED FOR (`requests`; `kinds.asks` says what tells one from another)
  // WHAT AN ITEM ASKS FOR, OR IS: its kind, its title, the fields that tell it apart. (`w`: a request that names no title:
  // the whole album, the whole show.) Short: it is carried in a public list's entry.
  function askOf(it) {
    const of = it?.kind === "request" ? it.meta?.of : it?.kind;
    const spec = kinds.asks(of);
    if (!spec) return null;
    const f = fieldOf(it?.kind === "request" ? { ...it, kind: of } : it);
    const said = Object.fromEntries([spec.by, of === "music" ? "albumArtist" : null, of === "audiobook" ? "book" : null, spec.whole, ...(spec.part ?? []), spec.year ? "year" : null].filter(Boolean).map(k => [k, f(k)]).filter(([, v]) => v));
    return { of, t: clean(it.title), ...(it.kind === "request" && it.meta?.whole ? { w: 1 } : {}), f: said };
  }
  // …read: its name and which one of that name (its `key`), who made it, when. Null: it says nothing that can be read.
  const makersIn = (spec, f) => (spec.by ? READ[spec.by === "director" ? "list" : "credits"](f[spec.by] || (spec.whole === "album" ? f.albumArtist : "")) : []);
  function wantOf(q) {
    const spec = kinds.asks(q?.of);
    if (!spec || typeof q.f !== "object" || !q.f) return null;
    const f = Object.fromEntries(Object.entries(q.f).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, clean(v)]));
    const t = nameOfTitle(typeof q.t === "string" ? q.t : "");
    const whole = !!(spec.whole && q.w && f[spec.whole]);
    const shown = spec.part?.includes("episode");
    const name = whole ? f[spec.whole] : shown ? f.show || t.name : (q.of === "audiobook" && f.book) || t.name;
    if (!norm(name)) return null;
    const no = shown ? number(f.episode) : null;
    const season = shown ? number(f.season) : null;
    const issue = spec.part?.includes("issue") ? norm(f.issue).replace(/^#\s*/, "") : "";
    const part = shown ? (no !== null ? `e${season ?? 1}.${no}` : whole ? `s${season ?? ""}` : f.show ? `t${norm(t.name)}` : "") : issue ? `i${issue}` : whole ? "whole" : "";
    return { of: q.of, name, named: norm(name), part, whole, key: [q.of, norm(name), part].join("\n"), title: t.name, season, episode: no, issue, makers: makersIn(spec, f), year: spec.year ? yearOf(f.year) ?? t.year : null, album: q.of === "music" && !whole ? f.album ?? "" : "" };
  }
  // WHAT IT IS CALLED, whole: "Harbour Lights (the whole album)", "The Pier, season 2", "The Pier S1 E3: Low Tide".
  const wantName = g => {
    if (g.whole) return g.of === "music" ? `${g.name} (the whole album)` : g.season != null ? `${g.name}, season ${g.season}` : `${g.name} (the whole show)`;
    if (g.of === "episode" || g.of === "podcast") {
      const no = g.episode != null ? (g.season != null ? ` S${g.season} E${g.episode}` : `, episode ${g.episode}`) : "";
      return g.title && g.title !== g.name ? `${g.name}${no}: ${g.title}` : `${g.name}${no}`;
    }
    return g.issue ? `${g.name} #${g.issue}` : g.name;
  };
  const agree = (a, b) => (!a.makers.length || !b.makers.length || a.makers.some(x => b.makers.some(y => norm(x) === norm(y)))) && (!a.year || !b.year || Math.abs(a.year - b.year) <= 1);
  // THE SAME THING ASKED FOR, together: one that says who made it and when stands first; one that leaves something out
  // joins it where it can be that one only, and stands apart where it could be several.
  function wants(list) {
    const named = new Map();
    for (const x of list) {
      const w = wantOf(x.q);
      if (w) (named.get(w.key) ?? named.set(w.key, []).get(w.key)).push({ x, w });
    }
    const out = [];
    const says = w => (w.makers.length ? 2 : 0) + (w.year ? 1 : 0);
    for (const ys of named.values()) {
      const here = [];
      for (const { x, w } of ys.sort((a, b) => says(b.w) - says(a.w) || (a.x.at ?? 0) - (b.x.at ?? 0) || (a.x.ref < b.x.ref ? -1 : 1))) {
        const fits = here.filter(g => agree(g, w));
        if (fits.length === 1 || (fits.length && says(w) === 3)) {
          fits[0].asks.push(x);
          fits[0].year ??= w.year;
        } else here.push({ ...w, asks: [x] });
      }
      for (const g of here) out.push({ ...g, key: [g.key, norm(g.makers[0]), g.year ?? ""].join("\n") });
    }
    return out;
  }
  // AN UPLOAD THAT IS IT. (Of an album or a show asked for whole: any song, any episode of it.)
  function answers(want, q) {
    const spec = kinds.asks(q?.of);
    if (!spec || q.of !== want.of || !q.f) return false;
    const is = wantOf({ ...q, w: 0 });
    if (want.whole) return norm(q.f[spec.whole]) === want.named && (want.season == null || number(q.f.season) === want.season) && agree(want, is ?? { makers: makersIn(spec, q.f), year: null });
    if (!is || is.named !== want.named || !agree(want, is)) return false;
    if (!want.part.startsWith("t") && want.episode === null) return is.part === want.part;
    return want.episode !== null ? is.episode === want.episode && (want.season === null || is.season === null || is.season === want.season) : norm(is.title) === norm(want.title);
  }
  const DIMENSIONS = Object.fromEntries(Object.entries(SPECS).map(([by, c]) => [by, { one: c.label, many: c.plural }]));
  return { details, of, titles, titled: by => TITLED.includes(by), madeBy, named, askOf, wantOf, wantName, wants, answers, nameOfTitle, tagFor, kindOf, placesOf, pathOf, readPath, norm, keyOf, artistsOf, number, spread, DIMENSIONS };
}

export async function start(ctx) {
  return make(await ctx.require("kinds"));
}
