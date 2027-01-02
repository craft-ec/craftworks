// ONLY WHAT EXISTS IS ASKED FOR (onlyabrak, 2027-01-02: "never query item that is not available on the network because freenet cannot
// differentiate data that is available or data that is not"). Two people on two nodes make one of everything, in public, alone and in
// spaces, meet, answer each other; then both, and someone not logged in on a third node, walk through every app. Every answer
// "not there", and every question never answered, is written down with the page it came from (`node.absents`, `node.waits`);
// one that is not on ALLOWED, each with its reason and a bound, fails. About three and a half minutes.
//   node k201-only-what-exists.mjs <fresh>      (JSON=<file>: all of it)
import fs from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
// What may be asked for though nobody may have made it: [its words, of how many things at most, why].
const ALLOWED = [
  ["(a standing wait (", 40, "the next version of a list somebody writes now, in case the message that it changed was lost: when idle, 30 s and then twice as long each time, to 30 min; nobody waits for it (docs/foundation/reads.md)"],
  ["a read for the node", 8, "asked by the login program, which changes only with a PIN: with the quantum-safe release"],
  ["-pub-departed", 2, "who left a public space: asked for only when somebody who wrote a rule there is nobody's device now, so somebody did leave (roles.js `widen`)"],
  ["the lists begun", 3, "the one list that names the others: made by the first page on a network"],
  ["reading x<id>-tables", 2, "a person's second tab, in a space their first one joined that second and is making it in"],
  ["reading tables", 2, "the same, over the reload a registration ends with (once for each of the two who register)"],
];
const allowed = (k, g) => ALLOWED.some(([w, most]) => k.includes(w) && g.n <= most);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 1500)), ok || fails.push(what));
const contexts = {};
const found = new Map(); // `who|what|id` → { who, what, id, at: the page it was first asked on, n }
const silent = [];
async function open(port, who, tab = "") {
  const p = await ((contexts[who] ??= await b.newContext({ viewport: { width: 1280, height: 900 } }))).newPage();
  await traced(p, who + tab, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, who, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.look = async at => {
    const { absents, waits } = await u.ev(async () => { const n = await app.require("node"); return { absents: n.absents(), waits: n.waits(500).filter(w => w.timeouts) }; }).catch(() => ({ absents: [], waits: [] }));
    for (const x of absents) { const k = `${who}|${x.what}|${x.id}`, had = found.get(k); had ? (had.n = Math.max(had.n, x.n)) : found.set(k, { who, at, ...x }); }
    u.waits = waits;
  };
  u.go = async (h, ms = 2500) => { await u.ev(h => { location.hash = h; }, h); await sleep(ms); await u.look(h); };
  u.reload = async () => { await u.look("before a reload"); await p.reload(); await pageReady(p); };
  return u;
}
const step = async (what, p) => { const t = Date.now(); try { const v = await p; say(what, `${((Date.now() - t) / 1000).toFixed(1)} s`); return v; } catch (e) { check(what, false, e.message.slice(0, 400)); return null; } };
const [A, B, V] = await Promise.all([open(17691, "A"), open(17692, "B"), open(17693, "V")]);
// (Somebody of an earlier run still logged in on that node: out first.)
await Promise.all([A, B, V].map(async u => { if (await u.ev(async () => !!(await (await app.require("auth")).check.strict()))) { await u.ev(async () => void (await (await app.require("auth")).logout())).catch(() => {}); await sleep(3000); await u.p.goto("about:blank"); await u.p.goto(`http://127.0.0.1:${u.port}/v1/contract/web/${SITE}/?fresh=${fresh}o#/settings`); await pageReady(u.p); } }));
const [a, c] = await step("two people register", Promise.all([register(A, `${fresh}1`, { say: () => {}, called: "Ada" }), register(B, `${fresh}2`, { say: () => {}, called: "Bob" })]));
for (const u of [A, B]) await u.look("registering");
await step("their cards are written", Promise.all([A, B].map(u => until("a card", () => u.ev(async () => (await (await app.require("directory")).publish(), true)), 60000, { every: 1000 }))));
// THE LISTS THAT WERE THERE BEFORE ANY WAS NAMED (`bags`, LISTS BEGUN), on a network where nobody asks for the others any more, as
// onlyabrak's becomes: each of them said three times not to be there. (SETTLED=0: left as a new network is, and counted.)
if (process.env.SETTLED !== "0") await step("the old lists nobody began are said so", A.ev(async () => {
  const [bags, kinds, index] = await Promise.all(["bags", "kinds", "index"].map(n => app.require(n)));
  const months = Array.from({ length: index.monthsKept() }, (_, i) => index.monthBefore(index.monthOf(), i)).filter(m => m <= "2027-01");
  const names = [...new Set([...kinds.all(), ...kinds.attaching()].map(k => kinds.policyDomain(k)))].flatMap(d => months.map(m => `discover:${d}:${m}`)).concat(months.flatMap(m => [`reports ${m}`, `report events ${m}`, `content reports ${m}`, `statements ${m}`]), Object.keys(kinds.catalogs()).map(c => `catalog/1/names/${c}`), "discover:people", "discover:spaces");
  for (const l of names) if ((await bags.begun(l)) === "unknown") for (const no of ["a", "b", "c"]) await bags.drop(await bags.refAddress("lists begun"), new TextEncoder().encode(JSON.stringify({ l, no })), "a list nobody began");
  return names.length;
}));
const made = await step("A makes one of everything", A.ev(async () => {
  const [S, items, files, roles, conv] = await Promise.all(["space", "items", "files", "roles", "conversation"].map(n => app.require(n)));
  const KINDS = ["post", "note", "wiki", "paste", "file", "image", "video", "music", "podcast", "book", "poll", "form", "link", "doc", "sheet", "deck", "bundle", "movie", "episode", "short", "comic", "request"];
  const FILED = ["file", "image", "video", "music", "podcast", "book"], out = { items: [], errs: [] };
  const open = await S.create("server", "Hill walkers"), shut = await S.create("server", "Our family");
  for (const sp of [open, shut]) {
    const r = await roles.of(sp); await r.settled;
    for (const c of r.capabilities()) if (!r.enabled().includes(c)) await r.enable(c, true);
    if (sp === open) { await r.act({ act: "policy", path: "", action: "read", who: "anyone" }); await r.act({ act: "policy", path: "", action: "join", who: "anyone" }).catch(() => {}); }
  }
  const put = async (kind, where, o) => { try {
    const pub = o.audience === "public", sp = o.space ?? null;
    const f = FILED.includes(kind) ? [await files.put(new File([`${kind} ${where} inside`], `${kind}.bin`, { type: "application/octet-stream" }), { public: pub, app: "drive", ...(sp ? { space: sp } : {}) })] : [];
    const { space, ...rest } = o;
    out.items.push([kind, where, await items.submit({ kind, title: `A ${kind} (${where})`, body: `words of a ${kind}`, files: f, meta: { tags: ["hills"], ...(kind === "music" ? { artist: "The Ridge", album: "Cairn", genre: "Folk" } : {}), ...(kind === "link" ? { url: "https://example.org/" } : {}), ...(kind === "poll" ? { options: ["Tea", "Coffee"] } : {}), ...(kind === "form" ? { fields: [{ label: "Name", type: "text" }] } : {}) }, ...rest })]);
  } catch (e) { out.errs.push(`${kind} ${where}: ${e.message}`); } };
  for (const k of KINDS) { await put(k, "public", { audience: "public" }); await put(k, "private", { audience: "private" }); await put(k, "open space", { board: open.id, audience: "public", space: open }); await put(k, "closed space", { board: shut.id, audience: "members", space: shut }); }
  out.open = open.id; out.shut = shut.id; out.code = await conv.createInvite(shut);
  out.pages = []; for (const [k, w, ref] of out.items) out.pages.push([k, w, ref, await items.pageOf(ref, k)]);
  return out;
}));
if (!made) process.exit(1);
say("made", made.items.length, "not made", JSON.stringify(made.errs));
await A.look("making one of everything");
await step("B joins the closed space by its code", B.ev(c => app.require("conversation").then(v => v.join(c)).then(() => true), made.code));
const pub = made.items.filter(x => x[1] === "public").map(x => x[2]);
await step("B sees A's public post", until("A's post", () => B.ev(async r => !!(await (await app.require("items")).get(r))?.title, pub[0]), CROSS_DEVICE_MS, { every: 2000 }));
await step("B answers, saves, follows, asks to be a friend and writes", B.ev(async ([a, refs, open]) => {
  const [items, conv, circles] = await Promise.all(["items", "conversation", "circles"].map(n => app.require(n)));
  const errs = [], t = async (w, f) => { try { await f(); } catch (e) { errs.push(`${w}: ${e.message}`); } };
  for (const r of refs.slice(0, 3)) { await t("vote", () => items.vote(r, 1)); await t("comment", () => items.comment(r, null, "a comment")); await t("save", () => items.signal(r, "save", true)); }
  await t("follow", async () => (await app.require("follows").catch(() => circles)).follow?.(a));
  await t("open space", async () => { const d = (await (await app.require("index")).spaces()).find(x => x.id === open); await conv.joinOpen(d); });
  await t("friend", () => conv.befriend(a)); await t("direct", async () => { const s = await conv.direct(a); await (await conv.channels(s)).send?.("hello"); });
  return errs;
}, [a, pub, made.open])).then(e => e?.length && say("not done", JSON.stringify(e)));
for (const u of [A, B]) await u.look("meeting");
await V.reload(); await B.reload(); await A.reload();
const APPS = ["", "board", "blog", "note", "wiki", "drive", "image", "video", "audio", "book", "form", "vote", "paste", "chat", "docs", "sheets", "slides", "builder", "templates", "bookmarks", "requests", "studio", "bundle", "caption", "spaces", "contact", "mail", "store", "settings", "usage", "wallet", "nodes", "about", "moderation", "reports", "guide"];
// (Whoever this site trusts first, and its first moderator, have an account on the live network and none here.)
const elsewhere = new Set(await A.ev(async () => { const [n, i, m] = await Promise.all(["node", "identity", "moderators"].map(x => app.require(x))); return Promise.all([...n.glue.CraftworksCore.reputation_roots(), ...m.holders().map(h => h.did)].map(d => i.keyLogId(n.didBytes(d)))); }));
const around = [...APPS.map(x => `#/${x}`), ...["board", "blog", "image", "video", "audio", "book", "form", "vote", "wiki"].map(x => `#/discover/${x}`), `#/u/${a}`, `#/u/${c}`, ...["board", "blog", "video", "audio", "image"].map(x => `#/${x}/u/${a}`),
  ...["", "/board", "/chat", "/image", "/video", "/wiki", "/settings", "/drive"].map(x => `#/s/${made.open}${x}`), `#/spaces/${made.open}`, ...made.pages.filter(x => x[1] === "public" || x[1] === "open space").map(x => x[3])];
const theirs = ["", "/board", "/chat", "/image", "/video", "/wiki", "/settings", "/drive"].map(x => `#/s/${made.shut}${x}`).concat(made.pages.filter(x => x[1] === "closed space").map(x => x[3]));
// (Two tabs each: as somebody with two open, and in half the time.)
const again = await Promise.all([open(17691, "A", 2), open(17692, "B", 2), open(17693, "V", 2)]);
await step("the walk", Promise.all([[A, 0, [...around, ...theirs, ...made.pages.filter(x => x[1] === "private").map(x => x[3])]], [B, 1, [...around, ...theirs]], [V, 2, around]].flatMap(([u, i, pages]) => [u, again[i]].map(async (t, k) => { for (const h of pages.filter((_, n) => n % 2 === k)) await t.go(h, 1500).catch(e => say(t.who, h, e.message.slice(0, 100))); }))));
await sleep(10000);
for (const u of [A, B, V, ...again]) { await u.look("at the end"); for (const w of u.waits ?? []) silent.push({ who: u.who, ...w }); }
const all = [...found.values()].filter(x => !elsewhere.has(x.id));
const write = () => process.env.JSON && fs.writeFileSync(process.env.JSON, JSON.stringify({ made, all, silent }, null, 1));
write();
// (What the login program asked for, by name where it is one of a space's lists or an account's own.)
const named = new Map(await B.ev(async ([ids, dids]) => {
  const [index, identity, node, space] = await Promise.all(["index", "identity", "node", "space"].map(n => app.require(n)));
  const out = [], put = (w, x) => out.push([typeof x === "string" ? x : node.hex(x), w]);
  for (const sp of (await space.mine()).filter(s => ids.includes(s.id) || s.kind !== "account")) (await index.spaceBags(sp)).forEach((x, i) => put(`${sp.kind} space's ${["inbox", "writers", "work list", "public acts' writers", "outsiders' list", "join requests"][i]}`, x));
  for (const d of dids) { (await identity.contractsOf(node.didBytes(d))).forEach((x, i) => put(`an account's contract ${i}`, x)); put("a key log", await identity.keyLogId(node.didBytes(d))); }
  return out;
}, [[made.open, made.shut], [a, c]]).catch(e => (say("not named:", e.message.slice(0, 200)), [])));
for (const x of all) if (x.what === "a read for the node") x.what = `a read for the node: ${named.get(x.id) ?? "not one of a space's lists"}`;
// Together by what they are: ids taken out.
const plain = w => w.replace(/did:craftec:\w+/g, "<did>").replace(/[0-9a-f]{8,}/g, "<id>").replace(/\d{4}-\d{2}/g, "<month>");
const kinds = new Map();
for (const x of all) { const k = plain(x.what), g = kinds.get(k) ?? { n: 0, asked: 0, who: new Set(), at: new Set(), eg: x.what }; (g.n += 1), (g.asked += x.n), g.who.add(x.who), g.at.add(x.at); kinds.set(k, g); }
for (const [k, g] of [...kinds].sort((x, y) => y[1].asked - x[1].asked)) say(`${allowed(k, g) ? "allowed" : "NOT THERE"} ${k}: ${g.n} contract(s), asked ${g.asked} times, by ${[...g.who].join("")}, first on ${[...g.at].slice(0, 4).map(h => plain(h).slice(0, 50)).join(" ")}`);
for (const w of silent) say("NEVER ANSWERED", JSON.stringify(w));
check("nothing is asked for that was never made", [...kinds].every(x => allowed(...x)), `${kinds.size} kinds, ${all.length} contracts, ${all.reduce((n, x) => n + x.n, 0)} times`);
say("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(0);
