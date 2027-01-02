// DRIVE, an app (`#/drive`: your files; `#/s/<space>/drive`: a space's): every file uploaded — attached to a message, a
// post, a comment, a mail, in any space, or uploaded here — listed once, in FOLDERS (`#/drive/f/<path>`). Upload (📤, into the folder open), New
// folder, open (an image or a video full, anything else downloaded), Move, Remove from Drive. Images show by their
// thumbnail. The files are `files`' (sealed, coded); the catalogue is `drive-store`'s. A PRIVATE page.
// SENT in a chat, a mail, a comment (no page of its own): said, and taken off this list (it stays where it was sent).
const sentOf = (r, { h, theme, forget }) => [
  h("span", { textContent: r.where }),
  h("button", {
    type: "button",
    className: "dv-off",
    textContent: "Remove from Drive",
    onclick: async e => {
      e.stopPropagation();
      if (await theme.ask(e.currentTarget, { text: `Take “${r.ref.name}” off this list? It stays ${r.from.app === "builder" ? "in your website" : "where you sent it"}.`, ok: "Remove" })) await forget();
    },
  }),
];
export async function mount(ctx, el) {
  const [drive, space, attachments, theme, kinds] = await Promise.all(["drive-store", "space", "attachments", "theme", "kinds"].map(n => ctx.require(n)));
  el.innerHTML = `
    <style>@layer apps {
      .dv { display: grid; gap: var(--cw-space-3); padding: var(--cw-space-3) var(--cw-gutter); }
      .dv.over::after { content: "Drop to upload here"; position: absolute; inset: var(--cw-space-2); z-index: 8; display: grid; place-items: center; border: 2px dashed var(--cw-accent); border-radius: var(--cw-radius); background: var(--cw-accent-soft); color: var(--cw-accent); font-size: var(--cw-text-xl); font-weight: 650; }
      .dv { position: relative; min-height: 100%; box-sizing: border-box; align-content: start; }
      .dv h1 a { color: inherit; text-decoration: none; }
      .dv h1 a:not(:last-child) { color: var(--cw-muted); font-weight: 500; }
      .dv h1 a:hover { text-decoration: underline; }
      .dv h1 i { color: var(--cw-muted); font-style: normal; font-weight: 400; margin: 0 .35em; }
      .dv .crumbs { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
      .dv-who { border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-bg); color: var(--cw-fg); width: min(520px, calc(100vw - 32px)); box-sizing: border-box; }
      .dv-who form { display: grid; gap: var(--cw-space-3); }
      .dv-who h3 { margin: 0; overflow-wrap: anywhere; }
      .dv-who .row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2); }
      .dv select { font: inherit; padding: 5px 8px; border-radius: var(--cw-radius-sm); max-width: 260px; }
      .dv h2 { font-size: var(--cw-text-sm); color: var(--cw-muted); margin: var(--cw-space-3) 0 var(--cw-space-2); }
      .dv .folders { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: var(--cw-space-2); }
      .dv .folders a { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-radius: var(--cw-radius); background: var(--cw-surface-2); color: inherit; text-decoration: none; font-weight: 550; min-width: 0; }
      .dv .folders a:hover { background: var(--cw-accent-soft); }
      .dv .folders .cw-i { color: var(--cw-accent); font-size: var(--cw-text-lg); }
      .dv .folders span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dv .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: var(--cw-space-3); }
      @media (max-width: 640px) { .dv .grid, .dv .folders { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--cw-space-2); } }
      .dv .dv-off { display: block; border: 0; background: none; padding: 6px 0 0; font: inherit; color: var(--cw-accent); cursor: pointer; }
      .dv .dv-off:hover { text-decoration: underline; }
      .dv .ups { display: grid; gap: 4px; font-size: var(--cw-text-sm); color: var(--cw-muted); }
      .dv .none { color: var(--cw-muted); text-align: center; padding: var(--cw-space-5); }
      .dv .fades { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
      .dv .said { color: var(--cw-danger); font-size: var(--cw-text-sm); margin: 0; }
      .dv-ask { border: 0; border-radius: var(--cw-radius); padding: var(--cw-space-4); width: min(360px, calc(100vw - 32px)); box-shadow: var(--cw-shadow-lg);
        background: var(--cw-surface); color: var(--cw-fg); }
      .dv-ask h3 { margin: 0 0 var(--cw-space-2); }
      .dv-ask input { width: 100%; box-sizing: border-box; font: inherit; padding: 6px 8px; border-radius: var(--cw-radius-sm); margin-bottom: var(--cw-space-3); }
      .dv-ask .row { display: flex; justify-content: flex-end; gap: var(--cw-space-2); }
    }</style>
    <div class="dv"></div>`;
  const root = el.querySelector(".dv");
  const { h, icon, head, row: line } = await ctx.require("theme");
  // Where Drive is: yours, or the space open; and the folder (`f/<path>`).
  // WHERE (`where`: yours, a space's, a person's, Discover — the last two read only).
  const where = await ctx.require("where");
  const place = await where.of({ kind: "file", kinds: kinds.inDomain("file"), app: "drive" });
  const sp = place.space;
  const them = place.person;
  const others = place.others;
  const discover = place.discover;
  const opts = { discover, person: them };
  const base = () => place.base;
  // (Lists of anyone's files, not folders: Saved, Shared, Following, Friends.)
  const listed_ = place.saved || place.shared || place.following || place.friends;
  const folder = () => (listed_ ? "/" : `/${decodeURIComponent(place.sub.replace(/^f\/?/, ""))}`.replace(/\/+$/, "") || "/");
  const hrefOf = f => (f === "/" ? base() : `${base()}/f/${f.slice(1).split("/").map(encodeURIComponent).join("/")}`);
  const said = h("p", { className: "said", hidden: true });
  // ASK for a name or a path, in the app (not the browser's prompt): the text, or null.
  const ask = (title, value = "") =>
    new Promise(resolve => {
      const input = h("input", { value, autocomplete: "off", required: true, ariaLabel: title });
      const f = h("form", { method: "dialog" }, h("h3", { textContent: title }), input, h("div", { className: "row" }, h("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }), h("button", { className: "go", textContent: "OK" })));
      const d = h("dialog", { className: "dv-ask" }, f);
      f.onsubmit = e => (e.preventDefault(), (d.returnValue = "ok"), d.close());
      d.addEventListener("close", () => (resolve(d.returnValue === "ok" ? input.value.trim() || null : null), d.remove()));
      document.body.append(d);
      d.showModal();
      input.select();
    });
  const fail = e => ((said.textContent = ctx.say(e)), (said.hidden = false));
  const ups = h("div", { className: "ups" });
  // WHO SEES IT: asked per upload — what is chosen is each file's own (an item's audience), never the page's. The one
  // picker (`audience`): yours start Only you, a space's its members.
  const audience = await ctx.require("audience");
  function askWho(list) {
    return new Promise(async resolve => {
      const who = await audience.picker({ space: sp, kind: "file" });
      const d = h("dialog", { className: "dv-who" });
      const go = h("button", { type: "submit", className: "go", textContent: "Upload" });
      const no = h("button", { type: "button", textContent: "Cancel", onclick: () => d.close() });
      const f = h("form", { method: "dialog" }, h("h3", { textContent: list.length === 1 ? list[0].name : `${list.length} files` }), who.more, h("div", { className: "row" }, who.seen, go, no));
      let chosen = null;
      f.onsubmit = e => ((e.preventDefault()), (chosen = { public: who.isPublic(), audience: who.value(), write: who.write() }), d.close());
      d.append(f);
      d.onclose = () => (d.remove(), resolve(chosen));
      document.body.append(d);
      d.showModal();
    });
  }

  // THE TABS (`where`'s, in every app's order): Your Drive · Saved · Discover · ＋ Upload (into the folder open; from
  // Saved or Discover: your Drive first).
  const input = h("input", { type: "file", multiple: true, hidden: true, onchange: () => (upload([...input.files]), (input.value = "")) });
  el.append(input);
  place.tabs([], { create: { label: "Upload", run: () => (place.others ? (location.hash = "#/drive") : input.click()) } });
  const directory = await ctx.require("directory");
  async function draw() {
    grid?.stop();
    grid = null;
    // A FILE's PAGE (`…/drive/p/<ref>`): the one item page — its preview, its comments — framed here.
    if (place.sub.startsWith("p/")) {
      const id = decodeURIComponent(place.sub.slice(2));
      // (An address from before 12-30, when one sent somewhere was given a page: no item has it.)
      if (id.startsWith("sent:")) return void (location.hash = base());
      const page = await (await ctx.require("item-page")).show(id, { app: "drive", back: base(), discover });
      // Drive's own, beside the page's action row: Open (show or download it) and, for one listed here, Move…
      const row = (await ctx.optional("drive: drive.list", drive.list(sp, opts), () => [])).find(r => r.id === id);
      const note = h("span", { className: "s" });
      const tools = row
        ? [
            h("button", { type: "button", className: "cw-btn", textContent: "Open", onclick: () => attachments.open(row.ref, note, id) }),
            row.readOnly
              ? null
              : h("button", {
                  type: "button",
                  className: "cw-btn",
                  textContent: "Move…",
                  onclick: async () => {
                    const to = await ask("Move to folder (e.g. /Photos)", row.folder);
                    if (to != null) await drive.move(sp, row.id, to).then(() => (location.hash = base()), fail);
                  },
                }),
            note,
          ]
        : [];
      return root.replaceChildren(h("nav", { className: "crumbs" }, theme.back(row ? hrefOf(row.folder) : base(), row && row.folder !== "/" ? row.folder.split("/").pop() : "Drive"), ...tools.filter(Boolean)), page);
    }
    const at = folder();
    // SAVED (and those of others): `where`'s — one folder.
    const savedRows = () => place.read().then(list => list.filter(it => it.files?.[0]).map(it => ({ id: it.ref, ref: it.files[0], at: it.at, folder: "/", by: it.by, readOnly: true, others: true })));
    // The path, each step a link.
    const crumbs = h("h1", {}, h("a", { href: hrefOf("/"), textContent: sp ? `${space.shown(sp)} Drive` : them ? `${directory.shown(them)}'s Drive` : place.title }));
    at.split("/").filter(Boolean).reduce((path, part) => {
      const p = `${path}/${part}`;
      crumbs.append(h("i", { textContent: "/" }), h("a", { href: hrefOf(p), textContent: part }));
      return p;
    }, "");
    const view = h("button", { type: "button", className: "cw-btn", onclick: () => ((asList = !asList), viewLabel(), grid?.refresh()) });
    const viewLabel = () => ((view.title = view.ariaLabel = asList ? "Show as a grid" : "Show as a list"), view.replaceChildren(icon(asList ? "grid" : "list")));
    viewLabel();
    const newFolder = others ? null : h("button", {
      type: "button",
      className: "cw-btn",
      onclick: async () => {
        const name = await ask("New folder");
        if (name) await drive.mkdir(sp, `${at === "/" ? "" : at}/${name}`).then(() => grid?.refresh(), fail);
      },
    }, icon("folder"), " New folder");
    const top = head("", { acts: [view, newFolder, others ? null : h("button", { type: "button", className: "cw-btn primary", onclick: () => input.click() }, icon("upload"), " Upload")].filter(Boolean) });
    top.querySelector("h1").replaceWith(crumbs);
    // THE FOLDER: a VIEW (`ctx.view` — loading, empty, redrawn when what it read changes: an upload here or on another
    // device, a folder made); the path and the tools drawn once.
    const host = h("div");
    root.replaceChildren(...[top, others ? null : h("p", { className: "fades" }, `${kinds.FADES} `, theme.relyOn()), ups, said, host].filter(Boolean));
    grid?.stop();
    grid = ctx.view(host, {
      read: async () => {
        const [rows, folders] = listed_ ? [await savedRows(), ["/"]] : await Promise.all([drive.list(sp, opts), drive.folders(sp, opts)]);
        return { asList, here: rows.filter(r => r.folder === at), subs: folders.filter(f => f !== at && f.startsWith(at === "/" ? "/" : `${at}/`) && !f.slice(at === "/" ? 1 : at.length + 1).includes("/")) };
      },
      empty: d => !d.here.length && !d.subs.length,
      draw: ({ here, subs }) =>
        h(
          "div",
          {},
          subs.length ? h("div", { className: "folders" }, ...subs.map(f => h("a", { href: hrefOf(f) }, icon("folder"), h("span", { textContent: f.slice(f.lastIndexOf("/") + 1) })))) : null,
          here.length && subs.length ? h("h2", { textContent: "Files" }) : null,
          here.length ? h("div", { className: asList ? "cw-rows" : "grid" }, ...here.map(asList ? listed : tile)) : null,
        ),
      looks: { empty: () => theme.state(others ? "No files here yet." : at === "/" ? "No files yet. Upload one, or drop it anywhere on this page." : "This folder is empty. Drop files here to add them.", { icon: at === "/" ? "drive" : "folder", act: others ? null : h("button", { type: "button", className: "cw-btn primary", onclick: () => input.click() }, icon("upload"), " Upload") }), loading: () => theme.loading("Opening Drive…") },
    });
  }
  let grid = null;
  let asList = false; // the same files as rows (name, size, when), for a long folder
  // DROPPED on the page: uploaded into the folder open (where files may be added).
  if (!others) {
    const files = e => [...(e.dataTransfer?.types ?? [])].includes("Files");
    el.addEventListener("dragover", e => files(e) && (e.preventDefault(), root.classList.add("over")));
    el.addEventListener("dragleave", e => el.contains(e.relatedTarget) || root.classList.remove("over"));
    el.addEventListener("drop", e => files(e) && (e.preventDefault(), root.classList.remove("over"), upload([...e.dataTransfer.files])));
  }

  // A FILE's tile: the file look (`cards`: the same wherever a file shows), linked to its page — the action row and
  // Drive's Open and Move… are there, not on the tile (owner 10-06: feeds show items; their page acts on one). A file
  // of an item made in another app opens that item's page.
  const cards = await ctx.require("cards");
  // (One sent in Chat, by mail, in a comment or a website is no item: it has no page, and opens here, full.)
  const pageOf = r => r.page ?? (r.sent || String(r.id).includes("#") ? null : `${base()}/p/${encodeURIComponent(r.id)}`);
  function listed(r) {
    const note = h("span", {});
    const d = kinds.mediaOf(r.ref)?.domain;
    const x = line({ pic: r.ref.preview ? h("img", { src: r.ref.preview, alt: "" }) : icon(["video", "audio", "image", "book"].includes(d) ? d : "file"), name: r.ref.name, sub: [theme.size(r.ref.size ?? 0), r.others ? " · " : null, r.others ? directory.nameEl(r.by) : null, note].filter(Boolean), end: [h("span", { textContent: r.at ? theme.when(r.at) : "" })], href: pageOf(r) });
    if (!x.href) x.classList.add("go"), (x.onclick = () => attachments.open(r.ref, note));
    return x;
  }
  function tile(r) {
    const note = h("span", { className: "s" }, ...(r.sent ? sentOf(r, { h, theme, forget: () => drive.forget(r.sent).then(() => grid?.refresh(), fail) }) : []));
    const href = pageOf(r);
    return cards.card({ kind: "file", files: [r.ref], title: r.ref.name, at: r.at, by: r.by }, { href, actions: [], by: !!r.others, open: href ? () => (location.hash = href) : () => attachments.open(r.ref, note), below: note });
  }

  // UPLOAD into the folder open, seen by whom the picker says (public: put in the clear; else sealed).
  async function upload(list) {
    if (!list.length) return;
    const who = await askWho(list);
    if (!who) return;
    for (const file of list) {
      const line = h("div", { textContent: `${file.name}: starting…` });
      ups.append(line);
      drive
        .upload(file, { space: sp, public: who.public, audience: who.audience, write: who.write, folder: folder(), from: { app: "drive" }, onProgress: e => (line.textContent = `${file.name}: ${e.phase === "reading" ? "reading" : `${theme.sentOf(e.done, e.size)} · ${Math.round((100 * e.done) / Math.max(1, e.size))}%`}`) })
        .then(
          () => (line.remove(), grid?.refresh()),
          e => (line.textContent = `${file.name}: not uploaded — ${ctx.say(e)}`),
        );
    }
  }

  root.replaceChildren(theme.loading("Opening Drive…"));
  await draw();
  // Another folder: drawn again. Another DRIVE (a space's, a person's, Discover): opened afresh — what it is, read once
  // above, is its own.
  // (Another place — yours, a space's: the app mounted again for it; within the place, drawn again.)
  const opened = where.placeKey();
  const stop = where.onMove(el, () => {
    if (where.placeKey() === opened) return draw();
    stop();
    el.replaceChildren();
    mount(ctx, el);
  });
}
