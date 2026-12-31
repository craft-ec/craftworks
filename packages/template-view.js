// TEMPLATE VIEW, a component: TEMPLATES AS THEY ARE SHOWN TO CHOOSE FROM, whatever app they are for (`kinds.templates`) — a
// list of them with what says whether one is any good (whose, its votes, its comments, how many kept it), and one by itself
// with all of that, large. The Templates app's lists, and what an app that uses them shows as one is chosen.
// How one LOOKS is its own app's to draw (`LOOKS`: `small`, `large`, `facts`).
//
//   const view = await ctx.require("template-view");
//   view.tiles(list, { href: it => "#/…" | pick: it => …, by, tools: it => [elements] })   // by: whose each is, said
//   view.large(it)     // it large (an app this version does not know: said so)
//   view.facts(it)     // an element: what is in it, in short
//   view.label(it)     // "Website for Builder"
//   await view.one(it, { acts: [elements] })   // all of it: its name, votes, what it is for, itself large, its comments
//   view.wellLiked(list)                       // the same list, the best liked first
export async function start(ctx) {
  const [theme, kinds, directory, items, rating] = await Promise.all(["theme", "kinds", "directory", "items", "rating"].map(n => ctx.require(n)));
  const { h, icon, head } = theme;
  const LOOKS = { builder: () => ctx.require("site-preview") };
  const css = document.createElement("style");
  css.textContent = `@layer components {
    .cw-templates { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr)); gap: var(--cw-space-5) var(--cw-space-4); }
    .cw-templates > div { display: grid; gap: 6px; align-content: start; min-width: 0; }
    .cw-templates .pick { display: grid; gap: 4px; align-content: start; text-align: left; color: inherit; text-decoration: none; padding: 0; border: 0; background: none; font: inherit; min-width: 0; width: 100%; cursor: pointer; }
    .cw-templates .pic { display: block; } .cw-templates .pic > .plain { display: grid; place-items: center; aspect-ratio: 4 / 3; border-radius: var(--cw-radius); background: var(--cw-chrome); color: var(--cw-muted); font-size: 2rem; }
    .cw-templates b { overflow-wrap: anywhere; line-height: 1.3; margin-top: 6px; } .cw-templates .pick:hover b { color: var(--cw-accent); }
    .cw-templates small { color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 400; overflow-wrap: anywhere; }
    .cw-templates .for { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; color: var(--cw-fg); }
    .cw-templates .nums { display: flex; flex-wrap: wrap; gap: 2px 12px; } .cw-templates .nums span { display: inline-flex; align-items: center; gap: 4px; } .cw-templates .nums .cw-i { width: 1.1em; height: 1.1em; }
    .cw-templates .tools { display: flex; flex-wrap: wrap; gap: 6px; }
    .cw-tone { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); }
    .cw-tone > .who { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; color: var(--cw-muted); font-size: var(--cw-text-sm); } .cw-tone > .who .by { color: var(--cw-fg); font-weight: 600; }
    .cw-tone p { margin: 0; } .cw-tone > .about { max-width: 70ch; overflow-wrap: anywhere; }
    .cw-tfacts { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 0; padding: 0; list-style: none; color: var(--cw-muted); font-size: var(--cw-text-sm); } .cw-tfacts:empty { display: none; }
    .cw-tone details > summary { cursor: pointer; font-weight: 600; } .cw-tone details[open] > summary { margin-bottom: var(--cw-space-3); }
  }`;
  document.head.append(css);

  const lookOf = async it => {
    const t = kinds.templateOf(it);
    if (!t) throw Object.assign(new Error("This template was made with a newer Craftworks. Reload to get the latest version, then open it again."), { kind: "refused-expected" });
    return LOOKS[t.app]();
  };
  const label = (it, app = true) => {
    const t = kinds.templateOf(it);
    return !t ? "Template" : app ? `${t.name} for ${t.appName}` : t.name;
  };
  const some = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  // (Filled as it comes: the list stands at once.)
  const later = (what, el, make, failed) => (ctx.background(what, make().then(x => el.replaceChildren(...[x].flat()), async e => el.replaceChildren(failed((await ctx.say(e)) ?? "It can’t be shown.")))), el);
  const small = it => later("a template's picture", h("span", { className: "pic" }), async () => (await lookOf(it)).small(it), title => h("span", { className: "plain", title }, icon("templates")));
  const large = it => later("a template, large", h("div"), async () => (await lookOf(it)).large(it), textContent => h("p", { className: "cw-state", textContent }));
  const facts = it => later("what is in a template", h("ul", { className: "cw-tfacts" }), async () => (await (await lookOf(it)).facts(it)).map(textContent => h("li", { textContent })), () => "");

  // WHAT OTHERS THINK OF IT, in one line: only what there is.
  function numbers(it) {
    const kept = it.counts?.save ?? 0;
    const list = [it.score ? ["arrowup", it.score, some(it.score, "vote")] : null, it.comments ? ["comment", it.comments, some(it.comments, "comment")] : null, kept ? ["star", kept, `Saved by ${some(kept, "person").replace("persons", "people")}`] : null].filter(Boolean);
    return list.length ? h("small", { className: "nums" }, ...list.map(([pic, n, title]) => h("span", { title, ariaLabel: title, role: "img" }, icon(pic), String(n)))) : null;
  }
  function tiles(list, { href = null, pick = null, by = true, tools = null } = {}) {
    // (Which app each is for: said once there are several.)
    const app = Object.keys(kinds.templates()).length > 1;
    return h("div", { className: "cw-templates" }, ...list.map(it => h("div", {},
      h(pick ? "button" : "a", { className: "pick", ...(pick ? { type: "button", onclick: () => pick(it) } : { href: href(it) }) },
        small(it), h("b", {}, it.title || "Untitled", rating.mark(it)), h("small", {}, label(it, app), ...(by ? [" by ", directory.nameEl(it.by)] : []), it.private ? " · only you" : ""),
        it.body ? h("small", { className: "for", textContent: String(it.body).replace(/[*_#`>]/g, "").slice(0, 200) }) : null, numbers(it)),
      tools ? h("div", { className: "tools" }, ...tools(it)) : null)));
  }

  // ONE, WITH ALL THAT HELPS TO CHOOSE: for an app that uses it. (Its own page, in Templates, is `item-page`'s.)
  async function one(it, { acts = [] } = {}) {
    const [actions, markdown, person] = await Promise.all(["actions", "markdown", "person"].map(n => ctx.require(n)));
    const outside = await items.outsideOf(it.ref);
    const n = it.comments ?? 0;
    const talk = h("details", {}, h("summary", { textContent: n ? some(n, "comment") : "Comments" }));
    talk.addEventListener("toggle", () => talk.open && ctx.background("a template's comments", (async () => {
      const thread = await (await ctx.require("comments")).create({ item: it, outside, app: "templates" });
      talk.append(thread.el);
    })()), { once: true });
    return h("div", { className: "cw-tone" },
      head(it.title || "Untitled", { sub: label(it), acts }),
      h("div", { className: "who" }, actions.votes(it, { outside, row: true }), h("span", {}, "by ", directory.nameEl(it.by, "span", { className: "by", onclick: e => person.open(e.currentTarget, it.by) })), h("span", { textContent: theme.when(it.at) }), it.private ? h("span", { textContent: "only you" }) : null, h("a", { href: items.pageOf(it.ref, "template"), textContent: "See it in Templates" })),
      it.body ? h("div", { className: "about" }, markdown.render(it.body, [], { item: it.ref, tags: items.tagsOf(it) })) : null,
      facts(it), large(it), talk);
  }
  const wellLiked = list => [...list].sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || (b.counts?.save ?? 0) - (a.counts?.save ?? 0) || b.at - a.at);
  return { tiles, large, facts, label, one, wellLiked };
}
