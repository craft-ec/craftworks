// SPACE, an app (ARCHITECTURE §1, "The desktop"): where spaces are made, joined and KEPT — their settings and config,
// never their content (owner 10-13: a space's content is each app's). `#/spaces`: the shared spaces this person is in,
// those asked to join, Make one, Join with a code. `#/spaces/<id>[/<tab>]`: one space's settings (`server-settings`:
// overview, capabilities and their rules, members and roles, invites, the moderation log) — or, for a space this person
// is not in, what joining needs. UI only: spaces are `space`'s, joining `conversation`'s, the rules `roles`'.
export async function mount(ctx, el) {
  const [space, roles, conversation, theme] = await Promise.all(["space", "roles", "conversation", "theme"].map(n => ctx.require(n)));
  const { h, icon, row, back, head } = theme;
  el.innerHTML = `<style>@layer components {
    .sa { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-5); align-content: start; }
    .sa > * { min-width: 0; }
    .sa .set { min-height: 0; }
    .sa h2 { margin: 0 0 var(--cw-space-1); font-size: 1.05rem; }
    .sa .narrow { max-width: 860px; }
    .sa .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: var(--cw-space-4); }
    .sa .two form { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); align-content: start; background: var(--cw-chrome); border-radius: var(--cw-radius); padding: var(--cw-space-4); }
    .sa .two form p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .sa .two form div { display: flex; gap: var(--cw-space-2); }
    .sa .two form input { flex: 1; min-width: 0; padding: 9px 12px; }
    .sa .said { color: var(--cw-danger); margin: 0; }
    .sa .ok { margin: 0; }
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
        location.hash = `#/spaces/${s.id}`;
      } catch (err) {
        fail(err);
      }
    };
    const join = h("form", {}, h("h2", { textContent: "Join a space" }), h("p", { textContent: "With the invite code someone in it gave you." }), h("div", {}, h("input", { name: "code", placeholder: "Invite code", autocomplete: "off", required: true, ariaLabel: "Invite code" }), h("button", { className: "cw-btn primary", textContent: "Join" })));
    // IN: said, with the way there (the spaces before the code was sent; null: none sent).
    let before = null;
    const entered = mine => {
      const s = before && said.className === "ok" && !said.hidden && mine.find(s => s.kind === "server" && !before.has(s.id));
      if (!s) return;
      before = null;
      said.replaceChildren("You are in ✓ ", h("a", { href: `#/spaces/${s.id}`, textContent: `Open ${space.shown(s)}` }));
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
        entered(await space.mine());
      } catch (err) {
        fail(err);
      }
    };
    const mineEl = h("div");
    // REQUESTED: the spaces asked to join, each with where it stands.
    const requested = h("div");
    const STATUS = { asked: "Asked: a member lets you in or says no", code: "Asked with a code: a member lets you in or says no" };
    root.replaceChildren(h("div", { className: "narrow" }, head("Your spaces"), mineEl), h("div", { className: "narrow" }, requested), h("div", { className: "two narrow" }, make, join), said);
    const person = await ctx.require("person");
    views = [
      ctx.view(mineEl, {
        read: async () => {
          const mine = await space.mine();
          entered(mine);
          return mine.filter(s => s.kind === "server").map(s => ({ id: s.id, name: space.shown(s) }));
        },
        draw: mine => h("div", { className: "cw-rows" }, ...mine.map(s => row({ pic: theme.face(s.name, s.id, { size: 44, square: true }), name: h("a", { href: `#/spaces/${s.id}`, textContent: s.name, style: "color:inherit;text-decoration:none" }), end: [h("a", { className: "cw-btn", href: `#/spaces/${s.id}` }, icon("settings"), "Settings")] }))),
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

  // ONE SPACE: its SETTINGS AND CONFIG only (owner 10-13: its content is each app's) — for a member the one settings
  // page (`server-settings`: overview, capabilities and their rules, members and roles, invites, the moderation log);
  // for a space this person is not in, what joining needs: what it says it is, how many are in it, Join or Request.
  async function one(id, tab, focus) {
    // (Their list still arriving: said — never "Not listed" from a list not read whole, R2.)
    const sp = await space.find.strict(id).catch(e => {
      if (e?.kind !== "not-yet") throw e;
      root.replaceChildren(h("p", { className: "said", textContent: "Your spaces are still arriving…" }));
      return undefined;
    });
    if (sp === undefined) return;
    if (!sp || sp.kind !== "server") return outside(id);
    const host = h("div", { className: "set" });
    const settings = await ctx.require("server-settings");
    // ITS PARTS, in the side panel beneath the space (as your Settings' are).
    tab ||= "overview";
    menu((await settings.parts(sp)).map(p => ({ label: p.label, icon: p.icon, href: p.key === "overview" ? `#/spaces/${id}` : `#/spaces/${id}/${p.key}`, on: p.key === tab, role: "here" })));
    root.replaceChildren(host);
    await settings.render(host, sp, { tab, focus: focus || null, left: () => (location.hash = "#/spaces") });
  }
  async function outside(id) {
    const desc = await (await ctx.require("items")).publicSpace(id);
    if (!desc) return root.replaceChildren(back("#/spaces", "Your spaces"), theme.state("This space is not listed. Join it with an invite code."));
    const pr = await roles.ofPublic(desc);
    await pr.settled;
    const about = pr.config?.("space", "about", "") ?? "";
    const n = pr.members().length;
    const join = await (await ctx.require("join-button")).control(desc, { open: `#/spaces/${desc.id}`, policy: pr.policy("", "join") });
    root.replaceChildren(
      back("#/spaces", "Your spaces"),
      head(space.shown(desc), { sub: `${n} member${n === 1 ? "" : "s"} · you are not in it` }),
      about ? h("p", { className: "ok", textContent: String(about) }) : null,
      join,
      h("p", { className: "ok", textContent: "Its content opens in each app (Chat, Board, Wiki …) once you are in, or from outside where the space lets anyone read." }),
    );
  }

  const where = await ctx.require("where");
  const menu = (parts, on = false) => where.menu([{ label: "Your spaces", icon: "spaces", href: "#/spaces", on }, ...parts]);
  const draw = () => {
    for (const v of views) v.stop();
    views = [];
    said.hidden = true;
    const [id, tab, focus] = (ctx.sub ?? "").split("/");
    menu([], !id);
    root.replaceChildren(theme.loading?.("Opening…") ?? "");
    return (id ? one(id, tab, focus) : list()).catch(fail);
  };
  where.onMove(el, () => draw());
  await draw();
}
