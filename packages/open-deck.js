// OPEN DECK, a service of `office-open`: a PowerPoint presentation → a deck's keys (`slide-deck`): each slide's title, its
// text (a line a point), its speaker notes, the layout nearest to its own, and a dark look for a dark one.
const LAYOUT = { title: "title", ctrTitle: "title", secHead: "section" };
const TITLES = ["title", "ctrTitle"];

export async function start() {
  const lines = body => (body?.all("p") ?? []).map(p => p.kids.map(k => (k.name === "r" || k.name === "fld" ? k.at("t")?.text ?? "" : k.name === "br" ? " " : "")).join("").trim());
  const rowsOf = t => [...t.deep("tr")].map(r => r.all("tc").map(c => lines(c.at("txBody")).filter(Boolean).join(" ")).join("\t"));
  const placeOf = sp => sp.at("nvSpPr", "nvPr", "ph")?.attrs;

  function slideOf(slide, layout, seen) {
    const out = { title: "", body: [] };
    const walk = n => {
      for (const k of n.kids) {
        if (k.name === "grpSp") walk(k);
        else if (k.name === "AlternateContent") k.at("Choice") && walk(k.at("Choice"));
        else if (k.name === "pic") seen.picture++;
        else if (k.name === "graphicFrame") {
          const t = [...k.deep("tbl")][0];
          t ? (seen.table++, out.body.push(...rowsOf(t))) : seen.chart++;
        } else if (k.name === "sp") {
          const ph = placeOf(k);
          const said = lines(k.at("txBody")).filter(Boolean);
          if (["dt", "ftr", "sldNum", "hdr"].includes(ph?.type)) continue;
          if (TITLES.includes(ph?.type) && !out.title) out.title = said.join(" ");
          else out.body.push(...said);
        }
      }
    };
    walk(slide.at("cSld", "spTree") ?? slide);
    const sort = LAYOUT[layout?.attrs.type];
    return { title: out.title, body: out.body.join("\n"), layout: !out.title && !out.body.length ? "blank" : sort && out.body.length < 4 ? sort : "content" };
  }
  const hex = c => c?.at("srgbClr")?.attrs.val ?? c?.at("sysClr")?.attrs.lastClr;
  // Whether it is light words on a dark ground: the colour behind its slides, by its master.
  function darkOf(master, theme) {
    const bg = master?.at("cSld", "bg");
    const fill = bg?.at("bgPr", "solidFill") ?? bg?.at("bgRef");
    const name = fill?.at("schemeClr")?.attrs.val;
    const mapped = name && (master.at("clrMap")?.attrs[name] ?? name);
    const rgb = mapped ? hex(theme?.at("themeElements", "clrScheme", mapped)) : hex(fill);
    return /^[0-9a-f]{6}$/i.test(rgb ?? "") && [0, 2, 4].reduce((n, i, k) => n + parseInt(rgb.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][k], 0) < 100;
  }

  async function office(z, root, { count, leftOut, no }) {
    const deck = await z.read(root);
    const rels = await z.relations(root);
    const list = (deck.at("sldIdLst")?.all("sldId") ?? []).map(s => rels.get(s.attrs["r:id"])?.to).filter(Boolean);
    if (!list.length) throw no("There is no slide in this presentation.");
    const seen = { picture: 0, table: 0, chart: 0 };
    const cells = [];
    const once = new Map(); // a layout's address → it
    const layoutOf = async to => once.get(to) ?? once.set(to, await z.read(to ?? "")).get(to);
    let hidden = 0;
    for (const [i, path] of list.entries()) {
      const slide = await z.read(path);
      if (!slide) continue;
      const own = [...(await z.relations(path)).values()];
      const to = type => own.find(r => r.type === type)?.to;
      const s = slideOf(slide, await layoutOf(to("slideLayout")), seen);
      if (slide.attrs.show === "0") hidden++;
      const page = to("notesSlide") ? await z.read(to("notesSlide")) : null;
      const notes = [...(page?.deep("sp") ?? [])].filter(x => placeOf(x)?.type === "body").flatMap(x => lines(x.at("txBody"))).join("\n").trim();
      const put = (field, v) => v && cells.push([`s:p${i + 1}:${field}`, v.slice(0, 12_000)]);
      put("pos", String(i + 1));
      put("layout", s.layout);
      put("title", s.title);
      put("body", s.body);
      put("notes", notes);
    }
    const master = [...rels.values()].find(r => r.type === "slideMaster")?.to;
    const theme = master && [...(await z.relations(master)).values()].find(r => r.type === "theme")?.to;
    if (darkOf(master && (await z.read(master)), theme && (await z.read(theme)))) cells.push(["deck:theme", "dark"]);
    return {
      cells,
      size: count(list.length, "slide"),
      told: [
        ...leftOut([[seen.picture, "picture"], [seen.chart, "chart or drawing", "charts or drawings"], [z.many(/^ppt\/media\/.*\.(mp4|mov|m4a|mp3|wav|avi|wmv)$/i), "film or sound", "films or sounds"]]),
        ...(seen.table ? [`${seen.table === 1 ? "The table is" : `${seen.table} tables are`} lines of text now.`] : []),
        ...(hidden ? [`${count(hidden, "hidden slide")} ${hidden === 1 ? "is" : "are"} shown with the others.`] : []),
        "Colours, fonts and places are this app’s own.",
      ],
    };
  }
  const plain = (_, __, { no }) => {
    throw no("This is not a presentation. It opens PowerPoint (.pptx).");
  };
  return { office, plain };
}
