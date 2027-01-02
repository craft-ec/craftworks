// WIKI LOOK, a component of the Wiki app (`wiki`): how a wiki looks and how it is searched. It writes nothing and reads
// nothing by itself: the pages are given to it.
//   const look = await ctx.require("wiki-look");
//   look.css                       // the app's style
//   look.bar()                     // THE SEARCH BOX on every page: { el, set({ page, name, pages, all, everyone }) }
//   look.front({ … })              // a wiki's FRONT PAGE: where to start, what changed, what is to be written, every page
//   look.results({ q, … })         // what a search found, a page of its own
//   look.entry(p, { q })           // one page in a list: its title, its first words (or those searched for), whose, when
//   look.contents(list, go)        // "On this page": { el, watch(sections) }
// A PAGE here: { title, key, text, href, updated, by (an element, or none), marks (elements) }; `text` undefined: on its way.
export async function start(ctx) {
  const [theme, markdown, W] = await Promise.all(["theme", "markdown", "wiki-pages"].map(n => ctx.require(n)));
  const { h, icon, when } = theme;
  // A text's words alone, its [[links]] as their labels, its headings apart.
  const words = text => markdown.plain(W.linkify(String(text ?? "").replace(/^\s{0,3}#{1,6}[ \t]+(.+)$/gm, "$1.\n"), () => "#")).replace(/\s+/g, " ").trim();
  const cut = (t, n) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, "")}…`);
  const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

  // `text` with every word of `q` marked.
  function marked(text, q) {
    const ws = [...new Set(W.normTitle(q).split(" ").filter(Boolean))].sort((a, b) => b.length - a.length);
    if (!ws.length) return [text];
    const re = new RegExp(`(${ws.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
    return text.split(re).map((t, i) => (i % 2 ? h("mark", { textContent: t }) : t));
  }
  // The words around the first one searched for (none in the text: its first words).
  function around(text, q, n = 190) {
    const all = words(text);
    const low = all.toLowerCase();
    const at = [W.normTitle(q), ...W.normTitle(q).split(" ")].map(w => low.indexOf(w)).find(i => i >= 0) ?? -1;
    if (at < 70) return cut(all, n);
    return `…${cut(all.slice(at - 50).replace(/^\S*\s/, ""), n)}`;
  }

  const entry = (p, { q = "" } = {}) =>
    h("a", { className: "entry", href: p.href },
      h("h3", {}, ...marked(p.title || "Untitled", q)),
      p.text === undefined ? h("p", { className: "soon", ariaHidden: "true" }) : p.text ? h("p", {}, ...marked(q ? around(p.text, q) : cut(words(W.leadOf(p.text)), 190), q)) : null,
      h("div", { className: "by" }, p.by?.() ?? null, h("span", { textContent: when(p.updated) }), ...(p.marks ?? [])),
    );
  const entries = (list, opts) => h("div", { className: "entries" }, ...list.map(p => entry(p, opts)));
  const part = (title, note, ...kids) => h("section", { className: "part" }, h("h2", {}, title, note ? h("small", { textContent: note }) : null), ...kids);

  // ── THE SEARCH BOX ──
  // Kept while the pages under it change. What it finds shows under it as one types; Enter opens the one chosen, or all of them.
  function bar() {
    let at = null; // what is searched, and on which page: { page, name, pages(), all(q), everyone(q), q }
    let on = -1;
    let turn = 0;
    const input = h("input", { type: "search", autocomplete: "off", spellcheck: false, enterKeyHint: "search" });
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-controls", "wk-found");
    input.setAttribute("aria-expanded", "false");
    const found = h("div", { className: "found", id: "wk-found", hidden: true });
    found.setAttribute("role", "listbox");
    const el = h("form", { className: "wk-search" }, icon("search"), input, found);
    el.setAttribute("role", "search");
    const links = () => [...found.querySelectorAll("a")];
    const show = yes => ((found.hidden = !yes), input.setAttribute("aria-expanded", String(yes)));
    const choose = i => {
      const all = links();
      on = all.length ? (i + all.length) % all.length : -1;
      all.forEach((a, k) => a.setAttribute("aria-selected", String(k === on)));
      all[on]?.scrollIntoView({ block: "nearest" });
    };
    const fill = async () => {
      const q = input.value.trim();
      const n = ++turn;
      if (!q || !at) return show(false);
      if (found.hidden) found.replaceChildren(theme.loading("Searching this wiki’s pages…", 1));
      show(true);
      const hits = W.search(await at.pages(), q);
      if (n !== turn) return;
      on = -1;
      found.replaceChildren(
        ...hits.slice(0, 6).map(p => option(p.href, h("b", {}, ...marked(p.title, q)), h("span", {}, ...marked(around(p.text ?? "", q, 110), q)))),
        ...(hits.length ? [] : [h("p", { textContent: `No page in ${at.name} has “${q}”.` })]),
        ...[hits.length ? option(at.all(q), h("b", { textContent: hits.length > 6 ? `See all ${hits.length} pages` : "See the results on a page" })) : null, at.everyone ? option(at.everyone(q), h("b", { textContent: `Search everyone's pages for “${q}”` })) : null].filter(Boolean),
      );
    };
    const option = (href, ...kids) => {
      const a = h("a", { href, tabIndex: -1, onclick: () => show(false) }, ...kids);
      a.setAttribute("role", "option");
      return a;
    };
    const run = () => ctx.background("wiki: search", fill());
    input.oninput = run;
    input.onfocus = () => input.value.trim() && run();
    input.onkeydown = e => {
      if (e.key === "Escape" && !found.hidden) (e.preventDefault(), show(false));
      if (found.hidden || !/^Arrow(Up|Down)$/.test(e.key)) return;
      e.preventDefault();
      choose(e.key === "ArrowDown" ? on + 1 : on < 0 ? -1 : on - 1);
    };
    el.onsubmit = e => {
      e.preventDefault();
      const q = input.value.trim();
      const to = links()[on]?.getAttribute("href") ?? (q ? at?.all(q) : null);
      turn++;
      show(false);
      if (to) location.hash = to;
    };
    // (Left for elsewhere: what it found goes; a press on it is that press's.)
    el.addEventListener("focusout", e => !el.contains(e.relatedTarget) && setTimeout(() => el.contains(document.activeElement) || show(false), 150));
    found.onmousedown = e => e.preventDefault();
    const set = to => {
      // (The same page drawn again, something in it changed: what is being typed and found stays.)
      const again = at?.page === to.page;
      at = to;
      if (again) return;
      input.placeholder = `Search ${to.name}`;
      input.ariaLabel = input.placeholder;
      if (document.activeElement !== input || to.q) input.value = to.q ?? "";
      turn++;
      show(false);
    };
    return { el, set };
  }

  // WHAT A SEARCH FOUND, as a page. `more`: older ones still being looked through. `make`: a page of that title, written now.
  function results({ q, name, list, more = false, make = null, everyone = null }) {
    const hits = W.search(list, q);
    const also = everyone ? h("a", { className: "cw-btn", href: everyone }, icon("globe"), "Search everyone's pages") : null;
    const write = make ? h("a", { className: "cw-btn primary", href: make }, icon("plus"), `Write “${cut(q, 40)}”`) : null;
    const head = h("header", { className: "mast small" }, h("div", {}, h("h1", { textContent: `“${q}”` }), h("p", { textContent: hits.length ? `${plural(hits.length, "page")} in ${name}` : more ? `Looking through ${name}…` : `No page in ${name} has this.` })));
    if (hits.length) return [head, h("div", { className: "entries one" }, ...hits.map(p => entry(p, { q }))), h("div", { className: "acts" }, also)];
    if (more) return [head, theme.loading("Looking further back…")];
    return [head, h("div", { className: "nothing" }, h("p", { textContent: "Try fewer words, or another spelling. Titles and the text of pages are both searched." }), h("div", { className: "acts" }, write, also))];
  }

  // ── A WIKI's FRONT PAGE ──
  // WHERE TO START: the page it opens with, its first words, and what is in it.
  function startAt(p) {
    const list = W.contentsOf(p.sections.filter(s => !s.gone || s.conflict)).filter(c => !c.depth);
    return h("section", { className: "start" },
      h("div", { className: "lead" },
        h("h2", {}, h("a", { href: p.href, textContent: p.title })),
        h("p", { textContent: cut(words(W.leadOf(p.text)), 420) || "This page is empty." }),
        h("a", { className: "cw-btn primary", href: p.href, textContent: "Read this page" })),
      list.length > 1 ? h("nav", { ariaLabel: `In ${p.title}` }, h("h3", { textContent: "In this page" }), ...list.slice(0, 8).map(c => h("a", { href: `${p.href}/part-${c.i}`, textContent: markdown.plain(c.heading) }))) : null,
    );
  }
  // EVERY PAGE by its first letter, the ones under another ("Recipes/Bread") beneath it.
  function byLetter(pages) {
    const branch = nodes => h("ul", {}, ...nodes.map(n => h("li", {}, n.page ? h("a", { href: n.page.href }, n.name, ...(n.page.marks ?? [])) : h("span", { textContent: n.name }), n.children.length ? branch(n.children) : null)));
    const letters = new Map();
    for (const n of W.tree(pages)) {
      const c = [...n.name.normalize("NFD")][0].toUpperCase();
      const l = /\p{L}/u.test(c) ? c : "#";
      (letters.get(l) ?? letters.set(l, []).get(l)).push(n);
    }
    return h("div", { className: "letters" }, ...[...letters].map(([l, nodes]) => h("div", {}, h("h3", { textContent: l }), branch(nodes))));
  }
  // `name`: whose wiki (an element or words); `make(title)`: the address that writes a page (null: may not).
  function front({ name, pages, make = null }) {
    const newest = [...pages].sort((a, b) => b.updated - a.updated);
    const acts = make ? h("a", { className: "cw-btn primary", href: make("") }, icon("plus"), "New page") : null;
    const mast = h("header", { className: "mast cw-head" }, h("div", {}, h("h1", {}, name), pages.length ? h("p", { textContent: `${plural(pages.length, "page")}, updated ${when(newest[0].updated)}` }) : null), acts);
    if (!pages.length) return [mast, theme.state("No pages yet.", { icon: "wiki", act: make ? h("a", { className: "cw-btn primary", href: make("") }, icon("plus"), "Write the first page") : null })];
    const first = W.frontOf(pages);
    const rest = newest.filter(p => p !== first);
    const asks = pages.filter(p => p.conflicts || p.pending.length);
    const want = W.wanted(pages);
    // (Few pages: each with its first words, once. Many: the latest so, and every one by its letter.)
    const few = rest.length <= 6;
    return [
      mast,
      make && asks.length ? h("section", { className: "asks" }, h("b", { textContent: "Waiting for you" }), ...asks.map(p => h("a", { href: p.href }, p.title, h("span", { textContent: [p.conflicts ? plural(p.conflicts, "conflict") : "", p.pending.length ? plural(p.pending.length, "suggestion") : ""].filter(Boolean).join(", ") })))) : null,
      startAt(first),
      rest.length ? part(few ? "More pages" : "Lately changed", null, entries(few ? rest : rest.slice(0, 4))) : null,
      want.length ? part("Still to write", make ? "Pages link to these, and nobody has written them yet." : "Pages link to these. They are not written yet.", h("div", { className: "want" }, ...want.slice(0, 24).map(w => h(make ? "a" : "span", { ...(make ? { href: make(w.title) } : {}), title: `Linked from ${w.from.map(p => p.title).join(", ")}` }, make ? icon("plus") : null, w.title)))) : null,
      few ? null : part("All pages", null, byLetter(pages)),
    ].filter(Boolean);
  }
  // PAGES OF MANY WIKIS (Everyone, Saved…): whose wikis they are (`wikis`: { face, name, href, n }), then the pages.
  function many({ title, sub = null, wikis = [], list, none }) {
    const mast = h("header", { className: "mast cw-head" }, h("div", {}, h("h1", { textContent: title }), sub ? h("p", { textContent: sub }) : null));
    if (!list.length) return [mast, theme.state(none, { icon: "wiki" })];
    return [
      mast,
      wikis.length > 1 ? part("Wikis", null, h("div", { className: "wikis" }, ...wikis.map(w => h("a", { href: w.href }, w.face, h("b", {}, ...[w.name].flat()), h("span", { textContent: plural(w.n, "page") }))))) : null,
      wikis.length > 1 ? part("Newest pages", null, entries(list)) : entries(list),
    ].filter(Boolean);
  }

  // ── A PAGE's CONTENTS ── beside it, the part being read marked; on a phone folded under its title.
  function contents(list, go) {
    const as = list.map(c => h("a", { tabIndex: 0, onclick: () => go(c.i), onkeydown: e => e.key === "Enter" && go(c.i), textContent: markdown.plain(c.heading) }));
    as.forEach((a, k) => a.style.setProperty("--depth", Math.min(list[k].depth, 3)));
    const el = h("details", { className: "toc", open: matchMedia("(min-width: 1000px)").matches }, h("summary", { textContent: "On this page" }), h("nav", { ariaLabel: "On this page" }, ...as));
    // (By where the sections are as it scrolls: an app's frame is told no margin by an observer of what is in view.)
    let stop = () => {};
    const watch = sections => {
      stop();
      let asked = 0;
      const mark = () => {
        asked = 0;
        if (!el.isConnected) return stop();
        // (At the end of a page its last part is what is read, however short.)
        const page = document.scrollingElement, end = page.scrollTop > 0 && page.scrollTop + page.clientHeight >= page.scrollHeight - 2;
        const now = end ? sections.children.length - 1 : [...sections.children].findLastIndex(s => s.getBoundingClientRect().top < 160);
        as.forEach((a, k) => (list[k].i === now ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
      };
      const moved = () => (asked ||= requestAnimationFrame(mark));
      stop = () => document.removeEventListener("scroll", moved, true);
      document.addEventListener("scroll", moved, { capture: true, passive: true });
      mark();
    };
    return { el, watch };
  }

  return { css: CSS, bar, front, many, results, entry, contents };
}

const CSS = `@layer apps {
  .wk { --wk-w: 1064px; --wk-soft: color-mix(in srgb, var(--cw-fg) 7%, var(--cw-bg)); box-sizing: border-box; width: 100%; max-width: calc(var(--wk-w) + 2 * var(--cw-gutter)); margin-inline: auto; padding: 0 var(--cw-gutter) 72px; min-width: 0; }
  .wk-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); min-width: 0; }
  .wk h1, .wk h2, .wk h3 { margin: 0; }
  /* THE SEARCH BOX, on every page, in view as one reads. */
  .wk-top { position: sticky; top: 0; z-index: 5; padding: var(--cw-space-4) 0; background: var(--cw-bg); }
  .wk-top[hidden] + .wk-body { padding-top: var(--cw-space-4); }
  .wk-search { position: relative; margin: 0; max-width: 640px; }
  .wk-search > .cw-i { position: absolute; left: 15px; top: 13px; color: var(--cw-muted); pointer-events: none; }
  .wk-search > input { width: 100%; height: 46px; box-sizing: border-box; padding: 0 16px 0 44px; border-radius: var(--cw-radius-pill); font-size: 1rem; background: var(--wk-soft); border-color: transparent; }
  .wk-search > input::placeholder { color: var(--cw-muted); opacity: 1; }
  .wk-search > input::-webkit-search-cancel-button { filter: grayscale(1); cursor: pointer; }
  .wk-search > input:hover { border-color: var(--cw-line); }
  .wk-search > input:focus { background: var(--cw-surface); border-color: var(--cw-accent); outline: 1px solid var(--cw-accent); outline-offset: 0; }
  .wk-search > .found { position: absolute; left: 0; right: 0; top: calc(100% + 6px); max-height: min(66vh, 520px); overflow-y: auto; padding: 6px; background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); }
  .wk .found > a { display: grid; gap: 1px; padding: 9px 12px; border-radius: var(--cw-radius-sm); color: inherit; text-decoration: none; }
  .wk .found > a:hover, .wk .found > a[aria-selected="true"] { background: var(--cw-hover); }
  .wk .found > a > b { font-weight: 600; }
  .wk .found > a > b:only-child { color: var(--cw-accent); font-size: var(--cw-text-sm); }
  .wk .found > a > span { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wk .found > p { margin: 0; padding: 12px; color: var(--cw-muted); }
  .wk .found > .cw-loading { padding: 10px 12px; }
  .wk mark { background: color-mix(in srgb, var(--cw-accent) 20%, transparent); color: inherit; border-radius: 3px; }
  /* A WIKI's name, over what is in it. */
  .wk .mast { padding-top: var(--cw-space-2); }
  .wk .mast h1 { font-family: var(--cw-font-read); font-size: clamp(1.9rem, 1.3rem + 2vw, 2.75rem); font-weight: 600; line-height: 1.12; letter-spacing: -.02em; overflow-wrap: anywhere; }
  .wk .mast.small h1 { font-size: clamp(1.6rem, 1.2rem + 1.4vw, 2.1rem); }
  .wk .mast p { margin: 6px 0 0; color: var(--cw-muted); }
  .wk .part { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-2); padding-top: var(--cw-space-3); }
  .wk .part > h2 { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px var(--cw-space-3); font-size: 1.125rem; }
  .wk .part > h2 > small { font-size: var(--cw-text-sm); font-weight: 400; letter-spacing: 0; color: var(--cw-muted); }
  /* WHERE TO START: the wiki's own page, on its colour. */
  .wk .start { display: grid; grid-template-columns: minmax(0, 1fr); border-radius: var(--cw-radius); background: var(--cw-accent-soft); }
  .wk .start > .lead { display: grid; gap: var(--cw-space-3); justify-items: start; align-content: start; padding: clamp(20px, 3.2vw, 36px); }
  .wk .start h2 { font-family: var(--cw-font-read); font-size: clamp(1.5rem, 1.2rem + 1vw, 2rem); font-weight: 600; line-height: 1.2; overflow-wrap: anywhere; }
  .wk .start h2 a { color: inherit; text-decoration: none; }
  .wk .start h2 a:hover { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: .15em; }
  .wk .start p { margin: 0; font-family: var(--cw-font-read); font-size: 1.125rem; line-height: 1.6; max-width: 66ch; }
  .wk .start .cw-btn { margin-top: var(--cw-space-2); padding: 9px 18px; }
  .wk .start > nav { display: grid; align-content: start; gap: 1px; padding: 0 clamp(20px, 3.2vw, 36px) clamp(20px, 3.2vw, 32px); }
  .wk .start > nav h3 { font-size: var(--cw-text-sm); margin-bottom: 6px; }
  .wk .start > nav a { padding: 6px 0; color: inherit; text-decoration: none; }
  .wk .start > nav a:hover { color: var(--cw-accent); text-decoration: underline; text-underline-offset: .2em; }
  @media (min-width: 900px) { .wk .start:has(> nav) { grid-template-columns: minmax(0, 1fr) 280px; } .wk .start > nav { padding: 44px 32px 32px 0; } }
  /* PAGES IN A LIST: two beside each other, a line over each. */
  .wk .entries { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr)); column-gap: 48px; }
  .wk .entries.one { grid-template-columns: minmax(0, 760px); }
  .wk .entry { display: grid; gap: 6px; align-content: start; padding: 18px 0 20px; border-top: 1px solid var(--cw-line); color: inherit; text-decoration: none; min-width: 0; }
  .wk .entry h3 { font-family: var(--cw-font-read); font-size: 1.25rem; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
  .wk .entry:hover h3 { color: var(--cw-accent); }
  .wk .entry > p { margin: 0; line-height: 1.55; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .wk .entry > p.soon { height: 2.9em; border-radius: var(--cw-radius-sm); background: var(--cw-hover); }
  .wk .entry .by { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 14px; color: var(--cw-muted); font-size: var(--cw-text-sm); }
  .wk .badge { display: inline-flex; align-items: center; color: var(--cw-muted); font-size: var(--cw-text-sm); }
  .wk .badge.warn { color: var(--cw-danger); }
  /* STILL TO WRITE: what a link in red names. */
  .wk .want { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); padding-top: 4px; }
  .wk .want > * { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px 7px 10px; border: 1px dashed color-mix(in srgb, var(--cw-danger) 55%, var(--cw-line)); border-radius: var(--cw-radius-pill); color: var(--cw-danger); font-size: var(--cw-text-sm); font-weight: 600; text-decoration: none; overflow-wrap: anywhere; }
  .wk .want > span { padding-left: 14px; }
  .wk .want > a:hover { background: color-mix(in srgb, var(--cw-danger) 8%, transparent); }
  /* EVERY PAGE, by its letter, in columns. */
  .wk .letters { columns: 240px 4; column-gap: 40px; border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-4); }
  .wk .letters > div { break-inside: avoid; margin-bottom: var(--cw-space-5); }
  .wk .letters h3 { font-family: var(--cw-font-read); font-size: 1.25rem; font-weight: 600; color: var(--cw-accent); }
  .wk .letters ul { list-style: none; margin: 0; padding: 0; }
  .wk .letters ul ul { padding-left: 14px; margin-left: 2px; border-left: 1px solid var(--cw-line); }
  .wk .letters :is(a, li > span) { display: flex; flex-wrap: wrap; gap: 0 8px; padding: 4px 0; color: inherit; text-decoration: none; overflow-wrap: anywhere; }
  .wk .letters li > span { color: var(--cw-muted); }
  .wk .letters a:hover { color: var(--cw-accent); text-decoration: underline; text-underline-offset: .2em; }
  /* WHOSE WIKIS. */
  .wk .wikis { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); gap: var(--cw-space-3); padding-top: 4px; }
  .wk .wikis > a { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--cw-space-3); align-items: center; padding: 14px; border-radius: var(--cw-radius); background: var(--wk-soft); color: inherit; text-decoration: none; }
  .wk .wikis > a:hover { background: var(--cw-accent-soft); }
  .wk .wikis > a > :first-child { grid-row: span 2; }
  .wk .wikis > a > b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wk .wikis > a > span:last-child { color: var(--cw-muted); font-size: var(--cw-text-sm); }
  .wk .asks { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px var(--cw-space-4); padding: 12px 16px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); }
  .wk .asks a { color: inherit; font-weight: 600; } .wk .asks a span { margin-left: 6px; font-weight: 400; color: var(--cw-muted); }
  .wk .acts { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
  .wk .nothing { display: grid; gap: var(--cw-space-4); } .wk .nothing p { margin: 0; max-width: 60ch; }

  /* A PAGE OPEN: its text in the middle, what is in it beside. */
  .wk .open { display: grid; grid-template-columns: minmax(0, 760px); gap: var(--cw-space-4) 72px; }
  .wk .open > .top, .wk .open > .main, .wk .open > .after { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); min-width: 0; }
  @media (min-width: 1000px) {
    .wk .open:has(> .toc) { grid-template-columns: minmax(0, 760px) 232px; }
    .wk .open:has(> .toc) > :not(.toc) { grid-column: 1; }
    .wk .open > .toc { grid-column: 2; grid-row: 1 / span 3; align-self: start; position: sticky; top: 92px; max-height: calc(100vh - 116px); overflow-y: auto; }
  }
  .wk .open h1 { font-family: var(--cw-font-read); font-size: clamp(2rem, 1.4rem + 2.2vw, 3rem); font-weight: 600; line-height: 1.1; letter-spacing: -.02em; overflow-wrap: anywhere; }
  .wk .crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; color: var(--cw-muted); font-size: var(--cw-text-sm); }
  .wk .crumbs a { color: inherit; text-decoration: none; font-weight: 600; padding: 4px 0; } .wk .crumbs a:hover { color: var(--cw-fg); text-decoration: underline; }
  .wk .tools { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
  .wk .tools .cw-btn { display: inline-flex; align-items: center; gap: 6px; }
  .wk .tools .end, .wk .crumbs .end { margin-left: auto; }
  .wk .meta { color: var(--cw-muted); font-size: var(--cw-text-sm); display: flex; flex-wrap: wrap; gap: 4px 6px; }
  .wk .top > .meta > * + *::before { content: "·"; margin-right: 6px; }
  .wk .toc { font-size: var(--cw-text-sm); }
  .wk .toc > summary { cursor: pointer; font-weight: 600; padding: 6px 0; }
  .wk .toc a { display: block; padding: 6px 0 6px calc(14px + var(--depth, 0) * 14px); border-left: 2px solid var(--cw-line); color: var(--cw-muted); text-decoration: none; cursor: pointer; overflow-wrap: anywhere; }
  .wk .toc a:hover { color: var(--cw-fg); }
  .wk .toc a[aria-current] { color: var(--cw-accent); border-left-color: var(--cw-accent); font-weight: 600; }
  @media (min-width: 1000px) { .wk .toc > summary { list-style: none; cursor: default; pointer-events: none; } .wk .toc > summary::-webkit-details-marker { display: none; } }
  @media (max-width: 999px) { .wk .toc { padding: 6px 16px; border-radius: var(--cw-radius); background: var(--wk-soft); } .wk .toc[open] { padding-bottom: 14px; } .wk .toc a { padding-block: 8px; } }
  .wk .text { font-family: var(--cw-font-read); font-size: 1.125rem; line-height: 1.7; min-width: 0; overflow-wrap: anywhere; }
  .wk .main .text { padding-right: 36px; }
  .wk .text :is(h1, h2) { font-size: 1.6rem; font-weight: 600; line-height: 1.25; margin: 0 0 .5em; }
  .wk .text h3 { font-family: var(--cw-font-read); font-size: 1.25rem; font-weight: 600; margin: 0 0 .4em; }
  .wk .text :is(h4, h5, h6) { font-size: 1.05rem; margin: 0 0 .3em; }
  .wk .text p { margin: 0 0 1em; }
  .wk .text :is(ul, ol) { margin: 0 0 1em; padding-left: 1.4em; } .wk .text li { margin: .3em 0; } .wk .text li > :is(ul, ol) { margin: 0; }
  .wk .text a:not(.wk-missing) { text-decoration-thickness: 1px; text-underline-offset: .18em; }
  .wk .text > :last-child, .wk .text > :last-child > :last-child { margin-bottom: 0; }
  .wk .sec { position: relative; scroll-margin-top: 92px; }
  .wk .sec + .sec, .wk .sec + .box, .wk .box + .sec { margin-top: 2.6rem; }
  .wk .sec.sub + .sec.sub, .wk .sec + .sec.sub { margin-top: 1.7rem; }
  .wk .sec > .edit { position: absolute; top: -1px; right: -6px; border: 0; background: none; cursor: pointer; color: var(--cw-muted); padding: 9px; line-height: 0; border-radius: var(--cw-radius-sm); }
  .wk .sec > .edit:hover, .wk .sec > .edit:focus-visible { background: var(--cw-hover); color: var(--cw-fg); }
  .wk a.wk-missing { color: var(--cw-danger); text-decoration: underline dotted; text-underline-offset: .18em; }
  .wk .after { margin-top: 40px; gap: var(--cw-space-5); }
  .wk .after section { border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-4); }
  .wk .after h2 { font-size: 1rem; margin-bottom: 6px; }
  .wk .after .to { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr)); gap: 0 24px; }
  .wk .after .to a { padding: 6px 0; color: var(--cw-accent); text-decoration: none; overflow-wrap: anywhere; } .wk .after .to a:hover { text-decoration: underline; text-underline-offset: .2em; }
  .wk .said { color: var(--cw-danger); margin: 0; } .wk .said.ok, .wk .none { color: var(--cw-muted); }

  /* WRITING, SUGGESTIONS, CONFLICTS. */
  .wk .box { border: 1px solid var(--cw-line); border-radius: var(--cw-radius); padding: var(--cw-space-3) var(--cw-space-4); display: grid; gap: var(--cw-space-2); background: var(--cw-surface); }
  .wk .editing.box { border: 0; padding: 0; background: none; gap: var(--cw-space-3); }
  .wk .box.conflict { border-color: var(--cw-danger); }
  .wk .box h4 { margin: 0; font-size: 1rem; }
  .wk .heads { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--cw-space-2); }
  .wk .head { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); padding: var(--cw-space-3); display: grid; gap: 6px; align-content: start; min-width: 0; }
  .wk details > summary { cursor: pointer; }
  dialog.wk-history { width: min(680px, calc(100vw - 32px)); box-sizing: border-box; max-height: calc(100vh - 32px); padding: var(--cw-space-5); grid-template-rows: auto minmax(0, 1fr) auto; gap: var(--cw-space-4); }
  dialog.wk-history[open] { display: grid; }
  dialog.wk-history h3 { margin: 0; font-family: var(--cw-font-read); font-size: 1.5rem; font-weight: 600; overflow-wrap: anywhere; }
  dialog.wk-history .list { overflow-y: auto; }
  dialog.wk-history .v { position: relative; display: grid; gap: 6px; margin-left: 5px; padding: 0 4px 22px 22px; border-left: 2px solid var(--cw-line); }
  dialog.wk-history .v::before { content: ""; position: absolute; left: -7px; top: 5px; width: 12px; height: 12px; border-radius: 50%; background: var(--cw-line); }
  dialog.wk-history .v.now::before { background: var(--cw-accent); }
  dialog.wk-history .v .who { font-size: var(--cw-text-sm); color: var(--cw-muted); display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--cw-space-2); align-items: center; }
  dialog.wk-history .v .b { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 7.5em; overflow: hidden; font-size: var(--cw-text-sm); }
}`;
