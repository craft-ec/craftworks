// VIDEO STUDIO, a capability (ARCHITECTURE §6 Video): a video made ready to stream, in the browser, at upload —
// Mediabunny (the `mediabunny` package: any common file read, WebCodecs decode and encode) writes each RENDITION as a
// FRAGMENTED MP4 (CMAF: fragments of ~4 s, a key frame every 2 s), one file each (`files`: coded, sealed, raced), its
// fragments INDEXED by byte range and time as they are written. A LEAN ladder (every byte is the uploader's upload and
// the network's keeping): ONE EFFICIENT family at full quality up to the source's height, 4K included — the one this
// device encodes in HARDWARE (measured): AV1 + Opus where it can, else HEVC + AAC (Macs, iPhones, most GPUs) — and
// H.264 + AAC only at 720p and 360p, the safety net for players that cannot decode that family. A device with no
// efficient hardware encoder makes an H.264 ladder alone. A
// POSTER and a SCRUB STRIP (a sprite of frames across the video). All of it named by one MANIFEST (JSON, a file of its
// own): what the Video item carries. (Captions are data of their own: `caption-store`.)
//
// THE LOWEST FIRST, ALL FROM THE PICKED FILE (owner, 2027-01-02: "from the uploaded file directly", "start from the lowest
// quality … and upload sequentially to higher quality"): an upload makes its smallest H.264 rendition and posts — watchable
// as soon as that is stored. The rest of the ladder is PENDING in the manifest and made here one after another, each from
// the file as it was picked (on disk: nothing is read back from the network), each done one a new manifest, the item's file
// replaced (viewers get it). Meanwhile THE PAGE STAYS: an update waits (`drafts.holds`), and the browser asks before the tab
// is closed. Closed all the same, the film is there in what was made, and its page in Studio takes the same file again to
// go on (`goOn`: the manifest says by which bytes it is known, `from`). One page at a time per video — a LEASE in the
// account's table `encodes` (with its progress, shown on the video), another's taken over when it goes quiet. (Until then
// the original was uploaded first and read back after a reload: past 2 GB that failed each minute, for ever.) It is stored,
// the last of all, only where asked (`keepOriginal`).
//
// COPIED, NOT ENCODED, where its format already streams (`video-copy`: H.264, HEVC or AV1 at a rate worth streaming): its
// packets repackaged ARE the full-quality rendition, the same bytes on every device — so the same film is stored once,
// and uploading it again puts back what an older entry lost. No other full-quality version is made; only smaller H.264
// ones, where they save something.
//
// ITS SOUND: the first track this browser can decode, the film's main one before others; AC-3 and E-AC-3, which none can, by
// `mediabunny-ac3`. A film whose sound can't be read at all (DTS, TrueHD) is REFUSED, and says so: it went up silent before.
//
//   const studio = await ctx.require("video-studio");
//   const ref = await studio.make(file, { space, public, keepOriginal, lossless, onProgress })   // the manifest's reference
//   // (lossless: a FLAC song's own sound too, for whoever chooses it; nothing for any other file)
//   (captions are `caption-store`'s: attached to the item once posted)
//   await studio.frames(file)   // pictures of a file picked, to choose its cover from: { blob, n, cols, w, h, every } | null
//   studio.progress(ref) -> { stage, p, done, of } | null          // a video still being made (the uploader's devices)
//   studio.toCome(ref) -> { ready, next: [label] } | null           // just made here: what is still added to it
//   await studio.still(itemRef) -> { ready, next, here, again } | null   // the same of an item; `again`: its file can be chosen again
//   await studio.goOn(itemRef, file) -> whether it is that film's file: the rest is made from it
//   await studio.plan(file, { keepOriginal, lossless }) -> { parts, left: [{ name, why }], note } | null   // before it is uploaded
//   await studio.partsAgainst(itemRef, file) -> { same, has, secs }: whether it is the file the item was uploaded from, all of it compared
//   studio.adding() -> [{ item, title, left, id (the version), step, p, sent, size }] · onAdding(fn)   // what this page adds to films, now
//   await studio.partsOf(item) · partsAgain(ref, ids, file, …)   // what it is made of, and chosen parts made again: `media-parts`
//   studio.MANIFEST   // its type: "application/vnd.craftworks.video+json"
// THE BASE of a film copied (`video-copy`): a manifest of the copy alone, with nothing in it of this upload (its name,
// when it was made, its scrub strip) — so it too is the same for every upload of the film. The item names it beside its
// own manifest, which `video-player` falls back from: that one lost as well, uploading the film again still brings the
// older entry back.
const baseOf = ({ v, duration, width, height, vid, renditions: [{ ref, ...copied }], pub }) => ({ v, name: "film", duration, width, height, vid, at: 0, renditions: [{ ...copied, ref: { ...ref, name: "film" } }], pending: [], pub });
// The smaller heights worth making beside a copy: under its own, at no more than half its rate (else it serves them
// itself). Beside HEVC or AV1, which not every browser plays: every one there is.
const beside = (own, heights, rateOf) => (own.codec === "avc" ? heights.filter(hh => hh < lines(own) && rateOf("avc", hh) <= own.bitrate / 2) : heights);

// A file on its way (`files.put`), said as the stage `what`: how much was SENT. (It is read through first, for its
// address; told as sent, that put the bar at its end before anything had gone.)
// (Of a large one that reading is a step of its own, told as such.)
const sent = (say, what) => e =>
  e.phase !== "reading" ? say(what, e.done / Math.max(1, e.size), { slow: e.slow ?? false, done: e.done, size: e.size }) : e.done >= e.size ? say(`checked, ${what}`, 0) : e.size > 64e6 && say(`checking, ${what}`, 0, { done: e.done, size: e.size });

// EACH STAGE AS A PERSON READS IT, exactly what is done and to what (owner 2027-01-02: "State exactly what are the steps it is
// doing for all progress and process").
const IT = /(\d+p)\b/;
const WORDS = [
  [/^loading (.*)/, m => `Loading ${m[1]}`],
  [/^comparing/, () => "Checking that it is the same file, all of it"],
  [/^tags/, () => "Reading the file's title and cover"],
  [/^tracks/, () => "Reading the file's picture and sound tracks"],
  [/^length/, () => "Reading the file's length"],
  [/^poster/, () => "Making the cover picture"],
  [/^preparing the video, silent/, () => "Copying the picture"],
  [/^preparing/, () => "Copying the picture and converting the sound"],
  [/^scrub/, () => "Making the small pictures of the timeline"],
  [/^checking, (.*)/, m => `Checking ${IT.exec(m[1])?.[1] ?? "the file"} before it is sent`],
  [/^checked, (.*)/, m => `Asking your node what it has of ${IT.exec(m[1])?.[1] ?? "the file"} already`],
  [/^(?:encoding|making) the sound/, () => "Converting the sound"],
  [/^storing the sound/, () => "Uploading the sound"],
  [/^(?:encoding|making) /, (m, s) => `Making ${IT.exec(s)?.[1] ?? "it ready to stream"}`],
  [/^storing the small pictures/, () => "Uploading the small pictures of the timeline"],
  [/^storing /, (m, s) => `Uploading ${IT.exec(s)?.[1] ?? "the video"}`],
  [/^keeping the original/, () => "Uploading the original file"],
  [/^uploading/, () => "Uploading the file as it is"],
  [/^naming/, () => "Reading the whole file once, so that the same film is stored only once"],
  [/^manifest/, () => "Saving the list of its versions"],
];
export function stepOf(stage) {
  for (const [re, words] of WORDS) {
    const m = re.exec(stage);
    if (m) return words(m, stage);
  }
  return String(stage).replace(/^./, c => c.toUpperCase());
}

// THE ORDER they are made in: the lowest first; of two as high the H.264 one, which plays everywhere; the original last.
export const inOrder = steps => [...steps].sort((a, b) => !!a.original - !!b.original || a.height - b.height || (b.codec === "avc") - (a.codec === "avc"));
const LABEL = { avc: "H.264", hevc: "HEVC", av1: "AV1" };
// (Its quality: a step's `lines`, where its height is not that; a version's own from its size.)
const lines = x => x.lines ?? Math.min(x.width || x.height, x.height);
const named = x => (x.original ? "the original" : `${LABEL[x.codec]} ${lines(x)}p`);
const SOUNDS = { dts: "DTS", ac3: "Dolby Digital", eac3: "Dolby Digital Plus" };
const silent = track => Object.assign(new Error(`The sound of this film is in a format browsers can't read${SOUNDS[track.codec] ? ` (${SOUNDS[track.codec]})` : ""}, so it would have none here. Save it with AAC sound, for example with HandBrake, and upload that file.`), { kind: "refused-expected" });

export async function start(ctx) {
  const [stored, storage, space, items, kinds, node, copy, kept, awake] = await Promise.all(["files", "storage", "space", "items", "kinds", "node", "video-copy", "upload-drafts", "awake"].map(n => ctx.require(n)));
  // (What failed in KEEPING it is marked: `made` takes no such failure for a film this browser cannot make.)
  const files = { ...stored, put: (...a) => stored.put(...a).catch(e => Promise.reject(Object.assign(e, { storing: true }))) };
  const { Fault } = await ctx.require("fault");
  const MANIFEST = "application/vnd.craftworks.video+json";

  // A PART OF THE APP this needs, fetched as it is: said, and never waited for without an end. (Its pieces are asked for until they
  // come; 2027-01-02, a node that had stopped answering: "Reading the file 0%", and nothing else, for as long as one looked.)
  const PART_MS = 5 * 60e3;
  const part = async (name, what, say) => {
    say(`loading ${what}`);
    const got = await node.within(ctx.require(name).catch(e => Promise.reject(new Fault("transient", what, { message: `${upper(what)} could not be loaded: ${e?.message ?? e}`, cause: e }))), PART_MS, null);
    if (!got) throw new Fault("transient", what, { message: `${upper(what)} has not arrived yet.` });
    return got;
  };
  const upper = s => s.replace(/^./, c => c.toUpperCase());
  const nobody = () => {};
  let loading = null;
  const mb = (say = nobody) =>
    (loading ??= (async () => {
      address = URL.createObjectURL(new Blob([await part("mediabunny", "the film reader", say)], { type: "text/javascript" }));
      return await import(address);
    })().catch(e => ((loading = null), Promise.reject(e))));
  // ITS AC-3 DECODER, fetched for a film that needs it (1.1 MB). It names `mediabunny`, which here is that address.
  let address = null;
  let dolby = null;
  const ac3 = say =>
    (dolby ??= (async () => {
      const code = new TextDecoder().decode(await part("mediabunny-ac3", "the Dolby sound reader", say)).replaceAll('from"mediabunny"', `from"${address}"`);
      const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      try {
        (await import(url)).registerAc3Decoder();
      } finally {
        URL.revokeObjectURL(url);
      }
    })().catch(e => ((dolby = null), Promise.reject(e))));
  // THE SOUND TRACK to use: the first this browser can decode, the main one before the others; null: the film has none.
  async function soundOf(input, say = nobody) {
    const main = await input.getPrimaryAudioTrack();
    if (!main) return null;
    const all = [main, ...(await input.getAudioTracks()).filter(t => t.id !== main.id)];
    for (const t of all) {
      if (/^e?ac3$/.test(t.codec ?? "") && !(await t.canDecode())) await ac3(say);
      if (await t.canDecode()) return t;
    }
    throw silent(main);
  }
  // …and how it is made (`Conversion`'s options). Two channels: what the rate is for, and every encoder takes.
  // (Opus at 48 kHz, its own rate: written at a song's 44.1 kHz, Chrome refuses the whole rendition — 12-29.)
  const soundAs = (track, { codec, bitrate }) => ({ codec, bitrate, ...(codec === "opus" ? { sampleRate: 48000 } : {}), ...(track.numberOfChannels > 2 ? { numberOfChannels: 2 } : {}), forceTranscode: true });

  // (A film's SIZES are counted by its shorter side (`kinds.linesOf`): an upright one of 1080×1920 has every step one of
  // 1920×1080 has, and was made 608×1080 at most while its height was counted.)
  // THE LADDER: heights (up to the source's), each family's bitrate at that height (bits/s).
  // THE LADDER, LEAN (every byte is the uploader's upload and the network's keeping): ONE EFFICIENT family at full
  // quality — the one this device encodes in HARDWARE: AV1 if it can, else HEVC — and H.264 only as the small safety
  // net (720p, 360p) for players that cannot decode that family. A device with no efficient hardware encoder makes an
  // H.264 ladder alone.
  const EFFICIENT_HEIGHTS = [2160, 1080, 720, 480];
  const NET_HEIGHTS = [720, 360];
  const AVC_ONLY_HEIGHTS = [2160, 1080, 720, 480, 360];
  const AVC = { 2160: 16_000_000, 1440: 9_000_000, 1080: 5_000_000, 720: 2_800_000, 480: 1_400_000, 360: 800_000, 240: 400_000 };
  const AV1 = { 2160: 9_000_000, 1440: 5_000_000, 1080: 3_000_000, 720: 1_700_000, 480: 850_000, 360: 500_000, 240: 250_000 };
  // HEVC: close to AV1's size, and encoded in HARDWARE on Macs, iPhones and most GPUs (AV1's encoder is rarer).
  const HEVC = { 2160: 10_000_000, 1440: 5_500_000, 1080: 3_300_000, 720: 1_900_000, 480: 950_000, 360: 550_000, 240: 280_000 };
  const RATES = { avc: AVC, hevc: HEVC, av1: AV1 };
  // What a rendition of that height is encoded at (one between two of the ladder's: in proportion).
  const rateOf = (codec, hh) => RATES[codec][hh] ?? Math.round((RATES[codec][360] * hh) / 360);
  // AV1 encoded in SOFTWARE (no AV1 encoder in the hardware — every Mac, most PCs) stops at 1080p to keep it in
  // reason; with a hardware AV1 encoder (NVIDIA RTX 40, Intel Arc, AMD RX 7000) it goes to the top.
  const AV1_SOFTWARE_MAX = 1080;

  // (The hardware encoder refuses some small sizes, 204×360, that the software one takes: asked for only where it is.)
  const onHardware = (M, codec, width, height) => ctx.optional("video-studio: M.canEncodeVideo", M.canEncodeVideo(codec, { width, height, hardwareAcceleration: "prefer-hardware" }), () => false);

  // ONE RENDITION: the source converted to `codec` at `height`, a fragmented MP4 — its bytes (a Blob, never whole in memory:
  // an hour of 1080p is past the 2 GB a page can hold in one), MIME, and fragment index.
  async function rendition(M, file, { codec, height, width, bitrate, audio, onProgress }) {
    const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
    const video = codec === "aac" ? null : await input.getPrimaryVideoTrack();
    const sound = audio ? await soundOf(input) : null;
    const { output, done } = copy.writer(M);
    // H.264 and HEVC on the hardware encoder where there is one; AV1 as this browser has it.
    const hardwareAcceleration = video && codec !== "av1" && (await onHardware(M, codec, width, height)) ? "prefer-hardware" : "no-preference";
    const conv = await M.Conversion.init({
      input,
      output,
      video: t => (t.id === video?.id ? { codec, height, bitrate, keyFrameInterval: 2, forceTranscode: true, hardwareAcceleration } : { discard: true }),
      audio: t => (t.id === sound?.id ? soundAs(t, audio) : { discard: true }),
      showWarnings: false,
    });
    // (A track left out is never passed over: a film went up without its sound.)
    if (!conv.isValid || conv.utilizedTracks.length !== !!video + !!sound) throw new Error(`${codec} ${height}p: ${conv.discardedTracks.map(d => d.reason).filter(x => x !== "discarded_by_user").join(", ") || "not possible here"}`);
    conv.onProgress = p => onProgress(p);
    await conv.execute();
    return { ...(await done()), mime: await output.getMimeType() };
  }

  // THE SCRUB STRIP: `n` frames across the video, `w`×`h` each, in one JPEG sprite (`cols` wide). (`at`: these moments.)
  async function strip(M, track, duration, { n = Math.max(1, Math.min(100, Math.round(duration / 2))), w = 160, at = null, quality = 0.7 } = {}) {
    const h = Math.max(1, Math.round((w * track.displayHeight) / Math.max(1, track.displayWidth)));
    const cols = 10;
    const every = duration / n;
    const sheet = new OffscreenCanvas(w * cols, h * Math.ceil(n / cols));
    const g = sheet.getContext("2d");
    const sink = new M.CanvasSink(track, { width: w, height: h, fit: "cover" });
    let i = 0;
    for await (const c of sink.canvasesAtTimestamps(at ?? Array.from({ length: n }, (_, k) => k * every))) {
      if (c) g.drawImage(c.canvas, (i % cols) * w, Math.floor(i / cols) * h);
      i++;
    }
    return { blob: await sheet.convertToBlob({ type: "image/jpeg", quality }), n, cols, w, h, every };
  }
  // PICTURES OF A FILE JUST PICKED, to choose its cover from (`cover-picker`), large enough to be one: the same sprite, of
  // fewer. Each the key frame before its moment (one picture decoded, not the seconds up to it); in a short film, where
  // that is the last one's again, the moment itself. → null: it has no picture.
  async function frames(file) {
    const M = await mb();
    const track = await new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS }).getPrimaryVideoTrack();
    if (!track) return null;
    const duration = await track.computeDuration();
    const n = Math.max(1, Math.min(24, Math.round(duration)));
    const keys = new M.EncodedPacketSink(track);
    const at = [];
    for (let k = 0; k < n; k++) {
      const t = (k * duration) / n;
      const key = (await keys.getKeyPacket(t, { metadataOnly: true }))?.timestamp ?? t;
      at.push(k && key <= at[k - 1] ? t : key);
    }
    const [width, height] = [track.displayWidth, track.displayHeight];
    return strip(M, track, duration, { n, w: Math.max(1, Math.round(320 * Math.min(1, width / height))), at, quality: 0.9 });
  }
  async function poster(M, track, duration) {
    const c = await ctx.optional("video-studio: CanvasSink", new M.CanvasSink(track, { width: 640, fit: "contain" }).getCanvas(Math.min(duration / 3, 3)), () => null);
    if (!c) return null;
    const small = new OffscreenCanvas(320, Math.round((320 * c.canvas.height) / c.canvas.width));
    small.getContext("2d").drawImage(c.canvas, 0, 0, small.width, small.height);
    const b = await small.convertToBlob({ type: "image/jpeg", quality: 0.7 });
    return await new Promise(r => {
      const fr = new FileReader();
      fr.onload = () => r(fr.result);
      fr.readAsDataURL(b);
    });
  }
  // SUBTITLES: WebVTT kept; SRT made WebVTT (its commas become points, a header added).
  async function vtt(file) {
    const text = await file.text();
    if (/^\uFEFF?WEBVTT/.test(text)) return text;
    return `WEBVTT\n\n${text.replace(/\r/g, "").replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, "$1.$2")}`;
  }

  // MAKE — the one way a video or an audio is uploaded, from any app (Videos, Audio, an editor's 🖼, a comment, a
  // message): made ready to stream (renditions, strip, cover: a manifest); a browser that cannot encode it, the file
  // AS IT IS (played by its byte ranges), with its poster and length.
  // Its own TAGS (title, artist, album, year, genre: `probe`) kept on its reference whichever way it came — so the
  // file shows the same wherever it is (Videos, Audio, inline in a post). Lyrics, being long, stay with the caller.
  async function make(file, opts = {}) {
    const say = (stage, p = 0, how = {}) => opts.onProgress?.({ stage, step: stepOf(stage), p, ...how });
    await mb(say);
    say("tags");
    const t = await ctx.optional("video-studio: probe", probe(file), () => null);
    const tags = t ? Object.fromEntries(["title", ...DETAILS].map(k => [k, t[k]]).filter(([, v]) => v)) : {};
    const ref = await made(file, opts);
    // (Sent as it is, it has only what was read here: its cover and its length.)
    return { ...(t?.cover ? { preview: t.cover } : {}), ...(t?.duration ? { duration: t.duration } : {}), ...ref, ...(Object.keys(tags).length ? { tags } : {}) };
  }
  async function made(file, opts) {
    try {
      return await encode(file, opts);
    } catch (err) {
      // (Nor is one sent as it is for want of an answer: a film of 2 GB, its sound silent in every browser.)
      // (And what was MADE but could not be kept is no reason for it either.)
      if (err?.storing || ["refused-expected", "transient", "not-yet"].includes(err?.kind)) throw err;
      ctx.failed("video-studio", err, `${file.name}: not encoded here (${err?.message ?? err}): the file as it is`);
      const isVideo = /^video\//.test(file.type);
      const m = isVideo ? await ctx.optional("video-studio: meta", (await ctx.require("video-player")).meta(file), () => ({})) : {};
      const up = await files.put(file, { space: opts.space ?? null, public: !!opts.public, app: opts.app ?? "video", inline: opts.inline ?? true, draft: opts.draft ?? null, onProgress: sent((stage, p, how) => opts.onProgress?.({ stage, step: stepOf(stage), p, ...how }), "uploading") });
      return { ...up, name: file.name, ...(m.poster ? { preview: m.poster } : {}), ...(m.width && m.height ? { width: m.width, height: m.height } : {}), ...(m.duration ? { duration: m.duration } : {}) };
    }
  }
  // THE LADDER of this film on this device: every version to make, in order, its own packets (`own`) among them.
  async function ladder(M, track, { own, sound }) {
    const [width, height] = [track.displayWidth, track.displayHeight];
    const srcH = kinds.linesOf({ width, height });
    const tall = height > width;
    const heightOf = hh => (tall ? widthFor(height, width, hh) : hh);
    const can = (codec, hh, how) => how(codec, widthFor(width, height, heightOf(hh)), heightOf(hh));
    const aac = await ctx.optional("video-studio: M.canEncodeAudio", M.canEncodeAudio("aac"), () => false);
    // Heights up to the source's (the source's own when it is below the ladder).
    const upTo = hs => {
      const out = hs.filter(x => x <= srcH);
      return out.length ? out : [Math.max(2, srcH - (srcH % 2))];
    };
    const rung = (codec, hh) => ({ codec, height: heightOf(hh), ...(tall ? { lines: hh } : {}), bitrate: rateOf(codec, hh), audio: sound ? soundFor(codec, aac) : null });
    const net = upTo(NET_HEIGHTS);
    const avc = await ctx.optional("video-studio: M.canEncodeVideo", can("avc", net.at(-1), (codec, width, height) => M.canEncodeVideo(codec, { width, height })), () => false);
    if (own) return inOrder([...(avc ? beside(own, net, rateOf).map(hh => rung("avc", hh)) : []), { codec: own.codec, height: own.height, ...(tall ? { lines: srcH } : {}), bitrate: own.bitrate, copied: true }]);
    if (!avc) throw new Error("this browser cannot encode H.264 video");
    const top = upTo(EFFICIENT_HEIGHTS)[0];
    const hardware = codec => can(codec, top, (...a) => onHardware(M, ...a));
    const efficient = (await hardware("av1")) ? "av1" : (await hardware("hevc")) ? "hevc" : null;
    return inOrder(efficient ? [...net.map(hh => rung("avc", hh)), ...upTo(EFFICIENT_HEIGHTS).map(hh => rung(efficient, hh))] : upTo(AVC_ONLY_HEIGHTS).map(hh => rung("avc", hh)));
  }
  // THE PLAN of a file just picked, before anything is made or sent (owner 2027-01-02): { parts: [as `partsOf`'s], left: [what is not
  // made, and why], note }. By its header alone: its key frames may still say that its own picture cannot be used as it is.
  // (Its ladder by its header: `media-parts`, for a part made from it.)
  async function stepsOf(M, file, have) {
    const own = await copy.suits(M, file, { rate: rateOf });
    return ladder(M, await have.input.getPrimaryVideoTrack(), { own: own.codec ? own : null, sound: await soundOf(have.input) });
  }
  async function plan(file, { keepOriginal = false, lossless = false } = {}) {
    const M = await mb();
    const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    const duration = await input.computeDuration();
    const original = versionOf({ duration, size: file.size }, { original: true }, "plan");
    if (!track) {
      const at = await input.getPrimaryAudioTrack();
      if (!at) return null;
      const parts = (await soundRates(at)).map(bitrate => versionOf({ audio: true, duration }, { codec: "aac", bitrate }, "plan"));
      return { parts: [...parts, ...(lossless && at.codec === "flac" ? [{ ...original, id: "lossless", name: "FLAC", note: "lossless, the file's own sound" }] : []), ...(keepOriginal && !lossless ? [original] : [])], left: [], note: "", duration, lines: 0 };
    }
    const main = await input.getPrimaryAudioTrack();
    const sound = await soundOf(input); // (refused here, before a word is typed, where nobody would hear it)
    const own = await copy.suits(M, file, { rate: rateOf });
    const steps = await ladder(M, track, { own: own.codec ? own : null, sound });
    const top = kinds.linesOf({ width: track.displayWidth, height: track.displayHeight });
    const left = NET_HEIGHTS.filter(hh => hh < top && !steps.some(r => lines(r) === hh)).map(hh => ({ name: `${hh}p`, why: own.codec ? `the film's own ${top}p needs little more than it would` : "this browser can't make it" }));
    if (!own.codec && !steps.some(r => lines(r) === top)) left.unshift({ name: `${top}p`, why: `${own.why}, and this device can't make it` });
    if (!keepOriginal) left.push({ name: "The original file", why: "only kept when you ask for it below" });
    const note = [!own.codec ? `The picture is made again in every quality: ${own.why}.` : "", sound && SOUNDS[main?.codec] ? `Its ${SOUNDS[main.codec]} sound is made into one that every browser plays.` : "", main ? "" : "It has no sound."].filter(Boolean).join(" ");
    return { parts: [...steps.map(r => versionOf({ duration }, r, "plan")), ...(keepOriginal ? [original] : [])], left, note, duration, lines: top };
  }
  // THE BEST QUALITY an item has made, in lines: what a film put in its place has to reach first (`make`'s `atLeast`).
  async function bestOf(item) {
    const f = item?.files?.find(x => x.type === MANIFEST);
    const m = f && (await ctx.optional("video-studio: manifest", manifestOf(f), () => null));
    return m && !m.audio ? Math.max(0, ...m.renditions.map(lines)) : 0;
  }
  const soundFor = (codec, aac) => (codec === "av1" ? { codec: "opus", bitrate: 96_000 } : { codec: aac ? "aac" : "opus", bitrate: 128_000 });
  // THE SOURCE's OWN PACKETS where they stream as they are (null: they do not).
  const ownOf = async (M, file, onProgress) => {
    const aac = await ctx.optional("video-studio: M.canEncodeAudio", M.canEncodeAudio("aac"), () => false);
    const sound = async (input, codec) => {
      const track = await soundOf(input);
      return { track, options: track && soundAs(track, soundFor(codec, aac)) };
    };
    return copy.make(M, file, { rate: rateOf, sound, onProgress });
  };
  // ONE STEP of it made from the picked file and stored: its manifest entry (null: not possible here after all).
  async function stepMade(M, have, step, { space, pub, name, draft = null, from = null, say, width, height }) {
    if (!step.copied) return makeRendition(M, have, step, { space, pub, name, draft, from, say, width: widthFor(width, height, step.height) });
    have.own ??= await ownOf(M, have.file, p => say("preparing the video", p));
    return have.own && storeCopy(have.own, { space, pub, file: have.file, draft, from, say, as: `storing the video ${lines(have.own)}p` });
  }
  async function encode(file, { space = null, public: pub = false, keepOriginal = false, lossless = false, draft = null, atLeast = 0, only = null, onProgress = () => {} } = {}) {
    // (Told with every step: its parts, those made, the one it is at and those to come; `turn`, which of those made before it is posted.)
    let parts = null;
    const say = (stage, p = 0, how = {}) => onProgress({ stage, step: stepOf(stage), p, ...how, ...(parts?.() ?? {}) });
    const M = await mb(say);
    say("tracks");
    const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) return makeAudio(M, file, input, { space, pub, keepOriginal, lossless, draft, only, say });
    const [width, height] = [track.displayWidth, track.displayHeight];
    // (Read before anything else: a film that would be silent is refused at once.)
    const sound = await soundOf(input, say);
    say("length");
    const duration = await input.computeDuration();
    say("poster");
    const posterUrl = await poster(M, track, duration);
    const have = { file, own: await ownOf(M, file, p => say(`preparing the video${sound ? "" : ", silent"}`, p)), due: true, missed: 0, tries: 0 };
    const all = await ladder(M, track, { own: have.own, sound });
    // (`only`: the parts chosen of it, where it takes another file's place.)
    const aac = !!only && (await ctx.optional("video-studio: M.canEncodeAudio", M.canEncodeAudio("aac"), () => false));
    const steps = only ? inOrder(chosenOf(all, only, { width, height }, codec => (sound ? soundFor(codec, aac) : null))) : all;
    say("scrub strip");
    const sp = await ctx.optional("video-studio: strip", strip(M, track, duration), () => null);
    // THE FIRST, the lowest, now (one refused by this encoder: the next) — the rest pending. Beside it THE VIDEO's ID, fixed
    // now (a re-key later does not change it), from the original's key — public: its content alone (the same video anywhere
    // has one id); otherwise salted by its space (only its readers can name it).
    // (IN ANOTHER FILM's PLACE — `atLeast`, its best quality —: as many as make it as good, so nobody has less to watch meanwhile.)
    const made = [];
    let now = null;
    const last = [{ original: true }].filter(() => keepOriginal);
    parts = () => ({
      at: now && idOf(now),
      parts: [...made.map(r => versionOf({ duration }, r, "made")), ...[now, ...steps, ...last].filter(Boolean).map(r => versionOf({ duration, size: file.size }, r, "pending"))],
      turn: { n: made.length, of: made.length + 1 + Math.max(0, steps.findIndex(r => lines(r) >= atLeast)) * !!atLeast },
    });
    const first = async () => {
      while (steps.length) {
        now = steps.shift();
        const r = await stepMade(M, have, now, { space, pub, name: file.name, draft, say, width, height });
        now = null;
        if (r) made.push(r);
        if (r && lines(r) >= atLeast) break;
      }
      if (!made.length) throw new Error("no version of it could be made here");
      say("naming");
    };
    const [[vid, from]] = await Promise.all([known(file, { space, pub }), first()]);
    const pending = [...steps, ...last];
    const copied = made.find(r => r.copied);
    if (sp) say("storing the small pictures");
    const stripRef = sp ? await files.put(new File([sp.blob], `${file.name}.strip.jpg`, { type: "image/jpeg" }), { space, public: pub, app: "video", made: true, inline: 64 * 1024 }) : null; // (in the manifest, never in a row)
    // (Captions are data of their own — `caption-store` — attached to the item once it is posted.)
    say("manifest");
    const manifest = {
      v: 1,
      name: file.name,
      duration,
      width,
      height,
      from,
      vid,
      at: Date.now(), // when the video was made: nothing about it (a subtitle) is older
      renditions: made,
      pending,
      ...(sp ? { strip: { ref: stripRef, n: sp.n, cols: sp.cols, w: sp.w, h: sp.h, every: sp.every } } : {}),
      pub: !!pub,
      keepOriginal: !!keepOriginal,
    };
    // (Beside each other: either can be slow.)
    const [ref, base] = await Promise.all([putManifest(manifest, space, pub), copied ? putManifest(baseOf({ ...manifest, renditions: [copied] }), space, pub) : null]);
    if (pending.length) picked.set(vid, Object.assign(have, { root: ref.root, ready: made.at(-1), next: pending }));
    say("done", 1);
    // The rest: once the item is posted (a moment for its row to be there).
    setTimeout(kick, 3000);
    return { ...ref, ...(base ? { base } : {}), ...(posterUrl ? { preview: posterUrl } : {}), duration, width, height };
  }

  // BY WHAT ITS FILE IS KNOWN AGAIN, when the rest is made from it (`goOn`) or a part of it made again (`again`): its size and
  // samples, told at once, and the hash of all of it. → [the video's id, that]
  const known = async (file, { space, pub }) => {
    const [h, mark] = await Promise.all([files.hashOf(file), kept.markOf(file)]);
    return [await videoId(await files.keyOf(file, { space, public: pub, hash: h })), { size: file.size, mark, h }];
  };
  const videoId = async key => node.hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array([...new TextEncoder().encode("craftworks video id"), ...node.bytes(key)]))));
  // WHAT A SOUND IS MADE IN, bits/s, the smallest first: a small one for a slow link and a high one; no more than its source
  // is worth (an MP3 of 128 kbps gains nothing at 192), and one alone where that is little. (AAC at these rates only: Windows
  // and Macs encode no others.)
  const LOSSY = new Set(["mp3", "aac", "opus", "vorbis", "ac3", "eac3"]);
  async function soundRates(at) {
    const had = LOSSY.has(at.codec) ? (await ctx.optional("video-studio: its rate", at.computePacketStats(200), () => null))?.averageBitrate : null;
    return !had || had > 170_000 ? [96_000, 192_000] : had > 110_000 ? [96_000, 160_000] : [128_000];
  }
  // AUDIO (a song, a podcast, an audiobook): its renditions in AAC, which every browser plays (`soundRates`), and a FLAC's own
  // sound where asked (`lossless`: copied, `video-copy`) — each a fragmented MP4 (streamed and seekable as a video is), its
  // COVER (embedded, or none) and its TAGS (title, artist, album …) kept.
  async function makeAudio(M, file, input, { space, pub, keepOriginal, lossless, draft = null, only = null, say }) {
    const at = await input.getPrimaryAudioTrack();
    if (!at) throw new Error("no audio or video in this file");
    const duration = await input.computeDuration();
    const tags = await ctx.optional("video-studio: input.getMetadataTags", input.getMetadataTags(), () => ({}));
    const cover = await coverOf(tags);
    // Each made, then each sent: how far it is, by the bytes of them all.
    const made = [];
    if (await ctx.optional("video-studio: M.canEncodeAudio", M.canEncodeAudio("aac"), () => false))
      for (const bitrate of only ? only.map(id => +id.split("sound-")[1]).filter(Boolean).sort((a, b) => a - b) : await soundRates(at)) {
        const tell = p => say("encoding the sound", p);
        const out = await ctx.optional("video-studio: its sound", rendition(M, file, { codec: "aac", bitrate, audio: { codec: "aac", bitrate }, onProgress: tell }), () => null);
        if (out) made.push({ ...out, codec: "aac", bitrate, name: `${bitrate / 1000}k` });
      }
    // (Copied, the same bytes from the same FLAC on every device: stored once, whoever uploads it.)
    const own = lossless ? await copy.lossless(M, file) : null;
    if (own) made.push({ ...own, name: "lossless", of: file });
    if (!made.length) throw new Error("this browser cannot encode AAC audio");
    const parts = made.map(x => new File([x.bytes], `${file.name}.${x.name}.mp4`, { type: "audio/mp4" }));
    const all = parts.reduce((n, f) => n + f.size, 0);
    let before = 0;
    const renditions = [];
    for (const [i, { codec, mime, bitrate, index, bits, rate, of }] of made.entries()) {
      const onProgress = e => e.phase !== "reading" && say("storing the sound", (before + e.done) / Math.max(1, all), { slow: e.slow ?? false, done: before + e.done, size: all });
      const ref = await files.put(parts[i], { space, public: pub, app: "audio", made: true, inline: of ? false : 64 * 1024, ...(of ? { of } : {}), draft, onProgress });
      renditions.push({ codec, mime, width: 0, height: 0, bitrate, size: parts[i].size, ...(own && of ? { copied: true, bits, rate } : {}), ref, index });
      before += parts[i].size;
    }
    // THE ORIGINAL, where it is to be kept: its own sound, if that is here already.
    const original = keepOriginal && !own ? await files.put(file, { space, public: pub, app: "audio", inline: false, draft, onProgress: sent(say, "keeping the original") }) : null;
    const source = original ?? (keepOriginal ? renditions.at(-1).ref : null);
    // Its ID by the files' rule (public: the content alone; private: salted by its space) — kept or not.
    const [vid, from] = await known(file, { space, pub });
    const manifest = {
      v: 1,
      audio: true,
      at: Date.now(),
      name: file.name,
      duration,
      from,
      vid,
      renditions,
      pending: [],
      tags: { title: tags.title ?? null, ...detailsOf(tags), lyrics: tags.lyrics ?? null },
      pub: !!pub,
      keepOriginal: !!keepOriginal,
      ...(source ? { source } : {}),
    };
    const ref = await putManifest(manifest, space, pub);
    say("done", 1);
    return { ...ref, ...(cover ? { preview: cover } : {}), duration, audio: true };
  }
  // The COVER a file's tags carry, small (or null).
  async function coverOf(tags) {
    const img = tags.images?.find(i => i.kind === "coverFront") ?? tags.images?.[0];
    return img ? await ctx.optional("video-studio: shrink", shrink(new Blob([img.data], { type: img.mimeType }), 320), () => null) : null;
  }
  async function shrink(blob, w) {
    const bmp = await createImageBitmap(blob);
    const c = new OffscreenCanvas(w, Math.round((w * bmp.height) / bmp.width));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const b = await c.convertToBlob({ type: "image/jpeg", quality: 0.75 });
    return await new Promise(r => {
      const fr = new FileReader();
      fr.onload = () => r(fr.result);
      fr.readAsDataURL(b);
    });
  }
  // WHAT A FILE's TAGS SAY IT IS (`media-catalog` browses by them): its numbers in the album, and who the album is by where
  // that is not the song's artist.
  const DETAILS = ["artist", "album", "albumArtist", "track", "disc", "year", "genre"];
  const detailsOf = t => ({ artist: t.artist ?? null, album: t.album ?? null, albumArtist: t.albumArtist && t.albumArtist !== t.artist ? t.albumArtist : null, track: t.trackNumber || null, disc: t.discNumber && (t.discsTotal ?? 2) > 1 ? t.discNumber : null, genre: t.genre ?? null, year: t.date && !Number.isNaN(+new Date(t.date)) ? new Date(t.date).getFullYear() : null });
  // The TAGS a file carries (title, artist, album, genre, year; embedded lyrics; its cover), to fill the upload form.
  async function probe(file) {
    const M = await mb();
    const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
    const t = await ctx.optional("video-studio: input.getMetadataTags", input.getMetadataTags(), () => ({}));
    return { title: t.title ?? null, ...detailsOf(t), lyrics: t.lyrics ?? null, cover: await coverOf(t), flac: (await ctx.optional("video-studio: input.getPrimaryAudioTrack", input.getPrimaryAudioTrack(), () => null))?.codec === "flac", duration: await ctx.optional("video-studio: input.computeDuration", input.computeDuration(), () => null), video: !!(await ctx.optional("video-studio: input.getPrimaryVideoTrack", input.getPrimaryVideoTrack(), () => null)) };
  }
  const widthFor = (w, h, hh) => Math.max(2, Math.round((hh * w) / h / 2) * 2);
  // ONE RENDITION made and stored: its manifest entry (null: this browser's encoder refused it).
  // (Made and not stored, the network refusing it: kept on `have`, not encoded again for the next try.)
  async function makeRendition(M, have, r, { space, pub, name, draft = null, from = null, say, width = null }) {
    const label = named(r);
    const was = have.out?.label === label ? have.out.out : null;
    const out = was ?? (await rendition(M, have.file, { ...r, width, onProgress: p => say(`encoding ${label}`, p) }).catch(e => {
      ctx.failed("video", e, `${label} left out: ${e.message ?? e}`);
      return null;
    }));
    if (!out) return null;
    have.out = { label, out };
    say(`storing ${label}`);
    const ref = await files.put(new File([out.bytes], `${name}.${r.codec}.${r.height}p.mp4`, { type: "video/mp4" }), { space, public: pub, app: "video", made: true, inline: 64 * 1024, draft, from, onProgress: sent(say, `storing ${label}`) });
    have.out = null;
    return { codec: r.codec, mime: out.mime, width, height: r.height, bitrate: r.bitrate, size: out.bytes.size, ref, index: out.index };
  }
  // A video's OWN PACKETS stored (`video-copy`): its manifest entry. `as`: the stage said, by what else there is to do.
  async function storeCopy({ bytes, codec, mime, width, height, bitrate, index, exact }, { space, pub, file, draft = null, from = null, say, as }) {
    const ref = await files.put(new File([bytes], `${file.name}.${codec}.${height}p.mp4`, { type: "video/mp4" }), { space, public: pub, app: "video", inline: false, made: true, of: file, draft, from, onProgress: sent(say, as) });
    return { codec, mime, width, height, bitrate, size: bytes.size, ...(exact ? { copied: true } : {}), ref, index };
  }
  // Never inline: it grows with the video (its fragment index), and the item's row must stay small. (`made`: written again
  // after each version made later, and listed as an upload of this person's while it went up.)
  const putManifest = (m, space, pub) => files.put(new File([JSON.stringify(m)], `${m.name}.video.json`, { type: MANIFEST }), { space, public: pub, app: "video", inline: false, made: true });
  // CAN THIS DEVICE make it: H.264 as the browser has it (hardware or not), AV1 in hardware at any height, in
  // software up to 1080p. What it cannot is left PENDING for another of this person's devices that can.
  async function canHere(M, r, width) {
    // HEVC only on a hardware encoder (a software one would take far too long).
    if (r.copied || r.original) return true;
    if (r.codec === "hevc") return onHardware(M, "hevc", width, r.height);
    if (r.codec === "av1") {
      const hw = await onHardware(M, "av1", width, r.height);
      if (hw) return true;
      if (lines(r) > AV1_SOFTWARE_MAX) return false;
    }
    return ctx.optional("video-studio: M.canEncodeVideo", M.canEncodeVideo(r.codec, { width, height: r.height }), () => false);
  }

  // THE FILES PICKED in this page, whose films have versions to make (on disk, nothing of them in memory): video id →
  //   { file, own: its packets copied, out: a version made and not stored yet, due: whether the page stays for it, root, ready, next }
  const picked = new Map();
  const staying = () => [...picked.values()].some(x => x.due);
  // WHAT THIS PAGE IS ADDING to films already published, step by step (owner 2027-01-02: Studio showed nothing of it after the 360p),
  // kept here and not read from its lease, a save written down four times a minute: `now` is the version being made.
  const watching = new Set();
  let telling = null;
  const tellAdding = () => (telling ??= setTimeout(() => ((telling = null), watching.forEach(f => f() === false && watching.delete(f))), 400));
  const adding = () => {
    const due = [...picked.values()].filter(x => x.due);
    const other = due.some(x => x.now); // (one version is made at a time)
    return due.map(x => ({ item: x.item ?? null, title: x.title || x.file.name, left: x.left ?? x.next.length, ...(x.now ?? { id: null, step: other ? "Waiting its turn" : "Getting the next version ready", p: 0, sent: 0, size: 0 }) }));
  };
  const onAdding = async fn => (watching.add(fn), () => watching.delete(fn));
  (await ctx.require("drafts")).holds(staying);
  addEventListener("beforeunload", e => staying() && (e.preventDefault(), (e.returnValue = "Your video stays in the quality it has now, if you leave.")));

  // THE BACKGROUND: the films picked here with renditions pending, made one at a time.
  const LEASE_QUIET = 2 * 60 * 1000;
  const SAY_EVERY = 15 * 1000; // (each a save, for the person's other devices: 1,210 in one evening at 5 s)
  const TRIES = 5;
  const parsed = v => {
    try {
      return JSON.parse(v ?? "null");
    } catch {
      return null;
    }
  };
  const device = (crypto.randomUUID?.() ?? String(Math.random())).slice(0, 12);
  const leases = () => storage.table("encodes");
  const away = () => ["silent", "lost"].includes(node.standing().s);
  let working = false;
  let again = false;
  // A WATCHDOG: the work here reports as it goes (`lease`); none for LEASE_QUIET means it hung (a store sat at 45% with
  // nothing sent, 2026-10-06) — the next kick starts it again rather than waiting on it forever.
  // HEARD FROM when a run starts and at each video it reaches, not only while it encodes (10-15: a run only slow to
  // read was never heard from, so every change "started again" another beside it — dozens a minute, all at once). A
  // run started again takes over: the hung one, superseded (`run`), stops at its next step.
  let lastBeat = 0;
  let run = 0;
  let holding = null;
  async function kick() {
    // (A node that does not answer is no hang: what is under way goes on once it does, and a second run beside it would send twice.)
    // (Nor is a page the browser stopped for a while: it goes on where it was.)
    if (working && (away() || awake.paused()?.at > lastBeat)) lastBeat = Date.now();
    if (working && Date.now() - lastBeat < LEASE_QUIET) return void (again = true);
    if (working) ctx.log("video", { what: "background: no progress for 2 minutes — started again" });
    const mine = ++run;
    working = true;
    lastBeat = Date.now();
    // (Made and sent, all of it: the browser is not to stop this page meanwhile. One run holds it, the newest.)
    holding?.();
    holding = picked.size ? awake.hold("further versions of a video") : null;
    try {
      do {
        again = false;
        await work(mine);
      } while (again && mine === run);
    } catch (e) {
      ctx.failed("video", e, `background: ${e.message ?? e}`);
    } finally {
      if (mine === run) (working = false), holding?.(), (holding = null);
      tellAdding();
    }
  }
  async function work(mine) {
    if (!picked.size || !(await space.account())) return;
    const me = await space.account();
    const t = await leases();
    await t.settled;
    const seen = new Set();
    for (const v of await items.list({ by: me.id }, "new", kinds.inDomain("video"))) {
      if (mine !== run) return; // superseded: a newer run does this
      lastBeat = Date.now();
      const f = v.files?.find(x => x.type === MANIFEST);
      const listed = f && (await ctx.optional("video-studio: manifest", manifestOf(f), () => null));
      const have = listed && picked.get(listed.vid);
      if (!have) continue;
      // (AS IT IS NOW: right after a version was added the list may still hold the item from before it, and that version was
      // made and added a second time.)
      const cur = await latest(v.ref);
      if (cur?.manifest.vid !== listed.vid) continue;
      const m = cur.manifest;
      Object.assign(have, { item: v.ref, title: cur.item.title, left: m.pending?.length ?? 0 });
      const row = t.rows().find(r => r.key === v.ref)?.value ?? null;
      if (!m.pending?.length) {
        if (!seen.has(have)) have.due = false;
        if (row) await t.remove(v.ref);
        continue;
      }
      seen.add(have);
      have.due = have.tries < TRIES;
      // The LEASE: another page making it, and heard from lately — theirs.
      const held = parsed(row);
      if (held && !held.waiting && held.device !== device && Date.now() - held.at < LEASE_QUIET) continue;
      try {
        if (await nextOf(cur.item, cur.file, m, have, t)) return void (again = true);
      } catch (e) {
        have.now = null;
        // (The line or the node gone is nobody's failure: gone on with once it answers, for as long as the page is open.)
        if (away() || e?.kind === "transient") {
          ctx.failed("video", e, `a version of “${have.title}” waits for the node: ${e.message ?? e}`);
          const was = away();
          await node.whenAnswers();
          return void (again ||= was); // (answering, and not taking it: at the next minute's turn)
        }
        // (Tried again at the next turn. Refused time after time, it no longer keeps the page from an update.)
        if (++have.tries >= TRIES) have.due = false;
        throw e;
      }
    }
    // (Its item not among them: not posted after all, or removed.)
    for (const x of picked.values()) if (x.due && !seen.has(x) && ++x.missed > 3) x.due = false;
  }
  // ONE RENDITION of a video — the lowest pending this device CAN make (the rest wait for one that can) — then the manifest
  // written again and the item's file replaced. → whether one was done with.
  async function nextOf(v, f, m, have, t) {
    const count = { done: m.renditions.length, of: m.renditions.length + m.pending.length };
    const lease = (stage, p, more = {}) => ((lastBeat = Date.now()), t.put(v.ref, JSON.stringify({ device, at: Date.now(), stage, p: Math.round((p || 0) * 100) / 100, ...count, ...more })));
    let beat = 0;
    const shown = (stage, p, { done, size } = {}) => r && ((have.now = { id: r.original ? "original" : `${r.codec}-${r.height}`, step: stepOf(stage), p: p || 0, sent: done ?? 0, size: size ?? 0 }), tellAdding());
    const say = (stage, p, { done, size } = {}) => (shown(stage, p, { done, size }), (lastBeat = Date.now()), lastBeat - beat > SAY_EVERY && ((beat = lastBeat), ctx.background("video-studio: lease", lease(stepOf(stage), p, size ? { sent: done, size } : {}))));
    const M = await mb();
    let r = null;
    for (const x of m.pending) if (!r && (await canHere(M, x, widthFor(m.width, m.height, x.height)))) r = x;
    if (!r) {
      have.due = false;
      await lease(`waiting for a device that can encode ${m.pending.map(named).join(", ")}`, 0, { waiting: true });
      return false;
    }
    const first = r.original ? "keeping the original" : r.copied ? "preparing the video" : `making ${named(r)}`;
    shown(first, 0);
    await lease(stepOf(first), 0);
    const sp = v.board ? (await space.mine.strict()).find(x => x.id === v.board.id) ?? null : null;
    const original = r.original ? await files.put(have.file, { space: sp, public: m.pub, app: "video", inline: false, onProgress: sent(say, "keeping the original") }) : null;
    const made = original ? null : await stepMade(M, have, r, { space: sp, pub: m.pub, name: m.name ?? "video", say, width: m.width, height: m.height });
    // Made, or refused by this encoder after all: out of the pending either way (a refusal is not tried again here).
    // Applied to the manifest as it is NOW (it may have changed while this was encoding).
    const cur = (await latest(v.ref)) ?? { item: v, manifest: m, file: f };
    const same = x => named(x) === named(r) && !!x.copied === !!r.copied;
    const next = { ...cur.manifest, renditions: made && !cur.manifest.renditions.some(x => named(x) === named(made)) ? [...cur.manifest.renditions, made] : cur.manifest.renditions, pending: (cur.manifest.pending ?? []).filter(x => !same(x)), ...(original ? { source: original } : {}) };
    // (All made: an original stored by an upload from before is let go of.)
    if (!next.pending.length && !next.keepOriginal) delete next.source;
    const [ref, base] = await Promise.all([putManifest(next, sp, m.pub), made?.copied ? putManifest(baseOf({ ...next, renditions: [made] }), sp, m.pub) : null]);
    await replaceManifest(cur.item, cur.file, { ...ref, ...(base ? { base } : {}) });
    Object.assign(have, { tries: 0, now: null, left: next.pending.length });
    if (!next.pending.length) have.due = false; // (nothing more: the page is free to go)
    tellAdding();
    if (!next.pending.length) await t.remove(v.ref), (have.own = null);
    return true;
  }
  async function progress(ref) {
    const t = await ctx.optional("video-studio: leases", leases(), () => null);
    return parsed(t?.rows().find(r => r.key === ref)?.value);
  }
  // Started with the page (the header asks for it), and whenever this person's posts change.
  // And EVERY MINUTE: a lease whose page went away (closed, reloaded) goes quiet, and an open page takes it over then.
  setTimeout(() => (ctx.background("video-studio: space.account", space.account().then(a => a && kick())), items.onChange(() => kick())), 5000);
  (await ctx.require("lifecycle")).job("video-leases", { every: 60000, delay: 60000, needs: async () => !!(await space.account()) || "nobody is logged in", run: () => kick() });

  const manifestOf = async f => (await ctx.require("video-player")).manifest(f);
  // WHAT IS STILL ADDED to a video: one just made here (`ref`, a manifest's), or an item's.
  const saidOf = (ready, next) => ({ ready: `${lines(ready)}p`, next: [...new Set(next.map(x => (x.original ? "the original" : `${lines(x)}p`)))] });
  const toCome = ref => [...picked.values()].filter(x => x.root === ref.root).map(x => saidOf(x.ready, x.next))[0] ?? null;
  async function still(ref) {
    const m = (await latest(ref))?.manifest;
    if (!m?.pending?.length || !m.renditions.length) return null;
    return { ...saidOf(m.renditions.reduce((a, b) => (b.height > a.height ? b : a)), m.pending), here: !!picked.get(m.vid)?.due, again: !!m.from };
  }
  // ITS FILE CHOSEN AGAIN, after its page was closed: the rest is made from it. (False: another file, or nothing to add.)
  async function goOn(ref, file) {
    const m = (await latest(ref))?.manifest;
    if (!m?.pending?.length || m.from?.size !== file.size || m.from.mark !== (await kept.markOf(file))) return false;
    picked.set(m.vid, { own: null, ...picked.get(m.vid), file, due: true, missed: 0, tries: 0, item: ref, title: m.name, left: m.pending.length, now: null });
    tellAdding();
    ctx.background("video-studio: kick", kick());
    return true;
  }

  // A video's item and manifest as they are now.
  async function latest(ref) {
    const item = await items.get(ref);
    const file = item?.files?.find(x => x.type === MANIFEST);
    if (!file) return null;
    return { item, file, manifest: JSON.parse(await (await files.get(file)).text()) };
  }
  // The item's manifest replaced by a new one (its poster and size kept on the reference — as they are now: another cover
  // may have been chosen while the new one was stored).
  async function replaceManifest(item, old, ref) {
    const now = (await items.get(item.ref)) ?? item;
    const was = now.files?.find(x => x.root === old.root) ?? old;
    await items.setFiles(item.ref, (now.files ?? item.files).map(x => (x === was || x === old ? { ...(was.base ? { base: was.base } : {}), ...ref, ...(was.preview ? { preview: was.preview } : {}), duration: was.duration, width: was.width, height: was.height } : x)));
  }

  // THE QUEUE (the header's ⏳): this person's videos with renditions still to make — what is being made now, by which
  // device, and whether it went quiet (its page gone: an open page takes it over within a minute).
  async function queue() {
    const me = await space.account();
    if (!me) return [];
    const t = await leases();
    const mine = await items.list({ by: me.id }, "new", kinds.inDomain("video"));
    const out = [];
    for (const v of mine) {
      const f = v.files?.find(x => x.type === MANIFEST);
      if (!f) continue;
      const m = await ctx.optional("video-studio: manifest", manifestOf(f), () => null);
      if (!m?.pending?.length) continue;
      const l = parsed(t.rows().find(r => r.key === v.ref)?.value);
      const quiet = !l || Date.now() - l.at > LEASE_QUIET;
      out.push({
        ref: v.ref,
        title: v.title || m.name || "video",
        done: m.renditions.length,
        of: m.renditions.length + m.pending.length,
        next: m.pending.map(named),
        stage: !l || (quiet && !l.waiting) ? "waiting for its turn" : l.stage,
        p: quiet ? 0 : l.p,
        ...(!quiet && l.size ? { sent: l.sent, size: l.size } : {}),
        here: !!l && l.device === device && !quiet,
        // (Nobody is making it: its page was closed, and its file has to be chosen again.)
        stopped: quiet && !making(m.vid),
        // (Another page of theirs was at it less than two minutes ago: open still, or just closed.)
        away: !quiet && l.device !== device && !making(m.vid),
      });
    }
    return out;
  }
  // Told when the queue may have changed (a lease moved, a video listed or made): what shows it redraws then.
  const onQueue = async fn => ((await leases()).onChange(fn), items.onChange(fn));
  // (Its part: what one is made of, and chosen parts of it made again.)
  // (Nothing more to make of one: what a page said of its making goes, one closed long ago too.)
  const letGo = async ref => {
    const t = await leases();
    await t.settled;
    if (t.rows().some(r => r.key === ref && r.value)) await t.remove(ref);
  };
  const making = vid => !!picked.get(vid)?.due;
  const { partsOf, again: partsAgain, against, versionOf, idOf, chosenOf } = (await ctx.require("media-parts"))({ files, space, items, kinds, kept, copy, MANIFEST, HEIGHTS: NET_HEIGHTS, mb, rendition, stepMade, ownOf, soundOf, soundFor, strip, canHere, rateOf, widthFor, putManifest, replaceManifest, letGo, videoId, baseOf, lines, sent, stepOf, making, LABEL, stepsOf });
  return { partsOf, partsAgain, partsAgainst: against, plan, bestOf, make, probe, frames, progress, kick, toCome, still, goOn, queue, onQueue, adding, onAdding, videoId, MANIFEST };
}
