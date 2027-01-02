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
  const [items, press, theme, markdown, card, attachments, publisher, audience, mdEditor, docEditor, shells] = await Promise.all(
    ["items", "blog-press", "theme", "markdown", "text-card", "attachments", "publisher", "audience", "md-editor", "doc-editor", "office-shell"].map(n => ctx.require(n)),
  );
  const h = theme.h;
  const css = document.createElement("style");
  css.textContent = `@layer components {
      .blw { display: grid; grid-template-columns: minmax(0, 1fr) 320px; grid-template-rows: auto minmax(0, 1fr); height: 100dvh; }
      .blw > .os { grid-row: 1 / -1; min-height: 0; }
      .blw .bar, .blw .side { border-left: 1px solid var(--cw-line); background: var(--cw-surface); min-width: 0; }
      .blw .bar { display: grid; gap: var(--cw-space-3); padding: var(--cw-space-4); border-bottom: 1px solid var(--cw-line); }
      .blw .bar h3, .blw .side h3 { margin: 0; }
      .blw .bar .do { display: flex; gap: var(--cw-space-2); }
      .blw .bar .do > * { flex: 1; text-align: center; justify-content: center; }
      .blw .bar .options { display: none; }
      /* THE TITLE at the head of the page, as the article shows it: the sheet's own first lines. */
      .blw .titled { position: relative; z-index: 1; box-sizing: border-box; width: calc(100% - 24px); max-width: 816px; margin: 24px auto -24px; padding: 56px 96px 0; background: var(--cw-surface); }
      .blw .titled textarea { display: block; width: 100%; box-sizing: border-box; resize: none; overflow: hidden; border: 0; border-bottom: 1px solid var(--cw-line); border-radius: 0; padding: 0 0 var(--cw-space-3); background: none; color: var(--cw-fg); font-family: var(--cw-font-read); font-size: 2rem; font-weight: 700; line-height: 1.2; }
      .blw .titled textarea:focus { outline: none; border-color: var(--cw-accent); }
      .blw .titled + .de .page { padding-top: 48px; }
      @media (max-width: 700px) { .blw .titled { width: 100%; margin: 0; padding: 24px 20px 0; } .blw .titled textarea { font-size: 1.6rem; } .blw .titled + .de .page { padding-top: 20px; } }
      .blw .s { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .blw .bar .said { margin: 0; color: var(--cw-danger); font-size: var(--cw-text-sm); }
      .blw .bar .said:empty { display: none; }
      .blw .side { overflow-y: auto; padding: 0 var(--cw-space-4); }
      .blw .side section { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); padding: var(--cw-space-4) 0; }
      .blw .side section + section { border-top: 1px solid var(--cw-line); }
      .blw .side h3 { font-size: var(--cw-text-sm); }
      .blw .side .f { display: grid; gap: var(--cw-space-1); font-size: var(--cw-text-sm); }
      .blw .side input:not([type=checkbox]), .blw .side select { width: 100%; min-height: 36px; box-sizing: border-box; font-size: var(--cw-text-sm); }
      .blw .side select { appearance: none; padding-right: 30px; text-overflow: ellipsis; background-repeat: no-repeat; background-size: 5px 5px; background-position: right 16px center, right 11px center;
        background-image: linear-gradient(45deg, transparent 50%, var(--cw-muted) 50%), linear-gradient(135deg, var(--cw-muted) 50%, transparent 50%); }
      .blw .side .cover { position: relative; aspect-ratio: 16 / 9; border-radius: var(--cw-radius); overflow: hidden; background: var(--cw-hover); }
      .blw .side .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .blw .side .add { display: grid; justify-items: center; align-content: center; gap: var(--cw-space-1); min-height: 104px; border: 1px dashed var(--cw-line); border-radius: var(--cw-radius); color: var(--cw-muted); font-size: var(--cw-text-sm); cursor: pointer; }
      .blw .side .add:hover, .blw .side .add:focus-within { background: var(--cw-hover); color: var(--cw-fg); }
      .blw .side .two { display: flex; gap: var(--cw-space-2); }
      .blw .side .two > * { flex: 1; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; }
      .blw .side [hidden], .blw .bar [hidden] { display: none; }
      @media (max-width: 900px) {
        .blw { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; height: auto; }
        .blw > .os { grid-row: auto; min-height: 80vh; }
        .blw .side { border-left: 0; border-top: 1px solid var(--cw-line); overflow: visible; }
        .blw .bar { order: 1; position: sticky; bottom: 0; z-index: 3; border-left: 0; border-bottom: 0; border-top: 1px solid var(--cw-line); padding: var(--cw-space-2) var(--cw-space-3); }
        .blw .bar h3, .blw .bar .s { display: none; }
        .blw .bar .options { display: block; }
      }
  }`;
  document.head.append(css);

  const blogOf = it => (it?.meta?.blog && typeof it.meta.blog === "object" ? it.meta.blog : {});
  const local = t => new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString().slice(0, 16);

  // ITS TITLE, written at the head of the page, in as many lines as it takes (1-2: in the bar alone, small, it read as the
  // page's name and nobody found it). The bar's name says the same: either one written changes both.
  function titleField(title, { changed, enter }) {
    const t = h("textarea", { name: "title", rows: 1, maxLength: 300, placeholder: "Title", ariaLabel: "Title", value: title });
    const el = h("div", { className: "titled" }, t);
    const fit = () => ((t.style.height = "auto"), (t.style.height = `${t.scrollHeight + 1}px`));
    t.addEventListener("input", () => {
      if (/\n/.test(t.value)) t.value = t.value.replace(/\s*\n\s*/g, " "); // (pasted in several lines: one title)
      fit();
      changed(t.value);
    });
    t.addEventListener("keydown", e => e.key === "Enter" && !e.isComposing && (e.preventDefault(), enter()));
    new ResizeObserver(fit).observe(el); // (its lines, as wide as the page is now)
    return { el, value: () => t.value, set: v => ((t.value = v), fit()), focus: () => t.focus() };
  }

  async function open({ root, sp, it = null, draftRef = null, editRef = null, front, go, stay, pageOf, home }) {
    const b = blogOf(it);
    // Its FILES: kept as private as a draft is (its space's, or yours); made public with what is published public.
    // (A published article's: where it is, `items.placeOf`; a draft's: where it will be, never public before it is —
    // `items.uploadPlace` by its audience, "Anyone" read as its members' or yours until published.)
    const placed = editRef && it ? await ctx.optional("blog: placeOf", items.placeOf(it), () => null) : null;
    let who = null;
    const draftAudience = () => { const a = who?.value?.() ?? (sp ? "members" : "private"); return a === "public" ? (sp ? "members" : "private") : a; };
    const put = placed ? { space: placed.place, public: () => placed.public } : { space: sp, audience: draftAudience, open: () => who?.value?.() === "public" }; // (`open`: once published)
    const pick = attachments.picker({ ...put, from: { app: "blog" }, media: true, publish: true });
    if (it) pick.preset(it.files ?? [], placed ? placed.public : b.audience === "public");
    // (A picture chosen AS THE COVER is the article's own file: no item of its own, and never put in the text.)
    const coverPick = attachments.picker({ ...put, from: { app: "blog" }, media: true });
    const files = () => [...pick.files(), ...coverPick.files()];
    const all = () => [...pick.all(), ...coverPick.all()];
    const sure = async at => (await pick.sure(at)) && coverPick.sure(at); // (a draft's too: it may be published from Manage)
    const sending = () => pick.busy() || coverPick.busy();

    // THE EDITOR. Unchanged, its text goes back as it was (never rewritten by being opened).
    const was = it?.body ?? "";
    let rewritten = false; // its text, by this editor (from then on the editor's is the text)
    let shell = null;
    const touch = () => shell?.status("Not saved yet");
    let textSaid = () => {}; // (its text changed: the tags it says, shown — `tagFields`)
    const typed = () => ((rewritten = true), touch(), textSaid());
    // (A picture or an embedded item shows under its line — one element each — the same one twice, two — kept while the page is drawn again.)
    const shown = new Map();
    const embed = (md, nth = 0) => {
      const as = `${nth} ${md}`;
      const x = card.read(md);
      if (!x || (x.file && !all().some(f => markdown.keyOf(f) === x.file))) return null;
      if (!shown.has(as)) {
        const what = markdown.render(md, all());
        // (Pressed, it is what is being written: how it goes in, not opened or played.)
        what.addEventListener("click", e => (e.preventDefault(), e.stopPropagation(), mdEditor.choose(what, md, all, to => (ed.swap(what, to), touch()))), true);
        shown.set(as, what);
      }
      return shown.get(as);
    };
    const ed = docEditor.create({ ...docEditor.toDoc(was), without: ["underline"], embed, placeholder: "Write your article…", label: "Your article", onSplice: typed, onMark: typed });
    const body = () => (rewritten ? docEditor.toMarkdown(ed.value()) : was);
    const insert = mdEditor.inserter({ pick, put: md => ed.insert(md), text: body });

    // ITS CATEGORY (its blog's: each a tag) and its other TAGS.
    const cats = front?.categories ?? [];
    const has = it ? items.tagsOf(it) : [];
    const inCat = cats.find(c => has.includes(c.tag)) ?? null;
    const catSel = cats.length ? h("select", { name: "category", onchange: touch }, h("option", { value: "", textContent: "No category" }), ...cats.map(c => h("option", { value: c.tag, textContent: c.name, selected: c === inCat }))) : null;
    const tg = publisher.tagFields(has.filter(t => !cats.some(c => c.tag === t)), { text: body, space: sp?.id ?? null });
    tg.el.addEventListener("input", touch);
    textSaid = tg.look;
    Object.assign(tg.el.querySelector("[name=tags]"), { placeholder: "cooking, travel" });
    const tags = () => [...new Set([...(catSel?.value ? [catSel.value] : []), ...tg.value()])];

    // ITS COVER: one of its images (none chosen: its first image not in its text), shown as it will be.
    const coverSel = h("select", { name: "cover" });
    const coverBox = h("div", { className: "cover", hidden: true });
    let chosen = it?.meta?.cover ?? "";
    const covers = () => {
      const imgs = files().filter(f => markdown.kindOf(f) === "image");
      if (chosen && !imgs.some(f => markdown.keyOf(f) === chosen) && !sending()) chosen = "";
      coverSel.replaceChildren(h("option", { value: "", textContent: imgs.length ? "Chosen for you" : "No pictures yet" }), ...imgs.map(f => h("option", { value: markdown.keyOf(f), textContent: f.name ?? "Picture", selected: markdown.keyOf(f) === chosen })));
      const md = body();
      const f = press.coverOf({ files: imgs, meta: { cover: chosen || null } }, { kindOf: markdown.kindOf, keyOf: markdown.keyOf, inlined: markdown.inlined(md) });
      const src = f?.preview ?? (f?.inline ? `data:${f.type};base64,${f.inline}` : null);
      coverBox.hidden = !src;
      coverBox.replaceChildren(...(src ? [h("img", { src, alt: "" })] : []));
      // (No picture: one place to add it. One there: changed or taken off; chosen among the article's own, if it has any.)
      coverAdd.hidden = !!src;
      coverDo.hidden = !src;
      coverOff.hidden = !chosen;
      coverOf.hidden = !imgs.length;
    };
    const setCover = ([f]) => (coverPick.clear(), coverPick.addFiles([f]), touch());
    const coverAdd = attachments.fileButton(h("span", { className: "s", textContent: "Add a cover picture" }), { accept: "image/*", onFiles: setCover });
    coverAdd.classList.add("add");
    coverAdd.prepend(theme.icon("plus"));
    const coverNew = attachments.fileButton("Change", { accept: "image/*", onFiles: setCover });
    coverNew.classList.add("cw-btn");
    const coverOff = h("button", { type: "button", className: "cw-btn", textContent: "Take off", onclick: () => ((chosen = ""), coverPick.clear(), covers(), touch()) });
    const coverDo = h("div", { className: "two" }, coverNew, coverOff);
    const coverOf = h("label", { className: "f" }, "From this article's pictures", coverSel);
    coverSel.onchange = () => ((chosen = coverSel.value), covers(), touch());
    covers();
    // FILES on their way into the text, and those an earlier version has under it.
    const filesBox = h("section", { hidden: true }, h("h3", { textContent: "Files" }), pick.chips);
    const filed = () => (filesBox.hidden = !pick.chips.childElementCount);
    filed();
    pick.onChange(() => (filed(), covers(), touch()));
    coverPick.onReady(ref => ((chosen = markdown.keyOf(ref)), covers(), touch()));

    // WHOM IT IS FOR (`audience`, the one choice), once published — a published article keeps its own.
    who = editRef ? null : await audience.picker({ space: sp, kind: "post", initial: b.audience ?? null, level: b.level ?? "", write: b.write ?? null });
    const when = h("input", { type: "datetime-local", ariaLabel: "Publish at", value: Number.isFinite(b.due) ? local(b.due) : "" });
    // WHEN: now, or at a time chosen — the one button then schedules it.
    const whenSel = h("select", { name: "when" }, h("option", { value: "", textContent: "Now" }), h("option", { value: "later", textContent: "At a time you choose", selected: !!when.value }));
    const whenNote = h("p", { className: "s", textContent: "It goes out at that time if Craftworks is open on one of your devices, or else the next time you open it." });
    const review = sp && !editRef ? await press.needsReview(sp) : false;
    const said = h("p", { className: "said", role: "alert" });
    const btn = (textContent, primary = false) => h("button", { type: "button", className: `cw-btn${primary ? " primary" : ""}`, textContent });
    const save = btn("Save draft");
    const schedule = btn("Schedule", true);
    const publish = btn(editRef ? "Update" : review ? "Send to editors" : "Publish", true);
    const timed = () => {
      const later = !!whenSel.value && !editRef;
      when.hidden = whenNote.hidden = schedule.hidden = !later;
      publish.hidden = later;
    };
    whenSel.onchange = () => (timed(), touch());
    timed();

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
    const fields = () => ({ title: title(), body: body(), files: light(files()), tags: tags(), cover: files().some(f => markdown.keyOf(f) === chosen) ? chosen : null });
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
      button.onclick = () => ctx.background("blog: act", sure(button).then(yes => yes && act()));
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

    const head = titleField(it && it.title !== "Untitled draft" ? (it.title ?? "") : "", { changed: v => (shell.title(v), touch()), enter: () => ed.focus() });
    shell = shells.create({
      app: { name: "Blog", icon: "✍️", home },
      title: head.value(),
      onRename: touch,
      actions: null,
      file: [{ label: "New article", run: () => go(`${home}/write`) }, { label: "Your posts", run: () => go(`${home}/manage`) }],
      menus: ed.menus,
      tools: [...ed.tools, [insert]],
      edit: { undo: ed.undo, redo: ed.redo },
      canvas: h("div", {}, head.el, ed.canvas),
    });
    const name = shell.el.querySelector("input.name");
    Object.assign(name, { placeholder: "Title", maxLength: 300, ariaLabel: "Title" });
    name.addEventListener("input", () => (head.set(name.value), touch()));
    name.addEventListener("blur", () => head.set(name.value)); // (one left empty is put back: `office-shell`)
    shell.status(it ? (editRef ? "Published" : "saved") : "");

    const at = sp ? sp.name : "your blog";
    const where = editRef ? `On ${at}` : review ? `For ${at}. Its editors approve it before anyone else sees it.` : `On ${at}`;
    const side = h(
      "aside",
      { className: "side", ariaLabel: "Publishing" },
      editRef ? null : h("section", {}, h("label", { className: "f" }, "When", whenSel), when, whenNote),
      h("section", {}, catSel ? h("label", { className: "f" }, "Category", catSel) : null, h("div", { className: "f" }, h("span", { textContent: "Tags" }), tg.el)),
      h("section", {}, h("h3", { textContent: "Cover" }), coverBox, coverAdd, coverDo, coverOf),
      filesBox,
    );
    const options = h("button", { type: "button", className: "cw-btn options", textContent: "Options", onclick: () => side.scrollIntoView({ behavior: "smooth", block: "start" }) });
    const bar = h(
      "div",
      { className: "bar" },
      h("h3", { textContent: editRef ? "Published article" : review ? "Send to the editors" : "Publish" }),
      h("p", { className: "s", textContent: where }),
      said,
      who?.more ?? null,
      who?.seen ?? null,
      h("div", { className: "do" }, options, editRef ? h("a", { className: "cw-btn", href: pageOf(it), textContent: "Cancel" }) : save, schedule, publish),
    );
    root.replaceChildren(h("div", { className: "blw" }, shell.el, bar, side));
    (it ? ed : head).focus();
  }
  return { open };
}
