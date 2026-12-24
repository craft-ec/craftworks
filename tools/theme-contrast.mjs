// THEME CONTRAST: each app's accent readable where the theme uses it (WCAG 4.5) — white on it and it on the page in
// light, the page's dark on it and it on the page and a surface in dark; and the marks' colours under white.
//
//   node tools/theme-contrast.mjs
import { APPS } from "../packages/theme.js";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../packages/theme.js", import.meta.url), "utf8");
const lum = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
// The tokens as the theme writes them: light first, dark after.
const token = (name, dark) => [...src.matchAll(new RegExp(`--cw-${name}: (#[0-9a-f]{6});`, "g"))].at(dark ? 1 : 0)?.[1];
const low = [];
const check = (what, a, b, least = 4.5) => contrast(a, b) < least && low.push(`${what}: ${a} on ${b} is ${contrast(a, b).toFixed(2)}, under ${least}`);
for (const dark of [false, true]) {
  const t = n => token(n, dark);
  for (const on of ["bg", "surface", "chrome-base"]) for (const n of ["fg", "muted", "danger", "accent"]) check(`${dark ? "dark" : "light"} ${n}`, t(n), t(on));
  check(`${dark ? "dark" : "light"} button`, t("accent-fg"), t("accent"));
  for (const [app, [light, night]] of Object.entries(APPS)) {
    const own = dark ? night : light;
    for (const on of ["bg", "surface", "chrome-base"]) check(`${app} ${dark ? "dark" : "light"}`, own, t(on));
    check(`${app} button ${dark ? "dark" : "light"}`, t("accent-fg"), own);
  }
}
for (const c of JSON.parse(/const FACES = (\[[^\]]*\])/.exec(src)[1])) check("a mark", "#ffffff", c);
if (low.length) {
  console.error(`theme contrast: ${low.length} problem(s)\n  ${low.join("\n  ")}`);
  process.exit(1);
}
console.log(`theme contrast: ${Object.keys(APPS).length} apps, light and dark, all at 4.5 or over`);
