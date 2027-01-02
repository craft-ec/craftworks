// MODERATORS, a capability: who may confirm a report of something PUBLIC, and what they decided (onlyabrak, 12-31: what is
// confirmed is hidden for everyone, and can be undone). A report alone hides nothing. Nothing is deleted: nobody can, on
// Freenet; Craftworks doesn't show or list it. A person's own hides, flags and lists are `moderation`'s, and apart from this.
//
//   const mods = await ctx.require("moderators");
//   mods.on                        // this site has moderators at all
//   mods.holders()                 // who may confirm, now: [{ did, first, at }]
//   await mods.am()                // is this account one?   await mods.amFirst()  // does it keep the list?
//   mods.decision(ref)             // what stands about an item: { ref, act, why, say, at, by, author, kind } | null
//   mods.hidden(ref)               // that, where it is "hide"; else null
//   await mods.soon()              // the decisions read, or a second gone: for one thing opened by its link (`true`: read)
//   mods.all()                     // every decision that stands, the newest first
//   await mods.decide(ref, act, { why, say, author, kind })   // "hide" | "dismiss" | "open" (an undo)
//   await mods.name(did)   await mods.unname(did)             // the list kept by the first one
//   mods.onChange(fn)
//
// ON THE NETWORK, two PUBLIC TAILS (only their account writes each, so each row is signed by it):
//   `moderators` of the FIRST one (`moderators-config`: { list }): `<did>` → { v, at }, who else may
//   `decisions` of each: `post:<ref>` → { v, act, why, say, at, by?, author?, kind? }
// `holders` IS THE ONE PLACE that says who may: another way of choosing them (a vote) replaces that function, and the
// decisions stay as they are written.
export const WHY = {
  hate: { name: "Hate speech", is: "hate speech", holds: "Slurs, or calls for violence against people.", short: "Hate speech" },
  illegal: { name: "Illegal or non-consensual", is: "illegal or non-consensual", holds: "Harm to people shown without consent, or crimes.", short: "Illegal" },
  rating: { name: "Wrong content rating", is: "given the wrong content rating", holds: "It should be Mature or Adult.", short: "Rating" },
};
const ACTS = new Set(["hide", "dismiss", "open"]);
const DID = /^did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64}$/;
const json = t => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};
// WHAT STANDS of what was decided: per item, the newest word of anybody who may. `tails`: [{ did, first, rows }]. (`by`: the
// first one's tail alone may name another: what someone they took off the list had decided, kept in their own name.)
export function standing(tails) {
  const out = new Map();
  for (const { did, first, rows } of tails)
    for (const r of rows) {
      const d = r.key.startsWith("post:") && r.value ? json(r.value) : null;
      if (!d || !ACTS.has(d.act) || !Number.isFinite(d.at)) continue;
      const ref = r.key.slice(5);
      const was = out.get(ref);
      if (was && (was.at > d.at || (was.at === d.at && was.signed < did))) continue;
      out.set(ref, { ref, act: d.act, why: WHY[d.why] ? d.why : null, say: String(d.say ?? "").slice(0, 500), at: d.at, by: first && DID.test(d.by ?? "") ? d.by : did, signed: did, author: DID.test(d.author ?? "") ? d.author : null, kind: typeof d.kind === "string" ? d.kind : null });
    }
  return out;
}

export async function start(ctx) {
  const [directory, space, { within }] = await Promise.all(["directory", "space", "node"].map(n => ctx.require(n)));
  const { list } = JSON.parse(new TextDecoder().decode(await ctx.require("moderators-config")));
  const FIRST = DID.test(list ?? "") ? list : null;
  const [NAMES, DECISIONS, SOON] = ["moderators", "decisions", 1000];
  const changed = [];
  const fire = () => ((stands = null), changed.forEach(f => f()));
  let names = null; // the first one's list
  const tails = new Map(); // did → their decisions' tail
  let stands = null;

  const holders = () => {
    if (!FIRST) return [];
    const named = (names?.rows() ?? []).filter(r => r.value && DID.test(r.key) && r.key !== FIRST).map(r => ({ did: r.key, first: false, at: json(r.value)?.at ?? 0 }));
    return [{ did: FIRST, first: true, at: 0 }, ...named.sort((a, b) => a.at - b.at)];
  };
  // ONE TAIL, followed. Its owner's card names it only once it is made (nobody asks for what is not there), so until then
  // the card is what is listened to.
  async function opened(did, name, keep) {
    const t = await directory.publicOf(did, name);
    if (!t) return;
    keep(t);
    t.onChange(fire);
    await t.answer?.();
    fire();
    if (t.rows().length) return;
    const card = await directory.publicOf(did, "card");
    let again = false;
    card?.onChange(() => {
      if (again || t.rows().length || !card.rows().some(r => r.key === name && r.value)) return;
      again = true;
      ctx.background("moderators: made since", opened(did, name, keep).then(() => t.reread?.()));
    });
  }
  const reading = new Set();
  const follow = () =>
    Promise.all(holders().filter(x => !reading.has(x.did)).map(x => (reading.add(x.did), opened(x.did, DECISIONS, t => tails.set(x.did, t)).catch(e => (reading.delete(x.did), Promise.reject(e))))));
  const first = FIRST
    ? ctx.background("moderators: read", Promise.all([follow(), opened(FIRST, NAMES, t => (names = t)).then(follow)]))
    : Promise.resolve();
  changed.push(() => names && ctx.background("moderators: followed", follow()));

  const now = () => (stands ??= standing(holders().filter(x => tails.has(x.did)).map(x => ({ ...x, rows: tails.get(x.did).rows() }))));
  const decision = ref => now().get(ref) ?? null;
  const me = async () => (await space.account.strict())?.id ?? null;
  const am = async () => holders().some(x => x.did === myself) || (await me().then(id => ((myself = id), holders().some(x => x.did === id))));
  let myself = null;
  addEventListener("craftworks:auth", () => ((myself = null), fire()));
  const amFirst = async () => !!FIRST && (await me()) === FIRST;

  async function write(t, ref, d) {
    await t.put(`post:${ref}`, JSON.stringify({ v: 1, ...d }));
    fire();
  }
  async function decide(ref, act, { why = null, say = "", author = null, kind = null } = {}) {
    if (!ACTS.has(act)) throw new Error("that is not something to decide");
    const id = await me();
    if (!holders().some(x => x.did === id)) throw new Error("only a moderator decides this");
    const t = await directory.publicOf.strict(id, DECISIONS);
    await t.settled;
    tails.set(id, t);
    // (After what it answers, whatever this computer's clock says.)
    const at = Math.max(Date.now(), (decision(ref)?.at ?? 0) + 1);
    await write(t, ref, { act, why, say: String(say).trim().slice(0, 500), at, ...(author ? { author } : {}), ...(kind ? { kind } : {}) });
  }
  async function listOf() {
    if (!(await amFirst())) throw new Error("only the first moderator changes the list");
    names = await directory.publicOf.strict(FIRST, NAMES);
    await names.settled;
    return names;
  }
  async function name(did) {
    if (!DID.test(did) || did === FIRST) throw new Error("that is not somebody to add");
    await (await listOf()).put(did, JSON.stringify({ v: 1, at: Date.now() }));
    fire();
  }
  // TAKEN OFF the list: their tail is not read from then on, so nothing they write later counts, whatever time it says; what
  // they had decided and still stands is written here first, in their name.
  async function unname(did) {
    const t = await listOf();
    const mine = await directory.publicOf.strict(FIRST, DECISIONS);
    await mine.settled;
    tails.set(FIRST, mine);
    for (const d of [...now().values()].filter(d => d.signed === did)) await write(mine, d.ref, { act: d.act, why: d.why, say: d.say, at: d.at, by: d.by, author: d.author, kind: d.kind });
    await t.remove(did);
    (tails.delete(did), reading.delete(did));
    fire();
  }
  return {
    on: !!FIRST, WHY, holders, am, amFirst, decision, decide, name, unname,
    hidden: ref => (decision(ref)?.act === "hide" ? decision(ref) : null),
    soon: (whole = false) => (whole ? first : within(first, SOON, null)),
    all: () => [...now().values()].sort((a, b) => b.at - a.at),
    onChange: f => changed.push(f),
  };
}
