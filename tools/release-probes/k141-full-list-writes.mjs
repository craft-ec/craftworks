// K141 LISTINGS WRITTEN IN A ROW INTO A FULL LIST ARE EACH MADE TO STAY (12-27, live after v483: of 8 put back, 4 went with
// the least work, so they can be pushed out again, and one went twice). A (fy) makes a space, its list of writers is
// filled past the 1,024 a bag keeps, then A's page writes 8 listings one after another and the first once more: each
// must go with 2 bits of work more than the least the list holds, and the first the second time as the same bytes.
//   node k141-full-list-writes.mjs <fresh>
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, register } = await import(new URL("./trace.mjs", import.meta.url));
const FILL = 1100, BITS = 12, TRACE = traceDir(import.meta.url), [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a), sleep = ms => new Promise(r => setTimeout(r, ms));
const full = (args, input = "") => execFileSync(process.env.CARGO ?? "cargo", ["run", "-q", "--release", "--manifest-path", new URL("../../core/Cargo.toml", import.meta.url).pathname, "--example", "full_list", "--", ...args.map(String)], { encoding: "utf8", input, stdio: ["pipe", "pipe", "ignore"] }).trim().split("\n");
const fails = [], check = (what, ok, saw) => { say(ok ? "PASS" : "FAIL", what, saw === undefined ? "" : JSON.stringify(saw)); if (!ok) fails.push(what); };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
try {
  const p = await (await b.newContext()).newPage();
  await traced(p, "17692", TRACE);
  await p.goto(`http://127.0.0.1:17692/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`); await pageReady(p);
  const a = { p, f: p.frameLocator("#app"), ev: (g, x) => p.frames().find(q => q !== p.mainFrame() && q.url() !== "about:srcdoc").evaluate(g, x) };
  await register(a, `${fresh}1`, { say });
  const sid = await a.ev(async () => (await (await app.require("space")).create("server", "Full")).id);
  await a.ev(async sid => { const S = await app.require("space"), t = await (await app.require("storage")).table(S.board((await S.mine()).find(x => x.id === sid)).messages, (await S.mine()).find(x => x.id === sid)); await t.settled; await t.put("a1", "A"); }, sid);
  const at = await a.ev(async sid => {
    const S = await app.require("space"), sp = (await S.mine()).find(s => s.id === sid), I = await app.require("index"), glue = (await app.require("node")).glue;
    const hex = async x => (typeof (x = await x) === "string" ? x : [...x].map(v => v.toString(16).padStart(2, "0")).join(""));
    return [await hex((await app.require("bags")).refAddress(`space ${glue.space_table_key(sp.idBytes, "bag-writers")}`)), glue.bag_open_key(sp.idBytes), I.OPEN, JSON.stringify({ w: sp.self })];
  }, sid);
  const nonces = execFileSync(process.env.CARGO ?? "cargo", ["run", "-q", "--release", "--manifest-path", new URL("../../core/Cargo.toml", import.meta.url).pathname, "--example", "full_list", "--", ...at.map(String), String(FILL), String(BITS)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n");
  say("entries made:", nonces.length);
  // (Put by a core that holds no copy of the list: as the versions before put them, never with more work.)
  await a.ev(async ([at, nonces]) => {
    const N = await app.require("node"), code = await app.require("bag-wasm"), of = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));
    const old = new N.glue.CraftworksCore(new TextDecoder().decode(await app.require("identity-build")));
    const one = async x => {
      const [id, frames] = old.bag_add(code, of(at[0]), N.glue.bag_seal(at[1], at[2], new TextEncoder().encode(at[3]), of(x))), key = N.glue.CraftworksCore.id_name(of(id));
      await N.ask(frames, m => m.kind === "put" && m.key === key, "filling the list", 60000);
    };
    for (let i = 0; i < nonces.length; i += 16) await Promise.all(nonces.slice(i, i + 16).map(one));
  }, [at, nonces]);
  await sleep(10000);
  // Each write's state, as the page makes it.
  const wrote = await a.ev(async sid => {
    const S = await app.require("space"), sp = (await S.mine()).find(s => s.id === sid), I = await app.require("index"), N = await app.require("node"), out = [];
    const hex = u => [...u].map(v => v.toString(16).padStart(2, "0")).join(""), add = N.core.bag_add.bind(N.core);
    const entries = (await I.spacePointers(sp, "writers")).length;
    N.core.bag_add = (...x) => { const r = add(...x); out.push(hex(r[2])); return r; };
    const ws = Array.from({ length: 8 }, () => hex(crypto.getRandomValues(new Uint8Array(32))));
    for (const w of [...ws, ws[0]]) await I.spacePoint(sp, "writers", { w });
    delete N.core.bag_add;
    return { entries, out };
  }, sid);
  check("the list is full", wrote.entries === 1024, wrote.entries);
  const works = full(["work", at[0]], wrote.out.join("\n")).map(Number);
  check("each of 8 in a row goes with the work it takes to stay", works.length === 9 && works.every(x => x >= BITS + 2), works);
  check("written again, the same bytes", wrote.out[8] === wrote.out[0]);
} catch (e) { say("ERR", e.message.slice(0, 400)); fails.push("it stopped"); }
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(0);
