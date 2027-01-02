// PARTS LOOK: how the parts of an upload are drawn, wherever they stand — a file just picked, an upload on its way, one published,
// its page in Studio (`parts-panel`). UI only.
//   const look = await ctx.require("parts-look");
//   look.plan(await studio.plan(file)) · look.planned(file, [the boxes that change it])   // what will be made of it, and what not
//   look.plain(parts, { at, step, sent, size, p })   // its lines, the one being worked on with its step and how much is sent
//   look.live(itemRef)                                // the same of one published, until its last version is there
export async function start(ctx) {
  const theme = await ctx.require("theme");
  const { h } = theme;
  const CSS = `@layer apps {
    .cw-parts { display: grid; gap: var(--cw-space-2); padding: var(--cw-space-4); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); }
    .cw-parts > h2, .cw-parts > p, .cw-parts .work p { margin: 0; } .cw-parts .work { display: grid; gap: 6px; } .cw-parts .work:empty { display: none; }
    .cw-parts .s { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
    .cw-parts .part { display: grid; grid-template-columns: 24px minmax(0, 1fr) 110px minmax(200px, 260px); gap: var(--cw-space-3); align-items: center; padding: 10px 0; border-top: 1px solid var(--cw-line); }
    .cw-parts label.part { cursor: pointer; }
    .cw-parts .part > .what { display: grid; gap: 2px; min-width: 0; }
    .cw-parts .part > .what b { font-weight: 600; overflow-wrap: anywhere; }
    .cw-parts .part > .size { text-align: right; font-variant-numeric: tabular-nums; font-size: var(--cw-text-sm); }
    .cw-parts .is { display: grid; grid-template-columns: 10px minmax(0, 1fr); gap: 8px; align-items: baseline; font-size: var(--cw-text-sm); }
    .cw-parts .is::before { content: ""; width: 10px; height: 10px; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--cw-muted); }
    .cw-parts .is[data-is="whole"]::before, .cw-parts .is[data-is="thin"]::before { background: var(--cw-ok, #2e7d32); border-color: var(--cw-ok, #2e7d32); }
    .cw-parts .is[data-is="part"]::before { border-color: var(--cw-danger); background: linear-gradient(90deg, var(--cw-danger) 50%, transparent 50%); }
    .cw-parts .is[data-is="gone"]::before { border-color: var(--cw-danger); background: var(--cw-danger); }
    .cw-parts .is[data-is="needs"]::before { border-color: var(--cw-danger); }
    .cw-parts .is[data-is="busy"]::before { border-color: var(--cw-accent); background: var(--cw-accent); animation: cw-parts-at 1.2s ease-in-out infinite alternate; }
    @keyframes cw-parts-at { to { opacity: .3; } } @media (prefers-reduced-motion: reduce) { .cw-parts .is::before { animation: none !important; } }
    .cw-parts .is b { color: var(--cw-danger); }
    .cw-open { display: grid; gap: var(--cw-space-2); } .cw-open:empty { display: none; }
    .cw-open > div { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px var(--cw-space-3); align-items: center; padding: var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); }
    .cw-open > .needs { border-color: var(--cw-danger); } .cw-open .needs b.n { color: var(--cw-danger); }
    .cw-open p { margin: 0; overflow-wrap: anywhere; } .cw-open .s { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-open .bar { grid-column: 1 / -1; display: block; height: 6px; border-radius: 3px; overflow: hidden; background: var(--cw-hover); } .cw-open .bar i { display: block; height: 100%; background: var(--cw-accent); }
    .cw-parts input[type=checkbox] { width: 18px; height: 18px; margin: 0; accent-color: var(--cw-accent); }
    .cw-parts .acts { gap: var(--cw-space-2) var(--cw-space-3); align-items: center; padding-top: var(--cw-space-2); border-top: 1px solid var(--cw-line); }
    .cw-parts .acts { display: grid; grid-template-columns: max-content minmax(0, 1fr); } .cw-parts .acts > .s { margin: 0; } .cw-parts .acts > .hint { grid-column: 1 / -1; } .cw-parts .acts > .hint:empty { display: none; }
    .cw-parts label.file { position: relative; justify-content: center; } .cw-parts label.file > input { position: absolute; width: 1px; height: 1px; opacity: 0; }
    .cw-parts label.file:focus-within { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
    .cw-parts label.file[aria-disabled="true"] { opacity: .5; pointer-events: none; }
    .cw-parts .bar { display: block; height: 6px; border-radius: 3px; overflow: hidden; background: var(--cw-hover); } .cw-parts .is .bar { margin-top: 6px; } .cw-parts .bar i { display: block; height: 100%; background: var(--cw-accent); }
    .cw-parts.plain { padding: 0; border: 0; gap: 0; } .cw-parts.plain .part { grid-template-columns: minmax(0, 1fr) 110px minmax(200px, 260px); } .cw-plan .plain .part { grid-template-columns: minmax(0, 1fr) 110px; }
    .cw-plan { display: grid; gap: var(--cw-space-2); } .cw-plan > h2, .cw-plan > p { margin: 0; }
    .cw-parts .chose { display: grid; gap: var(--cw-space-2); padding: var(--cw-space-3); border: 1px solid var(--cw-accent); border-radius: var(--cw-radius); } .cw-parts [hidden] { display: none !important; } .cw-parts .chose p { margin: 0; overflow-wrap: anywhere; } .cw-parts .row { display: flex; gap: var(--cw-space-2); align-items: center; flex-wrap: wrap; } .cw-parts label.row { flex-wrap: nowrap; }
    .cw-parts .bad { color: var(--cw-danger); }
    @media (max-width: 860px) {
      .cw-parts { padding: var(--cw-space-3); }
      .cw-parts .part { grid-template-columns: 24px minmax(0, 1fr) auto; } .cw-parts .part > .is { grid-column: 2 / -1; }
      .cw-parts.plain .part { grid-template-columns: minmax(0, 1fr) auto; } .cw-parts.plain .part > .is { grid-column: 1 / -1; }
      .cw-parts .acts { grid-template-columns: minmax(0, 1fr); } .cw-parts .acts > .cw-btn { min-height: 44px; }
    }
  }`;

  const low = s => s.charAt(0).toLowerCase() + s.slice(1);
  const bar = x => h("span", { className: "bar" }, h("i", { style: `width:${Math.round((x.size ? x.sent / x.size : x.p) * 100)}%` }));
  // (How much of it: what is sent, else how far the making is.)
  const far = x => theme.sentOf(x.sent, x.size) || (x.p > 0 ? `${Math.round(x.p * 100)}%` : "");
  // WHAT CHANGED put in place, the rest left as it stands: what is under way is told a few times a second, and a button or a tick
  // replaced between press and release takes no click.
  const state = e => [e.outerHTML, e.querySelector("input")?.checked].join();
  const put = (box, kids) => {
    kids.forEach((k, i) => (!box.children[i] ? box.append(k) : state(box.children[i]) !== state(k) && box.children[i].replaceWith(k)));
    while (box.children.length > kids.length) box.lastElementChild.remove();
  };
  // THE SAME LINES WITHOUT A TICK, where nothing is chosen: a plan, and an upload on its way (`publishing`'s `parts`).
  //   plain([part], { at, step, sent, size, p })
  function plain(list, now = {}) {
    return h("div", { className: "cw-parts plain" }, h("style", { textContent: CSS }), ...list.map(p => {
      const busy = now.at === p.id;
      const words = p.state === "plan" ? null : busy ? [`Being added now: ${low(now.step)}`, far(now)].filter(Boolean).join(" · ") : p.state === "made" ? "Uploaded" : "Waiting its turn";
      const is = words && h("span", { className: "is" }, h("span", {}, words, busy ? bar(now) : null));
      if (is) is.dataset.is = busy ? "busy" : p.state === "made" ? "whole" : "wait";
      const r = h("div", { className: "part" }, h("span", { className: "what" }, h("b", { textContent: p.name }), p.note ? h("span", { className: "s", textContent: p.note }) : null), h("span", { className: "size", textContent: p.size ? `${p.about ? "about " : ""}${theme.size(p.size)}` : "" }), is);
      r.dataset.part = p.id;
      return r;
    }));
  }
  // ONE ITEM's versions while they are added behind it, then as they are: for the page it was uploaded on.
  function live(ref) {
    const box = h("div");
    const put = async () => {
      const uploads = await ctx.require("upload-parts");
      const [list, { adding }] = await Promise.all([uploads.list(ref), uploads.progress(ref)]);
      const its = list.filter(p => ["made", "pending"].includes(p.state) && p.top !== undefined);
      box.replaceChildren(plain(its, { at: adding?.id, ...adding }), ...(adding ? [h("p", { className: "s", textContent: `Keep this page open until the last one is done.${theme.sleeps}` })] : []));
    };
    ctx.background("parts-panel: one's versions", (async () => {
      await put();
      const uploads = await ctx.require("upload-parts");
      const stop = await uploads.onChange(() => (box.isConnected ? ctx.background("parts-panel: one's versions", put()) : stop()));
    })());
    return box;
  }
  // THE PLAN of a file just picked: what will be made, lowest first, what is not and why. (`studio.plan`; null: one file, as it is.)
  function plan(p) {
    if (!p) return null;
    return h("section", { className: "cw-plan" }, h("h2", { textContent: "What will be uploaded" }),
      h("p", { className: "s", textContent: p.parts.length > 1 ? "Made from your file on this device, one after another, the smallest first. It is published as soon as the first is up, and the others are added behind it." : "Made from your file on this device." }),
      plain(p.parts), p.note ? h("p", { className: "s", textContent: p.note }) : null,
      p.left.length ? h("p", { className: "s left", textContent: `Not made: ${p.left.map(x => `${x.name} (${x.why})`).join("; ")}.` }) : null);
  }
  // …worked out in its place, and again as one of `boxes` is ticked. `given()`: what they say.
  function planned(file, boxes, given) {
    const box = h("div", {}, theme.loading("Looking at the file to see which qualities it can have…", 2));
    const draw = () => ctx.background("parts-look: a plan", (async () => {
      const studio = await ctx.require("video-studio");
      const said = async e => h("p", { className: "said", role: "alert", textContent: (await ctx.say(e)) ?? "" });
      box.replaceChildren(...[await studio.plan(file, given()).then(plan, said)].filter(Boolean));
    })());
    boxes.forEach(b => b.addEventListener("change", draw));
    draw();
    return box;
  }
  return { CSS, low, bar, far, put, plain, plan, planned, live };
}
