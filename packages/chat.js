// CHAT, a page: a SHARED SPACE's chat, Discord-style — the space chosen in the spaces panel (`#/s/<space>/chat[/<channel>]`):
// its CHANNELS, the channel open (the `room` component), and its MEMBERS. Chat is a shared space's app only (direct and
// group conversations are Messages, in the personal space); the space itself — made, joined, its settings — is the spaces panel's
// and its Home's. UI only: a space is `space`'s, a channel a sub-space inheriting its access, its keys `keys`' (the
// space's group), its messages `content`'s; its channel list is a table of the space (`channels`: `<id>` → `{ name, at }`).
export async function mount(ctx, el) {
  const [space, keys, directory, roomUI, conversation, theme, roles, moderation, person, activity, mute] = await Promise.all(
    ["space", "keys", "directory", "room", "conversation", "theme", "roles", "moderation", "person", "activity", "mute"].map(n => ctx.require(n)),
  );
  const account = await space.account();
  // FIND SPACES (Chat's public view): the spaces with Chat to join (chat itself stays its members').
  if (ctx.space === "discover") return openSpaces(ctx, el, { conversation });
  el.classList.add("cw-fill");
  el.innerHTML = `
    <style>@layer apps {
      .dc { display: grid; grid-template-columns: minmax(0, 1fr) 240px; min-height: 420px; position: relative;
        overflow: hidden; }
      .dc button { font: inherit; cursor: pointer; }
      .dc .side, .dc .people { display: flex; flex-direction: column; min-width: 0; }
      .dc .people { background: var(--cw-bg); border-left: 1px solid var(--cw-line); padding: var(--cw-space-3) var(--cw-space-2); overflow-y: auto; }
      .dc .side h2 { margin: 0; font-size: 1.0625rem; line-height: 24px; padding: 13px var(--cw-space-3) 9px;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dc .chans { flex: 1; overflow-y: auto; padding: var(--cw-space-2); display: grid; align-content: start; gap: 2px; }
      .dc .chans button { text-align: left; border: 0; background: none; color: var(--cw-muted); padding: 7px var(--cw-space-2); display: flex; align-items: center; gap: 9px;
        border-radius: var(--cw-radius-sm); }
      .dc .chans button:hover { background: var(--cw-hover); color: var(--cw-fg); }
      .dc .chans button[aria-current="true"] { background: color-mix(in srgb, var(--cw-accent) 14%, transparent); color: var(--cw-accent); font-weight: 600; }
      .dc .chans button.unread { color: var(--cw-fg); font-weight: 600; }
      .dc .chans button :is(.cw-badge, .quiet) { margin-left: auto; }
      .dc .room { min-width: 0; min-height: 0; margin: 0; background: var(--cw-bg); overflow: hidden; }
      .dc .people h3 { font-size: var(--cw-text-sm); font-weight: 600; color: var(--cw-muted); margin: 2px var(--cw-space-2) var(--cw-space-2); }
      .dc .people:has(> .list:empty) > h3 { display: none; }
      .dc .chans .ch { display: flex; align-items: center; }
      .dc .chans .ch > button:first-child { flex: 1; min-width: 0; }
      .dc .empty { color: var(--cw-muted); text-align: center; margin: 0; padding: var(--cw-space-5); }
      .dc .room > .empty { box-sizing: border-box; height: 100%; display: grid; place-content: center; }
      .dc .said { color: var(--cw-danger); font-size: var(--cw-text-sm); padding: var(--cw-space-2) var(--cw-space-4); margin: 0; }
      .dc dialog.ask, .dc dialog.start { border: 0; border-radius: var(--cw-radius); padding: var(--cw-space-4); width: min(360px, calc(100vw - 32px));
        box-shadow: var(--cw-shadow-lg); }
      .dc dialog.start p { margin: 0; color: var(--cw-muted); }
      .dc dialog.ask form, .dc dialog.start form { display: grid; gap: var(--cw-space-3); }
      .dc dialog.ask .row, .dc dialog.start .row { display: flex; gap: var(--cw-space-2); justify-content: flex-end; }
      @media (max-width: 940px) { .dc { grid-template-columns: minmax(0, 1fr); } .dc .people { display: none; } }
      /* THE LIST is the side panel's; on a phone it is also the first pane — then what is open (with a way back). */
      .dc .back, .dc .side { display: none; }
      @media (max-width: 760px) {
        .dc .side { display: flex; }
        .dc .chans button { min-height: 48px; font-size: 1rem; }
        .dc.open .side { display: none; }
        .dc:not(.open) .room { display: none; }
      }
    }</style>
    <div class="dc">
      <aside class="side"><h2>—</h2><div class="chans"></div><p class="said" hidden></p></aside>
      <section class="room"></section>
      <aside class="people"><h3>Members</h3><div class="list"></div></aside>
      <dialog class="start"><form method="dialog"><b>New conversation</b><p class="hint">Choose one person, or several for a group.</p><div class="who"></div>
        <label class="group" hidden>Group name <input name="group" autocomplete="off"></label>
        <div class="row"><button value="cancel" formnovalidate>Cancel</button><button value="ok">Start</button></div></form></dialog>
      <dialog class="ask"><form method="dialog"><label><span></span><input name="answer" autocomplete="off" required></label>
        <div class="row"><button value="cancel" formnovalidate>Cancel</button><button value="ok">Create</button></div></form></dialog>
    </div>`;
  const $ = s => el.querySelector(s);
  // A click outside a question (on its backdrop) cancels it, as Esc does.
  $(".ask").addEventListener("click", e => e.target === e.currentTarget && e.currentTarget.close("cancel"));
  const sideName = $(".side h2"), chans = $(".chans"), roomEl = $(".room"), people = $(".people .list"), said = $(".said");
  // (A phone shows one pane: what is open, or the list — `open` on the layout.)
  const dc = $(".dc");
  const showOpen = on => dc.classList.toggle("open", !!on);
  const back = () => (ctx.space ? showOpen(false) : (location.hash = "#/chat"));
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

  // THE SIDE PANEL's lines (`where.menu`): Messages, Find spaces (the open ones), YOU — your conversations, wherever you are —, RIVER ROOMS, and beneath
  // the open space its channels.
  const where = await ctx.require("where");
  let talks = [];
  let rivers = []; // River's rooms (`riverLines`)
  const readRivers = async river => ((rivers = await river.rooms()), el.isConnected && menu());
  const menu = () =>
    where.menu([
      { label: "Messages", icon: "comment", href: "#/chat", role: "home", on: !ctx.space && !ctx.sub },
      { label: "Search messages", icon: "search", href: "#/chat/search", role: "home", on: !ctx.space && ctx.sub === "search" },
      { label: "Find spaces", href: "#/discover/chat", role: "find" },
      ...talks.map(c => ({ label: c.name, who: c.with && c.kind !== "group" ? c.with : undefined, face: c.id, href: `#/chat/${c.id}`, on: !ctx.space && ctx.sub === c.id, count: c.unread, muted: mutedAt(c.id) })),
      { label: "New conversation", run: start, role: "add" },
      ...riverLines(ctx, rivers),
      ...(server && ctx.space ? list().map(c => ({ label: c.name, icon: c.item?.meta?.group ? "lock" : "hash", href: `#/s/${server.id}/chat/${c.id.split("/").pop()}`, on: channel?.id === c.id, count: activity.unread(c.id), muted: mutedAt(tellsKey(server, c)), role: "here" })) : []),
      ...(server && ctx.space && may("channels") ? [{ label: "Add a channel", run: addChannel, role: "here", icon: "plus" }] : []),
    ], "/chat");
  const mutedAt = key => mute.own(key) === "none"; // (muted by itself: the mark beside it)
  const readTalks = async () => {
    // (Those known now: the others come as each device's list is read — 01-02, live v531: 60 s for one that was slow.)
    const now = await conversation.list({ here: true });
    talks = Object.assign(now.map(sp => ({ id: sp.id, kind: sp.kind, name: sp.name, with: sp.with ?? null, unread: activity.unread(sp.id) })), { complete: now.complete });
    menu();
    return talks;
  };

  let server = null, chs = null, channel = null, shown = null, rs = null, mod = null;
  let opened = false; // (…by the person, a channel other than the address's)
  const may = what => !!rs?.can(account.id, what);

  async function openServer(s, want = null) {
    server = s;
    channel = null;
    opened = false;
    chs = null;
    sideName.textContent = s.name;
    chans.replaceChildren(theme.loading("Loading channels…"));
    people.replaceChildren(theme.loading("Loading members…", 2));
    roomEl.replaceChildren(theme.loading(`Opening ${s.name}…`));
    sayArriving(s);
    try {
      // At once: its roles, moderation and channels (each opens what it reads; the keys come with the tables).
      const chsP = conversation.channels(s);
      ctx.background("chat: chsP", chsP);
      // (THE CHANNEL ASKED FOR by the address, its room shown beside them: its key and its feeds are the same whatever the
      // space says of it, which is taken as it comes, `known`. 12-30, live v524: it waited for the space's roles, for every
      // member's acts and then for the list.)
      // (Not one just joined, its keys on their way: that is said there, `sayArriving`.)
      if (want && s.kind === "server") ctx.background("chat: the channel asked for", space.awaited(s).then(yes => !yes && server === s && !channel && !chs && openChannel(earlyChannel(space, s, want))));
      [rs, mod] = await Promise.all([roles.of(s), moderation.of(s)]);
      if (server !== s) return;
      menu();
      if (rs.left) {
        notHere();
        chans.replaceChildren();
        people.replaceChildren();
        return roomEl.replaceChildren(empty(`You were removed from ${s.name}.`));
      }
      // CHAT NOT ON in it (a space has no apps until one is added): said, with where it is added (its Home) — never a
      // channel offered that has nowhere to live.
      await rs.settled;
      if (server !== s) return;
      if (!rs.apps().includes("chat")) {
        notHere();
        chans.replaceChildren();
        const p = empty(`Chat is not on in ${s.name}. `);
        if (may("apps")) p.append(Object.assign(document.createElement("a"), { href: `#/spaces/${s.id}/capabilities`, textContent: "Turn it on in the space's settings" }));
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
        known();
        const c = (want && list().find(x => x.id.endsWith(`/${want}`))) || list()[0];
        if (c && !channel) openChannel(c);
        else noChannel();
      });
      c.settled.finally(() => {
        if (server !== s) return;
        drawChannels();
        known();
        if (channel?.early) notHere(); // (no such channel here)
        const c = (want && list().find(x => x.id.endsWith(`/${want}`))) || list()[0];
        if (c && (!channel || (want && !opened && channel.id !== c.id))) openChannel(c);
        else noChannel();
      });
      drawChannels();
      drawMembers(s);
      known();
      const first = (want && list().find(x => x.id.endsWith(`/${want}`))) || list()[0];
      if (channel) return;
      if (first) openChannel(first);
      else noChannel();
    } catch (e) {
      say(`Could not open the space: ${ctx.say(e)}`);
    }
  }

  const list = () => chs?.list() ?? [];
  // A CHANNEL OPENED BY ITS ADDRESS before the space's list is here: its name and its own rule (`item`) are filled in from
  // the list (`known`), so what is judged by it is judged from then on.
  function known() {
    const c = channel?.early && list().find(x => x.id === channel.id);
    if (!c) return;
    channel.learn(c);
    // (One with a rule of its own, who reads or who writes: shown again by it.)
    if (["group", "read", "write"].some(k => c.item?.meta?.[k])) openChannel(c);
  }
  // THE ROOM SHOWN EARLY is not one of this space's (or not for this person): closed.
  function notHere() {
    if (!channel?.early) return;
    channel = null;
    shown?.close();
    shown = null;
    roomEl.replaceChildren();
  }
  // NO CHANNEL TO OPEN YET, said where the person looks (the list of channels is only on a phone: a computer showed a
  // blank page until one came — onlyabrak, 12-27, a new login). Never "none" as a fact: this device may not have the
  // space's keys yet, and what it cannot read looks the same as nothing.
  const SLOW_MS = 10000;
  // (JUST JOINED, its keys on their way: said at once.)
  const sayArriving = s => ctx.background("chat: a space just joined", where.arriving(s, { apart: true, then: () => server === s && noChannel() }).then(line => (line && server === s && !channel && !list().length ? roomEl.replaceChildren(line) : null)));
  function noChannel() {
    if (channel || list().length || roomEl.querySelector(":scope > [data-arriving]")) return;
    sayArriving(server);
    if (!chs?.done) {
      if (roomEl.querySelector(":scope > .cw-loading")) return;
      const box = theme.loading("Loading channels…");
      roomEl.replaceChildren(box);
      setTimeout(() => box.isConnected && box.say("Still loading this space's channels. They open here by themselves; you can leave this page meanwhile."), SLOW_MS);
      return;
    }
    const s = server;
    ctx.background("chat: channels that cannot be opened", where.unread(s).then(said => said && server === s && !channel && !list().length && !roomEl.querySelector(":scope > [data-arriving]") && roomEl.replaceChildren(said)));
    const add = may("channels") ? theme.h("button", { type: "button", className: "cw-btn primary", onclick: addChannel }, theme.icon("plus"), "Add a channel") : null;
    roomEl.replaceChildren(theme.state("No channels to show yet. If you just joined, or just logged in here, they appear by themselves once another member's device has sent this one the space's keys. That can take a few minutes.", { act: add }));
  }
  function drawChannels() {
    if (!chs) return;
    menu();
    // A server's channels come from its members' feeds: none yet is not "none" until every one has been tried.
    if (!list().length && !chs.done) return chans.replaceChildren(theme.loading("Loading channels…"));
    chans.replaceChildren(
      ...list().map(c => channelRow(theme, c, { on: channel?.id === c.id, unread: activity.unread(c.id), muted: mutedAt(tellsKey(server, c)), open: () => ((opened = true), openChannel(c)) })),
      ...(may("channels") ? [theme.h("button", { type: "button", className: "new", onclick: addChannel }, theme.icon("plus"), "Add a channel")] : []),
    );
  }

  async function addChannel() {
    const name = await ask("Channel name");
    if (name) await chs.add(name).catch(e => say(`Could not add it: ${ctx.say(e)}`));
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
    const ml = await ctx.require("members-list");
    if (server !== s) return;
    const l = ml.list();
    l.fill(dids.map(d => ({ ...ml.account(d, s), you: d === account.id })));
    people.replaceChildren(l.el);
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
        return roomEl.replaceChildren(empty(`#${c.name} is read by ${whoName(c.item.meta.read, rs, directory)} only.`));
      }
      shown = await roomUI.show(roomEl, space.channel(gsp, c.id.split("/").pop(), c.name), `#${c.name}`, { back, acts: headActs(ctx, theme, to, channelMute(mute, server, c)) });
      return;
    }
    // The address follows the channel open (a reload, a link: the same channel).
    const to = `#/s/${server.id}/chat/${c.id.split("/").pop()}`;
    if (location.hash !== to) history.replaceState(null, "", to), dispatchEvent(new CustomEvent("craftworks:address"));
    drawChannels();
    shown?.close();
    shown = null;
    const room = await roomUI.show(roomEl, c, c.title ?? `#${c.name}`, { back, acts: headActs(ctx, theme, to, channelMute(mute, server, c)) });
    if (channel === c) shown = room;
    else room.close(); // (another opened meanwhile)
  }

  // Spaces this person was told of, entered, are `upkeep`'s (every page, every 30 s): asked once now.
  ctx.background("chat: ctx.require", ctx.require("upkeep").then(u => u.tick()));
  // New since read: the channel list says so.
  activity.onChange(() => el.isConnected && (!ctx.space && personalDraw ? personalDraw() : (drawChannels(), ctx.background("chat: conversations", readTalks()))));
  if (ctx.space) ctx.background("chat: conversations", readTalks());
  // (In the panel wherever Chat is, a space open too.)
  ctx.background("chat: River rooms", ctx.require("river").then(river => {
    river.onChange(() => el.isConnected && ctx.route === "/chat" && ctx.background("chat: River rooms", readRivers(river)));
    return readRivers(river);
  }));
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
        list: await readTalks().then(l => (l.length && firstKnown(l), l)),
        open: shownConv?.id ?? null,
        inboxRead,
      }),
      empty: () => false,
      draw: talksBox({ theme, directory, start, mutedAt }),
    });
    const draw = () => personalView.refresh();
    // (Drawn again once the list is whole: nothing else says so where no conversation was missing.)
    ctx.background("chat: the whole list", conversation.list().then(() => el.isConnected && !ctx.space && draw()));
    accepted ??= conversation.accept().catch(e => ctx.log("conversation", { what: ctx.say(e) })).then(() => ((inboxRead = true), el.isConnected && !ctx.space && draw().then(() => openAt())));
    const openAt = async () => {
      if (ctx.space || !el.isConnected) return; // (a space opened while this list was read: its page stays)
      // RIVER's ROOMS (Freenet's other group chat), kept with the account: a page of their own. SEARCH (`chat-search`): too.
      if (/^(river(\/|$)|search$)/.test(ctx.sub ?? "")) {
        showOpen(true);
        if (riverOpen === ctx.sub) return;
        const sub = (riverOpen = ctx.sub), turn = ++riverTurn, open = () => el.isConnected && riverOpen === sub && turn === riverTurn;
        shown?.close();
        shown = shownConv = null;
        people.replaceChildren();
        const r = await riverAt(ctx, sub, { roomEl, people, open, back });
        // (Left before it was there: what is open now stays.)
        if (!open()) return r?.close();
        shown = r;
        return;
      }
      if (riverOpen) shown?.close(), (shown = riverOpen = null);
      // (ONE OF THEIRS or not is known only once the list is whole: `space.find` waits for it. Left meanwhile: nothing drawn.)
      const id = ctx.sub;
      let sp = null;
      if (id && shownConv?.id === id) return showOpen(true);
      if (id && opening === id) return; // (asked for already: the same wait)
      opening = id;
      const began = performance.now();
      if (id) {
        shown?.close();
        shown = shownConv = null;
        roomEl.replaceChildren(theme.loading("Looking for the conversation…"));
        const f = await ctx.optional("chat: a conversation by its address", space.find(id), () => null).finally(() => opening === id && (opening = null));
        if (ctx.sub !== id || ctx.space || !el.isConnected) return;
        sp = f?.kind === "direct" || f?.kind === "group" ? f : null;
      } else if (!shownConv && !$(".room > .empty")) roomEl.replaceChildren(theme.loading("Loading your conversations…"));
      let l = sp ? null : await conversation.list({ here: true });
      // (None known yet: said only once every device's list was read.)
      if (l && !l.length && !l.complete) l = await Promise.race([conversation.list(), new Promise(r => (firstKnown = r))]);
      if (ctx.space || ctx.sub !== id || !el.isConnected) return;
      showOpen(!!sp);
      if (!sp) return shownConv ? null : roomEl.replaceChildren(theme.h("div", { className: "empty" }, theme.h("p", { textContent: l.length ? "Pick a conversation, or start one." : l.complete ? "No conversations yet." : "Your conversations haven't arrived yet." }), theme.h("button", { type: "button", className: "cw-btn primary", textContent: "New conversation", onclick: start })));
      shownConv = sp;
      server = sp;
      draw();
      drawMembers(sp);
      shown?.close();
      const title = sp.kind === "group" ? sp.name : document.createElement("span");
      if (typeof title !== "string") title.append(directory.nameEl(sp.with));
      const found = performance.now();
      const room = await roomUI.show(roomEl, sp, title, { back, acts: headActs(ctx, theme, `#/chat/${sp.id}`, mute.button({ key: sp.id, name: () => title.textContent ?? title })) });
      if (shownConv !== sp) return room.close(); // (another opened meanwhile)
      shown = room;
      room.settled?.then(() => ctx.log("chat", { what: `a conversation opened: found after ${sec(began, found)}, its messages ${sec(found)} after` }));
    };
    personalDraw = draw;
    await openAt();
  }
  let opening = null; // the conversation being looked for
  let firstKnown = () => {}; // (told the conversations as the first ones are known)
  let riverTurn = 0, riverOpen = null; // which of River's pages is shown (`river`, `river/<room>`, `river/<room>/<member>`)
  let shownConv = null, personalDraw = null, personalView = null;
  // A NEW conversation: one person (direct) or several (a group), each listed and told.
  let who = null; // (the one people picker: `person.pick`)
  async function start() {
    const d = $(".start");
    const group = d.querySelector(".group");
    if (!who) {
      who = (await ctx.require("person")).pick({ label: "Who to talk to", onChange: dids => (group.hidden = dids.length < 2) });
      d.querySelector(".who").append(who.el);
      const go = d.querySelector('button[value="ok"]');
      go.onclick = async e => {
        e.preventDefault();
        go.disabled = true;
        try {
          const dids = await who.value();
          if (!dids.length) return who.focus();
          const sp = dids.length > 1 ? await conversation.group(dids, group.querySelector("input").value) : await conversation.direct(dids[0]);
          d.close("ok");
          location.hash = `#/chat/${sp.id}`;
        } catch (err) {
          d.querySelector(".hint").textContent = `Could not start it: ${ctx.say(err)}`;
        } finally {
          go.disabled = false;
        }
      };
    }
    who.clear();
    group.querySelector("input").value = "";
    d.querySelector(".hint").textContent = "Choose one person, or several for a group.";
    d.showModal();
    who.focus();
  }
  $(".start").addEventListener("click", e => e.target === e.currentTarget && e.currentTarget.close("cancel"));

  // THE SPACE open (`ctx.space`), at a channel (`ctx.sub`: a notification clicked, a link) or its first.
  const at = async () => {
    if (ctx.space === "discover") return;
    // (The page is there at once, what its address names opening in it: 12-31, live v530, the first screen stood for 31 s.)
    if (!ctx.space) return void ctx.background("chat: your conversations", personal());
    shownConv = riverOpen = personalView?.stop() ?? null;
    const id = ctx.space;
    if (server?.id !== id) roomEl.replaceChildren(theme.loading("Opening this space…"));
    const f = await space.find(id);
    if (ctx.space !== id || !el.isConnected) return; // (somewhere else since: drawn by its own route event)
    const s = f?.kind === "server" ? f : null;
    if (!s) return f ? null : ((server = null), chans.replaceChildren(), people.replaceChildren(), showOpen(true), notIn(ctx, roomEl, () => el.isConnected && !server, at));
    const cid = ctx.sub || null;
    // CHAT's OWN SETTINGS (its channels, who posts and reads each — `app-settings`): the space's settings page has them.
    if (cid === "settings") return void location.replace((await ctx.require("app-settings")).href(s, "chat"));
    // (A channel's address: its room is there at once, "Loading messages…", and the page with it.)
    if (server?.id !== s.id) return cid ? void ctx.background("chat: a space opened", openServer(s, cid)) : openServer(s, cid);
    const c = cid && list().find(x => x.id.endsWith(`/${cid}`));
    if (c && channel?.id !== c.id) openChannel(c);
    else if (c) showOpen(true); // (a phone, back at the list: its address asked for again)
  };
  addEventListener("craftworks:route", () => el.isConnected && ctx.route === "/chat" && at());
  await at();
}

// A SPACE THIS PERSON IS NOT IN (its Chat's link opened by a stranger): said, with the way in — and opened (`open`) once
// they are in it. (12-30: a blank page, and it stayed blank after joining, until a reload.)
async function notIn(ctx, host, waiting, open) {
  const [where, space, items, theme, roles, buttons] = await Promise.all(["where", "space", "items", "theme", "roles", "join-button"].map(n => ctx.require(n)));
  const id = ctx.space, here = () => waiting() && ctx.space === id;
  // (THEIR LIST NOT WHOLE HERE YET, a device just logged in: they may well be in it, so nobody is offered to join.)
  let late = false;
  const joined = async () => {
    const stop = () => removeEventListener("craftworks:data", joined);
    if (!here()) return stop();
    const l = await space.mine();
    if ((l.some(s => s.id === id) || (late && l.complete)) && here()) return stop(), open();
  };
  addEventListener("craftworks:data", joined);
  host.replaceChildren(theme.loading("Looking for this space…"));
  // (Its list still arriving: waited for, then looked for on, and this page shown again once it is found.)
  late = !!(await space.me()) && (await space.mine()).complete === false;
  if (late) return here() && host.replaceChildren(theme.loading("Your list of spaces is still arriving on this device. If you are in this space, it opens here by itself."));
  const d = await items.publicSpace(id, { wait: 10000 });
  if (!d) {
    const text = await where.notListed();
    return here() && host.replaceChildren(theme.state(text));
  }
  const pr = await roles.ofPublic(d);
  await pr?.settled;
  const policy = pr?.policy("", "join"), name = space.shown(d);
  const ctl = await buttons.control(d, { open: `#/s/${id}/chat`, policy });
  const says = { anyone: "Anyone can join.", ask: "You can ask to join." }[policy] ?? "They join by an invite.";
  if (here()) host.replaceChildren(theme.state(`Chat in ${name} is for its members. ${says}`, { act: ctl }));
}

// YOUR CONVERSATIONS, as the list beside the open one.
const talksBox = ({ theme, directory, start, mutedAt }) => ({ list: l, open, inboxRead: read }) => {
  const name = sp => (sp.with && sp.kind !== "group" ? [directory.faceEl(sp.with, 28), directory.nameEl(sp.with)] : [theme.face(sp.name, sp.id, { size: 28, square: true }), sp.name]);
  const box = document.createElement("div");
  box.style.display = "contents";
  box.append(
    ...l.map(sp => {
      const b = Object.assign(document.createElement("button"), { type: "button", title: sp.with ?? "" });
      b.append(...name(sp));
      if (sp.unread) b.classList.add("unread"), b.append(Object.assign(document.createElement("span"), { className: "cw-badge", textContent: String(sp.unread) }));
      if (mutedAt(sp.id)) b.append(mutedMark(theme));
      b.setAttribute("aria-current", String(open === sp.id));
      b.onclick = () => (location.hash = `#/chat/${sp.id}`);
      return b;
    }),
    ...(read && l.complete ? [] : [theme.loading(l.complete ? "Checking your inbox…" : "Loading your conversations…", 1)]),
    theme.h("button", { type: "button", className: "new", onclick: start }, theme.icon("plus"), "New conversation"),
  );
  return box;
};
const sec = (from, to = performance.now()) => `${((to - from) / 1000).toFixed(1)} s`;
// SEARCH, or ONE OF RIVER's PAGES by its address: the rooms, the public ones, or a room (and how long it took, in the record).
async function riverAt(ctx, sub, { roomEl, people, open, back }) {
  const began = performance.now();
  if (sub === "search") return (await ctx.require("chat-search")).show(roomEl, { back });
  const page = await ctx.require("river-page");
  if (sub === "river/find") return page.find(roomEl);
  if (sub === "river" || sub.startsWith("river/join/")) return page.show(roomEl, { back, invite: sub.slice(11) });
  const r = await page.room(roomEl, sub.slice(6), { back: () => (location.hash = "#/chat/river"), people, open });
  ctx.log("chat", { what: `a River room opened after ${sec(began)}` });
  return r;
}

// RIVER's ROOMS, each as a space is: what is new in all of it, and, while it is open, its chat and beneath that whom this
// person has private messages with there.
const riverLines = (ctx, rivers) => {
  const section = "River rooms", at = `#/chat/${ctx.sub}`;
  const room = r => {
    const href = `#/chat/river/${r.owner.slice(0, 16)}`, directs = r.directs ?? [];
    const line = (label, pic, to, count) => ({ label, ...pic, href: to, count, on: !ctx.space && at === to });
    return {
      label: r.name ?? "A River room", face: r.owner, href, section, count: directs.reduce((n, d) => n + d.unread, r.unread ?? 0), on: !ctx.space && `${at}/`.startsWith(`${href}/`), muted: r.notify === "none",
      menu: [line("Chat", { icon: "comment" }, href, r.unread), ...directs.map(d => line(d.name, { face: d.id }, `${href}/${d.id}`, d.unread))],
    };
  };
  return [...rivers.map(room), { label: rivers.length ? "Manage or add rooms" : "Join or make a room", href: "#/chat/river", on: !ctx.space && /^river(\/find)?$/.test(ctx.sub), ...(rivers.length ? { icon: "settings" } : { role: "add" }), section }];
};

// WHAT ONE WANTS TO HEAR of a channel or a conversation (`mute`): its key, a channel's button in its head, its mark in a list.
const tellsKey = (s, c) => `${s.id}/${c.id.split("/").pop()}`;
const channelMute = (mute, s, c) => mute.button({ key: tellsKey(s, c), name: () => c.title?.textContent || `#${c.name}`, space: s });
const mutedMark = theme => theme.h("span", { className: "quiet", title: "Muted", role: "img", ariaLabel: "Muted" }, theme.icon("mute"));
// The buttons of a room's title bar (`to`: its address): search in it, and its `mute`.
const headActs = (ctx, theme, to, muteButton) => [
  theme.h("button", { type: "button", className: "cw-flat", title: "Search in here", ariaLabel: "Search in here", onclick: () => ctx.background("chat: search", ctx.require("chat-search").then(s => s.open({ where: to }))) }, theme.icon("search")),
  muteButton,
];
// One channel in the list.
function channelRow(theme, c, { on, unread, muted, open }) {
  const row = Object.assign(document.createElement("div"), { className: "ch" });
  const b = Object.assign(document.createElement("button"), { type: "button" });
  b.append(theme.icon(c.item?.meta?.group ? "lock" : "hash"), c.name);
  b.setAttribute("aria-current", String(on));
  b.onclick = open;
  if (unread) b.classList.add("unread"), b.append(Object.assign(document.createElement("span"), { className: "cw-badge", textContent: String(unread) }));
  if (muted) b.append(mutedMark(theme));
  row.append(b);
  return row;
}
// A line where a room would be.
const empty = text => Object.assign(document.createElement("p"), { className: "empty", textContent: text });
// A rule's `who` in words (a role by its name).
const whoName = (w, rs, directory) =>
  w?.startsWith("role:")
    ? `the ${rs?.roles?.().find(x => `role:${x.id}` === w)?.name ?? "role"}'s holders`
    : w?.startsWith("list:")
      ? (rs?.lists?.()[w.slice(5)]?.people ?? []).map(d => directory.shown(d)).join(", ") || "chosen people"
      : ({ admins: "the admins", owner: "the owner" }[w] ?? w);
// A CHANNEL BY ITS ID ALONE, the space's list not here yet: its name and its own rule (`item`) are filled in from the list.
function earlyChannel(space, s, cid) {
  const c = space.channel(s, cid, "");
  const from = { early: true, item: null, title: document.createElement("span"), told: [] };
  const learn = listed => ((from.early = false), (from.item = listed.item), (from.title.textContent = `#${listed.name}`), from.told.forEach(f => f()));
  return Object.freeze(Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(c), item: { get: () => from.item, enumerable: true }, early: { get: () => from.early }, title: { value: from.title }, learn: { value: learn }, whenKnown: { value: f => from.told.push(f) } }));
}
// CHAT's FIND SPACES: the page every app has (`find-spaces`), with Chat's own menu.
async function openSpaces(ctx, el, { conversation }) {
  const [where, talks] = [await ctx.require("where"), await conversation.list()];
  const menu = rivers => where.menu([{ label: "Messages", icon: "comment", href: "#/chat", role: "home" }, { label: "Search messages", icon: "search", href: "#/chat/search", role: "home" }, { label: "Find spaces", href: "#/discover/chat", role: "find", on: true }, ...talks.map(c => ({ label: c.name, who: c.with && c.kind !== "group" ? c.with : undefined, face: c.id, href: `#/chat/${c.id}` })), ...(rivers ? riverLines(ctx, rivers) : [])], "/chat");
  menu(null);
  if (await (await ctx.require("space")).me()) ctx.background("chat: River rooms", ctx.require("river").then(async river => {
    const read = async () => river.rooms().then(rooms => el.isConnected && menu(rooms));
    river.onChange(() => el.isConnected && ctx.route === "/chat" && ctx.background("chat: River rooms", read()));
    await read();
  }));
  (await ctx.require("find-spaces")).page(el, "chat");
}
