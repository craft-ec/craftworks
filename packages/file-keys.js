// FILE KEYS, a capability (ARCHITECTURE §6 Access): what of a person's files stays on THIS PAGE — everything a SPACE's
// files are keyed by is its NODE's (G2c 3e, FOUNDATION "ONE PICTURE, ONE DECIDER"): `rekey_round` writes a removal's new
// salt, re-keys every row due in the space (the old salt's, a row no longer read in public, a row adopted from another
// space) and takes a row another node re-keyed — this page decides none of it and writes no salt and no row there (live
// k90-kick-closed on fx, G2c 3b: C's page saw B out at once and wrote a salt 100 s before A's node wrote its own — two
// salts for one removal).
//
// This person OUT of a space (removed, or left): the files they uploaded there kept as their own — its NODE's
// (`rekey_round::keep_own`, from the `u/<id>` record `files.put` writes in their own files: G2c 4a unit c; `keepOwn`
// here before). Left here (no node twin yet — G2c Phase 4, `.claude/g2c-plan.md`):
// - This person's OWN files (the account's `files`, no space): a row ADOPTED from another space copied under its own
//   key, a row with no hash hashed first (`rules::rekey::plan` with no salt — never a rotation).
// - THE ONE-TIME BACKFILL of `u/<id>` (`recordOld`): each Drive item of an upload made to a space BEFORE that record was
//   written — deleted once every account has run it (`.claude/g2c-plan.md`, 4a inventory).
//
// Triggers: the page's start, the account's `files` and each space's roles changing, a new epoch (`craftworks:keys`). A
// row that failed is tried again on the next trigger, not in a loop.
export async function start(ctx) {
  const [space, files, roles, storage, driveStore] = await Promise.all(["space", "files", "roles", "storage", "drive-store"].map(n => ctx.require(n)));
  const shared = space.shared;
  const label = sp => (shared(sp) ? space.shown(sp) : "your files");
  const failed = new Map(); // row → the trigger count it failed at
  let triggers = 0;
  const { glue } = await ctx.require("node");

  // THE ONE-TIME BACKFILL (G2c 4a unit c): each Drive item naming a file in a space this person is still in, recorded
  // as their upload there (`files.uploaded`) — what `keepOwn` kept from; once (`u-backfilled` in their own files).
  async function recordOld(inside) {
    const own = await storage.table("files");
    if (own.rows().some(r => r.key === "u-backfilled" && r.value)) return;
    for (const row of await driveStore.list(null)) {
      const ref = row.ref;
      if (!ref?.in || !ref.id || !inside.has(ref.in) || !ref.key || !ref.root) continue;
      const sp = (await space.mine()).find(s => s.id === ref.in);
      if (sp) await files.uploaded(sp, { id: ref.id, key: ref.key, root: ref.root, ...(ref.b ? { b: ref.b } : {}), app: "drive" });
    }
    await own.put("u-backfilled", String(Date.now()));
  }

  // A SPACE: whether this person is still in it (its files are its node's). THE ACCOUNT's own files: the one plan
  // (`rules::rekey::plan`, no salt: adopted and unhashed rows only) and the rows due re-keyed here.
  async function pass(sp) {
    if (shared(sp)) {
      const r = await roles.of.strict(sp);
      await r.settled;
      return !r.left;
    }
    const me = await space.me.strict();
    const rows = await files.rows.strict(sp);
    // (Every name its rows carry reads in public here: a person's own files have no policy — the one rule's subject,
    // `rules::rekey::subject`.)
    const anyone = [...new Set(rows.flatMap(x => [x.dom, x.app ?? "drive"].filter(Boolean)).concat("file"))];
    const plan = JSON.parse(glue.rekey_plan(JSON.stringify({
      salt: null,
      out: [],
      members: [me],
      gone: [],
      banned: [],
      rows: await Promise.all(rows.map(async x => ({ id: x.id, n: x.n ?? -2, pub: !!x.pub, app: x.app ?? "drive", ...(x.dom ? { dom: x.dom } : {}), moved: await files.lastMoved(sp, x) }))),
      anyone,
      me,
      now: Date.now(),
    })));
    for (const { id, pub } of plan.due) {
      const row = rows.find(x => x.id === id);
      const k = `/${id}`;
      if (!row || failed.get(k) === triggers) continue;
      try {
        await files.recode(sp, row, { pub });
        failed.delete(k);
        ctx.log("file keys", { what: `${label(sp)}: ${row.id.slice(0, 8)}… re-keyed (${pub ? "public" : "sealed for its members"})` });
      } catch (e) {
        failed.set(k, triggers);
        ctx.failed("file keys", e, `${label(sp)}: ${row.id.slice(0, 8)}… not re-keyed yet — ${e.message ?? e}`);
      }
    }
    return true;
  }

  // ONE PASS AT A TIME, every space; a trigger during a pass runs one more after it.
  let running = null;
  let again = false;
  async function all() {
    const list = await space.mine.strict();
    const mine = list.filter(s => s.kind === "server");
    const inside = new Set();
    for (const sp of [null, ...mine]) if (await pass(sp).catch(e => ctx.failed("file keys", e, `${label(sp)}: ${e.message ?? e}`)) !== false && sp) inside.add(sp.id);
    // "Left that space" only from a COMPLETE list: a partial one would move every file of a space not read yet.
    if (list.complete !== false) await recordOld(inside);
  }
  function kick() {
    triggers += 1;
    if (running) return void (again = true);
    // (A pass whose spaces could not be read stops — reported by its kind — and the next trigger runs it again.)
    running = ctx.background("file-keys: pass", (async () => {
      do {
        again = false;
        await all();
      } while (again);
    })()).finally(() => (running = null));
  }

  // TRIGGERS: the account's table and each space's roles changing; a new epoch; the start (or the login, when nobody is yet).
  const watched = new Set();
  async function watch() {
    const mine = (await space.mine()).filter(s => s.kind === "server");
    for (const sp of [null, ...mine]) {
      const k = sp?.id ?? "";
      if (watched.has(k)) continue;
      watched.add(k);
      if (shared(sp)) (await roles.of.strict(sp)).onChange(kick);
      else (await storage.table("files")).onChange(kick);
    }
  }
  let started = false;
  async function begin() {
    if (started || !(await space.account())) return;
    started = true;
    await watch();
    addEventListener("craftworks:keys", kick);
    (await storage.table("spaces")).onChange(() => watch().then(kick));
    kick();
  }
  addEventListener("craftworks:auth", () => ctx.background("file-keys: begin", begin()));
  await begin().catch(e => ctx.log("file keys", { what: e.message ?? String(e) }));
  return { kick };
}
