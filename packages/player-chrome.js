// PLAYER CHROME, a component: a video's controls ON the picture, and an audio's on its cover — play/pause, the TIMELINE (what is buffered, what is
// played, a frame from the scrub strip where the pointer or finger is; a click or a drag seeks), ten seconds back and on, the
// time, the QUALITY playing now (its button SAYS it — "1080p", "Auto 720p" — and is where it is changed), the speed, CAPTIONS
// (their words over the picture, above the controls while those show; which language, their size), sound and full screen; a wait and a
// failure said on the picture itself, with the way back. Shown while paused; while playing, hidden 3 s after the last touch,
// and back on any touch, tap or key (nothing is hover-only).
//
// A SMALL PICTURE (a phone's, a post's) has play and the ten seconds in its middle, and what is chosen at its top; so has any
// picture that is touched: there a tap shows or hides the controls, and two on a side go ten seconds that way.
// KEYS: space or k, ← → 5 s, j l 10 s, ↑ ↓ the volume, 0 to 9 a tenth each, Home, End, m, c, f, Escape.
//
//   const chrome = await ctx.require("player-chrome");
//   const c = chrome.attach(stage, video)      // stage: the element around the <video> (it goes full screen)
//   chrome.attach(stage, audio, { cover })    // an AUDIO: the same controls on its cover (the element a click plays or
//                                              // pauses), always shown; no full screen, no captions menu; its quality under
//                                              // the line, where it has one (`quality`, `choose`: `now-playing`'s)
//   c.strip({ url, w, h, n, cols, every })     // the frames sprite, once read
//   c.levels([{ name, height, note }], pick, chosen)   // the renditions (`video-player`'s onLevels); pick(i | "data" | null)
//   c.level(i)                                 // the one read now (`video-player`'s onLevel); what is SAID is the picture's own height
//   c.note(text)                               // "Loading…" (a turning ring), or why it does not play, with Try again
//   c.retry(fn)                                // …what that does
//   c.words(node | null)                       // the caption said now, over the picture
//   c.captions({ name, tracks: [{ id, name, note }], id, on, size, pick(id | null), resize(n), manage })
//                                              // what the CC menu offers (`media-view` keeps the choice)
//   chrome.icon(name)                          // the controls' icons (play, pause, prev, next, sound…), for a player around it
const CSS = `@layer components {

    /* ONE SHAPE, the video's own (--cw-pc-w / --cw-pc-h), never taller than 70% of the screen (--cw-pc-tall): the box never resizes
       as renditions change; the picture fits inside it. Its colour (--cw-pc-on): the app's own, light enough on a picture. */
    .cw-pc { --cw-pc-on: color-mix(in srgb, var(--cw-accent) 62%, #fff); position: relative; width: 100%; aspect-ratio: var(--cw-pc-w, 16) / var(--cw-pc-h, 9); max-height: var(--cw-pc-tall, 70vh);
      max-width: calc(var(--cw-pc-tall, 70vh) * var(--cw-pc-w, 16) / var(--cw-pc-h, 9)); margin-inline: auto; background: #000; border-radius: var(--cw-radius, 8px);
      overflow: hidden; user-select: none; -webkit-tap-highlight-color: transparent; }
    .cw-pc.cw-pc > video { position: absolute; inset: 0; display: block; width: 100%; height: 100%; max-height: none; object-fit: contain; background: #000; border-radius: 0; }
    .cw-pc:fullscreen { max-width: none; max-height: none; aspect-ratio: auto; width: 100%; height: 100%; border-radius: 0; }
    .cw-pc:focus-visible { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
    .cw-pc [hidden] { display: none; }
    .cw-pc :is(.cw-pc-bar, .cw-pc-top, .cw-pc-mid) { color: #fff; font: var(--cw-text-sm)/1.2 var(--cw-font); transition: opacity .2s; }
    .cw-pc .cw-pc-bar { position: absolute; z-index: 2; left: 0; right: 0; bottom: 0; padding: 28px 12px 8px; background: linear-gradient(transparent, rgba(0, 0, 0, .78));pointer-events: none; }
    .cw-pc .cw-pc-bar > * { pointer-events: auto; }
    .cw-pc .cw-pc-top { position: absolute; z-index: 2; top: 0; left: 0; right: 0; display: flex; justify-content: flex-end; gap: 2px; padding: 4px 4px 22px; background: linear-gradient(rgba(0, 0, 0, .6), transparent); pointer-events: none; }
    .cw-pc .cw-pc-top:empty { display: none; }
    .cw-pc .cw-pc-top > * { pointer-events: auto; }
    .cw-pc.idle :is(.cw-pc-bar, .cw-pc-top, .cw-pc-mid) { opacity: 0; pointer-events: none; }
    .cw-pc.idle :is(.cw-pc-bar, .cw-pc-top, .cw-pc-mid) * { pointer-events: none; }
    .cw-pc.idle { cursor: none; }
    /* ITS BUTTONS: one size, round under the pointer, as everywhere. */
    .cw-pc.cw-pc button { font: inherit; color: #fff; background: none; border: 0; box-shadow: none; padding: 0; min-height: 0; cursor: pointer; }
    .cw-pc.cw-pc :is(.cw-pc-row, .cw-pc-top, .cw-pc-mid) button { display: inline-grid; flex: none; place-items: center; min-width: 36px; height: 36px; border-radius: var(--cw-radius-pill); font-size: 1rem; }
    .cw-pc.cw-pc :is(.cw-pc-row, .cw-pc-top, .cw-pc-mid) button:hover:not(:disabled), .cw-pc.cw-pc :is(.cw-pc-row, .cw-pc-top) button[aria-expanded="true"] { background: rgba(255, 255, 255, .18); }
    .cw-pc.cw-pc button:focus-visible, .cw-pc .cw-pc-line:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
    .cw-pc.cw-pc button:disabled { opacity: .4; cursor: default; }
    .cw-pc.cw-pc button.word { padding: 0 9px; font-size: var(--cw-text-sm); font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .cw-pc.cw-pc button.word small { margin-right: 5px; font-size: inherit; font-weight: 500; opacity: .75; }
    .cw-pc.cw-pc button.quality { display: inline-flex; align-items: center; justify-content: center; }
    .cw-pc.cw-pc button.quality.soon { opacity: .6; }
    .cw-pc.cw-pc button.cc[aria-pressed="true"] > span { box-shadow: 0 5px 0 -3px var(--cw-pc-on); }
    .cw-pc .cw-pc-row { display: flex; align-items: center; gap: 4px; }
    .cw-pc .cw-pc-row .fill { flex: 1; }
    .cw-pc .cw-pc-row .time { padding: 0 6px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .cw-pc-solid { display: contents; }
    .cw-pc-solid > .cw-i { fill: currentColor; }
    .cw-pc-solid.pause > .cw-i { stroke-width: 4; stroke-linecap: butt; }
    .cw-pc-line .cw-pc-tip span { font-size: var(--cw-text-sm); }
    /* THE TIMELINE. */
    .cw-pc .cw-pc-line { position: relative; height: 20px; border-radius: 4px; cursor: pointer; touch-action: none; }
    .cw-pc .cw-pc-line > i { position: absolute; left: 0; top: 8px; height: 4px; border-radius: 2px; pointer-events: none; transition: height .1s, top .1s; }
    .cw-pc .cw-pc-line:is(:hover, .dragging) > i:not(.knob) { top: 7px; height: 6px; }
    .cw-pc .cw-pc-line .all { right: 0; background: rgba(255, 255, 255, .28); }
    .cw-pc .cw-pc-line .got { background: rgba(255, 255, 255, .42); }
    .cw-pc .cw-pc-line .seen { background: var(--cw-pc-on); }
    .cw-pc .cw-pc-line .knob { width: 14px; height: 14px; top: 3px; margin-left: -7px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, .5); }
    .cw-pc .cw-pc-tip { position: absolute; bottom: 24px; transform: translateX(-50%); border-radius: var(--cw-radius-sm); background: rgba(20, 20, 22, .92) no-repeat; box-shadow: 0 4px 16px rgba(0, 0, 0, .5); pointer-events: none; }
    .cw-pc .cw-pc-tip:not(.shot) { padding: 4px 8px; }
    .cw-pc .cw-pc-tip.shot { box-shadow: 0 0 0 2px #fff, 0 4px 16px rgba(0, 0, 0, .5); }
    .cw-pc .cw-pc-tip.shot span { position: absolute; left: 50%; bottom: 4px; transform: translateX(-50%); padding: 1px 6px; border-radius: 4px; background: rgba(0, 0, 0, .7); }
    /* THE WORDS: over the picture, clear of the controls while those show. Sized by the picture's width (--cw-pc-u, set
       as it changes), times the reader's own choice. */
    .cw-pc .cw-pc-words { position: absolute; left: 5%; right: 5%; bottom: 16px; z-index: 1; display: grid; justify-items: center; pointer-events: none; text-align: center;
      font: 500 calc(var(--cw-pc-u, 20px) * var(--cw-pc-size, 1))/1.35 var(--cw-font); color: #fff; transition: bottom .2s; }
    .cw-pc:not(.idle) .cw-pc-words { bottom: 76px; }
    /* (A small picture's controls take their place; and none fit on the bar's own.) */
    .cw-pc.small:not(.idle, .audio) .cw-pc-words, .cw-pc.tiny .cw-pc-words { visibility: hidden; }
    .cw-pc .cw-pc-words > span { white-space: pre-line; overflow-wrap: anywhere; padding: .1em .45em; border-radius: .2em; background: rgba(0, 0, 0, .72); }
    /* IN THE MIDDLE: play and ten seconds each way, on a small picture or one that is touched. */
    .cw-pc .cw-pc-mid { position: absolute; z-index: 1; inset: 0; display: none; align-items: center; justify-content: center; gap: clamp(4px, 4%, 26px); pointer-events: none; }
    .cw-pc:is(.small, .touch):not(.audio) .cw-pc-mid { display: flex; }
    .cw-pc:is(.small, .touch):not(.audio) .cw-pc-row :is(.prev, .back, .go, .on, .next) { display: none; }
    .cw-pc.cw-pc .cw-pc-mid button { width: 44px; height: 44px; background: rgba(0, 0, 0, .4); font-size: 1.15rem; pointer-events: auto; }
    .cw-pc.cw-pc .cw-pc-mid button.go { width: 56px; height: 56px; font-size: 1.5rem; }
    .cw-pc:is(.waits, .stuck) .cw-pc-mid { visibility: hidden; }
    /* WAITING, and what went wrong: on the picture, where one looks. (The ring only after a moment: most waits are none.) */
    .cw-pc .cw-pc-state { position: absolute; z-index: 1; inset: 0; display: none; place-content: center; justify-items: center; gap: var(--cw-space-3); padding: 0 var(--cw-space-4); text-align: center; color: #fff; font: var(--cw-text-sm)/1.45 var(--cw-font); pointer-events: none; }
    .cw-pc:is(.waits, .stuck) .cw-pc-state { display: grid; }
    .cw-pc.stuck .cw-pc-state { background: rgba(0, 0, 0, .72); }
    .cw-pc .cw-pc-state i { width: 44px; height: 44px; box-sizing: border-box; border: 4px solid rgba(255, 255, 255, .3); border-top-color: #fff; border-radius: 50%; filter: drop-shadow(0 0 3px rgba(0, 0, 0, .5)); animation: cw-pc-turn .9s linear infinite, cw-pc-come .2s .35s both; }
    .cw-pc .cw-pc-state p { margin: 0; max-width: 44ch; text-shadow: 0 0 4px #000; }
    .cw-pc .cw-pc-state p:empty { display: none; }
    .cw-pc.stuck .cw-pc-state i, .cw-pc:not(.stuck) .cw-pc-state button { display: none; }
    .cw-pc.cw-pc .cw-pc-state button { padding: 9px 18px; border-radius: var(--cw-radius-sm); background: #fff; color: #17181b; font-weight: 600; pointer-events: auto; }
    @keyframes cw-pc-turn { to { transform: rotate(1turn); } }
    @keyframes cw-pc-come { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .cw-pc .cw-pc-state i { animation-duration: 3s, .2s; } }
    /* WHAT A KEY OR TWO TAPS DID, for a moment. */
    .cw-pc .cw-pc-flash { position: absolute; z-index: 1; top: 50%; left: 50%; transform: translate(-50%, -50%); padding: 10px 16px; border-radius: var(--cw-radius-pill); background: rgba(0, 0, 0, .6); color: #fff; font: 650 var(--cw-text-sm)/1.2 var(--cw-font); pointer-events: none; animation: cw-pc-gone .7s .2s forwards; }
    .cw-pc .cw-pc-flash.before { left: 17%; } .cw-pc .cw-pc-flash.after { left: 83%; }
    @keyframes cw-pc-gone { to { opacity: 0; } }
    /* ITS MENUS. */
    .cw-pc .cw-pc-menu { position: absolute; right: 12px; bottom: 58px; z-index: 3; box-sizing: border-box; min-width: 220px; max-height: calc(100% - 70px); overflow: auto; padding: 6px;
      background: rgba(28, 29, 33, .97); color: #fff; border-radius: var(--cw-radius); font: var(--cw-text-sm)/1.3 var(--cw-font); box-shadow: 0 8px 28px rgba(0, 0, 0, .5); }
    .cw-pc.audio .cw-pc-menu { bottom: 92px; max-height: calc(100% - 100px); }
    .cw-pc.small:not(.audio) .cw-pc-menu { top: 44px; right: 6px; bottom: auto; max-height: calc(100% - 50px); }
    .cw-pc .cw-pc-menu h4 { margin: 6px 10px 4px; font-size: var(--cw-text-sm); font-weight: 600; color: rgba(255, 255, 255, .65); }
    .cw-pc.cw-pc .cw-pc-menu button { display: flex; align-items: center; width: 100%; gap: 8px; min-height: 36px; padding: 6px 10px; border-radius: var(--cw-radius-sm); text-align: left; }
    .cw-pc.cw-pc .cw-pc-menu button:hover, .cw-pc.cw-pc .cw-pc-menu button:focus-visible { background: rgba(255, 255, 255, .13); outline: 0; }
    .cw-pc .cw-pc-menu button > i { display: grid; place-items: center; width: 18px; font-size: 1rem; color: var(--cw-pc-on); }
    .cw-pc .cw-pc-menu button > small { margin-left: auto; padding-left: var(--cw-space-3); font-size: inherit; color: rgba(255, 255, 255, .65); }
    .cw-pc .cw-pc-menu .chips { display: flex; gap: 4px; padding: 2px 8px 6px; }
    .cw-pc.cw-pc .cw-pc-menu .chips button { width: auto; min-height: 32px; padding: 4px 11px; border-radius: var(--cw-radius-pill); background: rgba(255, 255, 255, .12); }
    .cw-pc.cw-pc .cw-pc-menu .chips button[aria-checked="true"] { background: #fff; color: #17181b; font-weight: 600; }
    .cw-pc .cw-pc-menu a { display: block; padding: 10px 10px 8px 36px; color: #fff; border-top: 1px solid rgba(255, 255, 255, .15); margin-top: 6px; }
    /* A PHONE: the menus are a sheet at the foot of the screen, never cut off by a small picture. */
    @media (max-width: 640px) {
      .cw-pc.cw-pc:not(:fullscreen) .cw-pc-menu { position: fixed; top: auto; left: 8px; right: 8px; bottom: 8px; max-width: none; max-height: 60vh; z-index: 50; font-size: 1rem; }
      .cw-pc.cw-pc:not(:fullscreen) .cw-pc-menu > button { min-height: 46px; }
      .cw-pc.cw-pc:not(:fullscreen) .cw-pc-menu .chips { flex-wrap: wrap; } .cw-pc.cw-pc:not(:fullscreen) .cw-pc-menu .chips button { min-height: 40px; }
    }
    /* THE VOLUME. (A small picture's: over its button, while that is pointed at. None by touch: a phone's own keys set it.) */
    .cw-pc .cw-pc-row .sound { position: relative; display: inline-flex; align-items: center; }
    .cw-pc .cw-pc-row .sound label { display: flex; align-items: center; margin: 0; }
    .cw-pc.cw-pc .cw-pc-row input[type=range] { -webkit-appearance: none; appearance: none; box-sizing: content-box; width: 70px; height: 4px; min-height: 0; padding: 0; border: 0; box-shadow: none; margin: 0 8px 0 4px; border-radius: 2px; cursor: pointer;
      background: linear-gradient(#fff, #fff) 0 / var(--v, 100%) 100% no-repeat, rgba(255, 255, 255, .3); }
    .cw-pc.cw-pc .cw-pc-row input[type=range]:focus-visible { outline: 2px solid #fff; outline-offset: 6px; }
    .cw-pc .cw-pc-row input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 0; }
    .cw-pc .cw-pc-row input[type=range]::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 0; }
    .cw-pc.small .cw-pc-row .sound label { position: absolute; left: 0; bottom: 100%; padding: 10px 8px; border-radius: var(--cw-radius-pill); background: rgba(28, 29, 33, .97); line-height: 0; }
    .cw-pc.small .cw-pc-row .sound:not(:hover, :focus-within) label { display: none; }
    @media (hover: none) { .cw-pc.cw-pc .cw-pc-row .sound label { display: none; } .cw-pc .cw-pc-line { height: 28px; } .cw-pc .cw-pc-line > i { top: 12px; } .cw-pc .cw-pc-line .knob { top: 7px; } .cw-pc .cw-pc-line.dragging > i:not(.knob) { top: 11px; }
      .cw-pc.cw-pc :is(.cw-pc-row, .cw-pc-top) button { min-width: 40px; height: 40px; } }
    /* AN AUDIO's: how far it is under its line, play in the middle of its row. */
    .cw-pc.audio .cw-pc-row .time { display: none; }
    .cw-pc .cw-pc-times { display: flex; justify-content: space-between; margin-bottom: 2px; font-size: var(--cw-text-xs); font-variant-numeric: tabular-nums; }
    .cw-pc.cw-pc .cw-pc-times { align-items: center; }
    .cw-pc.cw-pc .cw-pc-times button.quality { height: 24px; margin: -4px 0; border-radius: var(--cw-radius-pill); font-size: var(--cw-text-xs); }
    .cw-pc.cw-pc .cw-pc-times button.quality:is(:hover, [aria-expanded="true"]) { background: rgba(255, 255, 255, .18); }
    .cw-pc.cw-pc.audio .cw-pc-row button.go { width: 46px; height: 46px; margin: 0 4px; background: #fff; color: #17181b; font-size: 1.3rem; }
    .cw-pc.cw-pc.audio .cw-pc-row button.go:hover { background: #e8eaed; }
    .cw-pc.cw-pc.audio .cw-pc-row { gap: 0; }
    .cw-pc .cw-pc-row .side { flex: 1; display: flex; align-items: center; }
    .cw-pc .cw-pc-row .side.end { justify-content: flex-end; }
}`;

// THE TIMELINE pressed or pointed at: a frame and its time where the pointer is (a finger too); a click or a drag seeks.
// `going(t)`: where it would go while dragged, null once let go. Gives what takes the strip of frames.
function scrubbing(line, tip, { clock, len, seek, wake, going }) {
  let st = null;
  const at = e => Math.max(0, Math.min(1, (e.clientX - line.getBoundingClientRect().left) / line.clientWidth));
  const show = e => {
    const p = at(e);
    const t = p * len();
    if (line.dragging) going(t);
    tip.hidden = false;
    const half = (st?.w ?? 56) / 2;
    tip.style.left = `${Math.min(Math.max(p * line.clientWidth, half), line.clientWidth - half)}px`;
    tip.firstChild.textContent = clock(t);
    if (st) {
      const i = Math.min(st.n - 1, Math.floor(t / st.every));
      tip.style.backgroundPosition = `-${(i % st.cols) * st.w}px -${Math.floor(i / st.cols) * st.h}px`;
    }
  };
  const drop = go => e => {
    if (!line.dragging) return;
    line.dragging = false;
    line.classList.remove("dragging");
    if (go) seek(at(e) * len());
    if (!go || e.pointerType !== "mouse") tip.hidden = true;
    going(null);
    wake();
  };
  line.addEventListener("pointermove", show);
  line.addEventListener("pointerleave", () => !line.dragging && (tip.hidden = true));
  line.addEventListener("pointerdown", e => {
    line.dragging = true;
    line.classList.add("dragging");
    line.setPointerCapture(e.pointerId);
    show(e);
  });
  line.addEventListener("pointerup", drop(true));
  line.addEventListener("pointercancel", drop(false));
  return s => {
    st = s;
    tip.classList.add("shot");
    Object.assign(tip.style, { width: `${s.w}px`, height: `${s.h}px`, backgroundImage: `url(${s.url})` });
  };
}

// PRESSED ON THE PICTURE. A mouse: play or pause, twice full screen. A finger: the controls shown or hidden, and twice on
// a side ten seconds that way.
function presses(stage, video, cover, { toggle, whole, skip, wake, rest }) {
  let finger = false;
  let tapped = 0;
  let hidden = false; // the controls, as the finger came down (its press gives the player the focus, which shows them)
  stage.addEventListener("pointerdown", e => ((finger = e.pointerType === "touch"), (hidden = stage.classList.contains("idle")), stage.classList.toggle("touch", finger)));
  (cover ?? video).addEventListener("click", e => {
    if (cover || !finger) return stage.classList.contains("idle") ? wake() : toggle();
    const [now, x] = [Date.now(), (e.clientX - stage.getBoundingClientRect().left) / stage.clientWidth];
    const twice = now - tapped < 320 && (x < 0.35 || x > 0.65);
    tapped = now;
    if (twice) return skip(x < 0.5 ? -10 : 10);
    hidden || video.paused ? wake() : rest();
  });
  if (!cover) video.addEventListener("dblclick", () => finger || whole());
}

export async function start(ctx) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  const theme = await ctx.require("theme");
  const { h, icon: line_ } = theme;
  // THE ICONS: the theme's own lines; those that are pressed most, filled.
  const SOLID = new Set(["play", "pause", "prev", "skip"]);
  const icon = k => (SOLID.has(k) ? h("span", { className: `cw-pc-solid ${k}` }, line_(k)) : line_(k));
  const clock = s => {
    s = Math.max(0, Math.floor(s || 0));
    const hh = Math.floor(s / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, "0");
    return hh ? `${hh}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
  };

  // THE BOX: its shape from the video's width and height, before anything plays (the poster) and after.
  function frame(stage, { width = 16, height = 9 } = {}) {
    stage.classList.add("cw-pc");
    stage.style.setProperty("--cw-pc-w", String(width || 16));
    stage.style.setProperty("--cw-pc-h", String(height || 9));
    return stage;
  }

  const LONG = 300; // seconds: from here on, ten seconds back and on have buttons in the row
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  function attach(stage, video, { duration = 0, width, height, cover = null } = {}) {
    if (width && height) frame(stage, { width, height });
    else stage.classList.add("cw-pc");
    video.controls = false;
    const btn = (name, k, onclick, cls = "") => h("button", { type: "button", className: cls, title: name, ariaLabel: name.replace(/ \(.*/, ""), onclick }, k ? icon(k) : null);
    // (Drawn again only when it changes: a press on it is not lost between two tellings of the time.)
    const put = (b, k, name) => b.dataset.k !== k && ((b.dataset.k = k), b.replaceChildren(icon(k)), (b.title = name), (b.ariaLabel = name.replace(/ \(.*/, "")));
    const all = h("i", { className: "all" });
    const got = h("i", { className: "got" });
    const seen = h("i", { className: "seen" });
    const knob = h("i", { className: "knob" });
    const tip = h("div", { className: "cw-pc-tip", hidden: true }, h("span"));
    const line = h("div", { className: "cw-pc-line", role: "slider", tabIndex: 0, ariaLabel: "Seek", ariaValueMin: "0" }, all, got, seen, knob, tip);
    const time = h("span", { className: "time", textContent: "0:00 / 0:00" });
    const [at0, of0] = [h("span"), h("span")];

    const len = () => (Number.isFinite(video.duration) && video.duration) || duration || 0;
    const seek = t => (video.currentTime = Math.max(0, Math.min(len(), t)));
    const skip = by => (seek(video.currentTime + by), flash(`${by < 0 ? "−" : "+"}${Math.abs(by)} s`, by < 0 ? "before" : "after"));
    const toggle = () => (video.paused ? ctx.background("player-chrome: play", video.play()) : video.pause());
    // PLAY and what is beside it: in the row, and in the middle of a small picture.
    const moves = () => ({
      prev: btn("Previous", "prev", () => video.step(-1), "prev"),
      back: btn("Back 10 seconds (j)", "back10", () => skip(-10), "back"),
      go: btn("Play (k)", "play", toggle, "go"),
      on: btn("On 10 seconds (l)", "on10", () => skip(10), "on"),
      next: btn("Next", "skip", () => video.step(1), "next"),
    });
    const [row, mid] = [moves(), moves()];
    const mute = btn("Mute (m)", "sound", () => (video.muted = !video.muted));
    const vol = h("input", { type: "range", min: 0, max: 1, step: 0.05, value: video.volume, ariaLabel: "Volume" });
    const cc = h("button", { type: "button", className: "cc word", title: "Captions (c)", ariaLabel: "Captions", hidden: true, ariaHasPopup: "menu" }, h("span", { textContent: "CC" }));
    const rate = h("button", { type: "button", className: "rate word", title: "Speed", ariaHasPopup: "menu" });
    const quality = h("button", { type: "button", className: "quality word", hidden: true, ariaHasPopup: "menu" });
    const full = btn("Full screen (f)", "fullscreen", () => whole(), "full");
    // THE QUEUE it is in, for a media that has one (`queue`: shows it).
    const queue = btn("Queue", "queue", () => video.queue(), "q");
    queue.hidden = !video.queue;
    // THE ONES BEFORE AND AFTER, for a media that has them (`now-playing`: `steps`, `step`).
    const steps = () => {
      const s = video.steps ?? {};
      for (const x of [row, mid]) {
        x.prev.hidden = x.next.hidden = !(s.prev || s.next);
        x.prev.disabled = !s.prev;
        x.next.disabled = !s.next;
      }
    };
    video.addEventListener("steps", steps);
    steps();
    const chosen_ = h("span", { style: "display:contents" }, cc, rate, quality, queue); // what is chosen: in the row, or at the top of a small picture
    const fill = () => h("span", { className: "fill" });
    const sound = h("span", { className: "sound" }, mute, h("label", {}, vol));
    const moving = [row.prev, row.back, row.go, row.on, row.next];
    const last = h("div", { className: "cw-pc-row" }, ...(cover ? [h("span", { className: "side" }, sound), ...moving, h("span", { className: "side end" }, rate, queue)] : [...moving, sound, time, fill(), chosen_, full]));
    const top = h("div", { className: "cw-pc-top" });
    const bar = h("div", { className: "cw-pc-bar" }, line, cover ? h("div", { className: "cw-pc-times" }, at0, quality, of0) : null, last);
    const middle = h("div", { className: "cw-pc-mid" }, mid.prev, mid.back, mid.go, mid.on, mid.next);
    const why = h("p", { role: "status" });
    const again = h("button", { type: "button", textContent: "Try again", hidden: true });
    const state = h("div", { className: "cw-pc-state" }, h("i"), why, again);
    const words = h("div", { className: "cw-pc-words" });
    const menu = h("div", { className: "cw-pc-menu", hidden: true, role: "menu" });
    stage.append(words, state, ...(cover ? [] : [middle, top]), bar, menu);
    new ResizeObserver(() => {
      stage.style.setProperty("--cw-pc-u", `${Math.max(14, Math.min(44, stage.clientWidth * 0.027))}px`);
      const small = stage.clientWidth < 520;
      stage.classList.toggle("small", small);
      stage.classList.toggle("tiny", stage.clientWidth < 220);
      if (!cover && small !== top.contains(chosen_)) small ? top.append(chosen_) : full.before(chosen_);
    }).observe(stage);

    // ONE MENU, of the button that opened it: the quality, the speed, the captions.
    let open = null;
    const shut = () => {
      if (!open) return;
      const had = document.activeElement === document.body || menu.contains(document.activeElement); // (redrawn as it was pressed: the focus fell to the page)
      open.ariaExpanded = "false";
      if (had) open.focus({ preventScroll: true });
      open = null;
      menu.hidden = true;
    };
    const show_ = (b, draw_) => {
      const same = open === b;
      shut();
      if (same) return;
      open = b;
      b.ariaExpanded = "true";
      menu.hidden = false;
      menu.ariaLabel = b.ariaLabel || b.title;
      draw_();
      wake();
      (menu.querySelector("[aria-checked=true]") ?? menu.querySelector("button"))?.focus({ preventScroll: true });
    };
    const one = (on, name, note, run) => h("button", { type: "button", role: "menuitemradio", ariaChecked: String(!!on), onclick: () => (run(), shut()) }, h("i", {}, on ? line_("check") : null), name, note ? h("small", { textContent: note }) : null);
    const chip = (on, name, run) => h("button", { type: "button", role: "menuitemradio", ariaChecked: String(!!on), textContent: name, onclick: run });
    stage.addEventListener("pointerdown", e => open && !menu.contains(e.target) && !open.contains(e.target) && shut());

    // THE QUALITY PLAYING NOW, said by its button: the height of the picture on the screen (what is read ahead may be another
    // already), "Auto" before it while it is chosen for this person. A video kept as it was uploaded has the one.
    let levels = [];
    let pick = null;
    let chosen = null; // a rendition's index, "data" (the small ones only), or null: Auto
    let reading = null; // the rendition read now
    const shown = () => {
      const tall = Math.min(video.videoWidth, video.videoHeight); // (by its shorter side, as `kinds.linesOf`)
      if (!levels.length) return tall ? `${tall}p` : "";
      if (!tall) return levels[reading]?.name ?? "";
      return levels.reduce((a, b) => (Math.abs(b.height - tall) < Math.abs(a.height - tall) ? b : a)).name;
    };
    const drawQuality = () => {
      const [is, want] = [shown(), levels[chosen]?.name ?? null];
      quality.hidden = !is && !want; // (a choice still on its way can be changed)
      const auto = levels.length > 1 && !want && (chosen === "data" ? "Data saver" : "Auto");
      quality.replaceChildren(...(auto ? [h("small", { textContent: chosen === "data" ? "Saver" : auto })] : []), want ?? is);
      quality.classList.toggle("soon", !!want && want !== is);
      quality.title = quality.ariaLabel = `Quality: ${want && want !== is ? (is ? `${want}, ${is} until it is here` : `${want}, on its way`) : auto ? `${auto}, ${is} now` : is}`;
      if (open === quality) drawLevels();
    };
    const choose = i => ((chosen = i), pick?.(i), drawQuality());
    const drawLevels = () => menu.replaceChildren(
      h("h4", { textContent: "Quality" }),
      ...(levels.length > 1
        ? [one(chosen == null, "Auto", chosen == null ? `${shown()} now` : "Follows your connection", () => choose(null)), ...(cover ? [] : [one(chosen === "data", "Data saver", chosen === "data" ? `${shown()} now` : "480p at most", () => choose("data"))]), ...levels.map((l, i) => one(chosen === i, l.name, l.note, () => choose(i))).reverse()]
        : [one(true, shown(), levels[0]?.note || "The only one", () => {})]),
    );
    quality.onclick = () => show_(quality, drawLevels);
    for (const ev of ["resize", "loadedmetadata"]) video.addEventListener(ev, drawQuality);
    // (An audio plays in the page, wherever its cover is: what it can be heard in is its media's to say.)
    const heard = () => {
      const q = video.quality;
      [levels, reading, chosen, pick] = [q?.levels ?? [], q?.now ?? null, q?.chosen ?? null, i => video.choose(i)];
      drawQuality();
    };
    if (cover) video.addEventListener("quality", heard), heard();

    // THE SPEED, said by its button too.
    const drawRate = () => {
      rate.textContent = `${video.playbackRate}×`;
      rate.ariaLabel = rate.title = `Speed: ${video.playbackRate === 1 ? "normal" : `${video.playbackRate}×`}`;
      if (open === rate) menu.replaceChildren(h("h4", { textContent: "Speed" }), ...SPEEDS.map(x => one(video.playbackRate === x, x === 1 ? "Normal" : `${x}×`, "", () => (video.playbackRate = x))));
    };
    rate.onclick = () => show_(rate, drawRate);
    video.addEventListener("ratechange", drawRate);
    drawRate();

    // HOW FAR IT IS (while the line is dragged: where it would go).
    let to = null;
    let told = -1;
    const draw = () => {
      const d = len();
      const now = to ?? video.currentTime;
      const p = d ? Math.min(1, now / d) : 0;
      seen.style.width = `${100 * p}%`;
      knob.style.left = `${100 * p}%`;
      const b = video.buffered;
      let end = 0;
      for (let i = 0; i < b.length; i++) if (b.start(i) <= video.currentTime + 0.5) end = Math.max(end, b.end(i));
      got.style.width = d ? `${Math.min(100, (100 * end) / d)}%` : "0";
      time.textContent = `${clock(now)} / ${clock(d)}`;
      at0.textContent = clock(now);
      of0.textContent = clock(d);
      if (Math.floor(now) !== told) {
        told = Math.floor(now);
        line.ariaValueMax = String(Math.floor(d));
        line.ariaValueNow = String(told);
        line.ariaValueText = `${clock(now)} of ${clock(d)}`;
      }
      const over = video.paused && d > 0 && video.currentTime >= d - 0.3;
      for (const x of [row, mid]) put(x.go, over ? "again" : video.paused ? "play" : "pause", over ? "Play again (k)" : video.paused ? "Play (k)" : "Pause (k)");
      row.back.hidden = row.on.hidden = d < LONG;
      const quiet = video.muted || video.volume === 0;
      put(mute, quiet ? "muted" : "sound", quiet ? "Unmute (m)" : "Mute (m)");
      if (vol !== document.activeElement || quiet) vol.value = quiet ? 0 : video.volume;
      vol.style.setProperty("--v", `${100 * (quiet ? 0 : video.volume)}%`);
    };
    for (const ev of ["timeupdate", "progress", "play", "pause", "durationchange", "volumechange", "seeking"]) video.addEventListener(ev, draw);
    draw();

    // WAITING for what comes next, and WHY nothing plays.
    // (Waiting for longer than a moment: for what, in words beside the ring.)
    let said = "", since = null;
    const waits = () => {
      const loading = /^(Loading|Getting|Asking|Trying)/.test(said);
      const behind = !video.paused && (video.waiting ?? (video.readyState < 3 && !video.ended));
      stage.classList.toggle("waits", loading || behind);
      stage.classList.toggle("stuck", !!said && !loading);
      since = loading || behind ? (since ?? performance.now()) : null;
      const long = since !== null && performance.now() - since > 2000;
      const text = !since || (said && !loading) ? said : !long ? "" : (/\d/.test(said) && !theme.nodeDown() ? said : (theme.waiting(since) ?? (said || "Waiting for the next pieces from your node…")));
      if (why.textContent !== text) why.textContent = text;
    };
    const note = text => ((said = text ?? ""), waits());
    ctx.every(stage, 1000, waits);
    for (const ev of ["waiting", "playing", "canplay", "seeking", "seeked", "pause", "play", "timeupdate", "ended", "loadeddata"]) video.addEventListener(ev, waits);
    waits();

    // WHAT A KEY OR TWO TAPS DID, said a moment. (An audio's cover shows it already.)
    let flashed = null;
    const flash = (text, side = "") => {
      flashed?.remove();
      flashed = null;
      if (cover) return;
      flashed = h("div", { className: `cw-pc-flash ${side}`, textContent: text });
      flashed.addEventListener("animationend", e => e.target.remove());
      stage.append(flashed);
    };

    // SHOWN while paused; while playing, hidden 3 s after the last touch.
    let idle = 0;
    const rest = () => !video.paused && !line.dragging && !open && stage.classList.add("idle");
    const wake = () => {
      stage.classList.remove("idle");
      clearTimeout(idle);
      if (cover) return; // (a cover hides nothing worth seeing: its controls stay)
      idle = setTimeout(rest, 3000);
    };
    for (const ev of ["keydown", "focusin"]) stage.addEventListener(ev, wake);
    // (A finger's tap is told below: here it would show what the tap is to hide.)
    for (const ev of ["pointermove", "pointerdown"]) stage.addEventListener(ev, e => (e.pointerType !== "touch" || e.target !== video) && wake());
    video.addEventListener("play", wake);
    video.addEventListener("pause", () => (clearTimeout(idle), stage.classList.remove("idle")));

    // FULL SCREEN: the picture with its controls; where a browser has it only for a video itself (an iPhone's), with its own.
    const whole = () => {
      if (document.fullscreenElement) return ctx.background("player-chrome: fullscreen", document.exitFullscreen());
      if (stage.requestFullscreen) return ctx.background("player-chrome: fullscreen", stage.requestFullscreen());
      video.webkitEnterFullscreen?.();
    };
    stage.addEventListener("fullscreenchange", () => (document.fullscreenElement === stage ? put(full, "exitfull", "Leave full screen (f)") : put(full, "fullscreen", "Full screen (f)")));

    presses(stage, video, cover, { toggle, whole, skip, wake, rest });

    vol.oninput = () => ((video.volume = Number(vol.value)), (video.muted = video.volume === 0));
    const louder = by => {
      video.volume = Math.max(0, Math.min(1, Math.round((video.volume + by) * 20) / 20));
      video.muted = video.volume === 0;
      flash(`Volume ${Math.round(100 * video.volume)}%`);
    };
    stage.tabIndex = 0;
    stage.addEventListener("keydown", e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("select, input")) return;
      const k = e.key.toLowerCase();
      if (open && k === "escape") shut();
      else if (open && menu.contains(e.target) && ["arrowdown", "arrowup"].includes(k)) {
        const bs = [...menu.querySelectorAll("button, a")];
        bs.at((bs.indexOf(e.target) + (k === "arrowdown" ? 1 : -1)) % bs.length).focus();
      } else if ((k === " " || k === "enter") && e.target.closest?.("button, a")) return; // (that button's own press)
      else if (k === " " || k === "k") toggle();
      else if (k === "arrowright" || k === "arrowleft") skip(k === "arrowright" ? 5 : -5);
      else if (k === "l" || k === "j") skip(k === "l" ? 10 : -10);
      else if (k === "arrowup" || k === "arrowdown") louder(k === "arrowup" ? 0.05 : -0.05);
      else if (/^[0-9]$/.test(k)) seek((len() * Number(k)) / 10);
      else if (k === "home" || k === "end") seek(k === "home" ? 0 : len());
      else if (k === "m") video.muted = !video.muted;
      else if (k === "f" && !cover) whole();
      else if (k === "c" && !cc.hidden) flip();
      else return;
      e.preventDefault();
    });

    // CAPTIONS, as they are given (`captions`): on or off (c), one of the languages, and how large.
    let caps = null;
    const SIZES = [["Small", 0.8], ["Normal", 1], ["Large", 1.35], ["Larger", 1.75]];
    const flip = () => caps?.pick(caps.on ? null : caps.id);
    const drawCaps = () => menu.replaceChildren(
      h("h4", { textContent: caps.name }),
      one(!caps.on, "Off", "", () => caps.pick(null)),
      ...caps.tracks.map(t => one(caps.on && t.id === caps.id, t.name, t.note, () => caps.pick(t.id))),
      h("h4", { textContent: "Size" }),
      h("div", { className: "chips" }, ...SIZES.map(([name, n]) => chip(caps.size === n, name, () => caps.resize(n)))),
      ...(caps.manage ? [h("a", { href: caps.manage, textContent: "Add or edit captions" })] : []),
    );
    const drawCc = () => {
      cc.hidden = !caps?.tracks.length;
      cc.ariaPressed = String(!!caps?.on);
      if (!caps) return;
      stage.style.setProperty("--cw-pc-size", String(caps.size));
      if (open === cc) drawCaps();
    };
    cc.onclick = () => show_(cc, drawCaps);

    const strip = scrubbing(line, tip, { clock, len, seek, wake, going: t => ((to = t), draw()) });

    return {
      el: stage,
      words: node => words.replaceChildren(...(node ? [h("span", {}, node)] : [])),
      captions: given => ((caps = given), drawCc()),
      strip,
      levels: (ls, p, first = null) => ((levels = ls), (pick = p), (chosen = first), drawQuality()),
      level: i => ((reading = i), drawQuality()),
      note,
      retry: fn => ((again.hidden = !fn), (again.onclick = () => (note("Trying again: loading its pieces…"), fn()))),
    };
  }

  return { attach, frame, clock, icon };
}
