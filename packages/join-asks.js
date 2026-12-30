// WHO ASKS TO JOIN, a service: a request to join a space, told in the bell of everyone who may let them in (12-30: only the
// space's Invites page read them, so a request waited until somebody happened to open it). One line a space. The requests are
// `conversation.requestsOf`; only a space that lets people ask (its join policy "ask") has any to look for, and its list of
// them is FOLLOWED: the node says when somebody asks, so it is not asked again and again. Gone from the bell once the
// Invites page has shown it, on every device, or once it is decided.
//
//   (await ctx.require("join-asks")).seen(sp, waiting)   // these are on the screen now
export async function start(ctx) {
  const [space, roles, conversation, index, storage, edge, lifecycle] = await Promise.all(["space", "roles", "conversation", "index", "storage", "edge", "lifecycle"].map(n => ctx.require(n)));
  const at = new Map(); // space id → { stop, waiting: [{ did, at }] }: the spaces whose requests are looked for
  const heard = new Set(); // the spaces whose roles and rules are listened to
  let tell = () => {};
  let marks = null; // the account's `reads`: a space's row `join/<id>` → { seen: ["<did> <at>"] }
  // (Each request by itself, never "up to that time": the time is the asker's own word.)
  const keyOf = q => `${q.did} ${q.at}`;
  const seenIn = id => {
    try {
      return JSON.parse(marks?.rows().find(r => r.key === `join/${id}`)?.value ?? "{}").seen ?? [];
    } catch {
      return []; // (a row not ours to read: nothing seen)
    }
  };
  const forget = id => (at.get(id)?.stop(), at.delete(id));

  async function lookIn(sp) {
    const me = await space.account.strict();
    const r = me && (await roles.of.strict(sp));
    await r?.settled;
    if (r && !heard.has(sp.id)) (heard.add(sp.id), r.onChange(() => again(sp)));
    if (!r || r.left || r.policy("", "join") !== "ask" || !r.can(me.id, "invite")) return forget(sp.id), tell();
    if (!at.has(sp.id)) {
      const it = { sp, waiting: [], stop: () => {} };
      at.set(sp.id, it);
      const stop = await index.watchRequests(conversation.openCode(sp.id), () => again(sp));
      at.get(sp.id) === it ? (it.stop = stop) : stop();
    }
    const [{ waiting }, people] = await Promise.all([conversation.requestsOf(sp), edge.people()]);
    if (at.has(sp.id)) at.get(sp.id).waiting = waiting.filter(q => !people.is("block", q.did));
    tell();
  }
  // (Many changes at once — a space's acts arriving — are one look.)
  const soon = new Map();
  const again = sp => void (soon.has(sp.id) || soon.set(sp.id, setTimeout(() => (soon.delete(sp.id), ctx.background("join-asks: look", lookIn(sp))), 1000)));
  let all = null;
  const soonAll = () => void (all ??= setTimeout(() => ((all = null), ctx.background("join-asks: look", look())), 2000));
  async function look() {
    if (!(await space.account.strict())) return;
    if (!marks) {
      marks = await storage.table("reads");
      marks.onChange(() => tell());
      // (A space made, joined or left on any device: looked at then.)
      (await storage.table("spaces")).onChange(() => soonAll());
    }
    const mine = (await space.mine.strict()).filter(s => s.kind === "server" && !space.isGroup(s));
    for (const id of at.keys()) if (!mine.some(s => s.id === id)) forget(id);
    for (const sp of mine) await ctx.optional("join-asks: a space", lookIn(sp), () => null);
  }
  const bell = () =>
    [...at].flatMap(([id, { sp, waiting }]) => {
      const seen = new Set(seenIn(id));
      const fresh = waiting.filter(q => !seen.has(keyOf(q)));
      if (!fresh.length) return [];
      return [{ id: `join/${id}`, where: space.shown(sp), count: 1, at: Math.min(Date.now(), fresh[0].at), by: fresh[0].did, text: fresh.length > 1 ? `and ${fresh.length - 1} more ask to join` : "asks to join", route: `#/spaces/${id}/invites` }];
    });
  async function seen(sp, waiting) {
    if (!waiting.length || !(await space.me())) return;
    const t = await storage.table("reads");
    await t.settled;
    marks ??= t;
    // (Those still waiting alone are kept: one decided is never told again.)
    const [had, now] = [seenIn(sp.id), waiting.map(keyOf)];
    if (now.some(k => !had.includes(k))) await t.put(`join/${sp.id}`, JSON.stringify({ seen: now.slice(0, 200) }));
    tell();
  }

  ctx.background("join-asks: the bell", ctx.require("activity").then(a => void (tell = a.also(bell))));
  // (Followed, so this is for a space joined since, and against a push that was lost.)
  lifecycle.job("join-asks", { every: 900e3, delay: 15e3, needs: async () => !!(await space.account()) || "nobody is logged in", run: look });
  addEventListener("craftworks:auth", () => ([...at.keys()].forEach(forget), (marks = null), tell()));
  return { seen };
}
