// SLIDES WINDOW, a service of the PAGE (an app's frame opens no window): the slides alone in a window of their own, for the
// screen the audience sees or to share in a call, while the speaker has the presenter view (`slide-show`).
//
//   const w = await (await ctx.require("slides-window")).open({ look, slide, onStep(±1), onState("open" | "closed") })
//   w.toSlide({ layout, title, body })   w.endSlides()         // null: the person did not let it open
//
// WHAT AN APP CAN PUT IN IT: one slide's words and three colours, drawn by this page's own code (`slide-look`). The window asks
// nothing of the network (its CSP) and loads nothing of the app's, so it carries nothing out.
// (Freenet gives the site no origin, so the window cannot be reached into: it is a page of its own, and the two send each
// other messages — `window.open("")` is refused its `document`, measured 2027-01-02.)
const COLOUR = /^#[0-9a-f]{6}$/i;
// ONE SLIDE as plain words and colours, nothing else of what was given (pure; tested: tools/slides-window.test.mjs).
export function plainSlide(s, look) {
  const text = v => String(v ?? "").slice(0, 20000);
  const colour = (v, or) => (COLOUR.test(v ?? "") ? v : or);
  return { slide: { layout: text(s?.layout).slice(0, 20), title: text(s?.title), body: text(s?.body) }, look: { bg: colour(look?.bg, "#ffffff"), fg: colour(look?.fg, "#202124"), accent: colour(look?.accent, "#1a73e8") } };
}

// WHAT RUNS IN THE WINDOW: draws what its opener sends; a click takes it full screen, then goes on; keys step.
function inWindow(draw) {
  const page = window.opener;
  const stage = document.querySelector(".stage");
  const hint = document.querySelector(".hint");
  const step = by => page.postMessage({ step: by }, "*");
  let quiet = 0;
  // (Said at first and when the mouse moves, then out of the audience's sight.)
  const say = () => {
    hint.hidden = !!document.fullscreenElement;
    document.body.style.cursor = "";
    clearTimeout(quiet);
    quiet = setTimeout(() => ((hint.hidden = true), (document.body.style.cursor = "none")), 8000);
  };
  addEventListener("message", e => {
    if (e.source !== page || !e.data?.slide) return;
    document.body.style.fontFamily = e.data.font;
    stage.replaceChildren(draw(document, e.data.slide, e.data.look));
  });
  addEventListener("mousemove", say);
  document.addEventListener("fullscreenchange", say);
  addEventListener("click", () => (document.fullscreenElement || !document.fullscreenEnabled ? step(1) : void document.documentElement.requestFullscreen()));
  document.addEventListener("fullscreenerror", () => step(1)); // (refused: a click goes on)
  addEventListener("keydown", e => {
    const by = ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key) ? 1 : ["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key) ? -1 : 0;
    if (by && !e.ctrlKey && !e.metaKey && !e.altKey) (e.preventDefault(), step(by));
  });
  say();
  page.postMessage({ ready: true }, "*");
}

export async function start(ctx) {
  const { draw, CSS } = await ctx.require("slide-look");
  const theme = await ctx.require("theme");
  const h = theme.h;
  const html = () => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>Slides</title><style>html, body { margin: 0; background: #000; } ${CSS} .sd-show .hint { left: 0; right: 0; text-align: center; font-size: 15px; color: #fff; } .sd-show .hint span { background: rgba(0,0,0,.75); padding: 6px 14px; border-radius: 6px; } .hint[hidden] { display: none; }</style></head><body><div class="sd-show"><div class="stage"></div><div class="hint"><span>Move this window to the screen your audience sees, then click it for full screen.</span></div></div><script>(${inWindow})(${draw})</script></body></html>`;
  const opened = url => window.open(url, "_blank", "popup,width=960,height=540");
  // THE BROWSER REFUSED IT (some count a press in an app's frame as none): asked once more, by a press on the page itself.
  async function pressed(url) {
    let w = null;
    const d = h("dialog", { className: "cw-sheet" });
    const go = h("button", { type: "button", className: "cw-btn primary", textContent: "Open it", onclick: () => ((w = opened(url)), d.close()) });
    const no = h("button", { type: "button", className: "cw-btn", textContent: "Without it", onclick: () => d.close() });
    d.append(h("h3", { textContent: "Open the slides window?" }), h("p", { className: "note", textContent: "Your browser held it back. It shows the slides to your audience, without your notes." }), h("div", { className: "tools" }, no, go));
    document.body.append(d);
    d.showModal();
    await new Promise(done => d.addEventListener("close", done, { once: true }));
    d.remove();
    return w;
  }

  let end = null; // (the one that is open)
  async function open({ look, slide, onStep, onState }) {
    end?.();
    const url = URL.createObjectURL(new Blob([html()], { type: "text/html" }));
    const w = opened(url) ?? (await pressed(url));
    if (!w) return URL.revokeObjectURL(url), null;
    let last = slide;
    let ready = false;
    const send = () => ready && w.postMessage({ ...plainSlide(last, look), font: getComputedStyle(document.body).fontFamily }, "*");
    const told = e => {
      if (e.source !== w) return;
      if (e.data?.ready) (URL.revokeObjectURL(url), (ready = true), send(), onState("open"));
      else if (e.data?.step) onStep(e.data.step < 0 ? -1 : 1);
    };
    const over = () => (stop(), removeEventListener("message", told), removeEventListener("pagehide", over), URL.revokeObjectURL(url), (end = end === over ? null : end), w.close());
    // (Closed by the person: said. The app gone from the page — its callback answers false —: the window goes with it.)
    const stop = ctx.every(null, 1000, () => {
      if (w.closed) (over(), onState("closed"));
      else if (ready && onState("open") === false) over();
    });
    addEventListener("message", told);
    addEventListener("pagehide", over);
    end = over;
    return { toSlide: s => ((last = s), send(), true), endSlides: () => (over(), true) };
  }
  return { open };
}
