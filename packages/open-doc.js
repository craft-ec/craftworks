// OPEN DOC, a service of `office-open`: a Word document, Markdown or plain text → a document's text and marks (`doc-editor`).
// Headings, lists, quotes; bold, italic, underline, strikethrough, code, links; its notes at the end. A table becomes lines
// with a tab between its cells. Of tracked changes: as if all were accepted.
const on = n => !!n && !["0", "false", "off", "none"].includes(n.attrs["w:val"] ?? "1");
const val = n => n?.attrs["w:val"];
const MONO = /courier|consolas|mono|menlo/i;

// A WORD PARAGRAPH's STYLE, by its name and those it is based on: { block, num, marks }.
export function stylesOf(styles) {
  const by = new Map((styles?.all("style") ?? []).map(s => [s.attrs["w:styleId"], s]));
  const known = new Map();
  const of = (id, deep = 0) => {
    const s = by.get(id);
    if (!s || deep > 12) return {};
    if (known.has(id)) return known.get(id);
    const under = of(val(s.at("basedOn")), deep + 1);
    const name = (val(s.at("name")) ?? "").toLowerCase();
    const level = /^heading (\d)/.exec(name)?.[1] ?? ((n = val(s.at("pPr", "outlineLvl"))) => (n != null && Number(n) < 9 ? Number(n) + 1 : null))();
    const block = level ? `h${Math.min(3, level)}` : name === "title" ? "h1" : name === "subtitle" ? "h2" : /quote/.test(name) ? "quote" : name === "normal" ? "" : under.block ?? "";
    // (What a heading or a quote looks like is its look here already; a style for letters says bold, italic …)
    const own = s.attrs["w:type"] === "character" ? marksOf(s.at("rPr")) : {};
    return known.set(id, { block, num: s.at("pPr", "numPr") ?? under.num, marks: { ...under.marks, ...own } }).get(id);
  };
  return of;
}
function marksOf(p) {
  if (!p) return {};
  const out = {};
  for (const [tag, name] of [["b", "bold"], ["i", "italic"], ["strike", "strike"], ["dstrike", "strike"], ["u", "underline"]]) if (p.at(tag)) out[name] = on(p.at(tag));
  if (MONO.test(p.at("rFonts")?.attrs["w:ascii"] ?? "")) out.code = true;
  return out;
}

export async function start(ctx) {
  async function office(z, root, { leftOut }) {
    const doc = await z.read(root);
    const rels = await z.relations(root);
    const part = type => z.read([...rels.values()].find(r => r.type === type)?.to ?? "");
    const [styles, numbering, feet, ends] = await Promise.all(["styles", "numbering", "footnotes", "endnotes"].map(part));
    const w = writer({ styleOf: stylesOf(styles), listOf: listsOf(numbering), rels });
    w.blocks(doc.at("body") ?? doc);
    w.notes({ footnote: feet, endnote: ends });
    const body = doc.at("body") ?? doc;
    const n = name => [...body.deep(name)].length;
    const { text, marks } = w.done();
    return {
      text,
      marks,
      size: `${((text.match(/\S+/g) ?? []).length).toLocaleString("en-US")} words`,
      told: [
        ...leftOut([[w.seen.picture, "picture"], [w.seen.sum, "equation"], [z.many(/^word\/charts\/chart\d*\.xml$/), "chart"], [n("commentReference"), "comment"], [z.many(/vbaProject\.bin$/), "set of macros", "sets of macros"]]),
        ...(w.seen.table ? [`${w.seen.table === 1 ? "The table is" : `${w.seen.table} tables are`} plain lines now, with a tab between the cells.`] : []),
        ...(n("ins") + n("del") ? ["Suggested changes are taken as accepted."] : []),
        ...(w.seen.deep ? ["Lists inside lists are one level now."] : []),
      ],
    };
  }
  // A list's sort, by its number and level: "ul" or "ol".
  function listsOf(numbering) {
    const sorts = new Map((numbering?.all("abstractNum") ?? []).map(a => [a.attrs["w:abstractNumId"], a.all("lvl").map(l => val(l.at("numFmt")) ?? "decimal")]));
    const nums = new Map((numbering?.all("num") ?? []).map(n => [n.attrs["w:numId"], sorts.get(val(n.at("abstractNumId")))]));
    return p => {
      const id = val(p?.at("numId"));
      if (!id || id === "0") return null;
      const level = Number(val(p.at("ilvl")) ?? 0);
      const sort = nums.get(id)?.[level] ?? "bullet";
      return sort === "none" ? null : { block: sort === "bullet" ? "ul" : "ol", level };
    };
  }

  // (Two runs beside each other that look the same are one mark.)
  function marking() {
    const marks = [];
    const mark = (start, end, name, value = null) => {
      if (end <= start) return;
      const last = marks.findLast(m => m.name === name);
      last && last.end === start && last.value === value && name !== "block" ? (last.end = end) : marks.push({ start, end, name, value });
    };
    return { marks, mark };
  }
  const link = to => (/^(https?:\/\/|mailto:)/i.test(to ?? "") ? to : null);
  // (A letter of a sign font: the few that are common, a dot for the others.)
  const symbol = k => ({ F0FC: "✓", F0FB: "✗", F0E0: "→", F0DF: "←", F0B7: "•", F0A7: "▪" })[k.attrs["w:char"]?.toUpperCase()] ?? "•";
  // THE TEXT WRITTEN, and its marks, in order.
  function writer({ styleOf, listOf, rels }) {
    let text = "";
    const { marks, mark } = marking();
    const seen = { picture: 0, table: 0, sum: 0, deep: 0 };
    const noted = []; // [which sort, its id]
    let field = null; // a field being read: { code, from, shown }

    function run(r, base) {
      const p = r.at("rPr");
      if (p && on(p.at("vanish"))) return;
      const is = { ...styleOf(val(p?.at("rStyle"))).marks, ...marksOf(p) };
      const from = text.length;
      for (const k of r.kids) {
        if (k.name === "t") text += field && !field.shown ? "" : k.text;
        else if (k.name === "tab" || k.name === "ptab") text += "\t";
        else if (k.name === "br" || k.name === "cr") text += ["page", "column"].includes(k.attrs["w:type"]) ? "" : "\n";
        else if (k.name === "noBreakHyphen") text += "-";
        else if (k.name === "sym") text += symbol(k);
        else if (k.name === "instrText" && field) field.code += k.text;
        else if (k.name === "fldChar") turn(k.attrs["w:fldCharType"]);
        else if (k.name === "footnoteReference" || k.name === "endnoteReference") (noted.push([k.name.slice(0, -9), k.attrs["w:id"]]), (text += `[${noted.length}]`));
        else if (["drawing", "pict", "object", "AlternateContent"].includes(k.name)) picture(k);
      }
      for (const [name, yes] of Object.entries(is)) if (yes && !(name === "underline" && base.link)) mark(from, text.length, name);
      if (base.link) mark(from, text.length, "link", base.link);
    }
    function turn(how) {
      if (how === "begin") field = { code: "", from: 0, shown: false, outer: field };
      else if (how === "separate" && field) Object.assign(field, { shown: true, from: text.length });
      else if (how === "end" && field) {
        const to = link(/HYPERLINK\s+"([^"]+)"/.exec(field.code)?.[1]);
        if (to && field.shown) mark(field.from, text.length, "link", to);
        field = field.outer;
      }
    }
    const boxes = []; // words in boxes of their own: after the paragraph they hang on
    function picture(k) {
      // (Told two ways for two ages of Word: the first is enough.)
      if (k.name === "AlternateContent") return k.at("Choice")?.kids.forEach(x => x.name && picture(x));
      for (const b of k.deep("txbxContent")) boxes.push(b);
      if ([...k.deep("blip")].length || [...k.deep("imagedata")].length) seen.picture++;
    }
    function inside(n, base = {}) {
      for (const k of n.kids) {
        if (k.name === "r") run(k, base);
        else if (k.name === "hyperlink") inside(k, { link: link(rels.get(k.attrs["r:id"])?.to) });
        else if (["ins", "smartTag", "sdt", "sdtContent", "fldSimple", "moveTo", "dir", "bdo"].includes(k.name)) inside(k, base);
        else if (k.name === "oMath" || k.name === "oMathPara") (seen.sum++, (text += [...k.deep("t")].map(t => t.text).join("")));
      }
    }
    function paragraph(p, cell = false) {
      const at = text.length;
      const pr = p.at("pPr");
      const style = styleOf(val(pr?.at("pStyle")));
      inside(p);
      if (cell) return;
      const list = listOf(pr?.at("numPr") ?? style.num);
      if (list?.level) seen.deep = 1;
      // (A numbered heading is a heading.)
      const block = /^h\d/.test(style.block) ? style.block : list?.block ?? style.block;
      text += "\n";
      // (An empty line of a style is only a gap.)
      if (block && text.length > at + 1) mark(at, text.length, "block", block);
      boxes.splice(0).forEach(blocks);
    }
    function table(t) {
      seen.table++;
      for (const row of t.deep("tr")) {
        const at = text.length;
        row.all("tc").forEach((c, i) => {
          if (i) text += "\t";
          [...c.deep("p")].forEach((p, j) => (j && (text += " "), paragraph(p, true)));
        });
        text = text.slice(0, at) + text.slice(at).replace(/\n/g, " ") + "\n";
      }
      boxes.length = 0;
    }
    function blocks(n) {
      for (const k of n.kids) {
        if (k.name === "p") paragraph(k);
        else if (k.name === "tbl") table(k);
        else if (["sdt", "sdtContent", "ins", "customXml", "moveTo"].includes(k.name)) blocks(k);
      }
    }
    function notes(from) {
      const list = noted.splice(0);
      if (!list.length) return;
      text += "\n";
      const at = text.length;
      text += "Notes\n";
      mark(at, text.length, "block", "h3");
      list.forEach(([sort, id], i) => {
        text += `[${i + 1}] `;
        const note = from[sort]?.all(sort).find(n => n.attrs["w:id"] === id);
        [...(note?.all("p") ?? [])].forEach((p, j) => (j && (text += " "), paragraph(p, true)));
        text += "\n";
      });
    }
    return { blocks, notes, seen, done: () => ({ text: text.replace(/\n$/, ""), marks: marks.map(m => ({ ...m, end: Math.min(m.end, text.replace(/\n$/, "").length) })).filter(m => m.end > m.start) }) };
  }

  async function plain(words, ext) {
    const src = words.replace(/\r\n?/g, "\n").replace(/\u0000/g, "");
    const { text, marks } = ext === "txt" ? { text: src.replace(/\n+$/, ""), marks: [] } : (await ctx.require("doc-editor")).toDoc(src);
    return { text, marks, size: `${((text.match(/\S+/g) ?? []).length).toLocaleString("en-US")} words` };
  }
  return { office, plain };
}
