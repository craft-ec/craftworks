// SITE XZ, a module: BYTES PRESSED SMALLER, in the wrapping a Freenet node opens a website from (xz). A site is downloaded
// whole by each visitor before its first page shows, and kept whole by each node that holds it: its pages, which repeat
// each other's styles, come out at about a tenth. No browser writes this format, so it is written here: LZMA2 as in the .xz
// format's own description, with the simplest choice of matches (a little larger than `xz -9`). Pure bytes.
//
//   (await ctx.require("site-xz")).xz(bytes)   // → bytes: a whole .xz file, that any xz opens again
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
const le = n => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24);
const crc = b => {
  let c = ~0;
  for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8);
  return le(~c);
};
const vint = v => {
  const o = [];
  while (v >= 128) o.push((v & 127) | 128), (v = Math.floor(v / 128));
  return Uint8Array.from([...o, v]);
};
function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) out.set(p, at), (at += p.length);
  return out;
}
const padded = b => join(b, new Uint8Array((4 - (b.length % 4)) % 4));

const PIECE = 65536; // (a chunk's bytes, before it is pressed: at most this many go in stored, too)
const [NEAR, LONG, DEEP] = [2, 273, 48]; // a match's shortest and longest, and how many earlier places are tried
const PROPS = 93; // (lc 3, lp 0, pb 2: the usual)

// ── THE RANGE CODER: each yes or no costs as little as it was expected ──
function coder() {
  const out = [];
  let [low, range, cache, held, first] = [0, 0xffffffff, 0, 0, true];
  function shift() {
    if (low < 0xff000000 || low > 0xffffffff) {
      const carry = low > 0xffffffff ? 1 : 0;
      if (!first || carry) out.push((cache + carry) & 255);
      else out.push(0);
      first = false;
      for (; held; held--) out.push((255 + carry) & 255);
      cache = Math.floor(low / 0x1000000) & 255;
    } else held++;
    low = (low % 0x1000000) * 256;
  }
  const grown = () => {
    while (range < 0x1000000) (range = (range * 256) >>> 0), shift();
  };
  function bit(probs, i, b) {
    const p = probs[i];
    const bound = (range >>> 11) * p;
    if (b) (low += bound), (range -= bound), (probs[i] = p - (p >>> 5));
    else (range = bound), (probs[i] = p + ((2048 - p) >>> 5));
    grown();
  }
  return {
    out,
    bit,
    tree(probs, base, bits, v) {
      for (let i = bits - 1, m = 1; i >= 0; i--) {
        const b = (v >>> i) & 1;
        bit(probs, base + m, b);
        m = (m << 1) | b;
      }
    },
    back(probs, base, bits, v) {
      for (let i = 0, m = 1; i < bits; i++) {
        const b = (v >>> i) & 1;
        bit(probs, base + m, b);
        m = (m << 1) | b;
      }
    },
    even(v, bits) {
      for (let i = bits - 1; i >= 0; i--) {
        range >>>= 1;
        if ((v >>> i) & 1) low += range;
        grown();
      }
    },
    end() {
      for (let i = 0; i < 5; i++) shift();
      return Uint8Array.from(out);
    },
  };
}

// ── WHAT WAS SEEN SO FAR: the chances of everything a chunk can say, and the last four distances ──
const chances = n => new Uint16Array(n).fill(1024);
const lengths = () => ({ choice: chances(2), low: chances(4 * 8), mid: chances(4 * 8), high: chances(256) });
const begun = () => ({
  state: 0, reps: [0, 0, 0, 0], match: chances(48), rep: chances(12), rep0: chances(12), rep1: chances(12), rep2: chances(12), rep0long: chances(48),
  literal: chances(0x300 * 8), slot: chances(4 * 64), special: chances(128), align: chances(16), len: lengths(), repLen: lengths(),
});
const slotOf = d => {
  if (d < 4) return d;
  const n = 31 - Math.clz32(d);
  return (n << 1) | ((d >>> (n - 1)) & 1);
};

function said(m, rc, data) {
  const at4 = pos => (m.state << 2) | (pos & 3);
  function length(l, n, pos) {
    n -= NEAR;
    const p = (pos & 3) << 3;
    if (n < 8) rc.bit(l.choice, 0, 0), rc.tree(l.low, p, 3, n);
    else if (n < 16) rc.bit(l.choice, 0, 1), rc.bit(l.choice, 1, 0), rc.tree(l.mid, p, 3, n - 8);
    else rc.bit(l.choice, 0, 1), rc.bit(l.choice, 1, 1), rc.tree(l.high, 0, 8, n - 16);
  }
  return {
    literal(pos) {
      rc.bit(m.match, at4(pos), 0);
      const base = 0x300 * ((pos ? data[pos - 1] : 0) >>> 5);
      const byte = data[pos];
      let s = 1;
      if (m.state >= 7) {
        // (After a match: beside the byte that would have gone on with it.)
        let like = data[pos - m.reps[0] - 1];
        let i = 7;
        for (; i >= 0; i--) {
          const [b, l] = [(byte >>> i) & 1, (like >>> i) & 1];
          rc.bit(m.literal, base + ((1 + l) << 8) + s, b);
          s = (s << 1) | b;
          if (b !== l) break;
        }
        for (i--; i >= 0; i--) {
          const b = (byte >>> i) & 1;
          rc.bit(m.literal, base + s, b);
          s = (s << 1) | b;
        }
      } else rc.tree(m.literal, base, 8, byte);
      m.state = m.state < 4 ? 0 : m.state < 10 ? m.state - 3 : m.state - 6;
    },
    far(pos, dist, n) {
      const d = dist - 1;
      rc.bit(m.match, at4(pos), 1);
      rc.bit(m.rep, m.state, 0);
      length(m.len, n, pos);
      const slot = slotOf(d);
      rc.tree(m.slot, Math.min(n - NEAR, 3) << 6, 6, slot);
      if (slot >= 4) {
        const bits = (slot >> 1) - 1;
        const base = (2 | (slot & 1)) << bits;
        if (slot < 14) rc.back(m.special, base - slot, bits, d - base);
        else rc.even((d - base) >>> 4, bits - 4), rc.back(m.align, 0, 4, (d - base) & 15);
      }
      m.reps = [d, m.reps[0], m.reps[1], m.reps[2]];
      m.state = m.state < 7 ? 7 : 10;
    },
    again(pos, r, n) {
      rc.bit(m.match, at4(pos), 1);
      rc.bit(m.rep, m.state, 1);
      rc.bit(m.rep0, m.state, r ? 1 : 0);
      if (!r) rc.bit(m.rep0long, at4(pos), 1);
      else {
        rc.bit(m.rep1, m.state, r > 1 ? 1 : 0);
        if (r > 1) rc.bit(m.rep2, m.state, r - 2);
      }
      const d = m.reps[r];
      m.reps.splice(r, 1);
      m.reps.unshift(d);
      length(m.repLen, n, pos);
      m.state = m.state < 7 ? 8 : 11;
    },
  };
}

// ── WHERE THE SAME WAS BEFORE: the places with the same three bytes, the latest first ──
function places(data) {
  const last = new Int32Array(65536).fill(-1);
  const before = new Int32Array(data.length);
  const key = p => (Math.imul((data[p] << 16) | (data[p + 1] << 8) | data[p + 2], 0x9e3779b1) >>> 16) & 65535;
  const same = (a, b, end) => {
    let n = 0;
    while (b + n < end && n < LONG && data[a + n] === data[b + n]) n++;
    return n;
  };
  let done = 0; // (noted up to here)
  return {
    same,
    note(to) {
      for (; done < to; done++) if (done + 2 < data.length) (before[done] = last[key(done)]), (last[key(done)] = done);
    },
    best(p, end) {
      let [n, dist] = [0, 0];
      if (p + 2 >= end) return [0, 0];
      for (let a = last[key(p)], i = 0; a >= 0 && i < DEEP && n < LONG; a = before[a], i++) {
        if (data[a + n] !== data[p + n]) continue;
        const m = same(a, p, end);
        // (A short one from far away says more than the bytes themselves.)
        if (m > n && (m > 3 || (m === 3 && p - a < 4096))) (n = m), (dist = p - a);
      }
      return [n, dist];
    },
  };
}

function pressed(m, data, from, to, seen) {
  const rc = coder();
  const say = said(m, rc, data);
  const repeat = p => m.reps.reduce((b, d, r) => {
    const n = d < p ? seen.same(p - d - 1, p, to) : 0;
    return n > b[0] ? [n, r] : b;
  }, [0, 0]);
  for (let p = from; p < to; ) {
    seen.note(p);
    const [again, r] = repeat(p);
    let [n, dist] = seen.best(p, to);
    if (again >= NEAR && again + 1 >= n) {
      say.again(p, r, again);
      p += again;
      continue;
    }
    // (A longer one from the next byte on: this byte by itself first.)
    if (n >= 3 && n < 64) {
      seen.note(p + 1);
      if (seen.best(p + 1, to)[0] > n + 1) n = 0;
    }
    if (n >= 3) say.far(p, dist, n), (p += n);
    else say.literal(p++);
  }
  return rc.end();
}

// (A picture is pressed already: told by its bytes, all of them about as many. Trying it all the same takes seconds.)
function already(c) {
  const count = new Uint32Array(256);
  for (const x of c) count[x]++;
  return c.length > 4096 && count.reduce((bits, n) => (n ? bits - (n / c.length) * Math.log2(n / c.length) : bits), 0) > 7.95;
}

export function xz(data) {
  const seen = places(data);
  const chunks = [];
  let m = begun();
  let fresh = 3; // what the next chunk begins anew: 3 all of it, 2 what was learnt (and says PROPS), 0 nothing
  for (let at = 0; at < data.length; at += PIECE) {
    const c = data.subarray(at, at + PIECE);
    const small = already(c) ? null : pressed(m, data, at, at + c.length, seen);
    const size = c.length - 1;
    if (small && small.length < c.length) {
      const less = small.length - 1;
      chunks.push(Uint8Array.of(0x80 | (fresh << 5), size >> 8, size & 255, less >> 8, less & 255, ...(fresh ? [PROPS] : [])), small);
      fresh = 0;
    } else {
      chunks.push(Uint8Array.of(at ? 2 : 1, size >> 8, size & 255), c);
      m = begun();
      fresh = 2;
    }
  }
  const flags = Uint8Array.of(0, 1); // (its check: CRC32)
  const block = Uint8Array.of(2, 0, 0x21, 1, 20, 0, 0, 0); // (one filter, LZMA2, looking back at most 4 MB)
  const body = join(...chunks, Uint8Array.of(0));
  const listed = padded(join(Uint8Array.of(0), vint(1), vint(12 + body.length + 4), vint(data.length)));
  const index = join(listed, crc(listed));
  const tail = join(le(index.length / 4 - 1), flags);
  return join(Uint8Array.of(0xfd, 0x37, 0x7a, 0x58, 0x5a, 0), flags, crc(flags), block, crc(block), padded(body), crc(data), index, crc(tail), tail, Uint8Array.of(89, 90));
}
