// UPLOAD PARTS, a service (the page's: `apphost` HOST): WHAT ONE UPLOAD OF THIS PERSON'S IS MADE OF, whether each part is still
// there, and the ones they choose REPAIRED or UPLOADED AGAIN (owner 2027-01-02: "It should show which components is available.
// And user select which components they want to repair or reupload"). A video's or a song's versions, its original, its timeline
// pictures (`media-parts`); a photo's, a book's or another file's one file; the captions they wrote on it.
// Only when its person looks: nothing here runs by itself, and nothing warns (what nobody opens, the network may let go of).
//   REPAIR   every piece asked for, what is gone made again from the rest (`files.mend`). Needs no file.
//   UPLOAD   from a file its person chooses: the same one (only what is not there is sent, where the part comes out the same) or
//            another (owner: "create only parts user pick. not replace the whole set"). What they did not choose stays as it is.
// It goes on when Studio is left, as a task in the header's list; the page stays for it (`drafts.holds`).
//
//   const parts = await ctx.require("upload-parts");
//   await parts.list(itemRef)          // [{ id, name, note, size, about, state, sent, file, is }]
//        // state: "made", "pending" (to be made), "none" (never made, can be), "kept" (in the post itself), "gone" (the list of them), "other" (made elsewhere, none yet)
//        // file: whether it can be uploaded again here;  is: what was last seen of it here (`check`, a repair), or null
//   await parts.check(itemRef, id)     // { s: "whole" | "thin" | "part" | "gone" | "unknown", looked, lost, of }: a quick look
//   await parts.compare(itemRef, file)   // a file chosen: { same (null: nothing says), has (parts made from it already), parts (what it
//        // can have: `studio.plan`), lines, lossless, off (seconds it runs longer, or less), one (stored as one file, or its list is gone) }
//   await parts.begin(itemRef, ids, file | null)    // repaired, or made from `file`
//   await parts.progress(itemRef)      // { job, adding }: of what was begun here { state: "running" | "done" | "failed", at (a part's id), left (those waiting), checking: a file compared { said, p, sent, size },
//                                      // said, p, sent, size, file, faults } | null; of a film just uploaded, its other versions { id, step, … } | null
//   await parts.stillToAdd()           // every upload with versions still to add: being added here, or waiting for its person
//   await parts.onChange(fn)           // fn(), as any of it goes; gives back how to stop
const FRESH = 10 * 60e3;

export async function start(ctx) {
  const [items, files, space, tasks, kinds, studio, node, theme] = await Promise.all(["items", "files", "space", "tasks", "kinds", "video-studio", "node", "theme"].map(n => ctx.require(n)));
  const seen = new Map(); // `${item}|${part}` → what was last seen of it, `at`
  const jobs = new Map(); // item → its job
  const fns = new Set();
  let owed = null;
  const told = (now = true) => {
    if (!now) return void (owed ??= setTimeout(() => ((owed = null), told()), 250));
    fns.forEach(f => f() === false && fns.delete(f));
  };
  const mine = async ref => {
    const it = await items.get.strict(ref);
    if (!it) throw new Error("It is not here: removed, or not found yet.");
    if (it.by !== (await space.me.strict())) throw new Error("Only who uploaded it can repair it.");
    return it;
  };
  const fileOf = it => it.files?.find(f => f?.duration || f?.preview) ?? it.files?.[0] ?? null;
  const NAMES = { image: "The photo", book: "The book", video: "The video, as it was uploaded", audio: "The sound, as it was uploaded" };

  // ITS PARTS with where each is stored (`ref`: for this page alone).
  async function partsOf(it) {
    const f = fileOf(it);
    const domain = kinds.domain(it.kind);
    let out;
    if (f?.type === studio.MANIFEST)
      out = await studio.partsOf(it).then(l => l.map(p => ({ ...p, file: true })), e => {
        if (e?.kind !== "gone") throw e;
        return [{ id: "list", name: "The list of its versions", note: "without it none of them can be found", size: f.size, state: "gone", file: false }];
      });
    else out = f ? [{ id: "file", name: NAMES[domain] ?? "The file", note: f.name ?? "", size: f.size, state: f.inline ? "kept" : "made", file: !f.inline, ref: f }] : [];
    if (f?.preview && domain !== "image") out.push({ id: "cover", name: "The cover", note: "", size: 0, state: "kept", file: false });
    if (["video", "audio"].includes(domain)) {
      const tracks = await ctx.optional("upload-parts: captions", (await ctx.require("caption-store")).tracksFor(it.ref), () => []);
      const word = kinds.attachLabel("caption", it.kind);
      if (!tracks.some(t => t.by === it.by)) out.push({ id: "captions", name: word, note: "", size: 0, state: "other", file: false });
      for (const t of tracks.filter(t => t.by === it.by && t.file)) out.push({ id: `caption:${t.ref}`, name: `${word}: ${t.name}`, note: "", size: t.file.size, state: t.file.inline ? "kept" : "made", file: false, ref: t.file });
    }
    return out.map(p => ({ about: false, sent: null, ref: null, ...p }));
  }
  const keyOf = (ref, id) => `${ref}|${id}`;
  // (What was seen is of the one stored then: another in its place was not looked at.)
  const shown = (ref, { ref: at, ...p }) => {
    const had = seen.get(keyOf(ref, p.id));
    if (had && at?.root) had.root ??= at.root;
    const { from, root, ...is } = had?.root && at?.root && had.root !== at.root ? (seen.delete(keyOf(ref, p.id)), {}) : had ?? {};
    return { ...p, is: is.s ? is : null };
  };
  async function list(ref) {
    return (await partsOf(await mine(ref))).map(p => shown(ref, p));
  }
  const checks = new Map();
  async function check(ref, id) {
    const key = keyOf(ref, id);
    const had = seen.get(key);
    if (had && had.s !== "unknown" && Date.now() - had.at < FRESH) return had;
    return ctx.cache(checks, key, async () => {
      const p = (await partsOf(await mine(ref))).find(p => p.id === id);
      const is = { ...(p?.ref ? await files.look(p.ref) : { s: "unknown", looked: 0, lost: 0 }), at: Date.now() };
      seen.set(key, is);
      return is;
    }).finally(() => checks.delete(key));
  }

  // EVERY UPLOAD WITH VERSIONS STILL TO ADD, for Studio's list: what this page is at, and what waits for its person.
  // → [{ ref, title, state: "adding" | "needs" | "away", left, step, p, sent, size, next }]
  async function stillToAdd() {
    const [now, all] = await Promise.all([studio.adding(), studio.queue()]);
    const rest = all.filter(q => (q.stopped || q.away) && !now.some(x => x.item === q.ref)).map(q => ({ ref: q.ref, title: q.title, state: q.away ? "away" : "needs", left: q.next.length, next: q.next }));
    return [...rest, ...now.map(({ item, ...x }) => ({ ref: item, state: "adding", ...x }))];
  }

  // ── THE WORK ── one upload's at a time.
  let line = Promise.resolve();
  const running = () => [...jobs.values()].some(j => j.state === "running");
  (await ctx.require("drafts")).holds(running);
  addEventListener("beforeunload", e => running() && (e.preventDefault(), (e.returnValue = "The repair stops if you leave.")));
  const view = j => j && { state: j.state, at: j.at, said: j.said, p: j.p, left: [...j.left], sent: j.sent, size: j.size, file: !!j.file, faults: j.faults };

  function tell(j, said, { p = 0, done = 0, size = 0 } = {}) {
    Object.assign(j, { said, p, sent: done, size });
    j.task.update({ step: said, p, where: theme.sentOf(done, size) });
    told(false);
  }
  async function repaired(j, it, all) {
    // (What names the others first: small, and nothing plays without it.)
    const main = fileOf(it);
    if (main?.type === studio.MANIFEST) tell(j, "Repairing the list of its versions"), await files.mend(main);
    for (const p of [...all].sort((a, b) => a.size - b.size)) {
      j.at = p.id;
      const looked = (e = {}) => tell(j, "Looking for each piece and putting back what is missing", { ...e, p: (e.done ?? 0) / Math.max(1, e.size ?? 0) });
      looked(); // (the first section can take a while: never the step before it meanwhile)
      const { at: _, ...is } = { ...(await files.mend(p.ref, { onProgress: looked })) };
      j.left.delete(p.id);
      seen.set(keyOf(j.ref, p.id), { ...is, mended: true, looked: is.of, at: Date.now() });
      told();
    }
  }
  async function sentAgain(j, it, all) {
    const from = Object.fromEntries(all.map(p => [p.id, seen.get(keyOf(j.ref, p.id))?.from ?? undefined]).filter(([, v]) => v));
    const over = (id, e) => {
      j.left.delete(id);
      j.at = null;
      if (e) j.faults.push({ id, said: ctx.say(e) }), ctx.failed("upload-parts", e, `${id}: ${e.message ?? e}`);
      else seen.set(keyOf(j.ref, id), { s: "whole", looked: 0, lost: 0, sent: true, at: Date.now() });
      told();
    };
    const main = fileOf(it);
    if (main?.type === studio.MANIFEST)
      return studio.partsAgain(j.ref, all.map(p => p.id), j.file, { from, onPart: over, onProgress: e => ((j.at = e.id), tell(j, e.step ?? "Uploading", { p: e.p, done: e.done, size: e.size })) });
    // ONE FILE, as it is: the same one, put where it was.
    const at = await items.placeOf(it);
    tell(j, "Checking that it is the same file, all of it");
    const same = await files.isFile(main, j.file, { public: !!at.public });
    if (!same) throw new Error(`${j.file.name} is not ${same === null ? "known to be " : ""}the file this was uploaded from. Choose that one.`);
    j.at = "file";
    const up = await files.put(j.file, { space: at.place, public: !!at.public, app: kinds.domain(it.kind), inline: false, from: from.file ?? {}, onProgress: e => e.phase !== "reading" && tell(j, "Uploading the file", { ...e, p: e.done / Math.max(1, e.size) }) });
    const now = await mine(j.ref);
    if (up.root !== main.root || up.key !== main.key) await items.setFiles(j.ref, now.files.map(f => (f.root === main.root ? { ...f, ...up, name: f.name, type: f.type } : f)));
    over("file", null);
  }
  // HOW IT WENT, in a sentence.
  const many = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
  function outcome(j, all) {
    if (j.file) return j.faults.length ? j.faults[0].said : `${many(all.length, "part")} uploaded`;
    const is = all.map(p => seen.get(keyOf(j.ref, p.id)));
    const back = is.reduce((n, x) => n + (x.back ?? 0), 0);
    const short = all.filter((_, i) => ["part", "gone"].includes(is[i].s)).map(p => p.name);
    const dark = is.some(x => x.s === "unknown");
    return [back ? `${many(back, "missing piece")} put back` : null,
      short.length ? `Too little is left of ${short.join(", ")} to repair ${short.length === 1 ? "it" : "them"}: upload ${short.length === 1 ? "it" : "them"} again from your file` : dark ? "Some pieces could not be asked for or stored now: repair it again later" : back ? "All of it is there again" : "Nothing was missing"].filter(Boolean).join(". ");
  }
  async function run(j, ids) {
    try {
      await node.whenAnswers();
      const it = await mine(j.ref);
      const has = await partsOf(it);
      const many = fileOf(it)?.type === studio.MANIFEST && has.some(p => p.id !== "list" && p.file); // (another file may have versions it never had)
      const all = [...has.filter(p => ids.includes(p.id) && (j.file ? p.file : p.state === "made" && p.ref)), ...(j.file && many ? ids.filter(id => !has.some(p => p.id === id)).map(id => ({ id, name: id, size: 0 })) : [])];
      if (!all.length) throw new Error(j.file ? "None of these can be uploaded from a file." : "These are not made yet, so there is nothing of them to repair. Upload them from your file.");
      j.left = new Set(all.map(p => p.id));
      await (j.file ? sentAgain : repaired)(j, it, all);
      const said = outcome(j, all);
      Object.assign(j, { state: j.faults.length ? "failed" : "done", at: null, said });
      j.faults.length ? j.task.fail(said, { what: `Not all repaired: “${j.title}”` }) : j.task.done({ what: `Looked after “${j.title}”: ${said}`, where: "" });
    } catch (e) {
      ctx.failed("upload-parts", e, `${j.title}: ${e.message ?? e}`);
      Object.assign(j, { state: "failed", at: null, said: ctx.say(e) });
      j.task.fail(j.said, { what: `Not repaired: “${j.title}”` });
    }
    told();
  }
  async function begin(ref, ids, file = null) {
    if (jobs.get(ref)?.state === "running") return false;
    const it = await mine(ref);
    const title = it.title || "Untitled";
    const j = { ref, title, file, state: "running", at: null, said: "Waiting for its turn", p: 0, sent: 0, size: 0, left: new Set(ids), faults: [] };
    j.task = tasks.add({ id: `parts:${ref}`, what: `${file ? "Uploading parts of" : "Repairing"} “${title}”`, href: `#/studio/e/${encodeURIComponent(ref)}` });
    jobs.set(ref, j);
    told();
    line = line.then(() => run(j, ids));
    ctx.background("upload-parts", line);
    return true;
  }
  // (A film's other versions, made behind it once it is published: the same list shows them.)
  await studio.onAdding(() => told());
  // (A node that does not answer moves nothing: told once a second all the same, so its line says since when — and once it is back.)
  let down = false;
  addEventListener("craftworks:steps", ({ detail: { node } }) => {
    const was = down;
    down = node.s === "silent" || node.s === "lost";
    if ((down || was) && (studio.adding().length || [...jobs.values()].some(j => j.state === "running"))) told();
  });
  // A FILE CHOSEN, beside what is there: nothing is begun.
  const checking = new Map();
  async function compare(ref, file) {
    const it = await mine(ref);
    const f = fileOf(it);
    const tellIt = (said, { p = 0, done = 0, size = 0 } = {}) => (checking.set(ref, { said, p, sent: done, size }), told(false));
    tellIt("Checking whether it is the same file, all of it");
    try {
      const domain = kinds.domain(it.kind);
      const plan = ["video", "audio"].includes(domain) ? await studio.plan(file, { lossless: true }) : null;
      const can = { parts: plan?.parts ?? [], lines: plan?.lines ?? 0, lossless: !!plan?.parts.some(p => p.id === "lossless"), off: 0 };
      if (f?.type !== studio.MANIFEST) return { ...can, same: plan || !f ? false : await files.isFile(f, file, { public: !!(await items.placeOf(it)).public }), has: [], one: true };
      const got = await studio.partsAgainst(ref, file, { onProgress: e => tellIt(e.step ?? "Checking whether it is the same file, all of it", e) }).catch(e => {
        if (e?.kind !== "gone") throw e;
      });
      return got ? { ...can, same: got.same, has: got.has, off: got.secs && plan ? Math.round((plan.duration - got.secs) * 10) / 10 : 0, one: false } : { ...can, same: null, has: [], one: true };
    } finally {
      checking.delete(ref);
      told();
    }
  }
  const progress = async ref => ({ checking: checking.get(ref) ?? null, job: view(jobs.get(ref)) ?? null, adding: studio.adding().find(x => x.item === ref) ?? null });
  return { list, check, compare, stillToAdd, begin, progress, onChange: async fn => (fns.add(fn), () => fns.delete(fn)) };
}
