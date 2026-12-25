// MEDIA DETAILS, a component: what a song, a podcast, a film or a show IS — its kind, artist, album, number, year, genre
// — corrected by who uploaded it, one or many at once (what the library's pages are made of: `media-catalog`). Many: a
// field left as it is changes nothing; what differs from one to the next (a number) is not asked.
//
//   const D = await ctx.require("media-details");
//   if (await D.edit(items)) redraw();          // the sheet; true once saved
//   D.offered(input, "genre", "audio")          // an input with its field's usual answers offered (`kinds.choices`)
export async function start(ctx) {
  const [kinds, items, catalog, theme] = await Promise.all(["kinds", "items", "media-catalog", "theme"].map(n => ctx.require(n)));
  const { h } = theme;
  const style = h("style", { textContent: `@layer components {
    .cw-mdet { width: min(620px, calc(100vw - 24px)); max-height: calc(100dvh - 40px); box-sizing: border-box; overflow: auto; border: 1px solid var(--cw-line); border-radius: 18px; background: var(--cw-surface); color: var(--cw-fg); padding: var(--cw-space-5); }
    .cw-mdet::backdrop { background: var(--cw-scrim); }
    .cw-mdet form { display: grid; gap: var(--cw-space-4); }
    .cw-mdet h2 { margin: 0; overflow-wrap: anywhere; }
    .cw-mdet p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-mdet p.said { color: var(--cw-danger); }
    .cw-mdet label { display: grid; gap: 6px; font-size: var(--cw-text-sm); font-weight: 600; min-width: 0; }
    .cw-mdet :is(input, select, textarea) { font: inherit; font-weight: 400; width: 100%; box-sizing: border-box; padding: 9px 12px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); background: var(--cw-bg); color: var(--cw-fg); }
    .cw-mdet .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: var(--cw-space-3); }
    .cw-mdet .foot { display: flex; gap: var(--cw-space-2); justify-content: flex-end; }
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

  function edit(list) {
    const many = list.length > 1;
    const domain = kinds.domain(list[0].kind);
    const ks = kinds.inDomain(domain);
    return new Promise(done => {
      const box = h("dialog", { className: "cw-mdet" });
      const end = v => (box.close(), box.remove(), done(v));
      box.addEventListener("cancel", e => (e.preventDefault(), end(false)));
      const kind0 = common(list.map(i => i.kind));
      // (Plain "Audio" whose file says it is a song: offered as one.)
      const guess = kind0 === domain && domain === "audio" ? common(list.map(i => catalog.kindOf(tagsOf(i)))) : null;
      const kindSel = h("select", { name: "kind" }, kind0 === SAME ? h("option", { value: "", textContent: "Leave as they are", selected: true }) : null, ...ks.map(k => h("option", { value: k, textContent: kinds.of(k).label, selected: k === (typeof guess === "string" ? guess : kind0) })));
      const title = many ? null : h("input", { name: "title", value: list[0].title ?? "", required: true, maxLength: 300, autocomplete: "off" });
      const body = many ? null : h("textarea", { name: "body", rows: 3, value: list[0].body ?? "" });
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
      const draw = () => two.replaceChildren(...fieldsOf(kindSel.value).map(f => h("label", {}, kinds.fieldLabel(f), offered(inputOf(f), f, domain))));
      kindSel.onchange = draw;
      draw();
      const said = h("p", { className: "said", role: "alert", hidden: true });
      const save = h("button", { type: "submit", className: "cw-btn primary", textContent: "Save" });
      const left = new Set(list);
      const run = theme.action(save, async () => {
        for (const it of [...left]) {
          const kind = kindSel.value || it.kind;
          const meta = { ...(it.meta ?? {}) };
          for (const f of fieldsOf(kindSel.value)) {
            const i = inputOf(f);
            const v = i.value.trim();
            if (many && v === i.was) continue;
            if (v) meta[f] = v;
            // (Emptied: said so where its file's tag would speak again.)
            else if (tagsOf(it)[catalog.tagFor(kind, f)] != null) meta[f] = "";
            else delete meta[f];
          }
          await items.editItem(it.ref, body ? body.value.trim() : (it.body ?? ""), { meta, ...(title ? { title: title.value.trim() } : {}), ...(kind !== it.kind ? { kind } : {}) });
          left.delete(it); // (Saved: a second try goes on from the one that was not.)
        }
      }, { busy: "Saving…", done: "Saved ✓" });
      const form = h("form", {},
        h("h2", { textContent: many ? `Edit ${list.length} ${domain === "audio" ? "tracks" : "videos"}` : "Edit details" }),
        many ? h("p", { textContent: "What you fill in is set on all of them. The rest stays as it is." }) : null,
        title ? h("label", {}, "Title", title) : null,
        h("label", {}, "What it is", kindSel),
        two,
        body ? h("label", {}, "Description", body) : null,
        said,
        h("div", { className: "foot" }, h("button", { type: "button", className: "cw-btn", textContent: "Cancel", onclick: () => end(left.size < list.length) }), save),
      );
      form.onsubmit = e => {
        e.preventDefault();
        said.hidden = true;
        run().then(() => end(true), err => ((said.textContent = ctx.say(err)), (said.hidden = false)));
      };
      box.append(form);
      document.body.append(box);
      box.showModal();
    });
  }
  return { edit, offered };
}
