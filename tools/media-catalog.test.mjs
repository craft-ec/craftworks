// WHAT MEDIA IS BROWSED BY (`packages/media-catalog.js`): node --test tools/media-catalog.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { make } from "../packages/media-catalog.js";
import { start as kindsOf } from "../packages/kinds.js";
const make2 = make(await kindsOf());
const { of, details, artistsOf, pathOf, readPath, placesOf, spread } = make2;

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
  assert.deepEqual(placesOf(its[0]).map(p => p.by), ["work", "author", "publisher", "year"]);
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

// ONE TITLE, SEVERAL UPLOADS
const film = (by, title, meta, more = {}) => item("movie", title, meta, { by, files: [{ duration: 6000, height: 1080 }], ...more });
const TIDE = { director: "Mara Voss", year: "1998" };
test("a title's name without its edition; what is no edition stays", () => {
  const { nameOfTitle } = make2;
  assert.deepEqual(nameOfTitle("The Long Tide (Director's Cut)"), { name: "The Long Tide", edition: "Director's Cut", year: null });
  assert.deepEqual(nameOfTitle("The Long Tide [1080p] (1998)"), { name: "The Long Tide", edition: "1080p", year: 1998 });
  assert.deepEqual(nameOfTitle("The Long Tide - Extended Edition").name, "The Long Tide");
  for (const x of ["Dune (Part 2)", "Uncut", "The Final Cut", "Mission: Possible", "2001", "(1998)", "Spider-Man: No Way Home"]) assert.equal(nameOfTitle(x).name, x);
});
test("two uploads of one film are one title; a remake, and one that leaves something out, are not", () => {
  const a = film("did:a", "The Long Tide", TIDE), b = film("did:b", "THE LONG TIDE (Director's Cut)", { ...TIDE, year: "1999" });
  const remake = film("did:c", "The Long Tide", { director: "Ines Roth", year: "2023" }), bare = film("did:d", "The Long Tide", { director: "Mara Voss" });
  const lib = of([bare, remake, b, a]);
  assert.equal(lib.titles("film").length, 3);
  const t = lib.titleOf(b);
  assert.deepEqual(t.versions.map(v => v.ref), [a.ref, b.ref]);
  assert.deepEqual(t.maybe.map(v => v.ref), [bare.ref]);
  assert.deepEqual(lib.titleOf(bare).versions, [bare]);
  assert.deepEqual(t.about.get(b.ref).edition, "Director's Cut");
  const at = readPath(t.path);
  assert.deepEqual(at.names, ["The Long Tide"]);
  assert.equal(lib.titleAt(at.by, at.names[0], at.pick), t);
  assert.equal(lib.titleAt("film", "the long tide", ["Mara Voss", "1999"]), t, "a year beside");
  assert.equal(lib.titleAt("film", "the long tide"), t);
  assert.equal(readPath(lib.titleOf(remake).path).pick[1], "2023");
});
test("which plays first: of those trusted, the film itself, the best picture shown, the first made; never one of another length", () => {
  const old = film("did:a", "T", TIDE, { files: [{ duration: 6000, height: 720 }] });
  const fine = film("did:b", "T", TIDE, { files: [{ duration: 6010, height: 2160 }], counts: { view: 0 } });
  const full = film("did:c", "T", TIDE);
  const clip = film("did:d", "T", TIDE, { files: [{ duration: 90, height: 2160 }], counts: { view: 9999 } });
  const cut = film("did:e", "T (Extended Edition)", TIDE, { files: [{ duration: 7000, height: 2160 }] });
  const refs = o => of([clip, cut, full, fine, old], o).titles("film")[0].versions.map(v => v.ref);
  assert.deepEqual(refs(), [fine, full, old, cut, clip].map(v => v.ref));
  assert.deepEqual(refs({ trusts: it => it.by === "did:e" }).slice(0, 2), [cut.ref, fine.ref]);
  // Someone trusted put up the trailer first, then the film: the film plays, the trailer is last, whoever else's are there.
  const theirs = film("did:d", "T", TIDE, { files: [{ duration: 6000, height: 480 }] });
  const both = of([clip, theirs, full, fine], { trusts: it => it.by === "did:d" }).titles("film")[0].versions.map(v => v.ref);
  assert.equal(both[0], theirs.ref);
  assert.equal(both.at(-1), clip.ref);
});
test("a book by its writer whatever its year; a comic by its issue", () => {
  const lib = of([item("book", "Salt", { author: "Iris Lowe", year: "1980" }), item("book", "Salt", { author: "IRIS LOWE; Bo", year: "2018" }, { by: "did:b" }), item("book", "Salt", { author: "Other" }), item("comic", "Saga", { writer: "B", issue: "#1" }), item("comic", "Saga", { writer: "B", issue: "1" }), item("comic", "Saga", { writer: "B", issue: "2" })]);
  assert.deepEqual(lib.titles("work").map(t => t.versions.length), [2, 1]);
  assert.deepEqual(lib.titles("comic").map(t => t.versions.length), [2, 1]);
  const c = lib.titles("comic")[1], at = readPath(c.path);
  assert.equal(lib.titleAt("comic", at.names[0], at.pick), c);
});
test("a row has one of each title, where its first was", () => {
  const { titles } = make2;
  const a = film("did:a", "T", TIDE), song = item("music", "S", {}), b = film("did:b", "T", TIDE);
  assert.deepEqual(titles([b, song, a]).map(x => [x.item.ref, x.versions.length]), [[a.ref, 2], [song.ref, 1]]);
});
test("an album two people uploaded is one person's whole, the other's a version; what only one has is there", () => {
  const m = i => ({ artist: "A", album: "B", track: String(i) });
  const mine = [1, 2].map(i => item("music", `s${i}`, m(i)));
  const theirs = [1, 2, 3].map(i => item("music", `s${i}`, m(i), { by: "did:b" }));
  const who = o => of([...mine, ...theirs], o).groups("album")[0];
  assert.deepEqual(who().items.map(i => i.by), ["did:b", "did:b", "did:b"]);
  assert.deepEqual(who({ trusts: it => it.by === "did:a" }).items.map(i => i.by), ["did:a", "did:a", "did:b"]);
  assert.deepEqual(who().sources.map(s => [s.who, s.items.length]), [["did:b", 3], ["did:a", 2]]);
  assert.equal(of(mine).groups("album")[0].sources, null);
  const ep = (by, e, title) => item("episode", title, { show: "S", season: "1", episode: String(e) }, { by });
  const show = of([ep("did:a", 1, "Pilot"), ep("did:b", 1, "The pilot"), ep("did:b", 2, "Two")]).groups("show")[0];
  assert.deepEqual(show.items.map(i => i.title), ["The pilot", "Two"]);
});
test("a title's maker has a list too: its uploads are found there by the title's name", () => {
  const { madeBy, named } = make2;
  const it = (ref, kind, title, meta) => ({ ref, by: ref.split("/")[0], kind, title, meta, files: [], at: 1 });
  const cut = it("did:a/1", "movie", "The Tide (Director's Cut)", { director: "Mara Voss" });
  const other = it("did:a/2", "movie", "Salt", { director: "Mara Voss" });
  assert.deepEqual(madeBy("film", "Mara Voss"), { by: "person", names: ["Mara Voss"] });
  assert.deepEqual(madeBy("work", "Iris Lowe"), { by: "author", names: ["Iris Lowe"] });
  assert.equal(madeBy("album", "Nell Arden"), null);
  assert.equal(madeBy("film", undefined), null);
  assert.deepEqual(named([cut, other], "film", "the tide").map(x => x.ref), ["did:a/1"]);
});
