// EVERY PROBE PAGE's WHOLE TRACE, ALWAYS (owner 10-29: "why are you keep on guessing and not really logging the whole
// stack?"): each app event (`app.on` — it replays the page's history as it subscribes), every console message and page
// error, each navigation — appended to <OUT>/<probe>-trace/<page>.trace AS THEY HAPPEN (a crash loses nothing). Hooked
// again in every new frame (a reload makes one). A failure is READ from these files, never re-run behind a filter.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

// THE SITE the probes open, one owner: SITE, else the Mac's private nodes' (a box whose nodes were provisioned with
// another PUBLISH_KEY_SEED serves the app at another address: docs/RELEASE.md §0, tools/cloud/README.md §2).
export const SITE = process.env.SITE ?? "EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ";

export function traceDir(probeUrl) {
  const probe = path.basename(new URL(probeUrl).pathname, ".mjs");
  const d = path.join(process.env.OUT ?? `${process.env.TMPDIR ?? "/tmp"}/craftworks-probes`, `${probe}-trace`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export async function traced(page, label, dir) {
  const file = path.join(dir, `${label}.trace`);
  const put = line => fs.appendFileSync(file, `${new Date().toISOString().slice(11, 23)} ${line}\n`);
  page.on("console", m => put(`console.${m.type()}: ${m.text()}`));
  page.on("pageerror", e => put(`pageerror: ${e.stack ?? e.message}`));
  page.on("framenavigated", f => put(`navigated: ${f === page.mainFrame() ? "main" : "frame"} ${f.url().slice(0, 160)}`));
  await page.exposeBinding("__probeTrace", (_src, line) => put(line));
  // Each frame with an app hooked once: by the frame itself as soon as its app is there (12-26, k91 on 1.0.0: looked for
  // every 2 s, a login's page that reloaded after 1.3 s left no line, and what it did read as not done), and every 2 s any
  // frame that was open before this.
  const hookIn = () => {
    if (window.__traced || !globalThis.app?.on || !window.__probeTrace) return !!window.__traced;
    window.__traced = true;
    const where = location.href.slice(0, 24);
    app.on(e => window.__probeTrace(`[${where}] ${e.t ?? ""} ${e.step}: ${typeof e.what === "string" ? e.what : JSON.stringify(e.what ?? e)}`));
    return true;
  };
  await page.addInitScript(`{ const hookIn = ${hookIn}; const t = setInterval(() => hookIn() && clearInterval(t), 50); }`);
  const hook = setInterval(() => page.frames().forEach(f => f.evaluate(hookIn).catch(() => {})), 2000);
  page.on("close", () => clearInterval(hook));
}

// THE NODE's OWN DEBUG TRACE (its delegate: every request, answer and decision), read through a logged-in page of it and
// written beside the page traces as <dir>/node-<label>.trace.
export async function nodeTrace(u, label, dir) {
  const lines = await u.ev(async () => (await (await app.require("auth")).identity.upkeepTrace())?.trace?.lines ?? null).catch(e => [`ERR ${e.message}`]);
  fs.writeFileSync(path.join(dir, `node-${label}.trace`), (lines ?? ["(no trace answered)"]).join("\n") + "\n");
  return lines?.length ?? 0;
}

// ONE DEVICE's CHANGE SEEN ON ANOTHER (owner 12-08: "a correct result must reach other devices within 5 minutes, on
// every run" — anything slower is a bug): every cross-device propagation check in the probes and the upgrade gate waits
// this long at most, and no longer. Within-device checks keep their own limits.
export const CROSS_DEVICE_MS = 300000;
// A FILE RE-KEY's RESULT SEEN (owner 12-11: removal keeps RE-ENCRYPTING existing files, paced under freenet's duty
// budget, shared by members): a check that waits on a file re-key completing — the file under a new salt, a NODE
// re-keyed it, its re-keyed bytes read back — waits this long at most. Every other cross-device check keeps
// CROSS_DEVICE_MS.
export const REKEY_MS = 900000;

// WAITED ON A CONDITION, never a clock (owner 10-30: "put and get is fast — what is the wait for?"): `check` asked every
// half second until it gives something; past `ms`, an error naming what was waited for.
// WAITED FOR A CONDITION, `ms` at most (the one loop every probe waits with — 11-01: two probes kept their own):
// `every` ms between checks, `each` ms at most for one check (none: unbounded), `said(what, …)` told a check's failure.
export async function until(what, check, ms = 120000, { every = 500, each = null, said = null } = {}) {
  for (const end = Date.now() + ms; ; ) {
    const one = Promise.resolve().then(check);
    let t; // (each check's limit, let go once it answered: left running, a probe stayed that long after its RESULT, 12-24)
    const bounded = each ? Promise.race([one, new Promise((_, no) => (t = setTimeout(() => no(new Error(`a check took over ${each / 1000} s`)), each)))]).finally(() => clearTimeout(t)) : one;
    const v = await bounded.catch(e => (said?.(what, "check:", e.message), null));
    if (v) return v;
    if (Date.now() > end) throw new Error(`not within ${ms / 1000} s: ${what}`);
    await new Promise(r => setTimeout(r, every));
  }
}
// A PAGE SETTLED: its app loaded and its login check answered (logged in, or the login dialog to ask) — what every
// probe step after a load needs, and all it needs.
export const pageReady = (p, ms = 180000) =>
  until("the page settled", () => p.frames().find(f => f !== p.mainFrame() && f.url() !== "about:srcdoc")?.evaluate(async () => {
    if (!globalThis.app?.require) return false;
    if (await (await app.require("auth")).check.strict()) return true;
    // (Since 12-27 no page opens the dialog by itself: one that is only for someone logged in says so, with Log in on it —
    // pressed here, so a probe finds the dialog as it did.)
    if (!/^#\/(settings|store|docs|sheets|slides|chat|mail|contact|nodes|usage|wallet|spaces)(\/|$)/.test(location.hash) || /^#\/spaces\/./.test(location.hash)) return true;
    if (document.querySelector(".auth-dialog")) return true;
    document.querySelector(".slot-body .login-go button")?.click();
    return !!document.querySelector(".auth-dialog");
  }), ms);

// THE NODE's TRACE WITH NO PAGE (`tools/node-io` `node_trace`: the identity's `UpkeepTrace` over the node's local socket)
// — what a probe reads while every page is closed, never a page opened to ask. Its lines, or [] (and why, said).
export function nodeTraceRaw(port) {
  const tree = new URL("../..", import.meta.url).pathname;
  try {
    const out = execFileSync("cargo", ["run", "-q", "--manifest-path", `${tree}tools/node-io/Cargo.toml`, "--example", "node_trace", "--", `ws://127.0.0.1:${port}/v1/contract/command?encodingProtocol=native`, `${tree}packages/build/identity.wasm`], { encoding: "utf8", timeout: 300000, stdio: ["ignore", "pipe", "pipe"] });
    return out.split("\n").filter(Boolean);
  } catch (e) {
    console.log("node trace not read:", String(e.stderr || e.message).slice(0, 200));
    return [];
  }
}

// THE PIN SPENT WHERE IT CANNOT OPEN ANYTHING: every earlier build's answer of a wrong PIN, or of a build locked, in this
// probe's page traces (10-31, k86-mls: a login's walk asked every build with its PIN, one locked). The lines, each once.
export function pinSpray(dir) {
  const out = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".trace")))
    for (const l of fs.readFileSync(path.join(dir, f), "utf8").split("\n"))
      if (/earlier build: .* asked for (the member|a session): (wrongPin|locked)/.test(l)) out.push(`${f}: ${l.slice(13, 200)}`);
  return out;
}

// B1 (FOUNDATION "Earlier builds on a node"): of `pinSpray`'s lines, those where the build SAYS whom it holds — its own
// list, or the one kept here when it was unregistered — and still had a PIN asked of it (a build that cannot say may be
// asked by the find walk: its code answers nothing else). `ev`: the evaluate of a page on `port`'s node.
export async function pinOnListing(dir, ev, port) {
  const lines = pinSpray(dir).filter(l => l.startsWith(`${port}-`));
  const keys = [...new Set(lines.map(l => /earlier build: ([A-Za-z0-9]+)…/.exec(l)?.[1]).filter(Boolean))];
  if (!keys.length) return [];
  const listing = await ev(async keys => {
    const auth = await app.require("auth");
    const kept = new Map(((await auth.identity.parkedAccounts())?.parked ?? []).map(x => [x.prior.slice(0, 12), x.accounts]));
    const out = [];
    for (const k of keys) {
      const prior = app.identityPrior.find(p => p.startsWith(k));
      const a = prior ? await auth.identity.accountsFrom(prior) : null;
      if (Array.isArray(a?.accounts) || Array.isArray(kept.get(k))) out.push(k);
    }
    return out;
  }, keys);
  return lines.filter(l => listing.some(k => l.includes(`${k}…`)));
}

// THE LOGIN DIALOG, asked for as a person does where it is not open: the page's Log in button (a release before 12-27
// opens it by itself, and has no such button).
export const askLogin = u =>
  until("the login dialog, or a button that opens it", async () => {
    if (await u.f.locator(".auth-dialog").count()) return true;
    await u.f.locator(".login-go button").first().click({ timeout: 2000 }).catch(() => null);
    return u.f.locator(".auth-dialog").count();
  }, 180000);

// REGISTER on a page showing the login dialog (logged out), as a person does: the PIN twice, "Next", the words step
// once it SHOWS (an old build compiles its delegate on its first registration: minutes — 11-25, k93/k94 timed out at
// 60 s ticking a box not yet visible), "Create my account"; then the RELOAD the registration makes (`login`: the page
// loads again once the dialog resolves) and the account on the page after it — never a check that passes on the page
// being torn down (11-25, k94: "Execution context was destroyed", read during that reload). `u`: { p, f, ev }.
// The account's id.
export async function register(u, pin, { called = "", ms = 300000, say = console.log } = {}) {
  const dlg = u.f.locator(".auth-dialog");
  await askLogin(u);
  await dlg.locator("[data-tab=register]").click();
  if (called) await dlg.locator("[data-panel=register] input[name=called]").fill(called);
  await dlg.locator("[data-panel=register] input[name=pin]").fill(pin);
  await dlg.locator("[data-panel=register] input[name=again]").fill(pin);
  await dlg.locator('[data-panel=register] button:has-text("Next")').click();
  const kept = dlg.locator("input[name=kept]");
  await kept.waitFor({ state: "visible", timeout: ms }).catch(async e => { say("register: the words step did not show — the dialog says:", JSON.stringify((await dlg.innerText().catch(() => "?")).slice(0, 600))); throw e; });
  await kept.check();
  let navs = 0;
  const counted = () => (navs += 1);
  u.p.on("framenavigated", counted);
  try {
    await dlg.locator('button:has-text("Create my account")').click();
    return await until("registered, and the page loaded again", async () => navs > 0 && (await u.ev(async () => (typeof app?.require === "function" ? (await (await app.require("space")).account())?.id ?? null : null)).catch(() => null)), ms);
  } finally {
    u.p.off("framenavigated", counted);
  }
}

// THE WORDS FORM of a login dialog, reached as a person reaches it (12-24: an account is picked first, so the words are a
// step or two on — past the list of saved accounts, where there is one, then "I only have my recovery words"; a release
// before has them one press from its PIN). `dlg`: the dialog's locator.
export async function wordsForm(dlg, ms = 120000) {
  await dlg.locator("[data-tab=login]").click();
  await until("the login dialog's words form", async () => {
    if (await dlg.locator("form.words").isVisible()) return true;
    for (const way of ["form.find [data-to=words]", "form.device [data-to=words]", ".pick [data-to=find]"])
      if (await dlg.locator(way).isVisible()) {
        await dlg.locator(way).click({ timeout: 2000 }).catch(() => null);
        break;
      }
    return dlg.locator("form.words").isVisible();
  }, ms, { every: 500 });
}

// LOG IN on a page showing the login dialog (logged out), as a person does (FOUNDATION B1, B7): the accounts the dialog
// lists, then `choose(preset, listed)` — the account to pick ("" for one from an earlier version), or undefined: the
// form's own choice — the PIN, "Log in"; then the account on the page. A release before 12-24 lists them beside the PIN
// and PRESELECTS one (`preset`); since, none is: the person picks, and undefined picks only where there is nothing to.
// { did, preset, listed, picked, said } (`said`: the form's words when no account opened within `ms`).
export async function loginForm(u, pin, choose = () => undefined, { ms = 600000, say = console.log } = {}) {
  const dlg = u.f.locator(".auth-dialog");
  const form = dlg.locator("form.device");
  await askLogin(u);
  await dlg.waitFor({ state: "visible", timeout: 180000 });
  const listed = await u.ev(async () => (await (await app.require("auth")).accounts()).map(a => a.did));
  let preset = null;
  let picked = null;
  if (await dlg.locator(".pick").count()) {
    await until("the dialog's accounts read", () => dlg.locator('.pick[data-read="1"]').count(), 180000);
    const want = choose(null, listed);
    if (want) await dlg.locator(`.accounts button[data-did="${want}"]`).click();
    else {
      if (listed.length) await dlg.locator(".pick [data-to=find]").click();
      await dlg.locator("form.find .old").click();
    }
    picked = want ?? null;
  } else {
    const radios = form.locator("input[name=acct]");
    if (listed.length) await until("the form's account list drawn", async () => (await radios.count()) === listed.length + 1, 180000);
    const checked = () => form.locator("input[name=acct]:checked").getAttribute("value", { timeout: 2000 }).catch(() => null);
    preset = listed.length ? await checked() : null;
    const want = choose(preset, listed);
    if (want !== undefined) await form.locator(`input[name=acct][value="${want}"]`).check();
    picked = listed.length ? await checked() : null;
  }
  say("login form:", JSON.stringify({ listed: listed.length, preset: preset?.slice(12, 20) ?? null, picked: picked === "" ? "another" : (picked?.slice(12, 20) ?? null) }));
  await form.locator("input[name=pin]").fill(pin);
  await form.locator('button:has-text("Log in")').click();
  const did = await until("logged in from the form", () => u.ev(async () => (typeof app?.require === "function" && (await (await app.require("auth")).check.strict()) ? (await (await app.require("space")).account())?.id ?? null : null)).catch(() => null), ms, { every: 2000 }).catch(() => null);
  // (The login ends when its dialog goes: until then it puts the earlier builds away, and a probe that left the page there
  // cut that short — 12-26, k93 on 1.0.0.)
  if (did) await until("the dialog closed", async () => !(await dlg.isVisible().catch(() => false)), 130000).catch(() => null);
  const said = did ? null : await form.locator(".said").innerText().catch(() => "?");
  return { did, preset, listed: listed.length, picked, said };
}
// (In the page: a message from the node that names one of these contracts is handed on `ms` later: `addInitScript(holding, { ids, ms })`.)
export const holding = ({ ids, ms }) => {
  const names = ids.map(x => x.match(/../g).map(b => parseInt(b, 16)));
  const has = u => names.some(n => { for (let i = u.indexOf(n[0]); i >= 0; i = u.indexOf(n[0], i + 1)) if (n.every((b, k) => u[i + k] === b)) return true; return false; });
  const Own = window.WebSocket;
  window.WebSocket = class extends Own {
    constructor(...a) {
      super(...a);
      this.addEventListener("message", e => {
        if (e.later || !(e.data instanceof ArrayBuffer) || !has(new Uint8Array(e.data))) return;
        e.stopImmediatePropagation();
        window.__heldBack = (window.__heldBack ?? 0) + 1;
        setTimeout(() => this.dispatchEvent(Object.assign(new MessageEvent("message", { data: e.data }), { later: true })), ms);
      });
    }
  };
};
