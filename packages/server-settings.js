// SERVER SETTINGS, a component: a space's GOVERNANCE (who owns it, handing it on), ADMINISTRATION (members and their
// roles, channels, invite codes) and MODERATION (removing people; the log of every act that counted). UI only: roles
// and acts are `roles`', removals `moderation`'s, invites and admissions `conversation`'s, names `directory`'s.
//
//   const settings = await ctx.require("server-settings");
//   settings.render(host, server, { tab, left })   // one part, as the Space app's page
//   await settings.parts(server)                   // its parts, for the side panel: [{ key, label, icon }]
export async function start(ctx) {
  const [roles, moderation, conversation, directory, theme, node, person] = await Promise.all(["roles", "moderation", "conversation", "directory", "theme", "node", "person"].map(n => ctx.require(n)));
  const style = document.createElement("style");
  style.textContent = `@layer apps {

    .cw-set { display: grid; gap: var(--cw-space-4); }
    .cw-set .chip { display: inline-flex; align-items: center; gap: 4px; margin: 2px 6px 2px 0; font-size: var(--cw-text-sm); white-space: nowrap; }
    .cw-set span.chip { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); padding: 1px 8px; }
    .cw-set .role-form { display: grid; gap: var(--cw-space-2); padding: var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); margin-bottom: var(--cw-space-3); }
    .cw-set .role-form .perms { display: flex; flex-wrap: wrap; }
    .cw-set .role-form .row { display: flex; gap: var(--cw-space-2); }
    .cw-set main { min-width: 0; max-width: 760px; }
    .cw-set main h3 { margin: 0 0 var(--cw-space-3); font-size: var(--cw-text-lg); }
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
    .cw-set code.code { font-size: var(--cw-text-lg); letter-spacing: .06em; padding: 4px 8px; border-radius: var(--cw-radius-sm); background: var(--cw-hover); }
    .cw-set dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px var(--cw-space-4); margin: 0 0 var(--cw-space-4); }
    .cw-set dt { color: var(--cw-muted); }
    .cw-set dd { margin: 0; }
    .cw-set ol.log { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: var(--cw-text-sm); }
    .cw-set ol.log time { color: var(--cw-muted); margin-right: var(--cw-space-2); font-size: var(--cw-text-xs); }
    .cw-set .said:empty { display: none; }
    .cw-set .log li { padding: 9px 0; border-bottom: 1px solid var(--cw-line); }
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
    ["overview", "General", "spaces"],
    ["members", "Members", "people"],
    ["roles", "Roles", "tag"],
    ["invites", "Invites", "follow"],
    ["log", "Moderation log", "list"],
  ];
  // THE ONE PLACE for a space's settings and config (owner 10-13: "space app only show setting and config"; its content
  // belongs to each app): these parts, as the Space app's page for the space (`#/spaces/<id>/<part>`), then each app's
  // own that is on there (`app-settings`: Board, Blog, Chat). FEATURES — what the space enables (every app composes from
  // it) and each one's rules (who may read, post, edit …) — is here too. The side panel lists them, as your Settings'.
  TABS.splice(1, 0, ["capabilities", "Features", "grid"]);
  const WORDS = {
    text: "Posts and articles", video: "Videos", audio: "Music and podcasts", image: "Pictures", book: "Books and comics", caption: "Captions",
    note: "Notes", file: "Files", chat: "Chat channels", form: "Forms", wiki: "Wiki pages", vote: "Polls and proposals",
    bundle: "Bundles (sets of any items)", link: "Links (Bookmarks)", comments: "Comments", reactions: "Votes and reactions", mail: "Mail to the space", doc: "Documents", sheet: "Sheets", slides: "Slides", contact: "Its people (Contact)",
  };
  // ITS PARTS for the side panel: `[{ key, label, icon }]`.
  async function parts(server) {
    const [r, A] = await Promise.all([roles.of.strict(server), ctx.require("app-settings")]);
    await r.settled;
    const on = r.apps();
    return [...TABS.map(([key, label, icon]) => ({ key, label, icon })), ...A.sections.filter(s => on.includes(s.key)).map(s => ({ key: s.key, label: s.title, icon: s.key }))];
  }

  async function render(host, server, { tab = "overview", focus = null, left = () => {} } = {}) {
    const [r, me, all] = await Promise.all([roles.of.strict(server), ctx.require("space").then(s => s.account()), parts(server)]);
    await r.refresh();
    const part = all.find(p => p.key === tab) ?? all[0];
    const current = part.key;
    // Its head, as every settings page's: what this part is, and whose.
    const head = theme.head(part.label, { sub: " " });
    const counted = () => (head.querySelector("p").textContent = `${server.name} · ${r.membersText()} · you: ${r.role(me.id) ?? "not a member"}`);
    counted();
    const main = el("main");
    const d = el("div", { className: "cw-set" }, head, main);
    host.append(d);
    const said = el("p", { className: "said" });
    const say = m => (said.textContent = m ? String(m) : "");
    // An action button. `confirm`: a lasting act asks first (`theme.ask`: the one panel).
    const act = (label, run, cls = "", confirm = null) => {
      const b = el("button", { type: "button", className: `act cw-btn ${cls === "main" ? "primary" : cls}`, textContent: label });
      b.onclick = async () => {
        if (confirm && !(await theme.ask(b, { text: confirm, ok: label }))) return;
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
        directory.name(did).then(n => (names.set(did, n), d.isConnected && ["overview", "log"].includes(current) && draw()));
      }
      return names.get(did);
    };

    const pages = {
      overview() {
        main.append(
          el("p", { className: "note" }, "Owner: ", r.owner ? directory.nameEl(r.owner) : "nobody provable (made before owners were proven)"),
        );
        // WHAT THIS PERSON WANTS TO HEAR of it (`mute`): theirs alone, whatever their role.
        const hear = el("section");
        main.append(hear);
        if (mine()) {
          const how = el("span", { role: "status" });
          ctx.background("server-settings: notifications", ctx.require("mute").then(async m => (await m.ready(), hear.replaceChildren(theme.setting(el("span", {}, "Your notifications", how), "From its channels and its board. Only for you, on all your devices. A channel can have its own choice: the bell button at its top.", m.select({ key: server.id, name: server.name, label: "Your notifications from this space", said: t => (how.textContent = t) }))))));
        }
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
              left(server);
            }, "danger", `Leave ${server.name}? It goes from your list on every device.`)),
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
                "Hand this space on? The new owner decides everything here, and only they can give it back.",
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
              // (Made: the empty form is empty again, its draft dropped — `drafts`.)
              if (!ro) (name.value = ""), name.dispatchEvent(new Event("input", { bubbles: true }));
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
        // (A VIEW: somebody who asks while the page is open appears in it.)
        ctx.view(asking, {
          read: async () => {
            const got = await conversation.requestsOf(server);
            // (Seen: on a page looked at, not one left open behind.)
            if (document.visibilityState !== "hidden") ctx.background("server-settings: join-asks", ctx.require("join-asks").then(j => j.seen(server, got.waiting)));
            return got;
          },
          draw: ({ waiting, admitted }) => {
            const how = c => (c === "open" ? "the open door" : c === "ask" ? "a request" : c === "level" ? "their level" : c === "added" ? "an invite" : c === "code" ? "an invite code" : c ? `code ${c}` : "an invite");
            return el("div", {},
              waiting.length
                ? el("ul", { className: "asks" }, ...waiting.map(q => el("li", {}, directory.nameEl(q.did), ` · ${when(q.at)} · by ${how(q.code)}${q.out ? ` · ${q.out}` : ""} `, person.standing(q.did), act("Let in", () => conversation.letIn(server, q.did), "main"), " ", act("Reject", () => conversation.reject(server, q.did)))))
                : el("p", { className: "note", textContent: "Nobody is waiting." }),
              el("h4", { textContent: "In lately" }),
              admitted.length
                ? el("ul", { className: "asks" }, ...admitted.map(a => el("li", {}, directory.nameEl(a.did), ` · ${when(a.at)} · ${how(a.code)}`, a.by ? el("span", {}, " · by ", directory.nameEl(a.by)) : "")))
                : el("p", { className: "note", textContent: "Nobody yet." }),
            );
          },
        });
        const who = person.pick({ label: "People to invite" });
        main.append(
          el("h4", { textContent: "Invite someone you know" }),
          el("div", { style: "display:grid;gap:var(--cw-space-2);justify-items:start" }, who.el, act("Invite", async () => {
            const dids = await who.value();
            if (!dids.length) throw new Error("choose who to invite first");
            for (const did of dids) await conversation.invite(server, did).then(() => who.drop(did));
          }, "main")),
          el("h4", { textContent: "Or make a code to share" }),
        );
        const days = el("select", {}, ...[["1", "1 day"], ["7", "7 days"], ["30", "30 days"], ["0", "never"]].map(([v, t]) => el("option", { value: v, textContent: `expires: ${t}`, selected: v === "7" })));
        const uses = el("select", {}, ...[["0", "no limit"], ["1", "1 use"], ["5", "5 uses"], ["25", "25 uses"]].map(([v, t]) => el("option", { value: v, textContent: t })));
        const made = el("div", { className: "row" });
        if (lastCode) made.append(el("code", { className: "code", textContent: lastCode }), act("Copy", () => theme.copy(lastCode)));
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
                  el("td", {}, act("Copy", () => theme.copy(i.code)), ...(i.by === me.id || may("moderate") ? [act("Revoke", () => conversation.revokeInvite(server, i.code), "danger")] : [])),
                ),
              ),
            ),
          ),
        );
      },
      // FEATURES: what the space enables, and each one's rules (`app-settings`' capability page).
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
            case "vouched":
              return `${who} confirmed that ${whom} joined`;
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
      main.replaceChildren(said);
      if (pages[current]) return pages[current]();
      // AN APP's OWN (`app-settings`: Board's rules, Blog's approval, Chat's channels): for who may manage the apps here.
      if (!may("apps")) return main.append(el("p", { className: "note", textContent: "Its owner and admins keep these." }));
      ctx.require("app-settings").then(a => a.appPage(server, current)).then(x => main.replaceChildren(said, x), e => say(ctx.say(e)));
    }
    // (An app's own page keeps what is typed in it: its section draws itself again.)
    r.onChange(() => d.isConnected && (counted(), pages[current] && draw()));
    draw();
  }

  return { render, parts };
}
