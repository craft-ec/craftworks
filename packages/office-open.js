// OFFICE OPEN, a service: a file from somebody's computer → what Docs, Sheets and Slides hold, for `codoc.fill`. Word, Excel
// and PowerPoint (OOXML: a ZIP of XML), and the plain forms, Markdown, text and CSV. Read here in the page; the file goes
// nowhere. What these apps have no place for (pictures, charts, macros …) is not dropped in silence: it is told.
// The other way, a copy to keep, is `office-copy`.
//
//   const opens = await ctx.require("office-open");
//   opens.accept(kind)               // for a file field: "doc" .docx .md .txt · "sheet" .xlsx .csv .tsv · "deck" .pptx
//   opens.names(kind)                // the same in words
//   await opens.read(kind, file)     // → { title, text, marks, cells, told: ["3 pictures are left out.", …], size: "4 sheets, 812 cells" }
//                                    //   or throws with words for the person (`kind`: "refused-expected")
// Each sort is a package of its own (`open-doc`, `open-sheet`, `open-deck`), given the `tools` below.
const SORTS = {
  doc: { ext: ["docx", "docm", "md", "markdown", "txt"], names: "Word (.docx), Markdown or plain text", reader: "open-doc", part: "word/document.xml" },
  sheet: { ext: ["xlsx", "xlsm", "csv", "tsv", "txt"], names: "Excel (.xlsx) or CSV", reader: "open-sheet", part: "xl/workbook.xml" },
  deck: { ext: ["pptx", "ppsx", "pptm"], names: "PowerPoint (.pptx)", reader: "open-deck", part: "ppt/presentation.xml" },
};
const HOME = { doc: ["a Word file", "Docs"], sheet: ["an Excel file", "Sheets"], deck: ["a PowerPoint file", "Slides"] };
const MOST = 60 * 1024 * 1024; // of one part, unpacked
const no = message => Object.assign(new Error(message), { kind: "refused-expected" });

// ── THE PURE PARTS ── (tested: tools/office-open.test.mjs)
// XML → its tree, `{ name, attrs, kids, text }`: names without their prefix (`w:p` is `p`), attributes with it. No entity
// but XML's own five and numbers, nothing fetched. (The browser's reader makes a document of it: a sheet of 50,000 cells is
// a million nodes of that.)
const ENTITY = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plainly = s => (s.includes("&") ? s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex || dec ? ((n = parseInt(hex ?? dec, hex ? 16 : 10)) => (n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""))() : ENTITY[name] ?? all)) : s);
export class Node {
  constructor(name, attrs) {
    this.name = name;
    this.attrs = attrs;
    this.kids = [];
  }
  // Its text, all of it; its children by name; the first; the first at the end of a way (`node.at("a", "b")`); all by name however deep.
  get text() {
    return this.kids.map(k => (typeof k === "string" ? k : k.text)).join("");
  }
  all(name) {
    return this.kids.filter(k => k.name === name);
  }
  at(...way) {
    return way.reduce((n, name) => n?.kids.find(k => k.name === name), this);
  }
  *deep(name) {
    for (const k of this.kids) if (typeof k !== "string") (k.name === name && (yield k), yield* k.deep(name));
  }
}
const TOKEN = /<(\/?)([^\s/>!?]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][^>]*>|([^<]+)/g;
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
export function xml(src) {
  const root = new Node("", {});
  const open = [root];
  for (const [, end, tag, rest, empty, raw, text] of src.matchAll(TOKEN)) {
    const top = open.at(-1);
    if (text != null) top.kids.push(plainly(text));
    else if (raw != null) top.kids.push(raw);
    else if (!tag) continue;
    else if (end) open.length > 1 && open.pop();
    else {
      const attrs = {};
      if (rest) for (const [, k, a, b] of rest.matchAll(ATTR)) attrs[k] = plainly(a ?? b);
      const n = new Node(tag.slice(tag.indexOf(":") + 1), attrs);
      top.kids.push(n);
      if (!empty) open.push(n);
      if (open.length > 400) throw new Error("nested too deep");
    }
  }
  return root.kids.find(k => typeof k !== "string") ?? root;
}
// Words from a file's bytes: by their mark, as UTF-8, or (old Windows files) as Windows wrote them.
export function wordsOf(bytes) {
  const b = new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}
// An address in a part, from that part's own (`../media/a.png` in ppt/slides/…).
export function resolve(from, to) {
  if (to.startsWith("/")) return to.slice(1);
  const out = from.split("/").slice(0, -1);
  for (const p of to.split("/")) p === ".." ? out.pop() : p !== "." && out.push(p);
  return out.join("/");
}
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
// WHAT IS LEFT OUT, said: [[how many, "picture"], …].
export const leftOut = list => list.filter(([n]) => n).map(([n, one, many]) => `${count(n, one, many)} ${n === 1 ? "is" : "are"} left out.`);

// A PACKAGE's parts: read by their address, and by what one says of another (its relations).
export async function partsOf(z) {
  const names = new Set(z.names());
  const text = async name => {
    if ((z.size?.(name) ?? 0) > MOST) throw no("This file is too large to open here.");
    return z.text(name);
  };
  const read = async name => (names.has(name) ? xml(await text(name)) : null);
  async function relations(name) {
    const at = name.replace(/([^/]*)$/, "_rels/$1.rels");
    const all = (await read(at))?.all("Relationship") ?? [];
    return new Map(all.map(({ attrs: a }) => [a.Id, { type: a.Type?.split("/").at(-1) ?? "", to: a.TargetMode === "External" ? a.Target : resolve(name, a.Target ?? ""), out: a.TargetMode === "External" }]));
  }
  const root = [...(await relations("")).values()].find(r => r.type === "officeDocument")?.to;
  return { names: [...names], read, relations, root, many: re => [...names].filter(n => re.test(n)).length };
}

export async function start(ctx) {
  const tools = { xml, count, leftOut, no, resolve };
  const readers = { doc: () => ctx.require("open-doc"), sheet: () => ctx.require("open-sheet"), deck: () => ctx.require("open-deck") };
  const MAGIC = { zip: [0x50, 0x4b], old: [0xd0, 0xcf, 0x11, 0xe0] };
  const begins = (b, m) => m.every((x, i) => b[i] === x);

  async function office(kind, file) {
    let z;
    try {
      z = await partsOf(await (await ctx.require("zip")).open(file));
    } catch (e) {
      throw e.kind ? e : no("This file is damaged, or not the sort its name says.");
    }
    // (Its sort by what is in it, whatever it is called.)
    const is = Object.keys(SORTS).find(k => z.names.includes(SORTS[k].part)) ?? (/word\//.test(z.root) ? "doc" : /xl\//.test(z.root) ? "sheet" : /ppt\//.test(z.root) ? "deck" : null);
    if (is && is !== kind) throw no(`This is ${HOME[is][0]}. Open it in ${HOME[is][1]}.`);
    if (z.names.includes("content.xml")) throw no("This is an OpenDocument file. Save it as an Office file first, then open that.");
    if (!is || z.names.some(n => /\.xlsb$|workbook\.bin$/.test(n))) throw no(`This is not a file that can be opened here. It opens ${SORTS[kind].names}.`);
    return (await readers[kind]()).office(z, z.root ?? SORTS[kind].part, tools);
  }
  async function read(kind, file) {
    const ext = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase() ?? "";
    const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    if (begins(head, MAGIC.old)) throw no("This file is locked with a password, or from an Office before 2007. Save it without a password, as a newer file, then open that.");
    if (!file.size) throw no("This file is empty.");
    let got;
    try {
      if (begins(head, MAGIC.zip)) got = await office(kind, file);
      else if (!SORTS[kind].ext.includes(ext) || /^(doc|xls|ppt)/.test(ext)) throw no(`This is not a file that can be opened here. It opens ${SORTS[kind].names}.`);
      else {
        if (file.size > MOST / 2) throw no("This file is too large to open here.");
        got = (await readers[kind]()).plain(wordsOf(await file.arrayBuffer()).replace(/^\ufeff/, ""), ext, tools);
      }
    } catch (e) {
      if (e.kind) throw e;
      ctx.log("office-open", { what: `a ${ext} file was not read: ${e.message}` });
      throw no("This file could not be read. It may be damaged.");
    }
    return { text: "", marks: [], cells: [], told: [], ...got, title: (got.title || file.name.replace(/\.[^.]*$/, "")).trim().slice(0, 300) };
  }
  return { read, accept: kind => SORTS[kind].ext.map(e => `.${e}`).join(","), names: kind => SORTS[kind].names };
}
