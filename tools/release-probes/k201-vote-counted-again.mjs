// A VOTE's RESULT IS COUNTED AGAIN BEFORE IT IS APPLIED: Ben, a member, proposes to be an admin and finalizes it with a false
// record of his own making (1: the quorum lowered, he alone in the list; 2: those who voted no left out). Aina, the owner,
// opens each proposal's page: nothing is applied, no Apply offered, the page says so. The third one holds (all voted yes):
// nothing by opening it, applied once she presses Apply.
//   node k201-vote-counted-again.mjs <fresh: 5 digits or more, a PIN is 6>        (about 2 minutes)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 500) ?? ""), ok || fails.push(what));
// (`vote-tally` RESULT_KEYS.)
const KEYS = ["yes", "no", "abstain", "electorate", "quorum", "passed"];
let n = 0;
async function open(port, hash) {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++n}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { ctx, p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const me = u => u.ev(async () => (await (await app.require("space")).account()).id);
try {
  const [A, B] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat")]);
  // (Login is the node's: who an earlier run left there logs out.)
  await Promise.all([A, B].map(async u => {
    if (!(await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false))) return;
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.goto("about:blank");
    await u.p.goto(`http://127.0.0.1:${u.port}/v1/contract/web/${SITE}/?fresh=${fresh}#/chat`);
    await pageReady(u.p);
  }));
  await Promise.all([register(A, `${fresh}1`, { called: "Aina", say }), register(B, `${fresh}2`, { called: "Ben", say })]);
  await until("A's account", () => me(A));
  const bDid = await until("B's account", () => me(B));
  say("accounts made");
  const sid = await until("the space made", () => A.ev(async () => (await (await app.require("space")).create("server", "Press space")).id), 180000);
  const code = await until("an invite", () => A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).createInvite(sp, { uses: 1 }); }, sid), 180000);
  await B.ev(async c => void (await (await app.require("conversation")).join(c)), code).catch(e => say("join:", e.message));
  await until("B a member, as both see it", async () => (await Promise.all([A, B].map(u => u.ev(async ([id, did]) => {
    const sp = (await (await app.require("space")).mine()).find(s => s.id === id);
    const r = sp && (await (await app.require("roles")).of(sp));
    return !!r?.members().some(m => (m.did ?? m) === did);
  }, [sid, bDid])))).every(Boolean), 300000, { every: 3000 });
  say("B joined");

  // (As a page does, in Ben's or Aina's.)
  const space = "const sp = (await (await app.require('space')).mine()).find(s => s.id === id); const S = await (await app.require('vote-tally')).inSpace(sp);";
  const run = (u, body, arg) => u.ev(([src, arg]) => new (Object.getPrototypeOf(async () => {}).constructor)("app", "arg", src)(globalThis.app, arg), [body, arg]);
  const of = (u, what, arg = {}) => run(u, `const id = arg.sid; ${space} ${what}`, { sid, ...arg });
  const propose = (title, quorum) => until(`proposed: ${title}`, () => of(B, "return S.propose({ title: arg.title, body: 'yes?', quorum: arg.quorum, action: { act: 'grant', did: arg.did, role: 'admin' } });", { title, quorum, did: bDid }), 180000);
  const vote = (u, ref, c) => until("the vote cast", () => of(u, "const p = S.proposals.find(x => x.ref === arg.ref); if (!p) return false; await (await app.require('vote-tally')).vote(p, arg.c); return true;", { ref, c }), 300000, { every: 3000 });
  // HIS OWN RECORD, written past the app's own checks: only his vote in it, the quorum he likes.
  const falsely = ref => until("his false record", () => of(B, `
    const mine = S.records.filter(x => x.kind === "ballot" && x.on === arg.ref && x.by === arg.did);
    if (!mine.length) return false;
    const result = { yes: 1, no: 0, abstain: 0, electorate: 1, quorum: 1, passed: true };
    const inputs = mine.map(x => x.h.slice(0, 32)).sort();
    const keys = arg.keys;
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([arg.ref, keys.map(k => result[k] ?? null), [arg.did], inputs]))))].map(b => b.toString(16).padStart(2, "0")).join("");
    await (await app.require("items")).attach(arg.ref, "tally", "", { meta: { seq: 1, final: { result, electorate: [arg.did], inputs, hash } } });
    return true;`, { ref, did: bDid, keys: KEYS }), 120000, { every: 3000 });
  const state = () => of(A, "const r = await (await app.require('roles')).of(sp); return { role: r.role(arg.did), acts: r.acts().filter(a => a.proposal).map(a => a.proposal) };", { did: bDid });
  const look = async ref => {
    await until("Aina has the result", () => of(A, "const p = S.proposals.find(x => x.ref === arg.ref); return !!p && !!(await S.proposalView(p)).final;", { ref }), 300000, { every: 3000 });
    await A.ev(h => void (location.hash = h), `#/s/${ref.slice(6, ref.indexOf("/"))}/vote/p/${encodeURIComponent(ref)}`);
    const text = () => Promise.all(A.p.frames().map(f => f.evaluate(() => document.body?.innerText ?? "").catch(() => ""))).then(x => x.join("\n"));
    await until("its page drawn", async () => /Passed/.test(await text()), 60000);
    await wait(8000);
    const t = await text();
    return { apply: /Apply it/.test(t), says: t.match(/Not applied[^\n]*/)?.[0] ?? null, ...(await state()) };
  };
  const low = await propose("Needs two", 2);
  const out = await propose("Aina says no", 1);
  const good = await propose("All say yes", 2);
  for (const ref of [low, out, good]) await vote(B, ref, "yes");
  await vote(A, out, "no");
  await vote(A, good, "yes");
  await falsely(low);
  await falsely(out);
  for (const [what, ref] of [["a lower quorum", low], ["a no left out", out]]) {
    const got = await look(ref).catch(e => ({ ERR: e.message }));
    check(`${what}: not applied, no Apply offered, and the page says why`, got.role === "member" && got.acts?.length === 0 && !got.apply && !!got.says, got);
  }
  await until("both votes at Ben's", () => of(B, "const v = await S.proposalView(S.proposals.find(x => x.ref === arg.ref)); return v.tally.result.yes === 2;", { ref: good }), 300000, { every: 3000 });
  await of(B, "await S.finalize(S.proposals.find(x => x.ref === arg.ref)); return true;", { ref: good });
  let got = await look(good);
  check("one that holds: Apply offered, nothing done by opening it", got.apply && got.role === "member" && got.acts.length === 0, got);
  for (const f of A.p.frames()) if (await f.getByRole("button", { name: "Apply it", exact: true }).count().catch(() => 0)) await f.getByRole("button", { name: "Apply it", exact: true }).first().click();
  await until("applied", async () => (got = await state()).role === "admin", 60000).catch(() => null);
  check("…applied once Aina presses Apply", got.role === "admin" && got.acts.length === 1 && got.acts[0] === good, got);
} catch (e) {
  check(`ran to its end: ${e.message}`, false, null);
}
await b.close();
console.log(`RESULT ${fails.length ? `FAIL (${fails.length}): ${fails.join("; ")}` : "PASS"}`);
process.exit(fails.length ? 1 : 0);
