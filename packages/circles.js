// CIRCLES, a capability: a person's AUDIENCES as SPACES — the one implementation of "seen by just these people": their
// FRIENDS, their FOLLOWERS. A circle is a space they own (kind `server`, `circle: "friends" | "followers"`, never on
// the spaces panel): its MLS group seals what is posted there to its members, each listed and told (they enter by
// themselves), each removed
// by a `remove` act (the group moves to a new epoch: a removed friend reads nothing written after). Its place holds
// the items posted for it (`items.submit({ audience: "friends" })`), read in the members' feeds like any space's.
// Its owner posts; its members read, comment and vote (the same `roles` policies as any space).
// MEMBERS KEPT BY THE ACCOUNT's NODES (G2c 4a — `circles` + `acts::kept` in the delegate; this page's `sync` before):
// friends are the mutual friends (`edge`: friend); followers whoever follows — a follow drops a notice in the followed
// person's inbox (`edge.people.set("follow")`), which their node opens and counts as `follower` — never asked, never
// approved. The page names each circle it made in the mandate (`upkeep`: `circle:<which>`); nothing else here decides.
//
//   const circles = await ctx.require("circles");
//   const sp = await circles.of("friends")   // the circle (made the first time it is wanted)
//   (Checked by every reader, cited by every writer: `roles.mayWrite`, `roles.credToCite`.)
//
// WRITE CREDENTIALS — who may comment or vote where only friends or followers may, provable to ANY reader without the
// list ever published: per friend or follower, an UNLISTED public table of the owner's account named by a token
// (`directory.credTable`) its nodes DERIVE (the same on every device), its row `for` naming the holder's DID and circle.
// The token reaches the holder through their inbox (`credin-…` in their `people`, kept by their node); a comment or vote
// cites it; a reader reads that table and checks it names the writer. Listed only in the account's own directory (what a
// key rotation moves), never on its card: not found by anyone not told it. A friend no longer: the table cleared.
export async function start(ctx) {
  const space = await ctx.require("space");
  const AUDIENCES = { friends: { name: "Friends", relation: "friend" }, followers: { name: "Followers", relation: "follower" } };
  const mineOf = async which => {
    const me = await space.me.strict();
    return (await space.mine.strict()).find(s => s.circle === which && space.madeBy(s, me)) ?? null;
  };

  // A CIRCLE is a GROUP (`groups`: the one "seen by just these people"), keyed by its audience.
  const groups = await ctx.require("groups");
  async function of(which) {
    if (!AUDIENCES[which]) throw new Error(`no such audience: ${which}`);
    const had = await mineOf(which);
    if (had) return had;
    const handle = await ctx.optional("circles: name", (await ctx.require("directory")).name((await space.me.strict())), () => "");
    const sp = await groups.of(`circle:${which}`, {
      name: `${AUDIENCES[which].name} of ${handle || "me"}`,
      // Its place (a board): its owner posts; its members read, comment and vote.
      setup: async (_, r) => {
        // (Its board: what it needs, enabled — posts, comments, reactions.)
        for (const cap of ["text", "comments", "reactions"]) await r.enable(cap, true);
        await r.act({ act: "policy", path: "", action: "post", who: "admins" });
      },
    });
    return sp;
  }

  // A creator's LEVEL GROUP (rewards §5a): PRO or VIP — a group like a circle, joined by ASKING (its bag `level <id>`)
  // and let in by any member while the asker's card reaches the level (`conversation`, and the identity delegate with
  // no page open); a gated item of theirs is sealed to it.
  const LEVEL_NAMES = { pro: "PRO", vip: "VIP" };
  async function level(lv) {
    if (!LEVEL_NAMES[lv]) throw new Error(`no such level: ${lv}`);
    const handle = await ctx.optional("circles: name", (await ctx.require("directory")).name((await space.me.strict())), () => "");
    return groups.of(`level:${lv}`, {
      name: `${LEVEL_NAMES[lv]} of ${handle || "me"}`,
      setup: async (sp, r) => {
        await r.act({ act: "policy", path: "", action: "join", who: `level:${lv}` });
        // (Its board: what it needs, enabled — posts, comments, reactions.)
        for (const cap of ["text", "comments", "reactions"]) await r.enable(cap, true);
        await r.act({ act: "policy", path: "", action: "post", who: "admins" });
      },
    });
  }

  return { of, level };
}
