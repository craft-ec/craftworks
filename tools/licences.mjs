// WHAT CRAFTWORKS SHIPS THAT OTHERS WROTE, and the licence of each: written to THIRD-PARTY-LICENSES.txt, which the app
// carries too (About, "All licences"). The crates are read from what the page's packages and the delegates are built of
// (`cargo tree`, never a list kept by hand), the rest from vendor/. A crate offered under several licences that include
// Apache-2.0 is taken under that one, so its text is here once.
//
//   node tools/licences.mjs            write the file
//   node tools/licences.mjs --check    (the build's) every crate shipped is in the file, by name: a new one fails it
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const FILE = join(root, "THIRD-PARTY-LICENSES.txt");
// As build.sh builds each.
const BUILT = [
  ["craftworks-core"], ["craftworks-groups", "page"], ["craftworks-doc", "page"], ["craftworks-feed"],
  ["craftworks-delegate", "freenet-main-delegate"], ["craftworks-copies", "freenet-main-delegate"],
];
const tree = (cwd, args) => execFileSync("cargo", ["tree", "--locked", "--target", "wasm32-unknown-unknown", "-e", "normal,no-proc-macro", "--prefix", "none", "-f", "{p}|{l}|{r}", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 1 << 26 });
const crates = new Map(); // "name version" → { name, version, spdx, url, dir }
const read = out => {
  for (const line of out.split("\n").filter(Boolean)) {
    const [p, spdx, url] = line.replace(/ \(\*\)$/, "").split("|");
    const [, name, version, path] = /^(\S+) v(\S+)(?: \((\/[^)]*)\))?/.exec(p);
    // (Ours: a path outside vendor/.)
    if (path && !path.includes("/vendor/")) continue;
    crates.set(`${name} ${version}`, { name, version, spdx: spdx.replace(/\//g, " OR "), url, dir: path ?? null });
  }
};
for (const [p, features] of BUILT) read(tree(root, ["-p", p, ...(features ? ["--features", features] : [])]));
read(tree(join(root, "river"), []));
read(tree(join(root, "media-read"), []));

if (process.argv.includes("--check")) {
  const has = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
  const listed = new Set([...has.matchAll(/^ {2}(\S+) \S+ \(/gm)].map(m => m[1]));
  const lacks = [...new Set([...crates.values()].map(c => c.name))].filter(n => !listed.has(n));
  if (lacks.length) {
    console.error(`licences: shipped, and not in THIRD-PARTY-LICENSES.txt: ${lacks.join(", ")} (node tools/licences.mjs writes it; look at a licence that is new)`);
    process.exit(1);
  }
  console.log(`licences: ok (${crates.size} crates)`);
  process.exit(0);
}

const own = f => readFileSync(join(root, f), "utf8");
const src = join(process.env.CARGO_HOME ?? join(homedir(), ".cargo"), "registry/src");
const dirOf = c => c.dir ?? readdirSync(src).map(r => join(src, r, `${c.name}-${c.version}`)).find(existsSync);
const mit = own("vendor/automerge-0.12.0/LICENSE");
// Whose text is not in the crate itself.
const LACKS = { hexane: mit }; // (Automerge's own)
// The one this repo takes a crate under.
const taken = spdx => (/(^|OR |\()Apache-2\.0( OR|\)|$)/.test(spdx) ? "Apache-2.0" : /\bMIT\b/.test(spdx) ? "MIT" : spdx);
const texts = new Map(); // a text, its blanks made one → { licence, text, who: [] }
const add = (licence, text, who) => {
  const k = text.replace(/\s+/g, " ").trim();
  (texts.get(k) ?? texts.set(k, { licence, text: text.replace(/\r/g, "").trim(), who: [] }).get(k)).who.push(who);
};
const APACHE = own("LICENSE-APACHE"), LGPL3 = own("river/LGPL-3.0.txt"), LGPL21 = own("licences/LGPL-2.1.txt"), GPL3 = own("river/GPL-3.0.txt");
const list = [];
for (const c of [...crates.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))) {
  const as = taken(c.spdx);
  const who = `${c.name} ${c.version}`;
  list.push([who, as, c.url]);
  if (as === "Apache-2.0") add(as, APACHE, who);
  else if (as.startsWith("LGPL-3.0")) add("LGPL-3.0", LGPL3, who);
  else if (as.startsWith("LGPL-2.1")) add("LGPL-2.1", LGPL21, who);
  else if (as === "CC0-1.0") continue; // (given to the public domain: no text is asked for)
  else {
    const dir = dirOf(c);
    const file = readdirSync(dir).filter(f => /^(licen[sc]e|copying)/i.test(f)).sort((a, b) => /mit/i.test(b) - /mit/i.test(a))[0];
    const text = file ? readFileSync(join(dir, file), "utf8") : LACKS[c.name];
    if (!text) throw new Error(`${who} (${c.spdx}): no licence text in it; find it, and name it in LACKS`);
    add(as, text, who);
  }
  if (/Unicode-3\.0/.test(c.spdx)) add("Unicode-3.0", readFileSync(join(dirOf(c), "LICENSE-UNICODE"), "utf8"), who);
}
// NOT CRATES: the scripts of vendor/ a page runs, and what the compiler adds.
const bsd = own("vendor/mp4box/README.md");
for (const [who, licence, url, text] of [
  ["PDF.js 6.4.299", "Apache-2.0", "https://github.com/mozilla/pdf.js", APACHE],
  ["mp4box.js, build of 2022-03-19", "BSD-3-Clause", "https://github.com/gpac/mp4box.js", bsd.slice(bsd.indexOf("Copyright (c)"))],
  ["Mediabunny 1.61.0, unchanged", "MPL-2.0", "https://github.com/Vanilagy/mediabunny", own("vendor/mediabunny/LICENSE")],
  ["@mediabunny/ac3 1.61.0, unchanged", "MPL-2.0", "https://github.com/Vanilagy/mediabunny/tree/main/packages/ac3", own("vendor/mediabunny-ac3/LICENSE")],
  ["FFmpeg's AC-3 and E-AC-3 coders, in @mediabunny/ac3", "LGPL-2.1", "https://github.com/FFmpeg/FFmpeg", own("vendor/mediabunny-ac3/COPYING.LGPLv2.1")],
  ["The Rust standard library, dlmalloc and hashbrown", "Apache-2.0", "https://github.com/rust-lang/rust", APACHE],
]) list.push([who, licence, url]), add(licence, text, who);
add("GPL-3.0, which the LGPL-3.0 adds to", GPL3, "as the LGPL-3.0's");

const RULE = "=".repeat(80);
writeFileSync(FILE, `THE WORK OF OTHERS IN CRAFTWORKS

Written by tools/licences.mjs from what is built; not by hand. Craftworks itself is under MIT or Apache-2.0, at your choice, except river/, which is under LGPL-3.0-only: https://github.com/craft-ec/craftworks

THE LGPL PARTS. Craftworks uses these libraries of the Freenet Project, unchanged: freenet-stdlib (in every part that talks to Freenet), and river-core, freenet-migrate, freenet-crypto and freenet-scaffold (in the package for River rooms). They are covered by the GNU Lesser General Public License; its texts are below. You may change them and run Craftworks with your own version: all of its source, and how to build it, is at the address above (the contracts block, site and webapp: https://github.com/craft-ec/freenet-contracts).

BeeKEM, keyhive_crypto and keyhive_codec, of the Keyhive project, are copies kept in vendor/. They are not the published crates of those versions: BeeKEM is changed for Craftworks.

${list.map(([who, licence, url]) => `  ${who} (${licence})${url ? ` ${url}` : ""}`).join("\n")}

${[...texts.values()].map(t => `${RULE}\n${t.licence}\nFor: ${t.who.join(", ")}\n${RULE}\n\n${t.text}\n`).join("\n")}`);
console.log(`licences: ${list.length} works, ${texts.size} texts, ${readFileSync(FILE).length} B`);
