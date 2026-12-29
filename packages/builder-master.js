// BUILDER MASTER, a part of `builder-editor`: THE MASTER AND THE LAYOUTS (`site-master`) — made, chosen, opened to change
// what every page has — and, on a page, what is from them: marked in Layers, hidden or changed for that page alone, and
// put back as it is above.
export const start = async ctx => {
  const { esc } = await ctx.require("site-build");
  const EYE = "M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z";
  const SHUT = "M4 4l16 16M9.5 6.4A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3 3.5M6 8.3A16 16 0 0 0 2.5 12s3.5 6 9.5 6a10 10 0 0 0 3.6-.7";
  const BACK = "M4 5v5h5M4.5 10A8 8 0 1 1 4 14";
  return our => {
    const { $, M, page, design, find, node, nameOf, val, change, draw, icon } = our;
    const above = n => M.above(our.site, design(), n);
    const inherited = n => !!above(n);
    const changedHere = n => M.changed(n, above(n));
    const from = n => M.source(our.site, design(), n).of.name;

    // ── IN LAYERS ──
    const badge = n => (!inherited(n) ? "" : changedHere(n) ? '<span class="badge own">Changed</span>' : `<span class="badge">${esc(from(n))}</span>`);
    function rowTools(n) {
      const hidden = val(n, "hide") === "yes";
      const back = inherited(n) && changedHere(n) ? `<button data-back="${n.id}" aria-label="Back to how it is in ${esc(from(n))}: ${esc(nameOf(n))}">${icon(BACK)}</button>` : "";
      return `${back}<button data-hide="${n.id}" aria-label="${hidden ? "Show" : "Hide"} ${esc(nameOf(n))}">${icon(hidden ? SHUT : EYE)}</button>`;
    }
    function layersNote(g) {
      if (g === our.site.master) return '<p class="note">What is here is on every page. The dashed line is where each page’s own content goes.</p>';
      if (M.isMaster(our.site, g)) return '<p class="note">This layout starts from the Master. What you add or change here is on every page that has it.</p>';
      if (!our.site.pages.includes(g)) return "";
      return `<p class="note">It starts from the layout “${esc(M.over(our.site, g).name)}”. Change anything here for this page alone.</p>`;
    }

    // ── ON THE RIGHT, for what is from above ──
    function fromAbove(n) {
      if (!inherited(n)) return "";
      const back = changedHere(n) ? `<button data-back="${n.id}">Back to how it is there</button>` : "";
      const where = M.isMaster(our.site, design()) ? "this layout" : "this page";
      return `<div class="whence"><b>From ${esc(from(n))}</b><p class="note" style="margin:2px 0 0">What you change here is for ${where} only.</p><div class="acts"><button data-do="origin">Change it in ${esc(from(n))}</button>${back}</div></div>`;
    }
    function toOrigin() {
      const { of, node: n } = M.source(our.site, design(), node());
      Object.assign(our, { cur: of.id, sel: n.id, tab: "layers" });
      draw();
      our.at(n.id)?.scrollIntoView({ block: "nearest" });
    }
    const backTo = id => change(() => {
      const n = find(id).n;
      our.sel = M.back(design(), M.over(our.site, design()), n.base).id;
    });
    const hideHere = id => change(() => {
      const { n } = find(id);
      (n.s ??= {}).hide = "yes";
      for (const k of ["t", "p"]) if (n[k]) delete n[k].hide;
      our.sel = null;
    });
    function askDelete(name, names) {
      const who = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(names.length === 2 ? " and " : ", ");
      our.dialog(`<h2>Delete “${esc(name)}”?</h2><p>${esc(who)} changed it for ${names.length === 1 ? "itself" : "themselves"}. Those changes go too. What was added inside it there stays.</p><div class="acts"><button class="go" data-do="delnow">Delete it</button><button data-do="close">Keep it</button></div>`);
    }

    // ── THE SITE TAB AND THE PAGE TAB ──
    const row = (g, now, d) => `<button class="row" data-page="${g.id}" aria-current="${g === now}" style="padding-left:${7 + d * 16}px"><span>${esc(g.name)}</span></button>`;
    const mastersTab = now => `<h3>Master and layouts</h3><p class="note">Pages start from a layout, and layouts from the Master, as in a slide show. Change one and every page that starts from it changes.</p>${row(our.site.master, now, 0)}${our.site.layouts.map(l => row(l, now, 1)).join("")}<div class="acts" style="margin-top:6px"><button data-do="newlayout">Add a layout</button><button data-do="layoutfrom">From a template…</button></div>`;
    const layoutOptions = id => our.site.layouts.map(l => `<option value="${l.id}"${l.id === id ? " selected" : ""}>${esc(l.name)}</option>`).join("");
    function masterTab(g, field, input) {
      if (g === our.site.master) return '<h3>Master</h3><p class="note">What every page has, such as the top bar and the bottom bar. Its style is on the right, its layers are under Layers.</p>';
      const has = our.site.pages.filter(p => p.layout === g.id).map(p => p.name);
      const used = [...has, ...(g.id === our.site.listing ? ["the lists of categories and tags"] : [])];
      return `<h3>${esc(g.name)}</h3>${field("pn", "Name", input("pn", g.name, 'maxlength="100"'))}<p class="note">${used.length ? `Used by ${esc(used.join(", "))}.` : "No page uses it yet. Choose it for one on its Page tab."}</p><div class="acts"><button data-do="savelayout">Save as a template…</button>${our.site.layouts.length > 1 ? '<button data-do="dellayout">Delete this layout</button>' : ""}</div>`;
    }
    const pageDiffers = g => (M.differs(g, M.over(our.site, g)) ? '<p class="note">This page changed some of its layout for itself. <button data-do="pageback">Put the layout back</button></p>' : "");
    // (All but the page's own content: that is moved into the layout as it is.)
    const pageBack = () => change(() => {
      const g = page();
      const { kids } = M.slotOf(g);
      g.kids = M.begin(M.over(our.site, g)).kids;
      M.slotOf(g).kids = kids;
      our.sel = null;
    });
    const newLayout = () => change(() => {
      const l = M.begin(our.site.master, { id: `layout-${our.nextNumber()}`, name: "New layout" });
      our.site.layouts.push(l);
      Object.assign(our, { cur: l.id, sel: null, tab: "page" });
    });
    function delLayout(sure = false) {
      const l = page();
      const has = our.site.pages.filter(p => p.layout === l.id);
      const other = our.site.layouts.find(x => x !== l);
      if (has.length && !sure) return our.dialog(`<h2>Delete “${esc(l.name)}”?</h2><p>${has.length === 1 ? `${esc(has[0].name)} uses it, and gets` : `${has.length} pages use it, and get`} the layout “${esc(other.name)}” instead. What is on the pages themselves stays.</p><div class="acts"><button class="go" data-do="dellayoutnow">Delete it</button><button data-do="close">Keep it</button></div>`);
      $(".dlg").close();
      change(() => {
        for (const p of has) M.relay(our.site, p, other.id);
        our.site.layouts = our.site.layouts.filter(x => x !== l);
        if (our.site.listing === l.id) our.site.listing = other.id;
        Object.assign(our, { cur: our.site.pages[0].id, sel: null, tab: "site" });
      });
    }
    Object.assign(our, { inherited, badge, rowTools, layersNote, fromAbove, toOrigin, backTo, hideHere, askDelete, mastersTab, layoutOptions, masterTab, pageDiffers, pageBack, newLayout, delLayout });
  };
};
