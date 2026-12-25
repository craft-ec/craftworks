// CONTACTS, a page: the people this person knows — friend requests, friends, following, hidden, blocked (the one
// `people-list`) — and FIND someone by `name#abc123` or their id, opening what can be done with them (the one `person`
// menu: message, friend, follow, hide, block); and "Let people find me". Its HOME (`#/discover/contact`, its
// public view): the people who chose to be shown, each opening the same menu. UI only: people are `directory`'s.
export async function mount(ctx, el) {
  const [conversation, person, list, directory, theme] = await Promise.all(["conversation", "person", "people-list", "directory", "theme"].map(n => ctx.require(n)));
  // WHERE (`where`): your people, or DISCOVER (anyone listed) — the tabs every app has.
  const at = await (await ctx.require("where")).of({ kind: "contact", app: "contact", saves: false });
  at.tabs([], { groups: false });
  if (at.discover) return people(ctx, el, { directory, person });
  if (at.space) return spacePeople(ctx, el, at.space);
  el.innerHTML = `
    <style>@layer apps {
      .ct { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-5); max-width: 860px; }
      .ct form { display: flex; gap: var(--cw-space-2); }
      .ct form input { flex: 1; min-width: 0; padding: 10px var(--cw-space-3); border-radius: var(--cw-radius-sm); }
      .ct .said { color: var(--cw-danger); font-size: var(--cw-text-sm); margin: 0; }
      .ct .listed { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--cw-space-3); align-items: center; cursor: pointer; border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-4); }
      .ct .listed input { width: 18px; height: 18px; margin: 0; accent-color: var(--cw-accent); }
      .ct .listed span { grid-column: 2; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .ct .spaces h2 { margin: 0 0 var(--cw-space-1); font-size: 1.05rem; }
      .ct details { border-bottom: 1px solid var(--cw-line); }
      .ct summary { display: flex; align-items: center; gap: var(--cw-space-3); padding: 10px var(--cw-space-2); cursor: pointer; font-weight: 600; list-style: none; border-radius: var(--cw-radius-sm); }
      .ct summary:hover { background: var(--cw-hover); }
      .ct summary::-webkit-details-marker { display: none; }
      .ct summary::after { content: ""; margin-left: auto; width: 7px; height: 7px; border: solid var(--cw-muted); border-width: 0 2px 2px 0; transform: rotate(45deg); }
      .ct details[open] summary::after { transform: rotate(225deg); }
      .ct details .inside { padding: 0 0 var(--cw-space-3) var(--cw-space-4); }
    }</style>
    <div class="ct">
      <form><input name="who" autocomplete="off" placeholder="Find someone: name#abc123 or their id" aria-label="Find someone"><button class="cw-btn primary">Find</button></form>
      <p class="said" hidden></p>
      <div class="list"></div>
      <div class="spaces"></div>
      <label class="listed"><input type="checkbox"><b>Let people find me</b><span>Shows you on Contact's Home. Anyone can find your name, your id and your public posts.</span></label>
    </div>`;
  el.querySelector(".ct").prepend(theme.head("Your people"));
  const said = el.querySelector(".said");
  const form = el.querySelector("form");
  form.onsubmit = async e => {
    e.preventDefault();
    said.hidden = true;
    try {
      const did = await conversation.person(form.elements.who.value);
      person.open(form.elements.who, did);
    } catch (err) {
      said.textContent = ctx.say(err);
      said.hidden = false;
    }
  };
  // LET PEOPLE FIND ME: this person's own choice (their card says it).
  const box = el.querySelector(".listed input");
  ctx.background("contact: directory.isListed", directory.isListed().then(on => (box.checked = on)));
  box.onchange = () =>
    directory.listMe(box.checked).catch(e => {
      box.checked = !box.checked;
      said.textContent = ctx.say(e);
      said.hidden = false;
    });
  await list.show(el.querySelector(".list"));
  // EVERY SPACE's PEOPLE, here too (owner 10-13: contact is in every space — its members — so Contact shows them all,
  // as it chooses: each space its own section, opened when wanted; no switching between spaces).
  const [ml, space] = await Promise.all([ctx.require("members-list"), ctx.require("space")]);
  // (A VIEW: a space joined on another device gets its section here with no page change.)
  const sections = el.querySelector(".spaces");
  ctx.view(sections, {
    read: async () => (await space.mine()).filter(s => s.kind === "server").map(s => ({ id: s.id, name: space.shown(s) })),
    draw: list => {
      const all = theme.h("div", {}, theme.h("h2", { textContent: "In your spaces" }));
      for (const { id, name } of list) {
        const d = Object.assign(document.createElement("details"), { className: "space-people" });
        d.append(theme.h("summary", {}, theme.face(name, id, { size: 38, square: true }), name));
        let shown = false;
        d.ontoggle = async () => {
          if (!d.open || shown) return;
          shown = true;
          const sp = (await space.mine()).find(x => x.id === id);
          d.append(theme.h("div", { className: "inside" }, sp ? await ml.show(sp, { manage: false }).catch(e => Object.assign(document.createElement("p"), { textContent: ctx.say(e) })) : Object.assign(document.createElement("p"), { textContent: "Not one of your spaces now." })));
        };
        all.append(d);
      }
      return all;
    },
    looks: { empty: () => document.createTextNode(""), loading: () => document.createTextNode("") },
  });
}

// A SPACE's Contact: its people and their roles — the one list (`members-list`), with its tools for who may — and,
// for who may invite, Invite.
async function spacePeople(ctx, el, sp) {
  const [ml, roles, space, theme] = await Promise.all(["members-list", "roles", "space", "theme"].map(n => ctx.require(n)));
  const [r, me] = await Promise.all([roles.of(sp), space.account()]);
  el.innerHTML = `
    <style>@layer apps {
      .ct { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-4); max-width: 860px; }
    }</style>
    <div class="ct"></div>`;
  const root = el.querySelector(".ct");
  const head = theme.head(space.shown(sp), { sub: " ", acts: r.can(me.id, "invite") ? [theme.h("a", { className: "cw-btn primary", href: `#/s/${sp.id}/settings/invites` }, theme.icon("plus"), "Invite")] : [] });
  root.append(head);
  const count = () => (head.querySelector("p").textContent = `${r.membersText()} · you: ${r.role(me.id) ?? "member"}`);
  count();
  r.onChange(() => root.isConnected && count());
  root.append(await ml.show(sp, { manage: true }));
}

// Contact's HOME: the people who chose to be shown (and not flagged by a moderation list you apply).
async function people(ctx, el, { directory, person }) {
  const [moderation, posts, theme] = await Promise.all(["moderation", "items", "theme"].map(n => ctx.require(n)));
  el.innerHTML = `
    <style>@layer apps {
      .ppl { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-3); }
      .ppl .note { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .ppl .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: var(--cw-space-3); }
      .ppl .card { display: grid; justify-items: center; text-align: center; gap: 6px; padding: var(--cw-space-5) var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); cursor: pointer; }
      .ppl .card:hover { background: var(--cw-hover); }
      .ppl .card b { overflow-wrap: anywhere; }
      .ppl .card .s { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    }</style>
    <div class="ppl"><div class="grid"></div></div>`;
  el.querySelector(".ppl").prepend(theme.head("People", { sub: "People who chose to be shown here. Show yourself from your own people page." }));
  const grid = el.querySelector(".grid");
  const h = (await ctx.require("theme")).h;
  // A VIEW: who chose to be shown, drawn again when that changes.
  ctx.view(grid, {
    read: async () => {
      const lists = await ctx.optional("contact: moderation.lists", moderation.lists(), () => null);
      return (await directory.listed()).filter(d => !lists?.flagged({ by: d }));
    },
    draw: dids =>
      h(
        "div",
        { style: "display:contents" },
        ...dids.map(d => {
          const name = directory.nameEl(d, "b");
          const about = h("span", { className: "s", textContent: "public profile" });
          ctx.background("contact: posts.list", posts.list({ by: d }).then(ps => (about.textContent = `${ps.length} public post${ps.length === 1 ? "" : "s"}`)));
          return h("div", { className: "card", onclick: e => person.open(e.currentTarget, d) }, directory.faceEl(d, 64), name, about);
        }),
      ),
    looks: { empty: () => h("p", { className: "note", textContent: "Nobody listed" }), loading: () => theme.loading("Finding people…") },
  });
}
