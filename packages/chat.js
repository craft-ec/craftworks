// CHAT, a page: a SHARED SPACE's chat, Discord-style — the space chosen in the spaces panel (`#/s/<space>/chat[/<channel>]`):
// its CHANNELS, the channel open (the `room` component), and its MEMBERS. Chat is a shared space's app only (direct and
// group conversations are Messages, in the personal space); the space itself — made, joined, its settings — is the spaces panel's
// and its Home's. UI only: a space is `space`'s, a channel a sub-space inheriting its access, its keys `keys`' (the
// space's group), its messages `content`'s; its channel list is a table of the space (`channels`: `<id>` → `{ name, at }`).
export async function mount(ctx, el) {
  const [space, keys, directory, roomUI, conversation, theme, roles, moderation, person, activity] = await Promise.all(
    ["space", "keys", "directory", "room", "conversation", "theme", "roles", "moderation", "person", "activity"].map(n => ctx.require(n)),
  );
  const account = await space.account();
  // DISCOVER (Chat's public view): the directory of open spaces with Chat — to join (chat itself stays its members').
  if (ctx.space === "discover") return openSpaces(ctx, el, { space, roles, conversation, theme });
  el.classList.add("cw-fill");
  el.innerHTML = `
    <style>@layer apps {
      .dc { display: grid; grid-template-columns: 230px minmax(0, 1fr) 240px; min-height: 420px; position: relative;
        overflow: hidden; }
      .dc button { font: inherit; cursor: pointer; }
      .dc .side, .dc .people { display: flex; flex-direction: column; min-width: 0; }
      .dc .people { background: var(--cw-bg); border-top: 1px solid var(--cw-line); border-left: 1px solid var(--cw-line); padding: var(--cw-space-3) var(--cw-space-2); overflow-y: auto; }
      .dc .side h2 { margin: 0; font-size: 1.0625rem; line-height: 24px; padding: 13px var(--cw-space-3) 9px;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dc .chans { flex: 1; overflow-y: auto; padding: var(--cw-space-2); display: grid; align-content: start; gap: 2px; }
      .dc .chans button { text-align: left; border: 0; background: none; color: var(--cw-muted); padding: 7px var(--cw-space-2); display: flex; align-items: center; gap: 9px;
        border-radius: var(--cw-radius-sm); }
      .dc .chans button:hover { background: var(--cw-hover); color: var(--cw-fg); }
      .dc .chans button[aria-current="true"] { background: color-mix(in srgb, var(--cw-accent) 14%, transparent); color: var(--cw-accent); font-weight: 600; }
      .dc .chans button.unread { color: var(--cw-fg); font-weight: 600; }
      .dc .chans button .cw-badge { margin-left: auto; }
      .dc .room { min-width: 0; min-height: 0; margin: 0; background: var(--cw-bg); border-top: 1px solid var(--cw-line); border-left: 1px solid var(--cw-line); border-top-left-radius: var(--cw-radius); overflow: hidden; }
      .dc .people h3 { font-size: var(--cw-text-sm); font-weight: 600; color: var(--cw-muted); margin: 2px var(--cw-space-2) var(--cw-space-2); }
      .dc .people ul { margin: 0; padding: 0; }
      .dc .people li { list-style: none; padding: 5px var(--cw-space-2); display: flex; align-items: center; gap: var(--cw-space-2); }
      .dc .people li .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dc .people li .r { color: var(--cw-muted); font-size: var(--cw-text-xs); }
      .dc .people li.who { cursor: pointer; border-radius: var(--cw-radius-sm); }
      .dc .people li.who:hover { background: var(--cw-hover); }
      .dc .chans .ch { display: flex; align-items: center; }
      .dc .chans .ch > button:first-child { flex: 1; min-width: 0; }
      .dc .empty { color: var(--cw-muted); text-align: center; margin: 0; padding: var(--cw-space-5); }
      .dc .room > .empty { box-sizing: border-box; height: 100%; display: grid; place-content: center; }
      .dc .said { color: var(--cw-danger); font-size: var(--cw-text-sm); padding: var(--cw-space-2) var(--cw-space-4); margin: 0; }
      .dc dialog.ask, .dc dialog.start { border: 0; border-radius: var(--cw-radius); padding: var(--cw-space-4); width: min(360px, calc(100vw - 32px));
        box-shadow: var(--cw-shadow-lg); }
      .dc dialog.ask form, .dc dialog.start form { display: grid; gap: var(--cw-space-3); }
      .dc dialog.ask .row, .dc dialog.start .row { display: flex; gap: var(--cw-space-2); justify-content: flex-end; }
      @media (max-width: 940px) { .dc { grid-template-columns: 200px minmax(0, 1fr); } .dc .people { display: none; } }
      /* A PHONE: one pane — the list, or what is open (with a way back). */
      .dc .back { display: none; }
      @media (max-width: 640px) {
        .dc { grid-template-columns: minmax(0, 1fr); }
        .dc .room { border-left: 0; border-top-left-radius: 0; }
        .dc.open .side { display: none; }
        .dc:not(.open) .room { display: none; }
        /* (A room open has its own way back, in its head.) */
        .dc.open:not(:has(.cw-room)) .back { display: grid; place-items: center; position: absolute; top: 3px; left: 2px; width: 44px; height: 44px; z-index: 2; }
        .dc.open .room:not(:has(.cw-room)) { padding-top: 40px; }
      }
    }</style>
    <div class="dcw" style="display:flex;min-height:420px"><nav class="rail" aria-label="Spaces"></nav>
    <div class="dc" style="flex:1">
      <aside class="side"><h2>—</h2><div class="chans"></div><p class="said" hidden></p></aside>
      <button type="button" class="back cw-flat" title="Back to the list" aria-label="Back to the list"></button>
      <section class="room"></section>
      <aside class="people"><h3>Members</h3><ul></ul></aside>
      <dialog class="start"><form method="dialog"><label>Who? One person, or several separated by commas for a group — name#abc123 or did:craftec:… <input name="who" autocomplete="off" required></label>
        <label>Group name (for several) <input name="group" autocomplete="off"></label>
        <div class="row"><button value="cancel" formnovalidate>Cancel</button><button value="ok">Start</button></div></form></dialog>
      <dialog class="ask"><form method="dialog"><label><span></span><input name="answer" autocomplete="off" required></label>
        <div class="row"><button value="cancel" formnovalidate>Cancel</button><button value="ok">Create</button></div></form></dialog>
    </div></div>`;
  // CHAT's PLACES, as Discord shows them: a RAIL of spaces beside it — You (your conversations), each space with chat
  // on, Discover (`places`: the one list; how it is drawn is Chat's).
  ctx.background("chat: ctx.require", ctx.require("places").then(p => p.rail(el.querySelector(".rail"))));
  const $ = s => el.querySelector(s);
  // A click outside a question (on its backdrop) cancels it, as Esc does.
  $(".ask").addEventListener("click", e => e.target === e.currentTarget && e.currentTarget.close("cancel"));
  const sideName = $(".side h2"), chans = $(".chans"), roomEl = $(".room"), people = $(".people ul"), said = $(".said");
  // (A phone shows one pane: what is open, or the list — `open` on the layout.)
  const dc = $(".dc");
  const showOpen = on => dc.classList.toggle("open", !!on);
  $(".back").append(theme.icon("back"));
  const back = () => (ctx.space ? showOpen(false) : (location.hash = "#/chat"));
  $(".back").onclick = back;
  const say = m => ((said.textContent = m), (said.hidden = !m));
  // One question, in the page's own dialog: the answer, or null.
  const ask = (question, button = "Create") =>
    new Promise(resolve => {
      const d = $(".ask");
      d.querySelector("span").textContent = question;
      d.querySelector('button[value="ok"]').textContent = button;
      const field = d.querySelector("input");
      field.value = "";
      d.onclose = () => resolve(d.returnValue === "ok" ? field.value.trim() || null : null);
      d.showModal();
      field.focus();
    });

  let server = null, chs = null, channel = null, shown = null, rs = null, mod = null;
  const may = what => !!rs?.can(account.id, what);

  // The server's CHANNELS, as settings changes them: `conversation.channels`', and the channel open closed when it goes.
  const channelOps = {
    list: () => chs?.list() ?? [],
    add: name => chs.add(name),
    rename: (c, name) => chs.rename(c, name),
    remove: async c => {
      await chs.remove(c);
      if (channel?.id === c.id) {
        channel = null;
        shown?.close();
        roomEl.replaceChildren();
      }
    },
  };
  async function openServer(s, want = null) {
    server = s;
    channel = null;
    chs = null;
    sideName.textContent = s.name;
    chans.replaceChildren(theme.loading("Loading channels…"));
    people.replaceChildren(theme.loading("Loading members…", 2));
    roomEl.replaceChildren(theme.loading(`Opening ${s.name}…`));
    try {
      // At once: its roles, moderation and channels (each opens what it reads; the keys come with the tables).
      const chsP = conversation.channels(s);
      ctx.background("chat: chsP", chsP);
      [rs, mod] = await Promise.all([roles.of(s), moderation.of(s)]);
      if (server !== s) return;
      menu();
      if (rs.left) {
        const gone = `You were removed from ${s.name}.`;
        chans.replaceChildren();
        people.replaceChildren();
        roomEl.replaceChildren(Object.assign(document.createElement("p"), { className: "empty", textContent: gone }));
        return;
      }
      // CHAT NOT ON in it (a space has no apps until one is added): said, with where it is added (its Home) — never a
      // channel offered that has nowhere to live.
      await rs.settled;
      if (server !== s) return;
      if (!rs.apps().includes("chat")) {
        chans.replaceChildren();
        const p = Object.assign(document.createElement("p"), { className: "empty", textContent: `Chat is not on in ${s.name}. ` });
        if (may("apps")) p.append(Object.assign(document.createElement("a"), { href: `#/s/${s.id}`, textContent: "Add it on its Home" }));
        else p.append("Its owner or an admin adds it.");
        roomEl.replaceChildren(p);
        drawMembers(s);
        rs.onChange(() => server === s && rs.apps().includes("chat") && openServer(s, want));
        return;
      }
      rs.onChange(() => {
        if (server !== s) return;
        drawChannels();
        drawMembers(s);
      });
      const c = (chs = await chsP);
      // Channels arriving LATER (after the first draw, before or without `settled`): drawn, and the wanted or first one
      // opened if none is yet (fy 10-12: the list showed #general, nothing open).
      c.onChange(() => {
        if (server !== s) return;
        drawChannels();
        const c = (want && list().find(x => x.id.endsWith(`/${want}`))) || list()[0];
        if (c && !channel) openChannel(c);
      });
      c.settled.finally(() => {
        if (server !== s) return;
        drawChannels();
        const c = (want && list().find(x => x.id.endsWith(`/${want}`))) || list()[0];
        if (c && (!channel || (want && channel.id !== c.id))) openChannel(c);
      });
      drawChannels();
      drawMembers(s);
      const first = (want && list().find(x => x.id.endsWith(`/${want}`))) || list()[0];
      if (first) openChannel(first);
      else roomEl.replaceChildren();
    } catch (e) {
      say(`Could not open the space: ${ctx.say(e)}`);
    }
  }

  const list = () => chs?.list() ?? [];
  // A rule's `who` in words (a role by its name).
  const whoName = w =>
    w?.startsWith("role:")
      ? `the ${rs?.roles?.().find(x => `role:${x.id}` === w)?.name ?? "role"}'s holders`
      : w?.startsWith("list:")
        ? (rs?.lists?.()[w.slice(5)]?.people ?? []).map(d => directory.shown(d)).join(", ") || "chosen people"
        : ({ admins: "the admins", owner: "the owner" }[w] ?? w);

  function drawChannels() {
    if (!chs) return;
    // A server's channels come from its members' feeds: none yet is not "none" until every one has been tried.
    if (!list().length && !chs.done) return chans.replaceChildren(theme.loading("Loading channels…"));
    chans.replaceChildren(
      ...list().map(c => {
        const row = Object.assign(document.createElement("div"), { className: "ch" });
        const b = Object.assign(document.createElement("button"), { type: "button" });
        b.append(theme.icon(c.item?.meta?.group ? "lock" : "hash"), c.name);
        b.setAttribute("aria-current", String(channel?.id === c.id));
        b.onclick = () => openChannel(c);
        const n = activity.unread(c.id);
        if (n) b.classList.add("unread"), b.append(Object.assign(document.createElement("span"), { className: "cw-badge", textContent: String(n) }));
        row.append(b);
        return row;
      }),
      ...(may("channels") ? [theme.h("button", { type: "button", className: "new", onclick: addChannel }, theme.icon("plus"), "Add a channel")] : []),
    );
  }

  async function addChannel() {
    const name = await ask("Channel name");
    if (name) await channelOps.add(name).catch(e => say(`Could not add it: ${ctx.say(e)}`));
  }

  // The server's members: the accounts in its group, with their roles. A click: what can be done with that person.
  async function drawMembers(s) {
    // A SERVER: the one list of its people (`members-list`), narrowed to who may read the channel open (a channel
    // kept to a role, the admins, the owner: its readers only).
    if (s.kind === "server") {
      const who = channel?.item?.meta?.read ?? null;
      const list = await (await ctx.require("members-list")).show(s, { who });
      if (server === s) people.replaceChildren(list);
      return;
    }
    // (A direct conversation: you and them, whatever its group has listed yet.)
    const listed = await conversation.members(s);
    const dids = s.kind === "direct" ? [...new Set([account.id, s.with, ...listed].filter(Boolean))] : listed;
    if (server !== s) return;
    if (!dids.length) return people.replaceChildren();
    const draw = names =>
      people.replaceChildren(
        ...dids.map((d, i) => {
          const li = Object.assign(document.createElement("li"), { title: d, className: "who", onclick: e => person.open(e.currentTarget, d, { space: s }) });
          const role = rs?.role(d) ?? "member";
          li.append(
            theme.face(directory.shown(d, names[i]), d, { size: 28 }),
            theme.h("span", { className: "n" }, ...theme.named(directory.shown(d, names[i])), d === account.id ? " (you)" : ""),
            Object.assign(document.createElement("span"), { className: "r", textContent: role === "member" ? "" : role }),
          );
          return li;
        }),
      );
    draw([]);
    draw(await Promise.all(dids.map(d => directory.handle(d))));
  }

  async function openChannel(c) {
    channel = c;
    showOpen(true);
    // Its readers in the side panel (a channel kept to a role shows that role's people).
    if (server) ctx.background("chat: drawMembers", drawMembers(server));
    // A RESTRICTED channel (who may read: a role, admins…): its messages are its GROUP's (`groups`) — open to its
    // readers, locked to everyone else here.
    const g = c.item?.meta?.group;
    if (g) {
      // (Its group left — no longer of its readers —: locked, as for anyone else.)
      const gsp0 = (await space.mine()).find(s => s.id === g);
      const gsp = gsp0 && !(await ctx.optional("chat: roles.of", roles.of(gsp0).then(async r => (await r.settled, r.left)), () => true)) ? gsp0 : null;
      const to = `#/s/${server.id}/chat/${c.id.split("/").pop()}`;
      if (location.hash !== to) history.replaceState(null, "", to), dispatchEvent(new CustomEvent("craftworks:address"));
      drawChannels();
      shown?.close();
      if (!gsp) {
        shown = null;
        return roomEl.replaceChildren(Object.assign(document.createElement("p"), { className: "empty", textContent: `#${c.name} is read by ${whoName(c.item.meta.read)} only.` }));
      }
      shown = await roomUI.show(roomEl, space.channel(gsp, c.id.split("/").pop(), c.name), `#${c.name}`, { back });
      return;
    }
    // The address follows the channel open (a reload, a link: the same channel).
    const to = `#/s/${server.id}/chat/${c.id.split("/").pop()}`;
    if (location.hash !== to) history.replaceState(null, "", to), dispatchEvent(new CustomEvent("craftworks:address"));
    drawChannels();
    shown?.close();
    shown = await roomUI.show(roomEl, c, `#${c.name}`, { back });
  }

  // Spaces this person was told of, entered, are `upkeep`'s (every page, every 30 s): asked once now.
  ctx.background("chat: ctx.require", ctx.require("upkeep").then(u => u.tick()));
  // New since read: the channel list says so.
  activity.onChange(() => el.isConnected && (!ctx.space && personalDraw ? personalDraw() : drawChannels()));
  // YOUR CHAT (your personal space): your CONVERSATIONS — direct and group, each its own sealed space with its own
  // members — as the channels of your space; one opened in the same room as any channel (`#/chat/<conversation>`).
  // Conversations begun with you while you were away: joined when it opens.
  let accepted = null;
  async function personal() {
    // (Run again on every route event: the conversation open stays open — only another one replaces it.)
    server = shownConv;
    rs = null;
    channel = null;
    sideName.textContent = "Your conversations";
    // YOUR CONVERSATIONS: a VIEW (`ctx.view`) — read, drawn, drawn again when they change, their unread counts move,
    // or another one opens.
    let inboxRead = !!accepted;
    personalView?.stop();
    personalView = ctx.view(chans, {
      read: async () => ({
        list: (await conversation.list()).map(sp => ({ id: sp.id, kind: sp.kind, name: sp.name, with: sp.with ?? null, unread: activity.unread(sp.id) })),
        open: shownConv?.id ?? null,
        inboxRead,
      }),
      empty: () => false,
      draw: ({ list: l, open, inboxRead: read }) => {
        const name = sp => (sp.with && sp.kind !== "group" ? [directory.faceEl(sp.with, 28), directory.nameEl(sp.with)] : [theme.face(sp.name, sp.id, { size: 28, square: true }), sp.name]);
        const box = document.createElement("div");
        box.style.display = "contents";
        box.append(
          ...l.map(sp => {
            const b = Object.assign(document.createElement("button"), { type: "button", title: sp.with ?? "" });
            b.append(...name(sp));
            if (sp.unread) b.classList.add("unread"), b.append(Object.assign(document.createElement("span"), { className: "cw-badge", textContent: String(sp.unread) }));
            b.setAttribute("aria-current", String(open === sp.id));
            b.onclick = () => (location.hash = `#/chat/${sp.id}`);
            return b;
          }),
          ...(read ? [] : [theme.loading("Checking your inbox…", 1)]),
          theme.h("button", { type: "button", className: "new", onclick: start }, theme.icon("plus"), "New conversation"),
        );
        return box;
      },
    });
    const draw = () => personalView.refresh();
    const list = await conversation.list();
    accepted ??= conversation.accept().catch(e => ctx.log("conversation", { what: ctx.say(e) })).then(() => ((inboxRead = true), el.isConnected && !ctx.space && draw().then(() => openAt())));
    const openAt = async (l = list) => {
      const sp = (ctx.sub && (await conversation.list()).find(c => c.id === ctx.sub)) || null;
      showOpen(!!sp);
      if (!sp) return shownConv ? null : roomEl.replaceChildren(Object.assign(document.createElement("p"), { className: "empty", textContent: l.length ? "Pick a conversation, or start one." : "No conversations yet: start one." }));
      if (shownConv?.id === sp.id) return;
      shownConv = sp;
      server = sp;
      draw();
      drawMembers(sp);
      shown?.close();
      const title = sp.kind === "group" ? sp.name : document.createElement("span");
      if (typeof title !== "string") title.append(directory.nameEl(sp.with));
      shown = await roomUI.show(roomEl, sp, title, { back });
    };
    personalDraw = draw;
    await openAt();
  }
  let shownConv = null, personalDraw = null, personalView = null;
  // A NEW conversation: one person (direct) or several (a group), each listed and told.
  function start() {
    const d = $(".start");
    d.querySelector('input[name="who"]').value = "";
    d.querySelector('input[name="group"]').value = "";
    d.onclose = async () => {
      const who = d.returnValue === "ok" ? d.querySelector('input[name="who"]').value.trim() : "";
      if (!who) return;
      say("");
      try {
        const dids = await Promise.all(who.split(",").map(x => x.trim()).filter(Boolean).map(x => conversation.person(x)));
        const sp = dids.length > 1 ? await conversation.group(dids, d.querySelector('input[name="group"]').value) : await conversation.direct(dids[0]);
        location.hash = `#/chat/${sp.id}`;
      } catch (e) {
        say(`Could not start it: ${ctx.say(e)}`);
      }
    };
    d.showModal();
    d.querySelector("input").focus();
  }
  $(".start").addEventListener("click", e => e.target === e.currentTarget && e.currentTarget.close("cancel"));

  // THE SPACE open (`ctx.space`), at a channel (`ctx.sub`: a notification clicked, a link) or its first.
  const at = async () => {
    if (!ctx.space || ctx.space === "discover") {
      if (ctx.space === "discover") return;
      return personal();
    }
    shownConv = null;
    const f = ctx.space ? await space.find(ctx.space) : null;
    const s = f?.kind === "server" ? f : null;
    if (!s) return;
    const cid = ctx.sub || null;
    // CHAT's OWN SETTINGS (its channels, who posts and reads each — `app-settings`), drawn in its room.
    if (cid === "settings") {
      if (server?.id !== s.id) await openServer(s, null);
      if (!rs?.can?.(account?.id, "apps")) return void roomEl.replaceChildren(Object.assign(document.createElement("p"), { textContent: "Its owner and admins keep Chat's settings." }));
      const page = document.createElement("div");
      page.style.cssText = "padding:var(--cw-space-4) var(--cw-gutter);overflow-y:auto;min-height:0";
      page.append(await (await ctx.require("app-settings")).appPage(s, "chat").catch(e => Object.assign(document.createElement("p"), { textContent: ctx.say(e) })));
      return void roomEl.replaceChildren(page);
    }
    if (server?.id !== s.id) return openServer(s, cid);
    const c = cid && list().find(x => x.id.endsWith(`/${cid}`));
    if (c && channel?.id !== c.id) openChannel(c);
  };
  const menu = () => {
    // ITS SETTINGS (its channels — the app's own): a link in its menu, for who may manage the space's apps.
    ctx.background("chat: menu", ctx.require("where").then(w => w.menu(server && rs?.can?.(account?.id, "apps") ? [{ label: "Settings", href: `#/s/${server.id}/chat/settings`, on: ctx.sub === "settings" }] : [], "/chat")));
  };
  menu();
  addEventListener("craftworks:route", () => el.isConnected && ctx.route === "/chat" && at());
  await at();
}

// THE DIRECTORY (Discover → Chat): every space listed in Discover that is open to join and uses Chat — its name, how
// many are in it, and Join (or Open, when you are in). What is said in them is their members' only: nothing of it here.
async function openSpaces(ctx, el, { space, roles, conversation, theme }) {
  const posts = await ctx.require("items");
  el.innerHTML = `
    <style>@layer apps {
      .dir { display: grid; gap: var(--cw-space-3); }
      .dir h2 { margin: 0; font-size: 1.4rem; }
      .dir .back { justify-self: start; }
      .dir .note { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .dir .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: var(--cw-space-3); }
      .dir .card { display: grid; gap: var(--cw-space-2); padding: var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); }
      .dir .card b { font-size: 1.05rem; overflow-wrap: anywhere; }
      .dir .card span { color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .dir .card button, .dir .card a { justify-self: start; font: inherit; border: 0; border-radius: var(--cw-radius-pill); padding: 6px var(--cw-space-4);
        background: var(--cw-accent); color: var(--cw-accent-fg); cursor: pointer; text-decoration: none; font-weight: 600; }
      .dir .card .said { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
    }</style>
    <div class="dir"><a class="back" href="#/chat">← Your messages</a><h2>Open spaces</h2><p class="note">Spaces anyone may join. What is said in them is for their members.</p><div class="grid"></div></div>`;
  const grid = el.querySelector(".grid");
  const h = (await ctx.require("theme")).h;
  (await ctx.require("where")).menu([], "/chat");
  grid.replaceChildren(theme.loading("Finding open spaces…"));
  const joins = await ctx.require("join-button");
  const cards = [];
  for (const d of await posts.publicSpaces()) {
    const r = await roles.ofPublic(d);
    if (!r || r.policy("", "join") !== "anyone" || !r.apps().includes("chat")) continue;
    const n = r.members().length;
    // Join, Requested (while a member lets you in), Open: the one join control.
    const act = await joins.control(d, { open: `#/s/${d.id}/chat` });
    cards.push(h("div", { className: "card" }, h("b", { textContent: space.shown(d) }), h("span", { textContent: `${n} member${n === 1 ? "" : "s"} · ${r.apps().join(", ")}` }), act));
  }
  grid.replaceChildren(...(cards.length ? cards : [h("p", { className: "note", textContent: "No open spaces" })]));
}
