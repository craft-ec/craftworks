// APP HOST, a service (FOUNDATION.md §3, "Apps are installed"): runs an app in ITS OWN FRAME — a sandboxed `srcdoc`
// frame (an opaque origin of its own: it cannot reach this page, its DOM, its keys or its storage; scripts only — no
// popups, forms or modals), with a content security policy set before any of the app's code (no connections; the
// page's own frame policy keeps it from navigating out) — and gives it the SYSTEM API by messages, this page enforcing
// every call: writes and copying only on the person's own click or key, an app's own items and rows only, a budget of
// calls a second. Every app moves here in turn; an app not ours runs only this way.
//
// IN THE FRAME, the app's module exports `mount(api, el)`; `api`:
//   where()                       → { who, sub, space, saved, others, base } (where the app is open)
//   read({ saved })               → the place's items of the app's kinds (plain data)
//   get(ref) / submit(item) / edit(ref, body, meta) / remove(ref) — items OF THE APP'S KINDS only (manifest `kinds`)
//   pageOf(ref) / linkOf(ref)     → its page here / its link to share
//   tabs(extra, { create, yoursOn }) — its own entries and its create (Yours, Saved, Discover: the system's); go(hash); copy(text); say(error) → the words for a failure
//   rows() / put(key, value) / remove… its OWN rows (`appdata`, keys `<app>/…`)
//   audience(kind, { also, start }) → who sees it, comments, votes: the page's one control (`seen`, `more`, `value()`, `write()`)
//   lib(name)                     → a pure library's DATA (an allowlist: `highlight`'s languages …)
//   onRoute(fn), onChange(fn)
// and `api.ui`: h(tag, props, …kids), loading(text), card(item, { href }), action(button, fn, { busy, done }).
// The ITEM PAGE (votes, comments, actions) is the SYSTEM's — composed per kind, never per app: for `…/p/<ref>` this page
// draws it under the app's frame.
// (Light or dark as this person chose, on a frame's root too: the theme there reads it — `theme`.)
const look = () => (document.documentElement.dataset.look ? ` data-look="${document.documentElement.dataset.look}"` : "");

// A WRITE ONLY ON THE PERSON's GESTURE — one rule for every framed app, either mode: this page's user activation (a
// click or a key inside the frame activates its ancestors too, so the app cannot fake it). A GESTURE'S CREDIT: a call
// that arrived while the person had just clicked or typed lets the app WRITE what that one action does — within the
// next 2 minutes, at most CREDIT_WRITES writes (audit 10-13: a click that saves after a slow read is still the person's).
// Never ONE write: an action is several (10-30, a person's image upload — the file put, then `items.submit` refused);
// never unbounded either (11-01 audit: one click let an app write anything for 2 minutes).
// A FILE CHOSEN is that click still: the browser's file picker may stay open longer than a credit lasts, and choosing in it is
// no click in the page (2027-01-02, owner: "Replace the file" refused). So the frame says when a click opened one (`picking`:
// counts only just after a press this page saw itself) and when a file came of it (`picked`): the SAME credit then, its writes not one more, its time
// from there, PICKED long (a large file is read first). Nor does the time the host itself takes to answer a write count
// (`during`). LONGEST after the click it is over in any case.
const CREDIT_WRITES = 16;
const PRESSED = 2000, CREDIT = 120000, PICKED = 600000, LONGEST = 3600000;
export function gestures(log, { active = () => !!navigator.userActivation?.isActive, now = Date.now } = {}) {
  let [at, until, left, busy, picking] = [0, 0, 0, 0, false];
  // (Each decision LOGGED — 10-30, a person's upload refused at "items.submit": which write had taken the click.)
  const said = (what, how) => log("app gesture", { what: `${what}: ${how}` });
  const fresh = () => active() && ((at = now()), (until = at + CREDIT), (left = CREDIT_WRITES), true);
  const holds = () => at > 0 && now() - at < LONGEST && (busy > 0 || now() < until);
  return {
    clicked: () => void fresh(),
    picking: () => (fresh(), now() - at < PRESSED && (picking = true), true),
    picked: () => {
      if (picking && now() - at < LONGEST) (until = now() + PICKED), said("a file chosen", `its click ${Math.round((now() - at) / 1000)} s ago counts again, ${left} write(s) left of it`);
      picking = false;
      return true;
    },
    gesture: what => {
      if (fresh()) return void ((left -= 1), said(what, "allowed (a click or key now)"));
      if (left > 0 && holds()) return void ((left -= 1), said(what, `allowed (a click ${Math.round((now() - at) / 1000)} s ago, ${left} write(s) left of it)`));
      said(what, "REFUSED (no click or key left for it)");
      throw Object.assign(new Error("This was not done: it came too long after your last click here. Please do it once more"), { kind: "refused" });
    },
    during: async (write, f) => {
      if (!write) return f();
      const of = at;
      busy++;
      try {
        return await f();
      } finally {
        busy--;
        if (of === at) until = Math.max(until, now() + CREDIT);
      }
    },
  };
}

export async function start(ctx) {
  const [storage, items, kinds, { blank, dayOf, when }, { draw }] = await Promise.all(["storage", "items", "kinds", "theme", "audience"].map(n => ctx.require(n)));
  const APPDATA = "appdata";
  const KEY = /^[a-z0-9][a-z0-9-]{0,31}$/;
  const LIBS = new Set(["highlight"]);
  const b64 = bytes => {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  // A plain copy (no functions, no elements): what crosses into a frame.
  const plain = v => JSON.parse(JSON.stringify(v ?? null));

  const RUNTIME = `
    const waiting = new Map(); let n = 0; const routeFns = [], changeFns = [];
    addEventListener("message", e => {
      if (e.source !== parent) return;
      const m = e.data ?? {};
      if (m.event === "route") return routeFns.forEach(f => f(m.where));
      if (m.event === "changed") return changeFns.forEach(f => f());
      const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id);
      m.ok ? w.resolve(m.value) : w.reject(Object.assign(new Error(m.error), { kind: m.kind }));
    });
    const call = (op, ...args) => new Promise((resolve, reject) => { const id = ++n; waiting.set(id, { resolve, reject }); parent.postMessage({ id, op, args }, "*"); });
    const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null && k !== false)); return e; };
    const dayOf = ${dayOf};
    const ui = {
      h,
      // (A time, in the page's own words: \`theme.when\`.)
      when: ${when},
      // (As the page's own way back.)
      back: (href, name) => h("a", { className: "cw-back", href }, "‹ ", name),
      // (NOTHING THERE, as the page's own: \`theme.state\`; \`act\` given: with the app's picture.)
      state: (text, { act = null } = {}) => h("div", { className: "cw-state", role: "status" }, act ? document.getElementById("cw-own").content.firstElementChild.cloneNode(true) : null, h("p", { textContent: text }), act),
      loading: text => h("p", { className: "cw-app-loading", textContent: text }),
      card: (it, { href } = {}) => h("a", { className: "cw-app-card cw-box", href: href ?? "#" },
        h("b", { textContent: it.title || String(it.body ?? "").split("\\n")[0].slice(0, 80) || "untitled" }),
        h("pre", { className: "cw-excerpt", textContent: String(it.body ?? "").slice(0, 240) }),
        h("small", { textContent: new Date(it.at ?? Date.now()).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) })),
      action: (btn, fn, { busy = "Working…", done = "Done ✓" } = {}) => async () => {
        if (btn.disabled) return; const was = btn.textContent; btn.disabled = true; btn.textContent = busy;
        try { const r = await fn(); btn.textContent = done; return r; } catch (e) { btn.textContent = was; btn.disabled = false; throw e; }
      },
    };
    // WHO SEES ONE, comments and votes on it: the page's own control (\`audience.draw\`, this very function) on what the page
    // offers here. \`also\`: a choice of the app's own, [value, words], where everyone is offered; \`start\`: the one it starts on.
    const draw = ${draw};
    const audience = async (kind, { also = null, start = null } = {}) => {
      const o = await call("audience", kind);
      const open = also && o.who.findIndex(([v]) => v === "public") + 1;
      if (open) { o.who.splice(open, 0, also); if (start) o.at = start; }
      return draw(h, o, { people: () => call("people") });
    };
    // A link in the frame moves the PAGE (the frame has no address of its own).
    addEventListener("click", e => { const a = e.target.closest?.("a[href^='#']"); if (!a) return; e.preventDefault(); call("go", a.getAttribute("href")); }, true);
    // A FILE PICKER opened by a click, and a file chosen in it: told, so what is written of it is still that click's. (The press
    // itself too: the browser takes the click away as it opens the picker, before a word of it could be looked at.)
    for (const t of ["pointerdown", "pointerup", "keydown"]) addEventListener(t, e => { if (!e.key || e.key === "Enter" || e.key === " ") parent.postMessage({ event: "press" }, "*"); }, true);
    addEventListener("click", e => { if (e.target?.matches?.("input[type=file]")) call("picking"); }, true);
    addEventListener("change", e => { if (e.target?.matches?.("input[type=file]")) call("picked"); }, true);
    const api = {
      where: () => call("where"), read: o => call("read", o ?? {}), get: r => call("get", r), submit: it => call("submit", it),
      edit: (r, b, m) => call("edit", r, b, m), remove: r => call("removeItem", r), pageOf: r => call("pageOf", r), linkOf: r => call("linkOf", r),
      tabs: (t, o) => call("tabs", t, o ?? {}), go: h => call("go", h), copy: t => call("copy", String(t)), say: e => call("say", String(e?.message ?? e)),
      audience, rows: () => call("rows"), put: (k, v) => call("put", k, v), removeRow: k => call("remove", k), lib: n => call("lib", n),
      onRoute: f => routeFns.push(f), onChange: f => changeFns.push(f), ui,
    };
    // ITS HEIGHT, told (the page fits the frame to it).
    // (The APP's own element is measured — never the body or the document, which the theme sizes to the frame: a
    // feedback loop.)
    const appEl = document.getElementById("cw-app");
    const tell = () => parent.postMessage({ event: "height", h: Math.ceil(appEl.getBoundingClientRect().height) + 8 }, "*");
    new ResizeObserver(tell).observe(appEl);
    // (A failure in its kind's words: the host says them.)
    const words = e => call("say", String(e && e.message ? e.message : e));
    import(document.currentScript.dataset.src).then(m => m.mount(api, appEl)).catch(e => words(e).then(t => (appEl.textContent = "This app did not start: " + t)));
  `;

  function mount(el, { app, bytes, kinds: own = [] }) {
    if (!KEY.test(app)) throw new Error(`an app's name is a-z, 0-9 and "-": ${app}`);
    const prefix = `${app}/`;
    const mine = new Set(own);
    const frame = document.createElement("iframe");
    // Scripts and forms (a sandbox without forms never fires a form's submit — the app's own handler; posting a form
    // anywhere is refused by its CSP, `form-action 'none'`); no popups (a popup is a request CSP does not stop — data
    // out), no modal loops freezing the page. (Navigating itself away: refused by the page's own frame policy, and the
    // frame removed.)
    frame.sandbox = "allow-scripts allow-forms";
    // (A player in it goes FULLSCREEN — refused by the browser unless the frame allows it. Never the clipboard: a copy
    // is the host's `copy`, on a gesture, capped.)
    frame.allow = "fullscreen";
    frame.title = app;
    frame.style.cssText = "border:0;width:100%;min-height:120px;display:block;background:transparent";
    const csp = "default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'";
    const theme = document.querySelector("style[data-theme]")?.textContent ?? "";
    const picture = blank(app).outerHTML; // (its picture, drawn here: an app's frame of this kind has no icons)
    frame.srcdoc = `<!doctype html><html data-app="${app}"${look()}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
      <style>${theme.replace(/</g, "\\3c ")}</style>
      <style>body{margin:0;font-family:var(--cw-font);color:var(--cw-fg);background:transparent}.cw-app-card{display:grid;gap:4px;padding:var(--cw-space-3);text-decoration:none;color:inherit}
      .cw-excerpt{margin:0;white-space:pre-wrap;font:12px/1.4 var(--cw-font-mono);color:var(--cw-muted);max-height:6em;overflow:hidden}.cw-app-loading{color:var(--cw-muted)}</style></head>
      <style>html,body{height:auto!important;min-height:0!important}#cw-app{display:flow-root}</style>
      <body><template id="cw-own"><span class="round">${picture}</span></template><div id="cw-app"></div><script data-src="data:text/javascript;base64,${b64(bytes)}">${RUNTIME}</script></body></html>`;
    // The SYSTEM's item page, under the frame (for `…/p/<ref>`).
    const system = document.createElement("div");
    el.replaceChildren(frame, system);
    // An app that NAVIGATES its frame away (a second load) is not this app any more: removed.
    let loads = 0;
    frame.addEventListener("load", () => {
      if (++loads > 1) frame.replaceWith(Object.assign(document.createElement("p"), { textContent: `${app} left its page and was closed.` }));
    });

    const where = async () => {
      const at = await (await ctx.require("where")).of({ kinds: own, app });
      return { at, plain: { who: at.who, sub: at.sub, space: at.space ? { id: at.space.id, name: at.space.name ?? null } : null, saved: at.saved, others: at.others, title: at.title, shared: at.shared, base: at.base } };
    };
    // A WRITE (make, edit, remove, copy) only on the person's own gesture: this page's user activation — a click or a key
    // inside the frame activates its ancestors too, so the app cannot fake it.
    // A GESTURE'S CREDIT: a call that arrived while the person had just clicked or typed (`clicked`, below) leaves ONE
    // write for the next 2 minutes — a click that saves after a slow read (a slow node: 30-60 s) is still the person's
    // (audit 10-13: the 5 s activation had run out). Used by the write; a second write needs another gesture.
    const { clicked, gesture, picking, picked } = gestures((...a) => ctx.log(...a));
    // What an app may set on an item: its own fields — never a level, a gate or write rules (the system's).
    const META_DENY = new Set(["level", "gate", "write", "editions", "members"]);
    const cleanMeta = m => Object.fromEntries(Object.entries(m && typeof m === "object" ? m : {}).filter(([k]) => !META_DENY.has(k)).slice(0, 32));
    const sp = async () => (ctx.space && ctx.space !== "discover" ? ((await (await ctx.require("space")).mine.strict()).find(s => s.id === ctx.space) ?? null) : null);
    const offered = async kind => (await ctx.require("audience")).offer({ space: await sp(), kind });
    const ofMine = async ref => {
      const it = await items.get.strict(ref);
      if (!it || !mine.has(it.kind)) throw Object.assign(new Error("not one of this app's items"), { kind: "refused" });
      return it;
    };
    let table = null;
    const tableOf = async () => (table ??= storage.table(APPDATA).catch(e => ((table = null), Promise.reject(e))));
    const own_ = key => {
      if (typeof key !== "string" || !key || key.length > 200) throw new Error("a key is text, 1 to 200 characters");
      return prefix + key;
    };
    const ops = {
      where: async () => (await where()).plain,
      picking, picked,
      read: async ({ saved = false } = {}) => plain((await (await where()).at.read({ kinds: own })).filter(it => mine.has(it.kind))),
      get: async ref => plain(await ofMine(ref)),
      submit: async it => {
        gesture("making an item");
        if (!mine.has(it?.kind)) throw Object.assign(new Error(`this app makes ${[...mine].join(", ") || "nothing"}`), { kind: "refused" });
        const { kind, title, body, audience, meta, write } = it;
        // (Who sees it, comments and votes on it: only what is offered here; nothing said is as this person's Settings say.)
        const o = await offered(kind);
        const [may, rule] = [(list, v) => list.some(([x]) => x === v && v !== "list:new"), { ...o.base }];
        if (audience != null && !may(o.who, audience)) throw Object.assign(new Error("who sees it: not one of the choices here"), { kind: "refused" });
        for (const p of o.picks) for (const a of p.of) {
          const v = write?.[a] ?? "";
          if (!write || v === (o.base[a] ?? "")) continue;
          if (!may(p.options, v) || v === "apart") throw Object.assign(new Error(`${p.label}: not one of the choices here`), { kind: "refused" });
          v ? (rule[a] = v) : delete rule[a];
        }
        return items.submit({ kind, title, body, audience, write: Object.keys(rule).length ? rule : null, meta: cleanMeta(meta), board: ctx.space && ctx.space !== "discover" ? ctx.space : null });
      },
      audience: async kind => {
        if (!mine.has(kind)) throw Object.assign(new Error(`this app makes ${[...mine].join(", ") || "nothing"}`), { kind: "refused" });
        return plain(await offered(kind));
      },
      people: async () => (gesture("choosing people"), (await sp()) ? (await ctx.require("audience")).people(await sp()) : null),
      edit: async (ref, body, meta) => {
        gesture("changing an item");
        const it = await ofMine(ref);
        await items.editItem(ref, body, { meta: { ...cleanMeta(meta), ...Object.fromEntries(Object.entries(it.meta ?? {}).filter(([k]) => META_DENY.has(k))) } });
        return true;
      },
      // Only the person's OWN item (never another's, even where they may moderate).
      removeItem: async ref => {
        gesture("removing an item");
        const it = await ofMine(ref);
        const me = await (await ctx.require("space")).me();
        if (it.by !== me) throw Object.assign(new Error("only your own items"), { kind: "refused" });
        await items.remove(ref);
        return true;
      },
      pageOf: async ref => items.pageOf(ref, [...mine][0]),
      linkOf: async ref => items.linkOf(ref, app),
      // THE APP's ENTRIES: through `where.tabs` — the ONE builder (yours, Saved, Discover and the roles the side panel
      // places them by are the system's); the app gives only its extras and its create.
      tabs: async (extra, opts = {}) => {
        const link = e => ({ label: String(e?.label ?? "").slice(0, 40), href: /^#\//.test(e?.href) ? e.href : undefined, on: !!e?.on });
        const { at } = await where();
        at.tabs((Array.isArray(extra) ? extra : []).slice(0, 10).map(link), { yoursOn: opts.yoursOn !== false, create: opts.create ? link(opts.create) : null });
        return true;
      },
      go: async hash => {
        if (!/^#\/[^\s]*$/.test(String(hash))) throw new Error("only a place in this site (#/…)");
        location.hash = hash;
        return true;
      },
      copy: async text => (gesture("copying"), await (await ctx.require("theme")).copy(String(text).slice(0, 100000)), true),
      say: async message => ctx.say(new Error(message)),
      lib: async name => {
        if (!LIBS.has(name)) throw Object.assign(new Error(`no library "${name}" for apps`), { kind: "refused" });
        return plain(await ctx.require(name));
      },
      rows: async () => {
        const t = await tableOf();
        await t.decided?.();
        return t.rows().filter(r => r.key.startsWith(prefix) && r.value).map(r => ({ key: r.key.slice(prefix.length), value: r.value }));
      },
      // (Its rows: at most 500, each at most 16 KiB.)
      put: async (key, value) => {
        const v = String(value);
        if (v.length > 16384) throw Object.assign(new Error("a row of at most 16 KiB"), { kind: "refused" });
        const t = await tableOf();
        if (!t.rows().some(r => r.key === own_(key)) && t.rows().filter(r => r.key.startsWith(prefix) && r.value).length >= 500) throw Object.assign(new Error("at most 500 rows an app"), { kind: "refused" });
        await t.put(own_(key), v);
        return true;
      },
      remove: async key => (await (await tableOf()).remove(own_(key)), true),
    };
    // CALLS a second, at most (a flood starves the page): past it, refused.
    let budget = 30;
    ctx.every(frame, 1000, () => (budget = 30));
    const onMessage = async e => {
      if (!frame.isConnected) return (removeEventListener("message", onMessage), removeEventListener("craftworks:route", onRoute));
      if (e.source !== frame.contentWindow) return;
      const m = e.data ?? {};
      clicked();
      if (typeof m.id === "number" && budget-- <= 0) return frame.contentWindow?.postMessage({ id: m.id, ok: false, error: "too many calls", kind: "refused" }, "*");
      if (m.event === "height") return void ((frame.style.minHeight = "0"), frame.style.height = `${Math.max(40, Math.min(Number(m.h) || 0, 20000))}px`);
      const { id, op, args = [] } = m;
      if (typeof id !== "number") return;
      const reply = r => frame.contentWindow?.postMessage({ id, ...r }, "*");
      if (!Object.hasOwn(ops, op)) return reply({ ok: false, error: `no such call: ${op}`, kind: "refused" });
      try {
        // (A result's READ STATE goes across: a copy drops an object's own properties.)
        const value = await ops[op](...args);
        reply({ ok: true, value, ...(value?.state ? { state: value.state } : {}) });
      } catch (err) {
        reply({ ok: false, error: String(err?.message ?? err), kind: err?.kind ?? "refused" });
      }
    };
    // THE ROUTE: told to the app; `…/p/<ref>` — the system's item page drawn under it.
    const showSystem = async () => {
      const { plain: w } = await where();
      const m = /(?:^|\/)p\/(.+)$/.exec(w.sub);
      // Its margins are the app area's own (the frame above it brings the app's).
      system.style.padding = m ? "0 var(--cw-gutter) var(--cw-space-3)" : "";
      if (!m) return system.replaceChildren();
      const ref = decodeURIComponent(m[1]);
      system.replaceChildren(await (await ctx.require("item-page")).show(ref, { app, back: w.base }).catch(async err => (await ctx.require("theme")).state(ctx.say(err), { failed: true })));
    };
    const onRoute = async () => {
      if (!frame.isConnected || ctx.route !== `/${app}`) return;
      frame.contentWindow?.postMessage({ event: "route", where: (await where()).plain }, "*");
      showSystem();
    };
    addEventListener("message", onMessage);
    addEventListener("craftworks:route", onRoute);
    showSystem();
    items.onChange(() => frame.isConnected && frame.contentWindow?.postMessage({ event: "changed" }, "*"));
    return frame;
  }

  // THE FRAME RUNTIME (FOUNDATION §3): an app whose module mounts with a `ctx` — `mount(ctx, el)`, as every page here —
  // run in ITS OWN FRAME with the page's own runtime: the same `runtime.js` installed on the frame's ctx (view, cache,
  // total, background, optional, every); `require` gives the SYSTEM's pure and UI packages loaded into the frame by
  // their hash (the same bytes as the page's: `FRAME_LOCAL`), and every other capability as a PROXY whose calls cross
  // here, each refused unless the app's grants name it (`uses`). The page's data signal is relayed in.
  // THE TRUST CORE stays here (the node, the keys, the tables, the identity, the spaces and their items): a frame gets
  // it only as proxies, each call checked. EVERYTHING ELSE — UI, pure libraries, an app's own logic — is loaded into the
  // frame by its hash (as a phone's frameworks into an app's process), its own requires resolved the same way there.
  const HOST = new Set(["node", "slides-window", "storage", "identity", "auth", "keys", "access", "index", "files", "membership", "conversation", "space", "items", "roles", "directory", "lifecycle", "activity", "usage", "upkeep", "edge", "drafts", "installed", "yours", "catalog", "apphost", "places", "login", "blocks", "account", "ordering", "vote-tally", "person", "keep", "video-studio", "moderation", "wiki-pages", "blog-press", "app-settings", "share", "codoc", "publishing", "now-playing", "requests", "bulk", "send-panel", "drive-store", "uploaded", "insert-panel", "upload-parts", "sites", "site-agent", "report-item"]);
  const FRAME_LOCAL = { has: name => !HOST.has(name) };
  const { SOURCE: RUNTIME_CTX } = await ctx.require("frame-runtime");
  // (`bytes`: a module given as it is — a probe's — in place of a package by name.)
  // A SYSTEM PICKER: a sheet of the host's — its choices (`choose(text)`: `[{ label, value }]`, searched as typed where
  // `search` is a string) — giving back the one chosen (null: cancelled). The app never sees the list.
  async function pickSheet(title, choose, search = null, make = null) {
    const sheet = Object.assign(document.createElement("dialog"), { className: "cw-sheet" });
    const box = search == null ? null : Object.assign(document.createElement("input"), { type: "search", className: "field", placeholder: "Find by title", value: search });
    const list = document.createElement("div");
    const close = Object.assign(document.createElement("button"), { type: "button", className: "cw-btn", textContent: "Cancel", onclick: () => sheet.close() });
    let chosen = null;
    // (`make` { label, who (the audience's picker), run(name) → its value }: a new one, by its name, chosen at once.)
    const form = make && Object.assign(document.createElement("form"), { style: "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px" });
    if (form) {
      const name = Object.assign(document.createElement("input"), { className: "field", placeholder: make.label, ariaLabel: make.label, required: true, maxLength: 120, style: "flex:1;min-width:0" });
      const go = Object.assign(document.createElement("button"), { type: "submit", className: "cw-btn primary", textContent: "Create" });
      form.append(name, go, ...(make.who ? [make.who.seen, Object.assign(make.who.more, { style: "flex:1 0 100%" })] : []));
      form.onsubmit = async e => {
        e.preventDefault();
        if (!name.value.trim()) return;
        go.disabled = true;
        await make.run(name.value.trim()).then(v => ((chosen = v), sheet.close()), err => ((go.disabled = false), (name.value = ""), (name.placeholder = ctx.say(err))));
      };
    }
    sheet.append(Object.assign(document.createElement("h3"), { textContent: title }), ...(form ? [form] : []), ...(box ? [box] : []), list, close);
    document.body.append(sheet);
    const fill = async () => {
      const got = await choose(box?.value ?? "");
      list.replaceChildren(...(got.length ? got.map(c => Object.assign(document.createElement("button"), { type: "button", className: "cw-btn", style: "display:block;width:100%;text-align:left;margin:2px 0", textContent: c.label, onclick: () => ((chosen = c.value), sheet.close()) })) : make ? [] : [Object.assign(document.createElement("p"), { className: "none", textContent: "Nothing to choose here." })]));
    };
    if (box) box.oninput = () => ctx.background("apphost: picker", fill());
    await fill();
    sheet.showModal();
    await new Promise(done => sheet.addEventListener("close", done, { once: true }));
    sheet.remove();
    return chosen;
  }
  // WHAT THE PAGE WAITS FOR (`steps`), for the theme in an app's frame: words of kinds alone, never of what is in them.
  function handSteps(frame) {
    const on = e => (frame.isConnected ? frame.contentWindow?.postMessage({ event: "steps", detail: e.detail }, "*") : removeEventListener("craftworks:steps", on));
    addEventListener("craftworks:steps", on);
  }
  function mountCtx(el, { app, module = null, bytes = null, uses = [], domains = [] }) {
    if (!KEY.test(app)) throw new Error(`an app's name is a-z, 0-9 and "-": ${app}`);
    // ITS GRANTS, CALL BY CALL (`capability.method`, what its code calls — `tools/app-check.mjs`): a capability is
    // reachable when any of its calls is granted, and each call only when it is itself. A call refused is said in the
    // trace (a call the check could not see shows here, by name).
    const calls = new Set(uses);
    const granted = new Set([...calls].map(c => c.slice(0, c.indexOf(".") >>> 0)).filter(Boolean));
    // WHAT IT MAY LIST: items of its own domains (`domains`; "*": every kind — Drive). An item by its REFERENCE is any
    // kind's (holding the reference is the permission: a linked post, a bundle's members, what was saved).
    const reads = new Set(domains);
    const LISTS = { "items.list": 2, "items.inPlaces": 1, "items.front": 0 };
    const checkKinds = async (call, args) => {
      if (!Object.hasOwn(LISTS, call) || reads.has("*")) return;
      const asked = args[LISTS[call]];
      if (asked == null) throw refuse(`${call} of every kind`, "not its kinds");
      const K = await ctx.require("kinds");
      // (By its POLICY domain — what a manifest's `needs` and a space's capabilities name: a caption's is "caption".)
      const off = [].concat(asked).filter(k => !reads.has(K.policyDomain(k)));
      if (off.length) throw refuse(`${call} of ${off.join(", ")}`, "not its kinds");
    };
    const refuse = (what, why) => (ctx.log("bridge: refused", { what: `${app}: ${what} (${why})` }), Object.assign(new Error(`${app} is not granted ${what}`), { kind: "refused" }));
    const { clicked, gesture, picking, picked, during } = gestures((...a) => ctx.log(...a));
    // WHAT CROSSES THE BRIDGE (as a phone's IPC parcel): DATA BY VALUE — structured clone, so a Map, a Set, bytes stay
    // what they are; a read's state (a total read's \`.state\`) kept with it — and a FUNCTION BY REFERENCE: a handle
    // whose calls come back here (a place's steps, an unsubscribe), each a write only on a gesture, as any call. A live
    // object (an element, a binding's handle) is not sent. The frame's own functions (a callback it passes) come here
    // as handles too, called back in the frame.
    // ONE HANDLE PER FUNCTION (`ids`), held until the frame lets go of it (`release`, from its FinalizationRegistry) —
    // never evicted while the frame may still call it. (11-03, measured: a guest's Discover board made 4,000 handles in
    // three minutes — a place's ~48 steps sent again on every read — and the oldest were dropped under a cap: "this step
    // is gone", gate102-1.) COUNTED: the host counts each send of an id, the frame's release says how many it received —
    // a release in flight while the same id is sent again frees nothing (an uncounted release took a later send, measured).
    const handles = new Map(); // id → { f, name }
    const ids = new WeakMap(); // function → its id
    const sent = new Map(); // id → sends not yet released
    let handleN = 0;
    const OPEN = v => ArrayBuffer.isView(v) || v instanceof ArrayBuffer || v instanceof Date || v instanceof Blob;
    const marshal = (v, name, depth = 0) => {
      if (typeof v === "function") {
        let id = ids.get(v);
        if (id == null || !handles.has(id)) ids.set(v, (id = ++handleN)), handles.set(id, { f: v, name });
        sent.set(id, (sent.get(id) ?? 0) + 1);
        return { __cwfn: id };
      }
      if (v == null || typeof v !== "object") return v;
      // A PROMISE (a place's `settled`, a person's `ready`): a handle the frame awaits.
      if (v instanceof Promise) return marshal(() => v, name);
      if (depth > 16) return null;
      if (OPEN(v)) return v;
      let out;
      if (Array.isArray(v)) out = v.map(x => marshal(x, name, depth + 1));
      else if (v instanceof Map) out = new Map([...v].map(([k, x]) => [marshal(k, name, depth + 1), marshal(x, name, depth + 1)]));
      else if (v instanceof Set) out = new Set([...v].map(x => marshal(x, name, depth + 1)));
      else if ([Object.prototype, null].includes(Object.getPrototypeOf(v))) out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, marshal(x, k, depth + 1)]));
      else return null;
      return Object.getOwnPropertyDescriptor(v, "state")?.enumerable === false ? { __cwstate: plain(v.state), v: out } : out;
    };
    // A SYNC ANSWER across the bridge (the host's function gave a value, not a promise): in the frame it is a promise
    // all the same — said once per name in the trace, where an app may still use it as a value (fx 10-16: a place's
    // `mayEdit()` read as true).
    const syncNames = new Set();
    const syncSaid = (name, v) => {
      if (!(v && typeof v.then === "function") && !syncNames.has(name)) syncNames.add(name), ctx.log("bridge: a sync call", { what: `${app}: ${name}` });
      return v;
    };
    // (`false` once the frame is gone: whoever keeps calling it lets it go.)
    const callback = id => (...args) => frame.isConnected && (frame.contentWindow?.postMessage({ event: "cb", id, args: marshal(args, "callback") }, "*"), true);
    const unmarshal = v => {
      if (v == null || typeof v !== "object" || OPEN(v)) return v;
      if (Array.isArray(v)) return v.map(unmarshal);
      if (v instanceof Map) return new Map([...v].map(([k, x]) => [unmarshal(k), unmarshal(x)]));
      if (v instanceof Set) return new Set([...v].map(unmarshal));
      if (typeof v.__cwcb === "number") return callback(v.__cwcb);
      // A place on the app's screen (an element it passed): an anchor at the same place on this page.
      if (v.__cwrect === 1) {
        const f = frame.getBoundingClientRect();
        const n = k => Number(v[k]) || 0;
        const r = { left: f.left + n("left"), top: f.top + n("top"), right: f.left + n("right"), bottom: f.top + n("bottom"), width: n("width"), height: n("height") };
        // (On the page while the app's frame is: what a clock on it — `ctx.every` — runs by.)
        return { getBoundingClientRect: () => ({ ...r, x: r.left, y: r.top }), get isConnected() { return frame.isConnected; } };
      }
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unmarshal(x)]));
    };
    // A READ (by its exact name) needs no gesture; EVERY OTHER call — a capability's or a handle's (a step a call gave
    // back, named by its key) — only on the person's gesture. Fails closed: a read not named here is refused until named
    // (a visible refusal), never a write let through because its name was not on a list (fx 10-15: \`delegate\` was not).
    const READS = new Set(["bagOf", "href", "get", "list", "feed", "placeOf", "uploadPlace", "readsAnyone", "isPublic", "read", "of", "ofPublic", "find", "mine", "me", "account", "shown", "name", "nameEl", "handle", "card", "levelOf", "vouchedOf", "publicOf", "devices", "isListed", "view", "attached", "inPlaces", "mayWriteOn", "mayWrite", "spaceOf", "pollView", "proposalView", "inSpace", "people", "personal", "tagsOf", "pageOf", "appOf", "graphOf", "participation", "delegationChains", "onChange", "onAdding", "adding", "stillToAdd", "plan", "compare", "onChecked", "onDevices", "followable", "credToCite", "policy", "policyIn", "policiesAt", "members", "role", "allowsIn", "can", "config", "enabled", "capabilities", "apps", "tableOf", "owner", "answer", "rows", "held", "loaded", "covered", "spaceIdOf", "linkOf", "refOf", "loginNeeded", "level", "settled", "ready",
      // (10-16, from what the framed apps' code calls — and the methods of what those calls return.)
      "allows", "asked", "askedCodes", "boardOf", "boards", "following", "history", "mayOpen", "outsideOf", "personalPolicy",
      // (12-29, Builder: a draft is saved, and an agent the person let in is answered, with no click; both only ever touch
      // that draft. Publishing, deleting and letting in are writes.)
      "load", "picture", "weigh", "isShown", "urlOf", "keepDraft", "keepPicture", "saved", "arrived", "underway", "linkOf", "replyAgent", "letOut", "connector",
      "pins", "labels", "people", "prefs", "progress", "publicIn", "publicSpace", "publicSpaces", "range", "reaches", "visible", "waiting", "page", "pages",
      "has", "is", "at", "about", "refs", "lists", "roles", "domains", "acts", "mayEdit", "needsReview", "front", "review", "drafts", "thread", "probe", "editorAt",
      "opened", "reading", "played", "pageOpened", "onScreen", "showing", "settings", "policyIn", "config",
      // (10-20: Docs — a document's text and marks as they are now, `codoc.state`.)
      "state",
      // (10-30, a person's Drive: `share.groups` — the item groups they are in — refused as a write.)
      "groups", "isShared", "parentId",
      // (10-30, the frame sweep: an item page's editions section, a mention's people, a video's id; mail's reads.)
      "section", "mentionable", "videoId", "mailbox", "accepts", "addresses",
      // (10-30, the frame rules: an id made, bytes as hex — pure; an audience list made with no click was refused.)
      "hex", "newHex",
      // (12-25: what an upload that goes on in the page gave, `publishing`.)
      "result",
      // (12-25: the one audio of the page, `now-playing`: that something else plays now, that its cover is on the screen, where a page's
      // video is and that its page has it back; what is half played.)
      "hush", "inSight", "lent", "takeBack", "recent", "showQueue",
      // (12-25: the public catalogs, `catalog`: the names of one, and which of these items are under a name.)
      "names", "check", "known",
      // (12-27: what people ask for, `requests`: whether it is asked for or here already, one by its reference.)
      "same", "one",
      // (12-29: a Drive's folders, and the Drives one may pick from, `drive-store`.)
      "folders", "drives",
      // (12-30: a permanent copy's file, `sites`: the person's own, to save.)
      "copyFile",
      // (12-30: whether a space just joined still waits for its keys, `space`.)
      "awaited", "lost",
      // (01-02: whether a moderator removed it, and why, `items`; whether an item is one to report, `report-item`.)
      "removal", "may",
      // (12-30: a space refused from outside, looked at again by the page, `roles`.)
      "openLater",
      // (12-31: what wiki pages listed from many wikis say, `wiki-pages`.)
      "texts",
      // (2027-01-02: what is still added to a video, and the pictures of one picked, `video-studio`; the window a person opened, `slides-window`.)
      "still", "frames", "toSlide", "endSlides", "here"]); // (`codoc.here`: where this person is in a document open here, said as the others are read)
    // THE WRITES (the person's gesture): every call an app's frame makes that is not a READ is named here — the build's
    // frame rules (`tools/app-check.mjs`) fail a call on neither list, so a read is never refused for want of a name
    // (10-30: \`share.groups\`, \`editions.section\` were). The gate itself: anything not a READ.
    const WRITES_DECLARED = new Set(["appPage", "goOn", "playAll", "rename", "approve", "publish", "saveDraft", "setFront", "create", "mark", "set", "splice", "fill", "cancelJoin", "joinLevel", "joinOpen", "adopt", "put", "attach", "comment", "editItem", "remove", "signal", "submit", "vote", "watched", "session", "open", "openMention", "moveTo", "track", "trackItem", "make", "createPoll", "setOpen", "copyToMine", "propose", "begin", "retry", "forget", "play", "toggle", "step", "seek", "enqueue", "ask", "withdraw", "notThis", "setAudience", "edit", "seen", "add", "note", "upload", "mkdir", "move", "openly", "letIn", "show", "pin", "takeDown"]);
    void WRITES_DECLARED;
    const WRITES = { test: name => !READS.has(name) };
    // The files this frame READ through its door (by their root), and the calls that read one.
    const readHere = new Set();
    const READ_FILE = new Set(["get", "range", "chunk", "stream"]);
    const frame = document.createElement("iframe");
    frame.sandbox = "allow-scripts allow-forms";
    // (A player in it goes FULLSCREEN — refused by the browser unless the frame allows it. Never the clipboard: a copy
    // is the host's `copy`, on a gesture, capped.)
    // (…and goes on with SOUND where it was playing a moment ago: a video its page has back from the small window.)
    frame.allow = "fullscreen; autoplay *";
    frame.title = app;
    frame.style.cssText = "border:0;width:100%;min-height:120px;display:block;background:transparent";
    const csp = "default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'";
    frame.srcdoc = `<!doctype html><html data-app="${document.documentElement.dataset.app ?? ""}"${look()}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
      <style>html,body{height:100%;margin:0;background:transparent}body{overflow-y:auto}#cw-app{display:flow-root}</style></head>
      <body><div id="cw-app"></div><script>${RUNTIME_CTX}</script></body></html>`;
    // EVERY APP FILLS ITS AREA, as Chat (owner 10-21: "every app should be like chat"): the frame the whole area, its
    // own page scrolling inside it — never a frame as tall as its content in a scrolling host.
    el.classList.add("cw-fill");
    frame.dataset.unseen = ""; // (until the app says its content is there: the loader times the page by it)
    frame.style.height = "100%";
    frame.style.minHeight = "0";
    el.replaceChildren(frame);
    const whereNow = () => ({ route: ctx.route, sub: ctx.sub ?? "", space: ctx.space ?? null });
    const ops = { picking, picked, // (a file chosen: `gestures`)
      // (The site's apps, as data: what `where` reads to know an app's places — its public side, its views.)
      boot: async () => ({ where: { ...whereNow(), apps: plain(ctx.apps ?? []), site: `${location.origin}${location.pathname}` }, runtime: b64(await ctx.runtimeBytes()), app: b64(bytes ?? (await ctx.packageOf(module)).bytes) }),
      // A SYSTEM package (the same bytes as the page's) loaded in the frame; a capability the app is granted: a proxy.
      pkg: async name => {
        if (FRAME_LOCAL.has(name)) {
          const p = await ctx.packageOf(name);
          return { local: true, kind: p.kind, b64: b64(p.bytes) };
        }
        if (!granted.has(name)) throw refuse(`"${name}"`, "not granted");
        // A capability with SYNC HELPERS (its module's `frame` export): its bytes, so the frame runs the same helpers.
        const p = await ctx.packageOf(name);
        // Its CONSTANTS (what it gives that is not a call — a type's name, a limit): with the proxy, as values.
        const c = await ctx.require(name);
        const consts = c && typeof c === "object" ? marshal(Object.fromEntries(Object.entries(c).filter(([, v]) => typeof v !== "function" && !(v instanceof Promise))), name) : {};
        return { local: false, consts, ...(/\bexport (async )?function frame\(/.test(new TextDecoder().decode(p.bytes)) ? { b64: b64(p.bytes) } : {}) };
      },
      cap: async (name, method, args, strict) => {
        if (!calls.has(`${name}.${method}`)) throw refuse(`${name}.${method}`, "not one of its calls");
        await checkKinds(`${name}.${method}`, Array.isArray(args) ? args : []);
        // A VIEW COUNTED (`usage.trackItem`) of files this frame READ through its door needs no gesture: the count is the
        // reading. Of any other file, a gesture (an app never inflates a file's count).
        const viewOfRead = name === "usage" && method === "trackItem" && Array.isArray(args?.[1]) && args[1].length > 0 && args[1].every(f => f?.root && readHere.has(String(f.root)));
        if (WRITES.test(method) && !viewOfRead) gesture(`${name}.${method}`);
        // A VISITOR LOGS IN from an app: the PAGE starts again with them (`login`'s own rule), not only the app's frame.
        if (name === "login" && method === "session" && !(await (await ctx.require("space")).me())) {
          dispatchEvent(new CustomEvent("craftworks:login-needed"));
          return null;
        }
        const c = await ctx.require(name);
        const f = c && Object.hasOwn(c, method) ? c[method] : undefined; // (its own calls only: never its prototype's)
        if (typeof f !== "function") throw Object.assign(new Error(`${name} has no call "${method}"`), { kind: "refused" });
        const out = marshal(await during(WRITES.test(method), () => syncSaid(`${name}.${method}`, (strict && typeof f.strict === "function" ? f.strict : f).apply(c, unmarshal(Array.isArray(args) ? args : [])))), method);
        // (A file READ — the call answered — is one this frame may count a view of.)
        if (name === "files" && READ_FILE.has(method) && args?.[0]?.root) readHere.add(String(args[0].root));
        return out;
      },
      // A HANDLE the frame no longer holds (its proxy collected, `n` the sends it had received): let go of once every send is.
      release: async (id, n) => {
        const left = (sent.get(id) ?? 0) - (Number(n) || 0);
        if (left > 0) sent.set(id, left);
        else sent.delete(id), handles.delete(id);
        return true;
      },
      // A HANDLE called (a function a call gave back).
      fn: async (id, args) => {
        const h = handles.get(id);
        if (!h) throw Object.assign(new Error("this step is gone: open it again"), { kind: "refused" });
        if (WRITES.test(h.name)) gesture(h.name);
        return marshal(await during(WRITES.test(h.name), () => syncSaid(h.name, h.f(...unmarshal(Array.isArray(args) ? args : [])))), h.name);
      },
      log: async (step, detail) => (ctx.log(`${app}: ${String(step).slice(0, 40)}`, detail), true),
      // A COPY (the bar's Share): the host writes the clipboard, on the person's gesture, capped — never the frame.
      copy: async text => (gesture("copying"), await (await ctx.require("theme")).copy(String(text).slice(0, 100000)), true),
      // (An app that did not open for whoever is here says why; to a visitor the page says it, with Log in — the loader's.)
      say: async (message, kind) => {
        const text = ctx.say(Object.assign(new Error(message), { kind }));
        if (kind === "refused-expected" || kind === "login-needed") dispatchEvent(new CustomEvent("craftworks:refused", { detail: text }));
        return text;
      },
      // A FILE SAVED to the person's device (`ctx.save`): the host starts the download, on the person's gesture.
      save: async (name, blob) => {
        gesture("saving a file");
        if (!(blob instanceof Blob)) throw refuse("saving", "not a file");
        (await ctx.require("theme")).save(String(name), blob);
        return true;
      },
      // PRINTED (`ctx.print`): on a page of its own, which runs nothing of the app's and reaches nothing (`theme.print`).
      print: async (title, html, css) => {
        gesture("printing");
        (await ctx.require("theme")).print(String(title), String(html), String(css));
        return true;
      },
      // A SYSTEM PAGE the host draws in the app's place: its SETTINGS in a space (`where.settings`, the same page an
      // app in the page shows) — the frame hidden while the address stays there.
      system: async (page, { kind, yours, ref, outside = null, saved = true, item = "", by = null, url = "", text = "" } = {}) => {
        // WHAT PEOPLE CAN RELY ON (`theme.relyOn`): that one address, in a tab of its own.
        if (page === "rely-on") return gesture("opening a page"), window.open((await ctx.require("theme")).RELY_ON, "_blank", "noopener"), true;
        // A LINK OUT of this app, pressed in the frame: the page asks, showing the whole address (`links.sheet`) — the frame
        // opens nothing itself (a new window is a request that carries data out). One's own, in Bookmarks: opened at once.
        if (page === "link") {
          gesture("opening a link");
          const links = await ctx.require("links");
          const it = app === "bookmarks" && ref ? await ctx.optional("apphost: a kept link", items.get(String(ref)), () => null) : null;
          const me = it && (await (await ctx.require("space")).me());
          const l = links.parse(url);
          await links.sheet(String(url).slice(0, 4096), { text: String(text).slice(0, 300), own: !!l && it?.kind === "link" && it.by === me && links.parse(it.meta?.url)?.url === l.url });
          return true;
        }
        // "ADD TO…" after Save (`save-panel`): the page's own panel, over the button in the frame — its ticks are the person's.
        if (page === "save-panel") {
          gesture("adding to a folder");
          const f = frame.getBoundingClientRect();
          const n = k => Number(by?.[k]) || 0;
          const rect = by && { left: f.left + n("left"), top: f.top + n("top"), bottom: f.top + n("bottom") };
          return (await ctx.require("save-panel")).open({ ref: String(ref), kind: String(item) }, null, { saved: !!saved, at: rect });
        }
        // A FREENET SITE's NAME (`links.nameOf`), asked of the node where an address was typed.
        if (page === "link-name") {
          gesture("asking a site's name");
          return (await ctx.require("links")).nameOf(String(url));
        }
        // A BUNDLE of yours to add an item to (an item page's "Add to a bundle"), or a new one with it: added here, by the
        // person's choice in the sheet; the app is given its name (null: cancelled).
        if (page === "pick-bundle") {
          const bundles = await ctx.require("bundles");
          const list = (await bundles.mineFor(String(ref))).filter(b => !b.playlist && !b.folder);
          const who = await (await ctx.require("audience")).picker({ space: null, kind: "bundle" });
          const run = async title => (await bundles.make(title, null, { audience: who.value(), write: who.write(), members: [String(ref)] }), { title });
          const got = await pickSheet("Add to a bundle", async () => list.map(b => ({ label: `${b.title} · ${b.n} item${b.n === 1 ? "" : "s"}${b.has ? " ✓" : ""}`, value: b })), null, { label: "New bundle's name", who, run });
          if (got?.ref && !got.has) await bundles.add(got.ref, String(ref));
          return got?.title ?? null;
        }
        if (page !== "settings") throw Object.assign(new Error(`no such system page: ${page}`), { kind: "refused" });
        const at = await (await ctx.require("where")).of({ kind: String(kind ?? ""), app: String(ctx.route).replace(/^\//, ""), yours: String(yours ?? "Yours") });
        const box = document.createElement("div");
        box.className = "cw-system-page";
        frame.after(box);
        frame.hidden = true;
        const back = () => (box.remove(), (frame.hidden = false), removeEventListener("craftworks:route", back));
        addEventListener("craftworks:route", back);
        await at.settings(box);
        return true;
      },
      // ITS NAVIGATION: a place in this site (#/…), routed by the page.
      go: async href => (/^#\/[^\s]*$/.test(href) && (location.hash = href), true),
      // THE ADDRESS follows what the app has open (as Chat's its channel): this app's own only, nothing mounted again.
      stay: async href => {
        const app = x => /^#(?:\/s\/[^/\s]+)?(\/[^/\s]+)(?:\/\S*)?$/.exec(x)?.[1];
        if (!app(href) || app(href) !== app(location.hash)) return false;
        history.replaceState(history.state, "", href);
        dispatchEvent(new CustomEvent("craftworks:address"));
        return true;
      },
      // ITS MENU (the frame's `where`): its entries, to the side panel through the one door (`where.menu`); an entry
      // that runs something is run in the frame (`run`: its number) when chosen here.
      actions: async entries => {
        const word = (x, re) => (typeof x === "string" && re.test(x) ? x : undefined);
        const line = (e, deep) => ({
          label: String(e?.label ?? "").slice(0, 40),
          href: /^#\//.test(e?.href) ? e.href : undefined,
          on: !!e?.on,
          end: !!e?.end,
          role: ["home", "find", "you", "here", "add", "foot", "create"].includes(e?.role) ? e.role : undefined,
          icon: word(e?.icon, /^[a-z]{1,20}$/),
          who: word(e?.who, /^did:[\w:]{1,120}$/),
          face: word(e?.face, /^[\w:-]{1,120}$/),
          count: Number.isInteger(e?.count) ? e.count : 0,
          ...(Array.isArray(e?.menu) && deep ? { menu: e.menu.slice(0, 16).map(m => line(m, false)) } : {}),
          ...(Number.isInteger(e?.run) ? { run: () => frame.contentWindow?.postMessage({ event: "run", i: e.run }, "*") } : {}),
        });
        const list = (Array.isArray(entries) ? entries : []).slice(0, 60).map(e => line(e, true));
        (await ctx.require("where")).menu(list);
        return true;
      },
      failed: async (step, message, kind, what) => (ctx.failed(`${app}: ${String(step).slice(0, 40)}`, Object.assign(new Error(message), { kind }), what), true),
    };
    // A RUNAWAY FRAME is slowed, never a list broken: past 400 calls in a second, a call WAITS for the next second
    // (a long list's cards each ask a few things — fx 10-16: 60 a second refused Discover's).
    const PER_SECOND = 400;
    let budget = PER_SECOND;
    let refill = [];
    ctx.every(frame, 1000, () => ((budget = PER_SECOND), refill.splice(0).forEach(go => go())));
    const turn = () => (budget-- > 0 ? null : new Promise(go => refill.push(go)).then(turn));
    const onMessage = async e => {
      if (!frame.isConnected) return (removeEventListener("message", onMessage), removeEventListener("craftworks:data", onData), removeEventListener("craftworks:route", onRoute));
      if (e.source !== frame.contentWindow) return;
      const m = e.data ?? {};
      clicked();
      if (m.event === "seen") return void delete frame.dataset.unseen;
      if (m.event === "height") return void (!el.classList.contains("cw-fill") && (frame.style.height = `${Math.max(120, Math.min(Number(m.h) || 0, 20000))}px`));
      // An app with panes of its own: the frame fills the area (the theme's `cw-fill`), each pane scrolling itself.
      if (m.event === "fill") return void (el.classList.add("cw-fill"), (frame.style.height = ""), (frame.style.minHeight = "0"));
      const { id, op, args = [] } = m;
      if (typeof id !== "number") return;
      const reply = r => frame.contentWindow?.postMessage({ id, ...r }, "*");
      await turn();
      if (!Object.hasOwn(ops, op)) return reply({ ok: false, error: `no such call: ${op}`, kind: "refused" });
      try {
        // (A result's READ STATE goes across: a copy drops an object's own properties.)
        const value = await ops[op](...args);
        reply({ ok: true, value, ...(value?.state ? { state: value.state } : {}) });
      } catch (err) {
        reply({ ok: false, error: String(err?.message ?? err), kind: err?.kind ?? "refused" });
      }
    };
    const onData = () => frame.contentWindow?.postMessage({ event: "data" }, "*");
    const onRoute = () => frame.contentWindow?.postMessage({ event: "route", where: whereNow() }, "*");
    addEventListener("message", onMessage);
    addEventListener("craftworks:data", onData);
    addEventListener("craftworks:route", onRoute);
    handSteps(frame);
    return frame;
  }

  return { mount, mountCtx };
}
