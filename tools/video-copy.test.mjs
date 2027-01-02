// A VIDEO COPIED, NOT ENCODED (`video-copy.js`): the same film gives the same bytes, whenever and from whatever wrapper;
// what a browser could not play as it is, or not seek in, is left to the encoder.
// Run with no node and no page:   node --test tools/video-copy.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const M = await import("../vendor/mediabunny/mediabunny.min.mjs");
const { start } = await import(process.env.VIDEO_COPY_JS ?? "../packages/video-copy.js");
// 9 s of a test picture, 64×36, H.264 with a key frame every 4.5 s, and AAC (ffmpeg's `testsrc` and `sine`).
const film = readFileSync(new URL("./fixtures/film.mp4", import.meta.url));
// WHAT IT MUST BE, to the byte: films already uploaded are stored under it. Another number here (a new Mediabunny, a
// change in the copying) means a film uploaded from then on is no longer shared with one uploaded before.
const BYTES = "e468096ccbb5dd9b";

async function make(file, { rate = 1e6 } = {}) {
  const said = [];
  const copy = await start({
    log: (_who, x) => said.push(x.what),
    failed: (_who, e) => said.push(`FAILED ${e.message}`),
    optional: (_what, p, otherwise) => p.catch(otherwise),
  });
  const got = await copy.make(M, new File([file], "film"), { rate: () => rate });
  const bytes = got && Buffer.from(await got.bytes.arrayBuffer());
  return { got, bytes, said, hash: bytes && createHash("sha256").update(bytes).digest("hex").slice(0, 16) };
}
// The film in another wrapper, or its picture's packets changed on the way (`each`: a packet, or null to leave it out).
async function rewrap(format, each = p => p) {
  const input = new M.Input({ source: new M.BufferSource(film), formats: M.ALL_FORMATS });
  const output = new M.Output({ format, target: new M.BufferTarget() });
  const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
  const vs = new M.EncodedVideoPacketSource(v.codec), as = new M.EncodedAudioPacketSource(a.codec);
  output.addVideoTrack(vs), output.addAudioTrack(as);
  await output.start();
  const all = async (track, source, change) => {
    const decoderConfig = await track.getDecoderConfig();
    for await (const p of new M.EncodedPacketSink(track).packets()) await source.add(change(p), { decoderConfig });
    source.close();
  };
  await Promise.all([all(v, vs, each), all(a, as, p => p)]);
  await output.finalize();
  return Buffer.from(output.target.buffer);
}

test("the same film, the same bytes: made again later, and as it was when this was written", async () => {
  const one = await make(film);
  await new Promise(r => setTimeout(r, 1100)); // (a header's times are whole seconds)
  const two = await make(film);
  assert.equal(one.hash, two.hash);
  assert.equal(one.hash, BYTES);
  assert.deepEqual(one.said, []);
});

test("another wrapper round the same packets gives the same bytes", async () => {
  assert.equal((await make(await rewrap(new M.Mp4OutputFormat({ fastStart: "in-memory" })))).hash, BYTES);
  assert.equal((await make(await rewrap(new M.MovOutputFormat()))).hash, BYTES);
});

test("its index names every fragment, end to end, and what it says it is", async () => {
  const { got, bytes } = await make(film);
  assert.deepEqual([got.codec, got.width, got.height], ["avc", 64, 36]);
  assert.match(got.mime, /avc1\.64000a, mp4a\.40\.2/);
  assert.equal(bytes.toString("latin1", 4, 8), "ftyp");
  const s = got.index.segments;
  assert.equal(s[0].start, got.index.init);
  assert.equal(s.at(-1).end, bytes.length);
  s.forEach((x, i) => (assert.equal(bytes.toString("latin1", x.start + 4, x.start + 8), "moof"), i && assert.equal(x.start, s[i - 1].end)));
});

test("a rate too high to stream is left to the encoder", async () => {
  const { got, said } = await make(film, { rate: 5000 });
  assert.equal(got, null);
  assert.match(said[0], /encoded, not copied: more bits a second/);
});

test("key frames too far apart are left to the encoder", async () => {
  const slow = await rewrap(new M.Mp4OutputFormat({ fastStart: "in-memory" }), p => p.clone({ timestamp: p.timestamp * 3, duration: p.duration * 3 }));
  const { got, said } = await make(slow);
  assert.equal(got, null);
  assert.match(said[0], /without a key frame/);
});

test("what is not a film is left to the encoder", async () => {
  const { got, said } = await make(Buffer.from("not a film at all"));
  assert.equal(got, null);
  assert.equal(said.length, 1);
});

// 9 s of a quiet tone, 24-bit FLAC at 8 kHz (ffmpeg's `sine`).
test("a FLAC's own sound: the same bytes, its depth said where the browser looks, every packet of it; no other file has one", async () => {
  const flac = readFileSync(new URL("./fixtures/sound-24bit.flac", import.meta.url));
  const copy = await start({ log: () => {}, failed: (_who, e) => assert.fail(e.message), optional: (_what, p, otherwise) => p.catch(otherwise) });
  const got = await copy.lossless(M, new File([flac], "song"));
  const bytes = Buffer.from(await got.bytes.arrayBuffer());
  assert.equal(createHash("sha256").update(bytes).digest("hex").slice(0, 16), "5caf38a3a75eb04d");
  assert.deepEqual([got.codec, got.bits, got.rate, got.mime], ["flac", 24, 8000, 'audio/mp4; codecs="flac"']);
  assert.equal(bytes.readUInt16BE(bytes.indexOf("fLaC") + 22), 24);
  assert.equal(got.index.segments.at(-1).end, bytes.length);
  const packets = async file => {
    const track = await new M.Input({ source: new M.BufferSource(file), formats: M.ALL_FORMATS }).getPrimaryAudioTrack();
    const all = [];
    for await (const p of new M.EncodedPacketSink(track).packets()) all.push(Buffer.from(p.data));
    return Buffer.concat(all);
  };
  assert.ok((await packets(bytes)).equals(await packets(flac)));
  assert.equal(await copy.lossless(M, new File([film], "film")), null);
});
