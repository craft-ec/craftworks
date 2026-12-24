// BLOG WRITE, a component of Blog: where an article is written — the Docs editor (`doc-editor` in the office shell: a
// page, its menus and toolbar) with what publishing it needs beside it: its category and tags, its cover, who sees it,
// when it goes out. Its text is KEPT AS MARKDOWN, as every post's (`doc-editor`'s toDoc / toMarkdown): an article nobody
// changed here is written back exactly as it was. What the buttons do — a draft, a schedule, sending to the editors,
// publishing — is `blog-press`'s.
//
//   (await ctx.require("blog-write")).open({ root, sp, it, draftRef, editRef, front, go, stay, pageOf, home })
//     // `sp`: the space it is for (null: your blog)   `it`: the draft or article opened (null: a new one)
//     // `front`: that blog's (`press.front`: its categories)   `go(hash)`: where to when done; `stay(hash)`: the
//     // address changed, the page kept   `pageOf(it)`: an article's page   `home`: the blog's address
export async function start(ctx) {
  const [items, press, theme, space, markdown, attachments, publisher, audience, mdEditor, docEditor, shells] = await Promise.all(
    ["items", "blog-press", "theme", "space", "markdown", "attachments", "publisher", "audience", "md-editor", "doc-editor", "office-shell"].map(n => ctx.require(n)),
  );
  const h = theme.h;
  const css = document.createElement("style");
  css.textContent = `@layer components {
      .blw { display: grid; grid-template-columns: minmax(0, 1fr) 300px; height: 100dvh; }
      .blw .side { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--cw-space-4); padding: var(--cw-space-4); border-left: 1px solid var(--cw-line); min-width: 0; overflow-y: auto; }
      .blw .side h3 { margin: 0; }
      .blw .side section { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-2); }
      .blw .side input:not([type=checkbox]), .blw .side select { width: 100%; box-sizing: border-box; }
      .blw .side .s { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .blw .side .said { margin: 0; color: var(--cw-danger); }
      .blw .side .said:empty { display: none; }
      .blw .side .do { display: grid; grid-template-columns: 1fr 1fr; gap: var(--cw-space-2); }
      .blw .side .do .primary { grid-column: 1 / -1; }
      .blw .side .cover { aspect-ratio: 16 / 9; border-radius: var(--cw-radius); overflow: hidden; background: var(--cw-hover); }
      .blw .side .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
      @media (max-width: 900px) { .blw { grid-template-columns: minmax(0, 1fr); height: auto; } .blw .side { border-left: 0; border-top: 1px solid var(--cw-line); } }
  }`;
  document.head.append(css);

  const blogOf = it => (it?.meta?.blog && typeof it.meta.blog === "object" ? it.meta.blog : {});
  const local = t => new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString().slice(0, 16);

  async function open({ root, sp, it = null, draftRef = null, editRef = null, front, go, stay, pageOf, home }) {
    const b = blogOf(it);
    // Its FILES: kept as private as a draft is (its space's, or yours); made public with what is published public.
    // (A published article's: where it is, `items.placeOf`; a draft's: where it will be, never public before it is —
    // `items.uploadPlace` by its audience, "Anyone" read as its members' or yours until published.)
    const placed = editRef && it ? await ctx.optional("blog: placeOf", items.placeOf(it), () => null) : null;
    let who = null;
    const draftAudience = () => { const a = who?.value?.() ?? (sp ? "members" : "private"); return a === "public" ? (sp ? "members" : "private") : a; };
    const put = placed ? { space: placed.place, public: () => placed.public } : { space: sp, audience: draftAudience };
    const pick = attachments.picker({ ...put, from: { app: "blog" }, media: true, publish: true });
    if (it) pick.preset(it.files ?? []);
    // (A picture chosen AS THE COVER is the article's own file: no item of its own, and never put in the text.)
    const coverPick = attachments.picker({ ...put, from: { app: "blog" }, media: true });
    const files = () => [...pick.files(), ...coverPick.files()];
    const sending = () => pick.busy() || coverPick.busy();

    // THE EDITOR. Unchanged, its text goes back as it was (never rewritten by being opened).
    const was = it?.body ?? "";
    let rewritten = false; // its text, by this editor (from then on the editor's is the text)
    let shell = null;
    const touch = () => shell?.status("Not saved yet");
    const typed = () => ((rewritten = true), touch());
    // (A picture or an embedded item shows under its line — one element each, kept while the page is drawn again.)
    const shown = new Map();
    const embed = md => {
      const f = /^!\[[^\]]*\]\(file:([A-Za-z0-9_-]{1,80})\)$/.exec(md)?.[1];
      const ref = f ? files().find(x => markdown.keyOf(x) === f) : null;
      if (!ref || markdown.kindOf(ref) !== "image") return null;
      if (!shown.has(f)) shown.set(f, markdown.fileView(ref, { alt: "" }));
      return shown.get(f);
    };
    const ed = docEditor.create({ ...docEditor.toDoc(was), without: ["underline"], embed, placeholder: "Write your article…", onSplice: typed, onMark: typed });
    const body = () => (rewritten ? docEditor.toMarkdown(ed.value()) : was);
    const insert = mdEditor.inserter({ pick, put: md => ed.insert(md) });

    // ITS CATEGORY (its blog's: each a tag) and its other TAGS.
    const cats = front?.categories ?? [];
    const has = it ? items.tagsOf(it) : [];
    const inCat = cats.find(c => has.includes(c.tag)) ?? null;
    const catSel = cats.length ? h("select", { ariaLabel: "Category", onchange: touch }, h("option", { value: "", textContent: "No category" }), ...cats.map(c => h("option", { value: c.tag, textContent: c.name, selected: c === inCat }))) : null;
    const tg = publisher.tagFields(has.filter(t => !cats.some(c => c.tag === t)));
    tg.el.addEventListener("input", touch);
    const tags = () => [...new Set([...(catSel?.value ? [catSel.value] : []), ...tg.value()])];

    // ITS COVER: one of its images (none chosen: its first image not in its text), shown as it will be.
    const coverSel = h("select", { name: "cover", ariaLabel: "Cover" });
    const coverBox = h("div", { className: "cover", hidden: true });
    let chosen = it?.meta?.cover ?? "";
    const covers = () => {
      const imgs = files().filter(f => markdown.kindOf(f) === "image");
      if (chosen && !imgs.some(f => markdown.keyOf(f) === chosen) && !sending()) chosen = "";
      coverSel.replaceChildren(h("option", { value: "", textContent: imgs.length ? "Its first picture not in the text" : "No pictures yet" }), ...imgs.map(f => h("option", { value: markdown.keyOf(f), textContent: f.name ?? "Picture", selected: markdown.keyOf(f) === chosen })));
      const md = body();
      const f = press.coverOf({ files: imgs, meta: { cover: chosen || null } }, { kindOf: markdown.kindOf, keyOf: markdown.keyOf, inlined: markdown.inlined(md) });
      const src = f?.preview ?? (f?.inline ? `data:${f.type};base64,${f.inline}` : null);
      coverBox.hidden = !src;
      coverBox.replaceChildren(...(src ? [h("img", { src, alt: "" })] : []));
    };
    coverSel.onchange = () => ((chosen = coverSel.value), covers(), touch());
    covers();
    pick.onChange(() => (covers(), touch()));
    coverPick.onReady(ref => ((chosen = markdown.keyOf(ref)), covers(), touch()));
    const coverBtn = attachments.fileButton("Choose a picture", { accept: "image/*", onFiles: ([f]) => (coverPick.clear(), coverPick.addFiles([f]), touch()) });
    coverBtn.classList.add("cw-btn");

    // WHOM IT IS FOR (`audience`, the one choice), once published — a published article keeps its own.
    who = editRef ? null : await audience.picker({ space: sp, kind: "post", initial: b.audience ?? null });
    const when = h("input", { type: "datetime-local", ariaLabel: "Publish at", value: Number.isFinite(b.due) ? local(b.due) : "" });
    const review = sp && !editRef ? await press.needsReview(sp) : false;
    const said = h("p", { className: "said", role: "alert" });
    const btn = (textContent, primary = false) => h("button", { type: "button", className: `cw-btn${primary ? " primary" : ""}`, textContent });
    const save = btn("Save draft");
    const schedule = btn("Schedule");
    const publish = btn(editRef ? "Update" : review ? "Send to the editors" : "Publish", true);

    // ITS PICTURES' PREVIEWS (kept with the article, one row of at most 64 KiB): the cover's first, then as many as
    // leave room for its words — a picture without one is read whole as it comes into view.
    const light = list => {
      let room = 28 * 1024;
      const first = f => (markdown.keyOf(f) === chosen ? 0 : 1);
      const kept = new Set([...list].sort((a, b) => first(a) - first(b)).filter(f => f.preview && f.preview.length <= room && ((room -= f.preview.length), true)));
      return list.map(f => (f.preview && !kept.has(f) ? (({ preview: _p, ...rest }) => rest)(f) : f));
    };
    let ref = draftRef;
    const title = () => shell.name();
    const fields = () => ({ title: title(), body: body(), files: light(files()), tags: tags(), cover: chosen || null });
    const draftOf = async due => (ref = await press.saveDraft({ ref, ...fields(), place: sp?.id ?? null, audience: who?.value() ?? "public", write: who?.write() ?? null, level: who?.level() ?? "", due }));
    const saved = () => shell.status("saved");
    // Each button RUNS ONCE at a time (`theme.action`: locked and saying so), its error said by the buttons.
    const run = (button, fn, words) => {
      const act = theme.action(button, async () => {
        said.textContent = "";
        try {
          if (sending()) throw new Error("Still sending the files: a moment…");
          if (!title()) throw new Error("An article needs a title: write it at the top.");
          // (An article is one row, at most 64 KiB sealed: said before it is refused.)
          if (new Blob([JSON.stringify(fields())]).size > 60 * 1024) throw new Error("This article is too long to keep in one piece: split it into two.");
          await fn();
        } catch (e) {
          said.textContent = (await ctx.say(e)) ?? "";
          throw e;
        }
      }, words);
      button.onclick = () => ctx.background("blog: act", act());
    };
    if (editRef)
      run(publish, async () => {
        const f = fields();
        const { cover: _was, ...meta } = it.meta ?? {};
        await items.editItem(it.ref, f.body, { files: f.files, title: f.title, meta: { ...meta, tags: f.tags, ...(f.cover ? { cover: f.cover } : {}) } });
        go(pageOf(it));
      }, { busy: "Saving…", done: "Saved ✓" });
    else {
      run(save, async () => {
        const text = body();
        await draftOf(Number.isFinite(b.due) && b.due > Date.now() ? b.due : null);
        if (body() === text) saved();
        // (The address names the draft, for a reload; nothing is drawn again under the writer.)
        stay(`${home}/write/${ref}`);
      }, { busy: "Saving…", done: "Saved ✓" });
      run(schedule, async () => {
        const due = when.value ? new Date(when.value).getTime() : NaN;
        if (!Number.isFinite(due) || due <= Date.now()) throw new Error("Choose a time in the future to schedule it.");
        await draftOf(due);
        go(`${home}/manage/posts/scheduled`);
      }, { busy: "Scheduling…", done: "Scheduled ✓" });
      run(publish, async () => {
        const d = await items.get(await draftOf(null));
        if (!d) throw new Error("the draft was saved but is not read back yet: publish it from Manage");
        const x = await press.publish(d);
        go(x.review ? `${home}/manage/posts/review` : `${home}/p/${x.ref}`);
      }, { busy: review ? "Sending…" : "Publishing…", done: "Done ✓" });
    }

    shell = shells.create({
      app: { name: "Blog", icon: "✍️", home },
      title: it && it.title !== "Untitled draft" ? (it.title ?? "") : "",
      onRename: touch,
      actions: null,
      file: [{ label: "New article", run: () => go(`${home}/write`) }, { label: "Your posts", run: () => go(`${home}/manage`) }],
      menus: ed.menus,
      tools: [...ed.tools, [insert]],
      edit: { undo: ed.undo, redo: ed.redo },
      canvas: ed.canvas,
    });
    const name = shell.el.querySelector("input.name");
    Object.assign(name, { placeholder: "Title", maxLength: 300, ariaLabel: "Title" });
    name.addEventListener("input", touch);
    shell.status(it ? (editRef ? "Published" : "saved") : "");

    const where = sp ? `In ${space.shown(sp)}${review ? ": its editors approve it before it is public" : ""}` : "On your blog";
    const side = h(
      "aside",
      { className: "side", ariaLabel: "Publishing" },
      h("section", {}, h("h3", { textContent: editRef ? "Published article" : review ? "Send to the editors" : "Publish" }), h("p", { className: "s", textContent: where }), who?.el ?? null, h("div", { className: "do" }, publish, editRef ? null : save, editRef ? h("a", { className: "cw-btn", href: pageOf(it), textContent: "Cancel" }) : null), said),
      catSel || cats.length ? h("section", {}, h("h3", { textContent: "Category" }), catSel) : null,
      h("section", {}, h("h3", { textContent: "Tags" }), tg.el),
      h("section", {}, h("h3", { textContent: "Cover" }), coverBox, h("div", { className: "tools" }, coverBtn), coverSel),
      h("section", {}, h("h3", { textContent: "Files" }), h("p", { className: "s", textContent: "Pictures you insert show in the text; other files are listed under it." }), pick.el),
      editRef ? null : h("section", {}, h("h3", { textContent: "Later" }), when, schedule, h("p", { className: "s", textContent: "Published at that time while Craftworks is open on one of your devices, or else the next time you open it." })),
    );
    root.replaceChildren(h("div", { className: "blw" }, shell.el, side));
    (it ? ed : name).focus();
  }
  return { open };
}
