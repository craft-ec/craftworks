// SITES, a service: THE WEBSITES A PERSON MAKES IN BUILDER — each one's draft, its own key, and its publishing. A site is a
// Freenet site of its own (the web contract, `site-wasm`), signed by A KEY OF ITS OWN, so its address stays the same however
// often it is published and has nothing to do with the person's identity.
//
// THE KEY NEVER LEAVES HERE: an app is given drafts and addresses, and what is signed is made here from the draft saved in
// the account (`site-build`) — never bytes an app hands over. So neither Builder's frame nor an agent let into a draft can
// publish anything else, or for anyone else.
//
// TABLES (the account's, sealed): `sites`, in rows small enough for one (a row holds 64 KiB) —
//   <id>                    { name, made, at, address, seq, live }   what the list shows
//   <id>/d/<unit>/<n>       the draft: the unit "site" (all but the pages), and "page:<pid>" for each — in pieces
//   <id>/p/<unit>/<n>       the same as last published: put back from it if the network loses the site
//   <id>/m/<picture>        where a picture or a font of it is (a private file: `files`)
// — and `site-keys`: <id> → { seed }.
//
//   const sites = await ctx.require("sites");
//   await sites.list()                                   // [{ id, name, at, address, url, live, changed }], newest first
//   await sites.make({ units, pictures })   →  id        // units: { "site": json, "page:home": json, … }; pictures: { id: blob }
//   await sites.load(id)                                 // { units, pictures: [id] } (`live: true`: as last published)
//   await sites.keepDraft(id, { units, gone, name })     // what changed, saved
//   await sites.keepPicture(id, picture, blob)   await sites.picture(id, picture)   // a picture or a font: kept, read
//   await sites.weigh(id)  →  { bytes, of: { pages, pictures, fonts, reader }, pictures: how many }   // as it would be sent
//   await sites.publish(id, onProgress)  →  { address, url, bytes }
//   await sites.remove(id)                               // its draft and pictures; a published one is replaced by an empty page
//   await sites.linkOf(ref)                              // a file's reference for a site to read it by (null: it is private)
//   await sites.openly(refOrFile, onProgress)  →  ref    // …a private one, or one from this device, made one anyone can read
export async function start(ctx) {
  const [storage, space, node, files, build, F, X] = await Promise.all(["storage", "space", "node", "files", "site-build", "site-file", "site-xz"].map(n => ctx.require(n)));
  const { core, glue, ask, hex, bytes, newHex } = node;
  const Core = glue.CraftworksCore;
  const PIECE = 12000; // (letters: at most 36,000 bytes, with room for how a row is sealed)
  const MOST = 3 * 1024 * 1024; // Freenet's own advice for a website
  const OPENLY = 200 * 1024 * 1024; // a private file made readable by all goes through this page's memory
  const LARGE = 20000; // a picture of more bytes than this is read by link, with a small one in the site
  const SMALL = 640; // (the small one's longer side)
  const WORTH = 60000; // …where that takes more out of the site than the reader it needs brings in
  const HEAD = "This site's draft";
  const hash = b => {
    const h = new glue.FileHasher();
    h.update(b);
    return h.finish();
  };

  async function table(name) {
    if (!(await space.account.strict())) throw space.loginNeeded();
    const t = storage.table(name);
    await t.settled;
    return t;
  }
  const refused = (message, kind = "refused-expected") => Object.assign(new Error(message), { kind });
  const headOf = (t, id) => {
    const v = t.rows().find(r => r.key === id)?.value;
    if (!v) throw refused(`${HEAD} is not here. If it was made on another device, it may still be arriving.`, "not-yet");
    return JSON.parse(v);
  };
  const setHead = (t, id, more) => t.put(id, JSON.stringify({ ...headOf(t, id), ...more }));

  // ── A DRAFT IN PIECES: each says how many its unit has and which writing it is of, so half of one and half of another
  // (two devices, a write on its way) is seen, never read as a site. ──
  const unitRows = (id, part, unit, text) => {
    const n = Math.max(1, Math.ceil(text.length / PIECE));
    const stamp = newHex(4);
    return Array.from({ length: n }, (_, i) => [`${id}/${part}/${unit}/${i}`, `${n}|${stamp}|${text.slice(i * PIECE, (i + 1) * PIECE)}`]);
  };
  function unitsOf(t, id, part) {
    const from = `${id}/${part}/`;
    const all = new Map();
    for (const { key, value } of t.rows()) {
      if (!key.startsWith(from) || !value) continue;
      const cut = key.lastIndexOf("/");
      const unit = key.slice(from.length, cut);
      const [, n, stamp, text] = /^(\d+)\|(\w+)\|([^]*)$/.exec(value);
      (all.get(unit) ?? all.set(unit, []).get(unit))[Number(key.slice(cut + 1))] = { n: Number(n), stamp, text };
    }
    const out = {};
    for (const [unit, pieces] of all) {
      const { n, stamp } = pieces[0] ?? {};
      const own = pieces.slice(0, n ?? 0);
      if (!n || own.length < n || Array.from(own).some(p => p?.stamp !== stamp)) throw refused(`${HEAD} is still arriving. Try again in a moment.`, "not-yet");
      out[unit] = own.map(p => p.text).join("");
    }
    return out;
  }
  // (The rows of a unit past its new end, and those of a unit gone.)
  const leftOver = (t, id, part, unit, from) => t.rows().filter(({ key, value }) => value && key.startsWith(`${id}/${part}/${unit}/`) && Number(key.slice(key.lastIndexOf("/") + 1)) >= from).map(r => [r.key, null]);
  const written = (t, id, part, units) =>
    Object.entries(units).flatMap(([unit, text]) => {
      const rows = unitRows(id, part, unit, text);
      return [...rows, ...leftOver(t, id, part, unit, rows.length)];
    });

  const url = address => `${location.origin}/v1/contract/web/${address}/`;
  const shown = (id, h) => ({ id, name: h.name, at: h.at, made: h.made, address: h.address ?? null, url: h.address ? url(h.address) : null, live: h.live ?? null, changed: !!h.live && h.at > h.live });
  let looked = false;
  async function list() {
    const t = await table("sites");
    const all = t.rows().filter(r => r.value && /^[0-9a-f]{16}$/.test(r.key)).map(r => shown(r.key, JSON.parse(r.value))).sort((a, b) => b.at - a.at);
    // (Once a visit: each published one the network no longer has, put back.)
    if (!looked) ctx.background("sites: put back", (async () => {
      looked = true;
      for (const s of all.filter(x => x.live)) await ctx.optional("sites: put back", putBack(s.id), () => false);
    })());
    return all;
  }
  const nameIn = units => (units.site ? String(JSON.parse(units.site).name || "My site").slice(0, 100) : null);
  async function make({ units, pictures = {} }) {
    const t = await table("sites");
    const id = newHex(8);
    await t.putRows([...written(t, id, "d", units), [id, JSON.stringify({ name: nameIn(units), made: Date.now(), at: Date.now() })]]);
    for (const [name, blob] of Object.entries(pictures)) await keepPicture(id, name, blob);
    return id;
  }
  async function load(id, { live = false } = {}) {
    const t = await table("sites");
    const from = `${id}/m/`;
    return { ...shown(id, headOf(t, id)), units: unitsOf(t, id, live ? "p" : "d"), pictures: t.rows().filter(r => r.value && r.key.startsWith(from)).map(r => r.key.slice(from.length)) };
  }
  async function keepDraft(id, { units = {}, gone = [] }) {
    const t = await table("sites");
    const h = headOf(t, id);
    await t.putRows([...written(t, id, "d", units), ...gone.flatMap(u => leftOver(t, id, "d", u, 0)), [id, JSON.stringify({ ...h, name: nameIn(units) ?? h.name, at: Date.now() })]]);
    return true;
  }

  // ── PICTURES AND FONTS: private files of the account, named in the site by a short id ──
  const held = new Map(); // "<id>/<picture>" → Promise<Blob>
  async function keepPicture(id, picture, blob) {
    if (!/^[\w-]{1,40}$/.test(picture)) throw new Error("a picture's name here is letters and digits");
    const t = await table("sites");
    headOf(t, id);
    const ref = await files.put(new File([blob], picture, { type: blob.type }), { app: "builder", inline: blob.size <= 16000 });
    await t.put(`${id}/m/${picture}`, JSON.stringify(ref));
    held.set(`${id}/${picture}`, Promise.resolve(blob));
    return true;
  }
  function picture(id, name) {
    return ctx.cache(held, `${id}/${name}`, async () => {
      const ref = (await table("sites")).rows().find(r => r.key === `${id}/m/${name}`)?.value;
      if (!ref) throw refused("A picture of this site is still arriving. Try again in a moment.", "not-yet");
      return files.get(JSON.parse(ref));
    });
  }

  // ── A SITE MADE WHOLE from its units ──
  function whole(units, pictures) {
    const { order = [], ...site } = JSON.parse(units.site);
    const pages = order.map(pid => units[`page:${pid}`]).filter(Boolean).map(x => JSON.parse(x));
    if (!pages.length) throw refused(`${HEAD} has no page.`);
    return { styles: [], names: {}, ...site, pages, media: Object.fromEntries(pictures.map(p => [p, "here"])) };
  }
  const read = async blob => new Uint8Array(await blob.arrayBuffer());
  // (Media by link: the site's one script, `media-read/reader.js`, with its reader and the id of the pieces' contract in it.)
  async function mediaReader() {
    const [program, wasm, piece] = await Promise.all(["site-reader", "site-reader-wasm", "piece-wasm"].map(n => ctx.require(n)));
    const b64 = btoa(Array.from(wasm, c => String.fromCharCode(c)).join(""));
    return new TextEncoder().encode(`{\n${new TextDecoder().decode(program).replace("@PIECES@", hex(hash(piece))).replace("@READER@", b64)}}\n`);
  }
  // PICTURES KEPT LIGHT: everyone who opens a site downloads all of it first (onlyabrak, 12-29: "it will be small right?"),
  // so a large picture stays outside, as a file anyone can read, and only a small one is in the site: shown at once, the
  // other takes its place as it comes near. Done as a site is published: a draft's pictures are the person's alone.
  // `send`: those not outside yet are put there; without it (a site only weighed) they are taken as if they were.
  async function smaller(blob) {
    const b = await createImageBitmap(blob);
    const k = Math.min(1, SMALL / Math.max(b.width, b.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) });
    c.getContext("2d").drawImage(b, 0, 0, c.width, c.height);
    return { w: b.width, h: b.height, blob: await new Promise(done => c.toBlob(done, "image/webp", 0.7)) };
  }
  async function light(id, site, send) {
    const large = [];
    for (const name of build.usedMedia(site)) {
      const blob = await picture(id, name);
      const s = blob.size > LARGE ? await smaller(blob) : null;
      if (s?.blob && s.blob.size < blob.size * 0.7) large.push({ name, whole: blob, ...s });
    }
    if (!build.reads(site) && large.reduce((n, p) => n + p.whole.size - p.blob.size, 0) < WORTH) return new Map();
    const t = await table("sites");
    site.links = {};
    for (const { name, whole: blob, w, h } of large) {
      const key = `${id}/l/${name}`;
      let ref = JSON.parse(t.rows().find(r => r.key === key)?.value || "null");
      if (!ref && send) {
        ref = await openly(new File([blob], `${name}.webp`, { type: blob.type }));
        await t.put(key, JSON.stringify(ref));
      }
      site.links[name] = { ...(ref ?? { key: newHex(32), root: newHex(32), size: blob.size, name, type: blob.type }), w, h };
    }
    return new Map(large.map(p => [p.name, p.blob]));
  }
  async function filesOf(id, site, onProgress, sending = true) {
    const out = [];
    const small = await light(id, site, sending);
    const all = Object.entries(build.files(site, { base: location.pathname }));
    const text = new TextEncoder();
    const reader = build.reads(site) ? await mediaReader() : null;
    for (const [i, [name, value]] of all.entries()) {
      onProgress({ said: "Making the pages", p: (0.6 * i) / all.length });
      const kept = /^(pictures|fonts)\/([\w-]+)\./.exec(name);
      const bytes = name === "media.js" ? reader : kept ? await read((kept[1] === "pictures" && small.get(kept[2])) || (await picture(id, kept[1] === "fonts" ? site.files[Number(kept[2])].id : kept[2]))) : text.encode(value);
      out.push({ name, bytes });
    }
    return out;
  }
  // WHAT IT WOULD WEIGH, published as it is now: said before it is.
  async function weigh(id) {
    const { units, pictures } = await load(id);
    const list = await filesOf(id, whole(units, pictures), () => {}, false);
    const bytes = X.xz(F.tar(list)).length;
    const kind = f => /^(pictures|fonts)\//.exec(f.name)?.[1] ?? (f.name === "media.js" ? "reader" : "pages");
    const of = Object.fromEntries(["pages", "pictures", "fonts", "reader"].map(k => [k, X.xz(F.tar(list.filter(f => kind(f) === k))).length]));
    return { bytes, of, pictures: list.filter(f => f.name.startsWith("pictures/")).length };
  }

  // ── PUBLISHING ──
  async function seedOf(id) {
    const t = await table("site-keys");
    const had = t.rows().find(r => r.key === id)?.value;
    if (had) return bytes(JSON.parse(had).seed);
    const seed = crypto.getRandomValues(new Uint8Array(32));
    await t.put(id, JSON.stringify({ seed: hex(seed) }));
    return seed;
  }
  async function send(id, list, seq) {
    const seed = await seedOf(id);
    const params = F.params(Core.public_of(seed));
    const state = F.state({ web: X.xz(F.tar(list)), params, seq, hash, sign: m => Core.sign_with(seed, m) });
    if (state.length > MOST) throw refused(`This site is ${(state.length / 1048576).toFixed(1)} MB, and a site can be at most 3 MB. Take out a picture or a font, or use smaller ones.`);
    const [address, frames] = core.frames_put_as(await ctx.require("site-wasm"), params, state);
    const said = await ask(Array.from(frames), x => (x.kind === "put" && x.key === address) || x.kind === "refused", "a website put", 120000);
    if (said.kind !== "put") throw Object.assign(new Error(`Your node did not take the site: ${said.said}`), { kind: "refused" });
    return { address, bytes: state.length };
  }
  const nextSeq = h => Math.max((h.seq ?? 0) + 1, Math.floor(Date.now() / 1000));
  async function publish(id, onProgress = () => {}) {
    const t = await table("sites");
    const { units, pictures } = await load(id);
    const site = whole(units, pictures);
    // (Each page keeps the file name it is first published under.)
    site.names = Object.fromEntries([...build.fileNames(site)].slice(1).map(([p, name]) => [p.id, name]).filter(([pid]) => pid !== site.pages[0].id));
    const list = await filesOf(id, site, onProgress);
    onProgress({ said: "Sending it to your node", p: 0.7 });
    const seq = nextSeq(headOf(t, id));
    const { address, bytes: size } = await send(id, list, seq);
    onProgress({ said: "Saving", p: 0.95 });
    const now = Date.now();
    const kept = { ...units, site: JSON.stringify({ ...JSON.parse(units.site), names: site.names }) };
    const gone = Object.keys(unitsOf(t, id, "p")).filter(u => !Object.hasOwn(kept, u)).flatMap(u => leftOver(t, id, "p", u, 0));
    await t.putRows([...written(t, id, "p", kept), ...gone, ...written(t, id, "d", { site: kept.site }), [id, JSON.stringify({ ...headOf(t, id), address, seq, live: now, at: now })]]);
    return { address, url: url(address), bytes: size, names: site.names };
  }
  // PUT BACK where the network no longer has it: as it was last published, never the draft of today.
  async function putBack(id) {
    const t = await table("sites");
    const h = headOf(t, id);
    if (!h.address || (await node.read(Core.id_bytes(h.address), "a website of yours"))) return false;
    const { units, pictures } = await load(id, { live: true });
    const seq = nextSeq(h);
    await send(id, await filesOf(id, whole(units, pictures), () => {}), seq);
    await setHead(t, id, { seq });
    ctx.log("sites", { what: "a website of this person's was not on the network: put back" });
    return true;
  }

  // TAKEN DOWN: its address shows an empty page from now on (what is on the network can be replaced, not called back).
  const EMPTY = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Taken down</title></head><body style="font:18px system-ui;display:grid;place-items:center;min-height:90vh;margin:0"><p>This site was taken down by its owner.</p></body></html>`;
  async function remove(id) {
    const t = await table("sites");
    const h = headOf(t, id);
    if (h.address) await send(id, [{ name: "index.html", bytes: new TextEncoder().encode(EMPTY) }], nextSeq(h));
    await t.putRows(t.rows().filter(r => r.value && (r.key === id || r.key.startsWith(`${id}/`))).map(r => [r.key, null]));
    await (await table("site-keys")).remove(id);
    return true;
  }

  // ── MEDIA BY LINK is read by anyone who opens the site, so its file is one anyone can read: a public file is (its key
  // comes from its content alone); a private one is stored once more as one. ──
  const plain = r => ({ key: r.key, root: r.root, size: r.size, name: r.name, type: r.type });
  // (Its content's hash is on its reference; one from before that was so, if it is small, is read for it.)
  async function isPublic(r) {
    if (r.inline) return false;
    const h = /^[0-9a-f]{64}$/.test(r.h ?? "") ? bytes(r.h) : r.size < 1e6 ? hash(await read(await files.get(r))) : null;
    return !!h && hex(glue.file_key(h, new Uint8Array(0))) === r.key;
  }
  const linkOf = async ref => ((await isPublic(ref)) ? plain(ref) : null);
  async function openly(what, onProgress = () => {}) {
    const streams = what.type === (await ctx.require("video-studio")).MANIFEST;
    if (what.size > OPENLY) throw refused("This file is private and too large to copy here. Make it public in its own app first, then put it in the site.");
    if (streams) throw refused("This video is private. Make it public in its own app first, then put it in the site.");
    const blob = what instanceof Blob ? what : await files.get(what);
    const ref = await files.put(new File([blob], what.name ?? "file", { type: what.type }), { public: true, inline: false, app: "builder", onProgress });
    return plain(ref);
  }
  return { list, make, load, keepDraft, keepPicture, picture, weigh, publish, remove, linkOf, openly };
}
