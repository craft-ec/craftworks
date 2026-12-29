// SITE FILE, a module: A WEBSITE AS THE ONE CONTRACT STATE Freenet serves it from (the web contract, `contracts/site.wasm`:
// the same kind Craftworks itself is published in): its files in a tar, the tar in an xz wrapping, and before it who signed
// it and which version it is. Pure bytes: no network, no key kept.
//
//   const f = await ctx.require("site-file");
//   f.pack([{ name, bytes }])                                   // the files as one: a tar in xz
//   f.params(publicKey)                                         // the contract's parameters: with its code, the address
//   f.state({ web, params, seq, hash, sign })                   // the whole state, signed: a higher `seq` replaces a lower
//   f.seqOf(state)                                              // the version a state holds
const E = new TextEncoder();
export function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) out.set(p, at), (at += p.length);
  return out;
}
const u64 = (n, little) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), little);
  return b;
};
const u32 = n => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
};

// ── TAR (ustar: a name of at most 100 bytes, which every file of a site has) ──
function header(name, size) {
  const h = new Uint8Array(512);
  const text = (at, s) => h.set(E.encode(s), at);
  const octal = (at, width, v) => text(at, v.toString(8).padStart(width - 1, "0") + "\0");
  if (E.encode(name).length > 100) throw new Error(`a file's name is too long: ${name}`);
  text(0, name);
  octal(100, 8, 0o644);
  octal(108, 8, 0);
  octal(116, 8, 0);
  octal(124, 12, size);
  octal(136, 12, 0);
  h[156] = 48;
  text(257, "ustar\x0000");
  h.fill(32, 148, 156);
  text(148, h.reduce((a, x) => a + x, 0).toString(8).padStart(6, "0") + "\0 ");
  return h;
}
function tar(files) {
  const sorted = [...files].sort((a, b) => (a.name < b.name ? -1 : 1));
  const one = f => [header(f.name, f.bytes.length), f.bytes, new Uint8Array((512 - (f.bytes.length % 512)) % 512)];
  return join(...sorted.flatMap(one), new Uint8Array(1024));
}

// ── XZ, STORED: the wrapping the node opens, with nothing pressed smaller (pictures are already, and a page is small) ──
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
const crc = b => {
  let c = ~0;
  for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8);
  return u32(~c);
};
const vint = v => {
  const o = [];
  while (v >= 128) o.push((v & 127) | 128), (v = Math.floor(v / 128));
  return Uint8Array.from([...o, v]);
};
const padded = b => join(b, new Uint8Array((4 - (b.length % 4)) % 4));
function xz(data) {
  const flags = Uint8Array.of(0, 1); // (its check: CRC32)
  const block = Uint8Array.of(2, 0, 0x21, 1, 0, 0, 0, 0); // (one filter, LZMA2, the smallest dictionary)
  const chunks = [];
  for (let at = 0; at < data.length; at += 65536) {
    const c = data.subarray(at, at + 65536);
    chunks.push(Uint8Array.of(at ? 2 : 1, (c.length - 1) >> 8, (c.length - 1) & 255), c);
  }
  const body = join(...chunks, Uint8Array.of(0));
  const listed = padded(join(Uint8Array.of(0), vint(1), vint(12 + body.length + 4), vint(data.length)));
  const index = join(listed, crc(listed));
  const tail = join(u32(index.length / 4 - 1), flags);
  return join(Uint8Array.of(0xfd, 0x37, 0x7a, 0x58, 0x5a, 0), flags, crc(flags), block, crc(block), padded(body), crc(data), index, crc(tail), tail, E.encode("YZ"));
}
export const pack = files => xz(tar(files));

// ── WHOSE, AND WHICH VERSION ──
const RULE = E.encode("RG01");
export const params = pub => join(RULE, [0], pub, E.encode("site:site"));
export function state({ web, params: p, seq, hash, sign }) {
  const value = hash(web);
  const sig = sign(join(E.encode("RG01-sig"), hash(p), [0], u64(seq, true), hash(value)));
  const meta = join(RULE, [1, 0], u64(seq, true), [32, 0], value, sig);
  return join(u64(meta.length), meta, u64(web.length), web);
}
export const seqOf = s => (s?.length > 22 ? Number(new DataView(s.buffer, s.byteOffset).getBigUint64(14, true)) : 0);
// WHAT A STATE HOLDS after who signed it (a record of our own kept in the same contract: `site-agent`).
export const webOf = s => s.slice(16 + Number(new DataView(s.buffer, s.byteOffset).getBigUint64(0)));
