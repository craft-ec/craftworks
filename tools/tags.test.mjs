// TAGS: what a tag is (`items.normalTags`), the key of its public list (`media-catalog`), the #words of a text (`markdown`).
// The keys are PERMANENT once published: no tag may be without one, in any script.
// Run with no node and no page:   node --test tools/tags.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
globalThis.addEventListener ??= () => {};
globalThis.document ??= { createElement: () => ({ append() {} }), head: { append() {} } };
const pkg = n => import(new URL(`../packages/${n}.js`, import.meta.url).href);
const [kindsMod, mediaMod, itemsMod, markdownMod] = await Promise.all(["kinds", "media-catalog", "items", "markdown"].map(pkg));
const kinds = await kindsMod.start({});
const M = mediaMod.make ? mediaMod.make(kinds) : await mediaMod.start({ require: async () => kinds });
const { normalTags } = await itemsMod.frame("items", { require: async () => kinds, site: "" });
const markdown = await markdownMod.start({ require: async () => ({ h: () => ({}), icon: () => ({}) }), optional: async (_w, p, d) => p.catch(d) });
const key = t => M.keyOf([t]);

// (Words that are easily made one, or nothing, by a rule written for Latin letters.)
const ALIKE = [
  ["烹饪", "旅行", "旅", "行"], // Chinese
  ["طبخ", "طبق", "سفر", "مَدرسة"], // Arabic
  ["சமையல்", "சமயல்", "பயணம்", "கல்", "கால்", "கொல்"], // Tamil: words that differ in their vowel signs alone
  ["कल", "काल", "किला", "कला"], // Hindi, the same
  ["ทำอาหาร", "เที่ยว"], ["요리", "여행"], ["料理", "温泉"], ["ガス", "カス"], ["мойка", "мука"], ["μαγειρική"], ["בישול"], ["გემო"], ["አበባ"],
  ["🍕", "🍔", "👩‍🍳", "👨‍🚀", "🇲🇾", "🇮🇩", "❤️", "👍"], ["c", "c++", "c#", "f#", "node.js", "nodejs", "r&b", ".net"], ["2026", "42", "0", "100"], ["_", "a_b"],
].flat();

test("a tag in any script stays itself, and always has a key", () => {
  for (const t of ALIKE) {
    const got = normalTags(t);
    if (t === "_") continue;
    assert.equal(got.length, 1, `${t} is one tag: ${got}`);
    assert.ok(key(got[0]), `${t}: no key`);
    assert.deepEqual(normalTags(got[0]), got, `${t}: the same again`);
  }
});
test("two different tags stay different", () => {
  const seen = new Map();
  for (const t of ALIKE) for (const x of normalTags(t)) assert.ok(!seen.has(x) || seen.get(x) === t, `${t} and ${seen.get(x)} are one`), seen.set(x, t);
});
test("which tags share a key (a list): only spellings of one word", () => {
  const by = new Map();
  for (const t of ALIKE) for (const x of normalTags(t)) by.set(key(x), [...(by.get(key(x)) ?? []), x]);
  assert.deepEqual([...by.values()].filter(x => x.length > 1), []);
  assert.equal(key("café"), key("cafe"));
});
test("no letter, digit or emoji of any script is a tag without a key", () => {
  const bad = [];
  for (let c = 0x21; c < 0x323b0; c++) {
    if (c >= 0xd800 && c < 0xe000) continue;
    const s = String.fromCodePoint(c);
    if (!/[\p{L}\p{N}\p{M}\p{S}\p{P}]/u.test(s)) continue;
    for (const t of normalTags(s)) if (!key(t)) bad.push(`${s} U+${c.toString(16)}`);
  }
  assert.deepEqual(bad, []);
});
test("what is typed becomes tags", () => {
  assert.deepEqual(normalTags("Cooking, #Travel  #a#b, ,, #"), ["cooking", "travel", "a", "b"]);
  assert.deepEqual(normalTags("C++ C# Node.js R&B 'quoted' end."), ["c++", "c#", "node.js", "r&b", "quoted", "end"]);
  assert.equal(normalTags(Array.from({ length: 30 }, (_, i) => `t${i}`).join(" ")).length, 20);
  assert.equal([...normalTags("🍕".repeat(60))[0]].length, 40);
});
test("the #words of a text", () => {
  const is = (body, tags) => assert.deepEqual(markdown.tagsIn(body), tags, body);
  is("I love #Cooking and #travel, (#food) #cooking.", ["cooking", "travel", "food"]);
  is("# Heading\n## Another\n#tag at the start", ["tag"]);
  is("no#tag, a #12, #ff8800 and #fff000 and `#code` and\n```\n#incode\n```", []);
  is("[#link](https://a.b/#frag) https://a.b/#other", []);
  is("#சமையல் #烹饪 #c++ #c# #node-js **#bold** #rock&roll", ["சமையல்", "烹饪", "c++", "c#", "node-js", "bold"]);
  is("", []);
});
