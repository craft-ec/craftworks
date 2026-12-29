// MEMBERS LIST, a component: people, each with their roles — the ONE list wherever members show: a space's Contact app,
// Settings' "Members & roles", a channel's side panel (its readers), a conversation's, a River room's. MANAGE: where this person may, each
// one's roles given and taken back (Admin: the owner's alone to give; a role only by who holds all it may) and people
// removed (below one's own rank). A name opens what can be done with that person (`person`). Drawn again as the
// space's acts change. UI only: roles and acts are `roles`', removals `moderation`'s, names `directory`'s.
//
//   const ml = await ctx.require("members-list");
//   host.append(await ml.show(sp, { manage, who }))   // manage: the tools above; who: only who may read a channel
//                                                      // ("admins", "role:<id>"…; none: every member)
//   const l = ml.list(); host.append(l.el)             // the list alone, for people who are not a space's:
//   l.fill([{ title, face, name, words, you, role, mark, chips, acts, open }])
//        // `face`, `name`, `mark` (beside the name), `chips` (a line of their own), `acts`: elements; `role`: words, at the
//        // end of the line, with "You" on one's own, which is first; `words`: more to find them by; `open(anchor)`: a click on the row, their card
//   ml.account(did, sp)                                // a row's title, face, name and card, of an account
//   ml.act(label, run, title)                          // one of a row's `acts`: `run(button)`
export async function start(ctx) {
  const [roles, moderation, directory, person, space] = await Promise.all(["roles", "moderation", "directory", "person", "space"].map(n => ctx.require(n)));
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-members { display: grid; gap: 2px; }
    .cw-members .m { display: flex; flex-wrap: wrap; gap: 4px var(--cw-space-2); align-items: center; padding: 6px var(--cw-space-2); border-radius: var(--cw-radius-sm); cursor: pointer; }
    .cw-members .m:hover { background: var(--cw-hover); }
    .cw-members .m[hidden] { display: none; }
    .cw-members .w { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 6px; }
    .cw-members .n { font-weight: 500; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-members .q { color: var(--cw-muted); font-size: var(--cw-text-xs); }
    .cw-members .role { max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-members .chips { flex: 1 1 100%; display: flex; flex-wrap: wrap; gap: 4px; padding-left: calc(28px + var(--cw-space-2)); }
    .cw-members .seek { margin: 0 var(--cw-space-2) var(--cw-space-2); min-width: 0; }
    .cw-members .none { margin: 0; padding: 9px var(--cw-space-2); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-members .chip.key.ok { color: var(--cw-muted); }
    .cw-members .chip.key.warn { color: var(--cw-danger); border-color: var(--cw-danger); }
    .cw-members .chip { font-size: var(--cw-text-xs); border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); padding: 1px 8px; color: var(--cw-muted); display: inline-flex; gap: 4px; align-items: center; }
    .cw-members .acts { margin-left: auto; }
    .cw-members .acts button { font: inherit; font-size: var(--cw-text-sm); cursor: pointer; border: 0; background: none; color: var(--cw-muted); padding: 2px 6px; }
    .cw-members .acts button:hover { color: var(--cw-danger); }
    .cw-members .said { color: var(--cw-danger); margin: 0; font-size: var(--cw-text-sm); }
}`;
  document.head.append(style);
  const { h, ask } = await ctx.require("theme");

  const act = (label, run, title = "") => h("button", { type: "button", textContent: label, title, onclick: e => (e.stopPropagation(), run(e.currentTarget)) });
  // ONE LINE: face, name, what they are here; the whole of it opens their card, what is on it does its own.
  const line = ({ title = "", face, name, you, role, mark, chips = [], acts = [], open }) => {
    const [more, does, is] = [chips.filter(Boolean), acts.filter(Boolean), [role, you && "You"].filter(Boolean).join(" · ")];
    Object.assign(name, { tabIndex: 0, role: "button", onkeydown: e => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open(name)) });
    const row = h("div", { className: "m", title }, face,
      h("span", { className: "w" }, name, mark ?? null),
      is ? h("span", { className: "q role", textContent: is, title: is }) : null,
      does.length ? h("span", { className: "acts" }, ...does) : null,
      more.length ? h("span", { className: "chips" }, ...more) : null);
    row.onclick = e => e.target.closest("button, label, input") || open(name);
    return row;
  };
  // THE ROWS, with a search from ten people on, which stays as it is while they change.
  function list() {
    const box = h("div", { className: "cw-members" });
    const none = h("p", { className: "none", textContent: "Nobody by that name here." });
    const seek = h("input", { type: "search", className: "seek", placeholder: "Search members", ariaLabel: "Search members", autocomplete: "off", oninput: () => sift() });
    let rows = [];
    const sift = () => {
      const t = seek.value.trim().toLowerCase();
      for (const { row, words } of rows) row.hidden = !!t && !`${row.querySelector(".n").textContent} ${words}`.toLowerCase().includes(t);
      none.hidden = !t || rows.some(r => !r.row.hidden);
    };
    const fill = (people, ...after) => {
      // (Oneself first: nobody looks for their own line.)
      rows = [...people].sort((a, b) => !!b.you - !!a.you).map(p => ({ words: p.words ?? "", row: line(p) }));
      if (rows.length < 10 && !seek.value) seek.remove();
      else if (seek.parentNode !== box) box.prepend(seek);
      for (const x of [...box.children]) if (x !== seek) x.remove();
      box.append(...rows.map(r => r.row), none, ...after);
      sift();
    };
    return { el: box, fill };
  }

  // (Somebody by their account: their face, their name, their card.)
  const account = (did, sp) => ({ title: did, face: directory.faceEl(did, 28), name: directory.nameEl(did, "span", { className: "n" }), open: at => person.open(at, did, { space: sp }) });

  async function show(sp, { manage = false, who = null } = {}) {
    const [r, mod, me] = await Promise.all([roles.of.strict(sp), moderation.of(sp), space.account.strict()]);
    const { el: box, fill } = list();
    const said = h("p", { className: "said", hidden: true });
    const say = t => ((said.textContent = t ?? ""), (said.hidden = !t));
    const mine = () => r.role(me.id);
    const may = what => manage && r.can(me.id, what);
    // A lasting act asks first (`theme.ask`: the one panel).
    const lasting = (label, run, confirm) =>
      act(label, async b => {
        if (!(await ask(b, { text: confirm, ok: label }))) return;
        b.disabled = true;
        await run().then(() => r.refresh(), err => say(`${label}: ${ctx.say(err)}`));
        b.disabled = false;
      });
    const tick = (label, on, run) => {
      const c = h("input", { type: "checkbox", checked: on });
      c.onchange = () => (say(""), run(c.checked).then(() => r.refresh(), err => say(`Role: ${ctx.say(err)}`)));
      return h("label", { className: "chip", onclick: e => e.stopPropagation() }, c, label);
    };
    // WHAT EACH MEMBER's PAGE REPORTED IT CANNOT READ here (`conversation.keyStatus`) — seen by any member, so nobody has
    // to ask another for a log. DIAGNOSTICS only (debugging: `edge.prefs` "diagnostics", Settings → Content).
    let keyState = null;
    // …and WHETHER EACH IS IN THE SPACE's KEY TREE (BeeKEM: what its tables are sealed with) — its NODE's word
    // (`Decided.accounts`, `members.group(sp).holds`), shown as said: never judged here from a member's card (G2c 4a —
    // this read each card's member id and matched it against the ids placed).
    let tree = null;
    ctx.background("members-list: edge", ctx
      .require("edge")
      .then(e => e.prefs())
      .then(p => (p.get("diagnostics") ? ctx.require("conversation").then(c => c.keyStatus(sp)) : null)).then(k => k && ((keyState = k), box.isConnected && draw())));
    ctx.background("members-list: tree", ctx
      .require("edge")
      .then(e => e.prefs())
      .then(async p => {
        if (!p.get("diagnostics")) return;
        const g = (await ctx.require("members")).group(sp);
        const said = await g.said();
        const of = new Map();
        for (const m of r.members()) of.set(m.did, await g.holds(m.did).catch(e => ({ why: e?.message ?? String(e) })));
        tree = { of, size: (said?.members ?? []).length, why: said?.why ?? null };
        if (box.isConnected) draw();
      }));
    const treeChip = did => {
      if (!tree) return null;
      const m = tree.of.get(did);
      const inTree = m === true;
      const text = !tree.size ? `no key tree here${tree.why ? ` (${String(tree.why).slice(0, 80)})` : ""}` : inTree ? "in the key tree" : m?.why ? `not in the key tree (${m.why})` : "not in the key tree";
      return h("span", { className: `chip key ${inTree ? "ok" : "warn"}`, textContent: text });
    };
    const keyChip = did => {
      const k = keyState?.members.get(did);
      if (!k) return null;
      // (In the tree or not: `treeChip`. Here what is NOT read: their devices, or what their page reported.)
      if (k.state === "devices not read") return h("span", { className: "chip key warn", textContent: `devices not read here (${k.why})` });
      // What their page reported it cannot read here — shown in full (no hover on a touch screen).
      return k.unread?.length ? h("span", { className: "chip key warn", textContent: `can't read: ${k.unread.join(" · ")}` }) : null;
    };
    const draw = () => {
      const rank = m => ["owner", "admin"].indexOf(m.role) >>> 0; // (the owner, the admins, then the rest as they are)
      const people = r.members().filter(m => !who || r.passes(who, m.did)).sort((a, b) => rank(a) - rank(b));
      fill(
        people.map(m => {
          const role = m.role;
          const held = new Set(r.held(m.did));
          const [chips, is] = [[], []];
          if (role === "owner") is.push("Owner");
          else if (mine() === "owner" && manage && m.did !== me.id) chips.push(tick("Admin", role === "admin", on => r.grant(m.did, on ? "admin" : "member")));
          else if (role === "admin") is.push("Admin");
          if (role !== "owner")
            for (const ro of r.roles()) {
              const mayGive = may("roles") && ro.perms.every(p => r.can(me.id, p));
              if (mayGive) chips.push(tick(ro.name, held.has(ro.id), on => r.act({ act: "assign", did: m.did, role: ro.id, on })));
              else if (held.has(ro.id)) is.push(ro.name);
            }
          const remove = manage && r.mayTakeOut(me.id, m.did) ? lasting("Remove", () => mod.remove(m.did), `Remove ${directory.shown(m.did)} from this space? They read nothing new here.`) : null;
          return { ...account(m.did, sp), you: m.did === me.id, role: is.join(", "), chips: [...chips, keyChip(m.did), treeChip(m.did)], acts: [remove] };
        }),
        said,
      );
    };
    draw();
    r.onChange(() => box.isConnected && draw());
    return box;
  }

  return { show, list, act, account };
}
