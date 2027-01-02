// SITE ITEMS, a service: WHAT IS ALREADY IN CRAFTWORKS, PUT IN A SITE — one way for every kind: the item becomes a box of
// ordinary nodes (`site-build`), each marked with what of the item it is (`from`), so all of it can be restyled, moved,
// hidden and set for a phone as anything else on the page. The box names the item and the version it is of (`item`).
// WHAT IS SHOWN IS A COPY of the item as it is now: a site is read by people who are in no space. Video and songs are not
// copied: the site reads their file by link. Voting, answering and commenting open in Craftworks: they need a login.
//
//   const from = await ctx.require("site-items");
//   await from.box(ref | "newest", { card, keep })   // → the node. `keep(blob, big)` → the id of a picture kept in the site;
//                                                    // `keep.link(fileRef)` → the reference of a file anyone can read
//   from.update(node, fresh)      // a box brought up to date from one made now: only what is marked changes, never its look
//   await from.versionOf(ref)     // what `node.item.v` is compared with: another, it has changed since
export async function start(ctx) {
  const [B, kit, items, kinds] = await Promise.all(["site-build", "site-kit", "items", "kinds"].map(n => ctx.require(n)));
  const { N } = B;
  const { P, H, I } = kit;
  const MANIFEST = "application/vnd.craftworks.video+json";
  const mark = (from, n) => ((n.from = from), n);
  const words = (from, text, s = {}, tag = "p") => mark(from, N("text", s, { tag, text }));
  const title = (it, size = "26px") => mark("title", H(it.title || kinds.of(it.kind)?.label || "", "h3", { "font-size": size }));
  const soft = { "font-size": "14px", opacity: "0.75" };
  const day = at => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  // (Their name; one who chose none is shown by a number everywhere, which says nothing on a website.)
  const by = async it => {
    const name = String(await (await ctx.require("directory")).name(it.by)).replace(/#.*/, "").trim();
    return name ? [words("by", `by ${name}`, soft)] : [];
  };
  const open = (it, text = "Open in Craftworks") => mark("open", N("button", { padding: "10px 0", "font-weight": "700", "text-decoration": "underline" }, { text, href: `cw:${items.pageOf(it.ref, it.kind)}` }));
  const table = (rows, more = {}) => N("table", { width: "100%", "--line": "#00000022" }, { rows, ...more });
  const cover = f => {
    const m = /^data:(image\/[\w.+-]+);base64,(.*)$/.exec(f?.preview ?? "");
    return m ? new Blob([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], { type: m[1] }) : null;
  };

  // ── WORDS: Markdown, which posts, notes, articles, wiki pages and documents are all told in, as elements ──
  const inline = t => t.replace(/~~|\|\||`/g, "").replace(/__([^_]+)__/g, "**$1**").replace(/<\/?[a-z][^>]*>/gi, "").replace(/\\([^\w\s])/g, "$1");
  async function prose(md, it, keep) {
    const out = [];
    const files = await ctx.require("files");
    const markdown = await ctx.require("markdown");
    let lines = []; // a paragraph being read
    const put = n => out.push(mark(`b${out.length}`, n));
    const flush = () => (lines.length && put(P(inline(lines.join("\n")))), (lines = []));
    const all = String(md ?? "").split("\n");
    for (let i = 0; i < all.length; i++) {
      const l = all[i];
      const file = /^\s*!\[([^\]]*)\]\(file:([^)\s]+)\)\s*$/.exec(l);
      const head = /^(#{1,6})\s+(.*)$/.exec(l);
      const item = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/.exec(l);
      if (/^\s*```/.test(l)) {
        flush();
        const code = [];
        while (++i < all.length && !/^\s*```/.test(all[i])) code.push(all[i]);
        put(P(code.join("\n"), { "font-family": "ui-monospace, Menlo, Consolas, monospace", "font-size": "15px" }));
      } else if (file) {
        flush();
        const f = it.files?.find(x => markdown.keyOf(x) === file[2]);
        if (/^image\//.test(f?.type ?? "")) put(I(await keep(await files.get(f)), file[1], { height: "auto", "border-radius": "10px" }));
      } else if (head) flush(), put(H(inline(head[2]), head[1].length === 1 ? "h2" : "h3", { "font-size": `${{ 1: 30, 2: 24 }[head[1].length] ?? 20}px` }));
      else if (item) flush(), put(P(`${item[2] ? `${item[2]}.` : "•"} ${inline(item[3])}`, { "padding-left": `${18 + 9 * Math.min(8, item[1].length)}px`, "text-indent": "-18px" }));
      else if (/^\s*>/.test(l)) flush(), put(P(inline(l.replace(/^\s*>\s?/, "")), { "padding-left": "18px", "border-left": "3px solid currentColor" }));
      else if (/^\s*\|.*\|\s*$/.test(l)) {
        flush();
        const rows = [];
        for (; i < all.length && /^\s*\|.*\|\s*$/.test(all[i]); i++) if (!/^[\s|:-]+$/.test(all[i])) rows.push(all[i].trim().slice(1, -1).split("|").map(c => inline(c.trim())));
        i--;
        if (rows.length) put(table(rows));
      } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) flush(), put(N("shape", { width: "100%", height: "1px", "background-color": "#00000033" }));
      else if (/^\s*!\[[^\]]*\]\((item|https?):/.test(l) || !l.trim()) flush();
      else lines.push(l);
    }
    flush();
    return out;
  }

  // ── EACH KIND: what of it is shown ──
  const state = async it => {
    const s = await (await ctx.require("codoc")).state(it.ref);
    if (!s?.ready) throw Object.assign(new Error(`“${it.title || "This"}” is still arriving. Try again in a moment.`), { kind: "not-yet" });
    return s;
  };
  // A SHEET's cells as they are shown, all that hold something or a range of them ("A1:C9", "Costs!A1:C9").
  async function cellsOf(it, range = "") {
    const [B, C] = await Promise.all([ctx.require("sheet-book"), ctx.require("sheet-calc")]);
    const book = B.bookOf((await state(it)).cells);
    const [, name, span] = /^(?:(.*)!)?([^!]*)$/.exec(String(range).trim());
    const t = (name && book.named(name)) || book.tab(book.tabs[0].id);
    const calc = C.of(book);
    const [a, b] = span.split(":").map(x => B.parseRef(x.trim()));
    const from = a ?? { r: 0, c: 0 };
    const to = b ?? { r: t.used.r - 1, c: t.used.c - 1 };
    const many = (n, most) => ({ length: Math.min(most, Math.max(1, n)) });
    return Array.from(many(to.r - from.r + 1, 5000), (_, r) => Array.from(many(to.c - from.c + 1, B.COLS), (_, c) => calc.shown(t, from.r + r, from.c + c)));
  }
  async function deck(it) {
    const { cells } = await state(it);
    const D = await ctx.require("slide-deck");
    const look = D.lookOf(cells);
    const one = (s, k) => N("box", { layout: "stack", gap: "14px", "justify-content": "center", "min-height": "320px", "min-width": "82%", padding: "40px", "border-radius": "14px", "scroll-snap-align": "start", border: "1px solid #00000022", "background-color": look.bg, color: look.fg }, { name: `Slide ${k + 1}` }, [H(s.title ?? "", "h3", { "font-size": "40px" }), ...(s.body ? [P(s.body, { "font-size": "20px" })] : [])]);
    return [title(it), mark("slides", N("box", { layout: "row", gap: "16px", "overflow-x": "auto", "scroll-snap-type": "x mandatory", "padding-bottom": "12px" }, { name: "Slides" }, D.slidesOf(cells).map(one)))];
  }
  async function poll(it) {
    const V = await ctx.require("vote-tally");
    const { meta, tally } = await V.pollView(it);
    const n = tally.voters;
    const bar = (o, k) => {
      const part = Math.round(((tally.counts[o] ?? 0) / Math.max(1, n)) * 100);
      return mark(`o${k}`, N("box", { layout: "stack", gap: "5px" }, { name: o }, [P(`${o}: ${part}%`, { "font-weight": "600" }), N("shape", { width: `${part}%`, height: "12px", "background-color": kit.C.pop, "border-radius": "6px" })]));
    };
    return [title(it), ...meta.options.map(bar), words("count", `${n} ${n === 1 ? "vote" : "votes"}, counted ${day(Date.now())}`, soft), ...(meta.open ? [mark("open", kit.B("Vote in Craftworks", open(it).href))] : [])];
  }
  const form = it => [title(it), ...(it.meta?.fields ?? []).map((f, i) => words(`q${i}`, `${i + 1}. ${f.label ?? f.title ?? ""}`, { padding: "12px 0", "border-bottom": "1px solid #00000022" })), mark("open", kit.B("Answer in Craftworks", open(it).href, { "margin-top": "8px" }))];
  const mainFile = it => it.files?.find(f => f.type === MANIFEST || /^(video|audio)\//.test(f.type ?? ""));
  async function player(it, keep, small = false) {
    const f = mainFile(it);
    if (!f) return null;
    const media = kinds.domain(it.kind) === "audio" || /^audio\//.test(f.type) ? "audio" : "video";
    const pic = media === "video" && cover(f);
    return mark("player", N("player", { width: small ? "64px" : "100%", ...(media === "video" ? { height: "420px" } : {}), "border-radius": "14px" }, { media, ref: await keep.link(f), src: pic ? await keep(pic) : "" }));
  }
  async function video(it, keep) {
    const p = await player(it, keep);
    return p ? [p, title(it, "20px"), ...(await by(it))] : null;
  }
  async function audio(it, keep) {
    const p = await player(it, keep);
    if (!p) return null;
    const c = cover(mainFile(it));
    const names = N("box", { layout: "stack", gap: "2px" }, {}, [title(it, "20px"), ...(it.meta?.artist ? [words("by", `by ${it.meta.artist}`, soft)] : await by(it))]);
    return [N("box", { layout: "row", gap: "16px", "align-items": "center" }, {}, [...(c ? [mark("cover", I(await keep(c), "", { width: "84px", height: "84px", "border-radius": "10px" }))] : []), names]), p];
  }
  // A PICTURE: a small one in the site, shown at once; the whole one by link where it is much larger.
  async function image(it, keep) {
    const files = await ctx.require("files");
    const pics = (it.files ?? []).filter(f => /^image\//.test(f.type ?? "")).slice(0, 30);
    const one = async (f, i) => {
      const n = mark(`picture${i}`, I(await keep(await files.get(f), pics.length === 1), it.title || f.name || "", { height: pics.length === 1 ? "auto" : "240px", "border-radius": "14px" }));
      if (f.size > 400000) n.ref = await keep.link(f);
      return n;
    };
    const made = await Promise.all(pics.map(one));
    return made.length > 1 ? [mark("pictures", N("box", { layout: "grid", cols: "3", gap: "14px" }, { name: "Pictures" }, made))] : made.length ? made : null;
  }
  async function wiki(it, keep) {
    const W = await ctx.require("wiki-pages");
    const sp = items.spaceIdOf(it.ref);
    const place = sp ? await (await ctx.require("space")).find(sp) : null;
    const page = await (await W.of(sp ? { space: place } : { person: it.by })).page(it.ref);
    return page ? [title(it, "32px"), ...(await prose(page.text, it, keep))] : null;
  }
  async function bundle(it, keep) {
    const refs = (Array.isArray(it.meta?.members) ? it.meta.members : []).filter(r => typeof r === "string").slice(0, 50);
    const rows = [];
    for (const ref of refs) {
      const m = await items.get(ref);
      if (!m) continue;
      const p = kinds.domain(m.kind) === "audio" ? await player(m, keep, true) : null;
      rows.push(mark(`m:${rows.length}`, N("box", { layout: "row", gap: "14px", "align-items": "center" }, { name: m.title || "Untitled" }, [...(p ? [p] : []), P(m.title || "Untitled", { "font-weight": "600" }), ...(p ? [] : [open(m, "Open")])])));
    }
    return [title(it), ...rows];
  }
  async function written(it, keep) {
    const text = it.kind === "doc" ? (await ctx.require("doc-editor")).toMarkdown(await state(it)) : it.body;
    const head = it.title ? [title(it, "32px")] : [];
    const pics = it.kind === "doc" ? [] : (it.files ?? []).filter(f => /^image\//.test(f.type ?? "") && !String(text).includes("(file:")).slice(0, 1);
    const files = pics.length ? await ctx.require("files") : null;
    const pic = files ? [mark("picture", I(await keep(await files.get(pics[0])), "", { height: "auto", "border-radius": "12px" }))] : [];
    return [...pic, ...head, ...(await prose(text, it, keep)), words("when", day(it.at), soft)];
  }
  const sheet = async it => [title(it), mark("cells", table(await cellsOf(it), { range: "" }))];
  const FULL = { video, audio, image, doc: written, note: written, text: written, sheet, slides: deck, vote: (it, keep) => (it.kind === "poll" ? poll(it, keep) : null), form, wiki, bundle };

  // AS A CARD: what it is, in short, and a way to it. (What has no whole form here is always one.)
  async function card(it, keep) {
    const c = cover(it.files?.find(f => f.preview));
    return [...(c ? [mark("cover", I(await keep(c), "", { height: "160px", "border-radius": "10px" }))] : []), words("kind", kinds.of(it.kind)?.label ?? "", soft), title(it, "20px"), ...(await by(it)), open(it)];
  }
  const need = async ref => {
    const it = await items.get.strict(ref);
    if (!it) throw Object.assign(new Error("This is not there any more, or not yours to read."), { kind: "refused-expected" });
    return it;
  };
  const inCard = { padding: "18px", "border-radius": "16px", border: "1px solid #00000022", "max-width": "360px" };
  const versionOfIt = async it => `${it.edited || it.at || 0}.${["doc", "sheet", "deck"].includes(it.kind) ? (await state(it)).v : 0}`;
  const versionOf = async ref => (ref === "newest" ? "" : versionOfIt(await need(ref)));

  // THE NEWEST POSTS of this person's own profile (all of it is public): as many as three, put in anew at each publish.
  async function newest(keep) {
    const me = await (await ctx.require("space")).me();
    const list = (await items.list.strict({ by: me }, "new", ["post", "article"])).filter(it => it.at <= Date.now()).slice(0, 3);
    const files = await ctx.require("files");
    const markdown = await ctx.require("markdown");
    const one = async it => {
      const f = it.files?.find(x => /^image\//.test(x.type ?? ""));
      const pic = f ? [I(await keep(await files.get(f)), "", { height: "180px", "border-radius": "12px" })] : [];
      return N("box", { layout: "stack", gap: "10px" }, { name: it.title }, [...pic, H(it.title, "h3", { "font-size": "22px" }), P(markdown.plain(it.body).slice(0, 220)), P(day(it.at), soft), open(it)]);
    };
    return [mark("posts", N("box", { layout: "grid", cols: "3", gap: "24px" }, { name: "Posts" }, await Promise.all(list.map(one))))];
  }
  async function box(ref, { card: asCard = false, keep }) {
    if (ref === "newest") return N("box", { layout: "stack", gap: "14px", width: "100%" }, { name: "Newest posts", item: { ref, card: false, v: "" } }, await newest(keep));
    const it = await need(ref);
    const full = asCard ? null : await (FULL[it.kind] ?? FULL[kinds.domain(it.kind)])?.(it, keep);
    const label = kinds.of(it.kind)?.label ?? "Item";
    return N("box", { layout: "stack", gap: "14px", width: "100%", ...(full ? {} : inCard) }, { name: `${label}: ${it.title || "untitled"}`, item: { ref, card: !full, v: await versionOfIt(it) } }, full ?? (await card(it, keep)));
  }

  // ── BROUGHT UP TO DATE: what is marked takes the item's words of now; its look, its place and what was hidden stay ──
  const CONTENT = ["text", "q", "rows", "src", "alt", "ref", "media", "href", "tag"];
  function update(n, now) {
    const marked = new Map();
    const all = x => (x.from && marked.set(x.from, x), x.kids?.forEach(all));
    now.kids.forEach(all);
    const had = new Set();
    let last = null; // where what is new goes: after the last of the item's own
    const go = (x, holder) => {
      const f = x.from && marked.get(x.from);
      if (x.from) had.add(x.from);
      if (f) {
        for (const k of CONTENT) if (k in f) x[k] = f[k];
        // (A set of its own — slides, a poll's bar, posts — is taken whole, each in the look its place had.)
        if (f.kids) {
          const was = x.kids ?? [];
          x.kids = f.kids;
          x.kids.forEach((k, i) => was.length && kit.putLook(k, kit.lookOf(was[Math.min(i, was.length - 1)])));
        }
        if (holder === n) last = x;
      } else x.kids?.forEach(k => go(k, x));
    };
    n.kids.forEach(k => go(k, n));
    // (Paragraphs gone from the item go; new ones are put in after the last.)
    const gone = x => x.from && !marked.has(x.from) && /^(b\d+|q\d+|o\d+|m:\d+)$/.test(x.from);
    const clean = x => x.kids && ((x.kids = x.kids.filter(k => !gone(k))), x.kids.forEach(clean));
    clean(n);
    const more = now.kids.filter(k => /^(b\d+|q\d+|o\d+|m:\d+)$/.test(k.from ?? "") && !had.has(k.from));
    if (more.length) {
      const l = n.kids.filter(k => /^(b\d+|q\d+|o\d+|m:\d+)$/.test(k.from ?? "")).at(-1) ?? last;
      n.kids.splice(l ? n.kids.indexOf(l) + 1 : n.kids.length, 0, ...more);
    }
    n.item = { ...n.item, v: now.item.v };
    return n;
  }
  return { box, update, versionOf, cellsOf: async (ref, range) => cellsOf(await need(ref), range) };
}
