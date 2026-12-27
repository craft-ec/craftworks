// PLAY ROW, a component: a ▶ on the picture of a list's row (a track, a video in a playlist), which plays it there, in
// its list, wherever the player is (`now-playing`); pressed again it pauses. The row itself still opens its page.
//
//   const plays = (await ctx.require("play-row")).create({ list: () => refs })   // what plays after it: the list shown
//   plays.on(row, item)   // the row with its ▶; the row as it was when the item has nothing that plays
//   plays.fileOf(item)    // what of it plays, or null
//   plays.clear()         // its rows are drawn again: the ones before are told nothing more
export async function start(ctx) {
  const [now, kinds, theme] = await Promise.all(["now-playing", "kinds", "theme"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const style = document.createElement("style");
  style.textContent = `@layer components {
    .cw-plays { position: relative; min-width: 0; }
    .cw-plays.cw-plays > .go { position: absolute; left: var(--cw-space-2); top: calc(50% - 22px); display: grid; place-items: center; width: 44px; height: 44px; min-height: 0; padding: 0; border: 0; border-radius: var(--cw-radius-sm); background: rgba(0, 0, 0, .45); color: #fff; font-size: var(--cw-text-lg); cursor: pointer; opacity: 0; }
    .cw-plays.cw-plays:hover > .go, .cw-plays.cw-plays > .go:focus-visible, .cw-plays.cw-plays.on > .go { opacity: 1; }
    @media (hover: none) { .cw-plays.cw-plays > .go { opacity: 1; } }
    .cw-plays.on .n > b { color: var(--cw-accent); }
}`;
  document.head.append(style);
  const PLAYS = new Set(["audio", "video"]);
  // (Of an audio or a video item alone: a post with a song in it is read, not played.)
  const fileOf = it => (PLAYS.has(kinds.domain(it?.kind)) ? (it.files?.find(f => PLAYS.has(kinds.mediaOf(f)?.domain)) ?? null) : null);

  function create({ list = () => null } = {}) {
    const rows = new Map(); // what plays → how its row is told
    let playing = null; // what plays now, as told
    ctx.background("play-row: playing", now.onChange(s => ((playing = s), rows.forEach((f, k) => f(s?.key === k ? s : null)))));
    function on(row, it) {
      const file = fileOf(it);
      if (!file) return row;
      const key = now.keyOf(file);
      const go = h("button", { type: "button", className: "go" });
      const wrap = h("div", { className: "cw-plays" }, row, go);
      let m = null;
      const draw = () => {
        const runs = !!m && !m.paused;
        go.title = go.ariaLabel = `${runs ? "Pause" : "Play"} ${it.title || "it"}`;
        go.replaceChildren(icon(runs ? "pause" : "play"));
        wrap.classList.toggle("on", !!m);
      };
      rows.set(key, s => ((m = s), draw()));
      m = playing?.key === key ? playing : null;
      draw();
      go.onclick = () => ctx.background("play-row: play", (m ? now.toggle() : now.play({ file, item: it.ref, outside: null }, { list: list() })).catch(e => ctx.failed("play-row", e)));
      return wrap;
    }
    return { on, fileOf, clear: () => rows.clear() };
  }
  return { create, fileOf };
}
