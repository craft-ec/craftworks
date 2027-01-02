// PUBLISHING, a service (the page's: `apphost` HOST): a file becoming an item GOES ON while its person uses other apps.
// An app's frame ends when its app is left, so the work is here: the file MADE by its domain's maker (`kinds`: a
// video's or an audio's renditions, an image's thumbnail; a book is opened in the app's frame, `book-studio.prepare`,
// and only put here), then the item (`items.submit`), then its timed text. Each one is a TASK in the header's list
// (`tasks`), with a way to try again. The WORK is in this page's memory only: a closed tab stops it.
// A DRAFT (owner 12-29: "it should all show as draft in Studio"): every upload not published yet — chosen and not sent,
// under way, stopped or refused — kept in the account's own table `uploads` (`d/<id>`, sealed as each of its tables),
// so on any device: its details, its cover, its captions, and by which bytes its file is known again. A browser opens
// no file by itself after its page is gone: the same file is chosen again, and only what was not stored is sent
// (`files`, whose rows name the draft). Published, or thrown away, it is gone with them.
//
//   const publishing = await ctx.require("publishing");
//   const ids = await publishing.begin([{ file, domain, space, outside, audience, write, kind, title, body, meta,
//                                         thumb, cover, book, subtitles, keepOriginal, lossless, app, page }])   // on a gesture, once for all
//       // replace: an item of this person's whose FILE this one takes the place of: the item stays (its address, its
//       //   comments, its counts, its captions); keepCover: with the cover it has
//       // thumb: the small picture its row shows; cover: one chosen over the file's own (both data: URLs)
//       // page: the address its item's reference is added to ("#/video/p/")
//       // draft: the draft it was (its id is then the job's)
//   const ids = await publishing.saveDraft([the same])   // kept, not begun; `draft`: that one, as it is now
//   await publishing.drafts()     // [{ id, domain, kind, title, name, size, thumb, replace, space, at, begun, sent: 0 to 1, who }]
//                                 //    newest first, those under way in this page left out
//   await publishing.one(id)      // all of it: { …, body, meta, audience, write, cover, keepOriginal, lossless, subtitles: [File] }
//   await publishing.check(id, file)   // whether it is that draft's file; without an id: the draft whose file it is, or null
//   await publishing.remove(id)   // thrown away
//   await publishing.list()       // [{ id, domain, title, thumb, state: "waiting"|"running"|"done"|"failed", said, p, pct (p in words), href }]
//   await publishing.onChange(fn) // fn(the same list, without `thumb`), as they go; gives back how to stop
//   await publishing.result(id)   // { item, ref, title } once done, else null
//   await publishing.retry(id) · await publishing.forget(id)

// HOW FAR IT IS, over the whole of it (pure): a maker's stage and its own part done → { said, p } with p 0 to 1.
// Uploading is most of it; what a stage before it skipped, the bar passes over.
// (The words are the maker's own where it says them, `step`: a video's every one.)
const STAGES = [
  [/^(loading|tags|tracks|length|check(ing|ed))/, "Reading the file", 0, 0],
  [/^reading/, "Reading the file", 0, 0],
  [/^poster/, "Getting it ready", 0.03, 0.04],
  [/^preparing/, "Getting it ready", 0.04, 0.08],
  [/^scrub/, "Getting it ready", 0.08, 0.1],
  [/^keeping/, "Uploading the original", 0.1, 0.4],
  [/^encoding the sound/, "Making it ready to stream", 0.05, 0.3],
  [/^encoding/, "Making it ready to stream", 0.4, 0.65],
  // (A video copied, nothing made before it is posted: its upload is all there is.)
  [/^storing the small pictures/, "Uploading", 0.95, 0.95],
  [/^naming/, "Reading the file", 0.95, 0.95],
  [/^storing the video/, "Uploading", 0.1, 0.95],
  // (A song: made in a moment, each of its versions counted by its size.)
  [/^storing the sound/, "Uploading", 0.3, 0.95],
  [/^storing/, "Uploading", 0.65, 0.95],
  // (A song, a photo or a book: what is sent is all of it, so the bar and the amount beside it say the same.)
  [/^uploading/, "Uploading", 0, 1],
];
export function progressOf({ stage = "", step = null, p = 0, slow = false } = {}) {
  const [, said, from, to] = STAGES.find(([re]) => re.test(stage)) ?? [null, "Finishing", 0.95, 0.97];
  const what = step ?? said;
  const held = slow === "refused" ? "Your node does not take more yet, it may still be looking for other nodes. Tried again until it does" : "The network is slow to take some pieces";
  return { what, said: slow ? `${what}. ${held}` : what, p: from + (to - from) * Math.max(0, Math.min(1, p || 0)) };
}

export async function start(ctx) {
  const [kinds, items, files, tasks, catalog, kept, theme, node, fault, awake] = await Promise.all(["kinds", "items", "files", "tasks", "media-catalog", "upload-drafts", "theme", "node", "fault", "awake"].map(n => ctx.require(n)));
  const jobs = new Map(); // id → the job
  const fns = new Set();
  const view = j => ({ id: j.id, replace: j.replace ?? null, who: j.who ?? null, domain: j.domain, title: j.title, state: j.state, said: j.said, paused: awake.words(), p: j.p, pct: `${Math.round(j.p * 100)}%${j.inAll ? " in all" : ""}`, href: j.href, parts: j.parts ?? null, at: j.at ?? null, step: j.what ?? null, waits: j.waits ?? "", sent: j.done ?? 0, size: j.size ?? 0, part: j.part ?? 0, item: j.item });
  const all = () => [...jobs.values()].map(view);
  let owed = null;
  const told = (now = true) => {
    if (!now) return void (owed ??= setTimeout(() => told(), 250)); // (progress: at most four a second)
    clearTimeout(owed);
    owed = null;
    const l = all();
    fns.forEach(f => f(l));
  };

  const makerOf = domain => kinds.media().find(m => m.domain === domain)?.maker;
  const AV = "video-studio";
  async function make(j, onProgress) {
    onProgress({ stage: "reading", step: j.replace ? `Asking your node where “${j.title}” is kept` : "Asking your node where it is to be kept" });
    if (j.replace) j.place = await items.placeOf(j.replace);
    const up = j.replace ? { space: j.place.place, public: j.place.public } : j.outside ? { space: null, public: true } : await items.uploadPlace({ board: j.space?.id ?? null, audience: j.audience });
    const opts = { space: up.space, public: up.public, app: j.app ?? j.domain, keepOriginal: j.keepOriginal, lossless: !!j.lossless, draft: j.id, onProgress };
    // (THE OLD FILM PLAYS ON until the new one is as good: owner 2027-01-02, "why the previous
    // uploaded version 720p missing from the player?")
    if (j.replace && makerOf(j.domain) === AV) opts.atLeast = await (await ctx.require("video-studio")).bestOf(await items.get.strict(j.replace));
    if (j.only) Object.assign(opts, { only: j.only, keepOriginal: j.only.includes("original"), lossless: j.only.includes("lossless") });
    // (A book was opened in its app's frame — a stranger's PDF is never read in this page: here its bytes are put.)
    if (j.book) return { ...(await files.put(j.file, { space: up.space, public: up.public, app: opts.app, draft: j.id, onProgress: e => e.phase !== "reading" && onProgress({ stage: "uploading", slow: !!e.slow, done: e.done, size: e.size, p: e.done / Math.max(1, e.size) }) })), name: j.file.name, ...j.book };
    const maker = makerOf(j.domain);
    onProgress({ stage: "reading", step: `Loading what makes ${j.domain === "image" ? "photos" : j.domain === "audio" ? "songs" : "videos"} ready to stream`.replace("photos ready to stream", "photos ready") });
    if (maker === AV) return (await ctx.require("video-studio")).make(j.file, opts);
    if (maker === "image-studio") return (await ctx.require("image-studio")).make(j.file, opts);
    throw new Error(`${j.domain}: not a kind that is published`);
  }
  let tidying = 0;
  // WHAT IT IS DOING, EXACTLY (owner 2027-01-02): the step by its name and how much of it is done; with nothing new for STILL, how
  // long that has been, and a node that does not answer said as such: never one line that stands.
  const STILL = 5000;
  const NO_ANSWER = new Set(["silent", "lost"]);
  function tell(j) {
    const still = Date.now() - j.moved;
    const down = theme.nodeDown(); // (then the network is not what is slow)
    const waits = down ?? (still >= STILL ? `${Math.round(still / 1000)} s` : "");
    const said = [down ? j.what : j.step, j.sent, waits].filter(Boolean).join(" · ");
    if (said === j.said) return false;
    j.said = said;
    // (What is beside the step: the network slow, how long nothing came, the node away. Said too where its parts tell the step.)
    j.waits = [!down && j.what && j.step.startsWith(`${j.what}. `) ? j.step.slice(j.what.length + 2) : "", waits].filter(Boolean).join(" · ");
    j.task.update({ p: j.p, step: j.step, where: [j.where, j.sent, waits].filter(Boolean).join(" · ") });
    return true;
  }
  const doing = (j, step, sent = "", what = step) => {
    j.what = what;
    if (j.step !== step || j.sent !== sent) Object.assign(j, { step, sent, moved: Date.now() });
    tell(j);
    told(false);
  };
  let clock = null;
  const ticks = () => void (clock ??= setTimeout(() => {
    clock = null;
    const going = [...jobs.values()].filter(j => j.state === "running");
    if (going.map(tell).includes(true)) told();
    if (going.length) ticks();
  }, 1000));
  const silent = () => NO_ANSWER.has(node.standing().s);
  // (A node that did not answer stops no upload: it is gone on with once it does, and what is stored already is not sent again.
  // Whatever fails while it is silent, "not there" too, is that.)
  const AGAIN = { transient: { tries: 10, wait: n => Math.min(2000 * 2 ** n, 30000) } };
  const through = (what, f) => fault.attempt("publishing", what, async () => {
    await node.whenAnswers();
    try {
      return await f();
    } catch (e) {
      throw silent() ? new fault.Fault("transient", what, { message: e?.message ?? String(e), cause: e }) : e;
    }
  }, { policy: AGAIN });
  async function run(j) {
    j.state = "running";
    Object.assign(j, { step: null, sent: "", moved: Date.now() });
    j.task = tasks.add({ id: `publishing:${j.id}`, what: `Uploading “${j.title}”`, where: j.where, href: j.up, title: j.title, covers: [`draft|${j.id}`] });
    doing(j, "Beginning");
    ticks();
    told();
    // (Kept beside the work, never waited on by it: a table that cannot be saved to now stops no upload.)
    const draft = ctx.optional("publishing: draft", kept.keep(j.id, j, { begun: true }), () => null);
    try {
      // (Tried again after its file was up: the file is not sent twice.)
      j.ref ??= await through("an upload", () => make(j, e => {
        const at = progressOf(e);
        // (Each part's own, for the list of them; the bar is over all that is made before it is published.)
        Object.assign(j, { parts: e.parts ?? j.parts, at: e.parts ? e.at : j.at, done: e.done ?? 0, size: e.size ?? 0, part: e.p ?? 0 });
        j.p = Math.max(j.p, e.turn ? (e.turn.n + at.p) / Math.max(1, e.turn.of) : at.p);
        const sent = theme.sentOf(e.done, e.size);
        j.inAll = !!sent && e.stage !== "uploading"; // (a video's bar is over its making too, the amount over one version)
        doing(j, at.said, sent, at.what);
      }));
      j.inAll = false;
      j.p = Math.max(j.p, 0.97);
      doing(j, j.replace ? `Putting the new file in “${j.title}”` : "Uploaded. Adding it to the page");
      told();
      // (Never said twice: a new item that was sent and not answered may be there.)
      await node.whenAnswers();
      j.item ??= await (j.replace ? through("a file replaced", () => publish(j)) : publish(j));
      await words(j);
      // (PUBLISHED: its draft goes behind it — no list shows it from here, and the browser asks before a page still at it
      // is closed.)
      tidying++;
      ctx.background("publishing: draft over", draft.then(() => kept.drop(j.id, { posted: true })).finally(() => tidying--));
      j.href = j.replace ? j.page : j.page ? `${j.page}${encodeURIComponent(j.item)}` : await items.pageOf(j.item, j.kind);
      // (A video goes up in its lowest quality first: the rest is made here behind it, from the same file.)
      const more = makerOf(j.domain) === AV ? (await ctx.require("video-studio")).toCome(j.ref) : null;
      const adding = more ? ` in ${more.ready}. Adding ${more.next.join(", ")}: keep this page open` : "";
      Object.assign(j, { state: "done", p: 1, said: j.missed.length ? `Published${adding}, but not added: ${j.missed.join(", ")}` : `${j.replace ? "Replaced" : "Published"}${adding}` });
      j.task.done({ what: `${j.replace ? "Uploaded a new file for" : "Published"} “${j.title}”${j.missed.length ? `, but not added: ${j.missed.join(", ")}` : ""}`, href: j.href });
    } catch (e) {
      ctx.failed("publishing", e, `${j.file.name}: ${e.message ?? e}`);
      Object.assign(j, { state: "failed", said: ctx.say(e) });
      j.task.fail(j.said, { what: `${j.replace ? "File not replaced" : "Not published"}: “${j.title}”`, retry: () => retry(j.id) });
    }
    told();
    next();
  }
  async function publish(j) {
    const ref = j.ref;
    if (j.replace) return replaced(j, ref);
    if (j.cover) ref.preview = j.cover;
    // Its own TAGS: the fields its kind has, unless given.
    const own = Object.fromEntries((kinds.of(j.kind)?.fields ?? []).map(f => [f, ref.tags?.[catalog.tagFor(j.kind, f)]]).filter(([, v]) => v != null && v !== ""));
    const meta = { ...own, ...Object.fromEntries(Object.entries(j.meta ?? {}).filter(([, v]) => v != null && v !== "")) };
    // A video or an audio sent as it is (not encoded here) carries its video id on the item (a manifest has its own).
    if (makerOf(j.domain) === AV) {
      const studio = await ctx.require("video-studio");
      if (ref.type !== studio.MANIFEST && ref.key) meta.vid = await studio.videoId(ref.key);
    }
    return items.submit({ board: j.space?.id ?? null, outside: j.outside, title: j.title, body: j.body, kind: j.kind, meta, audience: j.outside ? "public" : j.audience, write: j.write, files: [ref] });
  }
  // ANOTHER FILE FOR AN ITEM MADE ALREADY: read again as it is now (it may have been edited meanwhile), its first file changed.
  async function replaced(j, ref) {
    const it = await items.get.strict(j.replace);
    if (!it) throw new Error("It is not here any more, so its file was not replaced.");
    const was = it.files?.find(f => f?.duration || f?.preview) ?? it.files?.[0] ?? null;
    if (j.keepCover && was?.preview) ref.preview = was.preview;
    const meta = { ...(it.meta ?? {}) };
    delete meta.vid;
    if (makerOf(j.domain) === AV) {
      const studio = await ctx.require("video-studio");
      if (ref.type !== studio.MANIFEST && ref.key) meta.vid = await studio.videoId(ref.key);
    }
    await items.editItem(it.ref, it.body ?? "", { meta, files: was ? it.files.map(f => (f === was ? ref : f)) : [ref] });
    return it.ref;
  }
  // Its TIMED TEXT: the files given, else the lyrics the file carries (timed or not).
  async function words(j) {
    if (makerOf(j.domain) !== AV || j.replace) return;
    const subs = await ctx.require("caption-store");
    for (const s of j.subtitles ?? [])
      await subs.add(j.item, s).catch(e => (ctx.failed("publishing", e, `timed text ${s.name}: ${e.message}`), j.missed.push(s.name)));
    if (j.subtitles?.length || j.domain !== "audio") return;
    const lyrics = (await ctx.optional("publishing: probe", (await ctx.require("video-studio")).probe(j.file), () => null))?.lyrics;
    if (lyrics) await ctx.background("publishing: subs.add", subs.add(j.item, lyrics, { label: kinds.attachLabel("caption", j.kind) }));
  }
  // A video or an audio ONE AT A TIME (each encodes on this device); others three.
  function next() {
    const going = [...jobs.values()].filter(j => j.state === "running");
    const av = j => makerOf(j.domain) === AV;
    const j = [...jobs.values()].find(j => j.state === "waiting" && (av(j) ? !going.some(av) : going.filter(x => !av(x)).length < 3));
    if (!j) return;
    ctx.background("publishing: run", run(j));
    next();
  }

  async function begin(list) {
    const ids = [];
    for (const x of list) {
      // (Another file for an item, stopped before: the draft it was, by its file.)
      const id = x.draft ?? (x.replace ? await ctx.optional("publishing: the same", kept.again(x, going), () => null) : null) ?? kept.newId();
      if (going(id)) continue;
      const title = String(x.title || x.file.name.replace(/\.[^.]+$/, "")).trim().slice(0, 300);
      const up = x.replace ? x.page : "#/studio";
      jobs.set(id, { ...x, id, title, up, where: x.space?.name ? `In ${x.space.name}` : "", state: "waiting", said: "Waiting for its turn", p: 0, missed: [], ref: null, item: null, href: null });
      ids.push(id);
    }
    told();
    next();
    return ids;
  }
  async function retry(id) {
    const j = jobs.get(id);
    if (j?.state !== "failed") return false;
    Object.assign(j, { state: "waiting", said: "Waiting for its turn", p: 0, missed: [] });
    told();
    next();
    return true;
  }
  async function forget(id) {
    const j = jobs.get(id);
    if (!j || !["done", "failed"].includes(j.state)) return false;
    if (j.state === "failed") j.task.drop();
    jobs.delete(id);
    told();
    return true;
  }
  async function result(id) {
    const j = jobs.get(id);
    return j?.state === "done" ? { item: j.item, ref: j.ref, title: j.title } : null;
  }
  async function list() {
    return [...jobs.values()].map(j => ({ ...view(j), thumb: j.cover ?? j.thumb ?? null }));
  }
  async function onChange(fn) {
    fns.add(fn);
    return () => fns.delete(fn);
  }
  // ITS DRAFTS (`upload-drafts`): those under way here are the jobs above, never listed twice.
  const going = id => ["running", "waiting"].includes(jobs.get(id)?.state);
  const done = id => jobs.get(id)?.state === "done";
  async function saveDraft(list) {
    const ids = [];
    for (const x of list) {
      const id = x.draft ?? kept.newId();
      // (One waiting for its turn is kept too: it may be begun before its draft is saved.)
      if (jobs.get(id)?.state !== "running" && !done(id)) await kept.keep(id, x);
      ids.push(id);
    }
    return ids;
  }
  const drafts = async () => (await kept.list()).filter(d => !going(d.id) && !done(d.id)).map(d => ({ ...d, said: jobs.get(d.id)?.state === "failed" ? jobs.get(d.id).said : null }));
  async function check(id, file) {
    return kept.check(id, file, x => going(x) || done(x));
  }
  async function one(id) {
    return kept.one(id);
  }
  async function remove(id) {
    if (going(id)) return false;
    await forget(id);
    await kept.drop(id);
    told();
    return true;
  }
  // THE PAGE STAYS WHILE SOMETHING IS SENT: a newer version waits (the loader asks `drafts` first), and the browser asks
  // before the tab is closed or loaded again.
  // (A draft still being saved too: closed then, the page opened next would show it as it was before.)
  const busy = () => tidying > 0 || kept.saving() || [...jobs.values()].some(j => ["running", "waiting"].includes(j.state));
  (await ctx.require("drafts")).holds(busy);
  addEventListener("beforeunload", e => busy() && (e.preventDefault(), (e.returnValue = "Your upload stops, or your last change is lost, if you leave.")));
  // (Another device's, or this page's own: told as they change.)
  ctx.background("publishing: drafts", kept.onChange(() => told(false)));
  return { saveDraft, drafts, one, check, remove, begin, retry, forget, result, list, onChange };
}
