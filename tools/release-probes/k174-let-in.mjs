// LETTING SOMEONE SEE ONE's OWN PRIVATE FILE, while the node re-keys that file's row (12-29: "not saved here", 2 of 16 on mixed
// nodes, more under load). The page's own step on the row is held LATE ms after it is signed, so the node's steps get there first:
// the photo is let in all the same, its row the node's newest with what this page said of it, its reader opens it, and nobody
// else is let in. With LATE=0 nothing is held: N photos as they come.
//   node k174-let-in.mjs <fresh, 4 letters or more>        (N=6 LATE=2500)
const { chromium } = await import(process.env.PLAYWRIGHT);
const { SITE, pageReady, register, until } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh] = process.argv.slice(2);
const N = +(process.env.N ?? 6), LATE = +(process.env.LATE ?? 2500);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const [A, B] = await Promise.all([[17691, "a1"], [17692, "b2"]].map(async ([port, pin]) => {
  const p = await (await b.newContext()).newPage();
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`, { timeout: 180000 });
  await pageReady(p);
  const u = { p, f: p.frameLocator("#app"), ev: (f, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(f, a) };
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) await u.ev(async () => (await app.require("auth")).logout()).catch(() => {}), await p.reload(), await pageReady(p);
  u.did = await register(u, `${fresh}-${pin}`, { say: () => {} });
  return u;
}));
say("both logged in");
// HELD: the first step after `publicity` (who reads the file, said on its row) goes out LATE ms after it is signed.
await A.ev(async late => {
  const [{ core }, files] = await Promise.all(["node", "files"].map(n => app.require(n)));
  const w = (window.held = { next: false, steps: 0 });
  const [commit, sendHeld, publicity] = [core.tail_commit.bind(core), core.tail_send_held.bind(core), files.publicity];
  let kept = null;
  core.tail_commit = (id, ...a) => {
    const r = commit(id, ...a);
    if (!w.next || r[0] !== "update") return r;
    (w.next = false), (w.steps += 1), (kept = { id: String(id), r });
    return ["held", late];
  };
  core.tail_send_held = (id, now) => {
    if (kept?.id !== String(id)) return sendHeld(id, now);
    const { r } = kept;
    return (kept = null), r;
  };
  files.publicity = (refs, sp, ...a) => ((w.next = late > 0 && !!sp?.id), publicity(refs, sp, ...a).finally(() => (w.next = false)));
}, LATE);
const times = [];
for (let i = 0; i < N; i++) {
  const slow = setTimeout(async () => say(`photo ${i}: 60 s and not let in yet:`, await A.ev(async () => JSON.stringify((await (await app.require("tasks")).list()).slice(0, 4))).catch(e => e.message)), 60000);
  const r = await A.ev(async ([i, did]) => {
    const [items, files, share] = await Promise.all(["items", "files", "share"].map(x => app.require(x)));
    const c = new Uint8Array(200000);
    for (let o = 0; o < c.length; o += 50000) crypto.getRandomValues(c.subarray(o, o + 50000));
    const f = await files.put(new File([c], `p${i}.png`, { type: "image/png" }), { app: "photo" });
    const ref = await items.submit({ kind: "photo", title: `P ${i}`, body: "", files: [f], audience: "private", board: null });
    const t = performance.now();
    try {
      await share.with(ref, [{ did, role: "viewer" }]);
      const ms = Math.round(performance.now() - t);
      const now = await items.get(ref);
      const sp = await items.boardOf(String(now.ref).split("/")[0].replace("space:", ""));
      return { ms, ref: now.ref, row: await files.rowOf(sp, now.files[0].id), people: ((await share.people(now.ref)) ?? []).map(x => `${x.did === did ? "Bob" : x.did.slice(0, 20)}: ${x.role}`).sort() };
    } catch (e) {
      return { ms: Math.round(performance.now() - t), e: `${e.message ?? e}`.slice(0, 900) };
    }
  }, [i, B.did]).catch(e => ({ e: e.message.slice(0, 400) }));
  clearTimeout(slow);
  times.push(r.ms);
  check(`photo ${i} let in (${r.ms} ms)`, !r.e, r.e);
  if (r.e) continue;
  if (process.env.SHOW) say(JSON.stringify(r));
  check(`photo ${i}: its row says who it is for: not everyone`, r.row && r.row.pub === false, r.row);
  check(`photo ${i}: only its owner and the one let in`, r.people.length === 2 && r.people.includes("Bob: viewer") && r.people.some(x => x.endsWith(": owner")), r.people);
  const opened = await until("opened there", () => B.ev(async ref => { const [items, files] = await Promise.all(["items", "files"].map(x => app.require(x))); const it = await items.get(ref).catch(() => null); if (!it?.files?.length) return null; const x = await files.get(it.files[0]).catch(() => null); return x ? (x.size ?? x.byteLength ?? x.length ?? 1) : null; }, r.ref), 120000, { every: 1000 }).catch(e => e.message);
  check(`photo ${i}: opens to the one let in`, +opened > 0, opened);
}
const held = await A.ev(() => window.held.steps);
if (LATE) check("the page's steps were held", held > 0, held);
console.log(fails.length ? `RESULT FAIL (${fails.length} of it) ms ${times.join(" ")}` : `RESULT PASS ms ${times.join(" ")}`);
await b.close();
process.exit(fails.length ? 1 : 0);
