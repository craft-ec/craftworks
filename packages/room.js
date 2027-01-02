// ROOM, a component: one conversation's MESSAGES and COMPOSER, the same wherever talk is shown — a server's channel in
// Chat, a direct or group conversation in Messages. What is shown is `content`'s (the items of the conversation, each
// in its author's feed, live); who wrote it is named by `directory` (their handle, and the start of their id).
// On a message: Reply (a quote above the composer, the reply keeps `re`), React (a few emoji; a chip per emoji, yours
// marked — click to take it back), Edit (your own), Delete (your own) or Remove (a moderator's). Mentions — `@name#abc123`,
// suggested while typing `@` — are marked, and a message that mentions this person stands out. The newest messages
// are shown; earlier ones on asking. These options show as the mouse is over a message; where nothing hovers (a phone, a
// tablet), at a tap on it; by keyboard, on the message gone to (Tab, then the arrows from one to the next).
//
//   const room = await ctx.require("room");
//   const r = await room.show(el, conversation, "# general")   // renders into `el`
//   r.close()                                                 // stops following it
// `acts`: buttons at the end of its title bar.
// A room that is not of a space (`river`) brings its own messages and people — `show(el, { id, kind: "group" }, title, { source })`,
// `source` as `river.talk` gives it: no files, and a person's card only where they linked their account (`source.did`); `plain`:
// words alone, with no answer, reaction or change to a message. A message's `act`: a button under it ({ label, run }); `more(m)`:
// tools of its own on one, beside those here ([{ label, run(button), danger }]).

// The pointer hovers (a mouse), whatever the window's size: asked each time, as one may be plugged in.
const HOVER = matchMedia("(hover: hover)");
const ON = "li[tabindex]"; // (a message with options)
// A message's options, placed as the mouse, a tap or the keyboard comes to it; `leave` as the mouse goes.
function options(li, tools, msgs, leave) {
  li.append(tools);
  li.tabIndex = -1; // (the newest is the one Tab goes to: `keyboard`)
  const place = () => li.classList.toggle("under", li.getBoundingClientRect().top - msgs.getBoundingClientRect().top < 36);
  for (const e of ["mouseenter", "focusin", "click"]) li.addEventListener(e, place);
  li.addEventListener("mouseleave", () => HOVER.matches && leave());
}
// THE MESSAGES OF A ROOM with those of this person not saved yet, last (`outbox`). One that came though its save is not
// answered, or was refused, is the room's own from then on: by its id, or, in a room that gives ids of its own (`source`), by
// its words since it was sent.
const words = text => String(text ?? "").replace(/@?\[@?([^\]]*)\]\([^)]*\)/g, "@$1").trim();
function withUnsent(list, unsent, me, source) {
  const here = m => list.some(x => (source ? x.by === me && m.started && x.at >= Math.floor(m.started / 1000) * 1000 && words(x.body) === words(m.body) : x.id === m.id));
  const waiting = [];
  for (const m of unsent.list()) if (!here(m)) waiting.push({ id: m.id, kind: "message", by: me, at: m.at, body: m.body, files: m.files, re: m.re, reactions: {}, unsent: m });
    else if (m.state === "failed") queueMicrotask(() => unsent.arrived(m));
  return waiting.length ? [...list, ...waiting] : list;
}
// By keyboard, from one message to the next (on a message itself, never in what is on it). What it gives is called before
// the messages are drawn again; what that gives, after: the message the keyboard is on stays the one it is on.
function keyboard(msgs) {
  msgs.addEventListener("keydown", e => {
    if (!e.target.matches(ON) || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
    const all = [...msgs.querySelectorAll(ON)];
    e.preventDefault();
    all[all.indexOf(e.target) + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
  });
  return () => {
    const at = msgs.getRootNode().activeElement;
    const on = at && msgs.contains(at) && !at.closest(".editing") ? at.closest(ON)?.dataset.id : null;
    return () => {
      const all = [...msgs.querySelectorAll(ON)];
      if (all.length) all.at(-1).tabIndex = 0;
      if (on) all.find(li => li.dataset.id === on)?.focus({ preventScroll: true });
    };
  };
}
export async function start(ctx) {
  const [directory, space, attachments, markdown, mdEditor, outbox] = await Promise.all(["directory", "space", "attachments", "markdown", "md-editor", "outbox"].map(n => ctx.require(n)));
  // The emoji offered: the react signal's (`signals`: one list for messages and every kind).
  const EMOJI = (await ctx.require("signals")).of("react").choices;
  const PAGE = 60;
  const MENTION = /@[^\s@#]*#[1-9A-HJ-NP-Za-km-z]{6}/g;
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-room { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; }
    .cw-room h2 { margin: 0; font-size: 1rem; line-height: 24px; padding: 12px var(--cw-space-4); border-bottom: 1px solid var(--cw-line);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-room .msgs { flex: 1; overflow-y: auto; margin: 0; padding: var(--cw-space-3) var(--cw-space-4); list-style: none; display: flex;
      flex-direction: column; gap: 1px; }
    /* Few messages sit at the bottom; many scroll all the way up (an end-aligned grid cut the top off, unreachable). */
    .cw-room .msgs > :first-child { margin-top: auto; }
    .cw-room .earlier { align-self: center; display: block; margin: 0 auto; border: 1px solid var(--cw-line); background: none; color: var(--cw-fg); border-radius: var(--cw-radius-pill);
      padding: 2px var(--cw-space-3); font-size: var(--cw-text-sm); cursor: pointer; }
    /* A person's messages in a row are one block: their mark and name on its first, the rest under it. */
    .cw-room .msg { position: relative; display: grid; grid-template-columns: 38px minmax(0, 1fr); column-gap: var(--cw-space-3); padding: 2px var(--cw-space-2); border-radius: var(--cw-radius-sm); }
    .cw-room .msg > * { grid-column: 2; }
    .cw-room .msg > .face { grid-column: 1; grid-row: 1 / span 3; align-self: start; margin-top: 2px; cursor: pointer; }
    .cw-room .msg.first { margin-top: var(--cw-space-3); }
    .cw-room .day { display: flex; align-items: center; gap: var(--cw-space-3); margin: var(--cw-space-4) var(--cw-space-2) 0; color: var(--cw-muted); font-size: var(--cw-text-xs); font-weight: 600; }
    .cw-room .day::before, .cw-room .day::after { content: ""; flex: 1; border-top: 1px solid var(--cw-line); }
    /* A DIRECT conversation: two people — yours at the right on your colour, theirs at the left; no names needed. */
    .cw-room.direct .msg { display: block; width: fit-content; max-width: min(78%, 60ch); padding: 7px 12px; border-radius: 16px 16px 16px 5px; background: var(--cw-hover); }
    .cw-room.direct .msg .who, .cw-room.direct .msg > .face { display: none; }
    .cw-room.direct .msg.mine { align-self: flex-end; background: var(--cw-accent-soft); border-radius: 16px 16px 5px 16px; }
    .cw-room:not(.direct) .msg:hover { background: var(--cw-hover); }
    .cw-room .msg.flash { outline: 2px solid var(--cw-accent); outline-offset: 2px; border-radius: var(--cw-radius-sm); }
    .cw-room .msg.me-mentioned { background: color-mix(in srgb, var(--cw-accent) 12%, transparent); box-shadow: inset 3px 0 var(--cw-accent); }
    .cw-room .msg .who { font-weight: 600; margin-right: var(--cw-space-2); cursor: pointer; }
    .cw-room .msg .who:hover { text-decoration: underline; }
    .cw-room .msg .who.unlinked { cursor: default; text-decoration: none; }
    .cw-room .msg time, .cw-room .msg .edited { color: var(--cw-muted); font-size: var(--cw-text-xs); }
    .cw-room .msg .edited { margin-left: var(--cw-space-1); }
    .cw-room .msg .text { overflow-wrap: anywhere; --cw-media-h: min(60vh, 560px); }
    .cw-room .msg .editing .hint { color: var(--cw-muted); font-size: var(--cw-text-xs); }
    .cw-room .msg .quote { color: var(--cw-muted); font-size: var(--cw-text-sm); border-left: 2px solid var(--cw-line); padding-left: var(--cw-space-2);
      margin-bottom: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-room .msg.system { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-room .msg.system summary { cursor: pointer; width: fit-content; }
    .cw-room .msg.system summary:hover { color: var(--cw-fg); }
    .cw-room .msg.system .names { padding: 2px 0 2px var(--cw-space-4); overflow-wrap: anywhere; }
    .cw-room .msg .tools { position: absolute; bottom: calc(100% - 5px); right: 4px; z-index: 2; display: none; gap: 2px; background: var(--cw-surface);
      border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); padding: 2px; box-shadow: var(--cw-shadow); }
    .cw-room .msg .tools.open, .cw-room .msg:is(:focus-visible, :has(:focus-visible)) > .tools { display: flex; }
    .cw-room .msg:focus-visible { outline: 2px solid var(--cw-accent); outline-offset: -2px; }
    @media (hover: hover) { .cw-room .msg:hover > .tools { display: flex; } }
    /* Above the message, off its words; under it where the list's top edge would cut them off. */
    .cw-room .msg.under .tools { top: calc(100% - 5px); bottom: auto; }
    /* (In a conversation theirs are at the left, as short as their words: opened to the right, never under the side panel.) */
    .cw-room.direct .msg:not(.mine) .tools { right: auto; left: 4px; }
    .cw-room .msg .tools button { border: 0; background: none; cursor: pointer; font-size: var(--cw-text-sm); padding: 4px 8px; border-radius: var(--cw-radius-sm); color: var(--cw-fg); }
    .cw-room .msg .tools button:hover { background: var(--cw-hover); }
    .cw-room .msg .tools button.danger { color: var(--cw-danger); }
    .cw-room .msg .pick { display: flex; gap: 2px; }
    .cw-room .msg .chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
    .cw-room .msg .chips button { border: 1px solid var(--cw-line); background: var(--cw-surface); border-radius: var(--cw-radius-pill); padding: 0 8px; cursor: pointer;
      font-size: var(--cw-text-sm); color: var(--cw-fg); }
    .cw-room .msg .chips button.mine { border-color: var(--cw-accent); background: color-mix(in srgb, var(--cw-accent) 15%, var(--cw-surface)); }
    .cw-room .msg .editing { width: 100%; box-sizing: border-box; }
    .cw-room .msg .act { display: block; margin-top: var(--cw-space-1); }
    .cw-room .empty { color: var(--cw-muted); text-align: center; margin: auto; padding: var(--cw-space-5); }
    .cw-room .said { color: var(--cw-danger); font-size: var(--cw-text-sm); padding: 0 var(--cw-space-4); margin: 0; }
    .cw-room .compose { position: relative; padding: var(--cw-space-2) var(--cw-space-4) var(--cw-space-3); }
    .cw-room .compose input { width: 100%; box-sizing: border-box; padding: 10px var(--cw-space-3); border-radius: var(--cw-radius); }
    .cw-room .compose .line { display: flex; align-items: flex-end; gap: var(--cw-space-2); position: relative; }
    .cw-room .compose .send { padding: 0 var(--cw-space-4); height: 46px; border-radius: var(--cw-radius); }
    .cw-room .compose .line > .cw-mde { flex: 1; min-width: 0; }
    .cw-room .compose .line > input { flex: 1; min-width: 0; }
    .cw-room .replying { display: flex; gap: var(--cw-space-2); align-items: center; font-size: var(--cw-text-sm); color: var(--cw-muted);
      margin-bottom: var(--cw-space-1); }
    .cw-room .replying span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-room .replying button { border: 0; background: none; cursor: pointer; color: var(--cw-muted); }
    .cw-room .suggest { position: absolute; bottom: calc(100% - var(--cw-space-2)); left: var(--cw-space-4); margin: 0; padding: 4px; list-style: none;
      background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); box-shadow: var(--cw-shadow-lg); min-width: 200px; }
    .cw-room .suggest li { padding: 4px 8px; border-radius: var(--cw-radius-sm); cursor: pointer; }
    .cw-room .suggest li:hover, .cw-room .suggest li.on { background: var(--cw-hover); }
    .cw-room h2 .back { display: none; }
    .cw-room h2 .acts { float: right; margin: -4px 0; display: flex; gap: var(--cw-space-1); }
    @media (max-width: 640px) {
      .cw-room h2:has(.back) { padding: 2px var(--cw-space-3) 2px 2px; display: flex; align-items: center; gap: 2px; }
      .cw-room h2 .acts { order: 1; margin: 0 0 0 auto; }
      .cw-room h2 .back { display: grid; place-items: center; width: 44px; height: 44px; }
      .cw-room .msgs { padding: var(--cw-space-2); }
      .cw-room .compose { padding: var(--cw-space-2); }
      .cw-room .compose .send { position: absolute; right: 6px; bottom: 5px; height: 34px; min-height: 0; border-radius: var(--cw-radius-sm); }
    }
}`;
  document.head.append(style);
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids.filter(k => k != null && k !== false));
    return e;
  };
  // A name clicked: what can be done with that person (asked for the first time a name is clicked).
  let personing = null;
  const person = { then: f => (personing ??= ctx.require("person")).then(f) };

  // `title`: text, or an element (a person's name: `directory.nameEl`, filled in when their card is read).
  // `back`: on a phone, the way back to the list (a button in the head).
  async function show(host, conversation, title, { back = null, source = null, acts = null } = {}) {
    const titleEl = typeof title === "string" ? null : title;
    // (A name still being read is not said in the composer: "Message", never a bare code.)
    title = titleEl ? "" : title;
    const placeholder = `Message ${title}`.trim();
    const me = source ? source.me : await space.me.strict();
    const box = el("div", { className: `cw-room${conversation.kind === "direct" ? " direct" : ""}` });
    const msgs = el("ol", { className: "msgs" });
    const said = el("p", { className: "said", hidden: true });
    const form = el("form", { className: "compose" });
    const replying = el("div", { className: "replying", hidden: true });
    // THE COMPOSER (`md-editor`, compact): rich text or Markdown, Enter sends, "@" suggests the room's people; FILES
    // with a message (sealed for this conversation's members) — media inline, others under it.
    const pick = source ? null : attachments.picker({ space: conversation.scope ?? null, from: { app: "chat" }, media: true });
    // MENTIONS: the one source (`person.mentionable`), with this room's own people.
    const suggestPeople = async q => source ? source.suggest(q) : (await ctx.require("person")).mentionable(q, { extra: (await candidates()).map(p => p.did) });
    const ed = mdEditor.create({ compact: true, pick, placeholder, label: placeholder, onSubmit: () => form.requestSubmit(), suggest: suggestPeople, insert: !source });
    ed.disable(true, placeholder);
    // SEND, a button too (touch has no Enter): the box is empty at once, and what was in it stands in the list, "Sending…",
    // until it is saved; refused, it stays there with why, to send again (`outbox`).
    const sendBtn = el("button", { type: "submit", className: "cw-btn primary send", textContent: "Send" });
    const line = el("div", { className: "line" }, ed.el, sendBtn);
    form.append(replying, line);
    const theme = await ctx.require("theme");
    const backBtn = back ? el("button", { type: "button", className: "cw-flat back", title: "Back to the list", ariaLabel: "Back to the list", onclick: back }, theme.icon("back")) : null;
    box.append(el("h2", {}, acts?.length ? el("span", { className: "acts" }, ...acts) : null, backBtn, titleEl ?? title), msgs, said, form);
    host.replaceChildren(box);
    const say = m => ((said.textContent = m ?? ""), (said.hidden = !m));
    // Until every author's feed has been tried, an empty room is not known to be empty: the theme's placeholder.
    msgs.replaceChildren(el("li", {}, theme.loading("Loading messages…")));
    let open = true;
    let settled = false;
    let limit = PAGE;
    let replyTo = null;
    let editing = null;
    // Read by PAGES: the newest messages first, older ones as asked (phase 3, Reads).
    // (The one room of this conversation, opened once a page — `items.room`: reopening it draws what it holds at once.)
    const room = source ?? (await (await ctx.require("items")).room(conversation));
    room.settled.finally(() => {
      settled = true;
      if (open) draw();
    });
    const unsent = outbox.of(`${me}|${conversation.scope?.id ?? ""}|${conversation.id}`);
    const names = new Map();
    const nameOf = did => {
      if (!did) return "?";
      if (source) return source.name(did);
      if (!names.has(did)) {
        names.set(did, null);
        directory.handle.strict(did).then(h => h && open && (names.set(did, h), draw()));
      }
      return directory.shown(did, names.get(did));
    };
    // The body, as Markdown (`markdown`: its media where written, its mentions links to their cards — as everywhere).
    const bodyOf = (text, files = []) => el("div", { className: "text" }, markdown.render(text ?? "", files));
    // This person MENTIONED: by their id (`[@…](person:DID)`), or as written before (`@name#abc123`).
    const mentionsMe = text => String(text ?? "").includes(`(person:${me})`) || [...String(text ?? "").matchAll(MENTION)].some(m => m[0].endsWith(`#${me.replace(/^did:craftec:/, "").slice(0, 6)}`));
    // A person's mark, made once their name is known here (one element a message: a node is in one place).
    // (A member of a room that is not of a space: known here by their account, where they said which — `source.did`.)
    const didOf = id => (source ? source.did(id) : id);
    const faceOf = id => theme.face(nameOf(id), didOf(id) ?? id, { size: 38 });
    const hourOf = t => (t ? new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "");
    const dayOf = t => {
      const d = new Date(t);
      const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
      return ago === 0 ? "Today" : ago === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
    };
    // The messages with the DAY said where it changes, and each author's run of them (within ten minutes) as one block.
    const blocks = (list, byId) =>
      list.flatMap((m, i) => {
        const before = list[i - 1];
        const newDay = !before || dayOf(before.at) !== dayOf(m.at);
        const day = newDay ? el("li", { className: "day", textContent: dayOf(m.at) }) : null;
        // SEVERAL WHO JOINED one after another, on one day: one line, drawn at the first of them (`together`).
        if (m.joined) {
          if (before?.joined && !newDay) return [];
          const end = list.findIndex((x, j) => j > i && !(x.joined && dayOf(x.at) === dayOf(m.at)));
          return [day, together(list.slice(i, end < 0 ? undefined : end))].filter(Boolean);
        }
        const first = newDay || before.by !== m.by || before.kind === "system" || !!m.re || m.at - before.at > 600000;
        return [day, message(m, byId, first)].filter(Boolean);
      });
    // Those who joined, as "5 people joined the room", opened to their names; what is open stays open as the room is
    // drawn again and as more join it.
    const opened = new Set();
    function together(ms) {
      const who = [...new Map(ms.map(m => [m.by, nameOf(m.by)])).values()]; // (one who left and came back: once)
      const li = el("li", { className: "msg system" });
      li.dataset.id = ms[0].id;
      if (who.length === 1) li.append(el("div", { className: "text", textContent: `${who[0]} joined the room` }));
      else {
        const d = el("details", { open: ms.some(m => opened.has(m.id)) }, el("summary", { textContent: `${who.length} people joined the room` }), el("div", { className: "names", textContent: who.join(", ") }));
        d.ontoggle = () => {
          if (d.open && !ms.some(m => opened.has(m.id))) d.lastChild.scrollIntoView({ block: "nearest" }); // (the last line of the room opens below its edge)
          ms.forEach(m => (d.open ? opened.add(m.id) : opened.delete(m.id)));
        };
        li.append(d);
      }
      return li;
    }
    const fail = what => err => say(`${what}: ${ctx.say(err)}`);

    // `first`: the first of its author's messages in a row (their mark, name and hour; the rest under it have none).
    function message(m, byId, first) {
      const li = el("li", { className: m.kind === "system" ? "msg system" : `msg${first ? " first" : ""}${m.by === me ? " mine" : ""}${m.by !== me && (m.mentionsMe ?? mentionsMe(m.body)) ? " me-mentioned" : ""}` });
      li.dataset.id = m.id;
      if (m.re) {
        const q = byId.get(m.re);
        li.append(el("div", { className: "quote" }, theme.icon("reply"), q ? ` ${nameOf(q.by)}: ${markdown.plain(q.body)}` : m.quote ? ` ${m.quote.name}: ${markdown.plain(m.quote.body)}` : " a message not shown"));
      }
      const did = m.by && didOf(m.by);
      const card = e => source?.card ? source.card(m.by, e.currentTarget) : did && person.then(p => p.open(e.currentTarget, did, source ? {} : { space: conversation }));
      if (first && m.by && !(source && m.kind === "system")) {
        const mark = faceOf(m.by);
        mark.classList.add("face");
        mark.onclick = card;
        li.prepend(mark);
      }
      if (first && !(source && m.kind === "system")) li.append(el("div", {}, el("span", { className: did || source?.card ? "who" : "who unlinked", title: source ? `${source.nick(m.by)} in River` : (m.by ?? ""), onclick: card }, ...(did ? theme.named(nameOf(m.by)) : [nameOf(m.by)])), ...[source?.mark?.(m)].filter(Boolean), theme.time(m.at, hourOf)));
      if (editing === m.id) {
        // EDITING: the same editor, its text and files; Enter saves, Escape leaves it as it was.
        const epick = source ? null : attachments.picker({ space: conversation.scope ?? null, from: { app: "chat" }, media: true });
        epick?.preset(m.files ?? []);
        const save = () => {
          const body = fed.value();
          editing = null;
          if ((body || fed.files().length) && (body !== m.body || fed.files().length !== (m.files ?? []).length)) room.edit(m.id, body, { files: fed.files() }).catch(fail("Not edited"));
          draw();
        };
        const fed = mdEditor.create({ compact: true, pick: epick, value: m.body, label: "Edit the message", onSubmit: save, suggest: suggestPeople, insert: !source });
        fed.el.addEventListener("keydown", e => e.key === "Escape" && ((editing = null), draw()));
        li.append(el("div", { className: "editing" }, fed.el, el("div", { className: "hint", textContent: "Enter saves · Escape cancels" })));
        queueMicrotask(() => fed.focus());
      } else if (source && m.kind === "system") li.append(el("div", { className: "text", textContent: m.shown })); // (a nickname is in it: no markup)
      else li.append(bodyOf(m.shown ?? m.body, m.files));
      if (m.edited) li.append(el("span", { className: "edited", textContent: "(edited)" }));
      const att = attachments.show((m.files ?? []).filter(f => !markdown.inlined(m.body).has(markdown.keyOf(f))));
      if (att && editing !== m.id) li.append(att);
      // Reactions: a chip per emoji, yours marked; a click takes yours back or adds it.
      const chips = Object.entries(m.reactions ?? {}).filter(([, who]) => who.length);
      if (chips.length)
        li.append(
          el(
            "div",
            { className: "chips" },
            ...chips.map(([emoji, who]) =>
              el("button", {
                type: "button",
                className: who.includes(me) ? "mine" : "",
                textContent: `${emoji} ${who.length}`,
                title: who.map(nameOf).join(", "),
                onclick: () => room.react(m.id, emoji, !who.includes(me)).catch(fail("Not reacted")),
              }),
            ),
          ),
        );
      if (m.act) li.append(el("button", { type: "button", className: "cw-btn act", textContent: m.act.label, onclick: m.act.run }));
      if (m.unsent) li.append(outbox.line(m.unsent));
      if (m.kind === "system" || m.closed || m.unsent || editing === m.id) return li;
      const tools = el("div", { className: "tools", role: "toolbar", ariaLabel: "Message options" });
      // A TAP on the message (not on a link or a button in it) opens its tools — a touch screen has no hover.
      li.addEventListener("click", e => !HOVER.matches && !e.target.closest("button, a, input, textarea, video, audio, .who") && tools.classList.toggle("open"));
      const pick = el("div", { className: "pick", hidden: true }, ...EMOJI.map(emoji => el("button", { type: "button", textContent: emoji, onclick: () => room.react(m.id, emoji, !(m.reactions?.[emoji] ?? []).includes(me)).catch(fail("Not reacted")) })));
      if (!source?.plain) tools.append(
        el("button", { type: "button", textContent: "Reply", onclick: () => ((replyTo = m), drawReplying(), ed.focus()) }),
        el("button", { type: "button", textContent: "React", onclick: () => ((pick.hidden = !pick.hidden), HOVER.matches || tools.classList.toggle("open", !pick.hidden)) }),
        pick,
      );
      for (const x of source?.more?.(m) ?? []) tools.append(el("button", { type: "button", className: x.danger ? "danger" : "", textContent: x.label, onclick: e => x.run(e.currentTarget) }));
      if (m.by === me && !source?.plain) tools.append(el("button", { type: "button", textContent: "Edit", onclick: () => ((editing = m.id), draw()) }));
      // Hidden for you only (`moderation`: the one check); its author removes it; a moderator hides it for everyone.
      if (m.by !== me && !source) tools.append(el("button", { type: "button", textContent: "Hide", onclick: async () => await (await ctx.require("moderation")).lists().then(l => l.hide({ by: m.by, id: m.id })).catch(fail("Not hidden")) }));
      if (room.mayRemove(m)) tools.append(el("button", { type: "button", className: "danger", textContent: m.by === me ? "Delete" : "Remove", onclick: () => room.remove(m.id).catch(fail("Not removed")) }));
      if (tools.childElementCount) options(li, tools, msgs, () => (pick.hidden = true));
      return li;
    }

    function draw() {
      // A conversation (Messages) shows what people said, never lines about it ("started the conversation", "joined").
      const items = withUnsent(room.list(), unsent, me, source).filter(m => !(m.kind === "system" && !source && (conversation.kind === "direct" || conversation.kind === "group")));
      if (!items.length) {
        if (!settled || msgs.querySelector("[data-arriving]")) return;
        msgs.replaceChildren(el("li", { className: "empty", textContent: title ? `This is the start of ${title}.` : "This is the start of your conversation." }));
        // (Empty here, but not for those who hold its key: said, never "the start of it" — its key on its way, or never sent.)
        if (!source && conversation.scope) ctx.background("room: what cannot be opened", ctx.require("where").then(async w => (await w.arriving(conversation.scope, { apart: true, then: () => open && draw() })) ?? w.unread(conversation.scope, { table: conversation.messages })).then(said => said && open && !room.list().length && msgs.querySelector(":scope > .empty")?.replaceChildren(said)));
        return;
      }
      // (Where the person has gone to stays where it is as the room is drawn again; at the end, the end.)
      const top = msgs.getBoundingClientRect().top;
      const anchor = atEnd ? null : [...msgs.querySelectorAll("li[data-id]")].find(li => li.getBoundingClientRect().bottom > top);
      const from = anchor && anchor.getBoundingClientRect().top;
      const byId = new Map(items.map(m => [m.id, m]));
      const shown = items.slice(-limit);
      const earlier = items.length - shown.length;
      // EARLIER: those held but not shown, else the next page read.
      const readMore = !earlier && room.hasMore?.();
      const heldAgain = held();
      msgs.replaceChildren(
        ...(earlier || readMore
          ? [el("li", {}, el("button", { type: "button", className: "earlier", textContent: earlier ? `Show earlier messages (${earlier})` : "Load earlier messages", onclick: async e => {
              if (earlier) return (limit += PAGE), draw();
              e.target.disabled = true;
              e.target.textContent = "Getting earlier messages from your node…";
              await ctx.optional("room: room.older", room.older(PAGE), () => 0);
              limit += PAGE;
              draw();
            } }))]
          : []),
        ...blocks(shown, byId),
      );
      heldAgain();
      // A MESSAGE asked for (`focus`: a notification or a mention opened): shown — earlier ones brought in until it is —,
      // marked, and KEPT IN VIEW as the room is drawn again (names, reactions arriving), until the person moves.
      if (wanted?.in === conversation.id) {
        const at = msgs.querySelector(`li[data-id="${CSS.escape(wanted.id)}"]`);
        if (at) {
          atEnd = false;
          at.scrollIntoView({ block: "center" });
          if (!wanted.marked) {
            const mine = Object.assign(wanted, { marked: true, flash: true });
            setTimeout(() => ((mine.flash = false), msgs.querySelector(".flash")?.classList.remove("flash")), 2500);
          }
          at.classList.toggle("flash", wanted.flash);
          return;
        }
        if (items.some(m => m.id === wanted.id)) return (limit = items.length), draw();
        // (Its id says when it was written: older than what is held, the next page is read.)
        const when = parseInt(/^t([0-9a-z]{9})/.exec(wanted.id)?.[1] ?? "", 36) || 0;
        if (room.hasMore?.() && when <= items[0].at) {
          bringing ??= ctx.optional("room: to the message", room.older(200), () => 0).then(n => ((bringing = null), (limit += n || 0), n ? open && draw() : missing()));
        } else if (settled) missing();
      }
      const kept = anchor && msgs.querySelector(`li[data-id="${CSS.escape(anchor.dataset.id)}"]`);
      if (kept) msgs.scrollTop += kept.getBoundingClientRect().top - from;
      else if (atEnd) msgs.scrollTop = msgs.scrollHeight;
    }
    const held = keyboard(msgs);
    let bringing = null;
    const missing = () => {
      if (wanted?.in !== conversation.id) return;
      wanted = null;
      say("That message is not here any more: it was deleted, or hidden.");
    };
    let atEnd = true;
    let moving = null;
    const moved = () => {
      clearTimeout(moving);
      moving = setTimeout(() => (moving = null), 3000);
      if (wanted?.marked) wanted = null;
    };
    for (const e of ["wheel", "touchmove", "pointerdown", "keydown"]) box.addEventListener(e, moved, { passive: true });
    // (Moved by the person, never by the room growing under them; a scrollbar held, or a flick, goes on a while.)
    // (Made lower or higher, by what stands above it or a phone's keyboard: the newest stays in sight.)
    new ResizeObserver(() => atEnd && (msgs.scrollTop = msgs.scrollHeight)).observe(msgs);
    msgs.addEventListener("scroll", () => moving && (atEnd = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 40));
    function drawReplying() {
      replying.hidden = !replyTo;
      if (!replyTo) return;
      replying.replaceChildren(
        el("span", { textContent: `Replying to ${nameOf(replyTo.by)}: ${markdown.plain(replyTo.body)}` }),
        el("button", { type: "button", title: "Cancel the reply", ariaLabel: "Cancel the reply", onclick: () => ((replyTo = null), drawReplying()) }, theme.icon("close")),
      );
    }

    // MENTIONS while typing: `@` and the start of a name → the people of this room (who wrote here, and its members).
    let people = null;
    const candidates = async () => {
      if (!people) {
        const dids = new Set(room.list().map(m => m.by).filter(Boolean));
        const sp = conversation.scope && conversation.scope.kind !== "account" ? conversation.scope : null;
        if (sp) for (const d of await ctx.optional("room: members", (await ctx.require("conversation")).members(sp), () => [])) dids.add(d);
        dids.delete(me);
        people = await Promise.all([...dids].map(async d => ({ did: d, shown: directory.shown(d, await directory.handle.strict(d)) })));
      }
      return people;
    };

    room.onChange(() => open && editing === null && draw());
    const unwatch = unsent.onChange(() => open && editing === null && draw());
    draw();
    form.onsubmit = async e => {
      e.preventDefault();
      const text = ed.value();
      if (pick?.busy()) return say("Still sending the files: a moment…");
      const withFiles = pick?.files() ?? [];
      if (!text && !withFiles.length) return;
      say(null);
      if (wanted?.marked) wanted = null;
      atEnd = true;
      const re = replyTo?.id ?? null;
      ed.clear();
      replyTo = null;
      drawReplying();
      unsent.send({ body: text, files: withFiles, re }, m => room.post("message", m.body, { re: m.re, files: m.files, id: m.id }));
    };
    // Who may post here (the app's setting in the space): the composer says so when this person may not.
    let mayPostNow = false;
    const gate = () => {
      const ok = room.mayPost() && !conversation.early;
      sendBtn.hidden = !ok;
      ed.disable(!ok, ok ? placeholder : conversation.early ? "One moment…" : ({ admins: "Only admins post here", owner: "Only the owner posts here", nobody: "Nobody posts here", key: "The room has a new key. You get it once its owner is online.", left: "They are not in the room any more", nokey: "They can't get direct messages until they open the room in River again", out: "You were removed from this room", gone: "This room was removed from your account", visit: "Join the room to write in it", members: "Only its members write here", looking: "Looking for the room…" }[room.postingRule()] ?? "You may not post here"));
      mayPostNow = ok;
    };
    gate();
    room.onChange(gate);
    if (mayPostNow) ed.focus();
    // (A channel opened by its address alone, `chat` `earlyChannel`: written in only once it is known whose it is. One kept
    // to its admins is another place, and what was written before that would have gone to every member.)
    conversation.whenKnown?.(() => open && (gate(), mayPostNow && document.activeElement === document.body && ed.focus()));
    // On screen: read as it arrives (`activity`), until closed.
    const activity = await ctx.require("activity");
    activity.showing(conversation);
    const mine = (redraw = () => open && (say(null), draw()));
    // Its messages still arriving (every author's feed tried): whoever shows the room waits on it with it.
    return {
      close: () => {
        open = false;
        if (redraw === mine) redraw = null;
        if (wanted?.in === conversation.id && wanted.marked) wanted = null;
        source?.close();
        unwatch();
        activity.showing(null);
      },
      settled: room.settled,
    };
  }

  // FOCUS: the room of the container `place` shows message `id` (`activity`: a notification or a mention opened at it) —
  // now if it is on screen, else once it is drawn.
  let wanted = null;
  let redraw = null;
  function focus(id, place) {
    wanted = { id, in: place };
    redraw?.();
  }
  return { show, focus };
}
