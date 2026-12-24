// SERVER SETTINGS, a component: a space's GOVERNANCE (who owns it, handing it on), ADMINISTRATION (members and their
// roles, channels, invite codes) and MODERATION (removing people; the log of every act that counted). UI only: roles
// and acts are `roles`', removals `moderation`'s, invites and admissions `conversation`'s, names `directory`'s; the
// server's channels are the caller's (`channels`: { list, add, rename, remove }).
//
//   const settings = await ctx.require("server-settings");
//   settings.open(server, { tab: "members", channels })   // a dialog
//   settings.render(host, server, { tab, left })          // the same, as a PAGE (the Settings app's)
export async function start(ctx) {
  const [roles, moderation, conversation, directory, theme, node] = await Promise.all(["roles", "moderation", "conversation", "directory", "theme", "node"].map(n => ctx.require(n)));
  const style = document.createElement("style");
  style.textContent = `@layer apps {

    .cw-set { border: 0; border-radius: var(--cw-radius); padding: 0; width: min(760px, calc(100vw - 32px)); height: min(620px, calc(100vh - 64px));
      box-shadow: var(--cw-shadow-lg); background: var(--cw-surface); color: var(--cw-fg); }
    .cw-set[open] { display: grid; grid-template-columns: 180px 1fr; }
    .cw-set .chip { display: inline-flex; align-items: center; gap: 4px; margin: 2px 6px 2px 0; font-size: var(--cw-text-sm); white-space: nowrap; }
    .cw-set span.chip { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); padding: 1px 8px; }
    .cw-set .role-form { display: grid; gap: var(--cw-space-2); padding: var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); margin-bottom: var(--cw-space-3); }
    .cw-set .role-form .perms { display: flex; flex-wrap: wrap; }
    .cw-set .role-form .row { display: flex; gap: var(--cw-space-2); }
    .cw-set nav { background: var(--cw-bg); border-right: 1px solid var(--cw-line); padding: var(--cw-space-3) var(--cw-space-2); display: grid; align-content: start; gap: 2px; }
    .cw-set nav h2 { font-size: var(--cw-text-xs); letter-spacing: .08em; color: var(--cw-muted); margin: var(--cw-space-2) var(--cw-space-2) var(--cw-space-2); text-transform: uppercase;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-set nav button { text-align: left; border: 0; background: none; color: var(--cw-fg); padding: 6px var(--cw-space-2); border-radius: var(--cw-radius-sm); cursor: pointer; font: inherit; }
    .cw-set nav button:hover { background: var(--cw-hover); }
    .cw-set nav button[aria-current="true"] { background: var(--cw-pressed); font-weight: 600; }
    .cw-set nav .close { margin-top: var(--cw-space-4); color: var(--cw-muted); }
    .cw-set main { overflow-y: auto; padding: var(--cw-space-4) var(--cw-space-5); min-width: 0; }
    .cw-set main h3 { margin: 0 0 var(--cw-space-3); font-size: 1.1rem; }
    .cw-set main p.note { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0 0 var(--cw-space-3); }
    .cw-set .said { color: var(--cw-danger); font-size: var(--cw-text-sm); min-height: 1.2em; margin: 0 0 var(--cw-space-2); }
    .cw-set table { width: 100%; border-collapse: collapse; font-size: var(--cw-text-sm); }
    .cw-set td, .cw-set th { text-align: left; padding: 6px var(--cw-space-2); border-bottom: 1px solid var(--cw-line); vertical-align: middle; }
    .cw-set th { color: var(--cw-muted); font-weight: 500; }
    .cw-set tr.me td { background: var(--cw-hover); }
    .cw-set tr.focus td { outline: 2px solid var(--cw-accent); outline-offset: -2px; }
    .cw-set select, .cw-set input { font: inherit; }
    .cw-set button.act.danger { color: var(--cw-danger); }
    .cw-set .row { display: flex; gap: var(--cw-space-2); align-items: center; flex-wrap: wrap; margin-bottom: var(--cw-space-3); }
    .cw-set code.code { font-size: 1.1rem; letter-spacing: .06em; padding: 4px 8px; border-radius: var(--cw-radius-sm); background: var(--cw-hover); }
    .cw-set dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px var(--cw-space-4); margin: 0 0 var(--cw-space-4); }
    .cw-set dt { color: var(--cw-muted); }
    .cw-set dd { margin: 0; }
    .cw-set ol.log { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: var(--cw-text-sm); }
    .cw-set ol.log time { color: var(--cw-muted); margin-right: var(--cw-space-2); font-size: var(--cw-text-xs); }
    /* AS A PAGE (the Space app's): who the space is, its tabs in a line, and one column of settings. */
    .cw-set.page { width: auto; height: auto; box-shadow: none; background: none; display: grid; gap: var(--cw-space-4); }
    .cw-set.page > nav { display: flex; overflow-x: auto; scrollbar-width: none; gap: var(--cw-space-1); padding: 0; background: none; border: 0; border-bottom: 1px solid var(--cw-line); }
    .cw-set.page > nav h2 { display: none; }
    .cw-set.page .said:empty { display: none; }
    .cw-set .log li { padding: 9px 0; border-bottom: 1px solid var(--cw-line); }
    .cw-set.page > nav button { flex: none; white-space: nowrap; padding: 9px var(--cw-space-3); border-radius: 0; border-bottom: 2px solid transparent; color: var(--cw-muted); font-weight: 600; }
    .cw-set.page > nav button[aria-current="true"] { background: none; color: var(--cw-fg); border-bottom-color: var(--cw-accent); }
    .cw-set.page > main { padding: 0; overflow: visible; max-width: 760px; }
    .cw-set.page .id { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: var(--cw-space-4); align-items: center; }
    .cw-set.page .id h1, .cw-set.page .id p { margin: 0; }
    .cw-set.page .id p { color: var(--cw-muted); }
    .cw-set main section { margin-bottom: calc(var(--cw-space-5) * 1.3); }
    .cw-set main h4 { margin: var(--cw-space-4) 0 var(--cw-space-1); font-size: 1rem; }
    .cw-set ul { list-style: none; margin: 0; padding: 0; }
    .cw-set .cap { border-bottom: 1px solid var(--cw-line); padding: 12px 0; }
    .cw-set .cap > label { display: flex; align-items: center; gap: var(--cw-space-3); font-weight: 600; cursor: pointer; }
    .cw-set .cap > label > span { flex: 1; }
    .cw-set .cap > details { margin-top: 4px; }
    .cw-set .cap summary { color: var(--cw-muted); font-size: var(--cw-text-sm); cursor: pointer; }
    .cw-set .cap details > :not(summary) { padding: var(--cw-space-2) 0 var(--cw-space-2) var(--cw-space-4); }
    .cw-set .cap summary:hover { color: var(--cw-fg); }
    @media (max-width: 640px) { .cw-set[open] { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; } .cw-set nav { display: flex; overflow-x: auto; } .cw-set nav button { flex: none; white-space: nowrap; } }
}`;
  document.head.append(style);
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids.filter(k => k != null && k !== false));
    return e;
  };
  const when = t => (t ? theme.at(t) : "never");

  // What a composed role may carry, in words.
  const PERM_NAMES = { post: "Post", invite: "Invite people", channels: "Make and change channels", moderate: "Moderate (hide anything)", remove: "Remove and ban people", apps: "Manage apps and rules", roles: "Manage roles" };
  const newRoleId = () => node.newHex(6);
  const TABS = [
    ["overview", "Overview"],
    ["members", "Members"],
    ["roles", "Roles"],
    ["invites", "Invites"],
    ["log", "Moderation log"],
  ];
  // THE ONE PLACE for a space's settings and config (owner 10-13: "space app only show setting and config"; its content
  // belongs to each app): these tabs, as the Space app's page for the space (`#/spaces/<id>`). CAPABILITIES — what the
  // space enables (every app composes from it) and each one's rules (who may read, post, edit …) — is here too; "Space
  // rules" was the same thing a second time.
  TABS.splice(1, 0, ["capabilities", "Features"]);
  const WORDS = {
    text: "Posts and articles", video: "Videos", audio: "Music and podcasts", image: "Pictures", book: "Books and comics", caption: "Captions",
    note: "Notes", file: "Files", chat: "Chat channels", form: "Forms", wiki: "Wiki pages", vote: "Polls and proposals",
    bundle: "Bundles (sets of any items)", comments: "Comments", reactions: "Votes and reactions", mail: "Mail to the space", doc: "Documents", sheet: "Sheets", slides: "Slides", contact: "Its people (Contact)",
  };

  const render = (host, server, opts = {}) => open(server, { ...opts, host });
  async function open(server, { tab = "overview", focus = null, channels, left = () => {}, host = null } = {}) {
    const [r, mod, me] = await Promise.all([roles.of.strict(server), moderation.of(server), ctx.require("space").then(s => s.account())]);
    await r.refresh();
    // A DIALOG, or (`host`) a PAGE: the same tabs.
    const d = host ? el("div", { className: "cw-set page" }) : el("dialog", { className: "cw-set" });
    const close = () => (host ? null : d.close());
    const nav = el("nav", {}, el("h2", { textContent: server.name }));
    const main = el("main");
    // (A page says whose settings these are; a dialog has its name over its tabs.)
    const count = el("p");
    const counted = () => (count.textContent = `${r.membersText()} · you: ${r.role(me.id) ?? "not a member"}`);
    if (host) (counted(), d.append(el("div", { className: "id" }, theme.face(server.name, server.id, { size: 56, square: true }), el("div", {}, el("h1", { textContent: server.name }), count), el("a", { className: "cw-btn", href: `#/s/${server.id}`, textContent: "Open" }))));
    d.append(nav, main);
    (host ?? document.body).append(d);
    let current = tab === "apps" ? "capabilities" : TABS.some(([k]) => k === tab) ? tab : "overview";
    const said = el("p", { className: "said" });
    const say = m => (said.textContent = m ? String(m) : "");
    // An action button. `confirm`: a lasting act asks again on the button itself ("Confirm: …") before it runs.
    const act = (label, run, cls = "", confirm = null) => {
      let armed = false;
      const b = el("button", { type: "button", className: `act cw-btn ${cls === "main" ? "primary" : cls}`, textContent: label });
      b.onclick = async () => {
        if (confirm && !armed) {
          armed = true;
          b.textContent = `Confirm: ${confirm}`;
          setTimeout(() => ((armed = false), (b.textContent = label)), 5000);
          return;
        }
        b.disabled = true;
        say("");
        try {
          await run();
          await r.refresh();
          draw();
        } catch (err) {
          say(`${label}: ${ctx.say(err)}`);
        } finally {
          b.disabled = false;
        }
      };
      return b;
    };
    const mine = () => r.role(me.id);
    const may = what => r.can(me.id, what);
    const names = new Map();
    const nameOf = did => {
      if (!names.has(did)) {
        names.set(did, directory.shown(did, null));
        directory.name(did).then(n => (names.set(did, n), (host ? d.isConnected : d.open) && ["overview", "log"].includes(current) && draw()));
      }
      return names.get(did);
    };

    const pages = {
      overview() {
        main.append(
          el("p", { className: "note" }, "Owner: ", r.owner ? directory.nameEl(r.owner) : "nobody provable (made before owners were proven)"),
        );
        // THE SPACE's OWN SETTINGS (`app-settings`: Visibility — public or private —, joining, inviting, posting, its
        // about and history): drawn here, the one place (10-16, Ivvor: not shown anywhere — no way to make a space public).
        const own = el("section", {}, el("p", { className: "note", textContent: "Reading its settings…" }));
        main.append(own);
        main.append(el("h3", { textContent: "What each role may do" }), el("section", {}, ...[["Owner", "Everything, and hands the space on"], ["Admin", "Invite, manage channels, remove messages and members"], ["Member", "Post and invite"]].map(([a, b]) => el("div", { className: "cw-setting" }, el("b", { textContent: a }), el("p", { textContent: b })))));
        ctx.require("app-settings").then(a => a.page(server)).then(
          x => own.replaceChildren(x),
          e => own.replaceChildren(el("p", { className: "said", textContent: ctx.say(e) })),
        );
        // LEAVE: out of this person's list. An owner with others still in hands it on first.
        const others = r.members().filter(m => m.did !== me.id);
        main.append(el("h3", { textContent: "Leave" }));
        if (mine() === "owner" && others.length)
          main.append(el("p", { className: "note", textContent: "Hand ownership on first (below)." }));
        else
          main.append(
            el("p", { className: "note", textContent: "Off your list, on every device." }),
            el("div", { className: "row" }, act("Leave space", async () => {
              await (await ctx.require("space")).leave(server);
              close();
              left(server);
            }, "danger", `leave ${server.name}`)),
          );
        if (mine() === "owner") {
          const pick = el("select", {}, el("option", { value: "", textContent: "Hand ownership to…" }), ...r.members().filter(m => m.did !== me.id).map(m => el("option", { value: m.did, textContent: nameOf(m.did) })));
          main.append(
            el("h3", { textContent: "Ownership" }),
            el("p", { className: "note", textContent: "New owner: everything. You: admin." }),
            el(
              "div",
              { className: "row" },
              pick,
              act(
                "Transfer ownership",
                async () => {
                  if (!pick.value) throw new Error("pick a member first");
                  await r.act({ act: "transfer", did: pick.value });
                },
                "danger",
                "hand it on",
              ),
            ),
          );
        }
      },
      // MEMBERS & ROLES: the one list of a space's people (`members-list`), with its tools.
      members() {
        main.append(
          el("p", { className: "note", textContent: "Someone removed reads nothing new, and cannot come back with a code." }),
        );
        const slot = el("div");
        main.append(slot);
        ctx.require("members-list").then(ml => ml.show(server, { manage: true })).then(list => slot.replaceWith(list), err => say(ctx.say(err)));
      },
      // ROLES: composed by who may (`roles`: the owner and admins), each a name and what it may — never more than its
      // maker may. Any app's rule can name one (who may read, post, comment… there).
      roles() {
        const mayCompose = may("roles");
        main.append(
          el("p", { className: "note", textContent: mayCompose ? "Give a role to people on Members, and name it in any rule about who may do what." : "Made by the owner and admins." }),
        );
        const form = (ro = null) => {
          const name = el("input", { value: ro?.name ?? "", placeholder: "Role name (e.g. Moderators)", maxLength: 40, disabled: !mayCompose });
          const boxes = roles.perms.map(p => {
            const box = el("input", { type: "checkbox", checked: !!ro?.perms.includes(p), disabled: !mayCompose || !r.can(me.id, p) });
            return [p, box, el("label", { className: "chip" }, box, ` ${PERM_NAMES[p] ?? p}`)];
          });
          const save = el("button", { type: "button", className: "cw-btn primary", textContent: ro ? "Save" : "Make role", disabled: !mayCompose });
          save.onclick = async () => {
            say("");
            if (!name.value.trim()) return say("Give the role a name.");
            try {
              await r.act({ act: "role", role: ro?.id ?? newRoleId(), name: name.value.trim(), perms: boxes.filter(([, b]) => b.checked).map(([p]) => p) });
              await r.refresh();
              draw();
            } catch (err) {
              say(`Role: ${ctx.say(err)}`);
            }
          };
          const del = ro && mayCompose
            ? el("button", { type: "button", className: "cw-btn danger", textContent: "Delete", onclick: async () => {
                if (!(await theme.ask(del, { text: `Delete the role “${ro.name}”? Whoever holds it loses what it gave.`, ok: "Delete" }))) return;
                try {
                  await r.act({ act: "role", role: ro.id, on: false });
                  await r.refresh();
                  draw();
                } catch (err) {
                  say(`Role: ${ctx.say(err)}`);
                }
              } })
            : null;
          return el("div", { className: "role-form" }, name, el("div", { className: "perms" }, ...boxes.map(([, , l]) => l)), el("div", { className: "row" }, save, ...(del ? [del] : [])));
        };
        for (const ro of r.roles()) main.append(form(ro));
        if (mayCompose) main.append(el("h4", { textContent: "New role" }), form());
      },
      channels() {
        main.append(el("h3", { textContent: "Channels" }));
        if (!channels) return main.append(el("p", { className: "note", textContent: "Open the server in Chat to manage its channels." }));
        const can = may("channels");
        if (!can) main.append(el("p", { className: "note", textContent: "Owner and admins only." }));
        const rows = channels.list().map(c => {
          const name = el("input", { value: c.name, disabled: !can });
          return el(
            "tr",
            {},
            el("td", {}, el("span", { textContent: "# " }), name),
            el(
              "td",
              {},
              ...(can
                ? [
                    act("Rename", () => channels.rename(c, name.value)),
                    act("Delete", () => channels.remove(c), "danger", `delete #${c.name}`),
                  ]
                : []),
            ),
          );
        });
        main.append(el("table", {}, el("tbody", {}, ...rows)));
        if (can) {
          const fresh = el("input", { placeholder: "new-channel" });
          main.append(el("div", { className: "row", style: "margin-top: var(--cw-space-3)" }, fresh, act("Add channel", () => channels.add(fresh.value), "main")));
        }
      },
      invites() {
        if (!may("invite")) return main.append(el("p", { className: "note", textContent: "You cannot invite to this space." }));
        main.append(
          el("p", {
            className: "note",
            textContent: "A code lets its holder in by themselves. Where the space lets people ask, a member who may invite lets each one in or rejects them.",
          }),
        );
        // WHO IS WAITING (a request: asked, not let in, rejected or cancelled yet) — each let in or rejected here — and WHO
        // CAME IN lately (when, how).
        const asking = el("div", {}, el("p", { className: "note", textContent: "Reading who asked…" }));
        main.append(el("h4", { textContent: "Waiting to join" }), asking);
        conversation.requestsOf(server).then(
          ({ waiting, admitted }) => {
            const how = c => (c === "open" ? "the open door" : c === "ask" ? "a request" : c === "level" ? "their level" : c === "added" ? "an invite" : c ? `code ${c}` : "an invite");
            asking.replaceChildren(
              waiting.length
                ? el("ul", { className: "asks" }, ...waiting.map(q => el("li", {}, directory.nameEl(q.did), ` · ${when(q.at)} · by ${how(q.code)}${q.out ? ` · ${q.out}` : ""} `, act("Let in", () => conversation.letIn(server, q.did), "main"), " ", act("Reject", () => conversation.reject(server, q.did)))))
                : el("p", { className: "note", textContent: "Nobody is waiting." }),
              el("h4", { textContent: "In lately" }),
              admitted.length
                ? el("ul", { className: "asks" }, ...admitted.map(a => el("li", {}, directory.nameEl(a.did), ` · ${when(a.at)} · ${how(a.code)}`, a.by ? el("span", {}, " · by ", directory.nameEl(a.by)) : "")))
                : el("p", { className: "note", textContent: "Nobody yet." }),
            );
          },
          e => asking.replaceChildren(el("p", { className: "note", textContent: `Could not read who asked: ${ctx.say(e)}` })),
        );
        const who = el("input", { placeholder: "name#abc123 or their id", style: "flex:1;min-width:0" });
        main.append(
          el("div", { className: "row", style: "margin-top:var(--cw-space-3)" }, who, act("Invite this person", async () => {
            const did = await conversation.person.strict(who.value);
            await conversation.invite(server, did);
            who.value = "";
          }, "main")),
          el("p", { className: "note", textContent: "Or make a code to share:" }),
        );
        const days = el("select", {}, ...[["1", "1 day"], ["7", "7 days"], ["30", "30 days"], ["0", "never"]].map(([v, t]) => el("option", { value: v, textContent: `expires: ${t}`, selected: v === "7" })));
        const uses = el("select", {}, ...[["0", "no limit"], ["1", "1 use"], ["5", "5 uses"], ["25", "25 uses"]].map(([v, t]) => el("option", { value: v, textContent: t })));
        const made = el("div", { className: "row" });
        if (lastCode) made.append(el("code", { className: "code", textContent: lastCode }), act("Copy", () => navigator.clipboard.writeText(lastCode)));
        main.append(
          el(
            "div",
            { className: "row" },
            days,
            uses,
            act(
              "Create invite code",
              async () => {
                lastCode = await conversation.createInvite(server, { days: Number(days.value), uses: Number(uses.value) });
              },
              "main",
            ),
          ),
          made,
        );
        const list = r.invites();
        if (!list.length) return main.append(el("p", { className: "note", textContent: "No codes in force." }));
        main.append(
          el(
            "table",
            {},
            el("thead", {}, el("tr", {}, ...["Code", "Made by", "Expires", "Used", ""].map(t => el("th", { textContent: t })))),
            el(
              "tbody",
              {},
              ...list.map(i =>
                el(
                  "tr",
                  {},
                  el("td", {}, el("code", { textContent: i.code })),
                  el("td", { textContent: nameOf(i.by) }),
                  el("td", { textContent: when(i.expires) }),
                  el("td", { textContent: `${i.admitted.length}${i.uses ? ` of ${i.uses}` : ""}` }),
                  el("td", {}, act("Copy", () => navigator.clipboard.writeText(i.code)), ...(i.by === me.id || may("moderate") ? [act("Revoke", () => conversation.revokeInvite(server, i.code), "danger")] : [])),
                ),
              ),
            ),
          ),
        );
      },
      // SPACE RULES: the space's own section (`app-settings`) — its capabilities' rules are in the Space app, each app's
      // settings in the app (ARCHITECTURE §1).
      capabilities() {
        const can = may("apps");
        const on = new Set(r.enabled());
        const base = new Set(r.base?.() ?? []);
        main.append(el("p", { className: "note", textContent: can ? "What this space uses. An app shows the space when what it needs is on." : "What this space uses (its owner and admins choose)." }));
        for (const cap of r.capabilities()) {
          const box = el("input", { type: "checkbox", className: "cw-switch", checked: on.has(cap), disabled: !can || base.has(cap), title: base.has(cap) ? "Always on in a space" : "" });
          box.onchange = () => r.enable(cap, box.checked).then(() => r.refresh().then(draw), e => ((box.checked = !box.checked), say(ctx.say(e))));
          const row = el("label", {}, el("span", { textContent: `${WORDS[cap] ?? cap}${base.has(cap) ? " (always on)" : ""}` }), box);
          if (!can || !on.has(cap) || !(r.domains?.() ?? []).includes(cap)) {
            main.append(el("div", { className: "cap" }, row));
            continue;
          }
          const rules = el("details", { open: focus === cap }, el("summary", { textContent: "Who may read, post and edit" }));
          let drawn = false;
          const fill = async () => {
            if (!rules.open || drawn) return;
            drawn = true;
            const A = await ctx.require("app-settings");
            rules.append(await A.capabilityPage(server, cap, WORDS[cap] ?? cap).catch(e => el("p", { className: "said", textContent: ctx.say(e) })));
            // ITS APPS' OWN SETTINGS here too (Board's rules, Blog's approval, Chat's channels: each app built on this
            // capability) — a space's settings are the Space app's, never an entry in an app's side panel (owner 10-22).
            for (const a of (ctx.apps ?? []).filter(x => (x.needs ?? []).includes(cap) && A.has(x.route.slice(1))))
              rules.append(await A.appPage(server, a.route.slice(1)).catch(e => el("p", { className: "said", textContent: ctx.say(e) })) ?? "");
          };
          rules.ontoggle = fill;
          fill();
          main.append(el("div", { className: "cap" }, row, rules));
        }
      },
      log() {
        main.append(el("p", { className: "note", textContent: "What its owner, admins and moderators did, newest first." }));
        const say = a => {
          const who = nameOf(a.by);
          const whom = a.did ? nameOf(a.did) : "";
          switch (a.act) {
            case "grant":
              return `${who} made ${whom} ${a.role}`;
            case "role":
              return a.on === false ? `${who} deleted a role` : `${who} set the role “${a.name}”: ${(a.perms ?? []).map(p => PERM_NAMES[p] ?? p).join(", ") || "nothing"}`;
            case "assign":
              return `${who} ${a.on === false ? "took" : "gave"} ${r.roles().find(x => x.id === a.role)?.name ?? "a role"} ${a.on === false ? "from" : "to"} ${whom}`;
            case "remove":
              return `${who} removed ${whom}`;
            case "hide":
              return `${who} removed ${a.table?.endsWith("-channels") ? "a channel" : "a message"}`;
            case "transfer":
              return `${who} handed the server to ${whom}`;
            case "invite":
              return `${who} made invite ${a.code}`;
            case "revoke-invite":
              return `${who} revoked invite ${a.code}`;
            case "admitted":
              return `${who} let ${whom} in by invite ${a.code}`;
            case "app":
              return `${who} turned ${WORDS[a.app] ?? a.app} ${a.on === false ? "off" : "on"}`;
            case "policy":
              return `${who} set who may ${a.action} in ${a.path ? (WORDS[a.path] ?? a.path) : "the space"}: ${a.who}`;
            case "config":
              return `${who} changed the setting “${a.key}”`;
            case "added":
              return `${who} added ${whom}`;
            case "join":
              return `${who} joined`;
            case "leave":
              return `${who} left`;
            case "reject":
              return `${who} said no to ${whom}`;
            case "unban":
              return `${who} let ${whom} join again`;
            default:
              return `${who}: ${a.act}`;
          }
        };
        const acts = r.acts().reverse();
        main.append(
          acts.length
            ? el("ol", { className: "log" }, ...acts.map(a => el("li", {}, el("time", { textContent: when(a.at) }), document.createTextNode(say(a)))))
            : el("p", { className: "note", textContent: "Nothing yet." }),
        );
      },
    };

    let lastCode = null; // the code just made: shown until another tab
    function draw() {
      nav.replaceChildren(
        ...[
          nav.firstChild,
          ...TABS.map(([k, label]) => {
            const b = el("button", { type: "button", textContent: label, onclick: () => ((current = k), (lastCode = null), draw()) });
            b.setAttribute("aria-current", String(k === current));
            return b;
          }),
          host ? null : el("button", { type: "button", className: "close", textContent: "Close", onclick: () => d.close() }),
        ].filter(Boolean),
      );
      if (host) nav.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      main.replaceChildren(said);
      pages[current]();
    }
    r.onChange(() => (host ? d.isConnected : d.open) && (counted(), draw()));
    draw();
    if (host) return { close };
    d.onclose = () => d.remove();
    // A click outside (on the backdrop: the dialog itself, not its panes) closes it, as Esc does.
    d.addEventListener("click", e => e.target === d && d.close());
    d.showModal();
    return { close };
  }

  return { open, render };
}
