// FILE KEYS, a capability (ARCHITECTURE §6 Access): what of a person's files stays on THIS PAGE — nothing they are
// keyed by. A SPACE's files are its NODE's (G2c 3e, FOUNDATION "ONE PICTURE, ONE DECIDER"): `rekey_round` writes a
// removal's new salt, re-keys every row due in the space (the old salt's, a row no longer read in public, a row adopted
// from another space) and takes a row another node re-keyed (live k90-kick-closed on fx, G2c 3b: C's page saw B out at
// once and wrote a salt 100 s before A's node wrote its own — two salts for one removal). This person's OWN files are
// their NODES' too (G2c 4a, `rekey_round::plan_own`): their salt (the first, and a new one on each removal of a device),
// a row adopted from a space (`n` -2) copied under it — shared among their devices by turn (`pass(null)` here before) —
// and an upload to a space they left kept as their own (`keep_own`, from the `u/<id>` record `files.put` writes;
// `keepOwn` here before).
//
// Left here: THE ONE-TIME BACKFILL of `u/<id>` (`recordOld`) — each Drive item of an upload made to a space this person
// is still in BEFORE that record was written — deleted once every account has run it (`.claude/g2c-plan.md`, 4a).
export async function start(ctx) {
  const [space, files, roles, storage, driveStore] = await Promise.all(["space", "files", "roles", "storage", "drive-store"].map(n => ctx.require(n)));

  // THE ONE-TIME BACKFILL (G2c 4a unit c): each Drive item naming a file in a space this person is still in, recorded
  // as their upload there (`files.uploaded`) — what `keepOwn` kept from; once (`u-backfilled` in their own files).
  async function recordOld() {
    const own = await storage.table("files");
    await own.settled;
    if (own.rows().some(r => r.key === "u-backfilled" && r.value)) return;
    // ("Still in it" only from a COMPLETE list, its roles read: a partial one would record nothing of a space not read.)
    const list = await space.mine.strict();
    if (list.complete === false) return;
    const inside = new Map();
    for (const sp of list.filter(s => s.kind === "server")) {
      const r = await roles.of.strict(sp);
      await r.settled;
      if (!r.left) inside.set(sp.id, sp);
    }
    for (const item of await driveStore.list(null)) {
      const ref = item.ref;
      const sp = ref?.in && ref.id ? inside.get(ref.in) : null;
      if (!sp) continue;
      // (Its key, root and content HASH as its space's row holds them now — the node copies by the hash: a row with
      // none it cannot re-key, `recode`.)
      const row = await ctx.optional("file-keys: rowOf", files.rowOf(sp, ref.id), () => null);
      if (row?.h) await files.uploaded(sp, { id: ref.id, key: row.key, root: row.root, ...(row.b ? { b: row.b } : {}), h: row.h, app: "drive" });
    }
    await own.put("u-backfilled", String(Date.now()));
  }

  let started = false;
  async function begin() {
    if (started || !(await space.account())) return;
    started = true;
    await ctx.background("file-keys: the one-time backfill", recordOld()).catch(e => ((started = false), ctx.failed("file keys", e, `uploads to spaces not recorded yet — ${e.message ?? e}`)));
  }
  addEventListener("craftworks:auth", () => ctx.background("file-keys: begin", begin()));
  await begin().catch(e => ctx.log("file keys", { what: e.message ?? String(e) }));
  return { kick: () => ctx.background("file-keys: begin", begin()) };
}
