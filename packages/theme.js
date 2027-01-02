// THEME, a component: the one place the look is decided. Design TOKENS as CSS variables — colours, surfaces, lines,
// accent, spacing, radius, type, shadows — light and dark (following the system), and base styles for text, links,
// buttons and inputs. The manifest names the app's theme and the loader applies it before anything mounts. Every other
// component and page uses the tokens (`var(--cw-…)`), never colours or sizes of its own: a new look, or a second
// theme, is one package.
//
// Tokens:
//   --cw-font --cw-font-mono --cw-text-sm --cw-text-xs
//   --cw-bg --cw-fg --cw-muted --cw-line --cw-surface --cw-hover --cw-pressed --cw-scrim
//   --cw-accent --cw-accent-fg --cw-selected --cw-on-selected --cw-danger --cw-on-pastel
//   --cw-chrome (the header, the side panel, the dock: what is around an app) --cw-accent-soft --cw-font-read
//   --cw-space-1…5 --cw-radius-sm --cw-radius --cw-radius-pill --cw-shadow --cw-shadow-lg
//
// ONE SYSTEM, EACH APP ITS OWN: every app shares the type, the spacing, the parts and the chrome; its ACCENT is its own
// (`APPS`: what its buttons, links, marks and icon are drawn in, on the page and in its frame: `data-app` on the root,
// kept to the route), and so is its LAYOUT, made for its job. Contrast of each pair: tools/theme-contrast.mjs.
export const APPS = {
  // route: [its colour on light (white on it, and it on white), its colour on dark, its icon's lines]
  chat: ["#5b4bd6", "#aba0ff", "M4 5h16v11h-9l-5 4v-4H4zM8 9h8M8 12.5h5"],
  mail: ["#1b66c4", "#8ab8ff", "M3 6h18v12.5H3zM3.5 6.5L12 13l8.5-6.5"],
  contact: ["#0b7a75", "#5fd0c9", "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0"],
  board: ["#c0400f", "#ff9d78", "M12 3.5l7 7.5h-4v5H9v-5H5zM6 20h12"],
  blog: ["#a8325a", "#f79bb9", "M4 20l1.5-5.5L16 4l4 4L9.5 18.5zM13.5 6.5l4 4"],
  wiki: ["#3a6173", "#9cc3d5", "M12 6.5c-2-1.5-5-2-9-2v13.5c4 0 7 .5 9 2 2-1.5 5-2 9-2V4.5c-4 0-7 .5-9 2zM12 6.5V20"],
  docs: ["#2460c0", "#93b9ff", "M6 3h8l4.5 4.5V21H6zM9 11h6.5M9 14h6.5M9 17h4"],
  sheets: ["#1d7544", "#77d39d", "M4 4h16v16H4zM4 9.5h16M4 14.8h16M10 4v16"],
  slides: ["#9a5200", "#f6b25f", "M3 4.5h18V16H3zM12 16v4M8 20.5h8M10.3 8l4 2.3-4 2.3z"],
  builder: ["#5a6400", "#c3cf6a", "M3.5 4.5h17v15h-17zM3.5 9.5h17M10 9.5v10"],
  templates: ["#7c4a3a", "#ddb3a2", "M4 7.5h12.5V20H4zM7.5 7.5V4H20v12.5h-3.5M4 11.5h12.5"],
  note: ["#7d6000", "#e6c65a", "M5 4h14v10.5L13.5 20H5zM13.5 20v-5.5H19M8.5 8.5h7"],
  form: ["#7a3fb5", "#cfa4f5", "M5 3.5h14v17H5zM8 9l1.2 1.2L11.5 8M14 9.5h2M8 15l1.2 1.2 2.3-2.2M14 15.5h2"],
  vote: ["#127062", "#6fd3c1", "M4.5 11h15v9.5h-15zM8.5 11V3.5h7V11M9 15.5h6"],
  paste: ["#4b5563", "#b6c0cd", "M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5l-3 14"],
  drive: ["#0e6b9a", "#7cc7ee", "M3 6h6.5L12 8.5h9V19H3z"],
  bundle: ["#8a5434", "#e3b08f", "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"],
  bookmarks: ["#a0400f", "#f5a878", "M6.5 4h11v16.5L12 16l-5.5 4.5z"],
  video: ["#c42c39", "#ff9a9f", "M3 5h18v14H3zM10 8.8l5.5 3.2-5.5 3.2z"],
  audio: ["#a92f88", "#f39bda", "M9 18V6l11-2.5V15.5M9 18a2.7 2.7 0 1 1-5.4 0A2.7 2.7 0 0 1 9 18zM20 15.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 0 1 5.4 0z"],
  image: ["#4a7519", "#a9d273", "M4 4.5h16v15H4zM4 16l5-5 4.5 4.5 2.5-2.5 4 4M15.5 8.5h.01"],
  book: ["#93402f", "#f0a593", "M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5zM5 20a1.5 1.5 0 0 0 1.5 1H19v-3M9 7.5h6"],
  caption: ["#0e6f8a", "#74cbe3", "M3 5h18v14H3zM10.5 10.3a2.2 2.2 0 1 0 0 3.4M17.5 10.3a2.2 2.2 0 1 0 0 3.4"],
  studio: ["#8f3a9e", "#e0a3ec", "M6 3.5v7M6 14.5v6M12 3.5v2M12 9.5v11M18 3.5v9M18 16.5v4M4 10.5h4v4H4zM10 5.5h4v4h-4zM16 12.5h4v4h-4z"],
  spaces: ["#3d5a80", "#a3bfe0", "M3 20.5V10l5.5-5 5.5 5v10.5zM14 11.5l2.5-2 4.5 4v7h-7M7 20.5V15h3v5.5"],
  store: ["#2f4fc4", "#a0b3ff", "M5 8h14l1 12.5H4zM8.5 11V7a3.5 3.5 0 0 1 7 0v4"],
  settings: ["#525b66", "#bac3ce", "M3.5 8h8M16.5 8h4M3.5 16h4M12.5 16h8M14 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM10 13.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"],
  nodes: ["#3f6b4f", "#9bcfac", "M4 4.5h16V11H4zM4 13.5h16V20H4zM7.5 7.8h.01M7.5 16.8h.01"],
  wallet: ["#6b5b1e", "#d9c77c", "M4 7.5h16V20H4zM4 7.5l12-4v4M16 13.8h.01"],
  network: ["#3a5fa0", "#a1bdf0", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c4.5 5 4.5 13 0 18M12 3c-4.5 5-4.5 13 0 18"],
};
// THE ICONS every page draws its controls with: lines on a 24 grid, in the text's own colour.
const LINES = {
  // (Linked to the others by a vouch; and from several sides.)
  vouched: "M9 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM15 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  vouchedwide: "M12 3a4.6 4.6 0 1 0 0 9.2A4.6 4.6 0 0 0 12 3zM7.8 10.6a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2zM16.2 10.6a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2z",
  home: "M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z",
  apps: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20.5 20.5L16 16",
  mute: "M8.5 5a6 6 0 0 1 9.5 5c0 2.8.6 4.6 1.2 5.7M6.2 8.5A6 6 0 0 0 6 10c0 5-2 6-2 7h13M10 20a2 2 0 0 0 4 0M4 4l16 16",
  bell: "M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7zM10 20a2 2 0 0 0 4 0",
  at: "M16 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM16 8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  back: "M15 5l-7 7 7 7",
  down: "M6 9l6 6 6-6",
  up: "M6 15l6-6 6 6",
  check: "M5 12.5l4.5 4.5L19 7",
  tasks: "M4 6.5l1.5 1.5L8 5M11 6.5h9M4 12.5l1.5 1.5L8 11M11 12.5h9M4 18.5l1.5 1.5L8 17M11 18.5h9",
  alert: "M12 3.5l9.5 16.5h-19zM12 10v4.5M12 17.2v.3",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  send: "M20.5 3.5L3 10.5l7 3.5 3.5 7zM10 14L20.5 3.5",
  comment: "M4 5h16v11h-9l-5 4v-4H4z",
  clip: "M19.5 11.5L12 19a4.6 4.6 0 0 1-6.5-6.5L13.3 4.7a3.1 3.1 0 0 1 4.4 4.4l-7.7 7.7a1.5 1.5 0 0 1-2.2-2.2L14.5 8",
  lock: "M6 11h12v9.5H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11",
  hash: "M9.5 4l-2 16M16.5 4l-2 16M5 9h15M4 15h15",
  pin: "M8.5 3.5h7l-1 6.5 4 4h-13l4-4zM12 14v6.5",
  undo: "M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3",
  redo: "M16 5l4 4-4 4M20 9H10a5.5 5.5 0 0 0 0 11h3",
  print: "M7 9V3.5h10V9M7 17H4V9h16v8h-3M7 14h10v6.5H7z",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.3a6.5 6.5 0 0 1 3.5 5.7",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c4.5 5 4.5 13 0 18M12 3c-4.5 5-4.5 13 0 18",
  reply: "M9 6l-5 5 5 5M4 11h10a6 6 0 0 1 6 6v1.5",
  smile: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.3 14a4.2 4.2 0 0 0 7.4 0M9 9.5h.01M15 9.5h.01",
  edit: "M4 20l1-4L16 5l3 3L8 19z",
  trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13",
  hide: "M4 4l16 16M9.5 9.7a3.5 3.5 0 0 0 4.8 4.8M6.5 7.3C4.2 9 3 12 3 12s3 6 9 6c1.5 0 2.8-.4 4-1M11 6.05C18 5.5 21 12 21 12s-.7 1.5-2 2.9",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  numbers: "M10 6h10M10 12h10M10 18h10M4 4.5l1.5-1v5M3.8 14.5a1.3 1.3 0 0 1 2.4.8c0 1-2.4 2.2-2.4 3.2h2.6",
  code: "M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5",
  clear: "M6 5h12M12 5l-2 9M4 4l16 16M8 19h6",
  palette: "M12 3.5a8.5 8.5 0 1 0 0 17c1.8 0 2-1.2 1.4-2.2-.8-1.5.2-2.8 1.8-2.8h2.3a3 3 0 0 0 3-3c0-5-3.8-9-8.5-9zM7.5 12h.01M10 7.8h.01M14.5 8h.01",
  queue: "M4 6h16M4 11h16M4 16h9M16 14.5v6l5-3z",
  shuffle: "M3 7h3.5c4.5 0 6.5 10 11 10H21M3 17h3.5c1.6 0 2.8-1.2 3.8-2.8M13.7 9.8C14.7 8.2 15.9 7 17.5 7H21M18 4l3 3-3 3M18 14l3 3-3 3",
  copy: "M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4",
  fullscreen: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  alignleft: "M4 6h16M4 12h10M4 18h13",
  aligncenter: "M4 6h16M7 12h10M5.5 18h13",
  alignright: "M4 6h16M10 12h10M7 18h13",
  sum: "M17.5 7V4.5h-11l6.5 7.5-6.5 7.5h11V17",
  next: "M9 5l7 7-7 7",
  repeat: "M4 12V9.5A2.5 2.5 0 0 1 6.5 7H20M17 4l3 3-3 3M20 12v2.5a2.5 2.5 0 0 1-2.5 2.5H4M7 20l-3-3 3-3",
  play: "M7.5 4.5l12 7.5-12 7.5z",
  pause: "M8 5v14M16 5v14",
  // (A player's: the one before and the one after, ten seconds back and on, from its start again, its sound.)
  prev: "M6 5v14M19 5.5v13L9.5 12z",
  skip: "M18 5v14M5 5.5v13l9.5-6.5z",
  back10: "M12 4.5a8 8 0 1 1-7.6 5.5M12 2L9 4.5 12 7M9.4 10.2v5.6M8.2 11l1.2-.8M13.9 10.2c-1.1 0-1.7 1-1.7 2.8s.6 2.8 1.7 2.8 1.7-1 1.7-2.8-.6-2.8-1.7-2.8z",
  on10: "M12 4.5a8 8 0 1 0 7.6 5.5M12 2l3 2.5L12 7M9.4 10.2v5.6M8.2 11l1.2-.8M13.9 10.2c-1.1 0-1.7 1-1.7 2.8s.6 2.8 1.7 2.8 1.7-1 1.7-2.8-.6-2.8-1.7-2.8z",
  again: "M4.5 12a7.5 7.5 0 1 0 2.4-5.5L4.5 8.8M4.5 4.5v4.3h4.3",
  sound: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11",
  muted: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5",
  exitfull: "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5",
  folder: "M3.5 6h6l2 2.5h9V19h-17z",
  file: "M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5",
  star: "M12 3.8l2.5 5.3 5.7.8-4.1 4 1 5.8-5.1-2.8-5.1 2.8 1-5.8-4.1-4 5.7-.8z",
  arrowup: "M12 19V5M6 11l6-6 6 6",
  arrowdown: "M12 5v14M6 13l6 6 6-6",
  upload: "M12 16V4M7 9l5-5 5 5M4 16v4h16v-4",
  download: "M12 4v12M7 11l5 5 5-5M4 16v4h16v-4",
  quote: "M5 17c2.5-1 4-3 4-6V7H4v5h4M15 17c2.5-1 4-3 4-6V7h-5v5h4",
  tasks: "M4 6l1.5 1.5L8 5M4 13l1.5 1.5L8 12M11.5 6.5H20M11.5 13.5H20M11.5 19.5H20M5 19.5h1.5",
  table: "M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14",
  rule: "M4 12h16M7 6.5h10M7 17.5h10",
  codeblock: "M4 5h16v14H4zM10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  cog: "M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4",
  archive: "M4 5h16v4H4zM5.5 9v10.5h13V9M10 13h4",
  tag: "M4 4h8l8.5 8.5-8 8L4 12zM8 8h.01",
  key: "M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM11 12l8.5-8.5M16 7l3 3",
  bookmark: "M6.5 4h11v16.5L12 16l-5.5 4.5z",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0",
  follow: "M10 11.5a3.7 3.7 0 1 0 0-7.4 3.7 3.7 0 0 0 0 7.4zM3 20a7 7 0 0 1 14 0M18.5 8v6M15.5 11h6",
  shared: "M17 8.5a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4zM7 14.7a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4zM17 20.9a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4zM9.4 10.7l5.2-3.3M9.4 13.3l5.2 3.3",
  inbox: "M4 13l3-8.5h10l3 8.5v6.5H4zM4 13h5a3 3 0 0 0 6 0h5",
  shield: "M12 3.5l7.5 2.8v5.2c0 4.6-3.2 7.7-7.5 9-4.3-1.3-7.5-4.4-7.5-9V6.3z",
  pulse: "M3 12.5h4l3-8 4 15 3-7h4",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5.5M12 7.5v.3",
  flag: "M5.5 21V4M5.5 4.5h12l-2.5 4 2.5 4h-12",
  chart: "M4 20h16M6.5 16.5v-5M12 16.5v-11M17.5 16.5V9",
  out: "M10 4H5v16h5M14.5 8l4 4-4 4M18 12H9.5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
};
// A PERSON's (or a space's) MARK, by what names it: always the same one, of these.
const FACES = ["#5b4bd6", "#1b66c4", "#0b7a75", "#1d7544", "#7d6000", "#9a5200", "#c0400f", "#a8325a", "#7a3fb5", "#3a6173"];

// LIGHT OR DARK: as the system is, or as this person chose (`data-look` on the root: "light" or "dark"; Settings,
// Appearance). What is dark is written once, for both.
const night = (at, vars) => `@media (prefers-color-scheme: dark) { ${at}:not([data-look="light"]) { ${vars} } }\n    ${at}[data-look="dark"] { ${vars} }`;
// WHAT PEOPLE CAN RELY ON (who reads what, what can be lost, what is not promised): the page every short note links to.
const RELY_ON = "https://github.com/craft-ec/craftworks/blob/main/docs/PRIVACY-AND-RELIABILITY.md";

export async function start(ctx) {
  const style = document.createElement("style");
  style.dataset.theme = "craftworks";
  style.textContent = `/* THE CASCADE, in layers (owner 10-06): base (the theme) < apps (pages) < components (shared parts) < templates (a
   chosen look, last). A component's own look beats any page rule by LAYER, not by specificity: a page may place a
   component, never restyle it (the build's style check), and no selector tricks are needed to win. */
@layer base, apps, components, templates;
@layer base {

    :root {
      color-scheme: light dark;
      --cw-font: system-ui, -apple-system, "Segoe UI", sans-serif;
      --cw-font-mono: ui-monospace, "SF Mono", Menlo, monospace;
      --cw-text-sm: .875rem;
      --cw-text-xs: .75rem;
      /* (THE SIZES, with the body's own .9375rem: a name that matters, a section's title, a page's.) */
      --cw-text-lg: 1.125rem;
      --cw-text-xl: 1.25rem;
      --cw-text-2xl: 1.625rem;
      /* What is READ at length (an article, a document's page, a book). */
      --cw-font-read: Charter, "Bitstream Charter", "Iowan Old Style", "Source Serif 4", "Noto Serif", Georgia, serif;

      --cw-bg: #ffffff;
      --cw-fg: #1b1c1f;
      --cw-muted: #5e636b;
      --cw-line: #e1e2e6;
      --cw-surface: #ffffff;
      --cw-hover: #00000010;
      --cw-pressed: #0000001c;
      --cw-scrim: #00000080;
      --cw-chrome-base: #f3f4f5;
      --cw-accent: #2b50d8;
      --cw-accent-fg: #ffffff;
      --cw-selected: #feefc3;
      --cw-on-selected: #202124;
      --cw-danger: #b3261e;
      /* Text on a light, person-chosen colour (a note's): stays dark in both modes. */
      --cw-on-pastel: #202124;

      --cw-space-1: 4px;
      --cw-space-2: 8px;
      --cw-space-3: 12px;
      --cw-space-4: 16px;
      --cw-space-5: 24px;
      --cw-radius-sm: 7px;
      --cw-radius: 12px;
      --cw-radius-pill: 999px;
      --cw-shadow: 0 1px 2px #1b1c1f1f, 0 1px 6px #1b1c1f0f;
      --cw-shadow-lg: 0 10px 34px #1b1c1f33;
    }
    ${night(":root", `
        --cw-bg: #17181b;
        --cw-fg: #e8eaed;
        --cw-muted: #a8adb4;
        --cw-line: #33353b;
        --cw-surface: #1f2125;
        --cw-hover: #ffffff14;
        --cw-pressed: #ffffff24;
        --cw-scrim: #000000a0;
        --cw-chrome-base: #101113;
        --cw-accent: #a0b3ff;
        --cw-accent-fg: #17181b;
        --cw-selected: #41331c;
        --cw-on-selected: #fdd663;
        --cw-danger: #f2b8b5;
        --cw-shadow: 0 1px 3px #00000080;
        --cw-shadow-lg: 0 4px 24px #000000b3;
    `)}
    /* WHAT IS AROUND AN APP takes a little of the app's colour; its SOFT accent marks what is chosen or on. */
    :root { --cw-chrome: color-mix(in srgb, var(--cw-accent) 4%, var(--cw-chrome-base)); --cw-accent-soft: color-mix(in srgb, var(--cw-accent) 13%, var(--cw-bg)); --cw-bg-sunken: var(--cw-chrome); --cw-surface-2: var(--cw-surface); --cw-ok: #1d7544; }
    ${night(":root", "--cw-ok: #77d39d;")}
    html, body { accent-color: var(--cw-accent); background: var(--cw-bg); color: var(--cw-fg); font-family: var(--cw-font); }
    body { font-size: .9375rem; line-height: 1.5; }
    a { color: var(--cw-accent); }
    code, pre { font-family: var(--cw-font-mono); }
    button, input, textarea, select { font: inherit; color: inherit; }
    /* ONE BUTTON LOOK for every page (owner: apps use the theme's parts): a component or a page's special button (a list
       row, a chip, a tool) still sets its own — its layer is above this one. */
    button { border: 1px solid var(--cw-line); background: var(--cw-surface); color: var(--cw-fg); border-radius: var(--cw-radius-sm);
      padding: 5px var(--cw-space-3); cursor: pointer; }
    button:hover:not(:disabled) { background: var(--cw-hover); }
    button.go, button.main, button.primary, button[value="ok"] { background: var(--cw-accent); color: var(--cw-accent-fg); border-color: transparent; }
    /* (Its colour kept under the pointer: the rule above turned it pale, its words unreadable.) */
    button:is(.go, .main, .primary, [value="ok"]):hover:not(:disabled) { background: color-mix(in srgb, var(--cw-accent) 88%, var(--cw-fg)); }
    button.danger { color: var(--cw-danger); }
    button:disabled { opacity: .5; cursor: default; }
    /* What the keyboard is on, the same everywhere (a mouse click shows none). */
    :focus-visible { outline: 2px solid var(--cw-accent); outline-offset: 1px; }
    input:not([type="checkbox"]):not([type="radio"]), textarea, select {
      background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm);
      padding: var(--cw-space-1) var(--cw-space-2);
    }
    dialog { background: var(--cw-surface); color: var(--cw-fg); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); padding: var(--cw-space-4); }
    dialog::backdrop { background: var(--cw-scrim); }
    [hidden] { display: none !important; }
    /* THE SHARED PARTS — every app's, so a page looks the same wherever it is (an app adds only what is its own):
       one heading scale, one page width, one button family, one box. */
    :root { --cw-page: 860px; }
    h1 { font-size: var(--cw-text-2xl); line-height: 1.25; font-weight: 700; letter-spacing: -.015em; margin: 0 0 var(--cw-space-2); }
    h2 { font-size: var(--cw-text-xl); line-height: 1.3; font-weight: 650; letter-spacing: -.01em; margin: 0 0 var(--cw-space-2); }
    h3 { font-size: 1rem; line-height: 1.35; font-weight: 600; margin: 0 0 var(--cw-space-1); }
    .cw-page-w { max-width: var(--cw-page); margin-inline: auto; width: 100%; }
    .cw-box { background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); padding: var(--cw-space-3); }
    .cw-btn { border: 1px solid var(--cw-line); background: none; color: var(--cw-fg); border-radius: var(--cw-radius-sm); padding: 6px var(--cw-space-3);
      font-size: var(--cw-text-sm); font-weight: 600; cursor: pointer; }
    .cw-btn:hover { background: var(--cw-hover); }
    .cw-btn.primary, button.go { background: var(--cw-accent); color: var(--cw-accent-fg); border-color: transparent; }
    /* NUMBERS at a glance , and a TABLE of records: headings, numbers to the right, scrolled when wide. */
    .cw-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: var(--cw-space-3) var(--cw-space-4); margin: 0; }
    .cw-stats > div { display: grid; gap: 1px; align-content: start; }
    .cw-stats dt { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-stats dd { margin: 0; font-size: 1.25rem; font-weight: 600; font-variant-numeric: tabular-nums; }
    .cw-table { overflow-x: auto; }
    .cw-table table { border-collapse: collapse; width: 100%; font-size: var(--cw-text-sm); }
    .cw-table :is(th, td) { text-align: left; padding: 9px 16px 9px 0; border-bottom: 1px solid var(--cw-line); vertical-align: top; white-space: nowrap; }
    .cw-table th { color: var(--cw-muted); font-weight: 600; }
    .cw-table .num { text-align: right; font-variant-numeric: tabular-nums; }
    .cw-table tfoot td { font-weight: 600; border-bottom: 0; }
    .cw-table .ok { color: var(--cw-ok); }
    .cw-table .bad { color: var(--cw-danger); }
    .cw-table :is(.no, .wait, .note) { color: var(--cw-muted); }
    /* A SWITCH (a checkbox that turns one thing on), and a SETTING's line: what it is, a note under it, its control. */
    input.cw-switch { appearance: none; flex: none; width: 38px; height: 22px; margin: 0; padding: 0; border: 0; border-radius: 11px; background: color-mix(in srgb, var(--cw-muted) 55%, var(--cw-bg)); position: relative; cursor: pointer; transition: background .15s; }
    input.cw-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .15s; }
    input.cw-switch:checked { background: var(--cw-accent); }
    input.cw-switch:checked::after { transform: translateX(16px); }
    input.cw-switch:disabled { opacity: .5; cursor: default; }
    .cw-setting { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 2px var(--cw-space-4); padding: 13px 0; border-bottom: 1px solid var(--cw-line); }
    .cw-setting > b { font-weight: 600; }
    .cw-setting > p { grid-column: 1; margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-setting > .to { grid-column: 2; grid-row: 1 / span 2; }
    .cw-setting > .to:is(select) { width: min(300px, 46vw); padding: 8px 10px; }
    .cw-setting > textarea.to { grid-column: 1 / -1; grid-row: auto; width: 100%; box-sizing: border-box; min-height: 84px; margin-top: 8px; padding: 10px 12px; resize: vertical; }
    /* A drawn icon alone, beside others; and a big one, for the one thing a page asks. */
    .cw-btn.icon { border: 0; padding: 8px; line-height: 0; color: var(--cw-muted); }
    .cw-btn.big { padding: 12px var(--cw-space-4); font-weight: 600; }
    .cw-btn.danger { color: var(--cw-danger); }
    .cw-btn.chip { border-radius: var(--cw-radius-pill); padding: 2px 10px; font-size: var(--cw-text-xs); }
    .cw-btn:disabled { opacity: .5; cursor: default; }
    a.cw-btn { box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
    .cw-btn .cw-i { vertical-align: -.2em; }
    /* TOUCH: a control is as tall as a fingertip. */
    @media (pointer: coarse) { .cw-btn:not(.chip) { min-height: 44px; } .cw-back { min-height: 44px; } }
    /* A FLAT button: no border or fill until hovered (a header's, a toolbar's, a row's quiet action) — pressed shows. */
    .cw-flat { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; padding: 2px var(--cw-space-1); border-radius: var(--cw-radius-sm); }
    .cw-flat:hover:not(:disabled) { background: var(--cw-hover); }
    .cw-flat[aria-pressed="true"] { background: var(--cw-pressed); }
    /* THE SHELL, like an app on a phone: the window and the canvas never scroll. The header on top and the footer at
       the bottom stay; between them, each component of the page is a PANEL that scrolls itself. The whole window, edge
       to edge. A page with panes of its own (each scrolling) marks its component .cw-fill: it gets the canvas bare. */
    /* (CLIP, not only hidden: a hidden overflow is still scrolled by a script — a scrollIntoView while a page loaded slid
       the whole app up and clipped the header, owner 10-13. Only the body slot's section scrolls.) */
    html, body { height: 100%; overflow: hidden; overflow: clip; }
    body { box-sizing: border-box; max-width: none; margin: 0; padding: 0; }
    #app { height: 100dvh; overflow: clip; display: grid; grid-template: "head head" auto "side body" minmax(0, 1fr) "foot foot" auto / auto minmax(0, 1fr); }
    #app { background: var(--cw-chrome); }
    #app > .slot-header { grid-area: head; } #app > .slot-footer { grid-area: foot; } #app > .slot-body { grid-area: body; }
    #app > .slot-side { grid-area: side; min-height: 0; overflow: hidden; display: flex; }
    #app > .slot-side > section { margin: 0; display: flex; min-height: 0; position: relative; min-width: 64px; }
    /* On a phone the side (a layout's side slot, when one has any) folds away: the page has the whole width. */
    @media (max-width: 760px) {
      #app { grid-template: "head" auto "body" minmax(0, 1fr) "foot" auto / minmax(0, 1fr); }
      #app > .slot-side { position: fixed; top: var(--cw-bar-now, var(--cw-bar)); bottom: calc(var(--cw-dock-h) + var(--cw-np-h, 0px)); left: 0; z-index: 40; background: var(--cw-chrome); box-shadow: var(--cw-shadow-lg);
        transform: translateX(-110%); transition: transform .18s ease-out; }
      #app > .slot-side.open { transform: none; box-shadow: 0 0 0 100vmax rgb(0 0 0 / .45); }
    }
    /* A side slot's placeholder: its bars only (no room for words). */
    #app > .slot-side > section > .cw-loading.cw-cover { padding: var(--cw-space-2); font-size: 0; }
    #app > .slot-side > section > .cw-loading.cw-cover i { height: 10px; }
    #app > .slot-side > section[aria-busy="true"]::before { content: ""; position: absolute; top: 0; left: 0; right: 0; z-index: 6; height: 2px;
      background: linear-gradient(90deg, transparent, var(--cw-accent), transparent) 0 0 / 40% 100% no-repeat; animation: cw-busy 1.1s ease-in-out infinite; }
    /* The two bars: a fixed height each, their content on the bar's middle line. */
    :root { --cw-bar: 48px; --cw-bar-low: 36px; --cw-ask: 0px; --cw-dock-h: calc(60px + var(--cw-ask)); --cw-gutter: 16px; }
    /* (Freenet's own question about notifications lies over the foot of the page until it is answered: all of ours above it; asked in activity.js) */
    :root.cw-asked { --cw-ask: 68px; }
    @media (max-width: 800px) { :root.cw-asked { --cw-ask: 116px; } } /* (it is half as wide as the window at most: its words on several lines) */
    /* (Two in a bar while a page of another layout takes over — the old one until the new is ready: in one place.) */
    #app > .slot-header, #app > .slot-footer { display: grid; grid-template-columns: minmax(0, 1fr); }
    #app > .slot-header > section, #app > .slot-footer > section { grid-area: 1 / 1; min-width: 0; }
    /* A side panel with nothing in it takes no room. */
    #app > .slot-side:has(.cw-side):not(:has(.cw-side > *)) { display: none; }
    #app > .slot-header > section, #app > .slot-footer > section { margin: 0; }
    #app > .slot-header .bar, #app > .slot-footer p { padding-left: var(--cw-gutter); padding-right: var(--cw-gutter); }
    #app > .slot-body { flex: 1 1 auto; min-height: 0; overflow: hidden; overflow: clip; display: flex; flex-direction: column; }
    /* (The scrollbar's room kept whether it shows or not: a page whose content arrives never shifts sideways — 10-15,
       "why some pages are wobbly? all supposed to be fixed like chat/board".) */
    /* (No padding and no overscroll containment around an app: each fills its area edge to edge, as Chat — owner 10-21.) */
    #app > .slot-body > section { flex: 1 1 auto; min-height: 0; margin: 0; overflow-y: auto; scrollbar-gutter: stable;
      padding: 0; box-sizing: border-box; }
    #app > .slot-body > section { position: relative; }
    /* THE APP, a sheet on the chrome: one line around it, its corner round where a side panel is beside it. */
    #app > .slot-body { background: var(--cw-bg); border-top: 1px solid var(--cw-line); border-bottom: 1px solid var(--cw-line); }
    @media (min-width: 761px) { #app:has(> .slot-side .cw-side > *) > .slot-body { border-left: 1px solid var(--cw-line); border-top-left-radius: var(--cw-radius); } }
    /* A count of what is new (unread): the one badge. */
    .cw-badge { display: inline-block; min-width: 1.4em; padding: 0 .4em; margin-left: .4em; border-radius: 999px; background: var(--cw-accent);
      color: var(--cw-accent-fg); font-size: var(--cw-text-xs); font-weight: 700; line-height: 1.5; text-align: center; vertical-align: middle; }
    /* A panel still working after its first load: a thin moving line along its top. */
    #app > .slot-body > section[aria-busy="true"]::before { content: ""; position: sticky; top: 0; z-index: 6; display: block;
      flex: none; height: 2px; margin-bottom: -2px; background: linear-gradient(90deg, transparent, var(--cw-accent), transparent)
      0 0 / 40% 100% no-repeat; animation: cw-busy 1.1s ease-in-out infinite; }
    @keyframes cw-busy { from { background-position: -40% 0; } to { background-position: 140% 0; } }
    @media (prefers-reduced-motion: reduce) { #app > .slot-body > section[aria-busy="true"]::before { animation: none; background-size: 100% 100%; } }
    .cw-loading.cw-cover { position: absolute; inset: 0; z-index: 5; align-content: start; background: var(--cw-bg);
      padding: var(--cw-space-3) var(--cw-gutter); }
    #app > .slot-body > section.cw-fill { overflow: hidden; scrollbar-gutter: auto; padding: 0; display: flex; flex-direction: column; }
    #app > .slot-body > section.cw-fill > * { flex: 1 1 auto; min-height: 0; }
    #status { position: fixed; left: 50%; bottom: calc(var(--cw-dock-h, 60px) + 12px); translate: -50% 0; margin: 0; box-sizing: border-box; width: max-content; max-width: calc(100vw - 24px);
      padding: 8px 16px; background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: 18px; box-shadow: var(--cw-shadow-lg); font-size: var(--cw-text-sm); }
    #status[hidden] { display: none; }
    .cw-loading { display: grid; gap: var(--cw-space-2); padding: var(--cw-space-3) 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-loading i { display: block; height: .8em; border-radius: var(--cw-radius-sm); background: linear-gradient(90deg,
      var(--cw-hover) 25%, var(--cw-line) 50%, var(--cw-hover) 75%) 0 0 / 200% 100%; animation: cw-shimmer 1.4s linear infinite; }
    .cw-loading i:nth-of-type(2) { width: 80%; } .cw-loading i:nth-of-type(3) { width: 55%; }
    @keyframes cw-shimmer { to { background-position: -200% 0; } }
    @media (prefers-reduced-motion: reduce) { .cw-loading i { animation: none; } }
}`;
  style.textContent += `@layer components {
    /* EMPTY, STILL ARRIVING, FAILED (ctx.view's looks, and a page's own): one look — a quiet line in the middle of
       its place, a failure in the danger colour with its way back under it. */
    .cw-state { display: grid; justify-items: center; gap: var(--cw-space-3); margin: 0; padding: var(--cw-space-5) var(--cw-space-4); text-align: center;
      color: var(--cw-muted); font-size: 1rem; }
    .cw-state p { margin: 0; max-width: 46ch; }
    .cw-wait { display: block; max-width: 60ch; font-size: var(--cw-text-sm); } .cw-wait:empty { display: none; }
    .cw-slow { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-state.failed p { color: var(--cw-danger); }
    .cw-state:has(> .round) { padding-block: 48px; }
    .cw-state > .round { width: 88px; height: 88px; border-radius: 50%; overflow: hidden; }
    /* (Nothing here yet: the button that starts it is in the middle, not by the title too.) */
    .cw-head:has(~ .cw-state > .cw-btn.primary) > .cw-btn.primary, .cw-head:has(~ * .cw-state > .cw-btn.primary) > .cw-btn.primary { display: none; }
    /* A PAGE THAT MAKES something (theme.make): one column, each field under its name, what is done last at the start. */
    .cw-make { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); width: 100%; max-width: 760px; margin: 0; }
    .cw-make > .cw-back { margin-bottom: calc(-1 * var(--cw-space-2)); }
    @media (pointer: coarse) { .cw-make > .cw-back { margin-block: calc(-1 * var(--cw-space-2)) calc(-1 * var(--cw-space-3)); } .cw-field > :is(input:not([type=checkbox], [type=radio]), select) { min-height: 44px; } }
    .cw-field { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; min-width: 0; margin: 0; }
    .cw-field > b { font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-field > small { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-field > :is(input:not([type=checkbox], [type=radio]), select, textarea) { width: 100%; box-sizing: border-box; padding: 9px 12px; }
    .cw-make > .foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2); }
    .cw-make > .foot > .cw-btn { padding: 9px 18px; }
    /* WHO SEES IT, beside the button that makes it: the one look (theme.seen). On a page the two stay in view. */
    .cw-seen { flex: 1 1 200px; max-width: 340px; display: flex; align-items: center; gap: var(--cw-space-2); min-width: 0; font-size: var(--cw-text-sm); font-weight: 600; white-space: nowrap; }
    .cw-seen[hidden] { display: none; }
    .cw-seen > select[name] { flex: 1; width: auto; min-width: 0; min-height: 44px; box-sizing: border-box; padding: 9px 12px; font-size: .9375rem; font-weight: 400; text-overflow: ellipsis; }
    span.cw-seen { flex: none; max-width: none; white-space: normal; }
    .cw-make > .foot:has(.cw-seen) { position: sticky; bottom: 0; z-index: 2; padding: var(--cw-space-3) 0; background: var(--cw-bg); border-top: 1px solid var(--cw-line); }
    dialog .cw-make > .foot:has(.cw-seen) { position: static; background: none; }
    @media (max-width: 560px) { .cw-seen { flex: 1 0 100%; max-width: none; } }
    /* WHO CAN COMMENT, VOTE AND REACT: one quiet line above it (audience.draw). */
    .cw-aud, .cw-aud .in { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); }
    .cw-aud label { display: grid; gap: 6px; font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-aud select[name] { width: 100%; box-sizing: border-box; padding: 9px 12px; font-weight: 400; font-size: .9375rem; }
    .cw-aud[hidden], .cw-aud [hidden] { display: none; }
    .cw-aud details { scroll-margin: var(--cw-space-3) 0 160px; } /* (over the row that stays in view) */
    .cw-aud summary { cursor: pointer; font-size: var(--cw-text-sm); color: var(--cw-muted); }
    .cw-aud summary:hover { color: var(--cw-fg); }
    .cw-aud .in { padding-top: var(--cw-space-3); }
    .cw-aud small { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-make > .said { margin: 0; color: var(--cw-danger); }
    .cw-make > .said:empty { display: none; }
    /* A name's code (#abc123: names are not unique): there, and quieter than the name. */
    .cw-code { color: var(--cw-muted); font-weight: 400; font-size: .85em; }
    /* VOUCHED FOR, beside a name (directory.nameEl): quiet; from several groups, in the accent. */
    .cw-vouched { color: var(--cw-muted); margin-left: .3em; font-size: .9em; line-height: 0; }
    .cw-vouched.wide { color: var(--cw-accent); }
    /* AN ICON (theme.icon): the text's size and colour. AN APP's TILE (theme.appIcon): its own colour, 1em square. */
    .cw-i { width: 1.25em; height: 1.25em; flex: none; vertical-align: -.25em; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
    .cw-app-i { display: inline-grid; place-items: center; flex: none; width: 1em; height: 1em; border-radius: .27em; background: var(--of); color: #fff; line-height: 1; vertical-align: -.15em; }
    .cw-app-i > .cw-i { width: .64em; height: .64em; }
    .cw-app-i.emoji { background: var(--cw-hover); }
    .cw-app-i.emoji > span { font-size: .6em; }
    /* A PERSON's or a space's MARK (theme.face): its first letters on its own colour. */
    .cw-face { display: inline-grid; place-items: center; flex: none; width: 1em; height: 1em; border-radius: 50%; background: var(--of); color: #fff; user-select: none; }
    .cw-face > b { font-size: .38em; font-weight: 650; line-height: 1; letter-spacing: 0; }
    .cw-face.square { border-radius: 28%; }
    /* A PAGE's HEAD (theme.head): what it is, a line under it, and what is done here at its end. */
    .cw-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2) var(--cw-space-4); margin: 0; }
    .cw-head > div { flex: 1 1 12rem; min-width: 0; }
    .cw-head h1 { margin: 0; }
    .cw-titled { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-1) var(--cw-space-3); }
    .cw-status { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px var(--cw-space-2); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-status > b { padding: 2px 10px; border-radius: 999px; background: var(--cw-hover); color: var(--cw-fg); font-weight: 600; white-space: nowrap; }
    .cw-status[data-is="uploading"] > b { background: var(--cw-accent-soft); color: var(--cw-accent); }
    .cw-status[data-is="published"] > b { background: color-mix(in srgb, var(--cw-ok) 12%, transparent); color: var(--cw-ok); }
    .cw-status[data-is="failed"] > b { background: color-mix(in srgb, var(--cw-danger) 12%, transparent); color: var(--cw-danger); }
    .cw-head p { margin: 2px 0 0; color: var(--cw-muted); }
    /* (A phone: the main button beside the title, the others on the line under it.) */
    @media (max-width: 640px) {
      .cw-head > div { flex: 1 1 8rem; }
      .cw-head > .cw-btn:not(.primary), .cw-head > :is(select, form) { order: 3; }
      .cw-head:has(> .cw-btn.primary):has(> .cw-btn:not(.primary), > select)::after { content: ""; order: 2; flex: 1 0 100%; height: 0; margin-top: calc(-1 * var(--cw-space-2)); }
    }
    .cw-back { display: inline-flex; align-items: center; gap: 4px; justify-self: start; padding: 6px 10px 6px 4px; margin-left: -4px; border-radius: var(--cw-radius-sm); color: var(--cw-muted); text-decoration: none; font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-back:hover { background: var(--cw-hover); color: var(--cw-fg); }
    /* NO PICTURE of it (a track, a file, a book without a cover): its app's icon, on a soft ground. */
    /* A PICTURE OF THE OTHER SHAPE than its frame (framed): whole in the middle, over itself, blurred. */
    img.cw-whole.cw-whole.cw-whole { position: relative; object-fit: contain; }
    img.cw-under.cw-under.cw-under { position: absolute; inset: -10%; width: 120%; height: 120%; max-width: none; object-fit: cover; filter: blur(18px) brightness(.7); }
    .cw-blank { display: grid; place-items: center; width: 100%; height: 100%; background: var(--cw-accent-soft); color: var(--cw-accent); font-size: 2.4rem; }
    /* A LIST's ROW: what it is (an icon, a picture, a face), its name over a quiet line, what is done at its end. */
    .cw-rows { list-style: none; margin: 0; padding: 0; display: grid; }
    .cw-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: var(--cw-space-3); padding: 10px var(--cw-space-2); border-bottom: var(--cw-row-line, 1px solid var(--cw-line)); color: inherit; text-decoration: none; border-radius: 0; }
    a.cw-row:hover, .cw-row.go:hover { background: var(--cw-hover); }
    .cw-row > .pic { width: 44px; height: 44px; border-radius: var(--cw-radius-sm); overflow: hidden; display: grid; place-items: center; background: var(--cw-accent-soft); color: var(--cw-accent); font-size: 1.15rem; }
    .cw-row > .pic img { width: 100%; height: 100%; object-fit: cover; }
    .cw-row > .n { min-width: 0; display: grid; gap: 1px; grid-column: 2; }
    .cw-row > .n > b { font-weight: 600; overflow-wrap: anywhere; }
    .cw-row > .n > span { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
    .cw-row > .end { grid-column: 3; display: flex; align-items: center; gap: var(--cw-space-1); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-ask { position: fixed; z-index: 95; width: 300px; background: var(--cw-surface); color: var(--cw-fg); border: 1px solid var(--cw-line);
      border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); padding: var(--cw-space-3); display: grid; gap: var(--cw-space-2); }
    .cw-ask p { margin: 0; }
    .cw-ask .row { display: flex; gap: var(--cw-space-2); justify-content: flex-end; }
    .cw-ask > .cw-seen { flex: none; }
    /* A SYSTEM SHEET over an app (an item's editions): the host's, centred. */
    .cw-sheet { width: min(560px, calc(100vw - 32px)); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface);
      color: var(--cw-fg); padding: var(--cw-space-3); display: grid; gap: var(--cw-space-2); }
    .cw-sheet::backdrop { background: var(--cw-scrim); }
    :root[data-look="light"] { color-scheme: light; }
    :root[data-look="dark"] { color-scheme: dark; }
  }`;
  // Each app's accent, light and dark (`data-app` on the root: below).
  style.textContent += `@layer base { ${Object.entries(APPS).map(([a, [l]]) => `:root[data-app="${a}"] { --cw-accent: ${l}; }`).join("\n")}
    ${Object.entries(APPS).map(([a, [, d]]) => night(`:root[data-app="${a}"]`, `--cw-accent: ${d};`)).join("\n")} }`;
  document.head.append(style);
  // THE APP ON SCREEN names itself on the root (its accent); Home and what is not an app's: the site's own.
  const mark = () => {
    const a = String(ctx?.route ?? "").replace(/^\//, "").split("/")[0];
    if (APPS[a]) document.documentElement.dataset.app = a;
    else delete document.documentElement.dataset.app;
  };
  mark();
  addEventListener("craftworks:route", mark);
  const svg = d => {
    const NS = "http://www.w3.org/2000/svg";
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("class", "cw-i");
    s.setAttribute("aria-hidden", "true");
    s.append(Object.assign(document.createElementNS(NS, "path")));
    s.firstChild.setAttribute("d", d);
    return s;
  };
  // AN ICON by its name (`LINES`), or an app's own lines by its route.
  const has = name => !!(LINES[name] ?? APPS[name]);
  const icon = name => svg(LINES[name] ?? APPS[name]?.[2] ?? "");
  // AN APP's TILE: `app` as the manifest has it (one not drawn here shows its emoji). Its size:
  // `px`, else the text's. (What is no app, a group of them: `pic`, a name `icon` knows, in the site's own colour.)
  const appIcon = (app, px = null) => {
    const own = APPS[String(app?.route ?? "").replace(/^\//, "")] ?? (has(app?.pic) && [APPS.store[0], null, LINES[app.pic] ?? APPS[app.pic][2]]);
    const t = h("span", { className: `cw-app-i${own ? "" : " emoji"}`, ariaHidden: "true" }, own ? svg(own[2]) : h("span", { textContent: app?.icon ?? "▫️" }));
    if (own) t.style.setProperty("--of", own[0]);
    if (px) t.style.fontSize = `${px}px`;
    return t;
  };
  // A MARK for a person or a space: their name's first letters, on a colour of its own (`seed`: what never changes — an id).
  const face = (name, seed = name, { size = 36, square = false } = {}) => {
    const words = String(name ?? "").replace(/#[^#\s]+$/, "").trim().split(/\s+/).filter(Boolean);
    const f = h("span", { className: `cw-face${square ? " square" : ""}`, ariaHidden: "true" }, h("b", { textContent: (words.length > 1 ? words.slice(0, 2).map(w => [...w][0]).join("") : [...(words[0] ?? "?")].slice(0, square ? 2 : 1).join("")).toUpperCase() }));
    let n = 0;
    for (const c of String(seed ?? "")) n = (n * 31 + c.codePointAt(0)) >>> 0;
    f.style.fontSize = `${size}px`;
    f.style.setProperty("--of", FACES[n % FACES.length]);
    return f;
  };
  // NO PICTURE of it: its app's icon (`name`: a route, or one of LINES).
  const blank = name => h("span", { className: "cw-blank", ariaHidden: "true" }, icon(name));
  // A LIST's ROW (`cw-row`, in a `cw-rows` list): `pic` (an element), its name, a line under it, what is at its end;
  // `href`: the whole row opens it.
  const row = ({ pic = null, name, sub = null, end = [], href = null }) =>
    h(href ? "a" : "div", { className: "cw-row", ...(href ? { href } : {}) }, pic ? h("span", { className: "pic" }, pic) : null, h("span", { className: "n" }, h("b", {}, name), sub ? h("span", {}, ...[sub].flat()) : null), end.length ? h("span", { className: "end" }, ...end) : null);
  // NUMBERS at a glance: `[name, value]` each. A TABLE of records: `head` its columns (`[name, class?]`), `rows` of cells
  // (`cell`), `foot` its last line.
  const stats = pairs => h("dl", { className: "cw-stats" }, ...pairs.map(([name, value]) => h("div", {}, h("dt", { textContent: name }), h("dd", {}, value))));
  const table = (head, rows, foot = null) =>
    h("div", { className: "cw-table" }, h("table", {}, h("thead", {}, h("tr", {}, ...head.map(([t, cls]) => h("th", { textContent: t, className: cls ?? "" })))), h("tbody", {}, ...(rows.length ? rows.map(r => h("tr", {}, ...r)) : [h("tr", {}, h("td", { colSpan: head.length, className: "note", textContent: "None" }))])), foot ? h("tfoot", {}, h("tr", {}, ...foot)) : null));
  // ONE SETTING's line: its name, a note under it, its control (`to`: an element).
  const setting = (name, note, to) => (to.classList.add("to"), h("label", { className: "cw-setting" }, h("b", {}, name), note ? h("p", { textContent: note }) : null, to));
  // THE WAY BACK from a page inside an app: where to, by its name.
  const back = (href, name) => h("a", { className: "cw-back", href }, icon("back"), name);
  // WHETHER A THING IS PUBLISHED, in the same words wherever it is said, and who sees it, or will (`who`: "Everyone", "Your
  // friends", as `audience`'s choices are named; null: not said).
  const STATUS = { draft: "Draft, not published yet", uploading: "Uploading", failed: "Not published", published: "Published" };
  function status(is, who = null) {
    const them = who?.replace(/ \(.*\)$/, "").replace(/^This space's members$/, "Members").replace(/^(.+) only$/, "Only $1");
    const sees = them && (is !== "published" ? `${them} will see it` : `${them} ${them === "Everyone" ? "sees" : "see"} it`);
    const s = h("span", { className: "cw-status" }, h("b", { textContent: STATUS[is] }), sees ? h("span", { textContent: sees }) : null);
    s.dataset.is = is;
    return s;
  }
  // A PAGE's HEAD: its title, beside it whether it is published (`status`), a line under it (`sub`), and its actions
  // (`acts`: elements).
  const head = (title, { sub = null, acts = [], status = null } = {}) => h("header", { className: "cw-head" }, h("div", {}, status ? h("div", { className: "cw-titled" }, h("h1", { textContent: title }), status) : h("h1", { textContent: title }), sub ? h("p", { textContent: sub }) : null), ...acts);
  // A FIELD: its name over it, always there to read (a hint inside it is gone once something is written), a note under it.
  // `input`: the control, or a part holding several (then the part has the name, not a label's one control).
  const field = (name, input, note = null) => {
    const one = input.matches("input, select, textarea");
    const f = h(one ? "label" : "div", { className: "cw-field" }, h("b", { textContent: name }), input, note ? h("small", { textContent: note }) : null);
    if (!one) (f.ariaLabel = name), f.setAttribute("role", "group");
    return f;
  };
  // A PAGE THAT MAKES something, or changes it — the one layout, whatever is made: the way `back` ([href, name]), its
  // head, its `parts` in this order (its title, its content, what else it has), then WHO SEES IT (`who`: the audience's
  // picker: its choice beside the button, who may comment and vote folded above), the button that does it (`go`) and Cancel (`cancel`: where to, or what to do), and what went wrong (`said`). `submit`: Enter or the button.
  const make = ({ back: to = null, title = null, sub = null, parts = [], who = null, go, cancel = null, said = null, submit = null }) => {
    const f = h("form", { className: "cw-make" }, to ? back(...to) : null, title ? head(title, { sub }) : null, ...parts, who?.more,
      h("div", { className: "foot" }, who?.seen, go, !cancel ? null : typeof cancel === "string" ? h("a", { className: "cw-btn", href: cancel, textContent: "Cancel" }) : h("button", { type: "button", className: "cw-btn", textContent: "Cancel", onclick: () => cancel() })), said);
    if (submit) f.onsubmit = e => (e.preventDefault(), submit(e));
    return f;
  };
  // WHO SEES IT, chosen (`by`: its select) or said (`by`: words, where there is nothing to choose) — beside the button that
  // makes the item, in every app (owner 12-29).
  const seen = by => (typeof by === "string" ? h("span", { className: "cw-seen", textContent: `Who sees it: ${by}` }) : h("label", { className: "cw-seen" }, "Who sees it", by));
  // ITS BUTTON's WORD, from who sees it (`who`: the audience's picker): "Publish" where others will, "Save" where only
  // you do. Gives the words `action` says while it runs, as they are then.
  const publishes = (btn, who) => {
    const others = () => (who ? who.value() !== "private" : true);
    const say = () => (btn.textContent = others() ? "Publish" : "Save");
    who?.sel?.addEventListener("change", say);
    say();
    return () => (others() ? { busy: "Publishing…", done: "Published ✓" } : { busy: "Saving…", done: "Saved ✓" });
  };
  // A DOWNLOAD, IN ITS LINE: what is asked for, how much of it is here, and why it waits. Gives the `onProgress` of `files.get`.
  //   const blob = await files.get(ref, { onProgress: theme.getting(note, "the picture") })      // `live()`: still this one's line
  const gotOf = (what, e) => (e?.done ? `Getting ${what} from your node: ${size(e.done)} of ${size(Math.max(e.size, e.done))}` : `Asking your node for ${what}`);
  function getting(note, what, live = () => true) {
    const said = document.createTextNode(gotOf(what));
    note.replaceChildren(said, waitLine());
    return e => live() && (note.contains(said) ? (said.data = gotOf(what, e)) : 0);
  }
  // THE SAME of a file being SENT (`files.put`'s and a maker's `onProgress`): its step, and how much of it is stored.
  //   drive.upload(file, { onProgress: theme.sending(note) })
  const sendOf = e => {
    const pct = `${Math.round(100 * (e?.p ?? (e?.size ? e.done / e.size : 0)))}%`;
    if (!e) return "Asking your node where it is to be kept";
    if (e.phase === "reading") return e.done < e.size ? `Checking the file: ${size(e.done)} of ${size(e.size)}` : "Checked. Asking your node what it has of it already";
    const held = e.slow === "refused" ? "Your node does not take more yet. Tried again until it does" : "";
    return [e.step ?? (!e.done ? "Sending it to your node" : ""), sentOf(e.done, e.size), pct, held].filter(Boolean).join(" · ");
  };
  function sending(note, name = "") {
    const said = document.createTextNode("");
    const say = e => void (note.contains(said) && (said.data = `${name && `${name}: `}${sendOf(e)}`));
    note.replaceChildren(said, waitLine());
    say();
    return say;
  }
  // (The bare words of `ctx.view`, whose file changes with a new loader alone: what they mean, said.)
  const MEANT = { "Loading…": "Loading this from your node…", "Still arriving…": "Still arriving: your node has not sent all of this yet. It is asked again by itself." };
  // LOADING: what stands in place of something still on its way — a label and three shimmering lines. The one
  // placeholder: the loader's for a component, a component's for its own parts (a list, a room). `label` may change.
  // WHAT A WAIT WAITS FOR (`steps`: once a second, in the page and in every app's frame), in one line, the same everywhere
  // (onlyabrak, 2027-01-02: "State exactly what are the steps it is doing for all progress and process").
  //   theme.waiting(since)     // the words now for a wait begun at `since` (performance.now()), or null: nothing known
  //   theme.waitLine(since)    // the line itself: empty for WAIT_MS, then kept as it is now while it is on the page
  // Its order: the node that does not answer (nothing else goes on then); the step of a save begun since; a part of the app
  // still arriving; what the node was asked for. Only what is so: nothing known, nothing said.
  const WAIT_MS = 3000;
  let told = null;
  globalThis.addEventListener?.("craftworks:steps", e => (told = { ...e.detail, heard: performance.now() }));
  const secs = ms => (ms < 120000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60000)} min`);
  const nodeSays = ({ s, ms, tries }, more) =>
    s === "lost" ? `The connection to your Freenet node is closed. Opening it again: ${secs(ms + more)}${tries > 1 ? `, try ${tries}` : ""}. This goes on by itself once it is open. If it stays like this, check that Freenet is running.`
    : s === "silent" ? `Your Freenet node has not answered for ${secs(ms + more)}. This goes on by itself when it does.`
    : null;
  // (The node that does not answer, alone: for who says its own step beside it. Null: it does.)
  // (Edge puts a tab out of view to sleep after a quarter of an hour: said where something long is sent, before it happens. Else "".)
  const sleeps = /Edg\//.test(globalThis.navigator?.userAgent ?? "") ? " Edge puts a tab in the background to sleep after a while, and this then waits until you open the tab again. To keep it going, add this site in Edge's settings under System and performance, “Always keep these sites active”." : "";
  const nodeDown = () => told && nodeSays(told.node, performance.now() - told.heard);
  function waiting(since = 0) {
    if (!told) return null;
    const more = performance.now() - told.heard;
    const node = nodeDown();
    if (node) return node;
    if (more > 5000) return null; // (not told lately: it says nothing of now)
    const mine = list => list.filter(x => performance.now() - x.ago - more >= since - 500);
    const save = mine(told.saves).at(-1);
    if (save) return `${save.step} (${secs(save.stepAgo + more)})`;
    const part = told.parts.find(p => p.ago > WAIT_MS);
    if (part) return `Getting ${part.what} from your node: ${part.got} of ${part.of} ${part.of === 1 ? "piece" : "pieces"} (${secs(part.ago + more)})`;
    const asks = mine(told.asks);
    const [ask, ...rest] = asks.filter(x => x.what);
    if (!ask) return asks.length ? `Waiting for your node to answer (${secs(asks[0].ago + more)})` : null;
    return `Waiting for your node ${ask.what.startsWith("to ") ? ask.what : `to send ${ask.what}`} (${secs(ask.ago + more)})${rest.length ? `, and ${rest.length} other thing${rest.length === 1 ? "" : "s"}` : ""}`;
  }
  function waitLine(since = performance.now(), tag = "span") {
    const line = h(tag, { className: "cw-wait" });
    // (Read out by what it stands in when that changes, never at each second of it.)
    line.setAttribute("aria-live", "off");
    const say = () => {
      const t = performance.now() - since < WAIT_MS ? "" : (waiting(since) ?? "");
      if (line.textContent !== t) line.textContent = t;
    };
    globalThis.app?.every(line, 1000, say);
    return line;
  }
  function loading(label, lines = 3) {
    const box = document.createElement("div");
    box.className = "cw-loading";
    box.setAttribute("role", "status");
    box.setAttribute("aria-busy", "true");
    const said = document.createElement("span");
    said.textContent = MEANT[label] ?? label;
    box.append(said, waitLine(), ...Array.from({ length: lines }, () => document.createElement("i")));
    box.say = text => (said.textContent = text);
    return box;
  }
  // AN ACTION's button (owner 10-07: a mail sent 7 times — no sign it was sending): `action(button, run, words)` gives
  // the one way every action runs — the button LOCKED at once and saying so ("Sending…", then the seconds from 3 s),
  // a second press while it runs joining the first (never a second send), "Sent ✓" a moment when done, the button back
  // on a failure (its error the caller's to say, from the promise).
  //   const send = theme.action(btn, () => mail.send(…), { busy: "Sending…", done: "Sent ✓" });  await send();
  // STILL NOT ANSWERED after SLOW_S: why, in a line under the button's row (12-27: a node that stopped answering showed only
  // the seconds going up, as if stuck — and what was asked arrived once it answered). Said while it waits, gone with it.
  // (From WAIT_MS on with the step it is at, where that is known: `waiting`. A button in no row has it as its title.)
  const SLOW_S = 10;
  const SLOW = "This finishes by itself: keep this window open.";
  function slowLine(btn) {
    const row = btn.textContent.trim() && btn.closest(".row, .tools, .foot");
    const line = row && h("p", { className: "cw-slow" });
    line?.setAttribute("role", "status");
    const title = btn.title;
    return {
      say(since, s, at) {
        const step = (at && (nodeDown() || `${at.what} (${secs(performance.now() - at.since)})`)) || waiting(since) || (s >= SLOW_S ? "Waiting for your node to answer." : null);
        if (!step) return;
        const text = `${step}${s >= SLOW_S && !/by itself/.test(step) ? `${/[.]$/.test(step) ? "" : "."} ${SLOW}` : ""}`;
        if (!line) return void (btn.title = text);
        if (line.textContent !== text) line.textContent = text;
        if (!line.isConnected) row.after(line), setTimeout(() => line.setAttribute("aria-live", "off"), 1500); // (read out once, not at each second)
      },
      over: () => (line ? line.remove() : (btn.title = title)),
    };
  }
  // (`words`: these, or what gives them when it is pressed — `publishes`.)
  // (`theme.step(btn, "Getting its pictures")`, while it runs: the step it is at, said in the line under it.)
  const atStep = new WeakMap();
  const step = (btn, what) => void (atStep.get(btn)?.what !== what && atStep.set(btn, { what, since: performance.now() }));
  function action(btn, run, words = {}) {
    let inFlight = null;
    return (...args) => {
      if (inFlight) return inFlight;
      const { busy = "Working…", done = "Done ✓" } = typeof words === "function" ? words() : words;
      const label = btn.textContent;
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
      btn.textContent = busy;
      const t0 = performance.now();
      const slow = slowLine(btn);
      const tick = globalThis.app.every(btn, 1000, () => {
        const s = Math.round((performance.now() - t0) / 1000);
        if (s >= 3) btn.textContent = `${busy.replace(/…$/, "")}… ${s} s`;
        if (s * 1000 >= WAIT_MS) slow.say(t0, s, atStep.get(btn));
      });
      inFlight = Promise.resolve()
        .then(() => run(...args))
        .then(
          v => {
            btn.textContent = done;
            setTimeout(() => btn.isConnected && ((btn.textContent = label), (btn.disabled = false)), 1500);
            return v;
          },
          e => {
            btn.textContent = label;
            btn.disabled = false;
            throw e;
          },
        )
        .finally(() => {
          tick();
          slow.over();
          atStep.delete(btn);
          btn.removeAttribute("aria-busy");
          inFlight = null;
        });
      return inFlight;
    };
  }
  // ASK, by the control (FOUNDATION §3): `await ask(anchor, { text, value?, ok? })` — a small panel next to `anchor`
  // with `text`, an input where `value` is given (a string: its start), OK and Cancel: the input's text (or true) on
  // OK or Enter, null on Cancel, Escape or a click outside. The one way a page asks or confirms — never the browser's
  // prompt / confirm / alert (an app's frame has none: a dialog an app could fill with anything).
  let asking = null;
  // (`who`: the audience's picker, for what is made by its name alone: over the buttons.)
  function ask(anchor, { text, value = null, ok = "OK", only = false, who = null } = {}) {
    asking?.(null);
    return new Promise(done => {
      const box = Object.assign(document.createElement("form"), { className: "cw-ask" });
      const input = value == null ? null : Object.assign(document.createElement("input"), { value, className: "field" });
      const yes = Object.assign(document.createElement("button"), { type: "submit", className: "cw-btn primary", textContent: ok });
      const no = Object.assign(document.createElement("button"), { type: "button", className: "cw-btn", textContent: "Cancel" });
      const row = Object.assign(document.createElement("div"), { className: "row" });
      row.append(...(only ? [] : [no]), yes); // (`only`: something to read, nothing to turn down)
      box.append(Object.assign(document.createElement("p"), { textContent: text }), ...(input ? [input] : []), ...(who ? [who.more, who.seen].filter(Boolean) : []), row);
      const at = anchor?.getBoundingClientRect?.() ?? { left: innerWidth / 2 - 150, bottom: innerHeight / 3 };
      box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - 316))}px`;
      box.style.top = `${Math.max(8, Math.min(at.bottom + 6, innerHeight - 160))}px`;
      const outside = e => !box.contains(e.target) && !e.target.closest?.("dialog.cw-pick") && finish(null); // (that one: people chosen for `who`)
      const finish = v => {
        asking = null;
        box.remove();
        removeEventListener("pointerdown", outside, true);
        done(v);
      };
      asking = finish;
      box.onsubmit = e => (e.preventDefault(), finish(input ? input.value : true));
      no.onclick = () => finish(null);
      box.onkeydown = e => void (e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), finish(null))); // (never `false` back: that stops the key, so nothing could be typed)
      // (Over the window it was asked in: the page under an open dialog answers nothing.)
      (anchor?.closest?.("dialog[open]") ?? document.body).append(box);
      box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8))}px`;
      addEventListener("pointerdown", outside, true);
      (input ?? yes).focus();
    });
  }
  // A COPY to the clipboard, the one way: selected and copied as Ctrl+C does — the node shell's frame has no
  // clipboard-write permission, where `writeText` is refused —, else the clipboard's own door.
  async function copy(text) {
    const from = document.activeElement;
    const t = Object.assign(document.createElement("textarea"), { value: String(text), readOnly: true });
    t.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    (from?.closest?.("dialog[open]") ?? document.body).append(t);
    t.select();
    const done = document.execCommand("copy");
    t.remove();
    from?.focus?.({ preventScroll: true });
    if (!done) await navigator.clipboard.writeText(String(text));
  }
  // A FILE for the person to keep, the one way (`ctx.save`; an app's frame has no downloads of its own: the host's). Its
  // name as every system takes it.
  function save(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: String(name).replace(/[\s\u0000-\u001f\u007f\\/:*?"<>|]+/g, " ").replace(/^[\s.]+/, "").trim().slice(-120) || "file" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // PRINTED, the one way (`ctx.print`; a frame may not print: the host does): plain HTML with its own look, on a page of its
  // own that runs nothing but the call to print and reaches nothing, whoever wrote what is in it.
  function print(title, html, css = "") {
    const once = crypto.randomUUID();
    const end = String(css).replace(/<\//g, "");
    const f = h("iframe", { title: "Printing", ariaHidden: "true", tabIndex: -1 });
    f.sandbox = "allow-scripts allow-modals";
    f.style.cssText = "position:fixed;left:-10000px;top:0;width:960px;height:540px;border:0";
    f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'nonce-${once}'"><title>${String(title).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</title><style>html, body { margin: 0; background: #fff; color: #000; } ${end}</style></head><body>${html}<script nonce="${once}">addEventListener("afterprint", () => parent.postMessage("${once}", "*")); addEventListener("load", () => print());</script></body></html>`;
    const over = e => e.source === f.contentWindow && e.data === once && done();
    const done = () => (removeEventListener("message", over), clearTimeout(late), f.remove());
    const late = setTimeout(done, 600000); // (a browser that never says it is over)
    addEventListener("message", over);
    document.body.append(f);
  }
  // …and its link, put after a short note about what can be lost. (A frame opens no window: the host opens this one.)
  const relyOn = () =>
    h("a", { textContent: "Privacy and reliability", title: RELY_ON, ...(ctx.system ? { href: "#", onclick: e => (e.preventDefault(), ctx.background("the page on privacy and reliability", ctx.system("rely-on"))) } : { href: RELY_ON, target: "_blank", rel: "noopener" }) });
  // AN ELEMENT (every package's): `tag` with `props` set on it, then `kids` appended — nested lists flattened; nothing,
  // false and "" left out.
  // WHAT SOMEONE ELSE WROTE names a picture, an address or a colour only as these let through (`h` asks them for every
  // element it makes; code that sets one by itself asks them too): a picture is in the page or made by it, never fetched
  // from elsewhere; an address opens a page, a mail or a file; a colour is a colour alone.
  const pictureOf = src => (/^(data:image\/|blob:)/i.test(src ?? "") ? String(src) : null);
  const ADDRESS = new Set(["http:", "https:", "mailto:", "blob:", "person:"]);
  const addressOf = href => {
    if (/^[#/]/.test(href)) return href;
    try {
      return ADDRESS.has(new URL(href, "https://page.invalid/").protocol) ? href : "#";
    } catch {
      return "#";
    }
  };
  const colourOf = c => (typeof c === "string" && /^(#[0-9a-f]{3,8}|[a-z]{3,24}|var\(--[a-z0-9-]{1,40}\)|(rgb|hsl)a?\([\d\s.,%/]{1,40}\))$/i.test(c) ? c : "");
  const h = (tag, props = {}, ...kids) => {
    if (tag === "img" && "src" in props) props = { ...props, src: pictureOf(props.src) ?? "" };
    if (tag === "a" && props.href != null) props = { ...props, href: addressOf(String(props.href)) };
    if ("poster" in props) props = { ...props, poster: pictureOf(props.poster) ?? "" };
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids.flat(Infinity).filter(k => k != null && k !== false && k !== ""));
    return e;
  };
  // A TIME as people read it, ONE wording everywhere (empty when none): how long ago within a week, then its date (its
  // year only when another); `at`: with its hour (a message's, a mail's). Whole, on hover: `time`, its element.
  const dayOf = d => d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
  const when = t => {
    if (!t) return "";
    const s = (Date.now() - t) / 1000;
    if (s < 0 || s >= 7 * 86400) return dayOf(new Date(t));
    if (s < 60) return "just now";
    const [n, u] = s >= 86400 ? [86400, "day"] : s >= 3600 ? [3600, "hour"] : [60, "minute"];
    return `${Math.floor(s / n)} ${u}${Math.floor(s / n) > 1 ? "s" : ""} ago`;
  };
  const at = t => {
    if (!t) return "";
    const d = new Date(t);
    const hour = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return d.toDateString() === new Date().toDateString() ? hour : `${dayOf(d)}, ${hour}`;
  };
  const time = (t, say = when) => h("time", { textContent: say(t), title: t ? new Date(t).toLocaleString() : "" });
  // A SHOWN NAME (`name#abc123`) as its parts: the name, its code quieter.
  const named = shown => {
    const [, name, code] = /^(.+)(#[^#\s]+)$/s.exec(String(shown ?? "")) ?? [null, String(shown ?? ""), ""];
    return [name, ...(code ? [h("span", { className: "cw-code", textContent: code })] : [])];
  };
  // NOTHING THERE, or it FAILED: the one look (`cw-state`) — words, and what can be done about it. A whole PAGE with
  // nothing on it yet: with its picture too (`icon`: a route, or one of LINES).
  // A FILM's PICTURE in a frame wider than high, or higher than wide (`tall`): it fills it. One of the other shape (an upright
  // film in a row of wide ones) stands whole in the middle, never cut to a strip of itself. The frame: `position: relative`.
  const framed = (src, { tall = false, ...more } = {}) => {
    const img = h("img", { alt: "", ...more, src });
    img.addEventListener("load", () => {
      const [w, hh] = [img.naturalWidth, img.naturalHeight];
      if (w === hh || hh > w === tall || img.classList.contains("cw-whole")) return;
      img.before(h("img", { className: "cw-under", src, alt: "" }));
      img.classList.add("cw-whole");
    });
    return img;
  };
  const state = (text, { failed = false, act = null, icon: pic = null } = {}) => h("div", { className: `cw-state${failed ? " failed" : ""}`, role: failed ? "alert" : "status" }, pic ? h("span", { className: "round" }, blank(pic)) : null, h("p", { textContent: MEANT[text] ?? text }), /…$/.test(text) ? waitLine() : null, act);
  const size = n => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
  // HOW MUCH OF A FILE IS SENT: "350.0 MB of 1.20 GB" ("" where nothing is sent yet or nobody says how large it is).
  const sentOf = (done, of) => (of > 0 ? `${size(Math.min(done || 0, of))} of ${size(of)}` : "");
  const cell = (t, cls) => Object.assign(document.createElement("td"), { textContent: t ?? "—", className: cls ?? "" });
  return { h, pictureOf, addressOf, colourOf, icon, has, copy, appIcon, face, blank, framed, row, stats, table, setting, back, head, status, field, make, seen, publishes, dayOf, when, at, time, named, state, size, sentOf, cell, loading, gotOf, getting, sending, waiting, sleeps, nodeDown, waitLine, action, step, ask, save, print, RELY_ON, relyOn };
}
