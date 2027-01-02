// SLIDE LOOK, a module: HOW ONE SLIDE IS DRAWN and how a show is laid out — one place for the editor, the strip at its side,
// the show, the presenter view and the slides window (`slide-deck`, `slide-show`, `slides-window`).

// ONE SLIDE ({ layout, title, body }) in a look ({ bg, fg, accent }), drawn in `doc`. `points`: a content slide's lines as
// a list (false: its text as typed, to edit). On its own: the slides window takes this function as its text.
export function draw(doc, s, look, points = true) {
  const make = (tag, className, text = "") => Object.assign(doc.createElement(tag), { className, textContent: text });
  const layout = ["title", "section", "blank"].includes(s.layout) ? s.layout : "content";
  const box = make("div", `sl ${layout}`);
  for (const [k, v] of [["background", look.bg], ["color", look.fg], ["--accent", look.accent], ["--muted", `${look.fg}b3`]]) box.style.setProperty(k, v);
  if (layout === "blank") return box;
  const list = points && layout === "content";
  const body = make("div", "b", list ? "" : (s.body ?? ""));
  if (list) {
    const ul = doc.createElement("ul");
    ul.append(...String(s.body ?? "").split("\n").filter(Boolean).map(l => make("li", "", l)));
    body.append(ul);
  }
  box.append(make("div", "t", s.title ?? ""));
  if (layout !== "section" || s.body || !points) box.append(body);
  return box;
}

const AT = ":is(.sd, .sd-show, .sd-talk)";
export const CSS = `
    ${AT} .sl { position: relative; width: 100%; height: 100%; box-sizing: border-box; padding: 6% 8%; display: grid; align-content: center; gap: 4%; font-family: inherit; }
    ${AT} .sl.content { align-content: start; }
    ${AT} .sl .t { font-size: 5.2cqi; font-weight: 700; line-height: 1.15; outline: none; min-height: 1.2em; }
    ${AT} .sl.title .t, ${AT} .sl.section .t { text-align: center; font-size: 6.4cqi; }
    ${AT} .sl.section .t { border-bottom: .4cqi solid var(--accent); padding-bottom: 2%; }
    ${AT} .sl .b { font-size: 2.8cqi; line-height: 1.45; outline: none; white-space: pre-wrap; min-height: 1.4em; }
    ${AT} .sl.title .b { text-align: center; color: var(--muted); }
    ${AT} .sl.content .b { padding-left: 1.2em; }
    ${AT} .sl .b ul { margin: 0; padding-left: 1em; }
    ${AT} .sl [data-empty]:empty::before { content: attr(data-empty); opacity: .45; }
    .sd-show { position: fixed; inset: 0; z-index: 1000; background: #000; display: grid; place-items: center; }
    .sd-show .stage { width: min(100vw, calc(100vh * 16 / 9)); aspect-ratio: 16 / 9; container-type: inline-size; overflow: hidden; }
    .sd-show .hint { position: fixed; bottom: 10px; right: 14px; color: #888; font-size: 12px; }`;
