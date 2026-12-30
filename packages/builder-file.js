// BUILDER FILE, a part of `builder-editor`: THIS WEBSITE CHANGED WITH A FILE — a newer version of it, made elsewhere — in one
// step of Undo. The file (`site-template`, read as strictly as a stranger's) takes the place of all that is in the draft;
// the site keeps its name, its addresses, its versions, and what each page's own address is called. What goes from the
// draft is said before.
export const start = async ctx => {
  const [B, M, T, sites] = await Promise.all(["site-build", "site-master", "site-template", "sites"].map(n => ctx.require(n)));
  const { esc } = B;
  const no = message => Object.assign(new Error(message), { kind: "refused-expected" });
  const named = l => (l.length > 6 ? `${l.slice(0, 5).join(", ")} and ${l.length - 5} more` : l.join(", "));
  const rootsOf = site => [site.master, ...site.layouts, ...site.pages, ...Object.values(site.parts).map(p => p.root)];
  const walk = (n, f) => (f(n), n.kids?.forEach(k => walk(k, f)));

  // A PAGE OF THE SAME NAME IS THE SAME PAGE: it takes the number of the one there, so its address stays, after Undo too. Any
  // other gets a number no page here has or had.
  function sameNumbers(site, now) {
    const to = new Map();
    const taken = new Set([...now.pages.map(p => p.id), ...Object.keys(now.names)]);
    const free = [...now.pages];
    for (const p of site.pages) {
      const i = free.findIndex(q => B.same(q.name, p.name));
      if (i >= 0) to.set(p.id, free.splice(i, 1)[0].id);
    }
    for (const p of site.pages) if (!to.has(p.id)) to.set(p.id, taken.has(p.id) || [...to.values()].includes(p.id) ? "g" + B.count.next++ : p.id);
    const link = u => (typeof u === "string" && to.has(u.replace(/^page:/, "")) && u.startsWith("page:") ? `page:${to.get(u.slice(5))}` : u);
    const words = t => t.replace(/\]\((page:[^)\s]+)\)/g, (_, u) => `](${link(u)})`);
    for (const r of rootsOf(site)) walk(r, n => {
      if (n.href) n.href = link(n.href);
      if (typeof n.text === "string") n.text = words(n.text);
      if (n.rows) n.rows = n.rows.map(r => r.map(words));
    });
    for (const p of site.pages) {
      p.id = to.get(p.id);
      if (p.under) p.under = to.get(p.under);
    }
  }
  // (What a thing says and how it looks, by whatever number.)
  const tidy = (k, v) => (k === "id" || k === "base" || v === "" || v == null || (typeof v === "object" && !Object.keys(v).length) ? undefined : v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);
  const told = x => JSON.stringify(x, tidy) ?? "";
  const pageOf = p => told({ ...p, kids: M.slotOf(p).kids, menu: p.menu === "no" ? "no" : "", layout: "" });
  const lookOf = s => told([s.colors, s.fonts, s.css, s.master, s.layouts, s.parts, s.styles, s.files.map(f => f.name)]);

  return our => {
    const { dialog } = our;
    let had = null; // { site, blobs, links, renamed }, chosen and not said yes to yet
    const fileIn = () => `<h3>From a file</h3><p class="note">If you have a newer version of this website as a file, it can take the place of this draft.</p><input type="file" id="sf" accept=".json,application/json" tabindex="-1" hidden><button data-do="sitefile">Change this website with a file…</button>`;

    // WHICH OF ITS PICTURES are here already, byte for byte: those stay what they are. (`renamed`: its name → the one here.)
    async function here(blobs) {
      const mine = await Promise.all([...new Set([...Object.keys(our.site.media), ...our.site.files.map(f => f.id)])].map(async id => [id, await ctx.optional("builder: a picture to compare", async () => await sites.picture(our.id, id), () => null)]));
      const renamed = {};
      const data = async b => new Uint8Array(await b.arrayBuffer());
      for (const [id, blob] of Object.entries(blobs)) {
        const like = mine.filter(([, b]) => b?.size === blob.size).sort(([a]) => (a === id ? -1 : 0));
        const a = like.length ? await data(blob) : null;
        for (const [name, b] of like) {
          const c = await data(b);
          if (!renamed[id] && a.every((x, i) => x === c[i])) renamed[id] = name;
        }
      }
      return renamed;
    }
    const calledHere = (site, renamed) => {
      for (const r of rootsOf(site)) walk(r, n => n.src && Object.hasOwn(renamed, n.src) && (n.src = renamed[n.src]));
      for (const f of site.files) f.id = renamed[f.id] ?? f.id;
      return site;
    };

    function goes(site) {
      const by = new Map(site.pages.map(p => [p.id, p]));
      const gone = our.site.pages.filter(p => !by.has(p.id)).map(p => p.name);
      const other = our.site.pages.filter(p => by.has(p.id) && pageOf(by.get(p.id)) !== pageOf(p)).map(p => p.name);
      const added = site.pages.filter(p => !our.site.pages.some(q => q.id === p.id)).map(p => p.name);
      return { gone, other, added, look: lookOf(site) !== lookOf(our.site), order: told(site.pages.map(p => p.name)) !== told(our.site.pages.map(p => p.name)) };
    }
    const chosen = file => file && our.busy("Reading the file…", async () => {
      const got = await T.whole(await T.fromFile(file));
      if (got.what !== "site") throw no("This file holds a layout or a section, not a whole website.");
      const site = got.site;
      sameNumbers(site, our.site);
      const renamed = await here(got.blobs);
      const { gone, other, added, look, order } = goes(calledHere(structuredClone(site), renamed));
      const fresh = Object.keys(got.blobs).filter(id => !Object.hasOwn(renamed, id)).length;
      if (!gone.length && !other.length && !added.length && !look && !order && !fresh) return our.tell("Nothing to change: the draft is already as it is in this file.");
      had = { ...got, renamed };
      const lost = [
        gone.length && `<li>${gone.length === 1 ? "This page is" : "These pages are"} not in the file and will be gone: <b>${esc(named(gone))}</b>.</li>`,
        other.length && `<li>${other.length === 1 ? "This page is" : "These pages are"} different in the file: <b>${esc(named(other))}</b>. Anything you wrote or changed there goes, unless it is in the file too.</li>`,
        look && "<li>The colours, fonts, layouts, shared parts or own CSS are different in the file. Yours go.</li>",
      ].filter(Boolean).join("");
      const more = [added.length && `${added.length === 1 ? "A new page" : `${added.length} new pages`}: ${esc(named(added))}.`, fresh && `${fresh === 1 ? "1 new picture or font" : `${fresh} new pictures or fonts`}.`].filter(Boolean).join(" ");
      const small = got.missing ? `<p class="bad">${got.missing === 1 ? "1 large picture of the file" : `${got.missing} large pictures of the file`} can’t be found now, so a smaller copy is used.</p>` : "";
      dialog(`<h2>Change “${esc(our.site.name)}” with this file?</h2>${lost ? `<h3>What you lose from the draft</h3><ul>${lost}</ul>` : "<p>Nothing is lost from the draft.</p>"}${more ? `<p>What comes: ${more}</p>` : ""}${small}
        <p>Its name, its addresses and its versions stay. Visitors see the change only when you publish.</p><p class="note">Undo brings the draft back, but only until you leave this website’s page.</p><div class="acts"><button class="go" data-do="sitefilenow">Change the draft</button><button data-do="close">Cancel</button></div>`);
    });
    const changeWithFile = () => our.busy("Changing the website…", async () => {
      const { site, blobs, links, renamed } = had;
      had = null;
      our.$(".dlg").close();
      const fonts = new Set(site.files.map(f => f.id));
      const names = { ...renamed }; // (in one go: a name of the file's can be another picture's here)
      for (const [id, blob] of Object.entries(blobs)) if (!Object.hasOwn(renamed, id)) names[id] = await our.keepAs(blob, fonts.has(id) || Object.hasOwn(links, id) ? null : `${id}.webp`);
      calledHere(site, names);
      await Promise.all(site.files.map(f => ctx.optional("builder: a font", our.face(f), () => null)));
      for (const f of site.files) delete our.site.media[f.id];
      const { media, names: called, name, template } = our.site;
      our.numbered(site);
      our.change(() => {
        our.site = { ...site, name, media, names: called, ...(template ? { template } : {}) };
        Object.assign(our, { cur: our.page().id, sel: null });
      }, "", true, true);
    });
    our.root.addEventListener("change", e => e.target.id === "sf" && ctx.background("builder: a website's file", chosen(e.target.files[0])));
    Object.assign(our, { fileIn, changeWithFile, pickFile: () => ((our.$("#sf").value = ""), our.$("#sf").click()) });
  };
};
