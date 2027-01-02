// NOTES, an app in the manner of Google Keep: a "Take a note…" composer, notes as coloured cards in a masonry grid,
// pinned notes first, archive, and grid or list (search: the header's, across every app). A PRIVATE page: nothing shows until someone is logged in.
// YOUR notes (`#/note`: the personal space's), or a SHARED space's (`#/s/<space>/note`, the space open,
// when it uses Notes — its table `notes`, written and read by its members).
//
// The notes are one table of the ACCOUNT (the `data` service), the same on every node of the account. A note is one
// row: its key an id that sorts by creation, its value JSON { title, body, color, archived, edited }. A row that is
// not JSON (the first notes were plain text) is read as a body. PINS are not a note's field: they are the account's
// (the `edge` capability's pins, ref `notes:<id>`), made by dragging a note to Pinned, or out of it (`pin-drag`). A note saved with the old `pinned` field is moved
// into the pins once, when Notes opens. LABELS are the account's private tags (the `edge` capability; Keep's word here), shown with `label-menu`: a note's labels show
// as chips, 🏷️ opens the label menu, the label bar shows one label's notes, and "Edit labels" makes, renames and
// deletes them.
const COLORS = [
  ["", "Default"], ["#faafa8", "Coral"], ["#f39f76", "Peach"], ["#fff8b8", "Sand"], ["#e2f6d3", "Mint"],
  ["#b4ddd3", "Sage"], ["#d4e4ed", "Fog"], ["#aeccdc", "Storm"], ["#d3bfdb", "Dusk"], ["#f6e2dd", "Blossom"],
  ["#e9e3d4", "Clay"], ["#efeff1", "Chalk"],
];

export async function mount(ctx, el) {
  el.innerHTML = `
    <style>@layer apps {
      .keep { position: relative; padding: var(--cw-space-3) var(--cw-gutter); }
      .keep .top { display: flex; align-items: center; gap: var(--cw-space-2) var(--cw-space-3); flex-wrap: wrap; }
      .keep .top h1 { margin: 0; }
      .keep .top .labelbar { flex: 1; min-width: 0; }
      .keep .composer { max-width: 620px; margin: var(--cw-space-4) auto var(--cw-space-5); border: 1px solid var(--cw-line); border-radius: var(--cw-radius);
        box-shadow: var(--cw-shadow); padding: 6px var(--cw-space-4); display: grid; gap: var(--cw-space-2); background: var(--cw-surface); }
      .keep .composer input, .keep .composer textarea, .keep .editor input, .keep .editor textarea { font: inherit;
        border: 0; outline: 0; background: transparent; color: inherit; resize: none; width: 100%; }
      .keep .composer .title, .keep .editor .title { font-weight: 600; }
      .keep .composer .row, .keep .editor .row { display: flex; align-items: center; gap: 6px; }
      .keep .composer .row { flex-wrap: wrap; gap: var(--cw-space-2); padding-bottom: 6px; }
      .keep .row .end { margin-left: auto; }
      .keep .section { font-size: var(--cw-text-sm); font-weight: 600; color: var(--cw-muted); margin: var(--cw-space-4) 0 var(--cw-space-2); }
      .keep .cards { columns: 230px; column-gap: 12px; }
      @media (max-width: 640px) { .keep .cards { columns: 2; column-gap: 8px; } }
      .keep.list .cards { columns: 1; max-width: 620px; margin: 0 auto; }
      .keep .tools button, .keep .row button:not(.cw-btn) { border: 0; background: none; cursor: pointer; font-size: 15px; line-height: 0;
        padding: 8px; border-radius: 50%; color: inherit; }
      .keep .row button.end { line-height: 1.4; border-radius: var(--cw-radius-sm); padding: 6px 12px; font-weight: 600; font-size: var(--cw-text-sm); }
      .keep .tools button:hover, .keep .row button:not(.cw-btn):hover { background: var(--cw-hover); }
      .keep .swatches { display: flex; flex-wrap: wrap; gap: var(--cw-space-1); padding: 6px; border: 1px solid var(--cw-line);
        border-radius: var(--cw-radius); background: var(--cw-surface); position: absolute; z-index: 5; width: max-content; max-width: 90vw;
        box-shadow: var(--cw-shadow-lg); }
      .keep .swatches button { width: 26px; height: 26px; border-radius: 50%; border: 1px solid var(--cw-line); }
      .keep .said { text-align: center; font-size: var(--cw-text-sm); }
      .keep dialog.editor { position: fixed; overflow: visible; width: min(600px, calc(100vw - 32px)); border: 0; border-radius: var(--cw-radius); padding: 14px var(--cw-space-4);
        box-shadow: var(--cw-shadow-lg); display: grid; gap: var(--cw-space-2); }
      .keep dialog.editor[style*="background"] { color: var(--cw-on-pastel); }
      .keep dialog.editor:not([open]) { display: none; }
      /* A long note scrolls within the screen: its text, never the dialog past the window. */
      .keep dialog.editor { max-height: calc(100vh - 32px); grid-template-rows: auto minmax(0, 1fr) auto auto auto; }
      .keep dialog.editor .body { overflow-y: auto; min-height: 0; }
      .keep dialog.editor .who { margin: 0; font-size: var(--cw-text-xs); opacity: .7; }
      .keep .labelbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .keep .labelbar button { font-size: var(--cw-text-sm); border: 1px solid var(--cw-line); background: none;
        border-radius: var(--cw-radius-pill); padding: 3px var(--cw-space-3); cursor: pointer; }
      .keep .labelbar button:hover { background: var(--cw-hover); }
      .keep .labelbar button[aria-pressed="true"] { background: var(--cw-selected); color: var(--cw-on-selected); border-color: transparent; }
      .keep .labelbar .edit-labels { border-color: transparent; color: var(--cw-muted); }
      .keep dialog.labels-editor { border: 0; border-radius: var(--cw-radius); padding: 14px var(--cw-space-4); width: min(320px, calc(100vw - 32px));
        box-shadow: var(--cw-shadow-lg); }
      .keep dialog.labels-editor:not([open]) { display: none; }
      .keep .labels-editor h3 { margin: 0 0 10px; }
      .keep .labels-editor .line { display: flex; gap: 6px; align-items: center; margin: 4px 0; }
      .keep .labels-editor input { flex: 1; font: inherit; border: 0; border-bottom: 1px solid var(--cw-line); border-radius: 0; background: transparent;
        color: inherit; outline: 0; padding: 3px 0; }
      .keep .labels-editor button { border: 0; background: none; cursor: pointer; font: inherit; color: inherit; }
      .keep .labels-editor .done-l { display: block; margin: 12px 0 0 auto; }
    }</style>
    <div class="keep">
      <div class="top"><h1></h1><div class="labelbar"></div><span class="view"></span></div>
      <form class="composer">
        <input class="title" name="title" placeholder="Title" aria-label="Title" hidden>
        <div class="body"></div>
        <div class="more-slot" hidden></div>
        <div class="row" hidden><button type="button" class="palette" title="Background" aria-label="Background" data-i="palette"></button>
          <button type="button" class="cw-btn primary close"></button></div>
      </form>
      <p class="said"></p>
      <div class="notes"></div>
      <dialog class="editor">
        <input class="title" name="title" placeholder="Title" aria-label="Title">
        <div class="body"></div>
        <div class="label-slot"></div>
        <p class="who"></p>
        <div class="row"><button type="button" class="palette" title="Background" aria-label="Background" data-i="palette"></button>
          <button type="button" class="archive-e" title="Archive" aria-label="Archive" data-i="archive"></button>
          <span class="acts-slot"></span>
          <button type="button" class="end done">Close</button></div>
      </dialog>
      <dialog class="labels-editor">
        <h3>Edit labels</h3>
        <form class="line new-label"><input name="name" placeholder="Create new label" aria-label="New label" maxlength="50"><button title="Create" aria-label="Create" data-i="check"></button></form>
        <div class="label-lines"></div>
        <button type="button" class="done-l">Done</button>
      </dialog>
    </div>`;
  const root = el.querySelector(".keep");
  const { icon, state, back, colourOf } = await ctx.require("theme");
  for (const b of root.querySelectorAll("[data-i]")) b.append(icon(b.dataset.i));
  const said = t => (root.querySelector(".said").textContent = t);
  let items, who, edge, pins, labels, drag, labelUI, sp = null, rs = null, at = null;
  // WHAT THE LIST LAST READ of this person's pins and labels (its view's read: awaited, the same in the page and in an
  // app's frame) — what it is drawn from.
  let now = { pinned: new Set(), labels: [] };
  const meId = await (await ctx.require("space")).me(); // (null: a visitor, at a public note)
  try {
    edge = await ctx.require("edge");
    // WHERE (`where`: yours, a space's, a person's, Discover) — a space's notes by its policies.
    at = await (await ctx.require("where")).of({ kind: "note", app: "note" });
    sp = at.space;
    if (sp) {
      rs = await (await ctx.require("roles")).of(sp);
      // The space's log read first (its settings are acts in it; whether it uses Note: `where`'s).
      await rs.settled;
    }
    // NOTES ARE ITEMS (kind `note`, `items`): yours in your space (private, or public), a space's in its place —
    // who sees, edits and comments by the same access control as every app.
    [items, pins, labels, drag, labelUI] = await Promise.all([
      ctx.require("items"),
      edge.pins(),
      edge.labels(),
      ctx.require("pin-drag"),
      ctx.require("label-menu"),
    ]);
  } catch (e) {
    return said(`Could not open the notes: ${ctx.say(e)}`);
  }
  // A NOTE's PAGE (`…/note/p/<ref>`): the one item page — the note, its comments — framed here.
  if (at.sub.startsWith("p/")) {
    const page = await (await ctx.require("item-page")).show(decodeURIComponent(at.sub.slice(2)), { app: "note", back: at.base, discover: at.who === "discover" });
    root.replaceChildren(back(at.base, "Notes"), page);
    const stop = (await ctx.require("where")).onMove(root, () => (stop(), el.replaceChildren(), mount(ctx, el)));
    return;
  }
  // WHO SEES a new note: the one picker — yours start "Only you", a space's its members.
  who = await (await ctx.require("audience")).picker({ space: sp, kind: "note" });
  const { publishes } = await ctx.require("theme");
  const makes = root.querySelector(".composer .close");
  makes.before(who.seen);
  root.querySelector(".more-slot").append(who.more);
  publishes(makes, who);
  // Someone else's (a person's, Discover's): read only, as every app shows what is not yours (`where`).
  const others = at.others;
  let held = [];

  // A note: an item (its key its ref). `pinned` comes from the account's pins; a pin or a label names it `notes:<ref>`.
  // Its LABEL key: an item's, as every kind's (`label-menu`).
  const ref = key => labelUI.key(key);
  const note = it => ({
    key: it.ref,
    title: it.title ?? "",
    body: it.body ?? "",
    color: it.meta?.color ?? "",
    archived: !!it.meta?.archived,
    edited: it.edited || it.at || 0,
    mayEdit: !others && it.mayEdit !== false,
    by: it.by,
    item: it,
    meta: it.meta ?? {},
    pinned: now.pinned.has(ref(it.ref)),
  });
  // SAVE: a change to a note held (its editors: `items.editItem`), or a new one made (`items.submit`): its ref.
  const save = async (key, n) => {
    const { title, body, color, archived, files } = n;
    try {
      const was = key && held.find(x => x.ref === key);
      if (was) await items.editItem(key, body, { title, meta: { ...(was.meta ?? {}), color, archived }, ...(files ? { files } : {}) });
      else key = await items.submit({ board: sp?.id ?? null, title, body, kind: "note", meta: { color, archived, ...(n.level ? { level: n.level } : {}) }, files: files ?? [], audience: n.audience, write: n.write });
      said(""); // (what an earlier one that failed said)
      render();
      return key;
    } catch (e) {
      said(`Could not save: ${ctx.say(e)}`);
      return null;
    }
  };
  const remove = key =>
    items
      .remove(key)
      .then(() => labels.clear(ref(key)))
      .then(render)
      .catch(e => said(`Could not delete: ${ctx.say(e)}`));

  // The view: Notes or Archive, grid or list (finding one: the header's search, every app's).
  // ARCHIVE is an address (`…/archive`: always in the side panel, lit while open — owner 10-22: no nav that comes and
  // goes with the page); grid or list is the page's own switch (its toolbar, never the side panel).
  let archive = /^archive(\/|$)/.test(at?.sub ?? "");
  let list = false;
  let label = null; // showing one label's notes: its id

  // A colour picker under `anchor`; `pick(color)` on a choice.
  const palette = (anchor, pick) => {
    el.querySelector(".swatches")?.remove();
    const box = document.createElement("div");
    box.className = "swatches";
    for (const [c, name] of COLORS) {
      const b = document.createElement("button");
      b.type = "button";
      b.title = name;
      b.setAttribute("aria-label", name);
      b.style.background = c || "var(--cw-surface)";
      b.onclick = e => {
        e.stopPropagation();
        box.remove();
        pick(c);
      };
      box.append(b);
    }
    // Inside the open editor when picked from it: while a dialog is open, everything outside it is inert.
    const host = anchor.closest("dialog") ?? root;
    const r = anchor.getBoundingClientRect();
    const base = host.getBoundingClientRect();
    box.style.left = `${r.left - base.left}px`;
    box.style.top = `${r.bottom - base.top + 4}px`;
    host.append(box);
    setTimeout(() => addEventListener("click", () => box.remove(), { once: true }));
  };
  const tint = (node, color) => (node.style.background = colourOf(color));

  // THE ONE EDITOR (`md-editor`): a note is written as everything is — formatting, media inline, any item inserted,
  // files attached (kept where the note is: its space's, or yours; public when the note is).
  const [mdEditor, attachments] = await Promise.all(["md-editor", "attachments"].map(n => ctx.require(n)));
  const editorOf = (placeholder, files = [], open = null) => {
    const pick = attachments.picker({ space: sp, from: { app: "note" }, audience: () => who.value(), media: true, ...(open ? { open } : {}) });
    pick.preset?.(files);
    return mdEditor.create({ pick, placeholder, label: "Note", bare: true });
  };
  // THE COMPOSER: a line until clicked, then title and body; a note is made when it closes with something in it.
  const composer = root.querySelector(".composer");
  const [cTitle, cHost, cRow, cMore] = [".title", ".body", ".row", ".more-slot"].map(q => composer.querySelector(q));
  let cEd = editorOf("Take a note…");
  cHost.replaceChildren(cEd.el);
  const cBar = () => cEd.el.querySelector(".bar");
  cBar() && (cBar().hidden = true);
  let composing = { color: "" };
  const open = () => {
    cTitle.hidden = false;
    cRow.hidden = cMore.hidden = false;
    cBar() && (cBar().hidden = false);
  };
  const shut = async () => {
    if (cEd.busy()) return said("Still sending the files: a moment…");
    if (!(await cEd.sure(cRow))) return;
    const title = cTitle.value.trim();
    const body = cEd.value().trim();
    const files = cEd.files();
    // (Every choice of the picker, read before the form resets it: 12-25, who may comment and who may open it were read
    // after, so a note never kept them.)
    const chosen = { audience: who.value(), write: who.write(), level: who.level() };
    const picked = [...composer.querySelectorAll("select")].map(s => [s, s.value]);
    composer.reset();
    who.sel.dispatchEvent(new Event("change")); // (its button's word, as the choice it went back to)
    cTitle.hidden = true;
    cRow.hidden = cMore.hidden = true;
    cEd = editorOf("Take a note…");
    cHost.replaceChildren(cEd.el);
    cBar() && (cBar().hidden = true);
    const color = composing.color;
    composing = { color: "" };
    tint(composer, "");
    if (!(title || body || files.length)) return;
    // Made while one label is shown: it has that label, as in Keep.
    const key = await save(null, { title, body, color, archived: false, ...chosen, files });
    // (Not saved: written back where it was, with who was to see it, so nothing typed is lost; unless another is begun by now. 1-2)
    if (!key && cTitle.hidden) {
      for (const [s, v] of picked) (s.value = v), s.dispatchEvent(new Event("change", { bubbles: true }));
      cEd = editorOf("Take a note…", files);
      cEd.set(body);
      cHost.replaceChildren(cEd.el);
      cTitle.value = title;
      composing = { color };
      tint(composer, color);
      open();
    }
    if (key && label) await labels.set(ref(key), label, true).catch(e => said(`Could not label: ${ctx.say(e)}`));
  };
  cHost.addEventListener("focusin", open);
  composer.querySelector(".close").onclick = shut;
  composer.querySelector(".palette").onclick = e => palette(e.currentTarget, c => ((composing.color = c), tint(composer, c)));
  addEventListener("click", e => {
    if (!composer.isConnected) return;
    if (!composer.contains(e.target) && !cTitle.hidden && !e.target.closest(".swatches, .cw-ask")) shut();
  });

  // THE EDITOR: a note opened from its card; saved when it closes, if anything changed.
  const editor = root.querySelector("dialog.editor");
  const [eTitle, eHost] = [".title", ".body"].map(q => editor.querySelector(q));
  let editing = null;
  let eEd = null;
  const edit = n => {
    editing = { ...n };
    eTitle.value = n.title;
    // (Who reads it is the note's own, not what the line above it is set to.)
    eEd = editorOf("Note", n.item?.files ?? [], () => !!n.item && (n.item.board ? !!n.item.pub : !n.item.private));
    eEd.set(n.body);
    eHost.replaceChildren(eEd.el);
    tint(editor, n.color);
    editor.querySelector(".label-slot").replaceChildren(labelUI.chips(ref(n.key), { onPick: show }));
    editor.querySelector(".archive-e").title = n.archived ? "Unarchive" : "Archive";
    // THE ACTION ROW (the note's detail: here, not on its card in the list) — votes, Save, Share, Label, History,
    // Delete, as every item's.
    const close = () => ((editing = null), editor.close(), render());
    editor.querySelector(".acts-slot").replaceChildren(
      n.item ? actionsCap.bar({ ...n.item, mayRemove: n.mayEdit || n.item.mayRemove }, { vote: true, comments: false, changed: () => render(), removed: close }) : "",
    );
    // WHO: who made it and who changed it last, and when (a shared note's editors are its space's members).
    const it = n.item ?? {};
    const who = editor.querySelector(".who");
    who.textContent = "";
    ctx.background("note: ctx.require", ctx.require("directory").then(async d => {
      const name = async did => (did ? d.shown(did, await d.handle(did)) : "");
      const when = (await ctx.require("theme")).when;
      const made = it.by ? `By ${await name(it.by)}${it.at ? `, ${when(it.at)}` : ""}` : "";
      const changed = it.edited ? ` · edited${it.editor && it.editor !== it.by ? ` by ${await name(it.editor)}` : ""} ${when(it.edited)}` : "";
      if (editing?.key === n.key) who.textContent = `${made}${changed}`;
    }));
    editor.showModal();
  };
  const finish = async () => {
    if (!editing) return;
    if (eEd?.busy()) return said("Still sending the files: a moment…");
    const files = eEd?.files() ?? [];
    const n = { ...editing, title: eTitle.value.trim(), body: eEd?.value().trim() ?? editing.body, files };
    const was = held.find(x => x.ref === n.key);
    const before = was ? note(was) : { title: "", body: "", color: "", archived: false };
    editing = null;
    editor.close();
    const sameFiles = JSON.stringify(files) === JSON.stringify(was?.files ?? []);
    const changed = !sameFiles || ["title", "body", "color", "archived"].some(k => n[k] !== before[k]);
    // (Not saved: opened again as it was left, so nothing written is lost; unless another note is open by now.)
    if (changed && !(await save(n.key, n)) && !editing) edit({ ...n, item: n.item && { ...n.item, files } });
  };
  editor.querySelector(".done").onclick = finish;
  editor.addEventListener("cancel", e => (e.preventDefault(), finish()));
  // A click outside the note (on the backdrop) closes it, as Close does. The backdrop's clicks land on the dialog
  // itself, outside its box.
  editor.addEventListener("click", e => {
    if (e.target !== editor || e.target.closest(".swatches")) return;
    const r = editor.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) finish();
  });
  // Pin and colour take effect at once, as in Keep: the card behind the open note moves or changes while it is open.
  // Title and body are saved when it closes.
  const live = () => save(editing.key, { ...editing, title: eTitle.value.trim(), body: eEd?.value().trim() ?? editing.body });
  editor.querySelector(".palette").onclick = e =>
    palette(e.currentTarget, c => {
      editing.color = c;
      tint(editor, c);
      live();
    });
  editor.querySelector(".archive-e").onclick = () => ((editing.archived = !editing.archived), finish());


  // A CARD: the note's look (`cards`: the same wherever a note shows), with Note's tools — someone else's (Discover,
  // their space) its author named and read only (your pin and labels on it are yours).
  const cards = await ctx.require("cards");
  const actionsCap = await ctx.require("actions");
  const card = (n, kept = false) => {
    // No action row on the card (owner 10-06: the list shows notes; the row is on the note itself — its editor, or
    // someone else's note's page).
    const c = cards.card(
      { ...n.item, meta: { ...(n.item.meta ?? {}), color: n.color } },
      { ...(n.mayEdit ? { href: null } : {}), actions: [], by: others, below: labelUI.chips(ref(n.key), { onPick: show }), open: n.mayEdit ? () => edit(n) : null },
    );
    // PINNED by dragging it to Pinned, unpinned by dragging it out (the archive has no Pinned).
    // (A VISITOR keeps no pins and no labels: neither is drawn for them.)
    if (!archive && meId) c.append(drag.item(c, { ref: ref(n.key), name: n.title || "Note", on: n.pinned, kept, ghost: () => ghostOf(c) }));
    return c;
  };

  // What follows the pointer: the card itself, smaller, cut short.
  const ghostOf = c => {
    const g = c.cloneNode(true);
    g.classList.remove("held");
    g.querySelector(".cw-pin-key")?.remove();
    g.style.cssText += ";box-sizing:border-box;margin:0;width:180px;max-height:150px;overflow:hidden";
    return g;
  };

  const R = await ctx.require("roles");
  // WHAT THIS PERSON MAY DO HERE: the space's rules, decided by `roles` — awaited, the same in the page and in an app's
  // frame — and again when its roles change.
  let mayPost = true;
  let mayEdit = true;
  const decide = async () => {
    if (!rs) return;
    mayPost = (await R.allows({ action: "post", item: { kind: "note", by: null, meta: {} }, writer: meId, sp })) === true;
    mayEdit = (await rs.allows("edit", meId, "note")) === true;
  };
  await decide();
  // THE NOTES: a VIEW (`ctx.view` — loading, empty, redrawn when what it read changes: a note here or on another
  // device, a pin, a label). What it reads includes this page's own choices (grid or list, archive, a label), so a
  // toggle draws it too (`render()`).
  const notesEl = root.querySelector(".notes");
  // THE VIEW, the page's: grid or list (a switch in its toolbar).
  const viewBtn = Object.assign(document.createElement("button"), { type: "button", className: "cw-btn" });
  const viewLabel = () => ((viewBtn.title = viewBtn.ariaLabel = list ? "Show as a grid" : "Show as a list"), viewBtn.replaceChildren(icon(list ? "grid" : "list")));
  viewBtn.onclick = () => ((list = !list), viewLabel(), render());
  viewLabel();
  root.querySelector(".view").replaceWith(viewBtn);
  let notesView = null;
  const render = () => notesView?.refresh();
  const drawNotes = () => {
    root.classList.toggle("list", list);
    // The composer: not in the archive, nor for who may not edit here.
    composer.hidden = others || archive || (!!rs && !mayPost);
    if (label && !now.labels.some(l => l.id === label)) label = null; // deleted meanwhile
    bar();
    root.querySelector("h1").textContent = archive ? "Archive" : at.title;
    const inLabel = label ? new Set(now.labels.find(l => l.id === label)?.refs ?? []) : null;
    const all = held
      .map(note)
      .filter(n => n.archived === archive)
      .filter(n => !inLabel || inLabel.has(ref(n.key)))
      .sort((a, b) => (b.edited || 0) - (a.edited || 0) || (a.key < b.key ? 1 : -1));
    const pinned = all.filter(n => n.pinned && !archive);
    const rest = all.filter(n => !n.pinned || archive);
    const box = document.createElement("div");
    if (all.length && !archive && meId) {
      const sec = Object.assign(document.createElement("div"), { className: "pinned-section" });
      sec.append(Object.assign(document.createElement("div"), { className: "section", textContent: "Pinned" }), Object.assign(document.createElement("div"), { className: "cards pinned" }));
      if (pinned.length) sec.lastChild.append(...pinned.map(n => card(n, true)));
      else sec.lastChild.replaceWith(drag.empty("a note"));
      drag.area(sec, { around: notesEl });
      box.append(sec);
    }
    const others_ = Object.assign(document.createElement("div"), { className: "others-section" });
    if (rest.length && !archive && meId) others_.append(Object.assign(document.createElement("div"), { className: "section others-label", textContent: "Others" }));
    const cs = Object.assign(document.createElement("div"), { className: "cards others" });
    cs.append(...rest.map(n => card(n)));
    others_.append(cs);
    box.append(others_);
    if (!all.length) box.append(state(archive ? "Notes you archive are kept here." : label ? "No notes with this label yet." : at.others ? "No notes here yet." : "Notes you add appear here.", { icon: archive ? "archive" : label ? "tag" : "note" }));
    return box;
  };

  // THE LABEL BAR: all notes, or one label's; and Edit labels.
  function show(id) {
    label = id;
    archive = false;
    render();
    actions();
  }
  function bar() {
    const b = root.querySelector(".labelbar");
    if (!meId) return b.replaceChildren();
    const chip = (text, on, run, cls = "") => {
      const x = Object.assign(document.createElement("button"), { type: "button", textContent: text, className: cls });
      if (cls !== "edit-labels") x.setAttribute("aria-pressed", String(on));
      x.onclick = run;
      return x;
    };
    b.replaceChildren(
      ...(now.labels.length ? [chip("All", !label, () => show(null))] : []),
      ...now.labels.map(l => chip(l.name, label === l.id, () => show(label === l.id ? null : l.id))),
      chip(now.labels.length ? "Edit labels" : "Add labels", false, editLabels, "edit-labels"),
    );
  }

  // EDIT LABELS: make, rename (on leaving the field) and delete, as in Keep.
  const lEditor = root.querySelector("dialog.labels-editor");
  async function lines() {
    lEditor.querySelector(".label-lines").replaceChildren(
      ...(await labels.list()).map(l => {
        const line = Object.assign(document.createElement("div"), { className: "line" });
        const del = Object.assign(document.createElement("button"), { type: "button", title: "Delete label", ariaLabel: "Delete label" });
        del.append(icon("trash"));
        del.onclick = async () => {
          if (await (await ctx.require("theme")).ask(del, { text: `Delete the label “${l.name}”? It is removed from every note; the notes stay.`, ok: "Delete" })) labels.remove(l.id).catch(e => said(`Could not delete the label: ${ctx.say(e)}`));
        };
        const name = Object.assign(document.createElement("input"), { value: l.name, maxLength: 50 });
        name.onchange = () => labels.rename(l.id, name.value).catch(e => ((name.value = l.name), said(`Could not rename: ${ctx.say(e)}`)));
        line.append(del, name);
        return line;
      }),
    );
  }
  function editLabels() {
    lines();
    lEditor.showModal();
  }
  lEditor.querySelector(".new-label").onsubmit = e => {
    e.preventDefault();
    const f = e.currentTarget;
    const v = f.name.value;
    f.reset();
    if (v.trim()) labels.create(v).catch(err => said(`Could not create the label: ${ctx.say(err)}`));
  };
  lEditor.querySelector(".done-l").onclick = () => lEditor.close();
  labels.onChange(() => lEditor.open && lines());

  // THE TOP BAR while Notes is open: search, grid or list, and Notes or Archive.
  // Who may edit here: the composer says so when this person may not.
  const gate = () => {
    const ok = !others && (!rs || mayEdit);
    composer.hidden = !ok;
  };
  gate();
  rs?.onChange(() => root.isConnected && decide().then(() => (gate(), render())));
  // THE TABS (`where`'s, in every app's order): Your notes · the app's own · Discover.
  const actions = () => {
    at.tabs([{ label: "Archive", href: "#/note/archive", on: archive && !at.space }, ...(at.space && !at.outside ? [{ label: "Archive", href: at.href("archive"), on: archive, here: true }] : [])], { yoursOn: !archive });
  };
  actions();
  notesView = ctx.view(notesEl, {
    read: async () => {
      held = await at.read({ whole: true });
      const [kept, ls] = await Promise.all([pins.refs(""), labels.list()]);
      const pinRefs = drag.now(kept);
      now = { pinned: new Set(pinRefs), labels: await Promise.all(ls.map(async l => ({ ...l, refs: await labels.refs(l.id, "item:") }))) };
      return { held, list, archive, label, pins: pinRefs, labels: now.labels.map(l => [l.id, l.name, l.refs]) };
    },
    draw: () => drawNotes(),
    empty: () => false,
  });
  const off = drag.onChange(() => (root.isConnected ? render() : off()));
  // Another space's notes (or yours): opened afresh.
  const stop = (await ctx.require("where")).onMove(root, () => (stop(), el.replaceChildren(), mount(ctx, el)));
}
