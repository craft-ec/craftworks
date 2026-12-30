// LINKS, a component: an ADDRESS outside this app — another Freenet site, a page of the web — read, opened and KEPT, the
// one way in every app. A link that is kept is an ITEM of kind `link` (`kinds`: "Only you" at first, who sees it chosen
// as for any item): its name the title, what is said about it the body, `meta.url` its address as `parse` gives it.
//
// WHAT IS TYPED OR PASTED IS NOT TRUSTED: only http, https and Freenet addresses are links; anything else (`javascript:`,
// `data:`, `file:` …) is none, wherever it comes from — an item of someone else's too: an address is read by `parse` when
// it is shown and again when it is opened. Never put in a page as anything but a link's `href` or its words.
//
// A FREENET address is kept WITHOUT the node it was copied from (`freenet:<key>/<path>`): it opens through the node in use.
//
//   const links = await ctx.require("links");
//   links.parse(text)            // { url, type: "web" | "freenet" | "here", host?, key?, path?, hash? } or null
//   links.hrefOf(link)           // where it opens from here; links.shown(link): the address in short
//   links.brief(url)             // an address in a text, as it is drawn; links.elsewhere(words, url): where a link goes, if its words name another place
//   links.anchor(item, …kids)    // an <a> that opens a kept link
//   links.form({ item, url, title, folder, space, done, cancel })   // keeps one, or changes one
//   links.sheet(url, { text, own })   // (the page's own) asked before it is opened: its whole address, Open, Save link, Copy
const KEY = "[1-9A-HJ-NP-Za-km-z]{40,50}";
const SITE = new RegExp(`^/v[12]/contract/web/(${KEY})(/.*)?$`);
const HERE = /^#\/[^\s"'<>\\]*$/;
const MAX = 2048;
// A LINK TO AN ITEM of this app (a shared one: `items.linkOf`) — from ANY address (a node's, a server's own domain): what
// names it is its page (`#/…/p/<ref>`), never the host. (`markdown` draws one by it.)
export const appPage = u => /^https?:\/\/[^\s"<#]*(#\/[^\s"<#]*\/p\/(?:space:[0-9a-f]{64}|did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64})\/[A-Za-z0-9_-]{4,80})$/.exec(String(u ?? "").trim())?.[1] ?? null;
const keyOf = site => SITE.exec(new URL(site, "http://x/").pathname)?.[1] ?? null;

// THE ADDRESS in what someone typed (pure; tested: tools/links.test.mjs). `site`: this site's own address.
export function parse(text, site = "http://x/") {
  let t = String(text ?? "").trim();
  // (Nothing that hides in it: a space, a control or a direction mark — one address, as it is read.)
  if (!t || t.length > MAX || /[\s\p{Cc}\p{Cf}]/u.test(t)) return null;
  const here = hash => (HERE.test(hash) ? { type: "here", hash, url: `craftworks:${hash}` } : null);
  if (/^craftworks:/i.test(t)) return here(t.slice(11));
  if (t.startsWith("#/")) return here(t);
  if (appPage(t)) return here(appPage(t));
  const bare = new RegExp(`^(?:freenet:(?://)?)?(${KEY})([/?#].*)?$`).exec(t);
  if (bare) t = `http://x/v1/contract/web/${bare[1]}${/^\//.test(bare[2] ?? "") ? "" : "/"}${bare[2] ?? ""}`;
  else if (/^\/v[12]\/contract\/web\//.test(t)) t = `http://x${t}`;
  // (No scheme: a name with a dot in it, "example.com/page".)
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(t) || /^[a-z0-9-]+(\.[a-z0-9-]+)+:\d+([/?#]|$)/i.test(t)) {
    if (!/^[^\s/?#:@]+\.[^\s/?#:@.]{2,}(:\d+)?([/?#]|$)/.test(t)) return null;
    t = `https://${t}`;
  }
  let u;
  try {
    u = new URL(t);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
  // (A name or a password before the host: how an address is made to look like another's, and nothing to keep.)
  if (u.username || u.password) return null;
  // FREENET's OWN WAY to give a site to anybody (River's invites): `https://freenet.org/open#KEY/…`, the site itself here.
  const open = /^(www\.)?freenet\.org$/.test(u.host) && /^\/open\/?$/.test(u.pathname) && new RegExp(`^#(${KEY})([/?].*)?$`).exec(u.hash);
  if (open) return parse(`${open[1]}${open[2] ?? ""}`, site);
  const m = SITE.exec(u.pathname);
  if (m) {
    // (`auth_state`: a copy of what its writer's page had read, which Radica puts in its addresses.)
    for (const k of ["__sandbox", "auth_state"]) if (u.searchParams.has(k)) u.searchParams.delete(k);
    const path = `${m[2] ?? "/"}${u.search}${u.hash.replace(/([?&])auth_state=[^&]*&?/g, "$1").replace(/[?&]$/, "")}`;
    if (m[1] === keyOf(site)) return here(HERE.test(u.hash) ? u.hash : "#/");
    return { type: "freenet", key: m[1], path, url: `freenet:${m[1]}${path}` };
  }
  return { type: "web", host: u.host, url: u.href };
}
export const hrefOf = (l, site = "http://x/") => (!l ? null : l.type === "here" ? l.hash : l.type === "web" ? l.url : `${new URL(site).origin}/v1/contract/web/${l.key}${l.path}`);
// In short: a website by its name, a Freenet site by its key's start.
export const shown = l => (!l ? "" : l.type === "here" ? "Craftworks" : l.type === "web" ? l.host.replace(/^www\./, "") : `Freenet · ${l.key.slice(0, 8)}…`);
// AN ADDRESS WRITTEN IN A TEXT, as it is drawn there: a Freenet site always in short (its key says nothing to a reader), one of
// the web as written until it is long, then its website's name. The whole address is asked about before it opens (`sheet`).
export function brief(url, site) {
  const l = parse(url, site);
  return !l ? String(url) : l.type === "freenet" || [...String(url)].length > 48 ? `${shown(l)}${l.type === "web" ? "/…" : ""}` : String(url);
}
// WORDS THAT ARE AN ADDRESS, on a link that goes to ANOTHER one (`[paypal.com](https://evil.example)`): where it goes, else null.
export function elsewhere(words, url, site) {
  const to = parse(url, site);
  const place = l => (l.type === "web" ? shown(l) : (l.key ?? "here"));
  if (!to) return null;
  for (const w of String(words).split(/[\s()<>"'“”‘’«»|,;]+/)) {
    const l = parse(w.replace(/[.:!?…]+$/, ""), site);
    if (l && place(l) !== place(to)) return shown(to);
  }
  return null;
}
// A NAME taken from elsewhere (a site's own title): one line of plain words.
export const plainName = t => [...String(t ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, 120).join("");

export async function start(ctx) {
  const theme = await ctx.require("theme");
  const { h, icon, field } = theme;
  const site = () => ctx.site ?? `${location.origin}${location.pathname}`;
  const read = text => parse(text, site());
  const href = l => hrefOf(l, site());
  const css = document.createElement("style");
  css.textContent = `@layer components {
    .cw-goes { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; color: var(--cw-accent); font-size: var(--cw-text-sm); font-weight: 600; text-decoration: none; overflow-wrap: anywhere; }
    a.cw-goes:hover { text-decoration: underline; }
    .cw-goes.none { color: var(--cw-muted); font-weight: 400; }
    .cw-linkform .hint { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-linkform summary { cursor: pointer; font-size: var(--cw-text-sm); color: var(--cw-muted); }
    .cw-linkform details > div { display: grid; gap: var(--cw-space-4); padding-top: var(--cw-space-3); }
    .cw-linkform .said { color: var(--cw-danger); margin: 0; }
    .cw-linkform .cw-field :is(input:not([type=checkbox]), textarea, select) { width: 100%; box-sizing: border-box; }
    .cw-linksheet { display: grid; gap: var(--cw-space-3); }
    .cw-linksheet:not([open]) { display: none; }
    .cw-linksheet h3, .cw-linksheet p { margin: 0; }
    .cw-linksheet .addr { font-family: var(--cw-font-mono); font-size: var(--cw-text-sm); overflow-wrap: anywhere; background: var(--cw-surface-2); border-radius: var(--cw-radius-sm); padding: var(--cw-space-3); max-height: 30vh; overflow-y: auto; }
    .cw-linksheet .note { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-linksheet .tools { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
}`;
  document.head.append(css);

  // A KEPT LINK's <a>: what it opens is read from its address here, never taken as it was written.
  function anchor(it, props = {}, ...kids) {
    const l = read(it?.meta?.url);
    if (!l) return h("span", props, ...kids);
    const a = h("a", { ...props, href: href(l), ...(l.type === "here" ? {} : { target: "_blank", rel: "noopener noreferrer" }) }, ...kids);
    if (l.type !== "here") a.dataset.link = it.ref ?? "";
    return a;
  }
  // The line of a link's card: where it goes.
  const goes = it => {
    const l = read(it?.meta?.url);
    return l ? anchor(it, { className: "cw-goes", title: href(l) }, icon(l.type === "web" ? "globe" : "link"), shown(l), icon("out")) : h("span", { className: "cw-goes none", textContent: "This address cannot be opened" });
  };

  // YOURS with this address, or null.
  async function mine(url) {
    const items = await ctx.require("items");
    return (await items.feed({ yours: true }, { kinds: ["link"], sort: "new", window: "all" })).find(it => it.meta?.url === url && !it.board) ?? null;
  }

  // A FREENET SITE's OWN NAME, asked of the node this page came from: its first page's title, read as words (parsed, never
  // run). Null: the node did not find the site, or it gives no name. (The page's own: an app's frame reaches no address.)
  async function nameOf(url) {
    if (ctx.system) return ctx.system("link-name", { url });
    const l = read(url);
    if (l?.type !== "freenet") return null;
    const doc = await pageOf(l, /<\/title>/i);
    return (doc && plainName(doc.title)) || null;
  }
  // A PAGE of a Freenet site (`parse`'s), as a document nothing of which runs or loads: at most 256 KB of it, or as far as
  // `enough`. Null: not found, or no page. (The page's own: an app's frame reaches no address.)
  async function pageOf({ key, path }, enough = null) {
    const r = await fetch(`${new URL(site()).origin}/v1/contract/web/${key}${path}?__sandbox=1`, { credentials: "omit", signal: AbortSignal.timeout(30000) });
    if (!r.ok || !/html/i.test(r.headers.get("content-type") ?? "")) return null;
    const from = r.body.getReader();
    const words = new TextDecoder();
    let html = "";
    for (let n = 0; n < 262144 && !enough?.test(html); ) {
      const { done, value } = await from.read();
      if (done) break;
      n += value.length;
      html += words.decode(value, { stream: true });
    }
    from.cancel().catch(e => ctx.log("links", { what: `a site's page let go: ${e?.message ?? e}` }));
    return new DOMParser().parseFromString(html, "text/html");
  }

  // KEEP ONE, or change one of yours (`item`). An address of an item in Craftworks is no link to keep: it is SAVED, as its
  // own star does. `folder`: the one it starts in (a bundle's reference). `done(ref)`.
  function form({ item = null, url = "", title = "", folder = "", space = null, back = null, head = null, cancel = null, done = () => {} } = {}) {
    const said = h("p", { className: "said", role: "alert", hidden: true });
    const fail = e => ((said.textContent = ctx.say(e)), (said.hidden = false));
    const addr = h("input", { name: "url", className: "field", required: true, maxLength: MAX, value: item?.meta?.url ?? url, placeholder: "https://… or a Freenet address", autocomplete: "off", spellcheck: false });
    addr.setAttribute("autocapitalize", "off");
    addr.setAttribute("inputmode", "url");
    const name = h("input", { name: "title", className: "field", maxLength: 300, value: item?.title ?? plainName(title), autocomplete: "off" });
    const about = h("textarea", { name: "about", className: "field", rows: 3, value: item?.body ?? "" });
    const hint = h("p", { className: "hint", role: "status" });
    const inFolder = h("select", { name: "folder", className: "field" }, h("option", { value: "", textContent: "No folder" }));
    const go = h("button", { className: "cw-btn primary go", textContent: "Save" });
    // (WHO SEES IT comes a moment later: its two places kept.)
    const at = { seen: h("div", { style: "display:contents" }), more: h("div", { style: "display:contents" }) };
    let here = false;
    const showWho = () => Object.values(at).forEach(x => (x.style.display = here ? "none" : "contents"));
    const tagsAt = h("div");
    const nameField = field("Name", name);
    const folderField = field("Folder", inFolder);
    const more = h("details", { open: !!(item?.body || item?.meta?.tags?.length) }, h("summary", { textContent: "Add a note or tags" }), h("div", {}, field("Note", about), tagsAt));
    let typed = !!name.value; // (a name of the person's own is never written over)
    let who = null;
    let tg = null;
    let looked = null;
    let words = () => ({ busy: "Saving…", done: "Saved ✓" });
    name.oninput = () => (typed = !!name.value.trim());
    const itemOf = async l => (l?.type === "here" ? (await ctx.require("items")).refOf(`${site()}${l.hash}`) : null);
    // WHAT IT IS, said as it is typed; a Freenet site's name asked of the node (once an address).
    async function look() {
      const l = read(addr.value);
      const saves = !!(await itemOf(l));
      for (const x of [nameField, more]) x.hidden = saves;
      here = saves;
      showWho();
      if (!l) return void (hint.textContent = addr.value.trim() ? "Only web addresses (http, https) and Freenet addresses can be saved." : "");
      if (saves) return void (hint.textContent = "This is in Craftworks: it is saved as itself, as with its star.");
      if (l.type === "here") return void (hint.textContent = "A page of Craftworks: it opens here.");
      if (l.type === "web") return void (hint.textContent = `A website: ${l.host}`);
      if (typed || looked === l.url) return void (looked === l.url || (hint.textContent = "A Freenet site. It opens through whichever node you use."));
      looked = l.url;
      hint.textContent = "A Freenet site. Asking your node for its name…";
      const got = await ctx.optional("links: a site's name", nameOf(l.url), () => null);
      if (looked !== read(addr.value)?.url) return;
      if (got && !typed) name.value = got;
      hint.textContent = got ? "A Freenet site. It opens through whichever node you use." : "Your node could not find this site's name just now. You can type one, and save it anyway.";
    }
    let timer = null;
    addr.oninput = () => (clearTimeout(timer), (timer = setTimeout(() => ctx.background("links: look", look()), 400)));
    if (addr.value) ctx.background("links: look", look());

    ctx.background("links: form", (async () => {
      const publisher = await ctx.require("publisher");
      const items = await ctx.require("items");
      tg = publisher.tagFields(item ? items.tagsOf(item) : [], { text: () => about.value, space: space?.id ?? null, domain: "link" });
      tagsAt.replaceChildren(field("Tags", tg.el));
      if (item) return;
      who = await (await ctx.require("audience")).picker({ space, kind: "link" });
      at.seen.replaceChildren(who.seen);
      at.more.replaceChildren(who.more);
      showWho();
      words = theme.publishes(go, who);
      if (space) return void (folderField.hidden = true);
      const bundles = await ctx.require("bundles");
      const has = (await bundles.of(null)).filter(b => b.item?.meta?.folder === true);
      inFolder.append(...has.map(b => h("option", { value: b.ref, textContent: b.title })));
      if (has.some(b => b.ref === folder)) inFolder.value = folder;
      folderField.hidden = !has.length;
    })().catch(fail));
    if (item) folderField.hidden = true;

    const run = theme.action(go, async () => {
      const l = read(addr.value);
      if (!l) throw new Error("That is not an address that can be saved: a web address (http, https) or a Freenet one.");
      const items = await ctx.require("items");
      const put = async ref => inFolder.value && (await (await ctx.require("bundles")).add(inFolder.value, ref));
      const its = item ? null : await itemOf(l);
      if (its) {
        await (await ctx.require("actions")).setSaved(its, true);
        await put(its);
        return its;
      }
      const title = name.value.trim() || (l.type === "web" ? `${l.host}${new URL(l.url).pathname.replace(/\/$/, "")}` : shown(l)).slice(0, 300);
      const tags = tg?.value() ?? [];
      if (item) {
        await items.editItem(item.ref, about.value.trim(), { title, meta: { ...(item.meta ?? {}), url: l.url, tags } });
        return item.ref;
      }
      if (!who) throw new Error("Still getting ready: try again in a moment.");
      if (!space) {
        const had = await mine(l.url);
        if (had) throw new Error(`You saved this one already, as “${had.title}”.`);
      }
      const ref = await items.submit({ kind: "link", title, body: about.value.trim(), board: space?.id ?? null, audience: who.value(), write: who.write(), meta: { url: l.url, ...(tags.length ? { tags } : {}), ...(who.level() ? { level: who.level() } : {}) } });
      await put(ref);
      return ref;
    }, () => words());
    const f = theme.make({
      back, title: head, parts: [h("div", { style: "display:grid;gap:6px" }, field("Address", addr), hint), nameField, folderField, more], who: item ? null : at, go, cancel, said,
      submit: () => ((said.hidden = true), run().then(done, fail)),
    });
    f.classList.add("cw-linkform");
    return f;
  }

  // BEFORE IT IS OPENED (the page's own: an app in its frame opens nothing by itself, `apphost`): the whole address, then
  // Open — a link the person presses, in a tab of its own that knows nothing of this one —, Save link, Copy.
  // `own`: a link of theirs that they pressed in Bookmarks: opened at once.
  async function sheet(url, { text = "", own = false } = {}) {
    const l = read(url);
    if (l?.type === "here") return void (location.hash = l.hash);
    if (l && own && navigator.userActivation?.isActive) return void window.open(href(l), "_blank", "noopener,noreferrer");
    const d = h("dialog", { className: "cw-sheet cw-linksheet" });
    const shut = h("button", { type: "button", className: "cw-btn", textContent: l ? "Cancel" : "Close", onclick: () => d.close() });
    const first = () => {
      if (!l) return d.replaceChildren(h("h3", { textContent: "This link cannot be opened" }), h("p", { className: "note", textContent: "Craftworks opens web addresses and Freenet addresses only." }), h("div", { className: "tools" }, shut));
      const open = h("a", { className: "cw-btn primary", href: href(l), target: "_blank", rel: "noopener noreferrer", textContent: "Open", onclick: () => setTimeout(() => d.close()) });
      const copied = h("button", { type: "button", className: "cw-btn", textContent: "Copy address", onclick: () => theme.copy(l.type === "web" ? l.url : href(l)).then(() => (copied.textContent = "Copied ✓"), e => (copied.textContent = ctx.say(e))) });
      const keep = h("button", { type: "button", className: "cw-btn", onclick: async () => {
        const accounts = await ctx.require("space");
        if (!(await accounts.me.strict())) {
          d.close();
          return void (await accounts.loginNeeded());
        }
        const words = plainName(text);
        d.replaceChildren(h("h3", { textContent: "Save link" }), form({ url: l.url, title: /^(https?:|www\.)/i.test(words) || words === brief(url, site()) ? "" : words, cancel: first, done: () => d.replaceChildren(h("h3", { textContent: "Saved" }), h("p", { textContent: "It is in Bookmarks." }), h("div", { className: "tools" }, h("a", { className: "cw-btn primary", href: "#/bookmarks", textContent: "Open Bookmarks" }), h("button", { type: "button", className: "cw-btn", textContent: "Close", onclick: () => d.close() }))) }));
      } }, icon("bookmark"), " Save link");
      d.replaceChildren(
        h("h3", { textContent: l.type === "web" ? `Open ${l.host}?` : "Open this Freenet site?" }),
        h("p", { className: "note", textContent: l.type === "web" ? "A website outside Freenet. It can see your internet address." : "It opens through your node." }),
        h("p", { className: "addr", textContent: l.url }),
        h("div", { className: "tools" }, open, keep, copied, shut),
      );
      open.focus();
    };
    // (Gone with the page it was opened on: its own way to Bookmarks too.)
    const left = () => d.close();
    addEventListener("hashchange", left);
    d.addEventListener("close", () => (removeEventListener("hashchange", left), d.remove()));
    document.body.append(d);
    d.showModal();
    first();
  }
  // ON THE PAGE ITSELF (Chat, Mail, a person's page): a link someone wrote is asked about the same way.
  if (!ctx.system)
    addEventListener("click", e => {
      if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a.cw-link, a[data-link]") : null;
      if (!a || a.getAttribute("href")?.startsWith("#")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      ctx.background("links: sheet", sheet(a.href, { text: a.textContent }));
    }, true);
  return { appPage, brief: url => brief(url, site()), elsewhere: (words, url) => elsewhere(words, url, site()), parse: read, hrefOf: href, shown, anchor, goes, form, nameOf, pageOf, sheet };
}
