// DOC EDITOR, a component: a document as a word processor shows it — a PAGE on a grey desk, a TOOLBAR (paragraph
// style: Normal, Heading 1–3, Quote, bulleted and numbered lists; bold, italic, underline, strikethrough, code, link;
// clear formatting) — over a co-edited document's TEXT and MARKS (`codoc`: inline marks `bold` `italic` `underline`
// `strike` `code` `link`; a paragraph's style is the `block` mark over its line and the newline ending it: `h1` `h2`
// `h3` `quote` `ul` `ol`). Every keystroke is taken by the editor (`beforeinput`), applied to its own copy at once and
// handed on in order — `onSplice(pos, del, insert)`, `onMark(start, end, name, value, on)` — so what the person sees is
// never waiting on the network; `set(doc)` draws another's changes (the caret kept, moved by what came before it).
// Positions are UTF-16 units, as `codoc`'s.
//
//   const ed = (await ctx.require("doc-editor")).create({ text, marks, readOnly, onSplice, onMark })
//   ed.canvas  ed.tools  ed.menus  ed.undo()  ed.redo()   // its parts, for the office shell (`office-shell`)
//   ed.set({ text, marks })   ed.busy()   // typing now (another's change waits)   ed.readOnly(on)
// UNDO: each edit kept with its inverse (a burst of typing one step); a mark's undo restores the marks it replaced.
// KEPT AS MARKDOWN (Blog: an article is a post, its text what `markdown` shows): `toDoc(body)` opens one here,
// `toMarkdown({ text, marks })` writes it back. What this editor has no style for is KEPT AS WRITTEN, never dropped: a
// picture, an embedded item, a mention, a spoiler carry the inline mark `md` (their text goes back exactly); a table,
// fenced code, a nested list are lines of the style `raw`; a line of the paragraph above it (Markdown's single newline)
// is `soft`. Everything else is plain text: a `*` typed shows as a star. `create`'s options for it:
//   without: ["underline"]     // marks the text it is kept as cannot hold: no button, no key
//   embed: (text, nth) => Element     // a line that is one embed (`![…](file:…)`): what it shows, drawn under its text (it
//                              // holds no text of its own: positions are the text's)
//   placeholder                // shown while it is empty
//   ed.value()   ed.insert(md)   ed.swap(el, md) // its text and marks now; Markdown put on a line of its own after the caret
const INLINE = ["bold", "italic", "underline", "strike", "code", "link", "md"];
const BLOCKS = [
  ["", "Normal text"],
  ["h1", "Heading 1"],
  ["h2", "Heading 2"],
  ["h3", "Heading 3"],
  ["quote", "Quote"],
];

// THE MODEL's PURE PARTS (tested: tools/doc-editor.test.mjs).
// Lines: [{ start, end }] (end excludes its newline).
export function linesOf(text) {
  const out = [];
  let s = 0;
  for (let i = 0; i <= text.length; i++)
    if (i === text.length || text[i] === "\n") {
      out.push({ start: s, end: i });
      s = i + 1;
    }
  return out;
}
// A line's style: the `block` mark over its first unit — its text's, or (an empty line) its newline's.
export function blockOf(marks, line, text) {
  const at = line.start < line.end ? line.start : line.end < text.length ? line.end : -1;
  if (at < 0) return "";
  return marks.find(m => m.name === "block" && m.start <= at && at < m.end)?.value ?? "";
}
// A line's inline runs: [{ text, start, marks: { bold: true, link: "…" } }], split where any inline mark starts or ends.
export function runsOf(text, marks, line) {
  const ms = marks.filter(m => INLINE.includes(m.name) && m.start < line.end && m.end > line.start);
  const cuts = new Set([line.start, line.end]);
  for (const m of ms) [m.start, m.end].forEach(x => x > line.start && x < line.end && cuts.add(x));
  const at = [...cuts].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < at.length - 1; i++) {
    const [a, b] = [at[i], at[i + 1]];
    const on = {};
    for (const m of ms) if (m.start <= a && b <= m.end) on[m.name] = m.value ?? true;
    out.push({ text: text.slice(a, b), start: a, marks: on });
  }
  return out;
}
// THIS PAGE's COPY moved by an edit (before the network says so): marks after it shift, inside it grow or shrink —
// an insertion at a mark's end extends it (`codoc`'s marks expand after), at its start does not.
export function shifted(marks, pos, del, ins) {
  const d = ins - del;
  const end = pos + del;
  return marks
    .map(m => {
      let { start, end: e } = m;
      // (Kept as written: what is typed after it is text, never more of it.)
      if (m.name === "md" && e === pos && del === 0) return m;
      const f = x => (x <= pos ? x : x >= end ? x + d : pos);
      start = start < pos ? start : start >= end ? start + d : pos;
      e = e < pos ? e : e === pos && del === 0 ? e + ins : f(e);
      return { ...m, start, end: e };
    })
    .filter(m => m.end > m.start);
}

// ── MARKDOWN AND BACK ── (what `markdown` reads: its rules, its order; tested: tools/doc-markdown.test.mjs)
const ESCAPED = /^\\([\\`*_{}[\]()#+\-.!|~^<>])/;
const PIECES = [
  [/^`([^`]+)`/, "code"],
  [/^!\[[^\]]*\]\((?:[^()\s]|\([^()\s]*\))*\)/, "md"],
  [/^\[([^\]]+)\]\(((?:https?:\/\/|mailto:)(?:[^()\s]|\([^()\s]*\))*)\)/, "link"],
  [/^\[[^\]]+\]\((?:[^()\s]|\([^()\s]*\))*\)/, "md"],
  [/^https?:\/\/[^\s<)]+/, "plain"],
  [/^\*\*\*([^*]+)\*\*\*/, "bold", "italic"],
  [/^\*\*([^*]+)\*\*/, "bold"],
  [/^__([^_]+)__(?!\w)/, "bold", "", true],
  [/^\*([^*\s][^*]*)\*/, "italic"],
  [/^_([^_\s][^_]*)_(?!\w)/, "italic", "", true],
  [/^~~([^~]+)~~/, "strike"],
  [/^>!.+?!</, "md"],
  [/^\|\|[^|]+\|\|/, "md"],
  [/^\^\([^)]+\)/, "md"],
  [/^\^[^\s^]+/, "md"],
];
const MENTION = /^@[^\s@#<>]*#[1-9A-HJ-NP-Za-km-z]{6}(?![1-9A-HJ-NP-Za-km-z])/;
// A line's Markdown → its text and marks (positions from `at`).
function inlineDoc(src, at, marks) {
  let out = "";
  let i = 0;
  const add = (name, from, value = null) => at + out.length > from && marks.push({ start: from, end: at + out.length, name, value });
  while (i < src.length) {
    const rest = src.slice(i);
    const from = at + out.length;
    const esc = ESCAPED.exec(rest);
    if (esc) {
      out += esc[1];
      i += 2;
      continue;
    }
    const mention = /^$|[\s(]$/.test(src.slice(0, i)) ? MENTION.exec(rest) : null;
    if (mention) {
      out += mention[0];
      add("md", from);
      i += mention[0].length;
      continue;
    }
    let hit = null;
    for (const p of PIECES) {
      // (`_` inside a word is not a mark.)
      if (p[3] && /\w$/.test(src.slice(0, i))) continue;
      const m = p[0].exec(rest);
      if (m) {
        hit = [m, p];
        break;
      }
    }
    if (!hit) {
      out += src[i++];
      continue;
    }
    const [m, [, name, also]] = hit;
    if (name === "md") (out += m[0]), add("md", from);
    else if (name === "plain") out += m[0];
    else if (name === "code") (out += m[1]), add("code", from);
    else {
      out += inlineDoc(m[1], from, marks);
      add(name, from, name === "link" ? m[2] : null);
      if (also) add(also, from);
    }
    i += m[0].length;
  }
  return out;
}
const LIST = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
const RULE = /^\s*(---+|\*\*\*+|___+)\s*$/;
const tableAt = (ls, i) => /\|/.test(ls[i]) && i + 1 < ls.length && /-/.test(ls[i + 1]) && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(ls[i + 1]);
export function toDoc(body) {
  const ls = String(body ?? "").replace(/\r\n?/g, "\n").split("\n");
  const lines = []; // [{ md, block, whole }] — `whole`: kept as written, no marks read in it
  const raw = xs => {
    if (lines.at(-1)?.block === "raw") lines.push({ md: "", block: "raw", whole: true });
    for (const x of xs) lines.push({ md: x, block: "raw", whole: true });
  };
  let para = false; // the line before is a paragraph's
  let i = 0;
  while (i < ls.length) {
    const ln = ls[i];
    if (!ln.trim()) ((para = false), i++);
    else if (/^```/.test(ln)) {
      let j = i + 1;
      while (j < ls.length && !/^```/.test(ls[j])) j++;
      raw(ls.slice(i, j + 1));
      ((para = false), (i = j + 1));
    } else if (/^#{1,3}\s+\S/.test(ln)) {
      const m = /^(#{1,3})\s+(.*)$/.exec(ln);
      lines.push({ md: m[2], block: `h${m[1].length}` });
      ((para = false), i++);
    } else if (/^>!/.test(ln) && !/!</.test(ln.slice(2))) {
      // (A hidden paragraph: to its closing mark or its end.)
      let j = i + 1;
      while (j < ls.length && ls[j].trim() && !/!<\s*$/.test(ls[j - 1])) j++;
      raw(ls.slice(i, j));
      ((para = false), (i = j));
    } else if (/^>(?!!)\s?/.test(ln)) {
      while (i < ls.length && /^>(?!!)\s?/.test(ls[i])) lines.push({ md: ls[i++].replace(/^>\s?/, ""), block: "quote" });
      para = false;
    } else if (RULE.test(ln) || /^#{4,6}\s+/.test(ln)) {
      lines.push({ md: ln, block: "", whole: true });
      ((para = false), i++);
    } else if (tableAt(ls, i)) {
      let j = i + 2;
      while (j < ls.length && ls[j].trim() && /\|/.test(ls[j])) j++;
      raw(ls.slice(i, j));
      ((para = false), (i = j));
    } else if (LIST.test(ln)) {
      let j = i;
      while (j < ls.length && LIST.test(ls[j])) j++;
      const run = ls.slice(i, j).map(x => LIST.exec(x));
      // (A nested list, a list of both sorts, a task list: kept as written.)
      const sort = m => (/\d/.test(m[2]) ? "ol" : "ul");
      if (run.some(m => m[1] || sort(m) !== sort(run[0]) || /^\[( |x|X)\]\s/.test(m[3]))) raw(ls.slice(i, j));
      else for (const m of run) lines.push({ md: m[3], block: sort(m) });
      ((para = false), (i = j));
    } else {
      lines.push({ md: ln, block: para ? "soft" : "" });
      ((para = true), i++);
    }
  }
  let text = "";
  const marks = [];
  lines.forEach((l, k) => {
    const from = text.length;
    if (l.whole) {
      text += l.md;
      if (l.block !== "raw" && l.md) marks.push({ start: from, end: text.length, name: "md", value: null });
    } else text += inlineDoc(l.md, from, marks);
    if (k < lines.length - 1) text += "\n";
    if (l.block && text.length > from) marks.push({ start: from, end: text.length, name: "block", value: l.block });
  });
  return { text, marks };
}
const escaped = t => t.replace(/([\\`*_~[\]|^])/g, "\\$1").replace(/>!/g, "\\>!").replace(/\u00a0/g, " ");
// Marks around text keep its edge spaces outside (`** bold **` is not bold in Markdown).
const around = (m, s) => {
  const t = s.trim();
  return t ? s.slice(0, s.indexOf(t)) + m + t + m + s.slice(s.indexOf(t) + t.length) : s;
};
function inlineMarkdown(text, marks, line) {
  const parts = []; // [{ s, link }] — runs of one link written as one
  for (const { text: t, marks: on } of runsOf(text, marks, line)) {
    // (An address in the text: as it is, its `_` no mark.)
    let s = on.md ? t : on.code ? around("`", t.replace(/`/g, "'")) : t.split(/(https?:\/\/[^\s<)]+)/).map((x, i) => (i % 2 ? x : escaped(x))).join("");
    if (!on.md) {
      if (on.strike) s = around("~~", s);
      if (on.bold && on.italic) s = around("***", s);
      else if (on.bold) s = around("**", s);
      else if (on.italic) s = around("*", s);
    }
    const link = !on.md && on.link ? String(on.link) : null;
    if (link && parts.at(-1)?.link === link) parts.at(-1).s += s;
    else parts.push({ s, link });
  }
  return parts.map(p => (p.link && p.s.trim() ? `[${p.s}](${p.link})` : p.s)).join("");
}
export function toMarkdown({ text, marks }) {
  const out = []; // [{ s, block }]
  let n = 0;
  for (const line of linesOf(text)) {
    const block = blockOf(marks, line, text);
    const bare = text.slice(line.start, line.end);
    if (block === "raw") {
      out.push({ s: bare, block });
      continue;
    }
    const s = inlineMarkdown(text, marks, line).trim();
    n = block === "ol" ? n + 1 : 0;
    if (block === "quote") {
      out.push({ s: s ? `> ${s}` : ">", block });
      continue;
    }
    if (!s) continue; // (an empty paragraph is only space: Markdown has none)
    if (/^h[1-3]$/.test(block)) out.push({ s: `${"#".repeat(Number(block[1]))} ${s}`, block });
    else if (block === "ul") out.push({ s: `- ${s}`, block });
    else if (block === "ol") out.push({ s: `${n}. ${s}`, block });
    else {
      // A paragraph that would READ as something else (typed "# ", "- ", "1. ", "> ", "---"): its first mark escaped.
      const asIs = marks.some(m => m.name === "md" && m.start <= line.start && m.end > line.start);
      const plain = asIs ? s : s.replace(/^(#{1,6}\s|>|[-+]\s|---)/, "\\$1").replace(/^(\d+)\.(\s)/, "$1\\.$2");
      out.push({ s: plain, block: block === "soft" ? "soft" : "" });
    }
  }
  while (out.at(-1)?.s === ">") out.pop();
  return out
    .map((l, k) => {
      if (!k) return l.s;
      const before = out[k - 1].block;
      const together = (["ul", "ol", "quote", "raw"].includes(l.block) && before === l.block) || (l.block === "soft" && ["", "soft"].includes(before));
      return (together ? "\n" : "\n\n") + l.s;
    })
    .join("");
}

export async function start(ctx) {
  const theme = await ctx.require("theme");
  const h = theme.h;
  // ITS LOOK, once, in the components' layer (a component's own: a page places it, never restyles it — theme.js's cascade).
  const css = document.createElement("style");
  css.textContent = `@layer components {
      .de .desk { padding: 24px 12px 64px; }
      .de .page { box-sizing: border-box; max-width: 816px; min-height: 1056px; margin: 0 auto; padding: 80px 96px; background: var(--cw-surface); color: var(--cw-fg); box-shadow: var(--cw-shadow); outline: none; font-family: var(--cw-font-read); font-size: 1.0625rem; line-height: 1.65; white-space: pre-wrap; overflow-wrap: break-word; }
      @media (max-width: 700px) { .de .desk { padding: 0; } .de .page { padding: 24px 20px; min-height: 100vh; box-shadow: none; } }
      .de .page > * { margin: 0 0 .35em; }
      .de .page h1 { font-size: 1.9em; line-height: 1.25; margin-top: .6em; }
      .de .page h2 { font-size: 1.45em; line-height: 1.3; margin-top: .5em; }
      .de .page h3 { font-size: 1.2em; margin-top: .4em; }
      .de .page blockquote { border-left: 3px solid var(--cw-line); padding-left: 1em; color: var(--cw-muted); }
      .de .page ul, .de .page ol { padding-left: 1.6em; }
      .de .page li { margin: 0 0 .15em; }
      .de .page code { font-family: var(--cw-font-mono); font-size: .9em; background: var(--cw-hover); padding: 0 .25em; border-radius: 3px; }
      .de .page .raw { font-family: var(--cw-font-mono); font-size: .85em; background: var(--cw-hover); margin: 0; padding: 0 .5em; }
      .de .page .soft { margin-top: -.35em; }
      .de .page .kept { color: var(--cw-muted); }
      .de .page .embed .kept { font-size: 1px; line-height: 0; color: transparent; }
      .de .page .embed .shown { display: block; user-select: none; }
      .de .page .embed .shown a { pointer-events: none; }
      .de .page .embed .shown > * { max-width: 100%; }
      .de .page.empty > :first-child { position: relative; }
      .de .page.empty > :first-child::before { content: attr(data-placeholder); color: var(--cw-muted); position: absolute; pointer-events: none; }
      .de .page a { color: var(--cw-accent, #0b57d0); text-decoration: underline; }
  }`;
  document.head.append(css);

  function create({ text = "", marks = [], readOnly = false, onSplice = () => {}, onMark = () => {}, without = [], embed = null, placeholder = "", label = "Text" } = {}) {
    let doc = { text, marks: marks.map(m => ({ ...m })) };
    let typing = 0;
    const page = h("div", { className: "page", contentEditable: readOnly ? "false" : "true", spellcheck: true, role: "textbox", ariaMultiLine: "true", ariaLabel: label });
    const desk = h("div", { className: "desk" }, page);
    const styleSel = h("select", { ariaLabel: "Paragraph style", title: "Paragraph style" }, ...BLOCKS.map(([v, t]) => h("option", { value: v, textContent: t })));
    const btn = (label, title, run, style = "") => {
      const b = h("button", { type: "button", title, ariaLabel: title, style }, label);
      b.onmousedown = e => e.preventDefault(); // (the selection stays where it is)
      b.onclick = () => run();
      return b;
    };
    const toggles = {};
    const tog = (name, label, title, style) => (toggles[name] = btn(label, title, () => toggle(name), style));
    // ITS TOOLBAR GROUPS and MENUS (the office shell draws them).
    const has = name => !without.includes(name);
    const tools = [
      [styleSel],
      [tog("bold", "B", "Bold (Ctrl+B)", "font-weight:700"), tog("italic", "I", "Italic (Ctrl+I)", "font-style:italic"), tog("underline", "U", "Underline (Ctrl+U)", "text-decoration:underline"), tog("strike", "S", "Strikethrough", "text-decoration:line-through"), tog("code", theme.icon("code"), "Code"), btn(theme.icon("link"), "Link (Ctrl+K)", () => link())].filter(b => !without.some(n => toggles[n] === b)),
      [btn(theme.icon("list"), "Bulleted list", () => block("ul")), btn(theme.icon("numbers"), "Numbered list", () => block("ol"))],
      [btn(theme.icon("clear"), "Clear formatting", () => clear())],
    ];
    const menus = {
      Insert: [{ label: "Link…", run: () => link(), keys: "Ctrl+K" }],
      Format: [
        { label: "Bold", run: () => toggle("bold"), keys: "Ctrl+B" },
        { label: "Italic", run: () => toggle("italic"), keys: "Ctrl+I" },
        ...(has("underline") ? [{ label: "Underline", run: () => toggle("underline"), keys: "Ctrl+U" }] : []),
        { label: "Strikethrough", run: () => toggle("strike") },
        { label: "Code", run: () => toggle("code") },
        "-",
        ...BLOCKS.map(([v, t]) => ({ label: t, run: () => block(v) })),
        { label: "Bulleted list", run: () => block("ul") },
        { label: "Numbered list", run: () => block("ol") },
        "-",
        { label: "Clear formatting", run: () => clear() },
      ],
    };
    const el = h("div", { className: "de" }, desk);

    // DRAWN from the model: each line an element by its style (lists grouped), its runs as spans.
    function draw() {
      const out = [];
      const times = new Map(); // (the same thing embedded twice: an element each)
      let list = null;
      for (const line of linesOf(doc.text)) {
        const b = blockOf(doc.marks, line, doc.text);
        const tag = { h1: "h1", h2: "h2", h3: "h3", quote: "blockquote", ul: "li", ol: "li" }[b] ?? "p";
        const node = h(tag, b === "raw" || b === "soft" ? { className: b } : {});
        node.dataset.start = String(line.start);
        if (placeholder && !out.length) node.dataset.placeholder = placeholder;
        const runs = runsOf(doc.text, doc.marks, line);
        for (const r of runs) {
          let x = document.createTextNode(r.text);
          for (const [m, w] of [["code", "code"], ["strike", "s"], ["underline", "u"], ["italic", "em"], ["bold", "strong"]]) if (r.marks[m]) x = h(w, {}, x);
          if (r.marks.md) x = h("span", { className: "kept" }, x);
          if (r.marks.link) x = h("a", { href: String(r.marks.link), target: "_blank", rel: "noopener" }, x);
          node.append(x);
        }
        if (line.start === line.end) node.append(h("br", {}));
        // (One embed, alone on its line: what it shows under its text, never edited.)
        const nth = times.get(runs[0]?.text) ?? 0;
        const what = embed && runs.length === 1 && runs[0].marks.md ? embed(runs[0].text, nth) : null;
        if (what) times.set(runs[0].text, nth + 1);
        if (what) (node.classList.add("embed"), node.append(h("span", { className: "shown", contentEditable: "false" }, what)));
        if (b === "ul" || b === "ol") {
          if (!list || list.tagName.toLowerCase() !== b) out.push((list = h(b, {})));
          list.append(node);
        } else {
          list = null;
          out.push(node);
        }
      }
      page.replaceChildren(...out);
      page.classList.toggle("empty", !!placeholder && !doc.text);
    }

    // THE CARET as a position in the text (and back): a line element's start, plus what precedes the point inside it.
    function posOf(node, off) {
      const line = (node.nodeType === 1 ? node : node.parentElement)?.closest("[data-start]");
      if (!line || !page.contains(line)) return node === page ? (off === 0 ? 0 : doc.text.length) : null;
      const r = document.createRange();
      r.setStart(line, 0);
      r.setEnd(node, off);
      // (What an embed shows may have words of its own: never past the line's end.)
      const start = Number(line.dataset.start);
      return Math.min(start + r.toString().length, linesOf(doc.text).find(l => l.start === start)?.end ?? doc.text.length);
    }
    function selection() {
      const s = page.ownerDocument.getSelection();
      if (!s?.rangeCount) return null;
      const a = posOf(s.anchorNode, s.anchorOffset);
      const f = posOf(s.focusNode, s.focusOffset);
      if (a == null || f == null) return null;
      return { start: Math.min(a, f), end: Math.max(a, f) };
    }
    function place(pos) {
      const lines = [...page.querySelectorAll("[data-start]")];
      let line = lines[0];
      for (const l of lines) if (Number(l.dataset.start) <= pos) line = l;
      if (!line) return;
      let left = pos - Number(line.dataset.start);
      const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let n = w.nextNode();
      const s = page.ownerDocument.getSelection();
      const r = document.createRange();
      while (n) {
        if (left <= n.length) {
          r.setStart(n, left);
          r.collapse(true);
          s.removeAllRanges();
          s.addRange(r);
          return;
        }
        left -= n.length;
        n = w.nextNode();
      }
      r.setStart(line, 0);
      r.collapse(true);
      s.removeAllRanges();
      s.addRange(r);
    }

    // UNDO and REDO: each step its inverse — a splice's (the text it removed put back), a mark's (the marks it replaced).
    const undos = [];
    const redos = [];
    let replaying = false;
    const record = step => {
      if (replaying) return;
      redos.length = 0;
      const top = undos.at(-1);
      // (A burst of typing: one step — a character put right after the last, within 1.5 s.)
      // (Typing that goes on after a replacement — the selection typed over — is the same step: undone, what it replaced
      // comes back, as a word processor's.)
      if (step.kind === "splice" && !step.removed && step.inserted.length === 1 && step.inserted !== "\n" && top?.kind === "splice" && top.pos + top.inserted.length === step.pos && Date.now() - top.at < 1500)
        return void ((top.inserted += step.inserted), (top.at = Date.now()));
      undos.push({ ...step, at: Date.now() });
      if (undos.length > 500) undos.shift();
    };
    function replay(step, back) {
      replaying = true;
      try {
        if (step.kind === "splice") {
          const [del, ins] = back ? [step.inserted.length, step.removed] : [step.removed.length, step.inserted];
          splice(step.pos, del, ins);
        } else {
          if (back) {
            mark(step.start, step.end, step.name, null, false);
            for (const m of step.before) mark(m.start, m.end, step.name, m.value, true);
          } else mark(step.start, step.end, step.name, step.value, step.on);
          draw();
          place(back ? step.start : step.end);
        }
      } finally {
        replaying = false;
      }
    }
    const undo = () => {
      const st = undos.pop();
      if (st) (replay(st, true), redos.push(st));
    };
    const redo = () => {
      const st = redos.pop();
      if (st) (replay(st, false), undos.push(st));
    };

    // AN EDIT: the model changed here at once, handed on, drawn, the caret placed after it.
    function splice(pos, del, ins) {
      if (!del && !ins) return;
      record({ kind: "splice", pos, removed: doc.text.slice(pos, pos + del), inserted: ins });
      doc = { text: doc.text.slice(0, pos) + ins + doc.text.slice(pos + del), marks: shifted(doc.marks, pos, del, ins.length) };
      typing = Date.now();
      onSplice(pos, del, ins);
      // A NEW PARAGRAPH after a heading or quote is Normal (as a word processor's): its new line's style taken off.
      if (ins === "\n") {
        const line = linesOf(doc.text).find(l => l.start === pos + 1);
        const b = line ? blockOf(doc.marks, line, doc.text) : "";
        if (b && b !== "ul" && b !== "ol") setBlock(line, "", false);
      }
      draw();
      place(pos + ins.length);
      sync();
    }
    function mark(start, end, name, value, on) {
      if (end <= start) return;
      record({ kind: "mark", start, end, name, value: value ?? null, on, before: doc.marks.filter(m => m.name === name && m.start < end && m.end > start).map(m => ({ start: Math.max(m.start, start), end: Math.min(m.end, end), value: m.value ?? null })) });
      doc.marks = on ? [...doc.marks.filter(m => !(m.name === name && m.start >= start && m.end <= end)), { start, end, name, value: value ?? null }] : cut(doc.marks, start, end, name);
      typing = Date.now();
      onMark(start, end, name, value, on);
    }
    const cut = (ms, start, end, name) =>
      ms.flatMap(m => (m.name !== name || m.end <= start || m.start >= end ? [m] : [...(m.start < start ? [{ ...m, end: start }] : []), ...(m.end > end ? [{ ...m, start: end }] : [])]));
    const covered = (start, end, name) => end > start && doc.marks.some(m => m.name === name && m.start <= start && m.end >= end);
    function toggle(name) {
      const s = selection();
      if (!has(name) || !s || s.start === s.end) return;
      mark(s.start, s.end, name, null, !covered(s.start, s.end, name));
      draw();
      restore(s);
      sync();
    }
    async function link() {
      const s = selection();
      if (!s || s.start === s.end) return;
      // (The one way a page asks: `theme.ask`, next to the text it links.)
      const url = await theme.ask(page.ownerDocument.getSelection()?.getRangeAt(0) ?? page, { text: "Link to (https://…)", value: "https://", ok: "Link" });
      if (url == null) return;
      restore(s);
      const ok = /^https?:\/\/\S+$/i.test(url.trim());
      mark(s.start, s.end, "link", ok ? url.trim() : null, ok);
      draw();
      restore(s);
    }
    function clear() {
      const s = selection();
      if (!s || s.start === s.end) return;
      for (const n of INLINE) if (doc.marks.some(m => m.name === n && m.start < s.end && m.end > s.start)) mark(s.start, s.end, n, null, false);
      draw();
      restore(s);
    }
    // A PARAGRAPH STYLE over the lines the selection touches: each line's style mark replaced (over its newline too).
    function setBlock(line, value, draw_ = true) {
      const end = line.end < doc.text.length ? line.end + 1 : line.end;
      if (end <= line.start) return;
      if (doc.marks.some(m => m.name === "block" && m.start < end && m.end > line.start)) mark(line.start, end, "block", null, false);
      if (value) mark(line.start, end, "block", value, true);
      if (draw_) draw();
    }
    function block(value) {
      const s = selection() ?? { start: 0, end: 0 };
      const lines = linesOf(doc.text).filter(l => l.end >= s.start && l.start <= s.end);
      // (A list pressed again on a list: back to Normal.)
      const all = lines.every(l => blockOf(doc.marks, l, doc.text) === value);
      for (const l of lines) setBlock(l, all && (value === "ul" || value === "ol") ? "" : value, false);
      draw();
      restore(s);
      sync();
    }
    styleSel.onchange = () => block(styleSel.value);
    function restore(s) {
      place(s.start);
      if (s.end > s.start) {
        const sel = page.ownerDocument.getSelection();
        const a = sel.getRangeAt(0).cloneRange();
        place(s.end);
        const b = sel.getRangeAt(0);
        a.setEnd(b.startContainer, b.startOffset);
        sel.removeAllRanges();
        sel.addRange(a);
      }
    }
    // MARKDOWN PUT IN (a picture sent, an item embedded): on a line of its own after the caret's — or in it, when empty.
    let caret = null; // (where it last was: a menu or a file dialog takes the focus)
    function insert(md) {
      const at = Math.min((selection() ?? caret ?? { end: doc.text.length }).end, doc.text.length);
      const line = linesOf(doc.text).find(l => l.start <= at && at <= l.end);
      const empty = line.start === line.end;
      const from = empty ? line.start : line.end + 1;
      if (!empty) splice(line.end, 0, "\n");
      const l = linesOf(doc.text).find(x => x.start === from);
      if (l && blockOf(doc.marks, l, doc.text)) setBlock(l, "", false);
      splice(from, 0, md);
      mark(from, from + md.length, "md", null, true);
      if (from + md.length === doc.text.length) splice(from + md.length, 0, "\n");
      draw();
      place(Math.min(from + md.length + 1, doc.text.length));
    }
    // WHAT AN EMBED SHOWS (`embed`'s element, in the page) written another way, its line kept; "": the line gone.
    function swap(el, md) {
      const start = Number(el.closest("[data-start]")?.dataset.start);
      const line = linesOf(doc.text).find(l => l.start === start);
      if (!line) return;
      splice(line.start, line.end - line.start, md);
      if (md) mark(line.start, line.start + md.length, "md", null, true);
      draw();
    }
    // THE TOOLBAR follows the caret: the line's style, each mark on where it is.
    function sync() {
      const s = selection();
      if (!s) return;
      caret = s;
      const line = linesOf(doc.text).find(l => l.start <= s.start && s.start <= l.end);
      const b = line ? blockOf(doc.marks, line, doc.text) : "";
      styleSel.value = BLOCKS.some(([v]) => v === b) ? b : "";
      const at = s.end > s.start ? [s.start, s.end] : [Math.max(0, s.start - 1), s.start];
      for (const [name, b_] of Object.entries(toggles)) b_.ariaPressed = String(covered(at[0], at[1], name));
    }
    page.ownerDocument.addEventListener("selectionchange", () => page.isConnected && page.contains(page.ownerDocument.getSelection()?.anchorNode ?? null) && sync());

    // EVERY INPUT TAKEN HERE (the browser never edits the page itself): typed, pasted, deleted, a new paragraph.
    let composing = null;
    // A PICTURE or an embedded item alone on its line is ONE THING to the hand, whatever text keeps it: a delete that
    // touches it takes it whole, and what is typed beside it goes on a line of its own.
    const embedAt = pos => {
      if (!embed) return null;
      const line = linesOf(doc.text).find(l => l.start <= pos && pos <= l.end);
      const runs = line && line.end > line.start ? runsOf(doc.text, doc.marks, line) : [];
      return runs.length === 1 && runs[0].marks.md && embed(runs[0].text) ? line : null;
    };
    const type = (s, text) => {
      const at = s.start === s.end ? embedAt(s.start) : null;
      return at && !text.startsWith("\n") ? splice(at.end, 0, `\n${text}`) : splice(at ? at.end : s.start, s.end - s.start, text);
    };
    page.addEventListener("beforeinput", e => {
      if (readOnly) return e.preventDefault();
      const t = e.inputType;
      if (t === "insertCompositionText") return; // (an IME's text: taken whole at its end)
      e.preventDefault();
      const s = selection();
      if (!s) return;
      const span = () => {
        const r = e.getTargetRanges?.()[0];
        if (!r) return null;
        const a = posOf(r.startContainer, r.startOffset);
        const b = posOf(r.endContainer, r.endOffset);
        return a == null || b == null ? null : { start: a, end: b };
      };
      if (t === "insertText" || t === "insertReplacementText") return type(s, e.data ?? e.dataTransfer?.getData("text/plain") ?? "");
      if (t === "insertParagraph" || t === "insertLineBreak") return type(s, "\n");
      if (t === "insertFromPaste" || t === "insertFromDrop") return type(s, (e.dataTransfer?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n"));
      if (t.startsWith("delete")) {
        if (s.end > s.start) return splice(s.start, s.end - s.start, "");
        const whole = embedAt(s.start);
        if (whole && (t.includes("Backward") ? s.start > whole.start : s.start < whole.end)) return splice(whole.start, whole.end - whole.start, "");
        const r = span();
        if (r && r.end > r.start) return splice(r.start, r.end - r.start, "");
        // (A collapsed caret with no range given: one character, a surrogate pair whole.)
        if (t.includes("Backward") && s.start > 0) {
          const two = /[\uDC00-\uDFFF]/.test(doc.text[s.start - 1] ?? "") ? 2 : 1;
          return splice(s.start - two, two, "");
        }
        if (t.includes("Forward") && s.start < doc.text.length) return splice(s.start, /[\uD800-\uDBFF]/.test(doc.text[s.start]) ? 2 : 1, "");
        return;
      }
      if (t === "historyUndo") return undo();
      if (t === "historyRedo") return redo();
      if (t === "formatBold") return toggle("bold");
      if (t === "formatItalic") return toggle("italic");
      if (t === "formatUnderline") return toggle("underline");
    });
    page.addEventListener("compositionstart", () => (composing = selection()));
    page.addEventListener("compositionend", e => {
      const s = composing;
      composing = null;
      if (!s) return;
      draw(); // (what the IME left in the page undone: the model is drawn again, the text then put in)
      splice(s.start, s.end - s.start, e.data ?? "");
    });
    page.addEventListener("keydown", e => {
      if (!(e.metaKey || e.ctrlKey) || readOnly) return;
      const k = e.key.toLowerCase();
      if (k === "b" || k === "i" || k === "u") (e.preventDefault(), toggle({ b: "bold", i: "italic", u: "underline" }[k]));
      if (k === "z" && !e.shiftKey) (e.preventDefault(), e.stopPropagation(), undo());
      if (k === "y" || (k === "z" && e.shiftKey)) (e.preventDefault(), e.stopPropagation(), redo());
      if (k === "k") (e.preventDefault(), link());
    });
    draw();

    return {
      el,
      canvas: el,
      tools,
      menus,
      undo,
      redo,
      // ANOTHER's CHANGES: drawn, the caret kept — moved by what changed before it.
      set(next) {
        const s = page.contains(page.ownerDocument.getSelection()?.anchorNode ?? null) ? selection() : null;
        const before = doc.text;
        doc = { text: next.text, marks: next.marks.map(m => ({ ...m })) };
        draw();
        if (!s) return;
        let i = 0;
        while (i < before.length && i < doc.text.length && before[i] === doc.text[i]) i++;
        const d = doc.text.length - before.length;
        restore({ start: s.start > i ? s.start + d : s.start, end: s.end > i ? s.end + d : s.end });
      },
      value: () => ({ text: doc.text, marks: doc.marks.map(m => ({ ...m })) }),
      insert,
      swap,
      at: () => selection() ?? caret, // where the cursor is, or was last
      focus: () => page.focus(),
      busy: () => Date.now() - typing < 1500 || !!composing,
      readOnly: on => ((readOnly = on), (page.contentEditable = on ? "false" : "true")),
    };
  }
  return { create, toDoc, toMarkdown, linesOf, blockOf, runsOf };
}
