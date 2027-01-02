// CONTENT REPORTED TO THE MODERATORS (`report-item`, `moderators`, `moderation-desk`, `moderation-page`; 01-02): an item
// reported from its menu, what the moderator reads and decides, gone for everyone and said on its page, its uploader told
// why, another look, undone, left as it is, and the list of moderators. M (fx) is the first moderator, T (fy) uploads, R (fz)
// reports, then is a visitor.
//   node k191-moderation.mjs <fresh, 6 or more>        (SHOTS=<dir>: pictures)
// THE SITE MUST NAME M: the first run makes the accounts, writes MODERATORS_CONFIG's file and stops (exit 3); publish to the
// three nodes again with MODERATORS_CONFIG=<that file>, and run it again. (A node keeps who is logged in.)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : (JSON.stringify(got) ?? "").slice(0, 700)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await traced(p, `${port}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.go = async h => (await u.ev(h => { location.hash = h; }, h), await p.waitForTimeout(900));
  u.find = async sel => { for (const x of p.frames()) if (await x.locator(sel).first().isVisible().catch(() => false)) return x.locator(sel).first(); return null; };
  u.at = (sel, ms = 60000) => until(sel, () => u.find(sel), ms, { every: 300 });
  // (Only what is seen: an app left stays on the page, hidden.)
  u.texts = async sel => (await Promise.all(p.frames().map(f => f.locator(sel).evaluateAll(es => es.filter(e => e.checkVisibility()).map(e => e.innerText)).catch(() => [])))).flat();
  u.all = async () => (await u.texts("body")).join("\n");
  u.sees = async (want, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms; await p.waitForTimeout(400)) if (await want().catch(() => false)) return true; return false; };
  u.shot = async name => SHOTS && (await p.waitForTimeout(900), await p.screenshot({ path: `${SHOTS}/${name}.png` }));
  return u;
}
let done = false;
const { writeFileSync } = await import("node:fs");
const who = async (u, pin, called) => (await u.ev(() => app.require("space").then(s => s.account()).then(a => a?.id ?? null)).catch(() => null)) ?? register(u, pin, { say, called });
try {
  const [M, T, R] = await Promise.all([open(17691, "#/"), open(17692, "#/board"), open(17693, "#/discover/board")]);
  const [m, t, r] = await Promise.all([who(M, "2468101", "Mona"), who(T, "1357911", "Tomas"), who(R, "9753124", "Rina")]);
  const first = await M.ev(async () => (await app.require("moderators")).holders()[0]?.did ?? null);
  if (first !== m) {
    // (Closed only once each name is saved: another node reads it.)
    for (const [u, did, name] of [[T, m, "Mona"], [R, t, "Tomas"], [M, r, "Rina"]])
      await until(`${name}'s name read on another node`, () => u.ev(async ([d, n]) => String(await (await app.require("directory")).name(d)).startsWith(n), [did, name]), 120000, { every: 2000 });
    const file = process.env.MODERATORS_CONFIG ?? "/tmp/moderators.json";
    writeFileSync(file, JSON.stringify({ list: m }));
    say(`the site names ${first} as its first moderator, not this one: publish again with MODERATORS_CONFIG=${file}, then run this again`);
    await b.close();
    process.exit(3);
  }
  const make = title => until(`${title} made`, () => T.ev(x => app.require("items").then(i => i.submit({ kind: "post", title: x, body: "What he says from minute 12.", files: [], audience: "public", board: null, meta: {} })), title).catch(e => (say(title, e.message.split("\n")[0]), null)), 90000, { every: 3000 });
  const [harbour, market] = [`Harbour talk ${fresh}`, `Night market ${fresh}`];
  await make(harbour), await make(market);
  const refs = await until("their references", () => T.ev(async ([d, a, z]) => { const its = await (await app.require("items")).list({ by: d }, "new", "post", { window: "all" }); const of = x => its.find(i => i.title === x)?.ref; return of(a) && of(z) ? [of(a), of(z)] : null; }, [t, harbour, market]), 60000);
  const page = (u, ref) => u.go(`#/board/p/${ref}`);
  const listed = (u, title) => u.ev(async x => (await (await app.require("items")).feed({ home: true }, { kinds: ["post"], sort: "new", window: "all" })).some(i => i.title === x), title);

  // 1. REPORTED, from its menu.
  check("the reporter sees both in everyone's list", await R.sees(async () => (await listed(R, harbour)) && (await listed(R, market)), 90000));
  const report = async (ref, why, words) => {
    await page(R, ref);
    await (await R.at(".cw-more .dots")).click();
    await (await R.at(".more-menu button:text-is('Report…')")).click();
    await (await R.at(`.cw-rpi input[value=${why}]`)).check();
    await (await R.at(".cw-rpi textarea")).fill(words);
    await R.shot(`1-form-${why}`);
    await (await R.at(".cw-rpi button[type=submit]")).click();
    check(`reported (${why})`, await R.sees(async () => (await R.texts(".cw-rpi")).join().includes("Report sent"), 60000), await R.texts(".cw-rpi"));
    await R.shot("2-sent");
    await (await R.at(".cw-rpi button:text-is('Done')")).click();
  };
  await report(refs[0], "hate", "From minute 12 he calls for people to be attacked.");
  check("a report alone hides nothing", await listed(T, harbour));
  await page(R, refs[0]);
  await (await R.at(".cw-more .dots")).click();
  await (await R.at(".more-menu button:text-is('Report…')")).click();
  check("a second one is not sent", await R.sees(async () => (await R.texts(".cw-rpi")).join().includes("You reported this already")), await R.texts(".cw-rpi"));
  await (await R.at(".cw-rpi button:text-is('Done')")).click();
  await page(T, refs[0]);
  await (await T.at(".cw-more .dots")).click();
  check("its own uploader has no Report", await T.sees(async () => (await T.texts(".more-menu")).join().length > 0) && !(await T.texts(".more-menu")).join().includes("Report"), await T.texts(".more-menu"));
  await T.go("#/board");
  check("what is private can't be reported", await T.ev(async () => { const i = await app.require("items"); const ref = await i.submit({ kind: "post", title: "Mine alone", body: "x", files: [], audience: "private", board: null, meta: {} }); const at = ref?.ref ?? ref; return !(await i.placeOf(at)).public && !(await (await app.require("report-item")).may(at, "post")); }));
  const list = await R.ev(async x => (await app.require("bundles")).make("Evening", null, { audience: "public", playlist: true, members: x }), refs);
  await R.go("#/reports");
  check("Your reports: it waits for a moderator", await R.sees(async () => (await R.all()).includes("Waiting for a moderator") && (await R.all()).includes(harbour)), (await R.all()).slice(0, 500));

  // 2. THE MODERATOR reads it, and confirms.
  const decide = async (title, button, words = null) => {
    await M.go("#/moderation");
    await (await M.at(`.mdp .list a:has-text("${title}")`, 90000)).click();
    await M.at(".mdp .item form");
    if (words) await (await M.at(".mdp form textarea")).fill(words);
    await M.shot(`3-moderation-${button.split(" ")[0].toLowerCase()}`);
    await (await M.at(`.mdp form button:text-is("${button}")`)).click();
  };
  // (THE FIRST REPORT OF A MONTH makes its bag: a page open before is asking for what is not there yet, each time later than the last (5, 15, 45, 135 s … 15 min).)
  check("the bell tells the moderator", await M.sees(async () => M.ev(async () => (await app.require("activity")).recent().some(x => x.where === "Moderation")), 240000), await M.ev(async () => (await app.require("activity")).recent().map(x => x.text)));
  await M.go("#/moderation");
  await (await M.at(`.mdp .list a:has-text("${harbour}")`, 90000)).click();
  check("closed until it is opened", await M.sees(async () => (await M.texts(".mdp .closed")).join().includes("Kept closed until you open it")) && !(await M.all()).includes("What he says from minute 12"), await M.texts(".mdp .read"));
  check("the words are there, and who said them is not", (await M.texts(".mdp .read")).join().includes("calls for people to be attacked") && !(await M.texts(".mdp .read")).join().includes("Rina"));
  await (await M.at(".mdp .closed button")).click();
  check("opened there", await M.sees(async () => (await M.all()).includes("What he says from minute 12")));
  await decide(harbour, "Confirm and hide for everyone", "Calls for violence, from 12:05 to 13:40.");
  check("it is among the decided", await M.sees(async () => (await M.texts(".mdp .stands")).join().includes("Hidden for everyone")), await M.texts(".mdp .read"));

  // 3. GONE for everyone else; its page says so, with nothing to press.
  check("out of the reporter's list, with no reload", await R.sees(async () => !(await listed(R, harbour)) && (await listed(R, market)), 120000));
  await page(R, refs[0]);
  check("its link says it was removed", await R.sees(async () => (await R.all()).includes("Removed from Craftworks")), (await R.all()).slice(0, 400));
  check("…with no way past it, and none of its words", !(await R.all()).includes("Show anyway") && !(await R.all()).includes("What he says from minute 12"));
  await R.shot("4-removed");
  await R.go(`#/bundle/p/${list}`);
  check("a list it is in does not name it", await R.sees(async () => (await R.all()).includes(market), 60000) && !(await R.all()).includes(harbour), (await R.all()).slice(0, 400));
  await R.go("#/reports");
  check("Your reports: hidden for everyone", await R.sees(async () => (await R.all()).includes("Hidden for everyone")), (await R.all()).slice(0, 400));
  await R.shot("5-your-reports");

  // 4. ITS UPLOADER sees it, and why; asks for another look.
  check("the bell tells the uploader", await T.sees(async () => T.ev(async () => (await app.require("activity")).recent().some(x => x.text.startsWith("Something you shared is hidden"))), 90000), await T.ev(async () => (await app.require("activity")).recent().map(x => x.text)));
  await page(T, refs[0]);
  check("the uploader reads why", await T.sees(async () => { const x = await T.all(); return x.includes("Hidden from everyone but you") && x.includes("Calls for violence, from 12:05 to 13:40.") && x.includes("What he says from minute 12"); }), (await T.all()).slice(0, 500));
  await T.shot("6-uploader");
  check("…and the bell lets it go", await T.sees(async () => T.ev(async ref => !(await app.require("activity")).recent().some(x => decodeURIComponent(x.route ?? "").includes(ref)), refs[0]), 60000));
  await (await T.at(".cw-removed button")).click();
  await (await T.at(".cw-rpi textarea")).fill("It is a quote from a play.");
  await (await T.at(".cw-rpi button[type=submit]")).click();
  check("another look asked for", await T.sees(async () => (await T.texts(".cw-rpi")).join().includes("Sent"), 60000), await T.texts(".cw-rpi"));
  await (await T.at(".cw-rpi button:text-is('Done')")).click();
  await M.go("#/moderation");
  check("the moderator has it again", await M.sees(async () => (await M.texts(".mdp .list")).join().includes("Another look asked for"), 90000), await M.texts(".mdp .list"));
  await page(R, refs[0]);
  await R.sees(async () => (await R.all()).includes("Removed from Craftworks"));
  await decide(harbour, "Show it again");
  check("back in everyone's list", await R.sees(async () => listed(R, harbour), 120000));
  check("…and its page opens, where it was said to be removed", await R.sees(async () => (await R.all()).includes("What he says from minute 12")));
  const note = async () => (await T.all()).includes("Hidden from everyone but you");
  check("the uploader's open page: the note goes", await T.sees(async () => !(await note())));
  await M.ev(async ([ref, by]) => (await app.require("moderators")).decide(ref, "hide", { why: "illegal", say: "", author: by, kind: "post" }), [refs[0], t]);
  check("…and comes, with no reload", await T.sees(note));
  await M.ev(async ref => (await app.require("moderators")).decide(ref, "open"), refs[0]);
  await T.go("#/reports");
  check("the uploader is told", await T.sees(async () => (await T.all()).includes("Shown again")), (await T.all()).slice(0, 400));

  // 5. LEFT AS IT IS.
  await report(refs[1], "rating", "");
  await decide(market, "Dismiss");
  await R.go("#/reports");
  check("Your reports: not confirmed", await R.sees(async () => (await R.all()).includes("Not confirmed"), 120000), (await R.all()).slice(0, 400));
  check("…and it is still listed", await listed(R, market));

  // 6. THE LIST: another moderator, who decides; taken off, what they decided stands.
  await M.go("#/moderation/moderators");
  await (await M.at(".mdm .cw-pick input")).fill(t);
  await (await M.at(".mdm form button[type=submit]")).click();
  check("a second moderator", await M.sees(async () => (await M.texts(".mdm ul")).join().includes("Tomas")), await M.texts(".mdm"));
  await M.shot("7-moderators");
  await T.go("#/moderation/decided");
  check("their page opens", await T.sees(async () => (await T.texts(".mdp .list")).join().includes(market), 120000), (await T.all()).slice(0, 400));
  await T.ev(async ([ref, by]) => (await app.require("moderators")).decide(ref, "hide", { why: "rating", say: "Adult.", author: by, kind: "post" }), [refs[1], t]);
  check("what they confirm is hidden too", await R.sees(async () => !(await listed(R, market)), 120000));
  await M.ev(async did => (await app.require("moderators")).unname(did), t);
  check("taken off: it stays hidden, in their name", (await M.ev(async ref => (await app.require("moderators")).hidden(ref), refs[1]))?.by === t);
  check("…and they decide nothing more", await T.sees(async () => T.ev(async ref => (await app.require("moderators")).decide(ref, "open").then(() => false, e => /only a moderator/.test(e.message)), refs[1]), 120000));

  // 7. A VISITOR, logged out, on a page just opened.
  await R.ev(async () => void (await app.require("auth")).logout()).catch(() => {});
  await R.p.waitForTimeout(3000);
  const V = await open(17693, `#/board/p/${refs[1]}`);
  check("just opened by its link: removed", await V.sees(async () => (await V.all()).includes("Removed from Craftworks"), 90000), (await V.all()).slice(0, 400));
  check("…to one who is not logged in", await V.ev(async () => !(await (await app.require("space")).account())), await V.ev(async () => (await (await app.require("space")).account())?.id));
  check("…and out of everyone's list", !(await listed(V, market)));
  await M.p.setViewportSize({ width: 390, height: 844 });
  await M.go(`#/moderation/item/${encodeURIComponent(refs[1])}`);
  await M.at(".mdp .stands");
  await M.shot("8-phone");
  check("nothing wider than the phone", (await M.ev(() => document.documentElement.scrollWidth)) <= 390);
  done = true;
} catch (e) {
  check("the probe ran to its end", false, e.message);
}
say(done && !fails.length ? "RESULT PASS" : `RESULT FAIL: ${fails.join(" · ")}`);
await b.close();
process.exit(fails.length ? 1 : 0);
