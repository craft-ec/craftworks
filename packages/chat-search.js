// CHAT SEARCH, a component: the page that looks through what people wrote (`#/chat/search`), and its few lines in the search
// at the top. UI only: what is found, and that it is looked for on this page alone, is `message-search`'. What was typed is never
// put in the address: it is kept here while the page is open.
//
//   const s = await ctx.require("chat-search");
//   s.open({ q, where })          // the page, looking for `q` in `where` (`message-search`: a place's route, "space:<id>" …)
//   s.show(box, { back })         // drawn into Chat: { close() }
//   await s.found(q, done)        // for the search at the top: what is held here, and the way to the page ([] for a guest)
export async function start(ctx) {
  const [messages, theme, directory, space] = await Promise.all(["message-search", "theme", "directory", "space"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  document.head.append(h("style", { textContent: `@layer components {
    .cw-look { height: 100%; box-sizing: border-box; overflow-y: auto; padding: var(--cw-space-4); display: grid; align-content: start; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); }
    .cw-look .ask { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
    .cw-look .ask input { flex: 1 1 240px; min-width: 0; }
    .cw-look .ask select { flex: 0 1 auto; max-width: 100%; }
    .cw-look .state { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-look .wrong { margin: 0; color: var(--cw-danger); font-size: var(--cw-text-sm); }
    .cw-look ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; }
    .cw-look li button { width: 100%; box-sizing: border-box; display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: var(--cw-space-3); text-align: left; border: 0; background: none; color: var(--cw-fg); font: inherit; padding: var(--cw-space-2); border-radius: var(--cw-radius-sm); cursor: pointer; }
    .cw-look li button:hover { background: var(--cw-hover); }
    .cw-look li .of { display: flex; flex-wrap: wrap; gap: 0 var(--cw-space-2); align-items: baseline; }
    .cw-look li .of b { font-weight: 600; }
    .cw-look li .of span, .cw-look li .of time { color: var(--cw-muted); font-size: var(--cw-text-xs); }
    .cw-look li .words { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
    .cw-look mark, .cw-said mark { background: color-mix(in srgb, var(--cw-accent) 28%, transparent); color: inherit; border-radius: 3px; }
    .cw-look .up { display: none; }
    @media (max-width: 760px) { .cw-look { padding: var(--cw-space-3); } .cw-look .up { display: block; } }
  }` }));
  const dayOf = t => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  const whenOf = t => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" });
  // A long message from a little before the first word found in it.
  function words(text, q, before = 60) {
    const parts = messages.parts(text, q);
    const first = parts.findIndex(p => p.hit);
    const lead = first > 0 ? parts.slice(0, first).map(p => p.text).join("") : "";
    const from = lead.length > before * 1.5 ? lead.indexOf(" ", lead.length - before) + 1 || lead.length - before : 0;
    const shown = from ? [{ text: `…${lead.slice(from)}` }, ...parts.slice(first)] : parts;
    return shown.map(p => (p.hit ? h("mark", { textContent: p.text }) : p.text));
  }
  // (Somebody in a River room by the name they have there; oneself by one's own.)
  const whoOf = (m, me) => (m.mine && !m.by ? directory.nameEl(me, "b") : m.by ? directory.nameEl(m.by, "b") : h("b", { textContent: m.name ?? "Someone" }));
  const faceOf = (m, me, size) => (m.by || m.mine ? directory.faceEl(m.by ?? me, size) : theme.face(m.name ?? "Someone", `${m.place.id} ${m.name}`, { size }));
  // (A conversation between two is named by the other one.)
  const whereOf = p => h("span", {}, ...(p.with ? ["with ", directory.nameEl(p.with, "span")] : [p.space ? p.where : p.river ? p.where : `in ${p.name}`]));

  let asked = { q: "", where: "" }; // what the page looks for, kept while it is open
  let here = null; // the page shown: told what is asked now
  addEventListener("craftworks:auth", () => (asked = { q: "", where: "" }));
  function open({ q = "", where = "" } = {}) {
    asked = { q, where };
    if (location.hash === "#/chat/search") here?.();
    else location.hash = "#/chat/search";
  }

  function show(box, { back }) {
    const input = h("input", { type: "search", className: "field", placeholder: "Words in a message", ariaLabel: "Search messages", autocomplete: "off", value: asked.q });
    const pick = h("select", { className: "field", ariaLabel: "Where to search" });
    const state = h("p", { className: "state", role: "status" });
    const wrong = h("p", { className: "wrong", role: "alert", hidden: true });
    const list = h("div");
    const more = h("button", { type: "button", className: "cw-btn", hidden: true, onclick: () => s.further() });
    const s = messages.search(() => (said(), view.refresh()));
    // WHERE: everywhere, one space, one kind, or the one conversation this page was opened from (`at`: it stays offered).
    let at = asked.where;
    function places() {
      const all = messages.scopes(at);
      const now = JSON.stringify(all);
      if (pick.dataset.now !== now) pick.replaceChildren(...all.map(x => h("option", { value: x.where, textContent: x.label })));
      pick.dataset.now = now;
      pick.value = asked.where;
    }
    function said() {
      const r = s.now();
      const any = !!asked.q.trim();
      const count = `${r.looked.toLocaleString()} message${r.looked === 1 ? "" : "s"} in ${r.places} place${r.places === 1 ? "" : "s"}`;
      const far = r.back === 0 ? "all there are" : r.back === Infinity ? "the newest ones" : `back to ${dayOf(r.back)}`;
      const at = r.reading && (r.reading.space || r.reading.river ? r.reading.where : r.reading.with ? "a direct conversation" : r.reading.name);
      state.textContent = !any ? "Searched on this page only. What you type is not sent or saved anywhere."
        : r.reading ? `Looked through ${count}. Reading earlier messages in ${at} from your node…`
        : !r.known ? `Looked through ${count}. Your node has not sent all your conversations yet.`
        : `Looked through ${count}, ${far}.${r.late.length ? ` Your node did not send everything from ${r.late.length} of them.` : ""}`;
      const on = r.found > r.results.length;
      more.hidden = !any || !!r.reading || !(on || r.back > 0);
      more.textContent = on ? "Show more" : r.late.length ? "Ask for the rest again" : "Look further back";
      places();
    }
    const row = (m, me) => h("li", {}, h("button", { type: "button", onclick: async () => {
      wrong.hidden = true;
      const why = await ctx.optional("chat-search: a message opened", m.place.open(m.id), () => "It could not be opened. Try again.");
      if (why) (wrong.textContent = why), (wrong.hidden = false);
    } }, faceOf(m, me, 36), h("div", {}, h("div", { className: "of" }, whoOf(m, me), whereOf(m.place), h("time", { textContent: whenOf(m.at) })), h("div", { className: "words" }, ...words(m.text, asked.q)))));
    const view = ctx.view(list, {
      read: async () => {
        const me = await space.me();
        const r = s.now();
        // (Nothing found is said only once nothing is left to look through by itself.)
        return { q: asked.q.trim(), me, busy: !!r.reading || !r.known, results: r.results.map(({ place, ...m }) => ({ ...m, place: { ...place, room: undefined } })) };
      },
      empty: () => false,
      draw: ({ q, me, busy, results }) => (!q ? h("div") : results.length ? h("ul", {}, ...results.map(m => row(m, me))) : busy ? theme.loading("Nothing found yet. Still looking…") : theme.state(`Nothing found for “${q}”.`, { icon: "search" })),
    });
    const go = () => (s.set(asked), said(), view.refresh());
    here = () => ((at = asked.where), (input.value = asked.q), go(), input.focus());
    let typed = null;
    input.oninput = () => (clearTimeout(typed), (typed = setTimeout(() => ((asked.q = input.value), go()), 200)));
    pick.onchange = () => ((asked.where = pick.value), go());
    box.replaceChildren(h("div", { className: "cw-look" },
      h("div", { className: "up" }, h("a", { className: "cw-back", href: "#/chat", onclick: e => (e.preventDefault(), back()) }, icon("back"), "Chat")),
      theme.head("Search messages"), h("div", { className: "ask", role: "search" }, input, pick), state, wrong, list, h("div", {}, more)));
    go();
    input.focus();
    return { close: () => (clearTimeout(typed), (here = null), s.close(), view.stop()) };
  }

  // IN THE SEARCH AT THE TOP: the newest few of those held here, each opened at once, and the page for all of them.
  async function found(q, done) {
    const me = await space.me();
    if (!me) return [];
    const line = m => h("button", { type: "button", className: "cw-said", onclick: () => (done(), ctx.background("chat-search: a message opened", m.place.open(m.id).then(why => why && open({ q })))) }, whoOf(m, me), ": ", ...words(m.text.slice(0, 2000), q, 20), " ", whereOf(m.place));
    return [...messages.held(q, { most: 4 }).map(line), h("button", { type: "button", onclick: () => (done(), open({ q })) }, icon("search"), ` Search all messages for “${q}”`)];
  }
  return { open, show, found };
}
