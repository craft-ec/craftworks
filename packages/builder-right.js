// BUILDER RIGHT, a part of `builder-editor`: WHAT IS CHOSEN — how it looks (Style) and what it says (Content), with the way
// down to it above; nothing chosen, the style of the page or of the whole site. Drawn from the site as it is; what is
// written in a field goes through `change`.
export const start = async ctx => {
  const [B, kit] = await Promise.all(["site-build", "site-kit"].map(n => ctx.require(n)));
  const { esc, HOLDS, lists, safe } = B;
  const { FONTS, STYLES, family } = kit;
  const SIDES = ["top", "right", "bottom", "left"];
  const WORDS = ["text", "button", "menu", "question", "table", "crumbs", "about", "pages"]; // (what has letters)
  const UNITLESS = /^(opacity|line-height|font-weight|z-index|cols|span|rowspan|order|rotate|translate)$/;
  const option = (value, name, on) => `<option value="${esc(value)}"${on ? " selected" : ""}>${esc(name)}</option>`;
  const options = (list, now) => list.map(([v, t]) => option(v, t, v === (now ?? ""))).join("");
  const bare = v => String(v).replace(/px$/, "");
  return our => {
    const { $, page, find, node, design, styled, partOf, nameOf, own, val, free, change, setStyle, NAMES } = our;

    // ── ONE FIELD of each kind ──
    const f = (label, control, id = null) => `<div class="f">${id ? `<label for="${id}">${label}</label>` : `<span>${label}</span>`}${control}</div>`;
    const num = (k, l, n, ph = "") => `<div class="f${k in (own(n) ?? {}) && (our.bp !== "s" || our.hovering) ? " set" : ""}"><label class="scrub" data-scrub="${k}" for="i-${k}">${l}</label><input id="i-${k}" data-k="${k}" value="${esc(bare(val(n, k)))}" placeholder="${ph || "auto"}"></div>`;
    const sel = (k, l, n, o) => f(l, `<select id="i-${k}" data-k="${k}">${options(o, val(n, k))}</select>`, `i-${k}`);
    function col(k, l, n) {
      const now = val(n, k);
      const own_ = our.site.colors.map(c => `<button data-sw="${k}" data-v="var(--c-${c.id})" aria-pressed="${now === `var(--c-${c.id})`}" aria-label="${l}: ${esc(c.name)}" style="background:${safe(c.v)}"></button>`).join("");
      return f(l, `<span class="sw">${own_}<input type="color" data-k="${k}" aria-label="${l}: another" value="${/^#[0-9a-f]{6}$/i.test(now) ? now : "#888888"}"><button class="none" data-sw="${k}" data-v="" aria-label="${l}: none">✕</button></span>`);
    }
    const four = (k, l, n) => `<div class="f" style="align-items:start"><span style="padding-top:7px">${l}</span><div class="four">${SIDES.map(s => `<input data-k="${k}-${s}" aria-label="${l} ${s}" value="${esc(bare(val(n, `${k}-${s}`)))}" placeholder="0">`).join("")}${SIDES.map(s => `<small>${s}</small>`).join("")}</div></div>`;
    const fonts = now => [...FONTS, ...our.site.files.map(x => [x.name, `"${x.name}", sans-serif`])].map(([name, v]) => option(v, name, v === now)).join("");
    const seg = (key, list, now) => `<div class="seg" style="margin-bottom:8px">${list.map(([v, t]) => `<button data-${key}="${v}" aria-pressed="${now === v}">${t}</button>`).join("")}</div>`;
    const field = (k, l, control) => f(l, control, `x-${k}`);

    // ── NOTHING CHOSEN: the whole site, or the page ──
    function siteStyle() {
      const { site } = our;
      const colors = site.colors.map((c, i) => f(esc(c.name), `<span class="sw"><input type="color" id="c${i}" data-color="${i}" value="${esc(c.v)}"></span>`, `c${i}`)).join("");
      const font = (k, l) => f(l, `<select id="f${k}" data-font="${k}">${fonts(site.fonts[k])}</select>`, `f${k}`);
      return `<h2>Style of the whole site</h2><h3>Colours</h3>${colors}<button data-do="newcolor">Add a colour</button><p class="note">Change one here and it changes everywhere.</p><h3>Fonts</h3>${font("title", "Titles")}${font("text", "Text")}<input type="file" id="ff" accept=".woff2,.woff,.ttf,.otf" tabindex="-1"><button data-do="fontfile">Add a font file…</button><h3>Own CSS for the whole site</h3><textarea id="scss" class="code" rows="6" spellcheck="false" placeholder=".button { text-transform: uppercase }" aria-label="Own CSS for the whole site">${esc(site.css)}</textarea>`;
    }
    function pageStyle() {
      const g = design();
      const all = g === our.site.master ? '<p class="note">Every layout and every page starts from this.</p>' : our.site.layouts.includes(g) ? '<p class="note">Every page with this layout starts from this.</p>' : "";
      return `<h2>Style of ${all ? esc(g.name) : "this page"}</h2>${all}<h3>Colour</h3>${col("background-color", "Behind", g)}${col("color2", "Fades into", g)}${col("color", "Letters", g)}<h3>Own CSS for ${!all ? "this page" : g.id === "master" ? "every page" : "pages with this layout"}</h3><textarea id="pcss" class="code" rows="5" spellcheck="false" placeholder=".button { border-radius: 0 }" aria-label="Own CSS for this page">${esc(g.css)}</textarea><p class="note">Press anything on the page to style it. Press twice to change its words.</p><p class="note">Drag to move. Pull the round handles to resize. Delete removes, Ctrl or ⌘ Z takes back, Ctrl or ⌘ D copies.</p>`;
    }

    // ── CONTENT: what a thing says, by its type ──
    const area = (k, v, rows, label) => `<textarea rows="${rows}" id="x-${k}" data-field="${k}" aria-label="${label}">${esc(v)}</textarea>`;
    function goesTo(n) {
      const inside = our.site.pages.some(q => `page:${q.id}` === n.href);
      const list = our.site.pages.map(q => [`page:${q.id}`, q.name]);
      const to = `<select id="x-to" data-field="href">${list.map(([v, t]) => option(v, t, n.href === v)).join("")}${option("https://", "An address", !inside)}</select>`;
      return `${field("to", "Goes to", to)}${inside ? "" : field("href", "Address", `<input id="x-href" data-field="href" value="${esc(n.href)}" placeholder="https://">`)}`;
    }
    const itemOver = n => {
      for (let x = find(n.id); x; x = x.parent && find(x.parent.id)) if (x.n.item) return x.n;
      return null;
    };
    const CONTENT = {
      text: n => `<h3>Words</h3>${area("text", n.text, 4, "Words")}<p class="note">**bold**, *italic*, [words](https://address)</p>${field("tag", "Kind", `<select id="x-tag" data-field="tag">${options([["h1", "Page title"], ["h2", "Heading"], ["h3", "Small heading"], ["p", "Text"]], n.tag)}</select>`)}`,
      button: n => `<h3>Words</h3>${area("text", n.text, 2, "Words")}${goesTo(n)}`,
      question: n => `<h3>Question</h3>${area("q", n.q, 2, "Question")}<h3>Answer</h3>${area("text", n.text, 4, "Answer")}`,
      image(n) {
        const all = Object.entries(our.site.media).map(([k, v]) => `<button class="pic" data-src="${k}" aria-label="Use this picture" aria-pressed="${k === n.src}" style="background-image:url(${esc(v)})"></button>`).join("");
        return `<h3>Picture</h3><input type="file" id="pf" accept="image/*" tabindex="-1"><div class="acts"><button data-do="picfile">From this device…</button><button data-do="insertpic">From Craftworks…</button></div><div class="sw" style="margin:8px 0">${all}</div>${field("alt", "It shows", `<input id="x-alt" data-field="alt" value="${esc(n.alt)}" placeholder="For people who can’t see it">`)}`;
      },
      table(n) {
        const sheet = n.from === "cells" && itemOver(n);
        if (sheet) return `<h3>Table</h3>${field("range", "Cells", `<input id="x-range" value="${esc(n.range ?? "")}" placeholder="All, or A1:C4">`)}`;
        return `<h3>Table</h3><textarea rows="6" id="x-rows" aria-label="Rows, with | between cells">${esc(n.rows.map(r => r.join(" | ")).join("\n"))}</textarea><p class="note">One row a line, | between cells.</p>`;
      },
      crumbs: () => '<h3>Breadcrumb</h3><p class="note">It fills itself in from where the page is.</p>',
      about: () => '<h3>Tags of the page</h3><p class="note">The page’s own category and tags, each a link to its list.</p>',
      menu: () => '<h3>Menu</h3><p class="note">It fills itself in from the pages. Leave one out on the Page tab.</p>',
      pages(n) {
        const own_ = page().list || our.site.layouts.includes(page()) ? "Those under the page, or what the list is of" : "Those under this page";
        return `<h3>Page list</h3>${field("of", "Which pages", `<select id="x-of" data-field="of">${options([["", own_], ["all", "All pages"], ...lists(our.site).map(l => [l.id, l.name])], n.of)}</select>`)}`;
      },
    };
    function content(n) {
      const item = n.item && `<h3>From Craftworks</h3>${n.item.ref === "newest" ? '<p class="note">Filled in anew each time you publish.</p>' : `${seg("show", [["", "In full"], ["card", "As a card"]], n.item.card ? "card" : "")}${our.stale.has(n.item.ref) ? '<p class="note new">It has changed in Craftworks since you put it here. <button data-do="fresh">Update it</button></p>' : ""}`}`;
      const hidden = k => val(k, "hide") === "yes";
      const kids = n.kids?.length ? `<h3>What is in it</h3>${n.kids.map(k => `<div class="pair"><button class="row" data-layer="${k.id}"><span style="${hidden(k) ? "opacity:.5;text-decoration:line-through" : ""}">${esc(nameOf(k))}</span></button><button data-hide="${k.id}">${hidden(k) ? "Show" : "Hide"}</button></div>`).join("")}` : "";
      return `${item || ""}${kids}${CONTENT[n.type]?.(n) ?? ""}`;
    }

    // ── STYLE ──
    const OF_TYPE = {
      image: n => `<h3>Picture</h3>${sel("object-fit", "Fit", n, [["", "Fill the frame"], ["contain", "Show all of it"]])}`,
      table: n => `<h3>Table</h3>${num("--cell", "Cell space", n, "10px 14px")}${col("--line", "Lines", n)}${num("--rule", "Line width", n, "1px")}${col("--stripe", "Every other row", n)}`,
      crumbs: n => `<h3>Breadcrumb</h3>${sel("--sep", "Between", n, [["", "/"], ['"›"', "›"], ['"→"', "→"], ['"·"', "·"]])}`,
      about: n => `<h3>Tags of the page</h3>${col("--chip", "Behind each", n)}`,
      pages: n => `<h3>Page list</h3>${num("cols", "Columns", n, "3")}${num("gap", "Space between", n, "18px")}${col("--chip", "Behind each", n)}`,
      player: n => `<h3>Play button</h3>${col("--play", "Button", n)}${col("--play-ink", "Its mark", n)}`,
    };
    const ENDS = [["flex-start", "Start"], ["center", "Middle"], ["flex-end", "End"]];
    function inside(n) {
      const lay = val(n, "layout");
      const stack = lay === "stack";
      const more = lay === "free" ? (our.bp === "p" ? '<p class="note">On a phone these are stacked. Drag them to change the order.</p>' : "") : `${num("gap", "Space between", n, "0")}${lay === "grid" ? num("cols", "Columns", n, "3") : ""}${sel("align-items", stack ? "Across" : "Up and down", n, [["", "Stretch"], ...ENDS])}${lay === "grid" ? "" : sel("justify-content", stack ? "Up and down" : "Across", n, [["", "Start"], ENDS[1], ENDS[2], ["space-between", "Spread out"]])}${lay === "row" ? sel("flex-wrap", "If it is full", n, [["", "Keep one line"], ["wrap", "Go on below"]]) : ""}`;
      return `<h3>How things inside are placed</h3>${seg("lay", [["stack", "Stacked"], ["row", "Beside"], ["grid", "Grid"], ["free", "Free"]], lay)}${more}`;
    }
    function sizes(n, x) {
      const inGrid = x.parent?.s && val(x.parent, "layout") === "grid";
      return `<h3>Size and place</h3>${free(x) ? num("left", "From the left", n) + num("top", "From the top", n) + num("z-index", "In front", n, "0") : ""}${inGrid ? num("span", "Columns wide", n, "1") + num("rowspan", "Rows high", n, "1") : ""}${num("width", "Width", n)}${num(HOLDS(n) ? "min-height" : "height", "Height", n)}${num("max-width", "At most", n, "none")}${num("rotate", "Turn", n, "0deg")}${sel("hide", "Shown", n, [["", "Yes"], ["yes", "Hidden here"]])}<h3>Space</h3>${four("padding", "Inside", n)}${four("margin", "Outside", n)}`;
    }
    function letters(n) {
      const now = val(n, "font-family");
      const font = f("Font", `<select id="i-font" data-k="font-family">${option("", "As around it", !now)}${option("var(--font-title)", "The site’s title font", now === "var(--font-title)")}${fonts(now)}</select>`, "i-font");
      return `<h3>Letters</h3>${font}${num("font-size", "Size", n)}${sel("font-weight", "Weight", n, [["", "Normal"], ["300", "Light"], ["500", "Medium"], ["600", "Half bold"], ["700", "Bold"], ["800", "Heavy"]])}${num("line-height", "Line height", n, "1.5")}${num("letter-spacing", "Letter space", n, "0")}${sel("text-align", "Line up", n, [["", "Left"], ["center", "Middle"], ["right", "Right"]])}`;
    }
    function edges(n) {
      const appear = field("appear", "When it comes into view", `<select id="x-appear" data-field="appear">${options([["", "Nothing"], ["rise", "Rises"], ["fade", "Fades in"], ["slide", "Slides in"], ["grow", "Grows"]], n.appear)}</select>`);
      return `<h3>Edge and effect</h3>${num("border-radius", "Round corners", n, "0")}${num("border-width", "Border", n, "0")}${col("border-color", "Border colour", n)}${sel("shadow", "Shadow", n, [["", "None"], ["soft", "Soft"], ["strong", "Strong"], ["hard", "Hard"]])}${num("opacity", "See-through", n, "1")}${num("translate", "Shift", n, "0 0")}${appear}<h3>Own CSS for this</h3><textarea id="x-css" class="code" rows="4" data-field="css" spellcheck="false" placeholder="mix-blend-mode: multiply;" aria-label="Own CSS">${esc(n.css)}</textarea>`;
    }
    function style(n, x) {
      const looks = [...STYLES.map(l => [l[0], l[1]]), ...our.site.styles.map(l => [l.name, l.type])].map((l, i) => [...l, i]).filter(l => l[1] === family(n));
      const ready = `<h3>Ready styles</h3><div class="acts">${looks.map(l => `<button data-look="${l[2]}">${esc(l[0])}</button>`).join("")}<button data-do="keeplook">Save this as a style</button></div>`;
      const here = our.bp === "s" ? "" : `<p class="note">What you change now is for the ${our.bp === "p" ? "phone" : "tablet"} only. ${Object.keys(n[our.bp] ?? {}).length ? '<button data-do="clearbp">Undo its own changes</button>' : ""}</p>`;
      const colours = n.type === "image" ? "" : `<h3>Colour</h3>${n.type === "shape" ? "" : col("color", "Letters", n)}${col("background-color", "Behind", n)}${col("color2", "Fades into", n)}`;
      return `${ready}${seg("state", [["", "Normal"], ["h", "Under the pointer"]], our.hovering ? "h" : "")}${here}${OF_TYPE[n.type]?.(n) ?? ""}${HOLDS(n) ? inside(n) : ""}${sizes(n, x)}${WORDS.includes(n.type) ? letters(n) : ""}${colours}${edges(n)}`;
    }

    // THE WAY DOWN to what is chosen: the site, the page, each layer that holds it.
    function way(x) {
      const chain = [];
      for (let y = x; y; y = y.parent && find(y.parent.id)) if (y.n.type && (y.n.type !== "slot" || y === x)) chain.unshift(y.n);
      const steps = [["Site", 'data-tab="site"'], ...(x || our.tab !== "site" ? [[page().name, 'data-tab="page"']] : []), ...chain.map(n => [nameOf(n).split(":")[0], `data-layer="${n.id}"`])];
      return `<nav class="way" aria-label="Where this is">${steps.map(([t, to], i) => (i === steps.length - 1 ? `<b>${esc(t)}</b>` : `<button ${to}>${esc(t)}</button>`)).join("<i>›</i>")}</nav>`;
    }
    function right() {
      const x = our.sel && find(our.sel);
      const n = x?.n;
      const box = $(".right");
      if (!n) return void (box.innerHTML = way(null) + (our.tab === "site" ? siteStyle() : pageStyle()));
      const p = partOf(n);
      if (n.type === "slot") return void (box.innerHTML = `${way(x)}<h2>${esc(nameOf(n))}</h2><p class="note">What is on each page itself goes here. Move this place to put things above or below it.</p>`);
      const from = our.inherited(n);
      const acts = `<div class="acts"><button data-do="copy">Copy</button><button data-do="del">${from ? "Hide here" : "Delete"}</button>${n.type !== "part" && !p ? '<button data-do="part">Make it a part</button>' : ""}${n.type === "part" ? '<button data-do="unpart">Separate it here</button>' : ""}<button data-do="savething">Save as a template…</button></div>`;
      const said = p ? `<p class="note">Inside the part “${esc(p.name)}”: it changes on every page that uses it.</p>` : "";
      const whence = our.fromAbove(n);
      if (n.type === "part") return void (box.innerHTML = `${way(x)}${whence}${acts}${f("Name", `<input id="ptn" value="${esc(our.site.parts[n.ref]?.name)}" maxlength="60">`, "ptn")}<p class="note">Press something in it to change it. It changes wherever it is shown.</p>`);
      const w = content(n);
      const tabs = w ? `<div class="seg big">${[["style", "Style"], ["content", "Content"]].map(([v, t]) => `<button data-side="${v}" aria-pressed="${our.side === v}">${t}</button>`).join("")}</div>` : `<h2>Style of ${NAMES[n.type].toLowerCase()}</h2>`;
      box.innerHTML = `${way(x)}${whence}${acts}${said}${tabs}${w && our.side === "content" ? w : style(n, x)}`;
    }

    // ── WHAT IS WRITTEN THERE ──
    // (Drawn again after each change; the caret and the scroll stay where they were.)
    function keepFocus(fn) {
      const a = document.activeElement;
      const [id, caret, pane] = [a?.id, a?.selectionStart, a?.closest("aside")];
      const scroll = pane?.scrollTop;
      fn();
      if (pane) pane.scrollTop = scroll;
      const b = id && document.getElementById(id);
      if (!b || b === a) return;
      b.focus({ preventScroll: true });
      if (caret != null && b.setSelectionRange) b.setSelectionRange(caret, caret);
    }
    const sized = (k, v) => {
      v = v.trim();
      if (!/^-?[\d.]+$/.test(v)) return v;
      return UNITLESS.test(k) ? (k === "rotate" ? `${v}deg` : v) : `${v}px`;
    };
    function set(k, v) {
      const n = styled();
      setStyle(k, sized(k, v), n);
      if (k === "border-width" && v && !val(n, "border-style")) setStyle("border-style", "solid", n);
    }
    $(".right").addEventListener("input", e => {
      const { dataset: d, value, id, type, tagName } = e.target;
      const n = styled();
      if (d.color) return change(() => (our.site.colors[d.color].v = value), `color${d.color}`, false);
      if (id === "scss") return keepFocus(() => change(() => (our.site.css = value), "scss"));
      if (id === "pcss") return keepFocus(() => change(() => (design().css = value), `pcss${our.cur}`));
      if (id === "ptn") return change(() => (our.site.parts[n.ref].name = value || "Part"), "ptn", false);
      if (type === "color") return d.k && change(() => (own(n)[d.k] = value), `${n.id}${d.k}c`, false);
      if (d.field && tagName !== "SELECT") keepFocus(() => change(() => (n[d.field] = value), n.id + d.field));
    });
    $(".right").addEventListener("change", e => {
      const { dataset: d, value, id, type, tagName, files } = e.target;
      const n = styled();
      if (type === "color") return right();
      if (id === "pf") return our.pictureFile(files[0]);
      if (id === "ff") return our.fontFile(files[0]);
      if (d.font) return change(() => (our.site.fonts[d.font] = value));
      if (id === "x-range") return our.range(n, value);
      if (id === "x-rows") return change(() => (n.rows = (value.trim() || " ").split("\n").map(r => r.split("|").map(c => c.trim()))));
      if (d.k) keepFocus(() => set(d.k, value));
      else if (d.field && tagName === "SELECT") change(() => (n[d.field] = value));
    });
    // A NAME IS PULLED to change its number.
    $(".right").addEventListener("pointerdown", e => {
      const k = e.target.dataset.scrub;
      if (!k || k === "translate") return;
      const m = /^(-?[\d.]+)(.*)$/.exec(val(styled(), k));
      const from = m ? Number(m[1]) : { opacity: 1, "line-height": 1.5 }[k] ?? 0;
      const unit = m ? m[2] : UNITLESS.test(k) ? (k === "rotate" ? "deg" : "") : "px";
      const whole = /cols|span|z-/.test(k);
      const per = k === "opacity" || k === "line-height" ? 0.01 : whole ? 0.05 : unit === "%" ? 0.2 : 1;
      our.drag(e, (_, dx) => {
        const x = from + dx * per;
        setStyle(k, `${whole ? Math.max(k === "z-index" ? -9 : 1, Math.round(x)) : Number(x.toFixed(2))}${unit}`);
      }, () => {});
    });
    Object.assign(our, { right, itemOver, keepFocus });
  };
};
