// PARTS PANEL: the parts of one upload, on its page in Studio (`upload-parts`): what each is, whether it is there, and which to
// repair, or to make from a file they choose. Looked at as it is opened, a few places of each; no more is read until it is asked for. UI only.
//   (await ctx.require("parts-panel")).open()   // over Studio's list: every upload with versions still to add, and what needs its person
//   const el = await (await ctx.require("parts-panel")).panel(it)   // el.stop(): no longer shown
export async function start(ctx) {
  const [parts, theme, kinds, publishing, { CSS, low, bar, far, put }] = await Promise.all(["upload-parts", "theme", "kinds", "publishing", "parts-look"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const refused = message => Object.assign(new Error(message), { kind: "refused-expected" });

  // (How much of it, and a node that does not answer.)
  const how = x => [far(x), theme.nodeDown()].filter(Boolean).join(" · ");
  const NEEDS = new Set(["needs", "part", "gone"]);
  // WHAT IS SAID OF ONE: [its look, its words].
  const looked = is => (is.mended ? `${is.lost} of ${is.of} sections` : `${is.lost} of ${is.looked} places looked at`);
  function said(p, { job, adding, looking }) {
    if (job?.state === "running" && job.at === p.id) return ["busy", [`${job.file ? "Being uploaded" : "Being repaired"} now: ${low(job.said)}`, how(job)].filter(Boolean).join(" · ")];
    if (job?.state === "running" && job.left.includes(p.id)) return ["wait", "Waiting its turn"];
    if (p.state === "kept") return ["whole", "Available, kept in the post itself"];
    if (p.state === "other") return ["none", "None yet. Add below"];
    if (p.state === "gone") return ["gone", "missing. Press Upload and choose the same file"];
    if (p.low) return ["none", p.low.lines ? `${p.state === "made" ? "Stays. " : ""}This file is only ${p.low.lines}p` : "This file's sound is not lossless"];
    if (p.state === "new") return ["none", "New: this file can have it"];
    if (p.here && adding?.id === p.id) return ["busy", [`Being added now: ${low(adding.step)}`, how(adding)].filter(Boolean).join(" · ")];
    if (p.here) return ["wait", "Waiting its turn"];
    if (p.sent && p.state !== "made") return ["needs", `its upload stopped at ${theme.sentOf(p.sent, p.size)}. Choose the same file again`];
    if (p.state === "pending") return ["needs", "not added yet. Choose the same file again"];
    if (p.state === "none") return ["none", p.id === "original" ? "Not kept. You can add it" : "Not made. You can add it"];
    const is = p.is;
    if (!is) return ["wait", looking ? "Looking for it…" : "Not looked at"];
    if (is.s === "gone") return ["gone", is.mended ? "missing. Upload it again from your file" : "missing. Repair it, or upload it again"];
    if (is.s === "part") return ["part", `partly missing, ${looked(is)} gone. ${is.mended ? "Upload it again from your file" : "Repair it, or upload it again"}`];
    if (is.s === "unknown") return ["none", is.refused ? "Some pieces could not be put back yet" : "Your node gave no answer about it"];
    if (is.sent) return ["whole", "Available, uploaded again just now"];
    if (is.back) return ["whole", `Available, ${is.back} ${is.back === 1 ? "piece" : "pieces"} put back`];
    return is.s === "thin" ? ["thin", "Available, a few spare pieces missing"] : ["whole", is.mended ? "Available, all of it checked" : "Available"];
  }
  const hurt = p => ["gone", "part", "thin"].includes(p.is?.s) && p.state === "made";

  // ONE PART's line: its tick, what it is, its size, how it is.
  function row(p, now, { chosen, ticked, by }) {
    const may = now.job?.state !== "running" && !now.checking && !p.here && (by ? p.file : !["kept", "gone", "other"].includes(p.state) && (p.file || p.state === "made"));
    const [look, words] = said(p, now);
    const { size, about } = (chosen.has(p.id) && p.will) || p;
    const tick = h("input", { type: "checkbox", checked: chosen.has(p.id), disabled: !may, ariaLabel: `Choose ${p.name}`, onchange: () => ticked(p.id, tick.checked) });
    const is = h("span", { className: "is" }, h("span", {}, NEEDS.has(look) ? h("b", { textContent: "Needs you: " }) : null, words, look === "busy" ? bar(now.job?.at === p.id ? now.job : now.adding) : null));
    is.dataset.is = look;
    const r = h("label", { className: "part" }, tick, h("span", { className: "what" }, h("b", { textContent: p.name }), p.note ? h("span", { className: "s", textContent: p.note }) : null), h("span", { className: "size", textContent: size ? `${about ? "about " : ""}${theme.size(size)}` : "" }), is);
    r.dataset.part = p.id;
    return r;
  }

  // THE TWO THINGS TO DO with the ticked ones, each in a line of its own. (They stand as they are, whatever is drawn beside them.)
  function actsOf(file, repair) {
    const mend = h("button", { type: "button", className: "cw-btn mend", textContent: "Repair", onclick: repair });
    const up = h("label", { className: "cw-btn file" }, file, icon("upload"), "Upload");
    const hint = h("p", { className: "s hint" });
    const say = (on, { busy, adding, checking }) => {
      const made = on.filter(p => p.state === "made");
      mend.disabled = busy || !!checking || !made.length;
      file.disabled = busy || !!checking || !!adding;
      up.ariaDisabled = String(file.disabled);
      hint.textContent = adding ? "A file can be chosen again once the versions above are added."
        : on.some(p => p.id.startsWith("caption")) ? "Captions are uploaded on their own page, not from this file."
        : on.length > made.length ? "What is not made yet has nothing to repair: it is made from your file, with Upload."
        : "";
    };
    return Object.assign(h("div", { className: "acts" }, mend, h("p", { className: "s", textContent: "Puts back missing pieces of the ticked parts from what is left. No file needed." }), up, h("p", { className: "s", textContent: "Choose a file, the same one or another: the ticked parts are made from it. Everything else stays." }), hint), { say });
  }

  // A FILE CHOSEN, beside the parts that are there (`upload-parts` compare): the lines to tick from, which it can make, and what is
  // said before anything is sent.
  const near = (a, b) => a.id === b.id || (!!a.lines && !!b.lines && a.id.split("-")[0] === b.id.split("-")[0] && Math.abs(a.lines - b.lines) < 8);
  const isVersion = p => /^(avc|hevc|av1|sound)-|^lossless$/.test(p.id);
  const fits = (p, by) => (p.id === "lossless" ? by.lossless : !by.lines || !p.lines || p.lines <= by.lines + 8);
  function withFile(list, by) {
    const more = by.same ? [] : by.parts.filter(p => p.id !== "original" && !list.some(x => near(x, p))).map(p => ({ ...p, state: "new", file: true }));
    // (Of another file, one ticked is as large as that one makes it.)
    if (!by.same) list = list.map(p => { const q = isVersion(p) && by.parts.find(q => near(p, q)); return q ? { ...p, will: q } : p; });
    const last = list.findIndex(p => !isVersion(p));
    const at = last < 0 ? list.length : last;
    return [...[...list.slice(0, at), ...more].sort((a, b) => a.size - b.size), ...list.slice(at)].map(p => (by.one ? { ...p, file: p.id === "file" && !more.length ? true : p.state === "new" } : { ...p, file: p.file && fits(p, by), low: p.file && !fits(p, by) ? by : null }));
  }
  // (Ticked for its person, where they ticked nothing: of the same file what is missing, of another every quality it can have.)
  const wanted = (p, by) => by.one || (by.same ? p.id !== "original" && (p.state === "pending" || (p.state === "none" && p.top) || hurt(p) || p.silent) : isVersion(p) && (p.state !== "none" || p.top) && !by.has.includes(p.id));
  // (What another file leaves standing.)
  const stays = (list, chosen, by) => list.filter(p => p.state === "made" && (isVersion(p) || p.id === "original") && !chosen.has(p.id) && !by.has.includes(p.id));
  const long = s => (Math.abs(s) < 90 ? `${Math.round(Math.abs(s))} seconds` : `${Math.round(Math.abs(s) / 60)} minutes`);
  const tell = (list, chosen, by, name) => {
    const left = by.same ? [] : stays(list, chosen, by);
    if (by.same) return { text: chosen.size ? `${name} is the same file this was uploaded from. Only what is missing of the ticked parts is sent.` : `${name} is the same file this was uploaded from, and every part is there already. To send one again, tick it.`, left };
    const jump = Math.abs(by.off) > 1 && left.length;
    return {
      text: `${by.same === null ? `Whether ${name} is the same file can't be told, so it counts as another.` : `${name} is another file than the one here.`} ${by.one ? "It takes the place of what is here." : "The ticked parts are made from it, and the rest stays as it is."}`,
      warn: [jump ? `It is ${long(by.off)} ${by.off > 0 ? "longer" : "shorter"}. Where someone switches between a part that stays (${left.map(p => p.name).join(", ")}) and a new one, it jumps to another place. Tick every quality to avoid that.` : null,
        Math.abs(by.off) > 1 && list.some(p => p.id.startsWith("caption:")) ? "Your captions keep the times of the old file." : null].filter(Boolean).join(" "),
      left,
    };
  };

  // WHAT IS SAID OF THE FILE CHOSEN, and the button that begins. (Its fields stand as they are, only what they say changes.)
  function choiceOf(it, { go, drop, paint }) {
    const away = h("input", { type: "checkbox", name: "away", onchange: paint });
    const cover = h("input", { type: "checkbox", name: "cover", checked: true });
    const send = h("button", { type: "button", className: "cw-btn primary send", onclick: go });
    const [told, warned, size] = [h("p", { role: "status" }), h("p", { className: "bad" }), h("p", { className: "s" })];
    const awayRow = h("label", { className: "row s" }, away, h("span"));
    const coverRow = h("label", { className: "row s" }, cover, "Keep the cover it has");
    const mayKeep = kinds.domain(it.kind) !== "image" && !!it.files?.[0]?.preview;
    // EVERYTHING AT ONCE (`publishing`: what is there plays on until the new one is as good): another file, and no version to stay.
    const atOnce = (by, list, chosen) => by.same !== true && list.some(p => chosen.has(p.id) && (by.one || isVersion(p))) && (by.one || away.checked || !stays(list, chosen, by).length);
    function say(given, list, chosen) {
      box.hidden = !given;
      if (!given) return;
      const { by, file } = given;
      const some = list.filter(p => chosen.has(p.id));
      const { text, warn = "", left } = tell(list, chosen, by, file.name);
      told.textContent = text;
      warned.textContent = left.length && away.checked ? "" : warn;
      warned.hidden = !warned.textContent;
      awayRow.hidden = by.same === true || by.one || !left.length || !some.some(isVersion);
      awayRow.lastChild.textContent = `Take away what isn't ticked (${left.map(p => p.name).join(", ")}) once the new parts are up`;
      coverRow.hidden = !mayKeep || !atOnce(by, list, chosen);
      const all = some.reduce((n, p) => n + ((p.will ?? p).size || 0), 0);
      size.textContent = all && !by.one ? `${some.length === 1 ? "1 part" : `${some.length} parts`}, about ${theme.size(all)}${some.length > 1 ? ", one after another, the smallest first" : ""}.` : "";
      send.disabled = !some.length;
      send.textContent = by.one ? "Upload it" : "Upload the ticked parts";
    }
    const box = h("div", { className: "chose", hidden: true }, told, warned, awayRow, coverRow, size, h("div", { className: "row" }, send, h("button", { type: "button", className: "cw-btn", textContent: "Cancel", onclick: drop })));
    return Object.assign(box, { say, atOnce, keep: () => mayKeep && cover.checked });
  }

  // (Of its kind, or refused. A book is opened in this frame, never beside the keys: what is stored is what comes of it.)
  async function opened(x, domain, spec) {
    const books = domain === "book" ? await ctx.require("book-studio") : null;
    if (books ? !books.formatOf(x) : x.type && domain && spec && kinds.mediaOf(x.type)?.domain !== domain) throw refused(`${x.name} is not ${["audio", "image"].includes(domain) ? "an" : "a"} ${spec.label.toLowerCase()}${domain === "audio" ? " file" : ""}.`);
    return books ? books.prepare(x) : null;
  }
  const asOne = (it, { file, book, by }, ids, keepCover) => publishing.begin([{ file, domain: kinds.domain(it.kind), kind: it.kind, title: it.title || file.name, replace: it.ref, keepCover, only: by.parts.length ? ids.filter(id => id !== "file") : null, book: book?.about ?? null, app: kinds.domain(it.kind), page: `#/studio/e/${encodeURIComponent(it.ref)}` }]);
  // WHAT GOES ON, under the lines: a file compared, what belongs to no one part, and how the last of it went.
  function working({ job, adding, checking, fault, given }) {
    const busy = job?.state === "running";
    const bad = fault || job?.state === "failed";
    const step = x => [h("p", { className: "s job", role: "status", textContent: [x.said, how(x)].filter(Boolean).join(" · ") }), bar(x)];
    return [
      ...(checking ? step(checking) : []),
      ...(busy && !job.at ? step(job) : []),
      busy ? h("p", { className: "s", textContent: `Keep this page open until it is done.${theme.sleeps}` }) : null,
      adding ? h("p", { className: "s adding", textContent: `${adding.left > 1 ? `${adding.left} versions are` : "One version is"} still being added from your file. It can be watched already. Keep this page open until ${adding.left > 1 ? "the last one" : "it"} is done.${theme.sleeps}` }) : null,
      !busy && !checking && (fault || (job && !given)) ? h("p", { className: bad ? "bad job" : "s job", role: bad ? "alert" : "status", textContent: fault || `${job.said.replace(/\.$/, "")}.` }) : null,
    ].filter(Boolean);
  }

  async function panel(it) {
    const box = h("section", { className: "cw-parts" });
    const [style, title] = [h("style", { textContent: CSS }), h("h2", { textContent: "Parts of this upload" })];
    const domain = kinds.domain(it.kind);
    const spec = kinds.media().find(m => m.domain === domain);
    const chosen = new Set();
    const met = new Set(); // (chosen for the person once, when found hurt; theirs to change from then)
    let [list, job, adding, checking, looking, fault, left] = [null, null, null, null, false, "", false];
    let [touched, given, stop] = [false, null, null]; // (the ticks are its person's own; the file chosen: { file, book, by }, until it is begun or left)
    const file = h("input", { type: "file", name: "again", accept: spec?.accept ?? "", onchange: () => {
      const [x] = file.files;
      file.value = "";
      if (x) ctx.background("parts-panel: a file chosen", take(x));
    } });
    const lines = () => (given ? withFile(list, given.by) : list);
    // THE FILE, looked at first: what it is beside this one, and what it can make. The same one and parts ticked: that was the ask.
    async function take(x) {
      fault = "";
      try {
        if ((await publishing.list()).some(j => j.replace === it.ref && j.state !== "done")) throw refused("A new file is being uploaded for this already. It is shown above.");
        const book = await opened(x, domain, spec);
        const by = await parts.compare(it.ref, book?.file ?? x);
        given = { file: book?.file ?? x, book, by };
        const can = lines().filter(p => p.file);
        if (!touched || by.one) {
          chosen.clear();
          can.filter(p => wanted(p, by)).forEach(p => chosen.add(p.id));
        } else for (const id of [...chosen]) if (!can.some(p => p.id === id)) chosen.delete(id);
        if (by.same && chosen.size) return await go();
      } catch (e) {
        given = null;
        fault = (await ctx.say(e)) ?? "";
      }
      await draw();
    }
    async function go() {
      fault = "";
      try {
        const ids = lines().filter(p => chosen.has(p.id)).map(p => p.id);
        await (given && chose.atOnce(given.by, lines(), chosen) ? asOne(it, given, ids, chose.keep()) : parts.begin(it.ref, ids, given?.file ?? null));
        [given, touched] = [null, false];
      } catch (e) {
        fault = (await ctx.say(e)) ?? "";
      }
      await draw();
    }
    const chose = choiceOf(it, { go: () => ctx.background("parts-panel: upload", go()), paint: () => paint(), drop: () => ((given = null), (touched = false), chosen.clear(), met.clear(), ctx.background("parts-panel: left", draw())) });
    const [top, rows, work] = [h("p", { className: "s top" }), h("div"), h("div", { className: "work" })];
    const acts = actsOf(file, () => ctx.background("parts-panel: repair", go()));
    function paint() {
      const busy = job?.state === "running";
      // (Whoever goes through it by keyboard stays on the line they are at.)
      const at = rows.contains(document.activeElement) ? document.activeElement.closest("[data-part]")?.dataset.part : null;
      top.textContent = looking ? "Looking for a few pieces of each part…" : "A few pieces of each part were looked for. Repair looks for every one.";
      put(rows, lines().map(p => row(p, { job, adding, looking, checking }, { chosen, by: given?.by, ticked: (id, on) => ((touched = true), (on ? chosen.add(id) : chosen.delete(id)), paint()) })));
      put(work, working({ job, adding, checking, fault, given }));
      chose.say(given, lines(), chosen);
      acts.hidden = !!given;
      acts.say(list.filter(p => chosen.has(p.id)), { busy, adding, checking });
      if (rows.parentElement !== box) box.replaceChildren(style, title, top, rows, work, chose, acts);
      if (at) rows.querySelector(`[data-part="${globalThis.CSS.escape(at)}"] input`)?.focus();
    }
    // (The list only when a part of it may be another: what is under way is told a few times a second.)
    let at = null;
    async function draw(whole = true) {
      const [was, behind] = [job?.state, adding];
      ({ job, adding, checking } = await parts.progress(it.ref));
      const now = [job?.state, job?.at, job?.faults.length, job?.left.length, adding?.id, adding?.left].join();
      if (whole || !list || now !== at) list = await parts.list(it.ref);
      at = now;
      if (behind && !adding && !looking) ctx.background("parts-panel: look at the new ones", look());
      if (was === "running" && job?.state !== "running") chosen.clear(), met.clear(), (touched = false); // (what still needs them is chosen again)
      if (!given) for (const p of list) if ((hurt(p) || (p.state === "pending" && !p.here)) && !met.has(p.id)) met.add(p.id), job?.state === "running" || chosen.add(p.id);
      for (const id of [...chosen]) if (!lines().some(p => p.id === id)) chosen.delete(id);
      paint();
    }
    async function look() {
      looking = true;
      paint();
      // (The smallest first, one after another: what is playing needs the line too.)
      for (const p of list.filter(p => p.state === "made").sort((a, b) => a.size - b.size)) {
        if (left) return;
        await ctx.optional("parts-panel: look", parts.check(it.ref, p.id), () => null);
        await draw();
      }
      looking = false;
      paint();
    }
    box.append(style, title, theme.loading("Reading what it is made of…", 2));
    ctx.background("parts-panel", (async () => {
      try {
        await draw();
      } catch (e) {
        return box.replaceChildren(style, title, theme.state(ctx.say(e), { failed: true }));
      }
      stop = await parts.onChange(() => !left && ctx.background("parts-panel: drawn", draw(false)));
      await look();
    })());
    return Object.assign(box, { stop: () => ((left = true), stop?.()) });
  }
  // EVERY UPLOAD WITH VERSIONS STILL TO ADD, over Studio's list: what waits for its person first, then what is being added now.
  function open() {
    const box = h("div");
    const lines = h("div", { className: "cw-open" });
    box.append(h("style", { textContent: CSS }), lines);
    const more = n => (n === 1 ? "1 more version" : `${n} more versions`);
    const line = x => {
      const needs = x.state !== "adding";
      const text = x.state === "needs" ? [h("b", { className: "n", textContent: "Needs you: " }), `${x.next.join(" and ")} not added yet. Open it and choose the same file again.`]
        : x.state === "away" ? [h("b", { className: "n", textContent: "Needs you: " }), `${x.next.join(" and ")} was being added in another page. If you closed that page, open this and choose the same file again.`]
        : [[`${more(x.left)} to add`, x.step, how(x), "keep this page open"].filter(Boolean).join(" · ")];
      return h("div", { className: needs ? "needs" : "going" }, h("p", {}, h("b", { textContent: x.title }), h("br"), h("span", { className: "s" }, ...text)), x.ref ? h("a", { className: "cw-btn", href: `#/studio/e/${encodeURIComponent(x.ref)}`, textContent: needs ? "Open it" : "See its parts" }) : null, needs ? null : bar(x));
    };
    let [left, stop] = [false, null];
    const draw = () => ctx.background("parts-panel: still to add", parts.stillToAdd().then(l => put(lines, l.map(line))));
    draw();
    ctx.background("parts-panel: still to add", parts.onChange(() => !left && draw()).then(s => (left ? s() : (stop = s))));
    return Object.assign(box, { stop: () => ((left = true), stop?.()) });
  }
  return { panel, open };
}
