// BUILDER FROM, a component: USING A TEMPLATE in Builder (`#/builder/from/<ref>`, a new website's page) — one seen with all
// that helps to choose (`template-view`), then a website made from it, or a layout or a section put in one of yours; and
// CHANGING one of yours (`#/builder/edit/<ref>`): its draft, which knows what it is of (`site.template`), so that saving it
// again takes that one's place (`builder-templates`). Looking for one, and looking after yours, is the Templates app's.
//
//   const t = (await ctx.require("builder-from")).pages({ said, fail, begin })   // begin(site, pictures): a new draft, opened
//   await t.use(ref)   await t.edit(ref)   t.toBegin()   // elements; toBegin: templates to begin a new website from
export async function start(ctx) {
  const [theme, T, view, items, sites, space] = await Promise.all(["theme", "site-template", "template-view", "items", "sites", "space"].map(n => ctx.require(n)));
  const { h, head, back, field } = theme;
  function pages({ said, fail, begin }) {
    // WHAT IS IN ONE, whole. Where its maker's larger photos aren't found: theirs to say whether smaller ones will do.
    async function taken(it) {
      const got = await T.whole(await T.open(it));
      const n = got.missing;
      const text = `${n === 1 ? "A larger photo" : `${n} larger photos`} of this template can’t be found now. Use ${n === 1 ? "a smaller copy" : "smaller copies"} instead?`;
      if (n && !(await theme.ask(said, { text, ok: n === 1 ? "Use the smaller copy" : "Use smaller copies" }))) throw Object.assign(new Error("Nothing was made. You can try again later."), { kind: "refused-expected" });
      return got;
    }
    // A WEBSITE BEGUN from one: a copy, with everything in it.
    async function beginFrom(it, name = "") {
      const got = await taken(it);
      await begin({ ...got.site, name: name || got.site.name }, got.blobs);
    }
    const press = (label, run, words) => {
      const b = h("button", { type: "button", className: "cw-btn primary go", textContent: label });
      b.onclick = () => ((said.textContent = ""), theme.action(b, run, words)().then(null, fail));
      return b;
    };
    // (For a new website: yours and those you saved, then what others like best.)
    function toBegin() {
      const box = h("div", { style: "display:grid;gap:var(--cw-space-4)" }, theme.loading("Looking for templates…"));
      const read = src => ctx.optional("builder: templates", T.lists(src, "site"), () => []);
      ctx.background("builder: templates to begin from", (async () => {
        // (Yours and those saved at once; others' as they are found: a list nobody is in yet is looked for a while.)
        const others = read({ home: true });
        const [mine, saved] = await Promise.all([read({ yours: true }), read({ saved: true })]);
        const own = [...new Map([...mine, ...saved].map(it => [it.ref, it])).values()];
        if (own.length) box.replaceChildren(view.tiles(own, { href: it => `#/builder/from/${it.ref}` }), theme.loading("Looking for other people’s templates…", 1));
        const all = await others;
        const list = [...new Map([...mine, ...saved, ...view.wellLiked(all).slice(0, 6)].map(it => [it.ref, it])).values()];
        box.replaceChildren(list.length ? view.tiles(list, { href: it => `#/builder/from/${it.ref}` }) : h("p", { style: "margin:0;color:var(--cw-muted)", textContent: "None yet. Those you make or save, and what others share, are listed here." }));
      })());
      return [head("Or from a template", { acts: [h("a", { className: "cw-btn", href: "#/discover/templates", textContent: "All templates" })] }), box];
    }

    async function found(ref) {
      const it = await items.get.strict(ref, { outside: await items.outsideOf(ref) });
      return it?.kind === "template" && T.ours(it) ? it : null;
    }
    const none = () => theme.state("This template is not here: deleted, or not found yet.", { act: h("a", { className: "cw-btn", href: "#/discover/templates", textContent: "All templates" }) });
    async function use(ref) {
      const it = await found(ref);
      if (!it) return none();
      const way = back(items.pageOf(ref, "template"), it.title || "Template");
      if (!(await space.me())) return h("div", { style: "display:contents" }, way, await view.one(it, { acts: [press("Log in to use it", async () => space.loginNeeded(), { busy: "Log in to use it", done: "Log in to use it" })] }));
      const what = T.whatOf(it);
      let how;
      if (what === "site") {
        const name = h("input", { maxLength: 100, placeholder: "My website" });
        how = [field("Your website’s name", name), press("Make the website", () => beginFrom(it, name.value.trim()), { busy: "Making the website…", done: "Made ✓" })];
      } else {
        const mine = await sites.list();
        const to = h("select", {}, ...mine.map(s => h("option", { value: s.id, textContent: s.name })));
        const add = async () => {
          const got = await taken(it);
          await (await ctx.require("builder-editor")).addTo(to.value, got, it.title);
          location.hash = `#/builder/p/${to.value}`;
        };
        how = mine.length ? [field(`Add this ${what} to`, to), press("Add it", add, { busy: `Adding the ${what}…`, done: "Added ✓" })] : [h("p", { style: "margin:0", textContent: `A ${what} goes in a website, and you have none yet.` }), h("a", { className: "cw-btn primary", href: "#/builder/new", textContent: "Make a website first" })];
      }
      return h("div", { style: "display:contents" }, way, h("div", { className: "use" }, ...how), await view.one(it));
    }

    // ── ONE OF YOURS, CHANGED ── (its draft, if there is one already.)
    async function draftOf(ref) {
      for (const s of await sites.list()) {
        const got = await ctx.optional("builder: a template's draft", sites.load(s.id), () => null);
        if (got && JSON.parse(got.units.site).template === ref) return s.id;
      }
      return null;
    }
    async function edit(ref) {
      const it = await found(ref);
      const to = `#/templates/edit/${ref}`;
      if (!it || it.by !== (await space.me())) return none();
      const open = async () => {
        const had = await draftOf(ref);
        if (had) return void (location.hash = `#/builder/p/${had}`);
        const got = await taken(it);
        await begin({ ...got.site, name: it.title || got.site.name, template: ref }, got.blobs);
      };
      return h("div", { style: "display:contents" }, back(to, it.title || "Template"), head(`Change “${it.title}”`, { acts: [press("Open it to change it", open, { busy: "Opening the template…", done: "Opened ✓" })] }),
        h("p", { style: "margin:0;max-width:70ch", textContent: "It opens as a draft among your websites. When you are done, press “Save the template” on its Site tab: until then, everyone sees it as it is now." }), view.large(it));
    }
    return { use, edit, toBegin };
  }
  return { pages };
}
