// MD EDITOR, a component: the one editor for what a person writes — a post, a comment, a message, an edit (Reddit's:
// RICH TEXT by default, Markdown as the alternative). What is KEPT is always Markdown (`markdown` shows it).
// - RICH: what is written shows as it will read — the toolbar formats the selection (heading, bold, italic, strike,
//   superscript, hidden, code, link, quote, lists, a task list, a table, a divider), media shows as itself.
// - MARKDOWN: the text as it is kept (rich text shows it as it reads). Switching carries the text across (the person's choice is kept).
// ＋ INSERT (`insert-panel`): one of this person's uploads — a file already there, its reference given, or one from this
// device, sent with its progress — shown where the cursor was, kept as `![name](file:KEY)`; or any item (what they wrote or
// saved, one by its link, a new post or note), kept as `![title](item:REF)`. Each DISPLAYED so, or ATTACHED as a card
// (`text-card`), chosen there and changed by pressing it. The item keeps the
// files (`files()`): who reads it reads them.
// COMPACT (a chat line): the toolbar behind "Aa", Enter sends (`onSubmit`), Shift+Enter a new line. MENTIONS, in every
// composer alike: after "@", people to pick (`suggest(q)` → [{ did, shown }]; by default `person.mentionable`), each
// written `[@name#abc123](person:DID)` — drawn by `markdown` as a link to their card.
//
//   const ed = (await ctx.require("md-editor")).create({ value, placeholder, pick, compact, onSubmit, suggest, insert })   // `insert: false`: no ＋ Insert
//   form.append(ed.el)   ed.value()   ed.set(md)   ed.files()   ed.busy()   ed.focus()   ed.clear()   ed.disable(bool)
export async function start(ctx) {
  const [markdown, kinds, card] = await Promise.all(["markdown", "kinds", "text-card"].map(n => ctx.require(n)));
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-mde { display: grid; gap: 4px; position: relative; }
    .cw-mde:not(.compact) { gap: 0; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); }
    /* BARE: in a box of its host's own (a note, a page being written): no box, no least height. */
    div.cw-mde.bare, div.cw-mde.bare:focus-within { border-color: transparent; background: none; }
    div.cw-mde.bare textarea, div.cw-mde.bare div.rich { min-height: 1.5em; padding: 6px 2px; }
    .cw-mde.bare .bar { padding: 2px 0; }
    .cw-mde:not(.compact, .bare):focus-within { border-color: var(--cw-accent); }
    .cw-mde .bar { display: flex; flex-wrap: wrap; height: auto; background: none; gap: 1px; align-items: center; }
    .cw-mde:not(.compact) .bar { padding: 4px 6px; border-bottom: 1px solid var(--cw-line); }
    .cw-mde .bar[hidden] { display: none; }
    .cw-mde .bar button:not(.cw-att-menu *), .cw-mde .aa { display: inline-flex; align-items: center; justify-content: center; font: inherit; font-size: var(--cw-text-sm); font-weight: 700; min-width: 32px; height: 32px; line-height: 1; padding: 0 7px; cursor: pointer;
      border: 0; border-radius: var(--cw-radius-sm); background: none; color: var(--cw-muted); }
    .cw-mde .bar button:not(.cw-att-menu *):hover, .cw-mde .bar button.on:not(.cw-att-menu *), .cw-mde .aa.on { background: var(--cw-hover); color: var(--cw-fg); }
    .cw-mde .bar button .cw-i { width: 18px; height: 18px; }
    .cw-mde .bar .insert { gap: 4px; }
    .cw-mde .bar .sp { flex: 1; }
    .cw-mde .bar button.mode:not(.cw-att-menu *) { font-weight: 500; font-size: var(--cw-text-xs); }
    div.cw-mde textarea, div.cw-mde div.rich { font: inherit; width: 100%; box-sizing: border-box; min-height: 110px; resize: none; overflow-y: hidden; padding: 10px 12px;
      border: 0; border-radius: var(--cw-radius); background: none; color: var(--cw-fg); outline: none; }
    div.cw-mde div.rich:empty::before { content: attr(data-placeholder); color: var(--cw-muted); }
    div.cw-mde.compact textarea, div.cw-mde.compact div.rich { min-height: 40px; padding: 9px var(--cw-space-2); border: 0; background: none; }
    /* COMPACT (a chat line, a comment): one box — its tools and its text in it. */
    .cw-mde.compact .line-in { border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); padding: 2px 4px; }
    .cw-mde.compact .line-in:focus-within { border-color: var(--cw-accent); }
    div.cw-mde.compact .rich p { margin: 0; }
    .cw-mde .rich .media { display: inline-block; vertical-align: middle; margin: 4px 0; user-select: none; }
    .cw-mde .rich .media a { pointer-events: none; }
    .cw-mde .rich .media img { max-width: min(320px, 100%); max-height: 200px; border-radius: var(--cw-radius-sm); border: 1px solid var(--cw-line); display: block; }
    /* A PICTURE displayed: as wide as it will be (in a chat line, small: the line stays one). */
    .cw-mde:not(.compact) .rich .media:has(> img) { display: block; }
    .cw-mde:not(.compact) .rich .media > img { width: 100%; max-width: 100%; box-sizing: border-box; max-height: 75vh; object-fit: contain; background: var(--cw-surface); }
    .cw-mde .rich .media .tag { display: inline-block; padding: 6px 10px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); background: var(--cw-hover); }
    .cw-mde .rich .spoiler { background: var(--cw-hover); color: inherit; outline: 1px dashed var(--cw-line); }
    .cw-mde .none { color: var(--cw-muted); }
    .cw-mde .line-in { display: grid; grid-template-columns: auto 1fr; gap: 4px; align-items: start; }
    .cw-mde .tools-in { display: flex; gap: 3px; align-items: center; padding-top: 5px; }
    .cw-mde .tools-in button:not(.cw-att-menu *) { font: inherit; font-size: var(--cw-text-sm); min-width: 28px; line-height: 1.4; padding: 2px 6px; cursor: pointer; border: 1px solid var(--cw-line);
      border-radius: var(--cw-radius-sm); background: var(--cw-surface); color: var(--cw-fg); }
    .cw-mde.compact .tools-in { padding-top: 4px; gap: 0; }
    .cw-mde.compact .tools-in button:not(.cw-att-menu *) { display: inline-grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; background: none; color: var(--cw-muted); font-weight: 600; }
    .cw-mde.compact .tools-in button:not(.cw-att-menu *):hover, .cw-mde.compact .tools-in .aa.on { background: var(--cw-hover); color: var(--cw-fg); }
    @media (max-width: 640px) { .cw-mde.compact .line-in { grid-template-columns: minmax(0, 1fr); } .cw-mde.compact .tools-in { order: 2; } .cw-mde.compact .tools-in button:not(.cw-att-menu *) { width: 40px; height: 36px; } }
    .cw-mde .tools-in .cw-att-menu { bottom: 100%; top: auto; }
    .cw-mde .suggest { position: absolute; bottom: 100%; left: 0; z-index: 6; list-style: none; margin: 0; padding: 4px; min-width: 180px;
      background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); box-shadow: var(--cw-shadow-lg); }
    .cw-mde .suggest[hidden] { display: none; }
    .cw-mde .suggest li { padding: 4px 8px; cursor: pointer; border-radius: var(--cw-radius-sm); }
    .cw-mde .suggest li:hover { background: var(--cw-hover); }
}`;
  document.head.append(style);
  const { h, icon } = await ctx.require("theme");
  // What is MEDIA (shown inline): what `kinds` declares a media domain.
  // The editor's mode for this PAGE: held in memory (the page has no browser store — measured 11-25: localStorage
  // throws in its sandboxed frame), back to "rich" on reload.
  let modeNow = "rich";
  const savedMode = () => (modeNow === "markdown" ? "markdown" : "rich");
  const saveMode = m => void (modeNow = m === "markdown" ? "markdown" : "rich");

  // RICH → MARKDOWN: the DOM the person formatted, written back as the Markdown `markdown` reads.
  const escText = t => t.replace(/([\\`*_~[\]|^])/g, "\\$1").replace(/&gt;!|>!/g, "\\>!").replace(/\u00a0/g, " ");
  function inlineMd(node) {
    let out = "";
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        out += escText(n.textContent);
        continue;
      }
      if (n.nodeType !== 1) continue;
      if (n.dataset?.md) {
        out += n.dataset.md;
        continue;
      }
      const tag = n.tagName.toLowerCase();
      const inner = () => inlineMd(n);
      if (tag === "br") out += "\n";
      else if (tag === "b" || tag === "strong") out += wrap("**", inner());
      else if (tag === "i" || tag === "em") out += wrap("*", inner());
      else if (tag === "s" || tag === "strike" || tag === "del") out += wrap("~~", inner());
      else if (tag === "code") out += "`" + n.textContent.replace(/`/g, "'") + "`";
      else if (tag === "sup") out += `^(${inner()})`;
      // A mention written before as plain `@name#abc123` stays plain text.
      else if (tag === "a" && n.dataset?.typed) out += n.textContent;
      // An address by itself stays one; written on after it: text.
      else if (tag === "a" && n.dataset?.bare !== undefined && /^\S/.test(n.textContent)) out += n.textContent.replace(/^(\S+)([\s\S]*)$/, (_, u, rest) => u + escText(rest));
      else if (tag === "a") out += `[${inner() || n.href}](${n.getAttribute("href") || ""})`;
      else if (n.classList?.contains("spoiler")) out += `>!${inner()}!<`;
      else if (tag === "input" && n.type === "checkbox") out += n.checked ? "[x] " : "[ ] ";
      else if (/^(p|div|h[1-6]|blockquote|ul|ol|li|pre|table)$/.test(tag)) out += blockMd(n);
      else out += inner();
    }
    return out;
  }
  // Marks around text keep its edge spaces outside (`** bold **` is not bold in Markdown).
  const wrap = (m, s) => {
    const t = s.trim();
    if (!t) return s;
    const lead = s.slice(0, s.indexOf(t));
    const trail = s.slice(s.indexOf(t) + t.length);
    return `${lead}${m}${t}${m}${trail}`;
  };
  function listMd(n, depth) {
    const ordered = n.tagName.toLowerCase() === "ol";
    const lines = [];
    let i = 0;
    for (const li of n.children) {
      if (li.tagName.toLowerCase() !== "li") continue;
      i++;
      const own = document.createElement("div");
      const nested = [];
      for (const c of li.childNodes) (c.nodeType === 1 && /^(ul|ol)$/i.test(c.tagName) ? nested.push(c) : own.append(c.cloneNode(true)));
      lines.push(`${"  ".repeat(depth)}${ordered ? `${i}.` : "-"} ${inlineMd(own).trim()}`);
      for (const sub of nested) lines.push(listMd(sub, depth + 1));
    }
    return lines.join("\n");
  }
  const BLOCK = /^(p|div|h[1-6]|blockquote|ul|ol|pre|hr|table)$/i;
  function blockMd(n) {
    const tag = n.tagName.toLowerCase();
    if (n.dataset?.md) return n.dataset.md;
    // A paragraph the browser put blocks in (a list typed inside a paragraph): a container, block by block.
    if ((tag === "p" || tag === "div") && [...n.children].some(c => BLOCK.test(c.tagName))) return toMd(n);
    if (/^h[1-6]$/.test(tag)) return `${"#".repeat(Number(tag[1]))} ${inlineMd(n).trim()}`;
    if (tag === "blockquote") return toMd(n).split("\n").map(l => `> ${l}`.trimEnd()).join("\n");
    if (tag === "pre") return "```\n" + n.textContent.replace(/\n$/, "") + "\n```";
    if (tag === "ul" || tag === "ol") return listMd(n, 0);
    if (tag === "hr") return "---";
    if (tag === "table") {
      const rows = [...n.querySelectorAll("tr")].map(tr => [...tr.children].map(c => inlineMd(c).trim().replace(/\|/g, "\\|")));
      if (!rows.length) return "";
      const w = Math.max(...rows.map(r => r.length));
      const line = r => `| ${Array.from({ length: w }, (_, i) => r[i] ?? "").join(" | ")} |`;
      return [line(rows[0]), line(Array(w).fill("---")), ...rows.slice(1).map(line)].join("\n");
    }
    if (n.classList?.contains("spoiler")) return `>!${inlineMd(n)}!<`;
    return plainLines(inlineMd(n).trim());
  }
  // A paragraph's line that would START a heading, a list or a quote is written so it stays text.
  const plainLines = t =>
    t
      .split("\n")
      .map(l => l.replace(/^(#{1,6}\s|[-*+]\s|>(?!!))/, "\\$1").replace(/^(\d+)\.(\s)/, "$1\\.$2"))
      .join("\n");
  function toMd(root) {
    const blocks = [];
    let inline = document.createElement("span");
    const flush = () => {
      const t = inlineMd(inline).trim();
      if (t) blocks.push(plainLines(t));
      inline = document.createElement("span");
    };
    for (const n of [...root.childNodes]) {
      if (n.nodeType === 1 && (BLOCK.test(n.tagName) || n.classList?.contains("block"))) {
        flush();
        const b = blockMd(n);
        if (b.trim()) blocks.push(b);
      } else inline.append(n.cloneNode(true));
    }
    flush();
    return blocks.join("\n\n");
  }

  // A TOOL's button (the text's selection kept).
  const btn = (label, title, fn) => h("button", { type: "button", textContent: label, title, onmousedown: e => e.preventDefault(), onclick: e => (e.preventDefault(), fn()) });
  // ＋ INSERT, for any editor of this kind of text (this one, Blog's writer in `doc-editor`): its button — what it opens is
  // the one panel (`insert-panel`: this person's uploads, what they wrote or saved, a file from this device, something new),
  // drawn by the page. What is chosen goes where the cursor was, DISPLAYED or ATTACHED (`text-card`: its Markdown says which):
  // `put(md)`, a file's once it is there. `text()`: the text now — a file is kept as long as it is in it. `opening()`: the
  // panel about to open (the editor keeps its cursor). `closed()`: it closed (…and gets it back).
  function inserter({ pick = null, put, text = null, opening = () => {}, closed = () => {} }) {
    pick?.onReady?.((ref, _file, attached) => put(card.fileMd(markdown.keyOf(ref), ref, attached)));
    if (text) pick?.within?.(ref => markdown.inlined(text()).has(markdown.keyOf(ref)));
    // NEW: an item made in the one composer (`publisher.dialog`) where this text goes, then put here.
    async function makeNew(domain, attached) {
      const w = pick?.where?.() ?? { space: null, public: false };
      const sp = w.space && w.space.kind !== "account" ? w.space : null;
      const done = await (await ctx.require("publisher")).dialog(null, { domain, space: sp, initial: w.public ? "public" : sp ? "members" : "private" });
      const kind = kinds.inDomain(domain)[0];
      // Untitled (a note): named by its kind.
      if (done?.item) put(card.itemMd(done.item, done.title || kinds.of(kind)?.label, (await ctx.require("items")).pageOf(done.item, kind), attached));
    }
    let open = false;
    async function run() {
      if (open) return;
      open = true;
      opening();
      try {
        const w = pick?.where?.() ?? { space: null, public: false };
        const place = w.space && w.space.kind !== "account" ? { id: w.space.id, name: w.space.name } : null;
        const got = await (await ctx.require("insert-panel")).open({ files: !!pick, isPublic: !!w.public, place, make: kinds.written() });
        closed();
        if (got?.files) pick.addFiles(got.files, got.attached);
        else if (got?.ref) pick.take(got.ref, got.asked, got.attached);
        else if (got?.item) put(card.itemMd(got.item, got.title, got.page, got.attached));
        else if (got?.make) await makeNew(got.make, got.attached);
      } catch (e) {
        ctx.failed("insert", e, e.message);
      } finally {
        open = false;
      }
    }
    return h("span", { className: "cw-att-pick" }, btn("＋ Insert", "Insert or attach an upload, something you wrote or saved, or a file from this device", run));
  }
  // A THING IN THE TEXT, pressed: displayed or attached, changed, or taken out (`text-card`). `swap(md)`: written so instead
  // ("" : gone). `files()`: the text's files.
  function choose(el, md, files, swap) {
    const x = card.read(md);
    const ref = x?.file && files().find(f => markdown.keyOf(f) === x.file);
    if (!x || (x.file && !ref)) return;
    const on = async attached => {
      if (ref) return swap(card.fileMd(x.file, ref, attached));
      const items = await ctx.require("items");
      const page = x.page ?? items.pageOf(x.item, (await items.get(x.item))?.kind);
      swap(card.itemMd(x.item, x.title, page, attached));
    };
    card.menu(el, { attached: x.attached, both: !ref || card.displays(ref), on: v => ctx.background("md-editor: how it goes in", on(v)), off: () => swap("") });
  }
  function create({ name = "body", value = "", placeholder = "", pick = null, label = "", compact = false, onSubmit = null, suggest = null, bare = false, insert = true } = {}) {
    let mode = savedMode();
    const ta = h("textarea", { name, value, placeholder, ariaLabel: label || placeholder || "Text", hidden: true });
    const rich = h("div", { className: "rich cw-md", contentEditable: "true", role: "textbox", ariaMultiLine: "true", ariaLabel: label || placeholder || "Text", hidden: true });
    rich.dataset.placeholder = placeholder;
    const least = compact ? 38 : 110;
    const grow = () => {
      ta.style.height = "auto";
      ta.style.height = `${Math.max(least, ta.scrollHeight + 2)}px`;
    };
    ta.addEventListener("input", grow);
    const byKey = () => new Map((pick?.all() ?? []).map(f => [markdown.keyOf(f), f]));

    // MARKDOWN → RICH: the text rendered, its media as they will show (not editable as text; kept as their Markdown).
    function mediaChip(md, key, alt) {
      const ref = byKey().get(key);
      const chip = h("span", { className: "media", contentEditable: "false" });
      chip.dataset.md = md;
      const small = ref?.preview ?? (ref?.inline && /^image\//.test(ref.type) ? `data:${ref.type};base64,${ref.inline}` : null);
      if (small) chip.append(h("img", { src: small, alt: alt || ref?.name || "" }));
      else chip.append(h("span", { className: "tag", textContent: alt || ref?.name || key }));
      return chip;
    }
    // ANY OF THEM as it is written: a file or an item, displayed or attached.
    function chipOf(md) {
      const x = card.read(md);
      if (!x.attached) return x.file ? mediaChip(md, x.file, x.title) : itemChip(x.item, x.title);
      const ref = x.file && byKey().get(x.file);
      const chip = h("span", { className: "media", contentEditable: "false" }, ref ? card.file(ref) : x.page ? card.item(x.title, x.page) : h("span", { className: "tag", textContent: x.title }));
      chip.dataset.md = md;
      return chip;
    }
    // AN ITEM embedded (`![title](item:REF)`: any kind): a chip naming it, kept as its Markdown.
    function itemChip(ref, title) {
      const chip = h("span", { className: "media", contentEditable: "false" }, h("span", { className: "tag", textContent: `${title || "an item"}` }));
      chip.dataset.md = `![${String(title ?? "").replace(/[\[\]\n]/g, " ")}](item:${ref})`;
      return chip;
    }
    function toRich(md) {
      rich.replaceChildren(markdown.editable(md));
      for (const s of rich.querySelectorAll("[data-item]")) s.replaceWith(itemChip(s.dataset.item, s.dataset.alt));
      for (const s of rich.querySelectorAll("[data-file]")) s.replaceWith(mediaChip(`![${s.dataset.alt ?? ""}](file:${s.dataset.file})`, s.dataset.file, s.dataset.alt));
      for (const a of rich.querySelectorAll("[data-item-page]")) a.replaceWith(chipOf(`[${a.textContent}](${a.dataset.itemPage})`));
      for (const a of rich.querySelectorAll("[data-file-link]")) {
        const ref = byKey().get(a.dataset.fileLink);
        if (ref && card.isFile(a.textContent, ref)) {
          a.replaceWith(chipOf(`[${a.textContent}](file:${a.dataset.fileLink})`));
          continue;
        }
        const c = h("span", { className: "media", contentEditable: "false", textContent: a.textContent });
        c.dataset.md = `[${a.textContent}](file:${a.dataset.fileLink})`;
        a.replaceWith(c);
      }
      for (const cb of rich.querySelectorAll("li.task input")) cb.disabled = false;
    }
    const value_ = () => (mode === "rich" ? toMd(rich) : ta.value);
    function setMode(m) {
      const text = value_();
      mode = m;
      saveMode(m);
      ta.hidden = m !== "markdown";
      rich.hidden = m !== "rich";
      modeBtn.textContent = m === "rich" ? "Markdown" : "Rich text";
      modeBtn.title = m === "rich" ? "Write in Markdown" : "Write in rich text";
      if (m === "rich") toRich(text);
      else ((ta.value = text), requestAnimationFrame(grow));
    }

    // THE SELECTION in rich text, kept while a menu or a dialog takes the focus.
    let saved = null;
    const keep = () => {
      const s = getSelection();
      if (s.rangeCount && rich.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange();
    };
    document.addEventListener("selectionchange", () => el.isConnected && keep());
    const restore = () => {
      rich.focus();
      if (saved) {
        const s = getSelection();
        s.removeAllRanges();
        s.addRange(saved);
      }
    };
    // A dialog closed gives the text its focus back WITHOUT a cursor: it looks ready, and what is typed is lost (12-30: a
    // message's words, typed after its file was picked). Its cursor back where it was, or at the end.
    const cursorBack = () => {
      const s = getSelection();
      if (mode !== "rich" || rich.getRootNode().activeElement !== rich || (s.rangeCount && rich.contains(s.anchorNode))) return;
      if (saved && rich.contains(saved.startContainer)) return restore();
      s.selectAllChildren(rich);
      s.collapseToEnd();
    };
    const exec = (cmd, arg = null) => (restore(), document.execCommand(cmd, false, arg), keep());
    const wrapIn = (tag, cls = "", hint = "text") => {
      restore();
      const s = getSelection();
      if (!s.rangeCount) return;
      const r = s.getRangeAt(0);
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      e.append(r.collapsed ? document.createTextNode(hint) : r.extractContents());
      r.insertNode(e);
      r.selectNodeContents(e);
      s.removeAllRanges();
      s.addRange(r);
      keep();
    };
    const blockIs = tag => {
      const s = getSelection();
      let n = s.anchorNode;
      while (n && n !== rich) {
        if (n.nodeType === 1 && n.tagName.toLowerCase() === tag) return true;
        n = n.parentNode;
      }
      return false;
    };
    const insertRich = node => {
      restore();
      const s = getSelection();
      if (!s.rangeCount) return rich.append(node);
      const r = s.getRangeAt(0);
      r.deleteContents();
      r.insertNode(node);
      r.setStartAfter(node);
      r.collapse(true);
      s.removeAllRanges();
      s.addRange(r);
      keep();
    };

    // MARKDOWN text operations.
    const at = () => [ta.selectionStart, ta.selectionEnd, ta.value];
    const put = (text, s, e, selFrom, selTo) => {
      ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
      ta.focus();
      ta.selectionStart = s + selFrom;
      ta.selectionEnd = s + selTo;
      ta.dispatchEvent(new Event("input"));
    };
    const surround = (a, b = a, hint = "text") => {
      const [s, e, v] = at();
      const sel = v.slice(s, e) || hint;
      put(a + sel + b, s, e, a.length, a.length + sel.length);
    };
    const linePrefix = p => {
      const [s, e, v] = at();
      const ls = v.lastIndexOf("\n", s - 1) + 1;
      const lines = v.slice(ls, e).split("\n");
      const text = lines.map((l, i) => (typeof p === "function" ? p(i) : p) + l).join("\n");
      put(text, ls, e, 0, text.length);
    };
    const insertText = t => {
      const [s, e, v] = at();
      const before = s > 0 && v[s - 1] !== "\n" ? "\n" : "";
      const after = v[e] && v[e] !== "\n" ? "\n" : "";
      const text = before + t + after;
      put(text, s, e, text.length, text.length);
    };

    // EACH TOOL, in both modes.
    const both = (r, m) => () => (mode === "rich" ? r() : m());
    const tools = [
      ["H", "Heading", both(() => exec("formatBlock", blockIs("h2") ? "P" : "H2"), () => linePrefix("## "))],
      ["B", "Bold", both(() => exec("bold"), () => surround("**"))],
      ["i", "Italic", both(() => exec("italic"), () => surround("*"))],
      ["S", "Strikethrough", both(() => exec("strikeThrough"), () => surround("~~"))],
      ["x²", "Superscript", both(() => exec("superscript"), () => surround("^(", ")"))],
      ["hide", "Hidden (a spoiler: shown on a click)", both(() => wrapIn("span", "spoiler", "hidden"), () => surround(">!", "!<", "hidden"))],
      ["code", "Inline code", both(() => wrapIn("code", "", "code"), () => surround("`", "`", "code"))],
      ["codeblock", "Code block", both(() => exec("formatBlock", blockIs("pre") ? "P" : "PRE"), () => surround("```\n", "\n```\n", "code"))],
      [
        "link",
        "Link",
        both(
          async () => {
            // (The selection kept while the link is asked for, and put back to link it.)
            const sel = getSelection();
            const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
            const url = await (await ctx.require("theme")).ask(range?.getBoundingClientRect ? { getBoundingClientRect: () => range.getBoundingClientRect() } : null, { text: "Link to (https://…)", value: "https://", ok: "Link" });
            if (range) sel.removeAllRanges(), sel.addRange(range);
            if (url && /^(https?:\/\/|mailto:|\/)/i.test(url)) exec("createLink", url);
          },
          () => surround("[", "](https://)", "text"),
        ),
      ],
      ["quote", "Quote", both(() => exec("formatBlock", blockIs("blockquote") ? "P" : "BLOCKQUOTE"), () => linePrefix("> "))],
      ["list", "List", both(() => exec("insertUnorderedList"), () => linePrefix("- "))],
      ["numbers", "Numbered list", both(() => exec("insertOrderedList"), () => linePrefix(i => `${i + 1}. `))],
      [
        "tasks",
        "Task list",
        both(
          () => {
            if (!blockIs("ul")) exec("insertUnorderedList");
            insertRich(h("input", { type: "checkbox", ariaLabel: "Done" }));
            insertRich(document.createTextNode(" "));
          },
          () => linePrefix("- [ ] "),
        ),
      ],
      ["table", "Table", both(() => exec("insertHTML", "<table><tr><th>Column</th><th>Column</th></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr></table><p><br></p>"), () => insertText("| Column | Column |\n| --- | --- |\n| | |"))],
      ["rule", "Divider", both(() => exec("insertHorizontalRule"), () => insertText("\n---\n"))],
    ];

    // ＋ INSERT (`inserter`): its choice put where the cursor was.
    const insertGroup = inserter({ pick, opening: () => mode === "rich" && keep(), closed: cursorBack, put: md => (mode !== "rich" ? insertText(md) : insertRich(chipOf(md)), changed()), text: () => value_() });
    const changed = () => (mode === "rich" ? rich : ta).dispatchEvent(new Event("input", { bubbles: true }));
    // PRESSED: how it goes in, changed there.
    rich.addEventListener("click", e => {
      const chip = e.target.closest(".media");
      if (!chip || rich.contentEditable !== "true") return;
      e.preventDefault();
      choose(chip, chip.dataset.md, () => pick?.all() ?? [], md => (md ? chip.replaceWith(chipOf(md)) : chip.remove(), changed()));
    });
    const modeBtn = h("button", { type: "button", className: "mode", onclick: e => (e.preventDefault(), setMode(mode === "rich" ? "markdown" : "rich")) });
    // FILES on their way, and those an earlier post has below its text (since 12-29 every file goes into the text).
    const mediaGroup = pick ? [pick.chips] : [];
    const bar = h(
      "div",
      { className: "bar", hidden: compact },
      ...tools.map(([l, t, f]) => {
        const b = btn(l, t, f);
        b.ariaLabel = t;
        if (l.length > 2) b.replaceChildren(icon(l));
        else if (l === "i") b.style.fontStyle = "italic";
        else if (l === "S") b.style.textDecoration = "line-through";
        return b;
      }),
      ...(compact ? [] : mediaGroup),
      ...(compact ? [] : [insertGroup]),
      h("span", { className: "sp" }),
      modeBtn,
    );
    // COMPACT: the formatting behind "Aa".
    const aa = compact ? h("button", { type: "button", className: "aa", textContent: "Aa", title: "Formatting", onclick: e => (e.preventDefault(), (bar.hidden = !bar.hidden), aa.classList.toggle("on", !bar.hidden)) }) : null;

    // MENTIONS: "@" and the start of a name → names to pick.
    const list = h("ul", { className: "suggest", hidden: true });
    const people = suggest ?? (q => ctx.require("person").then(p => p.mentionable(q)));
    async function suggestNow() {
      let before = "";
      if (mode === "markdown") before = ta.value.slice(0, ta.selectionStart);
      else {
        const s = getSelection();
        if (s.rangeCount && s.anchorNode?.nodeType === 3 && rich.contains(s.anchorNode)) before = s.anchorNode.textContent.slice(0, s.anchorOffset);
      }
      const m = before.match(/@([^\s@]*)$/);
      if (!m) return (list.hidden = true);
      const found = (await ctx.optional("md-editor: people", people(m[1]), () => [])).slice(0, 6);
      list.replaceChildren(...found.map(p => h("li", { textContent: p.shown, onmousedown: e => (e.preventDefault(), take(p, m[0].length)) })));
      list.hidden = !found.length;
    }
    function take({ did, shown }, typed) {
      list.hidden = true;
      if (mode === "markdown") {
        const s = ta.selectionStart;
        const md = `[@${shown}](person:${did}) `;
        put(md, s - typed, s, md.length, md.length);
        return;
      }
      // Rich: the mention as a link (written back as `[@name](person:DID)`), the caret after it.
      const s = getSelection();
      const n = s.anchorNode;
      const o = s.anchorOffset;
      const after = n.splitText(o - typed);
      after.textContent = after.textContent.slice(typed);
      const a = h("a", { href: `person:${did}`, textContent: `@${shown}` });
      const space = document.createTextNode("\u00a0");
      after.before(a, space);
      const r = document.createRange();
      r.setStart(space, 1);
      r.collapse(true);
      s.removeAllRanges();
      s.addRange(r);
      rich.dispatchEvent(new Event("input"));
    }
    ta.addEventListener("input", suggestNow);
    rich.addEventListener("input", suggestNow);
    const blurList = () => setTimeout(() => (list.hidden = true), 150);
    ta.addEventListener("blur", blurList);
    rich.addEventListener("blur", blurList);

    // ENTER sends (compact), Shift+Enter a new line; a task box toggles by a click.
    const onKey = e => {
      if (onSubmit && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        if (!list.hidden && list.firstChild) {
          e.preventDefault();
          return list.firstChild.dispatchEvent(new MouseEvent("mousedown"));
        }
        e.preventDefault();
        onSubmit();
      }
    };
    ta.addEventListener("keydown", onKey);
    rich.addEventListener("keydown", onKey);
    // Pasted text comes in as text (no page's styles carried along).
    rich.addEventListener("paste", e => {
      const t = e.clipboardData?.getData("text/plain");
      if (t == null) return;
      e.preventDefault();
      document.execCommand("insertText", false, t);
    });
    document.execCommand("defaultParagraphSeparator", false, "p");

    // The compact line (a chat line): Aa and ＋ (Insert: any item — a note, a post, a file, a video… — or a new
    // one) beside the text: the same tools as every editor.
    insertGroup.firstChild.className = "insert";
    insertGroup.firstChild.replaceChildren(icon("plus"), ...(compact ? [] : ["Insert"]));
    const el = compact
      ? h("div", { className: "cw-mde compact" }, list, bar, h("div", { className: "line-in" }, h("span", { className: "tools-in" }, aa, ...mediaGroup, ...(insert ? [insertGroup] : [])), ta, rich))
      : h("div", { className: `cw-mde${bare ? " bare" : ""}` }, list, bar, ta, rich);
    setMode(mode);
    if (mode === "rich") toRich(value);
    else ((ta.value = value), requestAnimationFrame(grow));
    pick?.sort();
    return {
      el,
      textarea: ta,
      value: () => value_().trim(),
      set: md => ((mode === "rich" ? toRich(md) : ((ta.value = md), grow())), pick?.sort()),
      files: () => pick?.files() ?? [],
      busy: () => !!pick?.busy(),
      sure: async anchor => (pick ? pick.sure(anchor) : true), // (before it is made: its private files, where anyone will read it)
      focus: () => (mode === "rich" ? rich.focus() : ta.focus()),
      clear: () => {
        ta.value = "";
        rich.replaceChildren();
        grow();
        pick?.clear();
      },
      disable: (off, why = "") => {
        ta.disabled = off;
        rich.contentEditable = off ? "false" : "true";
        const ph = off ? why : placeholder;
        ta.placeholder = ph;
        rich.dataset.placeholder = ph;
      },
    };
  }
  return { create, inserter, choose, toMd };
}
