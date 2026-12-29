// TEMPLATE VIEW, a component: HOW A TEMPLATE LOOKS (`site-template`) — a small picture of it in a list, and it large, page by
// page. Not an image: the site itself, drawn by the code that publishes one, read once it comes into view.
//
//   const look = await ctx.require("template-view");
//   look.tiles(list, { href: it => "#/…" | pick: it => …, by })   // by: whose each is, said
//   look.large(it)                                                 // the whole of it, with its pages to choose from
//   look.nameOf(it)                                                // "Website", "Layout" or "Section"
export async function start(ctx) {
  const [B, T, theme, directory] = await Promise.all(["site-build", "site-template", "theme", "directory"].map(n => ctx.require(n)));
  const { h } = theme;
  const css = document.createElement("style");
  css.textContent = `@layer components {
    .cw-templates { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr)); gap: var(--cw-space-5) var(--cw-space-4); }
    .cw-templates > * { display: grid; gap: 4px; align-content: start; text-align: left; color: inherit; text-decoration: none; padding: 0; border: 0; background: none; font: inherit; min-width: 0; cursor: pointer; }
    .cw-templates b { overflow-wrap: anywhere; line-height: 1.3; margin-top: 6px; } .cw-templates small { color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 400; }
    .cw-templates > :hover b { color: var(--cw-accent); }
    .cw-tpic { position: relative; overflow: hidden; aspect-ratio: 4 / 3; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-bg-sunken); display: block; }
    .cw-tpic.large { aspect-ratio: auto; height: 60vh; max-height: min(68vh, 720px); overflow: auto; }
    .cw-tpic > .in { position: absolute; left: 0; top: 0; width: 1200px; transform-origin: 0 0; color-scheme: light; background: #fff; }
    .cw-tpic > .none { position: absolute; inset: 0; display: grid; place-items: center; padding: var(--cw-space-3); color: var(--cw-muted); font-size: var(--cw-text-sm); text-align: center; }
    .cw-tpages { display: flex; gap: 6px; overflow-x: auto; padding: 2px; } .cw-tpages button { flex: none; padding: 5px 12px; font-weight: 600; font-size: var(--cw-text-sm); } .cw-tpages [aria-pressed=true] { background: var(--cw-accent-soft); color: var(--cw-accent); }
  }`;
  document.head.append(css);
  const NAMES = { site: "Website", layout: "Layout", section: "Section" };
  const nameOf = it => NAMES[T.whatOf(it)];
  const MORE = `.root *{animation:none!important}.slot{display:grid;place-items:center;min-height:220px;margin:10px;border:2px dashed #7a7a7a80;border-radius:12px;opacity:.7;font:500 20px/1.4 system-ui,sans-serif}`;

  // (Its pictures as addresses the page can show, made once for each template; its fonts, once each.)
  const shown = new Map();
  const ready = it => ctx.cache(shown, it.ref + (it.edited ?? ""), async () => {
    const { what, site, blobs } = await T.open(it);
    for (const f of site.files) await ctx.optional("a template's font", (async () => document.fonts.add(await new FontFace(f.name, await blobs[f.id].arrayBuffer()).load()))(), () => null);
    return { what, site: { ...site, media: Object.fromEntries(Object.keys(site.media).map(k => [k, URL.createObjectURL(blobs[k])])) } };
  });
  function picture(it, { large = false } = {}) {
    const inside = h("div", { className: "in", inert: true, ariaHidden: "true" });
    const box = h("span", { className: `cw-tpic${large ? " large" : ""}` }, inside);
    const shadow = inside.attachShadow({ mode: "open" });
    // (Large, as high as it is; a section, in the middle of its picture.)
    let middle = false;
    const fit = () => {
      const k = box.clientWidth / 1200;
      const high = inside.offsetHeight * k;
      inside.style.transform = `scale(${k})`;
      inside.style.top = middle ? `${Math.max(0, (box.clientHeight - high) / 2)}px` : "0";
      if (large && high) box.style.height = `${high + 2}px`;
    };
    const size = new ResizeObserver(fit);
    size.observe(box), size.observe(inside);
    const none = text => box.append(h("span", { className: "none", textContent: text }));
    async function draw(page = 0) {
      const { what, site } = await ready(it);
      const g = what === "layout" ? site.layouts[0] : (site.pages[page] ?? site.pages[0]);
      B.drawIn(shadow, site, g, MORE + (what === "section" ? ".root{min-height:0}" : ""));
      if (what !== "site") shadow.querySelector(".root > footer:last-child").remove();
      middle = what === "section" && !large;
      fit();
      return site;
    }
    const failed = async e => none((await ctx.say(e)) ?? "It can’t be shown.");
    return { box, draw, failed };
  }
  // (Read as it comes into view: a page of them is a page of websites.)
  const seen = new IntersectionObserver(list => {
    for (const { target, isIntersecting } of list) if (isIntersecting) seen.unobserve(target), target.show();
  }, { rootMargin: "300px" });
  function small(it) {
    const p = picture(it);
    p.box.show = () => ctx.background("a template's picture", p.draw().then(null, p.failed));
    seen.observe(p.box);
    return p.box;
  }
  function tiles(list, { href = null, pick = null, by = true } = {}) {
    return h("div", { className: "cw-templates" }, ...list.map(it => h(pick ? "button" : "a", pick ? { type: "button", onclick: () => pick(it) } : { href: href(it) },
      small(it), h("b", { textContent: it.title }), h("small", {}, nameOf(it), ...(by ? [" by ", directory.nameEl(it.by)] : []), it.private ? " · only you" : ""))));
  }
  function large(it) {
    const p = picture(it, { large: true });
    const pages = h("div", { className: "cw-tpages", role: "group", ariaLabel: "Its pages" });
    const show = i => {
      pages.childNodes.forEach((b, j) => (b.ariaPressed = String(i === j)));
      p.box.scrollTop = 0;
      return p.draw(i);
    };
    ctx.background("a template, large", (async () => {
      const site = await p.draw();
      if (T.whatOf(it) !== "site" || site.pages.length < 2) return;
      pages.append(...site.pages.map((g, i) => h("button", { type: "button", textContent: g.name, onclick: () => ctx.background("a template's page", show(i).then(null, p.failed)) })));
      pages.firstChild.ariaPressed = "true";
    })().then(null, p.failed));
    return h("div", { style: "display:grid;gap:10px" }, pages, p.box);
  }
  return { tiles, large, nameOf };
}
