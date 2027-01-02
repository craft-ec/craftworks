// VIDEO COPY, a capability (ARCHITECTURE §6 Video): a video whose format already suits streaming, made ready WITHOUT
// ENCODING: its packets are copied as they are into the fragmented MP4 a rendition is (`video-studio`). Copying is an
// exact recipe where encoding is not (each device's encoder decides for itself): the same video gives the same bytes on
// every device, so it is stored once, and uploading it again puts back what an older entry lost.
//
// So nothing here may depend on the moment or the machine: packets are taken in the order of their time (never two
// tracks racing), and the times Mediabunny writes in the header (when the file was made) are cleared. A new Mediabunny
// may write other bytes: tools/video-copy.test.mjs holds what this one writes.
//
//   const copy = await ctx.require("video-copy");
//   const got = await copy.make(M, file, { rate, sound, onProgress })   // { bytes: Blob, mime, index, codec, width, height, bitrate,
//                                                                       //   exact }, or null: it has to be encoded (`why` is logged)
//   await copy.suits(M, file, { rate })   // whether it would be, by its header alone: { codec, width, height, bitrate } or { why }
//   const own = await copy.lossless(M, file)   // a FLAC file's own sound, the same way: { bytes, mime, index, codec, bitrate, bits, rate }; else null
//   rate(codec, height): what a rendition of that size is encoded at, bits/s
//   sound(input, codec) → { track, options }: its sound MADE (`Conversion`'s options) where its own can't be copied; its
//     picture is still copied. `exact`: every byte is the film's own, so the same everywhere (false: its sound was made here)
//   copy.writer(M)   // { output, done() → { bytes: Blob, index } }: a rendition written straight into a Blob
// WHAT PLAYS AS IT IS: 8-bit H.264 (what every browser decodes), HEVC Main and Main 10, AV1 Main, each with the sound
// our own renditions of that family have.
const VIDEO = { avc: /^avc1\.(42|4d|58|64)/i, hevc: /^(hvc1|hev1)\.[12]\./i, av1: /^av01\.0\./i };
const AUDIO = { avc: ["aac"], hevc: ["aac"], av1: ["opus", "aac"] };
// KEY FRAMES at most this far apart, in seconds: a fragment starts at one, and a seek reads its whole fragment. (The
// usual encoder's own setting is one in 250 frames: 10.4 s of a film.)
const KEY_GAP = 12;
// At most this many times what we would encode it at: more is a disc's rate, too much to stream or keep.
const RATE_MAX = 2;

class Unsuited extends Error {}
const unless = (ok, why) => {
  if (!ok) throw new Unsuited(why);
};
// The ladder's height a picture belongs to: a wide film of 1920×800 is a 1080p one.
const sizeOf = (w, h) => Math.round(Math.max(Math.min(w, h), (Math.max(w, h) * 9) / 16));

// The tracks to copy, each with what its decoder needs; refused where a browser could not play them as they are.
async function tracksOf(M, input) {
  const [v, a] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()];
  unless(v && VIDEO[v.codec], `its video is ${v?.codec ?? "unknown"}`);
  const config = await v.getDecoderConfig();
  unless(VIDEO[v.codec].test(config?.codec ?? ""), `its video is ${config?.codec}`);
  unless(v.codec === "av1" || config.description, "its video names no codec setup of its own");
  unless(!v.rotation && v.displayWidth === v.codedWidth && v.displayHeight === v.codedHeight, "its picture is turned or stretched");
  if (a && !AUDIO[v.codec].includes(a.codec)) return { v, tracks: null };
  const video = { source: new M.EncodedVideoPacketSource(v.codec), packets: new M.EncodedPacketSink(v).packets(), config, video: true };
  const audio = a && { source: new M.EncodedAudioPacketSource(a.codec), packets: new M.EncodedPacketSink(a).packets(), config: await a.getDecoderConfig() };
  return { v, tracks: audio ? [video, audio] : [video] };
}

// THE PACKETS, in the order of their time (the video's first where two are equal).
async function copyPackets(tracks, { duration, onProgress }) {
  for (const t of tracks) t.next = (await t.packets.next()).value;
  unless(tracks[0].next?.type === "key" && tracks[0].next.timestamp >= 0, "its video does not start at a key frame");
  let key = tracks[0].next.timestamp;
  for (;;) {
    const left = tracks.filter(t => t.next);
    if (!left.length) return;
    const t = left.reduce((x, y) => (y.next.timestamp < x.next.timestamp ? y : x));
    const p = t.next;
    if (t.video) {
      unless(p.timestamp - key <= KEY_GAP, `${Math.round(p.timestamp - key)} s without a key frame`);
      if (p.type === "key") (key = p.timestamp), onProgress(Math.min(1, key / duration));
    }
    // (Sound from before the start: what its encoder needed to begin, never heard.)
    if (p.timestamp >= 0) await t.source.add(p, { decoderConfig: t.config });
    t.next = (await t.packets.next()).value;
  }
}

// ITS SOUND MADE, its picture copied: a film whose sound no browser plays (AC-3) keeps its full quality without its video
// being encoded again.
async function copyPicture(M, input, v, output, { duration, sound, onProgress }) {
  const sink = new M.EncodedPacketSink(v);
  const metadataOnly = true;
  let key = await sink.getFirstPacket({ metadataOnly });
  unless(key?.type === "key" && key.timestamp >= 0, "its video does not start at a key frame");
  for (let next; key; key = next) {
    next = await sink.getNextKeyPacket(key, { metadataOnly });
    const gap = (next?.timestamp ?? duration) - key.timestamp;
    unless(gap <= KEY_GAP, `${Math.round(gap)} s without a key frame`);
  }
  const { track, options } = await sound(input, v.codec);
  const conv = await M.Conversion.init({
    input,
    output,
    video: t => (t.id === v.id ? {} : { discard: true }),
    audio: t => (t.id === track?.id ? options : { discard: true }),
    tags: {},
    showWarnings: false,
  });
  unless(conv.isValid && conv.utilizedTracks.length === (track ? 2 : 1), "its sound can't be made beside its own picture");
  conv.onProgress = onProgress;
  await conv.execute();
}

// The times in a movie header (`mvhd`, `tkhd`, `mdhd`: made, changed) cleared, in place.
function clearTimes(head) {
  const d = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const walk = (from, to) => {
    for (let at = from; at + 8 <= to; ) {
      const size = d.getUint32(at);
      const type = String.fromCharCode(...head.subarray(at + 4, at + 8));
      if (size < 8) return;
      if (/^(moov|trak|mdia)$/.test(type)) walk(at + 8, at + size);
      // (Version 1 has them in 8 bytes each, version 0 in 4.)
      if (/^(mvhd|tkhd|mdhd)$/.test(type)) head.fill(0, at + 12, at + 12 + (head[at + 8] ? 16 : 8));
      at += size;
    }
  };
  walk(0, head.length);
  return head;
}

// HOW DEEP a FLAC's samples are, as its own header says (STREAMINFO, in `dfLa`), written where the MP4's entry says it too:
// Mediabunny writes 16 there for every one, and Chrome refuses a 24-bit song whose two do not agree.
function depthOf(head) {
  const at = name => head.findIndex((_, i) => [...name].every((c, j) => head[i + j] === c.charCodeAt(0)));
  const [entry, own] = [at("fLaC"), at("dfLa")];
  if (entry < 0 || own < 0) throw new Error("video-copy: no FLAC header");
  const info = own + 12; // (past the box's name and version, and the block's own header)
  const bits = (((head[info + 12] & 1) << 4) | (head[info + 13] >> 4)) + 1;
  head.set([bits >> 8, bits & 255], entry + 22);
  return bits;
}

// An output written straight through into a Blob (a film is larger than a page may hold in memory).
function writer(M, most = Infinity, flac = false) {
  const index = { init: 0, segments: [] };
  const parts = [];
  let size = 0;
  const write = ({ data, position }) => {
    if (position !== size) throw new Error("video-copy: written out of order");
    size += data.byteLength;
    unless(size <= most, "more bits a second than is worth streaming");
    parts.push(new Blob([data]));
  };
  const output = new M.Output({
    format: new M.Mp4OutputFormat({
      fastStart: "fragmented",
      minimumFragmentDuration: 4,
      onMoov: (data, position) => (index.init = position + data.byteLength),
      onMoof: (_data, position, timestamp) => index.segments.push({ t: timestamp, start: position }),
    }),
    target: new M.StreamTarget(new WritableStream({ write }), { chunked: true, chunkSize: 4 * 1024 * 1024 }),
  });
  const done = async () => {
    const all = new Blob(parts);
    const head = clearTimes(new Uint8Array(await all.slice(0, index.init).arrayBuffer()));
    index.segments.forEach((s, i) => (s.end = index.segments[i + 1]?.start ?? size));
    const bits = flac ? depthOf(head) : null;
    return { bytes: new Blob([head, all.slice(index.init)]), index, bits };
  };
  return { output, done };
}

// `quit(output)`: an output given up part way.
async function copied(M, file, { rate, sound, onProgress, quit }) {
  const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
  const { v, tracks } = await tracksOf(M, input);
  const duration = await input.computeDuration();
  unless(duration > 0, "it has no length");
  const [width, height] = [v.displayWidth, v.displayHeight];
  const { output, done } = writer(M, (RATE_MAX * rate(v.codec, sizeOf(width, height)) * duration) / 8);
  try {
    if (tracks) {
      for (const t of tracks) t.video ? output.addVideoTrack(t.source) : output.addAudioTrack(t.source);
      await output.start();
      await copyPackets(tracks, { duration, onProgress });
      await output.finalize();
    } else await copyPicture(M, input, v, output, { duration, sound, onProgress });
  } catch (e) {
    await quit(output);
    throw e;
  }
  const { bytes, index } = await done();
  // (HEVC is written as `hvc1` whatever the source called it, and Safari takes no other name.)
  const mime = (await output.getMimeType()).replace("hev1.", "hvc1.");
  return { bytes, index, mime, codec: v.codec, width, height, bitrate: Math.round((bytes.size * 8) / duration), exact: !!tracks };
}

// WHETHER IT WOULD BE, by what its header says alone, at once: { codec, width, height, bitrate } or { why }. (Its key frames are
// only known once it is read through: `copied` has the last word.)
async function suited(M, file, rate) {
  const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
  try {
    const { v } = await tracksOf(M, input);
    const bitrate = Math.round((file.size * 8) / (await input.computeDuration()));
    const [width, height] = [v.displayWidth, v.displayHeight];
    unless(bitrate <= RATE_MAX * rate(v.codec, sizeOf(width, height)), "more bits a second than is worth streaming");
    return { codec: v.codec, width, height, bitrate };
  } catch (e) {
    if (e instanceof Unsuited) return { why: e.message };
    throw e;
  }
}

// A FLAC's own sound: every sample of it, whatever its rate.
async function flacOf(M, file, { quit }) {
  const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
  const a = await input.getPrimaryAudioTrack();
  unless(a?.codec === "flac", `its sound is ${a?.codec ?? "unknown"}`);
  const duration = await input.computeDuration();
  unless(duration > 0, "it has no length");
  const track = { source: new M.EncodedAudioPacketSource("flac"), packets: new M.EncodedPacketSink(a).packets(), config: await a.getDecoderConfig() };
  const { output, done } = writer(M, Infinity, true);
  output.addAudioTrack(track.source);
  try {
    await output.start();
    await copyPackets([track], { duration });
    await output.finalize();
  } catch (e) {
    await quit(output);
    throw e;
  }
  const { bytes, index, bits } = await done();
  return { bytes, index, bits, rate: a.sampleRate, mime: await output.getMimeType(), codec: "flac", bitrate: Math.round((bytes.size * 8) / duration) };
}

export async function start(ctx) {
  const quit = o => ctx.optional("video-copy: output.cancel", o.cancel(), () => null);
  // (Whatever goes wrong here, the video can still be encoded.)
  const make = (M, file, { rate, sound, onProgress = () => {} }) =>
    copied(M, file, { rate, sound, onProgress, quit }).catch(e => {
      if (e instanceof Unsuited) ctx.log("video", { what: `${file.name}: encoded, not copied: ${e.message}` });
      else ctx.failed("video-copy", e, `${file.name}: not copied (${e?.message ?? e}): encoded`);
      return null;
    });
  const lossless = (M, file) =>
    flacOf(M, file, { quit }).catch(e => {
      if (!(e instanceof Unsuited)) ctx.failed("video-copy", e, `${file.name}: no lossless version (${e?.message ?? e})`);
      return null;
    });
  return { make, suits: (M, file, { rate }) => suited(M, file, rate), lossless, writer };
}
