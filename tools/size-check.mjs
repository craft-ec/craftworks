#!/usr/bin/env node
// THE SIZE CHECK (owner 12-28: a newcomer must be able to follow the code): one subject a file, one job a function.
//   node tools/size-check.mjs            what is over the limits and not on the list, or has grown on it — exit 1
//   node tools/size-check.mjs --goals    how the code stands against the goals (nothing fails)
//   node tools/size-check.mjs --shrink   the list brought down to what the code is now; it never adds and never raises (a function moved is followed)
//
// THE GOALS: a function under 50 lines, a file around 500. THE LIMITS, which fail: a function over 100, a file over
// 1,000. What was over them when the check began is in tools/size-list.json, each with its length then: that list only
// shrinks. A listed one may be up to 5% longer than its number, so a fix fits in it; a feature goes somewhere else.
//
// Lines are counted from `fn`/`function` to its closing brace, comments included; a function inside another is counted on
// its own as well. NOT counted: a package's exported `start` (and what a part's `start` returns), which is the whole of
// its file: the file's limit is what holds it. A test may be long; its FILE may not.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse } from "../vendor/acorn/acorn.mjs";

export const LIMIT = { file: 1000, fn: 100 }, GOAL = { file: 500, fn: 50 }, SLACK = 1.05;

/** Rust source with every comment, string and char blanked (newlines kept), so its braces are its code's. */
export function rustCode(src) {
  const re = /\/\/[^\n]*|b?r(#*)"[\s\S]*?"\1|b?"(?:\\[\s\S]|[^"\\])*"|b?'(?:\\(?:u\{[^}]*\}|x..|.)|[^\\'\n])'/g;
  const blank = s => s.replace(/[^\n]/g, " ");
  let out = "", at = 0;
  for (;;) {
    const open = src.indexOf("/*", at);
    re.lastIndex = at;
    const m = re.exec(src);
    if (open >= 0 && (!m || open < m.index)) {                       // a block comment nests
      let i = open + 2, depth = 1;
      while (i < src.length && depth) { const two = src.slice(i, i + 2); if (two === "/*") { depth++; i += 2; } else if (two === "*/") { depth--; i += 2; } else i++; }
      out += src.slice(at, open) + blank(src.slice(open, i)); at = i; continue;
    }
    if (!m) return out + src.slice(at);
    out += src.slice(at, m.index) + blank(m[0]); at = m.index + m[0].length;
  }
}

/** The end of the braces that open at or after `i`, or -1 where a `;` comes first (a declaration has no body). */
function close(code, i) {
  let round = 0;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === "(" || c === "[") round++; else if (c === ")" || c === "]") round--;
    else if (c === ";" && !round) return -1;
    else if (c === "{" && !round) break;
  }
  for (let depth = 0; i < code.length; i++) { if (code[i] === "{") depth++; else if (code[i] === "}" && !--depth) return i; }
  return -1;
}
const lines = (s, a, b) => s.slice(a, b).split("\n").length;

/** Every function of a Rust file as `[name, lines]`, its inline test modules left out. */
export function rustFunctions(src) {
  let code = rustCode(src);
  for (const m of [...code.matchAll(/^[ \t]*#\[cfg\(test\)\]\s*(?:#\[[^\n]*\]\s*)*(?:pub(?:\([a-z]+\))? )?mod \w+\s*\{/gm)]) {
    const e = close(code, m.index + m[0].length - 1);
    code = code.slice(0, m.index) + code.slice(m.index, e + 1).replace(/[^\n]/g, " ") + code.slice(e + 1);
  }
  const out = [];
  for (const m of code.matchAll(/\bfn\s+(\w+)/g)) {
    const e = close(code, m.index + m[0].length);
    if (e > 0) out.push([m[1], lines(code, m.index, e)]);
  }
  return out;
}

/** Every function of a JavaScript file as `[name, lines]`; one with no name takes its variable's or key's, else "(…)". */
export function jsFunctions(src) {
  const out = [], ast = parse(src, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true, allowAwaitOutsideFunction: true });
  const whole = new Set();
  for (const { type, declaration: d } of ast.body) if (type === "ExportNamedDeclaration" && d) {
    const f = d.type === "FunctionDeclaration" && d.id.name === "start" ? d : d.type === "VariableDeclaration" && d.declarations[0].id.name === "start" ? d.declarations[0].init : null;
    // (What `start` returns: its body itself, or — a part with something to do first — its last line's.)
    if (f) whole.add(f).add(f.body).add(f.body.body?.at?.(-1)?.argument);
  }
  const walk = (n, name) => {
    if (!n || typeof n.type !== "string") return;
    if (!whole.has(n) && /Function/.test(n.type)) out.push([n.id?.name ?? name ?? "(…)", lines(src, n.start, n.end)]);
    const key = n.type === "VariableDeclarator" ? n.id.name : /Property|MethodDefinition/.test(n.type) ? n.key?.name ?? n.key?.value : n.type === "AssignmentExpression" ? n.left.property?.name ?? n.left.name : undefined;
    for (const [k, v] of Object.entries(n)) for (const c of Array.isArray(v) ? v : [v]) if (c && typeof c === "object") walk(c, k === "value" || k === "init" || k === "right" ? key : undefined);
  };
  walk(ast);
  return out;
}

const isTest = f => /(^|\/)(tests?|examples|release-probes)\/|_?tests\.rs$|_tests\/|\.test\.mjs$/.test(f);

/** What a tree holds: `{ "path": lines, "path name": lines }`, a name used more than once in a file by its longest. */
export function measure(root) {
  const files = execFileSync("git", ["-C", root, "ls-files", "-co", "--exclude-standard", "*.rs", "*.js", "*.mjs"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n")
    .filter(f => f && !/(^|\/)(vendor|build|node_modules)\//.test(f) && existsSync(join(root, f)));
  const all = { file: {}, fn: {} };
  for (const f of files) {
    const src = readFileSync(join(root, f), "utf8");
    all.file[f] = src.split("\n").length - (src.endsWith("\n") ? 1 : 0);
    if (isTest(f)) continue;
    for (const [name, n] of f.endsWith(".rs") ? rustFunctions(src) : jsFunctions(src)) { const k = `${f} ${name}`; all.fn[k] = Math.max(all.fn[k] ?? 0, n); }
  }
  return all;
}

/** What fails: over the limit and not listed, or past its listed length by more than the slack. */
export function judge(all, list) {
  const bad = [];
  for (const kind of ["file", "fn"]) for (const [k, n] of Object.entries(all[kind])) {
    const was = list[kind]?.[k];
    if (n > LIMIT[kind] && was === undefined) bad.push(`${k}: ${n} lines, the limit is ${LIMIT[kind]}`);
    else if (n > LIMIT[kind] && n > was * SLACK) bad.push(`${k}: ${n} lines, ${was} when it was listed: what is new goes in a ${kind === "fn" ? "function" : "file"} of its own`);
  }
  return bad;
}

/** The list brought down to the code: what is under the limit, or gone, is off it; what is shorter has its new length. A
 *  function MOVED to another file (gone from its own, there under its name, no longer than it was) stays listed there. */
export function shrink(all, list) {
  const out = { file: {}, fn: {} }, name = k => k.slice(k.indexOf(" ") + 1);
  for (const kind of ["file", "fn"]) for (const [k, was] of Object.entries(list[kind] ?? {})) {
    const now = kind === "file" || k in all.fn ? k : Object.keys(all.fn).find(m => name(m) === name(k) && !(m in list.fn) && all.fn[m] > LIMIT.fn && all.fn[m] <= was * SLACK);
    if (all[kind][now] > LIMIT[kind]) out[kind][now] = Math.min(was, all[kind][now]);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), ".."), at = join(root, "tools/size-list.json");
  const all = measure(root), list = JSON.parse(readFileSync(at, "utf8"));
  if (process.argv.includes("--goals")) {
    for (const kind of ["file", "fn"]) {
      const v = Object.values(all[kind]), over = x => v.filter(n => n > x).length;
      console.log(`${kind === "fn" ? "functions" : "files"}: ${v.length}, over the goal of ${GOAL[kind]}: ${over(GOAL[kind])}, over the limit of ${LIMIT[kind]}: ${over(LIMIT[kind])}, longest ${Math.max(...v)}`);
    }
  } else if (process.argv.includes("--shrink")) writeFileSync(at, JSON.stringify(shrink(all, list), null, 1) + "\n");
  else {
    const bad = judge(all, list);
    if (bad.length) { console.error(`too long (tools/size-check.mjs says why there is a limit):\n  ${bad.join("\n  ")}`); process.exit(1); }
  }
}
