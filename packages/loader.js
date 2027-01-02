// THE LOADER, a package: the wrapper fetches it from the loader's own SITE (signed, versioned), so it can change without
// touching the wrapper or any app.
//
// It works like a website: the app's MANIFEST names its packages (by sha256, with the packages each one needs), its
// LAYOUT (what fills the header and the footer) and its PAGES (a route -> what fills the body, and any header/footer
// of its own). The loader only makes the three SLOTS; what fills them is the app's, so a header, a body or a footer is
// edited by publishing the app, never the loader. Only the current page's packages are fetched; everything else
// loads the first time something asks for it (`ctx.require(name)`), once. The node's code is loaded after the first
// page is up even where the page needs none: to FOLLOW the app's and the loader's sites (below).
const VERSION = "37";

// THE APPS, as a phone lists them: by NAME (A–Z), each with its CATEGORY (the manifest's) — every list of apps (Home,
// the header's menus, the spaces panel) in this one order.
const appsOf = manifest => [...(manifest.apps ?? [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
// A word that the loader's SITE changed is no newer loader: its file compared with the one this page runs, whose hash the
// wrapper logged. (It alone loaded the page again, with nothing new in it.)
async function loaderMoved(boot) {
  let ran = null;
  boot.on(e => e.step === "loaded" && e.what === "loader" && (ran ??= e.hash));
  const r = await fetch(new URL("loader.js", boot.loaderBase), { cache: "no-cache" });
  if (!ran || !r.ok) return false;
  const is = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await r.arrayBuffer()))].map(x => x.toString(16).padStart(2, "0")).join("");
  return !is.startsWith(ran);
}
// Its word can be here BEFORE the node serves the new file: the same file still, it is looked at again (`look`, a minute apart).
function loaderWatch(boot, moved) {
  let looks = 0;
  const look = async () => looks > 0 && (looks--, await loaderMoved(boot)) && moved();
  return { look, word: () => ((looks = 4), look()) };
}

export async function run(boot) {
  const status = document.getElementById("status");
  const root = document.getElementById("app");
  const loaded = new Map(); // name -> Promise of what `require` gives
  const arriving = new Set(); // the parts being fetched: { name, got, of (pieces), at }
  // THE FIRST SCREEN (the wrapper's `#boot`: the page's shape, a bar, words when it is slow), from the first moment until
  // the first page is drawn. Its bar follows what has really arrived: the packs, then the node's connection and the login.
  // NEVER A SCREEN THAT WAITS FOR EVER WITHOUT SAYING SO (12-25): after LONG_MS it says it is taking unusually long and
  // what the person can do, while everything goes on being tried. (Null with a wrapper from before, or once it is gone.)
  const LONG_MS = 3 * 60000;
  let first = (() => {
    const el = document.getElementById("boot");
    if (!el) return null;
    el.classList.add("kept");
    const [title, text, fill] = [".b-say h2", ".b-say p", ".b-bar b"].map(q => el.querySelector(q));
    // (Shown with "Load again", and once the page is stuck.)
    const see = el.querySelector(".b-say").appendChild(seeWhy());
    const tell = el.querySelector(".b-say").appendChild(tellWhy(() => (el.classList.contains("failed") ? { what: title.textContent, why: text.textContent } : { what: "Craftworks is still opening", why: now })));
    see.style.cssText = tell.style.cssText = "background:none;color:var(--accent);margin-top:4px";
    let now = "Getting the list of Craftworks' parts from your node";
    let since = performance.now(); // (of the step it is at: its seconds are said)
    let step = 0;
    const words = () => {
      if (el.classList.contains("failed")) return;
      const long = el.classList.contains("long");
      title.textContent = long ? "This is taking unusually long" : "";
      const s = Math.round((performance.now() - since) / 1000);
      // (Its seconds are not read out: the words are, when they change.)
      const clock = Object.assign(document.createElement("span"), { ariaHidden: "true", textContent: ` (${long ? "at this step for " : ""}${s < 120 ? `${s} s` : `${Math.floor(s / 60)} min`})` });
      text.replaceChildren(long ? `The step it is at: ${now}. Craftworks keeps trying, and opens by itself once your node answers. If nothing changes, check that Freenet is running on this computer, or restart it, then load this page again.` : now, s < 3 && !long ? "" : clock);
    };
    const say = t => t !== now && ((now = t), (since = performance.now()), words());
    let clock = 0;
    const tick = () => (words(), (clock = setTimeout(tick, 1000)));
    tick();
    // (Once it can be read, what the node was asked for: `steps`.)
    addEventListener("craftworks:steps", ({ detail: { node, asks } }) => {
      const what = node.s === "ok" && asks.find(x => x.what)?.what;
      if (first && step >= 2 && what) say(`Opening your page: waiting for your node ${what.startsWith("to ") ? what : `to send ${what}`}`);
    });
    const bar = () => {
      const got = [...packing.values()];
      if (!step && got.length) say(got.every(x => x === 1) ? "Connecting to your node" : `Getting Craftworks from your node: ${pieces.got} of ${pieces.of} pieces`);
      const part = 0.08 + 0.62 * (got.length ? got.reduce((a, b) => a + b, 0) / got.length : 0) + 0.1 * step;
      fill.style.transform = `scaleX(${Math.min(part, 0.98)})`;
    };
    let timer = 0;
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // (A dialog open is the person's turn, not the node's.)
        if (document.querySelector("dialog[open], .auth-dialog") || el.classList.contains("failed")) return watch();
        el.classList.add("long");
        words();
        boot.log("waiting", { what: `the first page is not drawn after ${LONG_MS / 60000} min: ${now}` });
      }, LONG_MS);
    };
    watch();
    const end = () => (clearTimeout(timer), clearTimeout(clock), (first = null), document.getElementById("cw-trace")?.removeAttribute("hidden"));
    boot.on(e => {
      const at = { connected: 1, "identity ready": 2, "logged in": 2.7 }[e.step] ?? 0;
      if (at <= step || !first) return;
      step = at;
      if (at === 1) say("Asking your node who is logged in");
      if (at >= 2) say("Opening your page");
      bar();
    });
    // What the login says while it waits (`lifecycle`: its lines, or its processes under way).
    addEventListener("craftworks:progress", async ({ detail }) => {
      const said = detail?.lines ?? (await require("lifecycle").then(l => (l.procs?.() ?? []).filter(p => p.s === "doing").map(p => p.text), () => []));
      if (first) say((said.find(t => !/^Opening /.test(t)) ?? "Opening your page").replace(/…$/, ""));
    });
    return {
      bar,
      fetching: ({ name, got, of }) => say(packing.has(name) ? `Your node is getting Craftworks from the network: ${pieces.got} of ${pieces.of} pieces` : `Your node is getting “${name}” from the network: ${got} of ${of} ${of === 1 ? "piece" : "pieces"}`),
      drawn: slot => el.classList.add(slot === "header" ? "head" : "foot"),
      done() {
        end();
        el.classList.add("gone");
        setTimeout(() => el.remove(), 250);
      },
      // (A failure tried again by itself: said, and the screen kept until the page is there. `retry`: more tries coming.)
      failed(why) {
        el.classList.remove("long");
        el.classList.add("failed");
        title.textContent = "Craftworks could not open this page";
        text.textContent = why;
        tell.hidden = !canTell();
        if (tell.hidden) tell.style.display = "none"; // (the wrapper shows every button here)
      },
      again: () => (el.classList.remove("failed"), words()),
      stuck: () => (see.style.display = tell.style.display = "block"),
    };
  })();
  // "SEE WHAT'S WRONG": the trace, from a page that is stuck or failed (12-25, owner: "how to open the debug window?").
  function openTrace() {
    ctx.openTrace?.();
  }
  function seeWhy() {
    return Object.assign(document.createElement("button"), { type: "button", textContent: "See what's wrong", onclick: openTrace });
  }
  // "REPORT A PROBLEM" beside it (`report`: the form, from the site): what it is about is what the page says. A page that
  // failed before its manifest was read has no form to show; a form that does not come: the trace, to copy it from.
  const canTell = () => !!manifest?.packages?.report;
  const tellSupport = async about => {
    const form = await soonest(require("report"), 15000);
    if (form) await form.open(about);
    return !!form;
  };
  function tellWhy(about) {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: "Report a problem" });
    b.onclick = async () => {
      b.disabled = true;
      const opened = await tellSupport({ from: "stuck", log: { from: pageAt, to: null }, ...about() }).catch(e => ctx.log("report", { what: `the form did not open: ${e?.message ?? e}` }));
      b.disabled = false;
      if (!opened) openTrace();
    };
    return b;
  }
  const LINK = "font:inherit;font-weight:600;padding:4px 6px;margin:0 0 0 6px;border:0;background:none;color:var(--cw-accent,LinkText);cursor:pointer";
  // A page shown whose content is stuck: a line over it, until it is there, it is left, or the line is put away.
  function stuckLine(route) {
    const n = document.createElement("div");
    n.id = "cw-stuck";
    n.setAttribute("role", "status");
    n.style.cssText =
      "position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:2147482400;box-sizing:border-box;width:max-content;max-width:calc(100vw - 24px);" +
      "background:var(--cw-surface,Canvas);color:var(--cw-fg,CanvasText);border:1px solid var(--cw-line,#8886);border-radius:18px;box-shadow:0 4px 18px #0004;padding:4px 8px 4px 16px;font-size:.9rem";
    const see = seeWhy();
    const x = Object.assign(document.createElement("button"), { type: "button", textContent: "×", ariaLabel: "Close", onclick: () => n.remove() });
    const name = (manifest.apps ?? []).find(a => a.route === route)?.name;
    const tell = canTell() ? tellWhy(() => ({ what: "This page is still loading", why: name ?? null })) : "";
    see.style.cssText = LINK;
    if (tell) tell.style.cssText = LINK;
    x.style.cssText = `${LINK};color:inherit;margin:0`;
    n.append("This page is still loading.", see, tell, x);
    document.body.append(n);
  }
  let manifest;

  const ctx = { params: boot.params, log: boot.log, on: boot.on, require, route: "/", app: "", apps: [], uses: [], identityPrior: [], actions: {} };
  globalThis.app = ctx;
  // THE NODE's CONNECTION OPENED NOW, while the packages come (12-30: it takes two round trips, and began only once `node` had
  // started: half a second at 238 ms). Only opened here: `node` takes it (`ctx.earlySocket`, once, for the address it
  // would open itself) and is all that ever speaks on it. An app from before opens its own: this one is closed, never taken.
  let early = null;
  if (!boot.params.get("node"))
    try {
      const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/v1/contract/command?encodingProtocol=native`;
      early = { url, ws: Object.assign(new WebSocket(url), { binaryType: "arraybuffer" }) };
      early.ws.addEventListener("open", () => (visit.steps.socket ??= sinceStart()));
      setTimeout(() => (early?.ws.close(), (early = null)), 60000);
    } catch {}
  ctx.earlySocket = url => {
    const s = early?.url === url ? early.ws : null;
    if (s) early = null;
    return s && s.readyState <= 1 ? s : null;
  };

  // TELEMETRY, ONE FOR EVERY PACKAGE AND APP (owner 10-11: "one implementation where it collects telemetry, as the one
  // foundation under all apps"): what fails anywhere in the page goes into the day's health bag (`health`, sealed
  // to support, once a kind per source per message per hour), tagged with what the loader knows — the route, the app,
  // the service starting — so no app writes its own reports: an uncaught error or rejected promise, a package that does
  // not load, and every log line that says something failed. The apps opened are counted in the heartbeat
  // (`ctx.appsOpened`, `upkeep`'s `seen`). The mechanisms' own reports (keys, joins, reads) stay: they carry diagnosis
  // only they know.
  ctx.appsOpened = new Set();
  // NEEDS NO LOGIN (12-25): `health` waits for the node alone, so a page stuck on its login says so while it is.
  let healthOnce = null;
  const health = () => (healthOnce ??= require("health").catch(() => ((healthOnce = null), null)));
  const tag = s => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7).toString(16).slice(-6);
  // (WHERE, without what a sub-page's address may carry — a title, a handle, an id: only the account's own parts are
  // named, the rest is said as there or not.)
  const where = () => ({ route: ctx.route, sub: ctx.sub ? (/^\/(account|settings|nodes)$/.test(ctx.route) && /^[a-z-]{1,24}$/.test(ctx.sub) ? ctx.sub : "…") : null, starting: working.at(-1) ?? null });
  function report(k, source, why, d = {}) {
    if (!manifest) return;
    // (Its key without ids — a timeout naming a contract would make every one a new report.)
    // (An id — hex with a letter in it, or a long run — blanked; a NUMBER kept: an epoch, a count, a size is the
    // report's diagnosis.)
    // (A contract's id in base58 blanked too.)
    const msg = String(why ?? "").replace(/\b(?=[0-9]*[a-f])[0-9a-f]{8,}\b|[0-9a-f]{16,}|[1-9A-HJ-NP-Za-km-z]{32,}/gi, "…").slice(0, 160);
    health().then(h => h?.report({ k, s: String(source ?? "page").slice(0, 24), to: tag(msg), why: msg, d: { ...where(), ...d } })).catch(() => {});
  }
  // HOW EACH VISIT WENT (owner 10-12: "not only an error collector" — a page that never finishes says nothing by
  // itself, and a person rarely knows what to report): every page load reports its OUTCOME, success included — how
  // long the page took to start, each page opened and whether it SETTLED (drawn, its work done), was STUCK (still
  // working after STUCK_MS), was SAID (a refusal shown) or FAILED; the faults met, by kind; reconnects to the node; the
  // node questions that were SLOW or never answered and the time spent queued behind the get cap (`node.waits`);
  // guest or member, and for a member how many spaces read. Sent once the first page settles (`visit #1`) and again
  // when the page is hidden with something new (`#2`, …, at most every VISIT_EVERY_MS). A page STUCK reports at once
  // (`stuck`), naming what it waits on. Never content; sealed to support like every report.
  // AND FROM 12-25 (three faults nobody could see: a login build silent for 75 s at a time, saves refused after many
  // uploads, writes the node refused without naming): each STEP of the start with its time, every SAVE by its table
  // (how many, slow, refused, unanswered), how fast the node answered and what it REFUSED. A save refused or left
  // unanswered sends a visit by itself, with the page still open and shown.
  const STUCK_MS = 20000;
  // THE LINE OVER A PAGE ("This page is still loading", `stuckLine`) is for a page that STANDS STILL: shown, still
  // working, and nothing new on it for LINE_QUIET_MS — or not done LINE_MAX_MS after it was shown. (12-25, owner, v473:
  // "the bubble … appear before anything load. Nothing wrong with it": its clock ran from the page's start, so after a
  // start of over 20 s — the node connecting, the login read — the line came the moment the page was shown.)
  const LINE_QUIET_MS = 30000;
  const LINE_MAX_MS = 90000;
  const VISIT_EVERY_MS = 5 * 60000;
  const t00 = performance.now();
  // (The loader's one hex: it runs before the page's packages, whose `node` holds the shared one.)
  const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, "0")).join("");
  const visit = { pid: hex(crypto.getRandomValues(new Uint8Array(3))), n: 0, boot: null, steps: {}, routes: [], faults: {}, saves: {}, reconnects: 0, sentAt: 0, sentAs: "" };
  // THE START, step by step (ms since the wrapper began): the first time each is said in the log. `busy`: the login build
  // did not answer at once. (`logged in` holds the time a PIN took to type; `asked` says when it was asked for.)
  const STEPS = { "loader started": "loader", "manifest read": "manifest", connected: "connected", "identity ready": "identity", "logged in": "login", "page ready": "page" };
  boot.on(e => STEPS[e.step] && (visit.steps[STEPS[e.step]] ??= e.t));
  // (…and what came between "manifest" and "connected": the decoder, our own code, the compiled code, and `socket`, the connection
  // open — "connected" waits for all four. 12-30: 63 s went there on a first visit, and the report did not say on what.)
  const CAME = { "racing ": "decoder", "pack-code": "code", "pack-wasm": "core" };
  boot.on(e => e.step === "loaded" && Object.keys(CAME).forEach(k => e.what.startsWith(k) && (visit.steps[CAME[k]] ??= e.t)));
  // WHEN THE PAGE STARTED, by the clock (a line's `t` is counted from then): the trace is read beside a node's own log.
  let startedAt = Date.now();
  const sinceStart = () => Date.now() - startedAt;
  // (The page before this one cannot be shown: a sandboxed frame keeps nothing over its own reload, `window.name`
  // neither — measured 12-25.)
  boot.on(e => e.step === "loader started" && (startedAt = Date.now() - e.t));
  // SAVES, by table (ids taken out of its name): from the save machine's own moves.
  const SAVE_SLOW_MS = 10000;
  const owing = new Map(); // a save's key → when it was owed
  const tableOf = key => String(key).replace(/#\d+$/, "").replace(/[0-9a-f]{8,}/gi, "…").slice(0, 32);
  const savesOf = key => (visit.saves[tableOf(key)] ??= { n: 0, slow: 0, refused: 0, max: 0, total: 0 });
  addEventListener("craftworks:lifecycle", ({ detail: d }) => {
    if (d.machine === "login-build" && d.to === "BUSY") visit.steps.busy ??= sinceStart();
    if (d.machine !== "save") return;
    if (d.event === "owe") return void owing.set(d.key, performance.now());
    const t = owing.get(d.key);
    if (t === undefined) return;
    owing.delete(d.key);
    const x = savesOf(d.key);
    const ms = Math.round(performance.now() - t);
    x.n += 1;
    x.total += ms;
    x.max = Math.max(x.max, ms);
    if (ms >= SAVE_SLOW_MS) x.slow += 1;
    if (d.event === "refuse") (x.refused += 1), soon();
  });
  // THE PROCESSOR: how long the page could not answer the person (tasks over 50 ms, summed), where the browser says.
  try {
    new PerformanceObserver(l => l.getEntries().forEach(e => (visit.blocked = Math.round((visit.blocked ?? 0) + e.duration)))).observe({ type: "longtask", buffered: true });
  } catch {}
  // Saves not answered for a minute, now.
  const unansweredSaves = () => {
    const old = [...owing].filter(([, t]) => performance.now() - t >= 60000);
    const out = {};
    for (const [key] of old) out[tableOf(key)] = (out[tableOf(key)] ?? 0) + 1;
    return out;
  };
  const nodeNow = async () => (loaded.has("node") ? soonest(require("node")).then(n => (n ? { waits: n.waits?.() ?? [], ...n.answers?.() } : { waits: [] }), () => ({ waits: [] })) : { waits: [] });
  // (Never waited on longer than this: what hangs is what the report is about.)
  const soonest = (p, ms = 1500) => Promise.race([p, new Promise(r => setTimeout(r, ms, null))]);
  // The visit as it stands: what a report carries, and what the trace's Health tab shows.
  async function visitNow() {
    const node = await nodeNow();
    // Where each lifecycle ENDED UP (FOUNDATION.md §3): an account group JOIN_FAILED, a session OPEN_KEYLESS — outcomes
    // even when nothing threw.
    const life = loaded.has("lifecycle") ? await soonest(require("lifecycle").then(l => l.snapshot(), () => null)) : null;
    return { boot: visit.boot, steps: visit.steps, up: Math.round(performance.now() - t00), routes: visit.routes.slice(-12), faults: visit.faults, saves: visit.saves, blocked: visit.blocked ?? null, unansweredSaves: unansweredSaves(), reconnects: visit.reconnects, ...node, life };
  }
  // What there is to tell: the same as what was told last is not told again.
  const news = () => JSON.stringify([visit.routes.map(r => r.out), Object.values(visit.saves).map(x => x.refused + x.slow), unansweredSaves(), visit.faults]);
  // A PROBLEM on a page that stays open and shown (a visit went only when the page was hidden): told a little later, with
  // what else goes wrong meanwhile.
  let soonTimer = 0;
  const soon = () => (soonTimer ||= setTimeout(() => ((soonTimer = 0), sendVisit()), Math.max(30000, visit.sentAt + VISIT_EVERY_MS - performance.now())));
  const savesWatched = () => ctx.every(null, 30000, () => owing.size && Object.keys(unansweredSaves()).length && news() !== visit.sentAs && soon());
  addEventListener("craftworks:node-back", () => visit.reconnects++);
  async function sendVisit() {
    if (!manifest || news() === visit.sentAs) return;
    visit.n += 1;
    visit.sentAt = performance.now();
    visit.sentAs = news();
    const n = visit.n;
    // (Who is here: known, or said unknown — never waited on, a report must go before the page is closed.)
    const me = await soonest(require("space").then(sp => sp.me()).then(x => ({ x }), () => null));
    const now = await visitNow();
    const h = await health();
    await h?.report({ k: "visit", s: "page", to: `${visit.pid}#${n}`, why: "", d: { member: me ? !!me.x : "unknown", spaces: me?.x ? Object.keys(now.life?.space ?? {}).length : null, ...now, repeats: h.repeats() } }).catch(() => {});
  }
  // THE PAGE MACHINE (FOUNDATION §3 `page`): RUNNING once a page is shown, HIDDEN while out of view (drafts send what
  // is owed then), UPDATING when a newer version is taken. Moved only along its own edges.
  let lifeNow = null; // the lifecycle, once loaded (read synchronously by an update's wait)
  const PAGE_FROM = { run: ["BOOTING", "RESUMING", "HIDDEN", "RUNNING"], hide: ["RUNNING", "RESUMING"], update: null };
  const pageMove = ev =>
    ctx.background("page: move", require("lifecycle").then(l => {
      lifeNow = l;
      const s = l.state("page", "page").s;
      if (s === "UPDATING" || (PAGE_FROM[ev] && !PAGE_FROM[ev].includes(s))) return;
      l.transition("page", "page", ev);
    }));
  document.addEventListener("visibilitychange", () => pageMove(document.visibilityState === "hidden" ? "hide" : "run"));
  document.addEventListener("visibilitychange", () => {
    // (Hidden before its first page settled — a page that never finished: sent now, it is the visit that matters most.)
    if (document.visibilityState === "hidden" && (!visit.n || performance.now() - visit.sentAt >= VISIT_EVERY_MS)) sendVisit();
  });
  // A PAGE's outcome: watched until its body has no work left and no placeholder (SETTLED), or STUCK_MS passed.
  // Recorded when the page STARTS (`loading` until its components are mounted), and WATCHED from then: a page that
  // never gets past mounting is still in the visit, and still reported stuck.
  let pageAt = startedAt; // when the page shown was started (a report of it sends the log from there)
  function beginPage(route, t0) {
    // (`t0` moves on while the person is asked to log in.)
    const rec = { r: route, ...(ctx.space ? { in: ctx.space === "discover" ? "discover" : "space" } : {}), ready: null, settled: null, out: "loading" };
    visit.routes.push(rec);
    const busy = () => [...slots.body.querySelectorAll("[aria-busy=true], .cw-cover, iframe[data-unseen]")].map(el => el.closest("[data-component]")?.dataset.component ?? "?");
    let reportedStuck = false;
    let lined = false; // the "still loading" line shown (once: put away, it stays away)
    document.getElementById("cw-stuck")?.remove();
    const born = performance.now();
    // How long the page has been SHOWN and working, and how long with nothing new on it. Summed check by check, each at
    // most 3 s: a computer asleep or a page in the background, where checks come rarely, is not a page standing still.
    let last = born;
    let shown = 0;
    let quiet = 0;
    let was = null;
    const still = on => {
      const now = performance.now();
      const step = Math.min(now - last, 3000);
      last = now;
      if (first) return false; // (the first screen says how it goes until the page is shown)
      // (Without numbers: a line that counts its seconds is nothing new.)
      const is = `${on.length} ${slots.body.querySelectorAll("img, video, canvas").length} ${slots.body.textContent.replace(/\d+/g, "")}`;
      shown += step;
      quiet = is === was ? quiet + step : 0;
      was = is;
      return quiet >= LINE_QUIET_MS || shown >= LINE_MAX_MS;
    };
    pageAt = Date.now();
    const check = async () => {
      if (ctx.route !== route && rec.settled === null) return; // left before it settled: its record says so (settled null)
      if (rec.out === "said" || rec.out === "failed") return;
      const old = performance.now() - born;
      const next = () => old < 900000 && setTimeout(check, old < 120000 ? 500 : 2000);
      // Waiting on the person (the login dialog is up): not timed — its clock starts again once they are in. The login
      // being CHECKED, with no dialog, is the node's time as any other (12-25: a build busy for minutes was never "stuck").
      if (rec.ready === null && document.querySelector(".auth-dialog")) return (visit.steps.asked ??= sinceStart()), (t0 = performance.now()), void next();
      const now = rec.ready === null ? ["(mounting)", ...busy()] : busy();
      if (!now.length) {
        rec.settled = Math.round(performance.now() - t0);
        if (lined) document.getElementById("cw-stuck")?.remove();
        if (rec.out === "stuck") rec.out = "late";
        // (One said stuck that opened after all: told, with how long it took.)
        if (visit.n === 0 || rec.out === "late") setTimeout(sendVisit, 2000);
        return;
      }
      if (!reportedStuck && performance.now() - t0 >= STUCK_MS) {
        reportedStuck = true;
        if (!first) document.getElementById("cw-trace")?.removeAttribute("hidden"); // (the first screen has its own way there)
        rec.out = "stuck";
        const waits = (await nodeNow()).open ?? [];
        report("stuck", route, `${route} still working after ${STUCK_MS / 1000} s`, { on: [...new Set(now)].slice(0, 6), waits, steps: visit.steps, pid: visit.pid });
        if (visit.n === 0) sendVisit();
      }
      if (reportedStuck && first) first.stuck();
      if (!lined && still(now) && ctx.route === route) (lined = true), stuckLine(route);
      next();
    };
    setTimeout(check, 300);
    return rec;
  }
  // MOUNTED: its components drawn (what is still arriving is watched by `beginPage`).
  function watchPage(rec, t0) {
    rec.ready = Math.round(performance.now() - t0);
    if (rec.out === "loading") rec.out = "drawn";
    if (visit.boot === null) visit.boot = Math.round(performance.now() - t00);
  }
  const stackTop = e => String(e?.stack ?? "").split("\n").slice(1, 3).map(l => l.trim().replace(/blob:[^ )]+/g, "blob")).join(" | ").slice(0, 160);
  // FAULTS (FOUNDATION.md §4, `fault`): anything thrown is classified by KIND and reported by the kind's policy — an
  // extension's own error, an expected refusal, a guest asked to log in, an abort are never reported. The service
  // loads once the manifest is read; what fails before is not reported (`report` needs the manifest anyway).
  let faults = null;
  // (Asked before the manifest is read: nothing yet, and nothing kept — asked again later.)
  const fault = () => (manifest ? (faults ??= manifest.packages?.fault ? require("fault").then(f => (f.reportTo(report), f)).catch(() => null) : Promise.resolve(null)) : Promise.resolve(null));
  let faultNow = null; // the service, once loaded: `fail` classifies at once
  // The LIFECYCLES (`lifecycle`), once the manifest names it: each body component's app machine moved through it.
  const lifeOf = () => (manifest?.packages?.lifecycle ? require("lifecycle").catch(() => null) : null);
  const met = (source, e, via, extra = {}) =>
    fault().then(f => {
      if (f) {
        const c = f.met(source, e, { via, stack: stackTop(e) || undefined, ...extra });
        visit.faults[c.kind] = (visit.faults[c.kind] ?? 0) + 1;
        return c;
      }
      // (A site without the service: as before.)
      if (!extensions(e) && !e?.expected && !/nobody is logged in/.test(e?.message ?? "")) report(via, source, e?.message ?? e, { stack: stackTop(e) });
    });
  // A BROWSER EXTENSION's own error (its stack wholly in the extension: a wallet extension failing to connect) is not
  // this site's: not reported.
  const extensions = e => {
    const lines = String(e?.stack ?? "").split("\n").slice(1).filter(l => l.trim());
    return lines.length > 0 && lines.every(l => /(chrome|moz|safari(-web)?)-extension:\/\//.test(l));
  };
  addEventListener("error", e => met(working.at(-1) || ctx.route, e.error ?? new Error(e.message), "page-error"));
  addEventListener("unhandledrejection", e => met(working.at(-1) || ctx.route, e.reason, "page-rejection"));
  // A FAILURE MET (`ctx.failed(step, error, what)`): said in the trace as any line, and REPORTED by its fault's kind
  // (FOUNDATION.md §4) — the one way a package says something failed. (Log lines are no longer read for words like
  // "failed": a failure is reported because it IS one, not because of how it is worded.)
  ctx.log = (step, detail = {}) => boot.log(step, detail);
  ctx.failed = (step, e, what = "") => {
    // (`bad`: the trace's Problems. A slow answer or a thing not there yet is none.)
    // (The error's own words too, where `what` leaves them out: "x: not encoded here" never said why.)
    const why = String(e?.message ?? e);
    boot.log(step, { what: !what ? why : String(what).includes(why) ? what : `${what} (${why})`, ...(QUIET_SKIP.has(faultNow?.classify(e).kind) ? {} : { bad: true }) });
    // (Slow, not yet, absent, logged out … are said in the trace, not reported one by one: the visit's waits count them
    // — the same rule as a handled failure's; audit 10-13: a slow node reported every "not decided yet".)
    if (QUIET_SKIP.has(faultNow?.classify(e).kind)) return;
    // (WHAT was being done is the trace's alone: its words name spaces, files, people — a report is never content. 12-25.)
    met(step, e, "failed");
  };
  // WHAT A HANDLED FAILURE REPORTS: anything but absent / not yet / logged out / cancelled / an expected refusal, by its
  // kind, from where it was met (FOUNDATION.md §4; 10-13: ~460 reads turned every failure into "nothing" without a
  // word). (Slow reads are NOT reported one by one — the visit's waits count them; audit 10-13: a timeout in a loop's
  // catch reported every tick.)
  const EXPECTED = new Set(["absent", "not-yet", "login-needed", "cancelled", "refused-expected", "extension"]);
  const QUIET_SKIP = new Set([...EXPECTED, "transient"]);
  // THE THREE WAYS A FAILURE IS HANDLED, each decided ONCE (owner 10-13: "if it is one machinery, why still many
  // implementations?") — never a call site's own catch:
  // - A CAPABILITY's READ is TOTAL (`ctx.total(what, empty, read)` → a read function): it never throws — on any failure
  //   it gives its natural empty value (null, [], {}), its read STATE on it where the value can carry one
  //   (`.state`: { s: "unknown" | "unreadable" | "failed", why }), and the failure reported once by its kind (absent,
  //   not yet, slow — counted in the visit's waits — not one by one). Callers use the value; they never catch it.
  // - A BEST-EFFORT WRITE (a record, a mark, a notice): `ctx.background(what, promise)` — reported, never stops the flow.
  // - AN OPTIONAL feature (a browser's codec, a package a site may lack): `ctx.optional(what, fnOrPromise, fallback)`.
  const stateOf = kind => (kind === "sealed" ? "unreadable" : ["absent", "not-yet", "transient", "cancelled", "login-needed", "refused-expected"].includes(kind) ? "unknown" : "failed");
  const handled = (source, e) => {
    const kind = faultNow?.classify(e).kind ?? "bug";
    if (!QUIET_SKIP.has(kind)) met(source, e, "handled");
    return kind;
  };
  // THE PAGE's HELPERS — total, background, optional, every, view, cache — are the RUNTIME's (`runtime.js`, on this
  // loader's site): ONE implementation, installed on this page's ctx here and on an app frame's ctx there
  // (FOUNDATION §3, "THE FRAME RUNTIME").
  // THE RUNTIME the manifest names (`manifest.runtime`, its sha256), and no other. (11-03 health reports, v454: a page
  // ran this release's packages on the runtime before it, "ctx.held is not a function".) It is `runtime/<sha256>.js` in
  // the app's own site, where the wrapper's `get` takes it. For an app's site published before 12-25, which has none, the
  // loader's site keeps those of the releases before under the same name (`loader/runtime/`): an app a release behind
  // this loader opens too. Else the loader's site's `runtime.js`, where one that differs is "not yet", as a 503 is.
  // Installed once the manifest is read — nothing before it needs the runtime. The same bytes are an app frame's runtime.
  let runtimeBytes = null;
  async function installRuntime(want) {
    const at = file => boot.get(new URL(file, boot.loaderBase), "runtime", want);
    runtimeBytes = (await (want ? at(`runtime/${want}.js`).catch(() => at("runtime.js")) : at("runtime.js"))).bytes;
    (await boot.importBytes(runtimeBytes)).install(ctx, { handled, stateOf, theme: () => require("theme") });
  }

  // AN APP's FRONT DOOR (owner 10-15: "make all app default first page load is the discovery/public page instead of
  // own page"): its Discover page where it has a public side, else its own. Every launcher opens an app here (Home, the
  // dock, the header's apps); "You" in the side panel is the person's own page.
  // (An app may name its own front door — `entry: "personal"`: Chat opens on your messages, owner 10-15.)
  // (A VISITOR, who has no messages: its public side there too — `guest`.)
  ctx.entryOf = (a, { guest = false } = {}) => ((guest || a?.entry !== "personal") && (a?.views ?? []).includes("public") ? `#/discover${a.route}` : `#${a.route}`);
  // WHAT A PERSON READS for a failure: its kind's words (`fault.say`), never a stack.
  ctx.say = e => faultNow?.say(e) ?? String(e?.message ?? e);

  // A package, fetched and checked by the wrapper, the first time anything asks for it. What it gives depends on its
  // kind: `bytes` (wasm, data), `module` (an imported JS module), `service` (a module whose `start(ctx)` runs once and
  // whose result is shared).
  // WHO ASKED FOR WHAT: the component mounting or the service starting when a package is first asked for. What the
  // Stack tab shows for a package no slot names (a service, a component's own parts).
  const working = [];
  // A failed page's tries to show it again (`fail`); a page shown resets them. (Declared before any page is shown:
  // a show before its line ran met it uninitialised — fx 10-13.)
  let retries = 0;
  const askedBy = new Map();
  function require(name) {
    if (!loaded.has(name)) {
      askedBy.set(name, working.at(-1) ?? null);
      // (A service that needs an account, asked before login, is not a failure: its fault's kind says so.)
      // R4 (FOUNDATION.md §2): a package that did not load or start is NOT kept as failed — asked for again, it loads
      // again (10-13: a service whose table did not open yet failed every page that used it until a reload).
      const p = load(name).catch(e => (name !== "fault" && met(name, e, "package-failed"), loaded.get(name) === p && loaded.delete(name), Promise.reject(e)));
      loaded.set(name, p);
    }
    return loaded.get(name);
  }

  // RACING (the loader's own parts, from its site, loaded once): every package is a PIECE SET, k data + m parity
  // pieces, each its own container. All are asked at once; the first k that verify (each against its sha256) are
  // decoded back into the package, which is checked against the package's own sha256. One slow or missing piece holds
  // nothing up. The fetch is the SDK's (served.js: a node's 503 is "not yet", asked again), the decoding its decoder.
  let racingParts;
  function racing() {
    racingParts ??= (async () => {
      const t = performance.now();
      // ALL AT ONCE, each asked of the node once and run from the bytes it answered: what one imports from its neighbours
      // (`from "./rto.js"`) is pointed at those same bytes. (By URL, after the asking, was five waits one after another and
      // every file fetched twice — 12-25: 1.2 s of a load on a node answering in 0.15 s.)
      const names = ["rto.js", "instrument-vocab.js", "served.js", "pieces.js"];
      const [d, ...src] = await Promise.all(["decoder.wasm", ...names].map(f => boot.get(new URL(f, boot.loaderBase), "racing")));
      const urls = new Map();
      for (const [i, f] of names.entries()) {
        const text = new TextDecoder().decode(src[i].bytes).replace(/(from\s*|import\s*\(?\s*)"\.\/([\w-]+\.js)"/g, (all, how, g) => (urls.has(g) ? `${how}"${urls.get(g)}"` : all));
        urls.set(f, URL.createObjectURL(new Blob([text], { type: "text/javascript" })));
      }
      const [served, pieces] = await Promise.all(["served.js", "pieces.js"].map(f => import(urls.get(f))));
      const dec = await pieces.decoder(d.bytes);
      ctx.log("loaded", { what: "racing (the loader's: served.js, pieces.js, decoder.wasm)", bytes: d.bytes.length, ms: Math.round(performance.now() - t) });
      return { raceK: served.raceK, openPieces: pieces.openPieces, dec };
    })();
    // (Not kept as failed: asked again by the next package.)
    racingParts.catch(() => (racingParts = undefined));
    return racingParts;
  }


  // A PIECE never changes (its address is its content's): the browser's copy is used when it has one — a reload asks
  // the node for nothing it already holds. The package's hash is checked after decoding anyway; a mismatch asks the
  // node again, bypassing the copy.
  // ONE FETCH PER PACKAGE HASH: fetched once a page, when the page first requires it (a failure kept for nobody: `ctx.cache`).
  const SPARE_MS = 700;
  const fetched = new Map();
  const packageBytes = (p, name) => ctx.cache(fetched, p.sha256, () => fetchPackage(p, name));

  // THE PACKS (12-25: a first load sent 880 requests, a chain of ~20 waits, for 8 MB of code that never changes between
  // two releases): the code every page runs, published a second time as a few piece sets — `manifest.packs`: name → the
  // pack's own entry and `holds`, `[package, bytes]` in order. Asked for as the manifest is read; a package held by one is
  // taken from it, checked against its own sha256. A pack late (PACK_WAIT) or wrong holds nothing up: its packages are
  // then fetched one by one as well, and whichever comes first is run.
  const PACK_WAIT = 10000;
  const packs = new Map(); // pack → { got: Promise<Map name → bytes>, late: Promise }
  const packing = new Map(); // pack → the part of it here, 0..1 (what the loading screen's bar shows)
  const pieces = { got: 0, of: 0 }; // (of all of them: said on the loading screen)
  function startPacks() {
    for (const [id, e] of Object.entries(manifest.packs ?? {})) {
      packing.set(id, 0);
      pieces.of += e.k;
      let seen = 0;
      const got = fetchPackage(e, id, false, () => (++seen <= e.k && (pieces.got += 1), packing.set(id, Math.min(seen / e.k, 0.95)), first?.bar())).then(({ bytes, ms }) => {
        const holds = new Map();
        let at = 0;
        for (const [name, len] of e.holds) holds.set(name, bytes.subarray(at, (at += len)));
        packing.set(id, 1);
        first?.bar();
        ctx.log("loaded", { what: `${id}: ${e.holds.length} packages in ${e.k}+${e.m} pieces`, bytes: bytes.length, hash: e.sha256.slice(0, 12), ms });
        return holds;
      });
      got.catch(e => ctx.log("waiting", { what: `${id}: ${e.message ?? e} — its packages are fetched one by one` }));
      packs.set(id, { got, late: new Promise(r => setTimeout(r, PACK_WAIT, null)) });
    }
  }
  // A package's bytes from its pack: null where no pack holds it, or its pack has not come in time.
  async function fromPack(name) {
    const id = Object.keys(manifest.packs ?? {}).find(id => packs.has(id) && manifest.packs[id].holds.some(([n]) => n === name));
    if (!id) return null;
    const { got, late } = packs.get(id);
    const mine = got.then(async holds => {
      // (A copy: a package handed out never shares its buffer with its neighbours.)
      const bytes = holds.get(name).slice();
      if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== manifest.packages[name].sha256) throw new Error(`${name}: not in ${id} as this release names it`);
      return { bytes, pack: id };
    });
    mine.catch(() => {});
    const soon = await Promise.race([mine.catch(() => null), late]);
    return soon ?? Promise.any([mine, entry(name).then(async p => ({ ...(await packageBytes(p, name)), p }))]);
  }
  async function fetchPackage(p, name, fresh = false, onPiece = null) {
    const { raceK, openPieces, dec } = await racing();
    const t = performance.now();
    const cache = fresh ? "reload" : "force-cache";
    const spec = {
      k: p.k,
      m: p.m,
      pieces: p.pieces.map(x => ({ url: new URL(`/v1/contract/web/${x.address}/piece`, location.href).href, sha256: x.sha256 })),
    };
    // THE SPARE PIECES A MOMENT LATER (SPARE_MS), or at once when the node has not got one of the others: a browser runs six requests
    // at a time to a host, so the spares of one pack went ahead of what the next needs, and a first visit brought 4 MB for the
    // 2.6 it used (12-30: 21 s on a line of 1.5 Mbit/s, all of it before the page could reach its node).
    const spare = new Set(p.k > 1 ? spec.pieces.slice(p.k).map(x => x.url) : []);
    let lacking = null;
    const held = Promise.race([new Promise(r => (lacking = r)), new Promise(r => setTimeout(r, SPARE_MS))]);
    const coming = { name, got: 0, of: p.k, at: t };
    arriving.add(coming);
    const raced = await raceK(spec, {
      // The browser's copy only when it is the piece: a FAILED answer it kept (a "not found" from before the node
      // served it) is asked for again from the node, which replaces it — never replayed on every load.
      fetch: async (u, init) => {
        if (spare.has(u)) await held;
        init?.signal?.throwIfAborted();
        const r = await fetch(u, { ...(init ?? {}), cache }).catch(e => (lacking(), Promise.reject(e)));
        if (!r.ok) lacking();
        const given = r.ok || cache === "reload" ? r : await fetch(u, { ...(init ?? {}), cache: "reload" });
        if (given.ok) onPiece?.();
        return given;
      },
      onWait: w => {
        coming.got = w.verified;
        ctx.log("waiting", { what: `${name}: ${w.verified} of ${w.k} pieces` });
        first?.fetching(coming);
        for (const p of placeholders.values()) p.say(`Loading ${p.dataset.shown}: your node is getting a part of it from the network, ${w.verified} of ${w.k} pieces`);
      },
    }).finally(() => arriving.delete(coming));
    const { files } = openPieces(dec, { k: p.k, m: p.m, payload: p.payload, bundle_len: p.bundle_len }, raced.pieces);
    let bytes = files.get(p.file);
    if (!bytes) throw new Error(`${name}: its pieces decode to no file "${p.file}"`);
    // (An archived build is published gzipped: its hash is of the bytes unpacked.)
    if (p.pack === "gzip") bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    const got = hex(await crypto.subtle.digest("SHA-256", bytes));
    if (got !== p.sha256) {
      if (!fresh) return fetchPackage(p, name, true, onPiece);
      throw new Error(`${name}: decoded to bytes hashing ${got.slice(0, 12)}…, not ${p.sha256.slice(0, 12)}…`);
    }
    return { bytes, ms: Math.round(performance.now() - t), used: raced.pieces.filter(Boolean).length, asked: raced.asked.length };
  }

  // A package's ENTRY (its pieces), in its own file of the site named by the package's hash: read once, and only when
  // it is needed — the manifest itself names each package by kind and hash alone. (A manifest from before: inline.)
  const entries = new Map();
  const read = new Map(); // name → its entry, once read (what the trace's Stack shows: its pieces)
  const entryOf = (head, name) =>
    head.pieces
      ? Promise.resolve(head)
      : boot.get(new URL(`p/${head.sha256.slice(0, 16)}.json`, location.href), `${name}'s entry`).then(r => ({ ...head, ...JSON.parse(new TextDecoder().decode(r.bytes)) }));
  function entry(name) {
    const head = manifest.packages[name];
    if (!head) return Promise.reject(new Error(`package "${name}" is not in this app's manifest`));
    return ctx.cache(entries, name, () => entryOf(head, name).then(e => (read.set(name, e), e)));
  }


  // THE APP's OWN PIECES (every package's, and its two sites): `[address]` — what a node that uses the app keeps of it
  // (`keep.js`), so any of them can serve it to the next one. Never the archive of earlier identity builds
  // (`identity-wasm@…`: ~44 pieces each, 7,874 with them on 12-24 against ~1,450): no page loads those to run.
  // THE TWO SITES FIRST: the node reads them before all else and follows them (`delegate/src/kept.rs`, `SITES`).
  ctx.sitePieces = async () => {
    const all = await Promise.all(Object.keys(manifest.packages).filter(n => !n.includes("@")).map(entry));
    return [...new Set([stack.appSite(), stack.loaderSite(), ...all.flatMap(e => e.pieces.map(p => p.address))].filter(Boolean))];
  };
  // A PACKAGE's BYTES for an app's FRAME (FOUNDATION §3, "THE FRAME RUNTIME"): the same verified bytes this page
  // runs — `{ kind, bytes, sha256 }` — and the RUNTIME's own file. (A piece is the browser's once fetched: no second GET.)
  const bytesOf = new Map();
  // THE PARTS STILL ARRIVING (`steps` says them): each by its name, how many of its pieces came, for how long asked (ms).
  ctx.arriving = () => [...arriving].map(({ at, ...x }) => ({ ...x, ago: performance.now() - at }));
  ctx.packageOf = name =>
    ctx.cache(bytesOf, name, async () => {
      const { kind, sha256 } = manifest.packages[name] ?? (await entry(name)); // (`entry` refuses a name not in the manifest)
      const { bytes } = (await fromPack(name)) ?? (await packageBytes(await entry(name), name));
      return { kind, bytes, sha256 };
    });
  ctx.runtimeBytes = () => Promise.resolve(runtimeBytes);
  async function load(name) {
    const packed = await fromPack(name);
    const p = packed?.pack ? manifest.packages[name] : (packed?.p ?? (await entry(name)));
    const { bytes, ms, used, asked } = packed ?? (await packageBytes(p, name));
    ctx.log("loaded", { what: packed?.pack ? `${name} (from ${packed.pack})` : `${name} (${used} of ${p.k}+${p.m} pieces; asked ${asked})`, bytes: bytes.length, hash: p.sha256.slice(0, 12), ms });
    if (p.kind === "bytes") return bytes;
    const mod = await boot.importBytes(bytes);
    if (p.kind === "service") {
      const t = performance.now();
      working.push(name);
      const given = await mod.start(ctx).finally(() => working.pop());
      ctx.log("started", { what: name, ms: Math.round(performance.now() - t) });
      return given;
    }
    return mod;
  }

  // THE SLOTS: made once. Each holds the components the layout or the page names, mounted in order.
  const slots = {};
  // The SIDE slot (the layout's `side`: a rail of spaces) sits beside the body, the whole height between the bars.
  for (const [name, tag] of [["header", "header"], ["side", "aside"], ["body", "main"], ["footer", "footer"]]) {
    slots[name] = document.createElement(tag);
    slots[name].className = `slot-${name}`;
    root.append(slots[name]);
  }
  const filled = { header: null, side: null, footer: null };

  // A component still on its way shows the theme's placeholder in its place, until it has drawn itself (it replaces
  // its element's contents) or its mount is over. Every component of a slot gets one at once: what is coming, shown.
  // A component's LOADING is INHERITED from the capabilities it uses: each component gets its own view of them
  // (`ctx.require` in the ctx it is mounted with), and every call through that view still running — and every result
  // that says it is still arriving (a `settled` promise: a table, a room) — is that component's work, and marks its panel
  // busy (`aria-busy`: the theme's line). The placeholder covers it only until its MOUNT is over (it drew itself then):
  // work it starts after — a background tick, a table still arriving, a subscription — never covers what it drew.
  // `ctx.pending(promise)`: anything else a component waits on.
  const CAP = 20000;
  function tracker(el) {
    let n = 0;
    const work = p => {
      const w = Promise.race([Promise.resolve(p), new Promise(r => setTimeout(r, CAP))]).catch(() => {});
      n += 1;
      el.setAttribute("aria-busy", "true");
      w.finally(() => {
        n -= 1;
        if (n) return;
        el.removeAttribute("aria-busy");
      });
      return p;
    };
    return { work };
  }
  // A capability as a component sees it: its functions, each call counted as the component's work. What a call gives
  // back is seen the same way (a table's own calls count too), and a result's `settled` is waited on. Only plain
  // objects are viewed (a capability, a table); data, bytes and DOM pass as they are.
  const plain = v => v && typeof v === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(v));
  function view(v, work) {
    if (!plain(v) || !Object.values(v).some(x => typeof x === "function")) return v;
    return new Proxy(v, {
      get(t, k) {
        const x = Reflect.get(t, k, t);
        if (typeof x !== "function") return x;
        const counted = f => (...args) => {
          const r = f.apply(t, args);
          if (!(r instanceof Promise)) return plain(r) ? view(r, work) : r;
          return work(
            r.then(got => {
              if (got?.settled instanceof Promise) work(got.settled);
              return view(got, work);
            }),
          );
        };
        // A function's OWN functions seen the same way — a total read's `.strict` (10-13: the wrapper dropped them, and
        // every component reading `.strict` failed: "membership.nodes.strict is not a function").
        const own = Object.entries(x).filter(([, v]) => typeof v === "function");
        return Object.assign(counted(x), Object.fromEntries(own.map(([n, f]) => [n, counted(f)])));
      },
    });
  }
  const placeholders = new Map(); // element -> placeholder
  // CLOSING a component (its slot filled anew): its `ctx.signal` aborted — listeners added with it, fetches and timers
  // it tied to it end with it (FOUNDATION.md §3: an app's work ends when it closes).
  const mountedIn = { header: [], side: [], body: [], footer: [] }; // slot → [{ name, ac }]
  const turns = {};
  async function fill(slot, names) {
    for (const m of mountedIn[slot].splice(0)) {
      m.ac.abort();
      if (slot === "body") lifeOf()?.then(l => l?.become("app", m.name, "closed", {})).catch(() => {});
    }
    slots[slot].replaceChildren();
    // (Filled again while this waits — two quick moves —: the later one alone fills it, or the slot held two of each.)
    const turn = (turns[slot] = (turns[slot] ?? 0) + 1);
    const theme = manifest.theme ? await require(manifest.theme) : null;
    if (turn !== turns[slot]) return;
    const els = names.map(name => {
      const el = document.createElement("section");
      el.dataset.component = name;
      // The body's components and the side's (the rail) show the theme's placeholder until drawn.
      if (theme?.loading && (slot === "body" || slot === "side")) {
        const shown = slot === "body" ? ((manifest.apps ?? []).find(a => a.route === ctx.route)?.name ?? "this page") : "the side panel";
        const p = theme.loading(`Loading ${shown}…`);
        p.dataset.shown = shown;
        p.classList.add("cw-cover");
        placeholders.set(el, p);
        el.append(p);
        // Put back if the component's drawing took it out, until it is settled.
        const keep = new MutationObserver(() => placeholders.has(el) && !el.contains(p) && el.append(p));
        keep.observe(el, { childList: true });
        p.done = () => {
          keep.disconnect();
          placeholders.delete(el);
          p.remove();
        };
      }
      slots[slot].append(el);
      return el;
    });
    for (const [i, name] of names.entries()) {
      const el = els[i];
      // AN APP IN ITS OWN FRAME (the manifest's `framed`: its module and its GRANTS — FOUNDATION §3, "THE FRAME
      // RUNTIME"): never loaded into this page; the app host runs it in a frame with the page's runtime, every
      // capability it reaches checked against its grants.
      const grants = manifest.framed?.[name];
      // ITS KINDS: the domains of every app it is the page of — their `needs` — and what they declare they `reads` (a
      // permission the manifest shows: Drive every kind's files, Captions the videos it captions).
      const domainsOf = mod => [...new Set((manifest.apps ?? []).filter(a => { const p = manifest.pages?.[a.route]; return (Array.isArray(p) ? p : p?.body ?? []).includes(mod); }).flatMap(a => [...(a.needs ?? []), ...(a.reads ?? [])]))];
      let mod = grants ? { mount: async (c, host) => (await require("apphost")).mountCtx(host, { app: name, module: name, uses: grants, domains: domainsOf(name) }) } : await require(name);
      // AN APP's DISCOVER (`#/discover/<app>/spaces`, owner 10-21): the public spaces that have the app — a system page,
      // the same for every app, drawn in the app's place (`where.spacesPage`).
      const appEntry = (manifest.apps ?? []).find(a => a.route === ctx.route);
      if (appEntry && ctx.space === "discover" && /^spaces(\/|$)/.test(ctx.sub ?? "") && domainsOf(name).length)
        mod = { mount: async (c, host) => (await require("where")).spacesPage(host, appEntry.route.slice(1)) };
      // AN APP NOT RUN HERE (a page published as BYTES, not a module): run in its OWN FRAME by the app host, with the
      // system API only (FOUNDATION.md §3, "Apps are installed").
      if (turn !== turns[slot]) return; // (left while its package came: never mounted where nobody looks)
      if (mod instanceof Uint8Array) {
        const bytes = mod;
        // Its app (the manifest's entry for this page's route): its key and the KINDS it may make and read.
        const entry = (manifest.apps ?? []).find(a => a.route === ctx.route);
        const app = entry ? entry.route.slice(1) : name;
        mod = { mount: async (c, host) => (await require("apphost")).mount(host, { app, bytes, kinds: entry?.kinds ?? [] }) };
      }
      const t = performance.now();
      working.push(name);
      const p = placeholders.get(el);
      const track = tracker(el);
      const own = Object.create(ctx);
      own.require = n => require(n).then(v => view(v, track.work));
      own.pending = track.work;
      const ac = new AbortController();
      own.signal = ac.signal;
      mountedIn[slot].push({ name, ac });
      if (slot === "body") lifeOf()?.then(l => l?.become("app", name, "opening", {})).catch(() => {});
      const mounted = Promise.resolve(mod.mount(own, el)).finally(() => working.pop());
      await mounted.then(
        () => slot === "body" && lifeOf()?.then(l => l?.become("app", name, "open", {})).catch(() => {}),
        e => slot === "body" && lifeOf()?.then(l => l?.become("app", name, "failed", { why: String(e?.message ?? e).slice(0, 80) })).catch(() => {}),
      );
      // Its placeholder goes once its mount is over; the busy line stays while its own work runs.
      p?.done();
      await mounted;
      ctx.log("mounted", { what: `${slot}: ${name}`, ms: Math.round(performance.now() - t) });
    }
  }

  // What a page shows: `["a", "b"]` is its body; `{ body, header?, side?, footer? }` overrides the layout's slots.
  // A route names its page by the LONGEST page route it starts with; the rest is the page's SUB-PAGE (`#/account/nodes`:
  // the page `/account`, `ctx.sub` "nodes").
  // A SPACE: `/s/<space id>/…` is the rest's page IN that space (`ctx.space`: its id; none: the personal space), and
  // `/s/<space id>` alone the space's own page, `/space` (its Home). DISCOVER (the public network, nobody's space):
  // `/discover/…`, `ctx.space` "discover".
  const shell = msg => {
    try {
      if (parent !== window) parent.postMessage({ __freenet_shell__: true, ...msg }, "*");
    } catch {}
  };
  const shellAddress = () => location.hash && shell({ type: "hash", hash: location.hash });
  // A SHOW IN FLIGHT (a slow node's first load takes a minute): a re-show (keys arriving, `showAgain`) waits for it —
  // two shows at once mounted the page twice (audit 10-13).
  let inShow = 0;
  function show(at) {
    inShow += 1;
    return showNow(at).finally(() => (inShow -= 1));
  }
  // A BAR (header, side, footer) that did not draw: reported by its kind, and filled again by the page shown then — after
  // a pause, 4 times (as a page's own, `fail`).
  const barTries = {};
  function barFailed(slot, key, e) {
    met(slot, e, "bar-failed");
    boot.log("page", { what: `the ${slot} did not draw: ${e?.message ?? e}` });
    const n = (barTries[slot] = (barTries[slot] ?? 0) + 1);
    if (n > 4) return;
    setTimeout(() => {
      if (filled[slot] !== key) return;
      fill(slot, JSON.parse(key)).then(() => (barTries[slot] = 0), e => filled[slot] === key && barFailed(slot, key, e));
    }, 5000 * n);
  }
  // THE LAST MOVE ALONE is drawn: a show overtaken by the next (a login still being checked on a slow node, while a page
  // open to all was drawn) stops there — it used to draw its own app over the one opened after it.
  let moves = 0;
  async function showNow(at) {
    const mine = ++moves;
    const left = () => mine !== moves;
    const { inSpace, full } = placeOf(at);
    ctx.space = inSpace ? inSpace[1] : null;
    // A page MOVED (the manifest's `moved`: an app renamed): its old links open the new page, the address made the new.
    const moved = Object.entries(manifest.moved ?? {}).find(([from]) => full === from || full.startsWith(`${from}/`));
    if (moved) {
      history.replaceState(history.state, "", `#${inSpace ? at.slice(0, at.length - (inSpace[2] ?? "").length) : ""}${moved[1]}${full.slice(moved[0].length)}`);
      return show(location.hash.replace(/^#/, ""));
    }
    const route = routeIn(manifest, full);
    const raw = manifest.pages[route];
    const page = Array.isArray(raw) ? { body: raw } : raw;
    const t0 = performance.now();
    const rec = beginPage(route, t0);
    first?.again();
    ctx.log("page", { what: full });
    // The wrapper's "Loading…" line: gone once a page starts (its components show their own placeholders, and how long
    // it took is in the trace); it comes back for a failure.
    status.hidden = status.className !== "bad";
    ctx.route = route;
    ctx.sub = full.slice(route.length).replace(/^\//, "");
    // Every entry this page will need, asked for at once (the manifest lists them): no chain of one-by-one reads.
    // (A site with packs: only what no pack holds has an entry to read, and nothing of that is needed to draw a page.)
    if (!manifest.packs) for (const n of manifest.needs?.[route] ?? []) entry(n).catch(() => {});
    // THE BARS AND THE PAGE FILL AT THE SAME TIME (12-25: one after another, a side panel waiting on the login kept the
    // page's own body from starting, and one that failed kept it from ever being drawn). A bar that fails is tried again
    // by itself (`barFailed`); the page stands without it.
    for (const slot of ["header", "side", "footer"]) {
      const names = page[slot] ?? manifest.layout?.[slot] ?? [];
      const key = JSON.stringify(names);
      // A header or footer the new page shares is kept, not rebuilt; each shown component hears the new route.
      if (filled[slot] !== key) {
        filled[slot] = key;
        fill(slot, names).then(
          () => ((barTries[slot] = 0), first?.drawn(slot)),
          e => filled[slot] === key && barFailed(slot, key, e),
        );
      }
    }
    // ACCESS (the manifest's, per page, as any website's routes): a `login` page is drawn only for someone logged in;
    // for a visitor `login-page` stands in its place, saying what is there and how to log in — never a dialog by itself
    // (owner 12-27). An app's DISCOVER is public whatever its own page is (Chat's, Contact's). Every other page is
    // public: what it shows is the access rules'.
    const app = (manifest.apps ?? []).find(a => a.route === route);
    const open = page.access !== "login" || (ctx.space === "discover" && (app?.views ?? []).includes("public"));
    const someone = open || (await (await require("auth")).check.strict());
    // (An app's site from before `login-page` under this loader — the two sites arrive apart, and either may be first:
    // the dialog, as that site knows it; closed, Home.)
    if (!someone && !manifest.packages["login-page"]) {
      if (rec.out === "loading") rec.out = "login"; // (waiting on the person: not the page stuck)
      if (!(await (await require("login")).session())) {
        if (location.hash.replace(/^#/, "") === at) location.hash = "#/";
        return;
      }
      if (rec.out === "login") rec.out = "loading";
    }
    const body = someone || !manifest.packages["login-page"] ? (page.body ?? []) : ["login-page"];
    if (left()) return;
    await fill("body", body);
    if (left()) return;
    first?.done();
    dispatchEvent(new CustomEvent("craftworks:route", { detail: route }));
    shellAddress();
    ctx.appsOpened.add(route);
    ctx.log("page ready", { what: route, ms: Math.round(performance.now() - t0) });
    pageMove("run");
    watchPage(rec, t0);
    retries = 0; // (a page shown: the next failure gets its tries again)
    // …and a failure said before it (a try that failed) gone: the page is here now.
    if (status.className === "bad") (status.className = ""), (status.hidden = true);
  }

  // THE TRACE: always recorded (the wrapper's log), shown only on demand. A small toggle; the `trace` component is
  // fetched the first time it is opened.
  // What the Stack tab shows: the app as its manifest names it, where each part comes from, and what is loaded now.
  const stack = {
    manifest: () => manifest,
    appSite: () => location.pathname.split("/")[4] ?? "",
    loaderSite: () => boot.loaderBase.pathname.split("/")[4] ?? "",
    loaderVersion: VERSION,
    loaded: name => loaded.has(name),
    // Its pieces (k data + m parity), once its entry was read (null: not needed yet).
    pieces: name => (read.has(name) ? `${read.get(name).k}+${read.get(name).m}` : null),
    askedBy: name => askedBy.get(name),
    site: () => ctx.siteV ?? null,
    startedAt: () => startedAt,
    close: () => document.getElementById("cw-trace")?.click(),
    canTell,
    canSeeReports: () => canTell() && !!visit.steps.login, // (theirs are kept in their account)
    tell: tellSupport,
    // THE NODE's OWN TRACE (`identity`'s: what it did by itself for the account logged in), or why it cannot be read.
    nodeTrace: async () => {
      if (!visit.steps.login) return { why: "Log in to read it: your node keeps it for your account." };
      const got = await soonest(require("auth").then(a => a.identity.upkeepTrace()).then(x => x?.trace?.lines, () => null), 15000);
      return got ? { lines: got } : { why: "Your node did not answer within 15 seconds when asked for its own trace. Try again in a moment." };
    },
    // THIS PAGE's HEALTH, for the trace's Health tab: the visit as a report carries it, and what became of the reports.
    health: async () => ({ site: ctx.siteV ?? null, loader: VERSION, at: new Date().toISOString(), ...(await visitNow()), reports: loaded.has("health") ? ((await soonest(health()))?.sent() ?? null) : null }),
    // GET THE NEWEST: this node follows (subscribes to) the app's site and the loader's — a node holding a copy answers
    // a plain GET from it — then the page loads again. Returns what each said.
    // Through the ONE READ DOOR (`node.read`: read, then followed — re-followed after a reconnect), marked stale first
    // (`changed`) so it is read again now.
    async fresh() {
      const node = await require("node");
      const out = [];
      for (const site of [stack.appSite(), stack.loaderSite()].filter(Boolean)) {
        const id = node.glue.CraftworksCore.id_bytes(site);
        node.changed(hex(id));
        const kind = await node.read(id, "getting the newest", { ms: 60000 }).then(got => (got ? "got" : "get-failed"), e => `failed: ${ctx.say(e)}`);
        ctx.log("newest", { what: `${site.slice(0, 8)}…: ${kind}` });
        out.push({ site, kind });
      }
      return out;
    },
  };

  // (And for a person's own report of a problem, `report`: the same numbers, and the log's clock.)
  ctx.pageHealth = stack.health;
  ctx.startedAt = stack.startedAt;

  function traceToggle() {
    const b = document.createElement("button");
    b.id = "cw-trace"; // (hidden by the dock once it is up: the header's button opens it)
    b.textContent = "Trace";
    b.hidden = !!first; // (not over the loading screen, which has "See what's wrong")
    b.title = "What this page did, and what went wrong";
    b.style.cssText = "position:fixed;right:12px;bottom:66px;font-size:12px;padding:4px 8px;opacity:.7;z-index:2147483001";
    const panel = document.createElement("section");
    panel.id = "trace";
    panel.hidden = true;
    // (An OVERLAY over the app, never in its layout: its look is `trace.js`'s own.)
    document.body.append(panel, b);
    let trace = null; // asked for the first time it is opened; asked again if that failed
    b.onclick = async () => {
      panel.hidden = !panel.hidden;
      b.classList.toggle("on", !panel.hidden);
      b.hidden = !panel.hidden; // (open, it has its own Close)
      if (panel.hidden) return;
      if (trace) return (await trace.catch(() => null))?.shown();
      trace = boot.get(new URL("trace.js", boot.loaderBase), "trace").then(async ({ bytes, ms }) => {
        ctx.log("loaded", { what: "trace (the loader's)", bytes: bytes.length, ms });
        return (await boot.importBytes(bytes)).mount(ctx, panel, stack);
      });
      trace.catch(e => {
        trace = null;
        panel.hidden = true;
        b.classList.remove("on");
        b.hidden = false;
        ctx.log("trace", { what: `not opened: ${e?.message ?? e}` });
      });
    };
    // Opened by whoever asks (never closed by it); `at`: { from, to, find, what, why }, the lines of one task (`trace.js`).
    ctx.openTrace = async at => {
      if (panel.hidden) b.onclick();
      const t = await trace?.catch(() => null);
      if (at) t?.at(at);
    };
  }

  // IN-APP LINKS ARE THE LOADER'S. The node's page shell turns a same-site link click into a "navigate" and, for a hop
  // inside the same app, CLOSES ALL of the app's WebSockets first (freenet-core shell_bridge.js, same-contract
  // navigate), taking the frame to be replaced. A `#` link replaces nothing, so the app would lose its node connection
  // on every page change. A click on a `#` link is taken here, at the window, before the shell's listener on the
  // document, and becomes a plain hash change. Every other link stays the shell's.
  addEventListener(
    "click",
    e => {
      if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href^='#']") : null;
      if (!a) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      location.hash = a.getAttribute("href");
    },
    true,
  );

  const route = () => location.hash.replace(/^#/, "") || "/";
  // Where an address lands: in a space (or Discover) or not, the page's own path, and a manifest's route for it (the
  // longest that matches).
  function placeOf(at) {
    const inSpace = at.match(/^\/s\/([0-9a-f]{64})(\/.*)?$/) ?? at.match(/^\/(discover)(\/.*)?$/);
    return { inSpace, full: inSpace ? (inSpace[2] && inSpace[2] !== "/" ? inSpace[2] : "/space") : at };
  }
  const routeIn = (man, full) => Object.keys(man.pages).filter(r => full === r || full.startsWith(r === "/" ? "/" : `${r}/`)).sort((a, b) => b.length - a.length)[0] ?? "/";
  try {
    ctx.log("loader started", { what: `loader v${VERSION}` });
    traceToggle();
    racing().catch(() => {}); // (asked beside the manifest; a failure is met by the first package)
    const m = await boot.manifest();
    manifest = JSON.parse(new TextDecoder().decode(m.bytes));
    // The SITE's version (its manifest's hash): what every health report names — one package's hash cannot tell two
    // releases apart that left it unchanged.
    ctx.siteV = hex(await crypto.subtle.digest("SHA-256", m.bytes)).slice(0, 12);
    startPacks();
    await installRuntime(manifest.runtime);
    savesWatched();
    // THE LATEST VERSION, AT ONCE (owner 10-25): the page starts with the manifest served, each package fetched as
    // the page requires it — never held for all of them, never an older version run instead (a release is published
    // only once every piece is findable; a fetch that fails is asked again — `ctx.cache` keeps no failure).
    // Each package's VERSION (its sha256, as the manifest names it): what a record of a critical action carries.
    ctx.shaOf = n => manifest?.packages?.[n]?.sha256 ?? null;
    ctx.app = manifest.app;
    // The site's APPS, as its manifest lists them ({ name, icon, route }): what a desktop shows.
    ctx.apps = appsOf(manifest);
    // The kinds of the person's data the site USES (["notes", "pins"]): asked for together, in one prompt.
    ctx.uses = manifest.uses ?? [];
    // Earlier builds of the identity delegate (`<key>:<code hash>`, newest first): where a member made before this
    // build still is, until its next login moves it here.
    ctx.identityPrior = manifest.identity_prior ?? [];
    document.title = manifest.app;
    // The browser's TAB and ADDRESS BAR are the node's shell page's (this page is its iframe): told by its own message
    // (`__freenet_shell__`), the address after every move — a reload or a copied link opens where the person is.
    shell({ type: "title", title: manifest.app });
    addEventListener("craftworks:address", shellAddress);
    // The app's THEME (its manifest names it): applied before anything mounts, so nothing shows unstyled.
    // FAULTS first: what fails from here on is classified and reported by kind.
    faultNow = await fault();
    if (manifest.theme) await require(manifest.theme);
    // The SESSION layer (`login`), on every page as any site's: it answers a guest's "log in to do that" anywhere, and
    // guards the `login` pages.
    if (manifest.packages.login) require("login").catch(() => {});
    // DRAFTS (save on change: what is typed outlives the tab — FOUNDATION.md §3, "Close at any time").
    if (manifest.packages.drafts) require("drafts").catch(() => {});
    ctx.log("manifest read", {
      what: `${manifest.app}: ${Object.keys(manifest.packages).length} packages, ${Object.keys(manifest.pages).length} pages, site ${ctx.siteV}`,
      bytes: m.bytes.length,
      ms: m.ms,
    });
    addEventListener("hashchange", () => show(route()).catch(fail));
    await show(route());
    setTimeout(() => follow(m.bytes).catch(e => ctx.log("newest", { what: `following: ${e.message}` })), 2000);
  } catch (e) {
    fail(e);
  }

  // FOLLOWING: a node answers a plain GET of a site from the copy it holds, so a node that fetched an app once would
  // keep serving that version. Every page load has this node follow (subscribe to) the app's site and the loader's:
  // the network then sends it each new version. When one lands — the node says the site changed, or its manifest
  // (read again every minute and on focus) differs from the one this page runs — the page loads it by itself.
  async function follow(running) {
    // IN PLACE: the new manifest's changed packages all COMPONENTS (kind `module`), and what the site asks of the
    // person unchanged — the changed ones forgotten, the manifest swapped, every slot mounted again. False: reload.
    const inPlace = bytes => {
      let next;
      try {
        next = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        return false;
      }
      const same = k => JSON.stringify(next[k] ?? null) === JSON.stringify(manifest[k] ?? null);
      // (A new RUNTIME is a reload: the one installed stays this page's.)
      if (!["uses", "identity_prior", "theme", "layout", "runtime"].every(same)) return false;
      const names = [...new Set([...Object.keys(manifest.packages), ...Object.keys(next.packages)])];
      // (A PACK is the same packages a second time: those are compared one by one.)
      const changed = names.filter(n => manifest.packages[n]?.sha256 !== next.packages[n]?.sha256 && (next.packages[n] ?? manifest.packages[n]).kind !== "pack");
      if (changed.some(n => (next.packages[n] ?? manifest.packages[n]).kind !== "module")) return false;
      manifest = next;
      ctx.apps = appsOf(manifest);
      for (const n of changed) loaded.delete(n), entries.delete(n), read.delete(n);
      // (Each changed one fetched by itself: the new packs would bring all of them again.)
      packs.clear();
      for (const slot of Object.keys(filled)) filled[slot] = null;
      ctx.log("newest", { what: `taken in place (no reload): ${changed.join(", ") || "the manifest"}` });
      show(route()).catch(fail);
      return true;
    };
    const node = await require("node");
    const sites = [stack.appSite(), stack.loaderSite()].filter(Boolean);
    let told = false;
    // A newer version: TAKEN BY ITSELF, at the first moment nothing would be lost — nobody typing, no text waiting in a
    // box, no dialog open; looked at every 2 s, and taken at once when the page changes or goes out of view.
    // IN PLACE when only COMPONENTS changed (`inPlace`): the services — the node, the tables read, the keys — kept,
    // nothing read again. Anything else (a service, data, the loader): the page loaded again.
    const newer = (next = null) => {
      if (told) return;
      told = true;
      ctx.log("newest", { what: "a newer version is on this node: taking it when nothing would be lost" });
      const editable = el => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      // With DRAFTS, what is typed is saved (flushed before the reload) and put back after it: AN UPDATE IS A RESUME —
      // only an open dialog (a login: never drafted) holds it. Without them: as before, nothing typed is lost.
      // And a SAVE still owed (page UPDATING waits for `save` to owe nothing — FOUNDATION §3).
      const drafted = loaded.has("drafts");
      const busy = () =>
        !!document.querySelector("dialog[open]") ||
        (lifeNow?.count("save", "OWED") ?? 0) > 0 ||
        // (…nor while something plays in the page: an update is no reason for a song to stop.)
        [...document.querySelectorAll("audio")].some(a => !a.paused) ||
        (!drafted &&
          (editable(document.activeElement) ||
            [...document.querySelectorAll("textarea, input[type=text], input:not([type])")].some(x => x.value && !x.closest("header, [role=search]") && x.type !== "search")));
      let done = false;
      // ONE AT A TIME (the 2 s poll, a route change and hiding all call it): a second call while the first flush still
      // waited on its write saw nothing owed and reloaded under it (audit 10-13).
      let going = null;
      const go = () => (going ??= goOnce().finally(() => (going = null)));
      const goOnce = async () => {
        if (done) return;
        // Everything typed written first; a draft not saved holds the update until it is.
        if (drafted && !(await require("drafts").then(d => d.flush(), () => false))) return;
        if (done || busy()) return;
        done = true;
        poll();
        removeEventListener("hashchange", onRoute);
        document.removeEventListener("visibilitychange", onHidden);
        if (next && inPlace(next)) {
          running = next;
          told = false;
          return;
        }
        const n = document.createElement("div");
        n.setAttribute("role", "status");
        n.style.cssText =
          "position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:2147483002;background:Canvas;color:CanvasText;" +
          "border:1px solid #8886;border-radius:999px;box-shadow:0 4px 18px #0004;padding:6px 14px;font-size:.9rem";
        n.textContent = "Updating to the newest version…";
        pageMove("update");
        document.body.append(n);
        setTimeout(() => location.reload(), 400);
      };
      const tryNow = () => !busy() && go();
      const onRoute = () => go();
      const onHidden = () => document.visibilityState === "hidden" && go();
      const poll = ctx.every(null, 2000, tryNow);
      addEventListener("hashchange", onRoute);
      document.addEventListener("visibilitychange", onHidden);
      tryNow();
    };
    const check = async () => {
      const r = await fetch(new URL("manifest.json", location.href), { cache: "no-store" }).catch(() => null);
      if (!r?.ok) return;
      const now = new Uint8Array(await r.arrayBuffer());
      if (now.length !== running.length || now.some((x, i) => x !== running[i])) newer(now);
    };
    const loaderNew = loaderWatch(boot, () => newer());
    node.listen(said => {
      if (said.kind !== "changed" || !sites.includes(said.key)) return;
      void (said.key === stack.loaderSite() ? loaderNew.word() : check()).catch(() => {});
    });
    await stack.fresh();
    await check();
    // And the node's copy looked at again now and then, and when the page comes back into view: however it got there.
    const again = () => !told && Promise.all([check(), loaderNew.look()]).catch(() => {});
    // The node connection came back after a loss: what the page followed is followed again by the door (`node`), each
    // contract read once — never a reload (10-15). Only the version looked at.
    addEventListener("craftworks:node-back", () => void check().catch(() => {}));
    // Looked at again every minute — a lifecycle JOB, seen in the trace as any is.
    ctx.background("newest: job", require("lifecycle").then(l => l.job("newest", { every: 60000, delay: 60000, run: async () => again() })));
    addEventListener("focus", again);
  }

  // SHOWN AGAIN (FOUNDATION.md §2, R3): a page that FAILED because something was not readable yet or had not arrived
  // is shown again after a pause, a few times.
  let again = null;
  const showAgain = why => {
    clearTimeout(again);
    again = setTimeout(() => {
      if (inShow) return showAgain(why);
      ctx.log("page", { what: `shown again: ${why}` });
      filled.header = filled.side = filled.footer = null;
      show(route()).catch(fail);
    }, 300);
  };
  // Tables opened before their key was held (a words login: its keys arrived after the page opened) — every capability
  // built on them (roles, spaces, names) RESUMED: the page saved (drafts) and loaded again where the person is. An
  // unreadable table that opens now changes in place (no resume).
  // THE HEADER's PLACE, WATCHED (owner 10-15: "the header is still cut off" — never reproduced on a test node, so the
  // page that meets it says how): whenever anything scrolls, the page resizes, or the browser's visual viewport moves,
  // a header whose top is off the screen is said in the trace and reported — with what moved: the document or an
  // element holding the header scrolled (by how much), or the visual viewport (a focused field, a zoom). Once per cause.
  let headerSaid = null;
  const headerWatch = () => {
    const h = document.querySelector("header");
    if (!h) return;
    const top = Math.round(h.getBoundingClientRect().top);
    const vv = window.visualViewport;
    const vvTop = vv ? Math.round(vv.offsetTop) : 0;
    // (A header COLLAPSED is cut off too: its bar shorter than its own height says.)
    const short = Math.round(h.getBoundingClientRect().height) < 24;
    if (top >= 0 && vvTop <= 0 && !short) return void (headerSaid = null);
    const name = e => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${typeof e.className === "string" && e.className ? `.${e.className.split(" ")[0]}` : ""}`;
    const scrolled = [document.scrollingElement, ...document.querySelectorAll("*")].filter(e => e && e.scrollTop > 0 && e.contains(h)).map(e => `${name(e)} ${Math.round(e.scrollTop)}px`).slice(0, 4);
    const why = `the header's top at ${top}px${short ? `, its height ${Math.round(h.getBoundingClientRect().height)}px (--cw-bar ${getComputedStyle(document.documentElement).getPropertyValue("--cw-bar").trim() || "?"})` : ""}${vvTop > 0 ? `, the visual viewport moved ${vvTop}px (zoom ${vv?.scale?.toFixed?.(2) ?? "?"}, focus on ${document.activeElement ? name(document.activeElement) : "nothing"})` : ""}${scrolled.length ? `; scrolled: ${scrolled.join(", ")}` : ""}`;
    if (why === headerSaid) return;
    headerSaid = why;
    ctx.log("layout", { what: `header cut off — ${why}` });
    report("header-cut", ctx.route, why, { innerH: innerHeight, docH: document.documentElement.scrollHeight, bar: Math.round(h.getBoundingClientRect().height) });
  };
  addEventListener("scroll", headerWatch, true);
  addEventListener("resize", headerWatch);
  window.visualViewport?.addEventListener("scroll", headerWatch);
  window.visualViewport?.addEventListener("resize", headerWatch);
  new ResizeObserver(headerWatch).observe(document.documentElement);
  // TABLES OPENED AGAIN WITH THEIR KEYS (FOUNDATION §2 R3): shown again in place — never a reload (10-15: a reload
  // after a login made here read every contract again; the door's held copies are kept by staying).
  addEventListener("craftworks:reopen", () => showAgain("tables opened again with their keys"));
  // A VISITOR REFUSED (a members' space, an app that is one's own): the same answer as a page, with the way to log in
  // beside it — being logged in may change it. Whoever is logged in keeps the line as it is.
  const toVisitor = text => {
    if (!manifest.packages["login-page"]) return; // (a site from before it: the line stays)
    const at = location.hash;
    require("auth").then(a => a.check.strict()).then(s => {
      if (s || location.hash !== at) return;
      if (status.className === "said") (status.className = ""), (status.hidden = true);
      ctx.refusal = text;
      return fill("body", ["login-page"]);
    }).catch(x => ctx.log("login page", { what: x?.message ?? String(x) }));
  };
  addEventListener("craftworks:refused", e => toVisitor(e.detail));
  function fail(e) {
    // Whatever was thrown, said (a rejection with no Error showed "undefined").
    const said = e?.message ?? (typeof e === "string" ? e : (() => { try { return JSON.stringify(e); } catch { return String(e); } })());
    // An EXPECTED refusal (a members-only app opened from outside) or a guest asked to log in is the page's answer:
    // said as it is, never reported as a fault.
    const kind = faultNow?.classify(e).kind ?? (e?.expected ? "refused-expected" : null);
    if (kind === "refused-expected" || kind === "login-needed") {
      const r = visit.routes.at(-1);
      if (r?.out === "loading") r.out = "said";
      else visit.routes.push({ r: ctx.route, out: "said" });
      ctx.log("page", { what: `${location.hash}: ${said}` });
      first?.done(); // (the page's answer, said on it)
      const text = faultNow?.say(e) ?? said;
      status.textContent = text;
      status.className = "said";
      status.hidden = false;
      toVisitor(text);
      return;
    }
    const r = visit.routes.at(-1);
    if (r?.out === "loading") r.out = "failed";
    else visit.routes.push({ r: ctx.route, out: "failed" });
    met(ctx.route, e, "page-failed"); // (never its address: a space's, a person's)
    // Not readable yet, or not arrived: tried again when keys come (`craftworks:reopen`), or after a pause — 4 times.
    if ((kind === "sealed" || kind === "not-yet" || kind === "transient") && retries < 4) {
      retries += 1;
      setTimeout(() => showAgain(`after a ${kind} failure (try ${retries})`), 5000 * retries);
    }
    if (visit.n === 0) setTimeout(sendVisit, 2000);
    boot.log("page failed", { what: `${location.hash}: ${said}${e?.stack ? ` — ${String(e.stack).split("\n").slice(0, 3).join(" | ")}` : ""}` });
    if (first) return first.failed(said);
    status.textContent = `Could not load: ${said}`;
    status.append(Object.assign(seeWhy(), { style: LINK }));
    if (canTell()) status.append(Object.assign(tellWhy(() => ({ what: "Could not load this page", why: said })), { style: LINK }));
    status.className = "bad";
    status.hidden = false;
  }
}
