// SITES, a service: THE WEBSITES A PERSON MAKES IN BUILDER — each one's draft, its own key, and its publishing. A site is a
// Freenet site of its own (the web contract, `site-wasm`), signed by A KEY OF ITS OWN, so its address stays the same however
// often it is published and has nothing to do with the person's identity. A draft can have several, each with a key of its
// own, and PERMANENT COPIES (`webapp-wasm`): their address is the hash of what they hold, so there is no key, and nobody,
// its maker included, can change one or take it down. `site-versions` says what was published from a draft.
//
// THE KEY NEVER LEAVES HERE: an app is given drafts and addresses, and what is signed is made here from the draft saved in
// the account (`site-build`) — never bytes an app hands over. So neither Builder's frame nor an agent let into a draft can
// publish anything else, or for anyone else.
//
// TABLES (the account's, sealed): `sites`, in rows small enough for one (a row holds 64 KiB) —
//   <id>                    { name, made, at, address, seq, live }   what the list shows
//   <id>/d/<unit>/<n>       the draft: the unit "site" (all but the pages), and "page:<pid>" for each — in pieces
//   <id>/p/<unit>/<n>       the same as last published: put back from it if the network loses the site (`site-versions`: a
//                           second address, or a permanent copy, has its own)
//   <id>/m/<picture>        where a picture or a font of it is (a private file: `files`)
// — and `site-keys`: <id> → { seed }, <id>/<version> → { seed }.
//
//   const sites = await ctx.require("sites");
//   await sites.list()                                   // [{ id, name, at, live, changed, listed, versions, url }], newest first:
//                                                        // versions: { id, kind, name, address, url, at, pinned, changed },
//                                                        // the pinned one first; url: that one's, else the newest's
//   await sites.look()                                   // each published one no longer on the network, put back; and
//                                                        // all of them handed to this node, to read once a day
//   await sites.make({ units, pictures })   →  id        // units: { "site": json, "page:home": json, … }; pictures: { id: blob }; added: { id: name }, those from this device
//   await sites.load(id)                                 // { units, pictures: [id] } (`live: true`: as last published)
//   await sites.keepDraft(id, { units, gone, name })     // what changed, saved
//   await sites.keepPicture(id, picture, blob, added)    // a picture or a font, kept (`added`: from this device, its name there: in Drive)
//   await sites.picture(id, picture)                     // …and read
//   await sites.saved(id, onLeft, { again })   // { wrong, said }, once its pictures are in the account (kept behind it)
//   await sites.weigh(id)  →  { bytes, of: { pages, pictures, fonts, reader }, pictures: how many }   // as it would be sent
//   await sites.publish(id, onProgress, { to, kind, name, pin, list })  →  what `list` says of it, and { address, url,
//                                                        // bytes, names, unsaid }. to: a version to replace (none: a new one,
//                                                        // `kind` "normal" or "permanent", with `name`); pin: the main one now;
//                                                        // list: the site on Builder's Everyone page (`site-listing`), or no
//                                                        // longer (none: as it is). unsaid: why that could not be done
//                                                        // It goes on whatever is closed; asked again meanwhile, it is joined
//   await sites.underway(id, onProgress)                 // …joined, one that is going on already: null, none is
//   await sites.isShown(id)   sites.urlOf(address)       // listed now?   the page of an address (null: it is not one)
//   await sites.show(id, on)   await sites.pin(id, version)   await sites.rename(id, version, name)   // → what `list` says
//   await sites.copyFile(id, version)                    // a permanent copy's exact bytes: { name, blob }
//   await sites.takeDown(id, version, { pin })           // one address: it shows an empty page; `pin`: the main one from now on
//   await sites.remove(id)                               // its draft and pictures; each address shows an empty page, permanent
//                                                        // copies stay
//   await sites.linkOf(ref)                              // a file's reference for a site to read it by (null: it is private)
//   await sites.openly(refOrFile, onProgress)  →  ref    // …a private one, or one from this device, made one anyone can read
export async function start(ctx) {
  const [storage, space, node, files, build, F, X, V, J] = await Promise.all(["storage", "space", "node", "files", "site-build", "site-file", "site-xz", "site-versions", "site-jobs"].map(n => ctx.require(n)));
  const fault = await ctx.require("fault");
  const { core, glue, ask, hex, bytes, newHex } = node;
  const Core = glue.CraftworksCore;
  const PIECE = 12000; // (letters: at most 36,000 bytes, with room for how a row is sealed)
  const MOST = 3 * 1024 * 1024; // Freenet's own advice for a website
  const SMALL_FILE = 2e6; // (sent again from its start costs less than keeping how far it is)
  const OPENLY = 200 * 1024 * 1024; // a private file made readable by all goes through this page's memory
  const WORTH = 60000; // a large picture is read by link (`site-build` lighter) where that takes more out of the site than the reader it needs brings in
  const HEAD = "This site's draft";
  const hash = b => {
    const h = new glue.FileHasher();
    h.update(b);
    return h.finish();
  };

  async function table(name) {
    if (!(await space.account.strict())) throw space.loginNeeded();
    const t = await storage.table(name);
    await t.settled;
    // (SETTLED is shown, not known: 12-30, some 500 rows came a second after it, and "no website" was taken for the answer.)
    if (!t.rows().length && !(await known(t)) && !t.rows().length) throw refused("Your websites are still arriving. Try again in a moment.", "not-yet");
    return t;
  }
  // READ WHOLE, every device's writing: what is decided on what is NOT in a table waits for it.
  const known = async t => storage.decided(await t.decided());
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
  const urlOf = address => (typeof address === "string" && /^[1-9A-HJ-NP-Za-km-z]{42,45}$/.test(address) ? url(address) : null);
  const isSite = r => r.value && /^[0-9a-f]{16}$/.test(r.key);
  function shown(t, id) {
    const h = headOf(t, id);
    const versions = V.versions(t.rows(), id, h).map(v => ({ id: v.id, kind: v.kind, name: v.name, address: v.address, url: url(v.address), at: v.at, pinned: v.pinned, changed: h.at > v.at }));
    const main = versions[0];
    const live = versions.length ? Math.max(...versions.map(v => v.at)) : null;
    return { id, name: h.name, at: h.at, made: h.made, versions, address: main?.address ?? null, url: main?.url ?? null, live, listed: h.listed ?? null, changed: !!live && h.at > live };
  }
  async function list() {
    const t = await table("sites");
    const all = t.rows().filter(isSite).map(r => ({ ...shown(t, r.key), left: owing(r.key).length })).sort((a, b) => Math.max(b.at, b.live) - Math.max(a.at, a.live));
    ctx.background("sites: put back", look());
    ctx.background("sites: large pictures left on their way", resume());
    return all;
  }
  // STILL THERE? Each published one the network no longer has is put back: once a page, as Builder is opened, and once a
  // day whatever is opened (`keep`), one at a time and behind what the person is doing. Whether all could be asked.
  let looked = null;
  const look = () => (looked ??= (async () => {
    const t = await table("sites");
    let all = await known(t);
    for (const { key: id } of t.rows().filter(isSite)) {
      for (const v of V.versions(t.rows(), id, headOf(t, id))) {
        await node.idle();
        await ctx.optional("sites: put back", putBack(id, v), () => (all = false));
      }
    }
    return (await onNode()) && all;
  })().catch(e => ((looked = null), Promise.reject(e))));
  // THE LARGE PICTURES of published ones, once a day (`keep`): each read, so that Freenet sees it used and gets back the
  // pieces that were missing; one that is gone is sent again. Only as the same file: the published site names it.
  async function lookOutside() {
    const t = await table("sites");
    if (await known(t)) for (const { key: id } of t.rows().filter(isSite)) if (live(t, id)) await node.idle(), await follow(id, true);
  }
  // READ ONCE A DAY BY THIS NODE ITSELF, with Craftworks closed too (`identity.keepOnNode`, as `keep` has the tables read):
  // a node lets go first of what nobody reads. The published site alone: a page reads its large pictures (`lookOutside`).
  async function onNode() {
    const t = await table("sites");
    if (!(await known(t))) return false; // (a list cut short would end the reading of the others)
    const ids = t.rows().filter(isSite).flatMap(r => V.versions(t.rows(), r.key, headOf(t, r.key))).map(v => hex(Core.id_bytes(v.address)));
    return (await (await ctx.require("identity")).keepOnNode("sites", ids))?.kept === true || !ids.length;
  }
  const nameIn = units => (units.site ? String(JSON.parse(units.site).name || "My site").slice(0, 100) : null);
  async function make({ units, pictures = {}, added = {} }) {
    const t = await table("sites");
    const id = newHex(8);
    await t.putRows([...written(t, id, "d", units), [id, JSON.stringify({ name: nameIn(units), made: Date.now(), at: Date.now() })]]);
    await Promise.all(Object.entries(pictures).map(([name, blob]) => keepPicture(id, name, blob, Object.hasOwn(added, name) ? added[name] : null)));
    return id;
  }
  // (`live`: a version, as it was last published.)
  async function load(id, { live = null } = {}) {
    const t = await table("sites");
    const from = `${id}/m/`;
    const units = unitsOf(t, id, live === null ? "d" : V.textOf(live));
    const here = t.rows().filter(r => r.value && r.key.startsWith(from)).map(r => r.key.slice(from.length));
    // (Its own copy lost with a closed page, a large one its published site shows is still there: the same picture.)
    here.push(...outsideOf(t, id).filter(p => !p.wait).map(p => p.name));
    const mine = owing(id).map(o => o.picture);
    const pictures = [...new Set([...here, ...mine])];
    const late = unsaved.get(id); // (what is not saved yet, as the page that made it has it)
    if (live === null && late) Object.assign(units, late.units), late.gone.forEach(u => delete units[u]);
    return { left: mine.length, ...shown(t, id), units, pictures, missing: build.named(units).filter(p => !pictures.includes(p)) };
  }
  // KEPT HERE UNTIL ITS SAVE IS ANSWERED: refused, it is thrown, and sent again by the page itself (5 s later, then twice as long each time, a minute at
  // most), the editor closed or not, with all that changed since. `load` gives it meanwhile. With nothing new, it is what waits, tried now. (1-2: one
  // refused said "Not saved" and was sent only with the next change; leaving the page then lost it without a word.)
  const unsaved = new Map(); // id → { units, gone, me, failed, timer, sending }
  async function keepDraft(id, { units = {}, gone = [] }) {
    if (!unsaved.has(id)) {
      if (!Object.keys(units).length && !gone.length) return true;
      unsaved.set(id, { units: {}, gone: new Set(), me: await space.me.strict(), failed: 0, timer: null, sending: null });
    }
    const u = unsaved.get(id);
    for (const [k, text] of Object.entries(units)) (u.units[k] = text), u.gone.delete(k);
    for (const k of gone) delete u.units[k], u.gone.add(k);
    clearTimeout(u.timer);
    return (u.sending ??= draftOut(id, u).finally(() => (u.sending = null)));
  }
  async function draftOut(id, u) {
    try {
      while (unsaved.get(id) === u) {
        if ((await space.me.strict()) !== u.me) throw refused("Not saved: another account is logged in now.");
        const t = await table("sites");
        const h = headOf(t, id);
        const [units, gone] = [{ ...u.units }, [...u.gone]];
        await ahead(() => t.putRows([...written(t, id, "d", units), ...gone.flatMap(k => leftOver(t, id, "d", k, 0)), [id, JSON.stringify({ ...h, name: nameIn(units) ?? h.name, at: Date.now() })]]));
        for (const [k, text] of Object.entries(units)) if (u.units[k] === text) delete u.units[k];
        gone.forEach(k => u.gone.delete(k));
        u.failed = 0;
        if (!Object.keys(u.units).length && !u.gone.size && unsaved.get(id) === u) unsaved.delete(id);
      }
      return true;
    } catch (e) {
      if (unsaved.get(id) === u) u.timer = setTimeout(() => ctx.background("sites: a draft saved again", keepDraft(id, {})), Math.min(5000 * 2 ** u.failed++, 60_000));
      throw e;
    }
  }

  // ── PICTURES AND FONTS: private files of the account, named in the site by a short id ──
  const held = new Map(); // "<id>/<picture>" → Promise<Blob>
  // IN DRIVE once, what the person added from this device (onlyabrak, 12-29: "every upload"): the file the site has, under the
  // name it had there. What came from Craftworks, with a template, or is made at Publish is not one of their uploads.
  // (Taken off Drive's list, it stays where the site reads it.)
  // (The page stays open for it, and "Saved" waits, as nothing lists them later; publishing does not wait. 12-29)
  const uploads = []; // [{ id: its website (null: none), ref, name, blob }], those saved and not listed yet
  let noting = false;
  async function noted(list) {
    const [uploaded, images] = await Promise.all(["uploaded", "image-studio"].map(n => ctx.require(n)));
    const refs = await Promise.all(list.map(async ({ ref, name, blob }) => {
      const preview = /^image\//.test(blob.type) ? await ctx.optional("sites: its small picture", images.thumbnail(blob), () => null) : null;
      return { ...ref, name, ...(preview ? { preview } : {}) };
    }));
    await uploaded.note(refs, { app: "builder" });
  }
  // (Those of one website together, once its last picture is saved.)
  async function inDrive() {
    if (noting) return;
    noting = true;
    while (uploads.length && !running) {
      const some = [...uploads];
      await ctx.optional("sites: listed in Drive", twice(() => noted(some)), () => null);
      uploads.splice(0, some.length);
    }
    noting = false;
    wake();
  }
  // KEPT BEHIND THE EDITOR: a picture is there to use at once, held by this page, and goes to the account while the person
  // works on (a save can take a minute on a busy node, and a website brings many). `saved` says how that stands, and the
  // page stays open, or the browser asks, until they are there.
  const owed = new Map(); // "<id>/<picture>" → { id, picture, blob, wrong: why it was not saved | null }
  const owing = id => [...owed.values()].filter(o => o.id === id);
  const waiting = new Set(); // (told when one of them is saved, or not)
  function wake() {
    for (const go of waiting) go();
    waiting.clear();
  }
  // (While a draft is being saved or a site published, that goes first, and few pictures beside it: none at all, and a slow
  // publishing kept the draft's own out of the account for as long as it took, to be lost by a reload.)
  const AT_ONCE = 8;
  const BESIDE = 3;
  let running = 0;
  let before = 0;
  async function ahead(run) {
    before++;
    try {
      return await run();
    } finally {
      before--;
      more();
    }
  }
  // (`added`: its name on the device the person added it from.)
  async function keepPicture(id, picture, blob, added = null) {
    if (!/^[\w-]{1,40}$/.test(picture)) throw new Error("a picture's name here is letters and digits");
    headOf(await table("sites"), id);
    held.set(`${id}/${picture}`, Promise.resolve(blob));
    owed.set(`${id}/${picture}`, { id, picture, blob, added: added && String(added).slice(0, 200), wrong: null, going: false });
    more();
    ctx.background("sites: said in the list", listed(id));
    return true;
  }
  function more() {
    for (const o of owed.values()) {
      if (running >= (before ? BESIDE : AT_ONCE)) return;
      if (o.going || o.wrong) continue;
      o.going = true;
      running++;
      ctx.background("sites: a picture kept", toAccount(o));
    }
  }
  // (A file whose sending was cut off goes on where it stopped when it is sent again, `files`: so once more by itself
  // before anything is said — of a website's many, one very slow save is likely.)
  const twice = async run => {
    const got = await ctx.optional("sites: sent, the first time", async () => ({ is: await run() }), () => null);
    return got ? got.is : run();
  };
  const row = files.together(async rows => (await table("sites")).putRows(rows)); // (their rows, those of many in one step)
  async function toAccount(o) {
    const key = `${o.id}/${o.picture}`;
    try {
      const ref = await twice(() => files.put(new File([o.blob], o.picture, { type: o.blob.type }), { app: "builder", inline: o.blob.size <= 16000, passing: true }));
      // (Its website deleted meanwhile: no row is left behind.)
      await row(`${o.id}/m/${o.picture}`, JSON.stringify(ref), () => owed.get(key) === o);
      if (owed.get(key) === o) owed.delete(key);
      if (o.added) uploads.push({ id: o.id, ref, name: o.added, blob: o.blob });
    } catch (e) {
      o.wrong = (await ctx.say(e)) ?? "It was stopped.";
    }
    o.going = false;
    running--;
    wake();
    more();
    ctx.background("sites: listed in Drive", inDrive());
  }
  // Until this website's pictures are in the account: `onLeft(n)` as they go; what is said if some could not be.
  async function saved(id, onLeft = () => {}, { again = false } = {}) {
    if (again) owing(id).forEach(o => (o.wrong = null)), more();
    for (;;) {
      const mine = owing(id);
      const left = mine.filter(o => !o.wrong).length; // (their place in Drive's list comes after: nothing of the website waits for it)
      if (!left) return { wrong: mine.length, said: mine[0]?.wrong ?? null };
      onLeft(left);
      await new Promise(go => waiting.add(go));
    }
  }
  // (In the header's list too, whatever app is open, once it takes a moment.)
  const telling = new Set();
  async function listed(id) {
    if (telling.has(id)) return;
    telling.add(id);
    await new Promise(r => setTimeout(r, 3000));
    const n = owing(id).length;
    const h = (await table("sites")).rows().find(r => r.key === id)?.value;
    const task = n && h ? jobs.own(id, JSON.parse(h).name, n, () => (ctx.background("sites: said in the list", listed(id)), saved(id, undefined, { again: true }))) : null;
    const { wrong, said } = await saved(id, left => task?.left(left));
    telling.delete(id);
    task?.over(wrong, said);
  }
  const busy = () => owed.size > 0 || uploads.length > 0 || unsaved.size > 0;
  (await ctx.require("drafts")).holds(busy);
  addEventListener("beforeunload", e => busy() && (e.preventDefault(), (e.returnValue = `${unsaved.size ? "Your last changes to a website" : "Pictures of your website"} are still being saved, and are lost if you leave.`)));
  function picture(id, name) {
    return ctx.cache(held, `${id}/${name}`, async () => {
      const t = await table("sites");
      const of = part => t.rows().find(r => r.key === `${id}/${part}/${name}`)?.value;
      const ref = of("m") ?? of("l");
      if (!ref) throw refused("A picture of this site is not here. If it was added on another device, it may still be arriving.", "not-yet");
      // (Nobody keeps a file. The one its site reads by link is the same picture, and visitors ask for that one.)
      return files.get(JSON.parse(ref)).catch(async e => {
        const outside = of("l");
        const same = outside && (await ctx.optional("sites: its copy outside", files.get(JSON.parse(outside)), () => null));
        if (!same) throw e;
        return same;
      });
    });
  }
  // EVERY PICTURE AND FONT A SITE NEEDS, there to be sent; else which are not, for the person to choose again.
  async function allThere(id, site) {
    const names = Object.keys(build.files(site, { base: location.pathname })).map(f => /^(pictures|fonts)\/([\w-]+)\./.exec(f)).filter(Boolean).map(([, kind, k]) => (kind === "fonts" ? site.files[Number(k)].id : k));
    const wrong = (await Promise.all(names.map(name => picture(id, name).then(() => null, e => ({ name, e }))))).filter(Boolean);
    if (!wrong.length) return;
    const other = wrong.find(w => w.e.kind !== "gone");
    if (other) throw other.e;
    const list = wrong.map(w => build.whichIs(site, w.name)).join(", ");
    throw refused(`${wrong.length === 1 ? "This is" : "These are"} no longer on the network: ${list}. Choose ${wrong.length === 1 ? "it" : "them"} again in the draft, then publish.`);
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
  // `send`: "new" names those as they will be outside; else they are named as they were (a site only weighed: as if).
  async function light(id, site, send) {
    const large = [];
    if (send === "new") named_.delete(id);
    for (const name of build.usedMedia(site)) {
      const blob = await picture(id, name);
      const s = await build.lighter(blob);
      if (s) large.push({ name, whole: blob, ...s });
    }
    if (!build.reads(site) && large.reduce((n, p) => n + p.whole.size - p.blob.size, 0) < WORTH) return new Map();
    const t = await table("sites");
    site.links = {};
    const outside = Object.fromEntries(large.map(({ name }) => [name, JSON.parse(t.rows().find(r => r.key === `${id}/l/${name}`)?.value || "null")]));
    if (send === "new") await nameOutside(id, large, outside);
    for (const { name, whole: blob, w, h } of large) site.links[name] = { ...plain(outside[name] ?? { key: newHex(32), root: newHex(32), size: blob.size, name, type: blob.type }), w, h };
    return new Map(large.map(p => [p.name, p.blob]));
  }
  // NAMED AT PUBLISH, SENT AFTER IT (`files.refOf`): the website is out with the small ones at once, and no slow piece holds it
  // up. A row with `wait` is of one not known to be there. EACH ONE IS READ then, not believed: one put before may be there
  // no more, and a node that is full answers "stored" and lets go of it. Not there: tried again after a while, and by the
  // next page (`resume`). (`b`: a public file's burn hash, so that a read puts back the pieces it did without.)
  const named_ = new Map(); // website → the rows of its large pictures, written with what is published
  async function nameOutside(id, large, outside) {
    const rows = [];
    for (const p of large) {
      const ref = plain(await files.refOf(webp(p.name, p.whole)));
      const had = outside[p.name];
      if (had?.key === ref.key && had.root === ref.root) continue;
      outside[p.name] = ref;
      rows.push([`${id}/l/${p.name}`, JSON.stringify({ ...ref, wait: 1 })]);
    }
    named_.set(id, rows);
  }
  const webp = (name, blob) => new File([blob], `${name}.webp`, { type: blob.type });
  const isGone = ref => files.get({ ...ref, b: "0".repeat(64) }).then(() => false, e => e.kind === "gone");
  const sendOpen = async (name, blob) => plain(await files.put(webp(name, blob), { public: true, inline: false, app: "builder", exact: true }));
  const outsideOf = (t, id) => t.rows().filter(r => r.value && r.key.startsWith(`${id}/l/`)).map(r => {
    const { wait = 0, ...ref } = JSON.parse(r.value);
    return { name: r.key.slice(id.length + 3), wait, ref };
  });
  // Whether one is there, or can't be helped.
  async function thereNow(id, { name, wait, ref }) {
    if (!wait && !(await isGone(ref))) return true;
    const now = await sendOpen(name, await picture(id, name));
    if (now.root !== ref.root) return ctx.log("sites", { what: "a large picture that was gone can't be sent as the same file: publish the website again" }), true;
    return !(await isGone(ref));
  }
  const AGAIN = [60e3, 300e3, 900e3];
  const coming = new Map(); // website → how many of its large pictures are on their way, while this page sends them
  const following = new Map(); // website → { done, quit }
  // (`every`: those thought to be there are looked at too, and one going on for the website as it was before stops.)
  function follow(id, every = false) {
    if (following.has(id) && !every) return following.get(id).done;
    following.get(id)?.quit();
    const me = { over: false };
    const quits = new Promise(go => (me.quit = () => ((me.over = true), go())));
    following.set(id, me);
    return (me.done = sendAfter(id, every, me, quits).finally(() => following.get(id) === me && (coming.delete(id), following.delete(id), wake())));
  }
  async function sendAfter(id, every, me, quits) {
    const t = await table("sites");
    let list = outsideOf(t, id).filter(p => every || p.wait);
    const waits = () => list.filter(p => p.wait).length;
    const task = waits() ? jobs.pictures(id, headOf(t, id).name, waits(), () => follow(id)) : null;
    const tell = () => !me.over && (coming.set(id, waits()), task?.left(waits()), wake());
    const end = () => (me.over ? task?.drop() : task?.over(waits()));
    // (The draft's own copies first: what isn't in the account is lost with this page, and visitors have a smaller copy.)
    await Promise.race([quits, saved(id)]);
    const round = async () => {
      if (!list.length || me.over) return;
      tell();
      const queue = [...list];
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let p; !me.over && (p = queue.shift()); ) {
          if (!(await ctx.optional("sites: a large picture sent", thereNow(id, p), () => false))) continue;
          list = list.filter(x => x !== p);
          tell();
          const { name, wait, ref } = p;
          const key = `${id}/l/${name}`;
          const still = () => t.rows().some(r => r.key === key && r.value && JSON.parse(r.value).root === ref.root);
          if (wait) ctx.background("sites: a large picture is there", row(key, JSON.stringify(ref), still));
        }
      }));
      if (list.length && !me.over) throw new fault.Fault("transient", "large pictures of a website", { message: `${list.length} not there yet` });
    };
    // (Tried again by the one policy; quit, nobody waits for its next try, which finds it over.)
    const tries = fault.attempt("sites", "sending a website's large pictures", round, { policy: { transient: { tries: AGAIN.length + 1, wait: n => AGAIN[n] } } });
    await ctx.optional("sites: its large pictures", Promise.race([quits, tries]), () => null);
    end();
  }
  // Until none is on its way: `onLeft(n)` as they go. Those an earlier page left are gone on with.
  async function arrived(id, onLeft = () => {}) {
    const t = await table("sites");
    if (!(await known(t)) || !live(t, id)) return;
    if (!following.has(id) && outsideOf(t, id).some(p => p.wait)) ctx.background("sites: its large pictures", follow(id));
    while (following.has(id)) {
      onLeft(coming.get(id) ?? 0);
      await new Promise(go => waiting.add(go));
    }
    onLeft(0);
  }
  const live = (t, id) => V.versions(t.rows(), id, headOf(t, id)).length > 0;
  async function resume() {
    const t = await table("sites");
    await jobs.resume(t);
    if (await known(t)) for (const { key: id } of t.rows().filter(isSite)) if (live(t, id) && outsideOf(t, id).some(p => p.wait)) await follow(id);
  }
  async function filesOf(id, site, onProgress, sending = "as it was") {
    const out = [];
    onProgress({ said: "Getting its pictures and fonts from your account", p: 0.1 });
    await allThere(id, site);
    onProgress({ said: "Making smaller copies of its large pictures", p: 0.2 });
    const small = await light(id, site, sending);
    const all = Object.entries(build.files(site, { base: location.pathname }));
    const text = new TextEncoder();
    const reader = build.reads(site) ? await mediaReader() : null;
    for (const [i, [name, value]] of all.entries()) {
      onProgress({ said: `Making the pages and files: ${i + 1} of ${all.length}`, p: 0.3 + (0.3 * i) / all.length });
      const kept = /^(pictures|fonts)\/([\w-]+)\./.exec(name);
      const bytes = name === "media.js" ? reader : kept ? await read((kept[1] === "pictures" && small.get(kept[2])) || (await picture(id, kept[1] === "fonts" ? site.files[Number(kept[2])].id : kept[2]))) : text.encode(value);
      out.push({ name, bytes });
    }
    return out;
  }
  // WHAT IT WOULD WEIGH, published as it is now: said before it is.
  async function weigh(id) {
    const { units, pictures, missing } = await load(id);
    const list = await filesOf(id, whole(units, pictures), () => {}, false);
    const bytes = X.xz(F.tar(list)).length;
    const kind = f => /^(pictures|fonts)\//.exec(f.name)?.[1] ?? (f.name === "media.js" ? "reader" : "pages");
    const of = Object.fromEntries(["pages", "pictures", "fonts", "reader"].map(k => [k, X.xz(F.tar(list.filter(f => kind(f) === k))).length]));
    return { bytes, of, pictures: list.filter(f => f.name.startsWith("pictures/")).length, missing: missing.length };
  }

  // ── PUBLISHING, behind what the person does (`site-jobs`) ──
  // (`textOf`: which draft it is. The files' names are no change of it.)
  const draftOf = (t, id) => {
    const { site, ...pages } = unitsOf(t, id, "d");
    const { names: _n, ...rest } = JSON.parse(site);
    return hex(hash(new TextEncoder().encode(JSON.stringify([rest, Object.entries(pages).sort()])))).slice(0, 32);
  };
  const jobs = J({ table, textOf: draftOf, nameOf: (t, id) => headOf(t, id).name, run: (...a) => ahead(() => published(...a)) });
  async function seedOf(id, { id: v, address }) {
    const t = await table("site-keys");
    const held = () => t.rows().find(r => r.key === V.keyOf(id, v))?.value;
    const had = held() ?? ((await known(t)), held());
    if (had) return bytes(JSON.parse(had).seed);
    // (Never a second one for an address there is: it would be another address, and the first could not be changed again.)
    if (address || !(await known(t))) throw refused("The key of this website’s address is not here yet. It may still be arriving. Try again in a moment.", "not-yet");
    const seed = crypto.getRandomValues(new Uint8Array(32));
    await t.put(V.keyOf(id, v), JSON.stringify({ seed: hex(seed) }));
    return seed;
  }
  async function put([address, frames]) {
    const said = await ask(Array.from(frames), x => (x.kind === "put" && x.key === address) || x.kind === "refused", "a website put", 120000);
    if (said.kind !== "put") throw Object.assign(new Error(`Your node did not take the site: ${said.said}`), { kind: "refused" });
    return address;
  }
  const fits = state => {
    if (state.length > MOST) throw refused(`This site is ${(state.length / 1048576).toFixed(1)} MB, and a site can be at most 3 MB. Take out a picture or a font, or use smaller ones.`);
    return state;
  };
  async function send(id, v, list, seq) {
    const seed = await seedOf(id, v);
    const params = F.params(Core.public_of(seed));
    const state = fits(F.state({ web: X.xz(F.tar(list)), params, seq, hash, sign: m => Core.sign_with(seed, m) }));
    return { address: await put(core.frames_put_as(await ctx.require("site-wasm"), params, state)), bytes: state.length };
  }
  // A PERMANENT COPY: its address is the hash of these bytes. They are kept in the account too, as they can't be made again
  // for sure (a picture gone, another Builder): with them anyone can put the copy back at the address it had.
  const copyFrames = async state => core.frames_put_as(await ctx.require("webapp-wasm"), hash(state), state);
  async function sendCopy(t, id, list) {
    const state = fits(F.plain(X.xz(F.tar(list))));
    const frames = await copyFrames(state);
    const had = V.versions(t.rows(), id, headOf(t, id)).find(v => v.address === frames[0]);
    const file = had?.file ?? (await twice(() => files.put(new File([state], "copy", { type: "application/octet-stream" }), { app: "builder", inline: false, passing: true })));
    return { address: await put(frames), bytes: state.length, file, had };
  }
  const nextSeq = v => Math.max((v?.seq ?? 0) + 1, Math.floor(Date.now() / 1000));
  const versionOf = (t, id, v) => {
    const had = V.versions(t.rows(), id, headOf(t, id)).find(x => x.id === v);
    if (!had) throw refused("This version is not here. If it was published on another device, it may still be arriving.", "not-yet");
    return had;
  };
  const record = ({ kind, name, address, at, made, seq, file }) => ({ kind, name, address, at, made, ...(file ? { file } : { seq }) });
  const named = name => String(name ?? "").trim().slice(0, 60) || "Untitled";
  // (A new address is written down before it is used: cut off, the next try goes on with its key, and none is left online
  // that nothing here knows of.)
  async function place(t, id, name) {
    if (!headOf(t, id).address) return { id: V.FIRST };
    const again = V.begun(t.rows(), id);
    const v = again ?? newHex(8);
    if (!again) await t.put(`${id}/v/${v}`, JSON.stringify({ kind: "normal", name }));
    return { id: v };
  }
  async function sent(t, id, list, { to, kind, name }) {
    if (kind === "permanent") {
      const { had, ...copy } = await sendCopy(t, id, list);
      return { kind, made: Date.now(), ...had, id: had?.id ?? newHex(8), name, ...copy };
    }
    const v = to ? versionOf(t, id, to) : { kind, name, made: Date.now(), ...(await place(t, id, name)) };
    const seq = nextSeq(v);
    return { ...v, ...(await send(id, v, list, seq)), seq };
  }
  // (`over`: rows that go with what says it is published. The draft may be changed while this goes on: it is published as it
  // was when it was asked for, and what changed since is a change.)
  async function published(id, onProgress, { to = null, kind = "normal", name = null, pin = false, list: onList = null }, over) {
    const t = await table("sites");
    const at = Date.now();
    if (to && versionOf(t, id, to).kind !== "normal") throw refused("A permanent copy can’t be changed. Publish a new one.");
    const { units, pictures } = await load(id);
    const site = whole(units, pictures);
    // (Each page keeps the file name it is first published under.)
    site.names = Object.fromEntries([...build.fileNames(site)].slice(1).map(([p, n]) => [p.id, n]).filter(([pid]) => pid !== site.pages[0].id));
    const list = await filesOf(id, site, onProgress, "new");
    onProgress({ said: `Sending the website to your node (${(list.reduce((n, f) => n + f.bytes.length, 0) / 1048576).toFixed(1)} MB before packing), and waiting until it has it`, p: 0.7 });
    const { bytes: size, ...v } = await sent(t, id, list, { to, kind, name: named(name) });
    onProgress({ said: "Saving in your account that it is published", p: 0.95 });
    const kept = { ...units, site: JSON.stringify({ ...JSON.parse(units.site), names: site.names }) };
    const part = V.textOf(v.id);
    const gone = Object.keys(unitsOf(t, id, part)).filter(u => !Object.hasOwn(kept, u)).flatMap(u => leftOver(t, id, part, u, 0));
    const h = headOf(t, id);
    const main = pin ? v.id : V.pinOf(h);
    await t.putRows([...(named_.get(id) ?? []), ...written(t, id, part, kept), ...gone, ...written(t, id, "d", { site: JSON.stringify({ ...JSON.parse(unitsOf(t, id, "d").site), names: site.names }) }), ...V.said(id, h, v.id, record({ ...v, at }), main), ...over]);
    named_.delete(id);
    ctx.background("sites: its large pictures", follow(id, true));
    ctx.background("sites: read by this node", onNode());
    // (Published is published: a list that could not be changed is said, no more. Another version than the one everyone
    // sees leaves the list as it is.)
    let unsaid = null;
    if (onList !== null && (onList ? main === v.id || !h.listed : h.listed)) {
      onProgress({ said: onList ? "Putting it on the Everyone page" : "Taking it off the Everyone page", p: 0.98 });
      await show(id, onList).catch(async e => (unsaid = (await ctx.say(e)) ?? "It was stopped."));
    }
    return { ...shown(t, id), version: v.id, address: v.address, url: url(v.address), bytes: size, names: site.names, unsaid, coming: outsideOf(t, id).filter(p => p.wait).length };
  }
  // PUT BACK where the network no longer has it: as it was last published, never the draft of today. (Under the number it
  // had: a newer one, published on another device and not read here yet, stays the newer one.)
  async function putBack(id, v) {
    if (await node.read(Core.id_bytes(v.address), "a website of yours")) return false;
    if (v.kind === "permanent") await put(await copyFrames(await read(await files.get(v.file))));
    else {
      const { units, pictures } = await load(id, { live: v.id });
      await send(id, v, await filesOf(id, whole(units, pictures), () => {}), v.seq);
    }
    ctx.log("sites", { what: `a website of this person's (${v.kind}) was not on the network: put back` });
    return true;
  }
  // (The one in the account, else the one the network has: the same bytes.)
  async function copyFile(id, version) {
    const t = await table("sites");
    const v = versionOf(t, id, version);
    const blob = await files.get(v.file).catch(async e => {
      if (!(await node.read(Core.id_bytes(v.address), "a permanent copy"))) throw e;
      return new Blob([core.held_state(hex(Core.id_bytes(v.address)))]);
    });
    return { name: `${headOf(t, id).name}, ${v.name}, ${v.address}.bin`, blob };
  }

  // LISTED for everyone: the site, opening the version its maker pinned as that was last published (never the draft of
  // today); or no longer.
  const listing = () => ctx.require("site-listing");
  const isShown = async id => (ref => !!ref && listing().then(l => l.has(ref)))(headOf(await table("sites"), id).listed);
  async function show(id, on) {
    const t = await table("sites");
    const h = headOf(t, id);
    if (!on && !h.listed) return shown(t, id);
    const l = await listing();
    if (!on) return await l.remove(h.listed), await setHead(t, id, { listed: null, pin: V.pinOf(h) }), shown(t, id);
    const main = V.pinOf(h);
    if (!main) throw refused("Pin a version first: it is the one everyone opens.");
    const { units, pictures } = await load(id, { live: main });
    const thin = async name => {
      const blob = await picture(id, name);
      const s = /^image\//.test(blob.type) && (await build.lighter(blob))?.blob;
      return s?.type === "image/webp" && s.size < blob.size ? s : blob;
    };
    const listed = await l.put({ site: whole(units, pictures), address: versionOf(t, id, main).address, picture: thin, had: h.listed });
    await setHead(t, id, { listed, pin: main });
    return shown(t, id);
  }
  async function pin(id, version) {
    const t = await table("sites");
    versionOf(t, id, version);
    await setHead(t, id, { pin: version });
    return headOf(t, id).listed ? show(id, true) : shown(t, id);
  }
  async function rename(id, version, name) {
    const t = await table("sites");
    await t.putRows(V.said(id, headOf(t, id), version, record({ ...versionOf(t, id, version), name: named(name) })));
    return shown(t, id);
  }

  // TAKEN DOWN: its address shows an empty page from now on (what is on the network can be replaced, not called back).
  const EMPTY = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Taken down</title></head><body style="font:18px system-ui;display:grid;place-items:center;min-height:90vh;margin:0"><p>This site was taken down by its owner.</p></body></html>`;
  const empty = (id, v) => send(id, v, [{ name: "index.html", bytes: new TextEncoder().encode(EMPTY) }], nextSeq(v));
  const under = (t, from) => t.rows().filter(r => r.value && r.key.startsWith(from)).map(r => [r.key, null]);
  async function takeDown(id, version, { pin: next = null } = {}) {
    const t = await table("sites");
    const v = versionOf(t, id, version);
    if (v.kind !== "normal") throw refused("A permanent copy can’t be taken down.");
    if (v.pinned && next) await pin(id, next);
    else if (v.pinned) await show(id, false);
    await empty(id, v);
    const { first: _f, address: _a, live: _l, seq: _s, ...h } = headOf(t, id);
    const head = { ...(version === V.FIRST ? h : headOf(t, id)), pin: v.pinned ? next : V.pinOf(headOf(t, id)) };
    await t.putRows([...under(t, `${id}/${V.textOf(version)}/`), ...(version === V.FIRST ? [] : [[`${id}/v/${version}`, null]]), [id, JSON.stringify(head)]]);
    await (await table("site-keys")).remove(V.keyOf(id, version));
    ctx.background("sites: read by this node", onNode());
    return shown(t, id);
  }
  async function remove(id) {
    const t = await table("sites");
    const h = headOf(t, id);
    if (h.listed) await (await listing()).remove(h.listed);
    for (const v of V.versions(t.rows(), id, h)) if (v.kind === "normal") await empty(id, v);
    for (const o of owing(id)) owed.delete(`${id}/${o.picture}`);
    clearTimeout(unsaved.get(id)?.timer);
    unsaved.delete(id);
    await t.putRows([[id, null], ...under(t, `${id}/`)]);
    const keys = await table("site-keys");
    await keys.putRows([[id, null], ...under(keys, `${id}/`)]);
    ctx.background("sites: read by this node", onNode());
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
  const putOpen = (file, onProgress = () => {}) => files.put(file, { public: true, inline: false, app: "builder", onProgress, passing: file.size < SMALL_FILE });
  async function openly(what, onProgress = () => {}) {
    const streams = what.type === (await ctx.require("video-studio")).MANIFEST;
    if (what.size > OPENLY) throw refused("This file is private and too large to copy here. Make it public in its own app first, then put it in the site.");
    if (streams) throw refused("This video is private. Make it public in its own app first, then put it in the site.");
    const added = what instanceof Blob;
    const blob = added ? what : await files.get(what);
    const ref = await putOpen(new File([blob], what.name ?? "file", { type: what.type }), onProgress);
    if (added) uploads.push({ id: null, ref: { ...ref, pub: true }, name: ref.name, blob }), ctx.background("sites: listed in Drive", inDrive());
    return plain(ref);
  }
  return { list, look, lookOutside, resume, arrived, make, load, keepDraft, keepPicture, saved, picture, weigh, publish: jobs.publish, underway: jobs.underway, isShown, show, pin, rename, copyFile, takeDown, urlOf, remove, linkOf, openly };
}
