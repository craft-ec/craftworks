// UPLOADED, a service: THE FILES THIS PERSON SENT THAT NO ITEM OF THEIRS LISTS — in a chat message, a mail, a comment —
// so that Drive has every upload (`drive-store`), wherever it was made (12-29, onlyabrak: a picture sent in Chat was
// nowhere in Drive). An INDEX in the account's private table `uploaded`, never a copy: a row is the file's reference with
// where it was sent; the file stays where it is. What an item lists (a post's picture, a video) needs no row: `items` is
// asked for those.
// A row: the file's content hash (else its id) → { ref, at, app, in } — or { off } once taken off the list, so that what
// was sent before is not found again (`found`).
//
//   const uploaded = await ctx.require("uploaded");
//   await uploaded.note([ref], { app, space })   // sent just now, listed
//   await uploaded.list()                        // [{ id, ref, at, app }]
//   await uploaded.forget(id)                    // off the list (the file, and where it was sent, are left as they are)
//   await uploaded.keyOf(ref)                    // what one file is known by here
const MOST = 12000; // a row at most this long: its picture made smaller, then left out
const WHOLE = 60000; // …but a small file IS its reference (`inline`): as long as a row may be
const PREVIEW = 240;
export async function start(ctx) {
  const [space, storage, node] = await Promise.all(["space", "storage", "node"].map(n => ctx.require(n)));
  const table = async () => ((await space.account()) ? storage.table("uploaded") : null);
  const digest = async s => (await node.hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).slice(0, 32);
  const keyOf = async ref => ref?.h ?? ref?.id ?? ref?.root ?? digest(String(ref?.inline ?? ""));

  // …and all it may be known by: one copy's reference may say less than another's (no `h`), and is the same file.
  const keysOf = async ref => { const all = [ref?.h, ref?.id, ref?.root].filter(Boolean); return all.length ? all : [await keyOf(ref)]; };

  // Its picture, small enough for a row that every device reads.
  async function smaller(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const s = Math.min(1, PREVIEW / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(img.width * s)), height: Math.max(1, Math.round(img.height * s)) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/webp", 0.6);
  }
  async function rowOf({ ref, at, app, space: sp }) {
    const write = r => JSON.stringify({ ref: r, at, app, ...(sp ? { in: sp } : {}) });
    const whole = write(ref);
    if (whole.length <= MOST) return whole;
    const { preview, ...bare } = ref;
    const small = preview ? await ctx.optional("uploaded: a smaller picture", smaller(preview), () => null) : null;
    const v = small ? write({ ...bare, preview: small }) : null;
    if (v && v.length <= MOST) return v;
    const last = write(bare);
    return last.length <= WHOLE ? last : null;
  }
  // LISTED, each once: a row there already stands (one taken off stays off, unless it is sent again: `again`).
  async function put(sent, again) {
    const t = await table();
    if (!t) return;
    await t.settled;
    for (const x of sent) {
      const key = await keyOf(x.ref);
      const had = t.rows().find(r => r.key === key && r.value);
      if (had && !(again && JSON.parse(had.value).off)) continue;
      const row = await rowOf(x);
      if (row) await t.put(key, row);
    }
  }
  const real = r => r && typeof r === "object" && r.name && (r.inline || (r.key && r.root));
  const note = async (refs, { app = null, space: sp = null } = {}) =>
    put((refs ?? []).filter(real).map(ref => ({ ref, at: Date.now(), app, space: typeof sp === "string" ? sp : (sp?.id ?? null) })), true);

  // WHAT WAS SENT BEFORE THIS LIST WAS KEPT (and from a page still on the version before): their own messages and comments
  // as this page holds them already (`activity`: nothing more is read for it), and the mails they sent.
  // (Looked at again a minute later at the soonest: a place slow to answer is held by then.)
  let lookedAt = -Infinity;
  async function found() {
    const [activity, conversation, items] = await Promise.all(["activity", "conversation", "items"].map(n => ctx.require(n)));
    await activity.looked();
    const [mails, said] = await Promise.all([conversation.mail.list("sent"), items.saidFiles()]);
    await put([...activity.sent(), ...said.map(x => ({ ...x, app: "comment" })), ...mails.flatMap(m => (m.files ?? []).map(ref => ({ ref, at: m.at, app: "mail" })))].filter(x => real(x.ref)), false);
  }
  addEventListener("craftworks:auth", () => (lookedAt = -Infinity));

  async function list() {
    const t = await table();
    if (!t) return [];
    if (performance.now() - lookedAt > 60000) (lookedAt = performance.now()), ctx.background("uploaded: what was sent before", found());
    await t.settled;
    return t.rows().filter(r => r.value).map(r => ({ id: r.key, ...JSON.parse(r.value) })).filter(x => x.ref && !x.off);
  }
  async function forget(id) {
    await (await table()).put(String(id), JSON.stringify({ off: Date.now() }));
  }
  return { note, list: ctx.total("uploaded.list", () => [], list), forget, keyOf, keysOf };
}
