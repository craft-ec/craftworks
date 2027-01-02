// MUTE, a service: how much this person wants to hear of a PLACE — a space (its channels and its board), one channel, a
// direct or group conversation —: "all", "mentions" (the browser tells only of those; the bell and the counts keep
// everything) or "none" (muted: nothing from the browser, nothing in the bell, no count). Theirs alone, on every device:
// a row of `edge.prefs` for each place set (`tell:<space or conversation>`, `tell:<space>/<channel>`); nobody else is told.
// `activity` asks here before it counts or tells. (A River room keeps its own: `river.notify`, with the same window.)
//
//   const mute = await ctx.require("mute");
//   await mute.ready()                            // the choices are read
//   mute.of({ scope, route })                     // "all" | "mentions" | "none": a place of `activity`, or an entry of the bell
//   mute.own(key)                                 // what was chosen for that place itself, or null
//   mute.list()                                   // every place set: [{ key, mode, name, scope, channel }]
//   await mute.set(key, mode, name)               // null: no choice of its own
//   mute.button({ key, name, space })             // the bell button in a room's head (`space`: { id, name } of a channel)
//   mute.select({ key, name, label })             // the same choice as a list, for a settings page; `said(text)` is told how it went
//   mute.choose({ host, title, sub, more, modes, is, save })   // the window by itself (River's rooms)
//   mute.onChange(fn)                             // → a function that stops it
const MODES = [
  ["all", "All messages", "Your browser tells you of every message."],
  ["mentions", "Mentions and answers", "Your browser tells you when someone mentions or answers you. The bell counts every message."],
  ["none", "Muted", "Nothing from your browser, nothing in the bell, and no count."],
];
const WORD = Object.fromEntries(MODES.map(([k, label]) => [k, label]));
// (An answer is known as one only in River's rooms.)
const HERE = MODES.map(([k, label, note]) => (k === "mentions" ? [k, "Mentions", "Your browser tells you when someone mentions you. The bell counts every message."] : [k, label, note]));
// THE PLACES that speak for one, the nearest first: a channel, then its space.
export function keysOf({ scope = null, route = "", ref = null, root = null } = {}) {
  const chan = /^#\/s\/([^/]+)\/chat\/([^/?]+)/.exec(route ?? "");
  if (chan) return [`${chan[1]}/${chan[2]}`, chan[1]];
  // (Known by a notice alone, a mention in a space's post: its space.)
  const id = scope ?? /^space:([^/]+)\//.exec(root ?? ref ?? "")?.[1];
  return id ? [id] : [];
}
export async function start(ctx) {
  const [edge, theme] = await Promise.all(["edge", "theme"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const changed = new Set();
  const PRE = "tell:";
  let prefs = null, heard = null;
  let chosen = new Map(); // place → { m: mode, name }
  const read = () => {
    chosen = new Map(prefs.names(PRE).map(n => [n.slice(PRE.length), prefs.get(n)]).filter(([, v]) => WORD[v?.m]));
    changed.forEach(f => f());
  };
  // (Whoever is logged in now: another account's table is another object — `edge`.)
  const open = async () => {
    const p = await edge.prefs();
    prefs = p;
    if (heard !== p) (heard = p).onChange(() => prefs === p && read());
    read();
  };
  let opening = ctx.optional("mute: what was chosen", open(), () => null);
  addEventListener("craftworks:auth", () => (opening = ctx.optional("mute: what was chosen", open(), () => null)));

  const own = key => chosen.get(key)?.m ?? null;
  const of = place => keysOf(place).map(own).find(Boolean) ?? "all";
  const list = () => [...chosen].map(([key, v]) => ({ key, mode: v.m, name: v.name ?? "", scope: key.split("/")[0], channel: key.split("/")[1] ?? null }));
  async function set(key, mode, name = "") {
    await opening;
    if (!prefs) await open();
    await prefs.set(PRE + key, mode && (mode !== "all" || key.includes("/")) ? { m: mode, name } : undefined);
  }
  const onChange = f => (changed.add(f), () => changed.delete(f));

  // THE WINDOW: what each choice means, said where it is chosen.
  function choose({ host = document.body, title, sub = null, more = null, modes = MODES, is, save }) {
    const all = modes.map(([k, label, note]) => ({ k, input: h("input", { type: "radio", name: "cw-tells", checked: k === is }), label, note }));
    const wrong = h("p", { role: "alert", hidden: true, style: "color:var(--cw-danger);margin:0" });
    const go = h("button", { type: "submit", className: "cw-btn primary", textContent: "Save" });
    const d = h("dialog", { className: "cw-tells", ariaLabel: title, style: "box-sizing:border-box;border:0;border-radius:var(--cw-radius);padding:var(--cw-space-4);width:min(520px,calc(100vw - 32px));box-shadow:var(--cw-shadow-lg)" });
    d.append(theme.make({ title, sub, parts: [...all.map(x => theme.setting(x.label, x.note, x.input)), ...(more ? [more] : [])], go, cancel: () => d.close(), said: wrong, submit: async () => {
      wrong.hidden = true;
      go.disabled = true;
      go.textContent = "Saving…";
      await save(all.find(x => x.input.checked)?.k ?? is).then(() => d.close(), e => ((wrong.textContent = `Not saved: ${ctx.say(e)}`), (wrong.hidden = false)));
      go.disabled = false;
      go.textContent = "Save";
    } }));
    d.onclose = () => d.remove();
    d.onclick = e => void (e.target === d && d.close());
    addEventListener("hashchange", () => d.close(), { once: true });
    host.append(d);
    d.showModal();
    return d;
  }
  // A channel has one choice more: as its space is.
  const modesOf = space => (space ? [["", `As the space: ${WORD[own(space.id) ?? "all"]}`, "Follows what you chose for the whole space."], ...HERE] : HERE);
  async function ask({ key, name, space = null }) {
    await opening;
    const more = space && h("p", { style: "margin:0;color:var(--cw-muted);font-size:var(--cw-text-sm)" }, `To mute all of ${space.name}, its board too: `, h("a", { href: `#/spaces/${space.id}`, textContent: "the space's settings" }), ".");
    return choose({ title: `Notifications from ${name}`, sub: "Only for you, on all your devices. Nobody else can see it.", more, modes: modesOf(space), is: own(key) ?? (space ? "" : "all"), save: m => set(key, m || null, name) });
  }
  function button({ key, name, space = null }) {
    const b = h("button", { type: "button", className: "cw-flat", onclick: () => ctx.background("mute: the window", ask({ key, name: typeof name === "function" ? name() : name, space })) });
    let was = false;
    const draw = () => {
      if (was && !b.isConnected) return stop();
      was ||= b.isConnected;
      const mode = own(key) ?? (space && own(space.id)) ?? "all";
      b.title = b.ariaLabel = mode === "all" ? "Notifications" : `Notifications: ${WORD[mode].toLowerCase()}`;
      b.replaceChildren(icon(mode === "none" ? "mute" : "bell"));
    };
    const stop = onChange(draw);
    draw();
    return b;
  }
  function select({ key, name, label, said = () => {} }) {
    const at = () => own(key) ?? (key.includes("/") ? "" : "all");
    const s = h("select", { ariaLabel: label }, ...(key.includes("/") ? [["", "As its space"]] : []).concat(HERE).map(([value, textContent]) => h("option", { value, textContent, selected: value === at() })));
    s.onchange = async () => {
      s.disabled = true;
      await set(key, s.value || null, name).then(() => said(" · saved"), e => ((s.value = at()), said(` Not saved: ${ctx.say(e)}`)));
      s.disabled = false;
    };
    return s;
  }
  return { ready: () => opening, of, own, list, set, button, select, choose, onChange };
}
