// BUILDER EDITOR, a component: A WEBSITE OPEN, changed where it is seen. A site is a tree of nodes (`site-build`), drawn
// on the canvas by the same code that makes the published pages. This file has what is open, and every change and its undo;
// the rest is its parts:
//   builder-save      kept in the account, a moment after each change       builder-draw    the page, as it is now
//   builder-tree      what can be done to the tree: add, move, copy, make a part of it, land what was dragged
//   builder-canvas    the pointer and the keys on the page: choose, drag, resize, write
//   builder-left      Site, Page, Layers, Blocks          builder-right   what is chosen: its style, its content
//   builder-master    the master and the layouts, and what a page changes of them for itself
//   builder-insert    pictures, fonts, and what is in Craftworks        builder-do   the buttons
//   builder-publish   publishing: where to, and what it weighs           builder-versions   what was published from it
//   builder-agent     an AI agent let into this draft       builder-templates   what is open kept as a template, and one put in
//   builder-file      all of it changed with a file
//
//   const editor = await (await ctx.require("builder-editor")).open(host, id)     // host: an element that fills the app
//   await editor.close()                                                          // (what is not saved yet is, first)
export async function start(ctx) {
  const [B, kit, sites, { CSS }, M] = await Promise.all(["site-build", "site-kit", "sites", "builder-look", "site-master"].map(n => ctx.require(n)));
  const icon = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const NAMES = { section: "Section", box: "Box", text: "Text", image: "Picture", button: "Button", shape: "Shape", menu: "Menu", question: "Question", part: "Part", player: "Player", table: "Table", crumbs: "Breadcrumb", about: "Tags of the page", pages: "Page list" };
  const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"; // (a picture on its way)
  const PAGE = back => `<style>${CSS}</style>
    <div class="top"><header><a class="back edit" href="${back}" aria-label="Back to your websites">${icon("M15 5l-7 7 7 7")}</a><select class="pages edit" aria-label="Page"></select><span class="kept edit" role="status"></span><span class="sp"></span>
      <span class="tools edit"><button data-do="undo" aria-label="Undo">${icon("M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3")}</button><button data-do="redo" aria-label="Redo">${icon("M16 5l4 4-4 4M20 9H10a5.5 5.5 0 0 0 0 11h3")}</button></span>
      <span class="seg bps"><button data-bp="s" aria-label="Computer">${icon("M3 4.5h18V16H3zM8.5 20.5h7M12 16v4")}</button><button data-bp="t" aria-label="Tablet">${icon("M5 3h14v18H5zM11 18h2")}</button><button data-bp="p" aria-label="Phone">${icon("M7.5 2.5h9v19h-9zM11 18.5h2")}</button></span>
      <button data-do="preview">Preview</button><button data-do="publish" class="go edit">Publish</button></header><p class="wait edit" role="status" hidden></p></div>
    <aside class="left" aria-label="The site and its pages"><div class="tabs"></div><div class="lp"></div></aside>
    <div class="stage"><div class="wrap"><div class="canvas"></div><div class="over"></div></div></div>
    <aside class="right" aria-label="Style and content"></aside>
    <div class="sheets edit"><button data-sheet="l">Arrange</button><button data-sheet="r">Style</button></div>
    <dialog class="dlg"></dialog>`;

  // A SITE from what is saved of it, and what of it is to be saved: the site itself, and each page by itself.
  const partsOf = site => {
    const { pages, media: _, ...rest } = site;
    return { site: JSON.stringify({ ...rest, order: pages.map(p => p.id) }), ...Object.fromEntries(pages.map(p => [`page:${p.id}`, JSON.stringify(p)])) };
  };
  function siteOf({ units, pictures }) {
    const { order = [], ...site } = JSON.parse(units.site);
    const pages = order.map(id => units[`page:${id}`]).filter(Boolean).map(x => JSON.parse(x));
    return { styles: [], files: [], names: {}, css: "", ...site, pages, media: Object.fromEntries(pictures.map(p => [p, BLANK])) };
  }
  // (Numbers for what is new go on after every one in the site.)
  const numbered = site => (B.count.next = Math.max(B.count.next, 1 + Math.max(0, ...Array.from(JSON.stringify(site).matchAll(/"(?:n|g|x|part|layout-)(\d{1,9})"/g), m => Number(m[1])))));

  // A THING by its number, and what holds it.
  function findIn(roots, id) {
    const go = (n, parent) => {
      if (n.id === id) return { n, parent };
      for (const k of n.kids ?? []) {
        const r = go(k, n);
        if (r) return r;
      }
      return null;
    };
    for (const r of roots) {
      const f = go(r, null);
      if (f) return f;
    }
    return null;
  }

  async function open(host, id) {
    const saved = await sites.load(id);
    const our = {};
    const root = document.createElement("div");
    root.className = "bd";
    root.innerHTML = PAGE("#/builder");
    const gone = new AbortController();
    const $ = q => root.querySelector(q);
    const shadow = $(".canvas").attachShadow({ mode: "open" });
    Object.assign(our, { id, root, $, shadow, gone: gone.signal, icon, NAMES, info: saved, site: siteOf(saved), sel: null, bp: innerWidth < 700 ? "p" : "s", hovering: false, tab: "site", side: "style", hov: null, guides: [], dropLine: null, zoom: 1, writing: false, past: [], future: [], clip: null, stale: new Set() });
    our.cur = our.site.pages[0].id;
    numbered(our.site);

    // ── WHERE THINGS ARE ──
    const page = () => [...B.everyPage(our.site), our.site.master, ...our.site.layouts].find(p => p.id === our.cur) ?? our.site.pages[0];
    // WHERE SECTIONS STAND: the page itself, and in it the place of its own content.
    const isRoot = n => n === page() || n?.type === "slot";
    const roots = () => [page(), ...Object.values(our.site.parts).map(p => p.root)];
    const find = (id_, from = null) => findIn(from ? [from] : roots(), id_);
    const node = () => (our.sel ? (find(our.sel)?.n ?? null) : null);
    // WHAT IS STYLED on the right: the thing chosen, else the page; on the Site tab the whole site (null).
    const design = () => (page().list ? our.site.layouts.find(l => l.id === our.site.listing) : page());
    const styled = () => node() ?? (our.tab === "site" ? null : design());
    const partOf = n => Object.values(our.site.parts).find(p => p.root === n || find(n.id, p.root));
    const PLACED = { free: "free", grid: "grid", row: "side by side" };
    function nameOf(n) {
      if (n.name) return n.name;
      if (n.type === "slot") return our.M.isMaster(our.site, page()) ? "Each page’s own content" : "This page’s own content";
      if (n.type === "part") return our.site.parts[n.ref]?.name ?? "Part";
      if (n.from === "listname") return "Page name";
      if (n.type === "text") return n.text.replace(/[*\n]/g, " ").slice(0, 28) || "Text";
      return n.type === "section" ? `Section: ${PLACED[n.s.layout] ?? "stacked"}` : NAMES[n.type];
    }
    // WHAT HOLDS HERE: the phone's own value, else the tablet's, else the computer's.
    const own = n => (!n.type ? (n.s ??= {}) : our.hovering ? (n.h ??= {}) : our.bp === "s" ? n.s : (n[our.bp] ??= {}));
    const val = (n, k) => (our.hovering && n.h?.[k]) || (our.bp === "p" && n.p?.[k]) || (our.bp !== "s" && n.t?.[k]) || n.s?.[k] || "";
    const free = f => !!f?.parent && f.parent.s?.layout === "free" && our.bp !== "p";

    // ── EVERY CHANGE goes through here: one step of undo (changes of one thing, one after another, are one step) ──
    const kept = () => JSON.stringify({ ...our.site, media: undefined });
    let [lastKey, lastAt] = ["", 0];
    function change(fn, key = "", panels = true, whole = false) {
      const before = kept();
      const shared = JSON.stringify([our.site.master, our.site.layouts]);
      fn();
      if (!whole && JSON.stringify([our.site.master, our.site.layouts]) !== shared) our.M.follow(our.site, JSON.parse(before)); // (what changed on the master or a layout, on every page that starts from it; `whole`: a site put in the place of this one is right already)
      if (!key || key !== lastKey || performance.now() - lastAt > 900) our.past.push(before);
      if (our.past.length > 150) our.past.shift();
      [lastKey, lastAt, our.future] = [key, performance.now(), []];
      our.draw(panels);
      our.save();
    }
    function step(a, b) {
      if (!a.length) return;
      b.push(kept());
      our.site = { ...JSON.parse(a.pop()), media: our.site.media, names: our.site.names };
      lastKey = "";
      our.cur = page().id;
      if (our.sel && !find(our.sel)) our.sel = null;
      our.draw();
      our.save();
    }
    function setStyle(k, v, n = styled()) {
      change(() => {
        const o = own(n);
        if (v === "" || v == null) delete o[k];
        else o[k] = String(v);
      }, n.id + k);
    }

    const viewing = () => root.classList.contains("view");
    const at = id_ => shadow.querySelector(`[data-id="${id_}"]`);
    function select(id_) {
      our.sel = id_;
      our.hovering = false;
      if (id_ && (our.tab === "site" || our.tab === "page")) our.tab = "layers";
      our.left(), our.right(), our.over();
      $(".lp [data-layer][aria-current=true]")?.scrollIntoView({ block: "nearest" });
    }
    Object.assign(our, { M, numbered, nextNumber: () => B.count.next++, partsOf, page, isRoot, find, node, design, styled, partOf, nameOf, own, val, free, change, step, setStyle, at, select, viewing });
    const parts = await Promise.all(["builder-save", "builder-draw", "builder-tree", "builder-canvas", "builder-left", "builder-right", "builder-insert", "builder-master", "builder-do", "builder-publish", "builder-versions", "builder-agent", "builder-templates", "builder-file"].map(n => ctx.require(n)));
    for (const part of parts) part(our);
    host.replaceChildren(root);
    let absent = saved.missing.length; // (said once it is on the screen: a dialog cannot open before)
    const size = new ResizeObserver(() => (our.fit(), absent && root.isConnected && (our.tell(our.absent(absent)), (absent = 0))));
    size.observe($(".stage")), size.observe($(".canvas"));
    our.draw();
    our.rest();
    ctx.background("builder: its pictures", our.arrive(saved.pictures));
    ctx.background("builder: its pictures kept", our.keeping());
    ctx.background("builder: what is on its way", Promise.all([our.sending(), our.goOn()]));
    ctx.background("builder: what changed since", our.lookAgain());
    async function close() {
      gone.abort();
      size.disconnect();
      await our.agentOut();
      await our.flush();
    }
    return { close };
  }
  // A LAYOUT OR A SECTION from a template (`site-template`) put in a site that is not open: the section on its first page.
  async function addTo(id, got, name) {
    const [T, saved] = await Promise.all([ctx.require("site-template"), sites.load(id)]);
    const site = siteOf(saved);
    numbered(site);
    const names = {};
    for (const [k, blob] of Object.entries(got.blobs)) await sites.keepPicture(id, (names[k] = `p${Date.now().toString(36)}t${Object.keys(names).length}`), blob);
    const one = T.intoSite(site, got, k => names[k] ?? "");
    if (got.what === "layout") site.layouts.push({ ...one, name: name.slice(0, 100) });
    else M.slotOf(site.pages[0]).kids.push(one.type === "section" ? one : B.N("section", { layout: "stack", ...kit.pad(40) }, {}, [one]));
    await sites.keepDraft(id, { units: partsOf(site) });
  }
  return { open, partsOf, addTo, empty: name => kit.emptySite(name) };
}
