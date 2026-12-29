// BUILDER TREE, a part of `builder-editor`: WHAT CAN BE DONE to the things in a site — add one, move, copy, remove, land
// what was dragged. Each goes through `change` (one step of undo).
export const start = async ctx => {
  const [B, kit] = await Promise.all(["site-build", "site-kit"].map(n => ctx.require(n)));
  const { N, HOLDS, count } = B;
  return our => {
    const { find, node, page, change, val, free, at } = our;
    const copyOf = n => JSON.parse(JSON.stringify(n));
    // A COPY with numbers of its own.
    // (`still`: it stays of what it is of on the layout.)
    function fresh(n, still = false) {
      const c = copyOf(n);
      const go = x => (still || delete x.base, (x.id = "n" + count.next++), x.kids?.forEach(go));
      go(c);
      return c;
    }
    function takeOut(id) {
      const f = find(id);
      return f?.parent ? f.parent.kids.splice(f.parent.kids.indexOf(f.n), 1)[0] : null;
    }
    // IN A FREE BOX a thing has a place of its own: where it was let go, else near the top.
    function placed(n, to, point) {
      const el = at(to.id)?.getBoundingClientRect();
      if (point && el) {
        n.s.left = `${(((point.x - el.left) / el.width) * 100).toFixed(1)}%`;
        n.s.top = `${Math.round((point.y - el.top) / our.zoom)}px`;
      } else {
        n.s.left ??= "6%";
        n.s.top ??= "60px";
      }
      if (["image", "text"].includes(n.type) && (!n.s.width || n.s.width === "100%")) n.s.width = "40%";
    }
    // A SECTION goes on the page itself; anything else goes in something that holds. (`stood`: it was on the page itself.)
    function put(n, to, i, point, stood = false) {
      if (our.isRoot(to) && !stood && !["section", "part", "slot"].includes(n.type) && !n.base) n = N("section", { layout: "stack", ...kit.pad(40) }, {}, [n]);
      if (to.s?.layout === "free" && our.bp !== "p") placed(n, to, point);
      else for (const k of ["left", "top", "z-index"]) delete n.s[k];
      to.kids.splice(i ?? to.kids.length, 0, n);
      return n;
    }
    // WHERE A SECTION GOES: after the one that holds what is chosen; else the last of the page's own (on the master or a
    // layout: above the place of the pages' own).
    function spot(f) {
      let g = f;
      while (g?.parent && !our.isRoot(g.parent)) g = find(g.parent.id);
      const { kids } = page();
      const slot = our.M.slotOf(page());
      const top = g?.parent ? kids.indexOf(g.n) : -1;
      if (our.M.isMaster(our.site, page())) return top < 0 ? [page(), kids.indexOf(slot)] : [page(), top + 1];
      if (g?.parent && g.parent !== page()) return [g.parent, g.parent.kids.indexOf(g.n) + 1];
      return [slot, top >= 0 && top < kids.indexOf(slot) ? 0 : slot.kids.length];
    }
    function add(n, apart = false) {
      if (page().list) our.cur = our.site.listing;
      change(() => {
        if (typeof n === "function") n = n(); // (one that brings something into the site as it is made)
        const f = our.sel && find(our.sel);
        if (n.type === "section" || !f || f.n.type === "slot" || (apart && our.isRoot(f.parent))) put(n, ...spot(f));
        else if (HOLDS(f.n)) put(n, f.n);
        else if (f.parent) put(n, f.parent, f.parent.kids.indexOf(f.n) + 1);
        else put(n, ...spot(null));
        our.sel = n.id;
      });
      at(our.sel)?.scrollIntoView({ block: "nearest" });
    }
    const make = k => (k[0] === "e" ? kit.ELEMENTS[k.slice(1)][2]() : k[0] === "s" ? kit.SECTIONS[k.slice(1)][2]() : kit.part(k.slice(2)));

    // WHAT WAS DRAGGED, let go at `t` (`builder-canvas` target).
    function land(n, t, e) {
      change(() => {
        // ON A PHONE an order of its own: the computer's stays as it is.
        if (our.bp === "p" && n.id && t.to.kids.includes(n) && t.order) {
          const l = t.order.slice();
          l.splice(t.at, 0, n);
          l.forEach((k, i) => ((k.p ??= {}).order = String(i)));
          return;
        }
        let { i } = t;
        const f = find(n.id);
        const stood = !!f?.parent && our.isRoot(f.parent);
        if (f?.parent) {
          const j = f.parent.kids.indexOf(n);
          f.parent.kids.splice(j, 1);
          if (f.parent === t.to && j < i) i--;
        }
        our.sel = put(n, t.to, i, t.free ? { x: e.clientX, y: e.clientY } : null, stood).id;
      });
    }
    // (What is of the layout is hidden on this page; what pages have changed for themselves is asked about first.)
    function remove(sure = false) {
      const f = our.sel && find(our.sel);
      if (!f?.parent || f.n.type === "slot") return;
      if (our.inherited(f.n)) return our.hideHere(our.sel);
      const names = our.M.isMaster(our.site, page()) ? our.M.touched(our.site, page(), f.n) : [];
      if (names.length && !sure) return our.askDelete(our.nameOf(f.n), names);
      our.root.querySelector(".dlg").close();
      change(() => (takeOut(our.sel), (our.sel = null)));
    }
    function dup() {
      const f = find(our.sel);
      if (!f?.parent || f.n.type === "slot") return;
      change(() => {
        const c = fresh(f.n);
        if (c.s.left) c.s.top = `${parseFloat(c.s.top || 0) + 24}px`;
        f.parent.kids.splice(f.parent.kids.indexOf(f.n) + 1, 0, c);
        our.sel = c.id;
      });
    }
    // HOW THINGS IN A BOX ARE PLACED, changed: made free, each stays where it is seen; made anything else, they fall in line.
    function layOut(n, layout) {
      change(() => {
        if (layout === "free" && n.s.layout !== "free" && our.bp !== "p") {
          const h = at(n.id).getBoundingClientRect();
          for (const k of n.kids) {
            const r = at(k.id)?.getBoundingClientRect();
            if (r) Object.assign(k.s, { left: `${(((r.left - h.left) / h.width) * 100).toFixed(1)}%`, top: `${Math.round((r.top - h.top) / our.zoom)}px`, width: `${((r.width / h.width) * 100).toFixed(1)}%` });
          }
          n.s["min-height"] = `${Math.round(h.height / our.zoom)}px`;
          n.s.layout = "free";
          return;
        }
        if (n.s.layout === "free" && our.bp === "s") for (const k of n.kids) for (const q of ["left", "top"]) delete k.s[q];
        our.own(n).layout = layout;
      });
    }
    // MOVED BY THE KEYS, where it is placed freely.
    function nudge(x, y) {
      const f = find(our.sel);
      if (!free(f)) return;
      change(() => {
        const o = our.own(f.n);
        const w = at(f.parent.id).clientWidth;
        if (x) o.left = `${(parseFloat(val(f.n, "left")) + (x * 100) / w).toFixed(2)}%`;
        if (y) o.top = `${parseFloat(val(f.n, "top")) + y}px`;
      }, `nudge${our.sel}`);
    }
    Object.assign(our, { copyOf, fresh, takeOut, put, add, make, land, remove, dup, layOut, nudge });
  };
};
