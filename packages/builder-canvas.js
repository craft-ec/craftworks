// BUILDER CANVAS, a part of `builder-editor`: THE POINTER AND THE KEYS on the page itself — what is under it, dragging a
// thing to where it would land, lining up, resizing by the round handles, writing words where they stand.
export const start = async ctx => {
  const B = await ctx.require("site-build");
  const { HOLDS, esc } = B;
  return our => {
    const { $, shadow, page, find, node, partOf, nameOf, own, val, free, change, draw, at, select, viewing, land, gone } = our;
    const rect = el => {
      const [r, o] = [el.getBoundingClientRect(), $(".wrap").getBoundingClientRect()];
      return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
    };
    const place = (cls, r) => `<div class="${cls}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></div>`;
    // OVER THE PAGE: what is chosen, its handles, what is under the pointer, the lines it keeps to.
    function over() {
      const o = [];
      const [el, n] = [our.sel && at(our.sel), node()];
      if (our.hov && our.hov !== our.sel && at(our.hov)) o.push(place("hov", rect(at(our.hov))));
      if (el && n) {
        const r = rect(el);
        o.push(place("sel", r), `<div class="tag${r.y < 24 ? " in" : ""}" style="left:${Math.max(0, r.x)}px;top:${r.y < 24 && r.h < 90 ? r.y + r.h + 16 : r.y}px">${esc(nameOf(n))}</div>`);
        const handles = [["e", 1, 0.5, "ew"], ["s", 0.5, 1, "ns"], ["se", 1, 1, "nwse"], ...(free(find(our.sel)) ? [["w", 0, 0.5, "ew"]] : [])];
        const out = d => (d < 40 ? 8 : 0); // (beside what is small, not over it)
        if (!our.writing && !["part", "slot"].includes(n.type)) for (const [k, x, y, c] of handles) o.push(`<div class="hd" data-h="${k}" style="left:${r.x + r.w * x + (x === 0.5 ? 0 : (x ? 1 : -1) * out(Math.min(r.w, r.h)))}px;top:${r.y + r.h * y + (y === 1 ? out(r.h) : 0)}px;cursor:${c}-resize"></div>`);
      }
      for (const g of our.guides) o.push(place("guide", g));
      if (our.dropLine) o.push(place("line", our.dropLine));
      $(".over").innerHTML = o.join("");
    }

    // ── WHERE A THING WOULD LAND ──
    // The box under the pointer that would hold it. (Near a box's edge it goes beside the box, not in it.)
    function holder(x, y, moving, inside) {
      let skipped = false;
      if (["section", "part", "slot"].includes(moving?.type)) return page();
      for (const e of shadow.elementsFromPoint(x, y).filter(q => q.dataset?.id && !inside(q.dataset.id))) {
        const n = find(e.dataset.id)?.n;
        if (!n || !HOLDS(n)) continue;
        const q = e.getBoundingClientRect();
        const edge = Math.min(22, q.width / 5, q.height / 5);
        if (skipped || n.type !== "box" || Math.min(x - q.left, q.right - x, y - q.top, q.bottom - y) >= edge) return n;
        skipped = true;
      }
      return page();
    }
    // WHAT STANDS ON THE PAGE ITSELF, from the top: what is of the layout, and the page's own in its place among it.
    const stood = () => page().kids.flatMap((k, i) => (k.type === "slot" && k.kids.length ? k.kids.map((q, j) => ({ i: j, k: q, holder: k })) : [{ i, k, holder: page() }]));
    // Beside one of them: the page's own goes in the page's own place wherever that is the neighbour.
    function beside_({ i, k, holder: h }, after) {
      const own = !our.M.isMaster(our.site, page());
      if (own && k.type === "slot") return { to: k, i: 0 };
      const next = own && h === page() ? page().kids[i + (after ? 1 : -1)] : null;
      return next?.type === "slot" ? { to: next, i: after ? 0 : next.kids.length } : { to: h, i: i + (after ? 1 : 0) };
    }
    function target(x, y, moving) {
      const inside = id => !!moving?.id && (id === moving.id || !!find(id, moving));
      const to = holder(x, y, moving, inside);
      const root = to === page();
      const box = root ? shadow.querySelector(".root") : at(to.id);
      const dir = root || (our.bp === "p" && to.s.layout === "free") ? "stack" : val(to, "layout");
      if (dir === "free") return { to, i: to.kids.length, free: true };
      const kids = (root ? stood() : to.kids.map((k, i) => ({ i, k }))).map(k => ({ ...k, r: at(k.k.id)?.getBoundingClientRect() })).filter(k => k.r?.width && !inside(k.k.id)).sort((a, b) => (our.bp === "p" ? a.r.top - b.r.top : a.i - b.i));
      const row = kids.length < 2 || kids.some((k, i) => i && Math.abs(k.r.top - kids[0].r.top) < 5);
      const beside = dir === "row" ? row : dir === "grid" && Number(val(to, "cols") || 3) > 1 && !(our.bp === "p" && !to.p?.cols);
      const far = ({ r }) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      const best = kids.reduce((a, k) => (a && far(a) <= far(k) ? a : k), null);
      const o = $(".wrap").getBoundingClientRect();
      if (!best) {
        const b = box.getBoundingClientRect();
        return { to, i: 0, order: [], at: 0, line: { x: b.left - o.left + 8, y: b.top - o.top + 10, w: Math.max(20, b.width - 16), h: 4 } };
      }
      const { r } = best;
      const after = beside ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
      const line = beside ? { x: (after ? r.right : r.left) - o.left - 2, y: r.top - o.top, w: 4, h: r.height } : { x: r.left - o.left, y: (after ? r.bottom : r.top) - o.top - 2, w: r.width, h: 4 };
      if (root) return { ...beside_(best, after), order: [], at: 0, line };
      return { to, i: best.i + (after ? 1 : 0), order: kids.map(k => k.k), at: kids.indexOf(best) + (after ? 1 : 0), line };
    }

    // ── CHOOSING AND DRAGGING ──
    const hit = e => shadow.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset?.id)?.dataset.id ?? null;
    // (A part is chosen whole first; once it, or something in it, is chosen, what is under the pointer in it is.)
    function pick(id) {
      const n = id && find(id)?.n;
      const p = n && partOf(n);
      if (!p) return id;
      const whole = [...shadow.querySelectorAll(".part")].find(x => x.querySelector(`[data-id="${id}"]`))?.dataset.id;
      const s = node();
      return s && (s.id === whole || partOf(s) === p) ? id : (whole ?? id);
    }
    // ONE DRAG: `move` from the fifth pixel on, `end(dragged)` when let go.
    function drag(e, move, end) {
      const [id, x0, y0] = [e.pointerId, e.clientX, e.clientY];
      const over_ = new AbortController();
      let on = false;
      const m = v => {
        if (v.pointerId !== id || (!on && Math.hypot(v.clientX - x0, v.clientY - y0) < 5)) return;
        on = true;
        v.preventDefault();
        move(v, v.clientX - x0, v.clientY - y0);
      };
      const u = v => {
        if (v.pointerId !== id) return;
        over_.abort();
        end(on && v.type !== "pointercancel", v);
      };
      const how = { signal: over_.signal, passive: false };
      addEventListener("pointermove", m, how), addEventListener("pointerup", u, how), addEventListener("pointercancel", u, how);
    }
    // WHAT IS DRAGGED, named beside the pointer; the page goes on under it near its edges.
    let ghost = null;
    function showGhost(e, text) {
      if (!ghost) our.root.append((ghost = Object.assign(document.createElement("div"), { className: "ghost" })));
      ghost.textContent = text;
      Object.assign(ghost.style, { left: `${e.clientX + 14}px`, top: `${e.clientY + 12}px` });
      const s = $(".stage").getBoundingClientRect();
      if (e.clientY > s.bottom - 40) $(".stage").scrollTop += 14;
      else if (e.clientY < s.top + 40) $(".stage").scrollTop -= 14;
    }
    function endGhost() {
      ghost?.remove();
      ghost = our.dropLine = null;
      our.guides = [];
      over();
    }
    // IT LINES UP BY ITSELF: with what holds it and what is beside it, within 6 px.
    function snap(r, el, box) {
      const [o, hb] = [$(".wrap").getBoundingClientRect(), box.getBoundingClientRect()];
      const [xs, ys] = [[hb.left + hb.width / 2], [hb.top + hb.height / 2]];
      for (const k of box.children) {
        if (k === el || !k.dataset.id) continue;
        const b = k.getBoundingClientRect();
        xs.push(b.left, b.left + b.width / 2, b.right);
        ys.push(b.top, b.top + b.height / 2, b.bottom);
      }
      const near = (list, points) => list.flatMap(a => points.map(p => ({ d: a - p, a }))).filter(q => Math.abs(q.d) < 6).sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0];
      const x = near(xs, [r.x, r.x + r.w / 2, r.x + r.w]);
      const y = near(ys, [r.y, r.y + r.h / 2, r.y + r.h]);
      our.guides = [...(x ? [{ x: x.a - o.left, y: hb.top - o.top, w: 1, h: hb.height }] : []), ...(y ? [{ x: hb.left - o.left, y: y.a - o.top, w: hb.width, h: 1 }] : [])];
      return { dx: x?.d ?? 0, dy: y?.d ?? 0 };
    }
    // A thing placed freely follows the pointer: its new place.
    function moved(e, dx, dy, f, el, r0) {
      const box = at(f.parent.id);
      const hb = box.getBoundingClientRect();
      if (e.altKey) our.guides = [];
      const s = e.altKey ? { dx: 0, dy: 0 } : snap({ x: r0.left + dx, y: r0.top + dy, w: r0.width, h: r0.height }, el, box);
      const to = { left: `${(((r0.left + dx + s.dx - hb.left) / hb.width) * 100).toFixed(2)}%`, top: `${Math.round((r0.top + dy + s.dy - hb.top) / our.zoom)}px` };
      Object.assign(el.style, to);
      over();
      return to;
    }
    $(".canvas").addEventListener("pointerdown", e => {
      if (viewing() || our.writing || e.button) return;
      if (page().list) (our.cur = our.site.listing), draw(); // (made from a layout: that is what is changed)
      const raw = hit(e);
      const [id, was] = [pick(raw), our.sel];
      const keep = our.sel && raw && node() && find(raw, node()) ? our.sel : id; // (dragging inside what is chosen moves the chosen)
      const f = keep && find(keep);
      const touch = e.pointerType === "touch";
      if (!touch) e.preventDefault();
      document.activeElement?.blur?.();
      if (!f) return select(null);
      const el = at(keep);
      const r0 = el.getBoundingClientRect();
      if (touch && was !== keep) return drag(e, () => {}, on => on || select(id));
      if (touch) $(".stage").style.overflow = "hidden";
      let [t, last] = [null, null];
      drag(e, (v, dx, dy) => {
        if (our.sel !== keep) select(keep);
        if (free(f)) return void (last = moved(v, dx, dy, f, at(keep), r0));
        if (partOf(f.n) && !f.parent) return;
        t = target(v.clientX, v.clientY, f.n);
        our.dropLine = t.line ?? null;
        showGhost(v, nameOf(f.n));
        over();
      }, (on, v) => {
        $(".stage").style.overflow = "";
        endGhost();
        if (!on) select(id);
        else if (last) change(() => Object.assign(own(f.n), last));
        else if (t) land(f.n, t, v);
      });
    });

    // ── RESIZING ──
    // What a handle pulled by (dx, dy) makes of a thing, shown at once.
    function sized(k, g, dx, dy, shift) {
      const { n, el, r, box, grid, columns, full, w0, h0, tall } = g;
      const out = {};
      if (/e|w/.test(k)) {
        const w = Math.max(16, w0 + (k.includes("w") ? -dx : dx) / our.zoom);
        if (grid) {
          out.span = String(Math.max(1, Math.min(columns, Math.round(w / (full / columns)))));
          el.style.gridColumn = `span ${out.span}`;
        } else {
          out.width = /px$/.test(val(n, "width")) && w0 < 260 ? `${Math.round(w)}px` : `${Math.min(100, (w / full) * 100).toFixed(1)}%`;
          el.style.width = out.width;
        }
        if (k === "w") {
          const b = box.getBoundingClientRect();
          out.left = el.style.left = `${(((r.left + dx - b.left) / b.width) * 100).toFixed(2)}%`;
        }
      }
      if (k.includes("s")) {
        out[tall] = `${Math.max(8, Math.round(h0 + dy / our.zoom))}px`;
        el.style[tall === "height" ? "height" : "minHeight"] = out[tall];
        if (shift && !grid && out.width) out.width = el.style.width = `${Math.round((parseFloat(out[tall]) / h0) * w0)}px`;
      }
      return out;
    }
    $(".over").addEventListener("pointerdown", e => {
      const k = e.target.dataset.h;
      if (!k) return;
      e.preventDefault(), e.stopPropagation();
      const f = find(our.sel);
      const el = at(our.sel);
      const box = (f.parent && at(f.parent.id)) || shadow.querySelector(".root");
      const cs = getComputedStyle(box);
      const grid = !!f.parent && cs.display === "grid";
      const inner = f.parent ? box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) : box.clientWidth;
      const g = { n: f.n, el, r: el.getBoundingClientRect(), box, grid, columns: grid ? cs.gridTemplateColumns.split(" ").length : 0, full: free(f) ? box.clientWidth : inner, w0: el.offsetWidth, h0: el.offsetHeight, tall: HOLDS(f.n) ? "min-height" : "height" };
      let out = {};
      drag(e, (v, dx, dy) => ((out = sized(k, g, dx, dy, v.shiftKey)), over()), on => on && change(() => Object.assign(own(f.n), out)));
    });
    $(".canvas").addEventListener("pointermove", e => {
      if (e.buttons || viewing()) return;
      const h = pick(hit(e));
      if (h !== our.hov) (our.hov = h), over();
    });
    $(".canvas").addEventListener("pointerleave", () => ((our.hov = null), over()));
    $(".stage").addEventListener("pointerdown", e => (e.target === $(".stage") || e.target === $(".wrap")) && select(null));

    // ── A CLICK in what is only shown goes nowhere, but a page of the site opens in Preview ──
    $(".canvas").addEventListener("click", e => {
      const path = e.composedPath();
      const a = path.find(x => x.tagName === "A");
      if (a || (!viewing() && path.some(x => x.tagName === "SUMMARY"))) e.preventDefault();
      if (!viewing()) return;
      if (path.some(x => x.tagName === "BUTTON" && x.closest(".player"))) return our.tell("Video and songs play on the published site.");
      const to = a?.getAttribute("href") ?? "";
      if (to.startsWith("#") && B.everyPage(our.site).some(p => p.id === to.slice(1))) {
        (our.cur = to.slice(1)), (our.sel = null);
        draw();
        $(".stage").scrollTop = 0;
      } else if (a) our.tell("On the published site this opens in a tab of its own.");
    });
    // THE WORDS, changed where they stand.
    function write(id) {
      const f = id && find(id);
      if (!f || !["text", "button"].includes(f.n.type) || viewing()) return;
      select(id);
      const el = at(id);
      our.writing = true;
      over();
      el.textContent = f.n.text;
      el.contentEditable = "true";
      el.focus();
      el.addEventListener("paste", e => (e.preventDefault(), document.execCommand("insertText", false, e.clipboardData.getData("text/plain"))));
      el.addEventListener("keydown", e => (e.stopPropagation(), e.key === "Escape" && el.blur()));
      el.addEventListener("blur", () => {
        our.writing = false;
        const text = el.innerText.replace(/\n$/, "");
        const n = find(id)?.n;
        if (n && text !== n.text) change(() => (n.text = text));
        else draw();
      }, { once: true });
    }
    $(".wrap").addEventListener("dblclick", e => !e.composedPath().some(x => x.isContentEditable) && write(e.target.classList.contains("hd") ? our.sel : hit(e)));

    // ── THE KEYS ──
    const up = () => {
      const { parent } = find(our.sel);
      select(parent && !our.isRoot(parent) ? parent.id : null);
    };
    const held = { z: e => our.step(...(e.shiftKey ? [our.future, our.past] : [our.past, our.future])), y: () => our.step(our.future, our.past), d: () => our.sel && our.dup(), c: () => our.sel && (our.clip = JSON.stringify(node())), v: () => our.clip && our.add(our.fresh(JSON.parse(our.clip))) };
    const alone = { delete: () => our.remove(), backspace: () => our.remove(), escape: up, enter: () => write(our.sel) };
    const ARROWS = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    addEventListener("keydown", e => {
      const inField = e.target.closest?.("input, textarea, select, [contenteditable]");
      const k = e.key.toLowerCase();
      const cmd = e.ctrlKey || e.metaKey;
      if (our.writing || $(".dlg").open || viewing() || inField || (k === "enter" && e.target.closest?.("button, a"))) return;
      if (cmd && Object.hasOwn(held, k)) return e.preventDefault(), held[k](e);
      if (cmd || !our.sel) return;
      if (Object.hasOwn(alone, k)) return e.preventDefault(), alone[k]();
      if (Object.hasOwn(ARROWS, k) && free(find(our.sel))) e.preventDefault(), our.nudge(...ARROWS[k].map(d => d * (e.shiftKey ? 10 : 1)));
    }, { signal: gone });
    Object.assign(our, { over, target, drag, showGhost, endGhost });
  };
};
