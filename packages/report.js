// REPORT, a service: A PERSON's OWN REPORT of a problem (owner 12-25: "make it easier for user to submit report") — the
// one form, opened from wherever the problem is met (a failed task, a stuck page, the trace, the app viewer), and the one
// way it is sent. `health` reports by itself and never names anything; THIS one is a person's, says more, and so SHOWS
// EXACTLY WHAT IT SENDS before it goes. What became of it, and support's side: `report-desk`.
//
// NO LOGIN NEEDED (a stuck login is what most needs reporting): it waits for the node and the theme alone.
//
//   const report = await ctx.require("report");
//   await report.open({ from, what, why, log })   // from: "menu" | "task" | "stuck" | "trace"; what: the failed thing's own
//                                                 // words; why: its failure; log: { from, to, find } — the times (ms; to
//                                                 // null: still running) and a word of the trace lines it is about
//   report.sent()   report.onSent(fn)            // what this page sent since it started, newest first: [{ id, at, text, what,
//                                                // s: "sending" | "new" | "unsent", kept }] — kept: the account finds it by itself
//
// ON THE NETWORK, each part SEALED to support's key (`support-config`), so only its holder reads it — and the report
// itself its reporter too, the same one item (`letterOf`):
//   `reports <YYYY-MM>` (a chained bag)  the report: { k: "report", id, g, at, v, r, from, app, text, what, why, parts, back }
//   `report <id>` (its own bag)          its PARTS: { p: "details" | "picture", i, n, data } — and support's answers, sealed
//                                        to `back`, a key made for this report alone (`letterOf`)
// `g`: what the same problem met by others shares (the failure's words without names and numbers); none: the report's own.
// THE REPORT GOES FIRST, its parts after: a report without its picture says more than a picture that never came.
export const refOfMonth = (month, k = 0) => (k ? `reports ${month} #${k}` : `reports ${month}`);
export const refOfReport = id => `report ${id}`;
export const monthOf = at => new Date(at).toISOString().slice(0, 7);
const TEXT_MAX = 3000;
const DETAILS_MAX = 21000;
const PART = 11000; // bytes of a part before base64: sealed, it is within a bag's item (16 KiB)
const PICTURE_MAX = 11 * PART;

// THE SAME PROBLEM, whoever met it: its words without what is this person's (quoted titles, ids, numbers).
export const alike = t => String(t ?? "").replace(/[“"][^”"]*[”"]/g, "…").replace(/\b(?=\w*\d)\w{6,}\b/g, "…").replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();

// ONE REPORT, STORED ONCE, OPENED BY TWO (owner 12-25: "we should just use one copy with reference"). Its SECRET `x` (32
// bytes) gives a one-time key and the report's own key; the item is LOCK ‖ BODY: the body sealed to the report's key, the
// lock that key's secret sealed to support with the one-time key. Whoever holds `x` finds the item by its first bytes
// (`head`) and opens it; to everyone else it is noise that names nobody. (For SEVERAL readers — content, reported to the
// moderators: `report-item` — a lock for each, all with that one-time key: as many as begin with the same bytes.)
// WHERE `x` COMES FROM: one of SLOTS a month the account works out from a key only it is given (`secretIn`), so it finds
// its reports with nothing saved; a page that was not given that key yet (its login stuck) draws one, and saves it later.
export const LOCK = 32 + 24 + 32 + 16;
export const SLOTS = 128;

const secs = ms => (ms == null ? "?" : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const words = e => (typeof e.what === "string" ? e.what : e.what ? JSON.stringify(e.what) : "");
// THE LINES SENT: those the report is about (`log`: a little before it to a little after), else the last three minutes —
// and every failure of the page; the newest kept when there are too many.
export function linesOf(events, started, log, max) {
  const now = Date.now();
  const from = (log?.from ?? now - 180000) - 5000;
  const to = (log?.to ?? now) + 5000;
  const bad = e => !!e.bad || /\b(failed|refused|fault|lost|unreadable)\b/i.test(e.step);
  const find = log?.find ? String(log.find).toLowerCase() : null;
  const picked = [];
  let size = 0;
  const seen = new Set();
  const take = list => {
    for (const e of [...list].reverse()) {
      if (seen.has(e)) continue;
      const line = `${new Date(started + e.t).toISOString().slice(11, 23)}  ${e.step}  ${words(e).slice(0, 300)}${e.ms != null ? `  (${secs(e.ms)})` : ""}`;
      const n = new TextEncoder().encode(line).length + 1;
      if (size + n > max) return;
      seen.add(e);
      size += n;
      picked.push([e.t, line]);
    }
  };
  const near = events.filter(e => started + e.t >= from && started + e.t <= to);
  if (find) take(near.filter(e => `${e.step} ${words(e)}`.toLowerCase().includes(find)));
  take(events.filter(bad).slice(-40));
  take(near);
  return picked.sort((a, b) => a[0] - b[0]).map(x => x[1]);
}

export async function start(ctx) {
  const [{ glue, bytes, hex, within, WAIT, standing, whenAnswers }, bags, theme, fault] = await Promise.all(["node", "bags", "theme", "fault"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const Core = glue.CraftworksCore;
  const enc = new TextEncoder();
  const random = n => crypto.getRandomValues(new Uint8Array(n));
  // The page's log, from its first line (`ctx.on` tells what was before too), and when it started.
  const events = [];
  const started = () => ctx.startedAt?.() ?? Date.now() - performance.now();
  ctx.on(e => (events.push(e), events.length > 6000 && events.splice(0, 1000)));

  const style = document.createElement("style");
  style.textContent = `@layer components {
    .cw-rep { padding: 0; gap: 0; max-height: min(760px, calc(100dvh - 32px)); overflow: hidden; }
    .cw-rep[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
    .cw-rep header { display: flex; align-items: center; justify-content: space-between; padding: var(--cw-space-4) var(--cw-space-4) 0 var(--cw-space-5); }
    .cw-rep header h2 { margin: 0; }
    .cw-rep .in { overflow-y: auto; padding: var(--cw-space-3) var(--cw-space-5) var(--cw-space-4); display: grid; gap: var(--cw-space-4); align-content: start; }
    .cw-rep .about { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px var(--cw-space-3); margin: 0; }
    .cw-rep .about .cw-i { grid-row: 1 / span 2; color: var(--cw-danger); margin-top: 2px; }
    .cw-rep .about b { font-weight: 600; overflow-wrap: anywhere; } .cw-rep .about span { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
    .cw-rep label.say { display: grid; gap: 6px; font-weight: 600; }
    .cw-rep textarea { min-height: 116px; resize: vertical; padding: 10px 12px; font-weight: 400; box-sizing: border-box; width: 100%; }
    .cw-rep .pic { display: flex; align-items: center; gap: var(--cw-space-3); min-width: 0; }
    .cw-rep .pic label { position: relative; display: inline-flex; align-items: center; gap: 6px; }
    .cw-rep .pic label input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
    .cw-rep .pic label:focus-within { outline: 2px solid var(--cw-accent); outline-offset: 1px; }
    .cw-rep .pic img { max-width: 160px; max-height: 100px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); display: block; }
    .cw-rep .pic span { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-rep .mine { justify-self: start; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-rep details summary { cursor: pointer; font-weight: 600; font-size: var(--cw-text-sm); padding: 2px 0; }
    .cw-rep pre { margin: var(--cw-space-2) 0 0; padding: var(--cw-space-3); max-height: 260px; overflow: auto; background: var(--cw-chrome); border-radius: var(--cw-radius-sm); font-size: var(--cw-text-xs); line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
    .cw-rep footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--cw-space-2); padding: var(--cw-space-3) var(--cw-space-5) var(--cw-space-4); border-top: 1px solid var(--cw-line); }
    .cw-rep footer p { flex: 1 1 220px; margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-rep footer p.bad { color: var(--cw-danger); }
    .cw-rep .sent { display: grid; justify-items: start; gap: var(--cw-space-2); padding: var(--cw-space-3) 0; }
    .cw-rep .sent > .cw-i { font-size: var(--cw-text-2xl); color: var(--cw-ok); } .cw-rep .sent p { margin: 0; max-width: 52ch; }
    @media (max-width: 640px) { .cw-rep { width: 100%; max-width: 100%; margin: auto 0 0; border-radius: var(--cw-radius) var(--cw-radius) 0 0; border-width: 1px 0 0; max-height: 92dvh; }
      .cw-rep header { padding-left: var(--cw-gutter); } .cw-rep .in, .cw-rep footer { padding-inline: var(--cw-gutter); } .cw-rep footer .cw-btn { flex: 1; } .cw-rep footer p { flex-basis: 100%; } .cw-rep textarea { font-size: 1rem; } }
  }`;
  document.head.append(style);

  // WHAT GOES WITH THE WORDS, as text: read by the person before it goes, and by support after, the very same.
  async function detailsOf(log) {
    const v = await within(ctx.optional("report: the page's health", () => ctx.pageHealth?.(), () => null), WAIT.hint, null);
    const pairs = o => Object.entries(o ?? {}).map(([k, n]) => `${k} ${n}`).join(", ");
    const head = [
      `Release ${ctx.siteV ?? "?"}${v?.loader ? `, loader ${v.loader}` : ""}`,
      `Page ${ctx.route}${ctx.sub ? `/${ctx.sub}` : ""}, open for ${secs(performance.now())}`,
      `Browser ${navigator.userAgent}`,
      `Window ${innerWidth} × ${innerHeight}${matchMedia("(pointer: coarse)").matches ? ", touch" : ""}`,
      ...(v
        ? [
            Object.keys(v.steps ?? {}).length && `Start: ${Object.entries(v.steps).map(([k, t]) => `${k} ${secs(t)}`).join(", ")}`,
            v.routes?.length && `Pages opened: ${v.routes.map(r => `${r.r} ${r.out}${r.settled != null ? ` ${secs(r.settled)}` : ""}`).join(", ")}`,
            `The node: ${standing().s}, for ${secs(standing().ms)}`,
            v.reconnects && `Lost its node ${v.reconnects} time(s)`,
            v.open?.length && `Waiting now: ${v.open.map(w => `${w.what} ${secs(w.ms)}`).join(", ")}`,
            v.waits?.length && `Slowest questions: ${v.waits.slice(0, 8).map(w => `${w.what} ×${w.n}, longest ${secs(w.max)}, unanswered ${w.timeouts}`).join("; ")}`,
            Object.keys(v.refused ?? {}).length && `Refused by the node: ${pairs(v.refused)}`,
            Object.keys(v.saves ?? {}).length && `Saves: ${Object.entries(v.saves).map(([k, s]) => `${k} ×${s.n}, refused ${s.refused}, longest ${secs(s.max)}`).join("; ")}`,
            Object.keys(v.unansweredSaves ?? {}).length && `Saves unanswered: ${pairs(v.unansweredSaves)}`,
            Object.keys(v.faults ?? {}).length && `Faults: ${pairs(v.faults)}`,
          ]
        : []),
    ].filter(Boolean).map(l => l.slice(0, 1200));
    const top = head.join("\n");
    const lines = linesOf(events, started(), log, DETAILS_MAX - enc.encode(top).length - 100);
    return `${top}\n\nWhat the page did (UTC)\n${lines.join("\n")}`;
  }

  // A PICTURE made small enough to send (`PICTURE_MAX` bytes): its longest side and its quality brought down until it is.
  async function shrink(file) {
    const bmp = await createImageBitmap(file);
    for (const [side, q] of [[1600, 0.8], [1600, 0.6], [1280, 0.6], [1024, 0.55], [800, 0.5], [640, 0.45]]) {
      const s = Math.min(1, side / Math.max(bmp.width, bmp.height));
      const c = h("canvas", { width: Math.max(1, Math.round(bmp.width * s)), height: Math.max(1, Math.round(bmp.height * s)) });
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; // (JPEG has no see-through)
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, "image/jpeg", q));
      if (blob && blob.size <= PICTURE_MAX) return { bytes: new Uint8Array(await blob.arrayBuffer()), url: c.toDataURL("image/jpeg", q) };
    }
    throw new Error("That picture is too big to send. Try a smaller one.");
  }
  const b64 = u8 => {
    let s = "";
    for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192));
    return btoa(s);
  };

  // SENT: the report into its month's bags (tried again by its fault's kind: `fault.attempt`), then its parts.
  // → { id, mine: whether an answer can reach this person, parts: a promise (true: all of them went) }
  // TRIED AGAIN when the node refuses it too: on a busy node a refusal is often another request's (12-25: a report "not
  // sent" had arrived), and a bag that holds the item already takes nothing twice. `again()`: told before each new try.
  const REFUSED = { tries: 4, wait: () => 2500 };
  const policy = { bug: REFUSED, refused: REFUSED, transient: { tries: 2, wait: () => 2500 } };
  // (KEPT while the node does not answer, and sent once it does (onlyabrak, 2027-01-02: "Can't even send report"): the same item
  // again changes nothing. In this page's memory: a page here has no other store.)
  const lasting = { ...policy, transient: { tries: 200, wait: n => Math.min(2500 * 2 ** n, 60000) } };
  const quiet = () => ["silent", "lost"].includes(standing().s);
  let last = null; // the report as made, while it has not gone: sent again as the same one, never as a second
  const digest = async t => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t)));
  const letterOf = async x => {
    const once = await digest(`craftworks report once ${x}`);
    const seed = await digest(`craftworks report key ${x}`);
    return { x, once, seed, head: hex(Core.box_public(once)) };
  };
  const secretIn = async (key, month, n) => hex(await digest(`craftworks report ${key} ${month} ${n}`));
  const write = (l, readers, r) => {
    const body = Core.seal_to(Core.box_public(l.seed), enc.encode(JSON.stringify(r)), random(32));
    const item = new Uint8Array(LOCK * readers.length + body.length);
    readers.forEach((to, i) => item.set(Core.seal_to(to, l.seed, l.once), i * LOCK));
    item.set(body, LOCK * readers.length);
    return item;
  };
  // A LETTER for what is reported now: one of the account's own slots where its key is held here (`found`: it finds it by
  // itself), else drawn. (A key held already is taken without asking: the login build may be busy.) `of`: whose bags.
  const letterFor = async (me, at, of = "") => {
    const key = me && (await within(ctx.optional("report: a key held", ctx.require("access").then(a => a.held("reads")), () => null), WAIT.hint, null));
    return { letter: await letterOf(key ? await secretIn(key, of + monthOf(at), random(1)[0] % SLOTS) : hex(random(32))), found: !!key };
  };
  const open1 = (seed, p) => {
    try {
      return JSON.parse(new TextDecoder().decode(Core.open_with(seed, p)));
    } catch {
      return null;
    }
  };
  const locksOf = p => {
    const out = [];
    while (p.length >= (out.length + 1) * LOCK && headOf(p.subarray(out.length * LOCK)) === headOf(p)) out.push(p.subarray(out.length * LOCK, (out.length + 1) * LOCK));
    return out;
  };
  // …by its reporter (`letterOf`), and by support (its seed; a report from before 12-26 is sealed to it whole).
  const headOf = p => hex(p.subarray(0, 32));
  const readOwn = (l, p) => (headOf(p) === l.head ? open1(l.seed, p.subarray(LOCK * locksOf(p).length)) : null);
  const readAs = (support, p) => {
    const old = open1(support, p);
    if (old) return old;
    try {
      return open1(Core.open_with(support, p.subarray(0, LOCK)), p.subarray(LOCK));
    } catch {
      return null;
    }
  };

  // SENT FROM THIS PAGE, held here: shown (`reports`) whether or not the account answers (12-25, the first real report: a
  // login build stuck on the network, and the page of one's reports waited for it).
  const here = [];
  const sentFns = [];
  const mark = (r, more = null) => {
    if (more) Object.assign(r, more);
    else here.splice(0, here.length, r, ...here.filter(x => x.id !== r.id && x.s !== "unsent"));
    for (const f of sentFns) f();
  };
  // KEPT once the account answers, however long that takes: tried again while its node is silent or refuses.
  const LATER = { tries: 30, wait: n => Math.min(2000 * 2 ** n, 60000) };
  const keeping = { transient: LATER, "not-yet": LATER, refused: LATER };
  async function send({ from, what, why, text, details, picture }, again = () => {}) {
    const { support } = JSON.parse(new TextDecoder().decode(await ctx.require("support-config")));
    if (!/^[0-9a-f]{64}$/.test(support ?? "")) throw new Error("This site takes no reports.");
    const to = bytes(support);
    const seal = x => Core.seal_to(to, enc.encode(JSON.stringify(x)), random(32));
    // WHO, if this page knows by now (a login that hangs is not waited for: undefined, NOT KNOWN — null is nobody), and the
    // key an answer is sealed to: made for whoever may turn out to be logged in.
    const me = await within(ctx.optional("report: the account", ctx.require("space").then(s => s.account.strict()), () => undefined), WAIT.hint, undefined);
    const says = JSON.stringify([from, what, why, text, details, picture?.length]);
    if (last?.says !== says) {
      const at = Date.now();
      last = { says, from, what, details, id: hex(random(8)), ...(await letterFor(me, at)), at, item: null };
    }
    const { id, letter, found, at } = last;
    const seed = me === null ? null : letter.seed;
    const same = alike(why ? `${what ?? ""} | ${why}` : "");
    const g = same ? hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(same)))).slice(0, 8) : id.slice(0, 8);
    const parts = [];
    for (const [p, u8] of [["details", details ? enc.encode(details) : null], ["picture", picture]]) {
      const n = Math.ceil((u8?.length ?? 0) / PART);
      for (let i = 0; i < n; i++) parts.push({ p, i, n, data: b64(u8.subarray(i * PART, (i + 1) * PART)) });
    }
    const cut = (t, n) => (t ? String(t).slice(0, n) : null);
    const item = (last.item ??= write(letter, [to], { k: "report", id, g, at, v: String(ctx.siteV ?? "").slice(0, 12), r: String(me?.id ?? "").replace(/^did:craftec:/, "").slice(0, 8) || null, from, app: ctx.route, text: cut(text, TEXT_MAX), what: cut(what, 300), why: cut(why, 500), parts: parts.length, back: seed ? hex(Core.box_public(seed)) : null }));
    const mine = { id, at, text: cut(text, TEXT_MAX), what: cut(what, 300) };
    const shows = { ...mine, s: "sending", kept: me === null ? null : found };
    mark(shows);
    await fault.attempt("report", "sending a report", async n => (n && again(), await whenAnswers(), bags.chained((m, k) => bags.refAddress(refOfMonth(m, k)), monthOf(at), item, "sending a report", { sure: false, list: refOfMonth(monthOf(at)) })), { policy: lasting }).catch(e => (mark(shows, { s: "unsent" }), Promise.reject(e)));
    if (last?.id === id) last = null; // (another written meanwhile is its own)
    mark(shows, { s: "new" });
    // KEPT in the reporter's account: where it is and what opens it, never its words (`report-desk` shows them).
    const kept = seed && ctx.background("report: kept", fault.attempt("report", "keeping a report", async () => (await ctx.require("report-desk")).keep({ ...mine, x: letter.x }), { policy: keeping }).then(ok => ok && mark(shows, { kept: true })));
    const rest = (async () => {
      const address = await bags.refAddress(refOfReport(id));
      if (seed && !parts.length) await bags.drop(address, new Uint8Array(0), "making a report's bag"); // (where its answers go)
      for (const x of parts) {
        const sealed = seal(x);
        await fault.attempt("report", "sending a report's part", () => bags.drop(address, sealed, "sending a report's part"), { policy });
      }
      // (Its bag is there now: an answer coming while this page is open is heard.)
      if (seed) ctx.background("report: followed", Promise.all([ctx.require("report-desk"), kept]).then(([d]) => d.follow()));
      return true;
    })();
    return { id, mine: !!seed, known: !!me && found, parts: ctx.optional("report: its parts", rest, () => false) };
  }

  // THE FORM. What was typed stays until it is sent (closed by mistake, it is there when opened again).
  let typed = "";
  let shown = null;
  // SENT, and what comes of it.
  function showSent(d, { title, inside, foot, picture }, r) {
    typed = "";
    const more = h("p", { role: "status", textContent: picture ? "The picture is still going. Keep this page open a moment." : "" });
    title.textContent = "Report sent";
    inside.replaceChildren(h("div", { className: "sent" }, icon("check"),
      h("p", { textContent: r.known ? "Thank you. You can follow it in Your reports, and an answer shows in your notifications." : r.mine ? "Thank you. Your node is busy and has not opened your account yet. Keep this page open until it has, so an answer can reach you." : "Thank you. This page was not logged in, so an answer cannot reach you here." }), more));
    foot.replaceChildren(...(r.mine ? [h("button", { type: "button", className: "cw-btn", textContent: "Your reports", onclick: () => (d.close(), (location.hash = "#/reports")) })] : []), h("button", { type: "button", className: "cw-btn primary", textContent: "Done", onclick: () => d.close() }));
    ctx.background("report: its parts said", r.parts.then(all => (more.textContent = !all ? "Your words went, but the rest of it did not." : picture ? "The picture went too." : "")));
  }
  // KEPT, NOT SENT YET: said in the form, and a row of the header's list from now on (the row, or null).
  function showKept(d, { title, inside, foot, copied }) {
    title.textContent = "Report kept";
    inside.replaceChildren(h("div", { className: "sent" }, icon("check"),
      h("p", { textContent: `${quiet() ? "Your Freenet node is not answering" : "Your Freenet node is slow to answer"}, so your report is not sent yet. It is sent by itself as soon as the node takes it.` }),
      h("p", { textContent: "You can close this and go on. Keep this browser tab open until it is sent, because the report is kept only here." })));
    foot.replaceChildren(
      h("button", { type: "button", className: "cw-btn copy", textContent: "Copy it instead", onclick: e => ctx.background("report: copied", theme.copy(copied().filter(Boolean).join("\n\n")).then(() => (e.target.textContent = "Copied"))) }),
      h("button", { type: "button", className: "cw-btn primary", textContent: "Close", onclick: () => d.close() }));
    return ctx.optional("report: in the list", ctx.require("tasks").then(t => t.add({ id: `report:${Date.now()}`, what: "Sending your report", where: "Waiting for your Freenet node to take it" })), () => null);
  }
  async function open({ from = "menu", what = null, why = null, log = null } = {}) {
    if (shown?.open) return void shown.querySelector("textarea")?.focus();
    const say = h("textarea", { placeholder: "What you did, and what happened instead", maxLength: TEXT_MAX, value: typed, oninput: () => ((typed = say.value), ready()) });
    let picture = null;
    let details = null;
    const pic = h("div", { className: "pic" });
    const said = h("p", { role: "status" });
    const note = (t = "Sealed: only Craftworks support can read it. That is the people who run it, and the AI assistant that helps them fix things.", bad = false) => ((said.textContent = t), (said.className = bad ? "bad" : ""));
    const pick = async file => {
      if (!file) return;
      try {
        picture = await shrink(file);
        note();
      } catch (e) {
        note(ctx.say(e), true);
      }
      drawPic();
    };
    const drawPic = () =>
      pic.replaceChildren(
        ...(picture
          ? [h("img", { src: picture.url, alt: "The picture that will be sent" }), h("button", { type: "button", className: "cw-btn", textContent: "Remove", onclick: () => ((picture = null), drawPic()) })]
          : [h("label", { className: "cw-btn" }, icon("image"), "Add a picture", h("input", { type: "file", accept: "image/*", ariaLabel: "Add a picture", onchange: e => pick(e.target.files[0]) })), h("span", { textContent: matchMedia("(pointer: coarse)").matches ? "A screenshot helps." : "Or paste a screenshot." })]),
      );
    drawPic();
    const on = h("input", { type: "checkbox", className: "cw-switch", checked: true, onchange: () => drawSees() });
    const pre = h("pre", { tabIndex: 0, textContent: "Gathering what happened on this page…" });
    const sees = h("details", {}, h("summary", { textContent: "See what is sent" }), pre);
    const drawSees = () => (sees.hidden = !on.checked);
    // (Read as the form opens: what happened, not what opening the form did.)
    // (One not sent, opened again: with what it had, so that it goes as the same report.)
    const reading = Promise.resolve(last?.details && last.from === from && last.what === what ? last.details : detailsOf(log)).then(t => (pre.textContent = details = t));
    const go = h("button", { type: "button", className: "cw-btn primary", textContent: "Send" });
    const ready = () => (go.disabled = !say.value.trim() && !what);
    ready();
    const title = h("h2", { textContent: "Report a problem", id: "cw-rep-title" });
    // (What they reported before, and what became of it: once this page knows who they are.)
    const mine = h("button", { type: "button", className: "cw-flat mine", hidden: true, textContent: "Your reports", onclick: () => (d.close(), (location.hash = "#/reports")) });
    ctx.background("report: your reports", ctx.optional("report: the account", ctx.require("space").then(s => s.account()), () => null).then(me => (mine.hidden = !me)));
    const inside = h("div", { className: "in" },
      what ? h("p", { className: "about" }, icon("alert"), h("b", { textContent: what }), h("span", { textContent: why ?? "" })) : null,
      h("label", { className: "say" }, what ? "Anything to add?" : "What went wrong?", say),
      pic,
      h("div", {}, theme.setting("Include what this page did", "It helps find the cause. It can name your spaces, files and people.", on), sees),
      mine,
    );
    const cancel = h("button", { type: "button", className: "cw-btn", textContent: "Cancel", onclick: () => d.close() });
    const foot = h("footer", {}, said, cancel, go);
    note();
    const d = h("dialog", { className: "cw-sheet cw-rep" }, h("header", {}, title, h("button", { type: "button", className: "cw-btn icon", ariaLabel: "Close", onclick: () => d.close() }, icon("close"))), inside, foot);
    d.setAttribute("aria-labelledby", "cw-rep-title");
    d.addEventListener("paste", e => {
      const f = [...(e.clipboardData?.files ?? [])].find(x => x.type.startsWith("image/"));
      if (f) (e.preventDefault(), ctx.background("report: a picture pasted", pick(f)));
    });
    d.onclose = () => (d.remove(), shown === d && (shown = null));
    // (Another way out, where the node is slow or refuses.)
    const offerCopy = () =>
      foot.querySelector(".copy") || cancel.before(h("button", { type: "button", className: "cw-btn copy", textContent: "Copy it instead", onclick: e => ctx.background("report: copied", theme.copy([what, why, say.value.trim(), on.checked ? details : null].filter(Boolean).join("\n\n")).then(() => (e.target.textContent = "Copied"))) }));
    go.onclick = async () => {
      go.disabled = say.disabled = on.disabled = true;
      go.textContent = "Sending…";
      note("Sending…");
      // SLOW (12-25, a login stuck on frozen peers: sent after 5 s, 64 s, more): said, never a bare "Sending…".
      // (Or KEPT: whoever wrote it can go on, and it goes by itself. In the header's list until it has.)
      const words = say.value.trim();
      let task = null;
      const keep = () => {
        typed = "";
        task = showKept(d, { title, inside, foot, copied: () => [what, why, words, on.checked ? details : null] });
      };
      const slow = setTimeout(keep, quiet() ? 0 : 10000);
      try {
        if (on.checked) await reading;
        const r = await send({ from, what, why, text: words, details: on.checked ? details : null, picture: picture?.bytes ?? null }, () => task || note("Your node is busy. Still trying: keep this page open."));
        (await task)?.done({ what: "Sent your report", where: "" });
        if (shown === d || !task) showSent(d, { title, inside, foot, picture }, r);
      } catch (e) {
        if (task) {
          typed = words;
          d.close();
          return void (await task)?.fail(ctx.say(e), { what: "Your report was not sent", retry: () => open({ from, what, why, log }) });
        }
        // (Kept as typed; copied, it can go another way: a node that takes nothing takes no report either.)
        note(`Not sent, and nothing you wrote is lost. ${ctx.say(e).replace(/^sending a report: /, "").replace(/^./, c => c.toUpperCase())}`, true);
        say.disabled = on.disabled = false;
        go.textContent = "Try again";
        ready();
        offerCopy();
      } finally {
        clearTimeout(slow);
      }
    };
    shown = d;
    document.body.append(d);
    d.showModal();
    say.focus();
  }
  return { open, sent: () => here.map(r => ({ ...r })), onSent: f => sentFns.push(f), letterOf, letterFor, secretIn, write, locksOf, open1, headOf, readOwn, readAs, policy, keeping, LOCK, SLOTS, monthOf, refOfMonth, refOfReport };
}
