// MARKDOWN, a service: the ONE way text a person wrote is shown — posts, comments (Grid's renderer: small, no
// dependency, XSS-safe). The source is HTML-escaped FIRST, so the only markup in the output is what these rules make;
// link targets are kept to http(s), relative and mailto. Headings, **bold**, *italic*, ~~strike~~, `code`, fenced code,
// > quotes, lists (nested), tables, --- rules, ||spoilers||, ^superscript, links and bare URLs.
//
// FILES INLINE: `![name](file:KEY)` shows the item's own file KEY (an image, a video, an audio) where it is written;
// `[name](file:KEY)` is its card, put where it is written (`text-card`; other words: a download link). KEY names a file among the ITEM's `files` (`keyOf`), so a file shows only
// to who reads the item — its access is the item's. An image shows its preview at once and loads whole once it comes
// into view; a video or an audio shows only its COVER (poster, ▶, length) and loads when played (a video streams).
//
//   const markdown = await ctx.require("markdown");
//   host.append(markdown.render(item.body, item.files))   // an element (class cw-md)
//   markdown.keyOf(ref)                                   // a file's key in `file:KEY`
//   markdown.inlined(body)                                // the keys written inline (the rest show as attachments)
//   markdown.tagsIn(body)                                 // the #words it says (its tags, once published)
//   markdown.plain(body)                                  // a one-line preview, no markup
//   markdown.fileView(ref, { item, alt })                 // a file at full size: an image, or its domain's viewer
// ITEMS INLINE: `![title](item:REF)` embeds any item (a post, a note, a file, a video) — `cards.embed`.
export async function start(ctx) {
  const [K, card] = await Promise.all(["kinds", "text-card"].map(n => ctx.require(n)));
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-md { overflow-wrap: anywhere; line-height: 1.5; }
    .cw-md > :first-child { margin-top: 0; } .cw-md > :last-child { margin-bottom: 0; }
    .cw-md p { margin: 0 0 0.6em; }
    .cw-md h1, .cw-md h2, .cw-md h3, .cw-md h4, .cw-md h5, .cw-md h6 { margin: 0.8em 0 0.4em; line-height: 1.25; }
    .cw-md h1 { font-size: 1.4em; } .cw-md h2 { font-size: 1.25em; } .cw-md h3 { font-size: 1.1em; }
    .cw-md code { font-family: var(--cw-mono, ui-monospace, monospace); font-size: 0.9em; background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: 4px; padding: 0 4px; }
    .cw-md pre { background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); padding: 8px 10px; overflow-x: auto; }
    .cw-md pre code { border: 0; padding: 0; background: none; }
    .cw-md blockquote { margin: 0 0 0.6em; padding-left: 10px; border-left: 3px solid var(--cw-line); color: var(--cw-muted); }
    .cw-md ul, .cw-md ol { margin: 0 0 0.6em; padding-left: 1.4em; }
    .cw-md table { border-collapse: collapse; margin: 0 0 0.6em; display: block; overflow-x: auto; }
    .cw-md th, .cw-md td { border: 1px solid var(--cw-line); padding: 4px 8px; }
    .cw-md hr { border: 0; border-top: 1px solid var(--cw-line); margin: 0.8em 0; }
    .cw-md a { color: var(--cw-accent); }
    .cw-md a.cw-tag { text-decoration: none; } .cw-md a.cw-tag:hover { text-decoration: underline; }
    .cw-md a.cw-mention { font-weight: 600; text-decoration: none; background: color-mix(in srgb, var(--cw-accent) 12%, transparent); border-radius: var(--cw-radius-sm); padding: 0 2px; }
    .cw-md .spoiler { background: var(--cw-fg); color: transparent; border-radius: 3px; cursor: pointer; }
    .cw-md .spoiler.shown { background: none; color: inherit; }
    .cw-md .spoiler.block { display: inline-block; padding: 2px 6px; }
    .cw-md li.task { list-style: none; margin-left: -1.2em; }
    .cw-md sup { font-size: 0.75em; }
    .cw-md .cw-md-media { display: block; max-width: min(560px, 100%); margin: 6px 0; border-radius: var(--cw-radius-sm); border: 1px solid var(--cw-line); background: var(--cw-surface); }
    .cw-md img.cw-md-media { max-height: 480px; cursor: zoom-in; }
    .cw-md-full { border: 0; padding: 0; margin: auto; background: none; max-width: 100vw; max-height: 100vh; cursor: zoom-out; outline: 0; }
    .cw-md-full::backdrop { background: rgba(0, 0, 0, .85); }
    .cw-md-full img { display: block; max-width: 96vw; max-height: 96vh; object-fit: contain; }
    .cw-md-full button { position: fixed; top: 50%; translate: 0 -50%; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: rgba(20, 20, 22, .6); color: #fff; font-size: 1.5rem; line-height: 1; cursor: pointer; }
    .cw-md-full button.before { left: 12px; } .cw-md-full button.after { right: 12px; } .cw-md-full button:disabled { visibility: hidden; }
    .cw-md audio.cw-md-media { width: min(560px, 100%); border: 0; background: none; }
    /* IN A TEXT: as wide as the text, no higher than most of a screen (a tall one stands whole in the middle), its frame the
       size it keeps from the first moment (its proportions: --cw-w, --cw-h; --cw-media-h: how high, where a place says so). A tiny one (an icon) stays its own size. */
    .cw-md .cw-md-media.wide:not(.tiny) { width: 100%; max-width: 100%; box-sizing: border-box; aspect-ratio: var(--cw-w, 3) / var(--cw-h, 2); max-height: var(--cw-media-h, 75vh); object-fit: contain; }
    .cw-md .cw-md-ph { display: block; aspect-ratio: 16 / 9; width: min(560px, 100%); background: var(--cw-hover); }
    .cw-md .cw-md-ph.audio { aspect-ratio: 1; width: min(240px, 100%); }
    .cw-md .cw-md-ph.wide { width: 100%; max-height: var(--cw-media-h, 75vh); aspect-ratio: var(--cw-w, 16) / var(--cw-h, 9); }
    .cw-md .cw-md-ph.audio.wide { aspect-ratio: auto; height: min(360px, 60vw); }
    .cw-md .cw-md-missing { color: var(--cw-muted); font-size: var(--cw-text-sm); }
}`;
  document.head.append(style);

  // (The renderer's own marks — NUL, ESC, TAG below — are never the text's.)
  const MARKS = /[\u0000-\u0002]/g;
  const NUL = String.fromCharCode(0);
  const esc = s =>
    String(s ?? "")
      .replace(MARKS, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const href = u => ((u = (u || "").trim()), /^(https?:\/\/|\/|\?|#|mailto:)/i.test(u) ? u : "#");
  // A LINK TO AN ITEM of this app (a shared one: `items.linkOf`) — from ANY address (a node's, a server's own domain):
  // opened HERE, at its page (`links.appPage`). Any other: asked about before it is opened (`links.sheet`: `cw-link`).
  const links = await ctx.require("links");
  const { appPage } = links;
  const unesc = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  // (`u`, `t`: escaped already. The whole address is its title.) A FREENET SITE opens through the READER's node, whichever
  // node's address its writer had (`links.parse`); a website as it is written.
  // IN THE EDITOR (`asWritten`: what is drawn is written back) each address stands as it was written, nothing added to it.
  let writing = false;
  const anchor = (u, t, more = "") => {
    if (writing) return `<a class="cw-link" href="${links.parse(unesc(u))?.type === "freenet" ? u : href(u)}"${more}>${t}</a>`;
    if (appPage(u)) return `<a href="${esc(appPage(u)).replace(/&amp;/g, "&")}">${t}</a>`;
    const l = links.parse(unesc(u));
    if (l?.type === "here") return `<a href="${esc(l.hash)}">${t}</a>`; // (this app, by another node's address)
    const [to, whole] = l?.type === "freenet" ? [esc(links.hrefOf(l)), esc(l.url)] : [href(u), href(u)];
    return `<a class="cw-link" href="${to}" title="${whole}" target="_blank" rel="noopener">${t}</a>`;
  };
  // A bare address, drawn in short; `freenet:KEY/…` too, opened through the node in use.
  const bare = u => (writing ? anchor(u, u, " data-bare") : appPage(u) ? anchor(u, "Open in Craftworks") : anchor(u, esc(links.brief(unesc(u)))));
  // A link with words of its own: where it goes said after them, when they name another address (`links.elsewhere`).
  const worded = (u, t, words) => {
    const to = !writing && /^\s*https?:/i.test(u) && links.elsewhere(unesc(words), unesc(u));
    return anchor(u, to ? `${t} (${esc(to)})` : t);
  };
  // A URL may hold one level of balanced parens (https://en.wikipedia.org/wiki/Freenet_(software)).
  const URL_RE = "((?:[^()\\s]|\\([^()\\s]*\\))*)";
  const IMG_RE = new RegExp("!\\[([^\\]]*)\\]\\(" + URL_RE + "\\)", "g");
  const LINK_RE = new RegExp("\\[([^\\]]+)\\]\\(" + URL_RE + "\\)", "g");
  const FILE = /^file:([A-Za-z0-9_-]{1,80})$/;
  // AN ITEM embedded by its reference (`item:REF`: a post, a note, a file, a video — any kind; `cards.embed`).
  const ITEM = /^item:([A-Za-z0-9:_~.\/-]{3,200})$/;
  // A MENTION (`person`): `[@name#abc123](person:DID)` — and, written before, a bare `@name#abc123`.
  const PERSON = /^person:(did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64})$/;
  const BARE_MENTION = /(^|[\s(])(@[^\s@#<>\u0002]*#[1-9A-HJ-NP-Za-km-z]{6})(?![1-9A-HJ-NP-Za-km-z])/g;

  // A backslash keeps the next mark as it is (`\*` shows a star).
  const ESC = String.fromCharCode(1);
  // A #WORD in the text is a TAG of what is written (`tagsIn`: taken as it is published), and, shown, opens that tag's page —
  // where it IS one of the item's (`tags`). Not a number (#12), not a colour (#ff8800), nothing in code or in a link.
  const HASH = /(^|[\s(*])#([\p{L}\p{N}](?:[\p{L}\p{M}\p{N}_-]*[\p{L}\p{M}\p{N}])?(?:\+\+|(?<=[\s(*]#\p{L}|^#\p{L})#)?)(?![\p{L}\p{M}\p{N}]|&amp;[\p{L}\p{N}])/gu;
  const NUMBER = /^[\p{N}_-]+$/u;
  const COLOUR = /^(?=.*\d)(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const hashed = w => !w.match(NUMBER) && !w.match(COLOUR);
  const tagName = w => w.normalize("NFC").toLowerCase();
  // A TAG MADE IS SET ASIDE until the text is done (`made`: its place kept by a mark, `TAG`): what the later rules match is
  // the text alone, never a tag's own attributes.
  const TAG = String.fromCharCode(2);
  let tagging = () => false; // (while a text is made into its HTML: which words are shown as tags)
  const linkTags = (s, holdA) =>
    s.split(new RegExp(`(${TAG}a[0-9]+${TAG}.*?</a>|${TAG}[0-9]+${TAG})`)).map((x, i) => (i % 2 ? x : x.replace(HASH, (all, pre, w) => (hashed(w) && tagging(tagName(w)) ? `${pre}${holdA(`<a class="cw-tag" href="#/tag/${encodeURIComponent(tagName(w))}">#${w}</a>`)}` : all)))).join("");
  const inline = s => {
    const codes = [];
    const kept = [];
    const made = [];
    const hold = tag => TAG + (/^<a\b/.test(tag) ? "a" : "") + (made.push(tag), made.length - 1) + TAG;
    const holdA = a => a.replace(/^<a\b[^>]*>/, hold);
    s = s.replace(/\\([\\`*_{}\[\]()#+\-.!|~^]|&gt;|&lt;)/g, (_, c) => (kept.push(c), ESC + (kept.length - 1) + ESC));
    s = s.replace(/`([^`]+)`/g, (_, c) => (codes.push(c), NUL + (codes.length - 1) + NUL));
    s = s.replace(IMG_RE, (_, a, u) => hold(FILE.test(u) ? `<span data-file="${FILE.exec(u)[1]}" data-alt="${a}"></span>` : ITEM.test(u) ? `<span data-item="${ITEM.exec(u)[1]}" data-alt="${a}"></span>` : `<img src="${href(u)}" alt="${a}" class="cw-md-media">`));
    // (The words as a reader sees them: marks gone, what was set aside put back.)
    const read = t => t.replace(new RegExp(NUL + "([0-9]+)" + NUL, "g"), (_, i) => codes[+i]).replace(/[*_~|^]/g, "").replace(new RegExp(ESC + "([0-9]+)" + ESC, "g"), (_, i) => kept[+i]);
    s = s.replace(LINK_RE, (_, t, u) =>
      holdA(FILE.test(u) ? `<a data-file-link="${FILE.exec(u)[1]}" href="#">${t}</a>` : card.read(`[x](${u})`)?.item ? `<a data-item-page="${u}" href="${u}">${t}</a>` : PERSON.test(u) ? `<a class="cw-mention" data-did="${PERSON.exec(u)[1]}" href="person:${PERSON.exec(u)[1]}">${t}</a>` : worded(u, t, read(t))),
    );
    s = s.replace(BARE_MENTION, (_, pre, m) => `${pre}${holdA(`<a class="cw-mention" data-typed="${m.slice(1)}" href="#">${m}</a>`)}`);
    s = s.replace(/(^|[\s(])((?:https?:\/\/)[^\s<)\u0002]+)/g, (_, pre, u) => `${pre}${holdA(bare(u))}`);
    s = s.replace(/(^|[\s(])(freenet:(?:\/\/)?[1-9A-HJ-NP-Za-km-z]{40,50}(?![1-9A-HJ-NP-Za-km-z])(?:[\/?#][^\s<)\u0002]*)?)/g, (all, pre, u) => (links.parse(unesc(u)) ? `${pre}${holdA(bare(u))}` : all));
    s = linkTags(s, holdA);
    s = s
      .replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^\w])__([^_]+)__(?!\w)/g, "$1<strong>$2</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
      .replace(/(^|[^\w])_([^_\s][^_]*)_(?!\w)/g, "$1<em>$2</em>")
      .replace(/~~([^~]+)~~/g, "<del>$1</del>");
    // HIDDEN (a spoiler): Reddit's >!text!<, and ||text||.
    s = s.replace(/&gt;!(.+?)!&lt;|\|\|([^|]+)\|\|/g, (_, x, y) => `${hold('<span class="spoiler" title="Reveal">')}${x ?? y}</span>`);
    s = s.replace(/\^\(([^)]+)\)/g, "<sup>$1</sup>").replace(/\^([^\s^]+)/g, "<sup>$1</sup>");
    return s.replace(new RegExp(`${TAG}a?([0-9]+)${TAG}`, "g"), (_, i) => made[+i]).replace(new RegExp(NUL + "([0-9]+)" + NUL, "g"), (_, i) => `<code>${codes[+i]}</code>`).replace(new RegExp(ESC + "([0-9]+)" + ESC, "g"), (_, i) => kept[+i]);
  };
  const cells = r =>
    r
      .trim()
      .replace(/^\||\|$/g, "")
      .split(/(?<!\\)\|/)
      .map(c => c.replace(/\\\|/g, "|").trim());
  const list = items => {
    let out = "";
    const stack = [];
    const open = ordered => ((out += ordered ? "<ol>" : "<ul>"), stack.push(ordered));
    const close = () => (out += stack.pop() ? "</ol>" : "</ul>");
    for (const it of items) {
      while (stack.length > it.level + 1) close();
      if (stack.length < it.level + 1) open(it.ordered);
      else if (stack.length && stack.at(-1) !== it.ordered && stack.length === it.level + 1) (close(), open(it.ordered));
      const task = /^\[( |x|X)\]\s+(.*)$/.exec(it.text);
      out += task ? `<li class="task"><input type="checkbox" disabled aria-label="${task[1] === " " ? "To do" : "Done"}"${task[1] === " " ? "" : " checked"}> ${inline(task[2])}</li>` : `<li>${inline(it.text)}</li>`;
    }
    while (stack.length) close();
    return out;
  };
  const blocks = lines => {
    const out = [];
    let i = 0;
    let para = [];
    let items = null;
    const flushPara = () => para.length && (out.push("<p>" + para.map(inline).join("<br>") + "</p>"), (para = []));
    const flushList = () => items && (out.push(list(items)), (items = null));
    const flush = () => (flushPara(), flushList());
    while (i < lines.length) {
      const ln = lines[i];
      if (/^```/.test(ln)) {
        flush();
        i++;
        const buf = [];
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        out.push("<pre><code>" + buf.join("\n") + "</code></pre>");
        continue;
      }
      const hd = ln.match(/^(#{1,6})\s+(.*)$/);
      if (hd) {
        flush();
        out.push(`<h${hd[1].length}>${inline(hd[2])}</h${hd[1].length}>`);
        i++;
        continue;
      }
      // A HIDDEN paragraph: lines that start with >! (Reddit's), to its closing !< or its end.
      if (/^&gt;!/.test(ln) && !/!&lt;/.test(ln.slice(5))) {
        flush();
        const buf = [ln.slice(5)];
        i++;
        while (i < lines.length && lines[i].trim() && !/!&lt;\s*$/.test(buf.at(-1))) buf.push(lines[i++]);
        out.push(`<p><span class="spoiler block" title="Reveal">${buf.map(l => inline(l.replace(/!&lt;\s*$/, ""))).join("<br>")}</span></p>`);
        continue;
      }
      if (/^&gt;(?!!)\s?/.test(ln)) {
        flush();
        const buf = [];
        while (i < lines.length && /^&gt;(?!!)\s?/.test(lines[i])) buf.push(lines[i++].replace(/^&gt;\s?/, ""));
        out.push("<blockquote>" + blocks(buf) + "</blockquote>");
        continue;
      }
      if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(ln)) {
        flush();
        out.push("<hr>");
        i++;
        continue;
      }
      if (/\|/.test(ln) && i + 1 < lines.length && /-/.test(lines[i + 1]) && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
        flush();
        const head = cells(ln);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && /\|/.test(lines[i])) rows.push(cells(lines[i++]));
        out.push(
          "<table><thead><tr>" + head.map(c => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>" + rows.map(r => "<tr>" + head.map((_, j) => `<td>${inline(r[j] || "")}</td>`).join("") + "</tr>").join("") + "</tbody></table>",
        );
        continue;
      }
      const m = ln.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
      if (m) {
        flushPara();
        (items ??= []).push({ level: Math.floor(m[1].replace(/\t/g, "  ").length / 2), ordered: /\d/.test(m[2]), text: m[3] });
        i++;
        continue;
      }
      if (!ln.trim()) {
        flush();
        i++;
        continue;
      }
      flushList();
      para.push(ln);
      i++;
    }
    flush();
    return out.join("");
  };
  const html = (src, tags = () => false) => {
    tagging = tags;
    try {
      return blocks(esc(src).split("\n"));
    } finally {
      tagging = () => false;
    }
  };
  const asWritten = src => {
    writing = true;
    try {
      return html(src);
    } finally {
      writing = false;
    }
  };
  // INTO THE PAGE only through here: the HTML read apart from the page (a template: nothing in it runs or loads), and only the
  // elements and attributes these rules make kept.
  const ATTRS = {
    A: ["class", "href", "title", "target", "rel", "data-file-link", "data-item-page", "data-did", "data-typed", "data-bare"],
    IMG: ["class", "src", "alt"],
    SPAN: ["class", "title", "data-file", "data-item", "data-alt"],
    INPUT: ["type", "disabled", "checked", "aria-label"],
    LI: ["class"],
  };
  const PLAIN = new Set("P H1 H2 H3 H4 H5 H6 PRE CODE BLOCKQUOTE HR TABLE THEAD TBODY TR TH TD OL UL BR STRONG EM DEL SUP".split(" "));
  const TARGET = /^(https?:\/\/|\/|\?|#|mailto:|person:did:|freenet:)/i;
  function fragment(src, tags, drawn = html) {
    const t = document.createElement("template");
    t.innerHTML = drawn(src, tags);
    for (const e of [...t.content.querySelectorAll("*")]) {
      if (!ATTRS[e.tagName] && !PLAIN.has(e.tagName)) {
        e.replaceWith(e.textContent);
        continue;
      }
      for (const { name, value } of [...e.attributes]) if (!ATTRS[e.tagName]?.includes(name) || (/^(href|src)$/.test(name) && !TARGET.test(value))) e.removeAttribute(name);
    }
    return t.content;
  }
  // THE TAGS a text says (#word), as they are written, each once.
  const tagsIn = src => {
    const out = new Set();
    if (/#/.test(src ?? "")) html(src, w => (out.add(w), false));
    return [...out];
  };

  // A FILE's key in `file:KEY`: its id (its first root), else — a small file riding inline — a hash of its bytes.
  const fnv = s => {
    let x = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return x.toString(36);
  };
  const keyOf = ref => (ref?.id ? String(ref.id).slice(0, 32) : ref?.root ? String(ref.root).slice(0, 32) : `i${fnv(String(ref?.inline ?? ""))}${(ref?.size ?? 0).toString(36)}`);
  const inlined = body => new Set([...String(body ?? "").matchAll(/\]\(file:([A-Za-z0-9_-]{1,80})\)/g)].map(m => m[1]));
  // What a file is (its media domain, `kinds`), or "file".
  const kindOf = ref => K.mediaOf(ref)?.domain ?? "file";

  // The media, loaded when wanted: an image once in view, a video or an audio when played.
  const load_ = el => {
    const load = el._load;
    el._load = null;
    load?.();
  };
  const seen = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((es, io) => es.forEach(e => e.isIntersecting && (io.unobserve(e.target), load_(e.target))), { rootMargin: "300px" }) : null;
  const whenSeen = (el, load) => (seen ? ((el._load = load), seen.observe(el)) : load());
  const urls = new Map(); // a file's key → its object URL (read once a page)
  const urlOf = async (key, ref) => {
    return ctx.cache(urls, key, async () => URL.createObjectURL(await (await ctx.require("files")).get(ref)));
  };
  const unread = (ref, e) => Object.assign(document.createElement("span"), { className: "cw-md-missing", textContent: `${ref.name}: ${ctx.say(e)}` });
  const SHOWN_MAX = 32 * 1024 * 1024;
  // A PICTURE AS LARGE AS THE SCREEN, over the page: gone with a press or Escape. (Never a window of its own: an app's
  // frame opens none, so the press did nothing.)
  // Several in one text: ‹ and ›, or the arrow keys, go through them.
  function full(img) {
    const all = [...(img.closest(".cw-md")?.querySelectorAll("img.cw-md-media") ?? [])].filter(x => x.onclick);
    let at = Math.max(0, all.indexOf(img));
    const d = document.createElement("dialog");
    d.className = "cw-md-full";
    const shown = document.createElement("img");
    const draw = () => {
      const x = all[at] ?? img;
      seen?.unobserve(x);
      load_(x); // (one further down the page, not read yet: read now)
      Object.assign(shown, { src: x.src, alt: x.alt });
      x.addEventListener("load", () => all[at] === x && (shown.src = x.src), { once: true });
      for (const b of turns) b.disabled = !all[at + b.by];
    };
    const go = by => all[at + by] && ((at += by), draw(), d.focus()); // (a button that goes would take the keys with it)
    const turns = all.length < 2 ? [] : [["before", "Previous", "‹", -1], ["after", "Next", "›", 1]].map(([className, title, textContent, by]) => Object.assign(document.createElement("button"), { type: "button", className, title, ariaLabel: title, textContent, by, onclick: e => (e.stopPropagation(), go(by)) }));
    d.append(shown, ...turns);
    draw();
    d.onclick = () => d.close();
    d.onkeydown = e => (e.key === "Escape" ? d.close() : /^Arrow(Left|Right)$/.test(e.key) && (e.preventDefault(), go(e.key === "ArrowLeft" ? -1 : 1)));
    d.onclose = () => d.remove();
    document.body.append(d);
    d.tabIndex = -1;
    d.showModal();
    d.focus();
  }
  // ITS PROPORTIONS, known before it is read: its own, else its small one's (an earlier picture's says none).
  function framed(el, ref, small = null) {
    const as = (w, h) => w > 0 && h > 0 && (el.style.setProperty("--cw-w", w), el.style.setProperty("--cw-h", h));
    if (ref.width && ref.height) return as(ref.width, ref.height);
    if (el instanceof HTMLImageElement) el.addEventListener("load", () => as(el.naturalWidth, el.naturalHeight), { once: true });
    else if (small) {
      const i = new Image();
      i.onload = () => as(i.naturalWidth, i.naturalHeight);
      i.src = small;
    }
  }
  // (A small one is made at most 320 on its longer side: one well under that is the picture's own size.)
  const TINY = 200;
  function wideImage(img, ref) {
    img.classList.add("wide");
    img.addEventListener("load", () => img.classList.toggle("tiny", Math.max(img.naturalWidth, img.naturalHeight) <= TINY), { once: true });
    framed(img, ref);
  }
  // `wide`: in a text, as wide as it.
  function media(key, ref, alt, item = null, wide = false) {
    const kind = kindOf(ref);
    // COUNTED for its ITEM once it is READ — loaded, or taken — (`usage.trackItem`); a player counts
    // its own plays (`media-look`).
    const counted = () => item && !ref.inline && ctx.background("markdown: usage", ctx.require("usage").then(u => u.trackItem(item, [ref])));
    const spec = K.mediaOf(ref);
    // (A PICTURE LARGER THAN THIS is a link, read when it is taken: a page never downloads that much by being scrolled.)
    if (spec?.view === "image" && !ref.inline && !(ref.size <= SHOWN_MAX)) return link(key, ref, ref.name, counted);
    if (spec?.view === "image") {
      const img = Object.assign(document.createElement("img"), { className: "cw-md-media", alt: alt || ref.name || "", title: ref.name || "" });
      const small = (/^data:image\//i.test(ref.preview ?? "") ? ref.preview : null) ?? (ref.inline ? `data:${ref.type};base64,${ref.inline}` : null);
      if (wide) wideImage(img, ref);
      if (small) img.src = small;
      if (!ref.inline) whenSeen(img, () => ctx.background("markdown: urlOf", urlOf(key, ref).then(u => ((img.src = u), counted()), e => {
        // (No small one to show in its place: why it is not there.)
        if (!small) img.replaceWith(unread(ref, e));
        throw e;
      })));
      // (Large only a picture of points: a drawing — SVG — is a document, and could run what it holds.)
      if (/^image\/(png|jpe?g|gif|webp|avif|bmp)$/i.test(ref.type ?? "")) img.onclick = () => img.src && full(img);
      return img;
    }
    if (spec) {
      // Its domain's VIEWER (`kinds`: `media-view` for a video or an audio — a cover until played, then the player
      // with its tracks; a book's reader, when there is one).
      const ph = Object.assign(document.createElement("span"), { className: `cw-md-media cw-md-ph${kind === "audio" ? " audio" : ""}${wide ? " wide" : ""}` });
      if (wide && kind !== "audio") framed(ph, ref);
      ctx.require(spec.view).then(
        mv => ph.replaceWith(mv.create({ file: ref, item, cover: true, wide }).el),
        e => ph.replaceWith(unread(ref, e)),
      );
      return ph;
    }
    return link(key, ref, ref.name, counted);
  }
  // ATTACHED in the text: its card — what can be shown opened large (`attachments`), any other file downloaded.
  function attached(key, ref, item) {
    const a = card.file(ref);
    if (!card.displays(ref)) return link(key, ref, ref.name, () => {}, a);
    a.onclick = e => (e.preventDefault(), ctx.background("markdown: attachments", ctx.require("attachments").then(x => x.open(ref, undefined, item))));
    return a;
  }
  function link(key, ref, text, counted = () => {}, a = Object.assign(document.createElement("a"), { href: "#", textContent: text || ref.name || "file" })) {
    a.onclick = async e => {
      e.preventDefault();
      const blob = await ctx.optional("markdown: a file taken", (await ctx.require("files")).get(ref).catch(e => {
        if (!a.nextElementSibling?.classList.contains("cw-md-missing")) a.after(unread(ref, e));
        throw e;
      }), () => null);
      if (!blob) return;
      await ctx.save(ref.name || "file", blob);
      counted();
    };
    return a;
  }

  // `item`: the item the text is (a post, a comment): its files' subtitles are found with it, and added from its
  // player ("💬 Subtitles"). `tags`: the item's own, linked where the text says them.
  function render(body, files = [], { item = null, tags = null } = {}) {
    const el = document.createElement("div");
    el.className = "cw-md";
    el.append(fragment(body, tags?.length ? w => tags.includes(w) : undefined));
    const byKey = new Map((files ?? []).map(f => [keyOf(f), f]));
    const missing = key => Object.assign(document.createElement("span"), { className: "cw-md-missing", textContent: `(a file not attached here: ${key})` });
    for (const s of el.querySelectorAll("[data-file]")) {
      const ref = byKey.get(s.dataset.file);
      s.replaceWith(ref ? media(s.dataset.file, ref, s.dataset.alt, item, true) : missing(s.dataset.file));
    }
    // Items embedded: each its kind's look (`cards`), read with its own access.
    const embeds = [...el.querySelectorAll("[data-item]")];
    if (embeds.length) ctx.background("markdown: ctx.require", ctx.require("cards").then(c => embeds.forEach(s => s.replaceWith(c.embed(s.dataset.item)))));
    for (const a of el.querySelectorAll("[data-file-link]")) {
      const ref = byKey.get(a.dataset.fileLink);
      a.replaceWith(!ref ? missing(a.dataset.fileLink) : card.isFile(a.textContent, ref) ? attached(a.dataset.fileLink, ref, item) : link(a.dataset.fileLink, ref, a.textContent));
    }
    for (const a of el.querySelectorAll("[data-item-page]")) a.replaceWith(card.item(a.textContent, a.dataset.itemPage));
    // A MENTION opens their card (`person`).
    for (const a of el.querySelectorAll("a.cw-mention"))
      a.onclick = e => (e.preventDefault(), e.stopPropagation(), ctx.background("markdown: ctx.require", ctx.require("person").then(p => p.openMention(a, { did: a.dataset.did || null, typed: a.dataset.typed || null }))));
    for (const s of el.querySelectorAll(".spoiler")) s.onclick = e => (e.stopPropagation(), s.classList.toggle("shown"));
    // A link inside a card that opens on a click: it opens itself, not the card.
    for (const a of el.querySelectorAll("a, video, audio")) a.addEventListener("click", e => e.stopPropagation());
    return el;
  }

  const plain = body =>
    String(body ?? "")
      .replace(/!\[([^\]]*)\]\(item:[^)]*\)/g, " $1 ") // (an item in it: its title)
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      .replace(/^\s*>\s?/gm, "")
      .replace(/^\s*([-*+]|\d+\.)\s+/gm, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/~~([^~]+)~~/g, "$1")
      .replace(/\|\|([^|]+)\|\|/g, "$1")
      .replace(/\s+/g, " ")
      .trim();

  return { render, html: src => html(src), asWritten, editable: src => fragment(src, undefined, asWritten), tagsIn, keyOf, inlined, kindOf, plain, fileView: (ref, { item = null, alt = "", wide = false } = {}) => media(keyOf(ref), ref, alt, item, wide) };
}
