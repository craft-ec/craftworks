// ITEMS, a capability: every item that STANDS ON ITS OWN — of any kind in the catalog (`kinds`), siblings: a `post`
// (text), a `video`, a `movie` … — with what attaches to it (COMMENTS, and attaching kinds: a `subtitle`) and VOTES,
// in one of two PLACES. Apps are lenses on it by domain (Board: posts; Video: the video kinds; Caption: captions).
// (Once Board's alone, hence `board` in its places' names and API: a space's place is its "board room".)
// - A BOARD: a SPACE's (`space.board(sp)`), one of its apps (added by its owner or admins) beside its messages — a
//   server's, a group or direct conversation's — the same members, roles, governance and moderation. Its posts
//   are `content` in the space's table `board`: members write, moderators hide, what is hidden is left out, and a
//   person removed or banned there writes no more. Joined by joining the space (an invite, a welcome).
// - A person's PROFILE: `content` in their own public tail `posts` (only their account writes it; anyone reads it) —
//   what their FOLLOWERS see. A comment or a vote on someone's profile post is in the commenter's own tail, with a
//   pointer (`{ from }`) in the post's public bag (`index`) so the post's readers find it.
// A post is `content` of kind "post" (`title`); a VIDEO the same, of kind "video" (its file, with its poster and
// duration, in `files`: the Videos app lists these, Board the posts); a comment of kind "comment" (`re`: what it
// answers, `in`: its post); a vote a reaction ▲ or ▼. REFS: `space:<server id>/<id>` on a board, `<author did>/<id>` on
// a profile.
//
//   const items = await ctx.require("items");   (Board names it `posts`: its lens)
//   await posts.submit({ board, title, body, kind })  // `board`: a space's id, or none (this person's profile): its ref
//                                                     // (`kind`: "post", or "video")
//   await items.feed(source, { kinds, sort, window, tag })   // THE ONE FEED: { home } { space } { person } { yours }
//                                                     // { following } { friends } { saved } { shared } { feed } { open }
//   await items.list({ board } | { by } | { feed }, sort, kind, { window })   // (`kind`: a kind, or kinds — a domain's;
//                                                     // `window`: "day" | "week" | "month" | days | "all" — what is read)
//                                                     // a space's board, a profile, or the FEED (the PERSONAL
//                                                     // view: the boards of every space this person is in, their own
//                                                     // profile, those they follow and their friends'); sort "hot" | "new" | "top"
//   await posts.get(ref)   await posts.thread(ref)    // one post; its comments as a tree (`replies`), best first
//   await posts.comment(post, re, body, { files })   await posts.vote(ref, 1 | -1 | 0, post)   await posts.remove(ref)
//   await posts.settleAll()       // this person's comments and marks read as widely as what they are about, no more
//   await posts.syncPublic()      // this person's items on each board, public exactly while the board reads in public
//   await posts.boards()                             // the spaces this person is in: their boards
//   await posts.boardOf(ref | id)                    // the space a board post or board id is in (null: a profile's)
//   posts.onChange(fn)
// A post: { ref, id, by, title, body, board, at, edited, comments, score, mine, mayRemove }; a comment: the same
// without title and board, with `replies`.
// AN ITEM's PURE PARTS — what a list or a card asks at once, never a read: its tags, where its page is, its link, the
// item a text names. One implementation: `start` uses them, and an app's frame has the same (`frame`, FOUNDATION §3).
const NSFW = "nsfw";
const spaceIdOf = x => (String(x).startsWith("space:") ? String(x).slice(6, String(x).indexOf("/")) : null);
const tagsOf = it => (Array.isArray(it?.meta?.tags) ? it.meta.tags : []);
// A TAG as it is kept: one word, lower case, in any script — its vowel signs with it (Tamil, Hindi: before 12-27 they were
// taken out, and different words became one) — an emoji, "c++", "c#", "node.js", "r&b". "" where nothing is left to say.
const tagOf = word => {
  const t = String(word).normalize("NFC").toLowerCase().replace(/\u037a/g, "")
    .replace(/[^\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d_+.&#-]/gu, "").replace(/\ufe0f/g, "")
    .replace(/(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}])\u200d/gu, "")
    .replace(/^[\p{M}\u200d.&#-]+/u, "").replace(/(?<!^\p{L})#+$/u, "").replace(/[\u200d.&-]+$/, "");
  return /[\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(t) ? [...t].slice(0, 40).join("") : "";
};
const normalTags = text => [...new Set(String(text ?? "").replace(/#+(?=[^\s,#])/g, " ").split(/[,\s]+/).map(tagOf).filter(Boolean))].slice(0, 20);
const isNsfw = it => tagsOf(it).includes(NSFW);
// (`site()`: this site's address, before its `#`.)
function pure(kinds, site) {
  const APP_OF = { video: "video", audio: "audio", image: "image", book: "book", note: "note", file: "drive", document: "drive", form: "form", wiki: "wiki", vote: "vote", doc: "docs", sheet: "sheets", slides: "slides", bundle: "bundle", request: "request", link: "bookmarks" };
  // A kind with an app of its own (a paste: Paste, though of the note family) first; else its domain's.
  const APP_OF_KIND = { paste: "paste" };
  const appOf = kind => APP_OF_KIND[kind] ?? APP_OF[kinds.domain(kind)] ?? "board";
  // In its PLACE (`where`'s addresses): a space's in the space, a person's in their space (`u/<did>`: yours too).
  // AN ITEM'S REFERENCE: a space's (`space:<id>/<item>`) or a person's (`did:craftec:<id>/<item>`).
  const ITEM_REF = /^(space:[0-9a-f]{64}|did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64})\/[A-Za-z0-9_-]{4,80}$/;
  function pageOf(ref, kind) {
    const app = appOf(kind);
    const sp = String(ref).startsWith("space:") ? ref.slice(6, ref.indexOf("/")) : null;
    const base = sp ? `#/s/${sp}/${app}` : `#/${app}/u/${String(ref).slice(0, String(ref).lastIndexOf("/"))}`;
    // THE ONE PAGE (`item-page`), framed by its app: `…/<app>/p/<ref>`.
    return `${base}/p/${ref}`;
  }
  // ITS LINK, to share: the address this page is served at — a node's (`/v1/contract/web/<site>/`) or a server's own
  // domain in front of one — with its page (`pageOf`). Opened in a browser it is the item; pasted anywhere in the app,
  // from ANY address, it opens here (`markdown`): what names the item is its page, never the host.
  const linkOf = (ref, kind) => `${site()}${pageOf(ref, kind)}`;
  // The item a text NAMES: its reference as it is, or any link to its page (`…#/<app>/…/p/<ref>`, whatever the host).
  function refOf(text) {
    const t = String(text ?? "").trim();
    if (ITEM_REF.test(t)) return t;
    const m = /^https?:\/\/\S*#\/\S*?\/p\/(\S+)$/.exec(t);
    const ref = m ? decodeURIComponent(m[1]) : null;
    return ref && ITEM_REF.test(ref) ? ref : null;
  }
  return { appOf, pageOf, linkOf, refOf };
}
// IN AN APP's FRAME: the pure parts beside the host's proxy (the site's address: the host's, `ctx.site`).
// A GROUP KEY's home space (`item:<space>/…`, `audience:<space>/…`): the one parser — a frame helper too.
const homeIdOf = key => /^(?:item|audience):([0-9a-f]{64})\//.exec(String(key ?? ""))?.[1] ?? null;
export async function frame(cap, ctx) {
  return { ...pure(await ctx.require("kinds"), () => ctx.site), spaceIdOf, tagsOf, normalTags, isNsfw, homeIdOf };
}

// AN ITEM's REFERENCE — the one builder: `<writer>/<id>` (its writer's DID or node, its id in their feed). (Not
// `refOf`: that reads a reference out of a link's text — the two shared one name in v399, and the link reader shadowed
// this inside `start`: every profile item's reference came out wrong, so Discover and the media feeds were empty.)
export const itemRef = (by, id) => `${by}/${id}`;

export async function start(ctx) {
  const [content, index, space, edge] = await Promise.all(["content", "index", "space", "edge"].map(n => ctx.require(n)));
  const { Fault } = await ctx.require("fault");
  const TAIL = "posts";
  // SIGNALS (`signals`): every interaction with an item — a vote, a view, a save, a share, a tag — kept as a reaction
  // where its giver's vote is, counted, windowed and sealed by the one path below.
  const signals = await ctx.require("signals");
  // What stands on its own (a post, a video, a movie …: `kinds`): comments and votes answer these.
  const kinds = await ctx.require("kinds");
  const { dated, newer } = kinds;
  const TOP = new Set(kinds.all());
  // One item BY ITS REFERENCE may also be one that attaches to another (a caption): opened, saved and edited as any is
  // (12-24: `placeOf` a caption answered "that item is not here", so no edit of a caption was ever saved).
  const ANY = [...TOP, ...kinds.attaching()];
  // What a list shows: a kind, or KINDS (a domain's: `kinds.inDomain("video")` — videos, movies, episodes …).
  const kindsFor = k => (Array.isArray(k) ? k : [k]);
  const domainOf = k => kinds.policyDomain(k);
  // DISCOVER's bags as this page has read them (`index`): what is listed there already — so a pointer is dropped once.
  const listedIn = new Map(); // `domain|month` → Promise<Set of refs>
  const indexed = (domain, at) => {
    const k = `${domain}|${index.monthOf(at)}`;
    return ctx.cache(listedIn, k, () => index.discoverPointers.strict(domain, [index.monthOf(at)]).then(ps => new Set(ps.map(p => p?.ref))));
  };
  const answeredIn = new Map(); // an item's ref → Promise<Set of writer keys pointed in its bag>
  const answerers = ref => {
    return ctx.cache(answeredIn, ref, () => index.pointers.strict(ref).then(ps => new Set(ps.map(p => p?.w).filter(Boolean))), () => new Set());
  };
  // A PUBLIC item LISTED: in Discover's bag of its domain and month (a top item), its own bag made; an answer to one (a
  // comment, a vote, a subtitle) pointed in that item's bag. Once each: what the bags hold already is not dropped again.
  async function listPublic(ref, x, where) {
    if (TOP.has(x.kind)) {
      const set = await indexed(domainOf(x.kind), x.at);
      if (set.has(ref)) return;
      await index.discoverPoint(domainOf(x.kind), x.at, { ref, kind: x.kind, at: x.at, ...where });
      set.add(ref);
      await ctx.background("items: index.openPointers", index.openPointers(ref));
      return;
    }
    if (!where.w) return;
    const set = await answerers(ref);
    if (set.has(where.w)) return;
    await index.point(ref, where);
    set.add(where.w);
  }
  const changed = [];
  const fire = () => changed.forEach(f => f());
  // A bag answered (a space's outsiders): what reads it, drawn again.
  index.onChange?.(fire);
  const me = async () => space.me.strict();
  // Whose profiles this person reads: whom they follow, and their friends (friends need no follow as well).
  // A follow names a SPACE: a person's DID (their personal space) or a shared space's id.
  const following = async () => {
    const p = await edge.people();
    return [...new Set([...p.list("follow"), ...p.list("friend")])].filter(id => id.startsWith("did:"));
  };
  // THIS PERSON's CIRCLE (their DIDs): what tells people they know from strangers — in an item's votes (`near`), its
  // comments (`followed`) and what is asked for. It decides where something is shown, never whether it counts. (Never given to
  // an app: its frame gets the mark on each item it shows, not the list of whom one follows.)
  const circle = async () => new Set(await ctx.optional("items: whom this person follows", following(), () => []));
  // The SHARED spaces followed (not joined): each read from outside, as Discover reads a public one.
  const followedSpaces = async () => {
    const p = await edge.people();
    const inside = new Set((await space.mine.strict()).map(s => s.id));
    return p
      .list("follow")
      .filter(id => !id.startsWith("did:") && !inside.has(id))
      .map(id => p.about("follow", id))
      .filter(d => d?.id && d.governance?.owner);
  };

  // ROOMS, opened once per page: a board's, a person's profile tail.
  const rooms = new Map();
  const roomsHere = new Map(); // those open now
  const roomNow = key => roomsHere.get(key);
  const opened = (key, make) => {
    if (!rooms.has(key)) {
      const p = make().then(r => (r.onChange(fire), roomsHere.set(key, r), r));
      ctx.optional("items: p", p, () => rooms.delete(key));
      rooms.set(key, p);
    }
    return rooms.get(key);
  };
  // ANY CONTAINER's ROOM (a channel, a conversation — `content`'s): opened ONCE a page, as a space's is — the one opener
  // every app reads and writes through (10-22: Chat and Activity each opened their own, a fresh room every time).
  const roomOf = c => opened(`c:${c.id}`, () => content.in(c, { paged: true }));
  // The spaces this person is in that have a Board (an app of the space, added by its owner or admins: `roles`).
  const roles = await ctx.require("roles");
  // A space's board room is its place for every item `posts` keeps — posts, videos, captions — so any app on it opens
  // the place (a space with Video and no Board still takes videos).
  const PLACE_APPS = ["board", "video", "audio", "caption", "note", "drive", "image", "book", "chat", "form", "blog", "wiki", "vote", "docs", "sheets", "slides", "bookmarks"];
  const boards = async () => {
    const all = await space.mine.strict();
    // Its apps once its acts are read (before, a space shows the default apps: a Chat-only space would open a board).
    // A space whose rules do not read here is not a board here — said, never dropped silently.
    const on = await Promise.all(all.map(sp => roles.of.strict(sp).then(async r => (await r.settled, r.apps().some(a => PLACE_APPS.includes(a))), e => (ctx.failed("posts", e, `${sp.name ?? sp.id.slice(0, 8)}: its rules do not read (${e?.message ?? e})`), false))));
    return all.filter((_, i) => on[i]);
  };
  // The SPACE ID an item reference names (`space:<id>/…`), null for a person's item.
  const boardOf = async x => {
    const id = spaceIdOf(x) ?? x;
    return (await boards()).find(s => s.id === id) ?? null;
  };
  // WHY a space is not a place here — said, never a bare "not in it": not among this person's spaces, or its apps show
  // none that keeps items.
  const notInBoard = async x => {
    const id = spaceIdOf(x) ?? x;
    const sp = (await space.mine.strict()).find(s => s.id === id);
    if (!sp) return new Error("you are not in that board's space");
    const r = await roles.of.strict(sp);
    await r.settled;
    return new Error(`${space.shown(sp)} shows ${r.apps().join(", ") || "no apps"}: none keeps items here`);
  };
  // A BOARD's room: its two tables as one — the SEALED board (members read) and the PUBLIC board (anyone reads). What
  // is public follows the board's setting NOW, not when something was written: each person's items (posts, comments,
  // votes) live in the sealed table, and while the board reads in public their copy is in the public table too — put
  // there by their own page (`sync`: only an author's own feed can carry their items, so the author's page copies
  // them), taken out again when the board goes private. Outside (`desc`: not a member): the public board alone.
  // A public copy's files carry the key they have NOW (a file re-keyed: the copy follows; readers outside the space read
  // the reference alone).
  async function currentKeys(v) {
    let it;
    try {
      it = JSON.parse(v);
    } catch {
      return v;
    }
    if (!Array.isArray(it?.files) || !it.files.length) return v;
    const files = await ctx.require("files");
    return JSON.stringify({ ...it, files: await Promise.all(it.files.map(f => ctx.optional("items: files.current", files.current(f), () => f))) });
  }
  // A DOMAIN's read setting in a space: its own (`text`, `video`, `caption` …: content decides, whatever app shows it),
  // else the space's.
  const domainReads = (r, domain) => r.readsAnyone(domain);
  // Whether an item of `kind` is public in a space now.
  async function publicIn(sp, kind) {
    const r = await roles.of.strict(sp);
    await r.settled;
    return domainReads(r, kinds.policyDomain(kind));
  }
  // (A space's PLACE: its board room — the same for every kind.)
  const boardRoom = sp =>
    opened(`space:${sp.id}`, async () => {
      // PAGED (phase 3): what a list shows is read by its TIME WINDOW; a thread opened reads the place whole.
      const t0 = performance.now();
      const took = (what, p) => p.then(v => ((t[what] = Math.round(performance.now() - t0)), v));
      const t = {};
      const [a, b, r] = await Promise.all([took("board", content.in(space.board(sp), { paged: true })), took("public board", content.in(space.board(sp, { pub: true }), { paged: true, extra: outsideSource(sp) })), took("roles", roles.of.strict(sp))]);
      if (performance.now() - t0 > 3000) ctx.log("posts", { what: `${sp.name}: its board opened slowly — ${Object.entries(t).map(([k, v]) => `${k} ${v} ms`).join(", ")}` });
      // PUBLIC is per item, by its own APP's setting now (a video: Videos'; a post: Board's) — what attaches to an item
      // (a comment, a vote, a subtitle) as that item is. Not bound to Board: a space's place holds every kind.
      const readsAnyone = domain => domainReads(r, domain);
      const rootsHere = new Map(); // item id → { kind, aud, in } (every author's, as listed)
      // (The members' row last: a public copy not yet taken back never says what its item is now.)
      const learnKinds = () => [...b.list(), ...a.list()].forEach(x => rootsHere.set(x.id, { kind: x.kind, aud: x.aud ?? null, in: x.in ?? null }));
      // WHAT ATTACHES TO AN ITEM FOLLOWS THAT ITEM (ARCHITECTURE §7): a comment, a vote, a section, a ballot is public
      // exactly when the ROOT item it is about, here, is — the root's own kind's domain AND the root's own audience (10-21:
      // the row's own `aud`, never set on a comment, made comments on a members-only item public). An item kept about
      // something ELSEWHERE (`in` a full reference: a team's subtitle) is its own root. A root not read yet: not public
      // yet (the next sync, once it is read, decides) — never guessed.
      const rootOf = (x, depth = 0) => {
        const about = TOP.has(x.kind) ? null : x.in ?? x.item ?? null;
        if (!about || String(about).includes("/")) return x;
        const up = rootsHere.get(about);
        if (!up || depth >= 8) return null;
        return rootOf(up, depth + 1);
      };
      const isPublic = x => {
        const root = rootOf(x);
        if (!root || root.aud === "members" || x.aud === "members") return false;
        return readsAnyone(kinds.of(root.kind) ? kinds.policyDomain(root.kind) : "text");
      };
      const pubOfValue = v => {
        try {
          return isPublic({ kind: "post", ...JSON.parse(v) });
        } catch {
          return false;
        }
      };
      const pubOfItem = it => isPublic(it);
      // A VIEW, its time or data (`signals.unnamed`): never copied where anyone reads who gave it (`tell`); a copy from
      // before 12-25 stays as it is.
      const unnamed = v => {
        try {
          const x = JSON.parse(v);
          return x.kind === "reaction" && signals.unnamed(x.emoji);
        } catch {
          return false;
        }
      };
      // THE SYNC: this person's rows — a public copy of each while ITS APP reads in public, none while it does not.
      let syncing = null;
      const sync = () =>
        (syncing ??= (async () => {
          await Promise.all([a.settled, b.settled]);
          // This person's own rows, whole, in both tables (the others' stay paged).
          await Promise.all([a.ownAll?.(), b.ownAll?.()]);
          const inA = new Map(a.own().map(x => [x.key, x.value]));
          const inB = new Map(b.own().map(x => [x.key, x.value]));
          learnKinds();
          // (What a row of theirs is about, not among what is read yet: read from its time on — a comment on an old post
          // was taken for one about nothing, and its public copy dropped.)
          const unread = [...inA.values()].map(v => rowAbout(v)).filter(x => x && !x.includes("/") && !rootsHere.has(x)).map(timeOf).filter(Boolean);
          if (unread.length) {
            const from = Math.min(...unread);
            await Promise.all([a.since?.(from), b.since?.(from)]);
            learnKinds();
          }
          for (const [k, v0] of inA) {
            if (pubOfValue(v0)) {
              if (unnamed(v0)) continue;
              const v = await currentKeys(v0);
              if (inB.get(k) !== v) await b.putOwn(k, v);
            } else if (inB.has(k)) await b.dropOwn(k);
          }
          // TAKEN BACK (a vote, a save, a reaction undone; a row deleted): its public copy goes too — the public table
          // mirrors this person's rows, never keeps one they no longer have (a save undone still counted, seen).
          for (const k of inB.keys()) if (!inA.has(k)) await b.dropOwn(k);
          // DISCOVER: each public row listed where readers find it (this device's public board of the space).
          const where = { w: sp.self, t: space.board(sp, { pub: true }).messages, sp: { id: sp.id, name: sp.name } };
          for (const [k, v] of inA) {
            if (!pubOfValue(v) || unnamed(v)) continue;
            let x;
            try {
              x = JSON.parse(v);
            } catch {
              continue;
            }
            const about = TOP.has(x.kind) ? k : x.kind === "reaction" ? x.item : x.in;
            if (!about || !x.at || x.meta?.unlisted) continue;
            await listPublic(`space:${sp.id}/${about}`, x, where).catch(e => ctx.failed("posts", e, `listing ${k} in Discover: ${e?.message ?? e}`));
          }
        })().finally(() => (syncing = null)));
      // SOMETHING HERE KEPT TO ITS MEMBERS SINCE (its author's change, as it arrives): this person's public rows about it
      // taken back then, never left until they next write — and what they kept of their own about it, in their profile.
      const wereOpen = new Set();
      const narrowed = () => {
        learnKinds();
        const shut = [];
        for (const [id, x] of rootsHere)
          if (isPublic({ id, ...x })) wereOpen.add(id);
          else if (wereOpen.delete(id)) shut.push(`space:${sp.id}/${id}`);
        if (shut.length) ctx.background("items: this person's own about it", settleSaid(shut));
        if (syncing) return;
        const pubs = b.own();
        if (!pubs.length) return;
        const about = x => (x && !x.includes("/") ? rootsHere.has(x) : false);
        if (pubs.some(x => about(rowAbout(x.value)) && !pubOfValue(x.value))) ctx.background("items: public copies taken back", sync());
      };
      a.onChange(narrowed);
      b.onChange(narrowed);
      const dedupe = (list, key) => {
        const seen = new Set();
        return list.filter(x => !seen.has(key(x)) && seen.add(key(x)));
      };
      const rooms = [a, b];
      return {
        list: () => (learnKinds(), dedupe([...a.list(), ...b.list()], x => x.id).map(x => ({ ...x, pub: pubOfItem(x) }))),
        // A vote in both tables is one vote.
        reactions: () => dedupe([...a.reactions(), ...b.reactions()], x => `${x.item}|${x.emoji}|${x.by}`),
        // (By its members' table: a public copy is also taken back when its item stops being public.)
        removedBy: id => a.removedBy(id),
        hides: id => a.hides(id),
        states: () => [a.state, b.state],
        mayRemove: it => a.mayRemove(it),
        mayEdit: it => a.mayEdit(it),
        mayAbout: (id, action) => a.mayAbout(id, action),
        mayPost: () => a.mayPost(),
        since: ms => Promise.all([a.since?.(ms), b.since?.(ms)]),
        loadAll: () => Promise.all([a.loadAll?.(), b.loadAll?.()]),
        // Every item held down to this time (`content`'s, of both tables); the next page of the one that holds least far.
        floor: () => Math.max(a.floor?.() ?? 0, b.floor?.() ?? 0),
        older: n => {
          const far = Math.max(a.floor?.() ?? 0, b.floor?.() ?? 0);
          return Promise.all([a, b].filter(x => (x.floor?.() ?? 0) === far).map(x => x.older?.(n)));
        },
        onChange: f => (a.onChange(f), b.onChange(f)),
        settled: Promise.all([a.settled, b.settled]),
        get state() {
          return ctx.least([a.state, b.state]);
        },
        sync,
        // This person's rows here kept about something ELSEWHERE (`in` a full reference), each its own root.
        elsewhere: async () => (await a.ownAll?.(), a.own().map(x => ({ id: x.key, about: rowAbout(x.value) })).filter(x => x.about?.includes("/")).map(x => ({ ...a.list().find(i => i.id === x.id), ...x })).filter(x => x.kind && x.kind !== "reaction" && x.aud !== "members")),
        post: async (kind, body, opts = {}) => {
          await Promise.all([a.settled, b.settled]);
          const id = await a.post(kind, body, opts);
          await sync();
          return id;
        },
        react: async (id, e, on, o) => (await Promise.all([a.settled, b.settled]), await sync(), await a.react(id, e, on, o), await sync()),
        edit: async (id, body) => (await sync(), await a.edit(id, body), await sync()),
        setFiles: async (id, files) => (await sync(), await a.setFiles(id, files), await sync()),
        editFull: async (id, body, o) => (await sync(), await a.edit(id, body, o), await sync()),
        history: id => a.history(id),
        // Out of both tables (an author's own; a moderator's hide, in each table it is listed in).
        remove: async id => {
          for (const x of rooms) if (x.list().some(it => it.id === id)) await x.remove(id);
        },
      };
    });
  // DISCOVER's POINTERS for these kinds since `since` (ms): only the months shown, only the items listed.
  const discovered = async (kinds_, since) => (await pointersIn(kinds_, index.monthsSince(since))).filter(p => (p.at ?? 0) >= since);
  async function pointersIn(kinds_, months) {
    const domains = [...new Set(kinds_.map(domainOf))];
    const ps = (await Promise.all(domains.map(d => index.discoverPointers(d, months)))).flat();
    const seen = new Set();
    return ps.filter(p => p?.ref && kinds_.includes(p.kind) && !seen.has(p.ref) && seen.add(p.ref));
  }
  // A PUBLIC SPACE read as its pointers name it — never every member: the room over exactly the writers of these items
  // and those who answered them (each item's own bag), and only those the space's roles count.

  // A public space's ROOM from outside: as its pointers name it (`ptrs`), or — none given — every member (`roles`).
  const outsideRoom = desc =>
    opened(`outside:${desc.id}`, () => content.in(space.board(desc, { outside: true }), { extra: outsideSource(desc) }).then(b => ({ ...b, get state() { return b.state; }, list: () => b.list().map(x => ({ ...x, pub: true })), mayRemove: () => false })));
  // A PROFILE's room: their public tail. YOURS also holds your PRIVATE posts (per post: "only you"), sealed in your
  // account's table `journal` — with their comments and votes, so nothing of them reaches the public tail.
  const JOURNAL = "journal";
  // WHAT A STORED ROW IS ABOUT (a comment's post, a caption's video, a vote's item), or null: it stands on its own.
  const rowAbout = value => {
    try {
      const v = JSON.parse(value);
      return TOP.has(v.kind) ? null : (v.in ?? v.item ?? null);
    } catch {
      return null;
    }
  };
  // When an item was made, by its id (`t` ‖ time in ms, base 36); 0: not such an id.
  const timeOf = id => parseInt(/^t([0-9a-z]{9})/.exec(id)?.[1] ?? "0", 36);
  // SOON: its newest posts read (a page), the rest of it still on its way — a feed's first posts wait for no more than
  // they show. `whole`: every row of it here. Anything that looks for something in it, or counts, asks `profileRoom`,
  // which waits for that (at most WAIT.hint, as every first read: then as held, its state said).
  // (`listed`: a public list names a post of theirs — `storage.publicTail`.)
  const profileSoon = (did, { listed = false } = {}) =>
    opened(did, async () => {
      const pub = await content.in({ kind: "public", did, name: TAIL }, { paged: true, listed });
      // (Read whole once, when first asked for: never beside the first page, whose blocks would wait among its. One that
      // did not load is not kept: the next ask opens it again.)
      let whole = null;
      pub.whole = () => (whole ??= ctx.optional("items: a profile's newest posts", pub.settled, () => null).then(() => pub.loadAll()).catch(e => (rooms.delete(did), Promise.reject(e))));
      const acc = await space.account.strict();
      // Another's (or anyone's, for a guest): its public posts.
      if (!acc || did !== acc.id) return pub;
      // Its PRIVATE posts (`journal`) opened in the background: the public ones never wait on them; what needs them
      // (a private post, an item of theirs) waits for them.
      let priv = null;
      const privReady = content.in({ kind: "journal", messages: JOURNAL, scope: acc }).then(r => (priv = r));
      const changedHere = [];
      ctx.background("items: privReady.then", privReady.then(r => (r.onChange(() => changedHere.forEach(f => f())), changedHere.forEach(f => f()))));
      const isPrivate = id => !!priv?.list().some(x => x.id === id);
      const roomOf = async id => (await ctx.optional("items: privReady", privReady, () => null), isPrivate(id) ? priv : pub);
      const idIn = ref => String(ref ?? "").slice(String(ref ?? "").lastIndexOf("/") + 1);
      return {
        list: () => [...pub.list(), ...(priv?.list() ?? []).map(x => ({ ...x, private: true }))],
        reactions: () => [...pub.reactions(), ...(priv?.reactions() ?? [])],
        // (By the table it was in: an item made private leaves the public one, and is not gone.)
        removedBy: (id, { private: p = false } = {}) => (p ? priv?.removedBy(id) : pub.removedBy(id)) ?? null,
        mayRemove: it => it.by === acc.id,
        mayEdit: it => it.by === acc.id,
        onChange: f => (pub.onChange(f), changedHere.push(f)),
        settled: pub.settled,
        whole: pub.whole,
        floor: () => pub.floor(),
        older: n => pub.older(n),
        since: ms => pub.since(ms),
        // (Its public posts': what is shown first. Its private ones': `states`.)
        get state() {
          return pub.state;
        },
        isPrivate: ref => isPrivate(idIn(ref)),
        // Its private posts read (before deciding whether something about one is private).
        whenPrivate: () => ctx.background("items: privReady", privReady),
        // The read states of its two tables (public; private: none until it is opened).
        states: () => [pub.state, priv?.state],
        post: async (kind, body, opts = {}) => (opts.private ? await privReady : TOP.has(kind) ? pub : await roomOf(idIn(opts.in))).post(kind, body, opts),
        react: async (item, e, on, o) => (await roomOf(idIn(item))).react(item, e, on, o),
        remove: async id => (await roomOf(id)).remove(id),
        edit: async (id, body) => (await roomOf(id)).edit(id, body),
        setFiles: async (id, files) => (await roomOf(id)).setFiles(id, files),
        editFull: async (id, body, o) => (await roomOf(id)).edit(id, body, o),
        history: async id => (await roomOf(id)).history(id),
        // MADE PRIVATE or PUBLIC, the same item: its row moved between this person's public posts and their private
        // ones under its OWN id (what attaches to it, saves and links still find it — 10-21: a move made it a new item).
        setPrivate: async (id, on) => {
          await privReady;
          const from = isPrivate(id) ? priv : pub;
          const to = on ? priv : pub;
          if (from === to) return;
          const it = from.list().find(x => x.id === id);
          if (!it) throw new Error("that item is not yours here");
          await to.post(it.kind, it.body, { id, at: it.at, ...(it.title ? { title: it.title } : {}), ...(it.re ? { re: it.re } : {}), ...(it.in ? { in: it.in } : {}), files: it.files ?? [], meta: it.meta ?? null });
          await from.remove(id);
        },
        // THIS PERSON's ROWS ABOUT something (a comment, a caption, a vote), public and private: `{ key, about, private,
        // files, kind, at }` — and those MOVED between the two as they stand, under their own keys.
        said: async () => {
          await Promise.all([privReady, pub.settled]);
          await priv.settled;
          await Promise.all([pub.ownAll?.(), priv.ownAll?.()]);
          return [pub, priv].flatMap(r => r.own().map(x => ({ key: x.key, value: x.value, about: rowAbout(x.value), private: r === priv })).filter(x => x.about).map(({ value, ...x }) => ({ ...x, kind: JSON.parse(value).kind, files: JSON.parse(value).files ?? [], at: JSON.parse(value).at ?? null })));
        },
        moveSaid: async (keys, on) => {
          await privReady;
          const [from, to] = on ? [pub, priv] : [priv, pub];
          const rows = new Map(from.own().map(x => [x.key, x.value]));
          // (Put where it goes before it is taken from where it was: never in neither.)
          for (const k of keys)
            if (rows.has(k)) {
              await to.putOwn(k, rows.get(k));
              await from.dropOwn(k);
            }
        },
      };
    });
  const profileRoom = async did => {
    const r = await profileSoon(did);
    await within(r.whole(), WAIT.hint);
    return r;
  };
  // Each read bounded: a silent profile shows as held, never waited on.
  const profiles = async dids =>
    (await Promise.all([...new Set(dids)].map(d => ctx.optional("items: profileRoom", profileRoom(d), () => null)))).filter(Boolean);
  const profilesSoon = async (dids, how = {}) =>
    (await Promise.all([...new Set(dids)].map(d => ctx.optional("items: profileRoom", profileSoon(d, how).then(async r => (await within(r.settled, WAIT.hint), r)), () => null)))).filter(Boolean);
  const pointersTo = async ref => (await index.about(ref)).from;
  const idOf = ref => ref.slice(ref.lastIndexOf("/") + 1);
  const whereOf = ref => ref.slice(0, ref.lastIndexOf("/"));

  // SIGNALS COUNTED, from reactions — within a WINDOW when one is given (`since`, ms: a list's counts match its window,
  // as Grid's did). VOTES: ref → (did → 1 | -1) (both at once — a change half-made — counts as neither); every other
  // signal beside them (`votes.counts`: ref → signal → (did → its values)).
  function tally(reactions, votes = new Map(), since = 0) {
    votes.counts ??= new Map();
    for (const x of reactions) {
      const s = signals.byMark(x.emoji);
      if (!s || (since && (x.at ?? Infinity) < since)) continue;
      if (s.value === "updown") {
        const on = votes.get(x.item) ?? new Map();
        on.set(x.by, on.has(x.by) ? 0 : signals.valueOf(x.emoji));
        votes.set(x.item, on);
        continue;
      }
      const of = votes.counts.get(x.item) ?? new Map();
      const by = of.get(s.id) ?? new Map();
      by.set(x.by, (by.get(x.by) ?? new Set()).add(signals.valueOf(x.emoji)));
      of.set(s.id, by);
      votes.counts.set(x.item, of);
    }
    return votes;
  }
  // …and from an item's TALLY (`index.about`: an entry per person, by a mark that says nobody — REWARDS §3a). Its author's
  // own view is never told, nor a person's who is counted by a reaction from before (`tell`).
  function tallyIn(votes, key, { tally: entries = [], more = false } = {}, { since = 0 }) {
    votes.counts ??= new Map();
    if (more) (votes.more ??= new Set()).add(key);
    const of = votes.counts.get(key) ?? new Map();
    for (const e of entries) {
      if (e.day * 86400000 < since) continue;
      for (const [id, v] of [["view", true], ["time", e.s]]) {
        if (!v) continue;
        const people = of.get(id) ?? new Map();
        people.set(e.viewer, new Set([v]));
        of.set(id, people);
      }
    }
    if (of.size) votes.counts.set(key, of);
  }
  // An item's counts: its votes (`score`, `ups`, `downs`, `mine`), and `counts` — per signal, how many people gave it
  // (a many-signal: per value) — and `signaled`: this person's own (a save's state, the tags they put). `near`: of the
  // votes, those of the people they follow (`known`: their `circle`), where there are any.
  const scored = (key, votes, self, known = null) => {
    const on = votes.get(key);
    const vs = on ? [...on.values()] : [];
    const theirs = known?.size && on ? [...on].filter(([by, v]) => v && by !== self && known.has(by)).map(x => x[1]) : [];
    const near = theirs.length ? { near: { ups: theirs.filter(v => v > 0).length, downs: theirs.filter(v => v < 0).length } } : {};
    const counts = {};
    const signaled = {};
    for (const [id, by] of votes.counts?.get(key) ?? []) {
      const many = signals.of(id)?.value === "many";
      // A SUM: each person's latest (their largest: a replacement half-made counts once), added up.
      if (signals.of(id)?.value === "sum") {
        // (Each is its giver's own word: never more than could have been since the item was made — `signals`' `most`.)
        const made = timeOf(String(key).split(/[/~]/).pop());
        const most = made ? (Math.max(0, Date.now() - made) / 1000 + 60) * signals.of(id).most : Infinity;
        const latest = values => Math.min(Math.floor(most), Math.max(0, ...[...values].map(Number)));
        counts[id] = [...by.values()].reduce((n, v) => n + latest(v), 0);
        if (by.has(self)) signaled[id] = latest(by.get(self));
        continue;
      }
      if (many) {
        const t = {};
        for (const values of by.values()) for (const v of values) t[v] = (t[v] ?? 0) + 1;
        counts[id] = t;
      } else counts[id] = by.size;
      if (by.has(self)) signaled[id] = many ? [...by.get(self)] : true;
    }
    return { score: vs.reduce((n, v) => n + v, 0), ups: vs.filter(v => v > 0).length, downs: vs.filter(v => v < 0).length, mine: on?.get(self) ?? 0, ...near, counts, signaled, ...(votes.more?.has(key) ? { countsMore: true } : {}) };
  };
  // Who may give a signal, by its policy action: a READ one (a view, a save, a share) whoever reads it — they read it.
  const signalPasses = (emoji, check) => {
    const s = signals.byMark(emoji);
    return !!s && (s.action === "read" || check(s.action));
  };
  const postOf = c => c.in; // a comment's post
  const shape = (it, ref, board) => {
    return { ref, id: it.id, kind: it.kind, in: it.in ?? null, by: it.by, editor: it.editor ?? null, aud: it.aud ?? null, title: it.title ?? "", body: it.body, board, at: it.at, edited: it.edited, private: !!it.private, files: it.files ?? [], meta: it.meta ?? {} };
  };

  // A BOARD's posts: everything is in its one room (reactions keyed by the item's id).
  // WINDOWS a list is bounded by (phase 3: Top of today, of the week, of the month; Hot the week; New the month and
  // older on asking): what is read is that span of the place, never all of it. `all`: the place read whole.
  const WINDOW = { day: 86400e3, week: 7 * 86400e3, month: 30 * 86400e3 };
  const sinceOf = w => (w === "all" || w == null ? null : Date.now() - (typeof w === "number" ? w * 86400e3 : (WINDOW[w] ?? WINDOW.month)));
  // No bound here: every read under a list is bounded where it is read (`storage`: shown within WAIT.hint, merged
  // when it answers — the lists drawn again on `onChange`).
  const nodeDoor = await ctx.require("node");
  const { WAIT, within } = nodeDoor;
  const boardPosts = (sp, opts = {}) => boardPostsOf(sp, opts);
  // A SPACE's ITEMS — THE ONE READ (Home's and the space's own page, every feed): its one room (opened once a page), what
  // it already holds given AT ONCE, what is newer fetched behind it (drawn again when it lands — `craftworks:data`);
  // waited for only when it holds nothing yet. (10-22, live: Home drew a space's post at once, the space's own page
  // made it wait on a fresh load every time it opened — two reads of one room.)
  // `outside`: a space read from outside (not a member): its ONE outside room (`outsideRoom`, opened once a page, its
  // public writers) — the same read, never a fresh one per call.
  async function roomItems(sp, kinds, since, { outside = false } = {}) {
    const room = await (outside ? outsideRoom(sp) : boardRoom(sp));
    const fetched = ctx.background("items: a space's newer items", since ? (room.since?.(since) ?? Promise.resolve()) : (room.loadAll?.() ?? Promise.resolve()));
    if (!room.list().length) await fetched;
    return boardPostsOf(sp, { kinds, window: "held", room, outside });
  }
  async function boardPostsOf(sp, { outside = false, kinds = ["post"], window = "all", room = null } = {}) {
    const r = room ?? (await (outside ? outsideRoom(sp) : boardRoom(sp)));
    // `window: "held"`: what is read already (a caller read its own span: one item and what came after it).
    const since = window === "held" ? 0 : (sinceOf(window) ?? 0);
    if (!outside && window !== "held") {
      if (!since) await r.loadAll?.();
      else await r.since?.(since);
    }
    const [self, known] = [await me(), await circle()];
    const items = r.list();
    const votes = tally(r.reactions(), new Map(), since);
    // (Its OUTSIDERS' use, from the space's list: `outsideSource`.)
    const told = sources.get(sp.id)?.told();
    if (told?.size)
      for (const it of items) {
        const entries = kinds.includes(it.kind) && told.get(index.tallyAbout(`space:${sp.id}/${it.id}`));
        if (entries) tallyIn(votes, it.id, { tally: entries }, { since });
      }
    const counts = new Map();
    for (const it of items) if (it.kind === "comment" && it.at >= since) counts.set(postOf(it), (counts.get(postOf(it)) ?? 0) + 1);
    const out = items
      .filter(it => kinds.includes(it.kind))
      .map(it => ({ ...shape(it, `space:${sp.id}/${it.id}`, { id: sp.id, name: sp.name }), pub: it.pub, comments: counts.get(it.id) ?? 0, ...scored(it.id, votes, self, known), mayRemove: r.mayRemove(it), mayEdit: !!r.mayEdit?.(it) }));
    // ITS ROOM's READ STATE on what it gives (`ctx.stated`): still arriving is said with what it holds, never as all of it.
    return ctx.stated(out, r.state);
  }
  // OUTSIDERS' PART in a space (public participation): comments and votes by people not in it — kept in their own
  // profiles (only they write there), each pointed ONCE in the space's bag (`space:<id>`). Counted where the space's
  // policy lets them (`roles.mayWrite`, the one check: "anyone") and its acts have not banned them. Members' are its room's.
  // `room`: the room's items as read; returns the outsiders' comments (`post`: the room post's id) and reactions (`item`:
  // a room item's id, or an outsider's comment's ref).
  const spaceBag = sp => `space:${sp.id}`;
  // A SPACE's OUTSIDERS' items, for its public board room (`content`'s `extra`: one more source beside its members'
  // feeds — the room's one filter then applies: its policy, bans, hides). Each from its writer's own PROFILE (only they
  // write there: theirs, whatever it claims), named in the room by `~<did>~<id>`; what it answers named as the room does.
  const sources = new Map();
  function outsideSource(sp) {
    if (sources.has(sp.id)) return sources.get(sp.id);
    const base = `space:${sp.id}/`;
    const local = ref => {
      const s = String(ref ?? "");
      if (s.startsWith(base)) return s.slice(base.length);
      const m = /^(did:craftec:[^/]+)\/(.+)$/.exec(s);
      return m ? `~${m[1]}~${m[2]}` : s;
    };
    let rooms = [];
    let told = new Map(); // an item's name in the tally → its entries
    const fns = [];
    const fire = () => fns.forEach(f => f());
    const seen = new Set();
    let loads = 0;
    const load = async () => {
      const { from: dids, tally: entries } = await index.about(spaceBag(sp), { show: true });
      told = Map.groupBy(entries, e => e.about);
      ctx.log("posts", { what: `${sp.name ?? sp.id.slice(0, 8)}: outsiders read (${++loads}) — ${dids.length} writer(s)` });
      rooms = await profiles(dids);
      for (const r of rooms) if (!seen.has(r)) seen.add(r), r.onChange(fire);
      fire();
    };
    load();
    index.onChange?.(() => ctx.background("items: load", load()));
    // A writer new since: read when the node says the bag changed.
    ctx.background("items: index.watch", index.watch(spaceBag(sp), () => ctx.background("items: load", load())));
    const src = {
      items: () =>
        rooms.flatMap(r => [
          ...r
            .list()
            .filter(it => !it.private && (it.meta?.space === sp.id || String(it.in ?? "").startsWith(base)))
            .map(it => ({ ...it, id: `~${it.by}~${it.id}`, in: it.in ? local(it.in) : null, re: it.re ? local(it.re) : null, outsider: true })),
          ...r
            .reactions()
            .filter(x => String(x.item).startsWith(base))
            .map(x => ({ kind: "reaction", id: `~${x.by}~r~${x.item}~${x.emoji}`, item: local(x.item), emoji: x.emoji, by: x.by, at: x.at, ...(x.cred ? { meta: { cred: x.cred } } : {}), outsider: true })),
        ]),
      told: () => told,
      onChange: f => fns.push(f),
    };
    sources.set(sp.id, src);
    return src;
  }
  // This person's part in a space they are not in: pointed in its bag, once per page.
  async function pointToSpace(sp) {
    const self = await me();
    if (pointed.has(spaceBag(sp))) return;
    await index.pointAbout(spaceBag(sp), { from: self });
    pointed.add(spaceBag(sp));
  }

  // PROFILE posts: from their authors' tails; comments and votes from the tails known here (the reader's, whom they
  // follow, and whoever `readers` names).
  // `bags`: how much of each item's list is read (a feed: the first few bags, some thousand people; one item's page: all).
  // `only`: the one item asked for — no other's list is read.
  const LIST_BAGS = 4;
  // `withVotes: false`: the authors' profiles alone (a lens that shows no votes or comment counts: Notes, Drive).
  // `soon`: the FIRST time these are shown, what their authors' newest pages hold down to `since`, at once and still
  // arriving — the rest of them, whom this person follows and who answered are read behind it, then all of it is given.
  const answersAsked = new Set();
  const late = new WeakSet(); // rooms shown before they answered: what changes in them is told to every view
  const answersRead = new Set(); // authors and kinds read with their answers already
  async function profilePosts(authors, readers = [], kinds = ["post"], since = 0, { withVotes = true, soon = false, bags = LIST_BAGS, only = null, listed = false } = {}) {
    const self = await me();
    const key = [...authors, "|", ...kinds].join();
    if (soon && (!withVotes || !answersRead.has(key))) {
      // (One slow to open holds up nobody else's: what comes later says so, and the list is read again.)
      const opening = [...new Set(authors)].map(d => profilesSoon([d], { listed }).then(x => x[0] ?? null));
      const got = await Promise.all(opening.map(p => within(p, 2 * WAIT.hint)));
      const rs = got.filter(Boolean);
      const read = Promise.all(rs.map(r => r.since?.(since))).then(() => true);
      const here = (await within(read, WAIT.hint, false)) && got.every(r => r !== undefined && r?.state?.s !== "unknown");
      if (!here) {
        opening.forEach((p, i) => got[i] === undefined && ctx.background("items: a profile opened late", p.then(nodeDoor.dataChanged)));
        for (const r of rs) if (!late.has(r)) late.add(r), r.onChange(nodeDoor.dataChanged);
      }
      const done = () => (answersRead.add(key), nodeDoor.dataChanged());
      // (Without votes nothing is read behind them: no reaction, nobody else's profile.)
      if (withVotes && !answersAsked.has(key)) answersAsked.add(key), profilePosts(authors, readers, kinds, since).then(done, done);
      const of = new Set(authors);
      const out = rs.flatMap(r => r.list().filter(it => kinds.includes(it.kind) && of.has(it.by) && !it.meta?.space && it.at >= since));
      return ctx.stated(
        out.map(it => ({ ...shape(it, itemRef(it.by, it.id), null), comments: 0, ...scored(itemRef(it.by, it.id), new Map(), self), mayRemove: it.by === self, mayEdit: it.by === self })),
        !withVotes && here ? ctx.least(rs.map(r => r.state)) : { s: "unknown", why: "its newest posts: the rest, and what others said of them, still being read" },
      );
    }
    // Every profile opened ONCE (each bounded): the authors' among them — never a second wait on a slow one.
    let rs = await profiles(withVotes ? [...authors, self, ...(await following()), ...readers] : authors);
    const authorSet = new Set(authors);
    const abouts = new Map(); // a post's ref → what its list says (`index.about`)
    // EVERYONE WHO ANSWERED the posts listed (their comments, votes and replies live in their own profiles, pointed in
    // each post's bag — as its thread reads them): opened too, so a count is the thread's, not only the followed's.
    if (withVotes) {
      const listed = rs.flatMap(r => r.list().filter(it => kinds.includes(it.kind) && authorSet.has(it.by) && !it.meta?.space && it.at >= since).map(it => itemRef(it.by, it.id))).filter(ref => !only || ref === only);
      const held = new Set([...authors, self, ...(await following()), ...readers]);
      const more = [...new Set((await Promise.all([...new Set(listed)].map(async ref => (abouts.set(ref, await index.about(ref, { bags })), abouts.get(ref).from)))).flat())].filter(d => !held.has(d));
      if (more.length) rs = [...rs, ...(await profiles(more))];
    }
    const known = await circle();
    const votes = new Map();
    const counts = new Map();
    // What counts about an item: by its rule (`roles.mayWrite`: the one check, as in a space) — as it was when written.
    const posts = new Map(rs.flatMap(r => r.list().filter(it => TOP.has(it.kind)).map(it => [itemRef(it.by, it.id), it])));
    const counts_ = (ref, action, by, cred, at) => {
      const p = posts.get(ref);
      return !p || roles.mayWrite({ action, item: p, writer: by, cred, at: at ?? Infinity }) === true;
    };
    for (const r of rs) {
      tally(r.reactions().filter(x => signalPasses(x.emoji, action => counts_(x.item, action, x.by, x.cred, x.at))), votes, since);
      for (const it of r.list()) if (it.kind === "comment" && it.at >= since && counts_(postOf(it), "comment", it.by, it.meta?.cred, it.at)) counts.set(postOf(it), (counts.get(postOf(it)) ?? 0) + 1);
    }
    for (const [ref, x] of abouts) tallyIn(votes, ref, x, { since });
    const out = [];
    for (const r of rs)
      for (const it of r.list()) {
        // One made in a SPACE (an outsider's post there) is that space's: listed in its room, not here.
        if (!kinds.includes(it.kind) || !authorSet.has(it.by) || it.meta?.space) continue;
        const ref = itemRef(it.by, it.id);
        out.push({ ...shape(it, ref, null), comments: counts.get(ref) ?? 0, ...scored(ref, votes, self, known), mayRemove: it.by === self, mayEdit: it.by === self });
      }
    // (Whether each author's profile has answered: `ctx.stated`, as a space's items say it.)
    return ctx.stated(out, ctx.least(rs.slice(0, authorSet.size).map(r => r.state)));
  }

  // THE RANKS (Grid's), each over its window's counts: HOT — activity (every vote, up or down, and comments); BEST —
  // quality (net votes and comments); RISING — interactions per hour of age; TOP — net votes (or, `by: "comments"`,
  // comments); NEW — newest (`kinds.newer`). Ties go to the newer.
  // ACTIVITY: every vote, comment and signal the catalog counts as activity (`signals`: a save, a share, a tag).
  const activity = p =>
    (p.ups ?? 0) + (p.downs ?? 0) + (p.comments ?? 0) + signals.all().filter(s => s.activity && s.value !== "updown").reduce((n, s) => n + (typeof p.counts?.[s.id] === "object" ? Object.values(p.counts[s.id]).reduce((a, b) => a + b, 0) : (p.counts?.[s.id] ?? 0)), 0);
  const RANK = {
    hot: activity,
    best: p => (p.score ?? 0) + (p.comments ?? 0),
    rising: p => activity(p) / Math.max(1, (Date.now() - p.at) / 3600e3),
    // POPULAR: how many people viewed it (over the window).
    popular: p => p.counts?.view ?? 0,
    top: p => p.score ?? 0,
    comments: p => p.comments ?? 0,
  };
  const sorter = (sort, by) => (sort === "new" ? newer : (a, b) => RANK[sort === "top" && by === "comments" ? "comments" : sort in RANK ? sort : "hot"](b) - RANK[sort === "top" && by === "comments" ? "comments" : sort in RANK ? sort : "hot"](a) || newer(a, b));

  // ONE public space's description (as Discover lists it), or null.
  // (`wait`, ms: a page about to say "not in that space" waits that long for a list still ARRIVING — a visitor opening a
  // shared link first thing was told so while the space's public acts were still being read, and never shown it after.)
  // (Read again by the one retry policy, `fault.attempt`: "not yet" until the list answers or the wait is over.)
  const publicSpace = async (id, { wait = 0 } = {}) => {
    const fault = await ctx.require("fault");
    const read = async n => {
      const list = await ctx.optional("items: publicSpaces", publicSpaces(), () => []);
      const found = list.find(d => d.id === id);
      if (!found && n * 500 < wait && !["present", "absent"].includes(list.state?.s)) throw new fault.Fault("not-yet", "the public spaces");
      return found ?? null;
    };
    return fault.attempt("items", "the public spaces", read, { policy: { "not-yet": { tries: 1 + Math.ceil(wait / 500), wait: () => 500, report: "never" } } });
  };
  // An item SEEN FROM OUTSIDE: its space's public description when this person is not in it (listed, else followed),
  // null when they are (or it is a person's) — what `get`, `list`, votes and comments are given as `outside`.
  async function outsideOf(ref) {
    ref = String(ref?.ref ?? ref);
    const id = spaceIdOf(ref);
    if (!id) return null;
    if (await boardOf(id)) return null;
    return (await publicSpace(id)) ?? (await edge.people()).about("follow", id);
  }
  // DISCOVER: the public spaces listed (their descriptions), each proved by its id (its owner), one per id.
  // LEFTOVERS (FOUNDATION.md §5): a listing whose space does not OPEN — its public acts unread, or none of them counts
  // (a space under keys nobody holds any more) — is left out, never shown as a space that opens nothing; how many,
  // reported once a page (`leftover`).
  // (Unread is left out NOW, never remembered: R4 — asked again, it is read again.)
  // OPENS: its public acts read (its roles from outside — `roles.ofPublic`, kept by roles and LIVE: an author learned
  // later, a departed writer's record arriving after its acts, counts as it comes) and any counted. Asked each time,
  // never kept: a "no" decided before its departed record arrived stayed "no" for the page (fx 10-16, a space whose
  // rules a dropped device wrote).
  const keyOps = new Map(); // a space's id → its public key operations, read from outside
  const opens = async d => {
    const pr = await (await ctx.require("roles")).ofPublic(d);
    const st = (await pr.decided?.()) ?? pr.state;
    if (st?.s === "unknown") throw new Error(`${d.id.slice(0, 8)}: its public acts not read yet`);
    // PUBLIC NOW (its acts, as `gov::is_public` reads them: anyone may read, join or ask) — never "it had public acts
    // once": a space made private again leaves the list (10-22).
    await pr.settled;
    if (!pr.isPublic()) return "not public now";
    // MIGRATED (owner 10-24: a space not moved onto BeeKEM is "hidden totally … won't even appear as open"): its key
    // operations hold a tree — a space with none (an MLS-era one nobody carried over) is not listed and does not open.
    // (Read from the writers its ACTS BAG lists — its creator, who writes the tree's root, is one; its writers bag is
    // a member's to read. Nothing unlisted is looked up.)
    const listed = await index.pointers(`acts ${d.id}`);
    // (A bag NOT READ is not EMPTY — R2: no writers read is "not migrated", 11-01 audit; not decided: undecided.)
    if (listed.state && listed.state.s !== "present" && listed.state.s !== "absent") throw new Error(`${d.id.slice(0, 8)}: its acts bag not read yet`);
    // (ONE VIEW a space, kept: a new one says DATA CHANGED as it takes its feeds in, and this list is made again on that
    // — made anew each time, it re-read itself about 6 times a second on every visitor's Discover, 12-24.)
    const ko = await ctx.cache(keyOps, d.id, async () => (await ctx.require("storage")).readOnly(space.tableOf(d, "pub-keyops")));
    await ko.add([...new Set(listed.map(p => p?.w).filter(w => typeof w === "string"))]);
    if (ko.state?.s === "unknown") throw new Error(`${d.id.slice(0, 8)}: its key operations not read yet`);
    return ko.rows().some(r => r.value) || `no tree: its key operations hold none (${ko.state?.s ?? "?"}, ${listed.length} writer(s) listed)`;
  };
  let leftoverSaid = false;
  // THE PUBLIC SPACES, ONE READ a page (10-22, owner: Discover read the public spaces again while the side panel's list
  // was already loaded): held (`ctx.held`) — given at once, made again behind it when what it reads changed.
  const publicSpaces = ctx.held(() => publicSpacesNow());
  // …not waited for by a list with people's posts to show: none of them while they are being read, said so, and what asked
  // is read again once they are. (Each is opened to tell whether it is still public: on a slow network, a minute.)
  let spacesTold = null;
  async function spacesSoon() {
    const asked = publicSpaces();
    const now = await within(asked, WAIT.hint);
    if (now) return now;
    spacesTold ??= ctx.background("items: the public spaces", asked.then(nodeDoor.dataChanged).finally(() => (spacesTold = null)));
    return ctx.stated([], { s: "unknown", why: "the public spaces are arriving" });
  }
  async function publicSpacesNow() {
    const seen = new Map();
    const [lists, listed] = await Promise.all([ctx.optional("items: lists", ctx.require("moderation").then(m => m.lists()), () => null), index.spaces()]);
    const candidates = [];
    for (const d of listed) {
      if (!d?.id || seen.has(d.id) || !d.governance?.owner) continue;
      if ((await space.owner(d)) !== d.governance.owner) continue;
      if (lists?.flagged({ space: d.id, by: d.governance.owner })) continue;
      seen.set(d.id, { id: d.id, name: String(d.name ?? "").slice(0, 100), kind: "server", governance: d.governance });
      candidates.push(seen.get(d.id));
    }
    // Each candidate PUBLIC or not — or NOT DECIDED YET (its public acts not read): left out for now, and the list said
    // to be still ARRIVING (`arriving`: drawn as read so far, read again — never "these are all": 10-22, a list of 0 drawn
    // beside the same list of 3, its spaces' acts still being read).
    const UNDECIDED = Symbol("undecided");
    // (Each one left out SAYS WHICH CHECK left it out — `opens`' reason, or what failed — in the `leftover` report: 12-18,
    // a fresh account's "2 of 7 … do not open" named neither the spaces nor why.)
    const ok = await Promise.all(candidates.map(d => opens(d).catch(e => (/not read yet/.test(String(e?.message)) ? UNDECIDED : ctx.optional("items: opens", Promise.reject(e), () => `failed: ${String(e?.message ?? e).slice(0, 120)}`)))));
    const shown = candidates.filter((_, i) => ok[i] === true);
    const undecided = ok.filter(x => x === UNDECIDED).length;
    ctx.stated(shown, undecided ? { s: "unknown", why: `${undecided} space(s) not decided yet` } : { s: shown.length ? "present" : "absent" });
    const hidden = candidates.length - shown.length - undecided;
    if (hidden && !leftoverSaid) {
      leftoverSaid = true;
      const which = candidates.flatMap((d, i) => (ok[i] === true || ok[i] === UNDECIDED ? [] : [{ space: d.id.slice(0, 12), why: String(ok[i]) }]));
      ctx.background("items: index.health", index.health({ k: "leftover", s: "spaces", why: `${hidden} of ${candidates.length} listed space(s) do not open: left out of Discover`, d: { hidden, of: candidates.length, which } }));
    }
    return shown;
  }

  // POSTS AS DISCOVER's BAGS LIST THEM: each public space's (only listed spaces, not flagged) read from its pointed
  // writers, each person's profile items from their own public tail. `space`: one space's only.
  async function pointedPosts(kinds_, since, { space: only = null, soon = false, withVotes = true } = {}) {
    const ps = await discovered(kinds_, since);
    const open = only ? [only] : await (soon ? spacesSoon() : publicSpaces());
    const spaces = new Map(open.map(d => [d.id, d]));
    const bySpace = new Map();
    const dids = new Set();
    for (const p of ps) {
      if (p.sp?.id && spaces.has(p.sp.id)) (bySpace.get(p.sp.id) ?? bySpace.set(p.sp.id, []).get(p.sp.id)).push(p);
      else if (!only && typeof p.did === "string" && p.did.startsWith("did:craftec:") && p.ref.startsWith(`${p.did}/`)) dids.add(p.did);
    }
    const listedRefs = new Set(ps.map(p => p.ref));
    const [inSpaces, profile] = await Promise.all([
      Promise.all(
        [...bySpace].map(async ([id, ptrs]) =>
          // A space that does not read: SAID (never a silent empty list).
          // A space this person is IN: its ONE room (`boardRoom`, opened once a page — the space's own view reads the same
          // object, so what Home loaded shows there at once: 10-22, the same table opened twice, fetched twice). One they
          // are not in: the writers its pointers name.
          (async () => {
            const mine = await boardOf(id);
            return mine ? roomItems(mine, kinds_, since) : roomItems(spaces.get(id), kinds_, since, { outside: true });
          })().catch(e => (ctx.failed("posts", e, `Discover: ${spaces.get(id).name ?? id.slice(0, 8)} not read: ${e?.message ?? e}`), [])),
        ),
      ).then(x => ctx.stated(x.flat(), ctx.least(x.map(y => y.state).filter(Boolean)))),
      dids.size ? ctx.optional("items: profilePosts", profilePosts([...dids], [], kinds_, since, { soon, withVotes, listed: true }), () => []) : [],
    ]);
    // What a pointer claims is checked: only items there, of what was listed.
    ctx.log("posts", { what: `Discover: ${ps.length} pointer(s) — ${[...bySpace].map(([id, x]) => `${spaces.get(id).name ?? id.slice(0, 8)}: ${x.length}`).join(", ") || "no space"}; ${dids.size} profile(s); read ${inSpaces.length} space item(s), ${profile.length} profile item(s)` });
    return ctx.stated([...inSpaces, ...profile].filter(p => listedRefs.has(p.ref)), ctx.least([inSpaces.state, profile.state, open.state?.s === "unknown" ? open.state : null].filter(Boolean)));
  }

  // THESE ITEMS, by their references (a catalog's page: `catalog`): each place they are in read once — a space's from the
  // oldest of them on. (Without their votes and comments: those are each item's own bag, for its page.)
  async function namedPosts(refs, kinds_) {
    const want = new Set(refs);
    const [dids, bySpace] = [new Set(), new Map()];
    for (const ref of want) {
      const id = spaceIdOf(ref);
      if (!id) whereOf(ref).startsWith("did:craftec:") && dids.add(whereOf(ref));
      else bySpace.set(id, Math.min(bySpace.get(id) ?? Infinity, timeOf(idOf(ref))));
    }
    const parts = await Promise.all([
      // (One whose posts are still arriving says so: what is missing is not gone.)
      ...[...dids].map(async did => {
        const [r] = await profiles([did]);
        const st = r ? ctx.least(r.states?.() ?? [r.state]) : { s: "unknown", why: "a profile not read yet" };
        return ctx.stated(await profilePosts([did], [], kinds_, 0, { withVotes: false }), st);
      }),
      ...[...bySpace].map(async ([id, since]) => {
        const mine = await boardOf(id);
        const sp = mine ?? (await publicSpace(id));
        const unread = () => ctx.stated([], { s: "unknown", why: "a space not read yet" });
        // (A space not among the public ones: just made and not heard of yet, or closed since: which one is not known here.)
        return sp ? ctx.optional("items: a space's named items", roomItems(sp, kinds_, since, { outside: !mine }), unread) : unread();
      }),
    ]);
    return ctx.stated(parts.flat().filter(p => want.has(p.ref)), ctx.least(parts.map(x => x.state).filter(Boolean)));
  }

  // HOW MUCH: a `count` (New: the newest so many, whenever made), or a WINDOW, bounded unless asked for "all": New the last
  // 30 days, a rank the last week.
  // TAGS: an item's own (its author's: `meta.tags`, lowercase) — what it is, for everyone; `nsfw` marks adult content,
  // shown only to whoever chose to see it (`edge.prefs` "nsfw"), and always to its author.
  const nsfwShown = async () => !!(await edge.prefs()).get("nsfw");
  // What a list shows of what it read: its TAG (`where.tag`), and NSFW only where chosen.
  async function shownOf(out, where) {
    const self = await me();
    const nsfw = await nsfwShown();
    // A tag its author put, or others did (the tag signal).
    return out.filter(p => (!where.tag || tagsOf(p).includes(where.tag) || !!p.counts?.tag?.[where.tag]) && (nsfw || p.by === self || !isNsfw(p)));
  }
  // THE ONE FEED (owner 10-20: "all app and capability need to use the single feed for all"): a feed is a history of
  // items composed from its SOURCE — what it covers, nothing else; reading, what is shown (the moderation lists this
  // person applies, NSFW, a tag), the window and the order are this one pipeline for every feed of every app.
  //   { home }              the global public items (what public spaces and people list)
  //   { refs }              these items, by reference (a catalog's page), where this person may open them
  //   { open }              those, and this person's own feed: all they may open (Audio's and Video's Home)
  //   { space: id | desc }  a space's: its tables where this person is a member (its audiences' too), else its public
  //   { person: did }       a person's personal space (yours: your private items too)
  //   { yours }             your items: your personal space's, and what you wrote in the spaces you are in
  //   { following }         who and what you follow (people's personal spaces, spaces' public, your tags' public lists)
  //   { friends }           your friends' personal spaces
  //   { saved }             what you saved, of these kinds: ALL of it, whenever it was made, the latest saved first
  //   { shared }   what is shared with you (`share`'s groups)
  //   { tagged: tag }       a tag's own public list alone (`tags`: a row of its newest)
  //   { feed }              your spaces, whom you follow, your friends, yourself (a person's home stream)
  // (One order over them all is `feed`'s; a few from EACH of them, a part each: `front`.)
  // (Before: each place its own path, and the moderation lists applied to Discover alone — a post hidden still showed
  // in a space; a space's public post on its board and not in the public feed, 10-20.)
  // Whether the place an item is in has not answered yet: "not found" there says nothing.
  async function placeUnread(ref) {
    if (!spaceIdOf(ref)) return (await profileRoom(whereOf(ref))).state?.s === "unknown";
    return !(await boardOf(ref)) && (await publicSpaces()).state?.s === "unknown";
  }
  // (`soon`: what is here first is given while the rest arrives — `profilePosts`; a rank waits for its votes.)
  async function fromSource(src, kinds, since, { soon = false, tag = null, withVotes = true } = {}) {
    // (A board read within the feed's window: what a list shows is that span of the place, never all of it.)
    // (A place still arriving marks what is read so: `arriving`, kept through the merge.)
    // (A place whose read FAILED keeps its state — `ctx.total`: a not-yet one unknown, still arriving, never an answered
    // none; 10-24, fx: a newcomer's first read of a space drew "no posts", the fault swallowed into a plain empty list.)
    const placeItems = ctx.total("items: a space's items", () => [], sp => roomItems(sp, kinds, since));
    const boardsOf = sps => Promise.all(sps.map(sp => placeItems(sp))).then(parts => ctx.stated(parts.flat(), ctx.least(parts.map(x => x.state))));
    if (src.refs) return namedPosts(src.refs, kinds);
    if (src.yours) {
      const listed = await yoursListed(kinds, since);
      if (listed) return listed;
    }
    if (src.saved) {
      const refs = await (await ctx.require("actions")).saved();
      let waiting = 0; // (those whose place has not answered yet: the list still arriving, never "not saved")
      const got = await Promise.all(refs.map(ref => ctx.optional("items: saved", async () => {
        try {
          const it = await get(ref, { outside: await outsideOf(ref) });
          if (!it && (await placeUnread(ref))) waiting += 1;
          return it;
        } catch (e) {
          if (e?.kind !== "not-yet" && e?.kind !== "transient") throw e;
          waiting += 1;
          return null;
        }
      }, () => null)));
      const mine = got.filter(it => it && kinds.includes(it.kind));
      return ctx.stated(mine, waiting ? { s: "unknown", why: `${waiting} saved item(s) not read yet` } : { s: mine.length ? "present" : "absent" });
    }
    const { rooms: sps, dids, pointed, by, tags } = await placesOfFeed(src, tag);
    // (The public lists, or one place alone, fail as themselves; a followed space that does not read leaves the rest shown.)
    const alone = !sps.length && !dids.length && pointed.length === 1;
    const [tagged, inRooms, listed, inProfiles] = await Promise.all([
      tags.length ? taggedSince(tags, kinds, since) : [],
      boardsOf(sps),
      Promise.all(pointed.map(d => (alone || d === null ? pointedPosts(kinds, since, { space: d, soon, withVotes }) : ctx.optional("items: pointedPosts", pointedPosts(kinds, since, { space: d, soon, withVotes }), () => [])))).then(x => ctx.stated(x.flat(), ctx.least(x.map(y => y.state).filter(Boolean)))),
      dids.length ? profilePosts(dids, [], kinds, since, { soon, withVotes }) : [],
    ]);
    // (A tag's last: the same item from its own place comes with its votes.)
    const all = [...listed, ...inProfiles, ...inRooms, ...tagged];
    if (src.yours) all.push(...(await ctx.optional("items: your list", yoursUnread(kinds, since, all), () => [])));
    const out = ctx.stated(by ? all.filter(p => p.by === by) : all, sps.length ? inRooms.state : soon && !all.length ? inProfiles.state : null);
    // (Any of them not answered yet: what is missing may still come, so nothing older is read in its place.)
    out.arriving = [inRooms, listed, inProfiles].some(x => x.state?.s === "unknown");
    if (tagged.length) {
      const own = new Set([...listed, ...inProfiles, ...inRooms].map(p => p.ref));
      out.bare = new Set(tagged.map(p => p.ref).filter(r => !own.has(r)));
    }
    return out;
  }
  // WHERE A FEED's ITEMS ARE, by its source: the spaces this person is in (`rooms`: read as members), people's profiles
  // (`dids`), and the public lists (`pointed`: null, all of them; a space's description, what that space has in public).
  // `by`: only that person's. (The one answer, for reading them and for finding how far back a number of them goes.)
  // (`tags`: the public lists of these tags, read too — a tag asked of everything public, and those this person follows.)
  async function placesOfFeed(src, tag = null) {
    const at = (o = {}) => ({ rooms: [], dids: [], pointed: [], by: null, tags: [], ...o });
    if (tag && (src.home || src.open)) return { ...(await placesOfFeed(src)), tags: [tag] };
    if (src.tagged) return at({ tags: [src.tagged] });
    if (src.home) return at({ pointed: [null] });
    const self = await me();
    // ALL THIS PERSON MAY OPEN: what is public, and their own feed (their items, their spaces', whom they follow). A guest
    // has the public alone. (One in both: once, as it is in public.)
    if (src.open) return self ? { ...(await placesOfFeed({ feed: true })), pointed: [null, ...(await followedSpaces())] } : at({ pointed: [null] });
    if (src.space) {
      const id = typeof src.space === "string" ? src.space : src.space.id;
      const sp = (await space.mine.strict()).find(x => x.id === id);
      if (sp && !src.outside) return at({ rooms: [sp, ...(await audienceGroups(sp))] });
      const desc = typeof src.space === "object" ? src.space : await publicSpace(id);
      if (!desc) throw new Error("you are not in that space, and it lists nothing in public");
      return at({ pointed: [desc] });
    }
    if (src.person) return at({ dids: [src.person] });
    if (src.yours) return at({ rooms: await boards(), dids: [self], by: self });
    if (src.shared) return at({ rooms: await (await ctx.require("share")).groups() });
    if (src.feed) {
      const [bs, ps, fs] = await Promise.all([boards(), following(), followedSpaces()]);
      return at({ rooms: bs, dids: [self, ...ps], pointed: fs });
    }
    const people = await edge.people();
    const dids = of => people.list(of).filter(d => d.startsWith("did:"));
    if (src.following) return at({ dids: dids("follow"), pointed: await followedSpaces(), tags: normalTags(((await edge.prefs()).get("tags") ?? []).join(" ")) });
    if (src.friends) return at({ dids: dids("friend") });
    throw new Error(`not a feed's source: ${JSON.stringify(src).slice(0, 80)}`);
  }
  // THE NEWEST `n` OF A FEED: how far back they go (`since`, ms; 0: these are all) and whether there are older ones. Each
  // place says what it holds and down to what time it holds EVERY item (its floor); what is newer than the highest floor is
  // known to be the newest. While that is fewer than `n`, the place whose floor it is reads its next page (a space's), or
  // the month before (the public lists') — no other place is read further, and nothing older than them is opened.
  // (`late`: the public lists' months before have not answered: what is known to be the newest so far, read again when
  // they do.)
  // A TAG's PUBLIC LIST (`catalog`), read from its newest end and kept until something changes: its items as they are opened, and down to
  // what time all of them are here (its `floor`, as a place's). What is listed there falsely, or says the tag no more, is
  // not in it. (Two tags alike but for an accent share a list: each shows its own.)
  const tagLists = new Map(); // tag, kinds → { items, floor, older }
  addEventListener("craftworks:data", () => tagLists.clear());
  function tagList(tag, ks) {
    const key = `${tag}\n${ks.join()}`;
    const had = tagLists.get(key);
    if (had) return had;
    const l = { items: new Map(), floor: Infinity, next: null, reading: null };
    l.older = () => (l.reading ??= (async () => {
      if (!l.floor) return;
      const catalog = await ctx.require("catalog");
      const [page, known] = await Promise.all([catalog.read.strict("tag", [tag], { kinds: ks, n: 40, from: l.next }), catalog.known()]);
      for (const it of page.items) if (tagsOf(it).includes(tag)) l.items.set(it.ref, it);
      l.next = page.next;
      // (Whom this person knows comes first there, whenever it was made: the others say how far back it goes. Nothing in
      // what was opened: made-up entries, not looked past.)
      const others = page.items.filter(it => !known.some(k => it.ref.startsWith(`${k}/`)));
      l.floor = page.next && page.items.length ? Math.min(...(others.length ? others : page.items).map(it => it.at)) : 0;
    })().finally(() => (l.reading = null)));
    tagLists.set(key, l);
    return l;
  }
  // …and those of them made since then. (One that does not answer leaves the rest shown.)
  const taggedSince = (tags, ks, since) =>
    Promise.all(tags.map(tag => ctx.optional("items: a tag's list", (async () => {
      const l = tagList(tag, ks);
      for (let i = 0; i < 5 && l.floor > since; i++) await l.older();
      return [...l.items.values()].filter(it => it.at >= since);
    })(), () => []))).then(x => x.flat());
  // Items found by such a list, with their votes and comments (a list opens an item without them): `list`'s own, few.
  async function withAnswers(list, bare, ks) {
    const mine = list.filter(p => bare.has(p.ref) && !spaceIdOf(p.ref));
    if (!mine.length) return list;
    const got = await ctx.optional("items: a tag's items' votes", profilePosts([...new Set(mine.map(p => whereOf(p.ref)))], [], ks, Math.min(...mine.map(p => p.at))), () => []);
    const by = new Map(got.map(p => [p.ref, p]));
    return Object.assign(list.map(p => (bare.has(p.ref) ? by.get(p.ref) ?? p : p)), list.state ? { state: list.state } : {});
  }
  async function spanOf(src, kinds, n, tag = null) {
    const { rooms: sps, dids, pointed, by, tags } = await placesOfFeed(src, tag);
    const mine = it => kinds.includes(it.kind) && !it.meta?.movedTo && (!by || it.by === by);
    // (The public lists' newest month asked for with the rest, and whose newest posts it names: joined below.)
    if (pointed.includes(null)) ctx.optional("items: this month's list", pointersIn(kinds, [index.monthOf()]).then(ps => profilesSoon(ps.sort((a, b) => dated(b.at) - dated(a.at)).slice(0, n).map(p => p.did).filter(d => String(d).startsWith("did:craftec:")), { listed: true })), () => null);
    const [rs, ps, open] = await Promise.all([
      Promise.all(sps.map(sp => ctx.optional("items: a space's items", boardRoom(sp).then(async r => (await r.settled, { r, sp })), () => null))).then(x => x.filter(Boolean)),
      profilesSoon(dids),
      pointed.length ? spacesSoon() : [],
    ]);
    if (by) await Promise.all(ps.map(r => r.whenPrivate?.()));
    // (A space's items as its room names them, a public item as its pointer does.)
    const places = [
      ...rs.map(({ r, sp }) => ({ floor: r.floor, older: () => r.older(50), items: () => r.list().filter(mine).map(it => [`space:${sp.id}/${it.id}`, it.at]) })),
      ...ps.map(r => ({ floor: r.floor, older: () => r.older(50), items: () => r.list().filter(it => mine(it) && !it.meta?.space).map(it => [itemRef(it.by, it.id), it.at]) })),
    ];
    for (const t of tags) {
      const l = tagList(t, kinds);
      places.push({ floor: () => l.floor, older: () => l.older().catch(e => ((l.floor = 0), tagLists.delete(`${t}\n${kinds.join()}`), ctx.failed("posts", e, `#${t}: its list not read`))), items: () => [...l.items.values()].map(it => [it.ref, it.at]) });
    }
    if (pointed.length) {
      const known = new Set(open.map(d => d.id));
      const all = pointed.includes(null);
      const only = new Set(pointed.filter(Boolean).map(d => d.id));
      const shows = p => (p.sp?.id && (known.has(p.sp.id) || only.has(p.sp.id)) ? all || only.has(p.sp.id) : all && typeof p.did === "string" && p.ref.startsWith(`${p.did}/`));
      let got = [];
      let back = 0; // months read
      places.push({
        floor: () => (back >= index.monthsKept() ? 0 : back ? Date.parse(`${index.monthBefore(index.monthOf(), back - 1)}-01`) : Infinity),
        lists: true,
        // (This month, then three, then twice as many each time: a quiet network's empty months are not asked for one after another.)
        older: async () => {
          const next = Array.from({ length: Math.min(index.monthsKept() - back, back && Math.max(3, back) || 1) }, (_, i) => index.monthBefore(index.monthOf(), back + i));
          got = [...got, ...(await pointersIn(kinds, next)).filter(shows)];
          back += next.length;
        },
        items: () => got.map(p => [p.ref, p.at ?? 0]),
      });
    }
    for (let i = 0; ; i++) {
      const held = [...new Map(places.flatMap(p => p.items())).values()].map(dated).sort((a, b) => b - a);
      const floor = Math.max(0, ...places.map(p => p.floor()));
      const sure = held.filter(at => at >= floor);
      if (sure.length >= n) return { since: sure[n - 1], more: floor > 0 || held.length > n };
      if (!floor) return { since: 0, more: false };
      if (i >= 60) return { since: floor, more: true };
      const next = places.filter(p => p.floor() === floor);
      const read = Promise.all(next.map(p => p.older())).then(() => true);
      if (!sure.length || !next.every(p => p.lists)) await read;
      else if (!(await within(read, WAIT.hint))) {
        ctx.background("items: the public lists' months before", read.then(nodeDoor.dataChanged));
        return { since: sure.at(-1), more: true, late: true };
      }
      // (One that reads no further — its writers silent: what is held is shown, and more is asked for later.)
      if (Math.max(0, ...places.map(p => p.floor())) === floor && floor === Infinity) return { since: held.filter(Boolean).at(-1) ?? 0, more: true };
    }
  }

  // YOUR ITEMS FROM YOUR OWN LIST (`yours`): given at once, still arriving, while the places they are in are read behind it
  // — once a page as far back as asked; then the places themselves answer (with their votes and comments), and the list is
  // made to match them. Null: read the places (read already here, or the list does not hold all of these yet).
  const placesRead = new Map(); // kinds → { asked, done }: how far back (ms) they are being read, and are
  const readBack = ks => placesRead.get(ks.join())?.done ?? Infinity;
  async function yoursListed(ks, since) {
    if (!(await me()) || readBack(ks) <= since) return null;
    const list = await ctx.require("yours");
    const held = await ctx.optional("items: your list", list.held(ks, since), () => null);
    const it = placesRead.get(ks.join()) ?? { asked: Infinity, done: Infinity };
    placesRead.set(ks.join(), it);
    if (it.asked > since) {
      const before = it.asked;
      it.asked = since;
      it.read = ctx.background("items: your places read", readYours(list, ks, since).then(rooms => ((it.rooms = rooms), (it.done = Math.min(it.done, since)), held && nodeDoor.dataChanged()), e => ((it.asked = before), Promise.reject(e))));
    }
    if (!held) return null;
    const self = await me();
    return ctx.stated(
      held.map(e => listedAs(e, self)),
      { s: "unknown", why: "from your list: the places they are in are being read" },
    );
  }
  const listedAs = (e, self, by = self) => ({ ...shape({ ...e, id: idOf(e.ref), by }, e.ref, e.board ?? null), pub: !!e.pub, comments: 0, ...scored(e.ref, new Map(), self), mayRemove: true, mayEdit: !e.cut });
  // …and, once the places answer for themselves, those of a place that has NOT answered: listed still, never "none".
  const answered = r => r.states().every(st => ["present", "absent"].includes(st?.s));
  async function yoursUnread(ks, since, got) {
    const rooms = placesRead.get(ks.join())?.rooms;
    if (!rooms || ![...rooms.values()].some(r => !answered(r))) return [];
    const [self, held] = [await me(), await (await ctx.require("yours")).held(ks, since)];
    const here = new Set(got.map(p => p.ref));
    return (held ?? []).filter(e => {
      const r = rooms.get(e.board?.id ?? null);
      return !here.has(e.ref) && r && !answered(r) && r.removedBy(idOf(e.ref), e) !== self;
    }).map(e => listedAs(e, self));
  }
  // ALL OF YOURS of these kinds, once the list is whole (what decides, never a part of them): null where it is not yet.
  async function yoursWhole(ks) {
    const list = await ctx.require("yours");
    const held = await list.held(ks, 0);
    if (held || !(await me())) return held;
    await yoursListed(ks, 0);
    await placesRead.get(ks.join())?.read;
    return list.held(ks, 0);
  }
  // What the list keeps of an item (null: not one of this person's own that stand alone).
  const yoursOf = (it, ref, board, self) => (it.by === self && TOP.has(it.kind) && !it.meta?.space && !it.meta?.movedTo ? { ...shape(it, ref, board), pub: !!it.pub } : null);
  async function readYours(list, ks, since) {
    const self = await me();
    const mine = await profileRoom(self);
    await Promise.all([mine.settled, mine.whenPrivate?.()]);
    const left = await space.left();
    const read = new Map();
    const sps = await boards();
    const there = await Promise.all(
      sps.map(async sp => {
        const r = await boardRoom(sp);
        await r.settled;
        await (since ? r.since(since) : r.loadAll());
        read.set(sp.id, r);
        if (!answered(r)) return [];
        return r.list().map(it => yoursOf(it, `space:${sp.id}/${it.id}`, { id: sp.id, name: sp.name }, self));
      }),
    );
    const own = answered(mine);
    const all = [...mine.list().map(it => yoursOf(it, itemRef(it.by, it.id), null, self)), ...there.flat()].filter(it => it && ks.includes(it.kind) && it.at >= since);
    // DROPPED ONLY WHERE IT WAS REMOVED: its place holds this person's deletion of it, or a pointer to where it moved, or
    // they left that space. Not found is not removed (12-25, live v472: every node had lost someone's posts, and the list,
    // the one record left of them, emptied itself).
    const gone = e => {
      const r = e.board ? read.get(e.board.id) : mine;
      const id = idOf(e.ref);
      return (e.board && left.has(e.board.id)) || r?.removedBy(id, e) === self || !!r?.list().find(it => it.id === id)?.meta?.movedTo;
    };
    await list.keep(all, { kinds: ks, since, whole: own && [...read.values()].every(answered), gone });
    return new Map([[null, mine], ...read]);
  }
  // ONE MADE OR CHANGED HERE, listed as its place now holds it (behind the write, never waited on); `gone`: removed.
  // (…and what it is browsed by, where it is public: `catalog`, written from that list.)
  const noteYours = (ref, gone = false) =>
    ctx.background("items: your list", (async () => {
      const self = await me();
      if (!self || typeof ref !== "string") return;
      const list = await ctx.require("yours");
      if (gone) return list.note(ref, null);
      const sp = spaceIdOf(ref) ? await boardOf(ref) : null;
      if (!sp && whereOf(ref) !== self) return;
      const room = await (sp ? boardRoom(sp) : profileRoom(self));
      if (!sp) await room.whenPrivate();
      const it = room.list().find(x => x.id === idOf(ref));
      // (Moved elsewhere: only a pointer is left here, so it leaves the list.)
      if (it) await list.note(ref, yoursOf(it, ref, sp ? { id: sp.id, name: sp.name } : null, self));
      (await ctx.require("catalog")).due();
    })());

  // ALL ONE MAY OPEN, FROM THE LIST KEPT OF IT (`yours.home`): what it held when last read, given at once and still arriving,
  // while the places are read behind it (12-25, 20 spaces, 310 ms an answer: 16.7 s before anything was shown). Then what
  // they hold is given — with it, while some have not answered, the kept ones nothing says are gone — and once they all
  // have, the feed is read as any other. Null: none kept, or read already.
  const homes = new Map(); // kinds → { read, last, whole, next, savedAt, saving }
  addEventListener("craftworks:auth", () => (homes.forEach(st => clearTimeout(st.saving)), homes.clear()));
  const homeOf = ks => homes.get(ks.join()) ?? homes.set(ks.join(), { read: null, last: null, whole: false, next: null, savedAt: -Infinity, saving: null }).get(ks.join());
  async function homeKept(ks, count, readNow) {
    const st = homeOf(ks);
    const self = await me();
    if (st.whole || !self) return null;
    const list = (await ctx.require("yours")).home;
    const [kept, lists] = await Promise.all([ctx.optional("items: the feed last shown", list.last(ks), () => []), ctx.require("moderation").then(m => m.lists())]);
    if (!kept.length) return null;
    const refs = x => x?.map(p => `${p.ref} ${p.edited ?? ""}`).join();
    st.read ??= readNow().then(
      out => {
        const moved = refs(st.last) !== refs(out);
        (st.read = null), (st.last = out), (st.whole = !out.state?.arriving);
        if (moved || st.whole) nodeDoor.dataChanged();
      },
      e => ((st.read = null), e?.kind === "not-yet" || Promise.reject(e)),
    );
    ctx.background("items: the feed's places", st.read);
    const now = st.last ?? [];
    const here = new Set(now.map(p => p.ref));
    const gone = homeGone(st.last ? await space.left() : new Set());
    const still = kept.filter(e => !here.has(e.ref) && !gone(e) && !lists.flagged({ by: e.by, id: idOf(e.ref), ref: e.ref, space: e.board?.id }));
    const old = still.map(e => ({ ...listedAs(e, self, e.by), mayRemove: e.by === self, mayEdit: e.by === self && !e.cut }));
    const all = [...now, ...(await shownOf(old, {}))].sort(sorter("new"));
    return ctx.stated(all.slice(0, count), { s: "unknown", why: "as it was last read: its places are being read", more: true, arriving: true });
  }
  // WHETHER A KEPT ONE IS GONE, by what its place, as far as it is read here, says of it: its maker's deletion, a moderator's
  // hide, a pointer to where it moved, or the space left. (Not found says nothing, as in `readYours`.)
  const homeGone = left => e => {
    if (e.board && left.has(e.board.id)) return true;
    const [r, id] = [e.board ? (roomNow(`space:${e.board.id}`) ?? roomNow(`outside:${e.board.id}`)) : roomNow(whereOf(e.ref)), idOf(e.ref)];
    return !!r && (r.removedBy?.(id, e) === e.by || !!r.hides?.(id) || !!r.list().find(it => it.id === id)?.meta?.movedTo);
  };
  // KEPT as it was read, a minute apart at most.
  const homeSaw = (ks, list) => {
    const st = homeOf(ks);
    st.next = [...list];
    const save = async () => {
      (st.saving = null), (st.savedAt = performance.now());
      const [y, left] = await Promise.all([ctx.require("yours"), space.left()]);
      if (homes.get(ks.join()) === st) await y.home.saw(st.next, { kinds: ks, gone: homeGone(left) });
    };
    st.saving ??= setTimeout(() => ctx.background("items: the feed kept", save()), Math.max(2000, st.savedAt + 60000 - performance.now()));
  };

  // A FEW FROM EACH PLACE (onlyabrak, 12-25: "if media feed follow just a time feed for 20 latest item, it will not cover
  // most bags. so multiple feed from multiple bags are required"): Audio's and Video's Home. Every place is a PART of its
  // own — yours, each space you are in, each person and space you follow, and those the public lists name lately — and only
  // its newest few are read, `ABREAST` places at a time; a busy one takes nobody's room. What has answered is given,
  // still arriving; at first, what was kept of it when it was last read (`yours.front`).
  // [{ kind: "yours" | "space" | "followed" | "public", id, name, items }]
  const [EACH, PEOPLE, NAMED, ABREAST, AGAIN] = [12, 24, 24, 10, 3000];
  const fronts = new Map(); // kinds → { kept, parts, run, again, at, done, savedAt, saving, over }
  addEventListener("craftworks:auth", () => (fronts.forEach(st => ((st.over = true), clearTimeout(st.saving))), fronts.clear()));
  async function front(kind) {
    const ks = kindsFor(kind);
    const st = fronts.get(ks.join()) ?? { parts: new Map(), run: null, soon: null, again: false, at: -Infinity, done: false, savedAt: -Infinity, saving: null, over: false };
    fronts.set(ks.join(), st);
    st.kept ??= ctx.optional("items: Home last shown", frontKept(ks), () => new Map()).then(parts => (st.parts = parts));
    await st.kept;
    const shown = () => [...st.parts.values()].filter(p => p.items.length);
    if (st.run) st.again ||= performance.now() - st.at > AGAIN;
    else frontNext(st, ks);
    // (Nothing kept: the first part that has something is waited for, or that none has.)
    if (!shown().length && !st.done) await Promise.race([st.run, st.first]);
    return ctx.stated(shown(), st.done ? { s: shown().length ? "present" : "absent" } : { s: "unknown", why: "a few from each place: some are still being read", arriving: true, passed: !!st.passed });
  }
  // (One pass at a time, and a moment between two: what changed in a place is seen at the next.)
  const frontNext = (st, ks) => {
    const wait = st.at + AGAIN - performance.now();
    if (wait <= 0) return void frontRun(st, ks);
    st.soon ??= setTimeout(() => ((st.soon = null), st.over || st.run || frontRun(st, ks)), wait);
  };
  function frontRun(st, ks) {
    let some;
    st.first = new Promise(r => (some = r));
    st.at = performance.now();
    st.run = ctx.background("items: a few from each place", (async () => {
      const seen = new Set();
      let [told, whole] = [null, true];
      const say = () => (told ??= setTimeout(() => ((told = null), nodeDoor.dataChanged()), 250));
      const lists = await ctx.require("moderation").then(m => m.lists());
      const one = async place => {
        const id = `${place.kind} ${place.id}`;
        seen.add(id);
        const got = await ctx.optional("items: a place's newest few", place.read(), () => null);
        // (Not answered: what is held of it stays.)
        if (!got || (got.state?.s === "unknown" && !got.length)) return void (whole = false);
        const items = (await shownOf(got.filter(p => !p.meta?.movedTo && !lists.flagged({ by: p.by, id: p.id, ref: p.ref, space: p.board?.id })), {})).sort(sorter("new")).slice(0, EACH);
        const had = st.parts.get(id);
        // (Fewer than are held, and more on their way: what is held stays.)
        if (got.state?.s === "unknown" && had?.items.length > items.length) return void (whole = false);
        st.parts.set(id, { kind: place.kind, id: place.id, name: place.name ?? null, items });
        if (items.length) some();
        if (JSON.stringify(had?.items ?? []) !== JSON.stringify(items)) say();
      };
      const todo = frontPlaces(ks, seen);
      const lane = async () => {
        for (let x; !(x = await todo.next()).done; ) await one(x.value);
      };
      await Promise.all(Array.from({ length: ABREAST }, lane));
      // (A place no longer among them: left, unfollowed, not named any more.)
      for (const [id, p] of [...st.parts]) if (!seen.has(id) && (p.kind !== "public" || seen.named)) st.parts.delete(id), say();
      if (st.done !== whole || !st.passed) (st.done = whole), (st.passed = true), say();
      frontSaw(st, ks);
      // (Some not answered: asked again as the page reads this again — a view still arriving does, less and less often.)
    })()).finally(() => {
      st.run = null;
      if (st.again && !st.over) (st.again = false), frontNext(st, ks);
    });
  }
  // ITS PLACES, those of this person first; the public ones as their pointers name them: a few of each maker's and each kind.
  async function* frontPlaces(ks, seen) {
    const self = await me();
    // (Not read: those held stay — `seen.named`.)
    const publicOnes = ctx.optional("items: whom the public lists name", namedLately(ks).then(ps => ((seen.named = true), ps)), () => []);
    const theirs = new Set();
    if (self) {
      theirs.add(self);
      yield { kind: "yours", id: self, read: () => fewOfPerson(self, ks) };
      const [sps, dids, followed] = await Promise.all([boards(), following(), followedSpaces()]);
      for (const x of [...sps, ...followed]) theirs.add(x.id);
      for (const sp of sps) yield { kind: "space", id: sp.id, name: sp.name, read: () => fewOfSpace(sp, ks) };
      // (Who follows hundreds does not have hundreds opened: those the public lists name lately first.)
      let people = dids.filter(d => d !== self);
      if (people.length > PEOPLE) {
        const lately = new Map((await publicOnes).map((p, i) => [p.id, i]));
        const at = d => lately.get(d) ?? 1e9;
        people = people.sort((a, b) => at(a) - at(b)).slice(0, PEOPLE);
      }
      for (const did of dids) theirs.add(did);
      for (const did of people) yield { kind: "followed", id: did, read: () => fewOfPerson(did, ks) };
      for (const d of followed) yield { kind: "followed", id: d.id, name: d.name, read: () => fewOfSpace(d, ks, { outside: true }) };
    }
    const rest = (await publicOnes).filter(p => !theirs.has(p.id)).slice(0, NAMED);
    // (Few makers: more of each.)
    const each = Math.min(EACH, Math.max(4, Math.ceil(40 / Math.max(1, rest.length))));
    // (People first: a public space waits for the list of those that are.)
    for (const p of [...rest.filter(p => !p.space), ...rest.filter(p => p.space)]) yield { kind: "public", id: p.id, name: p.name, read: () => fewNamed(p, ks, each) };
  }
  // The makers (a person, a public space) the public lists name, the latest first: [{ id, space, refs: [[ref, at, kind]] }].
  async function namedLately(ks) {
    const by = new Map();
    for (let back = 0; back < index.monthsKept() && by.size < NAMED; back = Math.max(2, back * 2)) {
      const months = Array.from({ length: Math.min(index.monthsKept(), Math.max(2, back * 2)) - back }, (_, i) => index.monthBefore(index.monthOf(), back + i));
      for (const p of await pointersIn(ks, months)) {
        const id = p.sp?.id ?? (typeof p.did === "string" && p.ref.startsWith(`${p.did}/`) ? p.did : null);
        if (id) (by.get(id) ?? by.set(id, { id, space: !!p.sp?.id, name: null, refs: [] }).get(id)).refs.push([p.ref, p.at ?? 0, p.kind]);
      }
    }
    for (const p of by.values()) p.refs.sort((a, b) => dated(b[1]) - dated(a[1]));
    return [...by.values()].sort((a, b) => dated(b.refs[0][1]) - dated(a.refs[0][1]));
  }
  // THE NEWEST FEW a room holds: read back a page at a time until it holds them, or a few pages were looked at.
  async function roomFew(r, enough) {
    await within(r.settled, WAIT.hint);
    for (let i = 0; i < 8 && !enough(r.list()) && (r.floor?.() ?? 0) > 0; i++) await within(r.older(50), WAIT.hint);
  }
  const newestOf = ks => list => list.filter(it => ks.includes(it.kind)).length >= EACH;
  async function fewOfSpace(sp, ks, { outside = false, enough = newestOf(ks) } = {}) {
    const room = await (outside ? outsideRoom(sp) : boardRoom(sp));
    await roomFew(room, enough);
    return boardPostsOf(sp, { kinds: ks, window: "held", room, outside });
  }
  // (Without what others said of them: those are each item's own bag, for its page.)
  async function fewOfPerson(did, ks, { enough = newestOf(ks) } = {}) {
    const [self, r] = [await me(), await profileSoon(did)];
    if (did === self) await r.whenPrivate?.();
    await roomFew(r, enough);
    const own = r.list().filter(it => it.by === did && ks.includes(it.kind) && !it.meta?.space);
    return ctx.stated(own.map(it => ({ ...shape(it, itemRef(it.by, it.id), null), comments: 0, ...scored(itemRef(it.by, it.id), new Map(), self), mayRemove: did === self, mayEdit: did === self })), r.state);
  }
  async function fewNamed(p, ks, each) {
    // (Of each kind the newest: one who posts shorts all day is not only their shorts here.)
    const want = new Map(ks.flatMap(k => p.refs.filter(x => x[2] === k).slice(0, each)).map(([ref, at]) => [ref, at]));
    const ids = new Set([...want.keys()].map(idOf));
    const oldest = Math.min(...want.values());
    const enough = list => list.filter(it => ids.has(it.id)).length >= ids.size || list.some(it => it.at && it.at < oldest);
    if (!p.space) return pick(await fewOfPerson(p.id, ks, { enough }));
    const d = await publicSpace(p.id);
    // (Not among the public ones: closed since, or its rules not read yet.)
    if (!d) return ctx.stated([], (await publicSpaces()).state?.s === "unknown" ? { s: "unknown", why: "the public spaces are arriving" } : { s: "absent" });
    p.name = d.name;
    return pick(await fewOfSpace(d, ks, { outside: true, enough }));
    function pick(got) {
      return ctx.stated(got.filter(it => want.has(it.ref)), got.state ?? { s: "present" });
    }
  }
  // KEPT (`yours.front`): some of each part, so the next page opens on them.
  async function frontKept(ks) {
    const [parts, self] = [new Map(), await me()];
    if (!self) return parts;
    const list = (await ctx.require("yours")).front;
    const [kept, lists] = await Promise.all([ctx.optional("items: Home last shown", list.last(ks), () => []), ctx.require("moderation").then(m => m.lists())]);
    // (Nothing else is waited for: a space left since is out once the places are read.)
    const gone = homeGone(new Set());
    const of = new Map(kept.map(e => [e.ref, e.place]));
    const still = kept.filter(e => !gone(e) && !lists.flagged({ by: e.by, id: idOf(e.ref), ref: e.ref, space: e.board?.id }));
    for (const it of await shownOf(still.map(e => ({ ...listedAs(e, self, e.by), mayRemove: e.by === self, cut: e.cut, mayEdit: e.by === self && !e.cut })), {})) {
      const [kind, id] = [of.get(it.ref) ?? "public", it.board?.id ?? it.by];
      (parts.get(`${kind} ${id}`) ?? parts.set(`${kind} ${id}`, { kind, id, name: it.board?.name ?? null, items: [] }).get(`${kind} ${id}`)).items.push(it);
    }
    return parts;
  }
  const frontSaw = (st, ks) => {
    const save = async () => {
      (st.saving = null), (st.savedAt = performance.now());
      const { spread } = await ctx.require("media-catalog");
      const all = [...st.parts.values()].flatMap(p => p.items.map(it => ({ ...it, place: p.kind })));
      if (!st.over && (await me())) await (await ctx.require("yours")).front.saw(spread(all, it => it.board?.id ?? it.by, 40), { kinds: ks, gone: () => true });
    };
    st.saving ??= setTimeout(() => ctx.background("items: Home kept", save()), Math.max(2000, st.savedAt + 60000 - performance.now()));
  };

  // `count`: BY NUMBER (onlyabrak, 12-25: "would it be better if we paginated by number of post / item instead?"): the
  // newest `count` whenever they were made, only what holds them read (`spanOf`); a ranked feed is still its period's, the
  // first `count` of it. `withVotes: false`: for a place that shows neither votes nor comments (Home): nobody who answered
  // is read. The list's `state.more`: there are more (the feed bar asks for them as the end comes into view).
  async function feed(src = { home: true }, { kinds: kind = "post", sort = "hot", window = sort === "new" ? 30 : "week", by = "votes", tag = null, count = null, behind = false, withVotes = true } = {}) {
    const kinds = kindsFor(kind);
    const home = !!src.open && !tag && !!count && sort === "new" && !!(await me());
    if (home && !behind) {
      const kept = await homeKept(kinds, count, () => feed(src, { kinds: kind, sort, window, by, count, behind: true, withVotes }));
      if (kept) return kept;
    }
    const t0 = performance.now();
    // ONE PIPELINE: each item once, in its window, as the moderation lists this person applies leave it, NSFW and a tag.
    const listsP = ctx.require("moderation").then(m => m.lists());
    ctx.optional("items: lists", listsP, () => null); // (awaited with what is read: a failure is said there)
    const seenSince = async (since, soon = false) => {
      const [read, lists] = await Promise.all([fromSource(src, kinds, since, { soon, tag, withVotes }), listsP]);
      // NOTHING READ YET from a place still arriving: said as arriving (the view's "still arriving", drawn again when it
      // answers) — never "no posts" (R4; 10-22: a space's public post hidden for minutes on its first read).
      if (read?.state?.s === "unknown" && !read.length) throw new Fault("not-yet", "still arriving", { message: "its posts are still arriving" });
      const once = new Set();
      const kept = read.filter(p => p && !p.meta?.movedTo && !once.has(p.ref) && once.add(p.ref) && (since === 0 || dated(p.at) >= since) && !lists.flagged({ by: p.by, id: p.id, ref: p.ref, space: p.board?.id }));
      return { shown: await shownOf(kept, { tag }), state: read.state, arriving: !!read.arriving, bare: read.bare ?? new Set() };
    };
    const slow = () => performance.now() - t0 > WAIT.hint && ctx.log("posts", { what: `the feed ${Object.keys(src).join("+")}: read slowly`, ms: Math.round(performance.now() - t0) });
    if (count && sort === "new" && !src.saved) {
      // (Some of them removed, hidden or without the tag: as many more looked at, a few times; then what there is.)
      for (let want = count, i = 0; ; want *= 2, i++) {
        const listed = src.yours && (await me()) ? await ctx.optional("items: your list", (await ctx.require("yours")).newest(kinds, want), () => null) : null;
        const { since, more, late = false } = listed && readBack(kinds) > listed.since ? listed : await spanOf(src, kinds, want, tag);
        const { shown, state, arriving, bare } = await seenSince(since, true);
        if (shown.length < count && more && !arriving && !late && i < 4) continue;
        slow();
        const list = shown.sort(sorter("new"));
        if (home) homeSaw(kinds, list);
        return ctx.stated(withVotes ? await withAnswers(list.slice(0, count), bare, kinds) : list.slice(0, count), { ...((src.yours && state) || { s: late ? "unknown" : list.length ? "present" : "absent" }), more: more || list.length > count, arriving: arriving || late });
      }
    }
    // SAVED IS NOT A WINDOW OF A FEED (12-24: a track made over 30 days ago was saved, and never on Audio's Saved: each app
    // passed its feed's window and rank): everything saved, in the order it was saved, whatever the app asks.
    const { shown, state, bare } = await seenSince(src.saved ? 0 : (sinceOf(window) ?? 0));
    slow();
    if (src.saved || src.refs) return ctx.stated(shown, state);
    const list = (await withAnswers(shown, bare, kinds)).sort(sorter(sort, by));
    if (count) return ctx.stated(list.slice(0, count), { ...((src.yours && state) || { s: list.length ? "present" : "absent" }), more: list.length > count });
    return src.yours ? ctx.stated(list, state) : list;
  }
  // A LIST, as it was asked before the one feed (`where`, every app): the same feed, its source named the old way.
  function list(where = {}, sort = "hot", kind = "post", opts = {}) {
    const src = where.outside ? { space: where.outside, outside: true } : where.discover ? { home: true } : where.board ? { space: where.board } : where.feed ? { feed: true } : { person: where.by ?? null };
    return (src.person === null ? me().then(by => feed({ person: by }, { kinds: kind, sort, tag: where.tag, ...opts })) : feed(src, { kinds: kind, sort, tag: where.tag, ...opts }));
  }

  // AN ITEM MOVED to another place (`share.relocate`: into a group, a circle) left a POINTER where it was
  // (`meta.movedTo`): followed — a save, a bundle, a link to it still opens it, for whoever may read where it is now.
  async function get(ref, opts = {}, hops = 0) {
    const it = await getHere(ref, opts);
    if (!it?.meta?.movedTo || hops >= 4) return it;
    return get(it.meta.movedTo, { outside: await outsideOf(it.meta.movedTo) }, hops + 1);
  }
  async function getHere(ref, { outside = null } = {}) {
    if (ref.startsWith("space:")) {
      // ONE item of a space: read where this person is a member (whatever apps the space shows — its acts may not be
      // read yet on a page just opened), or from outside.
      const sid = ref.slice(6, ref.indexOf("/"));
      const sp = outside ?? (await space.mine.strict()).find(s => s.id === sid) ?? null;
      if (!sp) return null;
      // ONE item: through the one read (`roomItems`) — what its room holds at once, its place read from the item's own
      // time on (it, its votes and comments; never the place whole).
      const at = /^t([0-9a-z]{9})/.exec(idOf(ref)) ? parseInt(idOf(ref).slice(1, 10), 36) : 0;
      const read = () => roomItems(sp, ANY, at, { outside: !!outside });
      const it = (await read()).find(x => x.ref === ref);
      if (it) return it;
      // NOT FOUND YET is not "not there" (R4: nothing from a short read): its room's writers each tried once
      // (`settled` — a writer's feed is found as its space is read: 10-20, a shared document opened at once read as
      // gone), then read again; its room still arriving, it is STILL ARRIVING (the one read state — the view says so
      // and draws again as the room moves), never "not there" on a clock.
      const r = await (outside ? outsideRoom(sp) : boardRoom(sp));
      await r.settled;
      const again = await read();
      const got = again.find(x => x.ref === ref);
      if (got) return got;
      if (again.state?.s === "unknown") throw new Fault("not-yet", "still arriving", { message: "the item's room is still arriving" });
      return null;
    }
    // One of THIS person's own: their private items read first (a private note, a post "only you" is among them).
    if (whereOf(ref) === (await me())) await (await profileRoom(whereOf(ref))).whenPrivate?.();
    return (await profilePosts([whereOf(ref)], [], ANY, 0, { bags: 64, only: ref })).find(p => p.ref === ref) ?? null;
  }

  // WHERE AN ITEM GOES for who is to see it (the one routing: `submit`, and an item moved — `share.relocate`): the
  // place (a space, a group sealed to its audience, a circle, or yours: null) and its audience there ("public",
  // "members", "private"). `place`: that place's description, where it is a space.
  async function route({ board = null, audience = "public", kind = "post", title = "", meta = {} }) {
    // ONLY YOU, IN A SPACE: a group of its own (`share.privateIn`: its maker alone, kept to the space) — shared later.
    if (board && audience === "private") {
      board = (await (await ctx.require("share")).privateIn(board, kind, title)).id;
      audience = "members";
    }
    // YOUR FRIENDS or YOUR FOLLOWERS: an item of that CIRCLE's place (`circles`: sealed to its members).
    if (!board && (audience === "friends" || audience === "followers")) {
      board = (await (await ctx.require("circles")).of(audience)).id;
      audience = "members";
    }
    // A SPACE's AUDIENCE narrower than its members (a role's holders, the admins, the owner): an item of that
    // audience's GROUP (`conversation.audience`: sealed to them alone), whatever its kind.
    if (board && (String(audience).startsWith("role:") || String(audience).startsWith("list:") || audience === "admins" || audience === "owner")) {
      const parent = await boardOf(board);
      if (!parent) throw await notInBoard(board);
      board = (await (await ctx.require("conversation")).audience(parent, audience)).id;
      meta = { ...meta, space: parent.id, aud: audience };
      audience = "members";
    }
    return { board, audience, meta, place: board ? await boardOf(board) : null };
  }
  // WHERE AN ITEM IS, and WHO READS IT — the one answer (ARCHITECTURE §7, "What attaches to an item follows that
  // item"): everything kept FOR an item (a document's changes, its files, what is attached) is kept where this says,
  // never by a test of its own (10-21: codoc, files, captions, comments each decided it themselves — and disagreed).
  //   place     the space it is in (a group too), or null: a person's own
  //   outside   read from outside that space (not a member: its public side only)
  //   public    anyone reads it — a space's item by its room's one rule (`pub`), a person's by not being private
  //   domain    its kind's policy domain (`kinds.policyDomain`): what a place's policy is asked about for it
  //   home      the space it belongs to (a group read back to its space; a circle's, yours: null)
  //   audience  who sees it as the audience picker names it ("public", "members", "private", "friends", a role …)
  //   table(n)  the CONTAINER of the item's own table `n`, beside it (`content.table`): a space's members table or its
  //             public one (`pub-…`: anyone reads, its members write); a person's public tail, or their own account's
  // A SIBLING TABLE's NAME, made to fit (a table's name is 1 to 32 bytes; a space's own prefix `x<12>-` takes 14): a
  // name too long is its stable short hash — its `pub-` kept in front (what makes a space's table public: storage).
  const fitName = (prefix, n, room) => {
    if (prefix.length + n.length <= room) return prefix + n;
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (const c of n) (h1 = Math.imul(h1 ^ c.charCodeAt(0), 16777619) >>> 0), (h2 = Math.imul(h2 ^ c.charCodeAt(0), 2246822519) >>> 0);
    return (prefix + "h" + h1.toString(36) + h2.toString(36)).slice(0, room);
  };
  // A GROUP's HOME SPACE, by its key (`item:<space>/…` — a space's item shared or kept private; `audience:<space>/…`):
  // the one parser of that key (`share.parentId` too). Null: a person's own.
  async function placeOf(ref) {
    const it = typeof ref === "string" ? await get(ref, { outside: await outsideOf(ref) }) : ref;
    if (!it) throw Object.assign(new Error("that item is not here"), { kind: "absent" });
    if (String(it.ref).startsWith("space:")) {
      const sid = it.ref.slice(6, it.ref.indexOf("/"));
      const all = await space.mine.strict();
      const sp = all.find(s => s.id === sid) ?? null;
      if (sp) {
        const pub = !!it.pub;
        // ITS HOME and its AUDIENCE as the picker names it (a group read back to the space and the choice it is for).
        const find = id => all.find(s => s.id === id) ?? null;
        const g = String(sp.group ?? "");
        const [home, audience, extra] = sp.circle
          ? [null, sp.circle, {}]
          : g.startsWith("level:")
            ? [null, "public", { level: true }]
            : g.startsWith("audience:")
              ? [find(homeIdOf(g)), it.meta?.aud ?? "members", {}]
              : g.startsWith("item:")
                ? [homeIdOf(g) ? find(homeIdOf(g)) : null, "private", { group: sp }]
                : [sp, pub ? "public" : "members", {}];
        // (A members table keeps its plain name, as tables kept for items always had; a public one is the space's `pub-`
        // table, the form storage makes public.)
        return { place: sp, outside: false, public: pub, home, audience, ...extra, domain: kinds.policyDomain(it.kind), table: n => ({ messages: pub ? space.tableOf(sp, fitName("pub-", n, 18)) : n, scope: sp }) };
      }
      const desc = await outsideOf(it.ref);
      if (!desc) throw Object.assign(new Error("you are not in that space, and it lists nothing in public"), { kind: "refused-expected" });
      return { place: desc, outside: true, public: true, home: desc, audience: "public", domain: kinds.policyDomain(it.kind), table: n => ({ outside: true, messages: space.tableOf(desc, fitName("pub-", n, 18)), scope: desc }) };
    }
    const did = whereOf(it.ref);
    const pub = !it.private;
    const acc = await space.account.strict();
    return { place: null, outside: false, public: pub, home: null, audience: pub ? "public" : "private", domain: kinds.policyDomain(it.kind), did, table: n => (pub ? { kind: "public", did, name: fitName("", n, 32) } : { messages: fitName("", n, 32), scope: acc }) };
  }

  // WHO SEES IT, CHANGED WHERE IT IS (`share.setAudience`: an audience of the same place — a space's anyone or members,
  // yours public or private): the SAME item, its id kept — what attaches to it follows by itself (a row is public when
  // its root is: `boardRoom`), its files placed as it now is. Null: not of this place (a group, a circle, chosen people —
  // a move, `share.relocate`).
  // `carry`: { before(), after() } — what is kept FOR it beside it (a document's changes: `codoc`) taken out of where it
  // is just before the change and put where it now is just after (run only when the change is made here).
  async function setAudienceHere(ref, audience, carry = {}) {
    const it = await get(ref);
    if (!it) throw Object.assign(new Error("that item is not here"), { kind: "absent" });
    // (Its row is its author's: another's — an admin's change — moves it instead.)
    if (it.by !== (await me())) return null;
    const dom = kinds.policyDomain(it.kind);
    if (String(ref).startsWith("space:")) {
      if (audience !== "public" && audience !== "members") return null;
      const sp = await boardOf(ref);
      if (!sp || String(sp.group ?? "").startsWith("item:") || String(sp.group ?? "").startsWith("audience:") || sp.circle) return null;
      if (audience === "public" && !(await publicIn(sp, it.kind))) throw new Error(`${space.shown(sp)} keeps this to its members: it cannot be public`);
      const kept = await carry.before?.();
      await (await boardRoom(sp)).editFull(idOf(ref), it.body ?? "", { aud: audience === "members" ? "members" : null });
      await placeFiles(it.files ?? [], sp, audience === "public", dom);
      await carry.after?.(kept);
      return ref;
    }
    if (audience !== "public" && audience !== "private") return null;
    if (whereOf(ref) !== (await me())) throw new Error("only your own items");
    const kept = await carry.before?.();
    const said = await refsAbout(ref);
    await (await profileRoom(await me())).setPrivate(idOf(ref), audience === "private");
    await placeFiles(it.files ?? [], null, audience === "public", dom);
    await settleSaid(said);
    if (audience === "public" && !it.meta?.unlisted) await listPublic(ref, { kind: it.kind, at: it.at }, { did: await me() }).catch(e => ctx.failed("posts", e, `listing ${ref}: ${e.message}`));
    await carry.after?.(kept);
    return ref;
  }

  // An item and every comment on it, by reference: what this person's comments and marks about it are about.
  const refsAbout = async ref => {
    const deep = cs => cs.flatMap(c => [c.ref, ...deep(c.replies)]);
    return [ref, ...deep(await ctx.optional("items: its thread", () => threadHere(ref, {}), () => []))];
  };
  // WHETHER ANYONE MAY READ what `ref` names NOW: true, false, or null — not known (never guessed). What attaches to
  // something (a comment) as that is; one moved, as where it went. Another person's item not in their public tail, READ
  // WHOLE, is one they no longer show (made private, or deleted).
  async function openNow(ref, known = new Map(), hops = 0) {
    if (hops > 8) return null;
    return ctx.optional("items: whether it is public", () => ctx.cache(known, ref, () => openHere(String(ref), known, hops)), () => null);
  }
  async function openHere(ref, known, hops) {
    const up = it => (it.meta?.movedTo ? openNow(it.meta.movedTo, known, hops + 1) : null);
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (!sp) return null;
      const room = await boardRoom(sp);
      await sinceItem(room, idOf(ref));
      const it = room.list().find(x => x.id === idOf(ref));
      return it ? (it.meta?.movedTo ? up(it) : !!it.pub) : null;
    }
    const room = await profileRoom(whereOf(ref));
    await room.settled;
    if (whereOf(ref) === (await me())) await room.said();
    const it = room.list().find(x => x.id === idOf(ref));
    if (it) return it.meta?.movedTo ? up(it) : TOP.has(it.kind) ? !it.private : openNow(it.in, known, hops + 1);
    return whereOf(ref) !== (await me()) && ["present", "absent"].includes(room.state?.s) ? false : null;
  }
  // WHAT THIS PERSON SAID ABOUT SOMETHING IS READ AS THAT THING IS (12-24: a post made private left its author's comments
  // and votes on it in their public tail): each of their comments, captions, votes and other marks kept in their own
  // profile, moved to their private items while what it is about is not public, and back once it is. Only its writer can
  // move a row — another's comment follows when THEIR page next looks (`upkeep`). `within`: only those about these refs.
  async function settleSaid(within = null) {
    const mine = await me();
    if (!mine) return 0;
    const room = await profileRoom(mine);
    const only = within && new Set(within);
    const rows = (await room.said()).filter(x => !only || only.has(x.about));
    const known = new Map();
    let moved = 0;
    // (Private ones first: what is about them is decided by where they now are.)
    for (const about of new Set(rows.map(x => x.about))) {
      const open = await openNow(about, known);
      if (open === null) continue;
      const off = rows.filter(x => x.about === about && x.private === open);
      if (!off.length) continue;
      await room.moveSaid(off.map(x => x.key), !open);
      for (const x of off) await placeFiles(x.files, null, open, kinds.policyDomain(x.kind)).catch(e => ctx.failed("posts", e, `a comment's files: ${e.message}`));
      moved += off.length;
    }
    if (moved) ctx.log("posts", { what: `${moved} of this person's comments and marks moved with what they are about` });
    return moved;
  }
  // …AND EVERYWHERE THEY WROTE (`upkeep`'s job: as a page opens, then hourly) — in each space with something public, the public
  // copies of what is no longer public there taken back; what they keep there about something not public, its members'.
  async function settleAll() {
    await settleSaid();
    const known = new Map();
    for (const sp of await ctx.optional("items: boards", boards(), () => [])) {
      const r = await roles.of(sp);
      if (!r?.domains().some(d => domainReads(r, d))) continue;
      const room = await boardRoom(sp);
      for (const x of await room.elsewhere()) if ((await openNow(x.about, known)) === false) await room.editFull(x.id, x.body, { aud: "members" });
      await room.sync();
    }
  }

  // WHERE AN ITEM's FILES ARE UPLOADED, before it is made (the one rule — every picker, the publisher, Drive ask it,
  // never choose): a space's members or public item, that space (no copy); yours, your account (public or not); an
  // audience NARROWER than a whole space (only you in a space, a role, the admins, chosen people, your friends or
  // followers) your own ACCOUNT — nobody else reads its rows — and `submit` adopts it where the item goes (10-21: put
  // in the space, its key row stayed readable by all its members).
  async function uploadPlace({ board = null, audience = "public" } = {}) {
    const a = String(audience ?? "");
    const whole = a === "public" || a === "members";
    if (board && whole) {
      const sp = await boardOf(board);
      if (sp) return { space: sp, public: a === "public" };
    }
    return { space: null, public: !board && a === "public" };
  }
  // AN ITEM's FILES PUT WHERE IT IS: adopted into its place (a copy under that place's key, where they were elsewhere),
  // public exactly when it is — after every make, edit and move (`submit`, `editItem`), never by a caller.
  // `domain`: its item's (what the place's policy is asked about — re-keying asks the same).
  async function placeFiles(refs, place, pub, domain = null) {
    if (!refs?.length) return refs ?? [];
    const F = await ctx.require("files");
    const out = await Promise.all(refs.map(f => (f && !f.inline ? F.adopt(f, place, { pub }) : f)));
    await F.publicity(out, place, pub, domain);
    return out;
  }

  // `audience` (the `audience` picker's value): yours — "public" or "private"; a space's — "public" or "members".
  // `at`: when it was made (an item brought over from before keeps its own time).
  // `write`: who may comment and vote on it ({ comment, vote }: anyone · followers · friends · members · author) — its
  // own rule, over its space's policy (`roles.mayWrite`).
  async function submit({ board = null, place = null, title, body, audience = "public", files = [], kind = "post", meta = {}, at = Date.now(), write = null, outside = null }) {
    // Every interaction rule chosen is STORED, "anyone" too (`audience.withWrite`: the one rule, tested).
    meta = (await ctx.require("audience")).withWrite(meta, write);
    const only = audience === "private";
    title = String(title ?? "").trim();
    body = String(body ?? "").trim();
    board = board ?? place;
    if (!TOP.has(kind)) throw new Error(`not something to post: ${kind}`);
    if (!title && kinds.titled(kind)) throw new Error(`a ${kind} needs a title`);
    if (title.length > 300) throw new Error("a title of at most 300 characters");
    // A LEVEL'S ITEM of yours (rewards §5a, PRO or VIP): SEALED in your level group (`circles.level`: only its members —
    // who give at that level — read it), and a public TEASER where it would have been (its title, its level, where
    // it is sealed): anyone sees it exists; one at the level asks in on opening it.
    if (!board && audience === "public" && !meta?.gate && (meta?.level === "pro" || meta?.level === "vip")) {
      const g = await (await ctx.require("circles")).level(meta.level);
      // Its files PRIVATE first (made public with a public post: the teaser carries none; the group re-keys them for
      // its members, as any file brought into a space).
      await (await ctx.require("files")).publicity(files, null, false).catch(e => ctx.failed("posts", e, `its files kept private: ${e.message}`));
      const sealed = await submit({ board: g.id, title, body, kind, files, meta, at, write, audience: "members" });
      // The gate names the group (its owner and nonce prove its id): one at the level enters it by itself.
      return submit({ title, body: "", kind, meta: { level: meta.level, gate: { space: g.id, ref: sealed, name: g.name, kind: g.kind, owner: g.governance.owner, nonce: g.governance.nonce, ...(g.group ? { group: g.group } : {}) } }, at });
    }
    ({ board, audience, meta } = await route({ board, audience, kind, title, meta }));
    if (board) {
      const sp = await boardOf(board);
      // Its files where it is (a space's: public exactly when it is).
      if (sp) files = await placeFiles(files, sp, audience === "public" && (await publicIn(sp, kind)), kinds.policyDomain(kind));
      // NOT IN IT, where its policy lets anyone post: kept in this person's profile, for that space (`meta.space`),
      // pointed in its bag — one more item of its room (`outsideSource`), the room's one filter deciding.
      if (!sp && outside?.id === board) {
        const pr = await roles.ofPublic.strict(outside);
        await pr.settled;
        const self = await me();
        if (pr.banned(self) || !pr.allowsIn("post", self, domainOf(kind))) throw new Error(`only ${space.shown(outside)}'s members post here`);
        const id = await (await profileRoom(self)).post(kind, body, { title, files, meta: { ...meta, space: outside.id }, at });
        await pointToSpace(outside);
        return `space:${outside.id}/~${self}~${id}`;
      }
      if (!sp) throw await notInBoard(board);
      if (audience === "public" && !(await publicIn(sp, kind))) throw new Error(`${space.shown(sp)} keeps this to its members: it cannot be public`);
      return `space:${sp.id}/${await (await boardRoom(sp)).post(kind, body, { title, files, meta, at, aud: audience === "members" ? "members" : null })}`;
    }
    const self = await me();
    // Its files: yours, public exactly when the post is (one picked while "Everyone" was chosen, posted "Only you": re-keyed).
    files = await placeFiles(files, null, !only, kinds.policyDomain(kind));
    const ref = `${self}/${await (await profileRoom(self)).post(kind, body, { title, private: only, files, meta, at })}`;
    // Listed in Discover (its own bag made with it: nobody reading it waits on one that does not exist).
    // (A request is no post: it is found in the list of what is asked for, `catalog`.)
    // UNLISTED (`meta.unlisted`): public — anyone with its link reads it — but never listed in Discover.
    if (!only && !meta.unlisted && kind !== "request") await listPublic(ref, { kind, at }, { did: self }).catch(e => ctx.failed("posts", e, `listing ${ref}: ${e.message}`));
    return ref;
  }

  // THE THREAD: comments as a tree, best first (a reply whose parent is gone goes to the top).
  // ITS THREAD: its comments — and, an item moved here from elsewhere (`meta.was`), those written where it was.
  async function thread(ref, opts = {}) {
    const here = await threadHere(ref, opts);
    const it = (await ctx.optional("items: thread's item", get(ref, opts), () => null)) ?? null;
    const was = (it?.meta?.was ?? []).filter(w => typeof w === "string" && w !== ref).slice(-4);
    if (!was.length) return here;
    const before = await Promise.all(was.map(async w => ctx.optional("items: thread where it was", threadHere(w, { outside: await outsideOf(w) }), () => [])));
    return [...here, ...before.flat()];
  }
  async function threadHere(ref, { outside = null } = {}) {
    const [self, known] = [await me(), await circle()];
    const all = [];
    if (ref.startsWith("space:")) {
      const sp = outside ?? (await boardOf(ref));
      if (!sp) return [];
      const r = await (outside ? outsideRoom(sp) : boardRoom(sp));
      // A thread's comments are all made AFTER its post: the place read from the post's time on — complete, whatever
      // the list's window, and nothing older.
      if (!outside) await sinceItem(r, idOf(ref));
      const votes = tally(r.reactions());
      const post = idOf(ref);
      for (const it of r.list())
        if (it.kind === "comment" && postOf(it) === post)
          all.push({ ...it, ref: `space:${sp.id}/${it.id}`, parent: it.re === post ? ref : `space:${sp.id}/${it.re}`, ...scored(it.id, votes, self, known), followed: known.has(it.by), mayRemove: r.mayRemove(it), replies: [] });
    } else {
      const rs = await profiles([whereOf(ref), self, ...(await following()), ...(await pointersTo(ref))]);
      // The post's rule (`roles.mayWrite`): who may comment and vote on it, as it was when each was written (a rule made
      // later never takes back what it allowed) — what does not pass, not counted.
      const post = rs.flatMap(r => r.list()).find(it => itemRef(it.by, it.id) === ref) ?? null;
      const may = (action, by, cred, at) => !post || roles.mayWrite({ action, item: post, writer: by, cred, at: at ?? Infinity }) === true;
      const votes = new Map();
      for (const r of rs) tally(r.reactions().filter(x => x.item !== ref || signalPasses(x.emoji, action => may(action, x.by, x.cred, x.at))), votes);
      for (const r of rs)
        for (const it of r.list())
          if (it.kind === "comment" && postOf(it) === ref && may("comment", it.by, it.meta?.cred, it.at)) {
            const cref = itemRef(it.by, it.id);
            all.push({ ...it, ref: cref, parent: it.re, ...scored(cref, votes, self, known), followed: known.has(it.by), mayRemove: it.by === self, replies: [] });
          }
    }
    const byRef = new Map(all.map(c => [c.ref, c]));
    const top = [];
    for (const c of all) (c.parent !== ref && byRef.get(c.parent) ? byRef.get(c.parent).replies : top).push(c);
    const best = (a, b) => b.score - a.score || a.at - b.at;
    const order = cs => (cs.sort(best), cs.forEach(c => order(c.replies)), cs);
    return order(top);
  }

  // MAY THIS PERSON write about a profile item (comment, vote), by its rule (`roles.mayWrite`, the one check: its own,
  // else its author's policy now) — and the CREDENTIAL to cite where the rule names the author's friends or followers
  // (`roles.credToCite`): null where none is needed; refused, by name, where they may not.
  async function writeCred(ref, action) {
    const owner = whereOf(ref);
    const self = await me();
    if (!owner || owner === self) return null;
    const post = (await profileRoom(owner)).list().find(it => itemRef(it.by, it.id) === ref);
    if (!post) return null;
    await roles.personal(owner).ready;
    const cred = await roles.credToCite(post, action);
    // false: refused (null: a credential still being read — let it through; every reader checks it).
    if (roles.mayWrite({ action, item: post, writer: self, cred }) === false) throw new Error(`only ${(await ctx.require("directory")).shown(owner)} may ${action} here`);
    return cred;
  }
  // May this person comment or vote on item `it` (as `list`/`get` give it): the one check.
  async function mayWriteOn(it, action, { outside = null } = {}) {
    if (!it) return false;
    if (String(it.ref).startsWith("space:")) {
      const sp = await boardOf(it.ref);
      if (sp) return (await (await boardRoom(sp)).mayAbout?.(it.id, action)) ?? true;
      // Not in it: as the space's public policy says (anyone), unless banned there.
      if (!outside) return false;
      const pr = await roles.ofPublic.strict(outside);
      await pr.settled;
      const self = await me();
      return !pr.banned(self) && roles.mayWrite({ action, item: it, writer: self, r: pr }) === true;
    }
    return ctx.optional("items: writeCred", writeCred(it.ref, action).then(() => true), () => false);
  }

  // Something of this person's about someone's profile post: a pointer to them in its bag, once per page.
  const pointed = new Set();
  async function pointTo(ref) {
    const self = await me();
    if (ref.startsWith(`${self}/`) || pointed.has(ref)) return;
    await index.pointAbout(ref, { from: self });
    pointed.add(ref);
  }

  async function comment(post, re, body, { files = [], outside = null } = {}) {
    if (!(await me())) throw space.loginNeeded();
    // Its files where the item it is about is, public exactly when that item is (what attaches follows its item).
    if (files?.length && !outside) {
      const at = await placeOf(post);
      if (!at.outside) files = await placeFiles(files, at.place, at.public, at.domain);
    }
    body = String(body ?? "").trim();
    if (!body && !files.length) throw new Error("a comment needs something in it");
    if (post.startsWith("space:")) {
      const sp = await boardOf(post);
      if (!sp) {
        // NOT IN IT (public participation): in this person's own profile, pointed in the space's bag.
        if (!outside || !(await mayWriteOn(await get(post, { outside }), "comment", { outside }))) throw new Error("only its members comment here");
        await (await profileRoom(await me())).post("comment", body, { re: re ?? post, in: post, files });
        await pointToSpace(outside);
        return;
      }
      const room = await boardRoom(sp);
      // Its post's rule (the one check): a credential cited where only its author's friends or followers comment.
      const it = room.list().find(x => x.id === idOf(post));
      const cred = it ? await roles.credToCite(it, "comment", await roles.of.strict(sp)) : null;
      await room.post("comment", body, { re: idOf(re ?? post), in: idOf(post), files, ...(cred ? { meta: { cred } } : {}) });
      return;
    }
    const mine = await profileRoom(await me());
    // Its post's rule: the credential this person cites where only its author's friends or followers comment.
    const cred = await writeCred(post, "comment");
    await mine.post("comment", body, { re: re ?? post, in: post, files, ...(cred ? { meta: { cred } } : {}) });
    // On a private post: private too, and no pointer anywhere.
    await mine.whenPrivate?.();
    if (!mine.isPrivate?.(post)) await pointTo(post);
  }

  // A SIGNAL (`signals`): this person's interaction with an item, set (or taken back) — the ONE writer of them all.
  // `value`: a vote's +1, −1 or 0; a many-signal's value (a tag) with `on`; else on/off. Kept where their vote is: the
  // item's space's room (a member; `post`: where a comment's are kept — its post's), their own profile pointed in the
  // space's bag (from outside a public space, by its policy), or their own profile (a person's item: its rule's
  // credential cited, pointed for its author where public). Only what changes is written.
  async function signal(ref, id, value = true, { post = ref, outside = null, on = true } = {}) {
    const s = signals.of(id);
    if (!s) throw new Error(`no such signal: ${id}`);
    const want = new Map(
      s.value === "updown"
        ? [[signals.markFor(id, 1), value === 1], [signals.markFor(id, -1), value === -1]]
        : [[signals.markFor(id, value), s.value === "many" ? !!on : !!value]],
    );
    const adding = [...want.values()].some(Boolean);
    const self = await me();
    // (A visitor's: asked to log in — a link they only copied is just not counted.)
    if (!self) throw space.loginNeeded(id !== "share");
    const inSpace = String(post).startsWith("space:");
    const sp = inSpace ? await boardOf(post) : null;
    if (inSpace && !sp) {
      // NOT IN IT (public participation): in this person's own profile, pointed in the space's bag.
      outside ??= await outsideOf(post);
      if (!outside) throw new Error("not a space you can reach");
      if (s.action !== "read" && !(await mayWriteOn(await get(post, { outside }), s.action, { outside }))) throw new Error(`only its members ${s.action} here`);
      const mine = await profileRoom(self);
      const had = new Set(mine.reactions().filter(x => x.item === ref && x.by === self).map(x => x.emoji));
      for (const [e, v] of want) if (v !== had.has(e)) await mine.react(ref, e, v, {});
      if (adding && s.point) await pointToSpace(outside);
      return;
    }
    const onBoard = !!sp;
    const r = onBoard ? await boardRoom(sp) : await profileRoom(self);
    const item = onBoard && ref.startsWith("space:") ? idOf(ref) : ref;
    const had = new Set(r.reactions().filter(x => x.item === item && x.by === self).map(x => x.emoji));
    const cred = onBoard || s.action === "read" ? null : await writeCred(ref, s.action);
    for (const [e, v] of want) if (v !== had.has(e)) await r.react(item, e, v, { cred });
    if (adding && !onBoard) await r.whenPrivate?.();
    if (adding && s.point && !onBoard && !r.isPrivate?.(post)) await pointTo(post);
  }
  // A VOTE: the up/down signal.
  const vote = (ref, v, post = ref, { outside = null } = {}) => signal(ref, "vote", v, { post, outside });

  // VIEWED: this person read the item (its page opened) — the view signal, once per page, never on one's own. Never
  // fails the page: a view is best effort.
  const viewedHere = new Set();
  async function view(ref, { outside = null } = {}) {
    // A GUEST's view is nobody's: not counted (a signal is its signer's).
    if (viewedHere.has(ref) || !(await me())) return;
    viewedHere.add(ref);
    try {
      const it = await ctx.optional("items: get", get(ref, { outside }), () => null);
      if (!it || it.by === (await me()) || it.signaled?.view) return;
      await tell(it, {}, outside);
    } catch (e) {
      ctx.failed("posts", e, `a view not kept: ${e.message ?? e}`);
    }
  }

  // A VIEW AND ITS TIME TOLD (owner 12-25: never who viewed). A PUBLIC item: in its TALLY alone (`index.tallied`: this
  // person's mark on it, the day and the time as a power of two) — a person's item in its own list, a space's in the
  // space's, its members' too — and never in their profile, which anyone reads. Entries are never taken back, so one is
  // added only when it says more. One viewed before 12-25 is counted by the reaction it left then: not told twice.
  // An item only its members read: their reaction in its room, sealed to them, as before.
  async function tell(it, { s = 0 }, outside) {
    const ref = it.ref;
    const inSpace = String(ref).startsWith("space:");
    if (inSpace ? !it.pub : it.private) {
      await signal(ref, "view", true, { outside });
      if (s) await signal(ref, "time", s, { outside });
      return;
    }
    const mark = await index.markOn(ref);
    if (!mark || it.signaled?.view) return;
    const list = inSpace ? spaceBag({ id: spaceIdOf(ref) }) : ref;
    const had = (await index.about(list)).tally.find(e => e.viewer === mark && e.about === index.tallyAbout(ref));
    if (had && s < Math.max(60, had.s * 2)) return;
    await index.tallied(list, ref, { s, day: had?.day });
  }

  // USED: this person's running TIME on an item (`usage`), as its count — never on one's own; best effort, as a view.
  async function used(ref, { s = 0 } = {}) {
    if (!(await me())) return; // a guest's: nobody's, as a view
    try {
      const outside = await ctx.optional("items: outsideOf", outsideOf(ref), () => null);
      const it = await ctx.optional("items: get", get(ref, { outside }), () => null);
      if (!it || it.by === (await me())) return;
      await tell(it, { s }, outside);
    } catch (e) {
      ctx.failed("posts", e, `time not kept: ${e.message ?? e}`);
    }
  }

  // REMOVE: this person's own, or — on a board, as its moderator — anyone's (hidden, as the server's moderation does).
  // (Through the DELETE machine: asked, then hidden — or refused, with why.)
  const remove = async ref => (await ctx.require("lifecycle")).deleting("item", ref, tell => removeNow(ref, tell), "hidden");
  async function removeNow(ref, tell) {
    const removeIn = (room, space) => {
      const it = room.list().find(x => x.id === idOf(ref));
      if (it) tell({ kind: it.kind, title: it.title, text: it.body, space, pub: !it.private });
      return room.remove(idOf(ref));
    };
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (!sp) throw await notInBoard(ref);
      return removeIn(await boardRoom(sp), sp.id);
    }
    const self = await me();
    if (!ref.startsWith(`${self}/`)) throw new Error("only its author removes it");
    await removeIn(await profileRoom(self), null);
  }

  // Every board this person is in: their items' public copies as the board reads NOW (`upkeep`, every tick) — a board
  // opened and synced only when what reads in public there CHANGED since this device last synced it (a post, an edit,
  // a vote sync as they are written). What it was synced as: upkeep's mark (`storage`), never every board each page.
  async function syncPublic() {
    const storage = await ctx.require("storage");
    for (const sp of await ctx.optional("items: boards", boards(), () => [])) {
      const r = await roles.of(sp);
      if (!r) continue;
      const sig = r.domains().map(d => (domainReads(r, d) ? 1 : 0)).join("");
      const mark = `public ${sp.id.slice(0, 16)} ${String(sp.self).slice(0, 16)}`;
      if ((await storage.upkeepMark(mark)) === sig) continue;
      await (await boardRoom(sp))
        .sync()
        .then(() => storage.setUpkeepMark(mark, sig))
        .catch(e => ctx.failed("posts", e, `${sp.name}: public copies: ${e.message}`));
    }
  }
  // ATTACHED ITEMS (a subtitle on a video): contributed like a comment — in the item's place (a board), or on a
  // profile in the contributor's own tail with a pointer on the item (a private item: private too) — and listed with it.
  async function attach(post, kind, body, { meta = {}, files = [], place = undefined } = {}) {
    if (!kinds.attaching().includes(kind)) throw new Error(`${kind} does not attach to an item`);
    // Its files: where it is kept — beside its item (that item's place and publicity), or the place named.
    if (files?.length && place === undefined) {
      const at = await ctx.optional("items: placeOf", placeOf(post), () => null);
      if (at && !at.outside) files = await placeFiles(files, at.place, at.public, at.domain);
    }
    // KEPT ELSEWHERE (`place`: a space, or null — this person's own): about `post` by its full reference.
    // Never read more widely than `post` is: its row names its file AND the file's key (12-24: a caption of a
    // members-only video, kept as its maker's own, was a row anyone could read). Not known: as not public.
    if (place !== undefined && !(place && post.startsWith(`space:${place.id}/`))) {
      const open = !!(await ctx.optional("items: placeOf", placeOf(post), () => null))?.public;
      if (place) return `space:${place.id}/${await (await boardRoom(place)).post(kind, body, { in: post, meta, files, aud: open ? null : "members" })}`;
      const mine = await profileRoom(await me());
      return `${await me()}/${await mine.post(kind, body, { in: post, meta, files, private: !open })}`;
    }
    if (post.startsWith("space:")) {
      const sp = await boardOf(post);
      if (!sp) throw await notInBoard(post);
      return `space:${sp.id}/${await (await boardRoom(sp)).post(kind, body, { in: idOf(post), meta, files })}`;
    }
    const mine = await profileRoom(await me());
    const id = await mine.post(kind, body, { in: post, meta, files });
    await mine.whenPrivate?.();
    if (!mine.isPrivate?.(post)) await pointTo(post);
    return `${await me()}/${id}`;
  }
  // A place read from an item's time on (its id: `t` ‖ time in ms, base 36): everything made after it.
  async function sinceItem(r, id) {
    const m = /^t([0-9a-z]{9})/.exec(id);
    if (!m) throw new Error(`not an item id: ${id}`);
    return r.since?.(parseInt(m[1], 36));
  }
  async function attached(ref, kind, { outside = null } = {}) {
    const self = await me();
    const out = [];
    if (ref.startsWith("space:")) {
      const sp = outside ?? (await boardOf(ref));
      if (!sp) return [];
      const r = await (outside ? outsideRoom(sp) : boardRoom(sp));
      // What attaches to an item is made AFTER it: read from its time on — never bounded by a list's window.
      if (!outside) await sinceItem(r, idOf(ref));
      for (const it of r.list()) if (it.kind === kind && it.in === idOf(ref)) out.push({ ...shape(it, `space:${sp.id}/${it.id}`, { id: sp.id, name: sp.name }), mayRemove: r.mayRemove(it) });
    } else {
      for (const r of await profiles([whereOf(ref), self, ...(await following()), ...(await pointersTo(ref))]))
        for (const it of r.list()) if (it.kind === kind && it.in === ref) out.push({ ...shape(it, itemRef(it.by, it.id), null), mayRemove: it.by === self });
    }
    const seen = new Set();
    return out.filter(x => !seen.has(x.ref) && seen.add(x.ref)).sort((a, b) => a.at - b.at);
  }
  // An item of this person's EDITED (a subtitle's text or label): its body, files and meta.
  async function editItem(ref, body, { files = null, meta = null, title = undefined, aud = undefined, kind = undefined } = {}) {
    // Its files where it is, public exactly when it is (`placeOf`).
    if (files?.length) {
      const at = await placeOf(ref);
      if (!at.outside) files = await placeFiles(files, at.place, at.public, at.domain);
    }
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (sp) return (await boardRoom(sp)).editFull(idOf(ref), body, { files, meta, title, aud, kind });
      // NOT IN IT (public participation): what this person wrote there lives in their own profile (`~<did>~<id>`).
      const m = /^~(did:craftec:[^~]+)~(.+)$/.exec(idOf(ref));
      if (!m || m[1] !== (await me())) throw await notInBoard(ref);
      return (await profileRoom(m[1])).editFull(m[2], body, { files, meta, title, kind });
    }
    return (await profileRoom(await me())).editFull(idOf(ref), body, { files, meta, title, kind });
  }

  // ITS HISTORY: the versions an item had (`content`'s `history`: newest first, each with `until` — when it was
  // replaced); from outside, none (the public copy keeps no history of its own here).
  async function history(ref) {
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (sp) return (await boardRoom(sp)).history(idOf(ref));
      // Not in it: what someone wrote there from outside lives in their own profile (`~<did>~<id>`).
      const m = /^~(did:craftec:[^~]+)~(.+)$/.exec(idOf(ref));
      return m ? ((await profileRoom(m[1])).history?.(m[2]) ?? []) : [];
    }
    const room = await profileRoom(whereOf(ref));
    return room.history ? room.history(idOf(ref)) : [];
  }

  // A post's FILES replaced by its author (a video whose renditions grew): its place's room.
  async function setFiles(ref, files) {
    if (ref.startsWith("space:")) {
      const sp = await boardOf(ref);
      if (!sp) throw await notInBoard(ref);
      return (await boardRoom(sp)).setFiles(idOf(ref), files);
    }
    return (await profileRoom(await me())).setFiles(idOf(ref), files);
  }

  // Items of a KIND in exactly these places, read whole (few, chosen places: a subtitle's lookup), never every board.
  // `after` (an item id): only what was made after it (a subtitle is always newer than its video) — a bound, not a window.
  // A space's AUDIENCE groups this person is in (`conversation.audience`: what only a role, the admins, the owner read).
  // (One this person was taken out of — no longer of that audience — shown no more: what was there before stays sealed
  // to its key, never presented.)
  const audienceGroups = async sp => {
    const gs = (await space.mine.strict()).filter(g => g.group?.startsWith(`audience:${sp.id}/`));
    const out = await Promise.all(gs.map(g => ctx.optional("items: roles.of", roles.of(g).then(async r => (await r.settled, r.left ? null : g)), () => null)));
    return out.filter(Boolean);
  };
  async function inPlaces({ spaces = [], people: dids = [] }, kind, { after = null, withVotes = true } = {}) {
    // A space READ FROM OUTSIDE (`outside: true`, its public description — someone not in it, a guest): its public
    // items, as Discover lists them; no audience groups.
    const inside = spaces.filter(sp => !sp.outside);
    spaces = [...spaces, ...(await Promise.all(inside.map(audienceGroups))).flat()];
    const ks = kindsFor(kind);
    const read = async sp => {
      if (sp.outside) return pointedPosts(ks, 0, { space: sp });
      if (after) await sinceItem(await boardRoom(sp), after);
      return after ? boardPosts(sp, { kinds: ks, window: "held" }) : roomItems(sp, ks, 0);
    };
    // (This person's own: their private items too, read before it answers.)
    const self = await me();
    if (dids.includes(self)) await (await profileRoom(self)).whenPrivate?.();
    const [a, b] = await Promise.all([Promise.all(spaces.map(sp => ctx.optional("items: read", read(sp), () => []))), ctx.optional("items: profilePosts", profilePosts(dids, [], ks, 0, { withVotes }), () => [])]);
    // (An item moved elsewhere left a pointer here: not listed — it is listed where it is.)
    return [...a.flat(), ...b].filter(p => !p?.meta?.movedTo);
  }

  // WHERE AN ITEM IS SHOWN — the one link to its page, for every app that links to one: a video or a track where it
  // plays (Video, Audio, Image), a post (or anything else) on its board, a note in Note, a file in Drive.
  // (Where an item's page is, its link, the item a text names: the module's `pure`, as an app's frame has them.)
  const { appOf, pageOf, linkOf, refOf } = pure(kinds, () => `${location.origin}${location.pathname}`);

  // MENTIONS told: everyone a text mentions (`[@…](person:DID)`: `md-editor`) is sent a notice to their inbox (`index`)
  // — so a mention reaches them wherever it is written (a personal post of someone they never read, a comment), not
  // only where they already read (`activity.mentions`). `ref`: what opens it (a comment: its post).
  const mentionsTold = async (ref, kind, body) => {
    const me = await space.me.strict();
    const dids = [...new Set([...String(body ?? "").matchAll(/\(person:(did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64})\)/g)].map(m => m[1]))].filter(d => d !== me);
    for (const did of dids) await index.send(did, { kind: "mention", ref, itemKind: kind, from: me, text: String(body).slice(0, 280), at: Date.now() }).catch(e => ctx.failed("posts", e, `telling ${did.slice(12, 20)}… of a mention: ${e.message}`));
  };
  // A COMMENT to be shown where its thread opens (a mention or a notification opened at it: `activity`): marked `sought` in
  // what `thread` gives (`comments` goes to it), for as long as a slow page may take to come.
  let sought = null;
  const lookFor = ref => {
    const mine = (sought = { ref });
    setTimeout(() => sought === mine && (sought = null), 60000);
  };
  const threadShown = async (ref, o) => {
    const cs = await thread(ref, o);
    const mark = xs => xs.forEach(c => ((c.sought = c.ref === sought.ref), mark(c.replies ?? [])));
    if (sought) mark(cs);
    return cs;
  };
  const told = (p, ref, kind, body) => (ref && ctx.background("items: mentionsTold", mentionsTold(ref, kind, body)), p);
  // What changes one of this person's items keeps their list in step (`yours`).
  const listing = f => async (ref, ...a) => {
    const out = await f(ref, ...a);
    noteYours(ref);
    return out;
  };
  // WHAT THE PAGE's FEED WILL ASK, on its way while the page is still being drawn (each asked again by the feed itself, and
  // joined there): whom this person hides, whether they see NSFW, and — by the address — an app's Home, a person's posts,
  // or this person's own.
  ctx.background("items: asked ahead", (async () => {
    const self = await me();
    const of = kinds.all().filter(k => `/${appOf(k)}` === ctx.route);
    const person = /^u\/(did:[^/]+)/.exec(ctx.sub ?? "")?.[1] ?? null;
    if (self) await Promise.all([ctx.require("moderation").then(m => m.lists()), edge.prefs(), ...(ctx.space ? [] : [profileSoon(person ?? self)]), ...aheadOf()]);
    else await Promise.all(aheadOf());
    function aheadOf() {
      if (!of.length) return [];
      // (Audio's and Video's Home is made from each place: `front`.)
      if (ctx.space === "discover" && ["audio", "video"].includes(kinds.domain(of[0]))) return ctx.sub ? [] : [front(of)];
      if (ctx.space === "discover") return ctx.sub ? [] : [feed({ home: true }, { kinds: of, sort: "new", count: 20 }), ...(self ? [ctx.require("yours").then(y => y.home.last(of))] : [])];
      return ctx.space || person || !self ? [] : [ctx.require("yours").then(y => y.newest(of, 20))];
    }
  })());
  return {
    itemRef,
    submit: async o => {
      const ref = await submit(o);
      noteYours(ref);
      if (o?.audience !== "private") told(null, ref, o?.kind ?? "post", o?.body);
      return ref;
    },
    comment: async (post, re, body, o) => {
      const out = await comment(post, re, body, o);
      const ref = typeof post === "string" ? post : post?.ref;
      told(null, ref, typeof post === "string" ? "post" : (post?.kind ?? "post"), body);
      return out;
    },
    editItem: async (ref, body, o) => {
      const out = await editItem(ref, body, o);
      noteYours(ref);
      told(null, ref, null, body);
      return out;
    },
    // THE RANKING (a feed's sort), the one: what `list` orders by — for a list made of several (`tag`'s).
    rank: (list, sort = "new", by = null) => [...list].sort(sorter(sort, by)),
    // THE FILES of this person's own comments kept in their profile (`uploaded`: on people's items, their own too).
    saidFiles: async () => (await (await profileRoom(await me())).said()).filter(x => x.kind === "comment").flatMap(x => (x.files ?? []).map(ref => ({ ref, at: x.at }))),
    yoursWhole, room: roomOf, route, placeOf, homeIdOf, uploadPlace, setAudienceHere: listing(setAudienceHere), mayWriteOn: ctx.total("items.mayWriteOn", () => false, mayWriteOn), pageOf, linkOf, refOf, appOf, list: ctx.total("items.list", () => [], list), feed: ctx.total("items.feed", () => [], feed), front: ctx.total("items.front", () => [], front), get: ctx.total("items.get", () => null, get), setFiles: listing(setFiles), attach, attached: ctx.total("items.attached", () => [], attached), history, publicIn: ctx.total("items.publicIn", () => [], publicIn), inPlaces: ctx.total("items.inPlaces", () => [], inPlaces), following, thread: ctx.total("items.thread", () => [], threadShown), lookFor, vote, remove: async ref => { const out = await remove(ref); noteYours(ref, true); return out; }, boards: ctx.total("items.boards", () => [], boards), boardOf: ctx.total("items.boardOf", () => null, boardOf), spaceIdOf, publicSpaces: ctx.total("items.publicSpaces", () => [], publicSpaces), publicSpace: ctx.total("items.publicSpace", () => null, publicSpace), outsideOf: ctx.total("items.outsideOf", () => null, outsideOf), syncPublic, settleSaid, settleAll, refsAbout, signal, view, used, tagsOf, normalTags, isNsfw, nsfwShown, visible: (list, where = {}) => shownOf(list, where), onChange: f => changed.push(f) };
}
