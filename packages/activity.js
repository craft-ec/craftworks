// ACTIVITY, a capability: what is NEW for this person — unread items per conversation and channel, and a NOTIFICATION
// (the shell's: the app, sandboxed, asks it) for a new message not on screen. READ MARKS are the account table `reads`
// (`<container id>` → { at }: the newest item read), so every device of the account agrees. No UI: pages show the
// counts; the room says what is on screen (read as it arrives, never notified).
//
//   const activity = await ctx.require("activity");
//   activity.unread(id)          // unread items in a container (a conversation, a channel)
//   activity.total("chat")       // how many of this person's own conversations (direct, group, River's) hold something unread
//   activity.of(serverId, kind?) // one space's: its channels with something unread, its board's new posts and comments
//                                // (kind "chat" | "board": only those)
//   activity.showing(container)  // on screen now: a container, or several (a board's two tables); null: nothing
// A space's BOARD is watched too (its members' and its public table): a new post or comment by someone else counts,
// and notifies ("sam posted in b/Makers#30fe18: …").
//   activity.onChange(fn)
//   activity.talks()             // WHERE PEOPLE TALK, each place watched here (`message-search`, a search): every conversation, channel
//                                // and River room — [{ id, name, where, with, space, spaceName, river, route, room, settled, open(id) }]
//   activity.recent()            // NOTIFICATIONS, newest first, READ ONES TOO: a conversation or channel (one entry, its
//                                // newest message), and each post or comment on a board — [{ key, where, count, at, by,
//                                // text, read, open() }]
//   activity.mentions()          // MENTIONS of this person (a message, a post, a comment): the same shape
//   `open()`                     // goes to the very item, and marks it read; gives a sentence when it cannot be opened
//   activity.markAllRead("recent" | "mentions")
//   activity.ready()             // every place looked at once: an empty list is known to be empty
// KEPT (owner 12-25: "always empty after the panel is closed. It should have some level of persistence"): the newest 50 of
// each list, 30 days, as rows of `reads` too (`n/<key>`, `m/<key>`) — shown at once after a reload, on every device, before
// the places they are from are read, and once a mention has scrolled out of the page its room holds.
const KEPT = { days: 30, most: 50 };
// A NOTIFICATION's TAG: freenet's page cuts it at 64 characters, less than an address here (12-25: a click opened a space
// whose id was cut short — nothing). So the tag names the ENTRY, and the entry knows its place.
const tagOf = key => `n:${key.slice(-60)}`;
// Kinds a space keeps beside its posts that are no news.
const QUIET = new Set(["system", "channel", "folder", "delegation"]);
export async function start(ctx) {
  const [space, storage, conversation, directory, roles, kinds, markdown, mute] = await Promise.all(["space", "storage", "conversation", "directory", "roles", "kinds", "markdown", "mute"].map(n => ctx.require(n)));
  const watched = new Map(); // container id → { container, kind, route, scope, marks, serverId, serverName, room, seen, settled }
  const alias = new Map(); // a restricted channel's id → its readers' group's container (where its messages are)
  const changed = [];
  const others = [];
  // What is read now, worked out once for each change (`now`), however many ask.
  let held = null;
  const fire = () => {
    held = null;
    atAddress();
    if (clicked) openTag(clicked.tag);
    keepSoon();
    for (const w of watched.values()) catchUp(w);
    changed.forEach(f => f());
  };
  const since = Date.now(); // what arrived before this page never notifies
  let me = null;
  let reads = null;
  let onScreen = new Set(); // container ids on screen now
  let shownAt = null; // the address they were shown at
  let looking = 0; // places being read for the first time
  let scanned = false;
  let lookedAt = null;
  const looked = new Promise(r => (lookedAt = r)); // every place looked at once on this page (upkeep's rounds come after)

  const parsed = v => {
    try {
      return JSON.parse(v ?? "null") ?? {};
    } catch {
      return {};
    }
  };
  // MUTED by this person (`mute`; a River room says it itself): still read and marked read here, but counted, listed and told nowhere.
  const muted = w => (w.place ? w.place.muted : mute.of(w) === "none");
  const news = (w, m) => !muted(w) && counts(w, m);
  const counts = (w, m) => !m.mine && m.by !== me?.id && !QUIET.has(m.kind) && (w.kind !== "board" || m.kind === "comment" || !!kinds.of(m.kind)) && (!coveredIn(w, m) || (coveredIn(w, m) !== "removed" && toMe(m)));
  // WHAT THIS PERSON's SETTINGS HIDE (`items.rule`) is no news — a post, and what is said under it — but where they are
  // named themselves: that is told, without its words (of one a moderator removed, nothing is). (Until the settings are read: Adult is hidden.)
  let covers = it => (kinds.ratingOf(it) === "adult" ? "adult" : null);
  ctx.background("activity: what is hidden", (async () => {
    const [items, prefs] = await Promise.all([ctx.require("items"), ctx.require("edge").then(e => e.prefs())]);
    const read = async () => ((covers = await items.rule()), fire());
    prefs.onChange(() => ctx.background("activity: what is hidden", read()));
    (await ctx.require("moderators")).onChange(fire);
    await read();
  })());
  mute.onChange(() => fire());
  const coveredIn = (w, m) => (w.kind !== "board" ? null : covers({ ...(m.kind === "comment" && m.in ? (w.room.list().find(x => x.id === m.in) ?? m) : m), ref: rootOf(w, m) }));
  const now = () => (held ??= work());
  // (A River room's: `river` keeps it, in `reads` too.)
  const readAt = id => watched.get(id)?.place?.readAt ?? (Number(now().rows.get(id)?.at) || 0);
  // Unread: newer than the read mark (a board's post or comment: nor opened by itself, `openedAt`), by someone else.
  const openedAt = key => { const r = now().rows.get(`n/${key}`); return r?.r ? r.at : 0; };
  const newIn = w => (w?.room && me ? now().lists.get(w).filter(m => m.at > readAt(w.container.id) && !(w.kind === "board" && openedAt(keyOf(w, m)) >= m.at)) : []);
  const unread = id => newIn(watched.get(alias.get(id) ?? id)).length;
  // (A public post is in both of its space's tables: counted once.)
  // ABOVE THE ROOMS (the Chat icon, a space's name) a conversation, channel or River room counts ONE, as in the bell; how
  // many messages is said beside the room (`unread`). (Owner 12-30.)
  const unreadOf = ws => new Set(ws.flatMap(w => (w.kind === "chat" ? (newIn(w).length ? [w.container.id] : []) : newIn(w).map(m => m.id)))).size;
  async function markRead(id) {
    const w = watched.get(id);
    if (!w?.room || !reads) return;
    const last = Math.max(0, ...w.room.list().map(m => m.at));
    if (last > readAt(id) && w.place) return river.markRead(w.place, last);
    if (last > readAt(id)) await ctx.background("activity: reads.put", reads.put(id, JSON.stringify({ at: last })));
  }
  const visible = () => document.visibilityState === "visible";

  const told_ = new Set(); // entries the browser was asked to show already
  const newest = new Map(); // a notification's tag → what it was about (its place says so if it is gone since)
  // `kind`: "messages", "mentions" or "posts" — each shown by the browser unless this person turned it off (Settings,
  // Notifications: `edge.prefs` "quiet", the kinds off). The bell and the badges here keep them all. And `mute`: what they chose for that place.
  async function notify(e, titleFor, kind) {
    if (told_.has(`${e.key}|${e.id}`)) return;
    told_.add(`${e.key}|${e.id}`);
    const quiet = await ctx.optional("activity: quiet", async () => (await (await ctx.require("edge")).prefs()).get("quiet"), () => null);
    if (quiet?.[kind]) return;
    // (The PLACE muted, or told of for mentions only.)
    await mute.ready();
    const mode = mute.of(e);
    if (mode === "none" || (mode === "mentions" && kind !== "mentions")) return;
    const title = titleFor(e.name ?? (await directory.name(e.by)));
    newest.set(tagOf(e.key), e);
    parent.postMessage({ __freenet_shell__: true, type: "notification", title, body: e.text, tag: tagOf(e.key) }, "*");
  }
  const titleIn = (w, m) => who =>
    w.kind === "board"
      ? `${who} ${m.kind === "comment" ? "commented" : "posted"} in b/${w.serverName}`
      : w.container.kind === "direct"
        ? w.place ? `${who}, ${w.place.where}` : who
        : w.serverId
          ? `${who} in #${w.container.name} · ${w.serverName}`
          : `${who} in ${w.container.name}`;
  const said = m => markdown.plain(String(m.title || m.body || "")).slice(0, 140);

  // What came since it was last looked at: told, or read where it is on screen.
  function arrived(w) {
    const { container } = w;
    for (const m of w.room.list()) {
      if (w.seen.has(m.id)) continue;
      w.seen.add(m.id);
      if (!counts(w, m) || m.at < since) continue;
      if (onScreen.has(container.id) && visible()) markRead(container.id);
      else if (!w.place?.muted && m.at > readAt(container.id) && m.tell !== false) ctx.background("activity: notify", notify(itemOf(w, m), titleIn(w, m), toMe(m) ? "mentions" : w.kind === "board" ? "posts" : "messages"));
    }
  }
  // RIVER's ROOMS (`river.places`): each, and each member's direct messages there, a place as any conversation is.
  let river = null;
  let asked = 0;
  async function rivers() {
    const n = ++asked;
    const places = me ? await river.places() : [];
    if (n !== asked) return;
    held = null;
    const ids = new Set(places.map(p => p.id));
    for (const [id, w] of watched) if (w.place && !ids.has(id)) watched.delete(id);
    for (const p of places) {
      const w = watched.get(p.id) ?? { container: { id: p.id }, kind: "chat", marks: [p.id], seen: new Set(), room: { list: () => w.place.list, hasMore: () => false } };
      Object.assign(w, { place: p, route: p.route, settled: p.known });
      Object.assign(w.container, { kind: p.kind, name: p.name });
      watched.set(p.id, w);
      if (onScreen.has(p.id) && visible()) markRead(p.id);
      arrived(w);
    }
    fire();
  }
  async function beginRivers() {
    if (!river) (river = await ctx.require("river")).onChange(() => ctx.background("activity: River rooms", rivers()));
    await rivers();
  }

  async function watch(container, kind, extra) {
    if (watched.has(container.id)) return;
    const w = { container, kind, marks: [container.id], ...extra, seen: new Set(), settled: false };
    watched.set(container.id, w);
    looking += 1;
    try {
      // Only the NEWEST page (phase 3, Reads): what is new is all this counts — never a whole history read at startup.
      // (The one room, `items.room` — the same object Chat draws: nothing read twice.)
      w.room = await (await ctx.require("items")).room(container);
    } catch (e) {
      watched.delete(container.id); // (looked at again with the next scan)
      throw e;
    } finally {
      looking -= 1;
    }
    held = null;
    if (onScreen.has(container.id) && visible()) markRead(container.id);
    ctx.background("activity: settled", Promise.resolve(w.room.settled).then(() => ((w.settled = true), fire())));
    w.room.onChange(() => (arrived(w), fire()));
    arrived(w);
    fire(); // (what came while this place was not watched yet is news too)
  }

  // AWAY A WHILE: more came since this person last read here than the newest page holds — the pages before it, back to
  // where they were (200 items more at most), so a mention among them is found. A place never opened: its newest page only.
  function catchUp(w) {
    const from = w.room && readAt(w.container.id);
    if (!from || w.catching || w.back >= 4 || !w.room.hasMore() || !(w.room.list()[0]?.at > from)) return;
    w.back = (w.back ?? 0) + 1;
    w.catching = true;
    ctx.background("activity: earlier", w.room.older(50).finally(() => ((w.catching = false), fire())));
  }

  // WHAT TO WATCH: this person's conversations, and every channel of their servers — looked at again every minute (a
  // conversation joined, a channel added).
  // A FEW SPACES AT ONCE (`AT_ONCE`), each few once the node is idle — BACKGROUND work: a page's own reads never wait
  // behind it. One slow to answer goes on by itself: it holds the next few for WAIT.show at most. (12-25, 20 spaces, each
  // answer 310 ms away: one space at a time, each after its own pause, the last one's unread was known after 149 s.)
  const AT_ONCE = 5;
  async function scan() {
    const node = await ctx.require("node");
    ctx.background("activity: readTold", readTold());
    // The space open first (moved to another: it goes to the front of the next pass).
    const all = await space.mine();
    const next = [...all.filter(s => s.id === ctx.space), ...all.filter(s => s.id !== ctx.space)];
    while (next.length) {
      await node.idle();
      await node.within(Promise.all(next.splice(0, AT_ONCE).map(sp => ctx.background("activity: scanOne", scanOne(sp, all)))), node.WAIT.show);
    }
    if (!scanned) ((scanned = true), lookedAt(), fire());
  }
  async function scanOne(sp, all) {
    if (sp.kind === "direct" || sp.kind === "group") ctx.background("activity: watch", watch(sp, "chat", { scope: sp.id, route: `#/chat/${sp.id}` }));
    else if (sp.kind === "server") {
      // Its BOARD (both tables), when it uses Board.
      const r = await roles.of(sp);
      await r?.settled; // (its apps are not known before: a board was found a minute late)
      if (r?.apps()?.includes("board")) {
        const both = [space.board(sp), space.board(sp, { pub: true })];
        const extra = { scope: sp.id, marks: both.map(b => b.id), serverId: sp.id, serverName: space.shown(sp), route: `#/s/${sp.id}/board` };
        for (const b of both) ctx.background("activity: watch", watch(b, "board", extra));
      }
      const chs = await ctx.optional("activity: conversation.channels", conversation.channels(sp), () => null);
      if (!chs) return;
      const add = () =>
        chs.list().forEach(c => {
          // (A channel only some may read: its messages are its readers' group's — `groups`, as Chat opens it.)
          const cid = c.id.split("/").pop();
          const g = c.item?.meta?.group ?? null;
          const gsp = g ? all.find(s => s.id === g) : null;
          if (g && !gsp) return;
          const at = gsp ? space.channel(gsp, cid, c.name) : c;
          if (gsp) alias.set(c.id, at.id);
          ctx.background("activity: watch", watch(at, "chat", { scope: sp.id, serverId: sp.id, serverName: sp.name, route: `#/s/${sp.id}/chat/${cid}` }));
        });
      if (!chs.watched) {
        chs.watched = true;
        chs.onChange(add);
      }
      add();
    }
  }

  // Started once someone is logged in (and again for whoever logs in next).
  // LIGHT OR DARK, as whoever is logged in chose (Settings, Appearance: `edge.prefs` "look"), on the page's root, where
  // `theme` and each app's frame read it; nobody, or no choice: as the device is.
  let looks = null;
  async function look() {
    const show = v => (["light", "dark"].includes(v) ? (document.documentElement.dataset.look = v) : delete document.documentElement.dataset.look);
    if (!me) return show(null);
    const prefs = await (await ctx.require("edge")).prefs();
    // (And whether the trace has its button in the bar: Settings, For developers.)
    const read = () => looks === prefs && (show(prefs.get("look")), (document.documentElement.dataset.trace = prefs.get("trace") === "off" ? "off" : "on"));
    if (looks !== prefs) (looks = prefs).onChange(read);
    read();
  }
  async function begin() {
    me = await space.account.strict();
    ctx.background("activity: look", look());
    watched.clear();
    alias.clear();
    told = [];
    checked.clear();
    reads = null;
    scanned = false;
    if (!me) return fire();
    reads = await storage.table("reads");
    reads.onChange(fire);
    fire(); // (what was kept, at once)
    offer();
    ctx.background("activity: River rooms", beginRivers());
    await scan();
    // (Answers to this person's reports, last of the background: it puts itself in the bell.)
    ctx.background("activity: report-desk", ctx.require("report-desk"));
    // (And what came of content they reported, or of theirs; for a moderator, what waits.)
    ctx.background("activity: moderation-desk", ctx.require("moderation-desk"));
    // (And that something they asked for is here.)
    ctx.background("activity: requests", ctx.require("requests"));
    // (And that somebody asks to join a space of theirs.)
    ctx.background("activity: join-asks", ctx.require("join-asks"));
  }
  // NOTIFICATIONS OFFERED, once: the shell asks the person, in a bar of its own over the foot of the page — where the
  // dock is (12-30: the app browser's button could not be pressed until it was answered). The page moves up while it is
  // there (`cw-asked`, theme). The shell says nothing when it shows the bar, "default" when asked again while it is there,
  // and how it went once it is answered: so asked twice, and a "default" at once is a bar on the screen. (A node that
  // answers nothing moves nothing.)
  let offeredAt = 0;
  const barThere = on => document.documentElement.classList.toggle("cw-asked", on);
  function offer() {
    offeredAt = performance.now();
    for (let i = 0; i < 2; i++) parent.postMessage({ __freenet_shell__: true, type: "notification_enable_prompt" }, "*");
  }
  addEventListener("message", e => {
    const d = e.data;
    if (e.source === parent && d?.__freenet_shell__ && d.type === "notification_status") barThere(d.status === "default" && performance.now() - offeredAt < 1000);
  });
  // A NOTIFICATION CLICKED: its entry opened — once it is known here (a page loaded again reads what it kept first).
  // (An address as a tag: shown by the build before, whole only where it was short.)
  let clicked = null;
  function openTag(tag) {
    const { recent, mentions } = now();
    const e = [...recent, ...mentions].find(x => tagOf(x.key) === tag || (tag.startsWith("#/") && x.route?.startsWith(tag))) ?? newest.get(tag);
    if (e) ((clicked = null), ctx.background("activity: open", open(e, newest.get(tag)?.id)));
    else if (!clicked) {
      const mine = (clicked = { tag });
      setTimeout(() => clicked === mine && (clicked = null), 60000);
    }
  }
  addEventListener("message", e => {
    const d = e.data;
    if (d?.__freenet_shell__ && d.type === "notification_click" && typeof d.tag === "string") ((clicked = null), openTag(d.tag));
  });
  // Back in view: what is on screen is read.
  document.addEventListener("visibilitychange", () => (visible() ? (onScreen.forEach(id => markRead(id)), atAddress()) : keepNow()));
  // Another page: nothing on screen until it says what it shows.
  // (One already there may have said so before this is heard: all it needs was in the page.)
  addEventListener("hashchange", () => (shownAt !== location.hash && (onScreen = new Set()), atAddress()));

  // WHERE a place is, in words (as a notification names it).
  const whereOf = w =>
    w.place ? w.place.where : w.kind === "board" ? `b/${w.serverName}` : w.serverId ? `#${w.container.name} · ${w.serverName}` : w.container.kind === "direct" ? "a direct message" : w.container.name;
  const MENTIONS = "~mentions"; // the reads row: when this person last looked at their mentions
  const mentionOf = text => {
    if (!me) return false;
    const t = String(text ?? "");
    return t.includes(`(person:${me.id})`) || new RegExp(`@[^\\s@#]*#${me.id.replace(/^did:craftec:/, "").slice(0, 6)}(?![1-9A-HJ-NP-Za-km-z])`).test(t);
  };
  // (A message of River says it itself: a mention, or an answer to one's own.)
  const toMe = m => m.toMe ?? mentionOf(m.body);
  // AN ENTRY's KEY: a conversation's its container; a board's post its reference, and the COMMENTS on a post one entry
  // (a long thread is one line, never forty).
  const refOf = (w, m) => `space:${w.serverId}/${m.id}`;
  const rootOf = (w, m) => `space:${w.serverId}/${m.kind === "comment" && m.in ? m.in : m.id}`;
  const keyOf = (w, m) => (w.kind !== "board" ? w.container.id : m.kind === "comment" ? `${rootOf(w, m)}|c` : refOf(w, m));
  const itemOf = (w, m) => {
    const root = rootOf(w, m);
    const post = w.kind === "board" ? w.room.list().find(x => root.endsWith(`/${x.id}`)) : null;
    const hides = coveredIn(w, m);
    const at = w.kind === "board" ? { ref: refOf(w, m), root, kind: post?.kind, on: m.kind === "comment" && !hides ? markdown.plain(post?.title ?? "").slice(0, 60) : "" } : {};
    return { key: keyOf(w, m), id: m.id, at: m.at, by: m.by, ...(m.name ? { name: m.name } : {}), text: hides ? `${kinds.RATINGS[hides].name} content, hidden by your settings` : said(m), where: whereOf(w), route: w.route, scope: w.scope, marks: w.marks, ...at };
  };
  // EVERYTHING READ NOW: the rows of `reads`, each place's news, and the two lists.
  function work() {
    const rows = new Map((reads?.rows() ?? []).filter(r => r.value).map(r => [r.key, parsed(r.value)]));
    const lists = new Map([...watched.values()].filter(w => w.room).map(w => [w, w.room.list().filter(m => news(w, m))]));
    held = { rows, lists, recent: [], mentions: [] };
    if (!me) return held;
    const old = Date.now() - KEPT.days * 86400000;
    const mark = marks => Math.max(0, ...(marks ?? []).map(readAt));
    const recent = new Map();
    const mentions = new Map();
    for (const [w, list] of lists) {
      const fresh = new Set(newIn(w).map(m => m.id));
      const by = new Map(); // key → its items, oldest first
      for (const m of list) by.has(keyOf(w, m)) ? by.get(keyOf(w, m)).push(m) : by.set(keyOf(w, m), [m]);
      for (const [key, ms] of by) {
        const new_ = ms.filter(m => fresh.has(m.id));
        const last = ms.at(-1);
        if (!new_.length && last.at <= old) continue;
        // (Opened at the first new one.)
        const { id, ref } = itemOf(w, new_[0] ?? last);
        recent.set(key, { ...itemOf(w, last), id, ref, count: new_.length });
      }
      for (const m of list) {
        if (!toMe(m)) continue;
        const key = w.kind === "board" ? refOf(w, m) : `${w.container.id}/${m.id}`;
        mentions.set(key, { ...itemOf(w, m), key });
      }
    }
    for (const t of told) if (!mentions.has(t.key) && mute.of(t) !== "none") mentions.set(t.key, t);
    // KEPT: what no place read here gives now — not yet read, or no longer among its newest. One its place says is gone
    // (deleted, hidden) is not shown from what was kept.
    // (Not shown, never forgotten: a place still filling in may hold it yet.)
    const gone = e => {
      const ws = (e.marks ?? []).map(id => watched.get(id));
      const held_ = ws.flatMap(w => w?.room?.list() ?? []);
      return ws.length > 0 && ws.every(w => w?.settled) && held_.length > 0 && !held_.some(m => m.id === e.id) && ws.every(w => !w.room.hasMore() || e.at >= (w.room.list()[0]?.at ?? 0));
    };
    // (A River room taken out, or muted, or a message gone from it: not shown from what was kept either.)
    const notRiver = e => {
      if (!e.marks?.[0]?.startsWith("river:")) return false;
      const w = watched.get(e.marks[0]);
      return !w || w.place.muted || (w.settled && !lists.get(w).some(m => m.id === e.id));
    };
    for (const [key, e] of rows) {
      const into = key.startsWith("n/") ? recent : key.startsWith("m/") ? mentions : null;
      if (into && e.at > old && !into.has(key.slice(2)) && !gone(e) && !notRiver(e) && mute.of(e) !== "none") into.set(key.slice(2), { ...e, key: key.slice(2) });
    }
    const list = (of, isRead) =>
      [...of.values()].sort((a, b) => b.at - a.at).slice(0, KEPT.most).map(e => {
        const read = isRead(e);
        return { ...e, read, count: read ? 0 : (e.count ?? 1) };
      });
    held.recent = list(recent, e => (e.count === undefined ? e.at <= mark(e.marks) || !!e.r : !e.count));
    held.mentions = list(mentions, e => e.at <= readAt(MENTIONS) || (!e.ref && e.at <= mark(e.marks)) || !!rows.get(`m/${e.key}`)?.r);
    return held;
  }
  // KEPT as rows: an entry new or newer than its row; one too old, or past the most kept, taken out. A minute apart at
  // most (a busy channel is one row a minute, never one a message), and as the page goes out of view.
  const rowOf = ({ key, read, count, r, ...e }) => JSON.stringify({ ...e, ...(r ? { r } : {}) });
  let keepT = null;
  let keptAt = 0;
  const keepSoon = () => {
    if (!reads || !me) return;
    // (A mention at once: there are few, and a busy channel leaves it behind.)
    const { rows, mentions } = now();
    const soon = mentions.some(e => !rows.has(`m/${e.key}`)) && !looking && scanned;
    if (soon && !keepT?.soon) (clearTimeout(keepT?.t), (keepT = { soon, t: setTimeout(keepNow, 500) }));
    else if (!keepT) keepT = { t: setTimeout(keepNow, Math.max(5000, keptAt + 60000 - Date.now())) };
  };
  function keepNow() {
    clearTimeout(keepT?.t);
    keepT = null;
    if (!reads || !me || looking || !scanned) return; // (told again as the places are read)
    const { rows, recent, mentions } = now();
    const out = [];
    for (const [pre, list] of [["n/", recent], ["m/", mentions]]) {
      const keys = new Set(list.map(e => pre + e.key));
      const oldest = list.length < KEPT.most ? Date.now() - KEPT.days * 86400000 : list.at(-1).at;
      for (const e of list) if (!((rows.get(pre + e.key)?.at ?? 0) >= e.at)) out.push([pre + e.key, rowOf(e)]);
      for (const [k, e] of rows) if (k.startsWith(pre) && !keys.has(k) && e.at < oldest) out.push([k, null]);
    }
    if (!out.length) return;
    keptAt = Date.now();
    ctx.background("activity: kept", reads.putRows(out, false));
  }
  // OPENED BY ITSELF: marked in its row, on every device.
  const marking = new Set();
  function markOpened(pre, es) {
    const rows = es.filter(e => !e.read && !marking.has(pre + e.key + e.at)).map(e => (marking.add(pre + e.key + e.at), [pre + e.key, rowOf({ ...e, r: 1 })]));
    if (rows.length && reads) ctx.background("activity: opened", reads.putRows(rows, false));
  }
  // THE ITEM's PAGE on screen, however it was come to: what is new on it (it, its comments) is read.
  function atAddress() {
    const ref = reads && visible() ? /\/p\/([^?]+)/.exec(location.hash)?.[1] : null;
    if (!ref) return;
    const root = decodeURIComponent(ref);
    markOpened("n/", now().recent.filter(e => e.root === root));
    markOpened("m/", now().mentions.filter(e => e.root === root));
  }
  async function markAllRead(of) {
    const { recent, mentions } = now();
    if (!reads) return;
    const last = new Map();
    const at = (id, t) => t > Math.max(readAt(id), last.get(id) ?? 0) && last.set(id, t);
    if (of === "mentions") for (const e of mentions) at(MENTIONS, e.at);
    else for (const e of recent) if (!e.read) for (const id of e.marks ?? []) at(id, e.at);
    for (const [id, t] of last) if (watched.get(id)?.place) last.delete(id), river.markRead(watched.get(id).place, t, true);
    if (last.size) await reads.putRows([...last].map(([id, t]) => [id, JSON.stringify({ at: t })]), false);
  }
  // THE VERY ITEM, opened: a post (a comment: its post's page, at it), or a message in its room. Where it cannot be, a
  // sentence that says so. `id`: the message to show (the first new one, else its entry's).
  const go = to => (location.hash === to ? dispatchEvent(new HashChangeEvent("hashchange")) : (location.hash = to));
  async function open(e, id = e.id) {
    if (e.ref) {
      const items = await ctx.require("items");
      if (e.ref !== e.root) items.lookFor(e.ref);
      const kind = e.kind ?? (await (await ctx.require("node")).within(ctx.optional("activity: its kind", items.get(e.root), () => null), 4000, null))?.kind ?? "post";
      for (const pre of ["n/", "m/"]) markOpened(pre, now()[pre === "n/" ? "recent" : "mentions"].filter(x => x.key === e.key));
      go(items.pageOf(e.root, kind));
      return null;
    }
    const mine = await ctx.optional("activity: spaces", space.mine.strict(), () => null);
    if (mine && e.scope && !mine.some(s => s.id === e.scope)) return e.route.startsWith("#/chat/") ? "You are no longer in this conversation." : "You are no longer in this space.";
    // (Its channel gone from its space's list, once every member's was read: Chat would open another one instead.)
    const cid = /^#\/s\/[^/]+\/chat\/([^/?]+)/.exec(e.route)?.[1];
    const sp = cid && mine?.find(s => s.id === e.scope);
    const chs = sp ? await ctx.optional("activity: conversation.channels", conversation.channels(sp), () => null) : null;
    if (chs?.done && !chs.list().some(c => c.id.endsWith(`/${cid}`))) return "This channel was removed, or is no longer open to you.";
    if (scanned && !looking && !(e.marks ?? []).some(c => watched.has(c))) return "This channel was removed, or is no longer open to you.";
    (await ctx.require("room")).focus(id, e.marks[0]);
    go(e.route);
    return null;
  }
  // The MENTION NOTICES in this person's inbox (read with every scan).
  // A notice is anyone's to send: each is CHECKED once against its item — read as this person may — kept only where the
  // item (or a comment on it) is there, by who the notice names, and mentions this person; its text then the item's.
  let told = [];
  const checked = new Map(); // `${ref}|${from}|${at}` → how many times it was looked for, or true once answered
  async function readTold() {
    const [index, items] = await Promise.all([ctx.require("index"), ctx.require("items")]);
    const got = (await index.inbox()).filter(x => x?.kind === "mention" && typeof x.ref === "string" && typeof x.from === "string" && x.from !== me?.id && Number(x.at));
    const kept = new Set([...now().rows].filter(([k]) => k.startsWith("m/")).map(([, e]) => e.q));
    let changedHere = false;
    for (const x of got) {
      const q = `${x.ref}|${x.from}|${x.at}`;
      const tries = checked.get(q) ?? 0;
      if (tries === true || tries >= 5 || kept.has(q)) continue;
      const it = await items.get(x.ref);
      const thread = it ? await items.thread(x.ref) : [];
      const flat = cs => (cs ?? []).flatMap(c => [c, ...flat(c.replies)]);
      const m = [it, ...flat(thread)].filter(Boolean).find(y => y.by === x.from && mentionOf(y.body));
      // (Its item still on its way — the notice often lands first —: looked for again with the next scans.)
      checked.set(q, m ? true : tries + 1);
      if (!m) continue;
      const ref = m.ref ?? x.ref;
      const e = { key: ref, id: m.id ?? ref, ref, root: x.ref, kind: it.kind, q, at: m.at ?? x.at, by: x.from, text: said(m), where: x.ref.startsWith("space:") ? "a space's post" : ref === x.ref ? "a post" : "a comment" };
      told = [...told.filter(t => t.key !== ref), e];
      if (e.at >= since) ctx.background("activity: notify", notify(e, who => `${who} mentioned you`, "mentions"));
      changedHere = true;
    }
    if (changedHere) fire();
  }
  begin().catch(e => ctx.log("activity", { what: e?.message ?? String(e) }));
  addEventListener("craftworks:auth", () => ctx.background("activity: begin", begin()));
  // Unread scanned every minute while someone is logged in (a JOB: paused for a guest).
  (await ctx.require("lifecycle")).job("activity", { every: 60000, delay: 60000, needs: () => !!me || "nobody is logged in", run: () => scan() });
  const shown = e => ({ ...e, open: () => open(e) });
  return {
    // A SOURCE of its own (`report-desk`: an answer to a report): `f()` → [{ id, where, count, at, by, text, route }],
    // what is unread there now; `fire` told when it may read otherwise. (Read, it is kept there, not here: opening it is
    // what reads it, so `markAllRead` leaves it — `apart`.)
    also: f => (others.push(f), fire),
    recent: () => {
      const more = others.flatMap(f => f()).map(({ id, route, ...x }) => ({ ...x, key: id, read: false, apart: true, open: async () => (go(route), null) }));
      return [...more, ...now().recent.map(shown)].sort((a, b) => b.at - a.at);
    },
    mentions: () => now().mentions.map(shown),
    markAllRead,
    looked: () => looked,
    // THE FILES THIS PERSON SENT, in the messages and comments held here (`uploaded`): [{ ref, at, app, space }].
    sent: () => [...watched.values()].flatMap(w => (w.room?.list() ?? []).filter(m => m.by === me?.id && m.files?.length && (w.kind === "chat" || m.kind === "comment")).flatMap(m => m.files.map(ref => ({ ref, at: m.at, app: m.kind === "comment" ? "comment" : w.kind, space: w.scope ?? null })))),
    ready: () => !me || (scanned && !looking),
    unread,
    talks: () => [...watched.values()].filter(w => w.kind === "chat" && w.room).map(w => ({ id: w.container.id, name: w.container.name, where: whereOf(w), with: w.place ? null : (w.container.with ?? null), space: w.serverId ?? null, spaceName: w.serverName ?? null, river: !!w.place, route: w.route, room: w.room, settled: !!w.settled, open: id => open({ id, scope: w.scope, route: w.route, marks: w.marks }) })),
    // PERSONAL only (direct and group conversations): a space's channels count in that space (`of`), never here.
    total: kind => unreadOf([...watched.values()].filter(w => w.kind === kind && !w.serverId)),
    of: (serverId, kind = null) => unreadOf([...watched.values()].filter(w => w.serverId === serverId && (!kind || w.kind === kind))),
    showing(container) {
      const list = Array.isArray(container) ? container : container ? [container] : [];
      onScreen = new Set(list.map(c => c.id));
      shownAt = location.hash;
      if (visible()) for (const id of onScreen) markRead(id);
    },
    onChange: f => changed.push(f),
  };
}
