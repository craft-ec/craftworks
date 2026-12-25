// MEDIA CATALOG, a capability with no UI and no node: what a library of songs, podcasts, films and shows is BROWSED BY —
// its artists, albums, shows, audiobooks, genres, years, categories and people, made from the items a page has read
// (so a group holds only what this person may open). Pure: the same for the browse pages, an item's page, the tests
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
//   lib.groups("album")          // [{ by, key, name, sub, path, items, cover, at, year }] — by: DIMENSIONS' names
//   lib.find("album", ["Nina Simone", "Pastel Blues"])   // the one at that address, or null
//   lib.unsorted                 // the items no artist, show, author, genre or category places
//   M.pathOf("artist", "Nina Simone")          // "artist/Nina%20Simone": after a place's address (`where`)
//   M.placesOf(item)             // [{ by, name, path, field }]: the pages this item is on (its artist's, its album's …)
export const norm = s => String(s ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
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
const AS = { podcast: { show: "album", host: "artist", category: "genre" }, audiobook: { book: "album", author: "artist", chapter: "track" } };
// The file's tag that says a kind's field; what its tags say it is (null: they do not).
export const tagFor = (kind, field) => AS[kind]?.[field] ?? field;
export const kindOf = tags => (/podcast/i.test(tags?.genre ?? "") ? "podcast" : /audio ?book/i.test(tags?.genre ?? "") ? "audiobook" : tags?.artist && (tags.album || tags.genre) ? "music" : null);

export function details(it) {
  const own = it?.meta ?? {};
  const tags = it?.files?.find(f => f?.tags)?.tags ?? {};
  const f = name => clean(own[name] ?? tags[tagFor(it?.kind, name)]);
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
    genres: several(it?.kind === "podcast" ? own.genre : f("genre"), /\s*[;,]\s*/),
    categories: several(f("category"), /\s*[;,]\s*/),
    show: ["podcast", "episode"].includes(it?.kind) ? f("show") : "",
    season: number(f("season")),
    episode: number(f("episode")),
    host: it?.kind === "podcast" ? f("host") : "",
    book: it?.kind === "audiobook" ? f("book") : "",
    author: it?.kind === "audiobook" ? f("author") : "",
    chapter: number(f("chapter")),
    people: it?.kind === "movie" || it?.kind === "episode" ? [...new Set([...several(f("director"), /\s*[;,]\s*/), ...several(f("cast"), /\s*[;,]\s*/)])] : [],
  };
}

const enc = encodeURIComponent;
export const pathOf = (by, ...names) => [by, ...names.map(n => enc(String(n)))].join("/");
// …and back: `album/Nina%20Simone/Pastel%20Blues` → { by, names }, or null. (A broken escape: as it is written.)
export function readPath(sub) {
  const [by, ...rest] = String(sub ?? "").split("/");
  if (!DIMENSIONS[by] || !rest.length) return null;
  return { by, names: rest.map(x => { try { return decodeURIComponent(x); } catch { return x; } }) };
}

const VARIOUS = "Various artists";
// WHAT IT IS BROWSED BY. `of(d, it)`: the groups an item is in, each by its names (its address); `order`: how a group's
// items stand; `name`, `sub`: what it is called.
const inOrder = (...keys) => (a, b) => {
  for (const k of keys) {
    const x = k(a), y = k(b);
    if (x !== y) return x == null ? 1 : y == null ? -1 : x < y ? -1 : 1;
  }
  return 0;
};
const newest = (a, b) => (b.it.at ?? 0) - (a.it.at ?? 0);
const title = x => norm(x.it.title);
export const DIMENSIONS = {
  artist: { one: "Artist", many: "Artists", of: d => [...d.artists, ...artistsOf(d.albumArtist)].filter(n => n !== VARIOUS).map(n => [n]), order: newest },
  album: { one: "Album", many: "Albums", of: d => (d.album ? [[artistsOf(d.albumArtist)[0] ?? d.artists[0] ?? "", d.album]] : []), order: inOrder(x => x.d.disc ?? 1, x => x.d.track, title), name: n => n[1], sub: n => n[0] },
  show: { one: "Show", many: "Shows", of: d => (d.show ? [[d.show]] : []), order: inOrder(x => x.d.season, x => x.d.episode, x => x.it.at ?? 0) },
  book: { one: "Audiobook", many: "Audiobooks", of: (d, it) => (it.kind === "audiobook" ? [[d.author, d.book || it.title]] : []), order: inOrder(x => x.d.chapter, title), name: n => n[1], sub: n => n[0] },
  author: { one: "Author", many: "Authors", of: d => (d.author ? [[d.author]] : []), order: inOrder(x => norm(x.d.book), x => x.d.chapter, title) },
  person: { one: "Person", many: "People", of: d => d.people.map(n => [n]), order: inOrder(x => -(x.d.year ?? 0), title) },
  genre: { one: "Genre", many: "Genres", of: d => d.genres.map(n => [n]), order: newest },
  category: { one: "Category", many: "Categories", of: d => d.categories.map(n => [n]), order: newest },
  year: { one: "Year", many: "Years", of: d => (d.year ? [[String(d.year)]] : []), order: newest },
};
const keyOf = names => names.map(norm).join("\n");
const nameOf = (by, names) => (DIMENSIONS[by].name ?? (n => n[0]))(names);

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
// the first made kept; every copy is in the whole list.
const once = xs => {
  const first = new Map();
  for (const x of xs) {
    const k = `${title(x)}\n${norm(x.d.artist)}\n${x.d.disc ?? 1}\n${x.d.track}`;
    const had = first.get(k);
    if (!had || (x.it.at ?? 0) < (had.it.at ?? 0)) first.set(k, x);
  }
  return xs.filter(x => [...first.values()].includes(x));
};

export function of(items) {
  const all = (items ?? []).filter(Boolean).map(it => ({ it, d: details(it) }));
  compilations(all);
  const dOf = new Map(all.map(x => [x.it.ref, x.d]));
  const made = new Map(); // dimension → Map(key → group)
  const groupsOf = by => {
    if (made.has(by)) return made.get(by);
    const D = DIMENSIONS[by];
    const m = new Map();
    for (const x of all)
      for (const names of new Map(D.of(x.d, x.it).map(n => [keyOf(n), n])).values()) {
        const k = keyOf(names);
        (m.get(k) ?? m.set(k, { by, key: k, spelled: new Map(), xs: [] }).get(k)).xs.push(x);
        const s = m.get(k).spelled;
        const as = JSON.stringify(names);
        s.set(as, (s.get(as) ?? 0) + 1);
      }
    for (const [k, g] of m) {
      // Its name as most write it.
      const names = JSON.parse([...g.spelled].sort((a, b) => b[1] - a[1])[0][0]);
      const xs = (by === "album" || by === "artist" ? once(g.xs) : g.xs).sort(D.order);
      const years = xs.map(x => x.d.year).filter(Boolean);
      m.set(k, {
        by,
        key: k,
        names,
        name: nameOf(by, names),
        sub: D.sub?.(names) ?? "",
        path: pathOf(by, ...names),
        items: xs.map(x => x.it),
        cover: [...xs].sort((a, b) => (b.it.counts?.view ?? 0) - (a.it.counts?.view ?? 0)).map(x => x.it.files?.find(f => f?.preview)?.preview).find(Boolean) ?? null,
        at: Math.max(0, ...xs.map(x => x.it.at ?? 0)),
        views: xs.reduce((n, x) => n + (x.it.counts?.view ?? 0), 0),
        year: years.length ? Math.max(...years) : null,
      });
    }
    made.set(by, m);
    return m;
  };
  const NAMED = { year: (a, b) => Number(b.name) - Number(a.name) };
  return {
    items: all.map(x => x.it),
    details: it => dOf.get(it.ref) ?? details(it),
    groups: by => [...groupsOf(by).values()].sort(NAMED[by] ?? ((a, b) => norm(a.name).localeCompare(norm(b.name)) || norm(a.sub).localeCompare(norm(b.sub)))),
    find: (by, names) => groupsOf(by).get(keyOf(names)) ?? null,
    // The groups of `by` that hold any of these items (an artist's albums, a genre's artists).
    within: (by, its) => {
      const refs = new Set(its.map(i => i.ref));
      return [...groupsOf(by).values()].filter(g => g.items.some(i => refs.has(i.ref)));
    },
    unsorted: all.filter(x => !x.d.artists.length && !x.d.show && !x.d.author && !x.d.genres.length && !x.d.categories.length && !x.d.people.length).map(x => x.it),
  };
}

// THE PAGES AN ITEM IS ON, by the field that names each (an item's page links its artist, its album …).
export function placesOf(it) {
  const d = details(it);
  const FIELD = { artist: "artist", album: "album", show: "show", book: "book", author: "author", person: "cast", genre: "genre", category: "category", year: "year" };
  return Object.entries(DIMENSIONS).flatMap(([by, D]) => D.of(d, it).map(names => ({ by, name: nameOf(by, names), path: pathOf(by, ...names), field: FIELD[by] })));
}

export async function start() {
  return { details, of, tagFor, kindOf, placesOf, pathOf, readPath, norm, artistsOf, number, DIMENSIONS };
}
