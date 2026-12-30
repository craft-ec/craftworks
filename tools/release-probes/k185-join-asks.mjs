// K185 WHO GETS INTO A SPACE, as its people and the one asking see it (12-30, three faults found on v523).
// 1. A removed person who enters an old invite code is told so, never "You are in"; let in again by an invite, they are in.
// 2. A role's readers (a channel only they read) are a group of their own: no row of "Your spaces", for the owner or for them.
// 3. A request to join shows in the bell of whoever may let them in, by itself, and on an Invites page left open, a second one
//    too; gone from the bell once seen, and still seen after a reload.
//   node k185-join-asks.mjs <fresh>      (six digits; SHOTS=<folder>: pictures)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), SHOTS = process.env.SHOTS, fresh = process.argv[2] ?? String(Date.now()).slice(-6);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [], check = (what, ok, saw) => { say(ok ? "PASS" : "FAIL", what, saw === undefined ? "" : JSON.stringify(saw).slice(0, 600)); if (!ok) fails.push(what); };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await traced(p, String(port), TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (g, a) => fr().evaluate(g, a), go: h => u.ev(h => { location.hash = h; }, h), shot: name => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png` }) };
  // (An earlier run's account still logged in on that node: out first.)
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await p.reload();
    await pageReady(p);
  }
  u.said = () => u.ev(() => { const s = [...document.querySelectorAll(".sa > .said, .sa > .ok")].find(x => !x.hidden); return s ? { text: s.innerText, ok: s.className === "ok" } : null; }).catch(() => null);
  u.rows = () => u.ev(() => [...(document.querySelector(".sa .cw-rows")?.children ?? [])].map(x => x.innerText.replace(/\s+/g, " "))).catch(() => []);
  u.enter = async code => { await u.go("#/settings"); await u.go("#/spaces"); await u.f.locator(".sa input[name=code]").fill(code); await u.f.locator(".sa form", { hasText: "Join a space" }).getByRole("button", { name: "Join" }).click(); };
  u.bell = () => u.ev(async () => (await app.require("activity")).recent().filter(x => String(x.key).startsWith("join/")).map(({ where, text, count, by }) => ({ where, text, count, by }))).catch(() => null);
  u.asks = () => u.ev(() => [...document.querySelectorAll(".cw-set ul.asks li")].filter(x => /Let in/.test(x.innerText)).map(x => x.innerText.replace(/\s+/g, " "))).catch(() => []);
  // Where this person stands in a space, as their own page knows it.
  u.stand = id => u.ev(async id => { const [S, R, C] = await Promise.all(["space", "roles", "conversation"].map(n => app.require(n))), me = (await S.account()).id, sp = (await S.mine()).find(s => s.id === id); if (!sp) return "not listed"; const r = await R.of(sp); return { left: r.left, role: r.role(me), out: r.standing(me, Date.now()), placed: (await C.selfState(sp)).placed }; }, id).catch(e => e.message.slice(0, 80));
  return u;
}
const within = (what, f, ms, every = 500) => { const t0 = Date.now(); return until(what, f, ms, { every }).then(got => ({ got, s: Math.round((Date.now() - t0) / 1000) }), () => null); };
try {
  const [A, B, C] = await Promise.all([open(17691, "#/settings"), open(17692, "#/settings"), open(17693, "#/settings")]);
  [A.did, B.did, C.did] = await Promise.all([A, B, C].map((u, i) => register(u, `${fresh}${i + 1}`, { say, called: ["Ada", "Ben", "Cleo"][i] })));
  const choir = `Harbour Choir ${fresh}`, circle = `Reading circle ${fresh}`;
  const made = await A.ev(async ([choir, circle]) => {
    const [space, roles, conv] = await Promise.all(["space", "roles", "conversation"].map(n => app.require(n)));
    const one = await space.create("server", choir), two = await space.create("server", circle), r = await roles.of(two);
    await r.settled;
    await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
    await conv.setJoin(two, "ask");
    return { one: one.id, two: two.id, code: await conv.createInvite(one, { days: 7, uses: 0 }), desc: { id: two.id, name: circle, kind: two.kind, governance: two.governance } };
  }, [choir, circle]);
  say("made", JSON.stringify({ one: made.one.slice(0, 8), two: made.two.slice(0, 8) }));

  // 3. REQUESTS (first: C's while B joins the other space).
  await A.go("#/");
  await B.enter(made.code);
  const ask = u => u.ev(async d => { await (await app.require("conversation")).joinOpen(d); return true; }, made.desc);
  const tAsk = Date.now();
  const asked = await within("asked", () => ask(C).catch(() => null), 180000, 3000);
  check("C asks to join", !!asked);
  let told = await within("told", async () => (await A.bell())?.length && A.bell(), 120000);
  check(`A's bell says so by itself (${told?.s} s after)`, told?.got.length === 1 && told.got[0].where.includes(circle) && told.got[0].by === C.did && told.got[0].count === 1, told);
  await A.f.locator(".inbox[data-of=recent] > button").click();
  await A.shot("bell");
  await A.f.locator(".inbox[data-of=recent] .results button", { hasText: "asks to join" }).click();
  const shown = await within("shown", async () => (await A.asks()).length === 1 && A.asks(), 60000);
  check("a click opens Invites, with the request on it", !!shown, shown);
  const quiet = await within("quiet", async () => (await A.bell())?.length === 0, 30000);
  check("seen there, it is gone from the bell", !!quiet, await A.bell());

  // 1. IN BY THE CODE, then removed, then the old code again.
  const inn = await within("in", async () => { const s = await B.said(); return /You are in/.test(s?.text) && s; }, 240000, 1000);
  check(`B, with the code, is told they are in (${Math.round((Date.now() - tAsk) / 1000)} s)`, !!inn, inn ?? { said: await B.said(), stands: await B.stand(made.one) });
  const placed = u => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id), g = (await app.require("members")).group(sp); await g.sync(); return g.placed() && g.members().length; }, made.one).catch(() => 0);
  await within("both placed", async () => (await placed(A)) === 2 && (await placed(B)) === 2, 180000, 2000);
  // 2. A ROLE's CHANNEL.
  const channel = await A.ev(async ([id, did]) => {
    const [space, roles, conv] = await Promise.all(["space", "roles", "conversation"].map(n => app.require(n))), sp = (await space.mine()).find(s => s.id === id), r = await roles.of(sp);
    await r.act({ act: "role", role: "a1b2c3d4e5f6", name: "Section leaders", perms: ["post"] });
    const chs = await conv.channels(sp);
    await chs.settled;
    await chs.add("leaders");
    await chs.setRead(chs.list().find(c => c.name === "leaders"), "role:a1b2c3d4e5f6");
    await r.act({ act: "grant", did, role: "a1b2c3d4e5f6" });
    // (Put into the readers' group here, as A's node does by itself some time after: 12-30, not within 5 minutes.)
    await conv.invite((await space.mine()).find(s => s.group === `audience:${id}/role:a1b2c3d4e5f6`), did);
    return true;
  }, [made.one, B.did]).catch(e => e.message);
  check("A makes a channel only a role reads", channel === true, channel);
  // 3, again: A's Invites page of the second space is still open.
  const again = await within("asked again", () => ask(B).catch(() => null), 120000, 3000);
  const second = await within("second", async () => (await A.asks()).length === 2 && A.asks(), 120000);
  check(`a second request appears on the page left open (${second?.s} s after)`, !!again && !!second, second ?? await A.asks());
  await A.shot("invites");
  await A.f.locator(".cw-set ul.asks li", { hasText: /Cleo|Let in/ }).last().getByRole("button", { name: "Let in" }).click();
  const one = await within("one left", async () => (await A.asks()).length === 1, 60000);
  check("one let in, the other still waits", !!one, await A.asks());
  const group = u => u.ev(async () => { const S = await app.require("space"); return (await S.mine()).filter(s => s.kind === "server" && S.isGroup(s)).map(s => s.name); }).catch(() => []);
  const both = await within("the group is with both", async () => { const g = await Promise.all([A, B].map(group)); return g.every(x => x.length) && g; }, 180000, 2000);
  check("its readers' group is held by the owner and by who has the role", !!both, both ?? await Promise.all([A, B].map(group)));
  await B.go("#/settings"); await B.go("#/spaces");
  const rowsB = await within("rows", async () => (await B.rows()).some(x => x.includes(choir)) && B.rows(), 60000);
  check("no row of its own in B's Your spaces", !!rowsB && !rowsB.got.some(x => /Section leaders/.test(x)), rowsB?.got ?? await B.rows());

  await A.go("#/spaces");
  const rowsA = await within("rows", async () => (await A.rows()).some(x => x.includes(choir)) && A.rows(), 60000);
  check("no row of its own in A's Your spaces", !!rowsA && !rowsA.got.some(x => /Section leaders/.test(x)), rowsA?.got);
  await A.shot("your-spaces");

  // 1, the old code.
  await A.ev(async ([id, did]) => (await (await app.require("moderation")).of((await (await app.require("space")).mine()).find(s => s.id === id))).remove(did), [made.one, B.did]);
  // (NOW=1: at once, before B's own page has heard of it.)
  if (!process.env.NOW) check("removed, the space leaves B's list", !!(await within("off B's list", async () => (await B.stand(made.one)) === "not listed", 240000, 2000)), await B.stand(made.one));
  await B.enter(made.code);
  const seen = [];
  for (const t0 = Date.now(); Date.now() - t0 < 45000; await new Promise(r => setTimeout(r, 1000))) {
    const now = JSON.stringify([await B.said(), await B.stand(made.one)]);
    if (now !== seen.at(-1)?.now) seen.push({ s: Math.round((Date.now() - t0) / 1000), now });
  }
  for (const x of seen) say(`  ${x.s} s`, x.now);
  check("removed, the old code never says they are in", !seen.some(x => /You are in/.test(x.now)));
  if (!process.env.NOW) check("it says what happened", /removed/i.test((await B.said())?.text ?? ""), await B.said());
  check("and the space is not in their list", !(await B.rows()).some(x => x.includes(choir)), await B.rows());
  await B.shot("old-code");
  await A.ev(async ([id, did]) => (await app.require("conversation")).invite((await (await app.require("space")).mine()).find(s => s.id === id), did), [made.one, B.did]);
  const back = await within("back in", async () => { const s = await B.stand(made.one); return s.role && s.placed && s; }, 240000, 2000);
  check(`invited again, B is in (${back?.s} s)`, !!back, back ?? await B.stand(made.one));

  // SEEN STAYS SEEN.
  await A.p.reload();
  await pageReady(A.p);
  await new Promise(r => setTimeout(r, 35000));
  check("after a reload the request already seen is not in the bell", (await A.bell())?.length === 0, await A.bell());
} catch (e) { say("ERR", e.message.slice(0, 600)); fails.push("it stopped"); }
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
