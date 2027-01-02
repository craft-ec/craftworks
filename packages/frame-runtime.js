// THE FRAME RUNTIME's BOOTSTRAP (FOUNDATION §3): the script an app's frame starts with — the machinery of the frame as
// the loader is the page's: it asks the host for the RUNTIME (`runtime.js`, installed on the frame's ctx) and the app's
// module, gives `require` (the system's packages loaded by hash, every other capability a proxy to the host), relays
// the host's data and route signals, and mounts the app with `mount(ctx, el)`. Its own calls home (a log line, a report)
// never stop the frame. Run as an inline script of the frame (`apphost.mountCtx`).
export const SOURCE = `
    const waiting = new Map(); let n = 0;
    // WHAT CROSSES (the host's marshal, mirrored): data by value, a function by reference — the host's a call back
    // there, the frame's own (a callback it passes) kept here by number.
    const cbs = new Map(); let cbN = 0;
    const out = v => {
      if (typeof v === "function") { cbs.set(++cbN, v); return { __cwcb: cbN }; }
      // An ELEMENT (a menu's anchor): where it is on the app's screen — the host places what it draws there.
      if (v instanceof Element) { const r = v.getBoundingClientRect(); return { __cwrect: 1, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; }
      if (v == null || typeof v !== "object" || ArrayBuffer.isView(v) || v instanceof ArrayBuffer || v instanceof Date || v instanceof Blob) return v;
      if (Array.isArray(v)) return v.map(out);
      if (v instanceof Map) return new Map([...v].map(([k, x]) => [out(k), out(x)]));
      if (v instanceof Set) return new Set([...v].map(out));
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, out(x)]));
    };
    // ONE PROXY PER HANDLE, and the host told when it is collected — with how many sends of it arrived (the host frees
    // it once every send is released: a send crossing a release frees nothing).
    const proxies = new Map(); // id → WeakRef(proxy)
    const received = new Map(); // id → sends arrived since the last release
    const gone = typeof FinalizationRegistry === "function" ? new FinalizationRegistry(id => { if (!proxies.get(id)?.deref()) { const k = received.get(id) ?? 0; proxies.delete(id); received.delete(id); call("release", id, k).catch(() => {}); } }) : null;
    const proxyOf = id => {
      received.set(id, (received.get(id) ?? 0) + 1);
      const live = proxies.get(id)?.deref();
      if (live) return live;
      const f = (...args) => call("fn", id, args);
      proxies.set(id, new WeakRef(f));
      gone?.register(f, id);
      return f;
    };
    const back = v => {
      if (v == null || typeof v !== "object" || ArrayBuffer.isView(v) || v instanceof ArrayBuffer || v instanceof Date || v instanceof Blob) return v;
      if (Array.isArray(v)) return v.map(back);
      if (v instanceof Map) return new Map([...v].map(([k, x]) => [back(k), back(x)]));
      if (v instanceof Set) return new Set([...v].map(back));
      if (typeof v.__cwfn === "number") return proxyOf(v.__cwfn);
      if (v.__cwstate && "v" in v) { const x = back(v.v); if (x && typeof x === "object") Object.defineProperty(x, "state", { value: v.__cwstate, enumerable: false }); return x; }
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)]));
    };
    const call = (op, ...args) => new Promise((resolve, reject) => { const id = ++n; waiting.set(id, { resolve: v => resolve(back(v)), reject }); parent.postMessage({ id, op, args: out(args) }, "*"); });
    addEventListener("message", e => {
      if (e.source !== parent) return;
      const m = e.data ?? {};
      if (m.event === "data") return dispatchEvent(new CustomEvent("craftworks:data"));
      if (m.event === "steps") return dispatchEvent(new CustomEvent("craftworks:steps", { detail: m.detail }));
      if (m.event === "run") return runs[m.i]?.();
      if (m.event === "cb") return cbs.get(m.id)?.(...back(m.args ?? []));
      if (m.event === "route") return Object.assign(ctx, m.where), dispatchEvent(new CustomEvent("craftworks:route"));
      const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id);
      // An answer's read state marked by the RUNTIME's \`ctx.stated\` — installed from the BOOT answer itself, so an answer
      // with no state (boot, a package) is taken as it is (10-25: every frame called it on boot's answer, threw, and no
      // app ever drew).
      m.ok ? w.resolve(m.state ? ctx.stated(m.value, m.state) : m.value) : w.reject(Object.assign(new Error(m.error), { kind: m.kind }));
    });
    const fromB64 = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
    const importB64 = b => import("data:text/javascript;base64," + b);
    const loaded = new Map();
    // A CAPABILITY's PROXY: each method a call to the host (its .strict too).
    // Its SYNC HELPERS (the module's own \`frame(cap, ctx)\`, the same bytes the host runs) answer here.
    const proxy = (name, helpers = {}) => new Proxy({}, { get: (_, m) => {
      if (m === "then" || typeof m === "symbol") return undefined;
      if (Object.hasOwn(helpers, m)) return helpers[m];
      const f = (...args) => call("cap", name, m, args, false);
      f.strict = (...args) => call("cap", name, m, args, true);
      return f;
    } });
    const require = name => {
      if (!loaded.has(name)) loaded.set(name, (async () => {
        const p = await call("pkg", name);
        if (!p.local) {
          const helpers = { ...(p.consts || {}) };
          if (!p.b64) return proxy(name, helpers);
          const cap = proxy(name, helpers);
          Object.assign(helpers, await (await importB64(p.b64)).frame(cap, ctx));
          return cap;
        }
        if (p.kind === "bytes") return fromB64(p.b64);
        const mod = await importB64(p.b64);
        return p.kind === "service" ? mod.start(ctx) : mod;
      })().catch(e => (loaded.delete(name), Promise.reject(e))));
      return loaded.get(name);
    };
    const ctx = { params: new URLSearchParams(), route: "", sub: "", space: null, actions: {}, apps: [], require,
      log: (step, detail = {}) => call("log", step, JSON.parse(JSON.stringify(detail ?? {}))).catch(() => {}),
      failed: (step, e, what = "") => call("failed", step, String(e && e.message ? e.message : e), e && e.kind, what).catch(() => {}),
      say: e => String(e && e.message ? e.message : e),
      // A COPY to the clipboard: the host's (its gesture check and cap) — a frame is never given the clipboard itself.
      copy: text => call("copy", String(text)),
      // A FILE for the person to keep: the host's too (a frame may start no download).
      save: (name, blob) => call("save", String(name), blob),
      // PRINTED: plain HTML and its look, by the host (a frame may not print).
      print: (title, html, css) => call("print", String(title), String(html), String(css || "")),
      // A SYSTEM PAGE (an app's settings in a space): drawn by the host in the app's place.
      system: (page, opts) => call("system", page, opts),
      // THE ADDRESS of what is open already (a new item saved: its own, for a reload or a link): changed, the app kept.
      stay: href => call("stay", String(href)) };
    globalThis.app = ctx;
    // A FILE PICKER opened by a click, and a file chosen in it: told, so what is written of it is still that click's. (The press
    // itself too: the browser takes the click away as it opens the picker, before a word of it could be looked at.)
    for (const t of ["pointerdown", "pointerup", "keydown"]) addEventListener(t, e => { if (!e.key || e.key === "Enter" || e.key === " ") parent.postMessage({ event: "press" }, "*"); }, true);
    addEventListener("click", e => { if (e.target?.matches?.("input[type=file]")) call("picking"); }, true);
    addEventListener("change", e => { if (e.target?.matches?.("input[type=file]")) call("picked"); }, true);
    // ITS NAVIGATION is the page's: a link to a place (#/…) or a hash set by the app goes to the host, which routes.
    addEventListener("click", e => {
      const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      const href = a ? a.getAttribute("href") : "";
      // (A name or a button WITHIN a card that is a link has a click of its own: left to it. One that does nothing with
      // it: the link is followed by the browser, a hash set, told below.)
      const own = a && e.target.closest("button, .by");
      if (own && own !== a && a.contains(own)) return;
      if (href && href.startsWith("#/")) { e.preventDefault(); call("go", href).catch(() => {}); }
      // (A link OUT: the page asks before it is opened — a frame opens no window. It was a click that did nothing.)
      else if (href && /^https?:/i.test(href) && !a.hasAttribute("download")) { e.preventDefault(); call("system", "link", { url: href, text: a.textContent.slice(0, 300), ref: a.dataset.link || null }).catch(() => {}); }
    }, true);
    addEventListener("hashchange", () => { if (location.hash.startsWith("#/")) call("go", location.hash).catch(() => {}); });
    // ITS MENU: what its where.tabs / where.menu set, handed to the host (an entry's run kept here by number).
    let runs = [];
    addEventListener("craftworks:actions", () => {
      runs = [];
      const plain = e => { const x = { label: e.label, href: e.href, on: e.on, end: e.end, role: e.role, icon: e.icon, who: e.who, face: e.face, count: e.count, menu: e.menu?.map(plain) }; if (typeof e.run === "function") (x.run = runs.length), runs.push(e.run); return x; };
      const entries = (ctx.actions[ctx.route] ?? []).map(plain);
      call("actions", entries).catch(() => {});
    });
    const appEl = document.getElementById("cw-app");
    // ITS SIZE: a page as tall as what it shows (the host's area scrolls it) — or, an app with panes of its own
    // (\`cw-fill\`, as Board's), the whole area, each pane scrolling itself.
    let filled = false;
    let opening = null; // (said in its place while it has drawn nothing yet)
    const tell = () => !filled && parent.postMessage({ event: "height", h: Math.ceil(appEl.getBoundingClientRect().height + (opening ? opening.getBoundingClientRect().height : 0)) + 8 }, "*");
    new ResizeObserver(tell).observe(appEl);
    const fill = () => {
      if (filled || !appEl.classList.contains("cw-fill")) return;
      filled = true;
      for (const x of [document.documentElement, document.body, appEl]) x.style.setProperty("height", "100%", "important");
      parent.postMessage({ event: "fill" }, "*");
    };
    new MutationObserver(fill).observe(appEl, { attributes: true, attributeFilter: ["class"] });
    (async () => {
      const boot = await call("boot");
      Object.assign(ctx, boot.where);
      const rt = await importB64(boot.runtime);
      const QUIET = new Set(["absent", "not-yet", "login-needed", "cancelled", "refused-expected", "extension", "transient"]);
      rt.install(ctx, {
        handled: (source, e) => { const kind = (e && e.kind) || "bug"; if (!QUIET.has(kind)) call("failed", source, String(e && e.message ? e.message : e), kind, "").catch(() => {}); return kind; },
        stateOf: kind => (kind === "sealed" ? "unreadable" : ["absent", "not-yet", "transient", "cancelled", "login-needed", "refused-expected"].includes(kind) ? "unknown" : "failed"),
        theme: () => require("theme"),
      });
      const theme = await require("theme");
      const m = await importB64(boot.app);
      // NOTHING DRAWN YET (an app reads where it is before it draws: a node not answering left the page white): said, with
      // what it waits for. Beside the app's own element, so it is never taken for its content.
      const t0 = performance.now();
      const name = (ctx.apps ?? []).find(a => a.route === ctx.route)?.name ?? "this app";
      const empty = ctx.every(null, 250, () => {
        const blank = !appEl.innerText.trim() && !appEl.querySelector("img, video, canvas, input");
        if (!blank) return opening?.remove(), (opening = null), empty();
        if (opening || performance.now() - t0 < 700) return;
        opening = theme.loading("Opening " + name + "…");
        opening.style.padding = "var(--cw-space-4) var(--cw-gutter)";
        appEl.before(opening);
        tell();
        setTimeout(tell, 3500); // (a line more by then)
      });
      const mounted = m.mount(ctx, appEl);
      // ITS CONTENT THERE, told once (what a visit's "ready after" waits for): held for half a second, so the moment
      // before a screen says it is loading is not taken for it.
      let since = 0;
      const stop = ctx.every(null, 100, () => {
        since = ctx.contentIn(appEl) ? since + 1 : 0;
        if (since >= 5) (stop(), parent.postMessage({ event: "seen" }, "*"));
      });
      await mounted;
    })().catch(e => call("say", String(e && e.message ? e.message : e), e && e.kind).then(t => {
      // (A refusal is an ANSWER, "for its members": said as it is. Only a failure is the app not starting.)
      const no = ["refused-expected", "login-needed"].includes(e && e.kind);
      const p = Object.assign(document.createElement("p"), { textContent: no ? t : "This app did not start: " + t });
      const box = Object.assign(document.createElement("div"), { className: "cw-state" + (no ? "" : " failed") });
      box.setAttribute("role", no ? "status" : "alert");
      box.append(p);
      appEl.replaceChildren(box);
    }));
  `;
