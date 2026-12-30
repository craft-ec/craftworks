// SITE FILE, a module: A WEBSITE AS THE ONE CONTRACT STATE Freenet serves it from (the web contract, `contracts/site.wasm`:
// the same kind Craftworks itself is published in): its files in a tar, the tar in an xz wrapping, and before it who signed
// it and which version it is. Pure bytes: no network, no key kept.
//
//   const f = await ctx.require("site-file");
//   f.tar([{ name, bytes }])                                    // the files as one (`site-xz` presses it: `web`)
//   f.params(publicKey)                                         // the contract's parameters: with its code, the address
//   f.state({ web, params, seq, hash, sign })                   // the whole state, signed: a higher `seq` replaces a lower
//   f.plain(web)                                                // the state of a PERMANENT copy: nobody's, no version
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
export function tar(files) {
  const sorted = [...files].sort((a, b) => (a.name < b.name ? -1 : 1));
  const one = f => [header(f.name, f.bytes.length), f.bytes, new Uint8Array((512 - (f.bytes.length % 512)) % 512)];
  return join(...sorted.flatMap(one), new Uint8Array(1024));
}

// ── WHOSE, AND WHICH VERSION ──
const RULE = E.encode("RG01");
export const params = pub => join(RULE, [0], pub, E.encode("site:site"));
export function state({ web, params: p, seq, hash, sign }) {
  const value = hash(web);
  const sig = sign(join(E.encode("RG01-sig"), hash(p), [0], u64(seq, true), hash(value)));
  const meta = join(RULE, [1, 0], u64(seq, true), [32, 0], value, sig);
  return join(u64(meta.length), meta, u64(web.length), web);
}
export const plain = web => join(u64(0), u64(web.length), web);
export const seqOf = s => (s?.length > 22 ? Number(new DataView(s.buffer, s.byteOffset).getBigUint64(14, true)) : 0);
// WHAT A STATE HOLDS after who signed it (a record of our own kept in the same contract: `site-agent`).
export const webOf = s => s.slice(16 + Number(new DataView(s.buffer, s.byteOffset).getBigUint64(0)));
