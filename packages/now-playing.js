// NOW PLAYING, a service (the page's: `apphost` HOST): what plays, whatever app is open, and its QUEUE. An app's frame
// ends when its app is left, and what played in it (12-25: a song stopped on going back to the list it was opened from).
// - AN AUDIO plays HERE, always. Shown by `player-window`, and on a cover by `media-view`, both through the same MEDIA
//   (`media`, below): it reads and is driven as an <audio> is.
// - A VIDEO plays on its page, on its picture there, driven from here as an audio is (`lend`: the same queue, the same
//   bar), and goes on HERE, in `player-window`'s small window, once its page is left; opened again, its page has it back
//   (`takeBack`).
//
//   const now = await ctx.require("now-playing");
//   const m = now.media({ file, item, outside, list })   // as an <audio>: paused, currentTime, duration, volume, muted,
//       // playbackRate, buffered, play(), pause(), its events; and `m.mine` (it is what plays; a "mine" event),
//       // `m.quality` ({ levels, now, chosen } or null; a "quality" event), `m.choose(i | null)`,
//       // `m.steps` ({ prev, next }; a "steps" event), `m.step(±1)`, `m.note`, `m.at` (the element it lives as long as)
//       // list: the items' references it was opened from, in order: what "next" is
//   await now.play({ file, item, outside }, { at, list })   // on a gesture; without `file`: the item's own
//   await now.playAll(refs, { shuffle })   // a whole list, from its first that opens (or any one)
//   await now.toggle() · step(±1) · seek(seconds) · set({ volume, muted, rate, quality }) · close()
//   await now.enqueue({ item, outside }, { next })   // after all the rest, or as the next one; nothing playing: played
//   now.queue() → { list: [{ id, item, file, outside }], pos, shuffle, repeat: "off"|"all"|"one" } · now.called(entry) → { title, sub, cover, href }
//   now.jump(id) · now.move(id, ±1) · now.drop(id) · now.shuffle(on) · now.repeat(how) · now.stage(el)   (the page's own)
//   await now.onChange(fn)   // fn({ key, n, paused, at, sent, length, rate, volume, muted, waiting, buffered, note, steps });
//                            // dropped once it gives back false (an app's frame gone); gives back how to stop
//   await now.hush()         // something else plays now: paused (its `n` given back)
//   await now.inSight(id, key, seen, alive)   // a cover with the controls of `key` is on the screen: no bar then
//   await now.takeBack(key)  // a video opened on its page again: where it was here, { at, paused } (here it ends), or null;
//                            // with `spec` ({ file, item }), a long one not here: { at, from: true }, where it was left before
//   await now.recent(kinds)  // the long ones half played: [{ ref, at, of, played, kind }] (seconds in, its length, when), the last first
//   await now.forget(ref, back)   // one of them taken off that list; `back` (as `recent` gave it): put back
//   await now.showQueue()    // the queue shown, or put away
//   now.lend(video, { file, item, outside, list })   // a page's <video>: it goes on here once that page is left
//   now.track() → { key, title, sub, cover, href, item, file, kind, outside, video, away } | null (away: a video on its page) · now.show() → its page's picture brought into view · now.covered() → true | false  (the page's own)
export const keyOf = f => f?.root ?? f?.inline?.slice(0, 64) ?? null;

// Its place in the track between two tellings (they come about four times a second): as its clock runs.
export const placeAt = (s, t = Date.now()) => {
  const at = s.paused || s.waiting ? s.at : s.at + ((t - s.sent) / 1000) * s.rate;
  return Math.max(0, s.length ? Math.min(at, s.length) : at);
};

// THE MEDIA: the same in the page and in an app's frame (where `cap` is the page's, by messages).
export function frame(cap, ctx) {
  function media({ file, item = null, outside = null, list = null }) {
    const key = keyOf(file);
    const m = new EventTarget();
    let s = null; // what it is told of itself, while it is what plays
    let kept = { at: 0, volume: 1, muted: false, rate: 1 }; // where it was left, when it is not
    let held = 0; // a place just asked for: what was told before it is not taken
    let stop = null;
    let seen = false;
    let last = {};
    const tell = (...names) => names.forEach(n => m.dispatchEvent(new Event(n)));
    const run = (what, p) => ctx.background(`now-playing: ${what}`, p);
    const at = () => (s ? placeAt(s) : kept.at);
    const told = given => {
      // (Its element left the page — another drawn in its place —: nothing more is told to it.)
      if (m.at?.isConnected) seen = true;
      else if (seen) return void stop?.();
      const mine = !!given && given.key === key;
      const was = s;
      if (!mine) {
        if (was) (kept = { ...kept, at: at() }), (s = null);
        if (given) kept = { ...kept, volume: given.volume, muted: given.muted };
      } else {
        s = Date.now() < held && Math.abs(placeAt(given) - at()) > 1 ? { ...given, at: at(), sent: Date.now() } : given;
        m.note = s.note;
      }
      const next = { mine, paused: m.paused, waiting: m.waiting, length: m.duration, volume: m.volume, muted: m.muted, rate: m.playbackRate, steps: JSON.stringify(m.steps), quality: JSON.stringify(m.quality), note: m.note };
      const moved = k => next[k] !== last[k];
      const names = [moved("mine") && "mine", moved("waiting") && (next.waiting ? "waiting" : "playing"), moved("length") && "durationchange", moved("paused") && (next.paused ? "pause" : "play"), (moved("volume") || moved("muted")) && "volumechange", moved("rate") && "ratechange", moved("steps") && "steps", moved("quality") && "quality", moved("note") && "note"].filter(Boolean);
      last = next;
      if (mine) names.push("progress", "timeupdate");
      tell(...names);
    };
    const set = change => {
      if (s) s = { ...s, at: at(), sent: Date.now(), ...change };
      kept = { ...kept, ...change };
      run("set", cap.set(change));
    };
    const get = (name, read, write) => Object.defineProperty(m, name, { get: read, set: write ?? (() => {}) });
    get("mine", () => !!s);
    get("paused", () => !s || s.paused);
    get("duration", () => s?.length || file?.duration || NaN);
    get("steps", () => s?.steps ?? { prev: false, next: false });
    get("quality", () => s?.quality ?? null);
    get("waiting", () => !!s?.waiting);
    get("isConnected", () => !!m.at?.isConnected);
    get("currentTime", at, t => {
      held = Date.now() + 700;
      if (s) (s = { ...s, at: t, sent: Date.now() }), run("seek", cap.seek(t));
      kept.at = t;
      tell("seeking", "timeupdate", "seeked");
    });
    get("volume", () => (s ?? kept).volume, volume => (set({ volume }), tell("volumechange")));
    get("muted", () => (s ?? kept).muted, muted => (set({ muted }), tell("volumechange")));
    get("playbackRate", () => (s ?? kept).rate, rate => (set({ rate }), tell("ratechange")));
    get("buffered", () => {
      const b = s?.buffered ?? [];
      const ranges = { length: b.length, start: i => b[i][0], end: i => b[i][1] };
      return ranges;
    });
    m.note = "";
    m.play = () => (s ? cap.toggle(true) : cap.play({ file, item, outside }, { at: kept.at || null, list })); // (not begun: from where it was left, `placeOf`)
    m.again = () => cap.play({ file, item, outside }, { at: at() || null, list }); // (one that stopped by itself: begun anew, from there)
    m.pause = () => run("pause", cap.toggle(false));
    m.step = by => run("step", cap.step(by));
    m.choose = quality => run("quality", cap.set({ quality }));
    m.queue = () => run("queue", cap.showQueue());
    run("following", (async () => {
      await null; // (who made it listens first)
      const off = await cap.onChange(told);
      stop = () => (off(), (stop = null));
    })());
    return m;
  }
  // ITS COVER ON THE SCREEN, told as it comes and goes (`el`: where the cover is; only while it is what plays).
  let n = 0;
  const me = Math.random().toString(36).slice(2);
  function watchSight(m, el, file) {
    const id = `${me}-${++n}`;
    let on = null;
    new IntersectionObserver(es => {
      const seen = es.at(-1).isIntersecting;
      if (seen !== on) (on = seen), ctx.background("now-playing: in sight", cap.inSight(id, keyOf(file), seen, () => el.isConnected));
    }, { threshold: 0.6 }).observe(el);
  }
  // A VIDEO on its page (`v`: the <video>): told where it is, driven from the page (`drive`), and handed over when its page
  // is left.
  function lend(v, { file, item = null, outside = null, list = null }) {
    const id = `${me}-${++n}`;
    const spec = { file, item, outside, list };
    let last = 0;
    const drive = ({ at, paused, steps, show, ...sound }) => {
      if (at != null) v.currentTime = at;
      Object.assign(v, sound);
      if (steps) (v.steps = steps), v.dispatchEvent(new Event("steps"));
      if (show) v.scrollIntoView({ behavior: "smooth", block: "center" });
      if (paused === true) v.pause();
      if (paused === false) ctx.background("now-playing: play there", v.play());
      return v.isConnected;
    };
    const say = (more = {}) => {
      last = Date.now();
      const said = { at: v.currentTime, sent: last, length: v.duration || 0, paused: v.paused, volume: v.volume, muted: v.muted, rate: v.playbackRate, gone: !v.isConnected, ...more };
      ctx.background("now-playing: lent", cap.lent(id, spec, said, drive));
    };
    v.step = by => ctx.background("now-playing: step", cap.step(by));
    v.queue = () => ctx.background("now-playing: queue", cap.showQueue());
    let going = false; // (taken off the page it is paused by the browser, and says so as it goes)
    v.addEventListener("play", () => watchSight(v, v, file), { once: true });
    v.addEventListener("play", () => ((going = true), say()));
    v.addEventListener("timeupdate", () => !v.paused && Date.now() - last > 1000 && say());
    for (const ev of ["seeked", "volumechange", "ratechange"]) v.addEventListener(ev, () => going && say());
    v.addEventListener("pause", () => (v.isConnected || going) && ((going = v.isConnected), say({ paused: v.isConnected })));
    v.addEventListener("ended", () => say({ ended: true, paused: true }));
  }
  return { keyOf: keyOf, media: media, watchSight: watchSight, lend: lend };
}

// A VIDEO ON ITS PAGE as its media here: what it last said of itself, and `drive`, which asks it to change.
class Away extends EventTarget {
  constructor(said, drive) {
    super();
    Object.assign(this, { said, drive });
  }
  put(change) {
    this.said = { ...this.said, at: this.currentTime, sent: Date.now(), ...change };
    this.drive(change);
  }
  get paused() { return this.said.paused; }
  get duration() { return this.said.length; }
  get buffered() { return { length: 0 }; }
  get currentTime() { return placeAt(this.said); }
  set currentTime(at) { this.put({ at }); }
  get playbackRate() { return this.said.rate; }
  set playbackRate(playbackRate) { this.put({ playbackRate, rate: playbackRate }); }
  get volume() { return this.said.volume; }
  set volume(volume) { this.put({ volume }); }
  get muted() { return this.said.muted; }
  set muted(muted) { this.put({ muted }); }
  set steps(steps) { this.drive({ steps }); }
  async play() { this.put({ paused: false }); }
  pause() { this.put({ paused: true }); }
}

export async function start(ctx) {
  const [player, items, kinds, usage, space, edge] = await Promise.all(["video-player", "items", "kinds", "usage", "space", "edge"].map(n => ctx.require(n)));
  const { h, pictureOf } = await ctx.require("theme");
  const SPOKEN = new Set(["podcast", "audiobook"]);
  const domainOf = f => kinds.mediaOf(f)?.domain;
  const PLAYS = new Set(["audio", "video"]);
  const fileIn = it => it?.files?.find(f => PLAYS.has(domainOf(f))) ?? null;
  const fns = new Set();
  let el = null; // the <audio> or <video>
  let now = null; // the track: { key, title, sub, cover, href, item, file, kind, outside, video }
  let list = []; // THE QUEUE: [{ id, item, file, outside, own }] (own: put there by hand, not by the list played from)
  let pos = -1;
  let shuffled = false;
  let again = "off";
  let n = 0; // counts each start of playing
  let ids = 0;
  let note = "";
  let waiting = false;
  let turn = 0;
  let stage = null; // where a video shows
  let quality = null; // what a song can be heard in: { levels, now, chosen, pick }
  const songs = player.choice("sound"); // (kept for the next song: `is`, a level's word, or null: automatic)
  const sound = { volume: 1, muted: false };
  let spoken = 1; // the speed chosen for what is spoken: kept from one episode to the next (a song plays at its own)

  const steps = () => ({ prev: pos > 0 || (again === "all" && list.length > 1), next: pos >= 0 && (pos < list.length - 1 || (again === "all" && list.length > 1)) });
  const state = () => {
    if (!now) return null;
    const b = el.buffered;
    return {
      key: now.key, n, paused: el.paused, at: el.currentTime, sent: Date.now(), rate: el.playbackRate, ...sound, waiting: waiting && !el.paused, note, steps: steps(), quality: quality && { levels: quality.levels, now: quality.now, chosen: quality.chosen },
      length: (Number.isFinite(el.duration) && el.duration) || now.file.duration || 0,
      buffered: Array.from({ length: b.length }, (_, i) => [b.start(i), b.end(i)]),
    };
  };
  const tell = () => {
    const s = state();
    for (const f of [...fns]) if (f(s) === false) fns.delete(f);
    const ms = navigator.mediaSession;
    if (!ms) return;
    ms.playbackState = !s ? "none" : s.paused ? "paused" : "playing";
    // (Where it is, for the lock screen's own line.)
    if (s?.length) ms.setPositionState?.({ duration: s.length, playbackRate: s.rate, position: Math.min(s.at, s.length) });
  };
  // THE QUEUE changed: what is before and after with it.
  const queued = () => {
    if (now?.video) (el.steps = steps()), el.dispatchEvent(new Event("steps"));
    keys();
    tell();
    dispatchEvent(new CustomEvent("craftworks:queue"));
  };

  // THE KEYS of the computer and a phone's lock screen (the browser's own media controls).
  function keys() {
    const ms = navigator.mediaSession;
    if (!ms || typeof MediaMetadata === "undefined") return;
    ms.metadata = now ? new MediaMetadata({ title: now.title, artist: now.sub, artwork: now.cover ? [{ src: now.cover }] : [] }) : null;
    const s = steps();
    const on = { play: () => toggle(true), pause: () => toggle(false), previoustrack: s.prev ? () => step(-1) : null, nexttrack: s.next ? () => step(1) : null, seekto: e => seek(e.seekTime), seekbackward: e => seek(el.currentTime - (e.seekOffset || 10)), seekforward: e => seek(el.currentTime + (e.seekOffset || 10)) };
    for (const [k, f] of Object.entries(on)) {
      try {
        ms.setActionHandler(k, now ? f : null);
      } catch {} // (a browser without this key)
    }
  }

  // WHAT IT IS CALLED: the item's own words when the file is all the item is, else the file's tags.
  const names = new Map();
  async function called({ file, item = null, outside = null }) {
    const known = names.get(`${item}|${keyOf(file)}`);
    if (known) return known;
    const it = item ? await ctx.optional("now-playing: item", items.get(item, { outside: outside ?? (await items.outsideOf(item)) }), () => null) : null;
    file ??= fileIn(it);
    if (!file) return { title: "Not here", sub: "", cover: null, href: null, kind: null, by: null };
    const whole = !!it && PLAYS.has(kinds.domain(it.kind));
    const t = file.tags ?? {};
    const out = {
      title: (whole && it.title) || kinds.fileTitle(file) || "Untitled",
      sub: (whole && (it.meta?.artist ?? it.meta?.show ?? it.meta?.author)) || t.artist || (whole ? (kinds.of(it.kind)?.label ?? "") : it?.title ? `In “${it.title}”` : ""),
      cover: pictureOf(file.preview), href: it ? await items.pageOf(item, it.kind) : null, kind: whole ? it.kind : null, by: it?.by ?? null, rating: it ? kinds.ratingOf(it) : null,
    };
    if (it) names.set(`${item}|${keyOf(file)}`, out);
    return out;
  }

  // WHERE ONE STOPPED in what is long (a podcast, an audiobook, a video of 10 minutes or more): kept for this person, on
  // every device, for the last 40; from its end it starts again.
  const PLACES = "playing";
  const KEEP = 40;
  const long = t => SPOKEN.has(t.kind) || (t.file.duration ?? 0) >= 600;
  let prefs = null;
  const placesIn = async () => (prefs ??= (await space.account()) ? await edge.prefs() : null);
  async function placeOf(t) {
    if (!t.item || !long(t)) return 0;
    return (await ctx.optional("now-playing: place", placesIn(), () => null))?.get(PLACES)?.[t.item]?.[0] ?? 0;
  }
  const leftAt = (t = now, at = el?.currentTime ?? 0, length = el?.duration || t?.file.duration || 0) =>
    t?.item && long(t) && ctx.background("now-playing: place kept", (async () => {
      const p = await placesIn();
      if (!p) return;
      const all = { ...(p.get(PLACES) ?? {}) };
      const was = all[t.item]?.[0] ?? 0;
      const to = at < 15 || (length && at > length - 20) ? 0 : Math.floor(at);
      if (Math.abs(to - was) < 5) return;
      delete all[t.item];
      if (to) all[t.item] = [to, Date.now(), Math.round(length), t.kind];
      await p.set(PLACES, Object.fromEntries(Object.entries(all).sort((a, b) => b[1][1] - a[1][1]).slice(0, KEEP)));
    })());

  // THE ONES HALF PLAYED, of these kinds, the last first.
  async function recent(of = null) {
    const all = (await ctx.optional("now-playing: places", placesIn(), () => null))?.get(PLACES) ?? {};
    return Object.entries(all).filter(([, x]) => !of || of.includes(x[3])).sort((a, b) => b[1][1] - a[1][1]).map(([ref, [at, played, length, kind]]) => ({ ref, at, of: length ?? 0, played, kind }));
  }

  // TAKEN OFF that list by this person: where it was left is forgotten, so it starts at its beginning. What `recent` gave of
  // it puts it back.
  async function forget(ref, back = null) {
    const p = await placesIn();
    if (!p) return;
    const { [ref]: _, ...rest } = p.get(PLACES) ?? {};
    await p.set(PLACES, back ? { ...rest, [ref]: [back.at, back.played, back.of, back.kind] } : rest);
  }

  // THE LIST it plays from: the one given, else the one it is in already, else itself alone. What was put in the queue
  // by hand and has not played yet stays next.
  const entry = x => ({ id: ++ids, item: null, file: null, outside: null, own: false, ...x });
  function around(spec, given) {
    const waitingFor = list.slice(pos + 1).filter(e => e.own);
    if (given?.includes(spec.item)) {
      list = given.map((item, i) => entry({ item, o: i, ...(item === spec.item ? { file: spec.file, outside: spec.outside } : {}) }));
      pos = given.indexOf(spec.item);
    } else {
      const i = list.findIndex(e => (spec.item ? e.item === spec.item && (!e.file || keyOf(e.file) === keyOf(spec.file)) : keyOf(e.file) === keyOf(spec.file)));
      if (i >= 0) return void (pos = i);
      list = [entry({ ...spec, o: 0 })];
      pos = 0;
    }
    if (shuffled) mix();
    list.splice(pos + 1, 0, ...waitingFor);
  }
  const mix = () => {
    const rest = list.splice(pos + 1);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    list.push(...rest);
  };

  function end() {
    if (!el) return;
    leftAt();
    el.pause();
    if (!now?.away) (now?.video ? el.closest(".cw-mv") : el)?.remove();
    el = null;
  }
  async function play(spec = {}, { at = null, list: given = null, entry: from = null, sound: heardAt = null, still = false } = {}) {
    const mine = ++turn;
    let { file = null, item = null, outside = null } = spec;
    if (item) outside ??= await ctx.optional("now-playing: outside", items.outsideOf(item), () => null);
    if (!file) {
      file = fileIn(await items.get.strict(item, { outside }));
      if (!file) throw Object.assign(new Error("there is nothing in it that plays"), { kind: "absent" });
    }
    const words = await called({ file, item, outside });
    const video = domainOf(file) === "video";
    const t = { key: keyOf(file), item, file, outside, video, ...words };
    at ??= await placeOf(t);
    const view = video ? (await ctx.require("media-view")).create({ file, item, kind: "video", itemKind: words.kind ?? "video", outside, own: true }) : null;
    if (mine !== turn) return false;
    end();
    from ? (pos = list.indexOf(from)) : around({ file, item, outside }, given);
    if (heardAt) Object.assign(sound, heardAt);
    // (A new element for each: what the player read ahead for the one before ends with it.)
    const a = (el = view?.media ?? h("audio", { hidden: true, preload: "none" }));
    now = t;
    Object.assign(a, sound);
    note = "";
    quality = null;
    waiting = true;
    n += 1;
    a.defaultPlaybackRate = a.playbackRate = SPOKEN.has(t.kind) ? spoken : 1;
    a.autoplay = !still;
    if (at) a.addEventListener("loadedmetadata", () => (a.currentTime = at), { once: true });
    const heard = f => () => a === el && f();
    for (const ev of ["timeupdate", "progress", "durationchange", "ratechange", "seeked"]) a.addEventListener(ev, heard(tell));
    a.addEventListener("volumechange", heard(() => ((sound.volume = a.volume), (sound.muted = a.muted), tell())));
    a.addEventListener("play", heard(() => ((n += 1), tell())));
    a.addEventListener("pause", heard(() => (leftAt(), tell())));
    let kept = Date.now();
    a.addEventListener("timeupdate", heard(() => Date.now() - kept > 60000 && ((kept = Date.now()), leftAt())));
    for (const ev of ["waiting", "seeking"]) a.addEventListener(ev, heard(() => ((waiting = true), tell())));
    for (const ev of ["playing", "canplay"]) a.addEventListener(ev, heard(() => ((waiting = false), tell())));
    a.addEventListener("ended", heard(ended));
    if (view) (a.steps = steps()), (a.step = by => ctx.background("now-playing: step", step(by))), (a.queue = showQueue), stage?.replaceChildren(view.el);
    else document.body.append(a);
    queued();
    ctx.background("now-playing: use", counted(a, t));
    // (Its loading is not waited for: a caller's button is not held by the network.)
    ctx.background("now-playing: load", (view ? view.play({ autoplay: !still }) : sounded(a, file)).catch(e => {
      if (a !== el) return;
      waiting = false;
      note = ctx.say(e);
      tell();
      throw e;
    }));
    return true;
  }
  // A SONG's file played, in the quality chosen before, where it has several.
  async function sounded(a, file) {
    const mine = f => (...x) => a === el && (f(...x), tell());
    await player.play(a, file, {
      want: file.type === player.MANIFEST ? await songs.wanted() : null,
      onNote: mine(x => (note = x)),
      onLevels: mine((levels, pick, chosen) => (quality = { now: null, ...quality, levels, pick, chosen })),
      onLevel: mine(i => (quality = { ...quality, now: i })),
    });
  }
  function heardIn(i) {
    if (!quality?.pick || (i !== null && !quality.levels[i])) return;
    quality.chosen = i;
    songs.keep(quality.levels[i]?.is ?? null);
    ctx.background("now-playing: quality", quality.pick(i));
  }
  // ITS USE counted, as any media's (`usage`): its time, and its files' data.
  async function counted(a, t) {
    if (!t.item) return;
    const info = { kind: t.kind ?? domainOf(t.file), title: t.title };
    usage.watch(a, t.item, info);
    const m = t.file.type === player.MANIFEST ? await ctx.optional("now-playing: manifest", player.manifest(t.file), () => null) : null;
    usage.track(t.item, info, [t.file, ...(m?.renditions ?? []).map(r => r.ref)]);
  }

  // A WHOLE LIST (a playlist's): from its first one this person may open, or from any, mixed. What was put in the queue by
  // hand comes right after, as ever.
  async function playAll(refs, { shuffle: mixed = null } = {}) {
    const was = { list, pos, shuffled };
    const waitingFor = list.slice(pos + 1).filter(e => e.own);
    list = (refs ?? []).map((item, o) => entry({ item, o }));
    pos = -1;
    if (mixed != null) shuffled = mixed;
    if (shuffled) mix();
    let plays = false;
    try {
      for (const e of [...list]) if ((plays = await open(e))) break;
    } finally {
      if (!plays) ({ list, pos, shuffled } = was);
    }
    if (plays) return list.splice(pos + 1, 0, ...waitingFor), queued(), true;
    throw Object.assign(new Error("there is nothing in it that you can play"), { kind: "absent" });
  }

  // AT ITS END: again, or the next one by itself.
  function ended() {
    if (again === "one") return void ((el.currentTime = 0), ctx.background("now-playing: again", el.play()));
    steps().next ? ctx.background("now-playing: next", step(1)) : tell();
  }

  async function toggle(on = null) {
    if (!now) return false;
    if (on ?? el.paused) await el.play();
    else el.pause();
    return true;
  }
  async function seek(t) {
    if (now) el.currentTime = Math.max(0, Number(t) || 0);
    return true;
  }
  async function set({ volume, muted, rate, quality: level } = {}) {
    if (level !== undefined) heardIn(level);
    if (volume != null) sound.volume = Math.max(0, Math.min(1, Number(volume) || 0));
    if (muted != null) sound.muted = !!muted;
    if (el) Object.assign(el, sound);
    if (rate != null && el) {
      el.playbackRate = Math.max(0.5, Math.min(2, Number(rate) || 1));
      if (SPOKEN.has(now?.kind)) spoken = el.playbackRate;
    }
    tell();
    return true;
  }
  // ONE OF THE QUEUE played; false: it is gone, or is not this person's to open (its page says why; here it is passed over).
  async function open(e) {
    const mine = turn;
    if (!e.item) return play({ file: e.file }, { entry: e });
    const outside = e.outside ?? (await ctx.optional("now-playing: outside", items.outsideOf(e.item), () => null));
    const it = await ctx.optional("now-playing: next", items.get(e.item, { outside }), () => null);
    const file = e.file ?? fileIn(it);
    if (mine !== turn) return true; // (something else was chosen meanwhile)
    if (!it || !file || it.meta?.gate || (it.meta?.level && !(await usage.mayOpen(it.meta.level, it.by))) || (await items.covered(it))) return false;
    await play({ file, item: e.item, outside }, { entry: e });
    return true;
  }
  // THE NEXT ONE, or the one before (`by`).
  async function step(by) {
    if (!now) return false;
    if (by < 0 && el.currentTime > 4) return seek(0);
    for (let i = pos + by, tried = 0; tried < list.length; i += by, tried++) {
      if (!list[i]) {
        if (again !== "all") break;
        i = by > 0 ? 0 : list.length - 1;
      }
      if (await open(list[i])) return true;
    }
    return by < 0 ? seek(0) : false;
  }
  async function close() {
    turn += 1;
    end();
    now = null;
    list = [];
    pos = -1;
    queued();
    return true;
  }
  async function hush() {
    if (now && !el.paused) el.pause();
    return n;
  }
  async function onChange(fn) {
    fns.add(fn);
    fn(state());
    return () => fns.delete(fn);
  }

  // THE QUEUE, changed by hand.
  async function enqueue({ file = null, item = null, outside = null }, { next = false } = {}) {
    if (!now) return play({ file, item, outside });
    const e = entry({ file, item, outside, own: true, o: list.length });
    // (Next: after what plays; else after what was put there by hand, before the rest of the list played from.)
    let i = pos + 1;
    if (!next) i = Math.max(i, list.findLastIndex(x => x.own) + 1);
    list.splice(i, 0, e);
    queued();
    return true;
  }
  const byId = id => list.findIndex(e => e.id === id);
  function move(id, by) {
    const [i, j] = [byId(id), byId(id) + by];
    if (i < 0 || j < 0 || j >= list.length) return;
    const cur = list[pos];
    [list[i], list[j]] = [list[j], list[i]];
    pos = list.indexOf(cur);
    queued();
  }
  function drop(id) {
    const i = byId(id);
    if (i < 0 || i === pos) return;
    list.splice(i, 1);
    if (i < pos) pos -= 1;
    queued();
  }
  function shuffle(on) {
    const cur = list[pos];
    shuffled = on;
    if (on) mix();
    else (list = [...list].sort((a, b) => a.o - b.o)), (pos = list.indexOf(cur));
    queued();
  }
  async function showQueue() {
    dispatchEvent(new CustomEvent("craftworks:queue-shown"));
    return true;
  }
  const repeat = how => ((again = how), queued());
  const jump = id => list[byId(id)] && ctx.background("now-playing: jump", open(list[byId(id)]));

  // A VIDEO ON ITS PAGE is what plays, as any other: in the queue, driven from here. Its page left, it goes on here as it
  // was, at its place in the queue; left paused with nothing after it, it ends.
  let looking = 0;
  let coming = null; // one that began on its page, its name being read: { id, said }
  let handed = null; // the key of one given back to its page (`takeBack`): it keeps its place in the queue
  function left() {
    if (el.paused && list.length < 2) return void ctx.background("now-playing: left paused", close());
    const { file, item, outside } = now;
    const rate = el.playbackRate;
    ctx.background("now-playing: goes on", play({ file, item, outside }, { at: el.currentTime, entry: list[pos], still: el.paused }).then(() => now?.key === keyOf(file) && (el.playbackRate = rate)));
  }
  const look = () => {
    clearTimeout(looking);
    if (!now?.away) return;
    if (el.drive({}) === false) return left();
    looking = setTimeout(look, 700);
  };
  let keptAt = 0;
  async function lentTo(id, spec, said, drive) {
    if (coming?.id === id) return void (coming.said = said);
    if (now?.away !== id) {
      if (said.paused || said.gone) return;
      const mine = ++turn;
      coming = { id, said };
      const words = await called(spec);
      ({ said } = coming);
      coming = null;
      if (mine !== turn) return;
      end();
      const { file, item, outside } = spec;
      around({ file, item, outside }, handed === keyOf(file) ? null : spec.list);
      handed = null;
      now = { key: keyOf(file), item, file, outside, video: true, away: id, ...words };
      el = new Away(said, drive);
      quality = null;
      n += 1;
      note = "";
      waiting = false;
      queued();
    } else if (el.paused && !said.paused) n += 1;
    el.said = said;
    Object.assign(sound, { volume: said.volume, muted: said.muted });
    // (Its place kept as it plays there too: every minute of it, and where it is stopped, left or done.)
    if (said.paused || said.gone || Math.abs(said.at - keptAt) > 60) (keptAt = said.at), leftAt(now, said.ended ? 0 : said.at, said.length);
    if (said.gone) return left();
    if (said.ended) return ended();
    tell();
    look();
  }
  async function takeBack(key, spec = null) {
    if (!now?.video || now.key !== key) {
      const at = spec ? await placeOf({ ...spec, kind: (await called(spec)).kind }) : 0;
      return at ? { at, from: true } : null;
    }
    const got = { at: el.currentTime, paused: el.paused };
    turn += 1;
    end();
    now = null;
    handed = key;
    queued();
    return got;
  }

  // THE COVERS ON THE SCREEN, each with the controls on it. (One in a frame that ended says nothing: asked, `alive`.)
  const sights = new Map();
  async function inSight(id, key, seen, alive) {
    seen ? sights.set(id, { key, alive }) : sights.delete(id);
    tell();
    return true;
  }
  const covered = () => {
    for (const [id, s] of sights) if (s.alive() === false) sights.delete(id);
    return !!now && [...sights.values()].some(s => s.key === now.key);
  };
  addEventListener("craftworks:route", () => (look(), tell()));
  addEventListener("pagehide", () => leftAt());

  const own = { play, playAll, toggle, step, seek, set, close, hush, onChange, inSight, enqueue, takeBack, recent, forget, showQueue, lent: lentTo };
  return {
    ...own, ...frame(own, ctx), track: () => now, show: () => el?.drive?.({ show: true }), covered, called, jump, move, drop, shuffle, repeat,
    queue: () => ({ list: [...list], pos, shuffle: shuffled, repeat: again }),
    stage: at => (stage = at),
  };
}
