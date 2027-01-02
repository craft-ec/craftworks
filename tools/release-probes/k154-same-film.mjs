// THE SAME FILM UPLOADED TWICE (`video-copy`, `files`): A's (fx) film is stored without its pieces ever reaching the
// network (an old upload that lost them all): it does not play. B (fy) uploads the same file: the same id, the same
// address, and A's entry plays again for a visitor (fz), sought in as well. Once with every piece taken at the first ask,
// once with some refused then. A film that has to be encoded, and one encoded before copying was there, play as before.
//   node k154-same-film.mjs <fresh>          (needs ffmpeg)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
async function open(port, label, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
// A film of its own each time (`seed`): 24 s at 640×360, key frames as the usual encoder leaves them, a second of them noise.
const film = (seed, ...more) => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `testsrc2=s=640x360:r=24:d=24`, "-f", "lavfi", "-i", "sine=440:d=24", "-vf", `noise=alls=20:allf=t:all_seed=${seed}`, "-c:v", "libx264", "-preset", "veryfast", "-b:v", "1200k", "-pix_fmt", "yuv420p", "-c:a", "aac", ...more, "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"], { maxBuffer: 1 << 27 }).toString("base64");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);

// UPLOADED: made by the studio and listed. `lost`: every piece of it is said to be stored and is not (`refuse`: which
// asks were refused at first): only the post itself is there.
// (`studio`: another version's code of it.)
const upload = (u, { film, title, lost = null, studio: other = null }) => u.ev(async ({ film, title, lost, code, other }) => {
  const at = performance.now();
  const file = new File([Uint8Array.from(atob(film), c => c.charCodeAt(0))], `${title}.mp4`, { type: "video/mp4" });
  let studio = await app.require("video-studio");
  let manifest = null, said = null;
  if (lost || other) {
    const load = async t => (await import(URL.createObjectURL(new Blob([t], { type: "text/javascript" })))).start;
    const ctx = over => ({ require: async n => over[n] ?? app.require(n), optional: async (_w, p, f) => { try { return await p; } catch (e) { return f(e); } }, background: (_w, p) => Promise.resolve(p).catch(() => null), total: (_w, _e, f) => f, cache: (m, k, f) => (m.has(k) || m.set(k, f()), m.get(k)), log() {}, failed: (_w, e) => console.error("probe", e) });
    const quiet = { lifecycle: { job() {} }, items: { list: async () => [], onChange() {} } };
    if (other) studio = await (await load(other))(ctx(quiet));
    const node = await app.require("node");
    let n = 0;
    const none = lost && await (await load(code.files))(ctx({ node: { ...node, ask: async () => ({ kind: lost.refuse.includes(n++) ? "refused" : "put" }) } }));
    const files = lost && { ...none, put: async (f, o) => (/json$/.test(f.type) && (said = JSON.parse(await f.text())).at && (manifest = said), none.put(f, o)) };
    if (lost) studio = await (await load(code.studio))(ctx({ files, ...quiet }));
  }
  const ref = await studio.make(file, { public: true, app: "video" });
  const m = manifest ?? await (await app.require("video-player")).manifest(ref);
  const item = await (await app.require("items")).submit({ kind: "video", title, body: "", files: [ref], audience: "public", meta: {} });
  return { item, vid: m.vid, first: { ...m.renditions[0], index: m.renditions[0].index.segments.length }, made: m.renditions.map(r => `${r.codec} ${r.height}`), pending: m.pending.map(r => `${r.codec} ${r.height}`), ref, ms: Math.round(performance.now() - at), size: file.size };
}, { film, title, lost, other, code: lost && { files: readFileSync(new URL("../../packages/files.js", import.meta.url), "utf8"), studio: readFileSync(new URL("../../packages/video-studio.js", import.meta.url), "utf8") } });

// PLAYED by `u`, from the item as it finds it: how, and whether it goes on at the start and at each place sought.
const plays = (u, item, places = [0, 17.5, 9.2]) => u.ev(async ({ item, places }) => {
  const [items, player] = await Promise.all(["items", "video-player"].map(n => app.require(n)));
  const it = await items.get(item);
  if (!it) return { why: "the item is not found" };
  const v = document.body.appendChild(Object.assign(document.createElement("video"), { muted: true }));
  let why = "";
  const at = performance.now();
  const how = await Promise.race([player.play(v, it.files[0], { onNote: n => (why = n || why) }).catch(e => ((why = e.message), null)), new Promise(r => setTimeout(() => r(null), 60000))]);
  const ok = [];
  if (how) for (const t of places) {
    v.currentTime = t;
    v.play().catch(() => {});
    const end = Date.now() + 15000;
    while (!(v.currentTime > t + 0.4 && v.currentTime < t + 5) && Date.now() < end) await new Promise(r => setTimeout(r, 100));
    ok.push(v.currentTime > t + 0.4 && v.currentTime < t + 5);
  }
  const got = { how, ok, why, picture: `${v.videoWidth}x${v.videoHeight}`, ms: Math.round(performance.now() - at) };
  v.remove();
  return got;
}, { item, places });
// (Each place 15 s at most; what cannot play at all is known at the first.)
const good = r => r.ok?.length === 3 && r.ok.every(Boolean);

const [A, B, G] = await Promise.all([open(17691, "A", "#/settings"), open(17692, "B", "#/settings"), open(17693, "G", "#/")]);
// (Someone still logged in on a node, from a probe before: out first.)
for (const u of [A, B]) {
  if (!(await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false))) continue;
  await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await u.p.reload();
  await pageReady(u.p);
}
await Promise.all([register(A, `${fresh}1`, { say: () => {} }), register(B, `${fresh}2`, { say: () => {} })]);
say("registered");
if (!process.env.REST) for (const [n, what, refuse] of [[1, "every piece taken at once", []], [2, "some refused at first", [1, 7]]]) {
  const x = film(seed + n);
  const old = await upload(A, { film: x, title: `Old ${n}`, lost: { refuse } });
  check(`${what}: copied, not encoded`, old.first.copied && old.made.length === 1, { made: old.made, pending: old.pending, bitrate: old.first.bitrate });
  const before = await plays(A, old.item, [0]);
  check(`${what}: the old entry, its pieces lost, does not play`, !good(before), before);
  const again = await upload(B, { film: x, title: `New ${n}` });
  check(`${what}: the same film has the same id and address`, again.vid === old.vid && again.first.ref.root === old.first.ref.root && again.first.ref.key === old.first.ref.key && again.ref.root !== old.ref.root && again.ref.base?.root === old.ref.base?.root, { old: old.first.ref.root, again: again.first.ref.root, ms: again.ms, size: again.size });
  for (const [who, u] of [["the new one, for a visitor", G]]) check(`${what}: ${who}`, good(await plays(u, again.item)));
  const t = Date.now();
  let r;
  await until("the old entry plays", async () => good((r = await plays(G, old.item))), 240000, { every: 3000 }).catch(() => {});
  check(`${what}: the OLD entry plays again, for a visitor`, good(r), { ...r, after: `${Math.round((Date.now() - t) / 1000)} s` });
}

// WHAT HAS TO BE ENCODED, all of it or the rest. (A headless browser has no hardware encoder: its software one is let in.)
await B.ev(() => {
  const soft = ({ hardwareAcceleration, ...c }) => c;
  const [can, set] = [VideoEncoder.isConfigSupported.bind(VideoEncoder), VideoEncoder.prototype.configure];
  VideoEncoder.isConfigSupported = c => (/^(av01|hvc1|hev1)/.test(c.codec) ? Promise.resolve({ supported: false, config: c }) : can(soft(c)));
  VideoEncoder.prototype.configure = function (c) { return set.call(this, soft(c)); };
});
let r;
const far = await upload(B, { film: film(seed + 3, "-g", "999", "-keyint_min", "999", "-sc_threshold", "0"), title: "One key frame" });
check("a film with one key frame is encoded", !far.first.copied && far.first.codec === "avc" && !far.ref.base, { made: far.made, pending: far.pending });
check("... and plays", good((r = await plays(G, far.item))), r);
if (process.env.OLD_STUDIO) {
  // (Its sound at 48 kHz: at another rate that version's Opus plays in no Chrome, where there is no AAC encoder.)
  const was = await upload(B, { film: film(seed + 6, "-ar", "48000"), title: "From before", studio: readFileSync(process.env.OLD_STUDIO, "utf8") });
  check("a film the version before made", !was.first.copied && !was.ref.base, { made: was.made });
  check("... plays", good((r = await plays(G, was.item))), r);
}
const av1 = await upload(B, { film: film(seed + 4, "-c:v", "libsvtav1", "-preset", "10", "-g", "120", "-b:v", "500k"), title: "An AV1 film" });
check("an AV1 film is posted in H.264, which everyone plays, its own still to add", !av1.first.copied && av1.made.join() === "avc 360" && av1.pending.join() === "av1 360", { made: av1.made, pending: av1.pending });
check("... and plays", good((r = await plays(G, av1.item))), r);
// A LARGER FILM: posted in a small version, itself added behind it; its item then names both, and its base.
const big = await upload(B, { film: film(seed + 5, "-s", "1280x720", "-b:v", "4M"), title: "A larger film" });
check("a larger film is posted in a smaller version, itself still to add", !big.first.copied && big.made.join() === "avc 360" && big.pending.join() === "avc 720" && !big.ref.base, { made: big.made, pending: big.pending, ms: big.ms });
const now = item => B.ev(async item => {
  const it = await (await app.require("items")).get(item);
  const m = await (await app.require("video-player")).manifest(it.files[0]);
  return { made: m.renditions.map(r => `${r.codec} ${r.height}`), pending: m.pending.length, source: !!m.source, base: it.files[0].base?.root };
}, item);
let n = null;
await until("itself added", async () => (n = await now(big.item)).pending === 0, 90000, { every: 2000 }).catch(() => {});
check("... added, no original kept, its base named", n?.made.join() === "avc 360,avc 720" && !n.source && !!n.base, n);
await until("the visitor has it", async () => good((r = await plays(G, big.item))), 60000).catch(() => {});
check("... and plays", good(r), r);
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
