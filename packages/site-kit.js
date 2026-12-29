// SITE KIT, a service: WHAT CAN BE PUT IN A SITE — elements, whole sections, fonts, ready styles — and the look of a thing,
// taken from one and given to another. Data and small makers of nodes (`site-build`); Builder draws them.
//
//   const kit = await ctx.require("site-kit");
//   kit.ELEMENTS / kit.SECTIONS   // [name, icon's lines | null, () => node]
//   kit.STYLES                    // [name, family, look]
//   kit.emptySite(name)          // a site to begin with
//   kit.lookOf(node)   kit.putLook(node, look)
export async function start(ctx) {
  const [{ N, HOLDS }, M] = await Promise.all(["site-build", "site-master"].map(n => ctx.require(n)));
  const C = { ink: "var(--c-ink)", bg: "var(--c-bg)", main: "var(--c-main)", deep: "var(--c-deep)", pop: "var(--c-pop)" };
  const T = { "font-family": "var(--font-title)", "font-weight": "800", "letter-spacing": "-0.03em" };
  const pad = (y, x = "6%") => ({ "padding-top": y + "px", "padding-bottom": y + "px", "padding-left": x, "padding-right": x });
  const P = (t, s = {}) => N("text", { "font-size": "18px", ...s }, { tag: "p", text: t });
  const H = (t, tag = "h2", s = {}) => N("text", { ...T, "font-size": "42px", ...s }, { tag, text: t });
  const B = (t, to = "", s = {}) => N("button", { "background-color": C.ink, color: C.bg, ...pad(14, "24px"), "border-radius": "10px", "font-weight": "700", ...s }, { text: t, href: to, h: { translate: "0 -3px" } });
  const I = (src, alt, s = {}) => N("image", { width: "100%", height: "300px", "border-radius": "16px", ...s }, { src, alt });
  const card = (a, b, s = {}) => N("box", { layout: "stack", gap: "10px", ...pad(24, "24px"), "background-color": C.bg, color: C.ink, "border-radius": "16px", ...s }, {}, [H(a, "h3", { "font-size": "24px" }), P(b, { "font-size": "16px" })]);
  const three = () => ["One", "Two", "Three"].map(t => card(t, "Say more here."));
  const crumbs = () => N("crumbs", { "font-size": "15px" });
  const about = () => N("about", { "font-size": "15px" });
  const pagesOf = of => N("pages", { layout: "grid", cols: "3", gap: "18px", width: "100%" }, { of });

  // (The page's own name, wherever it is put: a layout has one title for all its pages.)
  const named = (s = {}) => N("text", { ...T, "font-size": "60px", ...s }, { tag: "h1", text: "{name}", from: "listname" });

  const ELEMENTS = [
    ["Title", "M5 5h14M12 5v14", () => H("A title")],
    ["Page name", "M5 6h9M9.5 6v12M16 13h5M16 17h5", () => named()],
    ["Text", "M4 6h16M4 11h16M4 16h10", () => P("Write something here.")],
    ["Picture", "M4 4.5h16v15H4zM4 16l5-5 4.5 4.5 2.5-2.5 4 4M15.5 8.5h.01", () => I("", "")],
    ["Button", "M3 8h18v8H3zM8 12h8", () => B("Button")],
    ["Box", "M4 4h16v16H4z", () => N("box", { layout: "stack", gap: "12px", ...pad(24, "24px"), "background-color": C.main, "border-radius": "16px" }, {}, [])],
    ["Grid", "M4 4h16v16H4zM4 12h16M12 4v16", () => N("box", { layout: "grid", cols: "3", gap: "20px" }, {}, three())],
    ["Shape", "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z", () => N("shape", { width: "140px", height: "140px", "background-color": C.pop, "border-radius": "50%" })],
    ["Line", "M4 12h16", () => N("shape", { width: "100%", height: "2px", "background-color": C.ink })],
    ["Menu", "M4 7h16M4 12h16M4 17h16", () => N("menu", { "font-weight": "600" })],
    ["Question", "M9 9a3 3 0 1 1 4 2.8c-.8.4-1 .9-1 1.7M12 17.5v.3", () => N("question", { ...pad(16, "0px"), "font-size": "18px" }, { q: "A question people ask", text: "The answer." })],
    ["Table", "M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14", () => N("table", { width: "100%", "--line": "#00000022" }, { rows: [["Day", "Open"], ["Monday", "9 to 17"], ["Tuesday", "9 to 17"]] })],
    ["Breadcrumb", "M3 12h4M10 12h4M17 12h4M8 9l1.5 3L8 15M15 9l1.5 3-1.5 3", crumbs],
    ["Tags", "M4 4h8l8 8-8 8-8-8zM8 8h.01", about],
    ["Page list", "M4 5h7v6H4zM13 5h7v6h-7zM4 14h7v5H4zM13 14h7v5h-7z", () => pagesOf("")],
  ];
  const cover = () => [N("box", { layout: "stack", gap: "20px", width: "50%" }, {}, [H("What you do, in one line", "h1", { "font-size": "60px" }), P("Who it is for, and why they should care."), B("Get in touch")]), I("", "", { width: "50%", height: "380px" })];
  const freely = () => [H("Put anything anywhere", "h2", { left: "6%", top: "90px", width: "46%", "font-size": "64px" }), P("Drag it. Pull its corner. It lines up by itself.", { left: "6%", top: "310px", width: "34%" })];
  const gallery = () => [I("", "", { span: "2", rowspan: "2", height: "414px" }), I("", "", { height: "200px" }), I("", "", { height: "200px" }), I("", "", { span: "2", height: "200px" })];
  const asked = q => N("question", { ...pad(16, "0px"), "font-size": "18px", "border-bottom": "1px solid #0003" }, { q, text: "The answer." });
  const SECTIONS = [
    ["Free layout", null, () => N("section", { layout: "free", "min-height": "480px", "background-color": C.main }, {}, freely())],
    ["Cover", null, () => N("section", { layout: "row", gap: "5%", "align-items": "center", ...pad(70) }, {}, cover())],
    ["Text", null, () => N("section", { layout: "stack", gap: "16px", ...pad(60) }, {}, [H("A heading"), P("Tell people more. Use **two stars** for bold and [a link](https://freenet.org) for a link.", { "max-width": "64ch" })])],
    ["Picture grid", null, () => N("section", { layout: "grid", cols: "4", gap: "14px", ...pad(50) }, {}, gallery())],
    ["Cards", null, () => N("section", { layout: "stack", gap: "26px", ...pad(60), "background-color": C.deep, color: C.bg }, {}, [H("What we offer"), N("box", { layout: "grid", cols: "3", gap: "20px" }, {}, three())])],
    ["Questions", null, () => N("section", { layout: "stack", gap: "4px", ...pad(60) }, {}, [H("Questions"), asked("Where are you?"), asked("When are you open?")])],
  ];
  const FONTS = [
    ["Plain", 'Inter, system-ui, "Helvetica Neue", Arial, sans-serif'],
    ["Wide and strong", '"Avenir Next", Futura, "Century Gothic", Inter, sans-serif'],
    ["Book", 'Charter, "Bitstream Charter", Georgia, serif'],
    ["Classic", '"Iowan Old Style", Palatino, "Palatino Linotype", serif'],
    ["Narrow", '"Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", sans-serif'],
    ["Typewriter", 'ui-monospace, Menlo, Consolas, "Courier New", monospace'],
  ];

  // ── READY STYLES, and one's own: a look for a thing and, by place, for everything in it ──
  const box = (padding, bg, color, border, radius, shadow) => ({ s: { padding, "background-color": bg, ...(color ? { color } : {}), border, "border-radius": radius, shadow } });
  const press = (padding, bg, color, border, radius) => ({ s: { padding, "background-color": bg, color, border, "border-radius": radius, "text-decoration": "none" } });
  const lines = (line, stripe, rule, cell, more = {}) => ({ s: { "--line": line, "--stripe": stripe, "--rule": rule, "--cell": cell, ...more } });
  const STYLES = [
    ["Plain", "box", box("0", "transparent", null, "0", "0", "none")],
    ["Card", "box", box("24px", C.bg, C.ink, "1px solid #00000022", "18px", "soft")],
    ["Night", "box", box("28px", C.ink, C.bg, "0", "18px", "none")],
    ["Poster", "box", box("28px", C.main, C.ink, "3px solid var(--c-ink)", "0", "hard")],
    ["Solid", "button", press("13px 22px", C.ink, C.bg, "0", "10px")],
    ["Outline", "button", press("11px 20px", "transparent", "inherit", "2px solid currentColor", "10px")],
    ["Pill", "button", press("13px 28px", C.pop, "#ffffff", "0", "99px")],
    ["Lines", "table", lines("#00000022", "transparent", "1px", "10px 14px")],
    ["Stripes", "table", lines("transparent", "#0000000f", "0px", "12px 16px")],
    ["Big", "table", lines("currentColor", "transparent", "2px", "18px 6px", { "font-size": "22px", "font-weight": "600" })],
    ["Wide", "player", { s: { height: "420px", "border-radius": "0" } }],
    ["Round", "player", { s: { height: "300px", "border-radius": "28px" } }],
  ];
  const family = n => (n.type === "section" ? "box" : n.type);
  // (Where a thing is, and whether it shows, is not its look.)
  const PLACE = new Set(["left", "top", "z-index", "order", "span", "rowspan", "hide"]);
  const STATES = ["s", "t", "p", "h"];
  const lookOf = n => ({
    ...Object.fromEntries(STATES.filter(k => n[k]).map(k => [k, Object.fromEntries(Object.entries(n[k]).filter(([q]) => !PLACE.has(q)))])),
    ...(n.css ? { css: n.css } : {}),
    ...(n.kids ? { kids: n.kids.map(k => [family(k), lookOf(k)]) } : {}),
  });
  function putLook(n, l) {
    for (const k of STATES) if (l[k]) n[k] = { ...n[k], ...l[k] };
    if (l.css != null) n.css = l.css;
    l.kids?.forEach(([f, x], i) => n.kids?.[i] && family(n.kids[i]) === f && putLook(n.kids[i], x));
  }

  // ── A SITE BEGUN with nothing in it: a master with two bars, four layouts from it, and one page ──
  const COLORS = [["ink", "Text", "#1b1c1f"], ["bg", "Page", "#ffffff"], ["main", "Main", "#e9e4d4"], ["deep", "Deep", "#2f4858"], ["pop", "Accent", "#c8553d"]];
  const part = ref => N("part", {}, { ref });
  // THE LAYOUTS every site begins with: the master alone; a title and the way back over the page's own; what lists a
  // category or a tag; and nothing but the page's own.
  function layouts(master) {
    const one = (id, name, own = []) => {
      const l = M.begin(master, { id: `layout-${id}`, name });
      l.kids.splice(l.kids.indexOf(M.slotOf(l)), 0, ...own);
      return l;
    };
    const top = (y, ...kids) => N("section", { layout: "stack", gap: "20px", ...pad(60), "padding-bottom": `${y}px` }, {}, kids);
    const blank = one("blank", "Blank");
    for (const k of blank.kids) if (k.type !== "slot") k.s.hide = "yes";
    return [one("standard", "Standard"), one("article", "Article", [top(10, crumbs(), named())]), one("list", "Category list", [top(60, crumbs(), named(), pagesOf(""))]), blank];
  }
  function emptySite(name) {
    const top = N("box", { layout: "row", "justify-content": "space-between", "align-items": "center", ...pad(20) }, { name: "Top bar" }, [N("text", { ...T, "font-size": "22px" }, { tag: "p", text: name }), N("menu", { "font-weight": "600" })]);
    const end = N("box", { layout: "row", "justify-content": "space-between", gap: "20px", "flex-wrap": "wrap", ...pad(30), "background-color": C.ink, color: C.bg }, { name: "Bottom bar" }, [P(name, { "font-size": "16px" })]);
    const start = N("section", { layout: "stack", gap: "20px", ...pad(90) }, {}, [H(name, "h1", { "font-size": "64px" }), P("Press twice on any words to change them.")]);
    const master = { id: "master", name: "Master", s: {}, css: "", kids: [top, N("slot", {}, {}, []), end] };
    const all = layouts(master);
    const home = M.begin(all[0], { id: "home", name: "Home", layout: all[0].id });
    M.slotOf(home).kids.push(start);
    return {
      name, colors: COLORS.map(([id, n, v]) => ({ id, name: n, v })), fonts: { title: FONTS[0][1], text: FONTS[0][1] }, files: [], css: "", media: {}, styles: [], names: {},
      master, layouts: all, listing: "layout-list", parts: {}, pages: [home],
    };
  }
  return { C, T, pad, P, H, B, I, card, crumbs, about, pagesOf, part, layouts, emptySite, ELEMENTS, SECTIONS, FONTS, STYLES, PLACE, HOLDS, family, lookOf, putLook };
}
