// A VISITOR (12-27, owner: "for public pages, the popup for login is obstructive … Login only to post / upload"): every
// public address opens with no login dialog and shows what it is of; looking around for longer than the page's own saves
// take (30 s) opens none; what needs an account asks (a vote, a comment, a save, following a space), Escape leaves the
// person where they were; logged in from there, the same address again. As a new visitor (fy), and as someone whose
// account is saved on the node and who logged out (fx). What is private says so, on the page, with Log in.
//
//   node k142-visitor.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, until, register, loginForm } from "./trace.mjs";
const DIR = traceDir(import.meta.url);
const RUN = process.argv[2] ?? Date.now().toString(36);
const PIN = "2468101", PIN2 = "1357911";
const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(0).padStart(4), ...a);
const bad = [];
const check = (ok, what) => (log(ok ? "ok  " : "FAIL", what), ok || bad.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
let n = 0;
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(), u = { p, port, f: p.frameLocator("#app") };
  await traced(p, `${port}-${++n}`, DIR);
  u.frame = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  u.ev = (g, a) => u.frame().evaluate(g, a);
  u.dialog = () => u.f.locator(".auth-dialog").count();
  // (An app draws in its own frame: the text of the page and of it.)
  u.text = async () => (await Promise.all(p.frames().slice(1).map(x => x.evaluate(() => (document.querySelector(".slot-body") ?? document.body).innerText).catch(() => "")))).join(" ").replace(/\s+/g, " ");
  // A control of the page or of the app's frame, pressed as a person does.
  u.press = async sel => {
    for (const x of p.frames().slice(1)) {
      const l = x.locator(sel).first();
      if (await l.isVisible().catch(() => false)) return (await l.click({ timeout: 5000 }), true);
    }
    return false;
  };
  u.go = hash => p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/${hash}`);
  await u.go(hash);
  return u;
}
let result = "FAIL";
try {
  // 1. A makes one of each, public, and two spaces: one anyone may read, one its members'.
  const a = await open(17691, "#/settings");
  await pageReady(a.p);
  const did = await register(a, PIN, { say: () => {} });
  await until("A's card", () => a.ev(async () => ((await (await app.require("directory")).publish()), true)), 180000);
  const make = x => until(`made: ${x.kind}`, () => a.ev(async x => {
    const [items, files] = await Promise.all(["items", "files"].map(n => app.require(n)));
    const fs = x.file ? [await files.put(new File([new TextEncoder().encode(x.file)], `${x.title}.txt`, { type: "text/plain" }), { public: true, app: "drive" })] : [];
    const ref = await items.submit({ kind: x.kind, title: x.title, body: x.body ?? "", files: fs, audience: x.audience ?? "public", board: x.board ?? null, meta: x.meta ?? {} });
    return items.pageOf(ref, x.kind);
  }, x), 120000, { every: 3000 });
  const space = (name, pub) => until(`the space ${name}`, () => a.ev(async ([name, pub]) => {
    const S = await app.require("space");
    const s = (await S.mine()).find(x => x.name === name) ?? (await S.create("server", name));
    const r = await (await app.require("roles")).of(s);
    await r.settled;
    if (pub) await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
    await r.enable("text", true);
    return s.id;
  }, [name, pub]), 180000, { every: 3000 });
  const [openS, shutS] = [await space(`Open ${RUN}`, true), await space(`Shut ${RUN}`, false)];
  const t = k => `${k} ${RUN}`;
  const links = [];
  for (const x of [{ kind: "post" }, { kind: "note" }, { kind: "wiki" }, { kind: "paste" }, { kind: "file", file: "a plan" }, { kind: "poll", meta: { options: ["Tea", "Coffee"] } }, { kind: "form", meta: { fields: [{ label: "Name", type: "text" }] } }])
    links.push([x.kind, await make({ body: "words", ...x, title: t(x.kind) }), t(x.kind)]);
  links.push(["a post of a public space", await make({ kind: "post", title: t("inside"), body: "words", board: openS }), t("inside")]);
  const post = links[0][1];
  links.push(["the public space", `#/s/${openS}`, `Open ${RUN}`], ["its board", `#/s/${openS}/board`, t("inside")], ["a person", `#/u/${did}`, `#${did.replace(/^did:craftec:/, "").slice(0, 6)}`], ["their notes", `#/note/u/${did}`, t("note")], ["their files", `#/drive/u/${did}`, t("file")],
    ["Home", "#/", "Productivity"], ["Note's Home", "#/note", t("note")], ["Board's Home", "#/discover/board", t("post")]);
  // What is not public: said on the page, no dialog.
  const own = [["a members' space", `#/s/${shutS}`, "log in to open it"], ["its board", `#/s/${shutS}/board`, "log in to open it"], ["a post kept private", await make({ kind: "post", title: t("secret"), body: "words", audience: "private" }), "log in to open it"], ["Chat", "#/chat", "Log in to open your messages"], ["Docs", "#/docs", "Log in to open your documents"], ["Settings", "#/settings", "Log in to open your settings"]];
  await a.p.waitForTimeout(40000); // (its page pushes what it made)

  async function visit(port, who) {
    const all = [...links, ...own];
    const one = async ([what, hash, says]) => {
      const u = await open(port, hash);
      let dialog = false;
      const shown = await until(what, async () => ((dialog ||= !!(await u.dialog())), (await u.text()).includes(says)), 90000).catch(() => false);
      await u.p.waitForTimeout(4000);
      dialog ||= !!(await u.dialog());
      const text = await u.text();
      check(shown && !dialog && !text.includes(t("secret")), `${who}: ${what} ${shown ? "shows" : `DOES NOT SHOW (${text.slice(0, 160)})`}${dialog ? ", with the DIALOG over it" : ""}`);
      check(await u.f.locator(".bar .login-go button").first().isVisible(), `${who}: ${what}: Log in in the top bar`);
      await u.p.context().close();
    };
    const left = [...all];
    await Promise.all([0, 1, 2].map(async () => { while (left.length) await one(left.shift()); }));
  }
  await visit(17692, "a new visitor");

  // 2. LOOKING AROUND: links pressed, the page read past its own saves (every 30 s) with a press just before each.
  const v = await open(17692, "#/");
  await until("Home drawn", async () => (await v.text()).includes("Productivity"), 60000);
  let asked = 0;
  await v.press('.cw-icons a[href="#/discover/board"]');
  for (let i = 0; i < 40; i++) (asked += await v.dialog(), await v.p.mouse.click(640, 780), await v.p.waitForTimeout(1000));
  await v.ev(async h => (location.hash = h), post);
  await until("the post", async () => (await v.text()).includes(t("post")), 60000);
  for (let i = 0; i < 40; i++) (asked += await v.dialog(), await v.press("h1, h2, h3"), await v.p.waitForTimeout(1000));
  check(!asked, "80 s of looking around, pressing things: never asked to log in");

  // 3. WHAT NEEDS AN ACCOUNT asks, and Escape leaves it as it was.
  const asks = async (what, sel) => {
    const pressed = await until(what, () => v.press(sel), 30000).catch(() => false);
    const d = pressed && (await until("the dialog", () => v.dialog(), 15000).catch(() => false));
    check(!!d, `${what}: asks to log in${pressed ? "" : " (nothing to press)"}`);
    await v.p.keyboard.press("Escape");
    await v.p.waitForTimeout(500);
    check(!(await v.dialog()) && (await v.ev(() => location.hash)) === post, `${what}: closed with Escape, still on the post`);
  };
  await asks("a vote", 'button[aria-label*="pvote" i], button[title*="pvote" i], .vote button');
  await asks("a save", 'button[aria-label="Save" i], button[title="Save" i], button:text-is("Save")');
  await asks("a comment", 'button:text-is("Log in to comment")');

  // 4. AN ACCOUNT MADE FROM THERE: the same post after it, the button that asked now the box to write in.
  await v.press('button:text-is("Log in to comment")');
  await register(v, PIN2, { say: () => {} });
  await until("the post again, as someone", async () => (await v.text()).includes(t("post")) && !(await v.text()).includes("Log in to comment"), 120000).catch(() => null);
  check((await v.ev(() => location.hash)) === post && !(await v.text()).includes("Log in to comment") && !(await v.dialog()), "an account made from a post: back at the post, able to comment");
  check(!(await v.f.locator(".bar .login-go").count()), "…and no Log in in the top bar");

  // 5. SOMEONE WHO LOGGED OUT, their account saved here: the same, and logged in from a link they are back at it.
  await a.ev(async () => void (await (await app.require("auth")).logout()));
  await a.p.waitForTimeout(3000);
  await visit(17691, "logged out");
  const o = await open(17691, post);
  await until("the post", async () => (await o.text()).includes(t("post")), 60000);
  const back = await loginForm(o, PIN, () => did, { say: () => {} });
  await until("the post again", async () => (await o.text()).includes(t("post")) && (await o.ev(async () => (await (await app.require("space")).me()))) === did, 120000).catch(() => null);
  check(back.did === did && (await o.ev(() => location.hash)) === post && (await o.text()).includes(t("post")), "logged in from a post's page: back at the post");
  result = bad.length ? "FAIL" : "PASS";
} catch (e) {
  log("stopped:", e.stack?.slice(0, 600));
}
console.log(`RESULT ${result}${bad.length ? ` (${bad.length}): ${bad.slice(0, 6).join(" | ")}` : ""}`);
await b.close();
process.exit(result === "PASS" ? 0 : 1);
