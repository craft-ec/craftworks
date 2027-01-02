// WIKI, an app (`#/wiki`): pages by TITLE, written in Markdown, linked by [[Title]] (a link to a page not written yet
// shows as one to CREATE), each with what links to it, a front page with every page as a tree ("Recipes/Bread" under "Recipes"), found by
// the header's search (titles, as every item) and the wiki's own search box, on every page (titles and text). How it looks: `wiki-look`. A LENS on `wiki-pages`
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
  const [items, theme, markdown, mdEditor, directory, W, where, spaceCap, look] = await Promise.all(["items", "theme", "markdown", "md-editor", "directory", "wiki-pages", "where", "space", "wiki-look"].map(n => ctx.require(n)));
  const { h, icon, back: goBack } = theme;
  el.innerHTML = `
    <style>${look.css}</style>
    <div class="wk"><div class="wk-top" hidden></div><div class="wk-body"></div></div>`;
  const [top, outer] = [".wk-top", ".wk-body"].map(x => el.querySelector(x));
  // THE SEARCH BOX, over every page but the one that makes a page; kept while they change under it.
  const bar = look.bar();
  top.append(bar.el);
  // Where a page draws: the view's box being built (`ctx.view` render), or the page itself for the maker.
  let root = outer;
  const said = (text, ok = false) => h("p", { className: ok ? "said ok" : "said", textContent: text });
  const when = (await ctx.require("theme")).when;
  const errText = e => e?.message ?? String(e);
  let editing = false; // an editor open: what changes underneath does not redraw it away
  let drawing = 0;
  let goTo = null; // the section to show first (`t/<title>/part-3`: chosen on the front page), once

  async function draw() {
    const n = ++drawing;
    let at;
    try {
      at = await where.of({ kind: "wiki", app: "wiki" });
    } catch (e) {
      return outer.replaceChildren(said(errText(e)));
    }
    const [, sub, part] = /^(.*?)(?:\/part-(\d+))?$/.exec(at.sub ?? "");
    goTo = part ? Number(part) : null;
    // A CIRCLE of yours opened as a space (an item's link): your own wiki.
    if (at.space?.circle && spaceCap.madeBy(at.space, at.me)) return location.replace(`#/wiki${sub ? `/${at.sub}` : ""}`);
    // (＋ New page always there — owner 10-22; from Discover or Saved it makes one in your wiki.)
  at.tabs([], { yoursOn: !sub, create: { label: "New page", href: at.discover || at.saved || at.shared ? "#/wiki/new" : at.href("new"), on: sub === "new" || sub.startsWith("new/") } });
    // DISCOVER: every public wiki page (people's, public spaces'), each opened in its own wiki. The global wiki — one
    // for everyone, owned by nobody — comes after Vote.
    view?.stop();
    view = null;
    // A NEW PAGE (the maker): drawn once — never again under its writer.
    const making = sub === "new" || sub.startsWith("new/");
    top.hidden = making;
    if (making) {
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
        const q = sub.startsWith("q/") ? decodeURIComponent(sub.slice(2)) : null;
        // PAGES OF MANY WIKIS: Everyone's, Saved, Shared, Following, Friends (12-27: these opened this person's own wiki).
        if (LISTS.some(k => at[k])) await listed(at, q);
        else {
          const wiki = await W.of(at);
          const v = { at, wiki, n };
          searched({ at, name: scopeName(at, wiki), pages: async () => (await wiki.pages({ fresh: false })).map(p => shaped(at, p)), q });
          if (q !== null) await results(v, q);
          else if (sub.startsWith("t/")) await show(v, decodeURIComponent(sub.slice(2)));
          else if (sub.startsWith("p/")) await show(v, decodeURIComponent(sub.slice(2)));
          else await front(v);
        }
        return box;
      },
      hold: () => editing,
      looks: { loading: () => theme.loading("Opening the wiki…") },
    });
  }
  let view = null;
  const LISTS = ["discover", "saved", "shared", "following", "friends"];
  const everyone = q => `#/discover/wiki/q/${encodeURIComponent(q)}`;
  // What the search box searches now: the wiki open, or the pages listed.
  const searched = ({ at, name, pages, q = null }) => bar.set({ page: where.key(), name, pages, q, all: x => at.href(`q/${encodeURIComponent(x)}`), everyone: at.discover ? null : everyone });
  // Where a title is read in this wiki.
  const titleHref = (at, title) => at.href(`t/${encodeURIComponent(W.cleanTitle(title))}`);
  // Whose wiki this is, for its heading.
  const placeName = (at, wiki) => (wiki.space ? h("span", {}, ...theme.named(spaceCap.shown(wiki.space))) : at.who === "person" ? directory.nameEl(at.person) : "Your wiki");

  // …and in words, where it is searched.
  const scopeName = (at, wiki) => (wiki.space ? theme.named(spaceCap.shown(wiki.space))[0] : at.who === "person" ? "this wiki" : "your wiki");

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

  // ── THE FRONT PAGE, and what a search found ──
  // A page of a wiki as `wiki-look` lists it.
  const shaped = (at, p) => ({
    ...p,
    // (A space's: who wrote there last. A person's own wiki is theirs alone.)
    by: at.space && !at.space.circle ? () => directory.nameEl([...p.versions].sort((a, b) => b.at - a.at)[0]?.by ?? p.by) : null,
    href: titleHref(at, p.title),
    marks: [
      p.conflicts ? h("span", { className: "badge warn", textContent: `${p.conflicts} conflict${p.conflicts > 1 ? "s" : ""}` }) : null,
      p.pending.length ? h("span", { className: "badge", textContent: `${p.pending.length} suggested` }) : null,
      p.private ? h("span", { className: "badge", title: "Only you" }, icon("lock")) : null,
    ].filter(Boolean),
  });
  const newPage = (at, wiki) => (wiki.may.edit ? title => at.href(title ? `new/${encodeURIComponent(title)}` : "new") : null);
  async function front({ at, wiki, n }) {
    const pages = await wiki.pages();
    if (n !== drawing) return;
    root.replaceChildren(...look.front({ name: placeName(at, wiki), pages: pages.map(p => shaped(at, p)), make: newPage(at, wiki) }));
  }
  async function results({ at, wiki, n }, q) {
    const pages = await wiki.pages();
    if (n !== drawing) return;
    root.replaceChildren(...look.results({ q, name: scopeName(at, wiki), list: pages.map(p => shaped(at, p)), make: wiki.may.edit && !W.titleProblem(q) ? newPage(at, wiki)(W.cleanTitle(q)) : null, everyone: everyone(q) }));
  }

  // PAGES LISTED from many wikis (Everyone's public ones, your Saved…), each a link into its own wiki. What they say is
  // read after the list shows, and kept: a list drawn again has it at once.
  const said_ = new Map(); // ref → { text, updated, at (the item's own time when it was read) }
  const known = p => said_.get(p.ref);
  async function listed(at, q) {
    const [title, none, sub] = at.discover ? ["Everyone", "No public wiki pages yet.", "Public wiki pages"] : at.saved ? ["Saved", "Nothing saved: the star on a page keeps it here."] : [at.title, at.shared ? "Nothing shared with you." : "No wiki pages from them yet."];
    const own = async opts => (await at.read(opts)).filter(p => p.kind === "wiki").map(p => ({ ...p, title: p.title || "Untitled", key: W.normTitle(p.title), href: items.pageOf(p.ref, p.kind), by: placed(p), text: known(p)?.text, updated: known(p)?.updated ?? (p.edited || p.at) }));
    const list = await own();
    // (Searched: every page, however old — a list shows its newest alone.)
    let whole = null;
    const all = () => (whole ??= own({ window: "all" }).then(texts));
    searched({ at, name: at.discover ? "all public pages" : title, pages: all, q });
    if (q !== null) return root.replaceChildren(...look.results({ q, name: at.discover ? "all public pages" : title, list: await all() }));
    const box = root;
    root.replaceChildren(...look.many({ title, sub, none, list, wikis: await wikisOf(list) }));
    if (list.some(p => p.text === undefined)) ctx.background("wiki: what the pages listed say", texts(list).then(got => fillIn([box, outer], got)));
  }
  // Whose wiki a page listed is in: its space's name, or its writer's.
  const names = new Map(); // a space's id → its name, once asked
  const spaceName = sid => ctx.cache(names, sid, () => items.publicSpace(sid).then(sp => (sp ? theme.named(spaceCap.shown(sp)) : ["A space"])), ["A space"]);
  const placed = p => {
    const sid = items.spaceIdOf(p.ref);
    if (!sid) return () => directory.nameEl(p.by);
    const e = h("span", {});
    ctx.background("wiki: a space's name", spaceName(sid).then(n => e.append(...n.map(x => x.cloneNode?.(true) ?? x))));
    return () => e;
  };
  // Each page with its text (none where its wiki did not answer).
  async function texts(list) {
    const need = list.filter(p => !known(p) || known(p).at !== (p.edited || p.at));
    const got = need.length ? await W.texts(need.map(p => p.ref)) : {};
    for (const p of need) if (got[p.ref]) said_.set(p.ref, { ...got[p.ref], at: p.edited || p.at });
    return list.map(p => ({ ...p, text: known(p)?.text ?? "", updated: known(p)?.updated ?? p.updated }));
  }
  const fillIn = (where_, list) => {
    const by = new Map(list.map(p => [p.href, p]));
    for (const a of where_.flatMap(x => [...x.querySelectorAll("a.entry:has(> .soon)")])) if (by.has(a.getAttribute("href"))) a.replaceWith(look.entry(by.get(a.getAttribute("href"))));
  };
  // WHOSE they are: each person's or space's wiki, by how many of these are in it.
  async function wikisOf(list) {
    const by = new Map();
    for (const p of list) {
      const place = p.ref.slice(0, p.ref.lastIndexOf("/"));
      by.set(place, (by.get(place) ?? 0) + 1);
    }
    return Promise.all([...by].sort((a, b) => b[1] - a[1]).slice(0, 8).map(async ([place, n]) => {
      const sid = items.spaceIdOf(`${place}/x`);
      if (!sid) return { n, href: `#/wiki/u/${place}`, face: await directory.faceEl(place, 40), name: directory.nameEl(place) };
      const name = await spaceName(sid);
      return { n, href: `#/s/${sid}/wiki`, face: theme.face(name[0], sid, { size: 40, square: true }), name: name.map(x => x.cloneNode?.(true) ?? x) };
    }));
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
  // WHERE IT IS: its wiki, then the titles over it ("Recipes" of "Recipes/Bread"), each a page or what one would be.
  function crumbs(at, wiki, title, end = null) {
    const over = W.cleanTitle(title).split("/").slice(0, -1);
    return h("nav", { className: "crumbs", ariaLabel: "Where this page is" }, h("a", { href: at.href("") }, placeName(at, wiki)), ...over.flatMap((name, i) => [h("span", { textContent: "/", ariaHidden: "true" }), h("a", { href: titleHref(at, over.slice(0, i + 1).join("/")), textContent: name.trim() })]), end ? h("span", { className: "end" }, end) : null);
  }
  const linksTo = (title, at, pages, name = x => x.title) => h("section", {}, h("h2", { textContent: title }), h("div", { className: "to" }, ...pages.map(x => h("a", { href: titleHref(at, x.title), textContent: name(x) }))));
  // UNDER IT: what links to it, and the pages nearest it — under the same title, else the newest of the wiki.
  function after(at, p, all) {
    const others = all.filter(x => x.key !== p.key);
    const links = W.backlinks(all, p.key);
    const top = p.key.split("/")[0];
    const near = others.filter(x => x.key === top || x.key.startsWith(`${top}/`));
    const more = (near.length ? near : [...others].sort((a, b) => b.updated - a.updated)).slice(0, 9);
    if (!links.length && !more.length) return null;
    return h("div", { className: "after" }, links.length ? linksTo("Links to this page", at, links) : null, more.length ? linksTo(near.length ? `More in ${W.cleanTitle(p.title).split("/")[0]}` : "More pages", at, more, near.length ? x => W.cleanTitle(x.title).split("/").slice(1).join("/") || x.title : undefined) : null);
  }

  async function show(view, keyOrRef) {
    const { at, wiki, n } = view;
    const p = await wiki.page(keyOrRef);
    if (n !== drawing) return;
    const all = await wiki.pages({ fresh: false });
    const keys = new Set(all.map(x => x.key));
    if (!p) {
      const title = /^(space:|did:)/.test(keyOrRef) ? "" : W.cleanTitle(keyOrRef);
      const from = title ? W.backlinks(all, W.normTitle(title)) : [];
      return root.replaceChildren(
        h("div", { className: "open" },
          h("div", { className: "top" },
            crumbs(at, wiki, title),
            h("h1", { textContent: title || "Not here" }),
            h("p", { className: "none", textContent: title ? "Nobody has written this page yet." : "This page is not here, or not yours to read." }),
            title && wiki.may.edit ? h("div", { className: "tools" }, h("a", { className: "cw-btn primary", href: at.href(`new/${encodeURIComponent(title)}`) }, icon("plus"), "Write it")) : null),
          from.length ? h("div", { className: "after" }, linksTo("Linked from", at, from)) : null),
      );
    }
    const me = at.me;
    const editor = wiki.may.edit;
    const writer = wiki.may.write;
    const msg = h("div", {});
    const redraw = () => show(view, p.ref).catch(e => msg.replaceChildren(said(errText(e))));
    const say = (t, ok) => msg.replaceChildren(said(t, ok));
    const sectionsEl = h("div", {});
    let toc = null; // its contents, beside it (marks the section being read)
    // ITS SECTIONS: each as it reads, ✎ to edit it (an editor) or suggest a change (anyone else who may write).
    const drawSections = () => {
      const live = p.sections.filter(s => !s.gone || s.conflict);
      if (!live.length) return sectionsEl.replaceChildren(theme.state("This page is empty."));
      sectionsEl.replaceChildren(...live.map(s => (s.conflict ? conflictBox(s) : sectionEl(s))));
      toc?.watch(sectionsEl);
    };
    const sectionEl = s => {
      const sub = /^\s*#{3,}/.test(s.body);
      const box = h("div", { className: sub ? "sec sub" : "sec" }, h("div", { className: "text" }, rendered(at, s.body, keys)));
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
      ? h("span", {}, "Copied from ", h("a", { href: items.pageOf(lin.from, "wiki"), textContent: lin.title || "its original" }), lin.space ? "" : h("span", {}, " by ", directory.nameEl(lin.by)), ` · ${when(lin.at)}`)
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
    // ITS CONTENTS, each going to its section; first, the section chosen on the front page.
    const list = W.contentsOf(p.sections.filter(s => !s.gone || s.conflict));
    const go = i => sectionsEl.children[i]?.scrollIntoView({ behavior: "smooth", block: "start" });
    toc = list.length > 1 ? look.contents(list, go) : null;
    // (Optional parts filtered: `replaceChildren` makes a null child the TEXT "null" — measured on fx: "nullnull".)
    const top = h("div", { className: "top" }, crumbs(at, wiki, p.title, save), h("h1", { textContent: W.cleanTitle(p.title).split("/").at(-1).trim() }),
      h(
        "div",
        { className: "meta" },
        p.private ? h("span", { textContent: "Only you" }) : p.pub ? h("span", { textContent: "Public" }) : null,
        h("span", { textContent: `Updated ${when(p.updated)}` }),
        lineage,
        editor ? null : h("span", { textContent: writer ? "You can suggest changes" : "Read only" }),
      ),
      h("div", { className: "tools" }, editPage, historyBtn, copy, propose, p.ref ? (await ctx.require("item-stats")).button({ ...p, kind: "wiki" }) : null));
    const main = h("div", { className: "main" }, ...[p.conflicts ? said(`${p.conflicts} section${p.conflicts > 1 ? "s are" : " is"} in conflict below: nothing is lost — settle each.`) : null, msg, pendingEl, sectionsEl].filter(Boolean));
    const open = h("div", { className: "open" }, top, toc?.el, main, after(at, p, all));
    root.replaceChildren(open);
    if (p.ref) ctx.background("wiki: its use", ctx.require("usage").then(u => u.onPage(open, p.ref, { kind: "wiki", title: p.title ?? null })));
    // (Once it is on the page.)
    const first = goTo;
    goTo = null;
    if (toc) requestAnimationFrame(() => (toc.watch(sectionsEl), first !== null && go(first)));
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
                note.textContent = "Saving that version as the newest…";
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
          { className: current.has(v.h) ? "v now" : "v" },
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
