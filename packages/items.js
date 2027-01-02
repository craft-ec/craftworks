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
//   await posts.settleLists()     // each of this person's public items has its list (`index.about`): made where not; more left?
//   await posts.syncPublic()      // this person's items on each board, public exactly while the board reads in public
//   await posts.boards()                             // the spaces this person is in: their boards
//   await posts.boardOf(ref | id)                    // the space a board post or board id is in (null: a profile's)
//   posts.onChange(fn)
// A post: { ref, id, by, title, body, board, at, edited, comments, score, mine, mayRemove }; a comment: the same
// without title and board, with `replies`.
// AN ITEM's PURE PARTS — what a list or a card asks at once, never a read: its tags, where its page is, its link, the
// item a text names. One implementation: `start` uses them, and an app's frame has the same (`frame`, FOUNDATION §3).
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
// (`site()`: this site's address, before its `#`.)
function pure(kinds, site) {
  const APP_OF = { video: "video", audio: "audio", image: "image", book: "book", note: "note", file: "drive", document: "drive", form: "form", wiki: "wiki", vote: "vote", doc: "docs", sheet: "sheets", slides: "slides", bundle: "bundle", request: "request", link: "bookmarks", template: "templates", website: "builder" };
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
  return { ...pure(await ctx.require("kinds"), () => ctx.site), spaceIdOf, tagsOf, normalTags, homeIdOf };
}

// AN ITEM's REFERENCE — the one builder: `<writer>/<id>` (its writer's DID or node, its id in their feed). (Not
// `refOf`: that reads a reference out of a link's text — the two shared one name in v399, and the link reader shadowed
// this inside `start`: every profile item's reference came out wrong, so Discover and the media feeds were empty.)
export const itemRef = (by, id) => `${by}/${id}`;

export async function start(ctx) {
  // What the parts share: each puts what it makes on `our`, and takes from it what the ones before it made.
  const our = {};
  const [roomsPart, countsPart, readPart, feedPart, yoursPart, frontPart, onePart, writePart, answersPart] = await Promise.all(["items-rooms", "items-counts", "items-read", "items-feed", "items-yours", "items-front", "items-one", "items-write", "items-answers"].map(n => ctx.require(n)));
  const [content, index, space, edge, moderators] = await Promise.all(["content", "index", "space", "edge", "moderators"].map(n => ctx.require(n)));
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
      // (Beside each other: each is a large save, and either can be slow.)
      await Promise.all([
        index.discoverPoint(domainOf(x.kind), x.at, { ref, kind: x.kind, at: x.at, ...where }).then(() => set.add(ref)),
        // (A person's own was put before the item was said: `submit`.)
        ref.startsWith("space:") && ctx.background("items: index.openPointers", index.openPointers(ref)),
      ]);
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
  moderators.onChange(fire); // (something confirmed, or undone: out of every list, or back in it)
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
  Object.assign(our, {
    spaceIdOf, tagsOf, normalTags, homeIdOf, itemRef, content, index, space, edge, Fault, TAIL, signals,
    kinds, dated, newer, TOP, ANY, kindsFor, domainOf, listPublic, fire, me, following, circle, followedSpaces, moderators,
  });
  await roomsPart(our);
  const { roomOf, roles, boards, boardOf, publicIn, boardRoom, profileSoon, profileRoom } = our;
  countsPart(our);
  const { sorter } = our;
  await readPart(our);
  const { boardPosts, roomItems, profilePosts, publicSpace, outsideOf, publicSpaces, pointedPosts } = our;
  feedPart(our);
  const { rule, shownOf, feed, list } = our;
  yoursPart(our);
  const { yoursWhole, noteYours } = our;
  frontPart(our);
  const { front } = our;
  onePart(our);
  const { get, route, placeOf, setAudienceHere, refsAbout } = our;
  writePart(our);
  const { settleSaid, settleAll, settleLists, uploadPlace, submit, remove, syncPublic, editItem, history, setFiles } = our;
  answersPart(our);
  const { thread, mayWriteOn, comment, signal, vote, view, used, attach, sinceItem, attached } = our;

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
  // joined there): whom this person hides, which content ratings they see, and — by the address — an app's Home, a person's posts,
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
  Object.assign(our, { audienceGroups });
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
    // WHAT THIS PERSON'S SETTINGS HIDE (`kinds.RATINGS`): `rule()` a check to keep, `covered(it)` one item: its rating, or null.
    // (One opened by itself: "removed" is known before it is shown, or a second has gone.)
    rule, covered: async it => (await moderators.soon(), (await rule())(it)),
    // WHAT A MODERATOR CONFIRMED of an item, for its page to say: { why, say, at, by }, or null.
    // (`whole`: once their word is read, however long that takes.)
    removal: async (ref, { whole = false } = {}) => (await moderators.soon(whole), moderators.hidden(ref)),
    yoursWhole, room: roomOf, route, placeOf, homeIdOf, uploadPlace, setAudienceHere: listing(setAudienceHere), mayWriteOn: ctx.total("items.mayWriteOn", () => false, mayWriteOn), pageOf, linkOf, refOf, appOf, list: ctx.total("items.list", () => [], list), feed: ctx.total("items.feed", () => [], feed), front: ctx.total("items.front", () => [], front), get: ctx.total("items.get", () => null, get), setFiles: listing(setFiles), attach, attached: ctx.total("items.attached", () => [], attached), history, publicIn: ctx.total("items.publicIn", () => [], publicIn), inPlaces: ctx.total("items.inPlaces", () => [], inPlaces), following, thread: ctx.total("items.thread", () => [], threadShown), lookFor, vote, remove: async ref => { const out = await remove(ref); noteYours(ref, true); return out; }, boards: ctx.total("items.boards", () => [], boards), boardOf: ctx.total("items.boardOf", () => null, boardOf), spaceIdOf, publicSpaces: ctx.total("items.publicSpaces", () => [], publicSpaces), publicSpace: ctx.total("items.publicSpace", () => null, publicSpace), outsideOf: ctx.total("items.outsideOf", () => null, outsideOf), syncPublic, settleSaid, settleAll, settleLists, refsAbout, signal, view, used, tagsOf, normalTags, visible: (list, where = {}) => shownOf(list, where), onChange: f => changed.push(f) };
}
