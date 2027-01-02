// SEND PANEL, a component: "Send in a message", from an item's Share menu (`actions`) — the item put in a Chat message to one
// person, a conversation, or a channel of a space, with a few words where wanted. The message holds the item by its reference
// (`![title](item:REF)`): it shows there as its card or its player, read as each reader may.
// WHO COULD NOT OPEN IT is said before anything is sent. Nobody is let in unless this person presses the button that says so:
// offered only for what they alone (or people they chose) can see, to a person or a conversation (`share`: as a viewer).
//
//   const panel = await ctx.require("send-panel");
//   await panel.open(ref)     // once it is closed: whether it was sent
// (The PAGE's own, for an app in its frame too — `apphost`'s HOST: the app is told only whether it was sent, never to whom.)
const STYLE = `@layer components {
    .cw-send { width: min(440px, calc(100vw - 24px)); box-sizing: border-box; }
    .cw-send > form { display: grid; gap: var(--cw-space-3); min-width: 0; }
    .cw-send header { display: flex; align-items: center; gap: var(--cw-space-2); }
    .cw-send header b { flex: 1; min-width: 0; font-size: 1.0625rem; }
    .cw-send p { margin: 0; overflow-wrap: anywhere; }
    .cw-send .what, .cw-send .hint { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-send .list { max-height: min(320px, 40vh); overflow-y: auto; }
    .cw-send h4 { margin: var(--cw-space-2) 0 2px; color: var(--cw-muted); font-size: var(--cw-text-xs); font-weight: 600; }
    .cw-send .to { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 4px 6px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: var(--cw-radius-sm); }
    .cw-send .to:hover { background: var(--cw-hover); }
    .cw-send .to span:last-child { min-width: 0; overflow-wrap: anywhere; }
    .cw-send .chosen { display: flex; align-items: center; gap: 10px; background: var(--cw-accent-soft); border-radius: var(--cw-radius-sm); padding: 6px 6px 6px 10px; }
    .cw-send .chosen b { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .cw-send textarea { min-height: 64px; resize: vertical; }
    .cw-send .warn { border-left: 3px solid var(--cw-danger); padding-left: var(--cw-space-3); font-size: var(--cw-text-sm); }
    .cw-send .said { color: var(--cw-danger); font-size: var(--cw-text-sm); }
    .cw-send .said:empty { display: none; }
    .cw-send .row { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--cw-space-2); }
}`;
const DID = /^did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64}$/;
// (A name in a sentence, without its code: the one chosen stands above it whole.)
const bare = name => String(name).replace(/(.)#[0-9A-Za-z]{6}$/, "$1");
const settledRoles = async (ctx, sp) => {
  const r = await (await ctx.require("roles")).of.strict(sp);
  await r.settled;
  return r;
};

// ─── WHERE IT CAN GO: { type: "talk" | "person" | "space", name, face, sp?, did? } ───
function placesOf(ctx, { face, need }) {
  async function talks() {
    const [conversation, directory] = await need("conversation", "directory");
    return Promise.all((await conversation.list()).map(async sp => {
      const did = sp.kind === "direct" ? sp.with : null;
      return { type: did ? "person" : "talk", sp, did, name: did ? await directory.name(did) : sp.name, face: () => (did ? directory.faceEl(did, 30) : face(sp.name, sp.id, { size: 30, square: true })) };
    }));
  }
  async function peopleLike(q, had) {
    const [person, directory] = await need("person", "directory");
    const known = new Set(had.map(t => t.did).filter(Boolean));
    return (await person.mentionable(q, { wide: true })).filter(p => !known.has(p.did)).map(p => personEntry(directory, p.did, p.shown));
  }
  const personEntry = (directory, did, name) => ({ type: "person", did, name, face: () => directory.faceEl(did, 30) });
  // (Only spaces with Chat on: elsewhere there is nowhere for it to go.)
  async function spaces() {
    const space = await ctx.require("space");
    const all = (await space.mine.strict()).filter(s => s.kind === "server" && !space.isGroup(s));
    const on = await Promise.all(all.map(s => ctx.optional("send-panel: a space's apps", settledRoles(ctx, s).then(r => !r.left && r.apps().includes("chat")), () => false)));
    return all.filter((_, i) => on[i]).map(sp => ({ type: "space", sp, name: space.shown(sp), face: () => face(sp.name, sp.id, { size: 30, square: true }) }));
  }
  // A SPACE's CHANNELS this person reads: each the container its messages are in (a restricted one's: its group's).
  async function channelsOf(server) {
    const [conversation, space] = await need("conversation", "space");
    const chs = await conversation.channels(server);
    await chs.settled;
    const mine = await space.mine.strict();
    return chs.list().flatMap(c => {
      const cid = c.id.split("/").pop();
      const g = c.item?.meta?.group;
      const group = g && mine.find(s => s.id === g);
      if (g && !group) return [];
      return [{ name: c.name, into: group ? space.channel(group, cid, c.name) : c, readers: group ?? server, href: `#/s/${server.id}/chat/${cid}` }];
    });
  }
  return { talks, peopleLike, personEntry, spaces, channelsOf };
}

// ─── WHO OF THEM COULD NOT OPEN IT: null (all can), else { why, let } — `let`: who this person may let in, if they choose ───
function shuttingOut(ctx, need) {
  async function readersOf(to) {
    if (to.type === "person") return [to.did];
    const r = await settledRoles(ctx, to.channel?.readers ?? to.sp);
    return r.roster();
  }
  async function shutOut(ref, to) {
    const [items, space, kinds, share] = await need("items", "space", "kinds", "share");
    const it = await items.get.strict(ref);
    if (!it) throw new Error("It is not here any more.");
    const at = await items.placeOf(it);
    if (at.public && !at.level) return null;
    const me = await space.me.strict();
    const may = new Set([me, ...(at.place ? (await settledRoles(ctx, at.place)).roster() : [])]);
    const out = (await readersOf(to)).filter(d => !may.has(d));
    if (!out.length) return null;
    const what = (kinds.of(it.kind)?.label ?? "item").toLowerCase();
    const alone = may.size === 1 && (!at.home || !!at.group); // (a space with one member yet is still its members')
    const seen = at.level ? `Only people with its level can open this ${what}` : alone ? `Only you can see this ${what}` : at.home && !at.group ? `Only members of ${space.shown(at.home)} can see this ${what}` : `Only some people can see this ${what}`;
    const them = to.type === "person" ? `${bare(to.name)} couldn't open it.` : `${out.length === 1 ? "one person" : `${out.length} people`} in ${bare(to.name)} couldn't open it.`;
    // (A space's or friends' item is moved by letting one person in, and theirs lose it: never offered here.)
    const owner = !at.group || (await share.people(ref))?.find(p => p.role === "owner")?.did === me;
    const lets = it.by === me && !at.level && at.audience === "private" && owner && to.type !== "space";
    const how = lets ? "" : it.by === me ? " To send it to them, change who sees it first." : " Only the person who posted it can change that.";
    return { why: `${seen}: ${them}${how}`, let: lets ? out : null };
  }
  return shutOut;
}

// ─── SENT: a message in that room, the item under the words ───
function sending(ctx, need) {
  async function send(ref, to, words) {
    const [items, conversation] = await need("items", "conversation");
    const it = await items.get.strict(ref);
    if (!it) throw new Error("It is not here any more.");
    const into = to.channel?.into ?? to.sp ?? (await conversation.direct(to.did));
    const room = await items.room(into);
    if (!room.mayPost()) await room.settled;
    if (!room.mayPost()) throw new Error("You can't post there.");
    const title = String(it.title || it.kind).replace(/[\[\]\n]/g, " ");
    await room.post("message", [words.trim(), `![${title}](item:${ref})`].filter(Boolean).join("\n\n"));
    ctx.background("send-panel: counted", items.signal(ref, "share", true));
    return to.channel?.href ?? `#/chat/${into.id}`;
  }
  return send;
}

// ─── CHOOSING: a search over the three lists, each drawn as it comes ───
function chooser(ctx, { h, need }, { talks, spaces, peopleLike, personEntry }, onPick, fail) {
  const input = h("input", { type: "search", className: "field", placeholder: "A person, a conversation or a space", ariaLabel: "Send to", autocomplete: "off" });
  input.dataset.noDraft = "";
  const list = h("div", { className: "list" });
  const line = t => h("button", { type: "button", className: "to", onclick: () => onPick(t) }, t.face(), h("span", { textContent: t.name }));
  let asked = 0;
  const talksNow = () => ctx.optional("send-panel: conversations", talks(), () => []);
  let hadOr = talksNow();
  const placesOr = ctx.optional("send-panel: spaces", spaces(), () => []);
  // (Someone's name not known yet: drawn again once it is.)
  const late = async l => {
    const directory = await ctx.require("directory");
    for (const t of l) if (t.did && t.name.startsWith("#")) directory.onName(t.did, () => list.isConnected && ((hadOr = talksNow()), ctx.background("send-panel: list", draw())));
  };
  async function draw() {
    const n = ++asked;
    const q = input.value.trim().toLowerCase();
    const parts = { Conversations: [], People: [], Spaces: [] };
    let waiting = 3;
    const show = () => {
      if (n !== asked) return;
      const some = Object.entries(parts).filter(([, l]) => l.length);
      const none = q ? "Nobody and nothing by that name. For someone else, paste their full id and press Enter." : "People you follow, talk to or share a space with show here.";
      list.replaceChildren(...some.flatMap(([t, l]) => [h("h4", { textContent: t }), ...l.map(line)]), some.length ? "" : h("p", { className: "hint", textContent: waiting ? "Looking in your conversations, people and spaces…" : none }));
    };
    const put = async (part, got) => {
      const l = await got;
      parts[part] = l.filter(t => t.name?.toLowerCase().includes(q)).slice(0, 8);
      waiting -= 1;
      show();
    };
    show();
    await Promise.all([put("Conversations", hadOr), put("People", hadOr.then(l => peopleLike(q, l))), put("Spaces", placesOr)]);
  }
  // (A whole id, or name#abc123, and Enter: that person; else the first in the list.)
  async function enter() {
    const t = input.value.trim();
    if (!DID.test(t) && !t.includes("#")) return list.querySelector(".to")?.click();
    const [conversation, directory] = await need("conversation", "directory");
    const did = await conversation.person.strict(t);
    onPick(personEntry(directory, did, await directory.name(did)));
  }
  let soon = null;
  input.oninput = () => (clearTimeout(soon), (soon = setTimeout(() => ctx.background("send-panel: list", draw()), 120)));
  input.onkeydown = e => e.key === "Enter" && (e.preventDefault(), enter().catch(fail));
  ctx.background("send-panel: list", draw());
  ctx.background("send-panel: names", hadOr.then(late));
  return { el: h("div", {}, input, list), focus: () => input.focus() };
}

// WHOSE NAME IT IS, on `el`; not known yet, said again once it is.
function showing(ctx, to, el, text) {
  el.textContent = text(to.name);
  if (to.did && to.name.startsWith("#"))
    ctx.background("send-panel: a name", ctx.require("directory").then(d => d.onName(to.did, () => ctx.background("send-panel: a name", d.name(to.did).then(n => (el.textContent = text((to.name = n))))))));
  return el;
}

// THE ONE CHOSEN, with what is said about it: its channel (a space's), who could not open it, the words, and Send.
async function chosen(our, ref, to, { back, sent, fail }) {
  const { ctx, h, icon, shutOut, send } = our;
  const warn = h("p", { className: "warn", hidden: true, role: "status" });
  const words = h("textarea", { className: "field", placeholder: "Add a few words (if you want)", ariaLabel: "Your message", maxLength: 4000 });
  const go = h("button", { type: "submit", className: "cw-btn primary", textContent: "Send", disabled: true });
  let shut = null, asked = 0;
  const check = async () => {
    const n = ++asked;
    go.disabled = true;
    go.textContent = "Checking who could open it…";
    warn.hidden = true;
    const got = await shutOut(ref, to);
    if (n !== asked) return;
    shut = got;
    warn.hidden = !shut;
    warn.textContent = shut?.why ?? "";
    go.textContent = !shut ? "Send" : !shut.let ? "Send anyway" : to.type === "person" ? `Let ${bare(to.name)} see it, and send` : "Let them see it, and send";
    go.className = shut && !shut.let ? "cw-btn" : "cw-btn primary";
    go.disabled = false;
  };
  const run = async () => {
    go.disabled = words.disabled = true;
    go.textContent = "Sending…";
    try {
      if (shut?.let) {
        const share = await ctx.require("share");
        const now = await share.with(ref, shut.let.map(did => ({ did, role: "viewer" })));
        share.follow(ref, now);
        ref = now;
        shut = null; // (let in already: a send tried again only sends)
      }
      sent(await send(ref, to, words.value), to);
    } catch (e) {
      go.disabled = words.disabled = false;
      go.textContent = "Try again";
      fail(e);
    }
  };
  const where = to.type === "space" ? await channelPick(our, to, () => check().catch(fail)) : null;
  if (!where || to.channel) check().catch(fail);
  const who = h("div", { className: "chosen" }, to.face(), showing(ctx, to, h("b"), n => n), h("button", { type: "button", className: "cw-btn icon", title: "Choose someone else", ariaLabel: "Choose someone else", onclick: back }, icon("close")));
  return { run, words, els: [who, where, warn, words, h("div", { className: "row" }, go)] };
}
async function channelPick({ h, places }, to, changed) {
  const all = await places.channelsOf(to.sp);
  if (!all.length) return h("p", { className: "hint", textContent: "No channels of this space are here yet." });
  to.channel = all[0];
  const pick = h("select", { className: "field", ariaLabel: "Channel", onchange: () => ((to.channel = all[pick.selectedIndex]), changed()) }, ...all.map(c => h("option", { textContent: `# ${c.name}` })));
  return pick;
}

export async function start(ctx) {
  const { h, icon, face } = await ctx.require("theme");
  document.head.append(h("style", { textContent: STYLE }));
  const need = (...names) => Promise.all(names.map(n => ctx.require(n)));
  const places = placesOf(ctx, { face, need });
  const our = { ctx, h, icon, need, places, shutOut: shuttingOut(ctx, need), send: sending(ctx, need) };

  async function open(ref) {
    const it = await (await ctx.require("items")).get.strict(ref);
    if (!it) throw new Error("It is not here any more.");
    let done = false, now = null;
    const said = h("p", { className: "said", role: "alert" });
    const fail = e => (said.textContent = ctx.say(e));
    const body = h("div", { style: "display:contents" });
    const close = h("button", { type: "button", className: "cw-btn icon", title: "Close", ariaLabel: "Close", onclick: () => d.close() }, icon("close"));
    const form = h("form", { onsubmit: e => (e.preventDefault(), now?.run()) }, h("header", {}, h("b", { textContent: "Send in a message" }), close), h("p", { className: "what", textContent: it.title || "Untitled" }), body, said);
    const d = h("dialog", { className: "cw-send", ariaLabel: "Send in a message" }, form);
    const sent = (href, to) => {
      done = true;
      now = null;
      body.replaceChildren(showing(ctx, to, h("p", { role: "status" }), n => `Sent to ${bare(n)}${to.channel ? `, #${to.channel.name}` : ""}.`), h("div", { className: "row" }, h("button", { type: "button", className: "cw-btn", textContent: "Open the conversation", onclick: () => (d.close(), (location.hash = href)) }), h("button", { type: "button", className: "cw-btn primary", textContent: "Done", onclick: () => d.close() })));
    };
    const choose = () => {
      now = null;
      said.textContent = "";
      const c = chooser(ctx, our, places, to => ctx.background("send-panel: chosen", pick(to).catch(fail)), fail);
      body.replaceChildren(c.el);
      c.focus();
    };
    const pick = async to => {
      said.textContent = "";
      body.replaceChildren(h("p", { className: "hint", textContent: "Opening your conversations…" }));
      now = await chosen(our, ref, { ...to }, { back: choose, sent, fail });
      body.replaceChildren(...now.els.filter(Boolean));
      now.words.focus();
    };
    d.addEventListener("click", e => e.target === d && d.close());
    document.body.append(d);
    d.showModal();
    choose();
    await new Promise(ok => d.addEventListener("close", ok, { once: true }));
    d.remove();
    return done;
  }
  return { open };
}
