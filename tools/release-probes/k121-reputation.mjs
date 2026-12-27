// REPUTATION BY ITSELF, the token OFF (docs/REPUTATION.md §8): vouched, seen by others, the levels, the mark beside a name,
// taken back, still so after a reload. Trust starts at an account made here, so it runs in two parts, the site
// published again between them with that account in place of Wren (`ROOTS` in packages/reputation.js, for the test only).
//   node k121-reputation.mjs make <file>    # six people registered on fx, by name; their ids and PINs in <file>
//   node k121-reputation.mjs run <file>     # W (the start) for A, B, C; A, B, C for D; E, whom nobody knows, for F
//   node k121-reputation.mjs join <file>    # after `run`: W's public space where people ask; D asks, W sees where D stands
// PHONE=1: every page as a phone has it (390 × 844, touch).
// SHOTS=<dir>: pictures of the pages.
import { readFileSync, writeFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, loginForm, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [part, file] = process.argv.slice(2);
const NAMES = { W: "Wren", A: "Maya", B: "Omar", C: "Lena", D: "Priya", E: "Tomas", F: "Ines" };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
async function open(port, hash = "#/chat") {
  const p = await (await b.newContext({ ...(process.env.PHONE ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } }), deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  await traced(p, `${port}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg), go: h => fr().evaluate(h => void (location.hash = h), h) };
}
const out = u => u.ev(async () => { const a = await app.require("auth"); if (await a.check()) await a.logout(); }).catch(() => null);
const shot = (u, name) => process.env.SHOTS && u.p.waitForTimeout(1500).then(() => u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const cardOf = async (u, did) => {
  await u.ev(async did => { const person = await app.require("person"); person.close(); await person.open({ getBoundingClientRect: () => ({ left: 420, bottom: 160 }) }, did); }, did);
  await u.f.locator(".cw-person button", { hasText: "Message" }).waitFor({ timeout: 60000 });
};
const standing = u => u.f.locator(".cw-person .cw-standing").innerText().catch(() => "");
const button = u => u.f.locator(".cw-person button", { hasText: /^(Vouch|Vouched ✓ · withdraw)$/ });
try {
  if (part === "make") {
    const who = {};
    for (const [k, name] of Object.entries(NAMES)) {
      const u = await open(17691);
      await out(u);
      await u.p.waitForTimeout(3000);
      await u.p.close();
      const v = await open(17691);
      const pin = `77${Object.keys(who).length}391`;
      const did = await register(v, pin, { say });
      // (Refused until the account's tree places this device, seconds after it is made: asked again, as k85-two does.)
      await until("the card written", () => v.ev(async name => ((await (await app.require("directory")).publish({ handle: name })), true), name).catch(() => null), 180000);
      await v.p.waitForTimeout(6000);
      who[k] = { name, pin, did };
      say(name, did);
      await out(v);
      await v.p.waitForTimeout(3000);
      await v.p.close();
    }
    writeFileSync(file, JSON.stringify(who));
    check("seven people made", Object.keys(who).length === 7);
  } else {
    const P = JSON.parse(readFileSync(file, "utf8"));
    const as = async k => {
      const u0 = await open(17691);
      await out(u0);
      await u0.p.waitForTimeout(2500);
      await u0.p.close();
      const u = await open(17691);
      const r = await loginForm(u, P[k].pin, (_, listed) => listed.find(d => d === P[k].did), { say });
      if (r.did !== P[k].did) throw new Error(`${P[k].name} did not log in: ${r.said}`);
      return u;
    };
    if (part === "join") {
      const w = await as("W");
      const desc = await w.ev(async () => {
        const [conversation, roles, index, space] = await Promise.all(["conversation", "roles", "index", "space"].map(n => app.require(n)));
        const sp = await space.create("server", `Asking ${Date.now() % 10000}`);
        const r = await roles.of(sp);
        await r.settled;
        await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
        await r.act({ act: "policy", path: "", action: "join", who: "ask" });
        await index.openRequests(await conversation.bagOf("open", sp.id));
        return { id: sp.id, name: sp.name, kind: sp.kind, governance: sp.governance };
      });
      await w.p.waitForTimeout(8000);
      await w.p.close();
      for (const k of ["D", "E"]) {
        const d = await as(k);
        await until(`${P[k].name} asked`, () => d.ev(async desc => { const c = await app.require("conversation"); await c.joinOpen(desc); return !!(await c.asked(desc.id)); }, desc), 90000, { every: 5000 });
        await d.p.waitForTimeout(5000);
        await d.p.close();
      }
      const w2 = await as("W");
      await w2.go(`#/spaces/${desc.id}/invites`);
      const row = k => w2.f.locator(".asks li", { hasText: P[k].name });
      const says = async (k, re) => {
        const t = await until(k, async () => { const x = await row(k).innerText().catch(() => ""); return re.test(x) ? x : null; }, 120000).catch(() => null);
        check(`${P[k].name}'s request says where they stand`, !!t, t ?? await row(k).innerText().catch(() => "no row"));
      };
      await says("D", /Vouched for by [23] people from [23] separate groups/); // (two once `run` took one back)
      await says("E", /Nobody has vouched for them yet/);
      await row("D").scrollIntoViewIfNeeded();
      await shot(w2, "join-requests");
      const wide = await w2.ev(() => document.documentElement.scrollWidth - innerWidth);
      check("nothing runs past the page's edge", wide <= 1, wide);
      await row("D").getByRole("button", { name: "Let in" }).click();
      await until("let in", async () => (await w2.ev(async id => { const [s, c] = await Promise.all(["space", "conversation"].map(n => app.require(n))); return c.members((await s.mine()).find(x => x.id === id)); }, desc.id)).includes(P.D.did), 90000).then(() => check("Let in still works beside it", true), e => check("Let in still works beside it", false, e.message));
      throw Object.assign(new Error("done"), { done: true });
    }
    // (The first, through the card as a person does it; the rest straight.)
    const vouch = async (u, k, on = true) => {
      await cardOf(u, P[k].did);
      await button(u).click();
      if (on) {
        const yes = u.f.locator(".cw-ask button[type=submit]"); // (the one panel asks: `theme.ask`)
        await yes.waitFor({ timeout: 10000 }).catch(() => { throw new Error("it did not ask first"); });
        await yes.click();
      }
      await until(on ? "vouched" : "taken back", async () => (on ? /^Vouched/ : /^Vouch$/).test(await button(u).innerText().catch(() => "")), 90000);
    };
    const guest = await open(17692);
    const level = did => guest.ev(async did => (await app.require("reputation")).of(did), did);
    check("the token is off here", await guest.ev(async () => (await app.require("beacon")).status().off === true));
    const pairs = { W: ["A", "B", "C"], A: ["D"], B: ["D"], C: ["D"], E: ["F"] };
    for (const [k, to] of Object.entries(pairs)) {
      const u = await as(k);
      for (const t of to) await vouch(u, t);
      say(P[k].name, "vouched for", to.map(t => P[t].name).join(", "));
      if (k === "W") {
        await u.go("#/settings/reputation");
        await u.f.locator(".cw-rows .cw-row").nth(2).waitFor({ timeout: 60000 });
        await shot(u, "own-page-vouching");
      }
      await u.p.waitForTimeout(3000);
      await u.p.close();
    }
    // SEEN FROM THE OTHER NODE, by nobody in particular.
    const seen = (what, k, ok) => until(what, async () => { const r = await level(P[k].did); return ok(r) ? r : null; }, CROSS_DEVICE_MS, { every: 3000 }).then(r => check(what, true, r), async () => check(what, false, await level(P[k].did)));
    await seen("Maya, whom the start vouches for, is vouched for", "A", r => r.level === "vouched" && r.by.length === 1);
    await seen("Priya, from three separate groups, is on the higher level", "D", r => r.level === "wide" && r.groups === 3 && r.by.length === 3);
    await seen("Ines, vouched for by someone unconnected, has no level, and the vouch is shown as such", "F", r => r.level === null && r.by.length === 1 && !r.by[0].linked);
    check("Tomas, for whom nobody vouched, has none", (await level(P.E.did)).by.length === 0);
    check("the start has no level of its own", (r => r.start && r.level === null)(await level(P.W.did)));
    // THE PAGES, as Maya.
    const u = await as("A");
    await cardOf(u, P.D.did);
    await until("the card says so", async () => /3 separate groups/.test(await standing(u)), 60000).catch(() => null);
    check("Priya's card: three people, you among them", /Vouched for by 3 people from 3 separate groups, you among them/.test(await standing(u)), await standing(u));
    check("and still vouched, after logging in again", /^Vouched/.test(await button(u).innerText()));
    await shot(u, "card-wide");
    const mark = await until("the mark beside a name", () => u.ev(async did => {
      const e = (await app.require("directory")).nameEl(did);
      await new Promise(r => setTimeout(r, 1500));
      return e.querySelector(".cw-vouched")?.className ?? null;
    }, P.D.did), 60000).catch(() => null);
    check("Priya's name carries the mark for several groups", /wide/.test(mark ?? ""), mark);
    await cardOf(u, P.F.did);
    await until("Ines's card says so", async () => /not connected/.test(await standing(u)), 60000).catch(() => null);
    check("Ines's card says the vouch is not connected", /Vouched for by 1 person, not connected to the rest yet/.test(await standing(u)), await standing(u));
    await shot(u, "card-unconnected");
    await cardOf(u, P.E.did);
    await until("Tomas's card says so", async () => /Nobody/.test(await standing(u)), 60000).catch(() => null);
    check("Tomas's card says nobody vouched", /Nobody has vouched for them yet/.test(await standing(u)), await standing(u));
    await shot(u, "card-none");
    await u.go("#/settings/reputation");
    await u.f.locator(".cw-standing .say", { hasText: "Vouched for by" }).waitFor({ timeout: 60000 }).catch(() => null);
    await shot(u, "own-page");
    await u.go(`#/u/${P.D.did}`);
    await u.f.locator(".them .cw-standing .say", { hasText: "Vouched for by 3" }).waitFor({ timeout: 60000 }).then(() => check("Priya's profile page says it", true), e => check("Priya's profile page says it", false, e.message));
    await shot(u, "profile");
    // TAKEN BACK: two groups are left, the higher level gone.
    await vouch(u, "D", false);
    await seen("taken back: Priya is from two groups, and no longer on the higher level", "D", r => r.level === "vouched" && r.groups === 2 && r.by.length === 2);
    await u.p.close();
    // The start's own vouch taken back: Maya and nobody below her only is connected.
    const w = await as("W");
    await vouch(w, "A", false);
    await seen("the start takes Maya's back: she has no level", "A", r => r.level === null);
    await vouch(w, "A");
    await seen("and vouches again: she has it again", "A", r => r.level === "vouched");
  }
} catch (e) {
  if (!e.done) check("the probe ran to its end", false, e.message);
}
await b.close();
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
