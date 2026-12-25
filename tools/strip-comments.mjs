// A PACKAGE's CODE WITHOUT ITS COMMENTS (12-25: 930 KB of the first load's code gzipped, 350 KB of it comments no page
// reads). The comments are where a parser says they are (vendor/acorn), never guessed by a pattern: a `//` in a string, a
// template or a regular expression stays. EVERY LINE KEEPS ITS NUMBER (a comment's line breaks stay), so a fault a page
// reports names the line of the file in this repo. Nothing else changes.
//
//   node tools/strip-comments.mjs <out dir> <file.js>...     writes <out dir>/<file.js> for each (the publisher's call)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "../vendor/acorn/acorn.mjs";

const HOW = { ecmaVersion: "latest", sourceType: "module" };

export function strip(source) {
  const comments = [];
  parse(source, { ...HOW, onComment: (_block, _text, start, end) => comments.push([start, end]) });
  let out = "";
  let at = 0;
  for (const [start, end] of comments) {
    const breaks = source.slice(start, end).replace(/[^\n]/g, "");
    // (The blanks before a comment go with it; one space where it stood between two words of a line.)
    out += source.slice(at, start).replace(/[ \t]+$/, "");
    out += breaks || (/^[ \t]*(\n|$)/.test(source.slice(end, end + 200)) || /(^|\n)$/.test(out) ? "" : " ");
    at = end;
  }
  return out + source.slice(at);
}

// The code's own words, in order, each with its line: what stripping must not change.
export function words(source) {
  const said = [];
  parse(source, { ...HOW, locations: true, onToken: t => said.push(`${t.loc.start.line} ${t.type.label} ${source.slice(t.start, t.end)}`) });
  return said;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [out, ...files] = process.argv.slice(2);
  mkdirSync(out, { recursive: true });
  for (const f of files) {
    const source = readFileSync(f, "utf8");
    const code = strip(source);
    // (Read back: what is published parses, on the same lines, with no comment left.)
    if (code.split("\n").length !== source.split("\n").length || strip(code) !== code) throw new Error(`${f}: not the same code without its comments`);
    writeFileSync(join(out, basename(f)), code);
  }
}
