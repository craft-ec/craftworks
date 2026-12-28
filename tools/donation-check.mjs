// DONATION CHECK (the build's): the addresses gifts go to are onlyabrak's, to the character. Each is known here by its
// SHA-256 alone, taken from the message they sent them in (12-28), so a change made everywhere at once is refused too.
// The About page and README.md each hold all three, and nothing else that looks like one; and the page's QR code of each
// is read here, square by square, and says that same address and nothing more. Another address: only with
// onlyabrak's own word, and its hash here.
//
//   node tools/donation-check.mjs [repo dir]
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { read, squares } from "./qr-read.mjs";

const root = process.argv[2] ?? new URL("..", import.meta.url).pathname;
const KNOWN = {
  "01d58b92ece3fe785004e549515427307910e15d536e6d5d662859a2644a4030": "Bitcoin",
  "a1085edeab3a19bfceb0b52a0d42e37c795703a7373371d010d079f1392fe185": "Ethereum",
  "91fe2d606c3776367842fbf0e4bbe2313cca5ab653e5754ec86ce1d522125de3": "Solana",
};
// What looks like an address: Bitcoin's (bech32, or the older 1… and 3…), Ethereum's, a base58 key of 32 bytes; and one
// that lost or gained a few characters. (Craftworks' own site addresses in README.md are such keys too: named there.)
const LOOKS = /\b(?:bc1[0-9a-z]{20,90}|0x[0-9a-fA-F]{30,50}|[1-9A-HJ-NP-Za-km-z]{26,50})\b/gi;
const bad = [];
for (const [file, coin] of [["packages/about-page.js", /^ {2}\["(\w+)", "([^"]+)", "[^"]*"\],$/gm], ["README.md", /^\| (\w+) \| `([^`]+)` \|$/gm]]) {
  const src = readFileSync(join(root, file), "utf8");
  const has = new Map();
  for (const [, name, address] of src.matchAll(coin)) has.set(address, name);
  for (const [address, name] of has) {
    const is = KNOWN[createHash("sha256").update(address).digest("hex")];
    if (is !== name) bad.push(`${file}: "${address}" is not onlyabrak's ${name} address${is ? ` (it is the ${is} one)` : ""}`);
  }
  for (const name of Object.values(KNOWN)) if (![...has.values()].includes(name)) bad.push(`${file}: no ${name} address`);
  const sites = new Set([...src.matchAll(/(?:site|web\/)\s*`?([1-9A-HJ-NP-Za-km-z]{40,50})/g)].map(m => m[1]));
  for (const [x] of src.matchAll(LOOKS)) if (/\d/.test(x) && !has.has(x) && !sites.has(x)) bad.push(`${file}: "${x}" looks like an address, and is not one of the three`);
}
const codes = [...readFileSync(join(root, "packages/about-page.js"), "utf8").matchAll(/^ {2}\["(\w+)", "([^"]+)", "([0-9a-f]*)"\],$/gm)];
if (codes.length !== 3) bad.push(`packages/about-page.js: ${codes.length} QR codes, not 3`);
for (const [, name, address, code] of codes) {
  try {
    const says = read(squares(code));
    if (says !== address) bad.push(`packages/about-page.js: the ${name} QR code says "${says}", not the address beside it`);
  } catch (e) {
    bad.push(`packages/about-page.js: the ${name} QR code cannot be read: ${e.message}`);
  }
}
if (bad.length) {
  console.error(`donation-check: ${bad.length} problem(s)\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
console.log("donation-check: ok (3 addresses, in the About page and the README, and their QR codes)");
