// READ ALONG, a component: an audio's words as something to read while it plays (`media-view` draws every audio's with it).
// Two shapes, by what it is: LYRICS — each line large, the one sung now standing out and kept in the middle — and a
// TRANSCRIPT — what is said as paragraphs (by who speaks, a pause, or length), each with its time, the words said now
// lit, and a search through all of it. A press on a line or on any words plays from there. Words with NO TIMES are plain
// text: nothing lit, nothing guessed.
//
// It moves by itself only while the reader lets it: scrolled by hand it stays, and a button goes back to where it plays.
// The box scrolls, never the page. An hour of talk is thousands of lines: each is one element, found by halving.
//
//   const r = (await ctx.require("read-along")).create({ media, lyrics, small, player, words, from })
//     // words(text): a line's text as nodes (its <i>, <b>); from(seconds): play from there
//   host.append(r.el)   r.set({ cues, untimed })   r.now(seconds)
export async function start(ctx) {
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-ra { position: relative; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); overflow: hidden; min-width: 0; }
    .cw-ra[hidden] { display: none; }
    .cw-ra .top { display: flex; align-items: center; gap: var(--cw-space-2); padding: 6px var(--cw-space-2); border-bottom: 1px solid var(--cw-line); }
    .cw-ra .top time { color: var(--cw-muted); font-size: var(--cw-text-sm); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .cw-ra .top input { flex: 1; min-width: 0; margin-left: auto; max-width: 320px; }
    .cw-ra .top .found { color: var(--cw-muted); font-size: var(--cw-text-sm); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .cw-ra .top .found:empty, .cw-ra .top [hidden] { display: none; }
    .cw-ra .text { position: relative; overflow-y: auto; max-height: 520px; padding: var(--cw-space-3); }
    .cw-ra .text button { font: inherit; text-align: inherit; background: none; border: 0; box-shadow: none; min-height: 0; padding: 0; margin: 0; color: inherit; cursor: pointer; border-radius: var(--cw-radius-sm); }
    .cw-ra .text button:focus-visible, .cw-ra .text [role=button]:focus-visible { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
    .cw-ra .top [hidden] + input { margin-left: 0; max-width: none; }
    /* (A song's: over its words, so that nothing moves as it comes.) */
    .cw-ra.lyrics .top { padding: 0 10px 0 0; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); background: var(--cw-surface); box-shadow: 0 2px 8px rgba(0, 0, 0, .12); }
    .cw-ra.lyrics .top[hidden] { display: none; }
    /* LYRICS. (Room above and below, so the first line and the last can stand in the middle too.) */
    .cw-ra.lyrics .text { max-height: 440px; padding: var(--cw-space-4) var(--cw-space-5); font-size: var(--cw-text-2xl); line-height: 1.35; font-weight: 650; }
    .cw-ra.lyrics .text > * { display: block; width: 100%; padding: 7px 0; white-space: pre-line; overflow-wrap: anywhere; }
    .cw-ra.lyrics.timed .text > * { color: var(--cw-muted); transition: color .2s; }
    .cw-ra.lyrics.timed .text > *:hover { color: var(--cw-fg); }
    .cw-ra.lyrics.timed .text > .on { color: var(--cw-accent); }
    .cw-ra.lyrics .text > .gap { margin-top: var(--cw-space-4); }
    .cw-ra.lyrics:not(.timed) .text { font-size: var(--cw-text-lg); font-weight: 500; line-height: 1.5; }
    .cw-ra.lyrics:not(.timed) .text > * { padding: 1px 0; }
    /* A TRANSCRIPT. (What is out of sight is not laid out: an hour's is long.) */
    .cw-ra.talk .text { line-height: 1.65; }
    .cw-ra.talk .text > div { display: grid; grid-template-columns: 4.4em minmax(0, 1fr); gap: 0 var(--cw-space-3); padding: 8px 0; content-visibility: auto; contain-intrinsic-size: auto 90px; }
    .cw-ra.talk .text .at { justify-self: start; align-self: start; color: var(--cw-muted); font-size: var(--cw-text-sm); line-height: calc(1.65rem); font-variant-numeric: tabular-nums; }
    .cw-ra.talk .text .at:hover { color: var(--cw-accent); text-decoration: underline; }
    .cw-ra.talk .text p { margin: 0; grid-column: 2; overflow-wrap: anywhere; }
    .cw-ra.talk .text p.who { font-weight: 650; }
    .cw-ra.talk .text p.who + .at { grid-row: 1; grid-column: 1; }
    .cw-ra.talk:not(.timed) .text > div { grid-template-columns: minmax(0, 1fr); }
    .cw-ra.talk:not(.timed) .text p { grid-column: 1; }
    .cw-ra.talk .text p span { border-radius: 3px; }
    .cw-ra.talk.timed .text p span { cursor: pointer; }
    .cw-ra.talk.timed .text p span:hover { background: var(--cw-hover); }
    .cw-ra.talk .text p span.on { background: var(--cw-accent-soft); box-shadow: 0 0 0 2px var(--cw-accent-soft); }
    .cw-ra.talk .text p span.hit { text-decoration: underline 2px var(--cw-accent); text-underline-offset: 3px; }
    .cw-ra.talk .text p span.hit.at-hit { background: var(--cw-accent); color: var(--cw-accent-fg); text-decoration: none; }
    .cw-ra .foot { position: absolute; left: 8px; right: 8px; bottom: 12px; z-index: 1; display: flex; justify-content: center; align-items: center; gap: 8px; pointer-events: none; }
    .cw-ra .foot > * { pointer-events: auto; }
    .cw-ra .back { box-shadow: 0 4px 14px rgba(0, 0, 0, .18); white-space: nowrap; }
    .cw-ra .back.back, .cw-ra .back.back:hover { background: var(--cw-surface); border-radius: var(--cw-radius-pill); }
    .cw-ra .back.back[hidden] { display: none; }
    /* SMALL: inside a post or a comment. */
    .cw-ra.small .text { max-height: 300px; }
    .cw-ra.small.lyrics .text { font-size: var(--cw-text-lg); padding: var(--cw-space-3); }
    @media (max-width: 640px) {
      .cw-ra .text { max-height: 440px; }
      .cw-ra.lyrics .text { padding: var(--cw-space-3); font-size: var(--cw-text-xl); }
      .cw-ra.talk .text > div { grid-template-columns: auto minmax(0, 1fr); }
      .cw-ra.talk .text p { grid-column: 1 / -1; }
      .cw-ra.talk .text p.who { grid-column: 1; }
      .cw-ra.talk .text p.who + .at { grid-row: 1; grid-column: 2; }
      .cw-ra .top input { font-size: 16px; }
    }
}`;
  document.head.append(style);
  const { h, icon } = await ctx.require("theme");
  const clock = s => {
    s = Math.max(0, Math.floor(s || 0));
    const p = n => String(n).padStart(2, "0");
    return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`;
  };
  const plain = t => String(t).replace(/<[^<>]*>/g, "").replace(/\s+/g, " ").trim();
  // (Found whatever its accents and capitals: "cafe" finds "Café".)
  const fold = t => plain(t).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const speakerOf = text => /^\s*<v(?:\.[^\s>]*)?\s+([^>]+)>/i.exec(text)?.[1].trim() ?? null;

  // THE PARAGRAPHS of a talk: a new one where someone else speaks, after a pause, or once it is long and a sentence ends.
  function paragraphs(cues, untimed) {
    const out = [];
    let p = null;
    let who = null;
    cues.forEach((c, i) => {
      const said = speakerOf(c.text);
      const before = cues[i - 1];
      const ended = before && /[.?!…。？！]["'”’)]*$/.test(plain(before.text));
      const fresh = !p || (said && said !== who) || c.gap || (!untimed && c.start - before.end >= 2) || (p.size > 420 && ended) || p.size > 900;
      if (fresh) out.push((p = { from: i, to: i, size: 0, who: said && said !== who ? said : null }));
      if (said) who = said;
      p.to = i;
      p.size += plain(c.text).length + 1;
    });
    return out;
  }

  function create({ media, lyrics = false, small = false, player = null, alone = true, words, from }) {
    let cues = [];
    let untimed = false;
    let ends = []; // when nothing before each line goes on any more: the last end so far
    let els = [];
    let lit = [];
    let last = -1; // the line begun last
    let follow = true;
    const text = h("div", { className: "text" });
    const at = h("time");
    const go = h("button", { type: "button", className: "cw-btn icon", title: "Play", ariaLabel: "Play" }, icon("play"));
    const back = h("button", { type: "button", className: "cw-btn back", hidden: true, textContent: lyrics ? "Go to the line sung now" : "Go to what is said now" });
    const find = h("input", { type: "search", placeholder: "Search the transcript", ariaLabel: "Search the transcript", autocomplete: "off" });
    const found = h("span", { className: "found", role: "status" });
    const step = (name, title, by) => h("button", { type: "button", className: "cw-btn icon", title, ariaLabel: title, hidden: true, onclick: () => hop(by) }, icon(name));
    const [prev, next] = [step("up", "The one before", -1), step("down", "The next one", 1)];
    const top = h("div", { className: "top" }, go, at, ...(lyrics ? [] : [find, found, prev, next]));
    const el = h("div", { className: `cw-ra ${lyrics ? "lyrics" : "talk"}${small ? " small" : ""}` }, ...(lyrics ? [] : [top]), text, h("div", { className: "foot" }, lyrics ? top : null, back));

    // PLAY and PAUSE beside the words: the player itself is out of sight once one reads down the page.
    go.onclick = () => (media.paused ? from(media.currentTime) : media.pause());
    // (Only while the player is out of sight: one play button at a time on the screen.)
    const beside = seen => ((go.hidden = at.hidden = seen), lyrics && (top.hidden = seen));
    // (…and none where the page's player bar comes then: `alone` false.)
    if (!alone) beside(true);
    else if (player) beside(true), new IntersectionObserver(es => beside(es.at(-1).isIntersecting), { threshold: 0.5 }).observe(player);
    const state = () => {
      const on = !media.paused;
      go.title = go.ariaLabel = on ? "Pause" : "Play";
      go.replaceChildren(icon(on ? "pause" : "play"));
    };
    for (const ev of ["play", "pause", "ended"]) media.addEventListener(ev, state);

    // KEPT IN SIGHT, in its own box, while nobody scrolls it.
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const show = (e, smooth = true) => {
      const by = () => {
        const [box, r] = [text.getBoundingClientRect(), e.getBoundingClientRect()];
        return r.top - box.top - (box.height - r.height) / (lyrics ? 2 : 3);
      };
      // (Far off: at once, and again once what is there is laid out, since heights out of sight are only a guess.)
      const near = Math.abs(by()) < text.clientHeight * 1.5;
      text.scrollBy({ top: by(), behavior: near && smooth && !still.matches ? "smooth" : "auto" });
      if (!near) requestAnimationFrame(() => text.scrollBy({ top: by() }));
    };
    const letGo = () => {
      if (!follow || untimed || !media.currentTime || text.scrollHeight <= text.clientHeight + 4) return;
      follow = false;
      back.hidden = false;
    };
    for (const ev of ["wheel", "touchmove"]) text.addEventListener(ev, letGo, { passive: true });
    text.addEventListener("keydown", e => ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key) && letGo());
    // (The scroll bar itself, dragged.)
    text.addEventListener("pointerdown", e => e.target === text && e.offsetX > text.clientWidth && letGo());
    const again = () => {
      follow = true;
      back.hidden = true;
      const e = els[lit[0] ?? last];
      if (e) show(e);
    };
    back.onclick = again;
    const playFrom = i => {
      if (untimed || !cues[i]) return;
      follow = true;
      back.hidden = true;
      from(cues[i].start);
    };

    // WHAT IS SAID NOW: from the last line begun, back to where nothing earlier still goes on.
    const during = t => {
      let [lo, hi] = [0, cues.length];
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cues[mid].start <= t) lo = mid + 1;
        else hi = mid;
      }
      last = lo - 1;
      const on = [];
      for (let i = lo - 1; i >= 0 && ends[i] > t; i--) if (cues[i].end > t) on.unshift(i);
      return on;
    };
    let second = -1;
    function now(t) {
      if (Math.floor(t) !== second) at.textContent = clock((second = Math.floor(t)));
      if (untimed) return;
      const on = during(t);
      if (on.join() === lit.join()) return;
      // (A pause in a song keeps its last line in place: nothing jumps back.)
      for (const i of lit) els[i]?.classList.remove("on"), els[i]?.removeAttribute("aria-current");
      lit = on;
      for (const i of on) els[i]?.classList.add("on"), els[i]?.setAttribute("aria-current", "true");
      if (follow && on.length && !media.paused) show(els[on[0]]);
    }

    // (Between two lines a space, but not in a script written without them.)
    const TIGHT = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef。、]/;
    const between = i => (TIGHT.test(plain(cues[i].text).slice(-1)) && TIGHT.test(plain(cues[i + 1]?.text ?? "").slice(0, 1)) ? "" : " ");

    // SEARCHED: across lines (a phrase goes over the end of one), each place named by the lines it is in.
    let hits = [];
    let here = -1;
    let index = null;
    const mark = () => {
      found.textContent = !find.value.trim() ? "" : hits.length ? `${here + 1} of ${hits.length}` : "Not found";
      prev.hidden = next.hidden = hits.length < 2;
      for (const e of text.querySelectorAll(".at-hit")) e.classList.remove("at-hit");
      for (const i of hits[here] ?? []) els[i].classList.add("at-hit");
    };
    const hop = by => {
      if (!hits.length) return;
      here = (here + by + hits.length) % hits.length;
      mark();
      letGo();
      show(els[hits[here][0]], false);
    };
    const search = () => {
      for (const e of text.querySelectorAll(".hit")) e.classList.remove("hit");
      hits = [];
      const q = fold(find.value);
      if (q) {
        if (!index) {
          index = { text: "", starts: [] };
          cues.forEach((c, i) => (index.starts.push(index.text.length), (index.text += fold(c.text) + between(i))));
        }
        let line = 0;
        for (let i = index.text.indexOf(q); i >= 0; i = index.text.indexOf(q, i + q.length)) {
          while (index.starts[line + 1] <= i) line++;
          const over = [line];
          for (let k = line + 1; index.starts[k] < i + q.length; k++) over.push(k);
          hits.push(over);
          for (const k of over) els[k].classList.add("hit");
        }
      }
      // (The first from where one is listening: what is looked for is more often ahead.)
      here = hits.length ? Math.max(0, hits.findIndex(o => cues[o[0]].end > media.currentTime)) : -1;
      mark();
      if (hits.length) letGo(), show(els[hits[here][0]], false);
    };
    let typed = null;
    find.oninput = () => (clearTimeout(typed), (typed = setTimeout(search, 150)));
    find.onkeydown = e => {
      if (e.key === "Enter") e.preventDefault(), hop(e.shiftKey ? -1 : 1);
      if (e.key === "Escape" && find.value) e.preventDefault(), (find.value = ""), search();
    };

    function set({ cues: given, untimed: no = false }) {
      cues = given;
      untimed = no;
      let end = 0;
      ends = cues.map(c => (end = Math.max(end, c.end)));
      last = -1;
      lit = [];
      index = null;
      el.classList.toggle("timed", !untimed);
      if (lyrics) {
        els = cues.map((c, i) => h(untimed ? "div" : "button", { ...(untimed ? {} : { type: "button", onclick: () => playFrom(i) }), className: c.gap || (!untimed && i && c.start - cues[i - 1].end >= 3) ? "gap" : "" }, words(c.text)));
        text.replaceChildren(...els);
      } else {
        els = cues.map((c, i) => h("span", { onclick: () => playFrom(i) }, words(c.text.replace(/^\s*<v[^>]*>/i, ""))));
        text.replaceChildren(...paragraphs(cues, untimed).map(p =>
          h("div", {},
            p.who ? h("p", { className: "who", textContent: p.who }) : null,
            untimed ? null : h("button", { type: "button", className: "at", title: "Play from here", textContent: clock(cues[p.from].start), onclick: () => playFrom(p.from) }),
            h("p", {}, ...els.slice(p.from, p.to + 1).flatMap((e, k) => [e, between(p.from + k)])),
          )));
      }
      el.hidden = !cues.length;
      if (find.value.trim()) search();
      second = -1;
      state();
      now(media.currentTime);
    }
    return { el, set, now };
  }
  return { create };
}
