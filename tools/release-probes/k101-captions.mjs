// CAPTIONS ARE READ BY WHO READS THEIR VIDEO, NOBODY ELSE (12-24). A (fx) owns a space, B (fy) is a member, C (fz) is logged
// in and in neither. MEMBERS ONLY: A's track, with A's captions, B's with it and B's kept as their own — A and B read all
// three, the words stand on B's page of it, C reads none anywhere. NARROWED: a public track with the same three, all read
// by C (the control); A keeps it to the members, then takes it out of the space — C reads none, A keeps theirs with it.
// FROM BEFORE: a caption an earlier version left in B's public tail, taken in as B's page opens. REMOVED: A takes B out;
// what A captions after, B never reads.
//   node k101-captions.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
let pageN = 0;
async function open(port, hash = "#/chat") {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { ctx, p, port, fr, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
async function join(port, pin) {
  const u = await open(port);
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  u.did = await register(u, pin, { say });
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)), 180000);
  return u;
}
const tried = (what, u, fn, arg, ms = CROSS_DEVICE_MS) => until(what, () => u.ev(fn, arg).catch(e => (say(" ", what, e.message.split("\n")[0].slice(0, 160)), null)), ms, { every: 3000 });
const make = (name, pub) => tried(name, A, async ([name, pub]) => {
  const sp = await (await app.require("space")).create("server", name);
  const r = await (await app.require("roles")).of(sp);
  await r.settled;
  if (pub) await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
  for (const d of ["audio", "caption"]) await r.enable(d, true);
  return { id: sp.id, name: sp.name, kind: sp.kind, governance: sp.governance };
}, [name, pub]);
const enter = async (u, desc) => {
  const code = await A.ev(async id => (await app.require("conversation")).createInvite((await (await app.require("space")).mine()).find(s => s.id === id), { uses: 3 }), desc.id);
  await u.ev(async c => (await app.require("conversation")).join(c), code);
  await tried("A lists the member", A, async ([id, did]) => (await (await app.require("roles")).of((await (await app.require("space")).mine()).find(s => s.id === id))).roster().includes(did), [desc.id, u.did]);
};
// A TRACK to caption: ten seconds of silence, kept as it is.
const track = (desc, title, audience) => tried(title, A, async ([id, title, audience]) => {
  const n = 80000, v = new DataView(new ArrayBuffer(44 + n)), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + n, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, "data"); v.setUint32(40, n, true);
  new Uint8Array(v.buffer).fill(128, 44);
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id);
  const f = await (await app.require("files")).put(new File([v.buffer], `${title}.wav`, { type: "audio/wav" }), { space: sp, public: audience === "public", app: "audio", inline: false });
  return (await app.require("items")).submit({ kind: "music", title, body: "", files: [f], board: id, audience });
}, [desc.id, title, audience]);
const caption = (u, ref, words, lang, own = false) => tried(words, u, async ([ref, words, lang, own]) => (await app.require("caption-store")).add(ref, `WEBVTT\n\n00:00.000 --> 00:05.000\n${words}\n`, { lang, ...(own ? { place: null } : {}) }), [ref, words, lang, own]);
// The words of every caption `u` finds on it, read out of their files.
const wordsOn = (u, ref) => u.ev(async ref => {
  const [s, items] = [await app.require("caption-store"), await app.require("items")];
  const ts = await s.tracksFor(ref, undefined, { outside: await items.outsideOf(ref) });
  return (await Promise.all(ts.map(async t => (await s.lines(t))?.cues.map(c => c.text).join(" ") ?? "?"))).sort();
}, ref).catch(e => [`ERR ${e.message}`]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify([...b].sort());
const reads = async (u, ref, want, ms = CROSS_DEVICE_MS) => {
  let got;
  for (const end = Date.now() + ms; ; ) {
    got = await wordsOn(u, ref);
    if (same(got, want) || Date.now() > end) return got;
    await new Promise(r => setTimeout(r, 2000));
  }
};
// EVERYTHING C CAN READ of captions: each row in A's and B's public tails and the space's public place, with its file's
// words where the row lets it be opened — on a page opened for each look.
const outsider = async (desc, refs, done, ms) => {
  for (const end = Date.now() + ms; ; ) {
    const c = await open(17693, "#/discover/audio");
    const got = await c.ev(async ([dids, desc, refs]) => {
      const [content, space, files, items, subs] = await Promise.all(["content", "space", "files", "items", "caption-store"].map(n => app.require(n)));
      const rooms = await Promise.all([...dids.map(did => content.in({ kind: "public", did, name: "posts" })), content.in(space.board(desc, { outside: true }))]);
      await Promise.all(rooms.map(r => r.settled));
      await new Promise(r => setTimeout(r, 4000));
      const rows = rooms.flatMap(r => r.list().filter(x => x.kind === "caption"));
      const words = await Promise.all(rows.map(async x => (x.files[0] ? (await (await files.get(x.files[0])).text()).split("\n").at(-2) : "(no file)")));
      const found = (await Promise.all(refs.map(async r => (await subs.tracksFor(r, undefined, { outside: desc }).catch(() => [])).map(t => t.ref)))).flat();
      const item = await Promise.all(refs.map(async r => !!(await items.get(r, { outside: desc }).catch(() => null))));
      return { did: await space.me(), member: !!(await space.mine()).find(s => s.id === desc.id), words: words.sort(), found: found.length, item };
    }, [[A.did, B.did], desc, refs]).catch(e => ({ ERR: e.message, words: [], found: 0, item: [] }));
    await c.ctx.close();
    if ((!got.ERR && done(got)) || Date.now() > end) return got;
  }
};
const nothing = g => !g.ERR && !g.words.length && !g.found && !g.item.some(Boolean);

const [A, B, C] = await Promise.all([join(17691, `${fresh}-a1`), join(17692, `${fresh}-b2`), join(17693, `${fresh}-c3`)]);
await C.ctx.close(); // (C stays logged in on fz: each look opens a page of its own)
say("A", A.did.slice(12, 20), "B", B.did.slice(12, 20), "C", C.did.slice(12, 20));
const [shut, hall] = [await make("Closed room", false), await make("Open hall", true)];
await enter(B, shut);
await enter(B, hall);

// MEMBERS ONLY.
const THREE = p => [`${p} by the owner`, `${p} by a member`, `${p} a member's own`];
const say3 = async (ref, p) => {
  const [a, b, c] = THREE(p);
  await caption(A, ref, a, "en");
  await tried("B reads the track", B, async ref => !!(await (await app.require("items")).get(ref)), ref);
  await caption(B, ref, b, "ms");
  await caption(B, ref, c, "fr", true);
};
const t1 = await track(shut, "members track", "members");
await say3(t1, "shut");
const [a1, b1] = [await reads(A, t1, THREE("shut").slice(0, 2)), await reads(B, t1, THREE("shut"))];
check("the member reads the owner's captions and their own", same(b1, THREE("shut")), b1);
check("the owner reads the member's captions", a1.includes("shut by a member"), a1);
await B.ev(async ref => { location.hash = (await (await app.require("items")).pageOf(ref, "music")); }, t1);
const shown = await until("the words on the member's page", async () => (await Promise.all(B.p.frames().map(f => f.evaluate(() => document.querySelector(".cw-said")?.innerText ?? "").catch(() => "")))).join("").includes("shut ") || null, 60000).catch(() => false);
check("the words stand on the member's page of it", shown === true, shown);
const c1 = await outsider(shut, [t1], () => false, 20000);
check("an outsider reads nothing of a members-only track", nothing(c1) && c1.member === false && c1.did === C.did, c1);

// PUBLIC, THEN NARROWED.
const t2 = await track(hall, "public track", "public");
await tried("B knows it is public", B, async ref => (await (await app.require("items")).placeOf(ref)).public === true, t2);
await say3(t2, "hall");
const c2 = await outsider(hall, [t2], g => same(g.words, THREE("hall")), CROSS_DEVICE_MS);
check("control: an outsider reads all three of a public track", same(c2.words, THREE("hall")) && c2.item[0], c2);
await tried("kept to the members", A, async ref => (await app.require("share")).setAudience(ref, "members"), t2);
const c3 = await outsider(hall, [t2], nothing, CROSS_DEVICE_MS);
check("kept to the members: an outsider reads none of them", !c3.words.length && !c3.ERR, c3);
check("... and not the track", nothing(c3), c3);
const b3 = await reads(B, t2, THREE("hall"), 60000);
check("... and the member still reads all three", same(b3, THREE("hall")), b3);
// AN EARLIER VERSION's caption: B's own of the members' track, left public with its file's key.
const left = await B.ev(async ([ref, did]) => {
  const files = await app.require("files");
  const f = await files.put(new File(["WEBVTT\n\n00:00.000 --> 00:05.000\nfrom before\n"], "captions.vtt", { type: "text/vtt" }), { public: true, app: "caption", inline: false });
  const r = await (await app.require("content")).in({ kind: "public", did, name: "posts" });
  await r.settled;
  await r.putOwn("t0left0000000left", JSON.stringify({ kind: "caption", body: "Italian", at: Date.now(), by: did, in: ref, files: [f], meta: { lang: "it", label: "" } }));
  return true;
}, [t1, B.did]).catch(e => e.message);
const c4 = await outsider(shut, [t1], g => g.words.includes("from before"), 60000);
check("(set up) an earlier version's caption is read by an outsider", left === true && c4.words.includes("from before"), { left, c4 });
await B.p.reload();
await pageReady(B.p);
const c5 = await outsider(shut, [t1], nothing, 180000);
check("... and no more, once its writer's page was open", nothing(c5), c5);
const b5 = await reads(B, t1, [...THREE("shut"), "from before"], 60000);
check("... and its writer still reads it", b5.includes("from before"), b5);
// OUT OF THE SPACE, only A's now.
const t3 = await tried("only A's now", A, async ref => { const [items, share] = [await app.require("items"), await app.require("share")]; return share.moveTo(await items.get(ref), null); }, t2);
const a6 = await reads(A, t3, ["hall by the owner"], 30000);
check("moved to the owner's private items: the owner's captions with it", a6.includes("hall by the owner"), a6);
const c6 = await outsider(hall, [t2, t3], nothing, 30000);
check("... and an outsider reads none", nothing(c6), c6);
const b6 = await B.ev(async ref => !!(await (await app.require("items")).get(ref).catch(() => null)), t3).catch(e => e.message);
check("... and the member does not read the track there", b6 === false, b6);

// A MEMBER REMOVED.
await tried("A removes B", A, async ([id, did]) => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); await (await (await app.require("moderation")).of(sp)).remove(did); return true; }, [shut.id, B.did]);
await tried("A's page has B out", A, async ([id, did]) => !(await (await app.require("roles")).of((await (await app.require("space")).mine()).find(s => s.id === id))).roster().includes(did), [shut.id, B.did]);
const t4 = await track(shut, "after the removal", "members");
const own = [await caption(A, t1, "said after the removal", "de"), await caption(A, t4, "said on a later track", "en")];
const a7 = await reads(A, t4, ["said on a later track"], 60000);
check("the owner reads what they captioned after", a7.includes("said on a later track"), a7);
await B.p.reload();
await pageReady(B.p);
await new Promise(r => setTimeout(r, 45000)); // (time for anything that could reach B to reach B: nothing to wait on when nothing should come)
const b7 = await B.ev(async ([refs, id]) => {
  const [items, subs, space] = await Promise.all(["items", "caption-store", "space"].map(n => app.require(n)));
  const got = await Promise.all(refs.map(async r => { const x = await items.get(r).catch(() => null); return x ? { ref: r.slice(-12), title: x.title, body: x.body, words: x.kind === "caption" ? (await subs.lines(subs.shape(x)))?.cues.map(c => c.text) : null } : null; }));
  const all = (await Promise.all(refs.map(async r => (await subs.tracksFor(r).catch(() => []))))).flat();
  return { lists: !!(await space.mine()).find(s => s.id === id), got: got.filter(Boolean), all: (await Promise.all(all.map(async t => (await subs.lines(t))?.cues.map(c => c.text).join(" ")))) };
}, [[t4, ...own, t1], shut.id]).catch(e => ({ ERR: e.message }));
check("the one removed reads nothing captioned after", !b7.ERR && !JSON.stringify(b7).includes("said after") && !JSON.stringify(b7).includes("said on a later") && !b7.got.some(x => x.title === "after the removal"), b7);
const c7 = await outsider(shut, [t1, t4, ...own], nothing, 20000);
check("... and an outsider nothing", nothing(c7), c7);
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
