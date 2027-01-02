// SLIDE SHOW, a service: a deck SHOWN. Two ways, both from the slide open in the editor:
//   present({ slides, at, look, from })    // full screen here: one slide at a time
//   presenter({ slides, at, look, from })  // the speaker's own: this slide, the next, the NOTES, the time — while the
//                                          // slides alone are in a window of their own, for the other screen or a call
// `slides` in order (`slide-deck` slidesOf), `at` the id to begin with, `from` the editor: the show ends when it leaves.
export async function start(ctx) {
  const theme = await ctx.require("theme");
  const h = theme.h;
  const { draw, CSS } = await ctx.require("slide-look");
  const css = document.createElement("style");
  css.textContent = `@layer components {${CSS}
    /* THE PRESENTER VIEW: the slides at the left, the notes beside them; on a phone the notes under two small slides. */
    .sd-talk { position: fixed; inset: 0; z-index: 1000; box-sizing: border-box; display: grid; grid-template: "top top" auto "now notes" auto "next notes" minmax(0, 1fr) "foot foot" auto / minmax(0, 3fr) minmax(0, 2fr); gap: var(--cw-space-3) var(--cw-space-4); padding: var(--cw-space-3) var(--cw-space-4); background: var(--cw-bg-sunken); color: var(--cw-fg); outline: none; }
    .sd-talk .top { grid-area: top; display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2) var(--cw-space-3); }
    .sd-talk .top .end { margin-left: auto; }
    .sd-talk .time { font-size: var(--cw-text-lg); font-weight: 650; font-variant-numeric: tabular-nums; }
    .sd-talk .small { color: var(--cw-muted); font-size: var(--cw-text-sm); font-variant-numeric: tabular-nums; }
    .sd-talk .win { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2); }
    .sd-talk .win[hidden] { display: none; }
    .sd-talk .stage { aspect-ratio: 16 / 9; container-type: inline-size; overflow: hidden; border-radius: var(--cw-radius-sm); box-shadow: 0 1px 4px rgba(0,0,0,.25); }
    .sd-talk .now { grid-area: now; justify-self: center; width: min(100%, calc(52vh * 16 / 9)); }
    .sd-talk .next { grid-area: next; display: grid; gap: var(--cw-space-1); align-content: start; justify-self: center; width: min(55%, calc(22vh * 16 / 9)); }
    .sd-talk .next .stage[hidden] { display: none; }
    .sd-talk .said { grid-area: notes; display: grid; grid-template-rows: auto minmax(0, 1fr); background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); min-height: 0; }
    .sd-talk .said .bar { display: flex; align-items: center; gap: var(--cw-space-1); padding: var(--cw-space-1) var(--cw-space-1) var(--cw-space-1) var(--cw-space-3); border-bottom: 1px solid var(--cw-line); }
    .sd-talk .said .bar b { margin-right: auto; font-size: var(--cw-text-sm); }
    .sd-talk .words { overflow: auto; padding: var(--cw-space-3); white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; outline: none; }
    .sd-talk .words.none { color: var(--cw-muted); }
    .sd-talk .foot { grid-area: foot; display: flex; justify-content: center; gap: var(--cw-space-3); }
    .sd-talk .foot button { min-width: 8em; min-height: 44px; justify-content: center; }
    @media (max-width: 700px) {
      .sd-talk { grid-template: "top top" auto "now next" auto "notes notes" minmax(0, 1fr) "foot foot" auto / minmax(0, 3fr) minmax(0, 2fr); gap: var(--cw-space-2); padding: var(--cw-space-2); }
      .sd-talk .now, .sd-talk .next { width: min(100%, calc(28vh * 16 / 9)); }
      .sd-talk .foot button { flex: 1; min-width: 0; }
    }
    /* A PHONE ON ITS SIDE: the notes as tall as they can be; the steps and this slide beside them, the next slide left out. */
    @media (max-height: 340px) {
      .sd-talk { grid-template: "top top" auto "foot notes" auto "now notes" minmax(0, 1fr) / minmax(0, 2fr) minmax(0, 3fr); gap: var(--cw-space-2); padding: var(--cw-space-2); }
      .sd-talk .now { width: auto; height: 100%; max-width: 100%; }
      .sd-talk .next, .sd-talk .said .bar { display: none; }
      .sd-talk .said { grid-template-rows: minmax(0, 1fr); }
      .sd-talk .words { padding-block: var(--cw-space-1); }
      .sd-talk .foot button { flex: 1; min-width: 0; }
    }
  }`;
  document.head.append(css);

  const begin = (slides, at) => Math.max(0, slides.findIndex(s => s.id === at));
  // WHERE A KEY GOES: 1 on, -1 back, 0 nowhere. (On a button, Space and Enter press it.)
  const stepOf = e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return 0;
    if ([" ", "Enter"].includes(e.key)) return e.target.closest?.("button") ? 0 : 1;
    return ["ArrowRight", "ArrowDown", "PageDown"].includes(e.key) ? 1 : ["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key) ? -1 : 0;
  };

  // PRESENT: the slides full screen, one at a time — arrows, space, a click; Escape ends. By touch: a tap goes on, one on
  // the left third goes back.
  function present({ slides: ss, at, look, from }) {
    if (!ss.length) return;
    let i = begin(ss, at);
    const show = h("div", { className: "sd-show", tabIndex: 0 });
    const st = h("div", { className: "stage" });
    const hint = h("div", { className: "hint" });
    show.append(st, hint);
    const go = n => {
      i = Math.max(0, Math.min(ss.length - 1, n));
      st.replaceChildren(draw(document, ss[i], look));
      hint.textContent = `${i + 1} / ${ss.length}${matchMedia("(hover: none)").matches ? "" : " · ← → · Esc"}`;
    };
    // (Full screen asked and left: refused or not, the show goes on in the page — said once, never fatal.)
    const left = () => document.fullscreenElement || end(); // (Escape or a phone's Back in full screen: the browser's own, no key told)
    const end = () => (document.removeEventListener("fullscreenchange", left), document.fullscreenElement && ctx.background("slides: leaving full screen", document.exitFullscreen()), show.remove(), removeEventListener("keydown", keys, true));
    const keys = e => {
      const by = stepOf(e);
      if (by) (e.preventDefault(), go(i + by));
      else if (e.key === "Escape") (e.preventDefault(), end());
    };
    show.onclick = e => (e.pointerType === "touch" && e.clientX < innerWidth / 3 ? go(i - 1) : i === ss.length - 1 ? end() : go(i + 1));
    document.body.append(show);
    addEventListener("keydown", keys, true);
    document.addEventListener("fullscreenchange", left);
    ctx.every(show, 1000, () => from.isConnected || end());
    if (show.requestFullscreen) ctx.background("slides: full screen", show.requestFullscreen());
    show.focus();
    go(i);
  }

  // THE SLIDES WINDOW as the presenter view sees it: opened (again) on a press, told each slide, how it stands said in one line.
  // (A phone has one screen: none is opened there, the view is for the speaker alone.)
  function windowOf({ look, step, now, here }) {
    const line = h("span", { className: "small", role: "status" });
    const again = h("button", { type: "button", className: "cw-btn", textContent: "Open the slides window" });
    const el = h("div", { className: "win", hidden: matchMedia("(hover: none)").matches }, line, again);
    let win = null;
    const stand = how => {
      if (!here()) return void close();
      again.hidden = how !== "closed";
      line.textContent = { opening: "Opening the slides window…", open: "Your audience sees the slides window", closed: "The slides window is closed." }[how];
    };
    const show = () => win && ctx.background("slides: the slides window", win.toSlide(now()));
    const open = async () => {
      stand("opening");
      try {
        win = await (await ctx.require("slides-window")).open({ look, slide: now(), onStep: step, onState: stand });
        if (!here()) close();
        else if (win) show(); // (moved on while it opened)
        else stand("closed");
      } catch (e) {
        stand("closed");
        line.textContent = await ctx.say(e);
      }
    };
    const close = () => (win && ctx.background("slides: the slides window closed", win.endSlides()), (win = null));
    again.onclick = () => ctx.background("slides: the slides window", open());
    if (!el.hidden) again.click();
    return { el, show, close };
  }

  const clock = ms => {
    const s = Math.floor(ms / 1000);
    const two = n => String(n).padStart(2, "0");
    return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  };
  // THE TIME TAKEN, stopped and begun again; and the time of day.
  function timer() {
    let since = Date.now();
    let before = 0;
    let runs = true;
    const taken = h("span", { className: "time", title: "Time since you began" });
    const day = h("span", { className: "small", title: "The time now" });
    const button = (text, onclick) => h("button", { type: "button", className: "cw-btn", textContent: text, onclick });
    const spent = () => before + (runs ? Date.now() - since : 0);
    const tick = () => ((taken.textContent = clock(spent())), (day.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })));
    const pause = button("Pause", () => ((before = spent()), (since = Date.now()), (runs = !runs), (pause.textContent = runs ? "Pause" : "Go on"), tick()));
    const zero = button("Start from 0", () => ((before = 0), (since = Date.now()), tick()));
    tick();
    return { parts: [taken, pause, zero, day], tick };
  }
  // THE NOTES, in letters the speaker sizes (kept for the next show of this page).
  let size = 20;
  function notesBox() {
    const words = h("div", { className: "words", tabIndex: 0, ariaLabel: "Speaker notes" });
    const sized = by => ((size = Math.max(14, Math.min(44, size + by))), (words.style.fontSize = `${size}px`));
    const letters = (text, label, by) => h("button", { type: "button", className: "cw-btn", textContent: text, title: label, ariaLabel: label, onclick: () => sized(by) });
    sized(0);
    const el = h("section", { className: "said" }, h("div", { className: "bar" }, h("b", { textContent: "Speaker notes" }), letters("A−", "Smaller letters", -3), letters("A+", "Larger letters", 3)), words);
    const show = text => ((words.textContent = text || "No notes for this slide."), words.classList.toggle("none", !text), (words.scrollTop = 0));
    return { el, show };
  }

  // THE PRESENTER VIEW. Steps by its buttons, by keys, and by keys and clicks in the slides window. Escape or End: both close.
  function presenter({ slides: ss, at, look, from }) {
    if (!ss.length) return;
    let i = begin(ss, at);
    const time = timer();
    const notes = notesBox();
    const place = h("b", { role: "status" });
    const [now, after] = [h("div", { className: "stage now" }), h("div", { className: "stage" })];
    const nextWords = h("span", { className: "small" });
    const button = (text, run, more = "") => h("button", { type: "button", className: `cw-btn${more}`, textContent: text, onclick: run });
    const back = button("Back", () => go(i - 1));
    const on = button("Next", () => go(i + 1), " primary");
    const view = h("div", { className: "sd-talk", tabIndex: -1, role: "dialog", ariaLabel: "Presenter view" });
    const win = windowOf({ look, step: by => view.isConnected && go(i + (by < 0 ? -1 : 1)), now: () => ({ layout: ss[i].layout, title: ss[i].title, body: ss[i].body }), here: () => view.isConnected });
    function go(n) {
      i = Math.max(0, Math.min(ss.length - 1, n));
      const next = ss[i + 1];
      place.textContent = `Slide ${i + 1} of ${ss.length}`;
      now.replaceChildren(draw(document, ss[i], look));
      after.hidden = !next;
      after.replaceChildren(...(next ? [draw(document, next, look)] : []));
      nextWords.textContent = next ? "Next" : "This is the last slide.";
      notes.show(ss[i].notes);
      back.disabled = i === 0;
      on.disabled = !next;
      win.show();
    }
    const end = () => (win.close(), view.remove(), removeEventListener("keydown", keys, true));
    const keys = e => {
      const by = stepOf(e);
      if (by) (e.preventDefault(), go(i + by));
      else if (e.key === "Escape") (e.preventDefault(), end());
    };
    view.append(h("div", { className: "top" }, place, ...time.parts, win.el, button("End", end, " end")), now, h("div", { className: "next" }, nextWords, after), notes.el, h("div", { className: "foot" }, back, on));
    document.body.append(view);
    addEventListener("keydown", keys, true);
    ctx.every(view, 1000, () => (from.isConnected ? time.tick() : end()));
    view.focus();
    go(i);
  }
  return { present, presenter };
}
