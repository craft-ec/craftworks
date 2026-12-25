// A VOUCH MADE AND WITHDRAWN on a person's card (docs/REPUTATION.md), on a site published WITH the token (no
// CRAFTWORKS_TOKEN=off, so the beacon runs): A (fx) opens B's card, vouches (the button asks once more), the button
// says so, B (fy) reads A's signed vouch, A withdraws and B reads that. On a site with the token OFF: no button, and
// no word about reputation on the card.
//   node k110-vouch.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
async function open(port) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await traced(p, `${port}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/chat`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
try {
  const [A, B] = await Promise.all([open(17691), open(17692)]);
  [A.did, B.did] = await Promise.all([register(A, `${fresh}1`, { say }), register(B, `${fresh}2`, { say })]);
  const on = !(await A.ev(async () => (await app.require("beacon")).status().off));
  say(`the token is ${on ? "ON" : "OFF"} on this site`);
  const card = async () => {
    await A.ev(async did => { const person = await app.require("person"); person.close(); await person.open({ getBoundingClientRect: () => ({ left: 300, bottom: 200 }) }, did); }, B.did);
    await A.f.locator(".cw-person button", { hasText: "Message" }).waitFor({ timeout: 60000 });
  };
  const text = () => A.f.locator(".cw-person").innerText();
  const vouchButton = A.f.locator(".cw-person button", { hasText: /vouch/i });
  if (!on) {
    await card();
    check("no Vouch button and no reputation on the card", (await vouchButton.count()) === 0 && !/reputation/i.test(await text()), await text());
  } else {
    // (A fresh site's clock starts at its first step: a vouch is stamped by it.)
    say(`the clock: ${await until("the beacon is read", () => A.ev(async () => (await app.require("beacon")).status().height), 180000)}`);
    await card();
    const press = async () => { await vouchButton.click(); await A.p.waitForTimeout(300); };
    await press();
    check("the button asks once more", /Confirm/.test(await vouchButton.innerText()), await text());
    await press();
    await until("the button says vouched", async () => /Vouched/.test(await vouchButton.innerText().catch(() => "")), 90000).catch(() => null);
    check("vouched, and the card says so", /Vouched/.test(await vouchButton.innerText().catch(() => "")), await text());
    await A.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/k110-vouched-${fresh}.png` });
    const seen = want => until(`B reads A's vouch ${want ? "" : "withdrawn"}`, () => B.ev(async ([a, b, want]) => {
      const Core = (await app.require("node")).glue.CraftworksCore;
      const its = (await (await app.require("vouch")).of(a)).map(x => Core.vouch_item_read(x)).filter(v => v?.to === b);
      return its.some(v => v.on === want) ? { n: its.length } : null;
    }, [A.did, B.did, want]), CROSS_DEVICE_MS, { every: 2000 }).catch(e => ({ error: e.message }));
    const made = await seen(true);
    check("B reads the signed vouch", !made.error, made);
    // (Withdrawn at once, no second question.)
    await press();
    await until("the button offers Vouch again", async () => /^Vouch$/.test(await vouchButton.innerText().catch(() => "")), 90000).catch(() => null);
    check("withdrawn, and the card says so", /^Vouch$/.test(await vouchButton.innerText().catch(() => "")), await text());
    const gone = await seen(false);
    check("B reads it withdrawn", !gone.error, gone);
  }
} catch (e) {
  check("the probe ran to its end", false, e.message);
}
await b.close();
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
