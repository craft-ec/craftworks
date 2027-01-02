// THE TRACE, the loader's own window (12-25: "evaluate its relevance and usefulness, how it can help in debugging" — until
// then a table of everything loaded, every line alike, and the list of packages). What a person hunting a fault asks, in
// order, is its four parts:
//   HEALTH    is something wrong now, and where did the time go: the problems met (each opens the log where it happened),
//             what waits, the start step by step, the node's answers, the saves, what became of the reports
//   ACTIVITY  what happened, in order: by the clock (a node's log is read beside it), searched, only the problems / slow /
//             saves / login; the same line again counted; a moment MARKED as it goes wrong
//   NODE      what the node did for this account by itself, no page open (its upkeep's own trace): why a key or a member
//             has not come is only there
//   VERSIONS  what runs here (site, loader, packages), and getting the newest
// COPIED whole for whoever looks at it. It needs no login and no other package, so it opens on a page that never got
// further: the theme's tokens where there is a theme, its own colours else. It only reads; it changes nothing.
const CSS = `
.cwt { --t-bg: var(--cw-bg, Canvas); --t-fg: var(--cw-fg, CanvasText); --t-sur: var(--cw-surface, Canvas); --t-line: var(--cw-line, #8885); --t-mut: var(--cw-muted, GrayText); --t-hov: var(--cw-hover, #8882);
  --t-acc: var(--cw-accent, #2b50d8); --t-soft: var(--cw-accent-soft, #2b50d822); --t-bad: var(--cw-danger, #b3261e); --t-warn: light-dark(#8a5300, #f0bf6b); --t-ok: var(--cw-ok, #1d7544);
  position: fixed; margin: 0; padding: 0; right: 12px; top: calc(var(--cw-bar-now, 56px) + 6px); bottom: 64px; z-index: 2147483000; box-sizing: border-box; width: min(860px, calc(100vw - 24px)); max-height: 700px; display: flex; flex-direction: column; overflow: hidden;
  background: var(--t-bg); color: var(--t-fg); border: 1px solid var(--t-line); border-radius: 14px; box-shadow: var(--cw-shadow-lg, 0 10px 34px #0005); font: 14px/1.45 var(--cw-font, system-ui, sans-serif); }
.cwt[hidden] { display: none; }
.cwt * { box-sizing: border-box; }
.cwt .t-top { display: flex; align-items: center; gap: 4px; padding: 10px 10px 0 16px; border-bottom: 1px solid var(--t-line); }
.cwt .t-tabs { display: flex; gap: 2px; flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.cwt .t-tabs button { border: 0; background: none; color: var(--t-mut); font: inherit; font-weight: 600; padding: 8px 12px 10px; border-radius: 0; border-bottom: 2px solid transparent; cursor: pointer; white-space: nowrap; }
.cwt .t-tabs button[aria-selected=true] { color: var(--t-fg); border-bottom-color: var(--t-acc); }
.cwt .t-x { border: 0; background: none; color: var(--t-mut); font: inherit; width: 36px; height: 36px; border-radius: 9px; cursor: pointer; }
.cwt :is(.t-x, .t-tabs button):hover { background: var(--t-hov); }
.cwt .t-x svg { display: block; margin: auto; }
.cwt .t-pane { flex: 1; min-height: 0; overflow: auto; padding: 16px; overscroll-behavior: contain; }
.cwt .t-pane[data-pane=activity] { display: flex; flex-direction: column; padding: 0; overflow: hidden; }
.cwt .t-pane[hidden] { display: none; }
.cwt h3 { font-size: 13px; font-weight: 600; margin: 22px 0 6px; color: var(--t-fg); }
.cwt p { margin: 0 0 8px; } .cwt .t-note { color: var(--t-mut); font-size: 13px; max-width: 68ch; }
.cwt .t-verdict { font-size: 17px; font-weight: 600; margin: 0 0 2px; }
.cwt .t-b { border: 1px solid var(--t-line); background: var(--t-sur); color: var(--t-fg); font: inherit; font-size: 13px; padding: 6px 12px; border-radius: 8px; cursor: pointer; }
.cwt .t-b:hover { background: var(--t-hov); } .cwt .t-b:disabled { opacity: .5; }
.cwt .t-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.cwt .t-foot { border-top: 1px solid var(--t-line); padding: 10px 16px; }
.cwt .t-foot .t-note { flex: 1 1 200px; margin: 0; }
.cwt table { border-collapse: collapse; width: 100%; font-size: 13px; }
.cwt :is(td, th) { text-align: left; vertical-align: top; padding: 6px 12px 6px 0; border-bottom: 1px solid var(--t-line); font-weight: 400; overflow-wrap: anywhere; }
.cwt th { color: var(--t-mut); } .cwt .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; padding-right: 0; padding-left: 12px; }
.cwt .t-probs { list-style: none; margin: 10px 0 0; padding: 0; border-top: 1px solid var(--t-line); }
.cwt .t-probs button { display: grid; grid-template-columns: 1fr auto; gap: 0 12px; width: 100%; text-align: left; border: 0; border-bottom: 1px solid var(--t-line); border-radius: 0; background: none; color: inherit; font: inherit; padding: 8px 4px; cursor: pointer; }
.cwt .t-probs button:hover { background: var(--t-hov); }
.cwt .t-probs b { color: var(--t-bad); font-weight: 600; } .cwt .t-probs small { color: var(--t-mut); font-size: 13px; white-space: nowrap; } .cwt .t-probs span { grid-column: 1 / -1; font-size: 13px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.cwt .t-node { margin-top: 8px; } .cwt .t-node :is(td, th):first-child { white-space: nowrap; overflow-wrap: normal; font-variant-numeric: tabular-nums; }
.cwt .t-steps { display: grid; grid-template-columns: max-content 1fr max-content; gap: 5px 12px; align-items: center; font-size: 13px; }
.cwt .t-steps i { display: block; height: 8px; border-radius: 3px; background: var(--t-acc); min-width: 2px; } .cwt .t-steps i.slow { background: var(--t-warn); }
.cwt .t-steps span:nth-child(3n) { text-align: right; font-variant-numeric: tabular-nums; }
.cwt .t-tools { padding: 12px 16px 10px; border-bottom: 1px solid var(--t-line); display: grid; gap: 8px; }
.cwt input[type=search] { flex: 1 1 180px; min-width: 0; font: inherit; font-size: 14px; padding: 6px 10px; border: 1px solid var(--t-line); border-radius: 8px; background: var(--t-sur); color: var(--t-fg); }
.cwt .t-chip { border: 1px solid var(--t-line); background: none; color: var(--t-fg); font: inherit; font-size: 13px; padding: 3px 11px; border-radius: 99px; cursor: pointer; white-space: nowrap; }
.cwt .t-chip[aria-pressed=true] { background: var(--t-soft); border-color: transparent; font-weight: 600; }
.cwt .t-log { flex: 1; min-height: 0; overflow: auto; margin: 0; padding: 4px 0; list-style: none; overscroll-behavior: contain; }
.cwt .t-log li { display: grid; grid-template-columns: 64px minmax(90px, 168px) 1fr auto; gap: 0 12px; padding: 4px 16px; font-size: 13px; }
.cwt .t-log li:hover { background: var(--t-hov); }
.cwt .t-log time { color: var(--t-mut); font-variant-numeric: tabular-nums; } .cwt .t-log .s { font-weight: 600; overflow-wrap: anywhere; } .cwt .t-log .w { overflow-wrap: anywhere; user-select: text; } .cwt .t-log .m { color: var(--t-mut); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cwt .t-log .bad .s { color: var(--t-bad); } .cwt .t-log .slow .s, .cwt .t-log .slow .m { color: var(--t-warn); }
.cwt .t-log .mark { background: var(--t-soft); }
.cwt .t-log .more { display: block; text-align: center; }
.cwt .t-empty { padding: 32px 16px; text-align: center; color: var(--t-mut); }
.cwt :focus-visible { outline: 2px solid var(--t-acc); outline-offset: -2px; }
@media (max-width: 640px) { .cwt { inset: auto 0 0; width: 100%; height: 88vh; height: 88dvh; border-radius: 14px 14px 0 0; border-width: 1px 0 0; }
  .cwt .t-log li { grid-template-columns: 60px 1fr auto; } .cwt .t-log .w { grid-column: 2 / -1; grid-row: 2; } .cwt .t-log .m { grid-column: 3; grid-row: 1; } .cwt .t-foot .t-note { flex-basis: 100%; } .cwt .t-foot .t-b { flex: 1 1 40%; } .cwt .t-tools { padding-inline: 12px; } .cwt .t-tabs button { padding-inline: 9px; } .cwt .t-steps { grid-template-columns: max-content 1fr max-content; } .cwt input[type=search] { font-size: 16px; } }
`;
const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const secs = ms => (ms == null ? "" : ms < 1000 ? `${Math.round(ms)} ms` : ms < 120000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60000)} min`);
const num = (rows, i) => (i && rows.every(r => /^(\d|$)/.test(String(r[i]))) ? ' class="num"' : "");
// (The first column and a word are read from the left; numbers and times from the right.)
const table = (heads, rows) => `<table><thead><tr>${heads.map((x, i) => `<th${num(rows, i)}>${x}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${num(rows, i)}>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const counts = o => Object.entries(o ?? {}).sort((a, b) => b[1] - a[1]);
const STEP = { loader: "Loader running", manifest: "App list read", connected: "Connected to the node", busy: "Login busy on the node", asked: "Login asked for", identity: "Login ready", login: "Logged in", page: "First page shown" };
const OUT = { drawn: "shown", late: "shown late", stuck: "still working", said: "said why not", failed: "failed", login: "waiting for the login", loading: "loading" };
const LAT = ["Up to 0.1 s", "0.1 to 0.3 s", "0.3 to 1 s", "1 to 3 s", "3 to 10 s", "10 to 30 s", "Over 30 s"];

// A LINE's words, and what kind it is. BAD: a failure said as one (`ctx.failed` marks it), or a step or a lifecycle's move
// that names one. SLOW: the lines that say a wait, and whatever took over 3 s.
const words = e => (typeof e.what === "string" ? e.what : e.what ? JSON.stringify(e.what) : "");
export const lineOf = e => ({
  bad: !!e.bad || /\b(failed|refused|fault|lost|unreadable)\b/i.test(e.step) || (/^lifecycle /.test(e.step) && /→ (\w+_)?(REFUSED|FAILED)\b/.test(words(e))),
  slow: /^(slow answer|page slow|waiting|retry)$/.test(e.step) || e.ms >= 3000,
});
const KINDS = {
  all: ["All", () => true],
  bad: ["Problems", e => lineOf(e).bad || e.step === "mark"],
  slow: ["Slow", e => lineOf(e).slow || e.step === "mark"],
  save: ["Saves", e => /^(write|written|flushed|lifecycle (save|page|build)|table changed|mark)/.test(e.step)],
  login: ["Login and keys", e => /^(identity|account|login|logged|session|after login|adopted|lifecycle (session|login-build|account|group|join)|recovery|device|members?|groups|history|sealed|table (seal|unread)|mark)/.test(e.step)],
  load: ["Loading", e => /^(wrapper|loader|manifest|loaded|started|core|connected|mounted|page|waiting|newest|mark)/.test(e.step)],
};
// The same line again right after it, counted (numbers aside: a try, a time).
export function folded(events) {
  const out = [];
  const same = e => `${e.step}|${words(e).replace(/\d+(\.\d+)?/g, "#")}`;
  for (const e of events) {
    const last = out.at(-1);
    if (last && e.step !== "mark" && last.same === same(e)) (last.n += 1), (last.e = e);
    else out.push({ e, from: e, n: 1, same: same(e) });
  }
  return out;
}

export function mount(ctx, el, stack) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  el.className = "cwt";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "This page's trace");
  const TABS = { health: "Health", activity: "Activity", node: "Node", versions: "Versions" };
  el.innerHTML = `
    <div class="t-top"><div class="t-tabs" role="tablist">${Object.entries(TABS).map(([k, n]) => `<button type="button" role="tab" data-tab="${k}">${n}</button>`).join("")}</div>
      <button type="button" class="t-x" aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>
    <div class="t-pane" data-pane="health" role="tabpanel"><p class="t-note">Counting how fast your node answered…</p></div>
    <div class="t-pane" data-pane="activity" role="tabpanel" hidden>
      <div class="t-tools"><div class="t-row"><input type="search" placeholder="Search the log" aria-label="Search the log"><button type="button" class="t-b mk">Mark this moment</button></div>
        <div class="t-row kinds"></div></div>
      <ol class="t-log"></ol></div>
    <div class="t-pane" data-pane="node" role="tabpanel" hidden></div>
    <div class="t-pane" data-pane="versions" role="tabpanel" hidden></div>
    <div class="t-foot t-row"><p class="t-note" role="status"></p><button type="button" class="t-b rp">Report a problem</button><button type="button" class="t-b my">Your reports</button><button type="button" class="t-b cp">Copy summary</button><button type="button" class="t-b cl">Copy everything</button></div>`;
  const $ = q => el.querySelector(q);
  const pane = n => $(`[data-pane=${n}]`);
  const FOOT = "Everything includes the log, which can name spaces, files and people.";
  const said = (t = FOOT) => ($(".t-foot .t-note").textContent = t);
  said();
  let tab = "health";
  const draw = { health: drawHealth, activity: () => drawLog(true), node: drawNode, versions: drawVersions };
  function show(name) {
    tab = name;
    $(".rp").hidden = !stack.canTell(); // (no site's packages, or a site from before the form)
    $(".my").hidden = !stack.canSeeReports();
    for (const p of el.querySelectorAll("[data-pane]")) p.hidden = p.dataset.pane !== name;
    for (const t of el.querySelectorAll("[data-tab]")) t.setAttribute("aria-selected", String(t.dataset.tab === name));
    draw[name]();
  }
  for (const t of el.querySelectorAll("[data-tab]")) t.onclick = () => show(t.dataset.tab);
  $(".t-x").onclick = () => stack.close();

  const clock = e => new Date(stack.startedAt() + e.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

  // ACTIVITY. Added to as it happens; kept at the end unless the person scrolled up to read.
  const log = [];
  const list = $(".t-log");
  let kind = "all";
  let find = "";
  let most = 400;
  let found = null; // the line a problem was opened at
  let span = null; // ONE TASK's lines (`at`): the time it ran, and what they name (its table) — failures always
  const near = e => { const t = stack.startedAt() + e.t; return t >= span.from - 50 && t <= span.to + 500; };
  const inSpan = e => !span || (near(e) && (!span.find || lineOf(e).bad || `${e.step} ${words(e)}`.includes(span.find)));
  const matches = e => inSpan(e) && KINDS[kind][1](e) && (!find || `${e.step} ${words(e)}`.toLowerCase().includes(find));
  function drawKinds() {
    $(".kinds").replaceChildren(
      ...(span ? [chip(`Only “${span.what}” ×`, true, () => ((span = null), drawLog(true)))] : []),
      ...Object.entries(KINDS).map(([k, [name, is]]) => {
        const n = ["bad", "slow"].includes(k) ? log.filter(e => is(e) && e.step !== "mark").length : 0;
        return chip(n ? `${name} ${n}` : name, kind === k, () => ((kind = k), (most = 400), drawLog(true)));
      }),
    );
  }
  const chip = (text, on, click) => {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "t-chip", textContent: text, onclick: click });
    b.setAttribute("aria-pressed", String(on));
    return b;
  };
  function drawLog(end = false) {
    const atEnd = end || list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    drawKinds();
    const all = folded(log.filter(matches));
    const rows = all.slice(-most);
    list.innerHTML = rows.length
      ? rows.map(({ e, from, n }) => {
          const k = lineOf(e);
          const at = found != null && k.bad && from.t <= found && found <= e.t;
          const cls = `${at || e.step === "mark" ? "mark " : ""}${k.bad ? "bad" : k.slow ? "slow" : ""}`;
          return `<li class="${cls}" data-t="${from.t}"><time title="${secs(from.t)} after the page started">${clock(from)}</time><span class="s">${esc(e.step)}</span><span class="w">${esc(words(e))}${n > 1 ? ` <b>×${n}</b>, the last at ${clock(e)}` : ""}</span><span class="m">${e.ms != null ? secs(e.ms) : ""}</span></li>`;
        }).join("")
      : `<li class="t-empty" style="display:block">${find ? "Nothing in the log matches." : kind === "bad" ? "No problem met." : "Nothing here yet."}</li>`;
    if (all.length > most) {
      const li = Object.assign(document.createElement("li"), { className: "more" });
      li.append(Object.assign(document.createElement("button"), { type: "button", className: "t-b", textContent: `Show earlier (${all.length - most} more)`, onclick: () => ((most += 1000), drawLog()) }));
      list.prepend(li);
    }
    if (atEnd) list.scrollTop = list.scrollHeight;
  }
  $("input[type=search]").oninput = e => ((find = e.target.value.trim().toLowerCase()), (most = 400), drawLog(true));
  // (What happened just now, found again later: the person presses it as it goes wrong.)
  $(".mk").onclick = () => (ctx.log("mark", { what: "Marked by hand: something went wrong around here" }), drawLog(true));
  let due = 0;
  ctx.on(e => {
    log.push(e);
    if (el.hidden || due) return;
    due = setTimeout(() => ((due = 0), !el.hidden && tab === "activity" && drawLog()), 250);
  });
  // The log where one problem was met.
  function openAt(e) {
    kind = "all";
    span = null;
    find = $("input[type=search]").value = "";
    most = 1e6;
    found = e.t;
    show("activity");
    [...list.querySelectorAll("li[data-t]")].filter(x => Number(x.dataset.t) <= e.t).at(-1)?.scrollIntoView({ block: "center" });
  }

  // HEALTH: the numbers are the visit report's own — what is shown is what is sent.
  function problems() {
    const by = new Map();
    for (const e of log) {
      if (!lineOf(e).bad) continue;
      const k = `${e.step}|${words(e).replace(/[0-9a-f]{8,}|\d+/gi, "#").slice(0, 80)}`;
      const x = by.get(k) ?? { n: 0 };
      by.delete(k);
      by.set(k, { n: x.n + 1, e });
    }
    return [...by.values()].reverse();
  }
  async function drawHealth() {
    const p = pane("health");
    const v = await stack.health();
    const bad = problems();
    const waits = (v.open ?? []).filter(w => w.ms >= 1000);
    const open = waits.filter(w => w.ms >= 3000);
    const owed = counts(v.unansweredSaves);
    const last = v.routes?.at(-1);
    const working = last && (last.out === "stuck" || last.out === "loading" || (last.out === "login" && v.steps.busy != null && v.steps.login == null));
    const verdict = owed.length ? "Some saves have no answer yet" : working ? "This page is still working" : open.length ? "Waiting for the node" : bad.length ? (bad.length === 1 ? "One kind of problem met" : `${bad.length} kinds of problem met`) : "Nothing wrong seen";
    const steps = Object.entries(v.steps ?? {}).sort((a, b) => a[1] - b[1]);
    const whole = steps.at(-1)?.[1] || 1;
    const n = (v.lat ?? []).reduce((a, b) => a + b, 0) + (v.unanswered ?? 0);
    const saves = Object.entries(v.saves ?? {}).sort((a, b) => b[1].refused - a[1].refused || b[1].max - a[1].max);
    const r = v.reports;
    const part = (title, inner) => `<h3>${title}</h3>${inner}`;
    p.innerHTML = `
      <div class="t-row" style="justify-content:space-between"><p class="t-verdict">${verdict}</p><button type="button" class="t-b re">Refresh</button></div>
      <p class="t-note">Page open for ${secs(v.up)}. ${v.reconnects ? `The connection to your node dropped ${v.reconnects === 1 ? "once" : `${v.reconnects} times`} and came back.` : "The connection to your node never dropped."}${v.blocked >= 1000 ? ` This page kept the browser busy for ${secs(v.blocked)}.` : ""}</p>
      ${owed.map(([k, c]) => `<p>${esc(k)}: ${c} save${c > 1 ? "s" : ""} not answered for over a minute</p>`).join("")}
      <ul class="t-probs"${bad.length ? "" : " hidden"}></ul>
      ${waits.length ? part("Waiting now", table(["Question to the node", "For"], waits.map(w => [w.what, secs(w.ms)]))) : ""}
      ${steps.length ? part("Start", `<div class="t-steps">${steps.map(([k, t], i) => { const was = i ? steps[i - 1][1] : 0; return `<span>${esc(STEP[k] ?? k)}</span><i class="${t - was >= 3000 ? "slow" : ""}" style="margin-left:${(100 * was) / whole}%;width:${(100 * (t - was)) / whole}%"></i><span>${secs(t)}</span>`; }).join("")}</div>`) : ""}
      ${v.routes?.length ? part("Pages opened", table(["Page", "Result", "Ready after"], v.routes.map(x => [x.r, OUT[x.out] ?? x.out, secs(x.settled)]))) : ""}
      ${n ? part("How fast the node answered", `<div class="t-steps">${[...v.lat.map((c, i) => [LAT[i], c, i > 3]), ["Never", v.unanswered, true]].filter(x => x[1]).map(([k, c, slow]) => `<span>${k}</span><i class="${slow ? "slow" : ""}" style="width:${(100 * c) / n}%"></i><span>${c}</span>`).join("")}</div>`) : ""}
      ${v.waits?.length ? part("Slowest questions", table(["Question", "Asked", "Over 3 s", "Never answered", "Longest"], v.waits.map(w => [w.what, w.n, w.slow, w.timeouts, secs(w.max)]))) : ""}
      ${counts(v.refused).length ? part("Refused by the node", table(["What it said, and to which question", "Times"], counts(v.refused).map(([k, c]) => [k.replace(" | ", ", to: "), c]))) : ""}
      ${saves.length ? part("Saves", table(["Table", "Saves", "Refused", "Over 10 s", "Longest"], saves.map(([k, s]) => [k, s.n, s.refused, s.slow, secs(s.max)]))) : ""}
      ${part("Reports", `<p class="t-note">${r ? `${r.written} sent${r.waiting ? `, ${r.waiting} waiting to be sent` : ""}${r.lost ? `, ${r.lost} could not be sent` : ""}.` : "None sent yet."} They hold numbers like these, never what you write or read, and only Craftworks support can open them.${r?.last ? ` The last that failed: ${esc(r.last)}` : ""}</p>`)}`;
    p.querySelector(".t-probs").append(...bad.slice(0, 12).map(({ e, n }) => {
      const li = document.createElement("li");
      const b = Object.assign(document.createElement("button"), { type: "button", title: "Show it in the log", onclick: () => openAt(e) });
      b.innerHTML = `<b>${esc(e.step)}</b><small>${n > 1 ? `${n} times, last ` : ""}${clock(e)}</small><span>${esc(words(e))}</span>`;
      li.append(b);
      return li;
    }));
    p.querySelector(".re").onclick = drawHealth;
  }

  // NODE: its own trace, asked for when opened (a login needed: it is the account's).
  let nodeLines = null;
  const NODE_LINE = /^w(\d+) t(\d+) (.*)$/s;
  async function drawNode() {
    const p = pane("node");
    p.innerHTML = `<p class="t-note">What your node did for your account by itself, also with no page open: passing keys on, letting members in, keeping data. Newest first.</p>
      <div class="t-row"><input type="search" placeholder="Search" aria-label="Search the node's trace"><button type="button" class="t-b re">Read again</button></div><div class="out"><p class="t-note" style="margin-top:12px">Asking your node…</p></div>`;
    const out = p.querySelector(".out");
    const input = p.querySelector("input");
    p.querySelector(".re").onclick = drawNode;
    const got = await stack.nodeTrace();
    nodeLines = got.lines ?? nodeLines;
    if (!got.lines) return void (out.innerHTML = `<p style="margin-top:12px">${esc(got.why)}</p>`);
    const rows = () => {
      const q = input.value.trim().toLowerCase();
      const all = [];
      for (const l of got.lines) {
        if (!l.toLowerCase().includes(q)) continue;
        const [, wake = "", , what = l] = NODE_LINE.exec(l) ?? [];
        const last = all.at(-1);
        if (last?.what === what) (last.n += 1), (last.wake = wake);
        else all.push({ wake, what, n: 1 });
      }
      all.reverse();
      out.innerHTML = all.length
        ? `<table class="t-node"><thead><tr><th>Wake-up</th><th style="width:100%">What it did</th></tr></thead><tbody>${all.slice(0, 400).map(x => `<tr><td>${x.wake}</td><td>${esc(x.what)}${x.n > 1 ? ` <b>×${x.n}</b>` : ""}</td></tr>`).join("")}</tbody></table>${all.length > 400 ? `<p class="t-note" style="margin-top:8px">The newest 400 of ${all.length}. Search to see the others.</p>` : ""}`
        : `<p class="t-note" style="margin-top:12px">${q ? "Nothing matches." : "Your node has written nothing yet."}</p>`;
    };
    input.oninput = rows;
    rows();
  }

  // VERSIONS: the app as its manifest names it, and every package with its pieces and whether it is loaded.
  function drawVersions() {
    const m = stack.manifest();
    const p = pane("versions");
    if (!m) return void (p.innerHTML = `<p>The app's list has not arrived from your node yet.</p>`);
    const names = Object.keys(m.packages);
    const loaded = names.filter(n => stack.loaded(n));
    p.innerHTML = `
      ${table(["Part", "Version"], [["App", stack.site() ?? ""], ["Loader", stack.loaderVersion], ["App's address", stack.appSite()], ["Loader's address", stack.loaderSite()]])}
      <div class="t-row" style="margin-top:12px"><button type="button" class="t-b fresh">Get the newest</button><span class="t-note fresh-said" role="status">Asks the network, then loads this page again if there is one.</span></div>
      <h3>Packages, ${loaded.length} of ${names.length} loaded</h3>
      <input type="search" placeholder="Search packages" aria-label="Search packages" style="width:100%"><div class="out"></div>`;
    const rows = q => {
      const by = n => stack.askedBy(n);
      p.querySelector(".out").innerHTML = `<table><thead><tr><th>Name</th><th>Asked for by</th><th>Version</th><th>Pieces</th><th>Now</th></tr></thead><tbody>${names.filter(n => n.includes(q)).map(n => `<tr><td>${esc(n)}</td><td>${esc(by(n) ?? (stack.loaded(n) ? "the page" : ""))}</td><td><code>${esc(m.packages[n].sha256.slice(0, 12))}</code></td><td>${esc(stack.pieces(n) ?? "")}</td><td>${stack.loaded(n) ? "loaded" : "not needed yet"}</td></tr>`).join("")}</tbody></table>`;
    };
    p.querySelector("input").oninput = e => rows(e.target.value.trim().toLowerCase());
    rows("");
    const b = p.querySelector(".fresh");
    b.onclick = async () => {
      const says = p.querySelector(".fresh-said");
      b.disabled = true;
      says.textContent = "Asking the network…";
      const got = (await stack.fresh()).filter(x => x.kind === "got").length;
      says.textContent = got ? "Loading the page again…" : "Your node did not get an answer. Try again in a moment.";
      if (got) setTimeout(() => location.reload(), 800);
      else b.disabled = false;
    };
  }

  // COPIED, read again as it is (what is on the screen may be minutes old). Everything: the log with its clock,
  // and the node's trace where it was opened.
  const plain = () => log.map(e => [clock(e), `+${e.t}`, e.step, words(e), e.ms != null ? `${e.ms} ms` : ""].join("\t")).join("\n");
  async function copy(whole) {
    const text = [
      `Craftworks trace, page started ${new Date(stack.startedAt()).toISOString()}`,
      JSON.stringify(await stack.health(), null, 1),
      ...(whole ? ["LOG", plain(), ...(nodeLines ? ["NODE", nodeLines.join("\n")] : [])] : []),
    ].join("\n\n");
    said((await put(text)) ? "Copied." : "Your browser refused the copy.");
    setTimeout(said, 6000);
  }
  $(".cp").onclick = () => copy(false);
  $(".cl").onclick = () => copy(true);
  $(".my").onclick = () => (stack.close(), (location.hash = "#/reports/all")); // (whoever answers reports sees everyone's there)
  // REPORTED from here (`report`'s form, over this window): the lines of the one task shown, else the last minutes'.
  $(".rp").onclick = async ({ currentTarget: b }) => {
    b.disabled = true;
    const about = span ? { what: span.what, why: span.why ?? null, log: { from: span.from, to: span.to === Infinity ? null : span.to, find: span.find } } : {};
    const opened = await stack.tell({ from: "trace", ...about }).catch(e => ctx.log("trace", { what: `the report form did not open: ${e?.message ?? e}` }));
    b.disabled = false;
    if (opened) return;
    said("The report form did not open. Copy everything instead, and send it to support.");
    setTimeout(said, 10000);
  };
  // (`theme.copy`'s way, kept here for a page whose theme never came: selected and copied, else the clipboard's door.)
  async function put(text) {
    const t = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
    t.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    el.append(t);
    t.select();
    const done = document.execCommand("copy");
    t.remove();
    if (done) return true;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      ctx.log("trace", { what: `not copied: ${e.message}` });
      return false;
    }
  }

  addEventListener("keydown", e => e.key === "Escape" && !el.hidden && el.contains(document.activeElement) && stack.close());
  show("health");
  // Opened for ONE TASK (the header's list): its lines alone, until the chip is pressed. (None names it: all of its time.)
  const at = x => {
    span = { ...x, to: x.to ?? Infinity };
    if (!log.some(e => near(e) && `${e.step} ${words(e)}`.includes(x.find))) span.find = null;
    (kind = "all"), (find = $("input[type=search]").value = "");
    show("activity");
  };
  return { shown: () => show(tab), at };
}
