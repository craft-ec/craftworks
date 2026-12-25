// CHECKED ADDRESSES (`packages/confirm.js`, `tools/link-check`): what counts as an address, what a page names, what a
// reader is shown, and what a round writes. node --test tools/confirm.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { DAY, FRESH, foundRow, named, parse, shownOf, tagOf, lineOf } from "../packages/confirm.js";
import { AGAIN, look, outside, round } from "./link-check/check.mjs";

const A = `did:craftec:${"A".repeat(44)}`, B = `did:craftec:${"B".repeat(44)}`;
const quiet = () => {};

test("an address has one key", () => {
  for (const t of ["example.com", "https://www.Example.com/", "http://example.com", "site:example.com"]) assert.equal(parse(t)?.key, "site:example.com", t);
  for (const t of ["github.com/Pat", "https://github.com/pat/", "github:pat", "github.com/@pat"]) assert.equal(parse(t)?.key, "github:pat", t);
  for (const t of ["", "localhost", "127.0.0.1", "[::1]", "0x7f.1", "2130706433", "example.com/~pat", "example.com:8080", "https://a@example.com", "example.com?x", "nas.local", "x.internal", "github.com", "github.com/a/b", "github:-a", "github:a--b", "javascript:alert(1)", "ftp://example.com"]) assert.equal(parse(t), null, t);
  assert.equal(parse("раypal.com").shown, "xn--ypal-43d9g.com"); // Cyrillic letters are shown as what they are
});

test("what a page names", () => {
  assert.equal(named("file", `hello\n${lineOf(A)}\n`), A);
  assert.equal(named("file", `${lineOf(A)}\n${lineOf(B)}`), null);
  assert.equal(named("file", `see ${A}`), "");
  assert.equal(named("head", `<html><head>${tagOf(A)}</head><body></body>`), A);
  assert.equal(named("head", `<head><meta content='${A}' name=craftworks></head>`), A);
  // What a visitor may write on someone's page: the body, a title, a comment, a script's data, another tag's text.
  for (const x of [`<head></head><body>${tagOf(B)}`, `<body>${tagOf(B)}`, `<head><title>${tagOf(B)}</title></head>`, `<head><!-- ${tagOf(B)} --></head>`, `<head><script>"${tagOf(B)}"</script></head>`, `<head><meta name="description" content='name="craftworks" ${B}'></head>`, `<head><meta name="description" content='${tagOf(B)}'></head>`]) assert.equal(named("head", x), "", x);
});

test("what a reader is shown", () => {
  const now = 100 * DAY;
  const row = (o = {}) => ({ key: "site:example.com", value: JSON.stringify({ did: A, since: DAY, at: now - DAY, ...o }) });
  const see = (r, claims = ["site:example.com"], did = A) => shownOf(did, new Set(claims), [{ by: B, rows: [r] }], now).length;
  assert.equal(see(row()), 1);
  assert.equal(see(row(), []), 0, "not named by the account");
  assert.equal(see(row(), undefined, B), 0, "another's");
  assert.equal(see(row({ at: now - FRESH - 1 })), 0, "old");
  assert.equal(see(row({ at: now + 2 * DAY })), 0, "dated ahead");
  assert.equal(see({ key: "site:example.com", value: "[" }), 0);
  assert.equal(see({ ...row(), key: "javascript:x" }), 0);
});

test("taken over: the row is the new account's, from now", () => {
  const was = { did: A, since: 1, at: 2, company: "Quay Press" };
  assert.deepEqual(foundRow(was, A, 9), { did: A, since: 1, at: 9, company: "Quay Press" });
  assert.deepEqual(foundRow(was, B, 9), { did: B, since: 9, at: 9 });
});

test("no address inside a network is opened", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "100.64.0.1", "::1", "::ffff:127.0.0.1", "fd00::1", "fe80::1", "64:ff9b::7f00:1", "2002:7f00:1::", "x"]) assert.equal(outside(ip), false, ip);
  for (const ip of ["93.184.216.34", "2606:4700::1111"]) assert.equal(outside(ip), true, ip);
});

// A small web, and a keeper in memory.
async function world() {
  const web = {}; // host → { path: text | status | { to } }
  const srv = http.createServer((q, r) => {
    const x = web[q.headers.host]?.[q.url] ?? 404;
    if (x === "hang") return void q.socket.destroy();
    if (typeof x === "number") return void r.writeHead(x).end();
    if (x.to) return void r.writeHead(302, { location: x.to }).end();
    r.end(x);
  });
  await new Promise(y => srv.listen(0, "127.0.0.1", y));
  const hosts = new Proxy({}, { get: (_, h) => (web[h] ? `127.0.0.1:${srv.address().port}` : undefined) });
  const says = new Map(), rows = new Map();
  let t = 1000 * DAY;
  const keeper = {
    asked: async () => [...says.keys()], claims: async d => says.get(d) ?? [], rows: async () => [...rows].map(([key, v]) => ({ key, value: JSON.stringify(v) })),
    found: async (k, d, now) => rows.set(k, foundRow(rows.get(k), d, now)), lost: async k => rows.delete(k),
  };
  const tries = new Map();
  return { web, says, rows, hosts, close: () => srv.close(), pass: ms => (t += ms), run: () => round(keeper, tries, { hosts, now: () => t, say: quiet }) };
}
const FILE = "/.well-known/craftworks.txt";

test("rounds: found, kept, moved, lost, away, taken out", async () => {
  const w = await world();
  try {
    w.web["example.com"] = { [FILE]: lineOf(A) };
    w.says.set(A, ["site:example.com"]);
    w.says.set(B, ["site:example.com"]); // claimed by another too: the site's word decides
    await w.run();
    assert.equal(w.rows.get("site:example.com").did, A);
    const since = w.rows.get("site:example.com").since;
    assert.equal((await w.run()).opened, 0, "not again the same week");
    w.pass(AGAIN);
    await w.run();
    assert.equal(w.rows.get("site:example.com").since, since);
    // Away: kept, then dropped once too old to show.
    w.web["example.com"] = { [FILE]: "hang", "/": 503 };
    w.pass(AGAIN);
    await w.run();
    assert.ok(w.rows.has("site:example.com"));
    w.pass(AGAIN + 1);
    await w.run();
    assert.ok(!w.rows.has("site:example.com"));
    // Back, then taken over.
    w.web["example.com"] = { [FILE]: lineOf(A) };
    w.pass(DAY);
    await w.run();
    assert.equal(w.rows.get("site:example.com").did, A);
    w.web["example.com"] = { [FILE]: lineOf(B) };
    w.pass(AGAIN);
    await w.run();
    assert.equal(w.rows.get("site:example.com").did, B);
    assert.ok(w.rows.get("site:example.com").since > since);
    // The line gone.
    w.web["example.com"] = { [FILE]: 404, "/": "<head></head>" };
    w.pass(AGAIN);
    await w.run();
    assert.ok(!w.rows.has("site:example.com"));
    // Taken out by the account: off at the next round, without opening anything.
    w.web["example.com"] = { "/": `<head>${tagOf(A)}</head>` };
    w.pass(DAY);
    await w.run();
    assert.equal(w.rows.get("site:example.com").did, A);
    w.says.set(A, []);
    await w.run();
    assert.ok(!w.rows.has("site:example.com"));
    // An account's own word NOT READ takes nothing away.
    w.says.set(A, ["site:example.com"]);
    w.pass(AGAIN);
    await w.run();
    w.says.set(A, null);
    const keep = w.rows.get("site:example.com");
    assert.ok(keep);
  } finally {
    w.close();
  }
});

test("moves: within the host, and no further", async () => {
  const w = await world();
  try {
    w.web["example.com"] = { [FILE]: { to: `https://www.example.com${FILE}` } };
    w.web["www.example.com"] = { [FILE]: lineOf(A) };
    assert.deepEqual(await look("site:example.com", w.hosts), { did: A });
    w.web["open.com"] = { [FILE]: { to: `https://www.example.com${FILE}` } };
    assert.deepEqual(await look("site:open.com", w.hosts), { did: null });
    w.web["raw.githubusercontent.com"] = { "/pat/pat/HEAD/craftworks.txt": lineOf(B) };
    assert.deepEqual(await look("github:pat", w.hosts), { did: B });
  } finally {
    w.close();
  }
});
