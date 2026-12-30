// SITE BUILD, a module: A WEBSITE AS DATA, and the pages made of it — Builder's canvas and the published site are drawn by
// this one code, so what is seen while editing is what visitors get. Pure: no network, no page of its own.
//
// A SITE: { name, colors: [{ id, name, v }], fonts: { title, text }, css, media: { id: picture }, files: [{ name, ext, data }],
//   parts: { id: { name, root } }, pages: [page], listing: page, styles, names: { pageId: file } }
// A PAGE: { id, name, kids, under?, menu?, about?, cat?, tags?, s?, css? }
// A NODE: { id, type, s, t?, p?, h?, css?, name?, appear?, from?, kids?, … }: `s` its styles, `t` on a tablet, `p` on a phone,
//   `h` with the pointer over it; the rest by its type (`html`, below).
//
//   const b = await ctx.require("site-build");
//   b.html(node, site, page, out)       // a node as HTML; `out`: for the published page, else for the canvas
//   b.css(site, page, "@media")         // { vars, page, text }: the page's styles ("@container" on the canvas)
//   b.files(site, { base })             // the published site: { "index.html": text, "pictures/a.webp": picture, … }
//
// NOTHING OF A SITE RUNS: text is escaped, an address is only http(s), mailto, tel, another site on Freenet or a page of the site, own CSS loads
// nothing. The one script is Builder's reader of media by link (`site-reader`), the same for every site.

// THE NODES' OWN NUMBERS, unique in the site open here.
export const count = { next: 1 };
export const N = (type, s = {}, x = {}, kids) => ({ id: "n" + count.next++, type, s, ...x, ...(kids ? { kids } : {}) });
export const HOLDS = n => n.type === "section" || n.type === "box";
export const esc = t => String(t ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ID = /^[\w-]{1,60}$/;

// ── ADDRESSES ──
// `cw:#/…` is a place in Craftworks (an inserted item's own page), `page:<id>` a page of the site.
export const where = { base: "/" }; // (Craftworks' own address on this node, set by whoever builds)
// ANOTHER SITE ON FREENET, or a page below it: kept without the node it was copied from (as `links` does), so it opens on
// the visitor's own.
const SITE = /^\/v[12]\/contract\/web\/[1-9A-HJ-NP-Za-km-z]{40,50}\/[^\s"'<>\\]*$/;
const freenet = u => {
  const path = /^(?:https?:\/\/[^\s/?#@]+)?(\/v[12]\/contract\/web\/\S+)$/i.exec(u)?.[1];
  if (!path) return "";
  const at = new URL(path, "http://x/");
  for (const k of ["__sandbox", "auth_state"]) if (at.searchParams.has(k)) at.searchParams.delete(k);
  const to = `${at.pathname}${/^(\/[^/]+){4}$/.test(at.pathname) ? "/" : ""}${at.search}${at.hash}`;
  return SITE.test(to) ? to : "";
};
export const href = (u, site, out) => {
  u = String(u ?? "").trim();
  if (/^cw:#\/[\w:\/-]*$/.test(u)) return where.base + u.slice(3);
  const p = everyPage(site).find(p => "page:" + p.id === u);
  if (p) return out ? fileOf(site, p) : "#" + p.id;
  return freenet(u) || (/^(https?:\/\/|mailto:|tel:)/i.test(u) ? u : "");
};
// (Out of the site, by its `href`: in a tab of its own. A page of the site is a file beside this one.)
const away = h => (/^(https?:|\/)/i.test(h) ? ' target="_blank" rel="noopener"' : "");
const slug = t => String(t).normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

// ── PAGES IN LEVELS, and what they are about ──
// A page is under another (`under`), has one category (`cat`) and tags (`tags`: Craftworks' own, one word each).
export const under = (site, id) => site.pages.filter(p => (p.under && site.pages.some(q => q.id === p.under) ? p.under : "") === (id ?? ""));
export const inOrder = (site, id = "", d = 0) => under(site, id).flatMap(p => [{ p, d }, ...inOrder(site, p.id, d + 1)]);
export const above = (site, p) => {
  const l = [];
  for (let q = p; (q = site.pages.find(x => x.id === q.under)) && !l.includes(q) && q !== p; ) l.unshift(q);
  return l;
};
export const same = (a, b) => a.toLowerCase() === b.toLowerCase();
export const asTags = text => [...new Set(String(text ?? "").split(/[,\s]+/).map(t => t.replace(/^#+/, "").toLowerCase()).filter(Boolean))].slice(0, 20);
// EACH CATEGORY AND TAG IN USE HAS A PAGE OF ITS OWN, made from the layout chosen for them (`site.listing`) at every publish.
export const lists = site => {
  const cats = [];
  const tags = [];
  for (const p of site.pages) {
    if (p.cat && !cats.some(c => same(c, p.cat))) cats.push(p.cat);
    for (const t of p.tags ?? []) if (!tags.includes(t)) tags.push(t);
  }
  const used = new Set();
  const file = (kind, name) => {
    const f = `${kind}-${slug(name) || "list"}`;
    let n = f;
    for (let i = 2; used.has(n); i++) n = `${f}-${i}`;
    used.add(n);
    return n + ".html";
  };
  const all = [...cats.map(c => ({ id: "cat-" + c, name: c, cat_: c, file: file("category", c) })), ...tags.map(t => ({ id: "tag-" + t, name: "#" + t, tag_: t, file: file("tag", t) }))];
  const layout = site.layouts.find(l => l.id === site.listing) ?? site.layouts[0];
  return all.map(l => ({ ...l, list: true, layout: layout.id, kids: layout.kids, s: {}, css: "" }));
};
export const everyPage = site => [...site.pages, ...lists(site)];
const inList = (p, { cat_, tag_ }) => (cat_ ? !!p.cat && same(p.cat, cat_) : !!p.tags?.includes(tag_));
// THE PAGES a page list shows: `of` "" (those under this page; on a list page, what the list is of), "all", "cat-…", "tag-…".
const listed = (site, page, of) => {
  const l = inOrder(site).map(x => x.p);
  if (of === "all") return l.filter(p => p !== site.pages[0] && p !== page);
  if (of?.startsWith("cat-")) return l.filter(p => inList(p, { cat_: of.slice(4) }));
  if (of?.startsWith("tag-")) return l.filter(p => inList(p, { tag_: of.slice(4) }));
  if (page.list) return l.filter(p => inList(p, page));
  return site.layouts.includes(page) ? l.slice(1, 4) : under(site, page.id);
};
// THE WAY BACK: the front page, those above this one, else its category.
const trail = (site, page) => {
  const home = site.pages[0];
  if (page === home) return [];
  const cat = page.cat && !page.under && lists(site).find(l => l.cat_ && same(l.cat_, page.cat));
  return [home, ...above(site, page).filter(p => p !== home), ...(cat ? [cat] : []), page];
};
// A PAGE'S FILE: the name it was first published under (`site.names`), so links to it stay right when it is renamed.
const NAMED = /^[a-z0-9][a-z0-9-]{0,80}\.html$/;
export function fileNames(site) {
  const names = new Map([[site.pages[0], "index.html"]]);
  const used = new Set(["index.html", ...lists(site).map(l => l.file)]);
  const rest = site.pages.slice(1);
  for (const p of rest) {
    const n = Object.hasOwn(site.names ?? {}, p.id) ? site.names[p.id] : "";
    if (NAMED.test(n) && !used.has(n)) names.set(p, n), used.add(n);
  }
  for (const p of rest) {
    if (names.has(p)) continue;
    const f = slug(p.name) || "page";
    let n = f + ".html";
    for (let i = 2; used.has(n); i++) n = `${f}-${i}.html`;
    names.set(p, n), used.add(n);
  }
  return names;
}
export const fileOf = (site, p) => p.file ?? fileNames(site).get(p) ?? "index.html";

// ── A NODE AS HTML ──
const words = (t, site, out) =>
  esc(t)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, a, u) => {
      const h = href(u.replace(/&#38;/g, "&"), site, out);
      return h ? `<a href="${esc(h)}"${away(h)}>${a}</a>` : a;
    })
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\*([^*]+)\*/g, "<i>$1</i>")
    .replace(/\n/g, "<br>");
const empty = text => `<span class="nopic" style="min-height:0">${text}</span>`;
const picture = (site, src, out) => (out ? `pictures/${src}.webp` : site.media[src]);
const has = (site, src) => ID.test(src ?? "") && Object.hasOwn(site.media, src);
// WHAT A SITE READS BY LINK: what finds the file, nothing more of the reference.
const link = r => esc(JSON.stringify({ key: r.key, root: r.root, size: r.size, name: r.name, type: r.type }));
const DRAW = {
  section: (n, { a, kids }) => `<section ${a}>${kids()}</section>`,
  box: (n, { a, kids }) => `<div ${a}>${kids()}</div>`,
  text(n, { a, site, page, out }) {
    const tag = /^(h[123]|p)$/.test(n.tag) ? n.tag : "p";
    const text = n.from === "listname" ? String(n.text).replace("{name}", page === site.master || site.layouts.includes(page) ? "Name of the page" : page.name) : n.text;
    return `<${tag} ${a}>${words(text, site, out)}</${tag}>`;
  },
  button(n, { a, site, out }) {
    const h = href(n.href, site, out);
    return `<a ${a}${h ? ` href="${esc(h)}"${away(h)}` : ""}>${esc(n.text)}</a>`;
  },
  // MEDIA BY LINK: only its small picture is in the site; the site's one reader brings the rest when asked.
  player(n, { a, site, out }) {
    const media = n.media === "audio" ? "audio" : "video";
    const pic = media === "video" && has(site, n.src) ? `<img src="${esc(picture(site, n.src, out))}" alt="" draggable=false>` : "";
    const play = `<button type="button" aria-label="Play"${out ? "" : " tabindex=-1"}><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button>`;
    return `<div ${a}${out && n.ref ? ` data-play="${link(n.ref)}"` : ""}>${out ? `<${media} hidden playsinline></${media}>` : ""}${pic}${play}</div>`;
  },
  image(n, { a, site, out }) {
    if (!has(site, n.src)) return out ? "" : `<div ${a}><span class="nopic">Choose a picture</span></div>`;
    const whole = out && site.links?.[n.src]; // (its size said too: the small one stands where the whole one will)
    return `<img ${a} src="${esc(picture(site, n.src, out))}" alt="${esc(n.alt)}"${whole ? ` width="${Number(whole.w)}" height="${Number(whole.h)}" data-link="${link(whole)}"` : ""}${out ? ' loading="lazy"' : " draggable=false"}>`;
  },
  table(n, { a, site, out }) {
    const row = (r, t) => `<tr>${r.map(c => `<${t}>${words(c, site, out)}</${t}>`).join("")}</tr>`;
    return `<div ${a}><table><thead>${n.rows.slice(0, 1).map(r => row(r, "th")).join("")}</thead><tbody>${n.rows.slice(1).map(r => row(r, "td")).join("")}</tbody></table></div>`;
  },
  shape: (n, { a }) => `<div ${a}></div>`,
  question: (n, { a, site, out }) => `<details ${a}${out ? "" : " open"}><summary>${esc(n.q)}</summary><p>${words(n.text, site, out)}</p></details>`,
  menu(n, { a, site, page, out }) {
    const to = p => `<a href="${esc(href("page:" + p.id, site, out))}"${p === page ? ' aria-current="page"' : ""}>${esc(p.name)}</a>`;
    const shown = l => l.filter(p => p.menu !== "no");
    const wide = shown(under(site)).map(p => {
      const k = shown(under(site, p.id));
      return k.length ? `<span class="has">${to(p)}<span class="sub">${k.map(to).join("")}</span></span>` : to(p);
    });
    const tall = (id, d) => shown(under(site, id)).map(p => `<span style="padding-left:${d * 18}px">${to(p)}</span>${tall(p.id, d + 1)}`).join("");
    return `<nav ${a} aria-label="Menu"><details><summary>Menu</summary><div class="all">${tall("", 0)}</div></details><div>${wide.join("")}</div></nav>`;
  },
  crumbs(n, { a, site, page, out }) {
    const l = trail(site, page);
    if (!l.length) return out ? "" : `<nav ${a}>${empty("The way back, on pages under the first one")}</nav>`;
    const li = (p, i) => (i === l.length - 1 ? `<li aria-current="page">${esc(p.name)}</li>` : `<li><a href="${esc(href("page:" + p.id, site, out))}">${esc(p.name)}</a></li>`);
    return `<nav ${a} aria-label="Breadcrumb"><ol>${l.map(li).join("")}</ol></nav>`;
  },
  about(n, { a, site, page, out }) {
    const l = lists(site).filter(x => inList(page, x));
    if (!l.length) return out ? "" : `<div ${a}>${empty("This page has no category or tags yet")}</div>`;
    return `<div ${a}>${l.map(x => `<a href="${esc(href("page:" + x.id, site, out))}">${esc(x.name)}</a>`).join("")}</div>`;
  },
  pages(n, { a, site, page, out }) {
    const one = p => `<a href="${esc(href("page:" + p.id, site, out))}"><b>${esc(p.name)}</b>${p.about ? `<span>${esc(p.about)}</span>` : ""}${p.cat ? `<small>${esc(p.cat)}</small>` : ""}</a>`;
    return `<div ${a}>${listed(site, page, n.of).map(one).join("") || (out ? "" : '<span class="nopic">No pages here yet</span>')}</div>`;
  },
};
export const TYPES = [...Object.keys(DRAW), "part"];
export function html(n, site, page, out) {
  if (!n || !ID.test(n.id ?? "")) return "";
  const data = out ? "" : ` data-id="${n.id}"`;
  if (n.type === "part") {
    const p = Object.hasOwn(site.parts, n.ref) ? site.parts[n.ref] : null;
    return p && p.root.type !== "part" ? `<div class="${n.id} part"${data}>${html(p.root, site, page, out)}</div>` : "";
  }
  // THE PLACE OF A PAGE's OWN CONTENT (`site-master`): its things as they are; with none, said on the canvas.
  if (n.type === "slot") return n.kids?.length ? n.kids.map(k => html(k, site, page, out)).join("") : out ? "" : `<div class="${n.id} slot"${data}>${page === site.master || site.layouts.includes(page) ? "Each page’s own content goes here" : "This page has nothing of its own yet"}</div>`;
  if (!Object.hasOwn(DRAW, n.type)) return "";
  const a = `class="${n.id} ${n.type}${/^[a-z]+$/.test(n.appear ?? "") ? " ap-" + n.appear : ""}"${data}`;
  return DRAW[n.type](n, { a, site, page, out, kids: () => (n.kids ?? []).map(k => html(k, site, page, out)).join("") });
}

// ── STYLES ──
const BASE = `*{box-sizing:border-box;min-width:0}h1,h2,h3,p,details{margin:0}h1,h2,h3{line-height:1.05;text-wrap:balance}img{display:block;max-width:100%;object-fit:cover}
.section{position:relative;width:100%}.box{position:relative}.text a{color:inherit}.button{display:inline-block;text-decoration:none;text-align:center;align-self:flex-start}
.menu a{color:inherit;text-decoration:none;padding:6px 0}.menu a[aria-current]{border-bottom:2px solid}.menu>div{display:flex;gap:26px;flex-wrap:wrap}.menu>details{display:none}.menu summary{cursor:pointer;font-weight:700}
.menu .has{position:relative;display:inline-flex}.menu .sub{display:none;position:absolute;top:100%;left:-14px;z-index:20;min-width:190px;padding:8px 14px;background:var(--c-bg);color:var(--c-ink);border-radius:10px;box-shadow:0 8px 30px #0003}.menu .has:is(:hover,:focus-within) .sub{display:grid}.menu .has>a::after{content:" \\25BE"}
.menu details{position:relative}.menu .all{position:absolute;right:0;top:calc(100% + 10px);z-index:20;width:max-content;max-width:80vw;padding:10px 18px;background:var(--c-bg);color:var(--c-ink);border-radius:12px;box-shadow:0 8px 30px #0003}.menu .all>span{display:block}
.crumbs ol{display:flex;flex-wrap:wrap;gap:4px 0;list-style:none;margin:0;padding:0}.crumbs li+li::before{content:var(--sep,"/");padding:0 .6em;opacity:.6}.crumbs a{color:inherit}.crumbs li[aria-current]{font-weight:600}
.about{display:flex;flex-wrap:wrap;gap:8px}.about a{color:inherit;text-decoration:none;padding:5px 12px;border-radius:99px;background:var(--chip,#00000012)}
.pages>a{display:grid;gap:6px;align-content:start;color:inherit;text-decoration:none;padding:var(--cell,20px);border-radius:14px;background:var(--chip,#0000000d)}.pages b{font-family:var(--font-title);font-size:1.25em;line-height:1.2}.pages small{opacity:.75}
.question summary{cursor:pointer;font-weight:700}.question p{padding-top:8px}.table{overflow-x:auto}.table table{width:100%;border-collapse:collapse}.table :is(th,td){text-align:left;padding:var(--cell,10px 14px);border-bottom:var(--rule,1px) solid var(--line,currentColor)}.table tbody tr:nth-child(odd){background:var(--stripe,transparent)}
.player{position:relative;overflow:hidden}.player>img,.player>video{display:block;width:100%;height:100%;object-fit:cover}.player>[hidden],.player[data-state=open]>img{display:none}.player>audio{width:100%}
.player>button{border:0;cursor:pointer;display:grid;place-items:center;width:64px;height:64px;border-radius:50%;background:var(--play,#000);color:var(--play-ink,#fff)}.player>img~button{position:absolute;inset:0;margin:auto}.player>button svg{width:55%;fill:currentColor}.player[data-state=opening]>button{opacity:.5}
.player[data-state=gone]::after{content:"This is not on the network right now.";display:block;padding:8px 0}
.nopic{display:grid;place-items:center;height:100%;min-height:120px;opacity:.5}
@keyframes rise{from{opacity:0;translate:0 50px}}@keyframes fade{from{opacity:0}}@keyframes slide{from{opacity:0;translate:-80px 0}}@keyframes grow{from{opacity:0;scale:.8}}
@media(prefers-reduced-motion:no-preference){@supports(animation-timeline:view()){.ap-rise,.ap-fade,.ap-slide,.ap-grow{animation:fade both;animation-timeline:view();animation-range:entry 0% entry 70%}.ap-rise{animation-name:rise}.ap-slide{animation-name:slide}.ap-grow{animation-name:grow}}}`;
const SHADOWS = { none: "none", soft: "0 6px 24px #0000001f", strong: "0 18px 50px #00000047", hard: "8px 8px 0 #000" };
const LAYOUTS = { stack: "display:flex;flex-direction:column", row: "display:flex;flex-direction:row", free: "display:block" };
// OWN CSS LOADS NOTHING: no address, no import, and no escape (\) to spell one with.
const LOADS = /(?:url|image|image-set|-webkit-image-set|cross-fade|src|paint|element)\s*\(|expression|@import|@font-face|@charset|@namespace/gi;
export const still = c => {
  for (let was; was !== c; ) (was = c), (c = c.replace(/[<\\]|\/\*[^]*?\*\//g, "").replace(LOADS, ""));
  return c;
};
export const safe = v => still(String(v)).replace(/[{}>;]/g, "");
export const family = v => String(v).replace(/[{}<>;\\()]/g, "");
// One node's styles as CSS: ours (layout, cols, span, second colour, shadow) turned into the browser's.
const columns = n => `grid-template-columns:repeat(${n},minmax(0,1fr))`;
const OURS = {
  layout: (v, s, all) => (v === "grid" ? `display:grid;${columns(safe(all.cols ?? 3))}` : (LAYOUTS[v] ?? "")),
  cols: (v, s, all) => (!s.layout && all.layout === "grid" ? columns(v) : ""),
  span: v => `grid-column:span ${v}`,
  rowspan: v => `grid-row:span ${v}`,
  color2: (v, s, all) => `background-image:linear-gradient(${safe(all.angle ?? "135")}deg,${safe(all["background-color"] ?? "transparent")},${v})`,
  angle: () => "",
  shadow: v => `box-shadow:${SHADOWS[v] ?? "none"}`,
  hide: v => (v === "yes" ? "display:none!important" : ""),
};
function decl(s, free, all = s) {
  const o = free ? ["position:absolute"] : [];
  for (const [k, v0] of Object.entries(s)) {
    const v = safe(v0);
    if (Object.hasOwn(OURS, k)) o.push(OURS[k](v, s, all));
    else if (/^[a-z-]+$/.test(k)) o.push(`${k}:${v}`);
  }
  return o.filter(Boolean).join(";");
}
export const ownCss = c => {
  c = still(String(c ?? ""));
  let d = 0;
  for (const x of c) if (x === "{") d++;
  else if (x === "}" && --d < 0) return "";
  return d ? "" : c;
};
const any = o => !!o && Object.keys(o).length > 0;
// THE PHONE BY ITSELF: what was placed freely reads in one column, a grid in one, a row wraps; what is set for the phone wins.
function onPhone(n, c, s, st, free) {
  const o = [];
  if (free) o.push(`${c}{position:relative;left:auto;top:auto;right:auto;bottom:auto;width:${n.type === "button" || n.type === "shape" ? "auto" : "100%"}}`);
  if (s.layout === "free") o.push(`${c}{display:flex;flex-direction:column;gap:18px;height:auto;min-height:0}`);
  if (st.layout === "grid" && st.cols > 1) o.push(`${c}{grid-template-columns:minmax(0,1fr)}`, `${c}>*{grid-column:auto;grid-row:auto}`);
  if (st.layout === "row" && n.type === "section") o.push(`${c}{flex-direction:column;align-items:stretch}`, `${c}>*{width:100%}`);
  if (n.type === "menu") o.push(`${c}>div{display:none}${c}>details{display:block}${c}>details a{display:block;padding:10px 0;border:0}`);
  if (any(n.p)) o.push(`${c}${c}{${decl(n.p, false, { ...st, ...n.p })}}`);
  return o;
}
// A PAGE's OWN STYLE, over that of its layout and the master.
const levels = (site, page) => [site.master, site.layouts.find(l => l.id === (page.layout ?? page.id)), page].filter((g, i, all) => g && all.indexOf(g) === i);
export function css(site, page, at) {
  const [base, tab, phone, own] = [[], [], [], []];
  const walk = (n, parent) => {
    if (!n || !ID.test(n.id ?? "")) return;
    const c = "." + n.id;
    const s = n.s ?? {};
    const free = !!parent && HOLDS(parent) && parent.s.layout === "free";
    const st = { ...s, ...n.t };
    base.push(`${c}{${decl(s, free)}}`);
    if (any(n.t)) tab.push(`${c}{${decl(n.t, false, st)}}`);
    phone.push(...onPhone(n, c, s, st, free));
    if (any(n.h)) base.push(`${c}{transition:all .2s}${c}:hover{${decl(n.h, false, { ...s, ...n.h })}}`);
    if (n.css) own.push(`${c}{${ownCss(n.css)}}`);
    if (n.type === "part" && Object.hasOwn(site.parts, n.ref) && site.parts[n.ref].root.type !== "part") walk(site.parts[n.ref].root, null);
    n.kids?.forEach(k => walk(k, n));
  };
  page.kids.forEach(k => walk(k, null));
  const colors = site.colors.filter(c => ID.test(c.id)).map(c => `--c-${c.id}:${safe(c.v)}`);
  const vars = `--font-title:${family(site.fonts.title)};--font-text:${family(site.fonts.text)};${colors.join(";")}`;
  const upTo = (q, l) => (l.length ? `${at} (max-width:${q}px){${l.join("")}}` : "");
  return { vars, page: decl(Object.assign({}, ...levels(site, page).map(g => g.s))), text: [BASE, base.join("\n"), upTo(1000, tab), upTo(640, phone), own.join("\n"), ownCss(site.css), ...levels(site, page).map(g => ownCss(g.css))].join("\n") };
}

// ── BUILT WITH CRAFTWORKS ──
// AT THE FOOT OF EVERY SITE (onlyabrak, 12-29: "add footer attribution Built with Craftworks for all website publish with
// us"): in the site's own colours, but not the site's to remove. It is no node, so nothing in the editor or in the text an
// agent changes holds it; and it stands in a closed shadow tree whose own rules are all `!important`, which there win over
// any rule of the page. A colour pair too close to read is black on white instead.
export const CREDIT = "/v1/contract/web/FDoZfSQC3XiwxiEEtJ7EDyCMMAUFWjMoqiArYvVT658/"; // (the Builder website, with the guide: by its path, so it opens on the visitor's own node)
const rgb = v => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(v).trim())?.[1];
  return m ? (m.length === 3 ? [...m].map(x => x + x) : m.match(/../g)).map(x => parseInt(x, 16)) : null;
};
const light = c => {
  const [r, g, b] = c.map(x => ((x /= 255), x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
export function credit(site) {
  const of = id => rgb(site.colors.find(c => c.id === id)?.v);
  const [ink, bg] = [of("ink"), of("bg")];
  const [fg, back] = ink && bg && contrast(ink, bg) >= 4.5 ? [ink, bg].map(c => `rgb(${c.join(",")})`) : ["#000", "#fff"];
  const own = "all:initial!important;";
  const style = `:host{${own}display:block!important;position:relative!important;z-index:2147483647!important;box-sizing:border-box!important;width:100%!important;padding:16px 20px!important;background:${back}!important;color:${fg}!important;text-align:center!important;font:500 14px/1.5 system-ui,sans-serif!important}a{color:inherit!important;text-decoration:none!important}a:hover,a:focus-visible{text-decoration:underline!important}b{font-weight:700!important}`;
  return { style, inside: `<style>${style}</style><a href="${CREDIT}" target="_blank" rel="noopener">Built with <b>Craftworks</b></a>` };
}

// ONE PAGE DRAWN in a shadow tree (the canvas, a template's picture), as wide as it is given.
export function drawIn(shadow, site, page, more = "", cls = "") {
  const c = css(site, page, "@container");
  const foot = document.createElement("footer");
  foot.attachShadow({ mode: "closed" }).innerHTML = credit(site).inside;
  shadow.innerHTML = `<style>:host{display:block}.root{container-type:inline-size;contain:layout paint style inline-size;min-height:700px;${c.vars};font-family:var(--font-text);line-height:1.55;font-size:16px;background:var(--c-bg);color:var(--c-ink);${c.page}}${c.text}${more}</style><div class="root ${cls}">${page.kids.map(k => html(k, site, page, false)).join("")}</div>`;
  shadow.querySelector(".root").append(foot);
}

// ── THE PUBLISHED SITE: plain files ──
const uses = site => JSON.stringify([site.pages, site.parts, lists(site).length ? site.layouts.find(l => l.id === site.listing) : null]);
// (`site.links`: its pictures that are read by link, put there by `sites` as it publishes.)
export function reads(site) {
  let any = Object.keys(site.links ?? {}).length > 0;
  JSON.parse(uses(site), (_, v) => ((any ||= v?.type === "player" && !!v.ref), v));
  return any;
}
// (Every picture and font a draft's text names, whether it is here or not.)
export const named = units => {
  const at = JSON.parse(units.site ?? "{}");
  const seen = Object.values(units).flatMap(text => [...text.matchAll(/"src":"([^"]+)"/g)].map(m => m[1])).filter(k => ID.test(k));
  return [...new Set([...seen, ...(at.files ?? []).map(f => f.id).filter(Boolean)])];
};
export const usedMedia = site => {
  const all = uses(site);
  return Object.keys(site.media).filter(k => ID.test(k) && all.includes(`"src":"${k}"`));
};
// WHICH ONE that is, in words for the person who must choose it again: what it shows and every page it is on, or the font's name.
export function whichIs(site, id) {
  const font = site.files.find(f => f.id === id);
  if (font) return `the font “${font.name}”`;
  const on = n => (n?.src === id ? n : n?.kids?.map(on).find(Boolean));
  const all = [...site.pages, ...Object.values(site.parts ?? {})].map(p => [on(p.root ?? p), p.name]).filter(([n]) => n);
  const says = all.map(([n]) => n.alt || n.name).find(Boolean);
  if (all.length) return `${says ? `the picture “${says}”` : "a picture"} on ${[...new Set(all.map(([, name]) => name))].join(" and ")}`;
  return "a picture";
}
const FONT_FILE = /^(woff2|woff|ttf|otf)$/;
// A LARGE PICTURE MADE SMALL, to be there at once while the whole one is read by link (`sites`, `site-template`): { w, h, blob },
// the size being the whole one's; null, where it is small as it is.
const [LARGE, SMALL] = [20000, 640]; // bytes; the small one's longer side
export async function lighter(whole) {
  if (whole.size <= LARGE) return null;
  const b = await createImageBitmap(whole);
  const k = Math.min(1, SMALL / Math.max(b.width, b.height));
  const c = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) });
  c.getContext("2d").drawImage(b, 0, 0, c.width, c.height);
  const blob = await new Promise(done => c.toBlob(done, "image/webp", 0.7));
  return blob && blob.size < whole.size * 0.7 ? { w: b.width, h: b.height, blob } : null;
}
export function files(site, { base = "/" } = {}) {
  where.base = base;
  const f = {};
  const script = reads(site);
  const styled = JSON.stringify([site.fonts, site.css, site.pages, site.parts, site.layouts]);
  const faced = x => FONT_FILE.test(x.ext) && styled.includes(x.name); // (a font nothing uses any more stays in the draft)
  const faces = site.files.map((x, i) => (faced(x) ? `@font-face{font-family:"${family(x.name).replace(/"/g, "")}";src:url(fonts/${i}.${x.ext})}` : "")).join("");
  const foot = `<footer><template shadowrootmode="closed">${credit(site).inside}</template></footer>`;
  for (const p of everyPage(site)) {
    const c = css(site, p, "@media");
    const title = esc(p === site.pages[0] ? site.name : `${p.name} · ${site.name}`);
    const about = p.about ? `<meta name="description" content="${esc(p.about)}">` : "";
    const body = `body{margin:0;font-family:var(--font-text);line-height:1.55;background:var(--c-bg);color:var(--c-ink);${c.page}}`;
    f[fileOf(site, p)] = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>${about}<style>${faces}:root{${c.vars}}${body}${c.text}</style></head><body>${p.kids.map(k => html(k, site, p, true)).join("")}${foot}${script ? '<script src="media.js"></script>' : ""}</body></html>`;
  }
  if (script) f["media.js"] = "";
  for (const k of usedMedia(site)) f[`pictures/${k}.webp`] = site.media[k];
  site.files.forEach((x, i) => faced(x) && (f[`fonts/${i}.${x.ext}`] = x.data));
  return f;
}
