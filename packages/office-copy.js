// OFFICE COPY, a service: what is open in Docs, Sheets or Slides as a FILE of its own, for the person to keep (File →
// Download as …): Word, Excel and PowerPoint (OOXML: a ZIP of XML, `zip.pack`), and the plain forms, Markdown and CSV.
// Made from what the editor holds (`value()`), never read again from the network: what could not be saved is in it too.
//
//   const copies = await ctx.require("office-copy");
//   copies.formats(kind)                       // [{ id, label }]: "doc" docx, md · "sheet" xlsx, csv · "deck" pptx
//   await copies.make(kind, id, title, value)  // → { name, blob }, for `ctx.save(name, blob)`
//
// THE PURE PARTS (tested: tools/office-copy.test.mjs) take plain models: a document's lines `[{ block, runs: [{ text,
// marks }] }]`, a sheet's cells `[{ r, c, input, value, look }]`, a deck's `{ slides, look }`; each gives a ZIP's parts,
// `[{ name, text }]`.
const FORMATS = {
  doc: [["docx", "Word (.docx)"], ["md", "Markdown (.md)"]],
  sheet: [["xlsx", "Excel (.xlsx)"], ["csv", "CSV (.csv)"]],
  deck: [["pptx", "PowerPoint (.pptx)"]],
};
const TYPES = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  md: "text/markdown",
  csv: "text/csv",
};

// (XML 1.0 has no control characters, however written: left out.)
const x = s => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006";
const REL = `${OFFICE}/relationships`;
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const rels = list => `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${list.map(([id, type, target, out]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${x(target)}"${out ? ` TargetMode="External"` : ""}/>`).join("")}</Relationships>`;
const types = list => `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([part, type]) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join("")}</Types>`;

// ── WORD ──
export function docx(lines) {
  const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;
  const links = []; // the addresses linked to
  const text = t => t.split("\t").map(p => `<w:t xml:space="preserve">${x(p)}</w:t>`).join("<w:tab/>");
  const run = ({ text: t, marks: m }) => {
    const link = /^(https?:\/\/|mailto:)/i.test(m.link ?? "") ? String(m.link) : null;
    // (In the schema's order: a reader may refuse another.)
    const look = [m.code && `<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>`, m.bold && "<w:b/>", m.italic && "<w:i/>", m.strike && "<w:strike/>", link && `<w:color w:val="0563C1"/>`, (m.underline || link) && `<w:u w:val="single"/>`].filter(Boolean).join("");
    const r = `<w:r>${look ? `<w:rPr>${look}</w:rPr>` : ""}${text(t)}</w:r>`;
    if (!link) return r;
    if (!links.includes(link)) links.push(link);
    return `<w:hyperlink r:id="link${links.indexOf(link)}">${r}</w:hyperlink>`;
  };
  const STYLE = { h1: "Heading1", h2: "Heading2", h3: "Heading3", quote: "Quote", ul: "ListParagraph", ol: "ListParagraph" };
  let lists = 0; // numbered lists so far: each counts from 1 again
  const body = lines.map(({ block, runs }, i) => {
    if (block === "ol" && lines[i - 1]?.block !== "ol") lists += 1;
    const num = block === "ul" ? 1 : block === "ol" ? lists + 1 : 0;
    const p = `${STYLE[block] ? `<w:pStyle w:val="${STYLE[block]}"/>` : ""}${num ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${num}"/></w:numPr>` : ""}`;
    return `<w:p>${p ? `<w:pPr>${p}</w:pPr>` : ""}${runs.filter(r => r.text).map(run).join("")}</w:p>`;
  });
  const style = (id, name, p, r) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="${id === "ListParagraph" ? id : "Normal"}"/><w:qFormat/><w:pPr>${p}</w:pPr><w:rPr>${r}</w:rPr></w:style>`;
  const heading = (n, size) => style(`Heading${n}`, `heading ${n}`, `<w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:b/><w:sz w:val="${size}"/>`);
  const level = (id, format, sign) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${sign}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>`;
  const ofList = i => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`;
  return [
    { name: "[Content_Types].xml", text: types([["word/document.xml", "wordprocessingml.document.main"], ["word/styles.xml", "wordprocessingml.styles"], ["word/numbering.xml", "wordprocessingml.numbering"]]) },
    { name: "_rels/.rels", text: rels([["r1", "officeDocument", "word/document.xml"]]) },
    { name: "word/document.xml", text: `${HEAD}<w:document ${W}><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>` },
    { name: "word/_rels/document.xml.rels", text: rels([["styles", "styles", "styles.xml"], ["numbering", "numbering", "numbering.xml"], ...links.map((l, i) => [`link${i}`, "hyperlink", l, true])]) },
    { name: "word/styles.xml", text: `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading(1, 36)}${heading(2, 28)}${heading(3, 24)}${style("Quote", "Quote", `<w:ind w:left="567"/>`, `<w:i/><w:color w:val="595959"/>`)}${style("ListParagraph", "List Paragraph", `<w:spacing w:after="40"/><w:ind w:left="720"/>`, "")}</w:styles>` },
    { name: "word/numbering.xml", text: `${HEAD}<w:numbering ${W}>${level(0, "bullet", "•")}${level(1, "decimal", "%1.")}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${Array.from({ length: lists }, (_, i) => ofList(i)).join("")}</w:numbering>` },
  ];
}

// ── EXCEL ──
const column = c => String.fromCharCode(65 + c); // (A to Z: `sheet-grid`'s width)
export function xlsx(cells) {
  const S = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"`;
  // THE LOOKS a cell can have, each once: 0 the plain one.
  const looks = [""];
  const FORMAT = { num: 4, pct: 10, cur: 164 };
  const lookOf = ({ b, i, al, n } = {}) => {
    const align = ["left", "center", "right"].includes(al) ? al : "";
    const xf = `<xf numFmtId="${FORMAT[n] ?? 0}" fontId="${(b ? 1 : 0) + (i ? 2 : 0)}" fillId="0" borderId="0" xfId="0"${FORMAT[n] ? ` applyNumberFormat="1"` : ""}${b || i ? ` applyFont="1"` : ""}${align ? ` applyAlignment="1"><alignment horizontal="${align}"/></xf>` : "/>"}`;
    if (!align && !b && !i && !FORMAT[n]) return 0;
    if (!looks.includes(xf)) looks.push(xf);
    return looks.indexOf(xf);
  };
  const rows = new Map(); // r → its cells, in order
  for (const { r, c, input = "", value = "", look } of [...cells].sort((a, b) => a.r - b.r || a.c - b.c)) {
    const s = lookOf(look);
    const at = `r="${column(c)}${r + 1}"${s ? ` s="${s}"` : ""}`;
    const formula = input.startsWith("=");
    const words = t => `<c ${at} t="inlineStr"><is><t xml:space="preserve">${x(t)}</t></is></c>`;
    // (`2^3^2` is read from the right here and from the left there: its value alone. A formula this app cannot work
    // out goes as it was typed, as text.)
    const same = formula && (input.match(/\^/g)?.length ?? 0) < 2;
    const f = same ? `<f>${x(input.slice(1).trim())}</f>` : "";
    let out;
    if (typeof value === "number" && Number.isFinite(value)) out = `<c ${at}>${f}<v>${value}</v></c>`;
    else if (value === "#DIV/0" && same) out = `<c ${at} t="e">${f}<v>#DIV/0!</v></c>`;
    else if (formula && (value === "" || String(value).startsWith("#") || typeof value === "number")) out = words(input);
    else if (formula) out = `<c ${at} t="str">${f}<v>${x(value)}</v></c>`;
    else if (input !== "") out = words(input);
    else if (s) out = `<c ${at}/>`;
    else continue;
    rows.set(r, (rows.get(r) ?? "") + out);
  }
  const font = (b, i) => `<font>${b ? "<b/>" : ""}${i ? "<i/>" : ""}<sz val="11"/><name val="Calibri"/></font>`;
  return [
    { name: "[Content_Types].xml", text: types([["xl/workbook.xml", "spreadsheetml.sheet.main"], ["xl/worksheets/sheet1.xml", "spreadsheetml.worksheet"], ["xl/styles.xml", "spreadsheetml.styles"]]) },
    { name: "_rels/.rels", text: rels([["r1", "officeDocument", "xl/workbook.xml"]]) },
    { name: "xl/workbook.xml", text: `${HEAD}<workbook ${S} xmlns:r="${REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="sheet"/></sheets><calcPr calcId="0" fullCalcOnLoad="1"/></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", text: rels([["sheet", "worksheet", "worksheets/sheet1.xml"], ["styles", "styles", "styles.xml"]]) },
    { name: "xl/worksheets/sheet1.xml", text: `${HEAD}<worksheet ${S}><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="26" width="14" customWidth="1"/></cols><sheetData>${[...rows].map(([r, out]) => `<row r="${r + 1}">${out}</row>`).join("")}</sheetData></worksheet>` },
    { name: "xl/styles.xml", text: `${HEAD}<styleSheet ${S}><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="4">${font(0, 0)}${font(1, 0)}${font(0, 1)}${font(1, 1)}</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${looks.length}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${looks.slice(1).join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
  ];
}
// The rows up to the last cell that holds something, each as wide as the widest.
export function csv(cells, cell) {
  const full = cells.filter(c => c.input !== "");
  const [h, w] = [Math.max(0, ...full.map(c => c.r + 1)), Math.max(0, ...full.map(c => c.c + 1))];
  const at = new Map(full.map(c => [`${c.r}:${c.c}`, c.value]));
  return Array.from({ length: h }, (_, r) => `${Array.from({ length: w }, (_, c) => cell(at.get(`${r}:${c}`) ?? "")).join(",")}\r\n`).join("");
}

// ── POWERPOINT ── (a slide of 960 × 540, as `slide-deck` draws it; a point each)
export function pptx({ slides, look }) {
  const P = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
  const EMU = 12700;
  const rgb = (hex, alpha = "") => `<a:solidFill><a:srgbClr val="${hex.replace("#", "").toUpperCase()}">${alpha}</a:srgbClr></a:solidFill>`;
  const xfrm = (l, t, w, h) => `<a:xfrm><a:off x="${l * EMU}" y="${t * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
  const paras = (text, run, para = "") => String(text ?? "").split("\n").map(l => `<a:p>${para}${l ? `<a:r><a:rPr lang="en-US"${run}</a:rPr><a:t>${x(l)}</a:t></a:r>` : ""}</a:p>`).join("");
  const shape = (id, name, ph, box, anchor, text) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${box}</p:spPr><p:txBody><a:bodyPr wrap="square" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${text}</p:txBody></p:sp>`;
  const tree = shapes => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree>`;
  const [TITLE, BODY] = [`type="title"`, `type="body" idx="1"`];
  function slide(s) {
    const layout = s.layout ?? "content";
    const middle = layout !== "content";
    const line = middle ? `<a:pPr algn="ctr" marL="0" indent="0"><a:buNone/></a:pPr>` : `<a:pPr marL="342900" indent="-342900"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>`;
    // (An empty line is no point of a list: as the slide shows it.)
    const body = middle ? s.body ?? "" : String(s.body ?? "").split("\n").filter(Boolean).join("\n");
    const shapes = layout === "blank" ? "" : [
      shape(2, "Title", TITLE, middle ? xfrm(77, 120, 806, 150) : xfrm(77, 32, 806, 84), middle ? "b" : "t", paras(s.title, ` sz="${middle ? 6000 : 5000}" b="1">${rgb(look.fg)}`, `<a:pPr algn="${middle ? "ctr" : "l"}"/>`)),
      body ? shape(3, "Text", BODY, middle ? xfrm(77, 290, 806, 150) : xfrm(77, 130, 806, 378), "t", paras(body, ` sz="2700">${rgb(look.fg, layout === "title" ? `<a:alpha val="70000"/>` : "")}`, line)) : "",
    ].join("");
    return `${HEAD}<p:sld ${P}><p:cSld><p:bg><p:bgPr>${rgb(look.bg)}<a:effectLst/></p:bgPr></p:bg>${tree(shapes)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }
  const plain = (id, name, ph, box) => shape(id, name, ph, box, "t", "<a:p><a:endParaRPr lang=\"en-US\"/></a:p>");
  const frame = tree(plain(2, "Title", TITLE, xfrm(77, 32, 806, 84)) + plain(3, "Text", BODY, xfrm(77, 130, 806, 378)));
  const MAP = `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`;
  const colours = [["dk1", "000000"], ["lt1", "FFFFFF"], ["dk2", "202124"], ["lt2", "F1F3F4"], ...[1, 2, 3, 4, 5, 6].map(n => [`accent${n}`, look.accent.replace("#", "").toUpperCase()]), ["hlink", "0563C1"], ["folHlink", "954F72"]];
  const three = one => one + one + one;
  const theme = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Craftworks"><a:themeElements><a:clrScheme name="Craftworks">${colours.map(([n, v]) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`).join("")}</a:clrScheme><a:fontScheme name="Craftworks">${["major", "minor"].map(f => `<a:${f}Font><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:${f}Font>`).join("")}</a:fontScheme><a:fmtScheme name="Craftworks"><a:fillStyleLst>${three(`<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>`)}</a:fillStyleLst><a:lnStyleLst>${three(`<a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>`)}</a:lnStyleLst><a:effectStyleLst>${three("<a:effectStyle><a:effectLst/></a:effectStyle>")}</a:effectStyleLst><a:bgFillStyleLst>${three(`<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>`)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  const noted = slides.map(s => !!String(s.notes ?? "").trim());
  const notes = s => `${HEAD}<p:notes ${P}><p:cSld>${tree(shape(2, "Notes", BODY, "", "t", paras(s.notes, ">")))}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
  const n = slides.length;
  const each = f => slides.map((s, i) => f(s, i + 1, noted[i])).flat().filter(Boolean);
  return [
    { name: "[Content_Types].xml", text: types([["ppt/presentation.xml", "presentationml.presentation.main"], ["ppt/slideMasters/slideMaster1.xml", "presentationml.slideMaster"], ["ppt/slideLayouts/slideLayout1.xml", "presentationml.slideLayout"], ["ppt/theme/theme1.xml", "theme"], ["ppt/notesMasters/notesMaster1.xml", "presentationml.notesMaster"], ["ppt/theme/theme2.xml", "theme"], ...each((_, i, has) => [[`ppt/slides/slide${i}.xml`, "presentationml.slide"], has && [`ppt/notesSlides/notesSlide${i}.xml`, "presentationml.notesSlide"]])]) },
    { name: "_rels/.rels", text: rels([["r1", "officeDocument", "ppt/presentation.xml"]]) },
    { name: "ppt/presentation.xml", text: `${HEAD}<p:presentation ${P}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="master"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="notes"/></p:notesMasterIdLst>${n ? `<p:sldIdLst>${each((_, i) => `<p:sldId id="${255 + i}" r:id="slide${i}"/>`).join("")}</p:sldIdLst>` : ""}<p:sldSz cx="${960 * EMU}" cy="${540 * EMU}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>` },
    { name: "ppt/_rels/presentation.xml.rels", text: rels([["master", "slideMaster", "slideMasters/slideMaster1.xml"], ["notes", "notesMaster", "notesMasters/notesMaster1.xml"], ["theme", "theme", "theme/theme1.xml"], ...each((_, i) => [[`slide${i}`, "slide", `slides/slide${i}.xml`]])]) },
    { name: "ppt/slideMasters/slideMaster1.xml", text: `${HEAD}<p:sldMaster ${P}><p:cSld><p:bg><p:bgPr>${rgb(look.bg)}<a:effectLst/></p:bgPr></p:bg>${frame}</p:cSld>${MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="layout"/></p:sldLayoutIdLst></p:sldMaster>` },
    { name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", text: rels([["layout", "slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "theme", "../theme/theme1.xml"]]) },
    { name: "ppt/slideLayouts/slideLayout1.xml", text: `${HEAD}<p:sldLayout ${P} type="tx"><p:cSld name="Title and text">${frame}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>` },
    { name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", text: rels([["master", "slideMaster", "../slideMasters/slideMaster1.xml"]]) },
    { name: "ppt/theme/theme1.xml", text: theme },
    { name: "ppt/notesMasters/notesMaster1.xml", text: `${HEAD}<p:notesMaster ${P}><p:cSld>${tree(plain(2, "Notes", BODY, `<a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm>`))}</p:cSld>${MAP}</p:notesMaster>` },
    { name: "ppt/notesMasters/_rels/notesMaster1.xml.rels", text: rels([["theme", "theme", "../theme/theme2.xml"]]) },
    { name: "ppt/theme/theme2.xml", text: theme },
    ...each((s, i, has) => [
      { name: `ppt/slides/slide${i}.xml`, text: slide(s) },
      { name: `ppt/slides/_rels/slide${i}.xml.rels`, text: rels([["layout", "slideLayout", "../slideLayouts/slideLayout1.xml"], ...(has ? [["notes", "notesSlide", `../notesSlides/notesSlide${i}.xml`]] : [])]) },
      has && { name: `ppt/notesSlides/notesSlide${i}.xml`, text: notes(s) },
      has && { name: `ppt/notesSlides/_rels/notesSlide${i}.xml.rels`, text: rels([["master", "notesMaster", "../notesMasters/notesMaster1.xml"], ["slide", "slide", `../slides/slide${i}.xml`]]) },
    ]),
  ];
}

export async function start(ctx) {
  // (Each editor's own reading of what it holds: one implementation, here as on the screen.)
  const cellsOf = async ({ cells }) => {
    const { evaluate, parseRef } = await ctx.require("sheet-grid");
    const parse = s => {
      try {
        return JSON.parse(s ?? "{}") ?? {};
      } catch {
        return {};
      }
    };
    return [...new Set(Object.keys(cells).filter(k => /^[cf]:/.test(k)).map(k => k.slice(2)))].flatMap(key => {
      const at = parseRef(key);
      return at ? [{ ...at, input: String(cells[`c:${key}`] ?? ""), value: evaluate(cells, key), look: parse(cells[`f:${key}`]) }] : [];
    });
  };
  const MAKE = {
    docx: async ({ text, marks }) => {
      const { linesOf, blockOf, runsOf } = await ctx.require("doc-editor");
      return docx(linesOf(text).map(l => ({ block: blockOf(marks, l, text), runs: runsOf(text, marks, l) })));
    },
    md: async value => `${(await ctx.require("doc-editor")).toMarkdown(value)}\n`,
    xlsx: async value => xlsx(await cellsOf(value)),
    // (Its first bytes say it is UTF-8: Excel reads it as the computer's old alphabet otherwise.)
    csv: async value => {
      const { csvCell } = await ctx.require("form-fields");
      return `\ufeff${csv(await cellsOf(value), csvCell)}`;
    },
    pptx: async ({ cells }) => {
      const { slidesOf, lookOf } = await ctx.require("slide-deck");
      return pptx({ slides: slidesOf(cells), look: lookOf(cells) });
    },
  };
  async function make(kind, id, title, value) {
    if (!FORMATS[kind]?.some(([f]) => f === id)) throw new Error(`no such copy of a ${kind}: ${id}`);
    const made = await MAKE[id](value);
    const bytes = typeof made === "string" ? made : (await ctx.require("zip")).pack(made);
    return { name: `${title}.${id}`, blob: new Blob([bytes], { type: TYPES[id] }) };
  }
  return { formats: kind => (FORMATS[kind] ?? []).map(([id, label]) => ({ id, label })), make };
}
