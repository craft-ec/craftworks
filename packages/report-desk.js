// REPORT DESK, a capability: what became of the problems people reported (`report` sends them) — for the REPORTER, theirs
// and support's answers; for SUPPORT (who holds the key reports are sealed to), every report, the same problem together,
// its progress, its fix and what the reporters are told. No UI (`reports`). The command line has the same desk over the
// same bags (tools/health-watch/src/bin/reports.rs): `folded` is written there too, and tools/report-fold.json tests both.
//
//   const desk = await ctx.require("report-desk");
//   await desk.mine()          // this account's reports, newest first: [{ id, at, text, what, s, say, fix, saidAt, unread }]
//   await desk.seen(id)        // its answer read
//   await desk.isSupport()     // does this account hold support's key?   await desk.setKey(hex)  // it does from now on
//   await desk.all()           // support: the problems [{ g, s, reports, notes, fix, at }], what needs work first
//   await desk.parts(id)       // support: { details, picture, got } (null: none, or not all of it here yet)
//   await desk.looked([[g, n]])   // support: the problems on screen, and how many reports of each: the bell lets them go
//   await desk.act(g, { s, note, say, fix, into })   // support: progress; `say` told to every reporter of it, with `s`
//   desk.onChange(fn)
//
// PROGRESS is a list of support's EVENTS (`report events <YYYY-MM>`, chained bags): each sealed to support's key and
// SIGNED with it (anyone can seal to it), so whoever holds the key — this page, the command line — reads one state and
// adds to it, and nobody else can. An ANSWER is sealed to the key its report carried: only support knows that key.
export const STATES = { again: "Reported again", new: "New", looking: "Being worked on", fixed: "Fixed", closed: "Closed" };
const ORDER = Object.keys(STATES);
const MONTHS = 3; // (this one and the two before)
export const refOfEvents = (month, k = 0) => (k ? `report events ${month} #${k}` : `report events ${month}`);
const SIGNED = "craftworks report event\n";

// REPORTS AND EVENTS → PROBLEMS. An event is about a problem `g`: `into` joins it to another; the newest `s` is where it
// stands. FIXED or closed, and reported since on a release not seen before it was: REPORTED AGAIN.
export function folded(reports, events) {
  const by = [...new Map(events.map(e => [e.id, e])).values()].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const into = new Map();
  for (const e of by) if (e.into !== undefined) into.set(e.g, e.into || null);
  const home = g => {
    const seen = new Set([g]);
    while (into.get(g) && !seen.has(into.get(g))) seen.add((g = into.get(g)));
    return g;
  };
  const all = new Map();
  for (const r of [...new Map(reports.map(r => [r.id, r])).values()].sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1))) {
    const g = home(r.g);
    if (!all.has(g)) all.set(g, { g, s: "new", reports: [], notes: [], fix: null, at: r.at });
    all.get(g).reports.push(r);
  }
  for (const e of by) {
    const x = all.get(home(e.g));
    if (!x) continue;
    if (e.note || e.say || e.s || e.fix) x.notes.push(e);
    if (e.fix) x.fix = e.fix;
    if (e.s) ((x.s = e.s), (x.sAt = e.at), (x.vs = e.vs ?? []));
    x.at = Math.max(x.at, e.at);
  }
  for (const x of all.values()) if ((x.s === "fixed" || x.s === "closed") && x.reports.some(r => r.at > x.sAt && !x.vs.includes(r.v))) x.s = "again";
  return [...all.values()].map(({ sAt, vs, ...x }) => x).sort((a, b) => ORDER.indexOf(a.s) - ORDER.indexOf(b.s) || b.at - a.at || (a.g < b.g ? -1 : 1));
}

export async function start(ctx) {
  const [{ glue, bytes, hex, idle, WAIT }, bags, storage, space, report, access] = await Promise.all(["node", "bags", "storage", "space", "report", "access"].map(n => ctx.require(n)));
  const Core = glue.CraftworksCore;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const { refOfMonth, refOfReport, monthOf } = report;
  const changed = [];
  const fire = () => changed.forEach(f => f());
  const random = n => crypto.getRandomValues(new Uint8Array(n));
  const json = t => {
    try {
      return JSON.parse(t);
    } catch {
      return null;
    }
  };
  const opened = (seed, p) => {
    try {
      return json(dec.decode(Core.open_with(seed, p)));
    } catch {
      return null; // (sealed to another key, or junk: a bag is anyone's to add to)
    }
  };
  const tableOf = async name => ((await space.account.strict()) ? storage.table(name) : null);
  const settled = async name => {
    const t = await tableOf(name);
    await t?.settled;
    if (t) held.add(name);
    return t;
  };
  const held = new Set(); // the tables opened here
  const rowsOf = t => t.rows().filter(r => r.value).map(r => [r.key, json(r.value)]).filter(([, v]) => v);

  // THE REPORTER's (table `reports`): a REFERENCE to each — { id, at, x, s, saidAt, seenAt }, `x` what opens the one item
  // support reads too (`report.letterOf`) — its words and its answers read from the network. (A row from before 12-26
  // holds the words, the last answer and `seed`: its item opens for support alone.) Answers are asked for while one may
  // still come: the newest 20 not closed, or not seen yet, of the last 90 days.
  // (→ false: nobody is logged in, so there is nowhere to keep it.)
  const keep = async r => {
    const t = await tableOf("reports");
    if (!t) return false;
    words.set(r.id, { text: r.text, what: r.what });
    await t.settled;
    // (There already — found by the account itself, perhaps answered: left as it is.)
    if (!t.rows().some(x => x.key === r.id && x.value)) await t.put(r.id, JSON.stringify({ id: r.id, at: r.at, x: r.x, s: "new" }));
    fire();
    return true;
  };
  const words = new Map(); // report → { text, what }, read or sent here
  const says = new Map(); // report → the last words support answered with
  const keyOf = async r => (r.x ? (await report.letterOf(r.x)).seed : bytes(r.seed));
  // THEIR REPORTS IN THE MONTHS' BAGS: the words of those the table names, and those it does not name — the save failed,
  // or the page was closed before it — found by the account's own secrets, and named now.
  async function gather(t) {
    const { key } = await access.key("reads");
    const rows = rowsOf(t).map(([, r]) => r).filter(r => r.x);
    for (const m of new Set([...months(), ...rows.map(r => monthOf(r.at))])) {
      const mine = await Promise.all([...rows.filter(r => monthOf(r.at) === m).map(r => r.x), ...(key ? await Promise.all(Array.from({ length: report.SLOTS }, (_, n) => report.secretIn(key, m, n))) : [])].map(report.letterOf));
      const by = new Map(mine.map(l => [l.head, l]));
      for (const p of await bags.chain(address(refOfMonth), m, "your reports", { list: refOfMonth(m) })) {
        const l = by.get(hex(p.subarray(0, 32)));
        const r = l && report.readOwn(l, p);
        if (isReport(r)) await ctx.optional("report-desk: a report found", keep({ id: r.id, at: r.at, x: l.x, text: r.text, what: r.what }), () => false);
      }
    }
    fire();
  }
  let gathering = null;
  const watched = new Set();
  const index = () => ctx.require("index");
  // IN THE BACKGROUND, ON EVERY PAGE, a table is opened only where the account has one (`storage.has`): for nearly
  // everybody neither is there, and asking for its key took places in a busy login build's queue (12-25) — and then once
  // the node is idle: a build stuck on the network has a question unanswered, so nothing is added to its queue.
  const opens = async name => {
    if (held.has(name)) return settled(name);
    if (!(await storage.has(name))) return null;
    await idle(WAIT.hint, 300000);
    return settled(name);
  };
  async function answers(made = false) {
    const t = made ? await settled("reports") : await opens("reports");
    if (!t) return;
    const open = rowsOf(t).map(([, r]) => r).filter(r => (r.s !== "closed" || (r.saidAt ?? 0) > (r.seenAt ?? 0)) && r.at > Date.now() - 90 * 86400e3).sort((a, b) => b.at - a.at).slice(0, 20);
    for (const r of open) {
      const ref = refOfReport(r.id);
      if (!watched.has(ref)) (watched.add(ref), ctx.background("report-desk: watch", (await index()).watch(ref, () => ctx.background("report-desk: an answer", answerOf(t, r.id)))));
      await ctx.background("report-desk: an answer", answerOf(t, r.id));
    }
  }
  async function answerOf(t, id) {
    const r = json(t.rows().find(x => x.key === id)?.value ?? "null");
    if (!r) return;
    const seed = await keyOf(r);
    const said = (await bags.read(await bags.refAddress(refOfReport(id)), "an answer to a report")).map(p => opened(seed, p)).filter(a => a?.k === "answer" && a.re === id && a.s in STATES).sort((a, b) => a.at - b.at);
    const last = said.at(-1);
    const say = said.filter(a => a.say).at(-1)?.say ?? null;
    const news = say !== (says.get(id) ?? null);
    if (say) says.set(id, say);
    if (last && last.at > (r.saidAt ?? 0)) await t.put(id, JSON.stringify({ ...r, s: last.s, saidAt: last.at, ...(r.x ? {} : { say }) }));
    else if (!news) return;
    fire();
  }
  const listOf = t => rowsOf(t).map(([id, { seed, x, ...r }]) => ({ ...r, ...words.get(id), say: says.get(id) ?? r.say ?? null, id, unread: (r.saidAt ?? 0) > (r.seenAt ?? 0) })).sort((a, b) => b.at - a.at);
  const mine = async () => {
    const t = await settled("reports");
    if (!t) return [];
    // (Once a page: the words, what was never saved, and the answers no longer asked for.)
    gathering ??= ctx.background("report-desk: gathered", gather(t).then(() => Promise.all(rowsOf(t).filter(([id, r]) => r.x && r.saidAt && !says.has(id)).map(([id]) => answerOf(t, id)))).then(() => answers(true)).then(() => {
      // (A month's bag that did not answer: asked again.)
      if (rowsOf(t).some(([id, r]) => r.x && !words.has(id))) setTimeout(() => ((gathering = null), fire()), 30000);
    }));
    return listOf(t);
  };
  const seen = async id => {
    const t = await settled("reports");
    const r = json(t?.rows().find(x => x.key === id)?.value ?? "null");
    if (r && (r.saidAt ?? 0) > (r.seenAt ?? 0)) (await t.put(id, JSON.stringify({ ...r, seenAt: r.saidAt })), fire());
  };

  // SUPPORT's: its key in their account (table `support`, sealed as every table), and each report kept there once read —
  // a bag nobody asks for is one a node may drop.
  const seedOf = async () => {
    const t = await settled("support");
    const k = t?.rows().find(r => r.key === "key")?.value;
    return k ? bytes(k) : null;
  };
  const isSupport = async () => !!(await seedOf());
  async function setKey(text) {
    const k = String(text ?? "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(k)) throw new Error("That is not a support key: it is 64 letters and numbers.");
    const { support } = JSON.parse(dec.decode(await ctx.require("support-config")));
    if (hex(Core.box_public(bytes(k))) !== support) throw new Error("That key does not open this site's reports.");
    await (await tableOf("support")).put("key", k);
    fire();
  }
  const months = () => {
    const d = new Date();
    return Array.from({ length: MONTHS }, (_, i) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  };
  const address = ref => (m, k) => bags.refAddress(ref(m, k));
  const eventOf = (seed, p) => {
    const x = opened(seed, p);
    if (typeof x?.m !== "string" || !/^[0-9a-f]{128}$/.test(x.sig ?? "")) return null;
    return Core.verify_with(Core.public_of(seed), enc.encode(SIGNED + x.m), bytes(x.sig)) ? json(x.m) : null;
  };
  const isReport = r => r?.k === "report" && /^[0-9a-f]{16}$/.test(r.id ?? "") && /^[0-9a-f]{8}$/.test(r.g ?? "") && Number.isFinite(r.at);
  // Read once, then again when one of its bags changed (`index.watch`) or something was added here.
  let known = null;
  function load() {
    return (known ??= (async () => {
      const seed = await seedOf();
      if (!seed) return { reports: [], events: [] };
      const t = await settled("support");
      const kept = Object.fromEntries(rowsOf(t));
      const got = await Promise.all(months().flatMap(m => [bags.chain(address(refOfMonth), m, "the reports", { strict: true, list: refOfMonth(m) }), bags.chain(address(refOfEvents), m, "the reports' progress", { strict: true, list: refOfEvents(m) })]));
      const reports = new Map();
      const events = new Map();
      for (const [k, v] of Object.entries(kept)) k.startsWith("r/") ? reports.set(v.id, v) : k.startsWith("e/") && events.set(v.id, v);
      const fresh = [];
      got.forEach((items, i) => {
        for (const p of items) {
          const x = i % 2 ? eventOf(seed, p) : report.readAs(seed, p);
          if (i % 2 ? !x?.id : !isReport(x)) continue;
          const at = i % 2 ? events : reports;
          if (!at.has(x.id)) (at.set(x.id, x), fresh.push([`${i % 2 ? "e" : "r"}/${x.id}`, x]));
        }
      });
      // (One at a time: many rows waiting at once are what fills a table — 12-25.)
      if (fresh.length) ctx.background("report-desk: kept", (async () => { for (const [k, x] of fresh) await t.put(k, JSON.stringify(x)); })());
      for (const ref of [refOfMonth(months()[0]), refOfEvents(months()[0])])
        if (!watched.has(ref)) (watched.add(ref), ctx.background("report-desk: watch", (await index()).watch(ref, () => ((known = null), fire()), { list: true })));
      return { reports: [...reports.values()], events: [...events.values()] };
    })().catch(e => ((known = null), Promise.reject(e))));
  }
  const all = async () => {
    const { reports, events } = await load();
    return folded(reports, events);
  };
  async function parts(id) {
    const seed = await seedOf();
    const got = (await bags.read(await bags.refAddress(refOfReport(id)), "a report's parts", { strict: true })).map(p => opened(seed, p)).filter(x => x?.p);
    const whole = p => {
      const xs = got.filter(x => x.p === p).sort((a, b) => a.i - b.i);
      return xs.length && xs.length === xs[0].n ? Uint8Array.from(xs.map(x => atob(x.data)).join(""), c => c.charCodeAt(0)) : null;
    };
    const [details, picture] = [whole("details"), whole("picture")];
    // (A picture is a stranger's bytes: shown as a JPEG and nothing else.)
    return { details: details && dec.decode(details), picture: picture?.[0] === 0xff && picture[1] === 0xd8 ? `data:image/jpeg;base64,${btoa(Array.from(picture, c => String.fromCharCode(c)).join(""))}` : null, got: got.length };
  }
  // LOOKED AT (row `looked` of `support`: problem → how many of its reports were there): the bell tells of a problem until
  // it was on screen, not until somebody works on it, and again once it is reported again (owner 12-30: "Reports has 1
  // notification that never goes away": one new report that needs no answer).
  const lookedIn = t => json(t?.rows().find(r => r.key === "looked")?.value ?? "null") ?? {};
  async function looked(shown) {
    const t = await settled("support");
    if (!t) return;
    const was = lookedIn(t);
    const more = shown.filter(([g, n]) => n > (was[g] ?? 0));
    if (!more.length) return;
    await t.put("looked", JSON.stringify({ ...was, ...Object.fromEntries(more) }));
    fire();
  }
  async function act(g, { s, note, say, fix, into } = {}) {
    const seed = await seedOf();
    if (!seed) throw new Error("This account does not hold the support key.");
    const x = (await all()).find(p => p.g === g);
    if (!x) throw new Error("That report is not here.");
    const e = { id: hex(random(8)), g, at: Date.now(), by: "support", ...(s ? { s, vs: [...new Set(x.reports.map(r => r.v))] } : {}), ...(note ? { note } : {}), ...(say ? { say } : {}), ...(fix ? { fix } : {}), ...(into !== undefined ? { into } : {}) };
    const m = JSON.stringify(e);
    const sealed = Core.seal_to(Core.box_public(seed), enc.encode(JSON.stringify({ m, sig: hex(Core.sign_with(seed, enc.encode(SIGNED + m))) })), random(32));
    await bags.chained(address(refOfEvents), new Date(e.at).toISOString().slice(0, 7), sealed, "a report's progress", { sure: false, list: refOfEvents(new Date(e.at).toISOString().slice(0, 7)) });
    (await load()).events.push(e);
    fire();
    // ITS REPORTERS TOLD: where it stands, and what is said to them (never a note).
    if (s || say)
      for (const r of x.reports.filter(r => /^[0-9a-f]{64}$/.test(r.back ?? "")))
        await bags.drop(await bags.refAddress(refOfReport(r.id)), Core.seal_to(bytes(r.back), enc.encode(JSON.stringify({ k: "answer", re: r.id, at: e.at, s: s ?? (x.s === "again" ? "looking" : x.s), say: say ?? null })), random(32)), "answering a report");
  }

  // TOLD IN THE BELL (`activity`): an answer not read; for support, the new problems not looked at yet (`looked`), here
  // or on another of their devices.
  const heard = new WeakSet();
  let bell = [];
  const ring = async tell => {
    const t = await opens("reports");
    const out = (t ? listOf(t) : []).filter(r => r.unread).map(r => ({ id: `report/${r.id}`, where: "Your report", count: 1, at: r.saidAt, by: null, text: r.say ? `${STATES[r.s]}: ${r.say}` : `${STATES[r.s]}: ${r.what ?? r.text ?? "see Your reports"}`, route: `#/reports/${r.id}` }));
    if ((await opens("support")) && (await isSupport())) {
      const t = await settled("support");
      if (!heard.has(t)) {
        heard.add(t);
        let was = JSON.stringify(lookedIn(t));
        t.onChange(() => was !== (was = JSON.stringify(lookedIn(t))) && fire());
      }
      const seen = lookedIn(t);
      const fresh = (await all()).filter(x => (x.s === "new" || x.s === "again") && x.reports.length > (seen[x.g] ?? 0));
      if (fresh.length) out.push({ id: "reports", where: "Reports", count: fresh.length, at: fresh[0].at, by: null, text: fresh[0].reports[0].text || fresh[0].reports[0].what || "", route: "#/reports/all" });
    }
    bell = out;
    tell();
  };
  ctx.background("report-desk: the bell", ctx.require("activity").then(a => {
    const tell = a.also(() => bell);
    changed.push(() => ctx.background("report-desk: the bell", ring(tell)));
    ctx.background("report-desk: the bell", ring(tell));
  }));
  ctx.background("report-desk: answers", answers());
  addEventListener("craftworks:auth", () => ((known = null), (gathering = null), (bell = []), ctx.background("report-desk: answers", answers().then(fire))));
  return { keep, follow: () => answers(true), mine, seen, isSupport, setKey, all, parts, looked, act, onChange: f => changed.push(f), STATES };
}
