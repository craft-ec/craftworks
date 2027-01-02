// RIVER ROOMS, Chat's page of them (`#/chat/river`): each room as it is kept, one added by its identity, its identity
// saved again, one taken out. UI only: the rooms are `river`'s.
//
//   const v = (await ctx.require("river-page")).show(box, { back })   // `v.close()` when another is shown
//   const v = await page.room(box, id, { back, people })   // one room, read and written in (`room`, with River's messages);
//                                                          // `id`: its owner's key, or the start of it; `people`: where its
//                                                          // members are listed; `room/member`: the direct messages
//                                                          // with one of them
export async function start(ctx) {
  const [theme, river, roomUI, person, markdown] = await Promise.all(["theme", "river", "room", "person", "markdown"].map(n => ctx.require(n)));
  const { h } = theme;
  document.head.append(h("style", { textContent: `@layer apps {
    .river { height: 100%; box-sizing: border-box; overflow-y: auto; padding: var(--cw-space-4); display: grid; align-content: start; gap: var(--cw-space-4); }
    .river p { margin: 0; }
    .river-list { display: grid; gap: var(--cw-space-3); }
    .river-room { display: flex; flex-wrap: wrap; gap: var(--cw-space-3); align-items: flex-start; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); padding: var(--cw-space-3); }
    .river-room .what > a { color: inherit; font-weight: 700; text-decoration: none; }
    .river-room .what > a:hover { text-decoration: underline; }
    .river-room .what { flex: 1 1 220px; min-width: 0; display: grid; gap: 4px; overflow-wrap: anywhere; }
    .river-room .what p { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .river-room .what .active { color: var(--cw-text); }
    .river-room .what .bad { color: var(--cw-danger); }
    .river-room .link { flex: 1 1 100%; display: flex; gap: var(--cw-space-3); align-items: flex-start; margin-top: var(--cw-space-2); cursor: pointer; }
    .river-room .link span { display: grid; gap: 2px; min-width: 0; }
    .river-room .link b { font-size: var(--cw-text-sm); }
    .river-room .link small { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .river-room .acts { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
    .river details { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .river pre { white-space: pre-wrap; max-height: 40vh; overflow: auto; }
    .river .said { font-size: var(--cw-text-sm); color: var(--cw-muted); padding: 0; }
    .river .said.wrong, .river-add .said { color: var(--cw-danger); }
    .river-add .said.fine { color: var(--cw-muted); }
    .river .up { display: none; }
    dialog.river-add { border: 0; border-radius: var(--cw-radius); padding: var(--cw-space-4); width: min(520px, calc(100vw - 32px)); box-shadow: var(--cw-shadow-lg); }
    dialog.river-add textarea.key { font-family: var(--cw-font-mono); font-size: var(--cw-text-xs); }
    dialog.river-add .qr svg { display: block; width: min(100%, 360px); margin: 0 auto; background: #fff; fill: #000; border-radius: var(--cw-radius-sm); }
    .river-like { color: var(--cw-danger); padding: 0 4px; }
    .river-about { display: flex; gap: var(--cw-space-2); align-items: end; padding: var(--cw-space-2) var(--cw-space-4); border-bottom: 1px solid var(--cw-line); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .river-about[hidden] { display: none; }
    .river-about .words { flex: 1; min-width: 0; max-height: 3em; overflow: hidden; }
    .river-about.whole .words { max-height: 40vh; overflow-y: auto; }
    .river-more { border: 0; background: none; padding: 0; color: var(--cw-accent); font: inherit; font-weight: 600; cursor: pointer; }
    .river-away.see:not([hidden]) { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; justify-content: space-between; }
    .river-find { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
    .river-find input { flex: 1 1 240px; }
    .river-away { margin: 0; padding: var(--cw-space-2) var(--cw-space-4); font-size: var(--cw-text-sm); color: var(--cw-muted); }
    dialog.river-add .row { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
    @media (max-width: 760px) { .river .up { display: block; } }
  }` }));
  const STATE = {
    looking: "Looking for the room…",
    missing: "Not found on the network right now. Craftworks keeps looking.",
    waiting: "River has a new version. The room moves to it as soon as River's new program can be read.",
  };
  const FIND = "#/chat/river/find";
  const hrefOf = r => `#/chat/river/${r.owner.slice(0, 16)}`;
  const people = n => `${n} ${n === 1 ? "person" : "people"}`;
  function facts(r) {
    if (r.state !== "here") return STATE[r.state];
    return [r.private ? "Private" : r.open ? "Anyone can join" : "Public", r.members && people(r.members), r.messages != null && `${r.messages} message${r.messages === 1 ? "" : "s"}`, r.bytes && theme.size(r.bytes)].filter(Boolean).join(" · ");
  }
  // A DIALOG that does one thing: made when asked for, gone when closed.
  function dialog(box, { title, sub, parts, go, submit, cancel = "Cancel" }) {
    const wrong = h("p", { className: "said", role: "alert", hidden: true });
    const btn = go && h("button", { type: "submit", className: "cw-btn primary", textContent: go });
    const d = h("dialog", { className: "river-add" });
    const form = theme.make({ title, sub, parts, go: btn ?? "", cancel: () => d.close(), said: wrong, submit: async () => {
      if (!btn) return;
      wrong.hidden = true;
      btn.disabled = true;
      await submit().then(() => d.close(), e => ((wrong.textContent = ctx.say(e)), (wrong.hidden = false)));
      btn.disabled = false;
    } });
    if (cancel !== "Cancel") form.querySelector(".foot > button:last-child").textContent = cancel;
    d.append(form);
    d.onclose = () => d.remove();
    d.onclick = e => void (e.target === d && d.close());
    box.append(d);
    d.showModal();
    return d;
  }
  const line = (value = "", max = 100) => h("input", { type: "text", autocomplete: "off", maxLength: max, value });
  const OPEN = "Newcomers are marked, and the room keeps only their newest two messages until a member accepts them. You can remove them.";
  function create(box) {
    const [name, nick, closed, open] = [line(), line("", 50), ...[0, 1].map(() => h("input", { type: "checkbox", className: "cw-switch" }))];
    closed.onchange = () => closed.checked && (open.checked = false);
    open.onchange = () => open.checked && (closed.checked = false);
    dialog(box, {
      title: "Create a River room",
      sub: "People join it in Craftworks or in River, with an invite from you.",
      parts: [theme.field("Name of the room", name), theme.field("Your name in this room", nick, "Everyone in the room sees it. It is not linked to your Craftworks account."), theme.field("Private room", closed, "Only its members can read it. In a public room, anyone who knows its address can. You can't change this later."), theme.field("Anyone can join", open, `No invite needed. ${OPEN}`)],
      go: "Create the room",
      submit: async () => (location.hash = hrefOf({ owner: await river.create({ name: name.value, nick: nick.value, private: closed.checked, open: open.checked }) })),
    });
    name.focus();
  }
  // AN INVITE AS A QR CODE, black on white in either look: for a phone's camera, held to the screen.
  function squares(bits) {
    const n = Math.sqrt(bits.length), svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", [...bits].map((b, i) => (b ? `M${(i % n) + 4} ${Math.floor(i / n) + 4}h1v1h-1z` : "")).join(""));
    for (const [k, v] of [["viewBox", `0 0 ${n + 8} ${n + 8}`], ["shape-rendering", "crispEdges"], ["role", "img"], ["aria-label", "QR code of the invite"]]) svg.setAttribute(k, v);
    svg.append(path);
    return h("div", { className: "qr", hidden: true }, svg, h("p", { className: "note", textContent: "River's app can scan it. A phone's camera shows the invite as text, to paste in Craftworks." }));
  }
  async function invites(box, r, name) {
    const { link, qr } = await river.invite(r.owner);
    const guests = await river.guests(r.owner);
    const address = r.open ? await river.addressOf(r.owner) : null;
    const open = address && h("button", { type: "button", className: "cw-btn", textContent: "Copy the room's link" });
    if (open) open.onclick = () => theme.copy(address).then(() => (open.textContent = "Copied"));
    const text = h("textarea", { className: "key", rows: 4, readOnly: true, value: link });
    const copy = h("button", { type: "button", className: "cw-btn", textContent: "Copy the invite" });
    copy.onclick = () => theme.copy(link).then(() => (copy.textContent = "Copied"));
    const code = qr && squares(qr);
    const show = code && h("button", { type: "button", className: "cw-btn", textContent: "Show as a QR code", onclick: () => ((code.hidden = !code.hidden), (show.textContent = code.hidden ? "Show as a QR code" : "Hide the QR code")) });
    const who = h("select", {}, ...guests.map((g, i) => h("option", { value: String(i), textContent: `${g.name} (${g.where})` })));
    const note = line("", 500);
    dialog(box, {
      title: `Invite someone to ${name}`,
      sub: "Anyone who has this invite can join, so give it only to the person you mean. They paste it in Craftworks under River rooms, or open it in River.",
      parts: [...(open ? [h("p", { className: "note", textContent: "Anyone can join this room by its link, here or in River. An invite makes them a member at once." }), h("div", { className: "row" }, open)] : []), theme.field("Invite", text), h("div", { className: "row" }, copy, ...(show ? [show] : [])), ...(code ? [code] : []), ...(guests.length ? [theme.field("Or send one privately to", who, "People in your other River rooms."), theme.field("A few words with it", note)] : [])],
      go: guests.length ? "Send privately" : null,
      cancel: "Close",
      submit: () => river.sendInvite(r.owner, guests[+who.value], note.value),
    });
  }
  function settings(box, source) {
    const a = source.about();
    const number = value => h("input", { type: "number", min: 1, value });
    const [name, words, members, messages, size] = [line(a.name ?? ""), h("textarea", { rows: 3, value: a.description ?? "" }), number(a.members), number(a.messages), number(a.size)];
    const [open, listed] = source.isPrivate() ? [] : [a.open, a.listed].map(on => h("input", { type: "checkbox", className: "cw-switch", checked: !!on }));
    const listing = listed && theme.field("List it among public rooms", listed, "Atlas, Freenet's directory, adds rooms that ask for it once it comes across their link: post the room's link in River Lobby or another listed room. It decides what it lists.");
    const both = () => listing && (listing.hidden = !open.checked);
    if (open) open.onchange = both;
    both();
    dialog(box, {
      title: "Room settings",
      parts: [theme.field("Name of the room", name), theme.field("Description", words), theme.field("Most members", members), theme.field("Messages kept", messages, "River keeps this many of the newest. Older ones disappear for everyone."), theme.field("Longest message", size, "In bytes: about one for each letter."), open && theme.field("Anyone can join", open, `No invite needed. ${OPEN} If you turn this off, newcomers and their messages are removed.`), listing].filter(Boolean),
      go: "Save",
      // (Only what was changed: another of the owner's devices may have set the rest.)
      submit: async () => {
        const now = { name: name.value.trim(), description: words.value.trim(), members: +members.value, messages: +messages.value, size: +size.value, ...(open ? { open: open.checked, listed: open.checked && listed.checked } : {}) };
        const some = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== (a[k] ?? "")));
        if (Object.keys(some).length) await source.set(some);
      },
    });
  }

  // WHAT THE BROWSER TELLS of a room (River's own three): said where it is chosen what each means here.
  async function notifies(box, owner, name) {
    const r = (await river.rooms()).find(x => x.owner === owner);
    const is = river.modeOf(r ?? {});
    const all = [["all", "All messages", "Your browser tells you of every message."], ["mentions", "Mentions and answers", "Your browser tells you when someone mentions or answers you. The bell counts every message."], ["none", "Muted", "Nothing from your browser, nothing in the bell, and no count."]]
      .map(([k, label, note]) => ({ k, input: h("input", { type: "radio", name: "river-notify", checked: k === is }), label, note }));
    dialog(box, {
      title: `Notifications from ${name}`,
      sub: "Private messages from its members always reach you.",
      parts: all.map(x => theme.setting(x.label, x.note, x.input)),
      go: "Save",
      submit: () => river.notify(owner, all.find(x => x.input.checked).k),
    });
  }

  // ONE's OWN PLACE in a room `r`: its identity copied, the room taken out, one's Craftworks name shown there. On the page of
  // rooms and in the open room (`you`) alike. `say(text)`, `failed(error)`: where they are said; `gone()`: once it is out.
  function yours(r, name, say, failed, gone = () => {}) {
    const save = h("button", { type: "button", className: "cw-btn", textContent: "Copy identity" });
    save.onclick = async () => {
      if (r.guest) return failed(new Error("You can take your identity elsewhere once a member of the room has accepted you."));
      if (!(await theme.ask(save, { text: "This text is your key to the room. Anyone who has it can write as you there. Copy it?", ok: "Copy" }))) return;
      await river.token(r.owner).then(t => theme.copy(t)).then(() => say(`Your identity in ${name} is copied. Paste it somewhere safe, or in River under Import identity.`), failed);
    };
    const out = h("button", { type: "button", className: "cw-btn danger", textContent: "Remove" });
    out.onclick = async () => {
      if (!(await theme.ask(out, { text: `Remove ${name} from Craftworks? Your key to it is deleted here. Unless you have it in River or saved, you lose your place in the room${r.mine ? ", and as its owner nobody else can run it" : ""}.`, ok: "Remove" }))) return;
      await river.remove(r.owner).then(() => (say(`${name} is removed.`), gone()), failed);
    };
    // THEIR NAME HERE, linked: off until chosen, and said for what it is — public.
    const on = h("input", { type: "checkbox", className: "cw-switch", checked: r.linked, disabled: !r.linked && !r.mine && !r.made });
    on.onchange = async () => {
      on.disabled = true;
      await river.link(r.owner, on.checked).then(() => say(on.checked ? `Craftworks users now see your Craftworks name in ${name}.` : `Your Craftworks name is no longer shown in ${name}.`), e => ((on.checked = !on.checked), failed(e)));
      on.disabled = false;
    };
    const link = r.private !== false ? null : h("label", { className: "link" }, on, h("span", {}, h("b", { textContent: "Show my Craftworks name in this room" }),
      h("small", { textContent: on.disabled
        ? "Your key to this room came with an invite, so whoever invited you has it too. It can't be linked to your account."
        : `This link is public: anyone can see that your account is in this room. Turned off, it is no longer shown, but copies of it may remain. People using River see only ${r.nick ?? "your nickname"}.` })));
    return { save, out, link };
  }

  // (`invite`: a room and a direct message in it that brought an invite, `room/message`: the dialog opens with it.)
  function show(box, { back, invite = "" }) {
    const said = h("p", { className: "said", role: "status", hidden: true });
    const say = (t, wrong = false) => ((said.textContent = t), (said.hidden = !t), said.classList.toggle("wrong", wrong));
    const failed = e => say(ctx.say(e), true);
    // ADD ONE: an invite, or the text River's own app gives for a room one is in ("Export identity").
    const text = h("textarea", { className: "key", rows: 5, spellcheck: false, autocomplete: "off" });
    const name = h("input", { type: "text", autocomplete: "off", maxLength: 50 });
    const named = theme.field("Your name in this room", name, "Everyone in the room sees it. It is not linked to your Craftworks account.");
    named.hidden = true;
    let looked = 0;
    text.oninput = async () => {
      const n = ++looked;
      const is = !!text.value.trim() && (await ctx.optional("river-page: an invite", river.kindOf(text.value), () => ""));
      if (n === looked) (named.hidden = !is), (go.textContent = is ? "Join the room" : "Add the room");
    };
    const go = h("button", { type: "submit", className: "cw-btn primary", textContent: "Add the room" });
    const dialog = h("dialog", { className: "river-add" });
    const form = theme.make({
      title: "Add a River room",
      sub: "Paste an invite, or the link of a room anyone can join. For a room you are in already, open it in River, choose Export identity, and paste that text.",
      parts: [theme.field("Invite, room link or identity", text, "Craftworks keeps your key to the room encrypted with your account."), named],
      go,
      cancel: () => dialog.close(),
      said: h("p", { className: "said", role: "alert", hidden: true }),
      submit: async () => {
        const wrong = form.querySelector(".said");
        wrong.hidden = true;
        go.disabled = true;
        try {
          const joins = await river.kindOf(text.value);
          const owner = await (joins === "invite" ? river.join(text.value, name.value) : joins ? river.visit(text.value, name.value) : river.add(text.value));
          dialog.close();
          if (joins) location.hash = hrefOf({ owner });
        } catch (e) {
          wrong.textContent = ctx.say(e);
          wrong.hidden = false;
        } finally {
          go.disabled = false;
        }
      },
    });
    dialog.append(form);
    // (Closed, the key does not stay in the page.)
    dialog.onclose = () => ((text.value = ""), (form.querySelector(".said").hidden = true), (named.hidden = true), (go.textContent = "Add the room"));
    // (No value given back: `false` from a handler stops the click, and with it the form.)
    dialog.onclick = e => void (e.target === dialog && dialog.close());
    const add = () => (dialog.showModal(), text.focus());

    const licence = h("details", {}, h("summary", { textContent: "About River's code" }), h("p", {}, "River rooms use River's own code, © the Freenet Project, under the LGPL-3.0 licence. Its source is at ", h("a", { href: "https://github.com/freenet/river", target: "_blank", rel: "noopener noreferrer", textContent: "github.com/freenet/river" }), ", and how it is built into Craftworks at ", h("a", { href: "https://github.com/craft-ec/craftworks/tree/main/river", target: "_blank", rel: "noopener noreferrer", textContent: "github.com/craft-ec/craftworks" }), "."), h("pre", {}));
    licence.ontoggle = async () => {
      const pre = licence.querySelector("pre");
      if (licence.open && !pre.textContent) pre.textContent = await river.licence();
    };
    const list = h("div", { className: "river-list" });
    const one = r => {
      const name = r.name ?? "A River room";
      const { save, out, link } = yours(r, name, say, failed);
      return h("article", { className: "river-room" },
        theme.face(name, r.owner, { size: 40, square: true }),
        h("div", { className: "what" },
          h("a", { href: hrefOf(r), textContent: name }),
          h("p", { textContent: [r.mine ? "You own it" : null, r.nick ? `You are ${r.nick}` : null].filter(Boolean).join(" · ") }),
          h("p", { textContent: facts(r) }),
          r.out ? h("p", { className: "bad", textContent: "You were removed from this room." }) : null,
          h("p", { textContent: r.copied ? "Your identity is with your account, and this device keeps a copy of the room." : "Your identity is with your account. The room is not copied on this device yet." })),
        h("div", { className: "acts" }, h("a", { className: "cw-btn primary", href: hrefOf(r), textContent: r.unread ? `Open (${r.unread} new)` : "Open" }), save, out),
        link);
    };
    box.replaceChildren(
      h("div", { className: "river" },
        h("div", { className: "up" }, h("a", { className: "cw-back", href: "#/chat", onclick: e => (e.preventDefault(), back()) }, theme.icon("back"), "Chat")),
        theme.head("River rooms", { sub: "River is Freenet's group chat. Rooms you add here are backed up with your account.", acts: [h("a", { className: "cw-btn", href: FIND }, theme.icon("search"), "Find public rooms"), h("button", { type: "button", className: "cw-btn", onclick: () => create(box) }, "Create a room"), h("button", { type: "button", className: "cw-btn primary", onclick: add }, theme.icon("plus"), "Add a River room")] }),
        said, list, licence, dialog),
    );
    const view = ctx.view(list, {
      read: () => river.rooms(),
      looks: { empty: "No River rooms yet. Find a public one, join one with an invite, or add one you are in and you no longer have to back it up by hand." },
      draw: rs => h("div", { className: "river-list" }, ...rs.map(one)),
    });
    const off = river.onChange(() => view.refresh());
    ctx.background("river-page: the rooms looked at", river.look());
    if (invite) ctx.background("river-page: an invite from a direct message", (async () => {
      const [id, message] = invite.split("/");
      const r = (await river.rooms()).find(x => x.owner.startsWith(id));
      const code = r && (await river.inviteIn(r.owner, `direct:${message}`));
      if (!code) return say("That invite is not in the room any more.", true);
      add();
      text.value = code;
      await text.oninput();
      name.value = r.nick ?? "";
      name.focus();
    })());
    return { close: () => (off(), view.stop()) };
  }
  // FINDING PUBLIC ROOMS: River's own list, narrowed by a word or a tag; each opened to be read first.
  function find(box) {
    const seek = h("input", { type: "search", placeholder: "Find a room by name or subject", ariaLabel: "Find a room by name or subject", autocomplete: "off", oninput: () => view.refresh() });
    const tags = h("div", { className: "river-find" });
    const list = h("div", { className: "river-list" });
    let tag = null, got = null;
    const one = (r, mine) => h("article", { className: "river-room" },
      theme.face(r.name, r.owner, { size: 40, square: true }),
      h("div", { className: "what" },
        h("a", { href: mine ? hrefOf(r) : `#/chat/river/see/${r.owner}`, textContent: r.name || "A River room" }),
        r.active ? h("p", { className: "active", textContent: r.active, title: "As Atlas last measured it, from the messages the room still keeps" }) : null,
        r.words ? h("p", { textContent: r.words, title: r.by ? `Written by ${r.by}` : "" }) : null,
        h("p", { textContent: [...r.tags.map(t => `#${t}`), r.live ? null : "may be unavailable"].filter(Boolean).join(" · ") })),
      h("div", { className: "acts" }, h("a", { className: `cw-btn${mine ? "" : " primary"}`, href: mine ? hrefOf(r) : `#/chat/river/see/${r.owner}`, textContent: mine ? "Open" : "Read it" })));
    const chips = () => {
      const n = new Map();
      for (const t of got.rooms.flatMap(r => r.tags)) n.set(t.toLowerCase(), (n.get(t.toLowerCase()) ?? 0) + 1);
      tags.replaceChildren(...[...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 12).map(([t]) => h("button", { type: "button", className: "cw-flat", ariaPressed: String(tag === t), textContent: `#${t}`, onclick: () => ((tag = tag === t ? null : t), view.refresh()) })));
    };
    const view = ctx.view(list, {
      read: async () => {
        got ??= await river.find();
        const here = new Set((await river.rooms()).map(r => r.owner));
        const q = seek.value.trim().toLowerCase();
        chips();
        // (A name found first, then a tag, then a word of what is said of it.)
        const rank = r => (!q || r.name.toLowerCase().includes(q) ? 3 : r.tags.some(t => t.toLowerCase().includes(q)) ? 2 : r.words.toLowerCase().includes(q) ? 1 : 0);
        return got.rooms.filter(r => rank(r) && (!tag || r.tags.some(t => t.toLowerCase() === tag))).sort((a, b) => rank(b) - rank(a)).map(r => ({ ...r, mine: here.has(r.owner) }));
      },
      looks: { empty: () => theme.state(got?.rooms.length ? "No room matches." : got?.hidden ? "None of the listed rooms is marked as fit for everyone." : "No public rooms are listed yet.") },
      draw: rs => h("div", { className: "river-list" }, ...rs.map(r => one(r, r.mine))),
    });
    box.replaceChildren(h("div", { className: "river" },
      h("div", {}, h("a", { className: "cw-back", href: "#/chat/river" }, theme.icon("back"), "River rooms")),
      theme.head("Public River rooms", { sub: "Listed and described by Atlas, Freenet's directory, the most active first. Read a room first, then join it if you like it. Have a room's link? Paste it under River rooms, Add a River room." }),
      h("div", { className: "river-find" }, seek), tags, list));
    return { close: () => view.stop() };
  }
  // NOT HERE, said; and drawn by itself once it is (`ready`: of the row the account has for it).
  function notHere(box, at, text, { id, back, people, open, ready = () => true }) {
    box.replaceChildren(h("div", { className: "empty" }, h("p", { textContent: text }), h("a", { className: "cw-btn", href: "#/chat/river", textContent: "River rooms" })));
    let closed = false, shown = null;
    const off = river.onChange(() => ctx.background("river-page: a room that was not here", (async () => {
      const now = (await river.rooms()).find(x => x.owner.startsWith(id));
      if (closed || !now || !ready(now)) return;
      close();
      if (!open()) return;
      closed = false;
      shown = await room(box, at, { back, people, open });
      if (closed) shown?.close();
    })()));
    const close = () => ((closed = true), off(), shown?.close());
    return { close };
  }
  // ONE ROOM, or the direct messages with one of its members.
  // (`open()`: whether this is still what is asked for, after a wait.)
  async function room(box, at, { back, people, open = () => true }) {
    // (`see/<owner>`: a public room looked at before it is joined.)
    const sees = at.startsWith("see/") && at.slice(4);
    const [id, member] = sees ? [sees] : at.split("/");
    box.replaceChildren(theme.loading(member ? "Loading messages…" : "Looking for the room…"));
    let late = null;
    let r = await river.known(id, { wait: sees ? 5000 : 60000 }).catch(e => ((late = e), null));
    if (!open()) return null;
    if (sees && !r) {
      const wrong = await river.peek(sees).then(() => null, e => e);
      if (!open()) return null;
      if (wrong) return box.replaceChildren(h("div", { className: "empty" }, h("p", { textContent: ctx.say(wrong) }), h("a", { className: "cw-btn", href: FIND, textContent: "Public rooms" }))), null;
      r = { owner: sees };
      back = () => (location.hash = FIND);
    }
    const none = (text, ready) => notHere(box, at, text, { id, back, people, open, ready });
    if (!r) return none(late ? ctx.say(late) : "This room is not among your River rooms.");
    const source = await (member ? river.direct(r.owner, member) : river.talk(r.owner));
    if (!source) return none("This room is not among your River rooms.");
    await ctx.optional("river-page: a room", source.settled, () => null);
    if (!open()) return source.close(), null;
    if (!source.found()) return source.close(), none("The room was not found on the network just now. Craftworks keeps looking.", now => now.state === "here");
    const alone = m => (location.hash = `${hrefOf(r)}/${m}`);
    const nameNow = () => source.about?.().name ?? r.name ?? "A River room";
    const name = source.about?.().name ?? r.name ?? "A River room";
    // (Not a member: nobody here to be written to privately yet.)
    const outside = () => !!source.peek || source.guest?.();
    const accept = p => async btn => {
      btn.disabled = true;
      await source.accept(p.id).catch(e => theme.ask(btn, { text: `Not accepted: ${ctx.say(e)}`, ok: "OK" }));
      btn.disabled = false;
    };
    const gone = p => async btn => {
      const key = !source.isPrivate() ? "" : source.mine() ? " The room gets a new key, so they can't read what is written from now on." : " They can still read new messages until the room's owner is online and its key changes.";
      if (!(await theme.ask(btn, { text: p.newcomer ? `Remove ${p.name} from ${nameNow()}? Their messages disappear.` : `Remove ${p.name} from ${nameNow()}? Whoever they invited is removed too. Their messages disappear, and they can't come back as the same member.${key}`, ok: "Remove" }))) return;
      btn.disabled = true;
      await source.out(p.id).catch(e => ((btn.disabled = false), theme.ask(btn, { text: `Not removed: ${ctx.say(e)}`, ok: "OK" })));
    };
    // A DEPUTY named, or no longer (River's own: who may remove whom the one who named them may).
    const deputy = p => async btn => {
      const whom = source.mine() ? "anyone but you" : "anyone you invited, and whoever they invited";
      if (!(await theme.ask(btn, { text: p.named ? `${p.name} is your deputy. Take that back? People they removed as your deputy can come back.` : `Make ${p.name} your deputy? They can then remove ${whom}.`, ok: p.named ? "Take back" : "Make deputy" }))) return;
      btn.disabled = true;
      await source.deputy(p.id, !p.named).catch(e => theme.ask(btn, { text: `Not changed: ${ctx.say(e)}`, ok: "OK" }));
      btn.disabled = false;
    };
    const rename = p => {
      const name = line(p.nick);
      dialog(box, { title: "Your name in this room", parts: [theme.field("Name", name, "Everyone in the room sees it.")], go: "Save", submit: () => source.rename(name.value) });
    };
    // ALL OF ONE's OWN here, from the open room: a phone has no list of members beside it.
    const you = async () => {
      const [now, me] = [(await river.rooms()).find(x => x.owner === r.owner), source.people().find(p => p.me)];
      if (!now) return;
      const said = h("p", { className: "said", role: "status" });
      const say = (t, wrong = false) => ((said.textContent = t), said.classList.toggle("fine", !wrong));
      const { save, out, link } = yours(now, nameNow(), say, e => say(ctx.say(e), true), () => (d.close(), (location.hash = "#/chat/river")));
      out.textContent = "Remove this room";
      const name = line(me?.nick ?? now.nick ?? "", 50);
      const d = dialog(box, {
        title: `You in ${nameNow()}`,
        parts: [theme.field("Your name in this room", name, "Everyone in the room sees it."), link && h("div", { className: "river-room" }, link), h("div", { className: "row" }, save, out), said].filter(Boolean),
        go: "Save",
        submit: async () => name.value.trim() !== (me?.nick ?? "") && (await source.rename(name.value)),
      });
    };
    // (Whose account is linked: their conversation in Craftworks, as from anywhere their name is shown.)
    const inCraftworks = p => btn => person.message(p.did).catch(e => theme.ask(btn, { text: ctx.say(e), ok: "OK" }));
    const mayName = p => !p.me && !p.owner && !p.newcomer && (p.named || source.mayName());
    const tool = (label, icon, run) => h("button", { type: "button", className: "cw-flat", title: label, ariaLabel: label, onclick: e => run(e.currentTarget) }, theme.icon(icon));
    // (A NAME THAT READS AS THE OWNER's OR A DEPUTY's, on somebody else.)
    const alike = p => {
      if (!p?.like) return null;
      const whose = p.like === "owner" ? "the owner's" : "a deputy's";
      const text = p.me ? `Your name here looks the same as ${whose}, so others see a warning beside it.` : p.owner || p.deputy ? `This is ${p.owner ? "the owner" : "a deputy"}, but the name looks the same as ${whose}.` : `This is not ${p.like === "owner" ? "the owner of this room" : "a deputy"}. The name only looks the same as ${whose}.`;
      return Object.assign(tool(text, "alert", btn => theme.ask(btn, { text, ok: "OK" })), { className: "cw-flat river-like" });
    };
    // ONE OF THEM, on asking: the card everybody has (`person`), with what can be done with them here.
    const doable = p => member || !p ? [] : p.me ? [{ label: "Change your name", leaves: true, run: () => rename(p) }] : [
      p.mayAccept && { label: "Accept as a member", run: accept(p) },
      !p.newcomer && !outside() && { label: p.did ? "Message in River" : "Message privately", leaves: true, run: () => alone(p.id) },
      mayName(p) && { label: p.named ? "No longer a deputy" : "Make a deputy", run: deputy(p) },
      p.mayRemove && { label: "Remove from the room", danger: true, run: gone(p) },
    ].filter(Boolean);
    const card = (id, at) => {
      const now = () => source.people().find(p => p.id === id);
      const p = now();
      return person.open(at, p?.did ?? null, { also: () => {
        const n = now();
        const is = !n ? "Not in the room any more." : n.me ? "This is you." : `${n.owner ? "Owner" : n.deputy ? "Deputy" : n.newcomer ? "New here, not accepted yet" : "Member"} of this River room. No Craftworks account is linked to them.`;
        return { name: n?.nick ?? source.nick(id), note: is, head: n?.did ? `${n.nick} in ${nameNow()}` : `In ${nameNow()}`, acts: doable(n) };
      } });
    };
    // THE MEMBERS, beside the room, in the list every app has.
    const ml = people && (await ctx.require("members-list"));
    const rows = ml?.list();
    if (rows) people.replaceChildren(rows.el);
    const list = () => rows?.fill(source.people().map(p => ({
      title: p.did ? `${p.nick} in River` : "", face: theme.face(p.name, p.did ?? p.id, { size: 28 }), name: h("span", { className: "n" }, ...(p.did ? theme.named(p.name) : [p.name])),
      words: `${p.nick} ${p.ref}`, you: p.me, role: p.owner ? "Owner" : p.deputy ? "Deputy" : p.newcomer ? "New" : "", mark: alike(p),
      acts: [!member && p.mayAccept && ml.act("Accept", accept(p), `Accept ${p.name} as a member`)], open: at => card(p.id, at),
    })));
    // (Beside the name on their messages too.)
    const mark = m => alike(source.people().find(p => p.id === m.by));
    if (member) {
      const title = h("span", {}, source.name(member), h("small", { textContent: ` · ${name} · River`, title: "Direct messages in a room of River, Freenet's group chat: only the two of you can read them" }));
      list();
      source.onChange(list);
      return roomUI.show(box, { id: `river:${r.owner}:${member}`, kind: "direct" }, title, { back: () => (location.hash = hrefOf(r)), source: Object.assign(source, { mark, card }) });
    }
    // (Let go for silence while the key changed: they come back by their own word, which the room sees.)
    const again = h("button", { type: "button", className: "cw-btn", textContent: "Come back in" });
    const away = h("p", { className: "river-away", hidden: true }, "The room let you go because you had not written for a while, and its key has changed since. ", again);
    again.onclick = async () => {
      again.disabled = true;
      await source.back().catch(e => away.append(` ${ctx.say(e)}`));
      again.disabled = false;
    };
    const fresh = h("p", { className: "river-away", hidden: true }, "You are new here. Your first message lets you in, and until a member accepts you, the room keeps only your newest two messages.");
    // (Read before it is joined.)
    const join = h("button", { type: "button", className: "cw-btn primary", textContent: "Join this room", onclick: () => {
      const nick = line("", 50);
      dialog(box, { title: `Join ${nameNow()}`, sub: "Your first message lets you in.", parts: [theme.field("Your name in this room", nick, "Everyone in the room sees it. It is not linked to your Craftworks account.")], go: "Join", submit: async () => (await river.visit(await river.addressOf(r.owner), nick.value), (location.hash = hrefOf(r))) });
      nick.focus();
    } });
    const looks = h("p", { className: "river-away see", hidden: !source.peek }, h("span"), join);
    const who = () => {
      list();
      away.hidden = !source.away();
      fresh.hidden = !source.guest();
      join.hidden = !source.about().open;
      looks.firstChild.textContent = join.hidden ? "You are reading this room. It takes only people with an invite: ask one of its members for one." : "You are reading this room without being in it.";
      for (const b of box.querySelectorAll(".for-members")) b.hidden = source.guest();
    };
    who();
    source.onChange(who);
    const title = h("span", {}, name, h("small", { textContent: r.private ? " · River, private" : " · River", title: r.private ? "A private room of River, Freenet's group chat: only its members can read it" : "A room of River, Freenet's group chat" }));
    // (On one of a member's messages, what can be done with them: a phone has no list of the members beside the room.)
    const more = m => {
      const p = source.people().find(p => p.id === m.by);
      return [...(p?.did && !p.me ? [{ label: "Message in Craftworks", run: inCraftworks(p) }] : []), ...doable(p)];
    };
    const shown = await roomUI.show(box, { id: `river:${r.owner}`, kind: "group" }, title, { back, source: Object.assign(source, { more, mark, card }) });
    const head = box.querySelector(".cw-room > h2");
    // WHAT THE ROOM IS ABOUT, under its name: two lines of it, the rest on asking.
    const words = h("div", { className: "words" });
    const whole = h("button", { type: "button", className: "river-more", onclick: () => (about.classList.toggle("whole"), fits()) });
    const about = h("div", { className: "river-about", hidden: true }, words, whole);
    const fits = () => {
      const open = about.classList.contains("whole");
      whole.textContent = open ? "Less" : "More";
      whole.hidden = !open && words.scrollHeight <= words.clientHeight + 1;
    };
    new ResizeObserver(fits).observe(words);
    let told = "";
    const named = () => {
      const a = source.about(), text = a.description?.trim() ?? "";
      if (a.name) title.firstChild.textContent = a.name;
      if (text === told) return;
      told = text;
      about.hidden = !text;
      words.replaceChildren(markdown.render(text, []));
      fits();
    };
    head.after(about, away, fresh, looks);
    named();
    source.onChange(named);
    if (source.peek) return shown;
    const act = (label, icon, run) => h("button", { type: "button", className: "cw-flat", title: label, ariaLabel: label, onclick: e => Promise.resolve(run()).catch(x => theme.ask(e.target, { text: ctx.say(x), ok: "OK" })) }, theme.icon(icon));
    const acts = h("span", { className: "acts" }, Object.assign(act("Invite someone", "plus", async () => invites(box, (await river.rooms()).find(x => x.owner === r.owner) ?? r, nameNow())), { className: "cw-flat for-members", hidden: source.guest() }), act("You in this room", "person", you), act("Notifications", "bell", () => notifies(box, r.owner, nameNow())), source.mine() ? act("Room settings", "settings", () => settings(box, source)) : null);
    head.prepend(acts);
    return shown;
  }
  return { show, find, room };
}
