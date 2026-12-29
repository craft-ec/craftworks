// WIKI, an app (`#/wiki`): pages by TITLE, written in Markdown, linked by [[Title]] (a link to a page not written yet
// shows as one to CREATE), each with what links to it, an index as a tree ("Recipes/Bread" under "Recipes"), found by
// the header's search (titles, as every item) and the index's own filter (titles and text). A LENS on `wiki-pages`
// (pages as sections over `items`): no store, no mechanism of its own.
// - YOUR wiki (`#/wiki`): only you edit; who sees each page is the one choice every app has (`audience`).
// - A SPACE's wiki (`#/s/<space>/wiki`, an app the space adds): its pages are the space's; whoever its `edit` policy
//   on the wiki allows edits, everyone else SUGGESTS (an editor accepts or declines). Two editors of one section at
//   once: both versions kept and shown as a CONFLICT to settle.
// - A PERSON's (`#/wiki/u/<did>`): read, copy, suggest.
// Every page: its HISTORY (who wrote which version of which section, when; restore), COPY TO MY WIKI (with its
// lineage), and on a copy, PROPOSE back to where it came from. Discover (the global wiki, an ownerless commons) is
// not built: said where it would be.
export async function mount(ctx, el) {
  const [items, theme, markdown, mdEditor, directory, W, where, spaceCap] = await Promise.all(["items", "theme", "markdown", "md-editor", "directory", "wiki-pages", "where", "space"].map(n => ctx.require(n)));
  const { h, icon, head, back: goBack } = theme;
  el.innerHTML = `
    <style>@layer apps {
      .wk { display: grid; gap: var(--cw-space-3); padding: var(--cw-space-3) var(--cw-gutter); min-width: 0; }
      .wk h2, .wk h1 { margin: 0; }
      /* A PAGE and what is beside it: its contents, the wiki's other pages, what links here (under it on a phone). */
      .wk .page { display: grid; gap: var(--cw-space-3); min-width: 0; align-content: start; max-width: 760px; width: 100%; }
      .wk .page > h1 { font-family: var(--cw-font-read); font-size: 2.1rem; font-weight: 600; letter-spacing: -.01em; }
      .wk .page .text { font-family: var(--cw-font-read); font-size: 1.0625rem; line-height: 1.7; }
      .wk .page .text :is(h1, h2, h3) { margin: 1.1em 0 .3em; }
      .wk .page .text :is(h1, h2) { font-size: 1.45rem; border-bottom: 1px solid var(--cw-line); padding-bottom: 6px; }
      .wk .page .text > *:first-child, .wk .page .text > * > :first-child:not(h1, h2, h3) { margin-top: 0; }
      .wk .page .text .sec:not(:first-child) { margin-top: 1.3em; }
      .wk .page .text p { margin: 0 0 .7em; }
      .wk aside { display: grid; gap: var(--cw-space-5); align-content: start; font-size: var(--cw-text-sm); min-width: 0; }
      .wk aside h3 { font-size: var(--cw-text-sm); color: var(--cw-muted); margin: 0 0 6px; }
      .wk aside a { display: block; padding: 4px 8px; margin-left: -8px; border-radius: var(--cw-radius-sm); color: inherit; text-decoration: none; overflow-wrap: anywhere; cursor: pointer; }
      .wk aside a:hover { background: var(--cw-hover); }
      .wk aside a[aria-current] { background: var(--cw-accent-soft); color: var(--cw-accent); font-weight: 600; }
      .wk aside .none { margin: 0; }
      @media (min-width: 1000px) { .wk .open { display: grid; grid-template-columns: minmax(0, 1fr) 230px; column-gap: calc(var(--cw-space-5) * 2); align-items: start; } .wk .open aside { position: sticky; top: var(--cw-space-3); padding-top: 6px; } }
      @media (max-width: 999px) { .wk .open { display: grid; gap: var(--cw-space-5); } .wk .open aside { border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-4); } }
      .wk .tools { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
      .wk .tools .end { margin-left: auto; }
      .wk .meta { color: var(--cw-muted); font-size: var(--cw-text-sm); display: flex; flex-wrap: wrap; gap: 6px; }
      .wk .said { color: var(--cw-danger); margin: 0; }
      .wk .said.ok { color: var(--cw-muted); }
      .wk .none { color: var(--cw-muted); }
      .wk .find { width: 100%; max-width: 460px; box-sizing: border-box; padding: 9px 12px; }
      .wk ul.tree { list-style: none; margin: 0; padding-left: 0; display: grid; }
      .wk ul.tree ul.tree { padding-left: 1.4em; border-left: 2px solid var(--cw-line); margin-left: .5em; }
      .wk ul.tree .row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px var(--cw-space-3); align-items: baseline; padding: 11px var(--cw-space-2); border-bottom: 1px solid var(--cw-line); color: inherit; text-decoration: none; }
      .wk ul.tree a.row:hover { background: var(--cw-hover); }
      .wk ul.tree .row b { font-weight: 600; }
      .wk ul.tree .row p { grid-column: 1 / -1; margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .wk ul.tree .row .marks { display: flex; gap: 10px; }
      .wk ul.tree .group { color: var(--cw-muted); }
      .wk .badge { font-size: var(--cw-text-xs); color: var(--cw-muted); }
      .wk .badge.warn { color: var(--cw-danger); }
      .wk .hit { display: grid; gap: 2px; padding: 11px var(--cw-space-2); border-bottom: 1px solid var(--cw-line); color: inherit; text-decoration: none; }
      .wk .hit:hover { background: var(--cw-hover); }
      .wk .hit p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .wk .sec { position: relative; padding: 2px 0; }
      .wk .sec > .edit { position: absolute; top: 0; right: 0; border: 0; background: none; cursor: pointer; color: var(--cw-muted); padding: 6px; line-height: 0; border-radius: var(--cw-radius-sm); }
      .wk .sec > .edit { top: 0; }
      .wk .sec > .edit:hover, .wk .sec > .edit:focus-visible { background: var(--cw-hover); color: var(--cw-fg); }
      .wk .sec > .text { padding-right: 2em; min-width: 0; }
      .wk a.wk-missing { color: var(--cw-danger); text-decoration: underline dotted; }
      .wk .box { border: 1px solid var(--cw-line); border-radius: var(--cw-radius); padding: var(--cw-space-3) var(--cw-space-4); display: grid; gap: var(--cw-space-2); background: var(--cw-surface); }
      .wk .editing.box { border: 0; padding: 0; background: none; gap: var(--cw-space-3); }
      .wk .box.conflict { border-color: var(--cw-danger); }
      .wk .box h3, .wk .box h4 { margin: 0; font-size: 1rem; }
      .wk .heads { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--cw-space-2); }
      .wk .head { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); padding: var(--cw-space-2); display: grid; gap: 6px; align-content: start; min-width: 0; }
      .wk .editing { display: grid; gap: var(--cw-space-2); }
      .wk .editing input.title { font-family: var(--cw-font-read); font-size: var(--cw-text-2xl); font-weight: 600; padding: 9px 12px; }
      .wk .links { display: flex; flex-wrap: wrap; gap: 6px 12px; }
      .wk details > summary { cursor: pointer; }
      dialog.wk-history { border: 0; border-radius: var(--cw-radius); padding: var(--cw-space-3) var(--cw-space-4); width: min(640px, calc(100vw - 32px)); max-height: calc(100vh - 32px);
        background: var(--cw-surface); color: var(--cw-fg); box-shadow: var(--cw-shadow); display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: var(--cw-space-2); }
      dialog.wk-history:not([open]) { display: none; }
      dialog.wk-history h3 { margin: 0; font-size: 1rem; }
      dialog.wk-history .list { overflow-y: auto; display: grid; gap: var(--cw-space-2); }
      dialog.wk-history .v { border: 1px solid var(--cw-line); border-radius: var(--cw-radius); padding: var(--cw-space-2) var(--cw-space-3); display: grid; gap: 4px; }
      dialog.wk-history .v .who { font-size: var(--cw-text-xs); color: var(--cw-muted); display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--cw-space-2); align-items: center; }
      dialog.wk-history .v .b { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 9em; overflow: hidden; font-size: var(--cw-text-sm); }
    }</style>
    <div class="wk"></div>`;
  const outer = el.querySelector(".wk");
  // Where a page draws: the view's box being built (`ctx.view` render), or the page itself for the maker.
  let root = outer;
  const said = (text, ok = false) => h("p", { className: ok ? "said ok" : "said", textContent: text });
  const when = (await ctx.require("theme")).when;
  const errText = e => e?.message ?? String(e);
  let editing = false; // an editor open: what changes underneath does not redraw it away
  let drawing = 0;

  async function draw() {
    const n = ++drawing;
    let at;
    try {
      at = await where.of({ kind: "wiki", app: "wiki" });
    } catch (e) {
      return outer.replaceChildren(said(errText(e)));
    }
    const sub = at.sub;
    // A CIRCLE of yours opened as a space (an item's link): your own wiki.
    if (at.space?.circle && spaceCap.madeBy(at.space, at.me)) return location.replace(`#/wiki${sub ? `/${sub}` : ""}`);
    // (＋ New page always there — owner 10-22; from Discover or Saved it makes one in your wiki.)
  at.tabs([], { yoursOn: !sub, create: { label: "New page", href: at.discover || at.saved || at.shared ? "#/wiki/new" : at.href("new"), on: sub === "new" || sub.startsWith("new/") } });
    // DISCOVER: every public wiki page (people's, public spaces'), each opened in its own wiki. The global wiki — one
    // for everyone, owned by nobody — comes after Vote.
    view?.stop();
    view = null;
    // A NEW PAGE (the maker): drawn once — never again under its writer.
    if (sub === "new" || sub.startsWith("new/")) {
      root = outer;
      outer.replaceChildren(theme.loading("Opening the wiki…"));
      const wiki = await W.of(at).catch(e => (outer.replaceChildren(said(errText(e))), null));
      if (wiki && n === drawing) await create({ at, wiki, n }, decodeURIComponent(sub.slice(4))).catch(e => outer.replaceChildren(said(errText(e))));
      return;
    }
    // EVERY OTHER PAGE: a VIEW (`ctx.view`, render form) — built again when pages change (another editor, another
    // device), put in place only when it differs; never while a section's editor is open (`hold`).
    view = ctx.view(outer, {
      render: async () => {
        const box = h("div", { style: "display:contents" });
        root = box;
        // DISCOVER: every public wiki page (people's, public spaces'), each opened in its own wiki.
        if (at.discover) await pages(at, "Everyone", "No public wiki pages yet.", "Public wiki pages");
        else if (at.saved) await pages(at, "Saved", "Nothing saved: the star on a page keeps it here.");
        // (Theirs, of many wikis: a list. 12-27: these three opened this person's own wiki.)
        else if (at.shared || at.following || at.friends) await pages(at, at.title, at.shared ? "Nothing shared with you." : "No wiki pages from them yet.");
        else {
          const wiki = await W.of(at);
          const v = { at, wiki, n };
          if (sub.startsWith("t/")) await show(v, decodeURIComponent(sub.slice(2)));
          else if (sub.startsWith("p/")) await show(v, decodeURIComponent(sub.slice(2)));
          else await index(v);
        }
        return box;
      },
      hold: () => editing,
      looks: { loading: () => theme.loading("Opening the wiki…") },
    });
  }
  let view = null;
  // Where a title is read in this wiki.
  const titleHref = (at, title) => at.href(`t/${encodeURIComponent(W.cleanTitle(title))}`);
  // Whose wiki this is, for its heading.
  const placeName = (at, wiki) => (wiki.space ? `${spaceCap.shown(wiki.space)}'s wiki` : at.who === "person" ? h("span", {}, directory.nameEl(at.person), "'s wiki") : "Your wiki");

  // A page's TEXT as it reads: Markdown, its [[links]] made links within this wiki — one not written yet in red, to
  // create it.
  function rendered(at, text, keys) {
    const md = markdown.render(W.linkify(text, t => titleHref(at, t)), []);
    const base = `${at.href("t/")}`;
    for (const a of md.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href");
      if (!href.startsWith(base)) continue;
      // Within the app: opened here, never in a new tab (`markdown` opens other links apart).
      a.removeAttribute("target");
      a.removeAttribute("rel");
      const key = W.normTitle(decodeURIComponent(href.slice(base.length)));
      if (keys.has(key)) continue;
      a.classList.add("wk-missing");
      a.title = "Not written yet";
    }
    return md;
  }

  // ── THE INDEX ──
  async function index({ at, wiki, n }) {
    const pages = await wiki.pages();
    if (n !== drawing) return;
    const find = h("input", { type: "search", className: "find", placeholder: "Find a page (its title or text)", ariaLabel: "Find a page" });
    const list = h("div", {});
    const badges = p => [
      p.conflicts ? h("span", { className: "badge warn", textContent: `${p.conflicts} conflict${p.conflicts > 1 ? "s" : ""}` }) : null,
      p.pending.length ? h("span", { className: "badge", textContent: `${p.pending.length} suggested` }) : null,
      p.private ? h("span", { className: "badge", title: "Only you" }, icon("lock")) : p.pub ? h("span", { className: "badge", title: "Public" }, icon("globe")) : null,
      h("span", { className: "badge", textContent: when(p.updated) }),
    ];
    const branch = nodes =>
      h(
        "ul",
        { className: "tree" },
        ...nodes.map(nd =>
          h(
            "li",
            {},
            nd.page ? h("a", { className: "row", href: titleHref(at, nd.page.title) }, h("b", { textContent: nd.name }), h("span", { className: "marks" }, ...badges(nd.page)), h("p", { textContent: markdown.plain(nd.page.text.slice(0, 400)).slice(0, 180) })) : h("div", { className: "row" }, h("span", { className: "group", textContent: nd.name })),
            nd.children.length ? branch(nd.children) : null,
          ),
        ),
      );
    find.hidden = !pages.length;
    const fill = () => {
      const q = find.value.trim().toLowerCase();
      if (!pages.length) return list.replaceChildren(theme.state("No pages yet.", { icon: "wiki", act: wiki.may.edit ? h("a", { className: "cw-btn primary", href: at.href("new") }, icon("plus"), "New page") : null }));
      if (!q) return list.replaceChildren(branch(W.tree(pages)));
      const hits = pages.filter(p => p.title.toLowerCase().includes(q) || p.text.toLowerCase().includes(q));
      list.replaceChildren(
        ...(hits.length
          ? hits.map(p => {
              const i = p.text.toLowerCase().indexOf(q);
              return h("a", { className: "hit", href: titleHref(at, p.title) }, h("b", { textContent: p.title }), i >= 0 ? h("p", { textContent: `…${markdown.plain(p.text.slice(Math.max(0, i - 60), i + 100))}…` }) : null);
            })
          : [theme.state(`No page has “${find.value.trim()}”.`)]),
      );
    };
    find.oninput = fill;
    fill();
    const top = head("", { sub: pages.length ? `${pages.length} page${pages.length === 1 ? "" : "s"}` : null, acts: wiki.may.edit ? [h("a", { className: "cw-btn primary", href: at.href("new") }, icon("plus"), "New page")] : [] });
    top.querySelector("h1").append(placeName(at, wiki));
    root.replaceChildren(top, find, list);
  }

  // PAGES LISTED from many wikis (your Saved; Discover's public ones), each a link into its own wiki.
  async function pages(at, title, none, sub = null) {
    const list = (await at.read()).filter(p => p.kind === "wiki");
    root.replaceChildren(
      head(title, { sub }),
      list.length ? h("div", { className: "cw-rows" }, ...list.map(p => theme.row({ pic: icon("wiki"), name: p.title || "Untitled", sub: [directory.nameEl(p.by)], end: [h("span", { textContent: when(p.edited || p.at) })], href: items.pageOf(p.ref, p.kind) }))) : theme.state(none, { icon: "wiki" }),
    );
  }

  // An EDITOR (the one `md-editor`) with Save and Cancel: `save(text)` writes; the page drawn again after.
  function editorBox({ value = "", placeholder = "Write in Markdown; link pages as [[Their title]]", label, saveLabel = "Save", save, cancel, extra = [] }) {
    editing = true;
    const ed = mdEditor.create({ value, placeholder, label });
    const msg = h("span", {});
    const btn = h("button", { type: "button", className: "cw-btn primary", textContent: saveLabel });
    const run = theme.action(btn, async () => {
      msg.replaceChildren();
      try {
        await save(ed.value());
        editing = false;
      } catch (e) {
        msg.replaceChildren(said(errText(e)));
        throw e;
      }
    }, { busy: "Saving…", done: "Saved ✓" });
    btn.onclick = () => ctx.background("wiki: run", run());
    const no = h("button", { type: "button", className: "cw-btn", textContent: "Cancel", onclick: () => ((editing = false), cancel()) });
    return h("div", { className: "editing box" }, ...extra, ed.el, h("div", { className: "tools" }, btn, no, msg));
  }

  // ── A NEW PAGE ──
  async function create({ at, wiki }, title) {
    if (!wiki.may.edit) return root.replaceChildren(goBack(at.href(""), "All pages"), said(wiki.owner ? "Only its owner writes pages in this wiki." : "This space's rules do not let you write pages in its wiki."));
    const t = h("input", { type: "text", name: "title", maxLength: 200, value: W.cleanTitle(title) });
    // Who sees it: yours, the one choice (a space's: as its wiki reads, said).
    const audience = await ctx.require("audience");
    const who = wiki.scope === "personal" ? await audience.picker({ space: null, kind: "wiki" }) : audience.fixed(await audience.initialFor("wiki", at.space));
    editing = true;
    const ed = mdEditor.create({ placeholder: "Write in Markdown; link pages as [[Their title]]", label: "Page" });
    const wrong = said("");
    const go = h("button", { type: "submit", className: "cw-btn primary" });
    const run = theme.action(go, () => wiki.create(t.value, ed.value(), { audience: who.sel ? who.value() : null, write: who.write() }), theme.publishes(go, who));
    root.replaceChildren(theme.make({
      back: [at.href(""), "All pages"],
      title: "New page",
      parts: [theme.field("Title", t), theme.field("Text", ed.el)],
      who,
      go,
      cancel: () => ((editing = false), history.back()),
      said: wrong,
      submit: () => ((wrong.textContent = ""), run().then(() => ((editing = false), (location.hash = titleHref(at, t.value))), e => (wrong.textContent = errText(e)))),
    }));
    if (!t.value) t.focus();
  }

  // ── A PAGE ──
  async function show(view, keyOrRef) {
    const { at, wiki, n } = view;
    const p = await wiki.page(keyOrRef);
    if (n !== drawing) return;
    const all = await wiki.pages({ fresh: false });
    const keys = new Set(all.map(x => x.key));
    const back = goBack(at.href(""), "All pages");
    if (!p) {
      const title = /^(space:|did:)/.test(keyOrRef) ? "" : W.cleanTitle(keyOrRef);
      // (Optional parts filtered: `replaceChildren` makes a null child the TEXT "null".)
      return root.replaceChildren(
        ...[
          h("div", { className: "tools" }, back),
          h("h1", { textContent: title || "Not here" }),
          theme.state(title ? "There is no page with this title in this wiki yet." : "This page is not here, or not yours to read."),
          title && wiki.may.edit ? h("a", { className: "cw-btn primary", href: at.href(`new/${encodeURIComponent(title)}`), textContent: "Create it" }) : null,
        ].filter(Boolean),
      );
    }
    const me = at.me;
    const editor = wiki.may.edit;
    const writer = wiki.may.write;
    const msg = h("div", {});
    const redraw = () => show(view, p.ref).catch(e => msg.replaceChildren(said(errText(e))));
    const say = (t, ok) => msg.replaceChildren(said(t, ok));
    const sectionsEl = h("div", {});
    // ITS SECTIONS: each as it reads, ✎ to edit it (an editor) or suggest a change (anyone else who may write).
    const drawSections = () => {
      const live = p.sections.filter(s => !s.gone || s.conflict);
      if (!live.length) return sectionsEl.replaceChildren(theme.state("This page is empty."));
      sectionsEl.replaceChildren(...live.map(s => (s.conflict ? conflictBox(s) : sectionEl(s))));
    };
    const sectionEl = s => {
      const box = h("div", { className: "sec" }, h("div", { className: "text" }, rendered(at, s.body, keys)));
      if (writer)
        box.prepend(
          h("button", {
            type: "button",
            className: "edit",
            title: editor ? "Edit this section" : "Suggest a change to this section",
            ariaLabel: "Edit this section",
            onclick: () =>
              box.replaceWith(
                editorBox({
                  value: s.body,
                  label: "Section",
                  saveLabel: editor ? "Save" : "Suggest",
                  cancel: drawSections,
                  save: async text => {
                    await wiki.apply(p, W.planSection(p.sections, s.sid, text));
                    await redraw();
                  },
                }),
              ),
          }, icon("edit")),
        );
      return box;
    };
    // A CONFLICT: every version kept, side by side — an editor keeps one, or merges them by hand.
    const conflictBox = s => {
      const box = h("div", { className: "box conflict" });
      const settle = (base, text) => wiki.apply(p, W.planSection(p.sections, s.sid, text, { base: base.h, merges: s.heads.map(x => x.h) })).then(redraw);
      box.append(
        h("h4", { textContent: `This section was changed at once by ${s.heads.length} people: every version is kept until an editor settles it.` }),
        h(
          "div",
          { className: "heads" },
          ...s.heads.map(v =>
            h(
              "div",
              { className: "head" },
              h("div", { className: "meta" }, directory.nameEl(v.by), h("span", { textContent: `· ${when(v.at)}` })),
              v.gone ? h("p", { className: "none", textContent: "(deleted this section)" }) : rendered(at, v.body, keys),
              editor ? h("button", { type: "button", className: "cw-btn", textContent: v.gone ? "Delete it" : "Keep this one", onclick: e => ((e.currentTarget.disabled = true), settle(v, v.gone ? "" : v.body).catch(err => say(errText(err)))) }) : null,
            ),
          ),
        ),
        editor
          ? h("button", {
              type: "button",
              className: "cw-btn",
              textContent: "Merge them by hand…",
              onclick: () =>
                box.replaceWith(
                  editorBox({
                    value: s.heads.filter(v => !v.gone).map(v => v.body.trim()).join("\n\n"),
                    label: "Merged section",
                    cancel: drawSections,
                    save: text => settle(s.heads.at(-1), text),
                  }),
                ),
            })
          : null,
      );
      return box;
    };
    drawSections();

    // THE WHOLE PAGE edited (or a suggestion made of it) — not while a section is in conflict (settled first).
    const editPage = h("button", {
      type: "button",
      className: "cw-btn",
      hidden: !writer,
      onclick: () => {
        if (p.conflicts) return say("Settle the conflicts below first: the whole page is edited once every section has one version.");
        sectionsEl.replaceChildren(
          editorBox({
            value: W.joinSections(p.sections.filter(s => !s.gone)),
            label: "Page",
            saveLabel: editor ? "Save" : "Suggest",
            cancel: drawSections,
            save: async text => {
              const ops = W.planWhole(p.sections, text);
              if (ops.length) await wiki.apply(p, ops);
              await redraw();
            },
          }),
        );
      },
    }, icon("edit"), editor ? " Edit" : " Suggest an edit");
    const historyBtn = h("button", { type: "button", className: "cw-btn", onclick: () => openHistory(view, p, editor, redraw) }, icon("clock"), " History");
    // COPY to your wiki: a page that is not yours (a space's, a person's) — with its lineage.
    const mineAlready = wiki.scope === "personal" && wiki.owner === me;
    const copy = mineAlready
      ? null
      : h("button", {
          type: "button",
          className: "cw-btn",
          textContent: "Copy to my wiki",
          onclick: async e => {
            e.currentTarget.disabled = true;
            try {
              await W.copyToMine(p);
              location.hash = `#/wiki/t/${encodeURIComponent(p.title)}`;
            } catch (err) {
              say(`Not copied: ${errText(err)}`);
              e.currentTarget.disabled = false;
            }
          },
        });
    // PROPOSE: your copy's changes back to where it came from.
    const lin = p.meta?.lineage;
    const propose =
      mineAlready && lin?.from
        ? h("button", {
            type: "button",
            className: "cw-btn",
            textContent: "Propose to its origin",
            title: "Your changes, as edits where you may edit there, else as suggestions",
            onclick: async e => {
              e.currentTarget.disabled = true;
              try {
                const r = await W.propose(p);
                say(r.written ? `${r.written} change${r.written > 1 ? "s" : ""} ${r.suggest ? "suggested — its editors accept or decline them" : "written there"}.` : "Nothing to propose: it reads the same there.", true);
              } catch (err) {
                say(`Not proposed: ${errText(err)}`);
              }
              e.currentTarget.disabled = false;
            },
          })
        : null;
    const save = p.ref ? (await ctx.require("actions")).save({ ...p, kind: "wiki" }) : null;
    // WHERE IT CAME FROM (a copy).
    const lineage = lin?.from
      ? h("span", {}, "· copied from ", h("a", { href: items.pageOf(lin.from, "wiki"), textContent: lin.title || "its original" }), lin.space ? "" : h("span", {}, " by ", directory.nameEl(lin.by)), ` · ${when(lin.at)}`)
      : null;
    // SUGGESTIONS pending: each to accept or decline (an editor); everyone sees them, and whose they are.
    const pendingEl = p.pending.length
      ? h(
          "details",
          { className: "box", open: editor },
          h("summary", { textContent: `${p.pending.length} suggestion${p.pending.length > 1 ? "s" : ""}` }),
          ...p.pending.map(s => {
            const cur = p.sections.find(x => x.sid === s.sid);
            const what = s.gone ? "deleting a section" : cur ? `a change to “${cur.heading ?? "the lead"}”` : "a new section";
            return h(
              "div",
              { className: "head" },
              h("div", { className: "meta" }, directory.nameEl(s.by), h("span", { textContent: `· ${what} · ${when(s.at)}${s.fresh ? "" : " · on an older version"}` })),
              s.gone ? null : rendered(at, s.body, keys),
              editor
                ? h(
                    "div",
                    { className: "tools" },
                    h("button", { type: "button", className: "cw-btn primary", textContent: "Accept", onclick: e => ((e.currentTarget.disabled = true), wiki.accept(p, s).then(redraw, err => say(errText(err)))) }),
                    h("button", { type: "button", className: "cw-btn", textContent: "Decline", onclick: e => ((e.currentTarget.disabled = true), wiki.decline(p, s).then(redraw, err => say(errText(err)))) }),
                  )
                : null,
            );
          }),
        )
      : null;
    // WHAT LINKS HERE.
    const links = W.backlinks(all, p.key);
    // (Optional parts filtered: `replaceChildren` makes a null child the TEXT "null" — measured on fx: "nullnull".)
    // BESIDE IT: its contents (each going to its section), the wiki's pages, what links here.
    const heads = p.sections.filter(s => !s.gone || s.conflict).map((s, i) => [s.heading, i]).filter(([t]) => t);
    const part = (title, xs, none = null) => (xs.length || none ? h("section", {}, h("h3", { textContent: title }), ...(xs.length ? xs : [h("p", { className: "none", textContent: none })])) : null);
    const aside = h(
      "aside",
      {},
      heads.length > 1 ? part("On this page", heads.map(([t, i]) => h("a", { textContent: markdown.plain(t), tabIndex: 0, onclick: () => sectionsEl.children[i]?.scrollIntoView({ behavior: "smooth", block: "start" }) }))) : null,
      part("Pages", [...all].sort((a, b) => a.title.localeCompare(b.title)).slice(0, 60).map(x => h("a", { href: titleHref(at, x.title), textContent: x.title, ...(x.key === p.key ? { ariaCurrent: "page" } : {}) }))),
      part("Links to this page", links.map(x => h("a", { href: titleHref(at, x.title), textContent: x.title })), "None yet."),
    );
    const box = h("div", { className: "page" }, ...[
      h("div", { className: "tools" }, back, editPage, historyBtn, copy, propose, h("span", { className: "end" }, save)),
      h("h1", { textContent: p.title }),
      h(
        "div",
        { className: "meta" },
        h("span", {}, placeName(at, wiki)),
        p.private ? h("span", { textContent: "· only you" }) : p.pub ? h("span", { textContent: "· public" }) : null,
        h("span", { textContent: `· updated ${when(p.updated)}` }),
        lineage,
        editor ? null : h("span", { textContent: writer ? "· you suggest changes here" : "· read only" }),
      ),
      p.conflicts ? said(`${p.conflicts} section${p.conflicts > 1 ? "s are" : " is"} in conflict below: nothing is lost — settle each.`) : null,
      msg,
      pendingEl,
      sectionsEl,
      ].filter(Boolean));
    root.replaceChildren(h("div", { className: "open" }, box, aside));
  }

  // ── HISTORY: every version of every section, who and when; RESTORE one (an editor; else a suggestion of it) ──
  async function openHistory({ wiki }, p, editor, redraw) {
    const list = h("div", { className: "list" }, theme.loading("Reading its history…"));
    const close = h("button", { type: "button", textContent: "Close" });
    const note = h("p", { className: "none" });
    const d = h("dialog", { className: "wk-history" }, h("h3", { textContent: `History of “${p.title}”` }), list, h("div", { className: "tools" }, note, h("span", { className: "end" }, close)));
    close.onclick = () => d.close();
    d.addEventListener("close", () => d.remove());
    root.append(d);
    d.showModal();
    let vs = [];
    try {
      vs = await wiki.history(p);
    } catch (e) {
      note.textContent = `Its history did not read: ${errText(e)}`;
    }
    const current = new Set(p.sections.flatMap(s => s.heads.map(x => x.h)));
    if (!vs.length) return list.replaceChildren(theme.state("No versions read."));
    list.replaceChildren(
      ...vs.map(v => {
        const kind = v.gone ? "deleted a section" : !v.editor ? "suggested" : "wrote";
        const restore = editor && !current.has(v.h)
          ? h("button", {
              type: "button",
              className: "cw-btn",
              textContent: "Restore",
              onclick: async e => {
                e.currentTarget.disabled = true;
                note.textContent = "Restoring…";
                try {
                  await wiki.restore(p, v);
                  d.close();
                  redraw();
                } catch (err) {
                  note.textContent = `Not restored: ${errText(err)}`;
                }
              },
            })
          : current.has(v.h)
            ? h("span", { textContent: "current" })
            : null;
        return h(
          "div",
          { className: "v" },
          h("div", { className: "who" }, h("span", {}, directory.nameEl(v.by), ` ${kind} “${v.heading ?? "the lead"}” · ${when(v.at)}`), restore),
          v.gone ? null : h("div", { className: "b", textContent: v.body }),
        );
      }),
    );
  }

  await draw();
  // A route within the app (another page, the index, another place): drawn again.
  where.onMove(el, () => ((editing = false), draw()));
}
