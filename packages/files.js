// FILES, a capability (ARCHITECTURE §6): a file as encrypted chunks, RLNC-coded in generations of 16, every piece a
// `sealed` contract at an address only the file's key gives; the index (a tree) goes up last, so a file reads only
// once complete. The KEY comes from the content and the file's SPACE's dedup salt (the account is the personal
// space; a PUBLIC file: the content alone), so the same file is stored once, and an upload RESUMES — the same key
// makes the same fragments at the same addresses (progress kept in the account's table `uploads`).
//
// RACED both ways: an upload sends a generation's fragments at once and replaces one not stored by a freshly minted
// fragment; a read asks a generation's listed fragments at once and decodes on the first 16 valid, independent ones.
// Files up to 16,000 bytes are not coded: they ride inline in the reference (`IN_ROW`).
//
// THE KEY'S ONE OWNER: a coded file's current key and root live in ONE row of its space's table `files`, `k/<id>` →
// { key, root, h, pub, app, n } (n: the salt it is keyed under; -1: public; -2: adopted from another space). A reference
// names the file by `id` and `in` (its space; null: the account), and a reader who can read that space's rows reads
// the row: the key the reference carries is for readers outside it. Re-keying (its node's, `rekey_round`) changes the row alone.
//
//   const files = await ctx.require("files");
//   const ref = await files.put(file, { space, public, app, onProgress })  // { id, in, key, root, size, name, type }, or
//                                                                            // { inline, size, name, type }
//   const blob = await files.get(ref, { onProgress })                        // the whole file
//   for await (const bytes of files.stream(ref, { from: 0 })) …             // a generation at a time, in order
//   const bytes = await files.chunk(ref, i)                                 // one chunk alone (a seek)
//   const bytes = await files.range(ref, start, length)                     // a byte range (its chunks alone)
//   await files.look(ref) · mend(ref) · begun() · hashOf(file) · isFile(ref, file)   // whether it is still there: `files-mend`
//   const ref2 = await files.adopt(ref, space)          // a file from another space: listed in this one (then copied)
//   await files.publicity(refs, space, pub, dom)        // the items holding them are (not) read by anyone now; dom: their domain
export async function start(ctx) {
  const { core, glue, ask, idle, get: nodeGet, WAIT } = await ctx.require("node");
  const [storage, space] = await Promise.all(["storage", "space"].map(n => ctx.require(n)));
  // (Its part: how one piece is read, by all who need it.)
  const { fetchState, livePiece, asker, lateAfter, once, silent } = (await ctx.require("files-pieces"))({ core, nodeGet });
  core.set_sealed_code(await ctx.require("sealed-wasm"));
  core.set_piece_code(await ctx.require("piece-wasm"));
  // (The files constants: the `files` crate's.)
  const { inlineMax: INLINE_MAX, gen: GEN, extra: EXTRA } = JSON.parse(glue.file_constants());
  // THE MOST A FILE HAS TO RIDE IN A ROW: as text it is a third longer, sealed a little more, and it shares its row (at most
  // 65,536 bytes) with the item's words, previews and other files. (12-30: at 64 KiB, every file of 48 to 64 KiB was
  // refused with its item, "over the tail's limit for one row".) `inline: n` says another for what is in no row.
  const IN_ROW = 16000;
  const GENS_IN_FLIGHT = 6;
  const SLICE = 4 * 1024 * 1024;
  const hex = (await ctx.require("node")).hex;
  const bytes = (await ctx.require("node")).bytes;
  const b64 = b => btoa(Array.from(b, c => String.fromCharCode(c)).join(""));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  const shared = space.shared;
  const table = async sp => {
    const t = shared(sp) ? await storage.table(space.tableOf(sp, "files"), sp) : await storage.table("files");
    await t.settled;
    if (!shared(sp)) ownKnown(t);
    return t;
  };
  // THE ACCOUNT's OWN FILES HELD (a salt there) SAID TO THIS DEVICE's NODE, once a page: it reads them from then on and
  // TAKES the rows another device's node re-keyed — that node serves its new pieces only once another node fetched them
  // (FOUNDATION §3). (Live k87-rot 12-14: fz, logged in by the words after fy's re-key, never read the own files; the
  // node does not look on its own for an account's own tables nothing lists — the cost gate's R7.)
  let ownSaid = false;
  function ownKnown(t) {
    if (ownSaid || !t.rows().some(r => r.key === "salt" && r.value)) return;
    ownSaid = true;
    ctx.background("files: the own files said to the node", (async () => (await ctx.require("auth")).identity.decide(undefined, { salt: true }))());
  }
  // A SPACE's dedup SALT: a secret in its table `files` — `{ s, n, removals }` (n counts the salts it has had; removals:
  // the removals it was made after). A SHARED space's — its first (n 0) and each after a removal — is its NODE's alone
  // (G2c 4a: the first made from the tree's first key change, `rules::rekey::first_salt`, asked here by an upload —
  // `Decide { why: salt }`; a removal's, `rekey_round`, G2c 3e): this page draws none (it drew the first at random —
  // two pages uploading at once, two salts numbered 0). THE ACCOUNT's own files' salt is its NODES' too (G2c 4a:
  // `rekey_round::plan_own` — its first from the account tree's first key change, asked the same way with no space;
  // a new one on each removal of a device).
  // (`rules::rekey::parse_salt`, the node's too.)
  const parseSalt = v => {
    const o = v ? glue.file_salt_parse(v) : null;
    return o ? (x => ({ ...x, s: bytes(x.s) }))(JSON.parse(o)) : null;
  };
  const { Fault, attempt, say: words } = await ctx.require("fault");
  // One salt asked or made at a time per space here (the first upload and `file-keys` asking at once made two).
  const making = new Map();
  async function salt(sp) {
    const t = await table(sp);
    const had = parseSalt(t.rows().find(r => r.key === "salt")?.value);
    if (had) return had;
    // ABSENT ONLY FROM A TABLE READ WHOLE (live k90-kick-closed on 2373): newcomer C's page asked for the salt while the
    // owner's feed of `files` was sealed with an epoch C did not hold yet — no salt row seen. A table not read whole
    // (`decided`: unreadable, unknown) asks for none: asked again later.
    const st = await t.decided?.();
    if (st && st.s !== "present" && st.s !== "absent") throw new Error(`no salt: the space's files table did not read whole yet (${st.why ?? st.s})`);
    const seen = parseSalt(t.rows().find(r => r.key === "salt")?.value);
    if (seen) return seen;
    const k = sp?.id ?? "";
    if (!making.has(k)) making.set(k, nodeSalt(shared(sp) ? sp : null, t).finally(() => making.delete(k)));
    return making.get(k);
  }
  // A FIRST SALT: ASKED of the node, ONCE — a shared space's (`identity.decide(sp, { salt: true })`: its node keeps the ask
  // until a salt reads in the space's files, runs that space's round again for it and asks a joiner's history for the
  // tree's first key change: `keys_round::first_salt`) and the ACCOUNT's own files' (`sp` null: `identity.decide()` with
  // no space — the account's files round writes it from the account tree's first key change, `rekey_round::plan_own`;
  // G2c 4a, drawn here before) — and taken from the table as it changes. No clock here: nothing asks again or gives up
  // by time (R5 — the node's round is what runs again). The ask not answered: refused, said.
  async function nodeSalt(sp, t) {
    const { identity } = await ctx.require("auth");
    const look = () => parseSalt(t.rows().find(r => r.key === "salt")?.value);
    const said = await ctx.optional("files: the node asked for the first salt", sp ? identity.decide(sp.idBytes, { salt: true }) : identity.decide(undefined, { salt: true }), () => null);
    if (look()) return look();
    if (!said) throw new Fault("not-yet", "no salt yet: the space's node was not reached", { message: "no salt for this space yet: its node did not answer the ask for its first — try the upload again" });
    return new Promise(resolve => {
      const off = t.onChange(() => {
        const s = look();
        if (s) (typeof off === "function" && off(), resolve(s));
      });
    });
  }
  // BURNING (the `piece` contract): a file's pieces name the sha-256 of a SECRET. This person's own files: one their salt
  // gives (their devices alone hold it). A SPACE's: one the uploader's account alone keeps (`burnOf`) — burned by its own
  // nodes once a new copy stands (`rekey_round::next_wipe`), and that copy names none. A public file names zero (never
  // burned). A file keyed before burning has none: its pieces only fade.
  const sha = async b => new Uint8Array(await crypto.subtle.digest("SHA-256", b));
  const secretOf = async (s, key) => sha(new Uint8Array([...new TextEncoder().encode("craftworks burn"), ...s, ...key]));

  // THE KEY ROWS: `k/<id>`.
  // (`rules::rekey::parse_key_row`, the node's too.)
  const parseRow = r => (o => (o ? JSON.parse(o) : null))(glue.file_key_row(r.key, r.value ?? ""));
  const rows = async sp => (await table(sp)).rows().filter(r => r.key.startsWith("k/") && r.value).map(parseRow).filter(Boolean);
  async function rowOf(sp, id) {
    const r = (await table(sp)).rows().find(x => x.key === `k/${id}` && x.value);
    return r ? parseRow(r) : null;
  }
  // (`rules::rekey::key_row_write`, the node's too.)
  const written = row => glue.file_key_row_write(row.id, JSON.stringify(row), Date.now());
  const setRow = async (sp, row) => {
    const [k, v] = written(row);
    await (await table(sp)).put(k, v);
  };
  // SOME FIELDS of a row, over the row as it stands when it is written: its node re-keys it in the same feed, and a whole
  // row read before that put the old key back (12-28). `row`: as judged (`rowFor`) — kept unless this writer's own, of the
  // same content, is as new.
  const setFields = async (sp, row, fields) =>
    (await table(sp)).put(`k/${row.id}`, now => {
      const mine = now && parseRow({ key: `k/${row.id}`, value: now });
      const base = mine && (!mine.h || !row.h || mine.h === row.h) && (mine.n ?? -2) >= (row.n ?? -2) ? mine : row;
      // (All of it said there already: as it is, never a step for nothing.)
      if (base === mine && Object.entries(fields).every(([k, v]) => mine[k] === v)) return now;
      return written({ ...base, ...fields })[1];
    });
  const inOf = sp => (shared(sp) ? sp.id : null);
  // `u/<id>` in the account's own `files`: an upload to space `sp` (its key, root, burn hash and secret, content hash, app) — read
  // by its node alone (`rekey_round::keep_own`, `next_wipe`); written once. The own files' salt asked of the node with it (its node
  // reads the account's own files only once they hold one — and a file kept as theirs is copied under it).
  async function uploaded(sp, f) {
    const own = await table(null);
    if (own.rows().some(r => r.key === `u/${f.id}` && r.value)) return;
    await own.put(`u/${f.id}`, JSON.stringify({ in: sp.id, ...f, at: Date.now() }));
    await ctx.optional("files: the account's own salt", salt(null), () => null);
  }
  // THE BURN of an upload to a space: `{ burn, secret }`, the secret random and kept in the account's own tables alone —
  // with its progress first (an upload resumed names the same), then its record `u/<id>` (`x`). The same content there
  // already: its pieces name what they named at first — this account's (its record has the secret), or another member's
  // (no secret here).
  async function burnOf(sp, keyHex, size, name, type, extra) {
    const of = v => {
      try {
        return JSON.parse(v ?? "null");
      } catch {
        return null;
      }
    };
    const prog = await uploadsProgress(keyHex);
    const mine = (await table(null)).rows().filter(r => r.key.startsWith("u/")).map(r => of(r.value)).find(u => u?.key === keyHex && u.in === sp.id && u.x);
    const was = of(prog.read());
    let x = mine?.x ?? was?.x;
    if (!x) {
      const there = (await rows(sp)).find(r => r.key === keyHex && HASH.test(r.b ?? ""));
      if (there) return { burn: bytes(there.b), secret: null };
      x = hex(crypto.getRandomValues(new Uint8Array(32)));
      // (Pieces sent before with no secret kept: they name another; those sent now name this one.)
      await prog.write(JSON.stringify({ key: keyHex, name, size, type, stored: was?.stored ?? [], at: Date.now(), ...extra, x }));
    }
    return { burn: await sha(bytes(x)), secret: bytes(x) };
  }
  const spaceOf = async id => (id ? ((await space.mine()).find(s => s.id === id) ?? undefined) : null);

  // WHERE A REFERENCE's FILE IS NOW. Its space's rows say it (`k/<id>`, each re-key writes one); a row counts only if it
  // is of the SAME CONTENT. The content's hash `h` is the reference's own, or — a reference from before it named one — the hash of the row whose key the reference itself had: that key is made from the hash
  // and a salt of the space, so no other hash gives it. Each writer's own rows (`each`): one row never hides another.
  // `{ h, rows }`, the best first: the table's current row, then the newest. No hash found (a file from another space, an
  // old salt no row holds): the rows as they stand, unjudged.
  const keysOf = (h, salts) => new Set([new Uint8Array(0), ...salts].map(s => hex(glue.file_key(bytes(h), s))));
  const HASH = /^[0-9a-f]{64}$/;
  async function judged(ref, sp) {
    const t = await table(sp);
    const all = shared(sp) ? (t.each?.() ?? t.rows()) : t.rows();
    const k = `k/${ref.id}`;
    const seen = new Set();
    const found = [...t.rows().filter(r => r.key === k), ...all.filter(r => r.key === k)]
      .filter(r => r.value)
      .map(parseRow)
      .filter(r => r && !seen.has(`${r.key}/${r.root}/${r.h}`) && seen.add(`${r.key}/${r.root}/${r.h}`));
    // (The account's own files: only its own devices write there.)
    if (!shared(sp) || !found.length) return { h: ref.h ?? null, rows: found };
    const salts = all.flatMap(r => (r.key === "salt" ? [parseSalt(r.value)?.s] : /^salt\/\d+$/.test(r.key) && HASH.test(r.value ?? "") ? [bytes(r.value)] : [])).filter(Boolean);
    const h = ref.h ?? found.find(r => HASH.test(r.h ?? "") && keysOf(r.h, salts).has(ref.key))?.h ?? null;
    if (!HASH.test(h ?? "")) return { h: null, rows: found };
    const keys = keysOf(h, salts);
    const rank = r => (keys.has(r.key) ? 1 : 0);
    const newest = (a, b) => (b.n ?? -2) - (a.n ?? -2) || (b.at ?? 0) - (a.at ?? 0);
    const same = found.filter(r => r.h === h).sort((a, b) => (b === found[0]) - (a === found[0]) || newest(a, b));
    return { h, rows: same.sort((a, b) => rank(b) - rank(a)) };
  }
  // The row of `ref` in `sp` as judged (`judged`), or null.
  const rowFor = async (sp, ref) => (await judged(ref, sp)).rows[0] ?? null;

  // What a repaired piece is to name (`b`): a file still where its reference has it, what the reference says; a space's new
  // copy, nothing (nobody burns it).
  const NONE = "0".repeat(64);
  const namesOf = (sp, row, ref = null) => {
    const b = ref?.b !== undefined && row.key === ref.key ? ref.b : shared(sp) && (row.n ?? 0) >= 1 ? NONE : row.b;
    return b !== undefined ? { b } : {};
  };

  // THE PLACES a reference's file may be read at, the best first, its own last. (`wrong`: places read whole whose bytes
  // were not the file's.)
  const wrong = new Set();
  const PLACES = 6;
  async function places(ref) {
    if (!ref || ref.inline || !ref.id) return [ref];
    const sp = await spaceOf(ref.in);
    if (sp === undefined) return [ref];
    const { h, rows: found } = await ctx.optional("files: judged", judged(ref, sp), () => ({ h: ref.h ?? null, rows: [] }));
    if (!found.length) return [ref];
    const { b, ...was } = ref;
    const at = found.slice(0, PLACES).map(row => ({ ...was, ...(h ? { h } : {}), key: row.key, root: row.root, ...namesOf(sp, row, ref) }));
    if (shared(sp) && !at.some(p => p.key === ref.key && p.root === ref.root)) at.push(h ? { ...ref, h } : ref);
    const left = at.filter(p => !wrong.has(`${p.key}/${p.root}`));
    return left.length ? left : at;
  }
  // A REFERENCE AS IT IS NOW: its key and root from its space's row, where this person reads that space.
  const current = async ref => (await places(ref))[0];
  // …and OPENED: the first of its places that opens.
  async function reach(ref) {
    let failed;
    for (const p of await places(ref))
      try {
        return { ref: p, f: await open(p) };
      } catch (e) {
        failed ??= e;
      }
    throw failed;
  }

  // ADOPT a file into a space (attached there from another space's Drive, saved to yours): listed at once with the key
  // it has, due to be COPIED under this space's salt (its node's, `rekey_round`). Its hash comes along when this person reads it.
  async function adopt(ref, sp, { app = null, pub = false } = {}) {
    if (!ref || ref.inline || (ref.id && (ref.in ?? null) === inOf(sp))) return ref;
    const now = await current(ref);
    const from = ref.id ? await spaceOf(ref.in) : undefined;
    const src = from !== undefined && ref.id ? await ctx.optional("files: rowFor", rowFor(from, ref), () => null) : null;
    const h = now.h ?? src?.h;
    const id = ref.id ?? ref.root;
    const had = await ctx.optional("files: rowOf", rowOf(sp, id), () => null);
    // (Its node may re-key it before this page looks at it again: listed then, by a newer row than this one.)
    const row = { id, key: now.key, root: now.root, ...(now.b !== undefined ? { b: now.b } : {}), ...(h ? { h } : {}), pub: !!pub, app, n: -2 };
    if (!had) await (await table(sp)).put(`k/${id}`, mine => mine ?? written(row)[1]);
    // (The nodes copy it under this place's salt, its first asked here as an upload asks it — a space where files were only
    // ever attached had none, and the copy waited for good; not waited on. A public copy has no salt.)
    if (!had && !(pub && shared(sp))) ctx.background("files: the salt its copy waits for", salt(sp));
    return { ...now, ...(h ? { h } : {}), id, in: inOf(sp) };
  }

  // PUBLICITY: the items holding these files are read by anyone (or no longer): their rows say so, and a row keyed
  // public that no longer is becomes due (a public key is never taken back, only replaced).
  // `dom`: the DOMAIN of the item holding them (`kinds.policyDomain`) — what re-keying asks the space's policy about
  // (`rekey_round`), the same subject as the item's own (10-21: it asked by the row's app name, another vocabulary).
  async function publicity(refs, sp, pub, dom = null) {
    for (const ref of refs ?? []) {
      if (!ref?.id || (ref.in ?? null) !== inOf(sp)) continue;
      const row = await ctx.optional("files: rowFor", rowFor(sp, ref), () => null);
      if (row && (!!row.pub !== !!pub || (dom && row.dom !== dom))) await setFields(sp, row, { pub: !!pub, ...(dom ? { dom } : {}) });
    }
  }

  // One PUT: whether the node stored it (a refusal or no answer in 90 s: not).
  const putOne = ([, id, frames], what, { bulk = true } = {}) =>
    ctx.optional("files: ask", ask(frames, x => (x.kind === "put" && x.key === id) || x.kind === "refused", what, WAIT.save, null, { bulk, block: true }).then(x => x.kind === "put"), () => false);

  // ROWS OF MANY SMALL FILES IN ONE STEP: what comes while one step is written is the next (one row a step, a website's
  // pictures waited in line for the table, some seconds each: 12-29, live). `write(rows)`: `[[key, value]]`; a row
  // whose `still()` is false by then is left out. Each is answered with its own step.
  function together(write) {
    let next = null; // { rows, done }
    let last = Promise.resolve();
    return (key, value, still = () => true) => {
      if (!next) {
        const mine = (next = { rows: [], done: null });
        const step = async () => {
          await last;
          next = null;
          const rows = mine.rows.filter(r => r.still()).map(r => [r.key, r.value]);
          if (rows.length) await write(rows);
        };
        mine.done = step();
        last = ctx.optional("files: rows together", mine.done, () => null);
      }
      next.rows.push({ key, value, still });
      return next.done;
    };
  }
  const ownRow = together(async rows => (await table(null)).putRows(rows));
  const inPage = new Map(); // file key → its upload's progress, kept by this page alone
  // `bare`: its PIECES only — no row in the files table, no upload progress (a key operation stored as a file, from
  // inside its group's own queue: those tables are sealed by that group, and the write would wait on the queue making
  // the tree clean — 10-29 inventory; a public piece set its row names in full needs neither).
  async function put(file, { space: sp = null, public: pub = false, app = null, inline = true, made = false, of = null, draft = null, bare = false, passing = false, again = false, exact = false, from = null, onProgress = () => {} } = {}) {
    const size = file.size;
    const name = file.name ?? "file";
    const type = file.type || "application/octet-stream";
    // `inline: false`: coded even when small (what must not ride in a row: a video's manifest, which grows).
    if (inline && size <= Math.min(INLINE_MAX, inline === true ? IN_ROW : inline)) return { inline: b64(new Uint8Array(await file.arrayBuffer())), size, name, type };
    // The content's hash, a slice at a time.
    const h = new glue.FileHasher();
    for (let at = 0; at < size; at += SLICE) {
      h.update(new Uint8Array(await file.slice(at, at + SLICE).arrayBuffer()));
      onProgress({ phase: "reading", done: Math.min(at + SLICE, size), size });
    }
    const hash = h.finish();
    const st = pub ? null : await salt(sp);
    const key = glue.file_key(hash, pub ? new Uint8Array(0) : st.s);
    const keyHex = hex(key);
    if (bare && !pub) throw new Error("files: a bare put is public only");
    const kept = { ...(made ? { made: true } : {}), ...(of ? { of: { name: of.name, size: of.size } } : {}), ...(draft ? { draft, place: pub ? "public" : inOf(sp) ? "space" : "own" } : {}) };
    const { burn, secret } = pub ? { burn: new Uint8Array(32), secret: null } : shared(sp) ? await burnOf(sp, keyHex, size, name, type, kept) : await secretOf(st.s, key).then(async x => ({ burn: await sha(x), secret: x }));
    if (secret && shared(sp)) kept.x = hex(secret);
    // (A bare put's progress: this page's own, in memory — nothing written. `passing` the same: many small files whose
    // bytes only this page holds — a website's pictures — can't go on in another one, and five saves of `uploads` each
    // took longer than the files: 12-29, live, 20 minutes for 17. Put again here, it goes on from what is stored.)
    // (`again`: looked for and not there, so what this page noted as stored is no help: all of it is sent.)
    const noRow = { read: () => (again || exact ? null : inPage.get(keyHex)) ?? null, write: v => inPage.set(keyHex, v), done: () => inPage.delete(keyHex) };
    const root = await store(key, size, name, type, (a, b) => file.slice(a, b).arrayBuffer().then(x => new Uint8Array(x)), onProgress, bare || passing || exact ? noRow : from && mending.progressFrom(await uploadsProgress(keyHex), keyHex, from), burn, kept, { bare, exact });
    const id = root;
    // The person's own row keeps the BURN SECRET (`x`): whichever of their nodes re-keys the file burns these pieces with
    // it. A space's row never does: its members all read it.
    if (!bare && !(await ctx.optional("files: rowOf", rowOf(sp, id), () => null))) await (passing && !shared(sp) ? row => ownRow(...written(row)) : row => setRow(sp, row))({ id, key: keyHex, root, b: hex(burn), ...(secret && !shared(sp) ? { x: hex(secret) } : {}), h: hex(hash), pub: !!pub, app, n: pub ? -1 : st.n });
    // AN UPLOAD TO A SPACE recorded in this person's OWN files (`u/<id>`: G2c 4a unit c — one owner per fact): the node
    // keeps it as theirs once they leave that space (`rekey_round::keep_own`; file-keys.js `keepOwn` before).
    if (!bare && shared(sp)) await uploaded(sp, { id, key: keyHex, root, b: hex(burn), h: hex(hash), app, ...(secret ? { x: hex(secret) } : {}) });
    // (`rules::rekey::file_ref`, the node's too.)
    // (`h`: its content's hash — what a row must be of, and what a whole read is checked against.)
    return { ...JSON.parse(glue.file_ref(id, inOf(sp) ?? undefined, key, root, hex(burn), size, name, type)), h: hex(hash) };
  }

  // The KEY a file would have (public: its content alone; otherwise with its space's salt) — without storing it: what
  // a video's id is made from when its original is not kept.
  // (`hash`: its content's, known already: `hashOf`.)
  async function keyOf(file, { space: sp = null, public: pub = false, hash = null } = {}) {
    return hex(glue.file_key(bytes(hash ?? (await mending.hashOf(file))), pub ? new Uint8Array(0) : (await salt(sp)).s));
  }

  // STORE a file under `key`: each generation (`slice(from, to)` → its plaintext) coded and put, then the index.
  // RESUMES from its PROGRESS: an upload's in the account's table `uploads` (by the key); a re-key's in the space's
  // table (`p/<id>`: whichever member takes the work over goes on from there). Returns the index root.
  // IN PARTS (a row holds 64 KiB: one row for the whole of it was refused past the first 150 MB of a file, and from there
  // nothing was remembered): the upload's own row, and `<key>/<n>` for each PART_GENS of its generations, only those that
  // changed written. (`made` on a part: an older page lists none of them. A row from before has its `stored` in it.)
  const PART_GENS = 16;
  const uploadsProgress = async keyHex => {
    const ups = await storage.table("uploads");
    await ups.settled;
    const rows = () => ups.rows().filter(r => r.value && (r.key === keyHex || r.key.startsWith(`${keyHex}/`)));
    const parsed = v => { try { return JSON.parse(v); } catch { return null; } };
    const has = new Map(rows().map(r => [r.key, r.value]));
    return {
      read: () => {
        const own = parsed(has.get(keyHex));
        if (!own) return null;
        const stored = [...(own.stored ?? [])];
        for (const [k, v] of has) if (k !== keyHex) parsed(v)?.stored?.forEach((x, i) => x && (stored[Number(k.slice(keyHex.length + 1)) * PART_GENS + i] = x));
        return JSON.stringify({ ...own, stored });
      },
      write: async v => {
        const { stored, at, ...own } = JSON.parse(v);
        const put = async (key, x) => {
          const said = JSON.stringify(x);
          if (has.get(key) === said) return;
          await ups.put(key, said);
          has.set(key, said);
        };
        for (let n = 0; n * PART_GENS < stored.length; n++) await put(`${keyHex}/${n}`, { made: true, stored: stored.slice(n * PART_GENS, (n + 1) * PART_GENS) });
        await put(keyHex, { ...own, at, n: stored.reduce((n, s) => n + (s?.length ?? 0), 0) });
      },
      // (`full`: kept until what it is for is posted — `sent` — so that a page closed in between sends nothing again.)
      done: async full => {
        if (full) return ups.put(keyHex, JSON.stringify({ ...parsed(has.get(keyHex)), full: true, late: undefined, at: Date.now() }));
        await gone(ups, rows());
      },
    };
  };
  const gone = async (ups, rows) => rows.length && ups.putRows(rows.map(r => [r.key, null]));
  // THE UPLOADS OF ONE DRAFT (`publishing`) over: posted, or thrown away. One with pieces still on their way (`late`) stays
  // remembered until they are stored, no draft's any more. (What this page still notes of it is written first.)
  const over = new Set();
  const whole = new Set(); // keys stored whole here, no draft's: no list shows them while their rows go
  const noting = new Map(); // draft → its uploads' notes under way here
  async function sent(draft, { posted = false } = {}) {
    over.add(draft);
    await Promise.all((noting.get(draft) ?? []).map(f => f()));
    const ups = await storage.table("uploads");
    await ups.settled;
    const of = ups.rows().filter(r => r.value && !r.key.includes("/") && draftOf(r.value) === draft);
    const stays = posted ? of.filter(r => JSON.parse(r.value).late) : [];
    const ended = of.filter(r => !stays.includes(r)).map(r => r.key);
    if (stays.length) await ups.putRows(stays.map(r => [r.key, JSON.stringify({ ...JSON.parse(r.value), draft: undefined, made: true })]));
    await gone(ups, ups.rows().filter(r => r.value && ended.includes(r.key.split("/")[0])));
  }
  const saidIn = v => { try { return JSON.parse(v); } catch { return null; } };
  const draftOf = v => saidIn(v)?.draft ?? null;
  // `extra`: kept with its progress (`made`: bytes a page made, not a file a person picked — not listed as their upload;
  // `of`: a picked file's own bytes in another package, listed as that file — picking it again goes on with these;
  // `draft`: the unfinished publish it is for, which lists it itself; `place`: whose key it is under, as another one's
  // pieces are other pieces: who sees it changed between them, the file is sent from its start).
  async function store(key, size, name, type, slice, onProgress = () => {}, progress = null, burn = new Uint8Array(32), extra = {}, { bare = false, exact = false } = {}) {
    const keyHex = hex(key);
    whole.delete(keyHex);
    // RESUME: the generations already stored (the same key: the same fragments at the same addresses).
    const prog = progress ?? (await uploadsProgress(keyHex));
    let prev = null;
    try {
      prev = JSON.parse(prog.read() ?? "null");
    } catch {}
    const stored = prev?.key === undefined || prev.key === keyHex ? (prev?.stored ?? []) : [];
    // THE UPLOAD, as its steps below share it: `stored`: g → its fragments stored, `coded`: g → its first ones, as listed
    // ([j, hash]); `late`: published with some pieces still on their way — what finishing it later needs.
    const u = { key, keyHex, size, name, type, slice, burn, extra, prog, bare, plan: JSON.parse(glue.file_plan(size)), stored, coded: [], late: null, failed: null, indexes: new Map() };
    u.bar = barOf(u, onProgress);
    u.notes = notesOf(u);
    u.enough = enoughOf(u);
    if (!prev) u.notes.record();
    if (exact) return exactly(u);
    u.bar.sending();
    const working = sendAll(u);
    const all = await Promise.race([working, u.enough.early]);
    u.enough.stop();
    if (!all) {
      const root = await index(u, u.coded).finally(u.bar.quiet);
      u.late = { root, b: hex(burn) };
      if (!extra.draft) whole.add(keyHex);
      u.notes.record();
      ctx.background("files: the rest of an upload", working.then(() => rest(u)));
      onProgress({ phase: "done", done: size, size });
      return root;
    }
    if (u.failed) throw u.bar.quiet(), u.failed;
    await patchAll(u);
    // The INDEX last: once it is there, the file reads.
    // HASH-ADDRESSED: each index piece at its own hash's address — two uploads of one file that stored other
    // fragments never meet at one address (the network keeps the first; the second would read as forged).
    const root = await index(u, stored).finally(u.bar.quiet);
    if (!extra.draft) whole.add(keyHex);
    u.notes.done(); // (beside the work, never waited on by it: `sent` waits for it)
    onProgress({ phase: "done", done: size, size });
    return root;
  }
  // THE REFERENCE A PUBLIC FILE WILL HAVE, before anything of it is sent: its key is its content's, and its index lists the
  // first pieces, the same for everyone. What is published can name it and the file follow (`put` with `exact`: as that file
  // or not at all; no other piece is made in place of a slow one). A website's large pictures: 12-30, live, one waited for
  // each of its pieces in turn, and eleven of them held a website up for an hour.
  const codedOf = async u => {
    const all = [];
    for (let g = 0; g < u.plan.gens; g++) all.push(Array.from(core.file_encode(u.key, u.size, g, await plainOf(u, g), EXTRA, u.burn)).map(f => [f[0], f[3]]));
    return all;
  };
  const rootOf = (u, coded) => core.file_index(u.key, u.size, JSON.stringify(coded), u.burn).root;
  async function refOf(file) {
    const h = new glue.FileHasher();
    h.update(new Uint8Array(await file.arrayBuffer()));
    const u = { key: glue.file_key(h.finish(), new Uint8Array(0)), size: file.size, plan: JSON.parse(glue.file_plan(file.size)), burn: new Uint8Array(32), slice: async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer()) };
    return { key: hex(u.key), root: rootOf(u, await codedOf(u)), size: file.size, name: file.name, type: file.type };
  }
  async function exactly(u) {
    u.coded = await codedOf(u);
    u.late = { root: rootOf(u, u.coded), b: hex(u.burn) };
    await sendAll(u);
    if (u.failed) throw u.failed;
    const short = () => lacking(u).filter(g => listedIn(u, g).length < kOf(u, g) + SPARE_LATE);
    for (let n = 0; n < 2 && short().length; n++) for (const g of short()) await patch(u, g);
    if (short().length) throw new Fault("transient", "storing an upload", { message: `${u.name}: some of its pieces are not stored yet` });
    const root = await index(u, u.coded);
    whole.add(u.keyHex);
    ctx.background("files: the rest of an upload", rest(u));
    return root;
  }
  const kOf = (u, g) => Math.min(GEN, u.plan.chunks - g * GEN);
  const first = (u, g) => kOf(u, g) + EXTRA;
  const listedIn = (u, g) => (u.stored[g] ?? []).filter(x => x[0] < first(u, g)); // its first fragments, those stored
  const lacking = u => Array.from({ length: u.plan.gens }, (_, g) => g).filter(g => listedIn(u, g).length < first(u, g));
  const byPlace = l => l.sort((a, b) => a[0] - b[0]);
  const plainOf = (u, g) => u.slice(g * u.plan.chunk * GEN, Math.min(u.size, (g + 1) * u.plan.chunk * GEN));
  // HOW FAR: each generation by the pieces of it that are stored.
  // (SLOW: nothing more stored for SLOW_MS, with some still on their way — said, or a bar that stands still says nothing.)
  const SLOW_MS = 5000;
  function barOf(u, onProgress) {
    const genBytes = u.plan.chunk * GEN;
    const bytesOf = (s, g) => Math.min(1, (s?.length ?? 0) / first(u, g)) * Math.min(genBytes, u.size - g * genBytes);
    let still = null;
    const now = () => ({ phase: "sending", done: Math.min(u.size, u.stored.reduce((n, s, g) => n + bytesOf(s, g), 0)), size: u.size });
    const quiet = () => (clearTimeout(still), (still = false));
    const tell = (e, slow = false) => {
      if (still === false) return; // (over: what is still on its way is nobody's bar)
      clearTimeout(still);
      if (!slow) still = setTimeout(() => tell(e, true), SLOW_MS);
      onProgress(slow ? { ...e, slow } : e);
    };
    const held = () => still !== false && tell(now(), "refused");
    return { quiet, held, sending: () => tell(now()) };
  }
  // WHAT IS STORED, REMEMBERED: one write waits at most, saying what is stored when its turn comes.
  // PIECES are remembered as they are stored, not whole generations alone: six at a time are on their way, all of a
  // file of 25 MB, and a page closed then had sent them for nothing. (Every RECORD_MS: each is a write.)
  const RECORD_MS = 2000;
  function notesOf(u) {
    const { extra, prog } = u;
    let recording = Promise.resolve();
    let waiting = false;
    let last = Date.now();
    const tag = () => ({ ...extra, ...(u.late ? { late: u.late } : {}), ...(over.has(extra.draft) ? { draft: undefined, made: true } : {}) });
    const said = () => JSON.stringify({ key: u.keyHex, name: u.name, size: u.size, type: u.type, stored: u.stored, at: Date.now(), ...tag() });
    const record = () => waiting || ((waiting = true), (recording = recording.then(() => ((waiting = false), ctx.background("files: prog.write", prog.write(said()))))));
    const finished = () => prog.done(!!extra.draft && !over.has(extra.draft));
    if (extra.draft) noting.set(extra.draft, [...(noting.get(extra.draft) ?? []), () => recording]);
    return {
      record,
      now: () => Date.now() - last > RECORD_MS && ((last = Date.now()), record()),
      settled: () => recording,
      finished,
      done: () => (recording = recording.then(() => ctx.background("files: prog.done", finished()))),
    };
  }
  // ENOUGH IS STORED BEFORE ALL OF IT IS (12-29: one photo's 24 pieces, the slowest taking 74 s, and it was in no list until
  // then): any `k` of a generation's rebuild it, so with SPARE more in each the file is whole for whoever reads it, and what
  // is on its way goes on in the background, asked for again until stored, after a reload too (`finishLate`).
  // Fewer than that: waited for, as ever. (A slow one is one in seven: SPARE of 8 come at once in most, SPARE_LATE in nearly all.)
  const [SPARE, SPARE_LATE, LATE_MS] = [EXTRA / 2, EXTRA / 4, 10000];
  function enoughOf(u) {
    let spare = SPARE;
    let enough;
    let relax = null;
    const early = u.bare ? new Promise(() => {}) : new Promise(r => (enough = r));
    const look = () => {
      if (u.bare || u.late || u.coded.filter(Boolean).length < u.plan.gens) return; // (one listing others already: waited for whole)
      relax ??= setTimeout(() => ((spare = SPARE_LATE), look()), LATE_MS);
      if (u.coded.every((_, g) => listedIn(u, g).length >= kOf(u, g) + spare)) enough(false);
    };
    return { early, look, stop: () => clearTimeout(relax) };
  }
  // SEVERAL GENERATIONS IN FLIGHT: one generation waits on its slowest put (a round trip through the network, up to
  // the put's deadline), so one at a time ran at that latency, not the link (measured 2026-10-06: 56 KB/s of a
  // 1.36 MB/s link). Each finished generation is recorded at once, so a resume still skips exactly the stored ones.
  function sendAll(u) {
    let next = 0;
    const worker = async () => {
      while (!u.failed && next < u.plan.gens)
        try {
          await sendGeneration(u, next++);
        } catch (e) {
          u.failed ??= e;
        }
    };
    return Promise.all(Array.from({ length: Math.min(GENS_IN_FLIGHT, u.plan.gens) }, worker)).then(() => true);
  }
  // NONE OF IT TAKEN, or too little: a node back from a stop has no neighbours and refuses every piece for a minute (a film
  // given up 1 s after its node answered again, 2027-01-02). That says nothing of these pieces: the SAME ones again a little
  // later, for TAKES_MS, until one is taken; and it is said.
  const TAKES_MS = 600000;
  async function untilTaken(u, what, pieces, took) {
    const from = performance.now();
    await attempt("files", "storing an upload", async n => {
      if (n) u.bar.held();
      const got = await Promise.all(pieces.map(f => putOne(f, what).then(y => y && (took(f), true))));
      if (!got.includes(true)) throw new Fault(performance.now() - from < TAKES_MS ? "not-yet" : "transient", "storing an upload", { message: `${what}: none of its pieces is taken` });
    }, { policy: { "not-yet": { tries: Infinity, wait: n => Math.min(1000 * 2 ** n, 10000) }, transient: { tries: 1 } } });
  }
  async function sendGeneration(u, g) {
    const { stored, coded, name } = u;
    const k = kOf(u, g);
    if ((stored[g]?.length ?? 0) >= k + EXTRA) {
      const listed = listedIn(u, g);
      coded[g] = listed.length === first(u, g) ? listed : null;
      return u.enough.look();
    }
    const plain = await plainOf(u, g);
    const have = new Set((stored[g] ?? []).map(x => x[0]));
    const ok = [...(stored[g] ?? [])];
    const made = Array.from(core.file_encode(u.key, u.size, g, plain, EXTRA, u.burn));
    const sent = made.filter(f => !have.has(f[0]));
    coded[g] = made.map(f => [f[0], f[3]]);
    const took = f => (ok.push([f[0], f[3]]), (stored[g] = byPlace([...ok])), u.bar.sending(), u.notes.now(), u.enough.look());
    // (All of it fits in one generation: its index is known now, and goes with it.)
    if (u.plan.gens === 1 && !u.bare) ctx.optional("files: its index", index(u, coded), () => null);
    u.enough.look();
    await Promise.all(sent.map(f => putOne(f, `${name}: generation ${g}`).then(y => y && took(f))));
    const lacks = () => made.filter(f => !ok.some(x => x[0] === f[0]));
    if (!ok.length && !u.late) await untilTaken(u, `${name}: generation ${g}`, lacks(), took);
    // RATELESS (`files::store_next`, the node's too): a fragment not stored is replaced by a new one, not waited on.
    let next = Math.max(k + EXTRA, ...ok.map(x => x[0] + 1), ...sent.map(f => f[0] + 1));
    // (Its index out: only what it lists is of use.)
    while (!u.late) {
      const s = glue.file_store_next(u.size, g, ok.length, next, 0);
      if (s === "done") break;
      if (s === "failed") {
        await untilTaken(u, `${name}: generation ${g} (${ok.length} of the ${k} it needs)`, lacks(), took);
        continue;
      }
      next = s + 1;
      const f = core.file_mint(u.key, u.size, g, plain, s, u.burn);
      if (await putOne(f, `${name}: generation ${g}, fragment ${f[0]}`)) ok.push([f[0], f[3]]);
    }
    if (!u.late) stored[g] = byPlace(ok);
    u.notes.record();
    u.bar.sending();
  }
  // THE INDEX of what is listed, put (each list once): hash-addressed, so nobody meets it before the reference is given out,
  // and its root goes with the rest of it.
  function index(u, lists) {
    const said = JSON.stringify(lists);
    return ctx.cache(u.indexes, said, async () => {
      const idx = core.file_index(u.key, u.size, said, u.burn);
      // (THREE WAITS. A refusal names nobody, so one sooner than a wait takes says nothing of THIS write: beside a silent node
      // freenet refuses, up to minutes later, dozens of writes this page has given up, and a photo's index that counted them
      // gave up in 41 s, 12-30. Asked again a moment later, and for two minutes and more before it counts as an answer.)
      const put = p => {
        let waits = 0;
        const once = async () => {
          for (; waits < 3; waits++) {
            const at = performance.now();
            if (await putOne([0, ...p], `${u.name}: its index`, { bulk: false })) return true;
            if (performance.now() - at < 60000) throw new Fault("not-yet", "storing a file's index", { message: "refused, this write or another" });
          }
          return false;
        };
        return ctx.optional("files: its index", attempt("files", "storing a file's index", once, { policy: { "not-yet": { tries: 150, wait: () => 1000, report: "never" } } }), () => false);
      };
      if ((await Promise.all(Array.from(idx.puts).map(put))).includes(false)) throw new Fault("transient", "storing a file's index", { message: `${u.name}: its index could not be stored (the upload resumes)` });
      return idx.root;
    });
  }
  // THE REST of a file whose index is out: what it lists and is not stored, asked for until it is — here a while, then by
  // the next page (`finishLate`).
  async function rest(u) {
    const some = async () => {
      for (const g of lacking(u)) await patch(u, g);
      const n = lacking(u).length;
      if (n) throw new Fault("transient", "storing the rest of an upload", { message: `${u.name}: ${n} of its ${u.plan.gens} parts have pieces not stored yet` });
    };
    await ctx.optional("files: the rest of an upload", attempt("files", "storing the rest of an upload", some, { policy: { transient: { tries: 5 } } }), () => null);
    u.notes.record();
    await u.notes.settled();
    if (!lacking(u).length) await u.notes.finished();
  }
  // THE SAME FILE, THE SAME INDEX: its first fragments are the same for everyone, one minted in place of another is not.
  // So where some were not stored, they are asked once more now that the rest is up, and a generation that then has all
  // of them lists only them: the same file uploaded again gives the same root, and what an older entry lost is back.
  // (Not stored even now: the minted ones stay, the file reads as well.)
  async function patchAll(u) {
    const patched = lacking(u);
    // (One still refused, and the root is another anyway: the rest is not asked for.)
    const again = async () => {
      for (let g; (g = patched.shift()) !== undefined; ) if (!(await patch(u, g))) patched.length = 0;
    };
    await Promise.all(Array.from({ length: GENS_IN_FLIGHT }, again));
  }
  async function patch(u, g) {
    const { stored } = u;
    const plain = await plainOf(u, g);
    const have = new Set(stored[g].map(x => x[0]));
    const missing = Array.from(core.file_encode(u.key, u.size, g, plain, EXTRA, u.burn)).filter(f => !have.has(f[0]));
    const got = await Promise.all(missing.map(f => putOne(f, `${u.name}: generation ${g}, fragment ${f[0]} again`)));
    if (got.includes(false)) {
      // (Its index out: each one stored counts.)
      if (u.late) stored[g] = byPlace([...stored[g], ...missing.filter((_, i) => got[i]).map(f => [f[0], f[3]])]);
      return false;
    }
    stored[g] = byPlace([...listedIn(u, g), ...missing.map(f => [f[0], f[3]])]);
    u.notes.record();
    return true;
  }

  // WHAT A READ THAT CANNOT GO ON IS (12-28: public media is the network's to hold, so one nobody opened fades): GONE — its
  // piece looked for and not there — or, where a piece had no answer at all, not known yet.
  const unread = (message, ids) => {
    ctx.log("files", { what: message });
    const kind = ids.some(i => silent.has(i)) ? "transient" : "gone";
    return new Fault(kind, "reading a file", { message: words({ kind }) }); // (its words: an app's frame says the message)
  };

  // A file OPENED for reading: its root, and each generation's listed fragments (leaves read once).
  const SIZE_MAX = 2 ** 44; // 16 TiB
  const opened = new Map();
  function open(ref) {
    // (`ctx.cache`: a failed open is not kept — asked again, it is opened again.)
    return ctx.cache(opened, ref.root, async () => {
          const key = bytes(ref.key);
          // Each index piece fetched by its hash (the reference's for the root).
          const rootId = core.file_root_id(key, ref.root);
          // As stored: a live piece's body, or — when not — which: not on the node at all, or there but not live.
          const raw = await fetchState(rootId, `${ref.name}: its root`, { raw: true, urgent: true });
          const state = raw && livePiece(raw);
          if (!state) {
            const how = raw ? `there but not live (first byte ${raw[0]}, ${raw.length} B)` : "not on the node";
            ctx.log("files", { what: `${ref.name}: its root ${rootId.slice(0, 12)}… ${how} (key ${ref.key.slice(0, 8)}…, root ${ref.root.slice(0, 8)}…)` });
            throw unread(`${ref.name}: not found on the network (yet)`, [rootId]);
          }
          const root = JSON.parse(glue.file_root(key, ref.root, state));
          // (A size no file has: nothing is counted from it.)
          if (!(root.plan.size <= SIZE_MAX)) throw unread(`${ref.name}: its root gives a size no file has`, []);
          // The hash of index piece `n` at `level` (from its parent, read once): what a hash-addressed one is fetched by.
          const inner = new Map();
          // (The walk — a piece's parent, a generation's leaf — `files::Root`'s, the node's too.)
          const indexHash = async (level, n) => {
            if (level === root.depth) return root.children[n];
            const [pl, pn, slot] = glue.file_parent(level, n);
            const k = `${pl}/${pn}`;
            const got = await ctx.cache(inner, k, async () => {
              const h = await indexHash(pl, pn);
              const id = core.file_index_id(key, h);
              const st = await fetchState(id, `${ref.name}: its index`, { urgent: true });
              if (!st) throw unread(`${ref.name}: part of its index is missing`, [id]);
              return glue.file_inner(key, h, st);
            });
            return got[slot];
          };
          const leaves = new Map();
          // The leaf that lists generation g, down from the root through any inner levels.
          const leafOf = async g => {
            const [n, slot] = glue.file_leaf_of(g);
            // (A leaf that failed to read is not kept: read again next time — it was before, review 10-17.)
            const got = await ctx.cache(leaves, n, async () => {
              const h = await indexHash(0, n);
              const id = core.file_index_id(key, h);
              const st = await fetchState(id, `${ref.name}: its index`, { urgent: true });
              if (!st) throw unread(`${ref.name}: part of its index is missing`, [id]);
              return JSON.parse(glue.file_leaf(key, root.plan.size, n, h, st));
            });
            return got[slot];
          };
          return { key, depth: root.depth, plan: root.plan, listed: leafOf, rootHash: ref.root, indexHash };
    });
  }

  // A GENERATION: as many of its listed fragments as rebuild it (k) asked at once, and a SPARE for each that is not there, or
  // late (`lateAfter` it was sent). Decoded on the first k valid, independent ones; what is not sent by then, never is.
  // (12-30: all 24 were asked from the start, half as much again as the film itself, over the same line.) One needed NOW (after
  // a jump, at the start: nothing is ahead) asks three spares from the start.
  async function generation(ref, f, g, how = {}) {
    const listed = await f.listed(g);
    const d = new glue.FileDecoder(f.key, f.plan.size, g, JSON.stringify(listed));
    // ROUNDS (`files::ASK_ROUNDS` and `Decoder::missing`, the node's too): what did not come back is asked again, with
    // a pause between rounds here (the page's pacing), before the part is said lost. Only what is still missing then is
    // repaired.
    const ROUNDS = glue.FileDecoder.rounds();
    const PAUSE = [0, 2000, 5000];
    const kOf = d.k();
    const piece = asker(ref, how, () => !d.done());
    for (let round = 0; round < ROUNDS && !d.done(); round++) {
      if (round) await new Promise(r => setTimeout(r, PAUSE[round] ?? PAUSE.at(-1)));
      const line = Array.from(d.missing());
      await new Promise(resolve => {
        let out = 0; // asked, no answer yet
        const more = n => {
          for (const j of line.splice(0, n)) {
            let timer = 0;
            let here = false;
            out++;
            const sent = () => here || (timer = setTimeout(() => d.done() || more(1), lateAfter()));
            piece(core.file_fragment_id(f.key, g, j), `${ref.name}: part ${g + 1} of ${f.plan.gens}`, sent).then(state => {
              here = true;
              clearTimeout(timer);
              out--;
              if (!d.done()) {
                let good = !!state;
                if (!state) d.none(j);
                else
                  try {
                    d.add(j, state);
                  } catch (e) {
                    good = false;
                    ctx.failed("files", e, `${ref.name}: a fragment refused (${e.message ?? e})`);
                  }
                if (!good) more(1);
              }
              if (d.done() || !(out || line.length)) resolve();
            });
          }
        };
        if (!line.length) return resolve();
        more(round ? line.length : kOf + (how.urgent ? 3 : 0));
      });
      if (!d.done() && round < ROUNDS - 1) ctx.log("files", { what: `${ref.name}: part ${g + 1}: ${d.rank()} of ${kOf} after round ${round + 1}; asking ${d.missing().length} again` });
    }
    if (!d.done()) throw unread(`${ref.name}: part ${g + 1} could not be rebuilt (${d.rank()} of ${kOf} pieces found after ${ROUNDS} rounds)`, Array.from(d.missing(), j => core.file_fragment_id(f.key, g, j)));
    const absent = Array.from(d.not_there()); // listed fragments not there however often asked
    const plain = d.plain();
    // READERS REPAIR: what a read had to rebuild around is made again and put back (in the background; a fragment is
    // deterministic, so a viewer's copy is the uploader's). Only with the file's burn hash — a piece's first write names it.
    if (absent.length && ref.b) {
      const burn = bytes(ref.b);
      for (const j of absent) ctx.background("files: putOne", putOne(core.file_mint(f.key, f.plan.size, g, plain, j, burn), `repairing ${ref.name}`));
      ctx.log("files", { what: `${ref.name}: part ${g + 1}: ${absent.length} fragment(s) not there, made again and put` });
    }
    return plain;
  }

  async function* parts(ref, f, from = 0) {
    for (let g = from; g < f.plan.gens; g++) yield await generation(ref, f, g);
  }
  async function* stream(ref, { from = 0 } = {}) {
    if (ref.inline) return yield unb64(ref.inline);
    const at = await reach(ref);
    yield* parts(at.ref, at.f, from);
  }

  // A FILE WHOLE, CHECKED: the size its reference says (its reader chose by that size) and, its content's hash known, that
  // hash. One of its places that fails either is passed over for the next.
  async function get(ref, { onProgress = () => {} } = {}) {
    if (ref.inline) return new Blob([unb64(ref.inline)], { type: ref.type });
    const refused = message => new Fault("refused-expected", "reading a file", { message });
    let failed;
    for (const p of await places(ref))
      try {
        const f = await open(p);
        if (Number.isFinite(ref.size) && f.plan.size !== ref.size) throw refused("This file is not the size it says, so it was not opened.");
        const hasher = HASH.test(p.h ?? "") ? new glue.FileHasher() : null;
        const got = [];
        let done = 0;
        for await (const b of parts(p, f)) {
          hasher?.update(b);
          got.push(b);
          done += b.length;
          onProgress({ done, size: ref.size });
        }
        if (hasher && hex(hasher.finish()) !== p.h) {
          wrong.add(`${p.key}/${p.root}`);
          throw refused("What was found for this file is not what was uploaded, so it was not opened.");
        }
        return new Blob(got, { type: ref.type });
      } catch (e) {
        failed ??= e;
      }
    throw failed;
  }

  // ONE CHUNK alone (a seek, a range's few chunks in a generation): its systematic fragment — HEDGED: late (`lateAfter` it was
  // sent) or not there, its generation is read as well (`genOnce`: decoded on the first 16), and the first to arrive is taken.
  // Measured 2026-10-06: a 4K fragment's lone chunk waited a get's whole deadline (30 s) while the rest of it took 0.1 s.
  // (12-30: counted from when it was asked, it was "late" in the queue already, and 16 pieces were read for one.)
  async function chunk(ref, i, how = {}) {
    if (ref.inline) return unb64(ref.inline);
    const place = await reach(ref);
    ref = place.ref;
    const f = place.f;
    const g = Math.floor(i / GEN);
    const listed = await f.listed(g);
    const at = (i % GEN) * f.plan.chunk;
    return new Promise((resolve, reject) => {
      let raced = false;
      let over = false;
      let fails = 0;
      let timer = 0;
      const got = c => ((over = true), clearTimeout(timer), resolve(c));
      const fail = e => ++fails === 2 && reject(e);
      const whole = () => genOnce(ref, f, g, { urgent: how.urgent });
      const race = () => {
        if (raced || over) return;
        raced = true;
        clearTimeout(timer);
        whole().then(all => got(all.slice(at, at + f.plan.chunk)), fail);
      };
      const piece = asker(ref, how, () => !over, true);
      const up = how.hurry;
      how.hurry = () => (up(), raced && !over && ctx.optional("files: hurried", whole(), () => null)); // (its failure is `race`'s to tell)
      piece(core.file_fragment_id(f.key, g, i % GEN), `${ref.name}: a part`, () => raced || (timer = setTimeout(race, lateAfter())))
        .then(state => {
          if (!state) throw new Error(`${ref.name}: a part is not there`);
          return glue.file_read_chunk(f.key, f.plan.size, JSON.stringify(listed), i, state);
        })
        .then(got, e => (fail(e), race()));
    });
  }

  // (RE-KEYING a row — a space's, or this person's own — is its NODE's alone: `rekey_round` / `recode`, G2c 3e and 4a
  // unit d. `recode` and its burn were here before.)

  // A BYTE RANGE of a file (a video played by range): the chunks it covers, each read alone (a seek reads only what it
  // lands in), the last few kept.
  const chunks = new Map(); // `${root}/${i}` → { how, p: Promise<bytes> }, the latest 96
  const chunkOnce = (ref, i, { urgent = false } = {}) => once(chunks, 96, `${ref.root}/${i}`, how => chunk(ref, i, how), urgent);
  // A GENERATION whole (`generation`), the latest 16 kept: a fragment's neighbours share them, and the four a player reads at
  // once touch ten in 4K, with a smaller size's beside them where one is late.
  const gens = new Map();
  const genOnce = (ref, f, g, { urgent = false } = {}) => once(gens, 16, `${ref.root}/g${g}`, how => generation(ref, f, g, how), urgent);
  // `urgent`: what the page needs NOW (the fragment playback reaches next) — first in the node's queue of gets.
  async function range(ref, start, len, { urgent = false } = {}) {
    if (ref.inline) return unb64(ref.inline).subarray(start, start + len);
    const place = await reach(ref);
    ref = place.ref;
    const f = place.f;
    const size = f.plan.chunk;
    const end = Math.min(ref.size, start + len);
    const out = new Uint8Array(Math.max(0, end - start));
    // ALL the range's chunks asked AT ONCE: one after another ran at a get's round trip per chunk, not the link. Where
    // the range needs half a generation or more (a 4K fragment: most of one), the generation is read whole — decoded on
    // the first 16 — so no one slow piece holds it; a few chunks are read alone, unless their generation is here already.
    const at = [];
    for (let i = Math.floor(start / size); i * size < end; i++) at.push(i);
    const perGen = new Map();
    for (const i of at) perGen.set(Math.floor(i / GEN), (perGen.get(Math.floor(i / GEN)) ?? 0) + 1);
    const raced = g => gens.has(`${ref.root}/g${g}`) || perGen.get(g) * 2 >= Math.min(GEN, f.plan.chunks - g * GEN);
    const got = await Promise.all(
      at.map(i => {
        const g = Math.floor(i / GEN);
        if (!raced(g)) return chunkOnce(ref, i, { urgent });
        return genOnce(ref, f, g, { urgent }).then(all => all.subarray((i % GEN) * size, (i % GEN + 1) * size));
      }),
    );
    at.forEach((i, n) => {
      const from = Math.max(start, i * size);
      out.set(got[n].subarray(from - i * size, Math.min(end, (i + 1) * size) - i * size), from - start);
    });
    return out;
  }

  // UPLOADS NOT FINISHED (this account's, from any device): the background queue lists them.
  async function uploads() {
    const ups = await storage.table("uploads");
    await ups.settled;
    return ups
      .rows()
      .filter(r => r.value)
      .flatMap(r => {
        try {
          if (r.key.includes("/") || whole.has(r.key)) return [];
          const v = JSON.parse(r.value);
          // A rendition's (rows from before `made` named it by its codec and height).
          if (v.late && !v.draft) return []; // (posted, a few of its pieces on their way)
          if (v.of) v.name = v.of.name;
          else if (v.made || /\.(avc|hevc|av1|aac)\.\d+p\.mp4$/.test(v.name ?? "")) return [];
          const plan = JSON.parse(glue.file_plan(v.size));
          const all = plan.chunks + plan.gens * EXTRA;
          const n = v.n ?? (v.stored ?? []).reduce((n, s) => n + (s?.length ?? 0), 0);
          return [{ name: v.name, size: v.of?.size ?? v.size, done: v.full || v.late ? 1 : Math.min(1, n / Math.max(1, all)), at: v.at, draft: v.draft ?? null, place: v.place ?? null, full: !!v.full }];
        } catch {
          return [];
        }
      });
  }
  // WHAT AN EARLIER PAGE LEFT ON ITS WAY (`late`): its file read back, what is not stored made again and put. Not there to
  // read, or a piece refused: tried again by the next page, for a week.
  const LATE_AFTER = 120000; // (the page that sent it may be at it still)
  const LATE_FOR = 7 * 86400e3;
  async function finishLate() {
    if (!(await space.account())) return;
    const ups = await storage.table("uploads");
    await ups.settled;
    const [fresh, old] = [Date.now() - LATE_AFTER, Date.now() - LATE_FOR];
    for (const r of ups.rows().filter(r => r.value && !r.key.includes("/"))) {
      const v = saidIn(r.value);
      // (A draft's: only once it is posted, its own row gone — the page closed before this one could say so.)
      if (!v?.late || v.at > fresh || (v.draft && ups.rows().some(d => d.value && d.key === `d/${v.draft}`))) continue;
      const prog = await uploadsProgress(r.key);
      const { stored } = JSON.parse(prog.read());
      const ref = { key: r.key, root: v.late.root, b: v.late.b, name: v.name, size: v.size, type: v.type };
      const done = v.at < old || (await ctx.optional("files: the rest of an upload", finish(ref, stored), () => false));
      if (done) await prog.done(false);
    }
  }
  async function finish(ref, stored) {
    const f = await open(ref);
    let ok = true;
    for (let g = 0; g < f.plan.gens; g++) {
      const have = new Set((stored[g] ?? []).map(x => x[0]));
      const missing = (await f.listed(g)).map(x => x[0]).filter(j => !have.has(j));
      if (!missing.length) continue;
      const plain = await generation(ref, f, g);
      const got = await Promise.all(missing.map(j => putOne(core.file_mint(f.key, f.plan.size, g, plain, j, bytes(ref.b)), `${ref.name}: the rest of it`)));
      ok &&= !got.includes(false);
    }
    return ok;
  }
  let finishing = null; // (one at a time)
  const left = () => (finishing ??= ctx.background("files: what was left on its way", idle().then(finishLate).finally(() => (finishing = null))));
  left();
  addEventListener("craftworks:auth", e => e.detail?.did && left());
  // (Its part: whether a file is still there, and what is not put back.)
  const mending = (await ctx.require("files-mend"))({ core, glue, storage, open, places, fetchState, silent, putOne, hex, bytes, GEN, EXTRA, SLICE });
  const { look, mend, begun, hashOf, isFile } = mending;
  // Told when the uploads change (a page's or another device's): what shows them redraws then, never on a timer.
  const onUploads = async fn => (await storage.table("uploads")).onChange(fn);
  return { put, refOf, together, uploads, onUploads, sent, keyOf, look, mend, begun, hashOf, isFile, get, stream, chunk, range, current, adopt, publicity, rows: ctx.total("files.rows", () => [], rows), rowOf: ctx.total("files.rowOf", () => null, rowOf), rowFor: ctx.total("files.rowFor", () => null, rowFor), salt, uploaded, plan: size => JSON.parse(glue.file_plan(size)) };
}
