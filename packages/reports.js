// REPORTS, a page: what became of the problems people reported (`report-desk`), and, among a person's own, of the content they
// reported to the moderators (`moderation-desk`). `#/reports`: this person's own, with
// where each stands and what support said — those sent from this page at once, whatever the login does (`report.sent`). `#/reports/all[/<problem>]`, for who holds support's key: every problem
// reported — the same one together — with its reports, its progress, and what its reporters are told. UI only.
const SOON = 1000; // ms the list waits for the account before it shows what it has
// CONTENT they reported, or asked another look at: where it stands, and what a moderator decided.
function contentEl(r, { h, theme, WHY, stateEl }) {
  const on = r.saidAt ? new Date(r.saidAt).toLocaleDateString(undefined, { day: "numeric", month: "long" }) : "";
  const came = r.s === "hidden" ? (r.look ? `A moderator looked again on ${on}, and it stays hidden.` : `Confirmed by a moderator on ${on}. Thank you.`) : r.s === "back" ? `A moderator looked again on ${on}. Everyone can see it.` : r.s === "left" ? "A moderator looked at it and left it up. You can still hide it for yourself." : null;
  return h("div", { className: "entry" }, h("p", {}, h("b", { textContent: r.title || "Something you reported" })), stateEl(r.s),
    h("span", { className: "s" }, `Content · ${r.look ? "Another look" : (WHY[r.why]?.name ?? "")}${r.look || r.why ? " · " : ""}${r.look ? "asked for " : "reported "}`, theme.time(r.at)),
    r.text ? h("p", { className: "s", textContent: r.text }) : null,
    came ? h("p", { className: "said", textContent: came }) : null);
}

// A PROBLEM they reported. (`who`: whether somebody is logged in, null: not known yet.)
function problemEl(r, who, { h, theme, stateEl }) {
  return h("div", { className: "entry" },
    h("p", {}, r.what ? h("b", { textContent: r.what }) : r.text ?? h("span", { className: "s", textContent: "Reading what you wrote…" })), stateEl(r.s),
    r.what && r.text ? h("p", { textContent: r.text }) : null,
    h("span", { className: "s" }, r.s === "sending" || r.s === "unsent" ? "Written " : "Reported ", theme.time(r.at)),
    r.kept === false && r.s === "new" && who !== false ? h("span", { className: "s", textContent: "Support has it. Keep this page open until your account has opened, or it will not be in this list." }) : null,
    r.say ? h("p", { className: "said" }, h("b", { textContent: "Craftworks support" }), r.say) : null);
}
// THE END of the list: what is still to come, or why there is nothing.
const endOf = (ctx, rows, who, { h, theme }) =>
  who === null ? theme.loading("Your node has not opened your account yet. Reports you sent before show here when it has.")
  : who === false ? theme.state(rows.length ? "Log in to see reports you sent before." : "Log in to see your reports.", { act: h("button", { type: "button", className: "cw-btn", textContent: "Log in", onclick: () => ctx.background("reports: log in", ctx.require("login").then(() => dispatchEvent(new CustomEvent("craftworks:login-needed")))) }) })
  : rows.length ? null : theme.state("You have not reported anything. If something goes wrong, tell us: it takes a few seconds.");
// ITS MENU: support's two lists, and, for a moderator, the way to what people reported as content.
async function menuOf(ctx, tab, support) {
  const moderates = await (await ctx.require("moderators")).am();
  (await ctx.require("where")).menu([
    ...(support ? [{ label: "Everyone's", icon: "inbox", href: "#/reports/all", on: tab === "all" }, { label: "Yours", icon: "person", href: "#/reports", on: tab !== "all" }] : []),
    ...(moderates ? [{ label: "Moderation", icon: "shield", href: "#/moderation" }] : []),
  ], "/reports");
}

export async function mount(ctx, el) {
  const [report, theme, { within }] = await Promise.all(["report", "theme", "node"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const [tab, open] = String(ctx.sub ?? "").split("/");
  const style = h("style", { textContent: `@layer apps {
    .rp { padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); display: grid; gap: var(--cw-space-4); max-width: 860px; }
    .rp-state { display: inline-flex; align-items: center; gap: 6px; font-size: var(--cw-text-sm); font-weight: 600; white-space: nowrap; }
    .rp-state::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--cw-muted); }
    .rp-state.is-new::before, .rp-state.is-looking::before { background: var(--cw-accent); } .rp-state.is-new::before { background: none; box-shadow: inset 0 0 0 2px var(--cw-accent); }
    .rp-state.is-again { color: var(--cw-danger); } .rp-state.is-again::before { background: var(--cw-danger); } .rp-state.is-fixed::before, .rp-state.is-hidden::before, .rp-state.is-back::before { background: var(--cw-ok); } .rp-state.is-waiting::before { background: var(--cw-accent); }
    .rp .mine { display: grid; }
    .rp .entry { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px var(--cw-space-4); padding: var(--cw-space-4) 0; border-bottom: 1px solid var(--cw-line); }
    .rp .entry > p { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; } .rp .entry > .s { color: var(--cw-muted); font-size: var(--cw-text-sm); grid-column: 1 / -1; }
    .rp .entry > .said { grid-column: 1 / -1; padding: 10px 14px; margin-top: 6px; background: var(--cw-accent-soft); border-radius: var(--cw-radius-sm); }
    .rp .entry > .said b { display: block; font-size: var(--cw-text-sm); }
    .rp .key { justify-self: start; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .rps { display: grid; grid-template-columns: 380px minmax(0, 1fr); min-height: 0; overflow: hidden; }
    .rps .side { display: grid; grid-template-rows: auto minmax(0, 1fr); min-height: 0; min-width: 0; border-right: 1px solid var(--cw-line); }
    .rps .top { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-3); }
    .rps .chips { display: flex; gap: 6px; } .rps .chips button[aria-pressed=true] { background: var(--cw-accent-soft); border-color: transparent; }
    .rps .list { overflow-y: auto; padding: 0 var(--cw-space-2) var(--cw-space-2); }
    .rps .list a { display: grid; gap: 3px; padding: 10px var(--cw-space-2); border-radius: var(--cw-radius-sm); color: inherit; text-decoration: none; }
    .rps .list a:hover { background: var(--cw-hover); } .rps .list a[aria-current=true] { background: var(--cw-accent-soft); }
    .rps .list b { font-weight: 600; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .rps .list .s { display: flex; justify-content: space-between; gap: var(--cw-space-3); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .rps .read { overflow-y: auto; padding: var(--cw-space-4) var(--cw-space-5) var(--cw-space-5); min-width: 0; }
    .rps .problem { max-width: 760px; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); }
    .rps .problem h1 { margin: 0 0 4px; overflow-wrap: anywhere; } .rps .problem h2 { font-size: var(--cw-text-lg); margin: 0 0 var(--cw-space-2); }
    .rps .problem .s { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; overflow-wrap: anywhere; }
    .rps form { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: var(--cw-space-3); align-items: start; }
    .rps form label { display: grid; gap: 5px; font-weight: 600; font-size: var(--cw-text-sm); } .rps form label.wide { grid-column: 1 / -1; }
    .rps form :is(input, textarea, select) { width: 100%; box-sizing: border-box; padding: 9px 11px; font-weight: 400; font-size: .9375rem; } .rps form textarea { min-height: 72px; resize: vertical; }
    .rps form .row { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-3); } .rps form .row p { margin: 0; flex: 1 1 200px; }
    .rps form .bad { color: var(--cw-danger); }
    .rps .log { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--cw-space-3); } .rps .log p { margin: 2px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .rps .rep { border-top: 1px solid var(--cw-line); padding: var(--cw-space-3) 0; display: grid; gap: var(--cw-space-2); }
    .rps .rep > p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; } .rps .rep img { max-width: 100%; max-height: 420px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); justify-self: start; }
    .rps .rep summary { cursor: pointer; font-weight: 600; font-size: var(--cw-text-sm); }
    .rps .rep pre { margin: var(--cw-space-2) 0 0; padding: var(--cw-space-3); max-height: 440px; overflow: auto; background: var(--cw-chrome); border-radius: var(--cw-radius-sm); font-size: var(--cw-text-xs); line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
    .rps .up { display: none; }
    @media (max-width: 760px) { .rps { grid-template-columns: minmax(0, 1fr); } .rps .side { border: 0; } .rps.reading .side { display: none; } .rps:not(.reading) .read { display: none; } .rps .read { padding: var(--cw-space-2) var(--cw-gutter) var(--cw-space-5); } .rps .up { display: block; margin-bottom: var(--cw-space-2); } .rps form { grid-template-columns: minmax(0, 1fr); } .rps form :is(input, textarea, select) { font-size: 1rem; } }
  }` });
  // THE REST WAITS FOR THE ACCOUNT (their table, support's key), so a person's own reports never wait for the rest.
  const opened = ctx.require("report-desk");
  const contentP = ctx.require("moderation-desk");
  const menu = support => menuOf(ctx, tab, support);
  const HERE = { sending: "Sending", new: "New", unsent: "Not sent" }; // (those sent from this page: before the rest is here)
  let STATES = HERE;
  let WHY = {};
  const stateEl = s => h("span", { className: `rp-state is-${s}`, textContent: STATES[s] ?? s });
  const headline = r => r.what || r.text.split("\n")[0].slice(0, 160) || "No words";
  const again = (desk, v) => desk.onChange(() => el.isConnected && v.refresh());
  if (tab !== "all") return void yours();
  el.replaceChildren(style, h("div", { className: "rp" }, theme.head("Reports"), theme.loading("Opening your account on your node…")));
  const desk = await opened;
  STATES = { ...desk.STATES, ...HERE };
  const support = await desk.isSupport();
  if (!support) return void yours();
  ctx.background("reports: the menu", menu(true));

  // THEIR OWN: what this page sent at once; what the account holds, and support's answers, as it opens.
  function yours() {
    const list = h("div", { className: "mine" });
    // (For who answers them: the key is pasted once, and kept sealed in their account.)
    const key = h("button", { type: "button", className: "cw-flat key", hidden: true, textContent: "I answer reports for Craftworks", onclick: async e => {
      const btn = e.currentTarget;
      const k = await theme.ask(btn, { text: "Paste the support key. It is kept in your account, so any of your devices can open the reports.", value: "" });
      if (!k) return;
      try {
        await (await opened).setKey(k);
        location.hash = "#/reports/all";
      } catch (err) {
        btn.textContent = ctx.say(err);
      }
    } });
    el.replaceChildren(style, h("div", { className: "rp" },
      theme.head("Your reports", { sub: "Problems and content you reported, and what came of each.", acts: [h("button", { type: "button", className: "cw-btn primary", textContent: "Report a problem", onclick: () => ctx.background("reports: open", report.open({ from: "menu" })) })] }),
      list,
      key,
    ));
    // One ask of the account at a time, however often the list is drawn: `{ who, rows }`, or null (not answered).
    let asking = null;
    let last = null;
    const kept = () =>
      (asking ??= ctx.optional("reports: the account", (async () => {
        const who = await (await ctx.require("space")).account.strict();
        const d = await opened;
        STATES = { ...STATES, ...d.STATES, ...HERE };
        return (last = { who: !!who, rows: who ? await d.mine() : [] });
      })(), () => null).finally(() => (asking = null)));
    const v = ctx.view(list, {
      read: async () => {
        const ask = kept();
        const got = (await within(ask, SOON, null)) ?? last;
        if (!got) ctx.background("reports: the account", ask.then(x => x && el.isConnected && v.refresh()));
        const ids = new Set(got?.rows.map(r => r.id));
        // (Content beside them, neither waiting for the other.)
        const content = ctx.optional("reports: content", contentP.then(async d => ((STATES = { ...STATES, ...d.STATES }), (WHY = d.WHY), d.mine())), () => []);
        const reported = await within(content, SOON, null);
        if (!reported) ctx.background("reports: content", content.then(() => el.isConnected && v.refresh()));
        return { rows: [...report.sent().filter(r => !ids.has(r.id)), ...(got?.rows ?? []), ...(reported ?? []).map(r => ({ ...r, content: true }))].sort((a, b) => b.at - a.at), who: got?.who ?? null, state: got ? null : { s: "unknown" } };
      },
      empty: () => false,
      draw: ({ rows, who }) => {
        for (const r of rows) if (r.unread) ctx.background("reports: seen", (r.content ? contentP : opened).then(d => d.seen(r.id)));
        return h("div", {}, ...rows.map(r => r.content ? contentEl(r, { h, theme, WHY, stateEl }) : problemEl(r, who, { h, theme, stateEl })),
          endOf(ctx, rows, who, { h, theme }));
      },
      looks: { loading: "Loading your reports…" },
    });
    report.onSent(() => el.isConnected && v.refresh());
    ctx.background("reports: the content desk", contentP.then(d => again(d, v)));
    ctx.background("reports: the desk", opened.then(async d => {
      again(d, v);
      const s = await d.isSupport();
      const who = await (await ctx.require("space")).account();
      if (el.isConnected) ((key.hidden = s || !who), await menu(s));
    }));
  }

  // SUPPORT's.
  el.classList.add("cw-fill");
  const GROUPS = { open: ["Open", ["again", "new", "looking"]], fixed: ["Fixed", ["fixed"]], closed: ["Closed", ["closed"]] };
  let shown = "open";
  const chips = h("div", { className: "chips" });
  const list = h("nav", { className: "list", ariaLabel: "Problems" });
  const read = h("article", { className: "read" });
  el.replaceChildren(style, h("div", { className: `rps${open ? " reading" : ""}` }, h("div", { className: "side" }, h("div", { className: "top" }, theme.head("Reports"), chips), list), read));
  const people = x => new Set(x.reports.map(r => r.r ?? r.id)).size;
  const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
  // What is on screen is looked at (a phone shows one problem, or the list): the bell lets it go.
  let onList = [];
  const lookedAt = () => {
    if (!el.isConnected || document.visibilityState !== "visible") return;
    const seen = onList.filter(x => list.offsetParent || x.g === open).map(x => [x.g, x.n]);
    ctx.background("reports: looked at", desk.looked(seen));
  };
  const back = () => (el.isConnected ? lookedAt() : document.removeEventListener("visibilitychange", back));
  document.addEventListener("visibilitychange", back);
  const listView = ctx.view(list, {
    read: async () => {
      const all = await desk.all();
      return { shown, counts: Object.entries(GROUPS).map(([k, [, ss]]) => [k, all.filter(x => ss.includes(x.s)).length]), rows: all.filter(x => GROUPS[shown][1].includes(x.s)).map(x => ({ g: x.g, s: x.s, at: x.reports[0].at, n: x.reports.length, people: people(x), title: headline(x.reports[0]) })) };
    },
    empty: () => false,
    draw: ({ counts, rows }) => {
      onList = rows;
      setTimeout(lookedAt); // (once it is on the page)
      chips.replaceChildren(...counts.map(([k, n]) => {
        const b = h("button", { type: "button", className: "cw-btn chip", textContent: `${GROUPS[k][0]} ${n}`, onclick: () => ((shown = k), listView.refresh()) });
        b.setAttribute("aria-pressed", String(k === shown));
        return b;
      }));
      if (!rows.length) return theme.state(shown === "open" ? "Nothing is waiting for you." : `Nothing ${GROUPS[shown][0].toLowerCase()} yet.`);
      return h("div", {}, ...rows.map(x => {
        const a = h("a", { href: `#/reports/all/${x.g}` }, h("b", { textContent: x.title }), h("span", { className: "s" }, stateEl(x.s), h("span", {}, x.n > 1 ? `${x.n} reports · ` : "", theme.time(x.at))));
        a.setAttribute("aria-current", String(x.g === open));
        return a;
      }));
    },
    looks: { loading: "Loading reports…" },
  });
  again(desk, listView);
  if (!open) return void read.replaceChildren(theme.state("Choose a problem to read its reports."));

  // ONE PROBLEM. (Its progress form stays while it is typed in: a view never draws under the typing.)
  let dirty = false;
  const got = new Map(); // a report's parts, once here
  const one = ctx.view(read, {
    hold: () => dirty,
    read: async () => {
      const all = await desk.all();
      return { x: all.find(x => x.g === open || x.reports.some(r => r.g === open)) ?? null, others: all.filter(x => x.g !== open && x.s !== "closed").map(x => [x.g, headline(x.reports[0])]) };
    },
    empty: d => !d.x,
    draw: ({ x, others }) => problem(x, others),
    looks: { empty: () => theme.state("That report is not here."), loading: "Reading the report…" },
  });
  again(desk, one);
  function problem(x, others) {
    const first = x.reports[0];
    const s = h("select", {}, ...["new", "looking", "fixed", "closed"].map(k => h("option", { value: k, textContent: STATES[k] })));
    s.value = x.s === "again" ? "new" : x.s;
    const was = s.value;
    const reach = x.reports.filter(r => r.back).length;
    const say = h("textarea", { placeholder: reach ? "They see this in Your reports" : "Nobody who reported it was logged in, so an answer cannot reach them", disabled: !reach });
    const note = h("input", { placeholder: "Only support sees this" });
    const fix = h("input", { placeholder: "A commit or pull request", value: x.fix ?? "" });
    const said = h("p", { className: "s", role: "status" });
    const save = h("button", { className: "cw-btn primary", textContent: "Save" });
    const run = theme.action(save, () => desk.act(x.g, { s: s.value !== was || x.s === "again" ? s.value : null, say: say.value.trim(), note: note.value.trim(), fix: fix.value.trim() !== (x.fix ?? "") ? fix.value.trim() : null }), { busy: "Saving…", done: "Saved" });
    const form = h("form", {
      oninput: () => (dirty = true),
      onsubmit: async e => {
        e.preventDefault();
        said.className = "s";
        said.textContent = "";
        try {
          await run();
          dirty = false;
          document.activeElement?.blur();
          one.refresh();
        } catch (err) {
          said.className = "bad";
          said.textContent = `Not saved: ${ctx.say(err)}`;
        }
      },
    },
      h("label", {}, "Where it stands", s), h("label", {}, "Fix", fix),
      h("label", { className: "wide" }, "Tell the people who reported it", say),
      h("label", { className: "wide" }, "Note", note),
      h("div", { className: "row" }, save, said));
    const same = h("select", { ariaLabel: "The same problem as" }, h("option", { value: "", textContent: "Same problem as…" }), ...others.map(([g, t]) => h("option", { value: g, textContent: t.slice(0, 80) })));
    same.onchange = () => same.value && ctx.background("reports: joined", desk.act(x.g, { into: same.value }).then(() => (location.hash = `#/reports/all/${same.value}`)));
    return h("div", { className: "problem" },
      h("div", {}, h("div", { className: "up" }, h("a", { className: "cw-back", href: "#/reports/all" }, icon("back"), "Reports")), h("h1", { textContent: headline(first) }), h("p", { className: "s" }, first.why ? `${first.why} · ` : "", `${many(x.reports.length, "report")} from ${many(people(x), "person", "people")} · release ${[...new Set(x.reports.map(r => r.v || "?"))].join(", ")} · ${x.g}`)),
      form,
      x.notes.length ? h("section", {}, h("h2", { textContent: "Progress" }), h("ol", { className: "log" }, ...[...x.notes].reverse().map(e => h("li", {}, h("span", { className: "s" }, e.s ? `${STATES[e.s] ?? e.s} · ` : "", e.by === "claude" ? "Claude · " : "", theme.time(e.at)), e.note ? h("p", { textContent: e.note }) : null, e.say ? h("p", { textContent: `Told them: ${e.say}` }) : null, e.fix ? h("p", {}, "Fix: ", linked(e.fix)) : null)))) : null,
      h("section", {}, h("h2", { textContent: "Reports" }), ...x.reports.map((r, i) => reportEl(r, i === 0))),
      others.length ? h("div", {}, same) : null);
  }
  const linked = t => (/^https:\/\/\S+$/.test(t) ? h("a", { href: t, target: "_blank", rel: "noopener noreferrer", textContent: t }) : h("span", { textContent: t }));
  function reportEl(r, first) {
    const more = h("div", { className: "more" });
    const box = h("div", { className: "rep" }, h("span", { className: "s" }, r.r ? `Account ${r.r}` : "Not logged in", ` · ${r.app ?? ""} · release ${r.v || "?"} · `, theme.time(r.at, theme.at)), h("p", { textContent: r.text || "Nothing added in words." }), more);
    if (!r.parts) return box;
    const draw = p => more.replaceChildren(...[p.picture ? h("img", { src: p.picture, alt: "The picture sent with it" }) : null, p.details ? h("details", { open: first }, h("summary", { textContent: "What the page did" }), h("pre", { textContent: p.details })) : null, p.got < r.parts ? h("span", { className: "s", textContent: "Some of it has not arrived yet." }) : null].filter(Boolean));
    if (got.has(r.id)) draw(got.get(r.id));
    else ctx.background("reports: parts", desk.parts(r.id).then(p => (p.got >= r.parts && got.set(r.id, p), draw(p)), e => more.replaceChildren(h("span", { className: "s", textContent: ctx.say(e) }))));
    return box;
  }
}
