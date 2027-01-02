// A PAGE LEFT OPEN AND A RELEASE: one with a new loader loads the page again; one whose loader's site has
// another file in it (an old runtime, say: loader/runtime/) and the same loader does not (`loader.js` `loaderMoved`).
//   node k196-loader-word.mjs <flag dir>   says "ready"; <dir>/new: what loads from here on is for a new loader, counted
//   until <dir>/same; what loads after that is wrong, counted until <dir>/end
import { existsSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, pageReady } = await import(new URL("./trace.mjs", import.meta.url));
const [dir] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const p = await (await b.newContext()).newPage();
let loads = 0;
let asked = 0; // (the loader's file fetched anew: the word of its site arrived)
p.on("framenavigated", f => f === p.mainFrame() && loads++);
p.on("request", r => /\/loader\.js$/.test(new URL(r.url()).pathname) && asked++);
await p.goto(`http://127.0.0.1:${process.env.PORT_A ?? 17691}/v1/contract/web/${SITE}/#/`);
await pageReady(p);
const upTo = async n => { const was = loads; while (!existsSync(`${dir}/${n}`)) await p.waitForTimeout(500); return loads - was; };
console.log("ready");
await upTo("new");
const fresh = await upTo("same");
asked = 0;
const same = await upTo("end");
console.log("RESULT", fresh > 0 && same === 0 && asked > 0 ? "PASS" : "FAIL", JSON.stringify({ fresh, same, asked }));
await b.close();
