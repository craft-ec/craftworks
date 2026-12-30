// DRIVE STORE, a capability: the catalogue of FILES. Every file uploaded is listed in its uploader's PERSONAL Drive and,
// uploaded in a SPACE that uses Drive, in that space's Drive — each entry an ITEM of kind `file` (`items`: the same
// path, access control and audience as a post), holding the file's reference (`files`), with its folder and where it
// came from (an app) in `meta`. An empty folder made in Drive is an item of kind `folder`. A file attached from Drive is
// its reference given to the item: its readers read it; nothing is uploaded again. Removing an entry stops listing the
// file (its pieces are kept or not by Lifecycle, like everything else).
//
//   const drive = await ctx.require("drive-store");
//   const ref = await drive.upload(file, { space, public, from, onProgress })   // put (`files`) and listed
//   await drive.add(ref, { space, from, folder, public })  // list a reference already made (a file saved from a message)
//   await drive.note([ref], { app, space })              // files sent in a message, a mail, a comment (`uploaded`): listed
//   await drive.forget(id)                              // one of those taken off the list
//   await drive.list(space)                             // [{ id, ref, at, folder, from, aud, pub }], newest first (null: yours)
//   await drive.folders(space)                          // ["/", "/Photos", …]
//   await drive.mkdir(space, path)   await drive.move(space, id, folder)   await drive.remove(space, id)
//   await drive.folderInto(group, path, space)          // a folder SHARED: what is under it moved into its group (`share`)
// A SHARED FOLDER (`share`: its own group) holds everything under its path: added, moved or made there, it goes into
// the folder's group and has its people and roles; moved out, back to the place.
//   await drive.onChange(space, fn)
//   await drive.drives()                                // the spaces whose Drive this person can pick (Drive in use)
// THE FILES OF ITEMS made in other apps, as a Drive's rows: read-only, each opened at its item's page.
const rowsOf = (its, { kinds, items, typeFolder, isOpen, isMedia }) =>
  its.flatMap(it => {
    const app = kinds.domain(it.kind);
    const own = { at: it.at, from: { app }, pub: isOpen(it), item: it.ref, page: items.pageOf(it.ref, it.kind), readOnly: true };
    return (it.files ?? []).map((ref, i) => ({ ...own, id: `${it.ref}#${i}`, ref, folder: isMedia(app) ? `/${kinds.domainName(app)}` : typeFolder(ref) }));
  });
// …and what was sent that no item lists (`uploaded`): opened where it is, taken off the list by `forget`.
const SENT = { chat: "Sent in Chat", mail: "Sent by mail", builder: "In a website" };
const sentRows = (list, typeFolder) => list.map(x => ({ id: `sent:${x.id}`, ref: x.ref, at: x.at, folder: typeFolder(x.ref), from: { app: x.app }, pub: !!x.ref.pub, sent: x.id, where: SENT[x.app] ?? "In a comment or draft", readOnly: true }));
// EACH UPLOAD ONCE, whatever holds it: Drive's own entry, else the item that is it (a photo, a video: `isIt`), else what
// it is in. (Drive's own entry private, the file in something public: `open` — anyone can open it already.)
async function onceEach(own, views, others, keysOf, isIt) {
  const keys = await Promise.all(own.map(r => keysOf(r.ref)));
  const seen = new Set(keys.flat());
  const open = new Set();
  const out = [];
  for (const r of [...views.filter(isIt), ...views.filter(r => !isIt(r)), ...others]) {
    const its = await keysOf(r.ref);
    if (r.pub) its.forEach(k => open.add(k));
    if (!its.some(k => seen.has(k))) out.push(r);
    its.forEach(k => seen.add(k));
  }
  own.forEach((r, i) => (r.open = r.pub || keys[i].some(k => open.has(k))));
  return out;
}
export async function start(ctx) {
  const [space, files, roles, kinds, items, sh, uploaded] = await Promise.all(["space", "files", "roles", "kinds", "items", "share", "uploaded"].map(n => ctx.require(n)));
  const shared = space.shared;
  // A space HAS a Drive only when it uses the Drive app (an `app` act); yours always.
  const usesDrive = async sp => !shared(sp) || (await ctx.optional("drive-store: roles.of", roles.of(sp).then(async r => (await r.apps()).includes("drive")), () => false));
  // THE DRIVES this person can pick from: theirs, and every space they are in that uses Drive.
  async function drives() {
    const all = (await space.mine()).filter(s => s.kind === "server" && !space.isGroup(s));
    const on = await Promise.all(all.map(usesDrive));
    return all.filter((_, i) => on[i]);
  }
  const me = async () => space.me.strict();
  // A DRIVE's PLACE: the space's (or yours) — and its SHARED groups (`share`: a shared file or FOLDER is its own group,
  // `item:<space>/<id>` in a space, `item:<id>` of a person): a space's Drive reads the groups naming it; yours, those
  // naming no space (yours, and what people shared with you).
  const groupsOf = async sp => {
    return (await sh.groups()).filter(g => sh.parentId(g) === (shared(sp) ? sp.id : null));
  };
  const base = async sp => (shared(sp) ? { spaces: [sp] } : { people: [await me()] });
  const place = async sp => {
    const b = await base(sp);
    return { ...b, spaces: [...(b.spaces ?? []), ...(await groupsOf(sp))] };
  };
  const under = (f, path) => f === path || f.startsWith(`${path === "/" ? "" : path}/`);
  const groupIdOf = ref => (String(ref).startsWith("space:") ? String(ref).slice(6, String(ref).indexOf("/")) : null);
  // THE SHARED FOLDER a path is in (the deepest), as its group — or null: the place's own.
  async function folderGroup(sp, path) {
    const gs = await groupsOf(sp);
    if (!gs.length) return null;
    const fs = (await items.inPlaces.strict({ spaces: gs }, "folder", { withVotes: false })).filter(f => under(clean(path), clean(f.meta?.folder)));
    const deepest = fs.sort((a, b) => clean(b.meta?.folder).length - clean(a.meta?.folder).length)[0];
    return deepest ? gs.find(g => g.id === groupIdOf(deepest.ref)) ?? null : null;
  }
  const hex = (await ctx.require("node")).hex;
  // A FILE's id: its own (its first index root; an inline file's own hash) — the same file listed twice is one entry.
  // (`hex` is the page's: over the bridge it gives a promise, in the page the words. Not awaited, no small file was listed.)
  const fidOf = async ref => ref.id ?? ref.root ?? (await hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ref.inline ?? "")))).slice(0, 32);
  const clean = f => `/${String(f ?? "").split("/").map(x => x.trim()).filter(Boolean).join("/")}`;
  // WHERE A FILE GOES with no folder named — uploaded through another app (a photo in a post, audio in a message, a
  // video): the folder of WHAT IT IS (`kinds`: /Videos, /Audio, /Images, /Documents, /Files), whichever app it came
  // through. Uploaded IN Drive: where it was put (Drive always names its folder).
  const typeFolder = ref => `/${kinds.domainName(kinds.ofType(ref?.type))}`;
  // WHO SEES an entry: as the file is (public — put in the clear — or not): yours public or only you, a space's public
  // or its members.
  const audienceOf = (sp, pub) => (pub ? "public" : shared(sp) ? "members" : "private");

  // THE ENTRIES of a Drive (items of kind `file`; `folder`: an empty folder).
  const entries = async (sp, kind = "file") => items.inPlaces.strict(await place(sp), kind, { withVotes: false });
  // THE LIST: Drive's own entries (uploaded or saved in Drive: moved, removed, seen as set here) — and, READ-ONLY, the
  // files of the items made in other apps (a video, a track, an image in a post), each in the folder of what its item
  // is (/Videos, /Audio, /Images), else of what the file is: a VIEW, never a second entry. Who sees one, its edits and
  // its removal are its item's, in its app (`page`: its item's page — `items.pageOf`).
  const MEDIA = new Set(kinds.media().map(m => m.domain));
  // (Read by anyone: a profile's item unless private; a space's only when it is public there.)
  const isOpen = it => (it.board ? !!it.pub : !it.private);
  // (A template's file, and a website's, is its app's own writing, nothing to open here.)
  const VIEWED = [...kinds.all()].filter(k => !["file", "folder", "template", "website"].includes(k));
  const viewsOf = its => rowsOf(its, { kinds, items, typeFolder, isOpen, isMedia: d => MEDIA.has(d) });
  // YOURS: what you made in ANY place, a space's too (12-29: only your own profile was read, so a picture posted in a space
  // was in no Drive of yours), with what was shared with you.
  const viewed = async sp => {
    if (shared(sp)) return viewsOf(await items.inPlaces(await place(sp), VIEWED, { withVotes: false }));
    const [mine, withMe] = await Promise.all([items.feed({ yours: true }, { kinds: VIEWED, sort: "new", window: "all", partly: true }), groupsOf(null).then(gs => (gs.length ? items.inPlaces({ spaces: gs }, VIEWED, { withVotes: false }) : []))]);
    const once = new Set();
    return ctx.stated(viewsOf([...mine, ...withMe].filter(it => !once.has(it.ref) && once.add(it.ref))), mine.state);
  };
  async function list(sp = null, { person = null, discover = false } = {}) {
    // SOMEONE ELSE's files — a person's (their space: what you may read) or DISCOVER's (anyone's public ones): read
    // only, by the same reads as every app's (`items`); Discover's in one folder (each person's folders are theirs).
    if (discover || person) {
      const its = discover ? await items.list.strict({ discover: true }, "new", "file") : await items.inPlaces.strict({ people: [person] }, "file", { withVotes: false });
      return its.filter(it => it.files?.[0]).map(it => ({ id: it.ref, ref: it.files[0], at: it.at, folder: discover ? "/" : clean(it.meta?.folder), by: it.by, readOnly: true, others: true }));
    }
    // (Asked for together: none of the three is needed to ask for the next.)
    const [mine, views, sent] = await Promise.all([entries(sp), viewed(sp), shared(sp) ? [] : uploaded.list()]);
    const own = mine
      .map(it => {
        const ref = it.files?.[0];
        if (!ref) return null;
        return { id: it.ref, ref, at: it.at, folder: clean(it.meta?.folder), from: it.meta?.from ?? null, pub: isOpen(it), aud: it.aud ?? (it.private ? "private" : null), mayEdit: it.mayEdit !== false };
      })
      .filter(Boolean);
    const rest = shared(sp) ? views : await onceEach(own, views, sentRows(sent, typeFolder), uploaded.keysOf, r => MEDIA.has(r.from?.app));
    return ctx.stated([...own, ...rest].sort((a, b) => b.at - a.at), views.state);
  }

  async function add(ref, { space: sp = null, from = null, folder = null, public: pub = !!ref?.public, audience = null, at = Date.now(), write = null } = {}) {
    // A file another app made (a video, a post's image): its item lists it (`list`'s views), or `uploaded` — not a second entry.
    if (from?.app && from.app !== "drive" && !from.saved) return null;
    const fid = await fidOf(ref);
    const meta = { folder: clean(folder ?? (from?.app === "drive" ? "/" : typeFolder(ref))), fid, ...(from ? { from } : {}) };
    // IN A SHARED FOLDER: its group holds it (its people and roles, inherited) — one entry, its file adopted there.
    const fg = await folderGroup(sp, meta.folder);
    if (fg) {
      const had = (await items.inPlaces.strict({ spaces: [fg] }, "file", { withVotes: false })).find(it => it.meta?.fid === fid);
      if (had) return had.ref;
      // (Its file put in the group by `submit`.)
      return items.submit({ board: fg.id, title: ref.name ?? "", body: "", kind: "file", files: [ref], meta, audience: "members", at, write });
    }
    // Yours always; the space's too when it is one that uses Drive. Listed once (the same file: one entry).
    const where = [null, ...(shared(sp) && (await usesDrive(sp)) ? [sp] : [])];
    let id = null;
    for (const w of where) {
      const had = (await items.inPlaces.strict(await base(w), "file", { withVotes: false })).find(it => it.meta?.fid === fid);
      if (had) {
        id ??= had.ref;
        continue;
      }
      // The audience chosen is the entry's where it was chosen (the space's Drive, or yours); your own copy of a
      // space's upload is yours alone (or public, with it).
      const chosenHere = audience && (shared(sp) ? w === sp : !w);
      const made = await items.submit({ board: w?.id ?? null, title: ref.name ?? "", body: "", kind: "file", files: [ref], meta, audience: chosenHere ? audience : audienceOf(w, pub), at, write });
      id ??= made;
    }
    return id;
  }

  // `inline`: whether a small one may ride in its item's row (`files.put`; not where that row has no room left).
  // `audience`: who sees it (`audience`'s choice: public, a space's members or fewer — a role, the admins, chosen
  // people —, your followers or friends, only you); none given: public or not, by `public`.
  async function upload(file, { space: sp = null, public: pub = false, audience = null, from = null, folder = null, write = null, inline = true, onProgress = () => {} } = {}) {
    // Uploaded where its entry will live (`items.uploadPlace`: a narrower audience your own first, adopted where it goes).
    const up = audience ? await items.uploadPlace({ board: shared(sp) ? sp.id : null, audience }) : { space: sp, public: pub };
    const ref = await files.put(file, { space: up.space, public: up.public, app: from?.app ?? "drive", inline, onProgress });
    // (Uploaded IN Drive its entry is all there is of it: not listed is not uploaded, and is said. Elsewhere — in a
    // message, a post — the file is there without it.)
    await add(ref, { space: sp, from, folder, public: pub, audience, write }).catch(e => {
      ctx.failed("drive", e, `listing ${file.name}: ${e.message}`);
      if (from?.app === "drive") throw e;
    });
    return ref;
  }

  async function folders(sp = null, opts = {}) {
    const all = new Set(["/"]);
    const [files, made] = await Promise.all([list(sp, opts), entries(sp, "folder")]);
    for (const r of files) all.add(r.folder);
    for (const f of made) all.add(clean(f.meta?.folder));
    // Every parent of a folder is a folder.
    for (const f of [...all]) for (let p = f; p !== "/"; p = p.slice(0, p.lastIndexOf("/")) || "/") all.add(p);
    return [...all].sort();
  }
  // A FOLDER made — in a shared folder, in its group.
  async function mkdir(sp, path) {
    const fg = await folderGroup(sp, path);
    return items.submit({ board: fg?.id ?? (shared(sp) ? sp.id : null), title: clean(path), body: "", kind: "folder", meta: { folder: clean(path) }, audience: fg ? "members" : await (await ctx.require("audience")).initialFor("folder", shared(sp) ? sp : null) });
  }
  // MOVED to a folder: within its place, its folder changed; into or out of a SHARED folder, the item moves to that
  // folder's group or back to the place (`share.moveTo`: its file adopted there).
  async function move(sp, id, folder) {
    const it = (await entries(sp)).find(x => x.ref === id);
    if (!it) throw new Error("that file is not in this Drive");
    const meta = { ...(it.meta ?? {}), folder: clean(folder) };
    const to = await folderGroup(sp, folder);
    const now = groupIdOf(it.ref);
    const inGroup = (await groupsOf(sp)).some(g => g.id === now);
    if ((to?.id ?? null) === (inGroup ? now : null)) return items.editItem(id, it.body ?? "", { meta });
    return sh.moveTo(it, to ?? (shared(sp) ? sp : null), meta);
  }
  // A FOLDER SHARED (`share`): what is under its path in its place moves into its group — this person's own entries,
  // or everyone's for the space's admins; said how many stayed (another member's).
  async function folderInto(g, path, sp = null) {
    const self = await me();
    const admin = shared(sp) ? await ctx.optional("drive-store: admin", roles.of(sp).then(r => r.isAdmin(self)), () => false) : true;
    let left = 0;
    for (const kind of ["file", "folder"])
      for (const it of await items.inPlaces.strict(await base(sp), kind, { withVotes: false })) {
        // (Under its path; the shared folder's own entry has moved already.)
        if (!under(clean(it.meta?.folder), clean(path)) || (kind === "folder" && clean(it.meta?.folder) === clean(path))) continue;
        if (shared(sp) && it.by !== self && !admin) {
          left += 1;
          continue;
        }
        await sh.moveTo(it, g);
      }
    if (left) ctx.log("drive", { what: `${clean(path)} shared: ${left} entr${left === 1 ? "y" : "ies"} of other members stayed in the space (its admins move them)` });
    return left;
  }
  const remove = async (sp, id) => items.remove(id);
  const onChange = async (sp, f) => items.onChange(f);

  const [note, forget] = [async (refs, o) => uploaded.note(refs, o), async id => uploaded.forget(id)];

  return { note, forget, upload, add, list: ctx.total("drive-store.list", () => [], list), folders: ctx.total("drive-store.folders", () => ["/"], folders), mkdir, move, folderInto, remove, onChange, drives, usesDrive };
}
