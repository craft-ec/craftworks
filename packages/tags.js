// TAGS, a component: what a post, an article or anything else is about, made easy to put on, to browse by and to follow
// (onlyabrak, 12-27: "media has schema / categories. tags is the equivalent for post / blog / board"). What a tag IS is
// `items`' (`normalTags`: one word, its author's, on the item); its PUBLIC LIST is a catalog as a genre's (`kinds`, `catalog`).
// - SUGGESTED as it is typed, so one thing has one tag ("recipe", not "recipes" too): yours, the space's, then those in use
//   in public. A tag of anything private is offered to nobody but whoever may read that item; an adult item's to nobody.
// - CHIPS over a list: YOUR TAGS in your order, then those most used in what the list has read so far.
// - YOUR TAGS (`edge.prefs` "tags", the account's, on every device): first on Board's and Blog's front pages, each with a row
//   of its newest; their new public items are in Following too (`items.feed`). Nobody is told of it.
//
//   const tags = await ctx.require("tags");
//   tags.suggesting(input, { space, domain })   // a tags field with what to add under it: the element to show
//   await tags.suggest("rec", { space, domain, not })          // ["recipe", …]
//   await tags.yours()   await tags.follow(tag, on)   await tags.choose()   // (`choose`: the window to pick and order them)
//   tags.followButton(tag, on, done)             // Follow, a button
//   tags.saw(place, items)                       // what a list has read, counted for its chips
//   tags.bar(place, { mine, now, href, chosen })    // the chips (null: nothing to choose from)
//   await tags.rows(mine, { kinds, only })       // [{ tag, items }]: the newest of each of the first few
//   tags.shelves(rows, { href, open })           // …drawn
const [ROWS, EACH, CHIPS, MOST] = [4, 10, 10, 20];

export async function start(ctx) {
  const [items, theme, kinds, M, edge, catalog, cards] = await Promise.all(["items", "theme", "kinds", "media-catalog", "edge", "catalog", "cards"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const style = h("style", { textContent: `@layer components {
    .cw-tagbar { display: flex; align-items: center; gap: var(--cw-space-2); overflow-x: auto; scrollbar-width: none; margin-inline: calc(-1 * var(--cw-gutter)); padding: 2px var(--cw-gutter); min-width: 0; }
    .cw-tagbar > * { flex: none; box-sizing: border-box; min-height: 34px; display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: 0; border-radius: var(--cw-radius-pill); background: var(--cw-hover); color: var(--cw-fg); font: inherit; font-size: var(--cw-text-sm); font-weight: 600; line-height: 1.3; text-decoration: none; cursor: pointer; }
    .cw-tagbar > :hover { background: var(--cw-pressed); }
    .cw-tagbar > [aria-current] { background: var(--cw-fg); color: var(--cw-bg); }
    .cw-tagbar > .own:not([aria-current]) { background: var(--cw-accent-soft); }
    .cw-tagbar > button { background: none; color: var(--cw-muted); }
    @media (pointer: coarse) { .cw-tagbar > * { min-height: 44px; } }
    .cw-tagrows { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); }
    .cw-tagrows section { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); }
    .cw-tagrows header { display: flex; align-items: baseline; gap: var(--cw-space-3); }
    .cw-tagrows h2 { flex: 1; margin: 0; font-size: var(--cw-text-lg); min-width: 0; overflow-wrap: anywhere; }
    .cw-tagrows header a { color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 600; text-decoration: none; }
    .cw-tagrows header a:hover { color: var(--cw-fg); text-decoration: underline; }
    .cw-tagrows .line { display: grid; grid-auto-flow: column; grid-auto-columns: min(250px, 72vw); gap: var(--cw-space-3); overflow-x: auto; scroll-snap-type: x proximity; scroll-padding-inline: var(--cw-gutter); scrollbar-width: none; margin-inline: calc(-1 * var(--cw-gutter)); padding: 2px var(--cw-gutter); }
    .cw-tagrows .one { scroll-snap-align: start; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: 6px; box-sizing: border-box; height: 148px; padding: var(--cw-space-3) var(--cw-space-4); border-radius: var(--cw-radius); background: var(--cw-chrome); color: var(--cw-fg); text-decoration: none; overflow: hidden; }
    .cw-tagrows .one:hover { background: var(--cw-hover); }
    .cw-tagrows .one b { font-weight: 600; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
    .cw-tagrows .one p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); overflow: hidden; overflow-wrap: anywhere; }
    .cw-tagrows .one .shot { min-height: 0; border-radius: var(--cw-radius-sm); overflow: hidden; }
    .cw-tagrows .one .shot img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .cw-tagrows .one .s { color: var(--cw-muted); font-size: var(--cw-text-xs); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cw-tagin { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
    .cw-tagin > input { width: 100%; box-sizing: border-box; }
    .cw-tagin .offer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-tagin .offer:empty { display: none; }
    .cw-tagin .offer button { font: inherit; font-size: var(--cw-text-sm); padding: 4px 12px; border: 0; border-radius: var(--cw-radius-pill); background: var(--cw-hover); color: var(--cw-fg); cursor: pointer; }
    .cw-tagin .offer button:hover { background: var(--cw-pressed); }
    @media (pointer: coarse) { .cw-tagin .offer button { min-height: 40px; } }
    dialog.cw-tagdlg { width: min(460px, 94vw); box-sizing: border-box; max-height: 90dvh; overflow-y: auto; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-bg); color: var(--cw-fg); padding: var(--cw-space-5); }
    .cw-tagdlg::backdrop { background: var(--cw-scrim); }
    .cw-tagdlg > form { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); }
    .cw-tagdlg :is(h2, p) { margin: 0; }
    .cw-tagdlg p { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-tagdlg p.said { color: var(--cw-danger); }
    .cw-tagdlg p:empty { display: none; }
    .cw-tagdlg ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
    .cw-tagdlg li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; align-items: center; gap: 4px; }
    .cw-tagdlg li b { font-weight: 600; overflow-wrap: anywhere; }
    .cw-tagdlg .add { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--cw-space-2); align-items: start; }
    .cw-tagdlg .foot { display: flex; justify-content: flex-end; gap: var(--cw-space-2); }
}` });
  document.head.append(style);
  const isWord = t => kinds.wordTags([t]).length > 0; // (a rating is no tag to follow or suggest)
  const own = it => (kinds.ratingOf(it) === "adult" ? [] : kinds.wordTags(it));

  // ---- YOURS
  const prefs = () => edge.prefs();
  const listOf = xs => items.normalTags((Array.isArray(xs) ? xs : []).filter(t => typeof t === "string").join(" ")).filter(isWord);
  const yours = async () => listOf(await (await prefs()).get("tags"));
  const save = async list => (await prefs()).set("tags", listOf(list));
  async function follow(tag, on) {
    const now = await yours();
    if (on && now.length >= MOST) throw new Error(`${MOST} tags is the most: take one off first (Choose tags).`);
    await save(on ? [...now.filter(t => t !== tag), tag] : now.filter(t => t !== tag));
  }

  // FOLLOW a tag, a button (`on`: it is one of yours; `done`: called once that changed).
  function followButton(tag, on, done = () => {}) {
    const label = () => (on ? ` Following #${tag}` : ` Follow #${tag}`);
    const b = h("button", { type: "button", className: "cw-btn", ariaPressed: String(on), title: "New public posts with it show under Following, and it is one of your tags on Board and Blog" }, icon(on ? "check" : "plus"), label());
    b.onclick = () => {
      b.disabled = true;
      ctx.background(`tags: follow`, follow(tag, !on).then(() => ((on = !on), b.replaceChildren(icon(on ? "check" : "plus"), label()), (b.ariaPressed = String(on)), done(on))).finally(() => (b.disabled = false)));
    };
    return b;
  }

  // ---- SUGGESTED
  // How often each tag is on what this person may read there: theirs, a space's, what is newest in public. Read when a tags
  // field is first used, then held (`ctx.held`).
  const TAGGED = kinds.inCatalog("tag");
  const reads = new Map();
  const used = (key, src, count) => {
    if (!reads.has(key))
      reads.set(key, ctx.held(async () => {
        const list = await items.feed(src, { kinds: TAGGED, sort: "new", count });
        const n = new Map();
        for (const it of list) for (const t of own(it)) n.set(t, (n.get(t) ?? 0) + 1);
        return ctx.stated(n, list.state);
      }));
    return ctx.optional("tags: in use", reads.get(key)(), () => new Map());
  };
  async function suggest(q = "", { space = null, domain = "text", not = [], whole = false } = {}) {
    const [word = ""] = items.normalTags(q);
    if (String(q).trim() && !word) return [];
    const key = M.norm(word);
    const no = new Set([...not, ...(whole ? [] : [word])]); // (what is written whole already is no suggestion; `whole`: it is, a search)
    // It starts as what is typed; or what is typed is it and a little more ("recipes": "recipe").
    const fits = t => {
      const k = M.norm(t);
      return !key ? 1 : k === key ? 3 : k.startsWith(key) ? 2 : k.length >= 3 && key.startsWith(k) && key.length - k.length <= 3 ? 1 : 0;
    };
    const names = async d => {
      if (key.length < 2) return [];
      const got = await catalog.names("tag", d, { at: word });
      return got.names.map(n => n[0]).filter(t => items.normalTags(t)[0] === t);
    };
    const [mine, my, theirs, open, listed] = await Promise.all([
      ctx.optional("tags: yours", yours(), () => []),
      used("yours", { yours: true }, 100),
      space ? used(`space ${space}`, { space }, 100) : new Map(),
      used("public", { home: true }, 40),
      Promise.all([...new Set(["text", domain])].map(names)).then(x => x.flat()),
    ]);
    const all = new Map();
    const add = (t, from, n = 0) => {
      const f = !no.has(t) && fits(t);
      if (f && !all.has(t)) all.set(t, [from, f, n]);
    };
    for (const [t, n] of theirs) add(t, 3, n);
    for (const t of mine) add(t, 2, 1e6);
    for (const [t, n] of my) add(t, 2, n);
    for (const [t, n] of open) add(t, 1, n);
    for (const t of listed) add(t, 0);
    return [...all].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1] || b[1][2] - a[1][2] || a[0].length - b[0].length).slice(0, 8).map(x => x[0]);
  }
  // A TAGS FIELD (words with commas between), and under it what fits the word being written: pressed, it takes its place.
  // (`one`: a single tag's field; `picked(tag)`: what a press does there instead.)
  function suggesting(input, { space = null, domain = "text", one = false, picked = null } = {}) {
    const offer = h("div", { className: "offer" });
    const parts = () => {
      const at = input.selectionStart ?? input.value.length;
      const from = Math.max(...[",", " "].map(c => input.value.lastIndexOf(c, at - 1))) + 1;
      const rest = /^[^,\s]*/.exec(input.value.slice(from))[0].length;
      return { before: input.value.slice(0, from), word: input.value.slice(from, from + rest), after: input.value.slice(from + rest) };
    };
    const put = t => {
      if (picked) return picked(t);
      const { before, after } = parts();
      if (one) input.value = t;
      else {
        const had = before.trim().replace(/,$/, "");
        const more = after.replace(/^[,\s]+/, "");
        input.value = `${had ? `${had}, ` : ""}${t}, ${more}`;
      }
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    let asked = 0;
    let timer = null;
    const look = async () => {
      const n = ++asked;
      const { word, before, after } = parts();
      const list = await suggest(word, { space, domain, not: one ? [] : items.normalTags(`${before} ${after}`) });
      if (n !== asked) return;
      const key = list.join();
      if (offer.dataset.k === key) return;
      offer.dataset.k = key;
      offer.replaceChildren(...(list.length ? [h("span", { textContent: "In use:" }), ...list.map(t => h("button", { type: "button", textContent: `#${t}`, onclick: e => (e.preventDefault(), put(t)) }))] : []));
    };
    const soon = () => (clearTimeout(timer), (timer = setTimeout(() => ctx.background("tags: suggested", look()), 200)));
    input.addEventListener("input", soon);
    input.addEventListener("focus", soon);
    return h("div", { className: "cw-tagin" }, input, offer);
  }

  // ---- OVER A LIST
  // What each place's list has read so far (`place`: a key of its own), each item once.
  const seen = new Map(); // place → Map(ref → its tags)
  function saw(place, list) {
    const m = seen.get(place) ?? seen.set(place, new Map()).get(place);
    for (const it of list) m.set(it.ref, own(it));
  }
  function most(place, not = []) {
    const n = new Map();
    for (const ts of (seen.get(place) ?? new Map()).values()) for (const t of ts) n.set(t, (n.get(t) ?? 0) + 1);
    return [...n].filter(([t]) => !not.includes(t)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0]);
  }
  // (`mine`: this person's, or [] where the list is not a front page; `now`: the tag the list is of; `href(tag)`: its page,
  // `href(null)`: all of them; `chosen`: called once they were changed here — null: not offered. No numbers: only what was
  // read is counted.)
  function bar(place, { mine = [], now = null, href, chosen = null }) {
    const others = most(place, mine).slice(0, CHIPS);
    if (now && !mine.includes(now) && !others.includes(now)) others.unshift(now);
    if (!mine.length && !others.length && !chosen) return null;
    const chip = (t, cls = "") => h("a", { className: cls, href: href(t), textContent: t ? `#${t}` : "All", ...(t === now ? { ariaCurrent: "page" } : {}) });
    // (Choosing them beside one's own, in sight on a phone too; the one open, to follow.)
    const pick = chosen ? [h("button", { type: "button", onclick: async () => (await choose({ offered: others })) && chosen() }, icon("edit"), mine.length ? "Your tags" : "Choose tags"), ...(now && !mine.includes(now) ? [followButton(now, false, chosen)] : [])] : [];
    const el = h("nav", { className: "cw-tagbar", ariaLabel: "Tags" }, chip(null), ...mine.map(t => chip(t, "own")), ...pick, ...others.map(t => chip(t)));
    // (The one open in sight, however far along it is: once it is laid out.)
    new ResizeObserver((es, ro) => { const on = el.querySelector("[aria-current]"); if (!el.clientWidth) return; ro.disconnect(); if (on) el.scrollLeft = on.offsetLeft - el.offsetLeft - 60; }).observe(el);
    return el;
  }
  const readRow = (tag, { kinds: ks, only }) => ctx.optional("tags: a row", items.feed({ tagged: tag }, { kinds: ks, sort: "new", tag, count: EACH }).then(list => list.filter(only ?? (() => true))), () => []);
  const rows = async (mine, o) => (await Promise.all(mine.slice(0, ROWS).map(async tag => ({ tag, items: await readRow(tag, o) })))).filter(r => r.items.length);
  const picture = it => { const f = it.files?.find(f => f?.preview); return f ? h("span", { className: "shot" }, h("img", { src: f.preview, alt: "" })) : null; };
  const words = it => String(it.body ?? "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(?:#{1,6}|>|[-*+])\s+/gm, "").replace(/[*_`~|]+/g, "").trim().slice(0, 200);
  const shelves = (list, { href, open }) =>
    h("div", { className: "cw-tagrows" }, ...list.map(({ tag, items: its }) =>
      h("section", { ariaLabel: `#${tag}` }, h("header", {}, h("h2", { textContent: `#${tag}` }), h("a", { href: href(tag), textContent: "See all" })),
        h("div", { className: "line" }, ...its.map(it => h("a", { className: "one", href: open(it) }, h("b", { textContent: it.title || "Untitled" }), picture(it) ?? h("p", { textContent: words(it) }), h("span", { className: "s" }, cards.author(it.by), ` · ${cards.ago(it.at)}`)))))));

  // YOUR TAGS, picked and put in order: a window. True: they were changed.
  function choose({ offered = [] } = {}) {
    return new Promise(done => {
      ctx.background("tags: chosen", (async () => {
        const list = [...(await yours())];
        const was = list.join();
        const said = h("p", { className: "said", role: "alert" });
        const ol = h("ol", {});
        const input = h("input", { ariaLabel: "A tag to add", placeholder: "cooking", autocomplete: "off", maxLength: 60 });
        const free = h("div", { className: "cw-tagin" });
        const add = t => {
          said.textContent = "";
          for (const x of t.filter(isWord)) if (!list.includes(x)) list.length < MOST ? list.push(x) : (said.textContent = `${MOST} is the most: take one off first.`);
          draw();
        };
        const typed = () => (add(items.normalTags(input.value)), (input.value = ""), input.focus());
        const draw = (focus = null) => {
          const flat = (name, label, run, disabled = false) => h("button", { type: "button", className: "cw-btn icon", ariaLabel: label, title: label, disabled, onclick: run }, icon(name));
          const move = (i, by) => () => (list.splice(i + by, 0, list.splice(i, 1)[0]), draw([list[i + by], by]));
          ol.replaceChildren(...list.map((t, i) => h("li", {}, h("b", { textContent: `#${t}` }), flat("up", `Move #${t} up`, move(i, -1), i === 0), flat("down", `Move #${t} down`, move(i, 1), i === list.length - 1), flat("close", `Take #${t} off`, () => (list.splice(i, 1), draw())))));
          if (focus) [...(ol.children[list.indexOf(focus[0])]?.querySelectorAll("button") ?? [])].slice(...(focus[1] < 0 ? [0, 2] : [1, 2])).find(b => !b.disabled)?.focus();
          const rest = offered.filter(t => !list.includes(t));
          free.replaceChildren(rest.length ? h("div", { className: "offer" }, h("span", { textContent: "In use here:" }), ...rest.map(t => h("button", { type: "button", textContent: `#${t}`, onclick: () => add([t]) }))) : "");
        };
        input.onkeydown = e => e.key === "Enter" && (e.preventDefault(), typed());
        const go = h("button", { type: "submit", className: "cw-btn primary", textContent: "Save" });
        let changed = false;
        const act = theme.action(go, async () => {
          if (input.value.trim()) add(items.normalTags(input.value));
          if (list.join() !== was) await save(list), (changed = true);
        }, { busy: "Saving…", done: "Saved ✓" });
        const d = h("dialog", { className: "cw-tagdlg", ariaLabel: "Your tags" }, h("form", { onsubmit: e => (e.preventDefault(), act().then(() => d.close(), async err => (said.textContent = (await ctx.say(err)) ?? ""))) },
          h("h2", { textContent: "Your tags" }),
          h("p", { textContent: "First on Board's and Blog's front pages, in this order. New public posts with them also show under Following. Only you see this list." }),
          ol, h("div", { className: "add" }, suggesting(input, { one: true }), h("button", { type: "button", className: "cw-btn", textContent: "Add", onclick: typed })), free, said,
          h("div", { className: "foot" }, h("button", { type: "button", className: "cw-btn", textContent: "Cancel", onclick: () => d.close() }), go)));
        d.onclose = () => (d.remove(), done(changed));
        draw();
        document.body.append(d);
        d.showModal();
      })().catch(e => (done(false), Promise.reject(e))));
    });
  }
  return { suggest, suggesting, yours, follow, followButton, choose, saw, most, bar, rows, shelves };
}
