// LINK CHECK: opens the addresses accounts say are theirs (`packages/confirm.js`), and keeps what it finds in the public
// list of ONE account, through a page of a node that account is logged in on. The page reads and writes the network; this
// program opens the web, which no page can.
//
//   node tools/link-check/check.mjs --site <address> [--port 7509] [--every <minutes>] [--dry]
//     PLAYWRIGHT, CHROME as the probes take them. LINK_CHECK_PIN_FILE: a file with the list account's PIN.
//     --every: again after so many minutes, until stopped (none: once).   --dry: says what it would write.
//     --max: addresses opened in one round (2,000).
//     TEST ONLY: --hosts <file>: { "host": "127.0.0.1:port" }, asked there in plain http and NOTHING else opened.
//
// AN ADDRESS IS A STRANGER'S WORDS: only https on its own port, never an address inside a network (looked up once, and that
// very address connected to), 256 KB and 10 s at most, no script run, at most 3 moves and only within the same host.
import https from "node:https";
import http from "node:http";
import dns from "node:dns";
import net from "node:net";
import fs from "node:fs";
import { DAY, FRESH, named, parse, placesOf } from "../../packages/confirm.js";

export const AGAIN = 7 * DAY; // a found address is opened again after this
export const RETRY = [15 * 60000, 3600000, 6 * 3600000, DAY]; // one not found, or not answering: later each time

const inside = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]]) inside.addSubnet(a, n, "ipv4");
const world6 = new net.BlockList();
world6.addSubnet("2000::", 3, "ipv6");
const not6 = new net.BlockList();
for (const [a, n] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) not6.addSubnet(a, n, "ipv6");
export const outside = ip => (net.isIPv4(ip) ? !inside.check(ip, "ipv4") : net.isIPv6(ip) ? world6.check(ip, "ipv6") && !not6.check(ip, "ipv6") : false);

const lookup = (host, opts, cb) =>
  dns.lookup(host, { all: true, verbatim: true }, (e, all) => {
    if (e) return cb(e);
    if (!all.length || !all.every(a => outside(a.address))) return cb(new Error("an address inside a network"));
    opts.all ? cb(null, all) : cb(null, all[0].address, all[0].family);
  });

// One GET: { status, text, to } (`to`: where it moves to), or throws.
function get(url, hosts) {
  const u = new URL(url);
  if (hosts && !hosts[u.hostname]) return Promise.reject(new Error("not one of the test's hosts"));
  const [ip, port] = hosts ? hosts[u.hostname].split(":") : [];
  const headers = { "user-agent": "craftworks-link-check", accept: "text/html, text/plain", "accept-encoding": "identity" };
  return new Promise((yes, no) => {
    const req = hosts ? http.request({ host: ip, port, path: u.pathname + u.search, headers: { ...headers, host: u.hostname } }) : https.request({ host: u.hostname, path: u.pathname + u.search, headers, lookup, agent: false });
    const end = setTimeout(() => req.destroy(new Error("no answer in time")), 10000);
    req.on("error", e => (clearTimeout(end), no(e)));
    req.on("response", res => {
      const parts = [];
      let n = 0;
      const done = () => (clearTimeout(end), yes({ status: res.statusCode, to: res.headers.location ?? null, text: Buffer.concat(parts).toString("utf8") }), req.destroy());
      res.on("data", d => (parts.push(d), (n += d.length) >= 262144 && done()));
      res.on("end", done);
      res.on("error", e => (clearTimeout(end), no(e)));
    });
    req.end();
  });
}
const bare = h => h.toLowerCase().replace(/^www\./, "");
async function read(url, hosts) {
  const first = new URL(url);
  for (let i = 0; i < 4; i++) {
    const r = await get(url, hosts);
    if (![301, 302, 303, 307, 308].includes(r.status)) return r;
    const to = r.to && new URL(r.to, url);
    // (Moved to another host: that host's word, not this one's.)
    if (!to || to.protocol !== "https:" || to.port || bare(to.hostname) !== bare(first.hostname)) return { status: 404, text: "" };
    url = to.href;
  }
  return { status: 404, text: "" };
}

// WHAT AN ADDRESS SAYS NOW: { did } · { did: null } (it answered, and names nobody, or several) · { away } (no answer).
export async function look(key, hosts = null) {
  let away = null;
  for (const { url, as } of placesOf(key)) {
    let r;
    try {
      r = await read(url, hosts);
    } catch (e) {
      away = e.message;
      continue;
    }
    if (r.status >= 500 || r.status === 429 || r.status === 408 || r.status === 403 || r.status === 401) {
      away = `answered ${r.status}`;
      continue;
    }
    const who = r.status === 200 ? named(as, r.text) : "";
    if (who === null) return { did: null };
    if (who) return { did: who };
  }
  return away ? { away } : { did: null };
}

// ONE ROUND's decisions, from what the network says: `rows` the list's (key → row), `claims` did → keys, or null (not
// answered). What is due, and once looked at, what to write.
export function due(rows, claims, tries, now) {
  const open = new Set();
  const drop = new Set();
  for (const keys of claims.values()) for (const k of keys ?? []) if (now >= Math.max((rows.get(k)?.at ?? 0) + (rows.has(k) ? AGAIN : 0), tries.get(k)?.next ?? 0)) open.add(k);
  for (const [k, r] of rows) {
    const theirs = claims.get(r.did);
    if ((theirs && !theirs.includes(k)) || now - r.at > FRESH) drop.add(k);
  }
  return { open: [...open], drop };
}
export function decide(key, said, rows, claims) {
  const row = rows.get(key);
  if (said.away) return "wait";
  if (said.did && claims.get(said.did)?.includes(key)) return "found";
  return row ? "lost" : "wait";
}

async function some(list, n, f) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await f(list[i++]); }));
}

// A ROUND over a keeper (`confirm.keeper`, or a test's).
export async function round(keeper, tries, { hosts = null, now = Date.now, dry = false, max = 2000, say = console.log } = {}) {
  const t0 = Date.now();
  const rows = new Map();
  for (const { key, value } of await keeper.rows()) {
    try {
      const v = JSON.parse(value);
      if (parse(key)?.key === key && v?.did) rows.set(key, v);
    } catch (e) {
      say(`a row that does not read: ${key} (${e.message})`);
    }
  }
  const claims = new Map();
  await some([...new Set([...(await keeper.asked()), ...[...rows.values()].map(r => r.did)])], 8, async did => {
    claims.set(did, await keeper.claims(did).catch(e => (say(`not read: what ${did} names (${e.message})`), null)));
  });
  const { open, drop } = due(rows, claims, tries, now());
  const done = { accounts: claims.size, opened: 0, found: 0, lost: 0, waiting: 0 };
  // (Longest untouched first: a crowd of new names cannot keep an old one from its turn.)
  open.sort((a, b) => (rows.get(a)?.at ?? tries.get(a)?.at ?? now()) - (rows.get(b)?.at ?? tries.get(b)?.at ?? now()));
  const said = new Map();
  await some(open.slice(0, max), 8, async key => said.set(key, await look(key, hosts)));
  done.opened = said.size;
  for (const [key, s] of said) {
    const what = decide(key, s, rows, claims);
    if (what === "found") {
      drop.delete(key);
      tries.delete(key);
      done.found++;
      say(`${key}: ${rows.get(key)?.did === s.did ? "still" : "now"} ${s.did}`);
      if (!dry) await keeper.found(key, s.did, now());
      continue;
    }
    if (what === "lost") drop.add(key);
    const n = tries.get(key)?.n ?? 0;
    tries.set(key, { n: n + 1, at: now(), next: now() + RETRY[Math.min(n, RETRY.length - 1)] });
    done.waiting++;
    say(`${key}: ${s.away ?? (s.did ? "names an account that does not name it" : "names no one account")}`);
  }
  for (const key of drop) {
    done.lost++;
    say(`${key}: off the list`);
    if (!dry) await keeper.lost(key);
  }
  say(`round: ${JSON.stringify(done)} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return done;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
  const site = arg("site"), port = arg("port", "7509"), every = Number(arg("every", 0)), dry = process.argv.includes("--dry");
  const hosts = arg("hosts") ? JSON.parse(fs.readFileSync(arg("hosts"), "utf8")) : null;
  if (!site) throw new Error("--site: the Craftworks site's address");
  process.env.SITE = site;
  const { chromium } = await import(process.env.PLAYWRIGHT);
  const { pageReady, loginForm } = await import("../release-probes/trace.mjs");
  const tries = new Map();
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
  let failed = false;
  try {
    for (;;) {
      const p = await b.newPage();
      try {
        const ev = (f, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(f, a);
        await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${site}/#/settings`);
        await pageReady(p);
        const me = () => ev(async () => (await (await app.require("space")).me()) ?? null);
        if (!(await me())) {
          if (!process.env.LINK_CHECK_PIN_FILE) throw new Error("nobody is logged in here: LINK_CHECK_PIN_FILE");
          await loginForm({ p, f: p.frameLocator("#app"), ev }, fs.readFileSync(process.env.LINK_CHECK_PIN_FILE, "utf8").trim(), (preset, listed) => preset ?? listed[0]);
        }
        console.log(`the list of ${await me()}`);
        const keeper = Object.fromEntries(["asked", "claims", "rows", "found", "lost"].map(n => [n, (...a) => ev(async ([n, a]) => (await app.require("confirm")).keeper[n](...a), [n, a])]));
        await round(keeper, tries, { hosts, dry, max: Number(arg("max", 2000)) });
        failed = false;
      } catch (e) {
        failed = true;
        console.error(`the round failed: ${e.message}`);
      }
      // (A second for what was saved to leave the page.)
      await p.waitForTimeout(3000);
      await p.close();
      if (!every) break;
      await new Promise(r => setTimeout(r, every * 60000));
    }
  } finally {
    await b.close();
  }
  process.exit(failed ? 1 : 0);
}
