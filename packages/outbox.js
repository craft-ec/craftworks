// OUTBOX, a service: WHAT A PERSON SENT AND IS NOT SAVED YET — a message in a room, a comment. The box they typed in is empty
// the moment they press Send; what they wrote is held here and shown where it will stand, "Sending…", until it is saved.
// Refused, it stays there with why, "Send again" and "Discard"; what is being typed meanwhile is never touched.
// (12-29: the box kept the text until it was saved, so that a refusal lost nothing. Whoever typed on meanwhile had the old
// message still in it, and sent it twice.)
//
//   const outbox = await ctx.require("outbox");
//   const box = outbox.of(key);               // of one conversation, one item: the same while the page is open
//   box.send({ body, files, re }, run)        // `run(m)` saves it: a promise. One after another, in the order sent.
//   box.list()                                // [{ id, body, files, re, at, state: "waiting" | "sending" | "failed", why, started }]
//   box.arrived(m)                            // it is here after all (its save refused or unanswered): no longer held
//   const off = box.onChange(fn)
//   outbox.line(m)                            // the line under it: where it stands, and its two buttons
//
// `id`: ITS OWN from the first try (the form `content` gives), so that sent again it is the same message, never a second.
const CSS = `@layer components {
    .cw-unsent { display: flex; flex-wrap: wrap; align-items: center; gap: 4px var(--cw-space-2); margin: 2px 0 0; color: var(--cw-muted); font-size: var(--cw-text-xs); }
    .cw-unsent.failed { color: var(--cw-danger); }
    .cw-unsent button { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); padding: 3px 10px; background: var(--cw-surface); color: var(--cw-fg); font: inherit; font-weight: 600; cursor: pointer; }
    @media (pointer: coarse) { .cw-unsent button { min-height: 36px; padding: 0 14px; } }
}`;
const SLOW_S = 10; // (as an action's button says it: `theme.action`)
export async function start(ctx) {
  const theme = await ctx.require("theme");
  const { h } = theme;
  document.head.append(h("style", { textContent: CSS }));
  const newId = at => `t${at.toString(36).padStart(9, "0")}${[...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, "0")).join("")}`;

  function made() {
    let held = [];
    let queue = Promise.resolve();
    const fns = new Set();
    const tell = () => [...fns].forEach(f => f());
    const drop = m => held.includes(m) && ((held = held.filter(x => x !== m)), tell());
    function go(m) {
      Object.assign(m, { state: "waiting", why: null, asked: Date.now() });
      const one = async () => {
        if (!held.includes(m)) return;
        m.state = "sending";
        m.started ??= Date.now();
        tell();
        try {
          await m.run(m);
          drop(m);
        } catch (e) {
          Object.assign(m, { state: "failed", why: await ctx.say(e) });
          tell();
        }
      };
      queue = queue.then(one);
      tell();
      return queue;
    }
    return {
      list: () => held,
      arrived: drop,
      onChange: f => (fns.add(f), () => fns.delete(f)),
      send(what, run) {
        const at = Date.now();
        const m = { ...what, id: newId(at), at, run };
        m.again = () => m.state === "failed" && go(m);
        m.discard = () => m.state === "failed" && drop(m);
        held = [...held, m];
        return go(m);
      },
    };
  }
  const boxes = new Map();
  const of = key => boxes.get(key) ?? boxes.set(key, made()).get(key);

  function line(m) {
    if (m.state === "failed")
      return h("div", { className: "cw-unsent failed", role: "alert" }, h("span", { textContent: `Not sent: ${m.why}` }), h("button", { type: "button", textContent: "Send again", onclick: m.again }), h("button", { type: "button", textContent: "Discard", onclick: m.discard }));
    const el = h("div", { className: "cw-unsent", role: "status" });
    const from = performance.now() - (Date.now() - m.asked);
    const say = () => {
      const s = Math.round((Date.now() - m.asked) / 1000);
      const step = theme.waiting(from);
      const words = s < 3 ? "Sending…" : `Sending… ${s} s. ${step ?? "Waiting for your node to say it is kept"}${/[.]$/.test(step ?? "") ? "" : "."}${s < SLOW_S ? "" : " Keep this window open."}`;
      if (el.textContent !== words) el.textContent = words;
    };
    say();
    ctx.every(el, 1000, say);
    return el;
  }
  return { of, line };
}
