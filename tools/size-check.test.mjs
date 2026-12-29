// THE SIZE CHECK's own tests: it counts what is there, and refuses what it is for.
import test from "node:test";
import assert from "node:assert/strict";
import { judge, jsFunctions, rustFunctions, shrink } from "./size-check.mjs";

test("a Rust function is counted to its own closing brace, whatever its strings, chars and comments hold", () => {
  const src = [
    "fn a<'x>(s: &'x str) -> [u8; 2] {", "    let _ = ('{', '\\'', \"}\", r#\"}\"}\"#); // }", "    /* } /* } */ } */", "    [0; 2]", "}",
    "trait T { fn declared(&self); }", "impl X {", "    pub(crate) fn b() { if x { y() } }", "}",
    "#[cfg(test)]", "mod tests {", "    fn long_test() {", "    }", "}", "fn after() {", "}",
  ].join("\n");
  assert.deepEqual(rustFunctions(src), [["a", 5], ["b", 1], ["after", 2]]);
});

test("a JavaScript function has its variable's or key's name, and an inner one is counted on its own", () => {
  const src = "export default {\n  start(ctx) {\n    const inner = async () => {\n      return 1;\n    };\n    return { inner };\n  },\n};\nfunction plain() {}\n";
  assert.deepEqual(jsFunctions(src), [["start", 6], ["inner", 3], ["plain", 1]]);
});

test("a package's start, and what a part's start returns, is its file: only what is in it is counted", () => {
  const inner = "  function a() {\n    return 1;\n  }\n";
  assert.deepEqual(jsFunctions(`export async function start(ctx) {\n${inner}}\n`), [["a", 3]]);
  assert.deepEqual(jsFunctions(`export const start = async ctx => our => {\n${inner}};\n`), [["a", 3]]);
  assert.deepEqual(jsFunctions(`export async function mount(ctx, el) {\n${inner}}\n`), [["mount", 5], ["a", 3]]);
});

test("over the limit fails unless listed; a listed one may take a fix, not a feature", () => {
  const list = { file: { "old.rs": 2000 }, fn: { "a.js start": 1000 } };
  const at = (file, fn) => judge({ file, fn }, list).length;
  assert.equal(at({ "new.rs": 1000 }, { "a.js x": 100 }), 0);
  assert.equal(at({ "new.rs": 1001 }, { "a.js x": 101 }), 2);
  assert.equal(at({ "old.rs": 2100 }, { "a.js start": 1050 }), 0);
  assert.equal(at({ "old.rs": 2101 }, { "a.js start": 1051 }), 2);
});

test("the list only shrinks", () => {
  const list = { file: { "a.rs": 2000, "b.rs": 1500, "c.rs": 1200, "gone.rs": 1100 }, fn: {} };
  assert.deepEqual(shrink({ file: { "a.rs": 1800, "b.rs": 1550, "c.rs": 900, "new.rs": 3000 }, fn: {} }, list), { file: { "a.rs": 1800, "b.rs": 1500 }, fn: {} });
});

test("a long function that moved stays listed where it went, and one grown on the way does not", () => {
  const list = { file: {}, fn: { "a.rs walk": 300, "a.rs pump": 200 } };
  assert.deepEqual(shrink({ file: {}, fn: { "b.rs walk": 300, "b.rs pump": 260 } }, list), { file: {}, fn: { "b.rs walk": 300 } });
});
