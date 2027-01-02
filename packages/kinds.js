// KINDS, a capability: what a piece of CONTENT is — the one catalog every app reads (after handcraft's content
// architecture). Four layers:
// - DOMAIN: video, audio, image, document, file, text — DERIVED from the kind, never stored.
// - KIND (the atomic type): what the item IS — a Movie, a Podcast, a Post — each with its own fields (`meta`). A
//   video tutorial is a `video` tagged "Tutorial", not a kind of its own: kinds do not overlap.
// - CONTEXT: tags (genre, theme, purpose) — the `tags` capability, free to grow.
// - BUNDLE: a set that IS an item of its own — an album, a course, a collection — naming its MEMBERS in order
//   (`meta.members`: refs), of ANY kind across capabilities (a course: videos, a book, posts). Not a tag (a tag labels
//   items from outside; a bundle holds them): its own page, comments, votes, audience, traded as one (TOKEN.md §4).
//   Its own domain (`bundle`, a capability a space enables), managed by the Bundle app.
// An APP is a lens on a domain: Videos shows the video domain, Board the text domain (posts).
//
//   const kinds = await ctx.require("kinds");
//   kinds.of("movie")        // { kind, domain: "video", label: "Movie", fields: ["year", …] } or null
//   kinds.domain("short")    // "video"
//   kinds.isShort(item)      // a Short by its kind, or an upright video of at most three minutes
//   kinds.inDomain("video")  // ["video", "movie", "episode", "music-video", "short"]
//   kinds.all()              // every kind that stands on its own (a comment answers one; a message is a conversation's)
//   kinds.attaching()        // kinds that ATTACH to another item (`in`): a subtitle to a video or an audio item
//   kinds.attachesTo("caption")   // the domains it attaches to: ["video", "audio"]
//   kinds.attachLabel("caption", "music")   // "Lyrics" ("Transcript" on a podcast, "Captions" on a video)
//   kinds.catalogsOf("music")     // ["artist", "album", …]: what it is browsed by, declared in its schema (`CATALOGS`)
//   kinds.parts("movie")     // its PAGE's parts (`item-page`): { look: "player"|"card", votes, comments, about } — what
//                            // shows around the item, declared once per domain, never per app
//   kinds.dated(at)          // when it says it was made; 0: a time to come (not the newest). kinds.newer(a, b): newest first
//   kinds.action("ballot")   // the policy action a kind is written under when not the default ("vote"), else null
//   kinds.policyDomain("movie") // the DOMAIN whose settings govern it in a space ("video"; a post: "text"; a subtitle:
//                             // "subtitle") — content decides, not the app showing it (one app may show every domain)
// PRO, VIP AND GIVING, ONE SWITCH (owner 12-25: "pro and vip roles comes with paid which we don't have the method
// released yet. we should gate them together"): off, no page offers a level, a badge or the Wallet's Contribute and
// Earnings. What was made for a level STAYS sealed to it and its members stay in: this hides the offer, never opens an
// item. Set true when a contribution is a real payment (REWARDS §5a "LIVE, THE LEVELS ARE PAID").
const LEVELS_OPEN = false;
// NO FILE IS KEPT for anyone (owner 12-28, `keep.js`): said wherever files are put or listed, in these words.
const FADES = "A file nobody opens for a long time can disappear, so keep your own copy.";
// WHAT IS WRITTEN is put back by its writer's own node (`keep.js`), so it is lost only with them gone for long: said where
// documents are listed, beside how to take a copy (`office-app`).
const LEAVES = "Craftworks is not an archive: if you stay away for a long time, what you wrote here can disappear.";
// AN ITEM's DATE IS ITS WRITER's WORD. `dated(at)`: that date, or 0 for one of a time to come — so whatever is listed newest
// first has it last until its day, and no period holds it: one dated next year stood first in New for a year. (`AHEAD`: a
// clock some minutes fast is an honest one.) `newer`: THE order "newest first", for every list of items.
const AHEAD = 10 * 60e3;
// UPRIGHT: a film higher than it is wide, as a phone held up makes it (its file's own size, kept at upload; not known: no).
const fileOf = it => it?.files?.find(f => f?.width && f?.height) ?? null;
const upright = f => !!f?.width && f.height > f.width;
// THE QUALITY of a picture, "1080p": its SHORTER side, so an upright film says the same as one that lies.
// A SOUND's version by what it is (onlyabrak, 2027-01-02: "why small and high? aren't it has its quality measured?").
const soundName = r => (r.bits || r.codec === "flac" ? { name: r.bits ? `FLAC ${r.bits}-bit${r.rate ? `, ${r.rate / 1000} kHz` : ""}` : "FLAC", note: "lossless" } : { name: `AAC ${Math.round(r.bitrate / 1000)} kbps`, note: "" });
const linesOf = ({ width, height }) => Math.min(width || height, height);
// A SHORT: what its uploader called one, or a plain video that is one (upright, three minutes at most) whoever forgot to say.
const SHORT = 180;
const isShort = it => it?.kind === "short" || (it?.kind === "video" && upright(fileOf(it)) && fileOf(it).duration > 0 && fileOf(it).duration <= SHORT + 1);
const dated = at => (at > Date.now() + AHEAD ? 0 : (at ?? 0));
const newer = (a, b) => dated(b.at) - dated(a.at) || (b.at ?? 0) - (a.at ?? 0);
// The domains kept private at first in their maker's own space (`yoursStartsAs`).
const KEPT_PRIVATE = new Set(["file", "note", "doc", "sheet", "slides", "wiki", "bundle", "chat", "link"]);
// THE CATALOGS: what items are browsed by — an artist, a writer, a genre, a year … Each kind's schema below says, beside
// its fields, which it goes in (its last column); kinds SHARE one (a book and an audiobook of one writer are under one
// name). `media-catalog` sorts by them, `catalog` keeps the public ones as bags: a new kind, or a new field, is in both by
// being declared here, never by code of its own. A catalog:
// - `parts`: what names an entry in it — the fields each part is read from, and how (`as`): "credits" (who made it, "A
//   feat. B" two), "list" ("a, b"), "text", "year". One part: the item goes under EVERY name its fields give. Several:
//   under one, the first name of each (`or`: the first of its fields that says anything); the last must be there. "title":
//   its own name, without the edition it says at its end ("(Director's Cut)", "(2021)": `media-catalog` `nameOfTitle`).
// - `title`: what is under one name there is ONE TITLE's versions — a film, a book, a comic several people uploaded — and
//   others of that name (a remake): told apart by who made it, and the year or the issue (`media-catalog` `titles`).
// - `split`: a crowded one (a genre, a year) keeps each kind of item in a part of its own, so what shows songs never reads
//   the movies. Parts of ONE catalog, and it lists them (`catalog`): whoever reads it finds every part there is.
// ONE CATALOG A FIELD, never one for two together (a genre in a year): those are matched by the page that asks, by `ref`.
// (NOT CATALOGUED, on purpose: a photo's `location` — a public list of who took pictures where; `isbn` — one book; a
// number within something else — a track, a season; a caption's language and a paste's: nothing shows lists of them.)
const CATALOGS = {
  artist: { label: "Artist", plural: "Artists", parts: [{ of: ["artist", "albumArtist"], as: "credits" }] },
  album: { label: "Album", plural: "Albums", parts: [{ or: ["albumArtist", "artist"], as: "credits" }, { or: ["album"], as: "text" }] },
  show: { label: "Show", plural: "Shows", parts: [{ of: ["show"], as: "text" }] },
  book: { label: "Audiobook", plural: "Audiobooks", parts: [{ or: ["author"], as: "text" }, { or: ["book", "title"], as: "text" }] },
  film: { label: "Movie", plural: "Movies", parts: [{ of: ["title"], as: "title" }], title: { makers: "directors", year: true } },
  work: { label: "Book", plural: "Books", parts: [{ of: ["title"], as: "title" }], title: { makers: "authors" } },
  comic: { label: "Comic", plural: "Comics", parts: [{ of: ["title"], as: "title" }], title: { makers: "authors", issue: true } },
  author: { label: "Author", plural: "Authors", parts: [{ of: ["author", "writer"], as: "credits" }] },
  person: { label: "Person", plural: "People", parts: [{ of: ["director", "cast", "host", "narrator"], as: "list" }] },
  genre: { label: "Genre", plural: "Genres", parts: [{ of: ["genre"], as: "list" }], split: true },
  category: { label: "Category", plural: "Categories", parts: [{ of: ["category"], as: "list" }], split: true },
  year: { label: "Year", plural: "Years", parts: [{ of: ["year", "taken"], as: "year" }], split: true },
  publisher: { label: "Publisher", plural: "Publishers", parts: [{ of: ["publisher"], as: "text" }] },
  platform: { label: "Platform", plural: "Platforms", parts: [{ of: ["platform"], as: "list" }], split: true },
  format: { label: "Format", plural: "Formats", parts: [{ of: ["format"], as: "list" }], split: true },
  software: { label: "Software", plural: "Software", parts: [{ of: ["software"], as: "text" }] },
  license: { label: "License", plural: "Licenses", parts: [{ of: ["license"], as: "text" }], split: true },
  camera: { label: "Camera", plural: "Cameras", parts: [{ of: ["camera"], as: "text" }] },
  // A TAG (`items.normalTags`): the label any item may have, whatever its fields — what a post, which has none, is found by.
  // An adult item is in none: neither it nor its tags are offered to anyone; a mature one is, and its rating is no word. The first ten of an item's.
  tag: { label: "Tag", plural: "Tags", parts: [{ of: ["tags"], as: "tags" }], split: true },
  medium: { label: "Medium", plural: "Media", parts: [{ of: ["medium"], as: "list" }] },
  // WHAT IS ASKED FOR (`requests`): one list for each kind of thing — every request for a movie — and, in it, the uploads
  // that are what one of them asks (`catalog`). `says`: its entries carry what they are about (`media-catalog` `askOf`), so
  // the most wanted are counted without opening anybody's. Never a page to browse.
  wanted: { label: "Wanted", plural: "Wanted", parts: [{ of: ["of"], as: "text" }], says: true },
};
// THE APPS THAT HAVE TEMPLATES (the Templates app: one catalog for all of them), and what one of each can be. An item of kind
// `template` says which in `meta.app` (none: Builder, the first) and `meta.what`; what is in its file is that app's own.
// ANOTHER APP's: an entry here, how one looks (`template-view`'s LOOKS), and its own pages `#/<app>/from/<ref>`, where one is
// used, and `#/<app>/edit/<ref>`, where what is in it is changed. (`use`: its button's words; `how`: how one is made.)
const TEMPLATES = {
  builder: {
    name: "Builder", make: "#/builder", how: "Open a website in Builder and press “Save as a template” on its Site tab. One layout or one section can be a template too.",
    types: {
      site: { name: "Website", plural: "Websites", use: "Make a website from it" },
      layout: { name: "Layout", plural: "Layouts", use: "Add it to a website" },
      section: { name: "Section", plural: "Sections", use: "Add it to a website" },
    },
  },
};
// (One of an app, or a type, that this version does not know yet: null, and it is shown by its words alone.)
function templateOf(it) {
  const app = it?.meta?.app ?? "builder";
  const what = it?.meta?.what ?? "site";
  const a = Object.hasOwn(TEMPLATES, app) ? TEMPLATES[app] : null;
  return a && Object.hasOwn(a.types, what) ? { app, appName: a.name, what, ...a.types[what] } : null;
}
// CONTENT RATINGS: what an item is said to hold, by who made it. KEPT AS TAGS of the item (`meta.tags`), first among them, so
// every form that carries its tags carries it: `nsfw` for both, and `nsfw-mature` beside it for Mature. (A page from before
// 12-31 knows the first alone: it hides both, never shows one unmarked. One that holds only `nsfw` is Adult, as it was.)
// `mark`: said beside its name. `prefs` (`items.rule`) say what a person is shown: Mature unless they hide it, Adult if they
// chose to. Hate and crimes are no rating: nobody says that of their own.
const [ADULT, MATURE] = ["nsfw", "nsfw-mature"];
const RATINGS = Object.freeze({
  mature: { name: "Mature", mark: "18+", holds: "Strong language, graphic violence, gambling, alcohol or drugs", shown: "Shown with an 18+ tag." },
  adult: { name: "Adult", mark: "Adult", holds: "Explicit sexual acts, nudity or erotic media", shown: "Hidden from everyone who has not chosen to see it." },
});
const listOfTags = x => { const t = Array.isArray(x) ? x : x?.meta?.tags; return Array.isArray(t) ? t : []; };
function ratingOf(x) {
  const t = listOfTags(x);
  return !t.includes(ADULT) ? null : t.includes(MATURE) ? "mature" : "adult";
}
// Its tags that are words, for people; and a list of tags with this rating (null: as they say themselves, one typed).
const wordTags = x => listOfTags(x).filter(t => t !== ADULT && t !== MATURE);
const rated = (rating, tags) => [...((rating ?? ratingOf(tags)) ? [ADULT, ...((rating ?? ratingOf(tags)) === "mature" ? [MATURE] : [])] : []), ...wordTags(tags)].slice(0, 20);
// WHAT CAN BE ASKED FOR, and when two people ask for the same thing (`media-catalog` `wants`): its name, and —
// - `by`: the field that says who made it, `year`: when. One that leaves it out may be any of that name.
// - `part`: which one of several of that name (an issue, an episode). Left out, it is another thing: the whole of it.
// - `whole`: the field that names it where no title is given (an album, a show).
const ASKS = {
  video: {},
  movie: { by: "director", year: true },
  episode: { whole: "show", part: ["season", "episode"], year: true },
  "music-video": { by: "artist" },
  short: {},
  audio: {},
  music: { by: "artist", whole: "album" },
  podcast: { whole: "show", part: ["season", "episode"] },
  audiobook: { by: "author" },
  book: { by: "author" },
  comic: { by: "writer", part: ["issue"] },
};
export async function start() {
  // (A kind, its domain, its name, its fields — and the catalogs it goes in.)
  const CATALOG = [
    // Video
    ["video", "video", "Video", ["category"], ["category", "artist", "album", "genre", "year", "tag"]],
    ["movie", "video", "Movie", ["year", "director", "cast", "genre"], ["film", "person", "genre", "year", "tag"]],
    ["episode", "video", "TV episode", ["show", "season", "episode", "year", "genre"], ["show", "person", "genre", "year", "tag"]],
    ["music-video", "video", "Music video", ["artist", "album", "year", "genre"], ["artist", "album", "genre", "year", "tag"]],
    ["short", "video", "Short", ["category"], ["category", "artist", "tag"]],
    // Audio
    ["audio", "audio", "Audio", ["category"], ["category", "artist", "album", "genre", "year", "tag"]],
    ["music", "audio", "Music", ["artist", "album", "track", "year", "genre", "albumArtist", "disc"], ["artist", "album", "genre", "category", "year", "tag"]],
    ["podcast", "audio", "Podcast", ["show", "season", "episode", "host", "category"], ["show", "person", "category", "genre", "year", "tag"]],
    ["audiobook", "audio", "Audiobook", ["author", "book", "chapter", "narrator", "year", "genre"], ["author", "book", "person", "genre", "year", "tag"]],
    // Image
    ["image", "image", "Image", [], ["tag"]],
    ["photo", "image", "Photo", ["location", "taken", "camera"], ["camera", "year", "tag"]],
    ["artwork", "image", "Artwork", ["artist", "medium"], ["artist", "medium", "tag"]],
    // Book (Books: read in the reader — a PDF, an EPUB, a CBZ)
    ["book", "book", "Book", ["author", "publisher", "year", "isbn"], ["work", "author", "publisher", "year", "tag"]],
    ["comic", "book", "Comic", ["writer", "artist", "issue", "publisher"], ["comic", "author", "artist", "publisher", "tag"]],
    // File (Drive: what was uploaded, any type — `file`, the general one)
    ["file", "file", "File", [], ["tag"]],
    ["folder", "file", "Folder", []],
    ["asset", "file", "Asset", ["format", "software"], ["format", "software", "tag"]],
    ["game", "file", "Game", ["platform", "genre", "version"], ["platform", "genre", "tag"]],
    ["software", "file", "Software", ["platform", "version", "license"], ["platform", "license", "tag"]],
    ["dataset", "file", "Dataset", ["format", "schema"], ["format", "tag"]],
    // Text
    ["post", "text", "Post", [], ["tag"]],
    // Request (`requests`: something somebody looks for — the kind of it in `meta.of`, and that kind's own fields. Each
    // person's is their own; those for the same thing are counted together)
    ["request", "request", "Request", [], ["wanted"]],
    // Bundle (a set of items of any kind, an item of its own — its members in `meta.members`, kept by the Bundle app)
    ["bundle", "bundle", "Bundle", []],
    // Link (Bookmarks: an address outside this app — a Freenet site, a page of the web — its name the title: `links`)
    ["link", "link", "Link", ["url"], ["tag"]],
    // Template (Templates: something to begin from, in one of the apps — `TEMPLATES`; itself in its file, that app's own)
    ["template", "template", "Template", [], ["tag"]],
    // Website (Builder: one published at an address of its own, listed for everyone — `site-listing`)
    ["website", "website", "Website", [], ["tag"]],
    // Note (Notes: a card of text, its own domain — its own policy)
    ["note", "note", "Note", []],
    // Doc (Docs: a document written together, live — its text the merge of its editors' changes, `codoc`)
    ["doc", "doc", "Document", []],
    // Sheet (Sheets: a spreadsheet — its cells) and Deck (Slides: a presentation — its slides), written together as a doc is
    ["sheet", "sheet", "Spreadsheet", []],
    ["deck", "slides", "Presentation", []],
    // Paste (Paste: code or text kept as it is — the note family's, with its language and an expiry)
    ["paste", "note", "Paste", ["language", "expires"]],
    // Channel (Chat: a place for messages — its title its name; `meta.cid` names its messages' table)
    ["channel", "chat", "Channel", []],
    // Form (Forms: questions to answer — its fields, open or closed, one response per account — in `meta`)
    ["form", "form", "Form", []],
    // Wiki (Wiki: a page by its title, its text as sections — each a `wiki-section` attached to it: `wiki-pages`)
    ["wiki", "wiki", "Wiki page", []],
    // Vote (Vote: `vote-tally`) — a POLL (its question the title; options, single or multiple, open, results shown live
    // or after closing, in `meta`), a PROPOSAL (its outcome act and quorum in `meta`), a member's DELEGATION in a space
    // (`meta.to`, `meta.seq`: append-only, the highest seq counting).
    ["poll", "vote", "Poll", []],
    ["proposal", "vote", "Proposal", []],
    ["delegation", "vote", "Delegation", []],
  ];
  // COLLABORATIVE kinds: in a space, whoever its `edit` policy allows edits one (a shared note, a shared file's
  // entry), the creator kept; every other kind its author's alone (an app's own enforcement over the policy).
  // UNTITLED kinds: a title is optional.
  const COLLABORATIVE = new Set(["note", "file", "folder", "doc", "sheet", "deck"]);
  // CO-EDITED kinds: their content is a document written together (`codoc`: its own table, merged changes), not a body.
  const COEDITED = new Set(["doc", "sheet", "deck"]);
  // THE MEDIA DOMAINS — each declared ONCE: which files are it (`is`: by type; a streaming manifest by its own flag),
  // its name and icon, the capability that MAKES an upload of it (`maker`), the component that SHOWS it inline
  // (`view`: "image" drawn as an <img>; otherwise a component with `create({ file, item, cover }).el`), its general
  // KIND (what a new upload of it is published as, unless one is chosen: `publisher`). The editor's
  // menu, every upload (`attachments`), the inline renderer (`markdown`) and Drive's folders read it — a new domain
  // (books, comics) is one entry here, its maker and its viewer.
  const MANIFEST = "application/vnd.craftworks.video+json";
  const MEDIA = [
    { domain: "image", label: "Image", plural: "Images", icon: "🖼", accept: "image/*", is: t => /^image\//.test(t), maker: "image-studio", view: "image", kind: "image" },
    { domain: "video", label: "Video", plural: "Videos", icon: "🎬", accept: "video/*", is: (t, ref) => /^video\//.test(t) || (t === MANIFEST && !ref?.audio), maker: "video-studio", view: "media-view", kind: "video" },
    { domain: "audio", label: "Audio", plural: "Audio", icon: "🎵", accept: "audio/*", is: (t, ref) => /^audio\//.test(t) || (t === MANIFEST && !!ref?.audio), maker: "video-studio", view: "media-view", kind: "audio" },
    // A BOOK: an EPUB or a comic (CBZ) always; a PDF only when made one (`book` on its reference: Books' upload) — a
    // PDF attached anywhere else stays a document.
    { domain: "book", label: "Book", plural: "Books", icon: "📚", accept: ".pdf,.epub,.cbz,application/pdf,application/epub+zip,application/vnd.comicbook+zip", is: (t, ref) => /epub|comicbook|x-cbz/.test(t) || (t === "application/pdf" && !!ref?.book), maker: "book-studio", view: "book-view", kind: "book" },
  ];
  const mediaOf = x => {
    const ref = typeof x === "string" ? null : x;
    const t = String((typeof x === "string" ? x : x?.type) ?? "").toLowerCase();
    return MEDIA.find(m => m.is(t, ref)) ?? null;
  };
  // WHAT A FILE IS CALLED to people: its own title (a song's tags), else its name without what only a machine reads.
  const fileTitle = f => f?.tags?.title || String(f?.name ?? "").replace(/\.(video|audio)\.json$/, "").replace(/(.)\.[a-z0-9]{2,5}$/i, "$1");
  const UNTITLED = new Set(["note", "file", "paste", "delegation"]);
  // ATTACHING kinds: their own data, about another item (`in`) — contributed like a comment, listed with what they are
  // about, and a lens of their own (the Caption app). A CAPTION — subtitles, lyrics, a transcript: WebVTT (its file),
  // its language and label.
  const ATTACHING = [
    ["caption", "text", "Caption", ["lang", "label"], ["video", "audio"]],
    // A WIKI SECTION: one writer's latest version of one section of a page (`wiki-pages`: sid, pos, base, merges).
    ["wiki-section", "wiki", "Wiki section", ["sid"], ["wiki"]],
    // A BALLOT on a poll or a proposal (`meta.seq`, `meta.choice`), and a proposal's TALLY — its finalization (`meta.final`).
    ["ballot", "vote", "Ballot", [], ["vote"]],
    ["tally", "vote", "Tally", [], ["vote"]],
  ];
  // The POLICY ACTION a kind is written under where it is not the default (an item stands: `post`; one attaches:
  // `comment`) — Vote's records are VOTING: a ballot, a delegation, a tally are checked against who may `vote`.
  const ACTION = { ballot: "vote", delegation: "vote", tally: "vote" };
  const byKind = new Map(CATALOG.map(([kind, domain, label, fields, catalogs = []]) => [kind, Object.freeze({ kind, domain, label, fields: Object.freeze(fields), catalogs: Object.freeze(catalogs) })]));
  const onTo = new Map(ATTACHING.map(([kind, domain, label, fields, to]) => [kind, Object.freeze({ kind, domain, label, fields: Object.freeze(fields), to: Object.freeze(to), attaches: true })]));
  // A FIELD's USUAL ANSWERS, offered as it is typed (never the only ones), by the item's domain; and the fields that
  // differ from one item to the next (several uploaded or corrected at once share the others).
  const CHOICES = {
    genre: {
      audio: ["Pop", "Rock", "Hip-hop", "R&B", "Electronic", "Dance", "Jazz", "Blues", "Classical", "Country", "Folk", "Indie", "Metal", "Punk", "Reggae", "Latin", "K-pop", "Soul", "Funk", "Gospel", "Ambient", "Soundtrack", "World", "Fiction", "Non-fiction", "Biography"],
      video: ["Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary", "Drama", "Family", "Fantasy", "History", "Horror", "Musical", "Mystery", "Romance", "Science fiction", "Thriller", "War", "Western", "Pop", "Rock", "Hip-hop", "Electronic"],
    },
    category: {
      audio: ["Arts", "Business", "Comedy", "Education", "Fiction", "Health", "History", "Kids and family", "News", "Science", "Society and culture", "Sport", "Technology", "True crime", "Nature sounds", "Recordings"],
      video: ["Animals", "Cars", "Comedy", "Education", "Food", "Gaming", "How-to", "Kids and family", "Music", "News", "People", "Science", "Sport", "Technology", "Travel"],
    },
  };
  const ONE_EACH = new Set(["track", "disc", "episode", "chapter"]);
  const NUMBERS = new Set(["year", "season", "episode", "chapter", "issue", "track", "disc"]);
  const LABELS = { track: "Track number", disc: "Disc number", albumArtist: "Album artist", book: "Book", category: "Category", lang: "Language", url: "Address", label: "Label",  year: "Year", director: "Director", cast: "Cast", genre: "Genre", show: "Show", season: "Season", episode: "Episode", artist: "Artist", album: "Album", host: "Host", author: "Author", narrator: "Narrator", chapter: "Chapter", location: "Location", taken: "Taken", camera: "Camera", medium: "Medium", publisher: "Publisher", isbn: "ISBN", writer: "Writer", issue: "Issue", format: "Format", software: "Software", platform: "Platform", version: "Version", license: "License", schema: "Schema" };
  // A PAGE's PARTS by domain (`item-page`): its look whole — the PLAYER (video, audio), the PICTURE (an image), the
  // READER (a book) or its card's look — and what
  // shows around it. Composed here, never an app's own page.
  const PARTS = {
    video: { look: "player", votes: true, comments: true, about: true },
    audio: { look: "player", votes: true, comments: true, about: true },
    text: { look: "card", votes: true, comments: true, about: false },
    image: { look: "picture", votes: true, comments: true, about: true },
    book: { look: "reader", votes: true, comments: true, about: true },
    // EVERY KIND THE SAME CAPABILITIES (owner 10-06): votes and comments on all — how an app composes or views them
    // is its theme's.
    note: { look: "card", votes: true, comments: true, about: false },
    link: { look: "card", votes: true, comments: true, about: false },
    template: { look: "card", votes: true, comments: true, about: false },
    website: { look: "card", votes: true, comments: true, about: false },
    file: { look: "card", votes: true, comments: true, about: true },
    document: { look: "card", votes: true, comments: true, about: true },
    wiki: { look: "card", votes: true, comments: true, about: false },
    doc: { look: "card", votes: true, comments: true, about: false },
    sheet: { look: "card", votes: true, comments: true, about: false },
    slides: { look: "card", votes: true, comments: true, about: false },
    vote: { look: "card", votes: false, comments: true, about: false },
  };
  // MEDIA is sent to a person in a message (`send-panel`), never shared as a document is (onlyabrak, 12-29): by its kind or its domain.
  const SENT = new Set(["video", "audio", "image", "book"]);
  const sentTo = k => SENT.has(byKind.get(k)?.domain ?? k);
  return {
    sentTo,
    RATINGS,
    ratingOf,
    wordTags,
    rated,
    templates: () => TEMPLATES,
    templateOf,
    LEVELS_OPEN,
    FADES,
    LEAVES,
    dated,
    newer,
    upright,
    linesOf,
    soundName,
    isShort,
    // (A BUNDLE's page is a card — its members listed by its app — with votes, comments and its about.)
    parts: kind => (kind === "bundle" ? { look: "list", votes: true, comments: true, about: true } : PARTS[byKind.get(kind)?.domain] ?? { look: "card", votes: false, comments: false, about: false }),
    of: kind => byKind.get(kind) ?? onTo.get(kind) ?? null,
    attaching: () => [...onTo.keys()],
    attachesTo: kind => [...(onTo.get(kind)?.to ?? [])],
    domain: kind => byKind.get(kind)?.domain ?? null,
    inDomain: domain => CATALOG.filter(c => c[1] === domain).map(c => c[0]),
    isBundle: kind => kind === "bundle",
    all: () => [...byKind.keys()],
    // THE CATALOGS (above): all of them; those a kind goes in; the kinds that go in one.
    catalogs: () => CATALOGS,
    catalogsOf: kind => byKind.get(kind)?.catalogs ?? [],
    // What can be asked for (`ASKS`): how two that ask for the same are told, or null; the kinds of a domain.
    asks: kind => ASKS[kind] ?? null,
    inCatalog: by => CATALOG.filter(c => c[4]?.includes(by)).map(c => c[0]),
    fieldLabel: f => LABELS[f] ?? f,
    choices: (f, domain) => CHOICES[f]?.[domain] ?? [],
    oneEach: f => ONE_EACH.has(f),
    numeric: f => NUMBERS.has(f),
    collaborative: kind => COLLABORATIVE.has(kind),
    coedited: kind => COEDITED.has(kind),
    action: kind => ACTION[kind] ?? null,
    titled: kind => !UNTITLED.has(kind),
    // The media domains (`MEDIA`), and the one a file (a reference, or a type) is — or null.
    media: () => MEDIA,
    // The WRITTEN domains: an item made of text (and its files) in the one composer (`publisher.form`).
    written: () => ["text", "note"],
    mediaOf,
    fileTitle,
    // A FILE's domain, from its type (MIME): what an upload IS, whichever app it came through.
    ofType: type => mediaOf(type)?.domain ?? (/^text\/|pdf|epub|msword|officedocument|opendocument|rtf|comicbook/.test(String(type ?? "").toLowerCase()) ? "document" : "file"),
    // A domain's NAME as a place (a Drive folder; its app's): Videos, Audio, Images, Documents, Files.
    domainName: d => MEDIA.find(m => m.domain === d)?.plural ?? ({ document: "Documents" })[d] ?? "Files",
    policyDomain: kind => (onTo.has(kind) ? kind : byKind.get(kind)?.domain ?? "text"),
    // WHAT A NEW ONE STARTS AS IN ITS MAKER's OWN SPACE (`audience.initialFor`, the one default): what is made to be
    // seen (a post, a video, a poll) public; what is kept or worked on (a document, a note, a file) private.
    yoursStartsAs: kind => (KEPT_PRIVATE.has(byKind.get(kind)?.domain ?? kind) ? "private" : "public"),
    // What an attaching kind is CALLED on an item of `target` kind: a caption on a song is its Lyrics, on a podcast
    // an audiobook or a recording its Transcript — one capability, named for what it is on.
    attachLabel: (kind, target) =>
      kind !== "caption" ? (onTo.get(kind)?.label ?? kind) : ["music", "music-video"].includes(target) ? "Lyrics" : ["audio", "podcast", "audiobook"].includes(target) ? "Transcript" : "Captions",
  };
}
