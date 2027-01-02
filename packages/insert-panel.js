// INSERT PANEL, a component: the one place something is PUT INTO what is being written (an editor's ＋ Insert, a 📎's
// "From Drive"), in every app — this person's uploads as pictures (Drive's list: `drive-store`), what they wrote or saved,
// a file from this device, or something new. The PAGE draws it, over an app's frame too: the app is given the one thing
// chosen, never the lists (12-29, onlyabrak: "Insert in editor feels dated").
// Uploads show newest first, by type, or in their Drive's FOLDERS, opened and gone back from here; the search looks in all.
// A FILE CHOSEN IS NOT SENT AGAIN: its reference is given. Its reader is whoever reads what it is put in, so a private one
// about to go into something public is asked about first.
//
//   const panel = await ctx.require("insert-panel");
//   await panel.open({ files, attach, isPublic, place, make, whole })
//     // files: may hold files (not only items);  attach: files alone, to go below the text;  isPublic: what is written is
//     // for anyone;  place: its space ({ id, name }) or null;  make: [domain] that can be written new;  whole: what an
//     // item says is copied where it goes (a website), not only its name: asked about in those words
//     // → { files: [File] } | { ref, asked } | { item, title, page } | { make: domain } — each with `attached`: as a card,
//     // not displayed — | null (closed)
const CSS = `@layer components {
    dialog.cw-insert { width: min(720px, calc(100vw - 32px)); height: min(640px, calc(100dvh - 48px)); max-height: none; max-width: none; box-sizing: border-box; padding: 0; border: 1px solid var(--cw-line);
      border-radius: var(--cw-radius); background: var(--cw-surface); color: var(--cw-fg); box-shadow: var(--cw-shadow-lg); overflow: hidden; }
    .cw-insert[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
    .cw-insert .top { display: grid; gap: var(--cw-space-3); padding: var(--cw-space-4) var(--cw-space-4) var(--cw-space-3); }
    .cw-insert .top header { display: flex; align-items: center; justify-content: space-between; margin: -4px -6px -4px 0; }
    .cw-insert h3 { margin: 0; font-size: var(--cw-text-lg); }
    .cw-insert .find { position: relative; display: block; }
    .cw-insert .find .cw-i { position: absolute; left: 12px; top: 50%; translate: 0 -50%; color: var(--cw-muted); }
    .cw-insert .find input { width: 100%; box-sizing: border-box; min-height: 42px; padding: 0 12px 0 40px; border-radius: var(--cw-radius); }
    .cw-insert .bar-in { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2); }
    .cw-insert .tabs { display: flex; gap: var(--cw-space-4); border-bottom: 1px solid var(--cw-line); }
    .cw-insert .tabs button { border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; background: none; padding: 8px 0; font: inherit; font-weight: 550; color: var(--cw-muted); cursor: pointer; }
    .cw-insert .tabs button[aria-selected=true] { color: var(--cw-fg); border-color: var(--cw-accent); }
    .cw-insert .chip { font: inherit; font-size: var(--cw-text-sm); min-height: 32px; padding: 0 12px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); background: none; color: var(--cw-fg); cursor: pointer; }
    .cw-insert .chip:hover { background: var(--cw-hover); }
    .cw-insert .chip[aria-pressed=true] { background: var(--cw-accent-soft); border-color: var(--cw-accent); color: var(--cw-accent); font-weight: 600; }
    .cw-insert select { margin-left: auto; font: inherit; font-size: var(--cw-text-sm); min-height: 32px; max-width: 220px; padding: 0 8px; border-radius: var(--cw-radius-sm); }
    .cw-insert .in { overflow-y: auto; outline: none; padding: 2px var(--cw-space-4) var(--cw-space-4); }
    .cw-insert .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: var(--cw-space-3); }
    .cw-insert .up { display: grid; gap: 6px; align-content: start; min-width: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .cw-insert .up .pic { position: relative; display: grid; aspect-ratio: 1; overflow: hidden; border-radius: var(--cw-radius); background: var(--cw-accent-soft); }
    .cw-insert .up .pic img { width: 100%; height: 100%; object-fit: cover; }
    .cw-insert .up .pic i { position: absolute; right: 6px; bottom: 6px; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: #000000a0; color: #fff; }
    .cw-insert .up .pic i .cw-i { width: 14px; height: 14px; }
    .cw-insert .up:is(:hover, :focus-within) .pic { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
    .cw-insert .up b, .cw-insert .up small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-insert .up b { font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-insert .up small { margin-top: -5px; color: var(--cw-muted); font-size: var(--cw-text-xs); }
    .cw-insert .up.new .pic { place-items: center; align-content: center; gap: 6px; border: 1.5px dashed var(--cw-accent); box-sizing: border-box; color: var(--cw-accent); font-size: 1.5rem; }
    .cw-insert .up.new input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
    .cw-insert .chip .cw-i { width: 15px; height: 15px; margin-right: 6px; vertical-align: -2px; }
    .cw-insert .crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; min-width: 0; font-size: var(--cw-text-sm); }
    .cw-insert .crumbs button { min-height: 32px; padding: 0 6px; border: 0; border-radius: var(--cw-radius-sm); background: none; color: var(--cw-muted); font: inherit; font-weight: 550; cursor: pointer; }
    .cw-insert .crumbs button:hover { background: var(--cw-hover); }
    .cw-insert .crumbs button:last-child { color: var(--cw-fg); font-weight: 650; }
    .cw-insert .crumbs i { color: var(--cw-muted); font-style: normal; }
    .cw-insert .rows button { display: grid; width: 100%; border: 0; border-bottom: 1px solid var(--cw-line); background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
    .cw-insert .more { justify-self: center; margin: var(--cw-space-4) auto 0; display: block; }
    .cw-insert footer { display: flex; align-items: center; justify-content: space-between; gap: var(--cw-space-2) var(--cw-space-4); padding: 10px var(--cw-space-4); border-top: 1px solid var(--cw-line); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-insert footer p { display: flex; align-items: center; gap: var(--cw-space-2); margin: 0; }
    .cw-insert footer > span { flex: none; }
    .cw-insert.over::after { content: "Drop to upload"; position: absolute; inset: 8px; z-index: 3; display: grid; place-items: center; border: 2px dashed var(--cw-accent); border-radius: var(--cw-radius); background: var(--cw-accent-soft); color: var(--cw-accent); font-weight: 650; }
    @media (max-width: 640px) {
      dialog.cw-insert { width: 100vw; height: 88dvh; margin: auto 0 0; border-radius: var(--cw-radius) var(--cw-radius) 0 0; border-width: 1px 0 0; }
      .cw-insert .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--cw-space-2); }
      .cw-insert .bar-in { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin-inline: calc(-1 * var(--cw-space-4)); padding-inline: var(--cw-space-4); }
      .cw-insert .bar-in > * { flex: none; }
      .cw-insert .chip { min-height: 40px; }
      .cw-insert footer { flex-direction: column-reverse; align-items: stretch; }
      .cw-insert footer .cw-aspick button { flex: 1; justify-content: center; }
    }
}`;
// THE PARTS IT IS DRAWN FROM.
function pieces({ theme, kinds, items, named }) {
  const { h, icon } = theme;
  const domainOf = ref => kinds.mediaOf(ref)?.domain ?? "file";
  const nameOf = it => it.title || String(it.body ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "Untitled";
  const button = (cls, text, run) => h("button", { type: "button", className: cls, textContent: text, onclick: run });
  // ONE UPLOAD: its picture (else its kind's), its name, where it was made and when.
  function tile(r, choose) {
    const d = domainOf(r.ref);
    const name = named(r.ref);
    const src = r.ref.preview ?? (d === "image" && r.ref.inline ? `data:${r.ref.type};base64,${r.ref.inline}` : null);
    const about = [r.where, r.at ? theme.when(r.at) : null].filter(Boolean).join(" · ");
    const mark = src && d !== "image" ? h("i", {}, icon(d === "video" || d === "audio" ? "play" : d)) : null;
    const t = h("button", { type: "button", className: "up", title: name }, h("span", { className: "pic" }, src ? h("img", { src, alt: "", loading: "lazy" }) : theme.blank(d), mark), h("b", { textContent: name }), h("small", { textContent: about }));
    t.onclick = () => choose(t, r);
    return t;
  }
  // A FILE FROM THIS DEVICE, first in the grid (a label: the browser opens its chooser from the press itself).
  function deviceTile(choose) {
    const input = h("input", { type: "file", multiple: true, ariaLabel: "Upload from this device", onchange: () => input.files.length && choose({ files: [...input.files] }) });
    return h("label", { className: "up new" }, input, h("span", { className: "pic" }, icon("upload")), h("b", { textContent: "Upload" }), h("small", { textContent: "From this device" }));
  }
  function rowOf(it, choose) {
    const b = h("button", { type: "button", className: "cw-row" }, h("span", { className: "pic" }, it.files?.[0]?.preview ? h("img", { src: it.files[0].preview, alt: "" }) : icon(items.appOf(it.kind))), h("span", { className: "n" }, h("b", { textContent: nameOf(it) }), h("span", { textContent: [kinds.of(it.kind)?.label, it.at ? theme.when(it.at) : null].filter(Boolean).join(" · ") })));
    b.onclick = () => choose(b, it);
    return b;
  }
  // A FOLDER, opened by a press: how many files are in it, at any depth.
  function folderTile({ path, n }, go) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return h("button", { type: "button", className: "up dir", title: name, onclick: () => go(path) }, h("span", { className: "pic" }, theme.blank("folder")), h("b", { textContent: name }), h("small", { textContent: n === 1 ? "1 file" : `${n} files` }));
  }
  // WHERE IN THE FOLDERS: back, and each one above, pressed to go there.
  function crumbs(dir, go) {
    const parts = dir.split("/").filter(Boolean);
    const up = `/${parts.slice(0, -1).join("/")}`;
    return h("nav", { className: "crumbs", ariaLabel: "Folder" }, h("button", { type: "button", title: "Back", ariaLabel: "Back", onclick: () => go(parts.length ? up : null) }, icon("back")), button("", "Folders", () => go("/")), ...parts.flatMap((p, i) => [h("i", { textContent: "/" }), button("", p, () => go(`/${parts.slice(0, i + 1).join("/")}`))]));
  }
  return { domainOf, nameOf, button, tile, deviceTile, rowOf, folderTile, crumbs };
}
// THE FOLDERS right under one (as Drive shows them: `drive-store`'s rows say theirs), each with how many files it holds.
export function foldersIn(list, dir) {
  const from = dir === "/" ? "/" : `${dir}/`;
  const n = new Map();
  for (const { folder = "/" } of list) {
    const name = folder.startsWith(from) ? folder.slice(from.length).split("/")[0] : "";
    if (name) n.set(from + name, (n.get(from + name) ?? 0) + 1);
  }
  return [...n].map(([path, n]) => ({ path, n })).sort((a, b) => a.path.localeCompare(b.path));
}
// FILES DROPPED on it: as chosen from this device.
function dropping(d, finish) {
  d.ondragover = e => (e.preventDefault(), d.classList.add("over"));
  d.ondragleave = e => d.contains(e.relatedTarget) || d.classList.remove("over");
  d.ondrop = e => (e.preventDefault(), d.classList.remove("over"), e.dataTransfer.files.length && finish({ files: [...e.dataTransfer.files] }));
}
// WHAT EACH PART READS: uploads (a Drive's), what this person wrote, what they saved.
function reads(ctx, { kinds, items, drive }) {
  const WROTE = kinds.all().filter(k => !["request", "file", "folder", "delegation", "channel"].includes(k) && !kinds.media().some(m => m.domain === kinds.domain(k)));
  const ANY = kinds.all().filter(k => !["request", "folder", "channel"].includes(k));
  return {
    uploads: async st => drive.list(st.drive),
    wrote: async () => items.feed({ yours: true }, { kinds: WROTE, sort: "new", window: "all" }),
    saved: async () => items.feed({ saved: true }, { kinds: ANY }),
    // (A reference or a shared link typed in the search: that one item, as this person may read it.)
    named: async st => {
      const it = await items.get(st.named);
      return ctx.stated(it ? [it] : [], it ? { s: "present" } : { s: "absent" });
    },
  };
}
const PAGE = 47; // (with the first tile, whole lines on most widths)
const has = (q, ...words) => words.some(w => String(w ?? "").toLowerCase().includes(q));
// WHO CAN OPEN what is put in, said at its foot.
const whoOpens = (space, isPublic, place) => isPublic ? "This is public: anyone can open what you put in it." : place ? `${space.shown(place)}'s members who can read this can open what you put in it.` : "Only those who can read this can open what you put in it.";
// THE TYPES there are, to narrow by; and whose Drive.
const narrowing = ({ theme, kinds, space }, { domainOf, button, crumbs }) => (st, list, drives) => {
  const { h, icon } = theme;
  const DOMAINS = [["", "All"], ...kinds.media().map(m => [m.domain, m.plural]), ["file", "Files"]];
  const there = new Set(list.map(r => domainOf(r.ref)));
  const chips = DOMAINS.filter(([d]) => !d || there.has(d)).map(([d, label]) => Object.assign(button("chip", label, () => ((st.type = d), (st.n = PAGE), st.draw())), { ariaPressed: String(st.type === d) }));
  const pick = drives.length ? h("select", { ariaLabel: "Whose uploads", onchange: e => ((st.drive = drives.find(s => s.id === e.target.value) ?? null), (st.type = ""), (st.dir &&= "/"), st.read()) }, h("option", { value: "", textContent: "Your uploads" }), ...drives.map(s => h("option", { value: s.id, selected: s.id === st.drive?.id, textContent: `${space.shown(s)} Drive` }))) : null;
  if (st.dir && !st.q) return [crumbs(st.dir, st.go), pick].filter(Boolean);
  const dirs = list.length ? h("button", { type: "button", className: "chip dirs", onclick: () => ((st.type = ""), st.go("/")) }, icon("folder"), "Folders") : null;
  return [...(there.size > 1 ? chips : []), dirs, pick].filter(Boolean);
};
export async function start(ctx) {
  const [theme, kinds, items, drive, space, card] = await Promise.all(["theme", "kinds", "items", "drive-store", "space", "text-card"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  document.head.append(h("style", { textContent: CSS }));
  const parts = pieces({ theme, kinds, items, named: card.named });
  const { domainOf, nameOf, button, tile, deviceTile, rowOf, folderTile } = parts;
  const narrow = narrowing({ theme, kinds, space }, parts);

  // DISPLAYED in the text, or ATTACHED there as a card (`text-card`): chosen here, changed later on the thing itself.
  const way = st => card.pick(h("span"), st.attached, v => (st.attached = v));
  const READ = reads(ctx, { kinds, items, drive });
  // WHETHER ANYONE CAN READ an item (a space's or a person's: `items.placeOf`, the one answer).
  const openToAll = async it => !!(await ctx.optional("insert-panel: placeOf", items.placeOf(it), () => null))?.public;

  // THE LIST under the search: the part open, what was typed, the type picked.
  function shown(st, list, choose) {
    const q = st.q.toLowerCase();
    if (st.part !== "uploads" || st.named) {
      const its = st.named ? list : list.filter(it => !q || has(q, it.title, it.body));
      return its.length ? h("div", { className: "rows" }, ...its.slice(0, st.n).map(it => rowOf(it, choose.item)), moreOf(st, its.length)) : theme.state(st.named ? "That is not there, or not yours to read." : q ? "Nothing found." : st.part === "saved" ? "Nothing saved yet." : "Nothing written yet.");
    }
    if (st.dir && !q) return folderView(st, list, choose);
    const its = list.filter(r => (!st.type || domainOf(r.ref) === st.type) && (!q || has(q, r.ref.name)));
    const grid = h("div", { className: "grid" }, ...(q ? [] : [deviceTile(choose.done)]), ...its.slice(0, st.n).map(r => tile(r, choose.file)));
    if (its.length) return h("div", {}, grid, moreOf(st, its.length));
    return h("div", {}, grid, theme.state(q ? `No upload is named “${st.q}”.` : "What you upload anywhere in Craftworks is listed here, to use again."));
  }
  // IN THE FOLDERS: those in the one open, then its own files. (A word typed looks in all of them.)
  function folderView(st, list, choose) {
    const [subs, here] = [foldersIn(list, st.dir), list.filter(r => (r.folder ?? "/") === st.dir)];
    if (!subs.length && !here.length) return theme.state("Nothing in this folder.", { icon: "folder" });
    return h("div", {}, h("div", { className: "grid" }, ...subs.map(f => folderTile(f, st.go)), ...here.slice(0, st.n).map(r => tile(r, choose.file))), moreOf(st, here.length));
  }
  const moreOf = (st, all) => (all > st.n ? button("cw-btn more", "Show more", () => ((st.n += PAGE + 1), st.draw())) : null);

  async function open({ files = true, attach = false, isPublic = false, place = null, make = [], whole = false } = {}) {
    return new Promise(done => {
      const st = { attached: false, part: files ? "uploads" : "wrote", type: "", q: "", n: PAGE, drive: null, dir: null, named: null };
      let out = null;
      const d = h("dialog", { className: "cw-insert", ariaLabel: attach ? "Attach" : "Insert" });
      const finish = v => ((out = v), d.close());
      // A PRIVATE one going where anyone reads: said, and theirs to decide.
      const sure = async (at, text) => !isPublic || !!(await theme.ask(at, { text, ok: "Insert anyway" }));
      const choose = {
        done: v => finish({ ...v, attached: st.attached }),
        file: async (at, r) => (r.pub || r.open || (await sure(at, r.sent && r.from.app !== "builder" ? `“${r.ref.name}” was sent only to some. Put here, anyone can open it.` : `“${r.ref.name}” is private now. Put here, anyone can open it.`))) && finish({ ref: r.ref, attached: st.attached, asked: isPublic || !!(r.pub || r.open) }),
        item: async (at, it) => (!isPublic || (await openToAll(it)) || (await sure(at, whole ? `“${nameOf(it)}” is not open to everyone. What it says now is copied here, and anyone can read it.` : `“${nameOf(it)}” is private. Its name will show here, but only those who can read it now can open it.`))) && finish({ item: it.ref, page: items.pageOf(it.ref, it.kind), attached: st.attached, title: it.title || (kinds.of(it.kind)?.label ?? "") }),
      };
      const find = h("input", { type: "search", ariaLabel: "Search", autocomplete: "off", placeholder: attach ? "Search your uploads" : "Search, or paste a link to anything here" });
      const bar = h("div", { className: "bar-in" });
      const host = h("div", { className: "in", tabIndex: -1 });
      const tabs = h("div", { className: "tabs", role: "tablist" });
      let drives = [];
      const drawBar = list => {
        for (const t of tabs.children) t.ariaSelected = String(t.dataset.part === st.part && !st.named);
        const fresh = make.map(x => button("chip", `New ${kinds.of(kinds.inDomain(x)[0]).label.toLowerCase()}`, () => choose.done({ make: x })));
        bar.replaceChildren(...(st.named ? [] : st.part === "uploads" ? narrow(st, list, drives) : st.part === "wrote" ? fresh : []));
      };
      // (The list as last read: another type or a word typed draws it again, and reads nothing.)
      let last = [];
      const inside = () => (drawBar(last), shown(st, last, choose));
      // (Another part, another Drive: a view of its own — what one had read says nothing of the next.)
      let view = null;
      st.draw = () => host.firstChild?.replaceChildren(inside());
      // (Into a folder, back out of it; null: all of them, newest first.)
      st.go = dir => ((st.dir = dir), (st.n = PAGE), (st.q = find.value = ""), st.draw(), (host.scrollTop = 0));
      st.read = () => {
        view?.stop();
        (st.n = PAGE), (last = []), drawBar([]);
        const at = h("div");
        host.replaceChildren(at);
        view = ctx.view(at, { read: () => READ[st.named ? "named" : st.part](st), empty: () => false, draw: list => ((last = list), inside()), looks: { loading: () => theme.loading({ uploads: "Reading your uploads…", wrote: "Reading what you wrote…", saved: "Reading what you saved…" }[st.part] ?? "Looking for it…") } });
      };
      const PARTS = [...(files ? [["uploads", "Your uploads"]] : []), ...(attach ? [] : [["wrote", "What you wrote"], ["saved", "Saved"]])];
      tabs.append(...PARTS.map(([p, label]) => Object.assign(button("", label, () => ((st.part = p), (st.named = null), (st.q = find.value = ""), st.read())), { role: "tab" })));
      PARTS.forEach(([p], i) => (tabs.children[i].dataset.part = p));
      tabs.hidden = PARTS.length < 2;
      find.oninput = () => {
        const [ref, was] = [attach ? null : items.refOf(find.value), st.named];
        Object.assign(st, { q: find.value.trim(), named: ref, n: PAGE });
        return ref !== was ? st.read() : st.draw();
      };
      d.append(
        h("div", { className: "top" }, h("header", {}, h("h3", { textContent: attach ? "Attach a file" : "Insert" }), h("button", { type: "button", className: "cw-btn icon", ariaLabel: "Close", onclick: () => d.close() }, icon("close"))), h("label", { className: "find" }, icon("search"), find), tabs, bar),
        host,
        h("footer", {}, h("p", {}, icon(isPublic ? "globe" : "lock"), h("span", { textContent: whoOpens(space, isPublic, place) })), attach ? null : way(st)),
      );
      if (files) dropping(d, choose.done);
      d.onclick = e => void (e.target === d && d.close()); // (never `false` back: that stops what the press was for)
      d.onclose = () => (view.stop(), d.remove(), done(out));
      document.body.append(d);
      st.read();
      d.showModal();
      // (Typed at once where there is a keyboard; on a phone none comes up over the pictures.)
      (matchMedia("(pointer: coarse)").matches ? host : find).focus();
      if (files) ctx.background("insert-panel: drives", drive.drives().then(ds => ((drives = ds), st.part === "uploads" && drawBar(last))));
    });
  }
  return { open };
}
