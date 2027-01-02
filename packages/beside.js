// BESIDE, a component: the OTHERS editing the document open here (`codoc.here`), for every office app: a mark for each by the document's
// actions, and where each one is: a cursor with their name in a text, their name on a slide's small picture, on a cell (drawn by the
// sheet's own editor: `ed.others`). Each in the colour their mark has everywhere.
//
//   const b = (await ctx.require("beside")).create({ kind, ed })   // `ed`: its editor (`doc-editor`, `sheet-grid`, `slide-deck`)
//   b.el                          // the marks
//   b.at() → "3-9"                // where this person is, as `codoc.here` takes it
//   b.show(list, state)           // the others now; `state`: the document as it was read with them
//   b.moved(pos, del, ins)        // this person's own edit: the others' cursors moved with it, until the next `show`
const MOST = 3; // (marks shown; the others counted)

// A place moved by an edit: as `doc-editor`'s `shifted` moves a mark's ends.
export const movedBy = (at, pos, del, ins) => (at <= pos ? at : at >= pos + del ? at + ins - del : pos);

export async function start(ctx) {
  const [theme, directory] = await Promise.all([ctx.require("theme"), ctx.require("directory")]);
  const h = theme.h;
  const css = document.createElement("style");
  css.textContent = `@layer components {
    .bs { display: inline-flex; align-items: center; }
    .bs:empty { display: none; }
    .bs button { border: 0; background: none; padding: 0; margin-left: -5px; cursor: pointer; border-radius: 50%; line-height: 0; }
    .bs button > span { box-shadow: 0 0 0 2px var(--cw-surface); }
    .bs .more { color: var(--cw-muted); font-size: var(--cw-text-xs); padding-left: 5px; }
    .bs-over { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
    .bs-over .sel { position: absolute; background: var(--of); opacity: .18; }
    .bs-over .car { position: absolute; width: 2px; background: var(--of); }
    .bs-over .car::before { content: ""; position: absolute; top: -3px; left: -2px; width: 6px; height: 6px; background: var(--of); }
    .bs-tag { background: var(--of); color: #fff; font: 600 11px/1.5 system-ui, sans-serif; padding: 0 5px; border-radius: 3px; white-space: nowrap; max-width: 16ch; overflow: hidden; text-overflow: ellipsis; }
    .bs-over .bs-tag { position: absolute; bottom: 100%; left: -2px; animation: bs-tag 5s forwards; }
    .bs-over .low .bs-tag { bottom: auto; top: 100%; }
    .bs-over .left .bs-tag { left: auto; right: -2px; }
    .bs-on { position: absolute; top: 3px; left: 3px; right: 3px; display: flex; flex-wrap: wrap; gap: 2px; pointer-events: none; }
    @keyframes bs-tag { 0%, 80% { opacity: 1; } 100% { opacity: 0; } }
  }`;
  document.head.append(css);

  // (One not known yet, their card still being read, is asked for again a while later.)
  const [names, asked] = [new Map(), new Map()]; // who → their name; who → when it was asked for
  const nameOf = who => {
    if (!names.has(who) && !(performance.now() - asked.get(who) < 5000)) {
      asked.set(who, performance.now());
      ctx.background("beside: a name", directory.name(who).then(n => n && !n.startsWith("#") && names.set(who, n.replace(/#[^#\s]+$/, "").trim())));
    }
    return names.get(who) || "Someone";
  };

  // IN A TEXT: cursors over the page, never in it (what is edited stays what was written).
  function inText(ed) {
    const page = ed.canvas.querySelector(".page");
    const over = h("div", { className: "bs-over", ariaHidden: "true" });
    page.parentElement.style.position = "relative";
    page.parentElement.append(over);
    let [list, text] = [[], ed.value().text]; // (`text`: the document as last read: it opens with it)
    const moved = new Map(); // id → { at, since }: a name shows for a moment after its cursor moved
    const pointOf = pos => {
      const line = [...page.querySelectorAll("[data-start]")].filter(l => Number(l.dataset.start) <= pos).at(-1);
      if (!line) return null;
      let left = pos - Number(line.dataset.start);
      const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let n = w.nextNode(), last = null;
      for (; n && left > n.length; n = w.nextNode()) (left -= n.length), (last = n);
      return n ? [n, left] : last ? [last, last.length] : [line, 0];
    };
    const draw = () => {
      const [o, zoom] = [over.getBoundingClientRect(), over.currentCSSZoom ?? 1];
      const box = r => ({ left: (r.left - o.left) / zoom, top: (r.top - o.top) / zoom, width: r.width / zoom, height: r.height / zoom });
      const px = b => Object.entries(b).map(([k, v]) => `${k}:${v}px`).join(";");
      const out = [];
      for (const x of list) {
        const [a, b] = x.span.map(pointOf);
        if (!a || !b) continue;
        const r = document.createRange();
        r.setStart(...a);
        r.setEnd(...b);
        if (!r.collapsed) for (const q of r.getClientRects()) out.push(h("div", { className: "sel", style: `--of:${x.color};${px(box(q))}` }));
        r.collapse(false);
        // (An empty line has no rectangle of its own: its element's.)
        const q = r.getClientRects()[0] ?? (b[0].nodeType === 1 ? b[0] : b[0].parentElement).getBoundingClientRect();
        const c = box({ left: q.left, top: q.top, width: 0, height: q.height });
        const car = h("div", { className: `car${c.top < 20 ? " low" : ""}${c.left > o.width / zoom - 130 ? " left" : ""}`, style: `--of:${x.color};left:${c.left}px;top:${c.top}px;height:${c.height}px` }, h("span", { className: "bs-tag", textContent: x.name }));
        car.dataset.id = x.id;
        const was = moved.get(x.id);
        const since = was?.at === x.at && was.name === x.name ? was.since : performance.now();
        moved.set(x.id, { at: x.at, name: x.name, since });
        car.firstChild.style.animationDelay = `${since - performance.now()}ms`; // (drawn again, it goes on from where it was)
        out.push(car);
      }
      over.replaceChildren(...out);
    };
    new MutationObserver(() => list.length && draw()).observe(page, { childList: true });
    new ResizeObserver(() => list.length && draw()).observe(page);
    return {
      at: () => ((s => (s ? (s.start === s.end ? `${s.end}` : `${s.start}-${s.end}`) : ""))(ed.at?.())),
      show(others, state) {
        // (The page a moment behind the document, somebody typing in it: places would be another text's.)
        text = state.text ?? text; // (left out of a state where nothing changed)
        if (ed.value().text !== text) return;
        const next = others.filter(x => x.at).map(x => ({ ...x, span: (([a, b = a]) => [Number(a), Number(b)])(x.at.split("-")) }));
        if (JSON.stringify(next) === JSON.stringify(list)) return;
        list = next;
        draw();
      },
      moved(pos, del, ins) {
        for (const x of list) x.span = x.span.map(n => movedBy(n, pos, del, ins));
      },
      go: id => over.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }),
    };
  }

  // IN A PRESENTATION: their names on the small picture of the slide each one is on.
  function inDeck(ed) {
    const strip = ed.canvas.querySelector(".strip");
    let list = [];
    const draw = () => {
      for (const t of strip.querySelectorAll(".thumb")) {
        t.querySelector(".bs-on")?.remove();
        const on = list.filter(x => x.at === t.dataset.id);
        const mini = t.querySelector(".mini");
        if (on.length && mini) (mini.style.position = "relative"), mini.append(h("div", { className: "bs-on" }, ...on.map(x => h("span", { className: "bs-tag", style: `--of:${x.color}`, textContent: x.name }))));
      }
    };
    new MutationObserver(() => list.length && draw()).observe(strip, { childList: true }); // (its slides drawn anew: not what is put on them here)
    return {
      at: () => strip.querySelector(".thumb.on")?.dataset.id ?? "",
      show: others => ((list = others), draw()),
      go: id => strip.querySelector(`.thumb[data-id="${CSS.escape(list.find(x => x.id === id)?.at ?? "")}"]`)?.click(),
    };
  }
  const inSheet = ed => ({ at: () => ed.at?.() ?? "", show: others => ed.others?.(others), go: () => {} });

  function create({ kind, ed }) {
    const el = h("span", { className: "bs" });
    const where = { doc: inText, deck: inDeck, sheet: inSheet }[kind](ed);
    let said = "";
    function marks(all) {
      // (One mark a person, whatever number of devices.)
      const each = [...new Map(all.map(x => [x.who, x])).values()];
      el.replaceChildren(
        ...each.slice(0, MOST).map(x => {
          const title = `${x.name} is editing this too`;
          return h("button", { type: "button", title, ariaLabel: title, onclick: () => where.go(x.id) }, theme.face(x.name, x.who, { size: 26 }));
        }),
        ...(each.length > MOST ? [h("span", { className: "more", textContent: `+${each.length - MOST}`, title: each.slice(MOST).map(x => x.name).join(", ") })] : []),
      );
    }
    return {
      el,
      at: () => where.at(),
      moved: (...edit) => void where.moved?.(...edit),
      show(others, state) {
        const all = others.map(x => {
          const name = nameOf(x.who);
          return { id: x.id, who: x.who, name, at: x.at, color: theme.face(name, x.who).style.getPropertyValue("--of") };
        });
        if (kind === "doc") where.show(all, state);
        const now = JSON.stringify(all);
        if (now === said) return;
        said = now;
        if (kind !== "doc") where.show(all, state);
        marks(all);
      },
    };
  }
  return { create };
}
