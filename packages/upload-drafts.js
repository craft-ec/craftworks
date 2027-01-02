// UPLOAD DRAFTS, a service of `publishing`'s: every upload not published yet, kept in the account's own table `uploads`
// (`d/<id>`, and `d/<id>/<part>/<n>` for what is long: its description, cover and captions), sealed as each of its tables.
// What is stored of its file is `files`' to say: its rows there name the draft.
//
//   const kept = await ctx.require("upload-drafts");
//   await kept.keep(id, job, { begun })   // as it is now (`publishing.begin`'s own shape); only the rows that changed
//   await kept.list()          // [{ id, domain, kind, title, name, size, thumb, replace, space, page, at, begun, sent }]
//   await kept.one(id)         // all of it, or null
//   await kept.check(id, file, going)   // whether it is that draft's file; no id: the draft whose file it is, or null
//   await kept.again(job, going)        // (another file for an item) the draft it was, or null
//   await kept.markOf(file)    // by which bytes a file is known again
//   kept.saving()              // whether one is still being saved
//   await kept.drop(id, { posted })   // gone, with what its uploads remember (posted: but for pieces still on their way)
// A LONG TEXT IN ROWS (pure): a table's row holds 64 KiB, and a letter takes up to three bytes.
export const PIECE = 16 * 1024;
export const inPieces = text => Array.from({ length: Math.ceil(text.length / PIECE) }, (_, i) => text.slice(i * PIECE, (i + 1) * PIECE));

// A FILE KNOWN AGAIN: its size, and the hash of its start, its middle and its end (all of a film takes long to read).
const PROBE = 1024 * 1024;
export async function markOf(file) {
  const at = [...new Set([0, Math.max(0, Math.floor((file.size - PROBE) / 2)), Math.max(0, file.size - PROBE)])];
  const bytes = await new Blob([`${file.size}|`, ...at.map(a => file.slice(a, a + PROBE))]).arrayBuffer();
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join("");
}

// WHERE ITS FILE GOES (as `items.uploadPlace`, in a word: `files`' rows say the same): who sees it changed and this still
// the same, what was sent is used; else its pieces are others, under another key, and all of it is sent.
const placeOf = ({ audience, space = null, outside = false }) => (outside || audience === "public" ? "public" : space && audience === "members" ? "space" : "own");

export async function start(ctx) {
  const [storage, space, files] = await Promise.all(["storage", "space", "files"].map(n => ctx.require(n)));
  const table = async () => {
    const t = await storage.table("uploads");
    await t.settled;
    return t;
  };
  const parsed = v => { try { return JSON.parse(v); } catch { return null; } };
  const headOf = (t, id) => parsed(t.rows().find(r => r.key === `d/${id}`)?.value ?? "null");
  const heads = t => t.rows().filter(r => r.value && /^d\/[^/]+$/.test(r.key)).map(r => ({ id: r.key.slice(2), ...parsed(r.value) })).filter(d => d.domain);
  const partOf = (t, id, name, n) => {
    const got = Array.from({ length: n }, (_, i) => t.rows().find(r => r.key === `d/${id}/${name}/${i}`)?.value);
    return got.includes(undefined) || got.includes(null) ? null : got.map(v => parsed(v)?.v ?? "").join("");
  };
  // WRITTEN AS IT IS NOW: only the rows that changed, the head last (it names how many the others are).
  // (One after another: a form being typed in, and the same one begun, write the same rows.)
  let writing = Promise.resolve();
  const inTurn = f => (writing = writing.then(f, f));
  // THE NEWEST IS WHAT IS READ, saved or not yet: a save can take half a minute (12-29, 0.2.160: 32 s), and a draft opened
  // before it landed showed the choice before it, who sees it too. One not saved at all stays the one read here.
  const newest = new Map(); // id → what it was last kept as, until the table holds it
  let saving = 0;
  const keep = (id, x, how) => {
    newest.set(id, x);
    saving++;
    return inTurn(() => keepNow(id, x, how).then(() => void (newest.get(id) === x && newest.delete(id)))).finally(() => saving--);
  };
  // (Its fields of the head, as `keepNow` writes them.)
  const headFrom = x => {
    const { domain, kind, title, meta = {}, audience, write = null, keepOriginal = false, lossless = false, app = null, page = null, replace = null, keepCover = false, only = null, who = null } = x;
    const sp = x.outside ?? x.space;
    return { made: true, domain, kind, title, meta, audience, write, keepOriginal, lossless, app, page, replace, keepCover, only, who, outside: !!x.outside, space: sp ? { id: sp.id, name: sp.name ?? null } : null, name: x.file.name, size: x.file.size, modified: x.file.lastModified };
  };
  async function keepNow(id, x, { begun = false } = {}) {
    const t = await table();
    const was = headOf(t, id);
    const now = new Map(t.rows().filter(r => r.value && (r.key === `d/${id}` || r.key.startsWith(`d/${id}/`))).map(r => [r.key, r.value]));
    const long = { cover: x.cover, thumb: x.thumb, body: x.body };
    const subs = x.subtitles ?? [];
    for (const [i, s] of subs.entries()) long[`s${i}`] = await s.text();
    const parts = {};
    const rows = new Set([`d/${id}`]);
    const put = async (key, value) => (rows.add(key), now.get(key) === value || (await t.put(key, value)));
    for (const [name, text] of Object.entries(long)) {
      if (!text) continue;
      const ps = inPieces(text);
      parts[name] = ps.length;
      // (`made`: a page from before drafts lists every row here that does not say so.)
      for (const [i, v] of ps.entries()) await put(`d/${id}/${name}/${i}`, JSON.stringify({ made: true, v }));
    }
    const mark = was && was.name === x.file.name && was.size === x.file.size && was.modified === x.file.lastModified ? was.mark : await markOf(x.file);
    const head = { ...headFrom(x), mark, subs: subs.map(s => s.name), parts, begun: begun || !!was?.begun };
    const { at: _at, ...before } = was ?? {};
    if (JSON.stringify(before) !== JSON.stringify(head)) await put(`d/${id}`, JSON.stringify({ ...head, at: Date.now() }));
    for (const key of now.keys()) if (key !== `d/${id}` && !rows.has(key)) await t.remove(key);
  }
  async function list() {
    if (!(await space.account())) return [];
    const t = await table();
    const ups = await files.uploads();
    return heads(t)
      .map(was => {
        const x = newest.get(was.id);
        const d = x ? { ...was, ...headFrom(x) } : was;
        // (How much is stored: of what goes up for it, the largest is the file itself.)
        // (Under another key than it would go up with now: not of use to it. Another file for an item goes where that is.)
        const mine = ups.filter(u => u.draft === d.id).sort((a, b) => b.size - a.size);
        const sentAs = p => mine.find(u => !u.place || d.replace || u.place === p);
        const up = sentAs(placeOf(d));
        const sents = Object.fromEntries(["public", "members", "other"].map(a => [a, sentAs(placeOf({ ...d, audience: a }))?.done ?? 0]));
        const { id, domain, kind, title, name, size, replace, space, page, begun } = d;
        return { id, domain, kind, title, name, size, replace, space, page, begun, who: d.who ?? null, at: Math.max(d.at ?? 0, up?.at ?? 0), sent: up?.done ?? 0, sents, thumb: x ? (x.cover ?? x.thumb ?? null) : d.parts?.cover || d.parts?.thumb ? partOf(t, id, d.parts.cover ? "cover" : "thumb", d.parts.cover ?? d.parts.thumb) : null };
      })
      .sort((a, b) => b.at - a.at);
  }
  async function one(id) {
    const t = await table();
    const was = headOf(t, id);
    if (!was) return null;
    const now = newest.get(id);
    const d = now ? { ...was, ...headFrom(now) } : was;
    const part = name => (d.parts?.[name] ? partOf(t, id, name, d.parts[name]) : null);
    const texts = (d.subs ?? []).map((name, i) => [name, part(`s${i}`)]).filter(([, v]) => v !== null);
    const { made, mark, modified, parts, subs, ...x } = d;
    // (`sents`: were it seen by everyone, a space's members, or fewer.)
    const { sent = 0, sents = {} } = (await list()).find(y => y.id === id) ?? {};
    // (`stands`: its file as remembered, for its details kept again before the file itself is chosen.)
    return { ...x, id, stands: { name: d.name, size: d.size, lastModified: modified }, ...(now
      ? { body: now.body ?? "", cover: now.cover ?? null, thumb: now.thumb ?? null, subtitles: [...(now.subtitles ?? [])] }
      : { body: part("body") ?? "", cover: part("cover"), thumb: part("thumb"), subtitles: texts.map(([name, v]) => new File([v], name, { type: "text/vtt" })) }), sent, sents };
  }
  async function check(id, file, going = () => false) {
    const all = heads(await table()).filter(d => d.size === file.size && (id ? d.id === id : !going(d.id) && !d.replace));
    if (!all.length) return id ? false : null;
    const mark = await markOf(file);
    const d = all.find(d => d.mark === mark);
    return id ? !!d : (d?.id ?? null);
  }
  async function drop(id, { posted = false } = {}) {
    newest.delete(id);
    await inTurn(async () => {
      const t = await table();
      // (In one save: one after another, each was waited for before "Published" was said.)
      const mine = t.rows().filter(r => r.value && (r.key === `d/${id}` || r.key.startsWith(`d/${id}/`)));
      if (mine.length) await t.putRows(mine.map(r => [r.key, null]));
      await files.sent(id, { posted });
    });
  }
  // ANOTHER FILE FOR AN ITEM, stopped before: the draft it was, by its file.
  async function again(x, going) {
    const mine = heads(await table()).filter(d => d.replace === x.replace && d.size === x.file.size && !going(d.id));
    const mark = mine.length ? await markOf(x.file) : null;
    return mine.find(d => d.mark === mark)?.id ?? null;
  }
  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const onChange = async fn => (await space.account()) && (await storage.table("uploads")).onChange(fn);
  return { keep, list, one, check, drop, again, newId, onChange, markOf, saving: () => saving > 0 };
}
