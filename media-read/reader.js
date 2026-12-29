// SITE READER: MEDIA BY LINK, in a published site (its `media.js`; `site-build` puts it in a site that has any). Video,
// songs and large pictures stay where they are on Freenet; this reads them by their address through the visitor's own
// node, checking every piece (`media-read`: the `files` crate). Builder's code, the same in every site — and THE ONLY code
// in one: the policy it sets before anything else says so, so nothing else in the page could run even if it got there.
//
// NOT A PACKAGE of the app: a plain script. `sites` fills in the two names in quotes when it publishes: the reader
// (base64), and the id of the contract that holds a file's pieces.
/*! Made with Craftworks Builder. Its source, and the licences of the work of others in it (THIRD-PARTY-LICENSES.txt):
    https://github.com/craft-ec/craftworks */
const only = document.createElement("meta");
only.httpEquiv = "Content-Security-Policy";
only.content = "script-src 'wasm-unsafe-eval'";
document.head.append(only);
const GEN = 16; // pieces that make a part of a file
const LEAF = 192; // parts an index page lists
const FAN = 7000; // index pages one above lists
const AT_ONCE = 32;
const bytesOf = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16));
const hex = b => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
const PIECES = bytesOf("@PIECES@");
const reader = WebAssembly.instantiate(Uint8Array.from(atob("@READER@"), c => c.charCodeAt(0))).then(m => m.instance.exports);
let X = null; // the reader, once it is there
// (Bytes go in by their address, and their length where the reader asks for it: `many`.)
const many = b => ((b.long = true), b);
function call(f, ...given) {
  const held = [];
  const args = given.flatMap(v => {
    if (!(v instanceof Uint8Array)) return [v];
    const at = X.alloc(v.length);
    new Uint8Array(X.memory.buffer).set(v, at);
    held.push([at, v.length]);
    return v.long ? [at, v.length] : [at];
  });
  const r = X[f](...args);
  for (const h of held) X.dealloc(...h);
  return r;
}
function take(n) {
  if (n < 0) throw new Error("not what it should be");
  return new Uint8Array(X.memory.buffer, X.result(), n).slice();
}

// ── THE NODE: one connection; each piece asked for once, asked again where it is slow, and given up on in the end ──
let socket = null;
const waiting = new Map(); // a contract's id → who waits for it
const line = [];
let out = 0;
let read = 0; // bytes, all together
// (An answer: 12 bytes of head, the contract's id, then — after its code's id, or not — the length and the state.)
function answer(data) {
  const b = new Uint8Array(data);
  const v = new DataView(data);
  if (b.length < 44 || v.getUint32(0, true) || v.getUint32(4, true)) return;
  const done = waiting.get(hex(b.subarray(12, 44)));
  if (!done) return;
  if (v.getUint32(8, true)) return done(null);
  const at = [76, 77, 44, 45].find(i => b.length > i + 8 && i + 8 + Number(v.getBigUint64(i, true)) === b.length);
  done(at && b[at + 8] === 2 ? b.slice(at + 8 + 33) : null);
}
const dial = () =>
  (socket ??= new Promise((yes, no) => {
    const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/v1/contract/command?encodingProtocol=native`);
    s.binaryType = "arraybuffer";
    s.onopen = () => yes(s);
    s.onerror = s.onclose = () => ((socket = null), no(new Error("no node")));
    s.onmessage = e => answer(e.data);
  }));
// (A silent answer held playback for 10 to 15 s: asked again after 2.5 s, and once more.)
function asked(id, s) {
  const f = new Uint8Array(43);
  f.set([1, 0, 0, 0, 2]);
  f.set(id, 8);
  return new Promise(yes => {
    const again = () => dial().then(s2 => s2.send(f), () => null);
    const timers = [setTimeout(again, 2500), setTimeout(again, 6000), setTimeout(() => end(undefined), 14000)];
    const end = v => (timers.forEach(clearTimeout), waiting.delete(hex(id)), yes(v));
    waiting.set(hex(id), end);
    s.send(f);
  });
}
async function one(id) {
  for (let i = 0; i < 2; i++) {
    const s = await dial().catch(() => null);
    if (!s) {
      await new Promise(r => setTimeout(r, 1500));
      continue;
    }
    const got = await asked(id, s);
    if (got) return (read += got.length), got;
    if (got === null && i) return null;
  }
  return null;
}
function next() {
  while (out < AT_ONCE && line.length) {
    out++;
    line.shift()().finally(() => (out--, next()));
  }
}
const get = (id, first) => new Promise(yes => (line[first ? "unshift" : "push"](() => one(id).then(yes)), next()));

// ── A FILE: its index, then its parts, each rebuilt from any 16 of its pieces ──
const split = b => Array.from({ length: b.length / 32 }, (_, i) => b.slice(i * 32, i * 32 + 32));
async function indexOf(ref) {
  const key = bytesOf(ref.key);
  const piece = async h => {
    const b = await get(take(call("at_hash", PIECES, key, h)), true);
    if (!b) throw new Error("gone");
    return many(b);
  };
  const top = bytesOf(ref.root);
  const r = take(call("root", key, top, await piece(top)));
  const d = new DataView(r.buffer);
  const [size, chunk, kids] = [Number(d.getBigUint64(1, true)), d.getUint32(9, true), split(r.slice(13))];
  const known = new Map();
  const at = async (level, n) => {
    if (level === r[0]) return kids[n];
    const p = Math.floor(n / FAN);
    const id = `${level + 1}/${p}`;
    if (!known.has(id)) known.set(id, at(level + 1, p).then(async h => split(take(call("inner", key, h, await piece(h))))));
    return (await known.get(id))[n % FAN];
  };
  const leaves = new Map();
  const leaf = async n => {
    const h = await at(0, n);
    const b = take(call("leaf", key, size, n, h, await piece(h)));
    const lists = [];
    for (let i = 0; i < b.length; i += 1 + b[i] * 33) lists.push(b.slice(i + 1, i + 1 + b[i] * 33));
    return lists;
  };
  // The pieces of part `g`: each its number and its hash.
  const pieces = async g => {
    const n = Math.floor(g / LEAF);
    if (!leaves.has(n)) leaves.set(n, leaf(n));
    return (await leaves.get(n))[g % LEAF];
  };
  return { key, size, chunk, pieces };
}
// A WHOLE PART: as many pieces as it needs, and the spare ones where those are slow or gone.
async function partOf(f, g) {
  const l = await f.pieces(g);
  const dec = call("dec_new", f.key, f.size, g, many(l.slice()));
  const js = [];
  for (let i = 0; i < l.length; i += 33) js.push(l[i]);
  const spare = js.splice(Math.min(GEN, Math.ceil(f.size / f.chunk) - g * GEN));
  let done = false;
  const ask = async j => {
    const b = await get(take(call("at_frag", PIECES, f.key, g, j)));
    if (b && !done) done = !!call("dec_add", dec, j, many(b));
  };
  let late;
  await new Promise(yes => {
    let left = js.length;
    const run = j => ask(j).then(() => (done || --left === 0) && yes());
    js.forEach(run);
    late = setTimeout(() => {
      if (!done) (left += spare.length), spare.splice(0).forEach(run);
    }, 900);
  });
  clearTimeout(late);
  if (!done) await Promise.all(spare.splice(0).map(ask));
  if (!done) throw new Error("gone");
  const plain = take(call("dec_plain", dec));
  call("dec_free", dec);
  return plain;
}
// (Kept by their number, the oldest let go; one that failed is asked for again.)
function kept(most, make) {
  const all = new Map();
  const of = n => {
    if (!all.has(n)) {
      const p = make(n);
      all.set(n, p);
      p.then(null, () => all.delete(n));
      while (all.size > most) all.delete(all.keys().next().value);
    }
    return all.get(n);
  };
  return Object.assign(of, { has: n => all.has(n) });
}
async function opened(ref) {
  X ??= await reader;
  const f = await indexOf(ref);
  const part = kept(6, g => partOf(f, g));
  const whole = async i => (await part(Math.floor(i / GEN))).slice((i % GEN) * f.chunk, ((i % GEN) + 1) * f.chunk);
  // A FEW CHUNKS are read alone; half a part or more, or a chunk not back in 1.5 s, by its whole part.
  const single = async i => {
    const g = Math.floor(i / GEN);
    const b = await get(take(call("at_frag", PIECES, f.key, g, i % GEN)), true);
    return b ? take(call("chunk", f.key, f.size, many((await f.pieces(g)).slice()), i, many(b))) : null;
  };
  const alone = kept(64, async i => {
    const slow = new Promise(r => setTimeout(r, 1500, null));
    return (await Promise.race([single(i).catch(() => null), slow])) ?? whole(i);
  });
  async function range(a, z) {
    z = Math.min(z, f.size);
    const o = new Uint8Array(z - a);
    const is = [];
    const per = {};
    for (let i = Math.floor(a / f.chunk); i * f.chunk < z; i++) is.push(i), (per[Math.floor(i / GEN)] = (per[Math.floor(i / GEN)] ?? 0) + 1);
    const most = i => per[Math.floor(i / GEN)] * 2 >= Math.min(GEN, Math.ceil(f.size / f.chunk) - Math.floor(i / GEN) * GEN);
    await Promise.all(is.map(async i => {
      const p = await (part.has(Math.floor(i / GEN)) || most(i) ? whole(i) : alone(i));
      const s = i * f.chunk;
      o.set(p.subarray(Math.max(0, a - s), z - s), Math.max(0, s - a));
    }));
    return o;
  }
  return { size: f.size, range };
}
const files = new Map();
function open(ref) {
  if (!files.has(ref.root)) {
    const p = opened(ref);
    files.set(ref.root, p);
    p.then(null, () => files.delete(ref.root));
  }
  return files.get(ref.root);
}
const all = async ref => {
  const f = await open(ref);
  return f.range(0, f.size);
};

// ── PICTURES: the small one in the site is shown at once; the whole one takes its place when it is near ──
const near = new IntersectionObserver(
  seen => {
    for (const e of seen.filter(x => x.isIntersecting)) {
      const img = e.target;
      near.unobserve(img);
      const ref = JSON.parse(img.dataset.link);
      all(ref).then(b => ((img.src = URL.createObjectURL(new Blob([b], { type: ref.type }))), (img.dataset.state = "whole")), () => (img.dataset.state = "gone"));
    }
  },
  { rootMargin: "600px" },
);
document.querySelectorAll("img[data-link]").forEach(i => near.observe(i));

// ── VIDEO AND SONGS: nothing is read until play is pressed; then a few seconds at a time, the quality following the link ──
const MS = window.ManagedMediaSource ?? window.MediaSource;
const AHEAD = 24; // seconds read before they are shown
const buffered = v => {
  for (let i = 0; i < v.buffered.length; i++) if (v.currentTime >= v.buffered.start(i) - 0.3 && v.currentTime <= v.buffered.end(i)) return v.buffered.end(i) - v.currentTime;
  return 0;
};
function streamed(v, m, levels, ms) {
  const sb = ms.addSourceBuffer(levels[0].mime);
  const put = b => new Promise((yes, no) => ((sb.onupdateend = yes), (sb.onerror = no), sb.appendBuffer(b)));
  const heads = new Map();
  const st = { level: 0, of: -1, speed: 0, next: 0, busy: false };
  // (The best this link has carried so far, one step up at a time.)
  const pick = () => {
    const best = st.speed ? levels.findLastIndex(r => r.bitrate < st.speed * 0.7) : 0;
    st.level = Math.max(0, best < st.level ? best : Math.min(best, st.level + 1));
    return levels[st.level];
  };
  async function step() {
    const r = pick();
    const i = Math.max(0, r.index.segments.findLastIndex(s => s.t <= st.next + 0.05));
    const [now, then, was] = [r.index.segments[i], r.index.segments[i + 1], st.next];
    const file = await open(r.ref);
    const [t0, b0] = [performance.now(), read];
    if (then) file.range(then.start, then.end).catch(() => null); // (the one after, already on its way)
    if (!heads.has(st.level)) heads.set(st.level, await file.range(0, r.index.init));
    const b = await file.range(now.start, now.end);
    const took = performance.now() - t0;
    if (took > 30 && read > b0) st.speed = st.speed ? st.speed * 0.5 + (((read - b0) * 8000) / took) * 0.5 : ((read - b0) * 8000) / took;
    if (st.next !== was) return true; // (moved elsewhere meanwhile)
    if (st.of !== st.level) {
      sb.changeType?.(r.mime);
      await put(heads.get(st.level));
      st.of = st.level;
    }
    await put(b);
    if (then) st.next = then.t;
    else if (!sb.updating) ms.endOfStream();
    return !!then;
  }
  async function pump() {
    if (st.busy || ms.readyState !== "open") return;
    st.busy = true;
    try {
      while (buffered(v) < AHEAD && (await step()));
    } finally {
      st.busy = false;
    }
  }
  const gone = () => (v.parentElement.dataset.state = "gone");
  v.addEventListener("seeking", () => {
    if (!buffered(v)) {
      st.next = v.currentTime;
      if (ms.readyState === "ended") ms.duration = m.duration;
    }
    pump().catch(gone);
  });
  v.addEventListener("timeupdate", () => pump().catch(gone));
  return pump();
}
async function load(v, ref) {
  const m = /craftworks.*json/.test(ref.type) ? JSON.parse(new TextDecoder().decode(await all(ref))) : null;
  const can = m?.renditions.filter(r => r.index?.segments && MS?.isTypeSupported(r.mime));
  const levels = ["av1", "hevc", "avc", "aac"].map(c => can?.filter(r => r.codec === c)).find(l => l?.length);
  if (!levels) return void (v.src = URL.createObjectURL(new Blob([await all(ref)], { type: ref.type })));
  const ms = new MS();
  v.disableRemotePlayback = true;
  v.src = URL.createObjectURL(ms);
  await new Promise(r => ms.addEventListener("sourceopen", r, { once: true }));
  ms.duration = m.duration;
  await streamed(v, m, levels.sort((a, b) => a.bitrate - b.bitrate), ms);
}
for (const box of document.querySelectorAll("[data-play]")) {
  const button = box.querySelector("button");
  const v = box.querySelector("video,audio");
  button.addEventListener("click", async () => {
    button.disabled = true;
    box.dataset.state = "opening";
    try {
      await load(v, JSON.parse(box.dataset.play));
      button.remove();
      v.controls = true;
      v.hidden = false;
      box.dataset.state = "open";
      await v.play().catch(() => null);
    } catch {
      box.dataset.state = "gone";
      button.disabled = false;
    }
  });
}
