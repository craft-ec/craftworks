// OFFICE COPY, a service: what is open in Docs, Sheets or Slides as a FILE of its own, for the person to keep (File →
// Download as …): Word, Excel and PowerPoint (OOXML: a ZIP of XML, `zip.pack`), and the plain forms, Markdown and CSV.
// Made from what the editor holds (`value()`), never read again from the network: what could not be saved is in it too.
//
//   const copies = await ctx.require("office-copy");
//   copies.formats(kind)                       // [{ id, label }]: "doc" docx, md · "sheet" xlsx, csv · "deck" pptx
//   await copies.make(kind, id, title, value)  // → { name, blob }, for `ctx.save(name, blob)`
//   await copies.paper(kind, value)            // → { html, css }, for `ctx.print(title, html, css)`: all of it, on pages
//
// THE PURE PARTS (tested: tools/office-copy.test.mjs) take plain models: a document's lines `[{ block, runs: [{ text,
// marks }] }]`, a spreadsheet's sheets `[{ name, cells: [{ r, c, input, value, look }] }]`, a deck's `{ slides, look }`; each gives a ZIP's parts,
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

// ── EXCEL ── (`sheets`: [{ name, widths: [[c, px]], cells: [{ r, c, input, value, look }] }]; a number format as Excel writes it: `look.n`)
const column = c => (c < 26 ? "" : column(Math.floor(c / 26) - 1)) + String.fromCharCode(65 + (c % 26));
// (What Excel has had only since 2010 goes by a longer name in its files.)
const NEWER = /\b(IFS|SWITCH|TEXTJOIN|CONCAT|XLOOKUP|MAXIFS|MINIFS|IFNA|XOR|ISOWEEKNUM|DAYS|UNICHAR|MODE\.SNGL|RANK\.EQ|STDEV\.[SP]|VAR\.[SP]|PERCENTILE\.INC|QUARTILE\.INC)(?=\()/gi;
const formulaFor = src => src.replace(/"(?:[^"]|"")*"|[^"]+/g, t => (t[0] === '"' ? t : t.replace(NEWER, "_xlfn.$1")));
function sheetPart(S, { cells, widths = [] }, lookOf) {
  const rows = new Map(); // r → its cells, in order
  for (const { r, c, input = "", value = "", look } of [...cells].sort((a, b) => a.r - b.r || a.c - b.c)) {
    const s = lookOf(look);
    const at = `r="${column(c)}${r + 1}"${s ? ` s="${s}"` : ""}`;
    const words = t => `<c ${at} t="inlineStr"><is><t xml:space="preserve">${x(t)}</t></is></c>`;
    const f = input.startsWith("=") ? `<f>${x(formulaFor(input.slice(1).trim()))}</f>` : "";
    const error = String(value?.e ?? "");
    let out;
    if (typeof value === "number" && Number.isFinite(value)) out = `<c ${at}>${f}<v>${value}</v></c>`;
    else if (typeof value === "boolean") out = `<c ${at} t="b">${f}<v>${value ? 1 : 0}</v></c>`;
    // (A formula this app cannot work out goes as it was typed, as text.)
    else if (error) out = /^#(ERROR!|NAME\?|CYCLE!)$/.test(error) ? words(input) : `<c ${at} t="e">${f}<v>${x(error)}</v></c>`;
    else if (f) out = `<c ${at} t="str">${f}<v>${x(value)}</v></c>`;
    else if (input !== "") out = words(value);
    else if (s) out = `<c ${at}/>`;
    else continue;
    rows.set(r, (rows.get(r) ?? "") + out);
  }
  const cols = widths.length ? `<cols>${[...widths].sort((a, b) => a[0] - b[0]).map(([c, px]) => `<col min="${c + 1}" max="${c + 1}" width="${((px - 5) / 7).toFixed(2)}" customWidth="1"/>`).join("")}</cols>` : "";
  return `${HEAD}<worksheet ${S}><sheetFormatPr defaultColWidth="13.57" defaultRowHeight="15"/>${cols}<sheetData>${[...rows].map(([r, out]) => `<row r="${r + 1}">${out}</row>`).join("")}</sheetData></worksheet>`;
}
export function xlsx(sheets) {
  const S = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"`;
  // THE LOOKS a cell can have, each once: 0 the plain one; and the fonts, fills and number formats they name.
  const [looks, fonts, fills, formats] = [[""], [""], ["", "gray125"], []];
  const nth = (list, v) => (list.includes(v) || list.push(v), list.indexOf(v));
  const argb = c => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? `FF${c.slice(1).toUpperCase()}` : "");
  const lookOf = ({ b, i, u, s, co, bg, al, n } = {}) => {
    const align = ["left", "center", "right"].includes(al) ? al : "";
    const font = `${b ? "<b/>" : ""}${i ? "<i/>" : ""}${s ? "<strike/>" : ""}${u ? "<u/>" : ""}${argb(co) ? `<color rgb="${argb(co)}"/>` : ""}`;
    if (!align && !font && !argb(bg) && !n) return 0;
    return nth(looks, `<xf numFmtId="${n ? 164 + nth(formats, n) : 0}" fontId="${nth(fonts, font)}" fillId="${argb(bg) ? nth(fills, argb(bg)) : 0}" borderId="0" xfId="0"${n ? ` applyNumberFormat="1"` : ""}${font ? ` applyFont="1"` : ""}${argb(bg) ? ` applyFill="1"` : ""}${align ? ` applyAlignment="1"><alignment horizontal="${align}"/></xf>` : "/>"}`);
  };
  const pages = sheets.map(s => sheetPart(S, s, lookOf));
  // (A sheet's name as Excel takes it: 31 letters, none of []:*?/\, each its own.)
  const taken = new Set();
  const names = sheets.map(({ name }, i) => {
    let n = String(name || `Sheet${i + 1}`).replace(/[[\]:*?/\\]/g, " ").slice(0, 31).trim() || `Sheet${i + 1}`;
    for (let k = 2; taken.has(n.toLowerCase()); k++) n = `${n.slice(0, 27)} ${k}`;
    return taken.add(n.toLowerCase()), n;
  });
  const list = (tag, all, one) => `<${tag} count="${all.length}">${all.map(one).join("")}</${tag}>`;
  return [
    { name: "[Content_Types].xml", text: types([["xl/workbook.xml", "spreadsheetml.sheet.main"], ...pages.map((_, i) => [`xl/worksheets/sheet${i + 1}.xml`, "spreadsheetml.worksheet"]), ["xl/styles.xml", "spreadsheetml.styles"]]) },
    { name: "_rels/.rels", text: rels([["r1", "officeDocument", "xl/workbook.xml"]]) },
    { name: "xl/workbook.xml", text: `${HEAD}<workbook ${S} xmlns:r="${REL}"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="sheet${i + 1}"/>`).join("")}</sheets><calcPr calcId="0" fullCalcOnLoad="1"/></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", text: rels([...pages.map((_, i) => [`sheet${i + 1}`, "worksheet", `worksheets/sheet${i + 1}.xml`]), ["styles", "styles", "styles.xml"]]) },
    ...pages.map((text, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text })),
    { name: "xl/styles.xml", text: `${HEAD}<styleSheet ${S}>${formats.length ? list("numFmts", formats, (n, i) => `<numFmt numFmtId="${164 + i}" formatCode="${x(n)}"/>`) : ""}${list("fonts", fonts, f => `<font>${f.replace(/<color.*$/, "")}<sz val="11"/>${/<color.*$/.exec(f)?.[0] ?? ""}<name val="Calibri"/></font>`)}${list("fills", fills, (f, i) => `<fill>${i > 1 ? `<patternFill patternType="solid"><fgColor rgb="${f}"/></patternFill>` : `<patternFill patternType="${f || "none"}"/>`}</fill>`)}<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${looks.length}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${looks.slice(1).join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
  ];
}
// The rows up to the last cell that holds something, each as wide as the widest.
export function csv(cells, cell) {
  const full = cells.filter(c => c.input !== "");
  const [h, w] = [Math.max(0, ...full.map(c => c.r + 1)), Math.max(0, ...full.map(c => c.c + 1))];
  // (A number is written as it is: `cell` marks what begins as a formula does, and `-3` marked so is no number any more.)
  const said = c => (typeof c.value === "number" ? String(c.said ?? c.value) : cell(c.value?.e ?? (typeof c.value === "boolean" ? String(c.value).toUpperCase() : c.said ?? c.value)));
  const at = new Map(full.map(c => [`${c.r}:${c.c}`, said(c)]));
  return Array.from({ length: h }, (_, r) => `${Array.from({ length: w }, (_, c) => at.get(`${r}:${c}`) ?? "").join(",")}\r\n`).join("");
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

// ── PAPER ── (HTML of its own for the printer: every slide, every row that holds something; nothing of the screen's)
export const PAPER = {
  doc: `@page { margin: 2cm; } body { font: 11pt/1.5 Georgia, "Times New Roman", serif; } h1 { font-size: 20pt; } h2 { font-size: 15pt; } h3 { font-size: 12.5pt; } h1, h2, h3 { line-height: 1.25; margin: 1em 0 .3em; break-after: avoid; } p { margin: 0 0 .5em; min-height: 1em; white-space: pre-wrap; } ul, ol { margin: 0 0 .5em; padding-left: 2em; } li { white-space: pre-wrap; } blockquote { margin: 0 0 .5em; padding-left: 1em; border-left: 3px solid #ccc; white-space: pre-wrap; } code { font: .9em monospace; } a { color: inherit; }`,
  sheet: `@page { margin: 1.5cm; } body { font: 10pt/1.35 Arial, sans-serif; } table { border-collapse: collapse; } td { border: 1px solid #bbb; padding: 3px 6px; min-width: 2em; height: 1.35em; vertical-align: top; } td.n { text-align: right; } tr { break-inside: avoid; }`,
  deck: `@page { size: 960px 540px; margin: 0; } body { font: 27px/1.45 Arial, sans-serif; print-color-adjust: exact; -webkit-print-color-adjust: exact; } section { width: 960px; height: 540px; box-sizing: border-box; padding: 32px 77px; overflow: hidden; break-after: page; break-inside: avoid; } section:last-child { break-after: auto; } h1 { font-size: 50px; line-height: 1.15; margin: 0 0 22px; } section.mid { display: grid; align-content: center; text-align: center; } section.mid h1 { font-size: 61px; } section.section h1 { border-bottom: 4px solid; padding-bottom: 10px; } section p { margin: 0; white-space: pre-wrap; } section.title p { opacity: .7; } section ul { margin: 0; padding-left: 1.2em; }`,
};
export function docPaper(lines) {
  const run = ({ text, marks: m }) => {
    let t = x(text);
    for (const [k, tag] of [["code", "code"], ["bold", "b"], ["italic", "i"], ["underline", "u"], ["strike", "s"]]) if (m[k]) t = `<${tag}>${t}</${tag}>`;
    return /^(https?:\/\/|mailto:)/i.test(m.link ?? "") ? `<a href="${x(m.link)}">${t}</a>` : t;
  };
  let out = "";
  let list = ""; // the list open now
  for (const { block, runs } of lines) {
    const is = block === "ul" || block === "ol" ? block : "";
    if (is !== list) (out += `${list && `</${list}>`}${is && `<${is}>`}`), (list = is);
    const tag = is ? "li" : { h1: "h1", h2: "h2", h3: "h3", quote: "blockquote" }[block] ?? "p";
    out += `<${tag}>${runs.map(run).join("")}</${tag}>`;
  }
  return out + (list && `</${list}>`);
}
export function sheetPaper(cells) {
  const full = cells.filter(c => c.input !== "");
  const [h, w] = [Math.max(0, ...full.map(c => c.r + 1)), Math.max(0, ...full.map(c => c.c + 1))];
  const at = new Map(full.map(c => [`${c.r}:${c.c}`, c]));
  const td = c => {
    if (!c) return "<td></td>";
    const { b, i, u, s, al, bg, co } = c.look ?? {};
    const colour = x => /^#[0-9a-f]{6}$/i.test(x ?? "");
    const style = [b && "font-weight:700", i && "font-style:italic", (u || s) && `text-decoration:${u ? "underline " : ""}${s ? "line-through" : ""}`.trim(), ["left", "center", "right"].includes(al) && `text-align:${al}`, colour(bg) && `background:${bg}`, colour(co) && `color:${co}`].filter(Boolean).join(";");
    return `<td${typeof c.value === "number" ? ` class="n"` : ""}${style && ` style="${style}"`}>${x(c.shown)}</td>`;
  };
  return `<table>${Array.from({ length: h }, (_, r) => `<tr>${Array.from({ length: w }, (_, c) => td(at.get(`${r}:${c}`))).join("")}</tr>`).join("")}</table>`;
}
export function deckPaper({ slides, look }) {
  const slide = s => {
    const layout = ["title", "section", "blank"].includes(s.layout) ? s.layout : "content";
    const points = String(s.body ?? "").split("\n").filter(Boolean);
    const inside = layout === "blank" ? "" : `<h1 style="border-color:${look.accent}">${x(s.title)}</h1>${layout === "content" ? `<ul>${points.map(p => `<li>${x(p)}</li>`).join("")}</ul>` : `<p>${x(s.body)}</p>`}`;
    return `<section class="${layout}${layout === "title" || layout === "section" ? " mid" : ""}" style="background:${look.bg};color:${look.fg}">${inside}</section>`;
  };
  return slides.map(slide).join("");
}

export async function start(ctx) {
  // (Each editor's own reading of what it holds: one implementation, here as on the screen.)
  // A spreadsheet's sheets, each cell by what it is to hold, what it comes to and how it is shown.
  const sheetsOf = async ({ cells }) => {
    const [B, F, C] = await Promise.all([ctx.require("sheet-book"), ctx.require("sheet-format"), ctx.require("sheet-calc")]);
    const book = B.bookOf(cells);
    const calc = C.of(book);
    return book.tabs.map(({ id, name }) => {
      const t = book.tab(id);
      const at = ({ r, c }) => {
        const raw = t.raw(r, c);
        const n = calc.format(t, r, c);
        const value = calc.value(t, r, c);
        // (A day goes into a CSV as the day it is; any other number as it is, to be counted with.)
        return { r, c, input: raw[0] === "=" ? t.seen(raw) : raw, value: value ?? "", shown: calc.shown(t, r, c), said: typeof value !== "number" ? undefined : F.isDate(n) ? F.shown(value, /y/.test(F.codeOf(n)) ? (Number.isInteger(value) ? "date" : "datetime") : n) : F.plain(value), look: { ...t.look(r, c), n: F.codeOf(n) } };
      };
      const widths = Array.from({ length: t.used.c }, (_, c) => [c, t.width(c)]).filter(([, px]) => px !== 100);
      return { id, name, widths, cells: t.dressed().map(at) };
    });
  };
  // (CSV and paper: the one sheet shown.)
  const cellsOf = async value => ((all, one) => (one ?? all[0]).cells)(...(all => [all, all.find(s => s.id === value.sheet)])(await sheetsOf(value)));
  const docOf = async ({ text, marks }) => {
    const { linesOf, blockOf, runsOf } = await ctx.require("doc-editor");
    return linesOf(text).map(l => ({ block: blockOf(marks, l, text), runs: runsOf(text, marks, l) }));
  };
  const deckOf = async ({ cells }) => {
    const { slidesOf, lookOf } = await ctx.require("slide-deck");
    return { slides: slidesOf(cells), look: lookOf(cells) };
  };
  const MAKE = {
    docx: async value => docx(await docOf(value)),
    md: async value => `${(await ctx.require("doc-editor")).toMarkdown(value)}\n`,
    xlsx: async value => xlsx(await sheetsOf(value)),
    // (Its first bytes say it is UTF-8: Excel reads it as the computer's old alphabet otherwise.)
    csv: async value => {
      const { csvCell } = await ctx.require("form-fields");
      return `\ufeff${csv(await cellsOf(value), csvCell)}`;
    },
    pptx: async value => pptx(await deckOf(value)),
  };
  async function make(kind, id, title, value) {
    if (!FORMATS[kind]?.some(([f]) => f === id)) throw new Error(`no such copy of a ${kind}: ${id}`);
    const made = await MAKE[id](value);
    const bytes = typeof made === "string" ? made : (await ctx.require("zip")).pack(made);
    return { name: `${title}.${id}`, blob: new Blob([bytes], { type: TYPES[id] }) };
  }
  const DRAW = {
    doc: async value => docPaper(await docOf(value)),
    sheet: async value => sheetPaper(await cellsOf(value)),
    deck: async value => deckPaper(await deckOf(value)),
  };
  const paper = async (kind, value) => ({ html: await DRAW[kind](value), css: PAPER[kind] });
  return { paper, formats: kind => (FORMATS[kind] ?? []).map(([id, label]) => ({ id, label })), make };
}
