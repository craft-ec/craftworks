// BUILDER DO, a part of `builder-editor`: THE BUTTONS — each does one thing, by its name (`data-do`) or by what it is of —
// the small windows. (Publishing: `builder-publish`, `builder-versions`.)
export const start = async ctx => {
  const [B, kit] = await Promise.all(["site-build", "site-kit"].map(n => ctx.require(n)));
  const { N, esc, under, count } = B;
  const { P, H, STYLES, family } = kit;
  return our => {
    const { $, page, find, node, change, draw, select, left, right, val, copyOf, fresh } = our;
    const dlg = $(".dlg");
    const dialog = html => ((dlg.innerHTML = html), dlg.open || dlg.showModal());
    const tell = text => dialog(`<p>${esc(text)}</p><div class="acts"><button class="go" data-do="close">OK</button></div>`);
    // (Pictures its text names and the account does not hold: the page closed before they were saved, or still on their way.)
    const absent = n => `${n === 1 ? "1 picture or font" : `${n} pictures or fonts`} of this website ${n === 1 ? "is" : "are"} not here. They may still be arriving from another device. If the page was closed before they were saved, choose them again, or make the website again.`;
    // (A failure's own words; a quiet kind says nothing.)
    const say = async e => {
      const text = await ctx.say(e);
      if (text) tell(text);
    };

    // ── THE SITE AND ITS PAGES ──
    const pid = () => "g" + count.next++;
    const newpage = () => change(() => {
      const g = page();
      const like = our.site.pages.includes(g) ? g : our.site.pages[0];
      const over = our.M.over(our.site, like);
      const titled = JSON.stringify(over).includes('"listname"'); // (its name is on it already)
      const start_ = N("section", { layout: "stack", gap: "16px", ...kit.pad(titled ? 40 : 70) }, {}, [...(titled ? [] : [H("New page", "h1", { "font-size": "64px" })]), P("Write something here.")]);
      const p = our.M.begin(over, { id: pid(), name: "New page", layout: like.layout, ...(like.under ? { under: like.under } : {}) });
      our.M.slotOf(p).kids.push(start_);
      our.site.pages.push(p);
      Object.assign(our, { cur: p.id, sel: null, tab: "page" });
    });
    const copypage = () => change(() => {
      const c = copyOf(page());
      our.site.pages.push({ ...c, id: pid(), name: `${c.name} 2`, kids: c.kids.map(k => fresh(k, true)) });
      Object.assign(our, { cur: our.site.pages.at(-1).id, sel: null });
    });
    // (What was under it is under what it was under.)
    const delpage = () => change(() => {
      const g = page();
      for (const p of our.site.pages.filter(p => p.under === g.id)) g.under ? (p.under = g.under) : delete p.under;
      our.site.pages = our.site.pages.filter(p => p !== g);
      delete our.site.pages[0].under;
      Object.assign(our, { cur: our.site.pages[0].id, sel: null });
    });
    const pageUp = id => change(() => {
      const { pages } = our.site;
      const p = pages.find(x => x.id === id);
      const beside = under(our.site, p.under ?? "");
      const before = beside[beside.indexOf(p) - 1];
      if (!before) return;
      pages.splice(pages.indexOf(p), 1);
      pages.splice(pages.indexOf(before), 0, p);
      delete pages[0].under;
    });

    // ── A THING: a part, a style, shown or hidden ──
    function makePart() {
      const [f, n, k] = [find(our.sel), node(), "part" + count.next++];
      our.site.parts[k] = { name: our.nameOf(n).slice(0, 24), root: ["section", "box"].includes(n.type) ? n : N("box", { layout: "stack" }, {}, [n]) };
      const placed = ["left", "top", "width", "span", "rowspan"].filter(q => n.s[q]).map(q => [q, n.s[q]]);
      const i = N("part", Object.fromEntries(placed), { ref: k });
      f.parent.kids[f.parent.kids.indexOf(n)] = i;
      for (const q of ["left", "top", "span", "rowspan"]) delete n.s[q];
      if (i.s.width) n.s.width = "100%";
      our.sel = i.id;
    }
    const part = () => change(() => (makePart(), (our.tab = "blocks")));
    const unpart = () => change(() => {
      const [f, n] = [find(our.sel), node()];
      const c = fresh(our.site.parts[n.ref].root);
      Object.assign(c.s, n.s);
      f.parent.kids[f.parent.kids.indexOf(n)] = c;
      our.sel = c.id;
    });
    const wear = i => change(() => kit.putLook(node(), copyOf(i < STYLES.length ? STYLES[i][2] : our.site.styles[i - STYLES.length].look)));
    const keeplook = () => dialog(`<h2>Save this as a style</h2><p>You can then give it to anything of the same kind, in this site.</p><div class="f"><label for="ln">Name</label><input id="ln" value="My style" maxlength="60"></div><div class="acts"><button class="go" data-do="keepnow">Save</button><button data-do="close">Cancel</button></div>`);
    function keepnow() {
      const name = $("#ln").value.trim() || "My style";
      dlg.close();
      change(() => our.site.styles.push({ name, type: family(node()), look: copyOf(kit.lookOf(node())) }));
    }
    const hide = id => change(() => {
      const k = find(id).n;
      const o = our.bp === "s" ? k.s : (k[our.bp] ??= {});
      if (val(k, "hide") !== "yes") o.hide = "yes";
      else if (our.bp === "s") delete o.hide;
      else o.hide = "no";
    });

    async function preview(b) {
      b.textContent = our.root.classList.toggle("view") ? "Back to editing" : "Preview";
      our.sel = null;
      draw();
    }

    const DO = {
      close: () => dlg.close(), undo: () => our.step(our.past, our.future), redo: () => our.step(our.future, our.past),
      preview, publish: () => our.publish(), publishnow: () => our.publishnow(), versions: () => our.versions(), newpage, copypage, delpage, part, unpart, newlayout: () => our.newLayout(), savesite: () => our.saveSite(), savelayout: () => our.saveLayout(), savething: () => our.saveThing(), sectionfrom: () => our.chooseTemplate("section"), layoutfrom: () => our.chooseTemplate("layout"), dellayout: () => our.delLayout(), dellayoutnow: () => our.delLayout(true), delnow: () => our.remove(true), origin: () => our.toOrigin(), pageback: () => our.pageBack(), keeplook, keepnow,
      copy: () => our.dup(), del: () => our.remove(), clearbp: () => change(() => delete node()[our.bp]),
      insert: () => our.insert(), insertpic: () => our.insertPicture(), newest: () => our.newest(), fresh: () => our.freshen(),
      picfile: () => $("#pf").click(), fontfile: () => $("#ff").click(),
      newcolor: () => change(() => our.site.colors.push({ id: "x" + count.next++, name: `Colour ${our.site.colors.length + 1}`, v: "#7a5cff" })),
      sitefile: () => our.pickFile(), sitefilenow: () => our.changeWithFile(),
      agent: () => our.agentIntro(), agentlet: () => our.agentLet(), agentstop: () => our.agentOut(), agentundo: () => our.agentUndo(), agentbox: () => our.agentBox(), agentrun: () => our.agentRun(), agentfile: b => our.agentFile(b),
      agentcode: async b => (await ctx.copy(our.agentIn), (b.textContent = "Copied")),
    };
    // WHAT A BUTTON IS OF: a tab, a layer, a page, a style …
    function tabTo(tab) {
      our.tab = tab;
      if (tab === "site" || tab === "page") return select(null);
      left(), right();
    }
    const OF = {
      do: (v, b) => DO[v](b), tab: tabTo, side: v => ((our.side = v), right()), bp: v => ((our.bp = v), (our.hovering = false), draw()),
      layer: v => (select(v), our.at(v)?.scrollIntoView({ block: "center" })), page: v => (Object.assign(our, { cur: v, sel: null }), draw()), pageup: pageUp,
      look: v => wear(Number(v)), hide, back: v => our.backTo(v), show: v => our.showAs(v === "card"), lay: v => our.layOut(node(), v),
      state: v => ((our.hovering = v === "h"), right()), src: v => change(() => Object.assign(node(), { src: v, ref: undefined })),
      link: async (v, b) => (await ctx.copy(v), (b.textContent = "Copied")), ver: (v, b) => our.version(v, b),
      sw: (k, b) => our.keepFocus(() => our.setStyle(k, b.dataset.v)),
      sheet(v) {
        const on = our.root.classList.contains(v);
        our.root.classList.remove("l", "r");
        if (!on) our.root.classList.add(v);
      },
    };
    our.root.addEventListener("click", e => {
      const b = e.target.closest("button");
      const of = b && Object.keys(OF).find(k => k in b.dataset);
      if (!of) return;
      const r = OF[of](b.dataset[of], b);
      if (r instanceof Promise) ctx.background("builder", r.then(null, say));
    });
    $(".pages").addEventListener("change", e => (Object.assign(our, { cur: e.target.value, sel: null }), draw()));
    Object.assign(our, { dialog, tell, absent, say, makePart });
  };
};
