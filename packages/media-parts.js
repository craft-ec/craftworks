// MEDIA PARTS, a part of `video-studio`: WHAT AN UPLOADED VIDEO OR SONG IS MADE OF — each version of it, its original, the small
// pictures of its timeline — and CHOSEN ONES MADE AGAIN from the file they came from (`upload-parts` is who asks).
//   partsOf(item)    [{ id, name, note, size, about, state, sent, ref }]   state: "made" (stored once; whether it still is, `files.look`
//                    says), "pending" (still to be made; `here`: this page is at it), "none" (never made, and can be)
//   again(ref, ids, file, { from, onProgress, onPart })   each of them made and sent, the item's list of versions written after
//                    each. The file is the one it was uploaded from, or another: the parts not asked for stay as they are.
// A version copied from the file's own packets is the same bytes again, so only what is not there is sent (`from`: id → what
// `files.mend` saw stored). One encoded may come out as other bytes: it goes up whole, and takes the old one's place once it is there.
export const start = async ctx => our => {
  const { files, space, items, kinds, kept, copy, MANIFEST, HEIGHTS, mb, rendition, stepMade, ownOf, soundOf, soundFor, strip, canHere, rateOf, widthFor, putManifest, replaceManifest, letGo, videoId, baseOf, lines, sent, stepOf, making, LABEL, stepsOf } = our;
  const mainOf = item => item?.files?.find(f => f.type === MANIFEST) ?? null;
  const read = async f => (await ctx.require("video-player")).manifest(f);
  const refused = message => Object.assign(new Error(message), { kind: "refused-expected" });
  const idOf = r => (r.original ? "original" : r.lossless || r.bits ? "lossless" : r.height ? `${r.codec}-${r.height}` : `sound-${r.bitrate}`);

  // ONE VERSION in words. (`about`: a size worked out, of one not made yet.)
  const secs = m => m.duration || 0;
  const versionOf = (m, r, state) => (r.original ? { id: "original", name: "The original file", note: "kept as it is, not what plays", size: m.size ?? 0, about: false, state, ref: null, sent: null } : version(m, r, state));
  const version = (m, r, state) => ({
    id: idOf(r),
    name: m.audio ? kinds.soundName(r).name : `${lines(r)}p`,
    silent: !m.audio && !!r.mime && !/mp4a|opus/i.test(r.mime), // (it has no sound: its film may have none)
    note: m.audio ? kinds.soundName(r).note : [LABEL[r.codec], r.copied ? "the film's own picture" : null, r.mime && !/mp4a|opus/i.test(r.mime) ? "no sound" : null, r.src ? "from another file" : null].filter(Boolean).join(", "),
    size: r.size ?? Math.round((((r.bitrate ?? 0) + (r.audio?.bitrate ?? 0)) * secs(m)) / 8),
    about: !r.size,
    top: !!r.top, // (never made, and the best it can be)
    lines: m.audio ? 0 : lines(r),
    state,
    ref: r.ref ?? null,
    sent: null,
  });
  // (A size nobody made: one worth having beside the others, where the film is that high.)
  const never = m => {
    if (m.audio) return [];
    const had = new Set([...m.renditions, ...(m.pending ?? [])].filter(r => r.height).map(lines));
    const top = Math.round(kinds.linesOf({ width: m.width, height: m.height }));
    const tall = m.height > m.width;
    return [...new Set([top - (top % 2), ...HEIGHTS])].filter(hh => hh <= top && ![...had].some(x => Math.abs(x - hh) < 8)).map(hh => ({ codec: "avc", top: hh === top - (top % 2), height: tall ? widthFor(m.height, m.width, hh) : hh, ...(tall ? { lines: hh } : {}), bitrate: rateOf("avc", hh) }));
  };
  function partsIn(m) {
    const made = m.renditions.map(r => version(m, r, "made"));
    const list = [...made, ...(m.pending ?? []).filter(r => !r.original).map(r => version(m, r, "pending")), ...never(m).map(r => version(m, r, "none"))]
      .sort((a, b) => a.size - b.size); // (as they are made: the smallest first)
    const own = m.source && !m.renditions.some(r => r.ref.root === m.source.root) ? m.source : null;
    const whole = (m.pending ?? []).some(r => r.original);
    if (!m.source || own) list.push({ id: "original", name: "The original file", note: own || whole ? "kept as it was uploaded, not what plays" : "not what plays", size: own?.size ?? m.from?.size ?? 0, about: false, state: own ? "made" : whole ? "pending" : "none", ref: own, sent: null });
    if (m.strip) list.push({ id: "strip", name: "Small pictures of the timeline", note: "shown as one moves along the bar", size: m.strip.ref.size, about: false, state: "made", ref: m.strip.ref, sent: null });
    return list;
  }
  // (What an upload stopped part way had stored of one: by the name it goes up under.)
  const upName = (m, id) => (id === "original" ? m.name : m.audio ? null : `${m.name}.${id.replace("-", ".")}p.mp4`);
  async function partsOf(item) {
    const f = mainOf(item);
    const m = await read(f);
    const ups = await ctx.optional("media-parts: stopped uploads", files.begun(), () => []);
    const here = making(m.vid);
    return partsIn(m).map(p => {
      if (here && p.state === "pending") return { ...p, here }; // (how far: `adding`)
      const up = p.state === "made" ? null : ups.find(u => u.name === upName(m, p.id) && u.done > 0);
      return up ? { ...p, size: up.size, about: false, sent: up.done * up.size } : p;
    });
  }

  // WHETHER IT IS THE FILE: its size and samples first, at once; then all of it — by the hash its list names, or (uploaded before
  // it named one) by the video's id, which comes from the whole content. (A private one's id is salted, and a space's salt may
  // have changed since: its samples are then what there is.)
  // (The whole of a file read once: it is compared when chosen, and made from a moment later.)
  const hashes = new Map();
  const hashed = (file, say) => ctx.cache(hashes, `${file.name}|${file.size}|${file.lastModified}`, () => files.hashOf(file, e => say("comparing", e.done / e.size, e)));
  async function isIts(m, file, sp, say) {
    if (m.from && (m.from.size !== file.size || m.from.mark !== (await kept.markOf(file)))) return false;
    const hash = await hashed(file, say);
    if (m.from?.h) return m.from.h === hash;
    if ((await videoId(await files.keyOf(file, { space: sp, public: m.pub, hash }))) === m.vid) return true;
    return !m.pub && !!m.from;
  }

  // THE ENTRY a part is made by: one the list of versions has, or one only this file can have (`stepsOf`, its ladder: another
  // file's own picture, say 718 lines where the part was 720, is that part).
  const near = (a, b) => a.codec === b.codec && Math.abs(lines(a) - lines(b)) < 8;
  const entryOf = (m, id, steps = []) => {
    const r = [...m.renditions, ...(m.pending ?? []), ...never(m), ...steps].find(r => idOf(r) === id);
    return r && !m.audio && !r.original ? (steps.find(x => near(x, r)) ?? r) : r ?? (/^sound-\d+$/.test(id) ? { codec: "aac", bitrate: +id.slice(6) } : id === "lossless" ? { codec: "flac", bits: 1, bitrate: 0 } : null);
  };
  // THE STEPS OF A FILE PUT IN ANOTHER's PLACE, for the parts ticked alone (`make`'s `only`).
  const chosenOf = (steps, ids, { width, height }, sound) => {
    const want = ids.map(id => /^(avc|hevc|av1)-(\d+)$/.exec(id)).filter(Boolean).map(([, codec, hh]) => ({ codec, height: +hh }));
    const tall = height > width;
    return [...new Set(want.map(w => {
      const full = { ...w, width: tall ? 1 : 1e5 };
      const own = { ...w, ...(tall ? { lines: Math.round((w.height * width) / height) } : {}) };
      return steps.find(x => x.codec === w.codec && Math.abs(x.height - w.height) < 8) ?? { ...own, bitrate: rateOf(w.codec, lines({ ...full, ...own })), audio: sound(w.codec) };
    }))];
  };
  // ONE SOUND of a song made again: its entry.
  async function soundMade(M, m, r, file, { sp, pub, from, say }) {
    const out = r.bits ? await copy.lossless(M, file) : await rendition(M, file, { codec: "aac", bitrate: r.bitrate, audio: { codec: "aac", bitrate: r.bitrate }, onProgress: p => say("encoding the sound", p) });
    if (!out) return null;
    const { bytes, codec, mime, index } = out;
    const part = new File([bytes], `${m.name}.${r.bits ? "lossless" : `${r.bitrate / 1000}k`}.mp4`, { type: "audio/mp4" });
    const ref = await files.put(part, { space: sp, public: pub, app: "audio", made: true, inline: r.bits ? false : 64 * 1024, from, onProgress: sent(say, "storing the sound") });
    return { ...r, ...(codec ? { codec } : {}), mime, size: part.size, ref, index };
  }
  // (The order `make` leaves them in: the smallest first, a lossless sound last.)
  const inOrder = rs => [...rs].sort((a, b) => !!a.bits - !!b.bits || (a.height || 0) - (b.height || 0) || (b.codec === "avc") - (a.codec === "avc") || (a.bitrate ?? 0) - (b.bitrate ?? 0));
  // ONE PART made and sent → what it changes in the list of versions.
  async function partMade(M, have, m, id, how) {
    const { sp, pub, from, say, src } = how;
    if (id === "original") {
      const source = await files.put(have.file, { space: sp, public: pub, app: m.audio ? "audio" : "video", inline: false, from, onProgress: sent(say, "keeping the original") });
      return now => ({ ...now, source, keepOriginal: true, pending: (now.pending ?? []).filter(r => !r.original) });
    }
    if (id === "strip") {
      say("scrub strip");
      const track = await new M.Input({ source: new M.BlobSource(have.file), formats: M.ALL_FORMATS }).getPrimaryVideoTrack();
      const s = await strip(M, track, await have.input.computeDuration());
      say("storing the small pictures");
      const ref = await files.put(new File([s.blob], `${m.name}.strip.jpg`, { type: "image/jpeg" }), { space: sp, public: pub, app: "video", made: true, inline: 64 * 1024, from });
      return now => ({ ...now, strip: { ref, n: s.n, cols: s.cols, w: s.w, h: s.h, every: s.every } });
    }
    const r = entryOf(m, id, have.steps);
    if (!m.audio && have.lines && lines(r) > have.lines + 8) throw refused(`${have.file.name} is only ${have.lines}p: ${lines(r)}p can't be made from it.`);
    const [width, height] = have.dims ?? [m.width, m.height];
    let made;
    if (m.audio) made = await soundMade(M, m, r, have.file, how);
    else {
      // (The file's own picture, wherever it was that: the same bytes as before.)
      have.own ??= await ownOf(M, have.file, p => say("preparing the video", p));
      const copied = have.own?.codec === r.codec && have.own.height === r.height;
      if (!copied && !(await canHere(M, r, widthFor(width, height, r.height)))) throw refused(`This device can't make ${lines(r)}p in ${LABEL[r.codec]}. Try on the device it was uploaded from.`);
      const audio = (await soundOf(have.input, say)) ? soundFor(r.codec, have.aac) : null;
      made = await stepMade(M, have, { ...r, copied, audio }, { space: sp, pub, name: m.name, from, say, width, height });
    }
    if (!made) throw refused(`${m.audio ? "This sound" : `${lines(r)}p`} could not be made on this device.`);
    const other = x => idOf(x) !== id && (m.audio || x.original || !near(x, made));
    if (src) made.src = src; else delete made.src;
    return now => ({ ...now, renditions: inOrder([...now.renditions.filter(other), made]), pending: (now.pending ?? []).filter(other) });
  }
  // EVERY VERSION from the other file now: the list is that file's, its length and its name.
  async function settled(m, file, have, { sp, src }) {
    if (!src || !m.renditions.every(r => r.src?.h === src.h)) return m;
    const track = m.audio ? null : await have.input.getPrimaryVideoTrack();
    return { ...m, from: src, name: file.name, duration: await have.input.computeDuration(), ...(track ? { width: track.displayWidth, height: track.displayHeight } : {}), vid: await videoId(await files.keyOf(file, { space: sp, public: m.pub, hash: src.h })), renditions: m.renditions.map(({ src: _, ...r }) => r) };
  }
  async function again(ref, ids, file, { from = {}, onProgress = () => {}, onPart = () => {} } = {}) {
    let doing = null; // (the part it is at)
    const say = (stage, p = 0, how = {}) => onProgress({ id: doing, stage, step: stepOf(stage), p, ...how });
    let item = await items.get.strict(ref);
    const first = await read(mainOf(item));
    if (making(first.vid)) throw refused("Its other versions are being added in this page now. Try again once that is done.");
    const at = await items.placeOf(item);
    const how = { sp: at.place, pub: !!first.pub && !!at.public, say };
    // (ANOTHER FILE: owner 2027-01-02, "replace also can create only parts user pick. not replace the whole set". What is made from it
    // says so, `src`; once every version is, the film is that file's.)
    const its = await isIts(first, file, how.sp, say);
    if (!its) how.src = { size: file.size, mark: await kept.markOf(file), h: await hashed(file, say) };
    const M = await mb(say);
    const have = { file, own: null, input: new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS }), aac: await ctx.optional("media-parts: M.canEncodeAudio", M.canEncodeAudio("aac"), () => false) };
    // (The smallest first: it is watchable soonest. What failed stops none of the others.)
    if (!first.audio) {
      const track = await have.input.getPrimaryVideoTrack();
      if (!track) throw refused(`${file.name} has no picture, so no quality of a video can be made from it.`);
      have.dims = [track.displayWidth, track.displayHeight];
      have.lines = Math.round(kinds.linesOf({ width: have.dims[0], height: have.dims[1] }));
      have.steps = await stepsOf(M, file, have);
    }
    const order = ids.map(id => partsIn(first).find(p => p.id === id) ?? versionOf(first, entryOf(first, id, have.steps) ?? { original: id === "original", codec: "avc", height: 0, bitrate: 0 }, "none")).sort((a, b) => a.size - b.size);
    for (const p of order)
      try {
        doing = p.id;
        const change = await partMade(M, have, first, p.id, { ...how, from: from[p.id] ?? {} });
        // (Its list AS IT IS NOW: changed by the part before, or on another device.)
        item = await items.get.strict(ref);
        const f = mainOf(item);
        say("manifest");
        const now = await settled({ ...change(await read(f)), pub: how.pub }, file, have, how);
        const copied = now.renditions.find(r => r.copied && !now.audio && !r.src);
        const [list, base] = await Promise.all([putManifest(now, how.sp, how.pub), copied ? putManifest(baseOf({ ...now, renditions: [copied] }), how.sp, how.pub) : null]);
        await replaceManifest(item, f, { ...list, ...(base ? { base } : how.src ? { base: undefined } : {}) });
        if (!now.pending?.length) ctx.background("media-parts: its row", letGo(ref));
        onPart(p.id, null);
      } catch (e) {
        onPart(p.id, e);
      }
  }
  // A FILE beside what an item is made of: whether it is the one it was uploaded from, which parts are made from it already, and
  // how long what is there runs (`secs`).
  async function against(ref, file, { onProgress = () => {} } = {}) {
    const item = await items.get.strict(ref);
    const m = await read(mainOf(item));
    const say = (stage, p, how) => onProgress({ step: stepOf(stage), p, ...how });
    if (await isIts(m, file, (await items.placeOf(item)).place, say)) return { same: true, has: m.renditions.filter(r => !r.src).map(idOf), secs: secs(m) };
    const mixed = m.renditions.some(r => r.src?.size === file.size) ? await hashed(file, say) : null;
    return { same: false, has: mixed ? m.renditions.filter(r => r.src?.h === mixed).map(idOf) : [], secs: secs(m) };
  }
  return { partsOf, again, against, versionOf, idOf, chosenOf };
};
