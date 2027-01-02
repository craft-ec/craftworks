// MODERATION, a page for moderators (`moderators` says who): what people reported, and what was decided. `#/moderation`: to
// decide · `/decided` · `/moderators` · `/item/<ref>` one of them. Everything it shows and does is `moderation-desk`'s and
// `moderators`'. (A person's own hides, flags and lists: Settings, Moderation.) UI only.
const SOON = 1000;
const ACT = { hide: "Hidden for everyone", dismiss: "Left as it is", open: "Shown again" };
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
const STYLE = `@layer apps {
    .mdp { display: grid; grid-template-columns: 340px minmax(0, 1fr); min-height: 0; overflow: hidden; }
    .mdp .l { display: grid; grid-template-rows: auto minmax(0, 1fr); min-height: 0; min-width: 0; border-right: 1px solid var(--cw-line); }
    .mdp .top { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-3); }
    .mdp .chips { display: flex; flex-wrap: wrap; gap: 6px; } .mdp .chips button { white-space: nowrap; } .mdp .chips button[aria-pressed=true] { background: var(--cw-accent-soft); border-color: transparent; }
    .mdp .list { overflow-y: auto; padding: 0 var(--cw-space-2) var(--cw-space-2); }
    .mdp .list a { display: grid; gap: 2px; padding: 10px var(--cw-space-3); border-radius: var(--cw-radius-sm); color: inherit; text-decoration: none; }
    .mdp .list a:hover { background: var(--cw-hover); } .mdp .list a[aria-current=true] { background: var(--cw-accent-soft); }
    .mdp .list b { font-weight: 600; overflow-wrap: anywhere; }
    .mdp .s { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; overflow-wrap: anywhere; } .mdp .list .s { display: flex; justify-content: space-between; gap: var(--cw-space-3); }
    .mdp .read { overflow-y: auto; min-width: 0; padding: var(--cw-space-4) var(--cw-space-5) var(--cw-space-5); }
    .mdp .item { max-width: 760px; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); }
    .mdp h1 { margin: 0 0 2px; overflow-wrap: anywhere; } .mdp h2 { margin: 0; font-size: var(--cw-text-lg); }
    .mdp .closed { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-3); padding: var(--cw-space-3) var(--cw-space-4); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); }
    .mdp .closed > .cw-i { font-size: 24px; color: var(--cw-muted); } .mdp .closed > div { flex: 1 1 180px; min-width: 0; } .mdp .closed b { overflow-wrap: anywhere; }
    .mdp .why { border-top: 1px solid var(--cw-line); padding: var(--cw-space-3) 0 0; display: grid; gap: 2px; } .mdp .why p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .mdp form { display: grid; gap: var(--cw-space-3); } .mdp form label { display: grid; gap: 5px; font-weight: 600; font-size: var(--cw-text-sm); justify-items: start; }
    .mdp form :is(textarea, select) { box-sizing: border-box; padding: 9px 11px; font-weight: 400; font-size: .9375rem; } .mdp form textarea { width: 100%; min-height: 64px; resize: vertical; }
    .mdp .row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2); } .mdp .bad { color: var(--cw-danger); }
    .mdp .stands { padding: var(--cw-space-3) var(--cw-space-4); background: var(--cw-accent-soft); border-radius: var(--cw-radius-sm); } .mdp .stands p { margin: 2px 0 0; }
    .mdp .up { display: none; }
    .mdm { padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); display: grid; gap: var(--cw-space-4); max-width: 720px; align-content: start; }
    .mdm ul { list-style: none; margin: 0; padding: 0; } .mdm li { display: flex; align-items: center; gap: var(--cw-space-3); padding: 10px 0; border-bottom: 1px solid var(--cw-line); } .mdm li > span { flex: 1; min-width: 0; display: grid; overflow-wrap: anywhere; } .mdm .s { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
    .mdm form { display: grid; gap: var(--cw-space-2); justify-items: start; } .mdm form > .cw-pick { width: min(420px, 100%); } .mdm .bad { color: var(--cw-danger); margin: 0; }
    @media (max-width: 760px) { .mdp { grid-template-columns: minmax(0, 1fr); } .mdp .l { border: 0; } .mdp.reading .l { display: none; } .mdp:not(.reading) .read { display: none; } .mdp .read { padding: var(--cw-space-2) var(--cw-gutter) var(--cw-space-5); } .mdp .up { display: block; margin-bottom: var(--cw-space-2); } .mdp form :is(textarea, select) { font-size: 1rem; } }
  }`;
export async function mount(ctx, el) {
  const [theme, mods, { within }] = await Promise.all(["theme", "moderators", "node"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const sub = String(ctx.sub ?? "");
  const open = sub.startsWith("item/") ? decodeURIComponent(sub.slice(5)) : null;
  const style = h("style", { textContent: STYLE });
  const plain = (...kids) => el.replaceChildren(style, h("div", { className: "mdm" }, ...kids));
  plain(theme.head("Moderation"), theme.loading("Opening your account on your node…"));
  await mods.soon(true);
  if (!(await mods.am())) {
    const no = theme.state("Only moderators open this page. To hide or flag something for yourself, use its ⋯ menu.", { icon: "shield", act: h("a", { className: "cw-btn", href: "#/reports", textContent: "Your reports" }) });
    plain(theme.head("Moderation"), no);
    // (NAMED WHILE IT SAYS SO: it opens by itself. 01-02, on two versions of Freenet: the list came a second after the page had read it.)
    let again = false;
    const look = async () => {
      if (again || !no.isConnected || !(await mods.am()) || again || !no.isConnected) return;
      again = true;
      await mount(ctx, el);
    };
    return void mods.onChange(() => ctx.background("moderation: named meanwhile", look()));
  }
  const [desk, where, items, directory, kinds] = await Promise.all(["moderation-desk", "where", "items", "directory", "kinds"].map(n => ctx.require(n)));
  const why = id => mods.WHY[id]?.name ?? "No reason given";
  const people = x => (x.n ? many(x.n, "person", "people") : "its uploader");

  // WHAT WAS DECIDED, reported or not (a report older than this page reads is gone from the desk, never the decision).
  const everything = async () => {
    const all = await desk.all();
    const had = new Set(all.map(x => x.ref));
    return [...all, ...mods.all().filter(d => !had.has(d.ref)).map(d => ({ ref: d.ref, title: null, kind: d.kind, by: d.author, reports: [], looks: [], n: 0, first: d.at, at: d.at, decision: d, open: false }))];
  };
  const menu = async (tab, n = null) => where.menu([
    { label: n ? `To decide (${n})` : "To decide", icon: "inbox", href: "#/moderation", on: tab === "open" },
    { label: "Decided", icon: "check", href: "#/moderation/decided", on: tab === "decided" },
    { label: "Moderators", icon: "people", href: "#/moderation/moderators", on: tab === "moderators" },
  ], "/moderation");
  const redraw = v => desk.onChange(() => el.isConnected && v.refresh());
  if (sub === "moderators") return moderators(ctx, { h, theme, mods, desk, directory, plain, menu });

  // THE ITEMS, one list for both (the one open says which).
  let tab = sub === "decided" ? "decided" : "open";
  let only = null;
  el.classList.add("cw-fill");
  const chips = h("div", { className: "chips" });
  const title = h("div", {}, theme.head("Moderation"));
  const list = h("nav", { className: "list", ariaLabel: "Reported items" });
  const read = h("article", { className: "read" });
  el.replaceChildren(style, h("div", { className: `mdp${open ? " reading" : ""}` }, h("div", { className: "l" }, h("div", { className: "top" }, title, chips), list), read));
  // (The item's own name where it is here; else what its reporter's page called it.)
  const named = new Map();
  const itemOf = ref => ctx.cache(named, ref, () => items.outsideOf(ref).then(outside => items.get.strict(ref, { outside }).then(it => (it ? { it, outside } : Promise.reject(new Error("not here yet"))))), () => null);
  const nameOf = async x => (await within(itemOf(x.ref), SOON, null))?.it?.title || x.title || (kinds.of(x.kind)?.label ?? "An item");
  const mainWhy = x => {
    const n = new Map();
    for (const r of x.reports) n.set(r.why, (n.get(r.why) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? x.decision?.why ?? null;
  };
  let onList = [];
  const lookedAt = () => el.isConnected && document.visibilityState === "visible" && ctx.background("moderation: looked at", desk.looked(onList.filter(x => x.open && (list.offsetParent || x.ref === open))));
  const listView = ctx.view(list, {
    read: async () => {
      const all = await everything();
      if (open) tab = all.find(x => x.ref === open)?.open === false ? "decided" : "open";
      const these = all.filter(x => x.open === (tab === "open")).sort((a, b) => (tab === "open" ? 0 : b.decision.at - a.decision.at));
      const rows = these.filter(x => !only || (tab === "open" ? x.reports.some(r => r.why === only) : x.decision.why === only)).slice(0, 200);
      return { n: all.filter(x => x.open).length, rows, names: await Promise.all(rows.map(nameOf)) };
    },
    empty: () => false,
    draw: ({ n, rows, names }) => {
      onList = rows;
      setTimeout(lookedAt); // (once it is on the page)
      ctx.background("moderation: the menu", menu(tab, n));
      chips.replaceChildren(...[[null, "All"], ...Object.entries(mods.WHY).map(([k, w]) => [k, w.short])].map(([k, textContent]) => h("button", { type: "button", className: "cw-btn", textContent, ariaPressed: String(only === k), onclick: () => ((only = k), listView.refresh()) })));
      if (!rows.length) return theme.state(tab === "open" ? "Nothing is waiting for you." : "Nothing decided yet.");
      return h("div", {}, ...rows.map((x, i) => h("a", { href: `#/moderation/item/${encodeURIComponent(x.ref)}`, ariaCurrent: String(x.ref === open) },
        h("b", { textContent: names[i] }),
        h("span", { className: "s" }, h("span", { textContent: x.open && x.looks.length && x.decision ? "Another look asked for" : x.open ? why(mainWhy(x)) : ACT[x.decision.act] }), h("span", { textContent: x.open && x.n ? people(x) : "" })),
        h("span", { className: "s" }, h("span", {}, ...(x.open ? ["First reported "] : ["By ", directory.nameEl(x.decision.by), " · "]), theme.time(x.open ? x.first : x.decision.at))))));
    },
    looks: { loading: "Loading what people reported…" },
  });
  redraw(listView);
  if (!open) return void read.replaceChildren(theme.state("Choose an item to read what people said about it."));

  oneItem(ctx, read, { h, icon, theme, mods, kinds, directory, open, everything, itemOf, mainWhy, why, redraw, within, back: () => tab, again: () => listView.refresh() });
}

// ONE ITEM. (Its form stays while it is typed in.)
function oneItem(ctx, read, c) {
  const { h, icon, theme, mods, kinds, directory, open, everything, itemOf, why, redraw, within } = c;
  const typing = { on: false };
  let inside = null; // the item itself, once opened: kept while the rest is drawn again
  const one = ctx.view(read, {
    hold: () => typing.on,
    read: async () => ({ x: (await everything()).find(x => x.ref === open) ?? null, at: await within(itemOf(open), 8000, null) }),
    empty: d => !d.x,
    draw: ({ x, at }) => about(x, at),
    looks: { empty: () => theme.state("Nobody reported that item, or the reports have not arrived here yet."), loading: "Reading the reports about it…" },
  });
  redraw(one);
  function about(x, at) {
    const it = at?.it ?? null;
    const name = it?.title || x.title || kinds.of(x.kind)?.label || "An item";
    const holder = h("div", {}, inside ?? "");
    const openIt = h("button", { type: "button", className: "cw-btn", textContent: "Open it", hidden: !!inside, onclick: async () => {
      openIt.disabled = true;
      try {
        inside = await (await ctx.require("item-page")).show(x.ref, { item: it, outside: at.outside, shown: true, discover: true });
        (holder.replaceChildren(inside), (openIt.hidden = true));
      } catch (e) {
        (openIt.disabled = false), holder.replaceChildren(h("p", { className: "bad", textContent: ctx.say(e) }));
      }
    } });
    return h("div", { className: "item" },
      h("div", {}, h("div", { className: "up" }, h("a", { className: "cw-back", href: c.back() === "open" ? "#/moderation" : "#/moderation/decided" }, icon("back"), c.back() === "open" ? "To decide" : "Decided")),
        h("h1", { textContent: name }),
        h("p", { className: "s" }, `${kinds.of(it?.kind ?? x.kind)?.label ?? "Item"} by `, it?.by || x.by ? directory.nameEl(it?.by ?? x.by) : "someone", it ? " · public since " : "", it ? theme.time(it.at, theme.at) : "")),
      it ? h("div", { className: "closed" }, icon("hide"), h("div", {}, h("b", { textContent: name }), h("p", { className: "s", textContent: inside ? "Opened below" : "Kept closed until you open it" })), openIt) : h("p", { className: "s", textContent: "The item itself is not here: its uploader deleted it, or it has not arrived yet." }),
      holder,
      x.decision ? stands(x.decision) : null,
      x.looks.length ? h("section", { className: "item" }, h("h2", { textContent: "Another look asked for" }), ...x.looks.map(said)) : null,
      x.reports.length ? h("section", { className: "item" }, h("h2", { textContent: `${many(x.n, "person", "people")} reported it` }), ...Object.keys(mods.WHY).map(k => [k, x.reports.filter(r => r.why === k)]).filter(([, rs]) => rs.length).map(([k, rs]) => h("div", { className: "why" },
        h("span", {}, h("b", { textContent: why(k) }), h("span", { className: "s", textContent: ` · ${many(new Set(rs.map(r => r.r ?? r.id)).size, "person", "people")}` })),
        ...(rs.some(r => r.text) ? rs.filter(r => r.text).map(r => h("p", { className: "s", textContent: `“${r.text}”` })) : [h("p", { className: "s", textContent: "No words were added." })])))) : null,
      deciding(ctx, x, it, { ...c, typing, again: () => (one.refresh(), c.again()) }));
  }
  const said = r => h("div", { className: "why" }, h("p", { textContent: r.text ? `“${r.text}”` : "No words were added." }), h("span", { className: "s" }, theme.time(r.at, theme.at)));
  const stands = d => h("div", { className: "stands" }, h("b", { textContent: ACT[d.act] }), h("p", { className: "s" }, "Decided by ", directory.nameEl(d.by), " · ", theme.time(d.at, theme.at), d.act === "hide" ? ` · ${why(d.why)}` : ""), d.say ? h("p", { textContent: `“${d.say}”` }) : null);
}

// THE DECISION.
function deciding(ctx, x, it, { h, mods, mainWhy, typing, again }) {
  const status = h("p", { className: "s", role: "status", textContent: "Signed with your name and the date. You can undo it in Decided." });
  const d = x.decision;
  const hiddenNow = d?.act === "hide";
  const reason = h("select", { onchange: () => (typing.on = true) }, ...Object.entries(mods.WHY).map(([k, w]) => h("option", { value: k, textContent: w.name })));
  reason.value = (hiddenNow ? d.why : null) ?? mainWhy(x) ?? "hate";
  const say = h("textarea", { maxLength: 500, value: hiddenNow ? d.say : "", oninput: () => (typing.on = true) });
  const act = (textContent, a, primary = false) => h("button", { type: "button", className: `cw-btn${primary ? " primary" : ""}`, textContent, onclick: async () => {
    for (const b of form.querySelectorAll("button")) b.disabled = true;
    (status.className = "s"), (status.textContent = "Signing your decision and sending it to your node…");
    try {
      await mods.decide(x.ref, a, { why: a === "hide" ? reason.value : null, say: a === "hide" ? say.value : "", author: it?.by ?? d?.author ?? null, kind: it?.kind ?? d?.kind ?? x.kind ?? null });
      typing.on = false;
      document.activeElement?.blur();
      again();
    } catch (e) {
      for (const b of form.querySelectorAll("button")) b.disabled = false;
      (status.className = "bad"), (status.textContent = `Not saved: ${ctx.say(e)}`);
    }
  } });
  // (Hidden and nothing new about it: its one way is back.)
  const form = hiddenNow && !x.open
    ? h("form", {}, h("div", { className: "row" }, act("Undo, show it again", "open")), ((status.textContent = "Signed with your name and the date."), status))
    : h("form", {}, h("label", {}, "Reason", reason), h("label", {}, "Your words, shown to the uploader", say),
        h("div", { className: "row" }, ...(hiddenNow ? [act("Keep it hidden", "hide", true), act("Show it again", "open")] : [act("Confirm and hide for everyone", "hide", true), ...(x.open ? [act("Dismiss", "dismiss")] : [])])), status);
  return form;
}

// WHO MAY DECIDE. The first one keeps the list.
async function moderators(ctx, { h, theme, mods, desk, directory, plain, menu }) {
  await menu("moderators", (await ctx.optional("moderation: to decide", desk.all(), () => [])).filter(x => x.open).length);
  const mine = await mods.amFirst();
  const person = await ctx.require("person");
  const status = h("p", { className: "s", role: "status" });
  const run = async (say, f) => {
    (status.className = "s"), (status.textContent = say);
    await f().then(() => (status.textContent = ""), e => ((status.className = "bad"), (status.textContent = `Not saved: ${ctx.say(e)}`)));
  };
  const host = h("ul", {});
  const draw = () => host.replaceChildren(...mods.holders().map(x => h("li", {}, directory.faceEl(x.did, 38), h("span", {}, directory.nameEl(x.did, "b"), h("span", { className: "s" }, x.first ? "Keeps this list" : "Added ", x.first ? "" : theme.time(x.at))),
    mine && !x.first ? h("button", { type: "button", className: "cw-btn", textContent: "Remove", onclick: async e => {
      if (await theme.ask(e.currentTarget, { text: "Remove them from the moderators? What they decided stays as it is, in their name.", ok: "Remove" })) await run("Removing…", () => mods.unname(x.did));
    } }) : null)));
  draw();
  mods.onChange(() => host.isConnected && draw());
  const pick = mine ? person.pick({ label: "Add a moderator", many: false }) : null;
  plain(theme.head("Moderators", { sub: "They read what people report, and decide what is hidden for everyone." }), host,
    pick ? h("form", { onsubmit: async e => {
      e.preventDefault();
      const [did] = await pick.value();
      if (did) await run("Adding them to the moderators…", () => mods.name(did).then(() => pick.clear()));
    } }, h("b", { textContent: "Add a moderator" }), pick.el, h("p", { className: "s", textContent: "They can read what is reported from then on, and decide at once." }), h("button", { type: "submit", className: "cw-btn", textContent: "Add" })) : h("p", { className: "s", textContent: "Only the first moderator changes this list." }),
    status);
}
