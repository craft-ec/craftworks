// WHAT MEDIA IS BROWSED BY (`packages/media-catalog.js`): node --test tools/media-catalog.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { make } from "../packages/media-catalog.js";
import { start as kindsOf } from "../packages/kinds.js";
const { of, details, artistsOf, pathOf, readPath, placesOf, spread } = make(await kindsOf());

let n = 0;
const item = (kind, title, meta = {}, more = {}) => ({ ref: `did:a/${++n}`, by: "did:a", kind, title, meta, at: n, files: [], ...more });
const names = (lib, by) => lib.groups(by).map(g => g.name);

test("one artist however written, two where two sing", () => {
  assert.deepEqual(artistsOf("Beyoncé feat. JAY-Z"), ["Beyoncé", "JAY-Z"]);
  assert.deepEqual(artistsOf("Mark Ronson (ft. Bruno Mars)"), ["Mark Ronson", "Bruno Mars"]);
  assert.deepEqual(artistsOf("Simon & Garfunkel"), ["Simon & Garfunkel"]);
  assert.deepEqual(artistsOf("Tyler, The Creator"), ["Tyler, The Creator"]);
  assert.deepEqual(artistsOf("Daft Punk"), ["Daft Punk"]);
  const lib = of([item("music", "a", { artist: "Beyoncé" }), item("music", "b", { artist: "BEYONCE " }), item("music", "c", { artist: "Beyoncé feat. JAY-Z" })]);
  assert.deepEqual(names(lib, "artist"), ["Beyoncé", "JAY-Z"]);
  assert.equal(lib.find("artist", ["beyonce"]).items.length, 3);
});
test("an album stands in its order; the same name by another artist is another album", () => {
  const lib = of([
    item("music", "Two", { artist: "A", album: "Greatest Hits", track: "2/3" }),
    item("music", "Disc two", { artist: "A", album: "Greatest Hits", track: "1", disc: "2" }),
    item("music", "One", { artist: "A feat. C", album: "greatest hits", track: "1" }),
    item("music", "Ten", { artist: "B", album: "Greatest Hits", track: "10" }),
  ]);
  assert.equal(lib.groups("album").length, 2);
  assert.deepEqual(lib.find("album", ["A", "Greatest Hits"]).items.map(i => i.title), ["One", "Two", "Disc two"]);
  assert.deepEqual(lib.within("album", lib.find("artist", ["C"]).items).map(g => g.sub), ["A"]);
});
test("a compilation is one album; two artists' hits are not", () => {
  const lib = of(["X", "Y", "Z"].map((artist, i) => item("music", artist, { artist, album: "Now 1", track: String(i + 1) })));
  assert.deepEqual(lib.groups("album").map(g => [g.name, g.sub, g.items.length]), [["Now 1", "Various artists", 3]]);
  assert.deepEqual(names(lib, "artist"), ["X", "Y", "Z"]);
});
test("a file's own tags count where nobody wrote the field, never over what was emptied", () => {
  const tags = { artist: "Nina Simone", album: "Pastel Blues", year: 1965, genre: "Jazz; Soul", track: 3 };
  assert.deepEqual(names(of([item("audio", "Sinnerman", {}, { files: [{ tags }] })]), "genre"), ["Jazz", "Soul"]);
  assert.equal(details(item("music", "x", { artist: "" }, { files: [{ tags }] })).artist, "");
  const p = details(item("podcast", "Ep", {}, { files: [{ tags: { artist: "Host", album: "The Show", genre: "News" } }] }));
  assert.deepEqual([p.show, p.host, p.artist, p.categories, p.genres], ["The Show", "Host", "", ["News"], []]);
});
test("shows by season and episode; a film's people; years newest first", () => {
  const lib = of([item("episode", "b", { show: "S", season: "2", episode: "1" }), item("episode", "a", { show: "S", season: "1", episode: "10" }), item("episode", "c", { show: "S", season: "1", episode: "2" }), item("movie", "F", { director: "Agnès Varda", cast: "Corinne Marchand, Agnès Varda", year: "1962" }), item("movie", "G", { year: "2001-05-01" })]);
  assert.deepEqual(lib.find("show", ["S"]).items.map(i => i.title), ["c", "a", "b"]);
  assert.deepEqual(names(lib, "person"), ["Agnès Varda", "Corinne Marchand"]);
  assert.deepEqual(names(lib, "year"), ["2001", "1962"]);
});
test("the same song uploaded twice stands once in its album", () => {
  const m = { artist: "A", album: "B", track: "1" };
  const lib = of([item("music", "Song", m), item("music", "song", m, { by: "did:b" })]);
  assert.equal(lib.groups("album")[0].items.length, 1);
  assert.equal(lib.items.length, 2);
});
test("an album two people uploaded is as new as its newest copy, and holds both people's songs", () => {
  const m = { artist: "A", album: "B", track: "1" };
  const [first, again] = [item("music", "Song", m, { at: 10 }), item("music", "Song", m, { by: "did:b", at: 90 })];
  const lib = of([again, first]);
  assert.equal(lib.groups("album")[0].at, 90);
  assert.deepEqual(lib.within("album", [again]).map(g => g.name), ["B"]);
  assert.deepEqual(lib.within("album", [first]).map(g => g.name), ["B"]);
});
test("what nothing places is unsorted", () => {
  const lib = of([item("audio", "memo"), item("music", "x", { genre: "Pop" })]);
  assert.deepEqual(lib.unsorted.map(i => i.title), ["memo"]);
});
test("an address holds any name", () => {
  for (const x of ["AC/DC", "Sigur Rós", "100%", "?", "a#b"]) assert.deepEqual(readPath(pathOf("album", x, "I/O")), { by: "album", names: [x, "I/O"] });
  assert.equal(readPath("p/did:a/1"), null);
  assert.equal(readPath("artist"), null);
  assert.deepEqual(placesOf(item("music", "x", { artist: "AC/DC", album: "Back in Black", year: "1980" })).map(p => p.path), ["artist/AC%2FDC", "album/AC%2FDC/Back%20in%20Black", "year/1980"]);
});

test("every catalog is its schema's: a book, a comic and an audiobook of one writer are under one name", () => {
  const its = [item("book", "The Dispossessed", { author: "Ursula K. Le Guin", publisher: "Harper", year: "1974" }), item("comic", "Earthsea", { writer: "URSULA K. LE GUIN" }), item("audiobook", "Part one", { author: "Ursula K. Le Guin", book: "The Left Hand of Darkness" })];
  assert.equal(of(its).find("author", ["ursula k. le guin"]).items.length, 3);
  assert.deepEqual(placesOf(its[0]).map(p => p.by), ["author", "publisher", "year"]);
  assert.deepEqual(placesOf(item("movie", "Alien", { director: "Ridley Scott", cast: "Sigourney Weaver, John Hurt", genre: "Horror" })).filter(p => p.by === "person").map(p => p.field), ["director", "cast", "cast"]);
  // (A photo's place is on no list.)
  assert.deepEqual(placesOf(item("photo", "Home", { location: "12 Some Street", taken: "2024-05-01" })).map(p => p.path), ["year/2024"]);
});
test("every catalog a schema names is one there is", async () => {
  const kinds = await kindsOf();
  for (const k of kinds.all())
    for (const by of kinds.catalogsOf(k)) assert.ok(kinds.catalogs()[by], `${k}: ${by}`);
});

test("a few from each place in turn: a busy one fills only what the others leave", () => {
  const its = [...Array.from({ length: 30 }, (_, i) => ({ ref: `busy${i}`, at: 100 - i, by: "busy" })), { ref: "a1", at: 9, by: "a" }, { ref: "b1", at: 8, by: "b" }, { ref: "a2", at: 7, by: "a" }];
  const refs = n => spread(its, i => i.by, n).map(i => i.ref);
  assert.deepEqual(refs(6), ["busy0", "a1", "b1", "busy1", "a2", "busy2"]);
  assert.equal(refs().length, its.length, "none left out where there is room");
  assert.deepEqual(spread([], i => i.by, 5), []);
});
