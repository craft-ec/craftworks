// CAPTION STORE, a capability: CAPTIONS — subtitles, lyrics, transcripts — as data of their own, like Drive's files —
// `content` of the attaching kind "caption" (`kinds`): its language and name (`meta`), its lines a WebVTT file (a film's
// run to 100 KB: never in the row), and what it is FOR.
//
// TIED TWO WAYS: to the ITEM it was made on (`in`), and to the MEDIA itself (`meta.for`: the video's id, fixed at upload
// from the original's key: public — the content alone, the same video anywhere; private — salted by its space, so only
// its readers can name it; a file kept as it was uploaded inside a post: `file:<its id>`). An item moved is followed
// (`meta.was`), and its author's captions move with it (`carry`). KEPT where its author chooses: with the video (its
// place), their own, or a team's space — and never read more widely than the video is. FOUND in the places this person can
// READ — the video's own, their own, the spaces they are in, the people and spaces they follow: access control and
// privacy decide what loads, nothing else. ANYONE who can comment adds one; only its AUTHOR changes it (another makes
// their own version of it: `add` from its lines). Any player composes them (`media-view`); the Caption app is their lens.
//
//   const subs = await ctx.require("caption-store");
//   await subs.tracksFor(itemRef, file?, { outside, onPart })   // [{ ref, lang, label, name, by, at, file, place, first,
//                                         // mayRemove }], best first; onPart: those kept with the item, as soon as read
//   await subs.add(itemRef, fileOrText, { lang, label, place, file })   // its ref; `place`: a space, null — your own —,
//                                         // or none: with the video; `file`: a media file inside the item
//   await subs.update(ref, { lang, label, text })   await subs.remove(ref)   await subs.carry(from, to)
//   await subs.one(ref, { outside })      await subs.mine({ sort, person, window })
//   await subs.lines(track)               // its lines: { head, cues: [{ start, end, text, settings, gap }], untimed },
//                                         // read once; untimed: plain text, its times only a spread
//   subs.pick(tracks, { lang })           // the one to show this reader first
//   await subs.prefs()   await subs.setPrefs({ on, lang, size })   // this person's, on every device
//   subs.parse(text, { duration })   subs.write(parsed)   subs.toSrt(parsed)   subs.time(s)   subs.seconds("1:02.5")
//   subs.languages()   subs.languageName("ms")   subs.languageOf("film.ms.srt")

// ITS TEXT, READ AND WRITTEN — the one reader of WebVTT, SRT, LRC (a song's timed lyrics) and plain lines.
const seconds = t => {
  const m = /^\s*(?:(\d+):)?(\d{1,3}):(\d{1,2})(?:[.,](\d{1,3}))?\s*$/.exec(t) ?? (/^\s*\d+(?:[.,]\d+)?\s*$/.test(t) ? [t, 0, 0, String(t).trim().split(/[.,]/)[0], String(t).trim().split(/[.,]/)[1]] : null);
  return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(`0.${m[4] ?? 0}`) : null;
};
const time = (s, { hours = false, point = "." } = {}) => {
  const ms = Math.max(0, Math.round((Number(s) || 0) * 1000));
  const p = (n, w = 2) => String(n).padStart(w, "0");
  const hh = Math.floor(ms / 3600000);
  return `${hours || hh ? `${p(hh)}:` : ""}${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${point}${p(ms % 1000, 3)}`;
};
function parse(source, { duration = 0 } = {}) {
  const given = String(source ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!given.trim()) return { head: "", cues: [] };
  // TIMED BLOCKS (WebVTT, SRT): a line with an arrow, its words up to the next empty line. What stands before the first
  // one in a WebVTT file (its header, its styles) is kept as it is.
  if (/-->/.test(given)) {
    const cues = [];
    const head = [];
    for (const block of given.split(/\n[ \t]*\n+/)) {
      const lines = block.split("\n");
      const at = lines.findIndex(l => l.includes("-->"));
      if (at < 0 || /^NOTE\b/.test(lines[0])) {
        if (!cues.length && block.trim() && !/^WEBVTT/.test(block)) head.push(block.trim());
        continue;
      }
      const m = /^(.*?)-->\s*(\S+)[ \t]*(.*)$/.exec(lines[at]);
      const start = seconds(m[1]), end = seconds(m[2]);
      if (start == null || end == null) continue;
      cues.push({ start, end, text: lines.slice(at + 1).join("\n").trim(), settings: m[3].trim() });
    }
    cues.sort((a, b) => a.start - b.start);
    // (Kept with no times: a verse a cue, read back a line each.)
    const untimed = head.includes(UNTIMED);
    return untimed ? { ...spread(cues.flatMap(c => c.text.split("\n").map((text, i) => ({ text, gap: !i }))), duration || cues.at(-1)?.end), head: head.filter(x => x !== UNTIMED).join("\n\n") } : { head: head.join("\n\n"), cues };
  }
  // LRC: [mm:ss.xx] before each line (several: the line sung again); each lasts until the next.
  if (/^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m.test(given)) {
    const cues = [];
    for (const l of given.split("\n")) {
      const times = [...l.matchAll(/\[(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\]/g)].map(m => seconds(m[1].replace(/^(\d+:\d+):/, "$1.")));
      const words = l.replace(/\[[^\]]*\]/g, "").trim();
      for (const start of times) cues.push({ start, end: null, text: words, settings: "" });
    }
    cues.sort((a, b) => a.start - b.start);
    cues.forEach((c, i) => (c.end = cues[i + 1]?.start ?? Math.max(c.start + 4, duration || 0)));
    return { head: "", cues: cues.filter(c => c.text) };
  }
  // PLAIN LINES, no times: `untimed`, one after another over the whole length until they are timed; an empty line begins
  // a new verse (`gap`).
  let gap = false;
  const words = [];
  for (const l of given.split("\n").map(l => l.trim())) {
    if (l && !/^WEBVTT/.test(l)) words.push({ text: l, gap }), (gap = false);
    else if (!l) gap = true;
  }
  return { head: "", ...spread(words, duration) };
}
const UNTIMED = "NOTE no times";
const spread = (lines, duration) => {
  const each = duration ? duration / Math.max(1, lines.length) : 3;
  return { cues: lines.map((l, i) => ({ start: i * each, end: (i + 1) * each, text: l.text, settings: "", ...(l.gap && i ? { gap: true } : {}) })), untimed: true };
};
// (With no times, a verse a cue: a cue ends at an empty line, so a song's words kept as one lost all after its first.)
const verses = cues => cues.reduce((out, c) => (c.gap || !out.length ? out.push({ ...c }) : ((out.at(-1).text += `\n${c.text}`), (out.at(-1).end = c.end)), out), []);
const write = ({ head = "", cues, untimed = false }) => `WEBVTT\n\n${untimed ? `${UNTIMED}\n\n` : ""}${head ? `${head}\n\n` : ""}${(untimed ? verses(cues) : cues).map(c => `${time(c.start, { hours: true })} --> ${time(c.end, { hours: true })}${c.settings ? ` ${c.settings}` : ""}\n${c.text.replace(/\n\s*\n+/g, "\n").replace(/-->/g, "→")}\n`).join("\n")}`;
const toSrt = ({ cues }) => cues.map((c, i) => `${i + 1}\n${time(c.start, { hours: true, point: "," })} --> ${time(c.end, { hours: true, point: "," })}\n${c.text}\n`).join("\n");

// ITS LANGUAGE: a code (BCP 47), named in the reader's own language.
const COMMON = ["en", "ms", "id", "zh", "zh-Hant", "ta", "hi", "ar", "bn", "ur", "es", "pt", "fr", "de", "it", "nl", "ru", "uk", "pl", "tr", "fa", "he", "ja", "ko", "th", "vi", "tl", "my", "km", "sw", "ha", "yo", "am", "el", "cs", "sk", "hu", "ro", "bg", "sr", "hr", "da", "sv", "nb", "fi", "te", "ml", "mr", "gu", "pa", "kn", "si", "ne"];
let names = null;
const languageName = code => {
  if (!code) return "";
  try {
    names ??= new Intl.DisplayNames(undefined, { type: "language", fallback: "none" });
    const n = names.of(code);
    return n ? n[0].toUpperCase() + n.slice(1) : "";
  } catch {
    return "";
  }
};
const isLanguage = x => /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(x ?? "") && !!languageName(x);
// A FILE's language, from its name: `film.ms.srt`, `ms.srt`, `film_en-GB.vtt`.
const languageOf = name => {
  const m = /(?:^|[._ -])([a-z]{2,3}(?:-[a-z]{2,4})?)\.\w+$/i.exec(name ?? "")?.[1] ?? "";
  return isLanguage(m) ? m : "";
};
const languages = () => COMMON.map(code => ({ code, name: languageName(code) || code })).sort((a, b) => a.name.localeCompare(b.name));
const base = l => String(l ?? "").toLowerCase().split("-")[0];

export async function start(ctx) {
  const [items, files, space, edge, kinds] = await Promise.all(["items", "files", "space", "edge", "kinds"].map(n => ctx.require(n)));
  const KIND = "caption";
  const MANIFEST = "application/vnd.craftworks.video+json";

  // A TRACK as everyone reads it. (`in` a full reference: on a board an item names what it is about by its id alone. Its
  // language: as given, else what its label says — captions from before were often labelled "en" with no language.)
  const shape = x => {
    const label = x.meta?.label ?? x.body ?? "";
    const lang = x.meta?.lang || (isLanguage(label) ? label : "");
    return {
      ref: x.ref, kind: KIND, in: x.board && x.in && !x.in.includes("/") ? `space:${x.board.id}/${x.in}` : x.in, for: x.meta?.for ?? null,
      lang, label, name: label && !isLanguage(label) ? label : languageName(lang) || label || "Captions",
      by: x.by, at: x.at, edited: x.edited, file: x.files?.[0] ?? null, mayRemove: !!x.mayRemove, board: x.board, place: x.board ?? null,
      open: x.board ? !!x.pub : !x.private, // whether anyone reads it
    };
  };

  // WHAT A TRACK IS FOR: the id of a media file in an item. (A video made here has it in its manifest; an item's own
  // video kept as it was uploaded, on the item; any other file: its own id, which a new key never changes.)
  const manifestOf = async f => (f?.type === MANIFEST ? (await ctx.require("video-player")).manifest(f) : null);
  const mainOf = item => item?.files?.find(f => f.type === MANIFEST || /^(video|audio)\//.test(f.type ?? "")) ?? null;
  const idOf = f => f?.id ?? f?.root ?? null;
  async function about(item, file) {
    const main = mainOf(item);
    const f = file ?? main;
    // (An item that IS a video or an audio has one, its own; a post may hold several.)
    const own = !!main && ["video", "audio"].includes((await ctx.require("kinds")).domain(item.kind)) && (!file || idOf(file) === idOf(main));
    const m = await ctx.optional("caption-store: manifestOf", manifestOf(f), () => null);
    return { f, own, m, id: m?.vid ?? (own ? item?.meta?.vid : null) ?? (idOf(f) ? `file:${idOf(f)}` : null) };
  }

  // TRACKS for a media FILE of an ITEM — the one lookup (a Video or Audio item's own, a video written inline in a post):
  // those made on the item (here, or where it was before it moved), then those kept anywhere else this person can READ
  // for the same media — their spaces that use Caption, their profile and those they follow — each read from when the
  // video was made, never whole.
  async function tracksFor(itemRef, file = undefined, { outside = null, onPart = null } = {}) {
    const item = await items.get(itemRef, outside ? { outside } : {});
    if (!item) return [];
    itemRef = item.ref;
    const { own, m, id } = await about(item, file);
    const refs = [itemRef, ...(item.meta?.was ?? []).filter(w => typeof w === "string" && w !== itemRef).slice(-4)];
    const rank = ts => {
      const seen = new Set();
      return ts
        .filter(t => t.file && !seen.has(t.ref) && seen.add(t.ref))
        .map(t => ({ ...t, first: t.by === item.by, here: refs.includes(t.in) }))
        // (The same media posted twice: its maker's track on THIS post stands for the like one on the other.)
        .filter((t, _, all) => t.here || !all.some(o => o.here && o.by === t.by && o.name === t.name && o.lang === t.lang))
        // (Those made on this post, the maker of the video first, then the oldest: the order never moves under a reader.)
        .sort((a, b) => (b.here ? 1 : 0) - (a.here ? 1 : 0) || (b.first ? 1 : 0) - (a.first ? 1 : 0) || a.at - b.at);
    };
    // (On an item that is one video, everything made on it is for it. In a post, for THIS file — or, from before files
    // had ids here, for none.)
    const mineHere = t => own || (t.for ? t.for === id : !m);
    const withIt = (await Promise.all(refs.map((r, i) => (i ? ctx.optional("caption-store: where it was", items.attached(r, KIND, {}), () => []) : items.attached(r, KIND, { outside }))))).flat().map(shape).filter(mineHere);
    if (outside || !id) return rank(withIt);
    if (withIt.length) onPart?.(rank(withIt));
    const roles = await ctx.require("roles");
    const teams = (await Promise.all((await space.mine.strict()).filter(x => x.kind === "server").map(async s => ((await (await ctx.optional("caption-store: roles", roles.of(s), () => null))?.apps())?.includes("caption") ? s : null)))).filter(Boolean);
    const me = await space.me.strict();
    const itemAt = /^t([0-9a-z]{9})/.exec(itemRef.slice(itemRef.lastIndexOf("/") + 1))?.[1];
    const from = Math.min(itemAt ? parseInt(itemAt, 36) : Infinity, m?.at ?? Infinity);
    const after = Number.isFinite(from) ? `t${Math.floor(from).toString(36).padStart(9, "0")}` : null;
    // (Not read: what the post itself has is still shown.)
    const kept = await ctx.optional("caption-store: kept elsewhere", async () => items.inPlaces({ spaces: teams, people: [me, ...(await items.following())].filter(Boolean) }, KIND, { after }), () => []);
    const elsewhere = kept.map(shape).filter(t => t.for === id || (refs.includes(t.in) && mineHere(t)));
    return rank([...withIt, ...elsewhere]);
  }

  // THE ONE TO SHOW FIRST: in the language this person chose last, else one their browser reads, else the first.
  function pick(tracks, { lang = null } = {}) {
    for (const want of [lang, ...(navigator.languages ?? [])].filter(Boolean)) {
      const t = tracks.find(t => t.lang && t.lang.toLowerCase() === want.toLowerCase()) ?? tracks.find(t => t.lang && base(t.lang) === base(want));
      if (t) return t;
    }
    return tracks[0] ?? null;
  }

  // THIS PERSON's CHOICE: shown or not, their language, their size — the account's (every device); a guest's: this page's.
  let chosen = null;
  async function prefs() {
    if (!chosen) {
      const p = await ctx.optional("caption-store: prefs", async () => edge.prefs(), () => null);
      chosen = { on: true, lang: null, size: 1, ...((await p?.get("captions")) ?? {}) };
    }
    return chosen;
  }
  async function setPrefs(change) {
    chosen = { ...(await prefs()), ...change };
    if (await space.account()) await (await edge.prefs()).set("captions", chosen);
    return chosen;
  }

  // WORK NOT SAVED: the last caption being written, kept as the account's own (sealed, every device), so that leaving the
  // editor loses nothing — one, `{ slot, … }`. A film's worth too long for a row is not kept (false back).
  const DRAFT = "caption-draft";
  const DRAFT_MAX = 48000;
  // (Its table held open once read: what is kept as a page is left goes out at once, in one call.)
  let drafts = null;
  const draft = async () => (await ctx.optional("caption-store: draft", async () => (drafts ??= (await space.account()) ? await edge.prefs() : null)?.get(DRAFT), () => null)) ?? null;
  async function keepDraft(d) {
    if (!drafts || JSON.stringify(d ?? null).length > DRAFT_MAX) return false;
    await drafts.set(DRAFT, d ?? false);
    return true;
  }

  // ITS LINES, read once a page (a file's content never changes: an edit is another file).
  const read = new Map();
  const lines = t => ctx.cache(read, idOf(t.file) ?? t.ref, async () => parse(await (await files.get(t.file)).text()));

  async function store(place, open, parsed) {
    // (Never inline: a long film's lines outgrow a row.)
    return files.put(new File([write(parsed)], "captions.vtt", { type: "text/vtt" }), { space: place, public: open, app: "caption", inline: false });
  }
  // Lines AS READ with an audio (or a video, where no text is without times). A song's lyrics from before 12-24 are one
  // cue over its whole length: plain text, a line each.
  const asHeard = (got, audio) => {
    if (!audio) return { ...got, untimed: false };
    const [c, d] = got.cues;
    const each = c ? c.end - c.start : 0;
    // (Plain lines added before 12-24: spread evenly by us, to the millisecond, never by a person.)
    if (d && got.cues.length > 3 && got.cues.every((q, i) => Math.abs(q.start - i * each) < 0.02 * (i + 1) && Math.abs(q.end - q.start - each) < 0.02)) return { ...got, untimed: true };
    return got.cues.length === 1 && c.end - c.start > 60 ? { head: got.head, ...spread(c.text.split("\n").filter(l => l.trim()).map(text => ({ text })), c.end) } : got;
  };
  const linesIn = (text, duration) => {
    const p = parse(text, { duration });
    if (!p.cues.length) throw new Error("There are no lines in it.");
    return p;
  };
  // Whether it is for something HEARD, not seen: the item's own audio, or an audio file in a post.
  const heard = (item, f) => kinds.domain(item?.kind) === "audio" || (!!f && kinds.mediaOf(f)?.domain === "audio");
  async function add(itemRef, source, { lang = "", label = "", place = undefined, file = null } = {}) {
    const name = typeof source === "string" ? "" : source.name ?? "";
    const item = await items.get(itemRef);
    if (!item) throw new Error("that item is not here");
    const { f, id } = await about(item, file);
    const parsed = linesIn(typeof source === "string" ? source : await source.text(), f?.duration);
    // (Over a picture there is no text without times: a guess to be set right. A song's or a talk's words are read as text.)
    if (!heard(item, f)) parsed.untimed = false;
    lang = String(lang || languageOf(name)).slice(0, 16);
    // (Its name: as given; a file's own where that says more than its language does.)
    label = String(label || (lang ? "" : name.replace(/\.\w+$/, ""))).slice(0, 60);
    const at = await items.placeOf(item);
    if (at.outside && place === undefined) throw new Error("Only members add captions here. Keep them as your own instead.");
    const open = !!at.public && (place ? await items.publicIn(place, KIND) : true);
    const ref = await store(place === undefined ? at.place : place, open, parsed);
    return items.attach(item.ref, KIND, label || languageName(lang) || "Captions", { meta: { lang, label, ...(id ? { for: id } : {}) }, files: [ref], ...(place !== undefined ? { place } : {}) });
  }
  // ONE, by its reference (anyone's this person may read), or null. (Not answered yet: said so, `not-yet` — never null.)
  async function one(ref, { outside = null } = {}) {
    const x = await items.get.strict(ref, outside ? { outside } : {});
    return x?.kind === KIND ? shape(x) : null;
  }
  const spaceOf = async t => (t.place ? ((await space.mine.strict()).find(s => s.id === t.place.id) ?? null) : null);
  async function update(ref, { lang = null, label = null, text = null } = {}) {
    const was = await one(ref);
    if (!was || was.by !== (await space.me.strict())) throw new Error("Only its author changes a caption.");
    const video = await ctx.optional("caption-store: placeOf", items.placeOf(was.in), () => null);
    const next = { lang: lang ?? was.lang, label: label ?? was.label };
    // Read by more people than its video is (made so before 12-24): made again where only the video's readers are.
    if (was.open && video && !video.public) return remake(was, was.in, { ...next, text });
    const files_ = text == null ? null : [await store(await spaceOf(was), was.open, linesIn(text))];
    await items.editItem(ref, next.label || languageName(next.lang) || "Captions", { meta: { ...next, ...(was.for ? { for: was.for } : {}) }, ...(files_ ? { files: files_ } : {}) });
    return ref;
  }
  // MADE AGAIN on `to` (its video moved, or read by fewer people than it was; or put on another video), then the old one
  // removed: the new one stands before the old goes. `beside`: with the video.
  async function remake(t, to, { lang = t.lang, label = t.label, text = null, beside = false } = {}) {
    text ??= write(await lines(t));
    const ref = await add(to, text, { lang, label, ...(beside ? {} : { place: await spaceOf(t) }) });
    await items.remove(t.ref);
    return ref;
  }
  // This person's own tracks on `from`, FOLLOWING it to where it now is (`share`: moved, or its audience changed where it
  // is): kept beside it, or where they chose, and read by nobody who does not read the video.
  async function carry(from, to = from) {
    const video = await items.placeOf(to);
    const home = ref => (String(ref).startsWith("space:") ? ref.slice(0, ref.indexOf("/")) : null);
    for (const t of (await mine({ window: "all" })).filter(t => t.in === from)) {
      const beside = (home(t.ref) ?? "") === (home(from) ?? "");
      if (from !== to || (beside && t.open !== !!video.public) || (t.open && !video.public)) await remake(t, to, { beside });
      // (Its row already reads as its video does; its file's key is told so too.)
      else if (beside && t.file) await items.editItem(t.ref, t.label || t.name, { files: [t.file] });
    }
  }
  // Put on ANOTHER video or audio (the one it was made for was replaced or deleted).
  const moveTo = async (ref, to) => remake(await one(ref), to, { beside: true });
  const remove = ref => items.remove(ref);
  // The lyrics an audio's own TAGS carry, where it has no track: { head, cues }, or null.
  async function carried(file) {
    const m = await ctx.optional("caption-store: manifestOf", manifestOf(file), () => null);
    const words = String(m?.tags?.lyrics ?? "").trim();
    if (!words) return null;
    return parse(words, { duration: m.duration });
  }
  // THIS PERSON's tracks wherever they are kept (another's — `person` — on their profile), within a list's window
  // (`items.feed` options: a feed bar's), newest first.
  // (`person`, never `by`: a feed bar's options carry a `by` of their own — what Top counts.)
  async function mine({ sort = "new", person = null, ...options } = { window: "all" }) {
    const read = await items.feed.strict(person ? { person } : { yours: true }, { kinds: KIND, sort, ...options });
    return ctx.stated(read.map(shape), read.state); // (its read state with it: some of it still arriving is not all of it)
  }
  return {
    tracksFor, pick, prefs, setPrefs, draft, keepDraft, add, one, update, remove, moveTo, carry, carried, mine, heard, asHeard, KIND, shape,
    lines: ctx.total("caption-store.lines", () => null, lines),
    parse, write, toSrt, time, seconds, languages, languageName, languageOf,
  };
}
// (For its tests.)
export const text = { parse, write, toSrt, time, seconds, languageOf };
