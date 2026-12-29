#!/usr/bin/env node
// PARTS CHECK (the build's): a package in several files (docs/CODE-GUIDE.md) shares one object, `our`, and nothing says
// when a name on it is wrong: it reads as undefined, far from the mistake. So here: every name a file takes from `our` is
// put there by one of the package's files; every part's `start` is async, as the loader needs of a package; every part is a package `publish/src/packages.rs` lists; and `our` is never also
// the name of something else in them.
//   node tools/parts-check.mjs [repo dir]
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../vendor/acorn/acorn.mjs";

const root = process.argv[2] ?? new URL("..", import.meta.url).pathname;
const read = f => readFileSync(join(root, f), "utf8");
const listed = read("publish/src/packages.rs");
const bad = [];

/** What a file does with `our`: `{ takes: Map(name → line), gives: Set, named: how often it is declared }`. */
export function uses(src) {
  const takes = new Map(), gives = new Set(), declared = [];
  const isOur = n => n?.type === "Identifier" && n.name === "our";
  const walk = n => {
    if (!n || typeof n.type !== "string") return;
    const line = n.loc.start.line;
    if (n.type === "VariableDeclarator" && isOur(n.id)) declared.push(line);
    if (/Function/.test(n.type) && n.params.some(isOur)) declared.push(line);
    if (n.type === "VariableDeclarator" && isOur(n.init)) for (const p of n.id.properties) takes.set(p.key.name, line);
    if (n.type === "CallExpression" && n.callee.property?.name === "assign" && isOur(n.arguments[0])) for (const p of n.arguments[1].properties) gives.add(p.key.name);
    if (n.type === "AssignmentExpression" && n.left.type === "MemberExpression" && isOur(n.left.object)) gives.add(n.left.property.name);
    if (n.type === "MemberExpression" && isOur(n.object)) takes.set(n.property.name, line);
    for (const k in n) for (const c of Array.isArray(n[k]) ? n[k] : [n[k]]) walk(c);
  };
  walk(parse(src, { ecmaVersion: "latest", sourceType: "module", locations: true }));
  return { takes, gives, declared };
}

for (const f of readdirSync(join(root, "packages")).filter(f => f.endsWith(".js"))) {
  const src = read(`packages/${f}`);
  if (!src.includes("const our = {};")) continue;
  const names = JSON.parse(/await Promise\.all\((\[[^\]]*\])\.map\(n => ctx\.require\(n\)\)\);/.exec(src.slice(src.indexOf("const our = {};")))?.[1] ?? "[]");
  if (!names.length) bad.push(`packages/${f}: shares \`our\` with no part`);
  for (const n of names) if (!listed.includes(`("${n}", "service", app.join("packages/${n}.js"))`)) bad.push(`packages/${f}: its part "${n}" is not listed in publish/src/packages.rs`);
  for (const n of names) if (!/^export (const start = async |async function start\()/m.test(read(`packages/${n}.js`))) bad.push(`packages/${n}.js: its \`start\` is not async: the loader waits on what it returns, and the page would not open`);
  const all = [f, ...names.map(n => `${n}.js`)].map(f => [f, uses(read(`packages/${f}`))]);
  const given = new Set(all.flatMap(([, u]) => [...u.gives]));
  for (const [f, u] of all) {
    for (const [name, line] of u.takes) if (!given.has(name)) bad.push(`packages/${f}:${line}: takes \`${name}\` from \`our\`, where no file of the package puts it`);
    if (u.declared.length !== 1) bad.push(`packages/${f}: \`our\` is declared ${u.declared.length} times (line ${u.declared.join(", ")}): it names one thing, what the parts share`);
  }
}
if (bad.length) {
  console.error(`parts-check: ${bad.length} thing(s) wrong between a package's files\n${bad.join("\n")}`);
  process.exit(1);
}
console.log("parts-check: ok");
