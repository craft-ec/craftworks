// CODE PUBLISHED WITHOUT ITS COMMENTS IS THE SAME CODE (tools/strip-comments.mjs): every package, word for word, on the
// same lines; what only looks like a comment stays.
//   node --test tools/strip-comments.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { strip, words } from "./strip-comments.mjs";

const dir = new URL("../packages/", import.meta.url);

test("every package: the same words on the same lines, no comment left", () => {
  const files = [...readdirSync(dir).filter(f => f.endsWith(".js")), ...(existsSync(new URL("build/", dir)) ? readdirSync(new URL("build/", dir)).filter(f => f.endsWith(".js")).map(f => `build/${f}`) : [])];
  assert.ok(files.length > 100);
  for (const f of files) {
    const source = readFileSync(new URL(f, dir), "utf8");
    const code = strip(source);
    assert.deepEqual(words(code), words(source), f);
    assert.equal(strip(code), code, `${f}: a comment left`);
  }
});

test("what looks like a comment and is not one stays", () => {
  for (const s of ['const u = "http://a/b"; ', "const t = `/* css */ // ${1 /* gone */}`;", "const r = /[/*]\\/\\//g;", "const d = a / b / c;"]) assert.deepEqual(words(strip(s)), words(s), s);
  assert.equal(strip("const t = `/* css */ // x`;"), "const t = `/* css */ // x`;");
});

test("a comment between two words, and one that ends a line", () => {
  assert.equal(strip("typeof/* a */x"), "typeof x");
  assert.equal(strip("a = 1; // one\nb = 2;\n/* two\n lines */\nc()"), "a = 1;\nb = 2;\n\n\nc()");
  // A line break inside a comment ends the statement before it, as it did.
  assert.deepEqual(words(strip("let a = 1 /* x\n */ let b = 2")), words("let a = 1\nlet b = 2"));
});
