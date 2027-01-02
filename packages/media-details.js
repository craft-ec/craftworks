// MEDIA DETAILS, a component: what a song, a film, a picture or a book IS — its title, cover, kind, artist, album, number,
// year, genre, tags — corrected by who uploaded it, one or many at once (what the library's pages are made of:
// `media-catalog`). Many: a field left as it is changes nothing; what differs from one to the next (a number) is not asked.
//
//   const D = await ctx.require("media-details");
//   if (await D.edit(items)) redraw();          // the sheet; true once saved
//   host.append(await D.form(items, { saved, cancel, also }))   // the same form on a page (Studio); `also` { el, seen (beside Save), run(ref) }:
//                                               // more of the page's own, saved with it; saved(ref): done
//   … { apply(refs, change, told) }             // who writes them (`bulk`, in the page: a frame's click is 16 writes)
//   await D.change(ref, change)                 // one of one's own changed: { title, body, kind, set: { field: value }, tags,
//                                               // addTags, rating (null: none), cover, write } — only what is given
//   D.offered(input, "genre", "audio")          // an input with its field's usual answers offered (`kinds.choices`)
export async function start(ctx) {
  const [kinds, items, catalog, theme, space, rating] = await Promise.all(["kinds", "items", "media-catalog", "theme", "space", "rating"].map(n => ctx.require(n)));
  const { h, blank } = theme;
  const style = h("style", { textContent: `@layer components {
    .cw-mdet { width: min(620px, calc(100vw - 24px)); max-height: calc(100dvh - 40px); box-sizing: border-box; overflow: auto; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); color: var(--cw-fg); padding: var(--cw-space-5); }
    .cw-mdet::backdrop { background: var(--cw-scrim); }
    .cw-mdet h2 { margin: 0; overflow-wrap: anywhere; }
    .cw-mdf { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); }
    .cw-mdf p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-mdf p.said { color: var(--cw-danger); }
    .cw-mdf .cover { display: flex; align-items: center; gap: var(--cw-space-3); }
    .cw-mdf .cover > .pic { flex: none; display: grid; place-items: center; width: 96px; height: 96px; overflow: hidden; border-radius: var(--cw-radius-sm); background: var(--cw-accent-soft); }
    .cw-mdf .cover > .pic.video { width: 160px; height: 90px; }
    .cw-mdf .cover > .pic.book { width: 72px; height: 108px; }
    .cw-mdf .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .cw-mdf .cover input { position: absolute; width: 1px; height: 1px; padding: 0; opacity: 0; }
    .cw-mdf .cover label { position: relative; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
    .cw-mdf .cover label:focus-within { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
    .cw-mdf label.f, .cw-mdf .two > label { display: grid; gap: 6px; font-size: var(--cw-text-sm); font-weight: 600; min-width: 0; }
    .cw-mdf .tags { display: grid; gap: 6px; } .cw-mdf .tags > b { font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-mdf :is(:is(label.f, .two > label) > :is(input, select, textarea), .tags [name="tags"]) { font: inherit; font-weight: 400; width: 100%; box-sizing: border-box; padding: 9px 12px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); background: var(--cw-bg); color: var(--cw-fg); }
    .cw-mdf .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: var(--cw-space-3); }
    .cw-mdf .foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2); }
}` });
  document.head.append(style);

  // (One list of a field's answers a page, whichever inputs offer it.)
  const lists = new Map();
  function offered(input, field, domain) {
    const all = kinds.choices(field, domain);
    if (!all.length) return input;
    const id = `cw-offered-${field}-${domain}`;
    if (!lists.get(id)?.isConnected) lists.set(id, h("datalist", { id }, ...all.map(value => h("option", { value })))), document.head.append(lists.get(id));
    input.setAttribute("list", id);
    return input;
  }

  // WHAT A FIELD SAYS NOW: its author's word, else its file's tag.
  const tagsOf = it => it.files?.find(f => f?.tags)?.tags ?? {};
  const now = (it, kind, f) => String(it.meta?.[f] ?? tagsOf(it)[catalog.tagFor(kind, f)] ?? "");
  const SAME = Symbol("differs");
  const common = vs => (vs.every(v => v === vs[0]) ? vs[0] : SAME);

  const ones = { audio: "tracks", video: "videos", image: "images", book: "books" };
  const shownFile = it => it.files?.find(f => f?.duration || f?.preview) ?? it.files?.[0] ?? null;

  // ONE CHANGED, from what it is NOW (12-27: a list's own copy may be cut short — `yours` —, and saved as it stood it
  // would have cut the item too).
  async function change(ref, c) {
    const it = await items.get(ref, { outside: await items.outsideOf(ref) });
    if (!it) throw new Error("It is not here: removed, or not found yet.");
    if (it.by !== (await space.me())) throw new Error("Only who uploaded it changes it.");
    const kind = c.kind || it.kind;
    const meta = c.write === undefined ? { ...(it.meta ?? {}) } : (await ctx.require("audience")).rewrite(it.meta, c.write);
    for (const [f, v] of Object.entries(c.set ?? {}))
      if (v) meta[f] = v;
      // (Emptied: said so where its file's tag would speak again.)
      else if (tagsOf(it)[catalog.tagFor(kind, f)] != null) meta[f] = "";
      else delete meta[f];
    if (c.tags) meta.tags = c.tags;
    if (c.addTags?.length) meta.tags = [...new Set([...items.tagsOf(it), ...c.addTags])];
    if (c.rating !== undefined) meta.tags = kinds.rated(c.rating, kinds.wordTags(meta.tags));
    const main = shownFile(it);
    const files = c.cover && main ? it.files.map(f => (f === main ? { ...f, preview: c.cover } : f)) : null;
    await items.editItem(it.ref, c.body ?? it.body ?? "", { meta, ...(files ? { files } : {}), ...(c.title ? { title: c.title } : {}), ...(kind !== it.kind ? { kind } : {}) });
    return it.ref;
  }

  // THE FORM. `list`: one, or several of ONE domain.
  async function form(list, { saved = () => {}, cancel = null, also = null, apply = null } = {}) {
    const many = list.length > 1;
    const one = many ? null : list[0].cut ? ((await items.get(list[0].ref)) ?? list[0]) : list[0];
    if (one) list = [one];
    const domain = kinds.domain(list[0].kind);
    const ks = kinds.inDomain(domain);
    const kind0 = common(list.map(i => i.kind));
    // (Plain "Audio" whose file says it is a song: offered as one.)
    const guess = kind0 === domain && domain === "audio" ? common(list.map(i => catalog.kindOf(tagsOf(i)))) : null;
    const kindSel = h("select", { name: "kind" }, kind0 === SAME ? h("option", { value: "", textContent: "Leave as they are", selected: true }) : null, ...ks.map(k => h("option", { value: k, textContent: kinds.of(k).label, selected: k === (typeof guess === "string" ? guess : kind0) })));
    const title = many ? null : h("input", { name: "title", value: one.title ?? "", required: true, maxLength: 300, autocomplete: "off" });
    const body = many ? null : h("textarea", { name: "body", rows: 4, value: one.body ?? "" });
    const held = new Map();
    const two = h("div", { className: "two" });
    const fieldsOf = k => (k ? kinds.of(k).fields : [...new Set(list.flatMap(i => kinds.of(i.kind)?.fields ?? []))]).filter(f => !many || !kinds.oneEach(f));
    const inputOf = f => {
      if (held.has(f)) return held.get(f);
      const v = common(list.map(i => now(i, kindSel.value || i.kind, f)));
      const i = h("input", { name: `meta.${f}`, value: v === SAME ? "" : v, placeholder: v === SAME ? "Different for each" : "", autocomplete: "off", ...(kinds.numeric(f) ? { inputMode: "numeric" } : {}) });
      i.was = i.value;
      held.set(f, i);
      return i;
    };
    const draw = () => ((two.hidden = !fieldsOf(kindSel.value).length), two.replaceChildren(...fieldsOf(kindSel.value).map(f => h("label", {}, kinds.fieldLabel(f), offered(inputOf(f), f, domain)))));
    kindSel.onchange = draw;
    draw();
    const said = h("p", { className: "said", role: "alert", hidden: true });
    // ITS COVER, another chosen (a picture is its own).
    let cover = null;
    const pic = h("span", { className: `pic ${domain}` });
    const pictured = () => { const src = cover ?? shownFile(one)?.preview; pic.replaceChildren(src ? h("img", { src, alt: "" }) : blank(domain)); };
    const coverBox = many || domain === "image" || !one.files?.length ? null : h("div", { className: "cover" }, pic, h("label", { className: "cw-btn" }, h("input", { type: "file", name: "cover", accept: "image/*", onchange: async e => {
      const c = e.target.files[0];
      const t = c && (await (await ctx.require("image-studio")).thumbnail(c));
      if (c && !t) return void ((said.textContent = `${c.name} could not be used as a cover. Try another image.`), (said.hidden = false));
      if (t) (said.hidden = true), (cover = t), pictured(), from?.add(t, t);
    } }), theme.icon("image"), domain === "video" ? "Upload your own" : "Change cover"));
    if (coverBox) pictured();
    // …A VIDEO's, from its own pictures too (`cover-picker`).
    const covers = coverBox && domain === "video" ? await ctx.require("cover-picker") : null;
    const from = covers?.field({ read: () => covers.ofVideo(shownFile(one)), pick: c => ((cover = c), pictured()) });
    if (from && shownFile(one)?.preview) from.add(shownFile(one).preview, null);
    // ITS TAGS (the one pair of fields: `publisher.tagFields`); for many, some added to each one's own.
    const tg = many ? null : (await ctx.require("publisher")).tagFields(items.tagsOf(one), { text: () => body.value, domain, fold: false });
    if (tg) body.addEventListener("input", tg.look);
    const add = many ? h("input", { name: "addTags", placeholder: "cooking, travel", autocomplete: "off" }) : null;
    const theirs = many ? common(list.map(i => kinds.ratingOf(i))) : null;
    const rated = many ? rating.picker(theirs === SAME ? { value: undefined, leave: true } : { value: theirs }) : null;
    const save = h("button", { type: "submit", className: "cw-btn primary", textContent: "Save" });
    const left = new Set(list.map(i => i.ref));
    const each = async (refs, c, told) => { for (const ref of refs) await change(ref, c), told(ref); };
    const run = theme.action(save, async () => {
      await from?.settled();
      const set = {};
      for (const f of fieldsOf(kindSel.value)) {
        const i = inputOf(f);
        const v = i.value.trim();
        if (!many || v !== i.was) set[f] = v;
      }
      const c = { kind: kindSel.value || null, set, ...(many ? { addTags: items.normalTags(add.value), ...(rated.value() === theirs ? {} : { rating: rated.value() }) } : { title: title.value.trim(), body: body.value.trim(), tags: tg.value(), cover }) };
      // (One saved is not written again: a second try goes on from the one that was not.)
      await (apply ?? each)([...left], c, ref => left.delete(ref));
      return also ? also.run(one.ref) : one?.ref;
    }, { busy: "Saving…", done: "Saved ✓" });
    const f = h("form", { className: "cw-mdf" },
      many ? h("p", { textContent: "What you fill in is set on all of them. The rest stays as it is." }) : null,
      title ? h("label", { className: "f" }, "Title", title) : null,
      coverBox,
      from?.el ?? null,
      body ? h("label", { className: "f" }, "Description", body) : null,
      ks.length > 1 ? h("label", { className: "f" }, "What it is", kindSel) : null,
      two,
      many ? h("label", { className: "f" }, "Add tags", add) : h("div", { className: "tags" }, h("b", { textContent: "Tags" }), tg.el),
      many ? h("div", { className: "tags" }, h("b", { textContent: "Content rating" }), rated.el) : null,
      also?.el ?? null,
      said,
      h("div", { className: "foot" }, also?.seen ?? null, save, cancel ? h("button", { type: "button", className: "cw-btn", textContent: "Cancel", onclick: () => cancel(left.size < list.length) }) : null),
    );
    f.onsubmit = e => {
      e.preventDefault();
      said.hidden = true;
      run().then(saved, err => ((said.textContent = ctx.say(err)), (said.hidden = false)));
    };
    return f;
  }

  async function edit(list, o = {}) {
    const box = h("dialog", { className: "cw-mdet" });
    return new Promise((done, no) => {
      const end = v => (box.close(), box.remove(), done(v));
      box.addEventListener("cancel", e => (e.preventDefault(), end(false)));
      form(list, { ...o, saved: () => end(true), cancel: end }).then(f => {
        box.append(h("h2", { textContent: list.length > 1 ? `Edit ${list.length} ${ones[kinds.domain(list[0].kind)] ?? "items"}` : "Edit details", style: "margin-bottom:var(--cw-space-4)" }), f);
        document.body.append(box);
        box.showModal();
      }, no);
    });
  }
  return { edit, form, change, offered };
}
