// SPACE, an app (ARCHITECTURE §1, "The desktop"): where spaces are made, joined and KEPT — their settings and config,
// never their content (owner 10-13: a space's content is each app's). `#/spaces`: the shared spaces this person is in,
// those asked to join, Make one, Join with a code, then EVERY PUBLIC SPACE (`find-spaces`, a visitor's whole page: onlyabrak
// 12-30). `#/spaces/<id>[/<tab>]`: one space's settings (`server-settings`:
// overview, capabilities and their rules, members and roles, invites, the moderation log) — or, for a space this person
// is not in, what joining needs. UI only: spaces are `space`'s, joining `conversation`'s, the rules `roles`'.
// LOOKED FOR ON, while `said` is what the page says.
function lookOn(ctx, said, again) {
  setTimeout(() => said.isConnected && ctx.background("spaces: still arriving", again()), 1000);
  return said;
}

export async function mount(ctx, el) {
  const [space, roles, conversation, theme] = await Promise.all(["space", "roles", "conversation", "theme"].map(n => ctx.require(n)));
  const { h, icon, row, back, head } = theme;
  const [me, login] = [await space.me.strict(), await ctx.require("login")];
  el.innerHTML = `<style>@layer components {
    .sa { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-5); align-content: start; }
    .sa > * { min-width: 0; }
    .sa .set { min-height: 0; }
    .sa h2 { margin: 0 0 var(--cw-space-1); font-size: var(--cw-text-lg); }
    .sa .narrow { max-width: 860px; }
    .sa .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: var(--cw-space-4); }
    .sa .two form { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); align-content: start; background: var(--cw-chrome); border-radius: var(--cw-radius); padding: var(--cw-space-4); }
    .sa .two form p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .sa .two form div { display: flex; gap: var(--cw-space-2); }
    .sa .two form input { flex: 1; min-width: 0; padding: 9px 12px; }
    .sa .said { color: var(--cw-danger); margin: 0; }
    .sa .ok { margin: 0; }
    .sa .made { display: grid; gap: var(--cw-space-4); grid-template-columns: minmax(0, 1fr); }
    .sa .made section { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); justify-items: start; background: var(--cw-chrome); border-radius: var(--cw-radius); padding: var(--cw-space-4); }
    .sa .made section > * { max-width: 100%; }
    .sa .made p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .sa .made .code { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2); }
    .sa .made .code:empty { display: none; }
    .sa .made code { font-size: var(--cw-text-lg); overflow-wrap: anywhere; user-select: all; }
  }</style><div class="sa"></div>`;
  const root = el.querySelector(".sa");
  const said = h("p", { className: "said", hidden: true });
  const fail = e => ((said.textContent = ctx.say(e)), (said.className = "said"), (said.hidden = false));

  // THE LIST: two VIEWS (`ctx.view`: loading, empty, redrawn when what they read changes — a space made or joined on
  // another device appears here with no page change) and the two forms, drawn once (never redrawn under the typing).
  let views = [];
  // (Used: the box empty again and its draft dropped — `drafts`. A name or a code left there was pressed a second time.)
  const emptied = input => ((input.value = ""), input.dispatchEvent(new Event("input", { bubbles: true })));
  async function list() {
    const make = h("form", {}, h("h2", { textContent: "Make a space" }), h("p", { textContent: "For a club, a team or a family: its own chat, board, wiki and more." }), h("div", {}, h("input", { name: "name", placeholder: "Its name", autocomplete: "off", required: true, ariaLabel: "New space" }), h("button", { className: "cw-btn primary", textContent: "Make" })));
    make.onsubmit = async e => {
      e.preventDefault();
      try {
        const s = await space.create("server", make.elements.name.value.trim());
        emptied(make.elements.name);
        location.hash = `#/spaces/${s.id}/made`;
      } catch (err) {
        fail(err);
      }
    };
    const join = h("form", {}, h("h2", { textContent: "Join a space" }), h("p", { textContent: "With the invite code someone in it gave you." }), h("div", {}, h("input", { name: "code", placeholder: "Invite code", autocomplete: "off", required: true, ariaLabel: "Invite code" }), h("button", { className: "cw-btn primary", textContent: "Join" })));
    // IN: said, with the way there (the spaces before the code was sent; null: none sent).
    let before = null;
    const entered = async mine => {
      const s = before && said.className === "ok" && !said.hidden && mine.find(s => s.kind === "server" && !space.isGroup(s) && !before.has(s.id));
      if (!s || !(await conversation.isIn(s)) || !before || said.hidden) return;
      before = null;
      said.replaceChildren("You are in ✓ ", h("a", { href: `#/s/${s.id}`, textContent: `Open ${space.shown(s)}` }));
    };
    join.onsubmit = async e => {
      e.preventDefault();
      try {
        said.hidden = true;
        before = new Set((await space.mine()).map(s => s.id));
        await conversation.join(join.elements.code.value);
        emptied(join.elements.code);
        said.hidden = false;
        said.className = "ok";
        said.textContent = "Code sent ✓ The space appears in the list above when you are in. It can take a few minutes.";
        ctx.background("spaces: in", entered(await space.mine()));
      } catch (err) {
        fail(err);
      }
    };
    const mineEl = h("div");
    // REQUESTED: the spaces asked to join, each with where it stands.
    const requested = h("div");
    const STATUS = { asked: "Asked: a member lets you in or says no", code: "Asked with a code: a member lets you in or says no" };
    const everyone = h("div");
    root.replaceChildren(h("div", { className: "narrow" }, head("Your spaces"), mineEl), h("div", { className: "narrow" }, requested), h("div", { className: "two narrow" }, make, join), said, everyone);
    const [person, find] = await Promise.all(["person", "find-spaces"].map(n => ctx.require(n)));
    views = [
      find.all(everyone),
      ctx.view(mineEl, {
        read: async () => {
          const mine = await space.mine();
          ctx.background("spaces: in", entered(mine));
          // (A GROUP is not one: a channel's own readers, a circle — the side panel leaves them out too.)
          return mine.filter(s => s.kind === "server" && !space.isGroup(s)).map(s => ({ id: s.id, name: space.shown(s) }));
        },
        draw: mine => h("div", { className: "cw-rows" }, ...mine.map(s => row({ pic: theme.face(s.name, s.id, { size: 44, square: true }), name: h("a", { href: `#/s/${s.id}`, textContent: s.name, style: "color:inherit;text-decoration:none" }), end: [h("a", { className: "cw-btn", href: `#/spaces/${s.id}` }, icon("settings"), "Settings")] }))),
        looks: { empty: "You are in no shared space yet." },
      }),
      ctx.view(requested, {
        read: () => conversation.waiting(),
        draw: ws => h("div", {}, h("h2", { textContent: "Requested" }), h("div", { className: "cw-rows" }, ...ws.map(w => row({ pic: icon("clock"), name: h("button", { type: "button", className: "cw-flat", title: w.id ?? w.code, textContent: w.name ?? (w.code ? `code ${w.code}` : `a space #${String(w.id).slice(0, 6)}`), onclick: e => w.desc && person.openSpace(e.currentTarget, w.desc) }), sub: STATUS[w.status] ?? w.status ?? "", end: [h("button", { type: "button", className: "cw-btn", textContent: "Cancel", onclick: async e => ((e.currentTarget.disabled = true), await conversation.cancelJoin(w.key)) })] })))),
        // (No requests: nothing shown — not a line saying so.)
        looks: { empty: () => document.createTextNode(""), loading: () => document.createTextNode(""), failed: () => document.createTextNode("") },
      }),
    ];
  }

  // A VISITOR has none of their own: every public space, and the way in.
  async function visitor() {
    const everyone = h("div");
    root.replaceChildren(everyone, theme.state("Log in to see your spaces, or to make or join one.", { act: login.buttons() }));
    views = [(await ctx.require("find-spaces")).all(everyone, { first: true })];
  }

  // ONE SPACE: its SETTINGS AND CONFIG only (owner 10-13: its content is each app's) — for a member the one settings
  // page (`server-settings`: overview, capabilities and their rules, members and roles, invites, the moderation log);
  // for a space this person is not in, what joining needs: what it says it is, how many are in it, Join or Request.
  async function one(id, tab, focus) {
    // (Their list still arriving: said — never "Not listed" from a list not read whole, R2.)
    const sp = !me ? null : await space.find.strict(id).catch(e => {
      if (e?.kind !== "not-yet") throw e;
      root.replaceChildren(lookOn(ctx, h("p", { className: "said", textContent: "Your spaces are still arriving…" }), () => one(id, tab, focus)));
      return undefined;
    });
    if (sp === undefined) return;
    if (!sp || sp.kind !== "server") return outside(id);
    if (tab === "made") return made(sp);
    const host = h("div", { className: "set" });
    const settings = await ctx.require("server-settings");
    // ITS PARTS, in the side panel beneath the space (as your Settings' are).
    tab ||= "overview";
    menu((await settings.parts(sp)).map(p => ({ label: p.label, icon: p.icon, href: p.key === "overview" ? `#/spaces/${id}` : `#/spaces/${id}/${p.key}`, on: p.key === tab, role: "here" })));
    root.replaceChildren(host);
    await settings.render(host, sp, { tab, focus: focus || null, left: () => (location.hash = "#/spaces") });
  }
  // JUST MADE: the first thing a space needs is people — someone known, or a code to send — then it is opened.
  async function made(sp) {
    const person = await ctx.require("person");
    const who = person.pick({ label: "People to invite" });
    const note = h("p", { className: "ok", role: "status" });
    const code = h("div", { className: "code" });
    const invite = h("button", { type: "button", className: "cw-btn primary", textContent: "Invite" });
    invite.onclick = async () => {
      const dids = await who.value();
      if (!dids.length) return who.focus();
      invite.disabled = true;
      note.textContent = "Inviting…";
      const failed = [];
      for (const did of dids) await conversation.invite(sp, did).then(() => who.drop(did), e => failed.push(ctx.say(e)));
      note.textContent = failed.length ? `Not everyone was invited: ${failed[0]}` : `Invited ✓ The space is in their list the next time they are online.`;
      invite.disabled = false;
    };
    const make = h("button", { type: "button", className: "cw-btn", textContent: "Make an invite code" });
    make.onclick = async () => {
      make.disabled = true;
      try {
        const c = await conversation.createInvite(sp, { days: 7, uses: 0 });
        const copy = h("button", { type: "button", className: "cw-btn", textContent: "Copy" });
        copy.onclick = () => (theme.copy(c), (copy.textContent = "Copied ✓"));
        code.replaceChildren(h("code", { textContent: c }), copy);
        make.remove();
      } catch (e) {
        note.textContent = ctx.say(e);
        make.disabled = false;
      }
    };
    root.replaceChildren(h("div", { className: "narrow made" },
      head(`${space.shown(sp)} is ready`, { sub: "Invite people now, or later from its settings.", acts: [h("a", { className: "cw-btn primary", href: `#/s/${sp.id}`, textContent: "Open the space" })] }),
      h("section", {}, h("h2", { textContent: "Someone you know" }), who.el, h("div", {}, invite)),
      h("section", {}, h("h2", { textContent: "Anyone else" }), h("p", { textContent: "Send them a code. They enter it in Spaces, under Join a space. It works for 7 days." }), make, code),
      note,
      h("p", {}, h("a", { href: `#/spaces/${sp.id}`, textContent: "Choose its apps and rules" }))));
  }
  async function outside(id) {
    const desc = await (await ctx.require("items")).publicSpace(id, { wait: 10000 });
    const yours = back("#/spaces", me ? "Your spaces" : "Public spaces");
    if (!desc) return root.replaceChildren(...[yours, theme.state(await where.notListed(), { act: me ? null : login.buttons() })].filter(Boolean));
    const pr = await roles.ofPublic(desc);
    await pr.settled;
    const about = pr.config?.("space", "about", "") ?? "";
    const n = pr.members().length;
    const join = await (await ctx.require("join-button")).control(desc, { open: `#/s/${desc.id}`, policy: pr.policy("", "join") });
    // WHAT OPENS FROM OUTSIDE: each app whose part of the space anyone may read (`where`'s one rule), a link to it there.
    const open = h("div", {});
    ctx.background("spaces: open to anyone", (async () => {
      const could = ctx.apps.filter(a => a.entry !== "personal" && a.route !== "/contact" && (a.views ?? []).includes("shared") && (a.views ?? []).includes("public"));
      const on = await Promise.all(could.map(a => ctx.optional("spaces: open to anyone", where.opensFromOutside(desc, a.route.slice(1)), () => false)));
      const apps = could.filter((a, i) => on[i]);
      if (!apps.length) return;
      const tiles = h("div", {});
      open.replaceChildren(h("p", { className: "ok", textContent: "These are open to anyone. The rest of it opens once you are in." }), tiles);
      (await ctx.require("app-icons")).grid(tiles, apps.map(a => ({ app: a, href: `#/s/${id}${a.route}` })));
    })());
    root.replaceChildren(...[
      yours,
      head(space.shown(desc), { sub: `${n} member${n === 1 ? "" : "s"}${me ? " · you are not in it" : ""}` }),
      about ? h("p", { className: "ok", textContent: String(about) }) : null,
      join,
      open,
    ].filter(Boolean));
  }

  const where = await ctx.require("where");
  const menu = (parts, on = false) => where.menu([...(me ? [{ label: "Your spaces", icon: "spaces", href: "#/spaces", on }] : []), ...parts]);
  const draw = () => {
    for (const v of views) v.stop();
    views = [];
    said.hidden = true;
    const [id, tab, focus] = (ctx.sub ?? "").split("/");
    menu([], !id);
    root.replaceChildren(theme.loading?.("Opening the space…") ?? "");
    if (!me && !id) return visitor().catch(fail);
    return (id ? one(id, tab, focus) : list()).catch(fail);
  };
  where.onMove(el, () => draw());
  await draw();
}
