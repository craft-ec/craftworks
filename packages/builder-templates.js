// BUILDER TEMPLATES, a part of `builder-editor`: what is open kept as a template — the whole site, the layout or the thing
// chosen — with who may see it, and what goes in it said first; and one put into this site, from a list of them.
export const start = async ctx => {
  const [B, T, sites, theme, look, kinds] = await Promise.all(["site-build", "site-template", "sites", "theme", "template-view", "kinds"].map(n => ctx.require(n)));
  const { h, field } = theme;
  const WORDS = { site: "this website", layout: "this layout", section: "this" };
  return our => {
    const { $, page, node, nameOf, dialog } = our;
    const dlg = $(".dlg");
    const only = list => (list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(", "));
    const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

    // WHAT GOES IN, and what of it not everyone could see where it is: what a site shows it can give away, so it is said before.
    function says(got) {
      const list = ["the texts", got.pictures.length && some(got.pictures.length, "picture"), got.players && some(got.players, "video or song", "videos or songs"), got.fonts.length && `the font ${got.fonts.map(f => f.name).join(", ")}`].filter(Boolean);
      const all = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0];
      return `In the template: ${all}. Anyone who sees it can copy them. The site’s address and key stay out, and so does which items you inserted. Saved for everyone, its larger pictures become public files, and stay public if you change who sees it.`;
    }
    async function closed(refs) {
      const items = await ctx.require("items");
      const names = await Promise.all(refs.map(ref => ctx.optional("builder: an inserted item", (async () => {
        const it = await items.get(ref);
        return it && !(await items.placeOf(it)).public ? it.title || "Untitled" : null;
      })(), () => null)));
      return names.filter(Boolean);
    }
    // (`of`: the one of yours this is the draft of, whose place it takes unless another is chosen.)
    async function save(what, thing, title, of = null) {
      const [audience, publisher] = await Promise.all(["audience", "publisher"].map(n => ctx.require(n)));
      const got = T.holds(our.site, what, thing);
      const who = await audience.picker({ space: null, kind: "template" });
      const mine = await ctx.optional("builder: your templates", T.lists({ yours: true }, what), () => []);
      const name = h("input", { maxLength: 120, value: title, required: true });
      const about = h("textarea", { rows: 3, maxLength: 2000, placeholder: "What it is good for" });
      const tags = publisher.tagFields([], { text: () => about.value, domain: "template" });
      const over = h("select", {}, h("option", { value: "", textContent: "A new template" }), ...mine.map(it => h("option", { value: it.ref, textContent: `In place of “${it.title}”` })));
      const go = h("button", { className: "cw-btn primary go" });
      const said = h("p", { className: "bad", role: "alert" });
      let words = theme.publishes(go, who);
      const chosen = () => mine.find(it => it.ref === over.value) ?? null;
      const f = theme.make({
        parts: [field("Name", name), field("About it", about), field("Tags", tags.el), ...(mine.length ? [field("Save it as", over)] : []), h("p", { className: "note", textContent: says(got) })],
        who, go, cancel: () => dlg.close(), said,
        submit: () => ((said.textContent = ""), run().then(done, async e => (said.textContent = (await ctx.say(e)) ?? ""))),
      });
      // (One of yours replaced stays seen by whom it was.)
      over.onchange = () => {
        const it = chosen();
        for (const x of [who.seen, who.more]) x.style.display = it ? "none" : "";
        if (it) (name.value = it.title), (about.value = it.body ?? ""), (tags.tags.value = kinds.wordTags(it).join(", ")), tags.rating.set(kinds.ratingOf(it)), (go.textContent = "Replace it");
        else words = theme.publishes(go, who);
      };
      if (mine.some(it => it.ref === of)) (over.value = of), over.onchange();
      const run = theme.action(go, async () => {
        const open = chosen() ? (await (await ctx.require("items")).placeOf(chosen())).public : who.value() === "public";
        const file = await T.pack(our.site, what, thing, id => sites.picture(our.id, id), { links: open });
        return T.keep({ title: name.value.trim(), body: about.value.trim(), tags: tags.value(), file, what, who, over: chosen(), colors: got.made.colors.map(c => c.v) });
      }, () => (chosen() ? { busy: "Replacing…", done: "Replaced ✓" } : words()));
      const done = async ref => {
        const at = (await ctx.require("items")).pageOf(ref, "template");
        dialog(`<h2>The template is saved</h2><p>It is under “Your templates” in the Templates app. ${(chosen()?.private ?? who.value() === "private") ? "Only you see it." : "There you can share it, change what you say of it, and see its votes and comments."}</p><div class="acts"><a class="cw-btn primary" href="${B.esc(at)}">See it</a><button data-do="close">Close</button></div>`);
      };
      dialog(`<h2>Save ${WORDS[what]} as a template</h2>`);
      dlg.append(f);
      if (!got.items.length) return;
      const names = await closed(got.items);
      if (names.length) f.querySelector(".note").after(h("p", { className: "note new", textContent: `Not everyone can see ${only(names.map(n => `“${n}”`))} in Craftworks. What ${names.length === 1 ? "it says" : "they say"} goes into the template too.` }));
    }
    // (The draft of a template: a layout's is a site with that layout, a section's one with that section on its page.)
    async function saveSite() {
      const of = our.site.template;
      const it = of && (await ctx.optional("builder: the template of this draft", (async () => (await ctx.require("items")).get(of))(), () => null));
      const what = it ? T.whatOf(it) : "site";
      if (what === "site") return save("site", null, our.site.name, of);
      if (what === "layout") return save("layout", our.site.layouts[0], our.site.name, of);
      const kids = our.M.slotOf(our.site.pages[0]).kids;
      return save("section", kids.length === 1 ? kids[0] : B.N("box", { layout: "stack" }, {}, kids), our.site.name, of);
    }
    const saveLayout = () => save("layout", page(), page().name);
    const saveThing = () => save("section", node(), node().name ?? nameOf(node()).replace(/^Section: .*/, "Section"));

    // ── ONE PUT IN ── yours, those you saved, then everyone's, the best liked first; one pressed is seen whole, with its
    // votes and comments, before it is put in.
    async function choose(what) {
      const word = what === "layout" ? "layout" : "section";
      dialog(`<h2>A ${word} from a template</h2>`);
      const host = h("div", { className: "from" }, theme.loading("Looking for templates…"));
      const acts = h("div", { className: "acts" });
      const shut = h("button", { type: "button", textContent: "Close", onclick: () => dlg.close() });
      dlg.append(host, acts), acts.append(shut);
      const read = src => ctx.optional("builder: templates", T.lists(src, what), () => []);
      // (Yours and those saved at once; others' as they are found: a list nobody is in yet is looked for a while.)
      let all = null;
      const others = read({ home: true });
      const [mine, saved] = await Promise.all([read({ yours: true }), read({ saved: true })]);
      let had = new Set();
      let looked = null; // the one looked at now
      const part = (title, list) => {
        const l = list.filter(it => !had.has(it.ref) && had.add(it.ref));
        return l.length ? [h("h3", { textContent: title }), look.tiles(l, { pick: it => ctx.background("builder: a template looked at", seen(it)), by: title !== "Yours" })] : [];
      };
      const listed = () => {
        had = new Set();
        const list = [...part("Yours", mine), ...part("Saved", saved), ...(all ? part("Everyone’s", look.wellLiked(all)) : [theme.loading("Looking for other people’s templates…", 1)])];
        return list.length ? list : [h("p", { textContent: what === "layout" ? "There are none yet. To make one, open a layout and press “Save as a template”." : "There are none yet. To make one, select something on a page and press “Save as a template”." })];
      };
      const lists = () => ((looked = null), host.replaceChildren(...listed()), acts.replaceChildren(shut));
      async function seen(it) {
        looked = it;
        const page = await look.one(it);
        if (looked !== it) return;
        host.replaceChildren(page), (host.scrollTop = 0);
        acts.replaceChildren(h("button", { type: "button", className: "go", textContent: `Add this ${word}`, onclick: () => ctx.background("builder: a template put in", put(it)) }), h("button", { type: "button", textContent: "Back to the list", onclick: lists }), shut);
      }
      lists();
      all = await others;
      if (!looked && host.isConnected) lists();
    }
    const put = it => (dlg.close(), our.busy("Getting the template’s pictures, and adding it to the page…", async () => {
      const got = await T.whole(await T.open(it));
      const names = {};
      for (const [id, blob] of Object.entries(got.blobs)) names[id] = await our.keepAs(blob);
      if (got.what === "layout") {
        our.change(() => {
          const l = T.intoSite(our.site, got, id => names[id] ?? "");
          our.site.layouts.push({ ...l, name: it.title.slice(0, 100) });
          Object.assign(our, { cur: l.id, sel: null, tab: "page" });
        });
      } else our.add(() => T.intoSite(our.site, got, id => names[id] ?? ""), true);
    }));
    Object.assign(our, { saveSite, saveLayout, saveThing, chooseTemplate: choose });
  };
};
