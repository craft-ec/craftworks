// READS A QR CODE from its squares, strictly: for tools/donation-check.mjs (the code in the page's source) and the About
// probe (the one drawn). One size alone: version 4 (33 squares a side), level Q (a quarter of it may be unreadable), text
// as bytes, up to 46 of them. A phone mends a damaged code; this refuses it: one wrong square anywhere throws.
//
// The codes are made by any QR maker told that size and level, e.g. `segno --version 4 --error q --mode byte`.
const N = 33, DATA = 24, BLOCK = 50; // (two blocks of 24 bytes of text and 26 of mending, byte by byte in turn)
const MASKS = [
  (r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2,
  (r, c) => ((r * c) % 2) + ((r * c) % 3), (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2,
];
/** The page's way of writing one: the squares left to right, top to bottom, 1 is dark, as hex. → rows of 0 and 1 */
export const squares = hex => {
  if (!/^[0-9a-f]{273}$/.test(hex)) throw new Error("not 33 × 33 squares, as 273 hex digits");
  const bits = [...hex].map(x => parseInt(x, 16).toString(2).padStart(4, "0")).join("");
  if (/1/.test(bits.slice(N * N))) throw new Error("squares past the last");
  return Array.from({ length: N }, (_, r) => [...bits.slice(r * N, (r + 1) * N)].map(Number));
};
/** The text of a code. */
export function read(rows) {
  if (rows.length !== N || rows.some(r => r.length !== N)) throw new Error(`not ${N} × ${N} squares`);
  // What is the same in every code: the three corners and their light edge, the small square, the two dotted lines.
  const fixed = Array.from({ length: N }, () => Array(N).fill(null));
  for (let i = 0; i < N; i++) fixed[6][i] = fixed[i][6] = 1 - (i % 2);
  for (const [y, x] of [[3, 3], [3, N - 4], [N - 4, 3]])
    for (let r = y - 4; r <= y + 4; r++)
      for (let c = x - 4; c <= x + 4; c++) if (r >= 0 && c >= 0 && r < N && c < N) fixed[r][c] = [1, 1, 0, 1, 0][Math.max(Math.abs(r - y), Math.abs(c - x))];
  for (let r = 24; r <= 28; r++) for (let c = 24; c <= 28; c++) fixed[r][c] = [1, 0, 1][Math.max(Math.abs(r - 26), Math.abs(c - 26))];
  fixed[N - 8][8] = 1;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (fixed[r][c] !== null && rows[r][c] !== fixed[r][c]) throw new Error(`the pattern is broken at row ${r}, column ${c}`);

  // Its level and mask, written twice.
  const near = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const far = [...Array.from({ length: 7 }, (_, i) => [N - 1 - i, 8]), ...Array.from({ length: 8 }, (_, i) => [8, N - 8 + i])];
  const word = at => at.reduce((v, [r, c]) => (v << 1) | rows[r][c], 0);
  const mask = MASKS.findIndex((_, m) => {
    let v = ((3 << 3) | m) << 10; // (3: level Q)
    for (let i = 14; i >= 10; i--) if ((v >> i) & 1) v ^= 0x537 << (i - 10);
    const is = ((((3 << 3) | m) << 10) | v) ^ 0x5412;
    return word(near) === is && word(far) === is;
  });
  if (mask < 0) throw new Error("its level is not Q, or its format is broken");
  for (const [r, c] of [...near, ...far]) fixed[r][c] ??= 0;

  // Its bytes: two columns at a time from the right, up and down in turn.
  const bits = [];
  for (let right = N - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < N; i++) for (const c of [right, right - 1]) {
      const r = up ? N - 1 - i : i;
      if (fixed[r][c] === null) bits.push(rows[r][c] ^ (MASKS[mask](r, c) === 0 ? 1 : 0));
    }
  }
  const bytes = Array.from({ length: BLOCK * 2 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(""), 2));
  if (bits.slice(BLOCK * 16).some(Boolean)) throw new Error("its last squares are not empty");
  const blocks = [0, 1].map(b => bytes.filter((_, i) => i % 2 === b));
  // Whole: each block divides by the code's own polynomial (all 26 sums are zero).
  const exp = [1], log = [];
  for (let i = 0; i < 255; i++) (log[exp[i]] = i), (exp[i + 1] = (exp[i] << 1) ^ (exp[i] & 128 ? 0x11d : 0));
  const times = (a, b) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);
  for (const b of blocks) for (let i = 0; i < BLOCK - DATA; i++) if (b.reduce((s, x) => times(s, exp[i]) ^ x, 0)) throw new Error("some squares are wrong");

  const text = blocks.flatMap(b => b.slice(0, DATA)).map(x => x.toString(2).padStart(8, "0")).join("");
  const n = parseInt(text.slice(4, 12), 2);
  if (text.slice(0, 4) !== "0100" || n > DATA * 2 - 2) throw new Error("not text as bytes");
  if (!/^0000$/.test(text.slice(12 + n * 8, 16 + n * 8))) throw new Error("more after the text");
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from({ length: n }, (_, i) => parseInt(text.slice(12 + i * 8, 20 + i * 8), 2)));
}
