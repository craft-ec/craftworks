// STUDIO, a page: where a person MANAGES what they uploaded — videos, audio, images and books, wherever they put them (their
// own, and each space's) — as Video, Audio, Image and Book are where it is watched, heard and read.
//   `#/studio`, `#/studio/<video|audio|image|book>`   UPLOADS: every one in a list, found, sorted, several changed at once;
//                       what is being uploaded now, and every DRAFT, above them
//   `…/up/<type>`       UPLOAD (owner 12-29: here, not in the app it is watched in): `…/in/<space>` into that one,
//                       `…/for/<request>` what somebody asks for, `…/draft/<id>` one not finished goes on
//   `…/e/<ref>`         ONE: its details, cover, who sees it and who may comment; its captions, its file replaced, its numbers
//   `…/comments`        what people wrote on them, newest first, answered here
//   `…/stats`           their numbers: the same counts everyone sees. Never who viewed (owner 12-25).
// Nothing here is a second way to do a thing: details are `media-details`', who sees it `audience`'s and `share`'s, many at
// once `bulk`'s, a file's upload `publishing`'s, captions the Caption app's. UI only.
const PAGE = 50;
const DOMAINS = ["video", "audio", "image", "book"];

export async function mount(ctx, el) {
  const [items, kinds, theme, space, cards, where, M, subs, publishing, bulk, rating] = await Promise.all(["items", "kinds", "theme", "space", "cards", "where", "media-catalog", "caption-store", "publishing", "bulk", "rating"].map(n => ctx.require(n)));
  const { h, icon, head, blank, state, when } = theme;
  const ALL = DOMAINS.flatMap(d => kinds.inDomain(d));
  const nameOf = d => kinds.domainName(d);
  const me = await space.me(); // (someone logged in: a visitor has `login-page` in its place)
  el.innerHTML = `
    <style>@layer apps {
      .st { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); max-width: 1240px; margin-inline: auto; }
      /* (The upload page: the form has its own look, and none of the list's.) */
      .st-up { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); max-width: 1080px; margin-inline: auto; }
      .st .s { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; overflow-wrap: anywhere; }
      .st .said { color: var(--cw-danger); margin: 0; } .st .said:empty { display: none; }
      .st h2 { margin: 0; font-size: var(--cw-text-lg); }
      .st .row { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
      .st .types { display: flex; gap: var(--cw-space-2); overflow-x: auto; scrollbar-width: none; margin-inline: calc(-1 * var(--cw-gutter)); padding: 2px var(--cw-gutter); }
      .st .types :is(a, button) { flex: none; padding: 7px 14px; border: 0; font: inherit; cursor: pointer; border-radius: var(--cw-radius-pill); background: var(--cw-hover); color: var(--cw-fg); text-decoration: none; font-size: var(--cw-text-sm); font-weight: 600; }
      .st .types :is(a, button):hover { background: var(--cw-pressed); }
      .st .types :is([aria-current], [aria-pressed="true"]) { background: var(--cw-fg); color: var(--cw-bg); }
      .st .find { display: grid; grid-template-columns: minmax(180px, 1fr) repeat(4, auto); gap: var(--cw-space-2); }
      .st .find > * { min-width: 0; box-sizing: border-box; min-height: 38px; }
      .st .up { position: relative; }
      .st .up > summary { display: inline-flex; align-items: center; gap: 6px; list-style: none; cursor: pointer; }
      .st .up > summary::-webkit-details-marker { display: none; }
      .st .up > div { position: absolute; right: 0; top: calc(100% + 4px); z-index: 6; display: grid; min-width: 170px; padding: 6px; background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); }
      .st .up > div a { display: flex; align-items: center; gap: 10px; padding: 9px 12px; color: var(--cw-fg); text-decoration: none; border-radius: var(--cw-radius-sm); }
      .st .up > div a:hover { background: var(--cw-hover); }
      /* THE LIST: a line each; its columns under their names, on a phone what they say in one line. */
      .st .line { display: grid; grid-template-columns: 28px minmax(0, 1fr) 156px 104px 64px 78px 64px; gap: var(--cw-space-3); align-items: center; padding: 10px var(--cw-space-2); border-top: 1px solid var(--cw-line); }
      .st .line:not(.top):hover { background: var(--cw-hover); }
      .st .line.on { background: var(--cw-accent-soft); }
      .st .line.top { border: 0; padding-block: 0 6px; color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 600; }
      .st .line > .num { text-align: right; font-variant-numeric: tabular-nums; }
      .st .line > .cell { font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
      .st .line .it { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: var(--cw-space-3); align-items: center; color: inherit; text-decoration: none; min-width: 0; }
      .st .line .it > span:last-child { display: grid; gap: 2px; min-width: 0; }
      .st .line .it b { font-weight: 600; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .st .line .it:hover b { text-decoration: underline; }
      .st .pic { position: relative; display: grid; place-items: center; justify-self: center; height: 63px; width: 112px; overflow: hidden; border-radius: var(--cw-radius-sm); background: var(--cw-accent-soft); }
      .st .pic.audio, .st .pic.image { width: 63px; } .st .pic.book { width: 46px; }
      .st .pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .st .pic i { position: absolute; right: 4px; bottom: 4px; padding: 0 4px; border-radius: 4px; background: rgba(0, 0, 0, .75); color: #fff; font: 600 var(--cw-text-xs)/1.5 var(--cw-font); font-variant-numeric: tabular-nums; }
      .st .small { display: none; }
      .st .lacks { color: var(--cw-accent); }
      .st .tick { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; background: none; cursor: pointer; border-radius: var(--cw-radius-sm); }
      .st .tick > span { display: grid; place-items: center; width: 18px; height: 18px; box-sizing: border-box; border: 1.5px solid var(--cw-muted); border-radius: 5px; color: transparent; }
      .st .tick > span svg { width: 14px; height: 14px; stroke-width: 3; }
      .st .tick[aria-checked="true"] > span { background: var(--cw-accent); border-color: var(--cw-accent); color: var(--cw-accent-fg); }
      .st .chosen { position: sticky; bottom: 0; z-index: 5; display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; padding: var(--cw-space-3); background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); }
      .st .chosen[hidden] { display: none; }
      .st .chosen > b { margin-right: auto; }
      .st .chosen > .s, .st .chosen > .said { flex: 1 0 100%; }
      .st .danger { color: var(--cw-danger); }
      .st .jobs { display: grid; gap: var(--cw-space-2); } .st .jobs:empty { display: none; }
      .st .job { display: grid; gap: 6px; padding: var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); }
      .st .job > div { display: flex; justify-content: space-between; gap: var(--cw-space-3); }
      .st .bar { height: 6px; border-radius: 3px; overflow: hidden; background: var(--cw-hover); }
      .st .bar i { display: block; height: 100%; background: var(--cw-accent); transition: width .3s; }
      .st .drafts { display: grid; gap: var(--cw-space-2); padding-bottom: var(--cw-space-3); } .st .drafts[hidden] { display: none; }
      .st .draft { display: grid; grid-template-columns: 112px minmax(0, 1fr) auto; gap: var(--cw-space-3); align-items: center; padding: var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); }
      .st .draft .what { display: grid; gap: 4px; min-width: 0; } .st .draft .what > b { font-weight: 600; overflow-wrap: anywhere; }
      .st .draft .pic { box-shadow: 0 0 0 1px var(--cw-line); }
      .st .more { justify-self: center; }
      .st .none { display: grid; justify-items: center; gap: var(--cw-space-3); padding: 48px var(--cw-space-3); text-align: center; }
      .st .none > .round { width: 88px; height: 88px; border-radius: 50%; overflow: hidden; }
      .st .none > p { margin: 0; max-width: 40ch; }
      .st .find[hidden] { display: none; }
      /* ONE: its form, beside what it is and what else can be done. */
      .st .one { display: grid; grid-template-columns: minmax(0, 1fr) minmax(260px, 340px); gap: 40px; align-items: start; }
      .st .one aside { display: grid; gap: var(--cw-space-5); position: sticky; top: var(--cw-space-3); }
      .st .one aside section { display: grid; gap: var(--cw-space-2); justify-items: start; }
      .st .nums { display: grid; grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); gap: var(--cw-space-4); margin: 0; width: 100%; }
      .st .nums div { display: grid; }
      .st .nums dt { order: 2; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .st .nums dd { margin: 0; font-size: var(--cw-text-2xl); font-weight: 700; font-variant-numeric: tabular-nums; }
      .st aside .nums { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--cw-space-3); }
      .st aside .nums dd { font-size: var(--cw-text-lg); }
      .st label.file { position: relative; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
      .st label.file > input { position: absolute; width: 1px; height: 1px; opacity: 0; }
      .st label.file:focus-within { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
      .st .seen { border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-4); }
      /* COMMENTS */
      .st .talk { display: grid; gap: 6px; padding: var(--cw-space-3) 0; border-top: 1px solid var(--cw-line); }
      .st .talk .what { margin: 0; overflow-wrap: anywhere; white-space: pre-line; }
      .st .talk form { display: grid; gap: var(--cw-space-2); }
      .st .talk textarea { width: 100%; box-sizing: border-box; min-height: 70px; }
      .st .scroll { overflow-x: auto; }
      .st table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
      .st :is(th, td) { text-align: right; padding: var(--cw-space-2); border-bottom: 1px solid var(--cw-line); white-space: nowrap; }
      .st th { color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 600; }
      .st :is(th, td):first-child { text-align: left; white-space: normal; min-width: 13em; padding-left: 0; overflow-wrap: anywhere; }
      @media (max-width: 860px) {
        .st .find { grid-template-columns: repeat(2, minmax(0, 1fr)); } .st .find > input { grid-column: 1 / -1; }
        .st .line { grid-template-columns: 28px minmax(0, 1fr); gap: var(--cw-space-2); padding-inline: 0; }
        .st .line > .cell, .st .line > .num { display: none; }
        .st .line .it { grid-template-columns: 96px minmax(0, 1fr); }
        .st .pic { width: 96px; height: 54px; } .st .pic.audio, .st .pic.image { width: 54px; } .st .pic.book { width: 38px; }
        .st .small { display: block; }
        .st .draft { grid-template-columns: 96px minmax(0, 1fr); } .st .draft > .row { grid-column: 1 / -1; }
        .st .one { grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); } .st .one aside { position: static; }
        .st .chosen { bottom: var(--cw-space-2); }
      }
      /* A FINGER: as big to press as it is comfortable, drawn as it was. */
      @media (pointer: coarse) {
        .st .tick { width: 44px; height: 44px; margin: -8px; }
        .st :is(.types a, .types button, .up > div a) { min-height: 44px; box-sizing: border-box; display: inline-flex; align-items: center; }
        .st :is(.find > *, .find select, .cw-btn, .row > .cw-btn) { min-height: 44px; }
      }
      @media (prefers-reduced-motion: reduce) { .st .bar i { transition: none; } }
    }</style>
    <div class="st"></div>`;
  const root = el.querySelector(".st");
  let at = null;
  let view = null; // the list open, stopped when the page changes
  let quit = null; // what else of it to stop
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const spent = s => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);
  const mainOf = it => it.files?.find(f => f?.duration || f?.preview) ?? it.files?.[0] ?? null;
  const domainOf = it => kinds.domain(it.kind);
  const editHref = ref => `#/studio/e/${encodeURIComponent(ref)}`;
  const button = (textContent, onclick, cls = "") => h("button", { type: "button", className: `cw-btn${cls}`, textContent, onclick });
  const pic = it => {
    const f = mainOf(it);
    return h("span", { className: `pic ${domainOf(it)}` }, f?.preview ? h("img", { src: f.preview, alt: "", loading: "lazy" }) : blank(domainOf(it)), f?.duration ? h("i", { textContent: cards.clock(f.duration) }) : null);
  };

  // WHOSE EACH IS: its space, and who sees it, from what the item says and the spaces one is in.
  let spaces = new Map(); // id → { sp, name }
  async function readSpaces() {
    spaces = new Map(await Promise.all((await space.mine()).map(async sp => [sp.id, { sp, name: await space.shown(sp) }])));
  }
  const homeOf = it => (it.board ? (items.homeIdOf(spaces.get(it.board.id)?.sp.group) ?? (spaces.get(it.board.id)?.sp.group ? null : it.board.id)) : null);
  const placeName = it => (homeOf(it) ? (spaces.get(homeOf(it))?.name ?? it.board?.name ?? "A space") : null);
  const seenBy = it => {
    if (!it.board) return it.private ? "Only you" : "Everyone";
    const sp = spaces.get(it.board.id)?.sp;
    const g = String(sp?.group ?? "");
    if (sp?.circle) return sp.circle === "friends" ? "Your friends" : "Your followers";
    if (g.startsWith("item:")) return "You and chosen people";
    if (g.startsWith("audience:")) return "Some members";
    return it.pub ? "Everyone" : "Members";
  };
  const isOpen = it => seenBy(it) === "Everyone";

  // EVERYTHING UPLOADED (`items.feed` { yours }: one's own list first, its places behind it), and which have captions.
  const readAll = async ks => {
    await readSpaces();
    return items.feed.strict({ yours: true }, { kinds: ks, sort: "new", window: "all" });
  };

  // ── UPLOADS ── (what is looked for stays as one goes from kind to kind, and back from one)
  const want = { q: "", seen: "", place: "", lacks: "", sort: "new" };
  const chosen = new Set();
  let shown = PAGE;
  const SORTS = { new: ["Newest first", (a, b) => b.at - a.at], old: ["Oldest first", (a, b) => a.at - b.at], title: ["By title", (a, b) => String(a.title).localeCompare(String(b.title), undefined, { numeric: true })], views: ["Most viewed", (a, b) => (b.counts?.view ?? 0) - (a.counts?.view ?? 0) || b.at - a.at], talk: ["Most comments", (a, b) => (b.comments ?? 0) - (a.comments ?? 0) || b.at - a.at] };
  async function uploads(type) {
    const ks = type ? kinds.inDomain(type) : ALL;
    let all = [];
    let words = new Map(); // item → how many captions of one's own
    const LACKS = {
      cover: ["No cover", it => domainOf(it) !== "image" && !mainOf(it)?.preview],
      body: ["No description", it => !it.cut && !String(it.body ?? "").trim()],
      details: ["No details", it => ["video", "audio"].includes(domainOf(it)) ? loose.has(it.ref) : domainOf(it) === "book" && !M.details(it).author],
      words: ["No captions or lyrics", it => ["video", "audio"].includes(domainOf(it)) && !words.get(it.ref)],
    };
    let loose = new Set();
    const host = h("div");
    const found = () => {
      const q = M.norm(want.q);
      return all
        .filter(it => (!q || M.norm([it.title, it.body, ...kinds.wordTags(it), ...Object.values(it.meta ?? {}).filter(v => typeof v === "string"), kinds.of(it.kind)?.label].join(" ")).includes(q))
          && (!want.seen || isOpen(it) === (want.seen === "open")) && (!want.place || (homeOf(it) ?? "own") === want.place) && (!want.lacks || LACKS[want.lacks][1](it)))
        .sort(SORTS[want.sort][1]);
    };
    const paint = () => host.replaceChildren(...lines());
    const pick = (name, first, options) => {
      const s = h("select", { className: "field", ariaLabel: first, onchange: () => ((want[name] = s.value), (shown = PAGE), paint()) }, ...(name === "sort" ? [] : [h("option", { value: "", textContent: first })]), ...options.map(([value, textContent]) => h("option", { value, textContent })));
      s.value = want[name];
      return s;
    };
    const find = h("input", { type: "search", className: "field", placeholder: "Find by title, artist, tag…", ariaLabel: "Find an upload", value: want.q, oninput: () => ((want.q = find.value), (shown = PAGE), paint()) });
    const placeSel = h("span", { style: "display:contents" });
    const drawPlaces = () => {
      const homes = [...new Set(all.map(homeOf).filter(Boolean))];
      if (want.place && want.place !== "own" && !homes.includes(want.place)) homes.push(want.place);
      const sig = homes.join();
      if (placeSel.dataset.sig === sig) return;
      placeSel.dataset.sig = sig;
      placeSel.replaceChildren(...(homes.length ? [pick("place", "Everywhere", [["own", "Not in a space"], ...homes.map(id => [id, spaces.get(id)?.name ?? "A space"])])] : []));
    };
    const tools = h("div", { className: "find" }, find,
      pick("seen", "Seen by anyone", [["open", "Everyone (public)"], ["not", "Not public"]]),
      placeSel,
      pick("lacks", "Nothing missing", Object.entries(LACKS).filter(([k]) => !type || (k === "cover" ? type !== "image" : k === "details" ? type !== "image" : k === "words" ? ["video", "audio"].includes(type) : true)).map(([k, [name]]) => [k, name])),
      pick("sort", "Sort", Object.entries(SORTS).map(([k, [name]]) => [k, name])));
    tools.querySelector('select[aria-label="Nothing missing"] option').textContent = "Complete or not";

    // A TICK (a button, never an input: one in focus holds a list from being drawn again).
    const tick = (on, name, press) => {
      const b = h("button", { type: "button", className: "tick", ariaLabel: name, onclick: press }, h("span", {}, icon("check")));
      b.setAttribute("role", "checkbox");
      b.setAttribute("aria-checked", String(on));
      return b;
    };
    const line = it => {
      const on = chosen.has(it.ref);
      const place = placeName(it);
      const n = it.counts?.view ?? 0;
      const caps = words.get(it.ref);
      const sub = [kinds.of(it.kind)?.label, place, caps ? plural(caps, "caption file") : null].filter(Boolean).join(" · ");
      const row = h("div", { className: `line${on ? " on" : ""}` },
        tick(on, `Choose ${it.title || "Untitled"}`, e => {
          chosen.has(it.ref) ? chosen.delete(it.ref) : chosen.add(it.ref);
          const now = chosen.has(it.ref);
          e.currentTarget.setAttribute("aria-checked", String(now));
          row.classList.toggle("on", now);
          drawChosen();
        }),
        h("a", { className: "it", href: editHref(it.ref) }, pic(it), h("span", {},
          h("b", {}, it.title || "Untitled", rating.mark(it)),
          h("span", { className: "s", textContent: sub }),
          h("span", { className: "s small", textContent: [`Published: ${seenBy(it)}`, when(it.at), n ? plural(n, "view") : null, it.comments ? plural(it.comments, "comment") : null].filter(Boolean).join(" · ") }))),
        h("span", { className: "cell" }, theme.status("published", seenBy(it))), h("span", { className: "cell" }, theme.time(it.at)),
        ...[n, it.comments ?? 0, it.score ?? 0].map(x => h("span", { className: "num", textContent: String(x) })));
      return row;
    };
    const waiting = await drafts(d => !type || d.domain === type);
    const NONE = () => !waiting.hidden ? h("p", { className: "s", textContent: "Nothing published yet." }) : empty(type ?? "studio", type ? `You have not uploaded any ${type === "audio" ? "audio" : nameOf(type).toLowerCase()} yet.` : "You have not uploaded anything yet.", uploadButton(type));
    function lines() {
      const list = found();
      drawPlaces();
      drawChosen();
      tools.hidden = !all.length;
      if (!all.length) return [NONE()];
      if (!list.length) return [state("Nothing you uploaded matches that.", { act: button("Show everything", () => (Object.assign(want, { q: "", seen: "", place: "", lacks: "" }), draw())) })];
      const every = list.every(it => chosen.has(it.ref));
      return [
        h("div", { className: "line top" }, tick(every, every ? "Choose none" : `Choose all ${list.length}`, () => (list.forEach(it => (every ? chosen.delete(it.ref) : chosen.add(it.ref))), paint())), h("span", { textContent: list.length === all.length ? plural(all.length, "upload") : `${list.length} of ${plural(all.length, "upload")}` }), ...["Status", "Uploaded"].map(t => h("span", { className: "cell", textContent: t })), ...["Views", "Comments", "Votes"].map(t => h("span", { className: "num", textContent: t }))),
        ...list.slice(0, shown).map(line),
        list.length > shown ? button(`Show ${Math.min(PAGE, list.length - shown)} more`, () => ((shown += PAGE), paint()), " more") : null,
      ].filter(Boolean);
    }

    // WHAT IS CHOSEN, and what can be done with it.
    const bar = h("div", { className: "chosen", hidden: true, role: "region", ariaLabel: "What is chosen" });
    let doing = null; // the words while something runs
    let said = null; // what could not be done
    function drawChosen() {
      const list = all.filter(it => chosen.has(it.ref));
      bar.hidden = !list.length && !doing && !said;
      if (bar.hidden) return;
      const kindsIn = new Set(list.map(domainOf));
      const act = (name, fn, cls = "") => Object.assign(button(name, () => ctx.background("studio: many", fn(list)), cls), { disabled: !!doing || !list.length });
      const edit = act("Edit details", async its => {
        const D = await ctx.require("media-details");
        await D.edit(its, its.length > 1 ? { apply: (refs, c, told) => bulk.edit(refs, c, told) } : {});
        view?.refresh();
      });
      edit.disabled ||= kindsIn.size > 1;
      bar.replaceChildren(...[
        h("b", { textContent: doing ?? (list.length ? `${list.length} chosen` : "") }),
        list.length ? edit : null,
        list.length ? act("Make public", its => many(its, "Changing", told => bulk.seen(its.map(i => i.ref), true, told))) : null,
        list.length ? act("Stop showing in public", its => many(its, "Changing", told => bulk.seen(its.map(i => i.ref), false, told))) : null,
        list.length ? act("Delete", its => many(its, "Deleting", told => bulk.remove(its.map(i => i.ref), told)), " danger") : null,
        doing ? null : button("Clear", () => (chosen.clear(), (said = null), paint())),
        kindsIn.size > 1 ? h("p", { className: "s", textContent: "To edit details together, choose uploads of one type: only videos, or only audio." }) : null,
        said ? h("p", { className: "said", role: "alert", textContent: said }) : null,
      ].filter(Boolean));
    }
    async function many(its, word, run) {
      let n = 0;
      said = null;
      const say = () => ((doing = `${word} ${Math.min(n + 1, its.length)} of ${its.length}…`), drawChosen());
      try {
        doing = `${word}…`;
        drawChosen();
        const out = await run(ref => (chosen.delete(ref), n++, say()));
        if (out?.failed.length) said = `Not done for ${out.failed.map(f => `“${f.title || "Untitled"}”`).slice(0, 5).join(", ")}${out.failed.length > 5 ? ` and ${out.failed.length - 5} more` : ""}: ${out.failed[0].said}`;
      } catch (e) {
        said = (await ctx.say(e)) ?? "";
      }
      doing = null;
      paint();
      view?.refresh();
    }

    view = ctx.view(host, {
      read: async () => {
        const [list, mine] = await Promise.all([readAll(ks), ctx.optional("studio: captions", subs.mine({ window: "all" }), () => [])]);
        words = new Map();
        for (const t of mine) words.set(t.in, (words.get(t.in) ?? 0) + 1);
        // (In what it is redrawn by: who sees each, and its captions.)
        return ctx.stated(list.map(it => ({ ...it, caps: words.get(it.ref) ?? 0 })), list.state);
      },
      draw: list => {
        all = list;
        loose = new Set(M.of(list.filter(it => ["video", "audio"].includes(domainOf(it)))).unsorted.map(it => it.ref));
        for (const ref of [...chosen]) if (!list.some(it => it.ref === ref)) chosen.delete(ref);
        return h("div", {}, ...lines());
      },
      empty: () => false,
      looks: { loading: () => theme.loading("Reading your uploads…", 5) },
    });
    const going = await jobs(j => !type || j.domain === type);
    const behind = !type || type === "video" ? (await ctx.require("parts-panel")).open() : null;
    const before = quit;
    quit = () => (before?.(), behind?.stop());
    return [
      head("Your uploads", { sub: "Everything you uploaded, in one place. Open one to change it, or choose several.", acts: [uploadButton(type)] }),
      h("nav", { className: "types", ariaLabel: "Type" }, ...[["", "All"], ...DOMAINS.map(d => [d, nameOf(d)])].map(([d, name]) => h("a", { href: d ? `#/studio/${d}` : "#/studio", textContent: name, ...(d === (type ?? "") ? { ariaCurrent: "page" } : {}) }))),
      behind, going, waiting, tools, host, bar,
    ];
  }
  // AN EMPTY PAGE: a picture, one sentence, one button.
  const empty = (name, text, act = null) => h("div", { className: "none" }, h("span", { className: "round" }, blank(name)), h("p", { textContent: text }), act);
  // UPLOAD: its page here.
  function uploadButton(type) {
    if (type) return h("a", { className: "cw-btn primary", href: `#/studio/up/${type}` }, icon("upload"), "Upload");
    const d = h("details", { className: "up" }, h("summary", { className: "cw-btn primary" }, icon("upload"), "Upload"), h("div", {}, ...DOMAINS.map(k => h("a", { href: `#/studio/up/${k}` }, icon(k), kinds.media().find(m => m.domain === k)?.label ?? k))));
    return d;
  }
  document.addEventListener("pointerdown", e => el.querySelectorAll(".up[open]").forEach(d => d.contains(e.target) || (d.open = false)));

  async function upload(rest) {
    const [type, how, ...more] = rest.split("/");
    const id = decodeURIComponent(more.join("/"));
    if (!DOMAINS.includes(type)) return [theme.back("#/studio", "Studio"), state("Choose what to upload.", { act: uploadButton(null) })];
    const draft = how === "draft" ? await publishing.one(id) : null;
    const at = draft?.space?.id ?? (how === "in" ? id : null);
    const sp = at ? ((await space.mine.strict()).find(x => x.id === at) ?? (await items.publicSpace(at, { wait: 30000 }))) : null;
    if (at && !sp) return [theme.back("#/studio", "Studio"), state(`The space this goes to${draft?.space?.name ? `, ${draft.space.name},` : ""} is not here: you left it, or this device has not received it yet.`)];
    const asked = how === "for" ? await ctx.optional("studio: the request", (await ctx.require("requests")).one(id), () => null) : null;
    const f = await (await ctx.require("publisher")).form({ domain: type, space: sp, app: type, many: true, page: `${sp ? `#/s/${sp.id}` : "#"}/${type}/p/`, asked, draft: how === "draft" ? id : null });
    return [theme.back("#/studio", "Studio"), head(draft ? draft.title || "Untitled" : `Upload ${{ video: "videos", audio: "audio", image: "images", book: "books" }[type]}`, { sub: sp ? `To ${space.shown(sp)}` : null, status: f.status }), f];
  }

  // DRAFTS (`publishing.drafts`): what was chosen and is not published yet, on any device of this person's.
  async function drafts(mine) {
    const box = h("section", { className: "drafts" });
    const said = h("p", { className: "said", role: "alert" });
    let last = null;
    const paint = async () => {
      const list = (await ctx.optional("studio: drafts", publishing.drafts(), () => [])).filter(mine);
      const now = JSON.stringify(list);
      if (now === last) return;
      last = now;
      box.hidden = !list.length;
      box.replaceChildren(h("h2", { textContent: "Drafts" }), h("p", { className: "s", textContent: "Only you see these until they are published." }), said, ...list.map(d => {
        const pct = Math.round(d.sent * 100);
        const drop = button("Delete", async () => {
          if (!(await theme.ask(drop, { text: `Delete the draft “${d.title}”?`, ok: "Delete" }))) return;
          await publishing.remove(d.id).then(() => paint(), async e => (said.textContent = (await ctx.say(e)) ?? ""));
        }, " danger");
        const how = d.said ? d.said : d.begun ? `Upload not finished · ${theme.sentOf(d.sent * d.size, d.size)} sent · ${pct}%` : "Not uploaded yet";
        return h("div", { className: "draft" },
          h("span", { className: `pic ${d.domain}` }, d.thumb ? h("img", { src: d.thumb, alt: "" }) : blank(d.domain)),
          h("div", { className: "what" },
            h("b", { textContent: d.replace ? `New file for “${d.title}”` : d.title }),
            d.replace ? null : theme.status(d.said ? "failed" : "draft", d.who),
            h("span", { className: d.said ? "said" : "s", textContent: how }),
            h("span", { className: "s", textContent: [kinds.of(d.kind)?.label, d.space?.name ? `In ${d.space.name}` : null, d.name, when(d.at)].filter(Boolean).join(" · ") }),
            d.sent ? h("div", { className: "bar" }, h("i", { style: `width:${pct}%` })) : null),
          h("div", { className: "row" }, h("a", { className: "cw-btn primary", href: d.replace ? editHref(d.replace) : `#/studio/up/${d.domain}/draft/${encodeURIComponent(d.id)}`, textContent: "Continue" }), drop));
      }));
    };
    await paint();
    const stop = await publishing.onChange(() => ctx.background("studio: drafts", paint()));
    const before = quit;
    quit = () => (before?.(), stop());
    return box;
  }

  // WHAT IS BEING UPLOADED (`publishing`), until it is done. (Its other versions, made behind it once it is published: `parts-panel`.)
  async function jobs(mine, done = () => {}) {
    const box = h("div", { className: "jobs" });
    const look = await ctx.require("parts-look");
    const over = new Set();
    let first = true;
    const paint = list => {
      const its = list.filter(mine);
      for (const j of its) if (j.state === "done" && !over.has(j.id)) over.add(j.id), first || done(j);
      first = false;
      box.replaceChildren(...its.filter(j => j.state !== "done").map(j => h("div", { className: "job" },
        h("div", {}, h("b", { textContent: j.replace ? `New file for “${j.title}”` : j.title }), h("span", { className: j.state === "failed" ? "said" : "s", textContent: j.state === "failed" ? j.said : `${j.said} · ${j.pct}` })),
        j.parts && j.state === "running" ? look.plain(j.parts, { at: j.at, step: j.step, sent: j.sent, size: j.size, p: j.part }) : null,
        j.state === "failed" ? h("div", { className: "row" }, button("Try again", () => ctx.background("studio: again", publishing.retry(j.id))), button("Dismiss", () => ctx.background("studio: dismiss", publishing.forget(j.id)))) : h("div", { className: "bar" }, h("i", { style: `width:${Math.round(j.p * 100)}%` })))));
    };
    paint(await publishing.list());
    const stop = await publishing.onChange(l => paint(l));
    const before = quit;
    quit = () => (before?.(), stop());
    return box;
  }

  // ── ONE ──
  const numbers = it => [["Views", it.counts?.view ?? 0], ["Time", spent(it.counts?.time ?? 0)], ["Votes", it.score ?? 0], ["Comments", it.comments ?? 0], ["Saves", it.counts?.save ?? 0], ["Shares", it.counts?.share ?? 0]];
  const nums = pairs => h("dl", { className: "nums" }, ...pairs.map(([k, v]) => h("div", {}, h("dt", { textContent: k }), h("dd", { textContent: String(v) }))));
  async function one(ref) {
    const it = await items.get.strict(ref);
    const back = theme.back(`#/studio`, "Your uploads");
    if (!it || it.meta?.movedTo) return [back, state("This is not here: removed, or not found yet.")];
    if (it.by !== me) return [back, state("Only who uploaded it can manage it.", { act: h("a", { className: "cw-btn", href: items.pageOf(it.ref, it.kind), textContent: "Open its page" }) })];
    const [D, audience, share, place] = await Promise.all([ctx.require("media-details"), ctx.require("audience"), ctx.require("share"), items.placeOf(it), readSpaces()]);
    const domain = domainOf(it);
    const said = h("p", { className: "said", role: "alert" });
    const fail = async e => (said.textContent = (await ctx.say(e)) ?? "");
    // WHO SEES IT, and who may comment: the one choice, as when it was made. (With people chosen by name: theirs is Share's.)
    const people = place.group ? ((await share.people(it.ref)) ?? []).length : 0;
    const fixed = place.level ? "Who can open it is set by its level." : people > 1 ? `Shared with ${plural(people - 1, "person", "people")} you chose.` : null;
    const who = fixed ? null : await audience.picker({ space: place.home, kind: it.kind, initial: place.audience, write: it.meta?.write ?? {} });
    const rule0 = who ? JSON.stringify(who.write()) : null;
    const box = h("div", { className: "seen" }, who ? who.more : h("p", { className: "s", textContent: fixed }), !who && people > 1 ? button("Change who has it", () => ctx.background("studio: share", share.open(it.ref))) : null);
    const f = await D.form([it], {
      also: { el: box, seen: who?.seen, run: async at => {
        if (!who) return at;
        if (JSON.stringify(who.write()) !== rule0) await D.change(at, { write: who.write() });
        return who.value() === place.audience ? at : share.setAudience(at, who.value());
      } },
      saved: async at => {
        if (at && at !== it.ref) return void (location.hash = editHref(at)); // (another place: another address)
        await draw();
      },
    });
    // ITS CAPTIONS, LYRICS OR TRANSCRIPT: the Caption app's page for it.
    const timed = ["video", "audio"].includes(domain);
    const name = kinds.attachLabel("caption", it.kind);
    const caps = h("p", { className: "s", textContent: "Looking for its captions…" });
    if (timed) ctx.background("studio: its captions", subs.tracksFor(it.ref).then(ts => (caps.textContent = ts.length ? ts.map(t => t.name).join(", ") : "None yet."), async e => (caps.textContent = await ctx.say(e))));
    // ANOTHER FILE in its place: the item stays.
    const spec = kinds.media().find(m => m.domain === domain);
    const keep = h("input", { type: "checkbox", className: "cw-switch", checked: domain !== "image" });
    const file = h("input", { type: "file", name: "replace", accept: spec.accept, onchange: async () => {
      const [x] = file.files;
      file.value = "";
      if (!x) return;
      said.textContent = "";
      try {
        const books = domain === "book" ? await ctx.require("book-studio") : null;
        // (The same film: what is there stays, and only what is missing is made, unless they want all of it new.)
        if (["video", "audio"].includes(domain)) {
          said.textContent = "Checking whether it is the same file, all of it…";
          const same = await studio.isOf(it.ref, x);
          said.textContent = "";
          if (same) {
            const all = await theme.ask(file.parentElement, { text: "This is the same file, so nothing has to be replaced. What is there stays, and only what is missing is made from it and sent.", ok: "Add what is missing" });
            if (all && !(await made.missing(x))) said.textContent = "Every part of it is there already. To send one again, tick it in the list above.";
            return;
          }
        }
        if (books ? !books.formatOf(x) : x.type && kinds.mediaOf(x.type)?.domain !== domain) throw new Error(`${x.name} is not ${domain === "audio" || domain === "image" ? "an" : "a"} ${spec.label.toLowerCase()}${domain === "audio" ? " file" : ""}.`);
        const made = books ? await books.prepare(x) : null;
        await publishing.begin([{ file: made?.file ?? x, domain, kind: it.kind, title: it.title || x.name, replace: it.ref, keepCover: keep.checked && domain !== "image", atOnce: once.checked, book: made?.about ?? null, app: domain, page: editHref(it.ref) }]);
      } catch (e) {
        await fail(e);
      }
    } });
    const studio = await ctx.require("video-studio");
    const once = h("input", { type: "checkbox", className: "cw-switch" });
    const going = await jobs(j => j.replace === it.ref, () => draw());
    const del = button("Delete", async () => {
      said.textContent = "";
      try {
        const out = await bulk.remove([it.ref]);
        if (out?.failed.length) said.textContent = out.failed[0].said;
        else if (out) location.hash = "#/studio";
      } catch (e) {
        await fail(e);
      }
    }, " danger");
    // WHAT IT IS MADE OF, and the parts chosen repaired or uploaded again.
    const made = await (await ctx.require("parts-panel")).panel(it);
    const before = quit;
    quit = () => (before?.(), made.stop());
    const m = mainOf(it);
    const facts = [kinds.of(it.kind)?.label, m?.duration ? cards.clock(m.duration) : null, m?.height ? `${m.width} × ${m.height}` : null, m?.size ? theme.size(m.size) : null].filter(Boolean).join(" · ");
    const old = it.edited ? (await ctx.require("history")).button(it.ref, { current: it, restored: () => draw() }) : null;
    return [
      back,
      head(it.title || "Untitled", { status: theme.status("published", who ? null : seenBy(it)), sub: [placeName(it) ? `In ${placeName(it)}` : null, `uploaded ${when(it.at)}`, it.edited ? `changed ${when(it.edited)}` : null].filter(Boolean).join(" · "), acts: [h("a", { className: "cw-btn", href: items.pageOf(it.ref, it.kind), textContent: "Open its page" })] }),
      going, said, made,
      h("div", { className: "one" }, f, h("aside", {},
        h("section", {}, h("h2", { textContent: "How it is doing" }), nums(numbers(it)), it.comments ? h("a", { href: "#/studio/comments", textContent: "Read the comments" }) : null),
        timed ? h("section", {}, h("h2", { textContent: name }), caps, h("a", { className: "cw-btn", href: `#/caption/for/${encodeURIComponent(it.ref)}`, textContent: `Manage ${name.toLowerCase()}` })) : null,
        h("section", {}, h("h2", { textContent: "File" }), h("p", { className: "s", textContent: facts }), h("p", { className: "s", textContent: `Replace: another file takes this one's place${domain === "video" ? ", every quality made new from it. This one plays on until the new one is as good" : ""}. Its address, comments and numbers stay.` }),
          domain === "video" ? h("label", { className: "row s" }, once, "Switch to the new one as soon as its smallest quality is up") : null, domain === "image" ? null : h("label", { className: "row s" }, keep, "Keep the cover it has"), h("div", { className: "row" }, h("label", { className: "cw-btn file" }, file, icon("upload"), "Replace the file"), old)),
        h("section", {}, h("h2", { textContent: "Delete" }), h("p", { className: "s", textContent: "Its page and what was said on it go too." }), del))),
    ];
  }

  // ── COMMENTS ── (on the 40 latest that have any)
  let answering = false;
  async function comments() {
    const markdown = await ctx.require("markdown");
    const host = h("div");
    let open = false; // only those not answered
    const flat = (cs, it) => cs.flatMap(c => [{ c, it, answered: (c.replies ?? []).some(r => r.by === me) }, ...flat(c.replies ?? [], it)]);
    const one = ({ c, it, answered }) => {
      const said = h("p", { className: "said", role: "alert" });
      const below = h("div");
      const reply = button("Reply", () => {
        answering = true;
        const text = h("textarea", { className: "field", ariaLabel: "Your reply", required: true });
        const send = h("button", { type: "submit", className: "cw-btn primary", textContent: "Send" });
        const close = () => ((answering = false), below.replaceChildren(), (reply.hidden = false));
        const go = theme.action(send, () => items.comment(it.ref, c.ref, text.value.trim()), { busy: "Sending…", done: "Sent ✓" });
        below.replaceChildren(h("form", { onsubmit: e => (e.preventDefault(), (said.textContent = ""), text.value.trim() && go().then(() => (close(), view?.refresh()), async err => (said.textContent = await ctx.say(err)))) }, text, h("div", { className: "row" }, send, button("Cancel", close))));
        reply.hidden = true;
        text.focus();
      });
      const drop = c.mayRemove ? button("Remove", async () => {
        if (!(await theme.ask(drop, { text: "Remove this comment?", ok: "Remove" }))) return;
        await items.remove(c.ref).then(() => view?.refresh(), async e => (said.textContent = await ctx.say(e)));
      }) : null;
      return h("div", { className: "talk" },
        h("p", { className: "s" }, cards.author(c.by, items.appOf(it.kind)), ` · ${when(c.at)} · on `, h("a", { href: editHref(it.ref), textContent: it.title || "Untitled" }), answered ? " · answered" : ""),
        h("p", { className: "what", textContent: markdown.plain(c.body).slice(0, 1000) || "(a file)" }),
        h("div", { className: "row" }, reply, h("a", { className: "cw-btn", href: items.pageOf(it.ref, it.kind), textContent: "See it there" }), drop), below, said);
    };
    let last = [];
    const lines = () => {
      const list = last.filter(x => !open || !x.answered);
      return list.length ? list.slice(0, 200).map(one) : [last.length ? empty("check", "You answered every one.") : empty("comment", "Nobody has commented on your uploads yet.", h("a", { className: "cw-btn", href: "#/studio", textContent: "See your uploads" }))];
    };
    const paint = () => host.replaceChildren(...lines());
    view = ctx.view(host, {
      read: async () => {
        const list = await readAll(ALL);
        const talked = list.filter(it => it.comments).slice(0, 40);
        const all = (await Promise.all(talked.map(async it => flat(await items.thread(it.ref), it)))).flat();
        return ctx.stated(all.filter(x => x.c.by !== me).sort((a, b) => b.c.at - a.c.at), list.state);
      },
      draw: list => ((last = list), h("div", {}, ...lines())),
      empty: () => false,
      hold: () => answering,
      looks: { loading: () => theme.loading("Reading the comments…") },
    });
    const only = h("input", { type: "checkbox", className: "cw-switch", onchange: () => ((open = only.checked), paint()) });
    return [head("Comments", { sub: "What people wrote on your uploads, newest first." }), h("label", { className: "row" }, only, "Only those you have not answered"), host];
  }

  // ── STATS ──
  async function stats() {
    const host = h("div");
    let type = "";
    let last = [];
    const inside = () => {
      const list = last.filter(it => !type || domainOf(it) === type);
      if (!list.length) return [empty("chart", "Numbers show here once you have uploaded something.", uploadButton(type))];
      const sum = f => list.reduce((n, it) => n + (f(it) ?? 0), 0);
      const totals = [["Uploads", list.length], ["Views", sum(it => it.counts?.view)], ["Time", spent(sum(it => it.counts?.time))], ["Votes", sum(it => it.score)], ["Comments", sum(it => it.comments)], ["Saves", sum(it => it.counts?.save)], ["Shares", sum(it => it.counts?.share)]];
      const best = [...list].sort(SORTS.views[1]).slice(0, 100);
      return [
        nums(totals),
        h("h2", { textContent: "Most viewed", style: "margin:var(--cw-space-5) 0 var(--cw-space-2)" }),
        h("div", { className: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ...["Upload", ...numbers(best[0]).map(([k]) => k)].map(t => h("th", { textContent: t, scope: "col" })))),
          h("tbody", {}, ...best.map(it => h("tr", {}, h("td", {}, h("a", { href: editHref(it.ref), textContent: it.title || "Untitled" })), ...numbers(it).map(([, v]) => h("td", { textContent: String(v) }))))))),
        h("p", { className: "s", style: "margin-top:var(--cw-space-3)", textContent: "Each person counts once per upload, and your own views are not counted. Nobody, you included, can see who viewed something." }),
      ];
    };
    const paint = () => (host.replaceChildren(...inside()), [...tabs.children].forEach(b => b.setAttribute("aria-pressed", String(b.value === type))));
    const tabs = h("div", { className: "types", role: "group", ariaLabel: "Type" }, ...[["", "All"], ...DOMAINS.map(d => [d, nameOf(d)])].map(([value, textContent]) => { const b = h("button", { type: "button", value, textContent, onclick: () => ((type = value), paint()) }); b.setAttribute("aria-pressed", String(!value)); return b; }));
    view = ctx.view(host, { read: () => readAll(ALL), draw: list => ((last = list), h("div", {}, ...inside())), empty: () => false, looks: { loading: () => theme.loading("Reading the numbers…") } });
    return [head("Stats", { sub: "The same counts everyone sees." }), tabs, host];
  }

  let drawn = "";
  async function draw() {
    view?.stop();
    quit?.();
    view = quit = null;
    answering = false;
    at = await where.of({ kinds: ALL, app: "studio" });
    drawn = where.key();
    const s = at.sub;
    const type = DOMAINS.includes(s) ? s : null;
    const up = s === "up" || s.startsWith("up/") ? s.slice(3) : null;
    const ref = s.startsWith("e/") ? decodeURIComponent(s.slice(2)) : null;
    where.menu([
      { label: "Your uploads", icon: "list", href: "#/studio", on: !ref && up === null && !["comments", "stats"].includes(s) },
      { label: "Comments", icon: "comment", href: "#/studio/comments", on: s === "comments" },
      { label: "Stats", icon: "chart", href: "#/studio/stats", on: s === "stats" },
      { label: "Your captions", icon: "caption", href: "#/caption", on: false },
    ]);
    if (ref && !root.childElementCount) root.replaceChildren(theme.loading("Opening its details…"));
    const key = drawn;
    const body = await (ref ? one(ref) : up !== null ? upload(up) : s === "comments" ? comments() : s === "stats" ? stats() : uploads(type)).catch(e => [state(ctx.say(e), { failed: true, act: button("Try again", () => draw()) })]);
    if (key !== where.key()) return;
    root.className = up === null ? "st" : "st-up";
    root.replaceChildren(...body.filter(Boolean));
  }
  await draw();
  where.onMove(el, () => where.key() !== drawn && draw(), "/studio");
}
