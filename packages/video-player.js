// VIDEO PLAYER, a capability: a video FILE played by BYTE RANGE — MediaSource fed by mp4box.js (the `mp4box` package,
// loaded on first use), which demuxes the MP4 and fragments it on the fly — the range read as the file's chunks
// (`files.range`: a seek reads only the chunks it lands in). Works in the page's sandboxed frame (no service worker).
// Anything that does not stream (not an MP4, a codec this browser lacks, no MediaSource) is loaded WHOLE instead.
// From the archived craftworks-video.js (the grid app's), fed by `files` here.
//
// A video made by `video-studio` is a MANIFEST: its renditions (fragmented MP4s, their fragments indexed by byte range
// and time) played ADAPTIVELY — the codec family this browser plays smoothly (AV1, else H.264), the rendition switched
// at fragment boundaries by the measured throughput, a seek going straight to the fragment holding that time. The
// family: the most efficient this browser plays SMOOTHLY (MediaCapabilities) — AV1, HEVC, else H.264 — whose ladder
// reaches the screen.
//
//   const player = await ctx.require("video-player");
//   await player.play(videoEl, ref, { onNote, onLevel, onLevels, want })   // "adaptive" | "stream" | "whole"; videoEl in the document
//     // onLevels([{ name, height, note }], pick, chosen): its renditions, the smallest first; onLevel(i): the one read now
//     // want: what was chosen before, a height, "data" (at most 480p) or null (automatic); a SOUND's: "low", "high",
//     // "lossless" or null (automatic, never lossless: that is many times the data, and asked for)
//   const q = player.choice("quality")   // what this person chose, for this kind of device: await q.wanted(), q.keep(word)
//   await player.manifest(ref)                              // a manifest's contents (its strip, subtitles, renditions)
//   player.meta(file) -> { poster (a data URL), duration (s), width, height }   // at upload, from the file itself
export async function start(ctx) {
  const [files, kinds, theme] = await Promise.all(["files", "kinds", "theme"].map(n => ctx.require(n)));

  // mp4box.js: its build as bytes, run once as a script (it sets `window.MP4Box`).
  let loading = null;
  const mp4box = () =>
    (loading ??= (async () => {
      if (window.MP4Box) return window.MP4Box;
      const code = await ctx.require("mp4box");
      // (From a data: URL, as the frame's own packages are: its policy runs no script from a blob: one — 12-24, refused in
      // every app's frame, so a video kept as it was uploaded loaded whole before it played.)
      const url = await new Promise((done, no) => Object.assign(new FileReader(), { onload: e => done(e.target.result), onerror: e => no(e.target.error) }).readAsDataURL(new Blob([code], { type: "text/javascript" })));
      await new Promise((ok, no) => {
        const s = Object.assign(document.createElement("script"), { src: url, onload: ok, onerror: () => no(new Error("mp4box did not load")) });
        document.head.append(s);
      });
      if (!window.MP4Box) throw new Error("mp4box did not load");
      // Its one benign self-correcting parse message (a `colr` box over-read) is logged as an error: kept quiet.
      const L = window.Log;
      if (L && !L.__quiet) {
        const err = L.error.bind(L);
        L.error = (tag, msg) => (tag === "BoxParser" && String(msg).includes("seeking backwards") ? undefined : err(tag, msg));
        L.__quiet = true;
      }
      return window.MP4Box;
    })().catch(e => ((loading = null), Promise.reject(e))));

  const canStream = () => "MediaSource" in window && typeof MediaSource.isTypeSupported === "function";
  const SAVER = 480; // the tallest picture while data is saved
  const KEEP_AHEAD = 30; // seconds buffered ahead before fetching pauses
  const FRAGMENTS_IN_FLIGHT = 4; // fragments asked at once (~16 s of video; each its chunks all at once — 4K: ~20 each)
  const STEP = 512 * 1024; // bytes per range fed to mp4box

  // One SourceBuffer's appends, one at a time (appendBuffer throws while updating). A piece it has no ROOM for (4K: more
  // than it holds ahead of the playhead) waits its turn, tried again as playing makes room (`pump`), never dropped.
  const appender = sb => {
    const queue = [];
    const pump = () => {
      if (sb.updating || !queue.length) return;
      try {
        sb.appendBuffer(queue[0]);
        queue.shift();
      } catch (e) {
        if (e.name !== "QuotaExceededError") queue.shift();
      }
    };
    sb.addEventListener("updateend", pump);
    return { add: buf => (queue.push(buf), pump()), pump, clear: () => (queue.length = 0), waiting: () => queue.length > 0 };
  };
  // A SOUND's renditions (`video-studio`), the smallest first, each with what this browser calls its format. (FLAC in an MP4:
  // "flac" to most, "fLaC" to Safari.)
  const isSound = m => m.renditions.every(r => r.codec === "aac" || r.codec === "flac");
  const heard = (m, plays) =>
    m.renditions
      .map(r => ({ ...r, mime: (r.codec === "flac" ? [r.mime, r.mime.replace(/"flac"/i, '"fLaC"')] : [r.mime]).find(plays) }))
      .filter(r => r.mime)
      .sort((a, b) => (a.codec === "flac") - (b.codec === "flac") || a.bitrate - b.bitrate);
  // …each by its name: `is`, the word kept when it is chosen (a song with the one is not chosen for).
  const named = rs => {
    const lossy = rs.filter(r => r.codec !== "flac").length;
    return rs.map((r, i) => {
      const rate = `${Math.round(r.bitrate / 1000)} kbps`;
      if (r.codec === "flac") return { is: "lossless", name: "Lossless", note: r.bits ? `${r.bits}-bit, ${r.rate / 1000} kHz` : rate };
      return lossy < 2 ? { is: "high", name: rate, note: "" } : i ? { is: "high", name: "High", note: rate } : { is: "low", name: "Small", note: rate };
    });
  };
  // The best one taken without being asked for: never the lossless one, unless it is alone.
  const unasked = rs => Math.max(0, rs.findLastIndex(r => r.codec !== "flac"));
  const askedFor = (rs, want) => (want && rs.length > 1 ? [named(rs).findIndex(x => x.is === want)].find(i => i >= 0) ?? null : null);
  const SOUND_ROOM = 8 * 1024 * 1024; // bytes of a sound read ahead (a browser holds about 12 MB of it: 30 s of the largest FLAC are more)

  const anyUpdating = ms => [...ms.sourceBuffers].some(b => b.updating);

  // STREAM: true once a playable track started; false (nothing played) to load it whole.
  async function stream(video, ref, { onNote = () => {}, onGone = () => {} } = {}) {
    if (!canStream() || !/mp4|quicktime|m4v/.test(ref.type ?? "")) return false;
    const MP4Box = await ctx.optional("video-player: mp4box", mp4box(), () => null);
    if (!MP4Box) return false;
    const size = ref.size;
    const mp4 = MP4Box.createFile();
    const ms = new MediaSource();
    const apps = {};
    let started = false;
    let ended = false;
    let closed = false;
    let feeding = false;
    let offset = 0;
    let eof = false;
    let gone = null; // a part no longer there: said, and asked again only after a seek
    let failed = null; // …before anything played: `ready` told
    video.src = URL.createObjectURL(ms);
    const opened = await Promise.race([new Promise(r => ms.addEventListener("sourceopen", () => r(true), { once: true })), new Promise(r => setTimeout(() => r(false), 8000))]);
    if (!opened) return false;
    ms.addEventListener("sourceclose", () => (closed = true)); // (another source in its place: nothing more read for this one)
    const ready = new Promise((resolve, reject) => {
      failed = reject;
      mp4.onError = () => resolve(started);
      mp4.onReady = moov => {
        try {
          ms.duration = moov.duration / moov.timescale;
        } catch {}
        for (const t of moov.tracks ?? []) {
          const type = `${t.type === "audio" ? "audio" : "video"}/mp4; codecs="${t.codec}"`;
          if (!MediaSource.isTypeSupported(type)) continue;
          let sb;
          try {
            sb = ms.addSourceBuffer(type);
          } catch {
            continue;
          }
          apps[t.id] = appender(sb);
          mp4.setSegmentOptions(t.id, t.id, { nbSamples: 200 });
        }
        if (!Object.keys(apps).length) return resolve(false);
        for (const seg of mp4.initializeSegmentation()) apps[seg.id].add(seg.buffer);
        mp4.start();
        started = true;
        resolve(true);
      };
      mp4.onSegment = (id, _u, buffer) => apps[id]?.add(buffer);
    });
    const waiting = () => Object.values(apps).some(a => a.waiting());
    const enough = () => {
      const t = video.currentTime;
      const b = video.buffered;
      for (let i = 0; i < b.length; i++) if (t >= b.start(i) - 0.5 && b.end(i) - t >= KEEP_AHEAD) return true;
      return false;
    };
    const feed = async () => {
      if (feeding || ended || closed || gone) return;
      feeding = true;
      try {
        while (!ended && !closed && offset < size) {
          if (started && (enough() || waiting())) break;
          const at = offset;
          const bytes = await files.range(ref, at, Math.min(STEP, size - at));
          const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          ab.fileStart = at;
          const next = mp4.appendBuffer(ab);
          if (offset === at) offset = next; // (else a seek named another place meanwhile)
          if (offset >= size) eof = true;
        }
        if (eof && !ended && !closed) mp4.flush();
      } catch (e) {
        ctx.failed("video", e, `${ref.name}: ${e.message ?? e}`);
        if (e?.kind === "gone") (gone = e), onNote(ctx.say(e)), started || (onGone(e), failed(e));
      } finally {
        feeding = false;
      }
    };
    feed();
    // The whole moov is needed first: a file with it at the end reads through before playing.
    const ok = await Promise.race([ready, new Promise(r => setTimeout(() => r(false), 120000))]);
    if (!ok) {
      try {
        ms.readyState === "open" && ms.endOfStream("decode");
      } catch {}
      return false;
    }
    const tick = ctx.every(video, 500, () => {
      if (closed) return tick();
      if (ended || ms.readyState !== "open") return;
      for (const a of Object.values(apps)) a.pump();
      if (offset < size && !enough()) feed();
      else if (eof && !anyUpdating(ms) && !waiting()) {
        ended = true;
        try {
          ms.endOfStream();
        } catch {}
      }
    });
    // A SEEK: mp4box names the byte where that time's samples start; reading goes on from there. (Not for a place held
    // already; and after the end too: what was played may have made room for what came after.)
    video.addEventListener("seeking", () => {
      const [t, b] = [video.currentTime, video.buffered];
      for (let i = 0; i < b.length; i++) if (b.start(i) <= t && t < b.end(i)) return;
      if (closed) return;
      gone = null;
      try {
        for (const a of Object.values(apps)) a.clear();
        const s = mp4.seek(t, true);
        if (typeof s.offset === "number") (offset = Math.min(s.offset, size)), (eof = false), (ended = false), feed();
      } catch {}
    });
    return true;
  }

  const MANIFEST = "application/vnd.craftworks.video+json";
  const manifests = new Map();
  const manifest = ref => {
    const k = ref.root ?? ref.inline?.slice(0, 64);
    // (Its own gone: `base`, the one every upload of the same film shares — `video-studio`.)
    const read = r => files.get(r).then(b => b.text()).then(JSON.parse);
    return ctx.cache(manifests, k, () => read(ref).catch(e => (e?.kind === "gone" && ref.base ? read(ref.base) : Promise.reject(e))));
  };

  // ADAPTIVE: one SourceBuffer; fragments appended in order ahead of the playhead; the rendition picked per fragment.
  async function adaptive(video, ref, { onNote, onLevel, onLevels, want }) {
    if (!canStream()) return false;
    const m = await manifest(ref);
    // Audio (AAC): what MediaSource takes; video: what this device decodes smoothly.
    const sound = isSound(m);
    const smooth = async r =>
      MediaSource.isTypeSupported(r.mime) &&
      ((await ctx.optional("video-player: decodingInfo", navigator.mediaCapabilities
        ?.decodingInfo({ type: "media-source", video: { contentType: r.mime.replace(/, *mp4a[^"]*|, *opus/i, ""), width: r.width, height: r.height, bitrate: r.bitrate, framerate: 30 } }).then(x => x.supported && x.smooth), () => true)) !== false);
    const fam = async codec => {
      const rs = m.renditions.filter(r => r.codec === codec).sort((a, b) => a.height - b.height);
      const ok = [];
      for (const r of rs) if (await smooth(r)) ok.push(r);
      return ok;
    };
    // THE FAMILY: the most efficient this browser plays smoothly (AV1, then HEVC, then H.264) whose ladder reaches what
    // this screen shows (a family made only up to 1080p in software does not serve a 4K screen while another reaches it).
    const screenH = Math.min(2160, Math.max(360, (screen?.height || 1080) * (devicePixelRatio || 1)));
    const families = [];
    for (const c of sound ? ["sound"] : ["av1", "hevc", "avc"]) {
      const f = sound ? heard(m, t => MediaSource.isTypeSupported(t)) : await fam(c);
      if (f.length) families.push(f);
    }
    if (!families.length) return false;
    const reach = f => kinds.linesOf(f.at(-1));
    const need = Math.min(screenH, Math.max(...families.map(reach)));
    const best = families.find(f => reach(f) >= need) ?? families[0];
    // BELOW IT, what only another family has: a film kept as it came (HEVC, AV1) has its smaller ones in H.264 alone, and a
    // slow link would have nothing to go down to. (Only where one buffer takes both.)
    const below = "changeType" in SourceBuffer.prototype ? families.filter(f => f !== best).flat().filter(r => r.height < best[0].height && r.bitrate < best[0].bitrate).sort((a, b) => a.height - b.height || a.bitrate - b.bitrate) : [];
    const rs = [...below.filter((r, i) => r.height !== below[i - 1]?.height), ...best];
    const ms = new MediaSource();
    video.src = URL.createObjectURL(ms);
    await new Promise(r => ms.addEventListener("sourceopen", r, { once: true }));
    try {
      ms.duration = m.duration;
    } catch {}
    // Start at what the element shows (not above 720p before anything is measured).
    const start_ = Math.min(720, (kinds.linesOf({ width: video.clientWidth, height: video.clientHeight }) || 360) * (devicePixelRatio || 1));
    const upTo = tall => Math.max(0, rs.findLastIndex(r => kinds.linesOf(r) <= tall));
    // WHAT WAS CHOSEN BEFORE (`want`): a height (the nearest one here, not above it), "data" (automatic, never above SAVER),
    // or null: automatic.
    const top = sound ? unasked(rs) : rs.length - 1;
    let fixed = sound ? askedFor(rs, want) : typeof want === "number" ? upTo(want) : null;
    let most = want === "data" ? upTo(SAVER) : top;
    let level = fixed ?? (sound ? top : Math.min(most, upTo(start_)));
    let mime = rs[level].mime; // what its buffer takes now
    let sb = ms.addSourceBuffer(mime);
    const idle = async () => {
      while (sb.updating) await new Promise(ok => sb.addEventListener("updateend", ok, { once: true }));
    };
    const appended = async buf => (await idle(), new Promise((ok, no) => ((sb.onupdateend = ok), (sb.onerror = no), sb.appendBuffer(buf))));
    // A RESTART (a seek, a rendition chosen): what was asked before it is not appended after it.
    let epoch = 0;
    let initOf = -1;
    let bps = 0; // measured throughput, bits/s (a moving average)
    let next = 0; // the next fragment's time
    let busy = false;
    // FRAGMENTS AHEAD, asked at once (`level:index` → its bytes): one at a time waited a round trip per fragment.
    let asked = new Map();
    // THROUGHPUT: the bytes that ARRIVED in the last 20 s of FETCHING over that time (`clock`: it runs only while a
    // fragment is on its way, several at once counted once). Measured by the wait for the next one it could never be more
    // than the small rendition's own fragments a second: a film with a large original beside a 360p one stayed at 360p.
    const WINDOW = 20000;
    let arrivals = [];
    let coming = 0; // fragments on their way
    let since = 0;
    let clock = 0;
    const fetched = () => clock + (coming ? performance.now() - since : 0);
    const measured = p => {
      if (!coming++) since = performance.now();
      const from = fetched();
      const over = bytes => {
        const at = fetched();
        if (!--coming) clock = at;
        if (!bytes) return;
        arrivals = [...arrivals.filter(a => at - a.at < WINDOW), { from, at, bytes: bytes.byteLength }];
        bps = (arrivals.reduce((n, a) => n + a.bytes, 0) * 8000) / Math.max(50, at - Math.min(...arrivals.map(a => a.from)));
      };
      ctx.background("video-player: measured", ctx.optional("video-player: measured", p, () => null).then(over)); // (its failure is its asker's to tell)
      return p;
    };
    const label = r => ({ name: `${kinds.linesOf(r)}p`, height: kinds.linesOf(r), note: r.copied ? "As uploaded" : kinds.linesOf(r) >= 2160 ? "4K" : "" });
    // A FRAGMENT's bytes (`lv`, `i`), asked once: `urgent` when playback needs it next (first in the node's queue); a
    // fragment first asked ahead (background) and then needed asks again, urgently, and takes whichever comes first.
    const fetchSeg = (lv, i, urgent = false) => {
      const k = `${lv}:${i}`;
      const had = asked.get(k);
      if (!had || (urgent && !had.urgent)) {
        const r = rs[lv], seg = r.index.segments[i];
        const asking = files.range(r.ref, seg.start, seg.end - seg.start, { urgent });
        const p = had ? asking : measured(asking);
        const entry = { urgent, p: had ? Promise.any([had.p, p]).catch(e => Promise.reject(e?.errors?.at(-1) ?? e)) : p };
        ctx.optional("video-player: entry.p", entry.p, () => asked.get(k) === entry && asked.delete(k));
        asked.set(k, entry);
      }
      return asked.get(k).p;
    };
    // Each rendition's INIT segment (codec setup), read once.
    const inits = new Map();
    const initOf_ = lv => {
      if (!inits.has(lv)) inits.set(lv, files.range(rs[lv].ref, 0, rs[lv].index.init, { urgent: true }).catch(e => (inits.delete(lv), Promise.reject(e))));
      return inits.get(lv);
    };
    // THE MOMENT `t`, from rendition `lv` — or LOWER: when it has not come by the time playback would need it (what is
    // buffered, less a margin; at least 2 s) or it failed (a part that could not be rebuilt), the same moment is asked
    // from the next rendition down too, and so on to the lowest; the first to arrive is taken. Null: none could be read.
    // (Waiting on one fragment with no limit held playback still for 27–44 s, and a failed one was asked again for ever.)
    const obtain = (lv, t) =>
      new Promise(resolve => {
        let settled = false;
        let running = 0;
        let lowest = lv + 1;
        let timer = 0;
        const finish = v => !settled && ((settled = true), clearTimeout(timer), resolve(v));
        const lower = () => {
          clearTimeout(timer);
          if (settled) return;
          if (lowest > 0) start(lowest - 1);
          else if (!running) finish(null);
        };
        const start = cur => {
          lowest = cur;
          running++;
          const i = segAt(rs[cur], t);
          ctx.optional("video-player: Promise.all", Promise.all([initOf_(cur), fetchSeg(cur, i, true)]).then(([init, bytes]) => finish({ lv: cur, i, init, bytes }), e => Promise.reject((why = e))), () => (running--, lower()));
          timer = setTimeout(lower, Math.max(2000, (ahead() - 4) * 1000));
        };
        start(lv);
      });
    // GAPS: a moment no rendition could give is skipped (playback jumps it, below).
    const gaps = [];
    let why = null; // the last moment's failure
    let stopped = ""; // why nothing plays, said
    let done = false;
    const segAt = (r, t) => Math.max(0, r.index.segments.findLastIndex(s => s.t <= t + 0.05));
    const ahead = () => {
      const b = video.buffered;
      for (let i = 0; i < b.length; i++) if (video.currentTime >= b.start(i) - 0.3 && video.currentTime <= b.end(i)) return b.end(i) - video.currentTime;
      return 0;
    };
    async function pump() {
      if (busy || done || ms.readyState !== "open") return;
      busy = true;
      try {
        while (!done && ahead() < (sound ? Math.min(KEEP_AHEAD, (SOUND_ROOM * 8) / rs[level].bitrate) : KEEP_AHEAD)) {
          // THE LEVEL: the highest rendition whose bitrate fits under 3/4 of the throughput measured.
          if (fixed != null) level = fixed;
          else if (level > most) level = most;
          else if (bps) {
            // Down at once; UP one rendition at a time (a burst of fast fragments is not yet a fast link).
            const fit = Math.min(most, Math.max(0, rs.findLastIndex(r => r.bitrate < bps * 0.75)));
            level = fit < level ? fit : Math.min(fit, level + 1);
          }
          const e = epoch;
          const i0 = segAt(rs[level], next);
          for (let k = 1; k < FRAGMENTS_IN_FLIGHT && rs[level].index.segments[i0 + k]; k++) ctx.background("video-player: fetchSeg", fetchSeg(level, i0 + k));
          const got = await obtain(level, next);
          if (e !== epoch) continue;
          if (!got) {
            // (Nothing of it read yet, twice over, and its parts not there: the video is gone — said, not looked for moment
            // by moment to its end.)
            if (initOf === -1 && gaps.length && why?.kind === "gone") {
              done = true;
              throw why;
            }
            // No rendition could give this moment: skipped (a gap playback jumps), the rest goes on.
            const seg = rs[level].index.segments[i0];
            const after = rs[level].index.segments[i0 + 1];
            gaps.push([seg.t, after ? after.t : m.duration]);
            ctx.log("video", { what: `${ref.name}: ${seg.t.toFixed(0)} s could not be read in any rendition: skipped` });
            if (!after) {
              done = true;
              if (!sb.updating) ms.endOfStream();
            } else next = after.t;
            continue;
          }
          const fellBack = got.lv < level;
          if (initOf !== got.lv) {
            await idle();
            // (The very first part may already be a lower version's: a song asked in FLAC and heard in AAC meanwhile.)
            if (rs[got.lv].mime !== mime && typeof sb.changeType === "function") sb.changeType((mime = rs[got.lv].mime));
            await appended(got.init);
            initOf = got.lv;
            onLevel?.(got.lv);
          }
          // Taken from a LOWER rendition (the one asked was late or failed): go on from there, and climb back only as
          // measured (one rendition at a time).
          if (fellBack) {
            if (fixed == null) level = got.lv;
            bps = Math.min(bps, rs[got.lv].bitrate / 0.75);
          }
          await appended(got.bytes);
          onNote("");
          if (e !== epoch) continue;
          const after = rs[got.lv].index.segments[got.i + 1];
          if (!after) {
            done = true;
            if (!sb.updating) ms.endOfStream();
          } else next = after.t;
        }
      } catch (e) {
        onNote((stopped = ctx.say(e)));
      } finally {
        busy = false;
      }
    }
    // A SEEK: go on from the fragment holding that time.
    video.addEventListener("seeking", () => {
      next = video.currentTime;
      asked = new Map();
      epoch++;
      if (done && ms.readyState === "ended") return;
      done = false;
      pump();
    });
    // THE VIEWER CHOOSES a rendition (its index), "data", or null (automatic): what is buffered past the next second is dropped and fetched again
    // in it, so the choice shows at once.
    const pick = async i => {
      fixed = typeof i === "number" ? i : null;
      most = i === "data" ? upTo(SAVER) : top;
      epoch++;
      asked = new Map();
      // (A song goes on with what is here for a few seconds more: no silence while the other one comes.)
      const from = video.currentTime + (sound ? Math.min(6, ahead()) : 1);
      try {
        await idle();
        const b = video.buffered;
        if (b.length && b.end(b.length - 1) > from) {
          sb.remove(from, Infinity);
          await idle();
        }
      } catch {}
      next = from;
      done = false;
      pump();
    };
    onLevels?.(sound ? named(rs) : rs.map(label), pick, fixed ?? (want === "data" ? "data" : null));
    // STALLED AT A HOLE (a skipped moment, or renditions whose fragments do not meet exactly): playback jumps to what is
    // buffered just ahead, rather than waiting for a moment that will not come.
    const jump = () => {
      if (video.paused || video.readyState >= 3) return;
      const t = video.currentTime;
      const b = video.buffered;
      for (let i = 0; i < b.length; i++)
        if (b.start(i) > t && b.start(i) - t < 5) {
          video.currentTime = b.start(i) + 0.05;
          return;
        }
    };
    ctx.every(video, 1000, () => (jump(), pump()));
    await pump();
    onNote(stopped);
    return true;
  }

  // A SOUND where pieces cannot be fed to the browser (an iPhone has no MediaSource): the one chosen, whole.
  async function wholeSound(el, m, { onNote, onLevel, onLevels, want }) {
    const rs = heard(m, t => el.canPlayType(t));
    if (!rs.length) throw new Error("this browser plays none of this song's formats");
    let turn = 0;
    const load = async i => {
      const mine = ++turn;
      const blob = await files.get(rs[i].ref, { onProgress: e => onNote(theme.gotOf("the song", e)) });
      if (mine !== turn) return;
      const [at, playing] = [el.currentTime, !!el.src && !el.paused];
      el.src = URL.createObjectURL(new Blob([blob], { type: rs[i].mime.replace(/;.*/, "") }));
      if (at) el.addEventListener("loadedmetadata", () => (el.currentTime = at), { once: true });
      onLevel?.(i);
      onNote("");
      if (playing) await el.play();
    };
    const fixed = askedFor(rs, want);
    onLevels?.(named(rs), i => load(i ?? unasked(rs)), fixed);
    await load(fixed ?? unasked(rs));
    return "whole";
  }

  // WHAT THIS PERSON CHOSE (`name`: "quality", a video's; "sound", a song's), kept for the next one: the account's
  // (`edge.prefs`), one for its phones and one for its computers (what a computer shows whole would empty a phone's plan); a
  // guest's: this page's.
  const device = Math.min(screen.width, screen.height) < 600 ? "phone" : "computer";
  const choices = new Map();
  const choice = name => choices.get(name) ?? (choices.set(name, chosenOf(name)), choices.get(name));
  function chosenOf(name) {
    let chosen; // null: automatic; not read yet: undefined
    const prefs = async () => {
      const [space, edge] = await Promise.all([ctx.require("space"), ctx.require("edge")]);
      return (await space.account()) ? await edge.prefs() : null;
    };
    return {
      async wanted() {
        if (chosen !== undefined) return chosen;
        const kept = ctx.optional(`video-player: ${name}`, prefs().then(async p => (await p?.get(name))?.[device] ?? null), () => null);
        // (Nothing waits long for it: automatic then.)
        const got = await Promise.race([kept, new Promise(r => setTimeout(() => r(undefined), 1500))]);
        if (chosen === undefined) chosen = got;
        return chosen ?? null;
      },
      keep(word) {
        chosen = word;
        ctx.background(`video-player: ${name} kept`, prefs().then(async p => p?.set(name, { ...((await p.get(name)) ?? {}), [device]: word })));
      },
    };
  }

  async function play(video, ref, { onNote = () => {}, onLevel = null, onLevels = null, want = null } = {}) {
    onNote(ref.type === MANIFEST ? "Loading the list of its qualities…" : "Loading its first pieces…");
    if (ref.type === MANIFEST) {
      if (await adaptive(video, ref, { onNote, onLevel, onLevels, want }).catch(e => (onNote(ctx.say(e)), false))) return "adaptive";
      // No MediaSource here: the lowest H.264 rendition whole.
      const m = await manifest(ref);
      if (isSound(m)) return wholeSound(video, m, { onNote, onLevel, onLevels, want });
      const low = m.renditions.filter(r => r.codec === "avc").sort((a, b) => a.height - b.height)[0];
      if (!low) throw new Error("this video has no rendition this browser plays");
      ref = { ...low.ref, type: "video/mp4" };
    }
    // WHOLE: the file read through, then played.
    const whole = async () => {
      const blob = await files.get(ref, { onProgress: e => onNote(theme.gotOf(/^audio\//.test(ref.type) ? "the song" : "the video", e)) });
      video.src = URL.createObjectURL(blob);
      onNote("");
      return "whole";
    };
    // (Gone: said at once — read whole, it would be looked for all over again.)
    let gone = null;
    const streams = await ctx.optional("video-player: stream", stream(video, ref, { onNote, onGone: e => (gone = e) }), () => false);
    if (gone) throw gone;
    if (streams) {
      onNote("");
      // (A browser that takes the pieces and then cannot decode them — WebKit, 12-24 — plays the file itself: loaded
      // whole then, from where it stopped.)
      const streamed = video.src;
      const instead = async () => {
        if (video.src !== streamed || !video.isConnected) return;
        const [at, playing] = [video.currentTime, !video.paused];
        ctx.log("video", { what: `${ref.name}: its stream did not play (${video.error?.message || "no reason given"}): loaded whole` });
        await whole();
        if (at) video.currentTime = at;
        if (playing) await video.play();
      };
      const failed = () => ctx.background("video-player: whole instead", instead());
      if (video.error) failed();
      else video.addEventListener("error", failed, { once: true });
      return "stream";
    }
    return whole();
  }

  // META at upload: a poster (a frame a little way in), the duration and size — from the file, in the browser.
  async function meta(file) {
    const v = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "metadata" });
    const url = URL.createObjectURL(file);
    try {
      v.src = url;
      await new Promise((ok, no) => ((v.onloadedmetadata = ok), (v.onerror = () => no(new Error("this video does not play here")))));
      const duration = Number.isFinite(v.duration) ? v.duration : 0;
      v.currentTime = Math.min(1, duration / 3 || 0);
      await new Promise(ok => ((v.onseeked = ok), setTimeout(ok, 3000)));
      const w = 320;
      const h = Math.round((w * (v.videoHeight || 180)) / (v.videoWidth || 320));
      const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
      c.getContext("2d").drawImage(v, 0, 0, w, h);
      return { poster: c.toDataURL("image/jpeg", 0.7), duration, width: v.videoWidth, height: v.videoHeight };
    } catch {
      return { poster: null, duration: 0, width: 0, height: 0 };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return { play, meta, canStream, manifest, choice, MANIFEST };
}
