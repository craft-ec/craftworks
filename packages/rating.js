// CONTENT RATING, a component: what an item is said to hold (`kinds.RATINGS`: Mature, Adult, or nothing said), the one way
// everywhere: chosen in every form, marked on everything shown, and what was left out said. The rule itself is not here:
// what an item's rating is, is `kinds.ratingOf`; whether THIS person is shown it, `items.covered` (and every feed).
//
//   const rating = await ctx.require("rating");
//   const r = rating.picker({ value: "mature", fold })   // the choice, for a form: { el, value() → null | "mature" | "adult", set(v) }
//   rating.picker({ value: undefined, leave: true })   // for several at once: "Leave as they are" first (value(): undefined)
//   rating.mark(it)        // "18+" or "Adult" beside its name (`it`: an item, or a rating); null where nothing is said
//                          // (`{ alone: true }`: among other marks, not after a name)
//   rating.left(its)       // "3 songs hidden by your content settings, Change" (`its`: items, or how many); null for none
//   rating.choice(id, now, set)   // Settings: show or hide one of them (`set(shown)`: saved)
//   rating.gate(it, show)  // in place of one that is hidden, opened by its link: said, and shown on asking (`show()`)
export async function start(ctx) {
  const [theme, kinds] = await Promise.all([ctx.require("theme"), ctx.require("kinds")]);
  const { h, icon } = theme;
  const R = kinds.RATINGS;
  document.head.append(h("style", { textContent: `@layer components {
    .cw-rating { display: grid; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); overflow: hidden; margin: 0; padding: 0; min-width: 0; }
    .cw-rating label { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 12px; padding: 11px 14px; border-top: 1px solid var(--cw-line); cursor: pointer; font-size: inherit; font-weight: 400; }
    .cw-rating label:first-child { border-top: 0; }
    .cw-rating label:hover { background: var(--cw-hover); }
    .cw-rating label:has(input:checked) { background: var(--cw-accent-soft); }
    .cw-rating label:has(input:focus-visible) { outline: 2px solid var(--cw-accent); outline-offset: -2px; }
    .cw-rating input { width: 18px; height: 18px; margin: 2px 0 0; }
    .cw-rating b { font-weight: 600; }
    .cw-rating .s { grid-column: 2; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-rated { display: inline-block; flex: none; margin-inline-start: 7px; border: 1px solid currentColor; border-radius: 4px; padding: 0 4px; font-size: 11px; line-height: 16px; font-weight: 700; vertical-align: 1px; color: var(--cw-muted); white-space: nowrap; }
    .cw-rated.adult { background: var(--cw-fg); border-color: var(--cw-fg); color: var(--cw-bg); }
    .cw-rating-fold > summary { cursor: pointer; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-rating-fold[open] > summary { margin-bottom: var(--cw-space-2); }
    .cw-choice { display: inline-flex; gap: 2px; padding: 3px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); background: var(--cw-chrome); }
    .cw-choice button { border: 0; background: none; color: var(--cw-muted); font: inherit; font-size: var(--cw-text-sm); font-weight: 600; padding: 6px 12px; border-radius: 5px; cursor: pointer; }
    .cw-choice button[aria-pressed="true"] { background: var(--cw-surface); color: var(--cw-fg); box-shadow: var(--cw-shadow); }
    @media (pointer: coarse) { .cw-choice button { min-height: 44px; } }
    .cw-left { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: var(--cw-space-3) 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-left a { font-weight: 600; text-decoration: none; }
    .cw-left a:hover { text-decoration: underline; }
}` }));

  const mark = (it, { alone = false } = {}) => {
    const r = typeof it === "string" ? it : kinds.ratingOf(it);
    return R[r] ? h("span", { className: `cw-rated ${r}`, ...(alone ? { style: "margin:0" } : {}), title: `${R[r].name}: ${R[r].holds}`, textContent: R[r].mark }) : null;
  };
  let made = 0;
  function picker({ value = null, leave = false, fold = false } = {}) {
    const name = `cw-rating-${++made}`;
    const one = (v, label, says, chip = null) => h("label", {}, h("input", { type: "radio", name, value: v, defaultChecked: v === (value === undefined ? "leave" : (value ?? "none")) }), h("span", {}, h("b", { textContent: label }), chip), h("span", { className: "s", textContent: says }));
    const box = h("div", { className: "cw-rating", role: "radiogroup", ariaLabel: "Content rating" },
      leave ? one("leave", "Leave as they are", "Each keeps the rating it has.") : null,
      one("none", "No rating", "Fine for anyone."),
      ...Object.entries(R).map(([id, r]) => one(id, r.name, `${r.holds}. ${r.shown}`, id === "mature" ? mark({ meta: { tags: kinds.rated(id, []) } }) : null)));
    const now = () => box.querySelector("input:checked")?.value ?? "none";
    // (`fold`: one quiet line saying which it is, as who can comment is; opened, the choices.)
    const words = h("summary", {});
    const say = () => (words.textContent = `Content rating: ${R[now()]?.name ?? "No rating"}`);
    box.addEventListener("change", say);
    say();
    const el = fold ? h("details", { className: "cw-rating-fold" }, words, box) : box;
    return {
      el,
      value: () => { const v = now(); return v === "leave" ? undefined : R[v] ? v : null; },
      set: v => ((box.querySelector(`input[value="${v ?? "none"}"]`).checked = true), say()),
    };
  }
  // (Named by what they are where they are all of one kind.)
  const NOUN = { music: "song", video: "video", movie: "movie", podcast: "podcast", audiobook: "audiobook", book: "book", comic: "comic", post: "post", image: "picture", photo: "photo", website: "website", template: "template" };
  function left(its) {
    const n = Array.isArray(its) ? its.length : Number(its) || 0;
    if (n < 1) return null;
    const of = new Set(Array.isArray(its) ? its.map(i => NOUN[i.kind]) : []);
    const noun = (of.size === 1 && [...of][0]) || "item";
    return h("p", { className: "cw-left", role: "status" }, icon("hide"), h("span", { textContent: `${n > 99 ? "More than 99" : n} ${noun}${n === 1 ? "" : "s"} hidden by your content settings` }), h("a", { href: "#/settings/content", textContent: "Change" }));
  }
  function choice(id, now, set) {
    const r = R[id];
    const said = h("span", { className: "s", role: "status" });
    const buttons = [[true, id === "mature" ? `Show with ${r.mark} tag` : "Show"], [false, "Hide"]].map(([v, textContent]) => h("button", { type: "button", textContent, ariaPressed: String(v === now), onclick: async () => {
      if (v === now) return;
      buttons.forEach(b => (b.disabled = true));
      await set(v).then(() => ((now = v), (said.textContent = "")), e => (said.textContent = `Not saved: ${ctx.say(e)}`));
      buttons.forEach((b, i) => ((b.disabled = false), (b.ariaPressed = String((i === 0) === now))));
    } }));
    return theme.setting(h("span", {}, r.name, id === "mature" ? mark(id) : null, said), `${r.holds}.`, h("span", { className: "cw-choice", role: "group", ariaLabel: r.name }, ...buttons));
  }
  function gate(it, show) {
    const r = R[kinds.ratingOf(it)];
    return h("div", { className: "cw-box", style: "display:grid;gap:var(--cw-space-3);justify-items:start" },
      h("div", {}, h("b", { textContent: `${r.name} content` }), h("p", { style: "margin:2px 0 0;color:var(--cw-muted)", textContent: `${r.holds}. Hidden by your content settings.` })),
      h("div", { style: "display:flex;flex-wrap:wrap;gap:var(--cw-space-2)" }, h("button", { type: "button", className: "cw-btn", textContent: "Show anyway", onclick: e => (e.preventDefault(), e.stopPropagation(), show()) }), h("a", { className: "cw-btn", href: "#/settings/content", textContent: "Content settings" })));
  }
  return { picker, mark, left, gate, choice };
}
