// TASKS, a capability: what is being done for this person in the background, IN WORDS — a save, a message on its way, a
// delete, the account's recovery (the `lifecycle`'s processes), an upload, a video's versions — each with where, and
// whether it is under way, done or FAILED. The one list the header shows beside notifications and mentions (owner 12-24:
// "status bubble that show saving, etc is obstructive. and most of the time, user don't know what it is saving").
// No UI. Only what the person did: a table they never see (read marks, drafts, keys, the network's records) is not named.
//
//   const tasks = await ctx.require("tasks");
//   await tasks.list()     // [{ id, s: "doing" | "done" | "failed", what, where, why, at }] failed first, then newest
//                          // …and for whoever opens one: steps [{ what, at }], said (a failure's own words), log (its lines in the trace), again()
//   tasks.onChange(fn)     // when it may read otherwise
//   tasks.putAway(id)      // a failure read: off the list (else it stays until the same thing is saved)
//   // A PAGE'S OWN long work (a publish): one row, said by the page. The same id again replaces it (a retry).
//   const t = tasks.add({ id, what, where, href, title, covers })   // covers: rows it stands for ("up|name|size", "video|ref");
//   t.update({ what, where, p, step })  t.done({ what, where, href })      // (`what`: in words for it DONE); title: the saves of an item so titled are its own
//   t.fail(why, { what, retry })  t.drop()
const SPACE = /^x([0-9a-f]{12})-(?:pub-)?(.+)$/;
// The account's own tables a person knows by what they hold (a space's: `ITS`).
const OWN = { card: "your card", people: "the people you follow and your friends", tags: "your labels", installed: "your apps", spaces: "your list of spaces", blog: "your blog's front page", tokens: "your tokens", appdata: "an app's data", asks: "your request to join", spacemail: "a space's mail" };
// SAVED WHOLE BY ITS ONE ROW: a save of it refused can be made again by itself. (Any other — a post, a message, a member
// let in — is one step of more: only the page that asked can go on with the rest.)
const WHOLE = new Set(["card", "people", "tags", "installed", "blog", "channels"]);
// (`about`, the copy of a space's own row each member's page keeps in it, is the page's: never named. The About a person
// writes is an act.)
const ITS = { acts: "this space's settings", channels: "this space's channels" };
// (An act that is not a setting; null: the delete says it.)
const ACTS = { invite: "an invite", "revoke-invite": "an invite taken back", added: "a new member", admitted: "a new member", join: "that you joined", leave: "that you left", assign: "a member's role", role: "a role", hide: null, unban: "someone let back in", reject: "an answer to a request" };
const SIGNALS = { vote: "your vote", save: "an item on your Saved page", share: "your share of an item", react: "your reaction", tag: "your tag" };

// WHAT A SAVE IS, from its table and rows: { verb: "save" | "send", noun, item? } or null (nothing a person would name).
// `signalOf(emoji)`: the signal's id; `labelOf(kind)`: the kind's name, or null.
const quoted = r => {
  const t = String(r.title || r.text || "").replace(/\s+/g, " ").trim();
  return t ? ` “${t.length > 48 ? `${t.slice(0, 47).trimEnd()}…` : t}”` : "";
};
const upper = s => String(s ?? "").replace(/^./, c => c.toUpperCase());
const lower = label => (/^[A-Z]{2}/.test(label) ? label : label[0].toLowerCase() + label.slice(1));
export function nounOf(table, rows, { signalOf, labelOf }) {
  const [, , own = null] = SPACE.exec(table) ?? [];
  const base = own ?? table;
  if (/^doc-/.test(base)) return { verb: "save", noun: "your changes", item: base.slice(4) };
  for (const r of rows) {
    if (r.kind === "message") return { verb: "send", noun: `your message${quoted(r)}` };
    if (r.kind === "comment") return { verb: "save", noun: `your comment${quoted(r)}` };
    // (A view, a time, the data a file took: counted, never said.)
    if (r.kind === "reaction") return SIGNALS[signalOf(r.emoji)] ? { verb: "save", noun: SIGNALS[signalOf(r.emoji)] } : null;
    // (Of the account's own tables only these two hold its items: another keeps copies — what was opened, what is kept.)
    const label = r.kind && (own !== null || base === "journal" || base === "posts") && labelOf(r.kind);
    if (label) return { verb: "save", noun: `your ${lower(label)}${quoted(r)}` };
    if (r.act in ACTS) return ACTS[r.act] && { verb: "save", noun: ACTS[r.act] };
    if (own === null && base === "mailbox" && !r.gone && /^sent\//.test(r.key)) return { verb: "send", noun: `your mail${quoted(r)}` };
    if (own === null && base === "pins") return { verb: "save", noun: /^pref:/.test(r.key) ? "your preferences" : "your pins" };
    if (own === null && base === "files" && /^u\//.test(r.key) && !r.gone) return { verb: "save", noun: `your file${quoted(r)}` };
  }
  const noun = own === null ? OWN[base] : (ITS[base] ?? null);
  return noun ? { verb: "save", noun, whole: WHOLE.has(base) } : null;
}
// A DELETE in words, as it stands (`s`): `what` it is of ("item", "space", "device") and what was told of it (`about`).
export function deleteOf(s, what, about, { labelOf }) {
  const label = about?.kind && (labelOf(about.kind) ?? (["message", "comment"].includes(about.kind) ? about.kind : null));
  if (what === "space") return `${{ doing: "Removing", done: "Removed", failed: "Not removed:" }[s]} ${about?.title ? `the space${quoted(about)}` : "a space"} from your list`;
  if (what === "device") return `${{ doing: "Removing", done: "Removed", failed: "Not removed:" }[s]} a device from your account`;
  return `${{ doing: "Deleting", done: "Deleted", failed: "Not deleted:" }[s]} ${label ? `the ${lower(label)}` : "an item"}${quoted(about ?? {})}`;
}
const SAID = { save: { doing: "Saving", done: "Saved", failed: "Not saved:" }, send: { doing: "Sending", done: "Sent", failed: "Not sent:" } };

export async function start(ctx) {
  const [life, signals, kinds, space, awake] = await Promise.all(["lifecycle", "signals", "kinds", "space", "awake"].map(n => ctx.require(n)));
  const changed = [];
  let timer = null;
  const fire = () => changed.forEach(f => f());
  const names = { signalOf: e => signals.byMark(e)?.id ?? null, labelOf: k => kinds.of(k)?.label ?? null };

  // THE LIST IS SAID WHILE THE NODE IS SILENT (12-25: a node that stopped answering held it at its last drawing — just when
  // it is looked at): what is asked of the node for it is waited for a second, then taken as last known, and the list
  // said again once it answers.
  const known = new Map();
  const soon = (key, asked, none) => {
    let late = false;
    const got = ctx.optional(`tasks: ${key}`, asked.then(v => (known.set(key, v), late && fire(), v)), () => known.get(key) ?? none);
    return Promise.race([got, new Promise(r => setTimeout(() => ((late = true), r(known.get(key) ?? none)), 1000))]);
  };
  const mine = () => soon("spaces", space.mine(), []);
  // WHERE: the space by its name; a person's own, whether others see it.
  const PUBLIC = new Set(["posts", "card", "blog"]);
  async function whereOf(table) {
    const [, start] = SPACE.exec(table) ?? [];
    if (table === "mailbox") return "In Mail";
    if (!start) return PUBLIC.has(table) ? "On your public page" : "In your account";
    const sp = (await mine()).find(s => s.id.startsWith(start));
    if (sp?.kind === "direct") return "In a private conversation";
    return sp ? `In ${sp.group ? sp.name : space.shown(sp)}` : "In a space";
  }
  // An open document's title (its table names it by its id), read once.
  const titles = new Map();
  const titleOf = async (table, id) => {
    const [, start] = SPACE.exec(table) ?? [];
    return ctx.cache(titles, id, async () => {
      const at = start ? (await space.mine()).find(s => s.id.startsWith(start))?.id : (await space.account())?.id;
      const it = at ? await (await ctx.require("items")).get(`${start ? "space:" : ""}${at}/${id}`) : null;
      return it?.title || null;
    });
  };
  // ONE PROCESS as it is said, or null (nothing a person would name).
  async function told(p) {
    const base = { ids: [p.id], s: p.s, at: p.at, why: upper(p.why) || null, href: p.href, steps: p.steps ?? [], log: { from: p.began ?? p.at, to: p.s === "doing" ? null : p.at, find: p.machine === "save" ? p.detail.what : null } };
    if (p.machine === "delete") {
      const { space: at, pub, why } = p.about ?? {};
      const where = p.detail.what !== "item" || !p.about?.kind ? "" : await whereOf(at ? `x${at.slice(0, 12)}-posts` : pub ? "posts" : "journal");
      return { ...base, why: p.s === "failed" ? upper(why || p.why) || null : null, what: deleteOf(p.s, p.detail.what, p.about, names), where };
    }
    if (p.machine !== "save") return { ...base, what: p.text.replace(/…$/, ""), where: "" };
    const rows = p.detail.rows ?? [];
    const n = nounOf(p.detail.what, rows, names);
    if (!n) return null;
    const title = n.item ? await soon(`title ${n.item}`, ctx.optional("tasks: a title", titleOf(p.detail.what, n.item), () => null), null) : null;
    // (The store's own words name its table first; the row says what it is.)
    const why = upper((p.why ?? "").replace(`${p.detail.what}: `, "")) || null;
    // (What the store said, without its table's name; offered again only where the save is the whole of what was asked.)
    const said = upper((p.said ?? "").replaceAll(`${p.detail.what}: `, "").replace(/^not saved( —|,|:)? */, "")) || null;
    return { ...base, why, said, again: p.s === "failed" && n.whole && p.about?.again ? p.about.again : null, what: `${SAID[n.verb][p.s]} ${n.noun}${title ? ` to “${title}”` : ""}`, noun: `${n.verb}|${n.noun}|${n.item ?? ""}`, where: await whereOf(p.detail.what), keys: rows.map(r => `${p.detail.what}|${r.key}`), item: n.item, titles: rows.map(r => r.title).filter(Boolean) };
  }
  // The person's own saves and the rest of the page's processes: one line for the same thing in the same place (a post is
  // written to two tables of its space; a document at every pause in typing), as its NEWEST stands — but what failed stays
  // failed until that very row is saved, or the same thing said again went through (never a document's change: each is
  // its own).
  async function processes() {
    const now = Date.now();
    const all = life.procs();
    const early = all.filter(p => p.s === "doing" && now - p.at < p.after);
    clearTimeout(timer);
    if (early.length) timer = setTimeout(fire, Math.max(50, Math.min(...early.map(p => p.at + p.after - now)) + 10));
    const said = (await Promise.all(all.filter(p => !early.includes(p)).map(told))).filter(Boolean);
    const lines = new Map();
    for (const x of said) {
      const id = `${x.noun ?? x.ids[0]}|${x.where}`;
      if (x.s === "failed") {
        const mended = said.some(y => y.s === "done" && y.at >= x.at && ((!x.item && y.noun && y.noun === x.noun && y.where === x.where) || y.keys?.some(k => x.keys?.includes(k))));
        if (mended) continue;
        const f = lines.get(`${id}|failed`);
        lines.set(`${id}|failed`, { ...x, id: `${id}|failed`, ids: [...(f?.ids ?? []), ...x.ids] });
      } else {
        const was = lines.get(id);
        const under = [was, x].find(y => y?.s === "doing");
        lines.set(id, { ...(under ?? x), id });
      }
    }
    return [...lines.values()];
  }
  // UPLOADS not finished and VIDEOS with versions still to make (this account's, from any page or device).
  let followed = false;
  // (A queue says its stage alone: the steps are what this page saw it at.)
  const stages = new Map();
  const seenAt = (id, what) => {
    const x = stages.get(id) ?? [];
    if (x.at(-1)?.what !== what) x.push({ what, at: Date.now() });
    stages.set(id, x);
    return { steps: x, log: { from: x[0].at, to: null, find: null } };
  };
  const pct = p => `${Math.round((p || 0) * 100)}%`;
  async function queued() {
    if (!followed || !(await ctx.require("auth")).current()) return [];
    const [files, studio, publishing, theme] = await Promise.all(["files", "video-studio", "publishing", "theme"].map(n => ctx.require(n)));
    const drafts = await soon("drafts", ctx.optional("tasks: drafts", publishing.drafts(), () => []), []);
    const [ups, vids] = await Promise.all([soon("uploads", ctx.optional("tasks: files.uploads", files.uploads(), () => []), []), soon("videos", ctx.optional("tasks: studio.queue", studio.queue(), () => []), [])]);
    return [
      // (A draft never begun is no task: nothing is under way for it.)
      ...drafts.filter(d => d.begun).map(d => ({
        id: `draft|${d.id}`,
        s: "doing",
        at: d.at,
        what: `Upload not finished: “${d.title}”`,
        where: `${theme.sentOf(d.sent * d.size, d.size)} sent · ${pct(d.sent)} · open it to go on`,
        href: d.replace ? d.page : `#/studio/up/${d.domain}/draft/${d.id}`,
        ...seenAt(`draft|${d.id}`, "Sending the file in pieces"),
      })),
      ...ups.filter(u => !u.draft).map(u => ({ id: `up|${u.name}|${u.size}`, s: "doing", at: u.at ?? 0, what: `Uploading “${u.name}”`, where: `${theme.sentOf(u.done * u.size, u.size)} · ${pct(u.done)} · if it stopped, pick the file again to go on`, ...seenAt(`up|${u.name}|${u.size}`, "Sending the file in pieces") })),
      ...vids.map(v => ({
        id: `video|${v.ref}`,
        s: "doing",
        at: 0,
        what: v.stopped ? `Higher quality not added yet: “${v.title}”` : `Adding higher quality to “${v.title}”`,
        where: `${v.done} of ${v.of} versions${v.stopped ? " · open it and choose the same file again to go on" : ` · ${v.stage}${v.size ? ` · ${theme.sentOf(v.sent, v.size)}` : ""}${v.p ? ` · ${pct(v.p)}` : ""} · keep this page open`}`,
        href: v.stopped ? `#/studio/e/${encodeURIComponent(v.ref)}` : `#/video/p/${v.ref}`,
        ...seenAt(`video|${v.ref}`, upper(v.stage)),
      })),
    ];
  }
  const RANK = { failed: 0, doing: 1, done: 2 };
  // THE PAGES' OWN (`add`): in memory, the finished ones the newest 20.
  const own = new Map();
  function add({ id, what, where = "", href = globalThis.location?.hash ?? "", title = null, covers = [] }) {
    const key = `own|${id}`;
    const me = {};
    const put = x => {
      if (x.s !== "doing") x.over();
      own.delete(key);
      own.set(key, x);
      for (const [k] of [...own].filter(([, y]) => y.s === "done").slice(0, -20)) own.delete(k);
      fire();
    };
    own.get(key)?.over();
    own.delete(key);
    const over = awake.hold(what);
    own.set(key, { me, over, id: key, ids: [key], s: "doing", at: Date.now(), what, where, href, title, covers, p: null, why: null, began: Date.now(), steps: [] });
    fire();
    // (Nothing moves once it was replaced or put away.)
    const move = x => own.get(key)?.me === me && put({ ...own.get(key), ...Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) });
    return {
      update: ({ what, where, p, step } = {}) => {
        const x = own.get(key);
        if (x?.me === me && step && x.steps.at(-1)?.what !== step) x.steps.push({ what: step, at: Date.now() });
        move({ what, where, p });
      },
      done: ({ what, where, href } = {}) => move({ s: "done", at: Date.now(), p: null, what, where, href }),
      fail: (why, { what, retry } = {}) => move({ s: "failed", at: Date.now(), p: null, why: String(why ?? ""), what, retry }),
      drop: () => own.get(key)?.me === me && (over(), own.delete(key), fire()),
    };
  }
  const pages = () => [...own.values()].map(({ me, over, p, title, covers, began, retry, ...x }) => ({ ...x, again: retry ?? null, log: { from: began, to: x.s === "doing" ? null : x.at, find: null }, where: [x.where, p === null ? "" : pct(p), x.s === "doing" ? awake.words() : ""].filter(Boolean).join(" · ") }));
  async function list() {
    const [ps, qs] = await Promise.all([processes(), queued()]);
    const mine = [...own.values()];
    const covered = x => mine.some(m => m.covers.includes(x.id) || (m.title && x.titles?.includes(m.title)));
    return [...pages(), ...[...ps, ...qs].filter(x => !covered(x))].sort((a, b) => RANK[a.s] - RANK[b.s] || b.at - a.at).slice(0, 30);
  }

  addEventListener("craftworks:progress", fire);
  // (The queues are read once the page's own reads are over, and drawn when they CHANGE — never polled.)
  setTimeout(() => ctx.background("tasks: follow", (async () => {
    if (!(await ctx.require("auth")).current()) return; // a guest has no queue (logging in starts the page again)
    const [files, studio] = await Promise.all([ctx.require("files"), ctx.require("video-studio")]);
    followed = true;
    await files.onUploads(fire);
    await studio.onQueue(fire);
    fire();
  })()), 20000);
  return {
    list,
    add,
    onChange: f => changed.push(f),
    putAway: async id => {
      own.get(id)?.over();
      if (own.delete(id)) return fire();
      const x = (await processes()).find(y => y.id === id);
      if (x) life.putAway(x.ids);
    },
  };
}
