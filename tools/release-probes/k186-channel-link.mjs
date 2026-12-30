// A CHANNEL OPENED BY ITS ADDRESS (Chat, 12-30): its room is shown before the space's roles and its list of channels are
// here, so what they say of it afterwards is checked: its name, who may write, who may read, deleted, never made, its
// reader put out; another channel pressed meanwhile; and a phone. A (fx) makes the space, B (fy) is in it.
//   node k186-channel-link.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, register, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, d) => { say(ok ? "PASS" : "FAIL", what, JSON.stringify(d ?? null).slice(0, 400)); if (!ok) fails.push(what); };
let n = 0;
async function open(port) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 850 } });
  const u = { port, ctx };
  const page = async (hash, size) => {
    await u.p?.close();
    u.p = await ctx.newPage();
    if (size) await u.p.setViewportSize(size);
    await traced(u.p, `${port}-${++n}`, traceDir(import.meta.url));
    const p = u.p;
    const allow = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
    p.on("close", () => clearInterval(allow));
    await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/${hash}`);
    await pageReady(p);
    u.f = p.frameLocator("#app");
  };
  const fr = () => u.p.frames().find(x => x !== u.p.mainFrame() && x.url() !== "about:srcdoc");
  Object.assign(u, { page, ev: (fn, arg) => fr().evaluate(fn, arg) });
  await page("#/chat");
  return u;
}
const [A, B] = await Promise.all([open(17691), open(17692)]);
await Promise.all([register(A, `${fresh}-a`, { say }), register(B, `${fresh}-b`, { say })]);
const bDid = await B.ev(async () => (await (await app.require("space")).account()).id);

const { id, code } = await until("the space", () => A.ev(async () => {
  const [space, conversation] = await Promise.all(["space", "conversation"].map(n => app.require(n)));
  const sp = (await space.mine()).find(s => s.name === "Link hall") ?? (await space.create("server", "Link hall"));
  return { id: sp.id, code: await conversation.createInvite(sp, { uses: 1 }) };
}).catch(() => null), 180000, { every: 3000 });
const chan = fn => (u, ...a) => until(`${fn}`, () => u.ev(async ([id, fn, a]) => {
  const sp = (await (await app.require("space")).mine()).find(s => s.id === id);
  const c = await (await app.require("conversation")).channels(sp);
  await c.settled;
  if (fn === "list") return c.list().map(x => ({ id: x.id.split("/").pop(), name: x.name, meta: x.item?.meta ?? null }));
  const it = c.list().find(x => x.name === a[0]);
  if (fn === "add") return it ? true : (await c.add(a[0]), null);
  await c[fn](it, ...a.slice(1));
  return true;
}, [id, fn, a]).catch(e => (say("  ", fn, "again:", e.message.slice(0, 160)), null)), 240000, { every: 3000 });
const [list, add, setRead, setPost, remove] = ["list", "add", "setRead", "setPost", "remove"].map(chan);
await until("Chat is on", () => list(A).then(l => l.length > 0));
for (const c of ["plans", "notices", "backroom", "gone"]) await add(A, c);
const ids = Object.fromEntries((await until("every channel listed", () => list(A).then(l => (l.length >= 5 ? l : null)))).map(c => [c.name, c.id]));
say("channels", JSON.stringify(ids));
const at = c => `#/s/${id}/chat/${c}`;

// What a page of Chat shows: the room's title, its messages, whether one can write there, and what stands in its place.
const shows = u => u.ev(() => {
  const all = [];
  const walk = r => { for (const e of r.querySelectorAll("*")) { all.push(e); if (e.shadowRoot) walk(e.shadowRoot); } };
  walk(document);
  const seen = e => !!e && e.getClientRects().length > 0;
  const room = all.find(e => e.matches?.(".dc .room"));
  const write = [...(room?.querySelectorAll(".compose .rich[contenteditable=true]") ?? [])].filter(seen).length;
  return { hash: location.hash, room: room?.innerText.replace(/\s+/g, " ").trim().slice(0, 300) ?? null, seen: seen(room), write, chans: [...(document.querySelectorAll(".dc .chans button") ?? [])].map(x => x.innerText.trim()), text: document.body.innerText.replace(/\s+/g, " ").slice(0, 600) };
}).catch(() => null);
const sees = async (u, what, ok, ms = 120000) => {
  let last = null;
  const got = await until(what, async () => ((last = await shows(u)) && ok(last) ? last : null), ms).catch(() => null);
  check(what, !!got, got ? { hash: got.hash.split("/").pop(), room: got.room.slice(0, 120), write: got.write } : last);
  return got;
};
const type = async (u, text) => {
  await u.f.locator(".cw-room .compose .rich[contenteditable=true]").click({ timeout: 60000 });
  await u.p.keyboard.type(text);
  await u.p.keyboard.press("Enter");
};

await A.page(at(ids.plans));
await sees(A, "the owner's page of a channel: its name, and a place to write", s => /#plans/.test(s.room) && s.write);
await type(A, "Hello from the link");
await sees(A, "…and what they write there shows", s => /Hello from the link/.test(s.room));

await until("B joins", () => B.ev(async code => (await (await app.require("conversation")).join(code), true), code).catch(e => (say("  join again:", e.message.slice(0, 120)), null)), 240000, { every: 4000 });
await until("B is in it", () => B.ev(async ([id, me]) => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); if (!sp) return null; const r = await (await app.require("roles")).of(sp); await r.settled; return !!r.role(me); }, [id, bDid]).catch(() => null), CROSS_DEVICE_MS, { every: 3000 });
await until("B lists the channels", () => list(B).then(l => (l.length >= 5 ? l : null)), CROSS_DEVICE_MS, { every: 3000 });
await B.page(at(ids.plans));
await sees(B, "a member's page of a channel: its name, its messages, a place to write", s => /#plans/.test(s.room) && /Hello from the link/.test(s.room) && s.write, CROSS_DEVICE_MS);
await type(B, "And hello back");
await sees(A, "…what they write reaches the owner's open page", s => /And hello back/.test(s.room), CROSS_DEVICE_MS);

// ITS RULES: the same address, the channel changed.
await setPost(A, "notices", "admins");
await setRead(A, "backroom", "admins");
await remove(A, "gone");
await until("B has the rules", () => list(B).then(l => l.some(c => c.name === "notices" && c.meta?.write?.post === "admins") && l.some(c => c.name === "backroom" && c.meta?.read === "admins") && !l.some(c => c.name === "gone")), CROSS_DEVICE_MS, { every: 4000 });
await A.page(at(ids.notices));
await sees(A, "a channel only the admins post in: the owner can write", s => /#notices/.test(s.room) && s.write);
await B.page(at(ids.notices));
await sees(B, "…a member can't", s => /#notices/.test(s.room) && !s.write);
await new Promise(r => setTimeout(r, 8000));
await sees(B, "…nor later", s => /#notices/.test(s.room) && !s.write, 3000);
await B.page(at(ids.backroom));
await sees(B, "a channel only the admins read: a member is told so", s => /is read by the admins only/.test(s.room) && !s.write);
await A.page(at(ids.backroom));
await sees(A, "…the owner reads and writes it", s => /#backroom/.test(s.room) && s.write);
await type(A, "Between admins");
await sees(A, "…what they write there shows, and is sent", s => /Between admins/.test(s.room) && !/Sending/.test(s.room));
// (NEVER INTO THE CHANNEL EVERY MEMBER READS: what the page wrote before it knew of the rule went there, 12-30.)
const open_ = await A.ev(async ([id, cid]) => { const space = await app.require("space"); const sp = (await space.mine()).find(s => s.id === id); const r = await (await app.require("items")).room(space.channel(sp, cid, "")); await r.settled; return r.list().map(m => m.body ?? ""); }, [id, ids.backroom]);
check("…and is not where every member reads", !open_.some(x => /Between admins/.test(JSON.stringify(x))), open_);
await A.page(at(ids.backroom));
await sees(A, "…and is there on the next page", s => /Between admins/.test(s.room));
for (const [u, who] of [[A, "the owner"], [B, "a member"]]) {
  await u.page(at(ids.gone));
  await sees(u, `a channel deleted: ${who} gets one that is there`, s => /#(backroom|general|notices|plans)\b/.test(s.room) && !s.hash.endsWith(ids.gone));
}
await B.page(at("ffffffff"));
await sees(B, "an address of no channel: one that is there", s => /#(backroom|general|notices|plans)\b|read by the admins/.test(s.room) && !s.hash.endsWith("ffffffff"));

// ANOTHER PRESSED while the page still learns what the first one is.
await B.page(at(ids.plans));
await B.f.locator(`a[href$="/chat/${ids.general}"], .dc .chans button:has-text("general")`).first().evaluate(e => e.click(), null, { timeout: 60000 });
await new Promise(r => setTimeout(r, 6000));
await sees(B, "another channel pressed: it stays open", s => /#general/.test(s.room) && s.hash.endsWith(ids.general), 5000);

// A PHONE: the room fills the page, the list is a step back.
await B.page(at(ids.plans), { width: 390, height: 800 });
await sees(B, "on a phone: the channel is what shows", s => s.seen && /#plans/.test(s.room) && /And hello back/.test(s.room) && s.write);

// PUT OUT, with the address kept.
await until("B removed", () => A.ev(async ([id, did]) => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); const r = await (await app.require("roles")).of(sp); await r.settled; if (!r.role(did)) return true; await (await (await app.require("moderation")).of(sp)).remove(did); return null; }, [id, bDid]).catch(e => (say("  remove again:", e.message.slice(0, 160)), null)), 240000, { every: 4000 });
await B.page(at(ids.plans));
await sees(B, "someone removed: told so, no place to write", s => /You were removed from Link hall|not in (this|that) space|for its members only/i.test(s.text) && !s.write, CROSS_DEVICE_MS);

say(`RESULT: ${fails.length ? `FAIL ${fails.join(" | ")}` : "PASS"}`);
await b.close();
process.exit(fails.length ? 1 : 0);
