// ONE "general" (12-30: a channel's readers limited to the admins, and a second, empty "general" stood beside it: the
// readers' group had been given one of its own). The owner limits the channel: still one, for them and for a member who is
// no admin; a new channel comes to both. A group from before, with its "general": left out while empty, also after a
// reload, and shown once something is written in it.
//   node k177-one-general.mjs <fresh>      (two nodes: 17691, 17692)
import { SITE, pageReady, register, until } from "./trace.mjs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const [fresh = Date.now()] = process.argv.slice(2);
const t0 = Date.now();
const say = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : String(JSON.stringify(got)).slice(0, 700)), ok || fails.push(what), ok);
const stop = e => (console.log("CRASH", e.stack), process.exit(1));
process.on("uncaughtException", stop), process.on("unhandledRejection", stop);
const b = await chromium.launch({ executablePath: process.env.CHROME });
const contexts = {};
async function open(port, at) {
  const p = await (contexts[port] ??= await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => page().evaluate(fn, arg) };
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${at}`);
  await pageReady(p);
  return u;
}
const enter = async (port, called) => {
  const u = await open(port, "#/chat");
  await register(u, `g${fresh}`, { called, say });
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(() => null), 180000);
  return u;
};
const A = await enter(17691, "olga"), M = await enter(17692, "max");
const id = await A.ev(async () => (await (await app.require("space")).create("server", "Garden")).id);
const code = await A.ev(async id => (await app.require("conversation")).createInvite(await (await app.require("space")).find(id), { uses: 1 }), id);
await M.ev(async c => (await app.require("conversation")).join(c), code);
const names = u => u.ev(async id => (await (await app.require("conversation")).channels(await (await app.require("space")).find(id))).list().map(c => c.name + (c.item.meta?.read ? `(${c.item.meta.read})` : "")).join(", "), id).catch(e => e.message);
const comes = async (u, what, want, ms = 120000) => check(what, await until(what, async () => (await names(u)) === want, ms).catch(() => false), await names(u));
const stays = async (u, what, want, s = 15) => { let odd = null; for (let i = 0; i < s; i++, await u.p.waitForTimeout(1000)) if ((await names(u)) !== want) odd ??= await names(u); return check(what, !odd, odd); };
await comes(A, "one channel in a new space", "general");
await comes(M, "one for a member", "general");

// ONE: limited to the admins.
await A.ev(async id => { const cs = await (await app.require("conversation")).channels(await (await app.require("space")).find(id)); await cs.setRead(cs.list()[0], "admins"); }, id);
await comes(A, "limited to the admins", "general(admins)");
await stays(A, "still one, for the owner", "general(admins)");
await comes(M, "still one, for a member", "general(admins)");
await A.ev(async id => (await (await app.require("conversation")).channels(await (await app.require("space")).find(id))).add("news"), id);
await comes(A, "a new channel", "general(admins), news");
await comes(M, "a new channel, for a member", "general(admins), news");

// TWO: a group from before, with a "general" of its own.
const gid = await A.ev(async id => (await (await app.require("space")).mine()).find(s => s.group === `audience:${id}/admins`)?.id, id);
const own = await A.ev(async g => (await (await app.require("items")).inPlaces({ spaces: [await (await app.require("space")).find(g)] }, "channel", { withVotes: false })).length, gid);
check("the readers' group has no channel of its own", own === 0, own);
await A.ev(async g => (await app.require("items")).submit({ board: g, title: "general", body: "", kind: "channel", meta: { cid: "0ldextra" }, audience: "members" }), gid);
await stays(A, "an older group's, empty: left out", "general(admins), news");
await A.p.close();
const B = await open(17691, `#/s/${id}/chat`);
await comes(B, "a reload", "general(admins), news");
await stays(B, "left out after a reload", "general(admins), news");
await B.ev(async id => { const S = await app.require("space"), room = await (await app.require("items")).room(S.channel(await S.find(id), "0ldextra", "general")); await room.settled; await room.post("message", "kept words"); }, id);
check("written in: shown", await until("shown", async () => (await names(B)).split("general").length === 3, 60000).catch(() => false), await names(B));
await B.ev((h => (location.hash = h)), `#/s/${id}/chat/0ldextra`);
check("with what was written", await until("its words", () => B.f.locator('.cw-room .msg:has-text("kept words")').count(), 60000).catch(() => false));
console.log("RESULT", fails.length ? `FAIL ${fails.join(" | ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
