// BUILDER INSERT, a part of `builder-editor`: WHAT COMES FROM OUTSIDE — a picture or a font from this device, anything from
// Craftworks (`insert-panel`, the window every app has; `site-items` makes it a part of the page), and whether what was
// inserted has changed since. A site is public: what goes in it anyone can read, and the window says so.
export const start = async ctx => {
  const [B, sites, from] = await Promise.all(["site-build", "sites", "site-items"].map(n => ctx.require(n)));
  const MANIFEST = "application/vnd.craftworks.video+json";
  const BIG = 50 * 1024 * 1024; // a video or song from this device: larger is Videos' and Audio's work
  const no = message => Object.assign(new Error(message), { kind: "refused-expected" });
  return our => {
    const { find, node, change } = our;
    // A PICTURE made small enough for a site (WebP; `most` the longer side), kept as a private file of the draft.
    async function small(blob, most) {
      const bitmap = await ctx.optional("builder: a picture that can't be read", createImageBitmap(blob), () => null);
      if (!bitmap) throw no("That file can’t be read as a picture.");
      const k = Math.min(1, most / Math.max(bitmap.width, bitmap.height));
      const c = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(bitmap.width * k)), height: Math.max(1, Math.round(bitmap.height * k)) });
      c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
      return new Promise(done => c.toBlob(done, "image/webp", 0.8));
    }
    let n = 0;
    // (`added`: the name of a picture from this device, which Drive lists under it.)
    const keep = async (blob, large = false, added = null) => keepAs(await small(blob, large ? 1600 : 900), added && `${added.replace(/\.\w+$/, "")}.webp`);
    async function keepAs(made, added = null) {
      const id = `p${Date.now().toString(36)}${(n++).toString(36)}`;
      await sites.keepPicture(our.id, id, made, added);
      ctx.background("builder: its pictures kept", our.keeping());
      our.site.media[id] = URL.createObjectURL(made);
      return id;
    }
    keep.link = async ref => (await sites.linkOf(ref)) ?? sites.openly(ref);

    // THE SITE's PICTURES AND FONTS, as they come from the account.
    async function face(f) {
      const blob = await sites.picture(our.id, f.id);
      const font = new FontFace(f.name, await blob.arrayBuffer());
      document.fonts.add(await font.load());
    }
    async function arrive(ids) {
      const fonts = new Set(our.site.files.map(f => f.id));
      await Promise.all(our.site.files.map(f => ctx.optional("builder: a font", face(f), () => null)));
      await Promise.all(ids.filter(id => !fonts.has(id)).map(id => ctx.optional("builder: a picture", async () => (our.site.media[id] = URL.createObjectURL(await sites.picture(our.id, id))), () => null)));
      for (const id of fonts) delete our.site.media[id];
      if (ids.length && !our.writing) our.draw();
    }

    // ── DONE WHILE IT IS SAID; what goes wrong is said too ──
    async function busy(text, run) {
      our.status(text);
      try {
        return await run();
      } catch (e) {
        await our.say(e);
        return null;
      } finally {
        our.rest();
      }
    }
    const setPicture = (id, src, more = {}) => change(() => Object.assign(find(id).n, { src, ref: undefined }, more));
    const pictureFile = file => file && busy("Adding the picture…", async () => {
      const { id } = node();
      setPicture(id, await keep(file, true, file.name));
    });
    const fontFile = file => file && busy("Adding the font…", async () => {
      const name = file.name.replace(/\.\w+$/, "").replace(/[^\w -]/g, "") || "Font";
      const ext = file.name.split(".").pop().toLowerCase();
      const font = await ctx.optional("builder: a font that can't be read", async () => new FontFace(name, await file.arrayBuffer()).load(), () => null);
      if (!font) throw no("That font file can’t be read.");
      if (file.size > 700000) throw no("That font file is larger than 700 KB. A site can be 3 MB in all, so use a smaller one (a .woff2 is best).");
      document.fonts.add(font);
      const id = `f${Date.now().toString(36)}`;
      await sites.keepPicture(our.id, id, file);
      ctx.background("builder: its pictures kept", our.keeping());
      // (One of the same name takes its place: chosen again, say, as the first is gone from the network.)
      change(() => ((our.site.files = [...our.site.files.filter(f => f.name !== name), { name, ext, id }]), (our.site.fonts.title = `"${name}", sans-serif`)));
    });

    // ── FROM CRAFTWORKS ──
    // A file by itself (one of the person's uploads, or from this device).
    async function ofFile(f, ref) {
      const type = f.type ?? "";
      if (/^image\//.test(type)) {
        const blob = ref ? await (await ctx.require("files")).get(ref) : f;
        return B.N("image", { width: "100%", height: "auto", "border-radius": "14px" }, { src: await keep(blob, true, ref ? null : f.name), alt: "" });
      }
      const media = /^audio\//.test(type) || ref?.audio ? "audio" : /^video\//.test(type) || type === MANIFEST ? "video" : null;
      if (!media) throw no("A site can show pictures, video and songs as files. For a document, insert the item itself.");
      if (!ref && f.size > BIG) throw no("This is larger than 50 MB. Add it in Video or Audio first, then insert it from there: it will also play better.");
      const cover = /^data:(image\/[\w.+-]+);base64,(.*)$/.exec(ref?.preview ?? "");
      const pic = cover ? await keep(new Blob([Uint8Array.from(atob(cover[2]), c => c.charCodeAt(0))], { type: cover[1] })) : "";
      return B.N("player", { width: "100%", ...(media === "video" ? { height: "420px" } : {}), "border-radius": "14px" }, { media, ref: ref ? await keep.link(ref) : await sites.openly(f), src: media === "video" ? pic : "" });
    }
    const chosen = async () => (await ctx.require("insert-panel")).open({ files: true, isPublic: true, whole: true });
    async function insert() {
      const got = await chosen();
      if (!got) return;
      await busy("Getting it, and putting it on the page…", async () => {
        if (got.item) return our.add(await from.box(got.item, { card: got.attached, keep }), true);
        for (const f of got.files ?? [got.ref]) our.add(await ofFile(f, got.ref ?? null), true);
      });
    }
    async function insertPicture() {
      const { id } = node();
      const got = await chosen();
      if (!got) return;
      await busy("Adding the picture…", async () => {
        const made = got.item ? await from.box(got.item, { keep }) : await ofFile(got.files?.[0] ?? got.ref, got.ref ?? null);
        const pic = (function first(x) {
          return x.type === "image" && x.src ? x : (x.kids ?? []).map(first).find(Boolean);
        })(made);
        if (!pic) throw no("There is no picture in that.");
        setPicture(id, pic.src, { alt: pic.alt, ...(pic.ref ? { ref: pic.ref } : {}) });
      });
    }
    const newest = () => busy("Reading the newest, and putting it on the page…", async () => our.add(await from.box("newest", { keep }), true));

    // ── WHAT WAS INSERTED, and what of it changed since ──
    const inserted = () => {
      const out = [];
      const go = x => (x.item && !x.base && out.push(x), x.kids?.forEach(go)); // (one of a layout: there, once)
      for (const p of [...our.site.pages, our.site.master, ...our.site.layouts, ...Object.values(our.site.parts).map(p => p.root)]) go(p);
      return out;
    };
    async function lookAgain() {
      const refs = [...new Set(inserted().filter(n => n.item.ref !== "newest").map(n => n.item.ref))];
      for (const ref of refs) {
        const v = await ctx.optional("builder: an inserted item", from.versionOf(ref), () => null);
        if (v && inserted().some(n => n.item.ref === ref && n.item.v && n.item.v !== v)) our.stale.add(ref);
      }
      if (our.stale.size && node()?.item) our.right();
    }
    async function made(n) {
      return from.box(n.item.ref, { card: n.item.card, keep });
    }
    const freshen = () => busy("Reading it again, and updating the page…", async () => {
      const { id, item } = node();
      const now = await made(node());
      our.stale.delete(item.ref);
      change(() => from.update(find(id).n, now));
    });
    // (In full, or as a card: made again as the other; its place and its width stay.)
    const showAs = card => busy("Changing…", async () => {
      const { id, item } = node();
      const now = await from.box(item.ref, { card, keep });
      change(() => {
        const x = find(id).n;
        const kept = Object.fromEntries(["left", "top", "z-index", "order", "span", "rowspan", "hide", "width"].filter(k => x.s[k]).map(k => [k, x.s[k]]));
        Object.assign(x, { kids: now.kids, item: now.item, s: { ...now.s, ...kept } });
      });
    });
    // THE NEWEST POSTS as they are now, before each publish.
    async function refreshNewest() {
      const all = inserted().filter(n => n.item.ref === "newest");
      if (!all.length) return;
      const now = await from.box("newest", { keep });
      change(() => all.forEach(n => from.update(n, our.fresh(now))));
    }
    const range = (n, text) => busy("Reading the sheet…", async () => {
      const rows = await from.cellsOf(our.itemOver(n).item.ref, text);
      change(() => Object.assign(find(n.id).n, { range: text.trim(), rows }));
    });
    Object.assign(our, { keepAs, face, arrive, pictureFile, fontFile, insert, insertPicture, newest, lookAgain, freshen, showAs, refreshNewest, range, busy });
  };
};
