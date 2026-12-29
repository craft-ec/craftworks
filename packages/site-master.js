// SITE MASTER, a service: WHAT PAGES SHARE, as in PowerPoint (onlyabrak, 12-29: "a page that is meant for default with its
// own layer. Then in each respective page, they can further refine layer … It should work like powerpoint"). A site has one
// MASTER, and LAYOUTS that start from it (Standard, Article, Blank …); each page has one layout and starts from that.
//   site.master = { id: "master", name, kids, s, css }          one of its kids is the SLOT, where a page's own content goes
//   site.layouts = [{ id: "layout-…", name, kids, s, css }]     site.listing = the id of the layout the category and tag pages have
//   page.layout = the id of its layout
//
// EACH HAS ITS TREE WHOLE: what comes from above is in it as a copy, marked with what it is of (`base`: the id of the node
// one level up). So everything that draws, edits or publishes a page knows only nodes. What a page changed for itself is
// what differs from the level above; when that level changes (`follow`), a copy takes the change over, property by
// property, except where the page has its own: the nearest wins. What is left out below stays out; what is new above comes in.
//
//   const M = await ctx.require("site-master");
//   M.begin(over, more)                  // a layout from the master, a page from a layout: all copied, the slot empty
//   M.follow(site, was)                  // after a change: `was` { master, layouts } before it — layouts, then pages, brought along
//   M.over(site, g)                      // the level above a page or a layout (null: the master)
//   M.slotOf(g)      M.isMaster(g)       // where a page's own content is; whether it is the master or a layout
//   M.changed(node, over)                // whether an inherited node was changed there; M.differs(g, over): anything was
//   M.back(g, over, base)                // one inherited thing as it is above again      M.relay(site, page, id)  another layout
//   M.touched(site, g, node)             // the names of those below that changed this node or something in it
//   M.source(site, g, node)              // where it comes from first: { of: the master or a layout, node }
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const STATES = ["s", "t", "p", "h"];
const OWN = new Set(["id", "base", "kids", ...STATES]); // (not compared as one property)
const copy = x => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const holds = n => !!n.kids && n.type !== "slot";
const slotOf = g => g.kids.find(k => k.type === "slot") ?? null;
const props = (...l) => [...new Set(l.flatMap(o => Object.keys(o ?? {})))];
// A TREE by its nodes' ids: { n, up: its parent's id, kids: ids }.
function byId(tree) {
  const m = new Map([[null, { n: tree, up: null, kids: tree.kids.map(k => k.id) }]]);
  const go = (n, up) => (m.set(n.id, { n, up, kids: holds(n) ? n.kids.map(k => k.id) : [] }), holds(n) && n.kids.forEach(k => go(k, n.id)));
  tree.kids.forEach(k => go(k, null));
  return m;
}
const walk = (n, f) => n.kids?.forEach(k => (f(k, n), walk(k, f)));
// Below, by what each is of (the first: a copy made there is its own).
function copies(g) {
  const m = new Map();
  walk(g, (n, up) => n.base && !m.has(n.base) && m.set(n.base, { n, up }));
  return m;
}
const fieldsOf = n => props(n).filter(k => !OWN.has(k));
const alike = (a, b) => STATES.every(k => props(a[k], b[k]).every(p => (a[k]?.[p] ?? "") === (b[k]?.[p] ?? ""))) && props(...[a, b].map(n => Object.fromEntries(fieldsOf(n).map(k => [k, 1])))).every(k => same(a[k] || null, b[k] || null));
const listIs = (g, kids) => { const l = g.kids.filter(k => k.base).map(k => k.base); return l.length === kids.length && l.every((id, i) => id === kids[i]); };

export async function start(ctx) {
  const { N } = await ctx.require("site-build");
  // ── COPIED from the level above, with ids of its own ──
  const one = n => ({ ...copy({ ...n, kids: undefined }), id: N("box").id, base: n.id });
  function made(n) {
    const c = one(n);
    if (n.kids) c.kids = holds(n) ? n.kids.map(made) : [];
    return c;
  }
  const begin = (over, more = {}) => ({ s: {}, css: "", ...more, kids: over.kids.map(made) });

  // ── ONE NODE takes over what changed above, where it has no value of its own ──
  function take(n, was, now) {
    for (const k of STATES) for (const p of props(was[k], now[k])) {
      if ((n[k]?.[p] ?? "") !== (was[k]?.[p] ?? "")) continue;
      if (now[k]?.[p]) (n[k] ??= {})[p] = now[k][p];
      else if (n[k]) delete n[k][p];
    }
    for (const k of new Set([...fieldsOf(was), ...fieldsOf(now)])) if (same(n[k], was[k])) now[k] === undefined ? delete n[k] : (n[k] = copy(now[k]));
  }
  // (One gone above: what the page put in it stays, in its place.)
  function lift(g, gone) {
    const out = l => l.flatMap(n => {
      if (n.kids) n.kids = out(n.kids);
      return n.base && gone.has(n.base) ? n.kids ?? [] : [n];
    });
    g.kids = out(g.kids);
  }
  const takeOut = (g, n) => walk(g, (k, up) => k === n && up.kids.splice(up.kids.indexOf(n), 1));
  // ONE BOX's things in the order they are in above, each with what the page put after it — or, beside the slot, before it.
  function ordered(list, ids, get) {
    const [before, after] = [new Map(), new Map()];
    let [at, run] = [null, []];
    const put = (m, k) => run.length && (m.set(k, [...(m.get(k) ?? []), ...run]), (run = []));
    for (const n of list) {
      if (!n.base) run.push(n);
      else if (ids.includes(n.base)) n.type === "slot" ? put(before, n.base) : put(after, at), (at = n.base);
    }
    put(after, at);
    return [...(after.get(null) ?? []), ...ids.flatMap(id => [...(before.get(id) ?? []), ...[get(id)].filter(Boolean), ...(after.get(id) ?? [])])];
  }
  // A TREE BROUGHT ALONG from what was above it to what is above it now.
  function bring(g, was, now) {
    const [O, W] = [byId(was), byId(now)];
    const had = copies(g);
    for (const [id, { n }] of had) if (O.has(id) && W.has(id)) take(n, O.get(id).n, W.get(id).n);
    // (Whether the page has a box's things in the order they were in above: then it has none of its own.)
    const asWas = new Map([...W].map(([id]) => [id, O.has(id) && listIs(id === null ? g : { kids: had.get(id)?.n.kids ?? [] }, O.get(id).kids.filter(k => had.has(k)))]));
    lift(g, new Set([...had.keys()].filter(id => !W.has(id))));
    const fresh = id => {
      const { n } = W.get(id);
      const c = one(n);
      had.set(id, { n: c });
      if (n.kids) c.kids = holds(n) ? n.kids.map(k => came(k.id)).filter(Boolean) : [];
      return c;
    };
    // What is new above is made; what the page left out stays out; what moved above comes from where it was.
    const came = id => {
      const n = had.get(id)?.n;
      if (!n) return O.has(id) ? null : fresh(id);
      takeOut(g, n);
      return n;
    };
    for (const [id, { kids }] of W) {
      const box = id === null ? g : had.get(id)?.n;
      if (!box?.kids || box.type === "slot" || !O.has(id)) continue;
      if (asWas.get(id)) {
        const list = box.kids.slice();
        const all = new Map(kids.map(k => [k, came(k)]));
        box.kids = ordered(list, kids, k => all.get(k));
        continue;
      }
      for (const [i, k] of kids.entries()) {
        if (O.has(k) && O.get(k).up === id) continue;
        const n = came(k);
        const before = kids.slice(0, i).findLast(q => box.kids.some(x => x.base === q));
        if (n) box.kids.splice(before ? box.kids.findIndex(x => x.base === before) + 1 : 0, 0, n);
      }
    }
    return g;
  }
  const layoutOf = (site, id) => site.layouts.find(l => l.id === id) ?? site.layouts[0];
  const isMaster = (site, g) => g === site.master || site.layouts.includes(g);
  const over = (site, g) => (g === site.master ? null : site.layouts.includes(g) ? site.master : layoutOf(site, g.layout));
  function follow(site, was) {
    if (!same(was.master, site.master)) for (const l of site.layouts) if (was.layouts.some(x => x.id === l.id)) bring(l, was.master, site.master);
    for (const p of site.pages) {
      const l = layoutOf(site, p.layout);
      const before = was.layouts.find(x => x.id === l.id);
      p.layout = l.id;
      if (before && !same(before, l)) bring(p, before, l);
    }
  }

  // ── WHAT IS A PAGE's OWN ──
  const changed = (n, o) => !!o && (!alike(n, o) || (holds(o) && !listIs(n, o.kids.map(k => k.id))) || (holds(n) && n.kids.some(k => !k.base)));
  function differs(g, o) {
    const at = byId(o);
    if (!listIs(g, o.kids.map(k => k.id)) || g.kids.some(k => !k.base)) return true;
    let yes = false;
    walk({ kids: g.kids.map(k => (k.type === "slot" ? { ...k, kids: [] } : k)) }, n => (yes ||= !at.has(n.base) || changed(n, at.get(n.base)?.n)));
    return yes;
  }
  // ONE THING as it is above, in its place there.
  function back(g, o, base) {
    const O = byId(o);
    const { n, up } = O.get(base);
    const inIt = new Set([base]);
    walk(n, k => inIt.add(k.id));
    const old = [];
    walk(g, k => k.base && inIt.has(k.base) && old.push(k));
    old.forEach(k => takeOut(g, k));
    const box = up === null ? g : copies(g).get(up)?.n ?? g;
    const beside = O.get(up).kids;
    const before = beside.slice(0, beside.indexOf(base)).findLast(q => box.kids.some(x => x.base === q));
    const c = made(n);
    box.kids.splice(before ? box.kids.findIndex(x => x.base === before) + 1 : 0, 0, c);
    return c;
  }
  // ANOTHER LAYOUT for a page: what both have from the master stays as the page has it; its own content goes in the new slot.
  function relay(site, page, id) {
    const [from, to] = [layoutOf(site, page.layout), layoutOf(site, id)];
    const twin = new Map();
    walk(to, n => n.base && twin.set(n.base, n.id));
    const was = copy(from);
    const other = new Map();
    walk(was, n => {
      const t = n.base && twin.get(n.base);
      if (t) other.set(n.id, t), (n.id = t);
    });
    walk(page, n => n.base && other.has(n.base) && (n.base = other.get(n.base)));
    bring(page, was, to);
    page.layout = to.id;
  }
  // WHO BELOW changed a node, or something in it, for themselves.
  function touched(site, g, node) {
    const names = new Set();
    const look = (from, n, below) => {
      const ids = new Map([[n.id, n]]);
      walk(n, k => ids.set(k.id, k));
      for (const b of below) for (const [id, c] of copies(b)) {
        if (!ids.has(id)) continue;
        if (changed(c.n, ids.get(id))) names.add(b.name);
        if (id === n.id && from === site.master) look(b, c.n, site.pages.filter(p => p.layout === b.id));
      }
    };
    look(g, node, g === site.master ? site.layouts : site.pages.filter(p => p.layout === g.id));
    return [...names];
  }
  function source(site, g, node) {
    let [at, n] = [g, node];
    while (n?.base && over(site, at)) {
      const up = over(site, at);
      const m = byId(up).get(n.base)?.n;
      if (!m) break;
      [at, n] = [up, m];
    }
    return { of: at, node: n };
  }
  const above = (site, g, n) => (n?.base && over(site, g) ? byId(over(site, g)).get(n.base)?.n ?? null : null);
  const inheritedSame = (site, g, n) => ((o => !!o && !changed(n, o))(above(site, g, n)));
  return { begin, inheritedSame, follow, over, above, slotOf, isMaster, changed, differs, back, relay, touched, source, copies, byId, alike, bring };
}
