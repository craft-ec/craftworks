// TEMPLATES, an app (`#/templates`): WHAT PEOPLE MADE FOR OTHERS TO BEGIN FROM, in one catalog, whichever app it is for
// (`kinds.templates`: Builder's websites, layouts and sections first; another app's come in there, not here). Everyone's,
// those of who you follow, a person's, those you saved; one by itself, large, with its votes and comments; and yours, to
// change and to delete. UI only: they are items, how one looks is `template-view`'s, and one is USED in its own app
// (`#/<app>/from/<ref>`), which makes a copy: what is made from one never changes with it.
export async function mount(ctx, el) {
  const [theme, where, items, kinds, view, feed] = await Promise.all(["theme", "where", "items", "kinds", "template-view", "feed-bar"].map(n => ctx.require(n)));
  const { h, head, state, back } = theme;
  el.innerHTML = `<style>@layer apps {
    .tp { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--cw-space-5); padding: var(--cw-space-5) var(--cw-gutter); max-width: var(--cw-page); margin-inline: auto; box-sizing: border-box; width: 100%; }
    .tp .said { color: var(--cw-danger); margin: 0; } .tp .said:empty { display: none; }
    .tp h2 { margin: 0 0 var(--cw-space-3); font-size: var(--cw-text-lg); }
    .tp .cw-page { max-width: none; } .tp .cw-page > .cw-post h1 { display: none; }
  }</style>`;
  const root = h("div", { className: "tp" });
  el.append(root);
  const said = h("p", { className: "said", role: "alert" });
  const fail = async e => (said.textContent = (await ctx.say(e)) ?? "");
  const all = Object.entries(kinds.templates());
  let at = null;

  // WHICH ONES: each app's types, in the one bar every list has.
  const several = all.length > 1;
  const types = all.flatMap(([app, a]) => Object.entries(a.types).map(([what, t]) => ({ id: `${app}/${what}`, label: several ? `${t.plural} for ${a.name}` : t.plural })));
  const typeOf = it => (t => (t ? `${t.app}/${t.what}` : null))(kinds.templateOf(it));
  const bar = feed.create({ onChange: () => screen.refresh(), onMore: () => screen.refresh(), kinds: types });
  const here = ref => at.href(`p/${ref}`);

  const deleting = (it, then) => {
    const b = h("button", { type: "button", className: "cw-btn danger", textContent: "Delete" });
    b.onclick = async () => {
      const yes = await theme.ask(b, { text: `Delete “${it.title}”? Nobody can start from it any more. What was already made from it stays.`, ok: "Delete it" });
      if (yes) await theme.action(b, async () => (await items.remove(it.ref), then()), { busy: "Deleting…", done: "Deleted ✓" })().then(null, fail);
    };
    return b;
  };
  const editing = it => h("a", { className: "cw-btn", href: `#/templates/edit/${it.ref}`, textContent: "Edit" });

  // ── LISTS ──
  async function list() {
    const own = at.who === "mine" && !at.others && !at.shared;
    const plain = own || at.saved || at.shared; // (all of them at once, no feed to choose)
    const got = plain ? await at.read({ kinds: ["template"] }) : bar.reorder(await at.read({ kinds: ["template"], sort: bar.sort(), ...bar.options() }));
    const shown = plain || !bar.kind() ? got : got.filter(it => typeOf(it) === bar.kind());
    const sub = own ? "Yours to change, share or delete" : at.who === "discover" ? "Made by people here, for you to begin from" : null;
    const none = own ? all.map(([, a]) => `Templates you make are kept here. To make one: ${a.how[0].toLowerCase()}${a.how.slice(1)}`).join(" ") : at.saved ? "Nothing saved yet: Save on a template keeps it here." : at.shared ? "Nothing shared yet." : `No templates here ${bar.span()}.`;
    const href = it => (own ? `#/templates/p/${it.ref}` : here(it.ref));
    const tools = own ? it => [editing(it), deleting(it, () => screen.refresh())] : null;
    // (Yours: by what they are, once there are several kinds of them.)
    const groups = own ? types.map(t => [t.label, shown.filter(it => typeOf(it) === t.id)]).filter(([, l]) => l.length) : [];
    const rest = own ? shown.filter(it => !typeOf(it)) : [];
    const body = !shown.length
      ? got.state?.s === "unknown" ? theme.loading("Looking for templates…") : state(none, { icon: "templates", act: own ? h("a", { className: "cw-btn primary", href: all[0][1].make, textContent: `Open ${all[0][1].name}` }) : null })
      : groups.length > 1 ? h("div", { style: "display:contents" }, ...[...groups, ...(rest.length ? [["Others", rest]] : [])].map(([name, l]) => h("section", {}, h("h2", { textContent: name }), view.tiles(l, { href, by: false, tools }))))
      : view.tiles(shown, { href, by: !own, tools });
    // (Its `state`: still arriving, it is read again by itself, `ctx.view`.)
    return Object.assign(h("div", { style: "display:contents" }, head(at.who === "discover" ? "Templates" : at.title, { sub }), ...(plain ? [] : [bar.el()]), said, body, ...(plain ? [] : [bar.older("Older templates", shown.length)])), { state: got.state });
  }

  // ── ONE ── how it looks above it; its votes, what is said of it and its comments are every item's page's.
  const backTo = () => back(at.base, at.who === "discover" ? "Templates" : at.title);
  function using(it) {
    const t = kinds.templateOf(it);
    if (!t) return [];
    if (!at.guest) return [h("a", { className: "cw-btn primary", href: `#/${t.app}/from/${it.ref}`, textContent: t.use })];
    return [h("button", { type: "button", className: "cw-btn primary", textContent: "Log in to use it", onclick: async () => (await ctx.require("space")).loginNeeded() })];
  }
  async function one(ref) {
    const outside = await items.outsideOf(ref);
    const it = await items.get.strict(ref, { outside });
    const page = await (await ctx.require("item-page")).show(ref, { app: "templates", back: at.base, discover: at.who === "discover", outside, item: it });
    // (Adult content, hidden: the page asks first, and how it looks is not shown above it.)
    const hidden = it && items.isNsfw(it) && it.by !== at.me && !(await items.nsfwShown());
    if (!it || hidden) return h("div", { style: "display:contents" }, backTo(), page);
    return h("div", { style: "display:contents" }, backTo(), head(it.title || "Untitled", { sub: view.label(it), acts: [...(it.by === at.me ? [editing(it)] : []), ...using(it)] }), said, view.facts(it), view.large(it), page);
  }

  // ── YOURS, CHANGED ──
  async function edit(ref) {
    const it = await items.get.strict(ref);
    const to = `#/templates/p/${ref}`;
    if (!it || it.by !== at.me) return h("div", { style: "display:contents" }, back("#/templates", "Your templates"), state(it ? "Only its maker changes a template." : "This template is not here: deleted, or not found yet."));
    const t = kinds.templateOf(it);
    const inside = t && theme.field("What is in it", h("div", {}, h("a", { className: "cw-btn", href: `#/${t.app}/edit/${ref}`, textContent: `Change it in ${t.appName}` })), "What people already made from it stays as it is.");
    const form = (await ctx.require("template-form")).form({ item: it, title: "Edit the template", back: [to, it.title || "Template"], cancel: to, done: () => (location.hash = to), more: inside ? [inside] : [] });
    return h("div", { style: "display:contents" }, form, h("div", {}, deleting(it, () => (location.hash = "#/templates"))), said);
  }

  // ── ONE SCREEN AT A TIME (`ctx.view`) ──
  const still = x => ((x.dataset.at = `${where.key()}`), x); // (one being read or written in: not drawn again at this address)
  async function draw() {
    at = await where.of({ kind: "template", app: "templates" });
    at.tabs([]);
    said.textContent = "";
    const [, page, ref] = /^(p|edit)\/(.+)$/.exec(at.sub) ?? [];
    if (page === "p") return still(await one(decodeURIComponent(ref)));
    if (page === "edit" && at.me) return still(await edit(decodeURIComponent(ref)));
    return list();
  }
  const screen = ctx.view(root, { render: draw, hold: () => root.firstElementChild?.dataset.at === `${where.key()}` });
  where.onMove(el, () => screen.refresh(), "/templates");
}
