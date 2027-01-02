// BUILDER, an app (`#/builder`): A PERSON'S OWN WEBSITES, made without code and published on Freenet, each at an address
// of its own. This page is the list of them and a new one — empty, or a copy of a sample or a template; one opened fills the
// app (`builder-editor`). What is saved, and publishing, are `sites`.
// TEMPLATES (`site-template`) are used here (`builder-from`) and made here (`builder-templates`); looking for one, and
// looking after yours, is the Templates app's. Its Everyone page is what people published and listed (`builder-everyone`).
const picture = data => new Blob([Uint8Array.from(atob(data.split(",")[1]), c => c.charCodeAt(0))], { type: "image/webp" });

const notYet = n => (n ? ` · ${n === 1 ? "1 picture" : `${n} pictures`} not saved yet, keep this page open` : "");
// (A template's file from this device: the whole website in it, as one's own.)
function fromFile(ctx, h, start, begin) {
  const input = h("input", { type: "file", accept: ".json,application/json", hidden: true, ariaLabel: "A template’s file" });
  const make = start("From a file", "A website kept as a template’s file on this device.", ["#e9e4d4", "#ffffff", "#e9e4d4"], async () => {
    const T = await ctx.require("site-template");
    const { what, site, blobs, links } = await T.whole(await T.fromFile(input.files[0]));
    if (what !== "site") throw Object.assign(new Error("This file holds a layout or a section, not a whole website."), { kind: "refused-expected" });
    // (The photos in it are new uploads of whoever opens it: onlyabrak, 12-29. One read by link is a file there already.)
    const added = Object.keys(site.media).filter(id => !Object.hasOwn(links, id)).map(id => [id, `${id}.webp`]);
    await begin(site, blobs, Object.fromEntries(added));
  });
  const run = make.onclick;
  make.onclick = () => ((input.value = ""), input.click());
  input.onchange = () => input.files.length && run();
  return [make, input];
}

// (What goes with a draft, and what can't: nobody can take a permanent copy down.)
function goneWith({ name, versions }) {
  const [open, kept] = ["normal", "permanent"].map(k => versions.filter(v => v.kind === k).length);
  const down = open ? ` ${open === 1 ? "Its address" : `Its ${open} addresses`} will show that the site was taken down.` : "";
  const stays = kept ? ` ${kept === 1 ? "Its permanent copy stays" : `Its ${kept} permanent copies stay`} on Freenet, but the list with ${kept === 1 ? "its address and file" : "their addresses and files"} goes too: save what you need first.` : "";
  return `Delete “${name}”?${down} The draft and its pictures are deleted.${stays}`;
}

const CSS = `<style>@layer apps {
    .bl { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--cw-space-5); padding: var(--cw-space-5) var(--cw-gutter); max-width: var(--cw-page); margin-inline: auto; box-sizing: border-box; width: 100%; }
    .bl.on { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); padding: 0; max-width: none; gap: 0; height: 100%; }
    .bl .site { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 2px var(--cw-space-3); padding: var(--cw-space-3) 0; border-bottom: 1px solid var(--cw-line); }
    .bl .site > a { color: inherit; text-decoration: none; font-weight: 600; overflow-wrap: anywhere; } .bl .site > a:hover { color: var(--cw-accent); } .bl .site > small { grid-column: 1; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .bl .site > .acts { grid-column: 2; grid-row: 1 / span 2; display: flex; gap: 6px; flex-wrap: wrap; justify-content: end; }
    @media (max-width: 640px) { .bl .site { grid-template-columns: minmax(0, 1fr); } .bl .site > .acts { grid-area: auto; justify-content: start; margin-top: 6px; } }
    .bl .starts { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr)); gap: var(--cw-space-4); }
    .bl .starts button { display: grid; gap: 4px; align-content: start; text-align: left; padding: var(--cw-space-4); border-radius: var(--cw-radius); } .bl .starts b { font-size: 1rem; } .bl .starts span { color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 400; }
    .bl .starts i { display: flex; height: 54px; border-radius: var(--cw-radius-sm); overflow: hidden; margin-bottom: 6px; border: 1px solid var(--cw-line); } .bl .starts i > u { flex: 1; } .bl .starts i > u:first-child { flex: 3; }
    .bl-said { color: var(--cw-danger); margin: 0 auto; width: 100%; max-width: var(--cw-page); box-sizing: border-box; padding: var(--cw-space-5) var(--cw-gutter) 0; } .bl-said:empty { display: none; }
    .bl .use { display: flex; flex-wrap: wrap; align-items: end; gap: var(--cw-space-3); } .bl .use .cw-field { flex: 0 1 320px; }
    .bl .cw-page { max-width: none; } .bl .cw-page > .cw-post h1 { display: none; } .bl .look { color: inherit; text-decoration: none; display: block; }
  }</style>`;

export async function mount(ctx, el) {
  const [theme, where, sites, kit, text] = await Promise.all(["theme", "where", "sites", "site-kit", "site-text"].map(n => ctx.require(n)));
  const { h, icon, head, state } = theme;
  el.innerHTML = CSS;
  const root = h("div", { className: "bl" });
  const said = h("p", { className: "said bl-said", role: "alert" }); // (over the screens, never in one: a screen built again is thrown away when it is the same)
  el.append(said, root);
  const fail = async e => ((said.textContent = (await ctx.say(e)) ?? ""), said.scrollIntoView({ block: "nearest" }));
  let at = null;
  const sub = () => (ctx.sub ?? "").replace(/^\//, "");
  const menu = () => at.tabs([{ label: "Templates", icon: "templates", href: "#/discover/templates", public: true }], { yoursOn: !at.sub, create: { label: "New website", href: "#/builder/new", on: at.sub === "new" } });

  const samples = async () => JSON.parse(new TextDecoder().decode(await ctx.require("site-samples")));
  const units = async site => (await ctx.require("builder-editor")).partsOf(site);
  async function begin(site, pictures = {}, added = {}) {
    const id = await sites.make({ units: await units(site), pictures, added });
    location.hash = `#/builder/p/${id}`;
  }
  async function copyOf(sample) {
    const { site, wrong } = text.fromText(JSON.stringify(sample.site), { media: sample.pictures, files: [], listing: null });
    if (wrong.length) throw new Error(`The sample could not be read: ${wrong[0]}`);
    const pictures = Object.fromEntries(Object.entries(sample.pictures).map(([k, v]) => [k, picture(v)]));
    await begin(site, pictures);
  }
  async function fresh() {
    const name = h("input", { id: "site-name", maxLength: 100, placeholder: "My website" });
    const start = (title, about, colours, run) => {
      const b = h("button", { type: "button" }, h("i", { ariaHidden: "true" }, ...colours.map(c => h("u", { style: `background:${theme.colourOf(c)}` }))), h("b", { textContent: title }), h("span", { textContent: about }));
      const face = [...b.childNodes]; // (put back after a failure: `theme.action` puts back its words alone)
      b.onclick = () => ((said.textContent = ""), theme.action(b, run, { busy: "Making the website…", done: "Made ✓" })().then(null, e => (b.replaceChildren(...face), fail(e))));
      return b;
    };
    const named = site => ({ ...site, name: name.value.trim() || site.name });
    const list = await samples();
    return h("div", { style: "display:contents" }, theme.back("#/builder", "Your websites"), head("New website"), theme.field("Its name", name), h("div", { className: "starts" },
      start("Empty", "One page with a top bar and a bottom bar. Build the rest yourself.", ["#ffffff", "#e9e4d4", "#1b1c1f"], () => begin(kit.emptySite(name.value.trim() || "My website"))),
      ...list.map(s => start(s.name, s.about, s.site.colors.slice(1, 5).map(c => c.v), () => copyOf({ ...s, site: name.value.trim() ? named(s.site) : s.site }))), ...fromFile(ctx, h, start, (site, ...more) => begin(named(site), ...more))),
      ...templates.toBegin());
  }

  const templates = (await ctx.require("builder-from")).pages({ said, fail, begin });

  const everyone = (await ctx.require("builder-everyone")).pages({ refresh: () => view.refresh() });

  // ── THE LIST ──
  function one(s) {
    const now = s.live ? (s.changed ? "Published, with changes not published yet" : `Published ${theme.when(s.live)}`) + (s.versions.length > 1 ? `, ${s.versions.length} versions` : "") + (s.listed ? ", listed for everyone" : "") : `Not published yet, changed ${theme.when(s.at)}`;
    const open = s.url ? h("a", { className: "cw-btn", href: s.url, textContent: "Open the site" }) : null;
    const del = h("button", { type: "button", className: "cw-btn danger", textContent: "Delete" });
    del.onclick = async () => {
      const yes = await theme.ask(del, { text: goneWith(s), ok: "Delete it" });
      if (yes) await theme.action(del, async () => (await sites.remove(s.id), view.refresh()), { busy: "Deleting…", done: "Deleted ✓" })().then(null, fail);
    };
    return h("div", { className: "site" }, h("a", { href: `#/builder/p/${s.id}`, textContent: s.name }), h("small", { textContent: now + notYet(s.left) }), h("span", { className: "acts" }, h("a", { className: "cw-btn", href: `#/builder/p/${s.id}`, textContent: "Edit" }), open, del));
  }
  async function home() {
    const list = await sites.list();
    const make = () => h("a", { className: "cw-btn primary", href: "#/builder/new" }, icon("plus"), "New website");
    return h("div", { style: "display:contents" }, head("Your websites", { acts: list.length ? [make()] : [] }), list.length ? h("div", {}, ...list.map(one)) : state("Make a website of your own, without code, and publish it on Freenet.", { act: make(), icon: "builder" }));
  }

  // ── ONE SCREEN AT A TIME (`ctx.view`) ──
  let editor = null; // { id, close }
  let host = null;
  async function draw() {
    const id = /^p\/([0-9a-f]{16})$/.exec(sub())?.[1] ?? null;
    const still = x => ((x.dataset.at = sub()), x); // (one being read or written in: not drawn again at this address)
    if (editor && editor.id === id) return host;
    if (editor) {
      const was = editor;
      editor = null;
      await was.close();
    }
    at = await where.of({ kind: "website", app: "builder", yours: "Your websites" });
    menu();
    root.classList.toggle("on", !!id);
    el.classList.toggle("cw-fill", !!id);
    if (said.dataset.at !== sub()) (said.textContent = ""), (said.dataset.at = sub()); // (what was said here stays when this is drawn again)
    if (!id) {
      const [, page, ref] = /^(p|from|edit)\/(.+)$/.exec(at.sub) ?? [];
      if (at.sub === "templates") return (location.hash = "#/discover/templates"), theme.loading("Opening Templates…");
      if (page === "p") return still(await everyone.one(at, decodeURIComponent(ref)));
      if (page === "from") return still(await templates.use(decodeURIComponent(ref)));
      if (!/^(new|edit\/.*)$/.test(at.sub) && (at.others || at.shared)) return everyone.list(at);
      if (at.guest) return state("Make a website of your own, without code, and publish it on Freenet.", { act: h("button", { type: "button", className: "cw-btn primary", textContent: "Log in to make one", onclick: async () => (await ctx.require("space")).loginNeeded() }), icon: "builder" });
      if (page === "edit") return still(await templates.edit(decodeURIComponent(ref)));
      return at.sub === "new" ? still(await fresh()) : home();
    }
    host = still(h("div", { style: "display:contents" }));
    editor = { id, ...(await (await ctx.require("builder-editor")).open(host, id)) };
    return host;
  }
  const view = ctx.view(root, { render: draw, hold: () => root.firstElementChild?.dataset.at === sub() });
  where.onMove(el, () => view.refresh(), "/builder");
}
