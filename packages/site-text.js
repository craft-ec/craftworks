// SITE TEXT, a service: A SITE AS ONE TEXT (JSON), and a text taken back as a site — what an AI agent the person let in reads
// and changes, what a sample is kept as, and what the host publishes from. A SITE IS BUILT ANEW from a text: only what is
// known here is taken over, each value checked, and what is wrong is named by its place ("pages[1].kids[0].s.colour: not a
// style name"), so nothing in a text can put anything else in a site. (The words for an agent: `site-guide`.)
//
//   const text = await ctx.require("site-text");
//   text.toText(site)               // the text; pictures and fonts are only named in it
//   text.fromText(string, now)      // { site, wrong: [place: why], notes } — pictures, fonts and names kept from `now`
//   text.canon(node)                // a node without what is inside it, for telling whether it changed
const NODE = {
  section: ["kids", "item"], box: ["kids", "item"], text: ["text", "tag"], button: ["text", "href"], image: ["src", "alt", "ref"], shape: [], question: ["q", "text"],
  table: ["rows", "range"], menu: [], crumbs: [], about: [], pages: ["of"], part: ["ref"], slot: [], player: ["media", "ref", "src"],
};
const TIMES = /^([1-9]|1\d|2[0-4])$/;
const OURS = { layout: /^(stack|row|grid|free)$/, cols: TIMES, span: TIMES, rowspan: TIMES, shadow: /^(soft|strong|hard|none)$/, hide: /^(yes|no)$/, angle: /^-?\d+$/ };
const FROM = /^[\w:-]{1,24}$/;
const PID = /^[a-z0-9][a-z0-9-]{0,39}$/i;
const HEX = /^[0-9a-f]{64}$/;
const ITEM = /^(space:[0-9a-f]{64}|did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64})\/[A-Za-z0-9_-]{4,80}$|^newest$/;
const PAGE = ["id", "name", "layout", "layers", "kids", "under", "menu", "about", "cat", "tags", "s", "css"];
const EVERY = ["type", "id", "s", "t", "p", "h", "css", "name", "appear", "from"];
const TOP = ["craftworks-site", "name", "colors", "fonts", "css", "master", "layouts", "listing", "pages", "parts", "styles", "pictures"];
const KEPT = "must be kept exactly as Builder wrote it";
const MOST = { deep: 20, things: 5000, bytes: 4e6 };
const obj = x => !!x && typeof x === "object" && !Array.isArray(x);
const STATES = ["s", "t", "p", "h"];
const any = o => !!o && Object.keys(o).length > 0;

export async function start(ctx) {
  const [b, M] = await Promise.all(["site-build", "site-master"].map(n => ctx.require(n)));
  const { N, count, still, safe, ownCss, family, href, asTags } = b;

  // ── WRITTEN ──
  const plain = x => {
    const { kids, s, t, p, h, base: _, ...o } = x;
    for (const [k, v] of Object.entries({ s, t, p, h })) if (any(v)) o[k] = v;
    for (const k in o) if (o[k] == null || (o[k] === "" && k !== "text")) delete o[k];
    return o;
  };
  // A NODE; one from the level above (`up`: its nodes by id) as what it is of and what is different here.
  function written(x, up) {
    const kids = x.kids && x.type !== "slot" ? x.kids.map(k => written(k, up)) : null;
    const of = x.base && up?.get(x.base)?.n;
    if (!of) return kids ? { ...plain(x), kids } : plain(x);
    const o = { base: of.base ?? x.base }; // (by the id it was first given, on the master or a layout: that one is in the text)
    const [now, was] = [plain(x), plain(of)];
    for (const k of new Set([...Object.keys(now), ...Object.keys(was)])) {
      if (k === "id" || k === "type" || JSON.stringify(now[k]) === JSON.stringify(was[k])) continue;
      if (!STATES.includes(k)) o[k] = now[k] ?? null;
      else for (const p of new Set([...Object.keys(now[k] ?? {}), ...Object.keys(was[k] ?? {})])) if ((now[k]?.[p] ?? "") !== (was[k]?.[p] ?? "")) (o[k] ??= {})[p] = now[k]?.[p] ?? "";
    }
    const all = up.get(x.base).kids;
    if (kids && !(kids.length === all.length && kids.every((k, i) => x.kids[i].base === all[i] && Object.keys(k).length === 1))) o.kids = kids;
    return o;
  }
  function toText(site) {
    const page = g => {
      const over = M.over(site, g);
      const up = over && M.byId(over);
      const { kids, s, css, ...p } = g;
      const own = site.layouts.includes(g) || !over ? {} : { kids: M.slotOf(g).kids.map(k => written(k, up)) };
      const layers = !over ? { kids: kids.map(k => written(k, null)) } : M.differs(g, over) ? { layers: kids.map(k => written(k, up)) } : {};
      return { ...p, ...(any(s) ? { s } : {}), ...(css ? { css } : {}), ...layers, ...own };
    };
    const { id: _, name: __, ...master } = page(site.master);
    return JSON.stringify({
      "craftworks-site": 1, name: site.name, colors: site.colors, fonts: site.fonts, css: site.css,
      master, layouts: site.layouts.map(page), listing: site.listing, pages: site.pages.map(page),
      ...(any(site.parts) ? { parts: Object.fromEntries(Object.entries(site.parts).map(([k, p]) => [k, { name: p.name, root: written(p.root, null) }])) } : {}),
      ...(site.styles?.length ? { styles: site.styles } : {}),
      pictures: Object.fromEntries(Object.keys(site.media).map(k => [k, "kept"])),
    }, null, 1);
  }

  // ONE READING of a text: `said.wrong` what stops it, `said.notes` what is only told.
  function reading(f, text) {
    const said = { wrong: [], notes: [] };
    const bad = (at, why) => (said.wrong.push(`${at}: ${why}`), undefined);
    const keys = (o, ok, at) => {
      for (const k of Object.keys(o)) if (!ok.includes(k)) bad(`${at}.${k}`, `not something a site has here. Known: ${ok.join(", ")}`);
    };
    const str = (v, at, max = 5000) => {
      if (v == null) return "";
      if (typeof v === "number") return String(v);
      if (typeof v !== "string") return bad(at, "must be text") ?? "";
      return v.length > max ? bad(at, `too long, at most ${max} letters`) ?? "" : v;
    };
    const css = (v, at) => {
      v = str(v, at, 50000);
      if (still(v) !== v) return bad(at, "own CSS can't load anything or hold a comment, < or \\. Take out url(, image-set(, @import, @font-face and the like") ?? "";
      return v.trim() && !ownCss(v) ? bad(at, "a { or } is missing its other half") ?? "" : v;
    };
    const colors = [];
    // WHAT IS WRONG with one style (nothing: it is fine).
    function styleWrong(k, v, page) {
      if (page && !["background-color", "color", "color2"].includes(k)) return "a page has only background-color, color and color2";
      if (v.length > 300 || safe(v) !== v) return `"${v.slice(0, 40)}" holds something a style can't: no url(, \\, <, {, }, > or ;`;
      if (Object.hasOwn(OURS, k)) return OURS[k].test(v) ? null : `"${v}" isn't one of its values`;
      if (/^--[a-z-]+$/.test(k)) return null;
      if (k === "color2") return CSS.supports("color", v) ? null : `"${v}" is not a colour`;
      if (!/^[a-z-]+$/.test(k) || !CSS.supports(k, "inherit")) return "not a style name";
      if (CSS.supports(k, v)) return null;
      return `"${v}" doesn't fit ${k}${/^-?[\d.]+$/.test(v) && CSS.supports(k, v + "px") ? `. Is it ${v}px?` : ""}`;
    }
    function styles(o, at, page = false) {
      if (o == null) return {};
      if (!obj(o)) return bad(at, "must be { name: value }") ?? {};
      const r = {};
      for (const [k, v0] of Object.entries(o)) {
        if (typeof v0 !== "string" && typeof v0 !== "number") {
          bad(`${at}.${k}`, "must be text or a number");
          continue;
        }
        const v = String(v0).trim();
        if (v === "") continue;
        const why = styleWrong(k, v, page);
        if (why) bad(`${at}.${k}`, why);
        else r[k] = v;
        for (const m of v.matchAll(/var\(--c-([\w-]+)/g)) if (!colors.some(c => c.id === m[1])) bad(`${at}.${k}`, `there is no colour called "${m[1]}"`);
      }
      return r;
    }
    const goes = []; // [address, where it is written]: looked at once every page is known
    const address = (u, at) => {
      u = str(u, at, 2000).trim();
      if (u) goes.push([u, at]);
      return u;
    };
    const wordy = (v, at) => {
      v = str(v, at, 20000);
      for (const m of v.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) goes.push([m[1], at]);
      return v;
    };
    return { f, text, said, bad, keys, str, css, styles, colors, goes, address, wordy, pics: new Set(), ids: new Set(), things: 0 };
  }

  // THE FILE a player or a picture reads by link: exactly these, nothing else.
  function link(x, at, r) {
    if (r == null) return undefined;
    const right = obj(r) && HEX.test(r.key) && HEX.test(r.root) && Number.isSafeInteger(r.size) && r.size > 0 && typeof r.name === "string" && /^[\w.+\/-]{1,100}$/.test(r.type);
    return right ? { key: r.key, root: r.root, size: r.size, name: r.name.slice(0, 200), type: r.type } : x.bad(at, KEPT);
  }
  // WHAT EACH TYPE HAS OF ITS OWN: (the reading, what is written, the node made, its place).
  const OWN = {
    text(x, o, n, at) {
      n.text = x.wordy(o.text, at + ".text");
      n.tag = o.tag ?? "p";
      if (!["h1", "h2", "h3", "p"].includes(n.tag)) x.bad(at + ".tag", "must be h1, h2, h3 or p"), (n.tag = "p");
    },
    button: (x, o, n, at) => ((n.text = x.str(o.text, at + ".text", 200)), (n.href = x.address(o.href, at + ".href"))),
    question: (x, o, n, at) => ((n.q = x.str(o.q, at + ".q", 500)), (n.text = x.wordy(o.text, at + ".text"))),
    table(x, o, n, at) {
      if (!Array.isArray(o.rows) || !o.rows.length || !o.rows.every(Array.isArray)) x.bad(at + ".rows", "must be a list of rows, each a list of text"), (n.rows = [[""]]);
      else n.rows = o.rows.map((r, i) => r.map((c, j) => x.wordy(c, `${at}.rows[${i}][${j}]`)));
      if (o.range) n.range = x.str(o.range, at + ".range", 20);
    },
    image(x, o, n, at) {
      file(x, o, n, at);
      n.alt = x.str(o.alt, at + ".alt", 500);
      if (!n.alt && n.src) x.said.notes.push(`${at}: the picture has no "alt", so people who can't see it won't know what it shows`);
    },
    player(x, o, n, at) {
      file(x, o, n, at);
      if (["video", "audio"].includes(o.media)) n.media = o.media;
      else x.bad(at + ".media", "must be video or audio");
      if (o.ref == null) x.bad(at, "a player can't be made by hand: the person inserts it from Craftworks");
    },
    pages(x, o, n, at) {
      n.of = x.str(o.of, at + ".of", 100);
      if (n.of && !/^(all$|cat-|tag-)/.test(n.of)) x.bad(at + ".of", "must be empty, all, cat-<category> or tag-<tag>"), (n.of = "");
    },
  };
  function file(x, o, n, at) {
    n.src = x.str(o.src, at + ".src", 60);
    if (n.src) x.pics.add(n.src);
    const r = link(x, at + ".ref", o.ref);
    if (r) n.ref = r;
  }
  function node(x, o, at, deep, inPart) {
    const { bad, said } = x;
    if (!obj(o)) return bad(at, "must be { type, … }");
    if (o.base != null) return below(x, o, at, deep);
    if (o.type === "slot" && !(x.master && deep === 1)) return bad(at, "the slot is on the master only, directly on it");
    if (!Object.hasOwn(NODE, o.type)) return bad(at + ".type", `"${o.type}" isn't a type. Known: ${Object.keys(NODE).join(", ")}`);
    if (deep > MOST.deep) return bad(at, `more than ${MOST.deep} levels deep`);
    if (++x.things > MOST.things) return x.things === MOST.things + 1 ? bad(at, "more than 5,000 things in the site") : undefined;
    const has = NODE[o.type];
    x.keys(o, [...EVERY, ...has], at);
    const n = N(o.type, x.styles(o.s, at + ".s"));
    if (/^n\d{1,9}$/.test(o.id) && !x.ids.has(o.id)) n.id = o.id;
    else while (x.ids.has(n.id) || x.text.includes(`"${n.id}"`)) n.id = "n" + count.next++;
    x.ids.add(n.id);
    for (const k of ["t", "p", "h"]) if (o[k] != null) n[k] = x.styles(o[k], `${at}.${k}`);
    if (o.css) {
      n.css = x.css(o.css, at + ".css");
      if (/[{}]/.test(n.css)) bad(at + ".css", "write only name: value; here, without { }");
    }
    if (o.name) n.name = x.str(o.name, at + ".name", 100);
    if (o.appear) ["rise", "fade", "slide", "grow"].includes(o.appear) ? (n.appear = o.appear) : bad(at + ".appear", "must be rise, fade, slide or grow");
    if (o.from) FROM.test(o.from) ? (n.from = o.from) : bad(at + ".from", KEPT);
    if (!has.includes("kids") && n.s.layout && o.type !== "pages") bad(at + ".s.layout", "only a section or a box has a layout");
    if (o.type === "part") {
      if (inPart) return bad(at, "a part can't hold another part");
      if (!Object.hasOwn(x.f.parts ?? {}, o.ref)) return bad(at + ".ref", `there is no part called "${o.ref}"`);
      n.ref = o.ref;
    }
    OWN[o.type]?.(x, o, n, at);
    if (o.item != null) ITEM.test(o.item?.ref ?? "") ? (n.item = { ref: o.item.ref, card: o.item.card === true, v: x.str(o.item.v, at + ".item.v", 80) }) : said.notes.push(`${at}: what it was inserted from isn't known, so it stays as it is and can't be updated`);
    if (has.includes("kids")) n.kids = kids(x, o.kids, at, deep + 1, inPart);
    return n;
  }
  // ONE FROM THE LEVEL ABOVE (`x.up`: its nodes by id, `x.had`: what this page had of them): as it is there, with what is
  // said to be different here.
  function below(x, o, at, deep) {
    const up = x.up?.get(x.first.get(String(o.base))?.n.id ?? String(o.base));
    if (!up) return x.bad(at + ".base", x.up ? `there is no "${o.base}" in ${x.upName}` : "only what is in \"layers\" or a page's \"kids\" has a base");
    if (x.used.has(up.n.id)) return x.bad(at + ".base", `"${o.base}" is there twice`);
    x.used.add(up.n.id);
    if (o.type != null && o.type !== up.n.type) x.bad(at + ".type", `it is a ${up.n.type} in ${x.upName}`);
    const { base: _, kids: list, id: __, type: ___, ...diff } = o;
    const raw = plain(up.n);
    delete raw.id;
    for (const [k, v] of Object.entries(diff)) {
      if (STATES.includes(k) && obj(v)) raw[k] = Object.fromEntries(Object.entries({ ...raw[k], ...v }).filter(([, y]) => y !== "" && y != null));
      else if (v == null) delete raw[k];
      else raw[k] = v;
    }
    const id = x.had?.get(up.n.id)?.n.id;
    const n = up.n.type === "slot" ? { ...N("slot", {}, {}, []), ...(id ? { id } : {}) } : node(x, { ...raw, id }, at, deep);
    if (!n) return;
    n.base = up.n.id;
    if (!n.kids || n.type === "slot") return n;
    n.kids = from(x, list, up.kids, at + ".kids", deep + 1);
    return n;
  }
  // WHAT IS IN A BOX from above: all of it, or the list given — with what is new above since the text was written.
  function from(x, list, all, at, deep) {
    if (list == null) return all.map((id, i) => below(x, { base: id }, `${at}[${i}]`, deep)).filter(Boolean);
    if (!Array.isArray(list)) return x.bad(at, "must be a list") ?? [];
    const l = list.map((k, i) => node(x, k, `${at}[${i}]`, deep)).filter(Boolean);
    for (const [i, id] of all.entries()) {
      if (x.used.has(id) || !x.knew || x.knew.has(id)) continue;
      const n = below(x, { base: id }, at, deep);
      const before = all.slice(0, i).findLast(q => l.some(k => k.base === q));
      if (n) l.splice(before ? l.findIndex(k => k.base === before) + 1 : 0, 0, n);
    }
    return l;
  }
  // A PAGE OR A LAYOUT on the level above it. `now`: { over, g }: both as they were.
  function onto(x, p, over, now, at) {
    Object.assign(x, { up: M.byId(over), first: M.copies(over), upName: over.id === "master" ? "the master" : `the layout "${over.id}"`, used: new Set(), had: now?.g ? M.copies(now.g) : null, knew: now?.over ? M.byId(now.over) : null });
    const l = from(x, p.layers, x.up.get(null).kids, at + ".layers", 1);
    if (!l.some(k => k.type === "slot")) l.push(...over.kids.filter(k => k.type === "slot").map(k => ({ ...N("slot", {}, {}, []), base: k.id })));
    return l;
  }
  function kids(x, l, at, deep, inPart) {
    if (l == null) return [];
    if (!Array.isArray(l)) return x.bad(at + ".kids", "must be a list") ?? [];
    return l.map((k, i) => node(x, k, `${at}.kids[${i}]`, deep, inPart)).filter(Boolean);
  }

  // ── THE SITE'S OWN: colours, parts, pages, styles ──
  function colors(x, list) {
    for (const [i, c] of (Array.isArray(list) ? list : []).entries()) {
      const at = `colors[${i}]`;
      if (!obj(c)) {
        x.bad(at, "must be { id, name, v }");
        continue;
      }
      x.keys(c, ["id", "name", "v"], at);
      if (!/^[a-z0-9]{1,20}$/i.test(c.id ?? "")) x.bad(at + ".id", "letters and digits only");
      else if (x.colors.some(y => y.id === c.id)) x.bad(at + ".id", `"${c.id}" is there twice`);
      else if (typeof c.v !== "string" || /var\(/.test(c.v) || !CSS.supports("color", c.v)) x.bad(at + ".v", `"${c.v}" is not a colour`);
      else x.colors.push({ id: c.id, name: x.str(c.name, at + ".name", 40) || c.id, v: c.v });
    }
    for (const id of ["ink", "bg"]) if (!(Array.isArray(list) && list.some(c => c?.id === id))) x.bad("colors", `"${id}" is missing`);
    return x.colors;
  }
  function parts(x, all) {
    if (all != null && !obj(all)) return x.bad("parts", "must be { id: { name, root } }") ?? {};
    const made = {};
    for (const [k, p] of Object.entries(all ?? {})) {
      const at = "parts." + k;
      if (!PID.test(k)) x.bad(at, "its id can hold letters, digits and - only");
      else if (!obj(p) || !["section", "box"].includes(p.root?.type)) x.bad(at + ".root", "must be a section or a box");
      else {
        x.keys(p, ["name", "root"], at);
        made[k] = { name: x.str(p.name, at + ".name", 60) || k, root: node(x, p.root, at + ".root", 1, true) ?? N("box", {}, {}, []) };
      }
    }
    return made;
  }
  // (A page above this one that leads back to it: a ring.)
  const ring = (pages, p) => {
    const seen = new Set([p.id]);
    let q = p;
    while (q?.under && !seen.has(q.under)) seen.add(q.under), (q = pages.find(y => y?.id === q.under));
    return !!q?.under;
  };
  function page(x, p, i, pages) {
    const at = `pages[${i}]`;
    const pids = pages.map(q => q?.id);
    if (!obj(p)) return x.bad(at, "must be { id, name, kids }");
    x.keys(p, PAGE, at);
    if (!PID.test(p.id ?? "") || p.id === "listing" || /^(cat|tag|layout)-|^master$/.test(p.id)) x.bad(at + ".id", `"${p.id}" can't be a page's id: letters, digits and -, not master, listing, layout-…, cat-… or tag-…`);
    else if (pids.indexOf(p.id) !== i) x.bad(at + ".id", `"${p.id}" is there twice`);
    const g = { id: String(p.id), name: x.str(p.name, at + ".name", 100).trim() || "Page", s: x.styles(p.s, at + ".s", true), css: x.css(p.css, at + ".css"), kids: [] };
    if (p.under) {
      if (i === 0) x.bad(at + ".under", "the first page can't be under another");
      else if (!pids.includes(p.under)) x.bad(at + ".under", `there is no page "${p.under}"`);
      else if (ring(pages, p)) x.bad(at + ".under", "the pages are under each other in a ring");
      else g.under = p.under;
    }
    if (p.menu) p.menu === "no" ? (g.menu = "no") : p.menu === "yes" || x.bad(at + ".menu", 'must be "no" or left out');
    if (p.about) g.about = x.str(p.about, at + ".about", 300);
    if (p.cat) g.cat = x.str(p.cat, at + ".cat", 60).trim().replace(/\s+/g, " ");
    if (p.tags != null) {
      if (!Array.isArray(p.tags)) x.bad(at + ".tags", "must be a list");
      else {
        g.tags = asTags(p.tags.map(t => x.str(t, at + ".tags", 60)).join(" "));
        if (g.tags.length !== p.tags.length) x.said.notes.push(`${at}.tags: a tag is one word and is there once, so these are now ${g.tags.join(", ")}`);
      }
    }
    const layout = x.site.layouts.find(l => l.id === (p.layout ?? x.site.layouts[0].id));
    if (!layout) return x.bad(at + ".layout", `there is no layout "${p.layout}". There are: ${x.site.layouts.map(l => l.id).join(", ")}`);
    g.layout = layout.id;
    const had = x.now.pages?.find(q => q.id === g.id && q.layout === g.layout);
    g.kids = onto(x, p, layout, { g: had, over: x.now.layouts?.find(l => l.id === g.layout) }, at);
    M.slotOf(g).kids = kids(x, p.kids, at, 1);
    return g;
  }
  // ── THE MASTER AND THE LAYOUTS (`site-master`) ──
  function master(x, m) {
    const g = { id: "master", name: "Master", s: {}, css: "", kids: [N("slot", {}, {}, [])] };
    if (!obj(m)) return x.bad("master", 'must be { kids }, with { "type": "slot" } where each page\'s own content goes') ?? g;
    x.keys(m, ["s", "css", "kids"], "master");
    x.master = true;
    Object.assign(g, { s: x.styles(m.s, "master.s", true), css: x.css(m.css, "master.css"), kids: kids(x, m.kids, "master", 1) });
    x.master = false;
    if (g.kids.filter(k => k.type === "slot").length !== 1) x.bad("master.kids", 'must have one { "type": "slot" }, where each page\'s own content goes'), g.kids.push(N("slot", {}, {}, []));
    for (const k of g.kids) if (k.type === "slot") k.kids = [];
    return g;
  }
  function layouts(x, all, over) {
    const out = [];
    for (const [i, l] of (Array.isArray(all) ? all : []).entries()) {
      const at = `layouts[${i}]`;
      if (!obj(l) || !/^layout-[a-z0-9-]{1,30}$/.test(l.id ?? "")) x.bad(at + ".id", 'must be "layout-" and small letters, digits or -');
      else if (out.some(q => q.id === l.id)) x.bad(at + ".id", `"${l.id}" is there twice`);
      else {
        x.keys(l, ["id", "name", "s", "css", "layers"], at);
        out.push({ id: l.id, name: x.str(l.name, at + ".name", 100).trim() || "Layout", s: x.styles(l.s, at + ".s", true), css: x.css(l.css, at + ".css"), kids: onto(x, l, over, { g: x.now.layouts?.find(q => q.id === l.id), over: x.now.master }, at) });
      }
    }
    if (!out.length) x.bad("layouts", "there must be at least one"), out.push(M.begin(over, { id: "layout-standard", name: "Standard" }));
    return out;
  }
  const FAMILY = [...Object.keys(NODE)];
  function look(x, l, at, deep) {
    if (!obj(l) || deep > MOST.deep) return x.bad(at, KEPT) ?? {};
    const r = {};
    for (const k of ["s", "t", "p", "h"]) if (l[k]) r[k] = x.styles(l[k], `${at}.${k}`);
    if (l.css) r.css = x.css(l.css, at + ".css");
    if (Array.isArray(l.kids)) r.kids = l.kids.filter(k => Array.isArray(k) && FAMILY.includes(k[0])).map(k => [k[0], look(x, k[1], at + ".kids", deep + 1)]);
    return r;
  }
  const styled = (x, s, i) => (obj(s) && FAMILY.includes(s.type) ? { name: x.str(s.name, `styles[${i}].name`, 60) || "Style", type: s.type, look: look(x, s.look, `styles[${i}].look`, 0) } : x.bad(`styles[${i}]`, KEPT));

  function fromText(text, now) {
    let f;
    try {
      f = JSON.parse(text.replace(/^\s*```\w*\n|\n```\s*$/g, ""));
    } catch (e) {
      return { wrong: [`The site: not JSON that can be read. ${ctx.say(e)}`], notes: [] };
    }
    if (!obj(f) || f["craftworks-site"] !== 1) return { wrong: ['The site: "craftworks-site": 1 is missing at the top, so this is not a Builder site'], notes: [] };
    const x = reading(f, text);
    x.keys(f, TOP, "site");
    const site = { name: x.str(f.name, "name", 100).trim() || "My site", colors: colors(x, f.colors), fonts: {}, css: x.css(f.css, "css") };
    if (f.fonts != null && !obj(f.fonts)) x.bad("fonts", "must be { title, text }");
    else x.keys(f.fonts ?? {}, ["title", "text"], "fonts");
    for (const k of ["title", "text"]) site.fonts[k] = family(x.str(f.fonts?.[k], "fonts." + k, 300)) || "system-ui, sans-serif";
    site.parts = parts(x, f.parts);
    const pages = Array.isArray(f.pages) ? f.pages : [];
    if (!pages.length) x.bad("pages", "there must be at least one page");
    Object.assign(x, { site, now });
    site.master = master(x, f.master);
    site.layouts = layouts(x, f.layouts, site.master);
    site.listing = f.listing ?? site.layouts[0].id;
    if (!site.layouts.some(l => l.id === site.listing)) x.bad("listing", `there is no layout "${f.listing}"`);
    site.pages = pages.map((p, i) => page(x, p, i, pages)).filter(Boolean);
    site.styles = (Array.isArray(f.styles) ? f.styles : []).map((s, i) => styled(x, s, i)).filter(Boolean);
    // PICTURES, FONTS AND FILE NAMES stay in Builder: the text only names the pictures.
    Object.assign(site, { media: { ...now.media }, files: now.files, names: now.names ?? {} });
    const { wrong, notes } = x.said;
    for (const k of x.pics) if (!Object.hasOwn(site.media, k)) notes.push(`There is no picture "${k}": its place is empty until the person chooses one`);
    if (!wrong.length) for (const [u, at] of x.goes) if (!href(u, site, true)) x.bad(at, /^page:/.test(u) ? `there is no page "${u.slice(5)}"` : `"${u.slice(0, 60)}" isn't an address. Use page:<id>, https://, /v1/contract/web/<site>/, mailto: or tel:`);
    if (text.length > MOST.bytes) x.bad("site", "more than 3 MB");
    return { site, wrong, notes };
  }

  const tidy = (k, v) => (obj(v) ? Object.fromEntries(Object.entries(v).filter(([, y]) => y !== "" && y != null && !(typeof y === "object" && !Object.keys(y).length)).sort()) : v);
  const canon = ({ kids: _, ...n }) => JSON.stringify(n, tidy);
  return { toText, fromText, canon };
}
