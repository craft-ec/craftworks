// PLAYER WINDOW, a component: what is playing (`now-playing`), in ONE SMALL WINDOW over whatever app is open, the same for a
// song, a podcast and a video: its cover or its picture, its name (which opens its page), the timeline, shuffle · before ·
// play · next · repeat, speed, sound, and the QUEUE, opened in it. A press on the picture, or its arrow, opens the full player: the cover
// or the video large with the same controls ON it, a song's words beside it. On a phone it is a card over the dock.
// It is DRAGGED out of the way of what is under it, and stays there while the page is open.
// ONE SET OF CONTROLS at a time: where the cover or the picture of what plays is on the screen with its own, there is no
// window.
//
//   (await ctx.require("player-window")).mount(el)   // by the dock (`footer`): the room it takes on a phone
export async function start(ctx) {
  const [now, theme, chrome] = await Promise.all(["now-playing", "theme", "player-chrome"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const style = document.createElement("style");
  style.textContent = `@layer components {
    .cw-np.cw-np, .cw-np-open.cw-np-open, .cw-np-q.cw-np-q { margin: 0; }
    .cw-np { position: fixed; z-index: 43; right: var(--cw-np-x, var(--cw-gutter)); bottom: var(--cw-np-y, calc(var(--cw-dock-h) + 12px)); width: 340px; overflow: hidden; box-sizing: border-box; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); box-shadow: var(--cw-shadow-lg); }
    .cw-np.cw-np[hidden], .cw-np [hidden] { display: none; }
    .cw-np.cw-np .ctl button, .cw-np.cw-np .top button { display: inline-grid; flex: none; place-items: center; width: 38px; height: 38px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: none; box-shadow: none; color: var(--cw-fg); font-size: var(--cw-text-lg); cursor: pointer; }
    .cw-np.cw-np .ctl button:hover, .cw-np.cw-np .top button:hover { background: var(--cw-hover); }
    .cw-np.cw-np .ctl button:disabled { opacity: .35; cursor: default; background: none; }
    .cw-np.cw-np .ctl button.go.waits { position: relative; } .cw-np .ctl button.go.waits::after { content: ""; position: absolute; inset: -4px; border: 3px solid transparent; border-top-color: var(--cw-accent); border-radius: 50%; animation: cw-np-turn .9s linear infinite; }
    @keyframes cw-np-turn { to { transform: rotate(1turn); } }
    .cw-np.long .ctl.play { gap: 4px; } .cw-np.long .ctl.play .way { display: none; }
    .cw-np.cw-np .ctl button.go { width: 42px; height: 42px; background: var(--cw-fg); color: var(--cw-bg); }
    .cw-np.cw-np .ctl button.on, .cw-np-more.cw-np-more button.on { color: var(--cw-accent); }
    @media (min-width: 761px) { .cw-np:not(.big) { cursor: grab; touch-action: none; } .cw-np.moving.moving, .cw-np.moving.moving * { cursor: grabbing; user-select: none; } }
    /* ITS PICTURE: one shape for a cover and a video, so nothing under it moves from one to the next. */
    .cw-np .shot { position: relative; display: grid; aspect-ratio: 16 / 9; overflow: hidden; background: #000; }
    .cw-np .shot > * { grid-area: 1 / 1; min-width: 0; }
    .cw-np:not(.big) .cw-mv > :not(.cw-pc) { display: none; }
    .cw-np:not(.big) .cw-pc { width: 100%; height: 100%; max-width: none; max-height: none; aspect-ratio: 16 / 9; border-radius: 0; }
    .cw-np:not(.big) .cw-pc.cw-pc :is(.cw-pc-bar, .cw-pc-top, .cw-pc-mid) { display: none; }
    .cw-np:not(.big) .cw-pc .cw-pc-words { bottom: 8px; }
    .cw-np.cw-np button.open { position: relative; z-index: 2; display: grid; place-items: center; width: 100%; height: 100%; min-height: 0; padding: 0; overflow: hidden; border: 0; border-radius: 0; background: none; box-shadow: none; color: #fff; font-size: 3rem; cursor: pointer; }
    .cw-np .open img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
    .cw-np .open img.under { inset: -10%; width: 120%; height: 120%; object-fit: cover; filter: blur(18px) brightness(.7); }
    .cw-np .top { display: flex; align-items: center; gap: 2px; padding: 8px 6px 2px 14px; }
    .cw-np .top .name { flex: 1; display: grid; min-width: 0; line-height: 1.35; color: inherit; text-decoration: none; }
    .cw-np .top .name > * { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .cw-np .top a.name:hover b { text-decoration: underline; }
    .cw-np .top small { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-np .ctl { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 0 14px; }
    .cw-np .ctl.last { justify-content: flex-start; gap: 4px; padding: 0 10px 8px; }
    .cw-np .ctl.last .q { margin-left: auto; }
    .cw-np .ctl time { color: var(--cw-muted); font-size: var(--cw-text-xs); font-variant-numeric: tabular-nums; }
    .cw-np.cw-np .ctl .rate { width: auto; min-width: 44px; padding: 0 8px; border-radius: var(--cw-radius-pill); font: inherit; font-size: var(--cw-text-sm); font-weight: 700; }
    .cw-np.cw-np .ctl input[type=range] { -webkit-appearance: none; appearance: none; flex: 1; min-width: 0; height: 20px; min-height: 0; margin: 0; padding: 0; border: 0; box-shadow: none; cursor: pointer;
      background: linear-gradient(var(--cw-accent), var(--cw-accent)) 0 50% / var(--v, 0%) 4px no-repeat, linear-gradient(var(--cw-line), var(--cw-line)) 0 50% / 100% 4px no-repeat; }
    .cw-np.cw-np .ctl.last input[type=range] { flex: 0 1 90px; }
    .cw-np input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--cw-accent); border: 0; }
    .cw-np input[type=range]::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: var(--cw-accent); border: 0; }
    .cw-np .thin, .cw-np:not(.big) > .down, .cw-np:not(.big) > .about, .cw-np-room { display: none; }
    /* A PHONE: a card over the dock, its picture beside its name; a line for how far it is, the rest in the queue and the
       full player. The page ends above it (.cw-np-room). */
    @media (max-width: 760px) {
      :root:has(.cw-np:not([hidden])) { --cw-np-h: 66px; }
      .cw-np-room { display: block; height: var(--cw-np-h, 0px); }
      .cw-np:not(.big) { left: 4px; right: 4px; bottom: calc(var(--cw-dock-h) + 3px); width: auto; display: grid; grid-template-columns: 90px minmax(0, 1fr) auto auto; align-items: center; }
      .cw-np:not(.big) .shot { height: 58px; aspect-ratio: auto; }
      .cw-np:not(.big) .cw-pc { height: 58px; aspect-ratio: auto; }
      .cw-np:not(.big) .ctl { gap: 0; padding: 0; }
      .cw-np:not(.big) .ctl.line, .cw-np:not(.big) .ctl .way, .cw-np:not(.big) .ctl :is(.prev, .ten), .cw-np:not(.big) .ctl.last > :not(.q, .x), .cw-np:not(.big) .top > .big-open { display: none; }
      .cw-np.cw-np:not(.big) .ctl button, .cw-np.cw-np:not(.big) .top button { width: 40px; height: 44px; }
      .cw-np.cw-np:not(.big) .ctl button.go { width: 40px; height: 40px; }
      .cw-np:not(.big) .top { display: contents; }
      .cw-np:not(.big) .top .name { grid-column: 2; padding-left: 10px; }
      .cw-np .thin { display: block; position: absolute; left: 0; bottom: 0; height: 2px; width: var(--v, 0%); background: var(--cw-accent); }
    }
    .one { position: relative; } .one::after { content: "1"; position: absolute; right: 4px; top: 3px; font-size: var(--cw-text-xs); font-weight: 700; }
    .cw-np-more { display: flex; gap: 4px; }
    .cw-np-more.cw-np-more button { display: inline-grid; place-items: center; width: 44px; height: 44px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: none; box-shadow: none; color: var(--cw-fg); font-size: var(--cw-text-lg); cursor: pointer; }
    .cw-np-more.cw-np-more button:hover { background: var(--cw-hover); }
    /* THE FULL PLAYER of a video: the same window, large (what plays in it is never moved: that would stop it). */
    .cw-np.big { z-index: 42; top: var(--cw-bar-now, var(--cw-bar)); left: 0; right: 0; bottom: var(--cw-dock-h); width: auto; display: grid; align-content: start; gap: var(--cw-space-3); overflow-y: auto; padding: var(--cw-space-3) max(var(--cw-gutter), 50vw - 550px) var(--cw-space-5); border: 0; border-top: 1px solid var(--cw-line); border-radius: 0; background: var(--cw-bg); box-shadow: none; }
    .cw-np.big > :not(.down, .shot, .about), .cw-np.big.big button.open.open { display: none; }
    .cw-np.big .shot { display: block; aspect-ratio: auto; overflow: visible; background: none; }
    .cw-np.big > .down { justify-self: start; }
    .cw-np.big .cw-mv > .note:empty { display: none; }
    .cw-np h2 { margin: 0; font-size: var(--cw-text-2xl); overflow-wrap: anywhere; }
    .cw-np h2 a { color: inherit; text-decoration: none; }
    .cw-np h2 a:hover { text-decoration: underline; }
    .cw-np .sub { margin: 0; color: var(--cw-muted); }
    @media (max-width: 760px) { .cw-np.big { top: 0; bottom: 0; z-index: 63; border: 0; padding-top: 6px; } }
    /* THE QUEUE. */
    .cw-np-q { position: fixed; z-index: 64; right: var(--cw-gutter); bottom: calc(var(--cw-dock-h) + var(--cw-np-h, 0px) + 8px); display: grid; grid-template-rows: auto minmax(0, 1fr); width: min(400px, 100vw - 16px); max-height: min(560px, 100dvh - 200px); box-sizing: border-box; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); box-shadow: var(--cw-shadow-lg); }
    .cw-np-q .head { display: flex; align-items: center; justify-content: space-between; padding: 6px 6px 6px var(--cw-space-3); border-bottom: 1px solid var(--cw-line); }
    .cw-np-q.cw-np-q .keep { width: auto; white-space: nowrap; height: 36px; align-self: center; padding: 0 12px; border-radius: var(--cw-radius-pill); font: inherit; font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-np-q.cw-np-q .keep[hidden] { display: none; }
    .cw-np-q ol { list-style: none; margin: 0; padding: 4px; overflow-y: auto; }
    .cw-np-q li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; border-radius: var(--cw-radius-sm); }
    .cw-np-q li:hover { background: var(--cw-hover); }
    .cw-np-q li.now { background: var(--cw-accent-soft); }
    .cw-np-q li > .cw-np-more { gap: 0; }
    .cw-np-q.cw-np-q li > .cw-np-more button { width: 36px; font-size: 1rem; color: var(--cw-muted); }
    .cw-np-q li > .cw-np-more button:disabled { opacity: .3; }
    .cw-np-q.cw-np-q .what { display: grid; grid-template-columns: 40px minmax(0, 1fr); align-items: center; gap: 10px; min-width: 0; min-height: 52px; padding: 6px 8px; border: 0; background: none; box-shadow: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .cw-np-q .pic { display: grid; place-items: center; width: 40px; height: 40px; overflow: hidden; border-radius: var(--cw-radius-sm); background: var(--cw-accent-soft); color: var(--cw-accent); }
    .cw-np-q .pic img { width: 100%; height: 100%; object-fit: cover; }
    .cw-np-q .name { display: grid; min-width: 0; line-height: 1.35; }
    .cw-np-q .name > * { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .cw-np-q .name small { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    @media (max-width: 760px) { .cw-np-q { right: 8px; left: 8px; width: auto; } }
    /* …in the window: over its picture, so what is below stays where it is (shuffle and repeat are there already). */
    @media (min-width: 761px) { .cw-np > .cw-np-q.cw-np-q .head .way { display: none; } }
    .cw-np > .cw-np-q { position: static; width: auto; max-height: min(320px, 100dvh - 480px); border: 0; border-bottom: 1px solid var(--cw-line); border-radius: 0; background: none; box-shadow: none; }
    @media (max-width: 760px) { .cw-np > .cw-np-q { grid-column: 1 / -1; max-height: 50dvh; } }
    /* OPENED: over the app, the header and the dock still there; on a phone, the whole screen. */
    .cw-np-open { position: fixed; z-index: 42; top: var(--cw-bar-now, var(--cw-bar)); left: 0; right: 0; bottom: var(--cw-dock-h); overflow-y: auto; box-sizing: border-box; padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); background: var(--cw-bg); border-top: 1px solid var(--cw-line); }
    .cw-np-open .in { display: grid; grid-template-columns: minmax(0, 440px) minmax(0, 1fr); gap: var(--cw-space-3) var(--cw-space-5); max-width: 1100px; margin: 0 auto; align-items: start; }
    .cw-np-open .in > .down { grid-column: 1 / -1; justify-self: start; }
    .cw-np-open .left { display: grid; gap: var(--cw-space-3); min-width: 0; }
    .cw-np-open .cw-mv .cw-pc.audio, .cw-np-open .cw-mv .cover.audio { width: min(100%, 100dvh - 300px); min-width: min(100%, 280px); }
    .cw-np-open .cw-mv .tags { display: none; }
    .cw-np-open h2 { margin: 0; font-size: var(--cw-text-2xl); overflow-wrap: anywhere; }
    .cw-np-open h2 a { color: inherit; text-decoration: none; }
    .cw-np-open h2 a:hover { text-decoration: underline; }
    .cw-np-open .sub { margin: 0; color: var(--cw-muted); }
    .cw-np-open .cw-ra .text { max-height: calc(100dvh - 300px); }
    @media (max-width: 760px) {
      .cw-np-open { top: 0; bottom: 0; z-index: 63; border: 0; padding-top: 6px; }
      .cw-np-open .in { grid-template-columns: minmax(0, 1fr); }
      .cw-np-open .cw-mv .cw-pc.audio, .cw-np-open .cw-mv .cover.audio { width: min(100%, 100dvh - 260px); margin-inline: auto; }
      .cw-np-open .cw-ra .text { max-height: none; }
    }
}`;
  document.head.append(style);
  const btn = (name, k, run, cls = "") => h("button", { type: "button", className: cls, title: name, ariaLabel: name, onclick: run }, chrome.icon(k));

  // SHUFFLE, REPEAT, THE QUEUE: the same buttons wherever the controls are (the bar, the opened player, the small window).
  function ways() {
    const shuffle = h("button", { type: "button", className: "way", onclick: () => now.shuffle(!now.queue().shuffle) }, icon("shuffle"));
    const HOW = { off: ["all", "Repeat all"], all: ["one", "Repeat this one"], one: ["off", "Stop repeating"] };
    const repeat = h("button", { type: "button", className: "way", onclick: () => now.repeat(HOW[now.queue().repeat][0]) }, icon("repeat"));
    const queue = h("button", { type: "button", className: "q", title: "Queue", ariaLabel: "Queue", onclick: () => panel() }, icon("queue"));
    const draw = () => {
      const q = now.queue();
      shuffle.classList.toggle("on", q.shuffle);
      shuffle.ariaPressed = String(q.shuffle);
      shuffle.title = shuffle.ariaLabel = q.shuffle ? "Stop shuffling" : "Shuffle";
      repeat.classList.toggle("on", q.repeat !== "off");
      repeat.classList.toggle("one", q.repeat === "one");
      repeat.title = repeat.ariaLabel = HOW[q.repeat][1];
    };
    const on = () => (repeat.isConnected || queue.isConnected || !shown ? draw() : removeEventListener("craftworks:queue", on));
    let shown = false;
    requestAnimationFrame(() => (shown = true));
    addEventListener("craftworks:queue", on);
    draw();
    return { shuffle, repeat, queue };
  }

  // THE QUEUE: what plays and what comes, each to play now, move or take out.
  let q = null;
  function panel(on = !q) {
    q?.remove();
    q = null;
    if (!on) return;
    const list = h("ol");
    const w = ways();
    // KEPT as a playlist of one's own, by its name (`bundles`): what is in it, in the order it is in now.
    const keep = h("button", { type: "button", className: "keep", textContent: "Save as playlist", hidden: true, onclick: async () => {
      const name = await theme.ask(keep, { text: "The playlist's name", value: "", ok: "Save" });
      if (!name?.trim()) return;
      const refs = now.queue().list.map(e => e.item).filter(Boolean);
      keep.disabled = true;
      await (await ctx.require("bundles")).make(name, null, { playlist: true, members: refs }).then(() => (keep.textContent = "Saved ✓"), e => theme.ask(keep, { text: ctx.say(e) }));
      keep.disabled = false;
    } });
    ctx.background("player-window: mine", ctx.require("space").then(async s => (keep.hidden = !(await s.me()))));
    const box = (q = h("section", { className: "cw-np-q", role: "dialog", ariaLabel: "Queue" }, h("div", { className: "head" }, h("b", { textContent: "Queue" }), h("span", { className: "cw-np-more" }, keep, w.shuffle, w.repeat, h("button", { type: "button", title: "Close", ariaLabel: "Close the queue", onclick: () => panel(false) }, icon("close")))), list));
    const small = (name, k, run, disabled = false) => h("button", { type: "button", title: name, ariaLabel: name, disabled, onclick: run }, icon(k));
    const rows = new Map(); // an entry's id → its row's words
    const draw = () => {
      if (!box.isConnected) return removeEventListener("craftworks:queue", draw);
      const { list: es, pos } = now.queue();
      if (!es.length) return panel(false);
      list.replaceChildren(...es.map((e, i) => {
        if (!rows.has(e.id)) {
          const [pic, title, sub] = [h("span", { className: "pic" }, icon("audio")), h("b", { textContent: "…" }), h("small")];
          rows.set(e.id, h("button", { type: "button", className: "what", onclick: () => now.jump(e.id) }, pic, h("span", { className: "name" }, title, sub)));
          ctx.background("player-window: queue", now.called(e).then(x => ((title.textContent = x.title), (sub.textContent = x.sub), x.cover && pic.replaceChildren(h("img", { src: x.cover, alt: "" })))));
        }
        return h("li", { className: i === pos ? "now" : "" }, rows.get(e.id), h("span", { className: "cw-np-more" }, small("Earlier", "up", () => now.move(e.id, -1), i === 0), small("Later", "down", () => now.move(e.id, 1), i === es.length - 1), i === pos ? null : small("Take out", "close", () => now.drop(e.id))));
      }));
    };
    // (In the window where that is shown; else over the page: from a cover's or a picture's own controls.)
    if (!win.hidden && !win.classList.contains("big")) win.prepend(box), queueMicrotask(inside);
    else document.body.append(box);
    addEventListener("craftworks:queue", draw);
    draw();
    list.children[now.queue().pos]?.scrollIntoView({ block: "nearest" });
  }
  addEventListener("keydown", e => e.key === "Escape" && panel(false));
  addEventListener("pointerdown", e => q && !q.contains(e.target) && !e.target.closest?.(".q, .cw-ask, .cw-np") && panel(false));


  // THE WINDOW: one for the page's life.
  const shot = h("div", { className: "shot" }); // its picture: a video's stage, and over it the button that opens it large
  const pic = h("div");
  const cover = h("button", { type: "button", className: "open", title: "Open the full player", ariaLabel: "Open the full player" });
  shot.append(pic, cover);
  const about = h("div", { className: "about" });
  const down = h("button", { type: "button", className: "cw-btn down" }, icon("down"), "Close");
  const win = h("section", { className: "cw-np", ariaLabel: "Player", hidden: true });
  document.body.append(win);
  now.stage(pic);
  addEventListener("craftworks:queue-shown", () => panel());

  // DRAGGED by anything on it that is not a control: held by its right and its foot, so that the queue opens upwards from
  // there. Never out of the screen.
  const card = matchMedia("(max-width: 760px)");
  const place = (right, bottom) => {
    const [w, tall] = [win.offsetWidth, win.offsetHeight];
    win.style.setProperty("--cw-np-x", `${Math.max(8, Math.min(right, innerWidth - w - 8))}px`);
    win.style.setProperty("--cw-np-y", `${Math.max(8, Math.min(bottom, innerHeight - tall - 8))}px`);
  };
  const inside = () => {
    if (win.hidden || card.matches || win.classList.contains("big") || !win.style.getPropertyValue("--cw-np-x")) return;
    const at = win.getBoundingClientRect();
    place(innerWidth - at.right, innerHeight - at.bottom);
  };
  addEventListener("resize", inside);
  win.addEventListener("dragstart", e => e.preventDefault());
  win.addEventListener("pointerdown", e => {
    if (e.button || card.matches || win.classList.contains("big") || e.target.closest("input, .cw-np-q, button:not(.open)")) return;
    const at = win.getBoundingClientRect();
    let moved = false;
    const move = m => {
      const [x, y] = [m.clientX - e.clientX, m.clientY - e.clientY];
      if (!moved && Math.hypot(x, y) < 6) return;
      if (!moved) (moved = true), win.classList.add("moving"), win.setPointerCapture(e.pointerId);
      place(innerWidth - at.right - x, innerHeight - at.bottom - y);
    };
    const done = () => {
      win.removeEventListener("pointermove", move);
      win.classList.remove("moving");
      if (!moved) return;
      // (The press that moved it opens nothing.)
      const stop = c => (c.preventDefault(), c.stopPropagation());
      win.addEventListener("click", stop, { capture: true, once: true });
      setTimeout(() => win.removeEventListener("click", stop, { capture: true }));
    };
    win.addEventListener("pointermove", move);
    win.addEventListener("pointerup", done, { once: true });
    win.addEventListener("pointercancel", done, { once: true });
  });

  function mount(el) {
    const t = () => now.track();
    let m = null; // the media of what plays
    let opened = null; // the full player: a song's page of its own, or the window itself, large
    el.append(h("div", { className: "cw-np-room" }));
    const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];
    function build() {
      const x = t();
      m = now.media({ file: x.file, item: x.item, outside: x.outside });
      const go = btn("Pause", "pause", () => (m.paused ? ctx.background("player-window: play", m.play()) : m.pause()), "go");
      const prev = btn("Previous", "prev", () => m.step(-1), "prev");
      const next = btn("Next", "skip", () => m.step(1), "next");
      // (What is long is gone back and on in, more than from one to the next.)
      const ten = [btn("Back 10 seconds", "back10", () => (m.currentTime = Math.max(0, m.currentTime - 10)), "ten"), btn("On 10 seconds", "on10", () => (m.currentTime = Math.min(m.duration || 0, m.currentTime + 10)), "ten")];
      const line = h("input", { type: "range", min: 0, max: 1000, value: 0, ariaLabel: "Seek" });
      const [at, of] = [h("time"), h("time")];
      const rate = h("button", { type: "button", className: "rate", title: "Speed", onclick: () => (m.playbackRate = SPEEDS[(SPEEDS.indexOf(m.playbackRate) + 1) % SPEEDS.length]) });
      const mute = btn("Mute", "sound", () => (m.muted = !m.muted));
      const vol = h("input", { type: "range", min: 0, max: 1, step: 0.05, ariaLabel: "Volume", oninput: () => ((m.volume = Number(vol.value)), m.muted && (m.muted = false)) });
      const sub = h("small");
      const w = ways();
      const here = x.video && !x.away; // (its picture moves in here)
      pic.hidden = !here;
      cover.replaceChildren(...(here ? [] : x.cover ? [h("img", { className: "under", src: x.cover, alt: "" }), h("img", { src: x.cover, alt: "" })] : [icon(x.video ? "video" : "audio")]));
      cover.onclick = open;
      const about_ = ways();
      about.replaceChildren(h("h2", {}, x.href ? h("a", { href: x.href, title: "Open its page", textContent: x.title }) : x.title), x.sub ? h("p", { className: "sub", textContent: x.sub }) : "", h("div", { className: "cw-np-more" }, about_.shuffle, about_.repeat, about_.queue));
      // (The picture stays where it is in the page: a video taken out and put back would stop.)
      for (const c of [...win.children]) if (c !== shot && c !== q) c.remove();
      const el = win;
      if (shot.parentNode !== win) win.append(shot);
      shot.before(down);
      shot.after(
        h("div", { className: "top" },
          h(x.href ? "a" : "span", { className: "name", ...(x.href ? { href: x.href, title: "Open its page" } : {}) }, h("b", { textContent: x.title }), sub),
          h("button", { type: "button", className: "big-open", title: "Open the full player", ariaLabel: "Open the full player", onclick: open }, icon("up"))),
        h("div", { className: "ctl line" }, at, line, of),
        h("div", { className: "ctl play" }, w.shuffle, prev, ten[0], go, ten[1], next, w.repeat),
        h("div", { className: "ctl last" }, rate, mute, vol, w.queue, h("button", { type: "button", className: "x", title: "Stop and close", ariaLabel: "Stop and close the player", onclick: () => ctx.background("player-window: close", now.close()) }, icon("close"))),
        h("i", { className: "thin" }),
        about,
      );
      m.at = line;
      let dragging = false;
      line.oninput = () => ((dragging = true), (at.textContent = chrome.clock((line.value / 1000) * m.duration)), line.style.setProperty("--v", `${line.value / 10}%`));
      line.onchange = () => ((dragging = false), (m.currentTime = (line.value / 1000) * m.duration));
      const put = (b, k, name) => b.dataset.k !== k && ((b.dataset.k = k), b.replaceChildren(chrome.icon(k)), (b.title = b.ariaLabel = name));
      const draw = () => {
        const d = m.duration || 0;
        const p = d ? (100 * m.currentTime) / d : 0;
        el.style.setProperty("--v", `${p}%`);
        if (!dragging) (line.value = 10 * p), line.style.setProperty("--v", `${p}%`), (at.textContent = chrome.clock(m.currentTime));
        of.textContent = chrome.clock(d);
        put(go, m.paused ? "play" : "pause", m.paused ? "Play" : "Pause");
        go.classList.toggle("waits", !m.paused && m.waiting);
        el.classList.toggle("long", d >= 300);
        ten[0].hidden = ten[1].hidden = d < 300;
        put(mute, m.muted || !m.volume ? "muted" : "sound", m.muted ? "Unmute" : "Mute");
        vol.value = m.muted ? 0 : m.volume;
        vol.style.setProperty("--v", `${100 * vol.value}%`);
        rate.textContent = `${m.playbackRate}×`;
        prev.disabled = !m.steps.prev;
        next.disabled = !m.steps.next;
        sub.textContent = m.note || x.sub;
      };
      for (const ev of ["timeupdate", "play", "pause", "durationchange", "volumechange", "ratechange", "steps", "note", "waiting", "playing"]) m.addEventListener(ev, draw);
      draw();
    }

    // THE FULL PLAYER. (A video: this window, large; one on its page: that page's picture.)
    function open() {
      const x = t();
      if (x.away) return now.show();
      opened?.shut();
      panel(false);
      const page = x.video ? win : h("section", { className: "cw-np-open", role: "dialog", ariaLabel: "Player" });
      const shut = () => {
        if (opened !== page) return;
        opened = null;
        page === win ? win.classList.remove("big") : page.remove();
        removeEventListener("keydown", onKey);
        removeEventListener("hashchange", shut);
        draw();
      };
      const onKey = e => e.key === "Escape" && !document.fullscreenElement && shut();
      page.shut = shut;
      opened = page;
      addEventListener("keydown", onKey);
      addEventListener("hashchange", shut);
      if (page === win) (down.onclick = shut), win.classList.add("big");
      else document.body.append(page), ctx.background("player-window: open", fill(page));
      draw();
    }
    async function fill(page) {
      const x = t();
      page.key = x.key;
      const v = (await ctx.require("media-view")).create({ file: x.file, item: x.item, kind: "audio", itemKind: x.kind, outside: x.outside, cover: true });
      if (opened !== page || page.key !== x.key) return;
      const w = ways();
      const title = h("h2", {}, x.href ? h("a", { href: x.href, title: "Open its page", textContent: x.title }) : x.title);
      page.replaceChildren(h("div", { className: "in" },
        h("button", { type: "button", className: "cw-btn down", onclick: () => page.shut() }, icon("down"), "Close"),
        h("div", { className: "left" }, v.el, title, x.sub ? h("p", { className: "sub", textContent: x.sub }) : null, h("div", { className: "cw-np-more" }, w.shuffle, w.repeat, w.queue)),
        v.said));
      ctx.background("player-window: words", v.prepare());
    }

    let key = null;
    function draw() {
      if (!el.isConnected) return false;
      const x = t();
      const is = x && `${x.key} ${x.away ?? ""}`;
      if (is !== key) {
        key = is;
        if (x) build();
        // (Opened, it stays so for the next one: a song's cover and words, a video's picture.)
        if (opened && x && !x.away && !!x.video === (opened === win)) opened === win || ctx.background("player-window: next", fill(opened));
        else if (opened) opened.shut(), x && !x.away && open();
      }
      const hide = !x || (opened ? opened !== win : now.covered());
      if (hide !== win.hidden) panel(false), (win.hidden = hide);
    }
    ctx.background("player-window: following", now.onChange(draw));
  }
  return { mount };
}
