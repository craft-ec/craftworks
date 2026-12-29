// SITE TEMPLATE, a service: A WEBSITE, ONE LAYOUT OR ONE SECTION KEPT TO BE USED AGAIN, by whoever may see it. A template is
// an ITEM of kind `template` (`kinds`: its name, words, tags, comments, votes and who sees it are every item's); what it
// holds is its one file: { "craftworks-template": 1, what, site, pictures, fonts } — a site's TEXT (`site-text`) with its
// pictures and fonts beside it. In one for EVERYONE a large picture is a public file of its maker, read by link (`links`:
// { id: reference }), and what is beside the text is a small one: to draw it with, and for when the other is gone. A layout or a section is kept as a small site of its own, so there is one format.
//
// NOTHING OF THE SITE IT CAME FROM goes along but what is seen: no address, no key, no file names, no agent, and not which
// items were inserted (what they said stays, as plain boxes). TAKEN IN as any text is: `fromText` builds the site anew and
// refuses what it does not know, so a stranger's template holds nothing a person could not have made here.
//
//   const T = await ctx.require("site-template");
//   T.holds(site, what, thing)            // what would go in: { pictures, players, fonts, items: [references] }
//   await T.pack(site, what, thing, picture, { links })   // its file (`links`: it is for everyone). what: "site" | "layout" | "section"; picture(id) → a Blob
//   await T.open(item)                    // { what, site, blobs: { id: Blob } } — made whole and checked
//   await T.whole(opened)                 // the same with the large pictures read, to be used → + missing: how many weren't found
//   await T.fromFile(file)                // the same, from such a file on this device
//   await T.keep(title, …)                // the item made, or one of yours replaced (`over`)
//   await T.lists({ yours: true }, what)  // templates of a source of `items.feed`; what: null, all
//   T.intoSite(site, opened, id => new id)  // what it needs in another site: its colours there, its pictures' new names → node | layout
const TYPE = "application/vnd.craftworks.site-template+json";
const WHATS = ["site", "layout", "section"];
const MOST = 6e6; // (a site is 3 MB at most; its pictures written as text are a third more)
const ID = /^[\w-]{1,40}$/;
const PICTURE = /^data:image\/webp;base64,([A-Za-z0-9+/]+=*)$/;
const HEX = /^[0-9a-f]{64}$/;
const LINKED = 3e6; // a picture by link: at most this large…
const WAIT = 30000; // …and waited for this long
const EXT = /^(woff2|woff|ttf|otf)$/;
const copy = x => JSON.parse(JSON.stringify(x));
const no = message => Object.assign(new Error(message), { kind: "refused-expected" });
const walk = (n, f) => (f(n), n.kids?.forEach(k => walk(k, f)));
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

export async function start(ctx) {
  const [B, M, text] = await Promise.all(["site-build", "site-master", "site-text"].map(n => ctx.require(n)));
  const { N } = B;
  const rootsOf = site => [site.master, ...site.layouts, ...site.pages, ...Object.values(site.parts).map(p => p.root)];

  // WHAT WAS INSERTED FROM CRAFTWORKS stays as it reads, without which item it was; "Your newest posts" goes on filling itself in,
  // with the posts of whoever publishes.
  function plain(n) {
    if (n.item && n.item.ref !== "newest") delete n.item, walk(n, k => k.from && k.from !== "listname" && delete k.from);
    n.kids?.forEach(plain);
    return n;
  }
  // ONE THING BY ITSELF: its parts are in it, nothing in it is of a master, and no link goes to a page it leaves behind.
  const LINK = /\[([^\]]+)\]\(page:[^)\s]+\)/g;
  function alone(n, site) {
    if (n.type === "part") {
      const root = copy(site.parts[n.ref].root);
      Object.assign(root.s, n.s);
      return alone(root, site);
    }
    const c = { ...n, kids: undefined, id: N("box").id };
    delete c.base;
    if (/^page:/.test(c.href ?? "")) c.href = "";
    if (typeof c.text === "string" && c.type !== "button") c.text = c.text.replace(LINK, "$1");
    if (c.rows) c.rows = c.rows.map(r => r.map(x => x.replace(LINK, "$1")));
    if (n.kids) c.kids = n.kids.map(k => alone(k, site));
    else delete c.kids;
    return c;
  }
  const slot = base => ({ ...N("slot", {}, {}, []), ...(base ? { base } : {}) });
  // THE SMALL SITE a layout or a section is kept as: a bare master, one layout, one page.
  function small(site, what, thing) {
    const master = { id: "master", name: "Master", s: {}, css: "", kids: [slot()] };
    const layout = { ...M.begin(master, { id: "layout-one", name: what === "layout" ? thing.name : "Layout" }) };
    if (what === "layout") {
      const kids = copy(thing.kids);
      layout.kids = kids.map(k => (k.type === "slot" ? slot(master.kids[0].id) : alone(k, site)));
      Object.assign(layout, { s: copy({ ...site.master.s, ...thing.s }), css: [site.master.css, thing.css].filter(Boolean).join("\n") });
    }
    const page = M.begin(layout, { id: "home", name: "Page", layout: layout.id });
    if (what === "section") M.slotOf(page).kids = [alone(copy(thing), site)];
    const used = JSON.stringify([layout, page]);
    const colors = site.colors.filter(c => ["ink", "bg"].includes(c.id) || used.includes(`--c-${c.id}`));
    return { name: "Template", colors, fonts: { ...site.fonts }, files: [], css: "", media: {}, styles: [], names: {}, master, layouts: [layout], listing: layout.id, parts: {}, pages: [page] };
  }
  const drawnOf = (site, what, thing) => (what === "site" ? copy({ ...site, media: {} }) : small(site, what, thing));

  function holds(site, what, thing) {
    const made = drawnOf(site, what, thing);
    const [pictures, players, refs] = [new Set(), new Set(), new Set()];
    for (const r of rootsOf(made)) walk(r, n => {
      if (n.src) pictures.add(n.src);
      if (n.type === "player" && n.ref) players.add(n.ref.key);
      if (n.item && n.item.ref !== "newest") refs.add(n.item.ref);
    });
    return { made, pictures: [...pictures].filter(p => Object.hasOwn(site.media, p)), players: players.size, fonts: made.files, items: [...refs] };
  }

  const b64 = async blob => {
    const url = await new Promise((done, fail) => Object.assign(new FileReader(), { onload: e => done(e.target.result), onerror: e => fail(e.target.error) }).readAsDataURL(blob));
    return url.slice(url.indexOf(",") + 1);
  };
  // (Its key comes from its content alone, so a site made from the template and published has the same file, not another.)
  const outside = async blob => {
    const { key, root, size } = await (await ctx.require("files")).put(new File([blob], "picture.webp", { type: "image/webp" }), { public: true, inline: false, app: "builder" });
    return { key, root, size };
  };
  async function pack(site, what, thing, picture, { links = false } = {}) {
    const { made, pictures, fonts } = holds(site, what, thing);
    rootsOf(made).forEach(plain);
    made.media = Object.fromEntries(pictures.map(p => [p, "here"]));
    const linked = {};
    const beside = async id => {
      const blob = await picture(id);
      const small = links ? await B.lighter(blob) : null;
      if (small) linked[id] = await outside(blob);
      return small?.blob ?? blob;
    };
    const kept = Object.fromEntries(await Promise.all(pictures.map(async id => [id, `data:image/webp;base64,${await b64(await beside(id))}`])));
    const body = JSON.stringify({
      "craftworks-template": 1, what, site: JSON.parse(text.toText(made)),
      pictures: kept, ...(Object.keys(linked).length ? { links: linked } : {}),
      fonts: await Promise.all(fonts.map(async f => ({ name: f.name, ext: f.ext, id: f.id, data: await b64(await picture(f.id)) }))),
    });
    if (body.length > MOST) throw no("This is too large for a template, which can be about 4 MB. Take out a picture or a font, or use smaller ones.");
    read(body); // (what another person's Builder would refuse is said now, to its maker)
    return new File([body], "template.json", { type: TYPE });
  }

  // ── TAKEN IN ──
  const bytes = d => Uint8Array.from(atob(d), c => c.charCodeAt(0));
  const isWebp = b => b.length > 12 && String.fromCharCode(...b.slice(0, 4), ...b.slice(8, 12)) === "RIFFWEBP";
  function read(body) {
    const not = no("This is not a template that can be used here. It may have been made with a newer Builder.");
    const f = (t => {
      try {
        return JSON.parse(t);
      } catch {
        return null;
      }
    })(body);
    if (f?.["craftworks-template"] !== 1 || !WHATS.includes(f.what)) throw not;
    const blobs = {};
    for (const [id, d] of Object.entries(f.pictures ?? {})) {
      const m = ID.test(id) && typeof d === "string" && PICTURE.exec(d);
      const b = m && bytes(m[1]);
      if (b && isWebp(b)) blobs[id] = new Blob([b], { type: "image/webp" });
    }
    const links = {};
    for (const [id, r] of Object.entries(f.links ?? {})) if (Object.hasOwn(blobs, id) && HEX.test(r?.key) && HEX.test(r.root) && r.size > 0 && r.size <= LINKED) links[id] = { key: r.key, root: r.root, size: r.size, name: "picture.webp", type: "image/webp" };
    const faces = [];
    for (const x of (Array.isArray(f.fonts) ? f.fonts : []).slice(0, 10)) {
      if (!ID.test(x?.id ?? "") || Object.hasOwn(blobs, x.id) || !EXT.test(x.ext ?? "") || typeof x.data !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(x.data)) continue;
      const name = String(x.name ?? "").replace(/[^\w -]/g, "").slice(0, 60) || "Font";
      blobs[x.id] = new Blob([bytes(x.data)], { type: "font/" + x.ext });
      faces.push({ name, ext: x.ext, id: x.id });
    }
    const fonts = new Set(faces.map(x => x.id));
    const media = Object.fromEntries(Object.keys(blobs).filter(k => !fonts.has(k)).map(k => [k, "here"]));
    const { site, wrong } = text.fromText(JSON.stringify(f.site ?? null), { media, files: faces, listing: null });
    if (wrong.length) throw Object.assign(not, { detail: wrong.slice(0, 5) });
    return { what: f.what, site, blobs, links };
  }
  // USED, not only drawn: the large pictures too. One that is not found, or is no picture, stays the small one.
  async function whole(got) {
    const files = await ctx.require("files");
    const read = ref => Promise.race([files.get(ref), new Promise((_, late) => setTimeout(() => late(new Error("a template's picture took too long")), WAIT))]);
    const all = await Promise.all(Object.entries(got.links).map(async ([id, ref]) => {
      const blob = await ctx.optional("site-template: a picture by link", read(ref), () => null);
      return [id, blob && isWebp(new Uint8Array(await blob.slice(0, 16).arrayBuffer())) ? blob : null];
    }));
    const found = all.filter(([, blob]) => blob);
    return { ...got, blobs: { ...got.blobs, ...Object.fromEntries(found) }, missing: all.length - found.length };
  }
  const held = new Map(); // the file's root → Promise of what it holds
  function open(it) {
    const ref = it?.files?.find(x => x.type === TYPE);
    if (!ref) throw no("There is no template in this.");
    if (!(ref.size <= MOST)) throw no("This template is too large to open.");
    return ctx.cache(held, ref.root ?? ref.inline, async () => read(await (await (await ctx.require("files")).get(ref)).text()));
  }

  // (One on this device: made outside Builder, or by an agent. Taken in as strictly as a stranger's.)
  async function fromFile(file) {
    if (!(file.size <= MOST)) throw no("This file is too large to be a template.");
    return read(await file.text());
  }

  // ── AMONG ITEMS ──
  // (`meta.app`: whose templates these are, `kinds.templates`. None: from before there were others.)
  const ours = it => (it?.meta?.app ?? "builder") === "builder";
  const whatOf = it => (WHATS.includes(it?.meta?.what) ? it.meta.what : "site");
  async function keep({ title, body, tags, file, what, who, over = null, colors = [] }) {
    const items = await ctx.require("items");
    const meta = { app: "builder", what, colors: colors.slice(0, 6), ...(tags.length ? { tags } : {}) };
    if (over) {
      const { tags: _, ...was } = over.meta ?? {};
      const [ref] = await placed([file], (await items.placeOf(over)).public ? "public" : "private");
      await items.editItem(over.ref, body, { title, files: [ref], meta: { ...was, ...meta } });
      return over.ref;
    }
    const [ref] = await placed([file], who.value());
    return items.submit({ kind: "template", title, body, files: [ref], audience: who.value(), write: who.write(), meta });
  }
  async function placed(list, audience) {
    const files = await ctx.require("files");
    const at = await (await ctx.require("items")).uploadPlace({ audience });
    return Promise.all(list.map(f => files.put(f, { space: at.space, public: at.public, app: "builder", inline: f.size <= 16000 })));
  }
  async function lists(src, what = null, more = {}) {
    const items = await ctx.require("items");
    const all = await items.feed.strict(src, { kinds: ["template"], sort: "new", window: "all", ...more });
    return ctx.stated(all.filter(it => ours(it) && (!what || whatOf(it) === what)), all.state);
  }

  // ── INTO ANOTHER SITE ── The colours it shares with that site are that site's; those it has of its own come along. (`name`:
  // a picture's name there, by its name here.)
  const COMMON = new Set(["ink", "bg", "main", "deep", "pop"]);
  function intoSite(site, { what, site: from }, name) {
    let root = JSON.stringify(what === "layout" ? from.layouts[0] : M.slotOf(from.pages[0]).kids[0] ?? null);
    for (const c of from.colors) {
      const its = site.colors.find(x => x.id === c.id);
      if (its && (COMMON.has(c.id) || same(its.v, c.v))) continue;
      const id = its ? `x${B.count.next++}` : c.id;
      if (its) root = root.replace(new RegExp(`--c-${c.id}(?![\\w-])`, "g"), `--c-${id}`);
      site.colors.push({ ...c, id });
    }
    const got = JSON.parse(root);
    if (!got) throw no("There is nothing in this template.");
    const over = M.slotOf(site.master).id;
    const again = n => {
      const { base: _, ...x } = n;
      return n.type === "slot" ? slot(over) : { ...x, id: N("box").id, ...(n.src ? { src: name(n.src) } : {}), ...(n.kids ? { kids: n.kids.map(again) } : {}) };
    };
    return what === "layout" ? { ...got, id: `layout-${B.count.next++}`, kids: got.kids.map(again) } : again(got);
  }
  return { TYPE, holds, pack, open, whole, fromFile, keep, placed, lists, ours, whatOf, intoSite };
}
