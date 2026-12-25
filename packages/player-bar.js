// PLAYER BAR, a component: what is playing (`now-playing`), at the foot of the page over the dock, whatever app is open:
// its cover and title, shuffle · before · play · next · repeat, the timeline, speed, sound, the QUEUE, and an × that ends
// it. Opened (a press on its cover or title), it is the cover large with the same controls ON it, beside its lyrics or its
// transcript. A VIDEO is a small window at the page's corner instead, its controls on its picture.
// ONE SET OF CONTROLS at a time: where the cover of what plays is on the screen with its own, there is no bar.
//
//   (await ctx.require("player-bar")).mount(el)   // by the dock (`footer`)
export async function start(ctx) {
  const [now, theme, chrome] = await Promise.all(["now-playing", "theme", "player-chrome"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const style = document.createElement("style");
  style.textContent = `@layer components {
    .cw-np.cw-np, .cw-np-open.cw-np-open, .cw-np-float.cw-np-float, .cw-np-q.cw-np-q { margin: 0; }
    .cw-np { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1fr); align-items: center; gap: var(--cw-space-4); height: 68px; box-sizing: border-box; padding: 0 var(--cw-gutter); background: var(--cw-surface); border-bottom: 1px solid var(--cw-line); }
    :root:has(.cw-np:not([hidden])) { --cw-np-h: 68px; }
    .cw-np.cw-np button { display: inline-grid; place-items: center; width: 36px; height: 36px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: none; box-shadow: none; color: var(--cw-fg); font-size: 1.1rem; cursor: pointer; }
    .cw-np.cw-np button:hover { background: var(--cw-hover); }
    .cw-np.cw-np button:disabled { opacity: .35; cursor: default; background: none; }
    .cw-np button > span > svg:not(.cw-i) { width: 22px; height: 22px; fill: currentColor; }
    .cw-np.cw-np button.go { background: var(--cw-fg); color: var(--cw-bg); }
    .cw-np.cw-np button.open { display: grid; grid-template-columns: 48px minmax(0, 1fr); place-items: center stretch; gap: 12px; width: auto; max-width: 100%; height: 56px; justify-self: start; padding: 4px 10px 4px 4px; border-radius: var(--cw-radius-sm); text-align: left; font: inherit; }
    .cw-np .pic { display: grid; place-items: center; width: 48px; height: 48px; overflow: hidden; border-radius: var(--cw-radius-sm); background: var(--cw-accent-soft); color: var(--cw-accent); font-size: 1.4rem; }
    .cw-np .pic img { width: 100%; height: 100%; object-fit: cover; }
    .cw-np .name { display: grid; min-width: 0; line-height: 1.35; }
    .cw-np .name > * { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .cw-np .name small { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-np .mid { display: flex; align-items: center; gap: 6px; }
    .cw-np .mid time { color: var(--cw-muted); font-size: var(--cw-text-xs); font-variant-numeric: tabular-nums; min-width: 3.2em; text-align: center; }
    .cw-np .end { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
    .cw-np.cw-np .end .rate { width: auto; min-width: 44px; padding: 0 8px; border-radius: 999px; font: inherit; font-size: var(--cw-text-sm); font-weight: 700; }
    .cw-np.cw-np input[type=range] { -webkit-appearance: none; appearance: none; flex: 1; min-width: 0; height: 16px; min-height: 0; margin: 0; padding: 0; border: 0; box-shadow: none; cursor: pointer;
      background: linear-gradient(var(--cw-accent), var(--cw-accent)) 0 50% / var(--v, 0%) 4px no-repeat, linear-gradient(var(--cw-line), var(--cw-line)) 0 50% / 100% 4px no-repeat; }
    .cw-np.cw-np .end input[type=range] { flex: 0 1 84px; }
    .cw-np input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--cw-accent); border: 0; }
    .cw-np input[type=range]::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: var(--cw-accent); border: 0; }
    .cw-np .thin { display: none; }
    /* A PHONE: small, a line for how far it is; the rest is on the opened one. */
    @media (max-width: 760px) {
      .cw-np { position: relative; grid-template-columns: minmax(0, 1fr) auto auto; gap: 2px; height: 60px; padding: 0 6px; }
      :root:has(.cw-np:not([hidden])) { --cw-np-h: 60px; }
      .cw-np.cw-np button { width: 44px; height: 44px; }
      .cw-np.cw-np button.open { grid-template-columns: 42px minmax(0, 1fr); width: 100%; height: 52px; }
      .cw-np .pic { width: 42px; height: 42px; }
      .cw-np .mid input, .cw-np .mid time, .cw-np .mid .prev, .cw-np .mid .way, .cw-np .end > :not(.x) { display: none; }
      .cw-np .thin { display: block; position: absolute; left: 0; bottom: 0; height: 2px; width: var(--v, 0%); background: var(--cw-accent); }
    }
    .cw-np.cw-np button.on, .cw-np-more.cw-np-more button.on { color: var(--cw-accent); }
    .one { position: relative; } .one::after { content: "1"; position: absolute; right: 4px; top: 3px; font-size: 10px; font-weight: 700; }
    .cw-np-more { display: flex; gap: 4px; }
    .cw-np-more.cw-np-more button { display: inline-grid; place-items: center; width: 44px; height: 44px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: none; box-shadow: none; color: var(--cw-fg); font-size: 1.2rem; cursor: pointer; }
    .cw-np-more.cw-np-more button:hover { background: var(--cw-hover); }
    /* A VIDEO's small window. */
    .cw-np-float { position: fixed; z-index: 43; right: var(--cw-gutter); bottom: calc(var(--cw-dock-h) + 12px); width: min(380px, 100vw - 2 * var(--cw-gutter)); overflow: hidden; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); box-shadow: var(--cw-shadow-lg); }
    .cw-np-float .cw-mv > :not(.cw-pc):not(.note) { display: none; }
    .cw-np-float .cw-mv > .note { padding: 2px 10px; }
    .cw-np-float .cw-mv > .note:empty { display: none; }
    .cw-np-float .cw-pc { border-radius: 0; max-height: 46dvh; }
    .cw-np-float .top { display: flex; align-items: center; gap: 2px; padding: 2px 4px 2px 12px; }
    .cw-np-float .top a, .cw-np-float .top b { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: inherit; font-weight: 600; text-decoration: none; }
    .cw-np-float .top a:hover { text-decoration: underline; }
    @media (max-width: 760px) { .cw-np-float { right: 8px; bottom: calc(var(--cw-dock-h) + 8px); width: min(270px, 100vw - 16px); } .cw-np-float .cw-pc .cw-pc-row .time, .cw-np-float .cw-pc .cw-pc-row .sound { display: none; } }
    /* THE QUEUE. */
    .cw-np-q { position: fixed; z-index: 64; right: var(--cw-gutter); bottom: calc(var(--cw-dock-h) + var(--cw-np-h, 0px) + 8px); display: grid; grid-template-rows: auto minmax(0, 1fr); width: min(400px, 100vw - 16px); max-height: min(560px, 100dvh - 200px); box-sizing: border-box; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); box-shadow: var(--cw-shadow-lg); }
    .cw-np-q .head { display: flex; align-items: center; justify-content: space-between; padding: 6px 6px 6px var(--cw-space-3); border-bottom: 1px solid var(--cw-line); }
    .cw-np-q.cw-np-q .keep { width: auto; height: 36px; align-self: center; padding: 0 12px; border-radius: 999px; font: inherit; font-size: var(--cw-text-sm); font-weight: 600; }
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
    /* OPENED: over the app, the header and the dock still there; on a phone, the whole screen. */
    .cw-np-open { position: fixed; z-index: 42; top: var(--cw-bar-now, var(--cw-bar)); left: 0; right: 0; bottom: var(--cw-dock-h); overflow-y: auto; box-sizing: border-box; padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); background: var(--cw-bg); border-top: 1px solid var(--cw-line); }
    .cw-np-open .in { display: grid; grid-template-columns: minmax(0, 440px) minmax(0, 1fr); gap: var(--cw-space-3) var(--cw-space-5); max-width: 1100px; margin: 0 auto; align-items: start; }
    .cw-np-open .in > .down { grid-column: 1 / -1; justify-self: start; }
    .cw-np-open .left { display: grid; gap: var(--cw-space-3); min-width: 0; }
    .cw-np-open .cw-mv .cw-pc.audio, .cw-np-open .cw-mv .cover.audio { width: min(100%, 100dvh - 300px); min-width: min(100%, 280px); }
    .cw-np-open .cw-mv .tags { display: none; }
    .cw-np-open h2 { margin: 0; font-size: 1.5rem; overflow-wrap: anywhere; }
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
  const glyph = k => h("span", { style: "display:contents", innerHTML: chrome.ICON[k] });
  const btn = (name, k, run, cls = "") => h("button", { type: "button", className: cls, title: name, ariaLabel: name, onclick: run }, glyph(k));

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
    ctx.background("player-bar: mine", ctx.require("space").then(async s => (keep.hidden = !(await s.me()))));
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
          ctx.background("player-bar: queue", now.called(e).then(x => ((title.textContent = x.title), (sub.textContent = x.sub), x.cover && pic.replaceChildren(h("img", { src: x.cover, alt: "" })))));
        }
        return h("li", { className: i === pos ? "now" : "" }, rows.get(e.id), h("span", { className: "cw-np-more" }, small("Earlier", "up", () => now.move(e.id, -1), i === 0), small("Later", "down", () => now.move(e.id, 1), i === es.length - 1), i === pos ? null : small("Take out", "close", () => now.drop(e.id))));
      }));
    };
    document.body.append(box);
    addEventListener("craftworks:queue", draw);
    draw();
    list.children[now.queue().pos]?.scrollIntoView({ block: "nearest" });
  }
  addEventListener("keydown", e => e.key === "Escape" && panel(false));
  addEventListener("pointerdown", e => q && !q.contains(e.target) && !e.target.closest?.(".q, .cw-ask") && panel(false));

  // A VIDEO's window: one for the page's life, so what plays in it is never moved (that would stop it).
  const pic = h("div");
  const top = h("div", { className: "top" });
  const float = h("section", { className: "cw-np-float", ariaLabel: "Player", hidden: true }, pic, top);
  document.body.append(float);
  now.stage(pic);
  const windowed = x => {
    float.hidden = !x?.video;
    if (!x?.video) return top.replaceChildren();
    top.replaceChildren(x.href ? h("a", { href: x.href, title: "Open its page", textContent: x.title }) : h("b", { textContent: x.title }), h("span", { className: "cw-np-more" }, ways().queue, h("button", { type: "button", title: "Stop and close", ariaLabel: "Stop and close the player", onclick: () => ctx.background("player-bar: close", now.close()) }, icon("close"))));
  };

  function mount(el) {
    const t = () => now.track();
    let m = null; // the media of what plays
    let bar = null;
    let opened = null;
    const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];
    function build() {
      const x = t();
      m = now.media({ file: x.file, item: x.item, outside: x.outside });
      const go = btn("Pause", "pause", () => (m.paused ? ctx.background("player-bar: play", m.play()) : m.pause()), "go");
      const prev = btn("Previous", "prev", () => m.step(-1), "prev");
      const next = btn("Next", "next", () => m.step(1), "next");
      const line = h("input", { type: "range", min: 0, max: 1000, value: 0, ariaLabel: "Seek" });
      const [at, of] = [h("time"), h("time")];
      const rate = h("button", { type: "button", className: "rate", title: "Speed", onclick: () => (m.playbackRate = SPEEDS[(SPEEDS.indexOf(m.playbackRate) + 1) % SPEEDS.length]) });
      const mute = btn("Mute", "sound", () => (m.muted = !m.muted));
      const vol = h("input", { type: "range", min: 0, max: 1, step: 0.05, ariaLabel: "Volume", oninput: () => ((m.volume = Number(vol.value)), m.muted && (m.muted = false)) });
      const sub = h("small");
      const w = ways();
      const x_ = h("button", { type: "button", className: "x", title: "Stop and close", ariaLabel: "Stop and close the player", onclick: () => ctx.background("player-bar: close", now.close()) }, icon("close"));
      const el = h("section", { className: "cw-np", ariaLabel: "Player" },
        h("button", { type: "button", className: "open", title: "Open the player", onclick: open }, h("span", { className: "pic" }, x.cover ? h("img", { src: x.cover, alt: "" }) : icon("audio")), h("span", { className: "name" }, h("b", { textContent: x.title }), sub)),
        h("div", { className: "mid" }, w.shuffle, prev, go, next, w.repeat, at, line, of),
        h("div", { className: "end" }, rate, mute, vol, w.queue, h("button", { type: "button", title: "Open the player", ariaLabel: "Open the player", onclick: open }, icon("up")), x_),
        h("i", { className: "thin" }));
      m.at = el;
      let dragging = false;
      line.oninput = () => ((dragging = true), (at.textContent = chrome.clock((line.value / 1000) * m.duration)), line.style.setProperty("--v", `${line.value / 10}%`));
      line.onchange = () => ((dragging = false), (m.currentTime = (line.value / 1000) * m.duration));
      const put = (b, k, name) => b.dataset.k !== k && ((b.dataset.k = k), b.replaceChildren(glyph(k)), (b.title = b.ariaLabel = name));
      const draw = () => {
        const d = m.duration || 0;
        const p = d ? (100 * m.currentTime) / d : 0;
        el.style.setProperty("--v", `${p}%`);
        if (!dragging) (line.value = 10 * p), line.style.setProperty("--v", `${p}%`), (at.textContent = chrome.clock(m.currentTime));
        of.textContent = chrome.clock(d);
        put(go, m.paused ? "play" : "pause", m.paused ? "Play" : "Pause");
        put(mute, m.muted || !m.volume ? "muted" : "sound", m.muted ? "Unmute" : "Mute");
        vol.value = m.muted ? 0 : m.volume;
        vol.style.setProperty("--v", `${100 * vol.value}%`);
        rate.textContent = `${m.playbackRate}×`;
        prev.disabled = !m.steps.prev;
        next.disabled = !m.steps.next;
        sub.textContent = m.note || x.sub;
      };
      for (const ev of ["timeupdate", "play", "pause", "durationchange", "volumechange", "ratechange", "steps", "note"]) m.addEventListener(ev, draw);
      draw();
      return el;
    }

    // OPENED: the one view of an audio (`media-view`), large, its words beside it.
    function open() {
      const page = h("section", { className: "cw-np-open", role: "dialog", ariaLabel: "Player" });
      const close = () => {
        if (opened !== page) return;
        opened = null;
        page.remove();
        removeEventListener("keydown", onKey);
        removeEventListener("hashchange", close);
        draw();
      };
      const onKey = e => e.key === "Escape" && close();
      page.shut = close;
      opened?.shut();
      opened = page;
      addEventListener("keydown", onKey);
      addEventListener("hashchange", close);
      document.body.append(page);
      ctx.background("player-bar: open", fill(page));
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
      ctx.background("player-bar: words", v.prepare());
    }

    let key = null;
    function draw() {
      if (!el.isConnected) return false;
      const x = t();
      if (x?.key !== key) {
        key = x?.key ?? null;
        bar = x && !x.video ? build() : null;
        windowed(x);
        el.replaceChildren(...(bar ? [bar] : []));
        if (opened) bar ? ctx.background("player-bar: next", fill(opened)) : opened.shut();
      }
      if (bar) bar.hidden = !!opened || now.covered();
    }
    ctx.background("player-bar: following", now.onChange(draw));
  }
  return { mount };
}
