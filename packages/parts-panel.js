// PARTS PANEL: the parts of one upload, on its page in Studio (`upload-parts`): what each is, whether it is there, and which to
// repair or upload again. Looked at as it is opened, a few places of each; no more is read until it is asked for. UI only.
//   (await ctx.require("parts-panel")).open()   // over Studio's list: every upload with versions still to add, and what needs its person
//   const el = await (await ctx.require("parts-panel")).panel(it)   // el.stop(): no longer shown
export async function start(ctx) {
  const [parts, theme, kinds, { CSS, low, bar, put }] = await Promise.all(["upload-parts", "theme", "kinds", "parts-look"].map(n => ctx.require(n)));
  const { h, icon } = theme;

  const NEEDS = new Set(["needs", "part", "gone"]);
  // WHAT IS SAID OF ONE: [its look, its words].
  const looked = is => (is.mended ? `${is.lost} of ${is.of} sections` : `${is.lost} of ${is.looked} places looked at`);
  function said(p, { job, adding, looking }) {
    if (job?.state === "running" && job.at === p.id) return ["busy", [`${job.file ? "Being uploaded" : "Being repaired"} now: ${low(job.said)}`, theme.sentOf(job.sent, job.size)].filter(Boolean).join(" · ")];
    if (job?.state === "running" && job.left.includes(p.id)) return ["wait", "Waiting its turn"];
    if (p.state === "kept") return ["whole", "Available, kept in the post itself"];
    if (p.state === "other") return ["none", "None. Add them below"];
    if (p.state === "gone") return ["gone", "missing. Use “Replace the file” below, with the same file"];
    if (p.here && adding?.id === p.id) return ["busy", [`Being added now: ${low(adding.step)}`, theme.sentOf(adding.sent, adding.size)].filter(Boolean).join(" · ")];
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
  function row(p, now, { chosen, ticked }) {
    const may = now.job?.state !== "running" && !p.here && !["kept", "gone", "other"].includes(p.state) && (p.file || p.state === "made");
    const [look, words] = said(p, now);
    const tick = h("input", { type: "checkbox", checked: chosen.has(p.id), disabled: !may, ariaLabel: `Choose ${p.name}`, onchange: () => ticked(p.id, tick.checked) });
    const is = h("span", { className: "is" }, h("span", {}, NEEDS.has(look) ? h("b", { textContent: "Needs you: " }) : null, words, look === "busy" ? bar(now.job?.at === p.id ? now.job : now.adding) : null));
    is.dataset.is = look;
    const r = h("label", { className: "part" }, tick, h("span", { className: "what" }, h("b", { textContent: p.name }), p.note ? h("span", { className: "s", textContent: p.note }) : null), h("span", { className: "size", textContent: p.size ? `${p.about ? "about " : ""}${theme.size(p.size)}` : "" }), is);
    r.dataset.part = p.id;
    return r;
  }

  // THE TWO THINGS TO DO with the ticked ones, each in a line of its own. (They stand as they are, whatever is drawn beside them.)
  function actsOf(file, repair) {
    const mend = h("button", { type: "button", className: "cw-btn mend", textContent: "Repair", onclick: repair });
    const up = h("label", { className: "cw-btn file" }, file, icon("upload"), "Upload ticked parts from your file");
    const hint = h("p", { className: "s hint" });
    const say = (on, { busy, adding }) => {
      const [made, fromFile] = [on.filter(p => p.state === "made"), on.filter(p => p.file)];
      mend.disabled = busy || !made.length;
      file.disabled = busy || !!adding || !fromFile.length;
      up.ariaDisabled = String(file.disabled);
      hint.textContent = adding ? "Parts can be uploaded from your file again once the versions above are added."
        : !on.length ? "Choose the parts to repair or to upload again."
        : on.length > fromFile.length ? "Captions are added again on their own page, not from this file."
        : made.length < on.length ? "What is not made yet is made from your file: choose the same one you uploaded. It is checked first, and only what is missing is sent."
        : "";
    };
    return Object.assign(h("div", { className: "acts" }, mend, h("p", { className: "s", textContent: "Repair: puts back missing pieces of the ticked parts from what is left. No file needed." }), up, h("p", { className: "s", textContent: "Same film or file again: makes and sends only the ticked parts. Everything else stays." }), hint), { say });
  }

  async function panel(it) {
    const box = h("section", { className: "cw-parts" });
    const [style, title] = [h("style", { textContent: CSS }), h("h2", { textContent: "Parts of this upload" })];
    const spec = kinds.media().find(m => m.domain === kinds.domain(it.kind));
    const chosen = new Set();
    const met = new Set(); // (chosen for the person once, when found hurt; theirs to change from then)
    let [list, job, adding, looking, fault, left] = [null, null, null, false, "", false];
    let stop = null;
    const file = h("input", { type: "file", name: "again", accept: spec?.accept ?? "", onchange: () => {
      const [x] = file.files;
      file.value = "";
      if (x) ctx.background("parts-panel: again", go(x));
    } });

    async function go(from) {
      fault = "";
      try {
        // (A book is opened in this frame, never beside the keys: what is stored is what comes of it.)
        const made = from && kinds.domain(it.kind) === "book" ? (await (await ctx.require("book-studio")).prepare(from)).file : from;
        await parts.begin(it.ref, list.filter(p => chosen.has(p.id)).map(p => p.id), made ?? null);
      } catch (e) {
        fault = (await ctx.say(e)) ?? "";
      }
      await draw();
    }
    const top = h("p", { className: "s top" });
    const [rows, work] = [h("div"), h("div", { className: "work" })];
    const acts = actsOf(file, () => ctx.background("parts-panel: repair", go(null)));
    function paint() {
      const busy = job?.state === "running";
      // (Whoever goes through it by keyboard stays on the line they are at.)
      const at = rows.contains(document.activeElement) ? document.activeElement.closest("[data-part]")?.dataset.part : null;
      top.textContent = looking ? "Looking for a few pieces of each part…" : "A few pieces of each part were looked for. Repair looks for every one.";
      put(rows, list.map(p => row(p, { job, adding, looking }, { chosen, ticked: (id, on) => ((on ? chosen.add(id) : chosen.delete(id)), paint()) })));
      const bad = fault || job?.state === "failed";
      put(work, [
        busy && !job.at ? h("p", { className: "s job", role: "status", textContent: [job.said, theme.sentOf(job.sent, job.size)].filter(Boolean).join(" · ") }) : null,
        busy && !job.at ? bar(job) : null,
        busy ? h("p", { className: "s", textContent: "Keep this page open until it is done." }) : null,
        adding ? h("p", { className: "s adding", textContent: `${adding.left > 1 ? `${adding.left} versions are` : "One version is"} still being added from your file. It can be watched already. Keep this page open until ${adding.left > 1 ? "the last one" : "it"} is done.` }) : null,
        !busy && (fault || job) ? h("p", { className: bad ? "bad job" : "s job", role: bad ? "alert" : "status", textContent: fault || `${job.said.replace(/\.$/, "")}.` }) : null,
      ].filter(Boolean));
      acts.say(list.filter(p => chosen.has(p.id)), { busy, adding });
      if (rows.parentElement !== box) box.replaceChildren(style, title, top, rows, work, acts);
      if (at) rows.querySelector(`[data-part="${globalThis.CSS.escape(at)}"] input`)?.focus();
    }
    // (The list only when a part of it may be another: what is under way is told a few times a second.)
    let at = null;
    async function draw(whole = true) {
      const was = job?.state;
      ({ job, adding } = await parts.progress(it.ref));
      const now = [job?.state, job?.at, job?.faults.length, job?.left.length, adding?.id, adding?.left].join();
      if (whole || !list || now !== at) list = await parts.list(it.ref);
      at = now;
      if (was === "running" && job?.state !== "running") chosen.clear(), met.clear(); // (what still needs them is chosen again)
      for (const p of list) if ((hurt(p) || (p.state === "pending" && !p.here)) && !met.has(p.id)) met.add(p.id), job?.state === "running" || chosen.add(p.id);
      for (const id of [...chosen]) if (!list.some(p => p.id === id)) chosen.delete(id);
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
    // THE SAME FILE chosen where another was asked for: what is not there, or has no sound, made from it; the rest stays. → how many
    async function missing(from) {
      await draw();
      chosen.clear();
      for (const p of list) if (p.file && p.id !== "original" && (p.state === "pending" || (p.state === "none" && p.top) || hurt(p) || p.silent)) chosen.add(p.id);
      const n = chosen.size;
      if (n) await go(from);
      return n;
    }
    return Object.assign(box, { missing, stop: () => ((left = true), stop?.()) });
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
        : [[`${more(x.left)} to add`, x.step, theme.sentOf(x.sent, x.size), "keep this page open"].filter(Boolean).join(" · ")];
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
