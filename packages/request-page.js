// REQUEST PAGE, a component: what people look for in Audio, Video or Book (`requests`) — the most wanted first, each with
// what it is and how many ask; one more asks with a press, who has it uploads it from there; what is here since says so,
// with a way to it. And the form that asks: the fields an upload of that kind has (`kinds`), without the file.
//
//   const page = await ctx.require("request-page");
//   page.reads(sub)                              // this address (after the place's) is one of its own
//   const v = page.open({ at, app, domain });    host.append(v.el);   v.stop()
// WHO OF THOSE ONE FOLLOWS asks: two by name, how many more.
const nearOf = (nameEl, ds) => [...ds.slice(0, 2).flatMap((d, i) => [i ? (ds.length > 2 ? ", " : " and ") : null, nameEl(d, "span")]), ds.length > 2 ? ` and ${ds.length - 2} more` : null, ds.length > 1 ? " ask" : " asks"].filter(Boolean);
// …and THE LIST APART: what they ask for before what only others do, each under its words (all of one sort: no words).
const sections = (h, gs, row) => {
  const parts = Map.groupBy(gs, g => (g.near.length ? "Wanted by people you follow" : "Wanted by others"));
  return parts.size < 2 ? gs.map(row) : ["Wanted by people you follow", "Wanted by others"].flatMap(t => [h("h2", { textContent: t }), ...parts.get(t).map(row)]);
};

export async function start(ctx) {
  const [requests, M, kinds, theme, directory, details, items, audience] = await Promise.all([ctx.require("requests"), ctx.require("media-catalog"), ctx.require("kinds"), ctx.require("theme"), ctx.require("directory"), ctx.require("media-details"), ctx.require("items"), ctx.require("audience")]);
  const { h, icon } = theme;
  document.head.append(h("style", { textContent: `@layer components {
    .cw-req { container-type: inline-size; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); }
    .cw-req p { margin: 0; }
    .cw-req .s { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
    .cw-req .said { color: var(--cw-danger); }
    .cw-req .pick { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--cw-space-2) var(--cw-space-4); }
    .cw-req .views { display: flex; gap: var(--cw-space-4); overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid var(--cw-line); flex: 1 1 280px; }
    .cw-req .views a { flex: none; padding: 9px 0; color: var(--cw-muted); font-weight: 600; text-decoration: none; border-bottom: 2px solid transparent; }
    .cw-req .views a:hover { color: var(--cw-fg); }
    .cw-req .views a[aria-current] { color: var(--cw-fg); border-color: var(--cw-accent); }
    .cw-req select, .cw-req :is(input:not([type=checkbox], [type=radio]), textarea) { font: inherit; box-sizing: border-box; padding: 9px 12px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); background: var(--cw-surface); color: var(--cw-fg); }
    .cw-req .rows { display: grid; }
    .cw-req .row { display: grid; grid-template-columns: 76px minmax(0, 1fr) auto; align-items: center; gap: var(--cw-space-2) var(--cw-space-4); padding: var(--cw-space-4) 0; border-bottom: 1px solid var(--cw-line); }
    .cw-req .n { display: grid; justify-items: center; align-self: start; padding: 10px 4px; border-radius: var(--cw-radius); background: var(--cw-accent-soft); color: var(--cw-accent); text-align: center; }
    .cw-req .n b { font-size: var(--cw-text-2xl); line-height: 1.1; font-variant-numeric: tabular-nums; }
    .cw-req .n span { font-size: var(--cw-text-xs); font-weight: 600; }
    .cw-req .what { display: grid; gap: 4px; min-width: 0; }
    .cw-req .what > b { font-size: 1.08rem; font-weight: 650; line-height: 1.3; overflow-wrap: anywhere; }
    .cw-req .rows h2 { margin: var(--cw-space-5) 0 0; font-size: var(--cw-text-lg); }
    .cw-req .rows h2:first-child { margin-top: 0; }
    .cw-req .near { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--cw-accent); font-size: var(--cw-text-sm); font-weight: 600; overflow-wrap: anywhere; }
    .cw-req .near .cw-i { margin: 0; flex: none; }
    .cw-req .note { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; font-size: var(--cw-text-sm); }
    .cw-req .do { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); justify-content: flex-end; }
    .cw-req .here { display: grid; gap: 4px; margin-top: 4px; }
    .cw-req .here a { color: var(--cw-accent); font-size: 1rem; font-weight: 600; }
    .cw-req .more { justify-self: center; margin-top: var(--cw-space-4); }
    /* THE FORM. */
    .cw-req form { display: grid; gap: var(--cw-space-4); max-width: 640px; }
    .cw-req .f { display: grid; gap: 6px; min-width: 0; }
    .cw-req .f > b { font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-req .f > :is(input, textarea) { width: 100%; }
    .cw-req .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: var(--cw-space-3); }
    .cw-req .two:empty { display: none; }
    .cw-req .kinds { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
    .cw-req .kinds label { position: relative; cursor: pointer; }
    .cw-req .kinds input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
    .cw-req .kinds span { display: block; padding: 7px 14px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); font-size: var(--cw-text-sm); font-weight: 550; }
    .cw-req .kinds input:checked + span { background: var(--cw-accent-soft); border-color: var(--cw-accent); color: var(--cw-accent); }
    .cw-req .kinds input:focus-visible + span { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
    .cw-req .found { display: grid; gap: var(--cw-space-3); padding: var(--cw-space-4); border-radius: var(--cw-radius); background: var(--cw-accent-soft); }
    @container (max-width: 640px) {
      .cw-req .row { grid-template-columns: 64px minmax(0, 1fr); align-items: start; }
      .cw-req .do { grid-column: 2; justify-content: flex-start; }
    }
}` }));

  const SHOWS = [["requests", "most", "Most wanted"], ["requests/new", "new", "New"], ["requests/here", "here", "Now here"], ["requests/mine", "mine", "Yours"]];
  const reads = sub => SHOWS.some(s => s[0] === sub) || sub === "requests/ask";
  const ones = { audio: "a song, a podcast or an audiobook", video: "a film, a show or a video", book: "a book or a comic" };
  // WHAT IT IS, beside its name: "Movie · Mara Voss · 1998".
  const facts = g => [kinds.of(g.of)?.label, g.makers.join(", "), g.album && g.album !== g.name ? g.album : null, g.year].filter(Boolean).join(" · ");
  const asksFor = g => ({ of: g.of, title: g.whole ? "" : g.title || g.name, whole: g.whole });

  function open({ at, app, domain }) {
    const el = h("div", { className: "cw-req" });
    const said = h("p", { className: "said", role: "alert", hidden: true });
    const say = e => ((said.textContent = e ? ctx.say(e) : ""), (said.hidden = !e));
    const go = sub => (location.hash = at.href(sub));
    const answer = a => h("span", { className: "s" }, h("a", { href: at.href(`p/${a.ref}`), textContent: a.title }), " from ", directory.nameEl(a.by, "span"));
    const ks = kinds.inDomain(domain).filter(k => kinds.asks(k));
    return at.sub === "requests/ask" ? form() : list();

    // ---- THE LIST
    function list() {
      const [, show] = SHOWS.find(s => s[0] === at.sub);
      let kind = "";
      let pages = 1;
      const pick = h("select", { ariaLabel: "What kind", onchange: () => ((kind = pick.value), (pages = 1), view.refresh()) }, h("option", { value: "", textContent: "Every kind" }), ...ks.map(k => h("option", { value: k, textContent: kinds.of(k).label })));
      const body = h("div");
      const press = (label, run, words, cls = "cw-btn") => {
        const b = h("button", { type: "button", className: cls, textContent: label });
        const act = theme.action(b, run, words);
        b.onclick = () => (say(null), act().then(() => view.refresh(), say));
        return b;
      };
      const row = g => {
        const here = g.answers.length > 0;
        const acts = [];
        if (here && g.mine) acts.push(press("Got it", () => requests.withdraw(g.mine), { busy: "A moment…", done: "Done ✓" }), ...(g.mineHas ? [press("Not what I asked for", () => requests.notThis(g.mine, g.answers.map(a => a.ref)), { busy: "A moment…", done: "Said ✓" })] : []));
        else if (g.mine) acts.push(press("You asked ✓ · Withdraw", () => requests.withdraw(g.mine), { busy: "Withdrawing…", done: "Withdrawn" }));
        else if (!here || g.wanting) acts.push(press("I want this too", () => copy(g), { busy: "Asking…", done: "Asked ✓" }));
        if ((!here || g.wanting) && !at.guest) acts.push(h("a", { className: "cw-btn", href: `#/studio/up/${app}/for/${encodeURIComponent(g.ref)}` }, icon("upload"), "Upload it"));
        const n = show === "most" || show === "new" ? g.wanting : g.n;
        return h("div", { className: "row" },
          h("div", { className: "n" }, h("b", { textContent: `${g.about ? "~" : ""}${n.toLocaleString()}` }), h("span", { textContent: here && show === "here" ? "asked" : n === 1 ? "wants it" : "want it" })),
          h("div", { className: "what" },
            h("b", { textContent: M.wantName(g) }),
            h("span", { className: "s", textContent: facts(g) }),
            g.near.length ? h("span", { className: "near" }, icon("people"), h("span", {}, ...nearOf(directory.nameEl, g.near))) : null,
            g.note ? h("p", { className: "note" }, "“", g.note.text, "” ", directory.nameEl(g.note.by, "span")) : null,
            here ? h("div", { className: "here" }, h("span", { className: "s", textContent: g.wanting ? "Uploaded, but not what everyone asked for:" : "It is here:" }), ...g.answers.slice(0, 3).map(answer)) : null),
          h("div", { className: "do" }, ...acts));
      };
      // (Theirs: the whole of what the one shown says, in their own request.)
      const copy = async g => {
        const it = await requests.one(g.ref);
        return requests.ask({ ...asksFor(g), meta: it?.meta ?? {}, nsfw: !!it && items.isNsfw(it) });
      };
      const NONE = { most: "Nothing is asked for yet.", new: "Nothing is asked for yet.", here: "Nothing asked for has been uploaded yet.", mine: "You have not asked for anything." }[show];
      const ask = () => h("a", { className: "cw-btn primary", href: at.href("requests/ask") }, icon("plus"), "Make a request");
      const view = ctx.view(body, {
        read: async () => {
          const [out, seen] = [[], new Set()];
          let from = 0;
          let arriving = false;
          for (let i = 0; i < pages && from !== null; i++) {
            const got = await requests.list({ kinds: kind ? [kind] : ks, show, from });
            for (const g of got.groups) if (!seen.has(g.id)) seen.add(g.id), out.push(g);
            arriving ||= got.arriving;
            from = got.next;
          }
          out.next = from;
          return ctx.stated(out, { s: arriving ? "unknown" : "present" });
        },
        draw: gs => h("div", { className: "rows" }, ...(show === "most" ? sections(h, gs, row) : gs.map(row)), gs.next !== null ? h("button", { type: "button", className: "cw-btn more", textContent: "Show more", onclick: () => (pages++, view.refresh()) }) : null),
        looks: { empty: () => theme.state(NONE, { act: ask() }), loading: "Reading the requests…" },
      });
      el.append(
        theme.head("Requests", { sub: `What people look for and nobody has uploaded yet. If you have it, upload it.`, acts: [ask()] }),
        h("div", { className: "pick" }, h("nav", { className: "views", ariaLabel: "Which requests" }, ...SHOWS.filter(s => s[1] !== "mine" || !at.guest).map(([sub, s, label]) => h("a", { href: at.href(sub), textContent: label, ...(s === show ? { ariaCurrent: "page" } : {}) }))), pick),
        said,
        body,
        h("p", { className: "s", textContent: "The number is how many accounts ask. One person can have several accounts, so take it as a sign, not a vote." }),
      );
      return { el, stop: () => view.stop() };
    }

    // ---- ASKING
    function form() {
      const field = (label, control, note = null) => h("label", { className: "f" }, h("b", { textContent: label }), control, note ? h("span", { className: "s", textContent: note }) : null);
      const kindBox = h("div", { className: "kinds", role: "radiogroup", ariaLabel: "What it is" }, ...ks.map((k, i) => h("label", {}, h("input", { type: "radio", name: "kind", value: k, checked: k === ({ audio: "music", video: "movie", book: "book" }[domain] ?? ks[0]) || (ks.length === 1 && !i) }), h("span", { textContent: kinds.of(k).label }))));
      const now = () => kindBox.querySelector("input:checked").value;
      const title = h("input", { name: "title", maxLength: 300, autocomplete: "off" });
      const body = h("textarea", { name: "body", rows: 3, maxLength: 2000 });
      const nsfw = h("input", { type: "checkbox", name: "nsfw", className: "cw-switch" });
      const whole = h("input", { type: "checkbox", name: "whole", className: "cw-switch" });
      const held = new Map();
      const input = f => held.get(f) ?? held.set(f, h("input", { name: `meta.${f}`, autocomplete: "off", ...(kinds.numeric(f) ? { inputMode: "numeric" } : {}) })).get(f);
      const two = h("div", { className: "two" });
      const top = h("div", { className: "f" });
      const spec = () => kinds.asks(now());
      const isWhole = () => !!spec().whole && whole.checked;
      // (Of a whole album or show, what is one track's or one episode's is not asked.)
      const fields = () => kinds.of(now()).fields.filter(f => !isWhole() || !kinds.oneEach(f));
      const draw = () => {
        const w = spec().whole;
        top.replaceChildren(...[w ? theme.setting(w === "album" ? "The whole album" : "The whole show, or a season of it", null, whole) : null, isWhole() ? null : field("Title", title)].filter(Boolean));
        two.replaceChildren(...fields().map(f => field(kinds.fieldLabel(f), details.offered(input(f), f, domain))));
      };
      kindBox.onchange = whole.onchange = () => (draw(), found.replaceChildren(), (found.hidden = true), (sure = null));
      const found = h("div", { className: "found", hidden: true });
      let sure = null; // what was shown to be here already, and is not it
      const send = h("button", { type: "submit", className: "cw-btn primary big", textContent: "Ask for it" });
      const seen = audience.fixed("public").seen; // (a request is everyone's)
      const o = () => ({ of: now(), title: isWhole() ? "" : title.value, whole: isWhole(), meta: Object.fromEntries(fields().map(f => [f, input(f).value])), body: body.value, nsfw: nsfw.checked });
      const run = theme.action(send, async () => {
        if (!sure) {
          // (Not to be read now: asked all the same.)
          const same = await ctx.optional("request page: is it here", requests.same(o()), () => ({ here: [] }));
          if (same.here.length) {
            sure = same.here.map(a => a.ref);
            found.replaceChildren(h("b", { textContent: "This looks like it is here already" }), h("div", { className: "here" }, ...same.here.map(answer)), h("div", {}, h("button", { type: "submit", className: "cw-btn", textContent: "None of these. Ask anyway" })));
            found.hidden = false;
            return;
          }
        }
        await requests.ask({ ...o(), not: sure ?? [] });
        go("requests/mine");
      }, { busy: "Looking…", done: "Ask for it" });
      const submit = e => {
        e.preventDefault();
        say(null);
        const need = isWhole() ? input(spec().whole) : title;
        if (need.value.trim()) return void run().catch(say);
        said.textContent = isWhole() ? `Say which ${spec().whole} first.` : "Give it a title first.";
        said.hidden = false;
        need.focus();
      };
      const f = h("form", { onsubmit: submit },
        h("div", { className: "f" }, h("b", { textContent: "What it is" }), kindBox),
        top,
        two,
        field("Anything that helps to find it", body, "Which edition, which language, where you heard of it."),
        theme.setting("Adult content", "Shown only to people who chose to see it.", nsfw),
        h("p", { className: "s", textContent: "Everyone can see that you asked, under your name. You can withdraw it whenever you like." }),
        found,
        said,
        h("div", { style: "display:flex;flex-wrap:wrap;gap:var(--cw-space-3);align-items:center" }, seen, send));
      f.oninput = e => e.target !== body && e.target !== nsfw && sure && ((sure = null), (found.hidden = true));
      draw();
      el.append(theme.back(at.href("requests"), "Requests"), theme.head("Make a request", { sub: `Ask for ${ones[domain]} that is not here yet.` }), f);
      return { el, stop() {} };
    }
  }
  return { reads, open };
}
