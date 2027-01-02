// OFFICE APP, a module: the ONE way Docs, Sheets and Slides are an app — their list (yours, a space's, shared with you,
// saved), New (a title and who sees it), and an item OPEN: its editor (each app's own component) inside the office shell
// (`office-shell`: title, menus, toolbar), over a document written together (`codoc`: its text and marks, its cells).
// Every edit sent in order ("Saving…" / "All changes saved"); what others write drawn once nothing of this page's is on
// its way and the person is not typing. Each app's mount gives its spec:
//
//   (await ctx.require("office-app")).open(ctx, el, { kind: "doc", route: "docs", name: "Docs", icon: "📝", noun: "document" })
// ITS EDITOR, by its kind (`EDITORS`, each a component): `create({ text, marks, cells, readOnly, onSplice, onMark,
// onSet })` → `{ canvas, tools, menus, undo, redo, set(state), busy(), readOnly(on) }`.
export async function open(ctx, el, spec) {
  const { kind, route, name, icon, noun } = spec;
  // (Named, so the app check sees each: an editor loads only when its kind opens.)
  const EDITORS = { doc: () => ctx.require("doc-editor"), sheet: () => ctx.require("sheet-grid"), deck: () => ctx.require("slide-deck") };
  const nouns = spec.nouns ?? `${noun}s`;
  const Nouns = nouns[0].toUpperCase() + nouns.slice(1);
  const [items, where, codoc, actionsCap] = await Promise.all(["items", "where", "codoc", "actions"].map(n => ctx.require(n)));
  const theme = await ctx.require("theme");
  const { h, icon: line, head, state, time } = theme;
  el.innerHTML = `
    <style>@layer apps {
      .oa { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--cw-space-5); padding: var(--cw-space-5) var(--cw-gutter); max-width: 1120px; margin-inline: auto; box-sizing: border-box; }
      /* AN ITEM OPEN: its editor has the whole app, and no more: the page in it scrolls, its name and tools stay. */
      .cw-fill > .oa { height: 100%; padding: 0; max-width: none; width: 100%; gap: 0; align-content: stretch; grid-template-rows: auto minmax(0, 1fr); }
      .oa .os { grid-row: 2; min-height: 0; }
      .oa .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(168px, 42vw), 1fr)); gap: var(--cw-space-5) var(--cw-space-4); }
      .oa .list a { display: grid; gap: 2px; align-content: start; color: var(--cw-fg); text-decoration: none; min-width: 0; }
      .oa .list b { font-weight: 600; margin-top: var(--cw-space-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      /* What it is, drawn as what it is: a page, a grid, a slide — its own first words in it once read. */
      .oa .paper { display: block; box-sizing: border-box; border: 1px solid var(--cw-line); border-radius: 4px; background: var(--cw-surface); overflow: hidden; color: var(--cw-muted); font-size: 7.5px; line-height: 1.55; }
      .oa .list a:hover .paper, .oa .list a:focus-visible .paper { border-color: var(--cw-accent); box-shadow: var(--cw-shadow); }
      .oa .paper.doc { aspect-ratio: 4 / 5; padding: 12% 11%; font-family: var(--cw-font-read); white-space: pre-wrap; overflow-wrap: anywhere; }
      .oa .paper.doc strong { display: block; color: var(--cw-fg); font-size: var(--cw-text-xs); line-height: 1.3; margin-bottom: 5px; }
      .oa .paper.sheet { aspect-ratio: 4 / 3; display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(8, 1fr); }
      .oa .paper.sheet > span { border: solid var(--cw-line); border-width: 0 1px 1px 0; padding: 0 3px; overflow: hidden; white-space: nowrap; color: var(--cw-fg); font-size: 8px; line-height: 2; }
      .oa .paper.deck { aspect-ratio: 16 / 9; display: grid; place-content: center; text-align: center; padding: 8%; }
      .oa .paper.deck strong { color: var(--cw-fg); font-size: var(--cw-text-sm); line-height: 1.25; }
      .oa .when { color: var(--cw-muted); font-size: var(--cw-text-xs); }
      .oa .leaves { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
      .oa .said { color: var(--cw-danger); margin: 0; }
      .oa .gap { grid-row: 1; display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2) var(--cw-space-3); padding: var(--cw-space-2) var(--cw-gutter); background: var(--cw-surface); border-bottom: 1px solid var(--cw-line); font-size: var(--cw-text-sm); }
      .oa .gap[hidden] { display: none; }
    }</style>
    <div class="oa"></div>`;
  const root = el.querySelector(".oa");
  const at = await where.of({ kind, app: route });
  // ANOTHER ADDRESS in the app (an item opened from the list, one just made): drawn again for it (`where.onMove`).
  const stop = where.onMove(el, () => (stop(), el.replaceChildren(), open(ctx, el, spec)));
  const sub = at.sub;
  // (＋ New always there, whichever page is open — owner 10-22; from Discover, Saved or Shared it makes one of yours.)
  at.tabs([], { yoursOn: !sub, create: { label: `New ${noun}`, href: at.discover || at.saved || at.shared ? `#/${route}/new` : at.href("new"), on: sub === "new" } });
  const said = h("p", { className: "said" });
  // WHAT CAN BE LOST, and what to do about it: under one's own list.
  const kinds = await ctx.require("kinds");
  const leaves = () => h("p", { className: "leaves" }, `${kinds.LEAVES} Keep your own copy of what matters: open it, then File, Download. `, theme.relyOn());
  // (In an app's frame `ctx.say` answers through the host: awaited, or a refusal would be shown as nothing.)
  // (A quiet kind is said as nothing: never the word "null".)
  const fail = async e => (said.textContent = (await ctx.say(e)) ?? "");

  // NEW: its title and who sees it (the one picker); made, it opens.
  async function create(box) {
    const title = h("input", { name: "title", maxLength: 300 });
    const who = await (await ctx.require("audience")).picker({ space: at.space, kind });
    // (Made, it opens to be written: never "Publish" for a page with nothing on it.)
    const go = h("button", { type: "submit", className: "cw-btn primary", textContent: "Create" });
    const run = theme.action(go, () => codoc.create({ board: at.space?.id ?? null, title: title.value, audience: who.value(), kind }), { busy: "Creating…", done: "Created ✓" });
    said.textContent = "";
    box.replaceChildren(theme.make({
      back: [at.base, Nouns],
      title: `New ${noun}`,
      parts: [theme.field("Title (optional)", title)],
      who,
      go,
      cancel: at.base,
      said,
      submit: () => ((said.textContent = ""), run().then(ref => (location.hash = at.href(`p/${encodeURIComponent(ref)}`)), fail)),
    }));
    title.focus();
  }

  // AN ITEM OPEN: its editor in the shell; every edit sent in order; others' changes drawn when this page is quiet.
  async function edit(box, ref) {
    // (Strict: waited for, a failure said — a total read gives its fallback while it is still arriving. Not answered yet:
    // the view says so and reads again, 12-30.)
    const it = await items.get.strict(ref).catch(e => (["not-yet", "transient"].includes(e?.kind) ? Promise.reject(e) : (fail(e), null)));
    if (!it) return box.replaceChildren(state(`This ${noun} is not there, or not yours to read.`, { act: h("a", { className: "cw-btn", href: at.base, textContent: `Back to ${nouns}` }) }), said);
    const first = await codoc.state(ref).catch(e => (fail(e), null));
    let v = first?.v ?? 0;
    let shell = null;
    const { send, waiting, stand } = changesOf(fail, (s, why) => shell?.status(s, why));
    const ed = (await EDITORS[kind]()).create({
      text: first?.text ?? "",
      marks: first?.marks ?? [],
      cells: first?.cells ?? {},
      readOnly: !first?.mayEdit,
      onSplice: (pos, del, ins) => (beside.moved(pos, del, ins.length), send(() => codoc.splice(ref, pos, del, ins))),
      onMark: (start, end, name_, value, on) => send(() => codoc.mark(ref, start, end, name_, value, on)),
      onSet: (key, value) => send(() => codoc.set(ref, key, value)),
    });
    const beside = (await ctx.require("beside")).create({ kind, ed }); // who else edits it, and where
    // A COPY to keep, from what is on the screen (what could not be saved is in it). One whose text is still on its way
    // would be an empty file: said instead.
    let arrived = first?.ready === true;
    const copies = await ctx.require("office-copy");
    async function taken(use) {
      said.textContent = "";
      if (!arrived) return void (said.textContent = `This ${noun} is still arriving. Try again in a moment.`);
      try {
        await use(shell.name() || `Untitled ${noun}`, ed.value());
      } catch (e) {
        await fail(e);
      }
    }
    const saveCopy = id =>
      taken(async (title, value) => {
        const { name: file, blob } = await copies.make(kind, id, title, value);
        await ctx.save(file, blob);
      });
    // PRINTED the same way: all of it, on pages of its own (the screen shows one slide, and a sheet's empty rows).
    const onPaper = () =>
      taken(async (title, value) => {
        const { html, css } = await copies.paper(kind, value);
        await ctx.print(title, html, css);
      });
    shell = (await ctx.require("office-shell")).create({
      app: { name, icon, home: at.base },
      title: it.title || `Untitled ${noun}`,
      readOnly: !first?.mayEdit,
      onRename: first?.mayEdit ? title => items.editItem(ref, it.body ?? "", { title }).catch(fail) : null,
      actions: actionsCap.bar(it, { comments: false, tight: true }),
      menus: { ...ed.menus, File: copies.formats(kind).map(({ id, label }) => ({ label: `Download as ${label}`, run: () => ctx.background("office-app: a copy", saveCopy(id)) })) },
      tools: ed.tools,
      edit: { undo: ed.undo, redo: ed.redo },
      onPrint: () => ctx.background("office-app: printing", onPaper()),
      canvas: ed.canvas,
    });
    shell.status(first?.ready === false ? "Opening its first change…" : first?.mayEdit ? "saved" : "View only");
    shell.el.querySelector(".acts").prepend(beside.el);
    const gap = lost(ctx, h, noun, fail);
    box.replaceChildren(said, gap.el, shell.el);
    ctx.background("office-app: its use", ctx.require("usage").then(u => u.onPage(shell.el, ref, { kind: it.kind, title: it.title ?? null })));
    const tick = async () => {
      if (!shell.el.isConnected) return void ctx.background("office-app: closed", codoc.here(ref, false));
      if (!waiting()) {
        const s = await codoc.state(ref).catch(e => (fail(e), null));
        arrived ||= s?.ready === true;
        if (s) stand(s.saving), gap.show(s.gap);
        if (s && s.v !== v && !waiting() && !ed.busy()) {
          v = s.v;
          ed.set(s);
          ed.readOnly(!s.mayEdit);
          shell.readOnly(!s.mayEdit);
          if (!s.mayEdit) shell.status("View only");
        }
        if (s) beside.show(await ctx.optional("office-app: who else is here", () => codoc.here(ref, beside.at()), () => []), s);
      }
      setTimeout(tick, 700);
    };
    setTimeout(tick, 700);
  }

  // (A formula's result is the grid's to work out: a tile leaves it blank.)
  const shownCell = v => (v == null || String(v).startsWith("=") ? "" : String(v));
  // THE LIST: its items as tiles, newest first; ＋ New in the page itself (the side panel's is not shown on a narrow screen).
  async function home(box) {
    const list = (await at.read({ whole: true }).catch(e => (at.saved ? Promise.reject(e) : (fail(e), [])))).filter(x => x.kind === kind);
    if (!at.saved) list.sort((a, b) => (b.edited || b.at) - (a.edited || a.at)); // (Saved: as saved.)
    const mayMake = !at.guest && !at.discover && !at.saved && !at.shared && !at.others;
    const title = at.shared || at.saved || at.following || at.friends || at.discover ? at.title : at.space || at.others ? Nouns : `Your ${nouns}`;
    const make = mayMake ? h("a", { className: "cw-btn primary", href: at.href("new") }, line("plus"), `New ${noun}`) : null;
    const tiles = list.map(d => {
      const paper = h("span", { className: `paper ${kind}`, ariaHidden: "true" });
      if (kind !== "sheet") paper.append(h("strong", { textContent: d.title || `Untitled ${noun}` }));
      else paper.append(...Array.from({ length: 32 }, () => h("span")));
      return { d, paper, el: h("a", { href: at.href(`p/${encodeURIComponent(d.ref)}`) }, paper, h("b", { textContent: d.title || `Untitled ${noun}` }), h("span", { className: "when" }, time(d.edited || d.at))) };
    });
    box.replaceChildren(
      head(title, { acts: make && list.length ? [make] : [] }),
      list.length ? h("div", { className: "list" }, ...tiles.map(t => t.el)) : state(`No ${nouns} here yet.`, { act: make, icon: route }),
      mayMake && list.length ? leaves() : "",
      said,
    );
    // THE NEWEST ONES' FIRST WORDS on their tiles, one at a time after the list is drawn (each read opens that item).
    ctx.background("office-app: previews", (async () => {
      for (const { d, paper } of tiles.slice(0, 8)) {
        const s = await ctx.optional("office-app: preview", codoc.state(d.ref), () => null);
        if (!box.isConnected) return;
        if (kind === "doc" && s?.text) paper.append((s.text.startsWith(d.title) ? s.text.slice(d.title.length) : s.text).trim().slice(0, 700));
        if (kind === "sheet") [...paper.children].forEach((c, i) => (c.textContent = shownCell(s?.cells?.[`c:${"ABCD"[i % 4]}${Math.floor(i / 4) + 1}`])));
      }
    })());
  }

  // ONE VIEW (`ctx.view`, render form); an open editor never drawn again under the person (`hold`, while on screen), nor
  // built a second time behind it. (12-28: each change of the data built another, and it took the place of the open one as
  // soon as the focus left it: a link asked for with Ctrl+K was lost, and so was what could be undone.)
  const editing = () => root.querySelector(".os");
  ctx.view(root, {
    render: async () => {
      if (editing()) return root.firstElementChild;
      const box = h("div", { style: "display:contents" });
      // (Open, it fills the app and scrolls itself; a list scrolls as a page.)
      el.classList.toggle("cw-fill", sub.startsWith("p/"));
      if (sub === "new") await create(box);
      else if (sub.startsWith("p/")) await edit(box, decodeURIComponent(sub.slice(2)));
      else await home(box);
      return box;
    },
    hold: () => !!editing(),
  });
}

// SOME CHANGES CAN'T BE SHOWN: they build on one that was never saved (`codoc.state`: `gap`). Said over the page, and what was typed in them copied.
function lost(ctx, h, noun, fail) {
  const words = h("span");
  const copy = h("button", { type: "button", className: "cw-btn", textContent: "Copy that text" });
  const el = h("div", { className: "gap", role: "status", hidden: true }, words, copy);
  let now = null;
  // (A sheet's cells by their name; a slide's words alone, not where it stands.)
  const cell = ([k, v]) => (!v || /:(pos|layout)$/.test(k) ? "" : k.startsWith("c:") ? `${k.slice(2)}: ${v}` : k.startsWith("s:") ? v : "");
  const typed = g => [g.text, ...Object.entries(g.cells).map(cell)].filter(Boolean).join("\n");
  copy.onclick = () => ctx.copy(typed(now)).then(() => (copy.textContent = "Copied ✓"), fail);
  const show = g => {
    if (g?.changes === now?.changes) return;
    now = g;
    el.hidden = !g;
    if (!g) return;
    words.textContent = `${g.changes === 1 ? "One change" : `${g.changes} changes`} to this ${noun} can't be shown, because an earlier one was never saved.`;
    copy.hidden = !typed(g);
    copy.textContent = "Copy that text";
  };
  return { el, show };
}

// THIS PAGE's CHANGES to the open document, made in order (`send`), and HOW THEY STAND by its own word (`codoc.state`: `saving`), never
// before a save is answered: "Saving…", then "All changes saved"; refused, or slow, "Not saved yet" until it is.
// (12-31: "All changes saved" stood over changes that had been refused: k190.)
function changesOf(fail, status) {
  let queued = 0; // not made yet
  let owing = false; // made, and not known to be saved
  let sending = Promise.resolve();
  const send = f => {
    if (!owing) status("saving");
    queued += 1;
    owing = true;
    // (One that could not be made at all, not the person's to make: said until the next.)
    sending = sending.then(f).then(() => (queued -= 1), e => ((queued -= 1), (owing = queued > 0), fail(e), status("Not saved")));
  };
  const stand = saving => {
    if (!owing || queued) return;
    owing = saving.left > 0;
    status(saving.how, saving.why);
  };
  return { send, waiting: () => queued > 0, stand };
}
