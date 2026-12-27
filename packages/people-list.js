// PEOPLE LIST, a component: a person's RELATIONS to others — friend requests waiting (answered here), friends,
// following, hidden, blocked — each name opening the one `person` menu (which changes them). Any page shows it: Messages
// (Friends), Account (People). UI only: the relations are `edge.people`'s, requests `conversation`'s, names
// `directory`'s.
//
//   const list = await ctx.require("people-list");
//   const shown = await list.show(host)   // { close }; `only`: one of them alone ("friend", "follow")
export async function start(ctx) {
  const [edge, conversation, directory, person, theme] = await Promise.all(["edge", "conversation", "directory", "person", "theme"].map(n => ctx.require(n)));
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-people { display: grid; gap: var(--cw-space-5); align-content: start; }
    .cw-people h2 { margin: 0 0 var(--cw-space-1); font-size: var(--cw-text-lg); }
    .cw-people h2 span { color: var(--cw-muted); font-weight: 400; }
    .cw-people ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); column-gap: var(--cw-space-4); }
    .cw-people li { display: flex; align-items: center; gap: var(--cw-space-3); padding: 9px var(--cw-space-2); border-radius: var(--cw-radius-sm); }
    .cw-people li .n { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
    .cw-people li:hover { background: var(--cw-hover); }
    .cw-people .asking { background: var(--cw-accent-soft); border-radius: var(--cw-radius); padding: var(--cw-space-3) var(--cw-space-4); }
    .cw-people .asking li { flex-wrap: wrap; row-gap: 4px; }
    .cw-people .asking .stands { box-sizing: border-box; flex: 1 0 100%; min-width: 0; padding-left: calc(38px + var(--cw-space-3)); }
    .cw-people .none { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
}`;
  document.head.append(style);
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids.filter(k => k != null && k !== false));
    return e;
  };
  const SECTIONS = [
    ["friend", "Friends", "No friends yet. Find someone above, or press anyone's name, and add them as a friend."],
    ["asked", "Requests you sent", null],
    ["follow", "Following", "You follow nobody yet."],
    ["hide", "Hidden", null],
    ["block", "Blocked", null],
  ];

  async function show(host, { only = null } = {}) {
    const people = await edge.people();
    const box = el("div", { className: "cw-people" }, theme.loading("Loading people…"));
    host.replaceChildren(box);
    let open = true;
    const row = (did, ...extra) => el("li", { title: did }, directory.faceEl(did, 38), directory.nameEl(did, "span", { className: "n", onclick: e => person.open(e.currentTarget, did) }), ...extra);
    async function draw() {
      const asking = await conversation.friendRequests();
      const all = [...new Set([...asking, ...SECTIONS.flatMap(([rel]) => people.list(rel))])].filter(d => d.startsWith("did:"));
      if (!open) return;
      const parts = [];
      if (asking.length && only !== "follow")
        parts.push(
          el("section", { className: "asking" }, el("h2", { textContent: "Friend requests" }), el("ul", {}, ...asking.map(d => {
            const yes = el("button", { type: "button", className: "cw-btn primary", textContent: "Accept", onclick: () => conversation.answerFriend(d, true).then(draw) });
            const no = el("button", { type: "button", className: "cw-btn", textContent: "Decline", onclick: () => conversation.answerFriend(d, false).then(draw) });
            const r = row(d, yes, no);
            r.append(el("div", { className: "stands" }, person.standing(d)));
            return r;
          }))),
        );
      for (const [rel, title, none] of SECTIONS) {
        if (only && rel !== only) continue;
        const list = people.list(rel);
        if (!list.length && !none) continue;
        // A followed SHARED space (not a person): its name, and Unfollow.
        const item = d =>
          d.startsWith("did:")
            ? row(d)
            : el("li", { title: d }, theme.face(people.about(rel, d)?.name || "a space", d, { size: 38, square: true }), el("span", { className: "n", textContent: `${people.about(rel, d)?.name || "a space"}#${d.slice(0, 6)}` }), el("button", { type: "button", className: "cw-btn", textContent: "Unfollow", onclick: () => people.set(rel, d, false) }));
        parts.push(el("section", {}, el("h2", { textContent: title }, list.length ? el("span", { textContent: ` ${list.length}` }) : null), list.length ? el("ul", {}, ...list.map(item)) : el("p", { className: "none", textContent: none })));
      }
      box.replaceChildren(...parts);
    }
    people.onChange(() => open && draw());
    (await ctx.require("index")).onChange(() => open && draw());
    await draw();
    return { close: () => (open = false) };
  }

  return { show };
}
