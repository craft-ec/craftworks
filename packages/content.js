// CONTENT, a capability: the SHAPE of an authored item — a message, a post, a comment, a note — defined once, for
// every container it lives in (a channel, a thread, a notebook). UI never defines its own: a page shows content.
//
// An item is `{ id, kind, body, at, by, re, title, in, edited, reactions, files }`: its own id, what kind it is ("message", …),
// its body (text), when it was made, its author (a DID), the item it answers (`re`), a title (a post's), where it was
// put when that is not its table (`in`: a post's board, a comment's post), when it was last edited, and the
// REACTIONS to it (`{ "👍": [did…] }`) — each a small item of kind "reaction" in the same table, keyed by the item,
// the emoji and its author (so two people's never meet in one row), never listed itself. It lives in its CONTAINER's table — each item in its author's own feed (`storage`), so
// nobody writes into another's; readers see every author's merged. In a space its author is its feed's WRITER, as the
// space's roles know it (never what the item claims). Only its author edits or removes it; removing another's is a
// moderator's hide (`moderation`), and what is hidden is left out.
//
//   const content = await ctx.require("content");
//   const room = await content.in(channel)     // a container: a channel (a sub-space), or the account (none)
//   const room = await content.in(channel, { paged: true })   // READ BY PAGES: the newest first; room.older(n) for
//                                              // more, room.hasMore() — never the whole history (phase 3, Reads)
//   room.list()                                // [{ id, kind, body, at, by }], oldest first
//   await room.post("message", "hello")        // the new item's id
//   await room.post("message", "hi", { re })  // a REPLY: `re` the id of the item it answers
//   await room.post("post", body, { title, in })  // a titled item, put in a place (`in`) its table is not
//   await room.react(id, "👍", on)             // this person's reaction to an item, on or off
//   await room.edit(id, body)   await room.remove(id)   room.onChange(fn)
//   room.mayRemove(item)                      // its author, or a moderator here
//   room.mayPost()   room.postingRule()        // this person may post here now; "everyone" | "admins" (the app's setting)
//   room.reactions()                           // every reaction row here [{ item, emoji, by }] (also to items elsewhere)
//   room.own()   await room.putOwn(key, value)   await room.dropOwn(key)   // this person's rows as stored (a copy's)
//   await room.settled                        // every author's feed tried once (more may still arrive)
//   room.back()                               // EARLIER ITEMS LOOKED THROUGH (a search: `message-search`), apart from what the room
//                                             // shows: { next(n), list(), floor(), done, turn } (`lookBack`, below); paged only
//
// A PUBLIC container `{ kind: "public", did, name }` is one person's public tail `name` (`directory.publicOf`): only
// their account writes it, so every item in it is THEIRS, whatever it claims; anyone reads it. Their reactions there
// may name items anywhere (`posts` keeps votes and comments on others' posts in the voter's own tail).
// HISTORY's baseline: the versions of an item shown (a plan raises it later; `storage` keeps its roots 7 days).
const HISTORY = 20;
// EARLIER ITEMS LOOKED THROUGH, a page at a time from the newest, never held in the room itself: what a room holds is read
// again at every change. `page`: the table's; `judge(rows)`: the items among them this person sees; `now()`: what the table
// says since, { rows, removed }; `onChange`: told when either may say otherwise. `of()`: the writers' feeds it is read from —
// another one found later may hold items of any time: looked through again from the newest. `unsure()`: writers still being
// read; `decided()`: once they are. THE END COUNTS ONLY WHEN ALL OF THEM WERE READ (01-02: asked as the page opened, it was
// "all there are" after 50 of 421 messages, and stayed so).
function lookBack({ page, judge, now, onChange, of, unsure, decided }) {
  const held = new Map(); // key → row
  let before = "", done = false, seen = null, from = of(), some = false, turn = 0, run = 0;
  onChange(() => ((seen = null), turn++));
  const again = () => ((before = ""), (done = some = false), (from = of()), run++);
  const same = () => from === of() || again();
  return {
    get done() {
      return same(), done;
    },
    // (Counts up as anything arrives: a page that lacked something is worth asking for again.)
    get turn() {
      return turn;
    },
    // The next page: how many it brought, and whether it lacked a writer's who did not answer (`late`: the same page next time).
    async next(n = 200) {
      same();
      if (done) return { n: 0, late: false };
      const mine = run;
      some ||= unsure();
      const p = await page({ lo: "t", before, limit: n });
      for (const row of p.rows) held.set(row.key, row);
      seen = null;
      same();
      if (mine !== run) return { n: p.rows.length, late: false };
      if (!p.late && !p.next && (some ||= unsure())) {
        await decided();
        if (mine === run) again();
        return { n: p.rows.length, late: unsure() };
      }
      if (!p.late) [before, done] = [p.next ?? "", !p.next];
      return { n: p.rows.length, late: !!p.late };
    },
    // (One changed since is as it is now; one taken out is gone.)
    list() {
      if (seen) return seen;
      const { rows, removed } = now();
      const all = new Map(held);
      for (const { key } of removed) all.delete(key);
      for (const row of rows) if (all.has(row.key)) all.set(row.key, row);
      return (seen = judge([...all.values()]));
    },
    // The time down to which every item was looked at (Infinity: none yet; 0: all there are).
    floor: () => (same(), done ? 0 : timeIn(before)),
  };
}
const timeIn = key => (/^t[0-9a-z]{9}/.test(key ?? "") ? parseInt(key.slice(1, 10), 36) : Infinity);
export async function start(ctx) {
  const storage = await ctx.require("storage");
  const { newHex } = await ctx.require("node");
  const space = await ctx.require("space");
  // An item's ID SORTS BY TIME (phase 3, Reads): `t` ‖ its time (ms, base 36, 9 places) ‖ 8 random hex — so a table read
  // backwards from its end gives the newest first ("latest N", then older pages). `t` sorts after the random hex ids from
  // before and the reactions' `r-` keys: a scan of `t…` is the items made since.
  const newId = (at = Date.now()) => `t${Math.floor(at).toString(36).padStart(9, "0")}${newHex(4)}`;

  // Any conversation names its `messages` table and the `scope` (space) it lives in: a channel, its server; a direct
  // conversation, itself.
  async function tableOf(container, opts = {}) {
    // A space's PUBLIC table read from OUTSIDE (not a member): its writers are the public acts' (`roles.ofPublic`).
    // `writers` given (DISCOVER's pointers: who wrote and who answered): only those — still only those the space's roles
    // count as its writers.
    if (container?.outside) {
      const r = await (await ctx.require("roles")).ofPublic(container.scope);
      const keys = () => (container.writers ? container.writers.filter(k => r.writerKeys().includes(k)) : r.writerKeys());
      // (Of those, who MADE this table: somebody who only answered or voted has others, and the space's open list says so.)
      const made = async () => keys().filter(await storage.madePublic(container.scope, container.messages));
      const t = storage.readOnly(container.messages, await made());
      const more = async () => t.add(await made());
      storage.onPublic(container.scope, () => ctx.background("content: a public table made since", more()));
      r.onChange(() => ctx.background("content: a space's writers", more()));
      return t;
    }
    if (container?.kind === "public") {
      const t = await (await ctx.require("directory")).publicOf(container.did, container.name, opts);
      if (!t) throw new Error("that person has no key log yet");
      return t;
    }
    if (!container?.messages || !container.scope) throw new Error(`content does not live in a ${container?.kind ?? "nothing"}`);
    return storage.table(container.messages, container.scope, opts);
  }

  // `extra`: more items, already attributed ({ items(), onChange }: a space's outsiders, `items`) — through the same filter.
  const FIRST = 50; // (a page)
  async function in_(container, { paged = false, extra = null, listed = false } = {}) {
    // PAGED (phase 3, Reads): the table opened LAZY — only the newest page read (`older()` for the next), never the
    // whole history. (A table read from outside: read whole, as before. A person's PUBLIC TAIL: its newest page first, what they
    // reacted to only once it is read whole — `loadAll`.)
    paged = paged && !container?.outside;
    const listsP = ctx.require("moderation").then(m => m.lists());
    ctx.optional("content: lists", listsP, () => null); // (awaited below: a failure is said there)
    const t = await tableOf(container, { lazy: paged, ...(listed ? { listed } : {}) });
    // ITS NEWEST PAGE ASKED FOR NOW: what is read beside it (its rules, what this person hides) never holds it up — the
    // page read below joins it, or finds its blocks here.
    if (paged && !t.absent) ctx.optional("content: its first page", t.page({ lo: "t", limit: FIRST }), () => null);
    const me = await space.me.strict();
    // In a space (not the account): its roles (who wrote what); in a SHARED space (a server) its moderation too (what is
    // hidden). A conversation (direct, group) is between equals: nobody moderates another's items.
    const open = container.kind === "public";
    const outside = !!container.outside;
    const inSpace = !open && (outside || container.scope.kind !== "account");
    const governed = inSpace && (outside || container.scope.kind === "server");
    // Its PATH for access (a channel: `chat/<id>`; a board: `board`): the space's policies there say who may post,
    // comment and vote (inherited from the app and the space).
    const app = container.kind === "channel" ? `chat/${container.id.split("/").pop()}` : container.kind === "board" ? "board" : null;
    // Anything that stands on its own (a post, a video, …: `kinds`) is posted; a comment commented; a reaction voted.
    // (An ATTACHING kind — a caption — is contributed like a comment.)
    const K = await ctx.require("kinds");
    const S = await ctx.require("signals");
    const ACTION = { message: "post", comment: "comment", reaction: "vote", ...Object.fromEntries(K.all().map(k => [k, K.action(k) ?? "post"])), ...Object.fromEntries(K.attaching().map(k => [k, K.action(k) ?? "comment"])) };
    const [r, m] = outside
      ? await ctx.require("roles").then(async x => {
          const pr = await x.ofPublic(container.scope);
          // From outside, what moderation hid is the public acts' hides.
          return [pr, { hidden: table => new Set(pr.acts("hide").filter(a => a.table === table).map(a => a.item)) }];
        })
      : inSpace
        ? await Promise.all([ctx.require("roles").then(x => x.of(container.scope)), governed ? ctx.require("moderation").then(x => x.of(container.scope)) : null])
        : [null, null];
    // A space's PUBLIC table is read by an open list, so a writer not known there is NO ONE YET: their rows wait until the
    // space's people say whose device it is (as `codoc`'s), and what a row says of itself is never taken for it.
    const openList = inSpace && storage.isPublicTable(container.messages);
    // WHO MADE IT: its row's writer — or, a COLLABORATIVE item (a note) another member changed, its creator as the
    // version says, while that member may edit there (the space's `edit` policy then).
    const byOf = (row, v) => {
      const writer = (r ? r.author(row) : null) ?? (openList ? null : (v.by ?? null));
      if (!r || !v.editor || v.editor !== writer || !K.collaborative(v.kind) || typeof v.by !== "string") return writer;
      return R.mayWrite({ action: "edit", item: { kind: v.kind, by: v.by, meta: v.meta }, writer, r, at: Number(v.edited) || Infinity }) === true ? v.by : writer;
    };
    const item = row => {
      try {
        const v = JSON.parse(row.value);
        return {
          id: row.key,
          kind: v.kind,
          body: String(v.body ?? ""),
          at: Number(v.at) || 0,
          by: open ? container.did : byOf(row, v),
          // Who last changed it, when not its creator (a collaborative item: `kinds.collaborative`).
          editor: !open && v.editor && r ? r.author(row) : null,
          re: typeof v.re === "string" ? v.re : null,
          title: typeof v.title === "string" ? v.title : null,
          // WHO SEES IT, chosen when made (`audience`): "members" keeps it to a space's members; none: as the space's
          // policy reads.
          aud: typeof v.aud === "string" ? v.aud : null,
          in: typeof v.in === "string" ? v.in : null,
          edited: Number(v.edited) || 0,
          item: typeof v.item === "string" ? v.item : null,
          emoji: typeof v.emoji === "string" ? v.emoji : null,
          // FILES on it: their references (`files`; shown by `attachments`).
          files: Array.isArray(v.files) ? v.files.filter(f => f && typeof f === "object").slice(0, 20) : [],
          // Its kind's own FIELDS (`kinds`: a movie's year, an episode's season …).
          meta: v.meta && typeof v.meta === "object" && !Array.isArray(v.meta) ? v.meta : {},
        };
      } catch {
        return null;
      }
    };
    // What this person does not see: what moderation hid (for everyone), and what THEY hid (`moderation.lists`: the
    // one check, the same as Discover's).
    const lists = await listsP;
    // THE ROWS NOW: the whole table's — or, PAGED, the pages read so far with the table's own newer rows over them.
    const loaded = new Map(); // key → row, from pages
    let oldest = null; // the oldest item key read (the next page goes on below it)
    let more = true; // pages left
    let short = false; // a page was read without a writer's (late: it comes, and is told as a change)
    let wholeAsked = false; // (being read whole: its rows are told once they are all here)
    const rowsNow = () => {
      if (!paged) return t.rows();
      const all = new Map(loaded);
      for (const row of t.rows()) all.set(row.key, row);
      return [...all.values()];
    };
    // Its REACTIONS, read with each item (keyed `r-<item>-…`: a range per item).
    const withReactions = async rows => {
      if (open) return rows;
      const items = rows.filter(r => !r.key.startsWith("r-"));
      const rs = await Promise.all(items.map(r => ctx.optional("content: t.page", t.page({ lo: `r-${r.key}-`, hi: `r-${r.key}.`, limit: 500 }).then(p => p.rows), () => [])));
      return [...rows, ...rs.flat()];
    };
    // TAKEN OUT, as read: key → who did (a deletion is a row of its own; a row merely not found is not one — 12-25: nodes
    // that had lost a person's posts made them look deleted).
    const takenBy = new Map();
    const pageSaid = p => ((short ||= !!p.late), p.gone?.forEach(g => takenBy.set(g.key, r ? r.author(g) : me)), p.rows.forEach(x => takenBy.delete(x.key)), p);
    // (A person's public tail is one feed of plain rows: its page as stored, a removed row empty.)
    const text = new TextDecoder();
    const pageOf = open
      ? async ({ before = "", ...o }) => {
          if (t.absent) return { rows: [], next: null };
          const p = await t.page({ ...o, after: before });
          const gone = p.rows.filter(([, v]) => !v.length).map(([k]) => ({ key: text.decode(k) }));
          return pageSaid({ rows: p.rows.filter(([, v]) => v.length).map(([k, v]) => ({ key: text.decode(k), value: text.decode(v) })), next: p.next, gone });
        }
      : async o => pageSaid(await t.page(o));
    // THE NEXT PAGE, older than what is held: items (time ids) newest first.
    async function older(n = 50) {
      if (!paged || !more) return 0;
      if (open && t.absent && t.state?.s === "unknown") return 0; // (not answered yet: nothing known of it)
      const before = oldest;
      const p = await pageOf({ lo: "t", before: before ?? "", limit: n });
      const got = p.rows;
      if (p.next ?? got.length) oldest = p.next || got.at(-1).key;
      if (!p.next) more = false;
      const whole = await withReactions(got);
      for (const row of whole) loaded.set(row.key, row);
      if (!before) takeOut(whole);
      changed.forEach(f => f());
      return got.length;
    }
    // WHAT WAS TAKEN OUT since it was read (a message deleted, a reaction taken back): held no longer — one the table says
    // is deleted, and that the newest pages, read again, do not give (12-25: a deleted message stayed until a reload).
    function takeOut(rows) {
      const here = new Set(rows.map(r => r.key));
      // (A public tail says nothing of what was removed; what its page no longer gives is.)
      const out = open ? (t.absent ? [] : [...loaded.keys()].map(key => ({ key }))) : (t.removed?.() ?? []);
      for (const { key } of out) if (loaded.has(key) && !here.has(key) && (!more || key.startsWith("r-") || key >= oldest)) loaded.delete(key);
    }
    // A TIME WINDOW read (paged): every item made since `ms` (its key range: ids sort by time), and their reactions.
    const timeKey = ms => `t${Math.max(0, Math.floor(ms)).toString(36).padStart(9, "0")}`;
    let since_ = Infinity;
    async function since(ms) {
      if (!paged || ms >= since_) return;
      const p = await pageOf({ lo: timeKey(ms), hi: since_ === Infinity ? "" : timeKey(since_), limit: 100000 });
      for (const row of await withReactions(p.rows)) loaded.set(row.key, row);
      since_ = ms;
      if (!oldest || timeKey(ms) < oldest) oldest = timeKey(ms);
      changed.forEach(f => f());
    }
    // EVERYTHING (a thread opened: its comments may be anywhere): the table read whole from now on.
    async function loadAll() {
      if (!paged) return;
      wholeAsked = true;
      await t.whole?.();
      paged = false;
      more = false;
      if (open) changed.forEach(f => f());
    }
    // THIS PERSON's own rows, whole (their copies to keep in step), the rest as paged.
    const ownAll = async () => (paged ? t.ownWhole?.() : undefined);
    // CHANGED (a new row, a flush moving rows into the tree): what is held read again, from the newest to the oldest held.
    let refreshing = null;
    const refresh = (from = oldest) =>
      (refreshing ??= ctx.background("content: async", (async () => {
        if (!paged || !from) return;
        const p = await pageOf({ lo: from, limit: 100000 });
        const whole = await withReactions(p.rows);
        for (const row of whole) loaded.set(row.key, row);
        takeOut(whole);
      })())
        .finally(() => (refreshing = null)));
    // An extra source changed (an outsider wrote): drawn again.
    extra?.onChange(() => changed.forEach(f => f()));
    const every = (rows = rowsNow(), others = extra?.items() ?? []) => {
      const hidden = m ? m.hidden(container.messages) : new Set();
      const sid = inSpace ? container.scope?.id : null;
      // (THE SPACE's OWN ROWS, not an outsider's of their own profile: what one put out since wrote while in stays.)
      const written = new Set(rows.filter(row => !hidden.has(row.key)).map(item));
      return [...written, ...others.filter(it => !hidden.has(it.id) && !r?.banned?.(it.by))]
        .filter(it => it && (it.by || !openList) && !lists.flagged({ by: it.by, id: it.id, space: sid }))
        // A post or message by someone the setting did not allow when it was made: not counted. A REACTION by its
        // signal's policy action (`signals`: a view, a save, a share by who may read; a vote by who may vote).
        .filter((it, _, all) => {
          const action = it.kind === "reaction" ? (S.byMark(it.emoji)?.action ?? ACTION.reaction) : ACTION[it.kind];
          return !(governed && app && action && !allowed(action, it.by, it, all, it.at, written.has(it)));
        });
    };
    // WHICH RULE: a channel's (its path); on a board, THE ONE CHECK (`roles.mayWrite`, the same for a personal item):
    // posting by the space's policy for what is posted; a comment or a vote by the rule of the item it answers (its
    // own setting, else the policy for that item's domain), its credential cited where friends or followers may.
    const rootOf = (it, all) => {
      for (let x = it, depth = 0; x && depth < 8; depth++) {
        if (K.of(x.kind)) return x;
        const up = x.in ?? x.item ?? x.re;
        x = up ? all.find(y => y.id === up) : null;
      }
      return null;
    };
    const R = await ctx.require("roles");
    // THE ADMISSION (`storage`'s `t.admit`, one rule for every governed space): which VERSION of a row may be the item
    // — never one its writer had no right to (10-20: a viewer's edit of a shared note replaced it for everyone, shown
    // as theirs). A version naming another's item (`by`) stands only as an EDIT that person's role allowed at its time
    // (`byOf`); a DELETE only by the item's maker or one who may edit it. A refused version is passed over: the one it
    // named stays the item.
    const parse = x => {
      try {
        return JSON.parse(x);
      } catch {
        return null;
      }
    };
    // WHOSE IT IS: its OLDEST version's — the first, from the bottom of the chain, that claims its own writer. A version
    // written later claiming the item as its writer's own does not make it theirs (10-20, a viewer's forged version).
    // (Its oldest version's writer NOT KNOWN here yet — writers are learned as their feeds come: `UNKNOWN`, and only that
    // oldest version stands until it is; never a later version claiming the item meanwhile.)
    const UNKNOWN = {};
    const ownerOf = all => {
      for (let i = all.length - 1; i >= 0; i--) {
        const x = all[i];
        const v = x.value == null ? null : parse(x.value);
        if (!v || v.editor) continue;
        const w = r.author(x);
        if (!w && openList) continue;
        if (!w) return UNKNOWN;
        if (typeof v.by !== "string" || v.by === w) return w;
      }
      return null;
    };
    const admitted = (row, all = [row]) => {
      const writer = r.author(row);
      if (!writer && openList) return false;
      const owner = ownerOf(all);
      if (owner === UNKNOWN) return row.value != null && row === all.at(-1);
      if (row.value == null) {
        const was = parse(row.removes.value);
        if (!was || !writer) return true;
        return writer === owner || (K.collaborative(was.kind) && R.mayWrite({ action: "edit", item: { kind: was.kind, by: owner, meta: was.meta }, writer, r }) === true);
      }
      const v = parse(row.value);
      if (!v || !writer) return true;
      if (!v.editor) return (typeof v.by !== "string" || v.by === writer) && (!owner || writer === owner);
      return v.editor === writer && v.by === owner && byOf(row, v) === v.by;
    };
    if (governed && !outside && r && t.admit) {
      t.admit(admitted);
      // (Judged again when the space's acts change: a role given or taken back moves what stands.)
      r.onChange?.(() => t.admit(admitted));
      r.onWriters?.(() => t.admit(admitted));
    }
    const allowed = (action, did, it, all, at, stood = false) => {
      // A CHANNEL with its item: by that item's rule (its own, else the space's Chat policy — `roles.mayWrite`).
      if (container.kind === "channel" && container.item) return R.mayWrite({ action, item: container.item, writer: did, r, at, stood }) === true;
      if (app !== "board") return r.allows(action, did, app, at, stood);
      const root = action === "post" ? { kind: it.kind, by: null, meta: {} } : rootOf(it, all) ?? { kind: "post", by: null, meta: {} };
      return R.mayWrite({ action, item: root, writer: did, cred: it.meta?.cred ?? it.cred ?? null, r, at, stood }) === true;
    };
    const reactionsOf = all => all.filter(x => x.kind === "reaction" && x.item && x.emoji && x.by).map(({ item, emoji, by, at, meta }) => ({ item, emoji, by, at, ...(meta?.cred ? { cred: meta.cred } : {}) }));
    // WHO TOOK `id` OUT, where that was read here (their DID); null: it is here, or nothing says it was removed.
    const removedBy = id => {
      const row = rowsNow().find(x => x.key === id);
      if (row) return open && !row.value ? container.did : null;
      const at = open ? null : t.removed?.().find(x => x.key === id);
      return (at ? (r ? r.author(at) : me) : takenBy.get(id)) ?? null;
    };
    const list = () => {
      const all = every();
      // Reactions gathered onto the items they react to.
      const reactions = new Map();
      for (const x of all) {
        if (x.kind !== "reaction" || !x.item || !x.emoji || !x.by) continue;
        const on = reactions.get(x.item) ?? {};
        (on[x.emoji] ??= []).includes(x.by) || on[x.emoji].push(x.by);
        reactions.set(x.item, on);
      }
      return all
        .filter(x => x.kind !== "reaction")
        .map(x => ({ ...x, reactions: reactions.get(x.id) ?? {} }))
        .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    };
    // MAY CHANGE IT: its author — or, a COLLABORATIVE kind in a space, whoever its domain's `edit` policy allows.
    const mayEdit = it => it.by === me || (governed && app === "board" && K.collaborative(it.kind) && R.mayWrite({ action: "edit", item: it, writer: me, r }) === true);
    const mine = id => {
      const it = list().find(x => x.id === id);
      if (!it) throw new Error("no such item");
      if (!mayEdit(it)) throw new Error(K.collaborative(it.kind) ? "this space's setting does not let you edit it" : "only its author changes an item");
      return it;
    };
    const changed = [];
    let back = null; // (one for the room: what was looked through is, for the next who looks)
    // PAGED, while LESS THAN A PAGE is held: the newest page read again on every change — a feed that fills in late
    // (another member's, learned as the group is read, or its pages still coming) may hold items older than the oldest
    // held, which a refresh (what is newer than that) would never bring. Once a page is held, older is "earlier".
    // A WINDOW READ (`since`) IS READ AGAIN WHOLE: 12-29, a board of 60 posts whose one writer's page came after 1.6 s: the
    // window counted as read with none of them, the newest page brought 48, and the other 12 were never asked for.
    const repage = async () => {
      oldest = null;
      more = true;
      await older(FIRST);
      if (!paged || since_ === Infinity) return;
      const from = timeKey(since_);
      if (refreshing) await refreshing; // (one under way may start higher)
      if (more) await refresh(from);
      if (!oldest || from < oldest) oldest = from;
    };
    // (A page that lacked a late writer's rows said "nothing older": asked again, now that they came.)
    const reread = () => {
      if (short) (short = false), (more = true);
      return loaded.size < FIRST ? repage() : refresh();
    };
    t.onChange(() => (open && wholeAsked && paged ? undefined : paged ? reread().then(() => changed.forEach(f => f())) : changed.forEach(f => f())));
    // PAGED: the newest page read before it is handed out.
    const first = paged ? older(FIRST) : Promise.resolve();
    r?.onChange(() => changed.forEach(f => f()));
    // A credential read (a friend's or a follower's): what it lets count, counted.
    R.onChecked(() => changed.forEach(f => f()));
    lists.onChange(() => changed.forEach(f => f()));
    return {
      list,
      removedBy,
      // Hidden here by a moderator.
      hides: id => !!m && m.hidden(container.messages).has(id),
      // PAGED: the next older page (how many items it brought); whether any are left.
      older,
      since,
      loadAll,
      ownAll,
      back: () => (!paged || open ? null : (back ??= lookBack({ page: o => t.page(o), judge: rows => every(rows, []), now: () => ({ rows: t.rows(), removed: t.removed?.() ?? [] }), onChange: f => changed.push(f), of: () => `${t.info?.feeds} ${t.built?.join() ?? ""}`, unsure: () => t.state?.s === "unknown", decided: async () => t.decided?.() }))),
      hasMore: () => paged && more,
      // PAGED: the time (ms) down to which every item is held — 0: all of them; Infinity: no page read yet.
      floor: () => (!paged || !more ? 0 : timeIn(oldest)),
      paged,
      reactions: () => reactionsOf(every()),
      settled: Promise.all([t.settled, r?.settled, first]).then(() => {}),
      // ITS READ STATE (`storage`'s, FOUNDATION §2): unknown while what it lists is not the place's whole answer yet.
      get state() {
        return t.state ?? { s: "unknown" };
      },
      onChange: f => changed.push(f),
      mayRemove: it => it.by === me || (governed && !!r?.can(me, "moderate")),
      // May this person post here now (the app's setting; a conversation: always).
      mayPost: (kind = "post") => !(governed && app) || allowed("post", me, { kind }, [], Infinity),
      may: (action, kind = "post") => !(governed && app) || allowed(action, me, { kind }, [], Infinity),
      // The rule of writing about ITEM `id` (a comment, a vote): may this person, and the credential they cite.
      mayAbout: async (id, action) => {
        const it = list().find(x => x.id === id);
        if (!(governed && app) || !it) return true;
        const cred = await ctx.optional("content: R.credToCite", R.credToCite(it, action, r), () => false);
        return cred !== false && R.mayWrite({ action, item: it, writer: me, cred, r }) !== false;
      },
      mayEdit,
      postingRule: () => (governed && app ? r.policy(app, "post") : "members"),
      // `at`: when it was made (a note brought over from before: its own time).
      // `id`: its own, kept (an item changing table in its place — yours made public or private — keeps its identity,
      // so what attaches to it, saves and links still find it).
      async post(kind, body, { re = null, title = null, in: where = null, files = [], meta = null, aud = null, at = Date.now(), id: keep = null } = {}) {
        if (outside) throw new Error("only the space's members post here");
        const id = keep ?? newId(at);
        await t.put(id, JSON.stringify({ kind, body, at, by: me, ...(re ? { re } : {}), ...(title ? { title } : {}), ...(where ? { in: where } : {}), ...(files.length ? { files } : {}), ...(meta && Object.keys(meta).length ? { meta } : {}), ...(aud ? { aud } : {}) }));
        return id;
      },
      // A REACTION: this person's, to one item, one emoji — its own row (the author in its key), put or taken back.
      // `cred`: a write credential (`circles`) where only friends or followers may vote.
      async react(id, emoji, on, { cred = null } = {}) {
        if (outside) throw new Error("only the space's members vote here");
        const codeOf = e => [...e].map(c => c.codePointAt(0).toString(16)).join("-");
        // A SUM (`signals`: the time, the data) is ONE row, its number replaced in place — a row per number left a
        // deleted one behind each minute of a play. Those rows of its giver's, from before, taken out as it is written.
        const sum = S.byMark(emoji)?.value === "sum" ? S.byMark(emoji).mark : null;
        const key = `r-${id}-${codeOf(sum ?? emoji)}-${me.slice(12, 24)}`;
        if (sum) for (const r of t.rows()) if (r.value && r.key !== key && r.key.startsWith(`r-${id}-${codeOf(sum)}-`) && r.key.endsWith(`-${me.slice(12, 24)}`)) await t.remove(r.key);
        if (on) await t.put(key, JSON.stringify({ kind: "reaction", item: id, emoji, at: Date.now(), by: me, ...(cred ? { meta: { cred } } : {}) }));
        else await t.remove(key);
      },
      // `aud`: who sees it changed in place (`"members"`, or null: as its place reads) — its id kept.
      async edit(id, body, { files = null, meta = null, title = undefined, aud = undefined, kind = undefined } = {}) {
        const it = mine(id);
        // WHAT IT IS, corrected by its author (an "Audio" that is a song): another kind of the SAME domain — governed,
        // listed and counted as before.
        if (kind !== undefined && kind !== it.kind) {
          if (it.by !== me || !K.domain(kind) || K.domain(kind) !== K.domain(it.kind)) throw new Error(`a ${it.kind} cannot become a ${kind}`);
          it.kind = kind;
        }
        if (aud !== undefined) it.aud = aud;
        // The version it replaces written out first (`storage.flushOwn`): kept in its history, however soon the edit.
        await (t.flushOwn ?? t.flushNow)?.().catch(e => ctx.failed("history", e, `before an edit: ${e?.message ?? e}`));
        const fs = files ?? it.files ?? [];
        it.meta = meta ?? it.meta;
        if (title !== undefined) it.title = title;
        // Its creator kept (`by`); another member's change named (`editor`).
        await t.put(id, JSON.stringify({ kind: it.kind, body, at: it.at, by: it.by ?? me, ...(it.by && it.by !== me ? { editor: me } : {}), edited: Date.now(), ...(it.re ? { re: it.re } : {}), ...(it.title ? { title: it.title } : {}), ...(it.in ? { in: it.in } : {}), ...(fs.length ? { files: fs } : {}), ...(it.meta && Object.keys(it.meta).length ? { meta: it.meta } : {}), ...(it.aud ? { aud: it.aud } : {}) }));
      },
      // Its FILES replaced (a video's manifest, once more renditions are made): the author's, the item otherwise as is.
      async setFiles(id, files) {
        const it = mine(id);
        await this.edit(id, it.body, { files });
      },
      // THIS PERSON's ROWS as stored (items, reactions): to copy them into another table of the same place (a board's
      // public table: `posts`), and to put or drop one there by its key — only ever this person's own.
      own: () => t.rows().filter(row => row.value && (open ? true : r ? r.author(row) === me : true)).map(row => ({ key: row.key, value: row.value })),
      putOwn: (key, value) => {
        if (outside) throw new Error("only the space's members write here");
        return t.put(key, value);
      },
      dropOwn: key => t.remove(key),
      // ITS HISTORY: the versions item `id` had (`storage`'s logged roots, every writer's feed) — each as an item, with
      // `until` (when the tree holding it was replaced), one per version, newest first, at most `HISTORY` (the plan's).
      async history(id) {
        const seen = new Set();
        // A PERSON's PUBLIC table is one feed, its old values as its tree held them (bytes): each a row as the others' (1-2:
        // read as they came, not one was understood, and every public post had "No earlier versions"). Its author's to
        // see: to everyone else a public post is what it says now.
        if (open && container.did !== me) return [];
        const versions = (await (t.history?.(id) ?? [])).filter(row => row.value);
        const text = new TextDecoder();
        const was = open ? versions.map(v => ({ at: v.at, key: id, value: text.decode(v.value) })).map(v => ({ ...v, id: v.value })) : versions;
        return was
          .sort((a, b) => b.at - a.at)
          .filter(row => !seen.has(row.id) && seen.add(row.id))
          .map(row => {
            const it = item(row);
            return it && { ...it, version: row.id, until: row.at };
          })
          .filter(Boolean)
          .sort((a, b) => (b.edited || b.at) - (a.edited || a.at))
          .slice(0, HISTORY);
      },
      async remove(id) {
        const it = list().find(x => x.id === id);
        if (!it) throw new Error("no such item");
        if (it.by === me) return t.remove(id);
        if (!m) throw new Error("only its author removes an item");
        await m.hide(container.messages, id);
      },
    };
  }

  // (`table`: a container's table, the one way — `items.placeOf(...).table(name)` names an item's sibling table.)
  // (`newId`: an id for an item about to be made: what is kept beside it is put before anyone can ask for it.)
  return { in: in_, table: tableOf, newId };
}
