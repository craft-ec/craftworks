// BLOG MANAGE, a component of Blog: the one place a blog is run (`…/blog/manage`) — yours, or a space's:
//   POSTS      published, drafts, scheduled, in review: each with what can be done to it (its editors approve here)
//   WRITERS    who writes here, their articles, who approves (a space's; yours has one)
//   COMMENTS   what readers wrote on its articles, newest first
//   LOOK       its title, tagline, header picture, theme, categories, About (`blog-press`'s front)
//   STATS      its numbers, from the signals every reader sees
// What each person sees here is what their role lets them do: a writer their own posts, an editor (who may moderate)
// everyone's, who manages the space's apps its look. Reads and writes are `items`' and `blog-press`'s.
//
//   (await ctx.require("blog-manage")).page({ at, sub, articles, front, pageOf, draw })   // an element for `manage/<sub>`
export async function start(ctx) {
  const [items, press, theme, space, cards, markdown, directory, roles] = await Promise.all(["items", "blog-press", "theme", "space", "cards", "markdown", "directory", "roles"].map(n => ctx.require(n)));
  const mdEditor = await ctx.require("md-editor");
  const h = theme.h;
  const css = document.createElement("style");
  css.textContent = `@layer components {
      .blm { display: grid; gap: var(--cw-space-4); max-width: 1040px; width: 100%; margin: 0 auto; min-width: 0; }
      .blm .head { display: flex; gap: var(--cw-space-3); align-items: center; flex-wrap: wrap; }
      .blm .head h2 { flex: 1; min-width: 0; margin: 0; overflow-wrap: anywhere; }
      .blm .tabs { display: flex; gap: var(--cw-space-4); border-bottom: 1px solid var(--cw-line); overflow-x: auto; }
      .blm .tabs a { padding: var(--cw-space-2) 0; color: var(--cw-muted); text-decoration: none; white-space: nowrap; border-bottom: 2px solid transparent; margin-bottom: -1px; }
      .blm .tabs a.on { color: var(--cw-fg); font-weight: 600; border-color: var(--cw-accent); }
      .blm .which { display: flex; gap: 6px; flex-wrap: wrap; }
      .blm .which a { text-decoration: none; color: inherit; font-size: var(--cw-text-sm); padding: 2px 10px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); }
      .blm .which a.on { background: var(--cw-accent); color: var(--cw-accent-fg); border-color: transparent; }
      .blm .lines { list-style: none; margin: 0; padding: 0; display: grid; }
      .blm .lines > li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px var(--cw-space-3); align-items: center; padding: var(--cw-space-3) 0; border-bottom: 1px solid var(--cw-line); }
      .blm .lines .t { font-weight: 600; color: var(--cw-fg); text-decoration: none; overflow-wrap: anywhere; }
      .blm .lines .t:hover { text-decoration: underline; }
      .blm .lines .s { grid-column: 1; }
      .blm .lines .tools { grid-column: 2; grid-row: 1 / span 2; }
      .blm .lines .wide { grid-column: 1 / -1; }
      .blm .tools { display: flex; gap: var(--cw-space-2); flex-wrap: wrap; align-items: center; }
      .blm .tools a.cw-btn { text-decoration: none; }
      .blm .s { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
      .blm .said { color: var(--cw-danger); margin: 0; } .blm .said:empty { display: none; }
      .blm .none { color: var(--cw-muted); margin: 0; padding: var(--cw-space-5) 0; }
      .blm .what { margin: 2px 0; overflow-wrap: anywhere; }
      .blm .nums { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: var(--cw-space-4); margin: 0; }
      .blm .nums div { display: grid; }
      .blm .nums dt { order: 2; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .blm .nums dd { margin: 0; font-size: 1.6rem; font-weight: 700; font-variant-numeric: tabular-nums; }
      .blm .scroll { overflow-x: auto; }
      .blm table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
      .blm th, .blm td { text-align: right; padding: var(--cw-space-2); border-bottom: 1px solid var(--cw-line); white-space: nowrap; }
      .blm th { color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 600; }
      .blm th:first-child, .blm td:first-child { text-align: left; white-space: normal; min-width: 12em; padding-left: 0; overflow-wrap: anywhere; }
      .blm form { display: grid; gap: var(--cw-space-5); max-width: 46rem; }
      .blm form section { display: grid; gap: var(--cw-space-2); min-width: 0; }
      .blm form h3 { margin: 0; }
      .blm form label.f { display: grid; gap: 4px; font-size: var(--cw-text-sm); font-weight: 600; }
      .blm form label.f input { font-weight: 400; }
      .blm .looks { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--cw-space-3); border: 0; margin: 0; padding: 0; }
      .blm .looks label { display: grid; gap: var(--cw-space-1); cursor: pointer; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); padding: var(--cw-space-2); position: relative; }
      .blm .looks label:has(:checked) { border-color: var(--cw-accent); box-shadow: 0 0 0 1px var(--cw-accent); }
      .blm .looks label:focus-within { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
      .blm .looks input { position: absolute; opacity: 0; }
      .blm .looks svg { width: 100%; height: auto; display: block; color: var(--cw-muted); background: var(--cw-bg); border-radius: var(--cw-radius-sm); }
      .blm .cat { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; gap: var(--cw-space-2); align-items: center; }
      .blm .cat small { grid-column: 1 / -1; color: var(--cw-muted); }
      .blm .banner { width: 100%; aspect-ratio: 3 / 1; object-fit: cover; border-radius: var(--cw-radius); display: block; }
      @media (max-width: 600px) { .blm .lines > li { grid-template-columns: minmax(0, 1fr); } .blm .lines .tools { grid-column: 1; grid-row: auto; margin-top: var(--cw-space-1); } }
  }`;
  document.head.append(css);

  const blogOf = it => (it?.meta?.blog && typeof it.meta.blog === "object" ? it.meta.blog : {});
  const day = at => new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  const link = (textContent, href) => h("a", { className: "cw-btn", href, textContent });
  const button = (textContent, cls = "") => h("button", { type: "button", className: `cw-btn${cls}`, textContent });
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const spent = s => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);
  // A BUTTON that does something to a line: once at a time, its failure said there; `sure`: asked first.
  function doing(textContent, fn, { said, done, busy = "Working…", sure = null, cls = "" }) {
    const b = button(textContent, cls);
    const act = theme.action(b, async () => {
      said.textContent = "";
      try {
        await fn();
      } catch (e) {
        said.textContent = (await ctx.say(e)) ?? "";
        throw e;
      }
      done?.();
    }, { busy });
    b.onclick = async () => (!sure || (await theme.ask(b, { text: sure, ok: textContent }))) && ctx.background("blog: act", act());
    return b;
  }
  // AN EDITOR's WORD on a review copy: approve, or decline with a note.
  function verdict(ref, done) {
    const note = h("input", { type: "text", placeholder: "Note to the writer (optional)", maxLength: 280 });
    const said = h("span", { className: "said" });
    const go = yes => press.approve(ref, yes, note.value.trim());
    return h("div", { className: "tools wide" }, note, doing("Approve", () => go(true), { said, done, cls: " primary" }), doing("Decline", () => go(false), { said, done }), said);
  }

  // ── POSTS ──
  async function posts({ at, which, articles, pageOf, draw, editor }) {
    const sp = at.space;
    const all = (await articles()).filter(it => !sp || editor || it.by === at.me);
    const drafts = (await press.drafts()).filter(d => !sp || blogOf(d).place === sp.id);
    const waiting = editor && sp ? await press.review(sp) : [];
    const state = d => (blogOf(d).review ? "review" : Number.isFinite(blogOf(d).due) ? "scheduled" : "drafts");
    const spaces = new Map((await space.mine()).map(s => [s.id, s]));
    const sets = { published: all, drafts: drafts.filter(d => state(d) === "drafts"), scheduled: drafts.filter(d => state(d) === "scheduled"), review: drafts.filter(d => state(d) === "review") };
    const NAMES = { published: "Published", drafts: "Drafts", scheduled: "Scheduled", review: "In review" };
    // (In review only where there is reviewing: an editor's queue, or something of yours sent.)
    const theirs = waiting.filter(w => w.by !== at.me);
    const kinds = ["published", "drafts", "scheduled", ...(theirs.length || sets.review.length || sp ? ["review"] : [])];
    const on = kinds.includes(which) ? which : "published";
    const draftLine = d => {
      const b = blogOf(d);
      const said = h("p", { className: "said wide" });
      const where = b.place ? (spaces.get(b.place) ? `for ${space.shown(spaces.get(b.place))}` : "for a space you left") : "for your blog";
      const how = b.review ? (b.declined ? "Declined: change it and send it again" : `Sent ${cards.ago(b.review.at)}, not approved yet`) : Number.isFinite(b.due) ? (b.due <= Date.now() ? "Due now" : `Goes out ${new Date(b.due).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`) : `Saved ${cards.ago(d.edited || d.at)}`;
      return h("li", {},
        h("a", { className: "t", href: `#/blog/write/${d.ref}`, textContent: d.title || "Untitled draft" }),
        h("p", { className: "s", textContent: `${how}${sp ? "" : ` · ${where}`}` }),
        h("div", { className: "tools" }, link("Edit", `#/blog/write/${d.ref}`), doing(b.review ? "Send again" : "Publish now", () => press.publish(d), { said, busy: "Publishing…", done: draw }), doing("Delete", () => items.remove(d.ref), { said, busy: "Deleting…", sure: "Delete this draft? It cannot be brought back.", done: draw })),
        said);
    };
    const publishedLine = it => {
      const said = h("p", { className: "said wide" });
      const numbers = [it.counts?.view ? plural(it.counts.view, "view") : null, it.comments ? plural(it.comments, "comment") : null, it.aud === "members" ? "members only" : null].filter(Boolean);
      return h("li", {},
        h("a", { className: "t", href: pageOf(it), textContent: it.title || "Untitled" }),
        h("p", { className: "s" }, day(it.at), ...(sp ? [" · ", cards.author(it.by, "blog")] : []), numbers.length ? ` · ${numbers.join(" · ")}` : ""),
        h("div", { className: "tools" }, it.by === at.me ? link("Edit", `${at.base}/edit/${it.ref}`) : null, it.mayRemove ? doing(it.by === at.me ? "Delete" : "Remove", () => items.remove(it.ref), { said, busy: "Deleting…", sure: it.by === at.me ? "Delete this article and its page?" : "Remove this article from the blog?", done: draw }) : null),
        said);
    };
    const waitingLine = w => h("li", {},
      h("a", { className: "t", href: `${at.base}/p/${w.ref}`, textContent: w.title || "Untitled" }),
      h("p", { className: "s" }, cards.author(w.by, "blog"), ` · sent ${cards.ago(w.at)}`, w.word ? ` · ${w.word.word} by ` : "", w.word ? directory.nameEl(w.word.by, "span") : null),
      w.word ? null : verdict(w.ref, draw));
    const lines = on === "published" ? all.map(publishedLine) : [...(on === "review" ? theirs.map(waitingLine) : []), ...sets[on].map(draftLine)];
    const NONE = { published: "Nothing published yet.", drafts: "No drafts. Save one while you write and it waits here.", scheduled: "Nothing scheduled. Choose a time under Later while you write.", review: "Nothing is waiting for an editor." };
    return [
      h("nav", { className: "which", ariaLabel: "Which posts" }, ...kinds.map(k => h("a", { href: `${at.base}/manage/posts/${k}`, className: k === on ? "on" : "", textContent: `${NAMES[k]} ${k === "review" ? theirs.length + sets.review.length : sets[k].length}` }))),
      lines.length ? h("ul", { className: "lines" }, ...lines) : h("p", { className: "none", textContent: NONE[on] }),
    ];
  }

  // ── WRITERS ──
  async function writers({ at, articles }) {
    const sp = at.space;
    if (!sp) return [h("p", { className: "none" }, "Only you write on your blog. For a blog with several writers, ", h("a", { href: "#/spaces", textContent: "make a space" }), " and add the people who will write there.")];
    const r = await roles.of.strict(sp);
    const all = await articles();
    const ms = await r.members();
    const list = (await Promise.all(ms.map(async m => ({ ...m, writes: (await r.allowsIn("post", m.did, "text")) === true, edits: (await r.can(m.did, "moderate")) === true, theirs: all.filter(it => it.by === m.did) })))).filter(m => m.writes).sort((a, b) => b.theirs.length - a.theirs.length);
    const approval = (await r.config("blog", "approval", "")) === "editors";
    return [
      h("p", { className: "s", textContent: approval ? "Editors approve what the others write before it is public." : "Everyone here publishes directly." }),
      h("ul", { className: "lines" }, ...list.map(m => h("li", {},
        h("span", { className: "t" }, cards.author(m.did, "blog")),
        h("p", { className: "s", textContent: [m.role === "owner" ? "Owner" : m.edits ? "Editor" : "Writer", plural(m.theirs.length, "article"), m.theirs[0] ? `latest ${day(m.theirs[0].at)}` : null].filter(Boolean).join(" · ") }),
        h("div", { className: "tools" }, m.theirs.length ? link("Their articles", `${at.base}/by/${m.did}`) : null)))),
      h("div", { className: "tools" }, link("Add people and change roles", `#/spaces/${sp.id}`), (await r.can(at.me, "apps")) === true ? link("Who approves", `${at.base}/settings`) : null),
    ];
  }

  // ── COMMENTS ── (the threads of the articles that have any: the 40 latest)
  async function comments({ at, articles, pageOf, draw, editor }) {
    const mine = (await articles()).filter(it => !at.space || editor || it.by === at.me);
    const talked = mine.filter(it => it.comments).slice(0, 40);
    const flat = (cs, it) => cs.flatMap(c => [{ c, it }, ...flat(c.replies ?? [], it)]);
    const all = (await Promise.all(talked.map(async it => flat(await items.thread(it.ref), it)))).flat().sort((a, b) => b.c.at - a.c.at);
    if (!all.length) return [h("p", { className: "none", textContent: "No comments yet." })];
    return [
      h("ul", { className: "lines" }, ...all.slice(0, 200).map(({ c, it }) => {
        const said = h("p", { className: "said wide" });
        return h("li", {},
          h("p", { className: "s" }, cards.author(c.by, "blog"), ` · ${cards.ago(c.at)} · on `, h("a", { href: pageOf(it), textContent: it.title || "Untitled" })),
          h("p", { className: "what", textContent: markdown.plain(c.body).slice(0, 400) || "(a file)" }),
          h("div", { className: "tools" }, link("Reply", pageOf(it)), c.mayRemove ? doing(c.by === at.me ? "Delete" : "Remove", () => items.remove(c.ref), { said, sure: "Remove this comment?", busy: "Removing…", done: draw }) : null),
          said);
      })),
    ];
  }

  // ── STATS ──
  async function stats({ at, articles, pageOf, editor }) {
    const mine = (await articles()).filter(it => !at.space || editor || it.by === at.me);
    if (!mine.length) return [h("p", { className: "none", textContent: "Numbers show here once something is published." })];
    const t = press.totals(mine);
    const nums = [["Views", t.views], ["Time read", spent(t.time)], ["Votes", t.votes], ["Comments", t.comments], ["Saves", t.saves], ["Shares", t.shares]];
    const by = [...mine].sort((a, b) => (b.counts?.view ?? 0) - (a.counts?.view ?? 0) || b.at - a.at);
    return [
      h("dl", { className: "nums" }, ...nums.map(([k, v]) => h("div", {}, h("dt", { textContent: k }), h("dd", { textContent: String(v) })))),
      h("div", { className: "scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, ...["Article", "Views", "Time read", "Votes", "Comments", "Saves", "Shares"].map(x => h("th", { textContent: x, scope: "col" })))),
        h("tbody", {}, ...by.map(it => h("tr", {}, h("td", {}, h("a", { href: pageOf(it), textContent: it.title || "Untitled" }), h("p", { className: "s", textContent: day(it.at) })), ...[it.counts?.view ?? 0, spent(it.counts?.time ?? 0), it.score ?? 0, it.comments ?? 0, it.counts?.save ?? 0, it.counts?.share ?? 0].map(x => h("td", { textContent: String(x) }))))))),
      h("p", { className: "s", textContent: "Each reader counts once per article. These are the same counts readers see." }),
    ];
  }

  // ── LOOK ──
  // A header picture, made small enough to be kept with the blog's settings (WebP, or JPEG where there is none).
  async function banner(file) {
    const bmp = await createImageBitmap(file).catch(() => {
      throw new Error("that file is not a picture this browser can open");
    });
    for (const [width, q] of [[1400, 0.7], [1200, 0.6], [1000, 0.5], [800, 0.45]]) {
      const s = Math.min(1, width / bmp.width);
      const w = Math.round(bmp.width * s);
      const hgt = Math.min(Math.round(bmp.height * s), Math.round(w * 0.5)); // (a banner: its middle, at most half as tall as wide)
      const c = h("canvas", { width: w, height: hgt });
      const g = c.getContext("2d");
      ((g.fillStyle = "#fff"), g.fillRect(0, 0, w, hgt));
      g.drawImage(bmp, 0, (hgt - bmp.height * s) / 2, w, bmp.height * s);
      const webp = c.toDataURL("image/webp", q);
      const url = webp.startsWith("data:image/webp") ? webp : c.toDataURL("image/jpeg", q);
      if (url.length <= 64 * 1024) return url;
    }
    throw new Error("that picture stays too large: choose a simpler one");
  }
  const LOOKS = {
    classic: ["Classic", "Articles in one column, with About and categories beside them", '<rect x="8" y="8" width="104" height="10"/><rect x="8" y="24" width="70" height="22"/><rect x="8" y="50" width="70" height="4"/><rect x="8" y="58" width="70" height="14"/><rect x="86" y="24" width="26" height="14"/><rect x="86" y="42" width="26" height="4"/><rect x="86" y="50" width="26" height="4"/>'],
    magazine: ["Magazine", "The latest article large, the rest in a grid of pictures", '<rect x="8" y="8" width="60" height="34"/><rect x="72" y="8" width="40" height="8"/><rect x="72" y="20" width="40" height="4"/><rect x="72" y="28" width="30" height="4"/><rect x="8" y="48" width="32" height="24"/><rect x="44" y="48" width="32" height="24"/><rect x="80" y="48" width="32" height="24"/>'],
    minimal: ["Minimal", "Titles and dates only, by year", '<rect x="40" y="8" width="40" height="8"/><rect x="24" y="28" width="52" height="4"/><rect x="84" y="28" width="12" height="4"/><rect x="24" y="38" width="44" height="4"/><rect x="84" y="38" width="12" height="4"/><rect x="24" y="48" width="58" height="4"/><rect x="86" y="48" width="10" height="4"/><rect x="24" y="58" width="40" height="4"/><rect x="84" y="58" width="12" height="4"/>'],
  };
  async function look({ at, articles, front, draw, touched }) {
    if (!front.whole) return [h("p", { className: "none", textContent: "This blog's settings are still arriving…" })];
    if (!front.mayChange) return [h("p", { className: "none", textContent: "Only the people who manage this space's apps change how its blog looks." })];
    const said = h("p", { className: "said", role: "alert" });
    const field = (label, value, maxLength, placeholder = "") => {
      const input = h("input", { value, maxLength, placeholder, oninput: touched });
      return [h("label", { className: "f" }, label, input), input];
    };
    const [titleEl, title] = field("Title", front.title, 80, at.space ? space.shown(at.space) : "Your name is shown when this is empty");
    const [tagEl, tagline] = field("Tagline", front.tagline, 200, "One line on what it is about");
    // THEME: three, each drawn.
    const looks = h("fieldset", { className: "looks", ariaLabel: "Theme" }, ...press.THEMES.map(k => {
      const pic = h("span", {});
      pic.innerHTML = `<svg viewBox="0 0 120 80" fill="currentColor" fill-opacity=".45" aria-hidden="true">${LOOKS[k][2]}</svg>`;
      return h("label", {}, h("input", { type: "radio", name: "theme", value: k, checked: k === front.theme, onchange: touched }), pic, h("b", { textContent: LOOKS[k][0] }), h("span", { className: "s", textContent: LOOKS[k][1] }));
    }));
    // THE HEADER PICTURE.
    let cover = front.cover;
    const coverBox = h("div", { style: "display:grid;gap:var(--cw-space-2)" });
    const drawCover = () => coverBox.replaceChildren(...[
      cover ? h("img", { className: "banner", src: cover, alt: "The header picture" }) : h("p", { className: "s", textContent: "None. A wide picture works best." }),
      h("div", { className: "tools" }, pickCover, cover ? h("button", { type: "button", className: "cw-btn", textContent: "Remove", onclick: () => ((cover = null), touched(), drawCover()) }) : null)]);
    const input = h("input", { type: "file", accept: "image/*", ariaLabel: "Choose a header picture" });
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      said.textContent = "";
      try {
        cover = await banner(f);
        touched();
      } catch (e) {
        said.textContent = e.message;
      }
      input.value = "";
      drawCover();
    };
    const pickCover = h("label", { className: "s" }, input);
    drawCover();
    // CATEGORIES: in the order the menu shows them; each a tag, so what already carries it is in it.
    const cats = front.categories.map(c => ({ ...c }));
    const counts = new Map();
    for (const it of await articles()) for (const t of items.tagsOf(it)) if (t !== "nsfw") counts.set(t, (counts.get(t) ?? 0) + 1);
    const catBox = h("div", { style: "display:grid;gap:var(--cw-space-3)" });
    const drawCats = () => {
      const free = [...counts].filter(([t]) => !cats.some(c => c.tag === t)).sort((a, b) => b[1] - a[1]).slice(0, 8);
      const moved = (i, by) => () => (cats.splice(i + by, 0, cats.splice(i, 1)[0]), touched(), drawCats());
      const flat = (textContent, ariaLabel, onclick, disabled = false) => h("button", { type: "button", className: "cw-btn", textContent, ariaLabel, title: ariaLabel, onclick, disabled });
      const add = h("input", { placeholder: "New category", maxLength: 40, ariaLabel: "New category" });
      const addIt = () => {
        const tag = press.categoryTag(add.value);
        if (tag && !cats.some(c => c.tag === tag)) (cats.push({ name: add.value.trim(), tag }), touched(), drawCats(), catBox.querySelector("input[aria-label='New category']")?.focus());
      };
      add.onkeydown = e => e.key === "Enter" && (e.preventDefault(), addIt());
      catBox.replaceChildren(...[
        ...cats.map((c, i) => h("div", { className: "cat" },
          h("input", { value: c.name, maxLength: 40, ariaLabel: `Name of ${c.name}`, oninput: e => ((c.name = e.target.value), touched()) }),
          flat("↑", `Move ${c.name} up`, moved(i, -1), i === 0), flat("↓", `Move ${c.name} down`, moved(i, 1), i === cats.length - 1), flat("Remove", `Remove ${c.name}`, () => (cats.splice(i, 1), touched(), drawCats())),
          h("small", { textContent: `${plural(counts.get(c.tag) ?? 0, "article")} tagged #${c.tag}` }))),
        cats.length < 12 ? h("div", { className: "tools" }, add, h("button", { type: "button", className: "cw-btn", textContent: "Add", onclick: addIt })) : h("p", { className: "s", textContent: "Twelve is the most a blog has." }),
        free.length && cats.length < 12 ? h("div", { className: "tools" }, h("span", { className: "s", textContent: "From your tags:" }), ...free.map(([t, n]) => h("button", { type: "button", className: "cw-btn chip", textContent: `${t} ${n}`, onclick: () => (cats.push({ name: t[0].toUpperCase() + t.slice(1).replace(/-/g, " "), tag: t }), touched(), drawCats()) }))) : null].filter(Boolean));
    };
    drawCats();
    // ABOUT.
    const about = mdEditor.create({ value: front.about, label: "About" });
    about.el.addEventListener("input", touched);
    const save = h("button", { type: "submit", className: "cw-btn primary", textContent: "Save" });
    const go = theme.action(save, async () => {
      said.textContent = "";
      try {
        await press.setFront(at.space ?? null, { title: title.value, tagline: tagline.value, theme: looks.querySelector("input:checked")?.value, categories: cats, about: about.value(), cover });
      } catch (e) {
        said.textContent = (await ctx.say(e)) ?? "";
        throw e;
      }
      draw({ saved: true });
    }, { busy: "Saving…", done: "Saved ✓" });
    return [h("form", { onsubmit: e => (e.preventDefault(), ctx.background("blog: look", go())) },
      h("section", {}, h("h3", { textContent: "Name" }), titleEl, tagEl),
      h("section", {}, h("h3", { textContent: "Theme" }), looks),
      h("section", {}, h("h3", { textContent: "Header picture" }), coverBox),
      h("section", {}, h("h3", { textContent: "Categories" }), h("p", { className: "s", textContent: "Shown in the blog's menu, in this order." }), catBox),
      h("section", {}, h("h3", { textContent: "About" }), h("p", { className: "s", textContent: "Its own page in the blog's menu." }), about.el),
      h("div", { className: "tools" }, save, link("See the blog", at.base), said))];
  }

  const TABS = [["posts", "Posts", posts], ["writers", "Writers", writers], ["comments", "Comments", comments], ["look", "Look", look], ["stats", "Stats", stats]];
  async function page(v) {
    const { at, sub, front } = v;
    const [tab, which] = sub.split("/");
    const [key, , make] = TABS.find(t => t[0] === tab) ?? TABS[0];
    const editor = at.space ? await ctx.optional("blog: press.mayEdit", press.mayEdit(at.space), () => false) : true;
    const inside = await make({ ...v, which, editor });
    return h("div", { className: "blm" },
      h("div", { className: "head" }, h("h2", { textContent: `Manage ${front.title || (at.space ? space.shown(at.space) : "your blog")}` }), link("See the blog", at.base), h("a", { className: "cw-btn primary", href: `${at.base}/write`, textContent: "Write" })),
      h("nav", { className: "tabs", ariaLabel: "Manage" }, ...TABS.map(([k, t]) => h("a", { href: `${at.base}/manage/${k}`, className: k === key ? "on" : "", textContent: t, ...(k === key ? { ariaCurrent: "page" } : {}) }))),
      ...inside);
  }
  return { page, verdict };
}
