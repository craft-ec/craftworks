// PUBLISHING, a service (the page's: `apphost` HOST): a file becoming an item GOES ON while its person uses other apps.
// An app's frame ends when its app is left, so the work is here: the file MADE by its domain's maker (`kinds`: a
// video's or an audio's renditions, an image's thumbnail; a book is opened in the app's frame, `book-studio.prepare`,
// and only put here), then the item (`items.submit`), then its timed text. Each one is a TASK in the header's list
// (`tasks`), with a way to try again. In this page's memory only: a closed tab stops it (a file's upload resumes when
// the file is picked again: `files`).
//
//   const publishing = await ctx.require("publishing");
//   const ids = await publishing.begin([{ file, domain, space, outside, audience, write, kind, title, body, meta,
//                                         thumb, cover, book, subtitles, keepOriginal, app, page }])   // on a gesture, once for all
//       // replace: an item of this person's whose FILE this one takes the place of: the item stays (its address, its
//       //   comments, its counts, its captions); keepCover: with the cover it has
//       // thumb: the small picture its row shows; cover: one chosen over the file's own (both data: URLs)
//       // page: the address its item's reference is added to ("#/video/p/")
//   await publishing.list()       // [{ id, domain, title, thumb, state: "waiting"|"running"|"done"|"failed", said, p, href }]
//   await publishing.onChange(fn) // fn(the same list, without `thumb`), as they go; gives back how to stop
//   await publishing.result(id)   // { item, ref, title } once done, else null
//   await publishing.retry(id) · await publishing.forget(id)

// HOW FAR IT IS, over the whole of it (pure): a maker's stage and its own part done → { said, p } with p 0 to 1.
// Uploading is most of it; what a stage before it skipped, the bar passes over.
const STAGES = [
  [/^reading/, "Reading the file", 0, 0.03],
  [/^poster/, "Getting it ready", 0.03, 0.04],
  [/^preparing/, "Getting it ready", 0.04, 0.08],
  [/^scrub/, "Getting it ready", 0.08, 0.1],
  [/^keeping/, "Uploading the original", 0.1, 0.4],
  [/^encoding/, "Making it ready to stream", 0.4, 0.65],
  // (A video copied, nothing made before it is posted: its upload is all there is.)
  [/^storing the video/, "Uploading", 0.1, 0.95],
  [/^storing/, "Uploading", 0.65, 0.95],
  [/^uploading/, "Uploading", 0.05, 0.95],
];
export function progressOf({ stage = "", p = 0 } = {}) {
  const [, said, from, to] = STAGES.find(([re]) => re.test(stage)) ?? [null, "Finishing", 0.95, 0.97];
  return { said, p: from + (to - from) * Math.max(0, Math.min(1, p || 0)) };
}

export async function start(ctx) {
  const [kinds, items, files, tasks, catalog] = await Promise.all(["kinds", "items", "files", "tasks", "media-catalog"].map(n => ctx.require(n)));
  const jobs = new Map(); // id → the job
  const fns = new Set();
  let n = 0;
  const view = j => ({ id: j.id, replace: j.replace ?? null, domain: j.domain, title: j.title, state: j.state, said: j.said, p: j.p, href: j.href });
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
    if (j.replace) j.place = await items.placeOf(j.replace);
    const up = j.replace ? { space: j.place.place, public: j.place.public } : j.outside ? { space: null, public: true } : await items.uploadPlace({ board: j.space?.id ?? null, audience: j.audience });
    const opts = { space: up.space, public: up.public, app: j.app ?? j.domain, keepOriginal: j.keepOriginal, onProgress };
    // (A book was opened in its app's frame — a stranger's PDF is never read in this page: here its bytes are put.)
    if (j.book) return { ...(await files.put(j.file, { space: up.space, public: up.public, app: opts.app, onProgress: e => e.phase !== "reading" && onProgress({ stage: "uploading", p: e.done / Math.max(1, e.size) }) })), name: j.file.name, ...j.book };
    const maker = makerOf(j.domain);
    if (maker === AV) return (await ctx.require("video-studio")).make(j.file, opts);
    if (maker === "image-studio") return (await ctx.require("image-studio")).make(j.file, opts);
    throw new Error(`${j.domain}: not a kind that is published`);
  }
  async function run(j) {
    j.state = "running";
    j.said = "Reading the file";
    j.task = tasks.add({ id: `publishing:${j.id}`, what: `Uploading “${j.title}”`, where: j.where, href: j.up, title: j.title, covers: [`up|${j.file.name}|${j.file.size}`] });
    told();
    try {
      // (Tried again after its file was up: the file is not sent twice.)
      j.ref ??= await make(j, e => {
        const at = progressOf(e);
        j.said = at.said;
        j.p = Math.max(j.p, at.p);
        j.task.update({ p: j.p, step: at.said });
        told(false);
      });
      j.said = "Finishing";
      j.p = Math.max(j.p, 0.97);
      j.task.update({ step: "Adding it to the page" });
      told();
      j.item ??= await publish(j);
      await words(j);
      j.href = j.replace ? j.page : j.page ? `${j.page}${encodeURIComponent(j.item)}` : await items.pageOf(j.item, j.kind);
      Object.assign(j, { state: "done", p: 1, said: j.missed.length ? `Published, but not added: ${j.missed.join(", ")}` : j.replace ? "Replaced" : "Published" });
      j.task.done({ what: `${j.replace ? "Replaced the file of" : "Published"} “${j.title}”${j.missed.length ? `, but not added: ${j.missed.join(", ")}` : ""}`, href: j.href });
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
      const id = `${Date.now().toString(36)}-${++n}`;
      const title = String(x.title || x.file.name.replace(/\.[^.]+$/, "")).trim().slice(0, 300);
      const up = x.replace ? x.page : x.page ? x.page.replace(/p\/$/, "up") : null;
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
  return { begin, retry, forget, result, list, onChange };
}
