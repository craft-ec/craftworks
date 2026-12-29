// SETTINGS, a component: the ONE place a space's settings are made — on its Home, a SECTION per app it uses (and one
// for the space itself), each field either a POLICY — who may do an action at a path (`roles`' access: inherited
// along the path; "Inherit" drops this path's own policy so its parent's applies) — or a CONTENT setting of the app (a
// `config` act: Board's rules); an app's own rows beside them (Chat: its channels, each with its own policy). Every
// app's fields are listed HERE (`SECTIONS`), nowhere else: apps link to their section, none opens a dialog of its own.
// For the space's owner and admins; reading in public is the owner's.
//
//   const settings = await ctx.require("app-settings");
//   host.append(await settings.page(sp))          // every section of the space (its Home)
//   settings.href(sp, "board")                    // the link to one app's section
//   settings.who(r, path, action)                 // a <select> for one policy
export async function start(ctx) {
  const roles = await ctx.require("roles");
  const S = await ctx.require("signals");
  const theme = await ctx.require("theme");
  const style = document.createElement("style");
  style.textContent = `@layer apps {

    .cw-appset { display: grid; min-width: 0; }
    .cw-appset h3 { margin: 0; font-size: var(--cw-text-lg); }
    .cw-appset h4 { margin: var(--cw-space-3) 0 var(--cw-space-2); font-size: var(--cw-text-sm); color: var(--cw-muted); }
    .cw-appset .row { display: flex; gap: var(--cw-space-2); justify-content: flex-end; align-items: center; margin-top: var(--cw-space-3); }
    .cw-appset .channels { display: grid; gap: var(--cw-space-2); }
    .cw-appset .channel { display: grid; grid-template-columns: minmax(120px, 1.2fr) minmax(0, 1fr) minmax(0, 1fr) auto; gap: var(--cw-space-2); align-items: end; }
    .cw-appset .channel label { display: grid; gap: 3px; color: var(--cw-muted); font-size: var(--cw-text-xs); min-width: 0; }
    .cw-appset .channel :is(select, input), .cw-appset .row input { width: 100%; box-sizing: border-box; padding: 7px 9px; }
    @media (max-width: 720px) { .cw-appset .channel { grid-template-columns: 1fr 1fr; padding-bottom: var(--cw-space-3); border-bottom: 1px solid var(--cw-line); } }
    .cw-appset > .sub { margin: 4px 0 var(--cw-space-2); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-appset .app { border-bottom: 1px solid var(--cw-line); }
    .cw-appset .app > summary { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: var(--cw-space-3); padding: 12px 0; cursor: pointer; list-style: none; }
    .cw-appset .app > summary::-webkit-details-marker { display: none; }
    .cw-appset .app > summary::after { content: ""; grid-column: 3; grid-row: 1 / span 2; width: 7px; height: 7px; margin: 0 6px; border: solid var(--cw-muted); border-width: 0 2px 2px 0; transform: rotate(45deg); }
    .cw-appset .app[open] > summary::after { transform: rotate(-135deg); }
    .cw-appset .app > summary > .cw-app-i { grid-row: 1 / span 2; }
    .cw-appset .app > summary > small { grid-column: 2; font-weight: 400; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-appset .app > div { padding: 0 0 var(--cw-space-4) var(--cw-space-5); }
    .cw-appset .said { color: var(--cw-danger); font-size: var(--cw-text-sm); margin: 0; flex: 1; }
}`;
  document.head.append(style);
  const h = (await ctx.require("theme")).h;
  const NAMES = { anyone: "Anyone (public)", members: "Members", admins: "Admins", owner: "The owner", nobody: "Nobody", followers: "Your followers", friends: "Your friends", author: "Only you", ask: "Anyone may ask (a member decides)" };
  const parentOf = path => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : path ? "" : null);

  // ONE POLICY's choice: Inherit (what the parent says), or a who. Reading by anyone is offered to the owner only.
  function who(r, path, action, { me = null } = {}) {
    const own = r.policiesAt(path)[action] ?? "";
    // What this path would get without a policy of its own: the nearest level above that sets one — named — else the
    // built-in default (a space's reading, say, is always its members': nothing above sets it).
    let from = null;
    for (let p = parentOf(path); p != null; p = parentOf(p))
      if (r.policiesAt(p)[action]) {
        from = p;
        break;
      }
    // The default (nothing set above): anyone, in a personal space; in a shared one, members — but comments and votes
    // where anyone reads (`roles`' default: public participation).
    // A signal's action with nothing set anywhere: as its parent (`signals`), said so.
    const parent = S.parentOf(action);
    const inherited = from == null ? (parent ? r.policy(path, action) : r.personal ? "anyone" : r.fallback(path, action)) : r.policy(from, action);
    const LEVEL = p => (p === "" ? (r.personal ? "everything you post" : "the space") : p === "chat" ? "Chat" : p === "board" ? "Board" : p === "note" ? "Note" : p);
    // A personal space's: anyone · your followers · your friends · nobody, or only you for the rest (`roles.personal`).
    // A shared space's: anyone (where it may) · members · admins · owner · nobody — and every ROLE composed there (its
    // holders, the owner and admins: `roles`), for anything but joining.
    const composed = r.personal || action === "join" ? [] : (r.roles?.() ?? []);
    // JOINING a shared space: the open door (they enter at once), a request a member decides, or by invite only.
    // A SHARED SPACE's VISIBILITY (its own read): exactly Private or Public — one switch, no "default".
    const visibility = !r.personal && action === "read" && path === "";
    const options = visibility
      ? ["members", "anyone"]
      : r.personal
      ? ["anyone", "followers", "friends", ...(S.interactions().some(a => a.action === action) ? ["nobody", ...(own === "author" ? [own] : [])] : ["author"])].filter(w => !(action === "follow" && w === "followers"))
      : action === "join"
        ? ["anyone", "ask", "members"]
        : [...["anyone", "members", "admins", "owner", "nobody"].filter(w => w !== "anyone" || ["read", "join", "post", ...S.interactions().map(a => a.action)].includes(action)), ...composed.map(ro => `role:${ro.id}`)];
    const named = w => (visibility ? { members: "Private — members only", anyone: "Public — anyone can see it (shown in Find spaces)" }[w] : null) ?? NAMES[w] ?? (w?.startsWith("role:") ? `Role: ${(r.roles?.() ?? []).find(ro => `role:${ro.id}` === w)?.name ?? "deleted role"}` : w);
    const sel = h(
      "select",
      { ariaLabel: `${action} at ${path || "the space"}` },
      // Inherit, from where; or the built-in default (the space itself has nothing above it — a tenant, later, will).
      ...(visibility ? [] : [h("option", { value: "", textContent: r.personal && path && path !== "profile" ? `Same: ${named(inherited)}` : from == null ? `Default: ${named(inherited)}` : `As ${LEVEL(from)}: ${named(inherited)}` })]),
      ...options.map(w => h("option", { value: w, textContent: named(w) })),
    );
    sel.value = visibility ? (own === "anyone" ? "anyone" : "members") : own;
    sel.dataset.was = sel.value;
    sel.dataset.path = path;
    sel.dataset.action = action;
    if (action === "read" && me && r.role(me) !== "owner") sel.disabled = true;
    return sel;
  }
  // Save a policy <select> if it changed: `inherit` drops the override.
  async function save(r, sel) {
    if (sel.value === sel.dataset.was) return false;
    await r.act({ act: "policy", path: sel.dataset.path, action: sel.dataset.action, who: sel.value || "inherit" });
    sel.dataset.was = sel.value;
    return true;
  }

  // EVERY APP's SETTINGS — its fields, what saving one does beyond the act (a space made public is listed by the act
  // itself: `roles`).
  // A SIGNAL's own rule at a path (`signals`: react, save, share, tag — each, unset, as its parent): every settings
  // section lists them, so a new signal shows up here by itself.
  const SIGNAL_FIELDS = path => S.interactions().map(a => ({ action: a.action, path, label: a.label.replace(/^Who may /, "").replace(/^./, c => c.toUpperCase()) }));
  const SECTIONS = {
    "": {
      title: "The space",
      fields: [
        { key: "about", app: "space", label: "About", note: "What the space is for, shown to who finds it." },
        { key: "history", app: "space", label: "Version history", note: "How long earlier versions are kept.", choices: [["", "7 days · 20 versions"], ["3", "3 days"], ["1", "1 day"], ["0", "Off"]] },
        // WHO SEES IT — the space's own read (owner only): every app inherits it unless it sets its own. "Anyone": the
        // space is PUBLIC (listed in Discover, its acts published). (10-16, Ivvor: no way to make a space public — read
        // was set per app only.)
        { action: "read", path: "", label: "Visibility", note: "Who can see the space." },
        { action: "join", path: "", label: "Who may join" },
        { action: "invite", path: "", label: "Who may invite" },
        { action: "post", path: "", label: "Who may post" },
        ...SIGNAL_FIELDS(""),
        { action: "edit", path: "", label: "Who may edit" },
        // WHO WHAT IS IN IT MAY BE SHARED WITH (`share`): its members only, or people outside it too.
        { key: "with", app: "share", label: "Share with", choices: [["", "Members only"], ["anyone", "Members and people outside it"]] },
      ],
      saved: async (changed, r, sp) => {
        // Public reading, the open door or requests: seen from outside (its requests bag made where people may ask).
        if (changed["|join"] === "ask") await (await ctx.require("index")).openRequests(await (await ctx.require("conversation")).bagOf("open", sp.id));
      },
    },
    // AN APP's OWN SETTINGS only (ARCHITECTURE §1): what the app is and does — Board's rules, Blog's approval, Chat's
    // channels. WHO MAY read, post, edit, comment … in a domain is the CAPABILITY's rule, set in the Spaces app
    // (`capabilityPage`), never here.
    board: { title: "Board", fields: [{ key: "rules", app: "board", label: "Rules" }] },
    // BLOG: a PUBLICATION whose editors (who may moderate) approve members' articles before they are public (`blog-press`).
    blog: { title: "Blog", fields: [{ key: "approval", app: "blog", label: "Approval", choices: [["", "Members publish directly"], ["editors", "Editors approve members' articles"]] }] },
    chat: { title: "Chat", fields: [], extra: chatChannels },
  };
  // CHAT's own rows: its channels, each with who may post in it.
  async function chatChannels(host, r, sp) {
    const channels = await (await ctx.require("conversation")).channels(sp);
    await channels.settled;
    const say = t => (host.querySelector(".said") ?? host).append(h("p", { className: "said", textContent: t }));
    const draw = () => {
      const add = h("input", { placeholder: "New channel", ariaLabel: "New channel" });
      host.replaceChildren(
        h("h4", { textContent: "Channels" }),
        h("div", { className: "channels" }, ...channels.list().map(c => {
          const name = h("input", { value: c.name, ariaLabel: "Channel name" });
          const acts = h("span", {}, h("button", { type: "button", className: "cw-btn", textContent: "Rename", onclick: () => channels.rename(c, name.value.trim()).then(draw, e => say(ctx.say(e))) }), " ", h("button", { type: "button", className: "cw-btn icon", title: "Delete this channel", ariaLabel: `Delete ${c.name}`, onclick: () => channels.remove(c).then(draw, e => say(ctx.say(e))) }, theme.icon("trash")));
          // WHO MAY POST in it: the channel item's own rule (none: as Chat's), saved as chosen.
          const own = c.item?.meta?.write?.post ?? "";
          const sel = h("select", { ariaLabel: `Who may post in ${c.name}` }, h("option", { value: "", textContent: `As Chat: ${NAMES[r.policyIn("chat", "post")] ?? r.policyIn("chat", "post")}` }), ...["anyone", "members", "admins", "owner"].map(w => h("option", { value: w, textContent: NAMES[w] })));
          sel.value = own;
          sel.onchange = () => channels.setPost(c, sel.value || null).then(draw, e => say(ctx.say(e)));
          // WHO MAY READ it: its space's members, or fewer (a role, the admins, the owner) — then it is sealed to them
          // alone (its own group, kept in step).
          const readSel = h("select", { ariaLabel: `Who may read ${c.name}` }, h("option", { value: "", textContent: "Members" }), ...["admins", "owner", ...(r.roles?.() ?? []).map(ro => `role:${ro.id}`), ...Object.keys(r.lists?.() ?? {}).map(id => `list:${id}`)].map(w => h("option", { value: w, textContent: `${w.startsWith("role:") ? `Role: ${(r.roles?.() ?? []).find(ro => `role:${ro.id}` === w)?.name}` : w.startsWith("list:") ? `${(r.lists?.()[w.slice(5)]?.people ?? []).length} chosen people` : NAMES[w]}` })));
          readSel.value = c.item?.meta?.read ?? "";
          readSel.onchange = () => channels.setRead(c, readSel.value || null).then(draw, e => say(ctx.say(e)));
          return h("div", { className: "channel" }, h("label", {}, "Name", name), h("label", {}, "Who may post", sel), h("label", {}, "Who may read", readSel), acts);
        })),
        h("div", { className: "row" }, add, h("button", { type: "button", className: "cw-btn", textContent: "Add", onclick: () => add.value.trim() && channels.add(add.value.trim()).then(draw, e => say(ctx.say(e))) })),
      );
    };
    draw();
  }

  // ONE SECTION, inline: its fields, its own rows, Save.
  async function section(sp, key, r, me) {
    const S = SECTIONS[key];
    const said = h("p", { className: "said" });
    const inputs = S.fields.map(f => {
      if (f.action) return { f, input: who(r, f.path, f.action, { me }) };
      const now = r.config(f.app, f.key, "");
      if (f.choices) return { f, input: h("select", {}, ...f.choices.map(([v, t]) => h("option", { value: v, textContent: t, selected: String(now ?? "") === v }))), now: String(now ?? "") };
      return { f, input: h("textarea", { value: now ?? "", maxLength: 2000 }), now };
    });
    const btn = h("button", { type: "submit", className: "cw-btn primary", textContent: "Save" });
    // WHAT IS PUBLIC ANYWAY (the space's own section): Visibility is the space's own read; a part made public at its own
    // level — joining, an app's or a kind's reading — said beside it (10-22: "Private" showed for a space anyone could
    // join and read the posts of).
    const publicParts = key === "" && !r.personal ? await (async () => {
      const K = await ctx.require("kinds");
      const domains = [...new Set(K.all().map(k => K.policyDomain(k)))];
      const parts = [
        ...(["anyone", "ask"].includes(r.policy("", "join")) ? [r.policy("", "join") === "anyone" ? "anyone may join" : "anyone may ask to join"] : []),
        ...domains.filter(d => r.readsAnyone(d)).map(d => `${d} read by anyone`),
      ];
      return parts.length && r.policy("", "read") !== "anyone" ? h("p", { className: "said", style: "color:var(--cw-fg)" }, `Public in part: ${parts.join(" · ")} — so it is shown in Find spaces. Set each to Members to keep it private.`) : null;
    })() : null;
    const more = S.extra ? h("div", {}) : null;
    const form = h("form", { className: "cw-appset", id: `settings-${(key || "space").replace("me:", "") || "everything"}` }, h("h3", { textContent: S.title, hidden: !!sp && !!key && !key.startsWith("cap:") }), publicParts, ...inputs.map(({ f, input }) => ((input.id ||= `set-${key || "space"}-${f.action ?? f.key}-${f.path ?? ""}`), theme.setting(f.label, f.note ?? null, input))), more, S.fields.length ? h("div", { className: "row" }, said, btn) : said);
    // The button says saving and saved (`theme.action`, the one button feedback); a failure, said beside it.
    const submit = theme.action(btn, async () => {
        const changed = {};
        for (const { f, input, now } of inputs) {
          if (f.action) {
            if (await save(r, input)) changed[`${f.path}|${f.action}`] = input.value || "inherit";
          } else if (input.value !== (now ?? "")) {
            await r.act({ act: "config", app: f.app, key: f.key, value: input.value });
            changed[f.key] = input.value;
          }
        }
        for (const sel of more?.querySelectorAll("select[data-path]") ?? []) if (await save(r, sel)) changed[`${sel.dataset.path}|${sel.dataset.action}`] = sel.value || "inherit";
        await S.saved?.(changed, r, sp);
    }, { busy: "Saving…", done: "Saved ✓" });
    form.onsubmit = e => {
      e.preventDefault();
      said.className = "said";
      said.textContent = "";
      submit().catch(err => (said.textContent = ctx.say(err)));
    };
    if (S.extra) await S.extra(more, r, sp).catch(err => more.append(h("p", { className: "said", textContent: ctx.say(err) })));
    return form;
  }
  // THE SPACE's PAGE (the Settings app): the space's own section only — its apps' settings are in each app, its
  // capabilities' rules in the Spaces app.
  // ITS ACTS READ WHOLE before a setting is shown (R4: nothing drawn from a short read — 10-22: a public space's
  // Settings showed every default, "Private — members only" and "Join: Default: Members", its 56 acts still arriving).
  // Still arriving: said, its Save held, and drawn again the moment they are whole (`onChange`) — no wait on a clock (R5).
  async function whole(r, draw) {
    await r.settled;
    const box = h("div", { style: "display:contents" });
    const fill = async () => {
      const el = await draw();
      if (!r.whole()) {
        for (const b of el.querySelectorAll?.("button[type=submit]") ?? []) b.disabled = true;
        box.replaceChildren(h("p", { className: "said", textContent: "Its settings are still arriving — shown as read so far; saving waits until they are all here." }), el);
      } else box.replaceChildren(el);
    };
    await fill();
    if (!r.whole()) {
      let done = false;
      r.onChange(() => !done && r.whole() && box.isConnected && ((done = true), ctx.background("app-settings: drawn whole", fill())));
    }
    return box;
  }
  async function page(sp) {
    const r = await roles.of.strict(sp);
    const me = (await (await ctx.require("space")).account()).id;
    return h("div", { className: "cw-settings", style: "display:grid;gap:var(--cw-space-5)" }, await whole(r, () => section(sp, "", r, me)));
  }
  // AN APP's settings in a space (a part of the space's settings page): null when it has none. `sections`: every app with
  // some, by its key.
  const sections = Object.entries(SECTIONS).filter(([k]) => k).map(([key, s]) => ({ key, title: s.title }));
  const has = key => sections.some(s => s.key === key);
  async function appPage(sp, key) {
    if (!SECTIONS[key]) return null;
    const r = await roles.of.strict(sp);
    const me = (await (await ctx.require("space")).account()).id;
    return whole(r, () => section(sp, key, r, me));
  }
  // A CAPABILITY's RULES (the Spaces app, beside its switch): who may read, post, edit, and each signal, in its domain.
  // Read by anyone: the space listed in public.
  async function capabilityPage(sp, cap, title = cap) {
    const r = await roles.of.strict(sp);
    const me = (await (await ctx.require("space")).account()).id;
    SECTIONS[`cap:${cap}`] ??= {
      title,
      fields: [...["read", "post", "edit"].map(action => ({ action, path: cap, label: action[0].toUpperCase() + action.slice(1) })), ...SIGNAL_FIELDS(cap)],
    };
    return whole(r, () => section(sp, `cap:${cap}`, r, me));
  }
  // WHERE A SECTION IS SET: a space's, all of them on the space's settings page (a capability's rules at that capability,
  // an app's own beside them); yours in Settings, "Permissions".
  const href = (sp, key) => (sp ? (String(key).startsWith("cap:") ? `#/spaces/${sp.id}/capabilities/${String(key).slice(4)}` : `#/spaces/${sp.id}/${key}`) : `#/settings/permissions/${key}`);
  // YOUR SPACE's SETTINGS (your Home): who may comment and vote on what you post — everything, then each app, an
  // item's own setting over both; inherited and kept in time as a space's are. The same sections, read and written
  // through `roles.personal`.
  // EVERY APP whose items a person's page shows (its manifest's views: "person"), by the DOMAIN governing them
  // (`kinds.policyDomain`): `[{ domain, apps }]`, apps sharing one together (Board and Blog). Read from the manifest,
  // never listed here: a new app is there by itself.
  async function personalDomains() {
    const K = await ctx.require("kinds");
    const by = new Map();
    for (const a of ctx.apps.filter(a => a.views?.includes("person")))
      for (const d of new Set(a.kinds?.map(K.policyDomain) ?? a.needs.filter(n => K.inDomain(n).length || K.policyDomain(n) === n))) by.set(d, [...(by.get(d) ?? []), a]);
    return [...by].map(([domain, apps]) => ({ domain, apps }));
  }
  // What an action is called where it is not the usual word: a form is answered by its `comment` rule (`form`).
  const WORDS = { form: { comment: "Answer" } };
  // ONE APP's rules, folded: its line says what differs from everything you post, its fields made when it is opened.
  function personalApp({ domain, apps }, r, me) {
    const key = `me:${domain}`;
    const title = [...apps].sort((a, b) => (b.route === "/board") - (a.route === "/board")).map(a => a.name).join(" and ");
    const fields = SIGNAL_FIELDS(domain).map(f => ({ ...f, label: WORDS[domain]?.[f.action] ?? f.label }));
    SECTIONS[key] = { title, fields, saved: () => say() };
    const now = h("small", {});
    const body = h("div", {});
    const say = () => {
      const own = r.policiesAt(domain);
      now.textContent = fields.filter(f => own[f.action]).map(f => `${f.label}: ${NAMES[own[f.action]]}`).join(" · ") || "Same as everything you post";
    };
    const fill = async () => {
      const form = await section(null, key, r, me);
      form.removeAttribute("id"); // (the folded line has it)
      form.querySelector("h3").hidden = true;
      body.replaceChildren(form);
    };
    const el = h("details", { className: "app", id: `settings-${domain}` }, h("summary", {}, theme.appIcon(apps.find(a => a.route === "/board") ?? apps[0], 20), h("b", { textContent: title }), now), body);
    el.addEventListener("toggle", () => el.open && !body.firstChild && ctx.background("app-settings: an app's rules", fill()));
    say();
    // EVERYTHING changed: what "Same as" names is read again — unless something here is chosen and not saved yet.
    el.again = () => (el.open && [...body.querySelectorAll("select")].some(x => x.value !== x.dataset.was) ? null : el.open ? fill() : body.replaceChildren());
    return el;
  }
  async function personalPage() {
    const me = (await (await ctx.require("space")).account()).id;
    const r = roles.personal(me);
    await r.ready;
    // You, as followed: the same rule and credential as a comment on your post (`roles.followable`).
    SECTIONS["me:profile"] ??= { title: "You", fields: [{ action: "follow", path: "profile", label: "Follow you" }] };
    // EVERYTHING you post (the space's own level: every app inherits it unless it says otherwise).
    const apps = (await personalDomains()).map(d => personalApp(d, r, me));
    SECTIONS["me:"] = { title: "Everything you post", fields: SIGNAL_FIELDS(""), saved: () => Promise.all(apps.map(a => a.again())) };
    const forms = [
      ...(await Promise.all([section(null, "me:profile", r, me), section(null, "me:", r, me)])),
      h("section", { className: "cw-appset" }, h("h3", { textContent: "By app" }), h("p", { className: "sub", textContent: "What a new post starts with. Each post can still say otherwise." }), ...apps),
    ];
    // LET PEOPLE FIND ME (your profile public): the same control as Contact's (`directory.listedBox`) — 10-17, the
    // owner looked for it here.
    // (The choice is the card's — `directory.isListed` / `listMe`, Contact's checkbox the same.)
    const directory = await ctx.require("directory");
    const said = h("p", { className: "said", hidden: true });
    const box = h("input", { type: "checkbox", className: "cw-switch" });
    ctx.background("app-settings: directory.isListed", directory.isListed().then(on => (box.checked = on)));
    box.onchange = () =>
      directory.listMe(box.checked).catch(e => {
        box.checked = !box.checked;
        said.textContent = ctx.say(e);
        said.hidden = false;
      });
    const profile = h("section", { className: "cw-appset" }, h("h3", { textContent: "Your profile" }), theme.setting("Let people find me", "Shows you on Contact's Home. Anyone can find your name, your id and your public posts.", box), said);
    return h("div", { className: "cw-settings", style: "display:grid;gap:calc(var(--cw-space-5) * 1.5);max-width:760px" }, profile, ...forms);
  }


  return { page, personalPage, appPage, capabilityPage, sections, has, href, who: (r, path, action) => who(r, path, action) };
}
