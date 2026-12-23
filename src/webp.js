// Reads lossless WebP pictures (the "VP8L" kind) without using a canvas.
//
// Why not let the browser do it? Height tiles hide metres inside colours, and some privacy
// browsers add noise to any picture a page reads back. One wrong bit of red is a 256 m spike.
// This reader gives exactly the same heights everywhere, and it also works inside a worker.
// Format: https://developers.google.com/speed/webp/docs/webp_lossless_bitstream_specification

const LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const NEAR = new Uint8Array([
  0x18, 0x07, 0x17, 0x19, 0x28, 0x06, 0x27, 0x29, 0x16, 0x1a, 0x26, 0x2a, 0x38, 0x05, 0x37, 0x39, 0x15, 0x1b, 0x36,
  0x3a, 0x25, 0x2b, 0x48, 0x04, 0x47, 0x49, 0x14, 0x1c, 0x35, 0x3b, 0x46, 0x4a, 0x24, 0x2c, 0x58, 0x45, 0x4b, 0x34,
  0x3c, 0x03, 0x57, 0x59, 0x13, 0x1d, 0x56, 0x5a, 0x23, 0x2d, 0x44, 0x4c, 0x55, 0x5b, 0x33, 0x3d, 0x68, 0x02, 0x67,
  0x69, 0x12, 0x1e, 0x66, 0x6a, 0x22, 0x2e, 0x54, 0x5c, 0x43, 0x4d, 0x65, 0x6b, 0x32, 0x3e, 0x78, 0x01, 0x77, 0x79,
  0x53, 0x5d, 0x11, 0x1f, 0x64, 0x6c, 0x42, 0x4e, 0x76, 0x7a, 0x21, 0x2f, 0x75, 0x7b, 0x31, 0x3f, 0x63, 0x6d, 0x52,
  0x5e, 0x00, 0x74, 0x7c, 0x41, 0x4f, 0x10, 0x20, 0x62, 0x6e, 0x30, 0x73, 0x7d, 0x51, 0x5f, 0x40, 0x72, 0x7e, 0x61,
  0x6f, 0x50, 0x71, 0x7f, 0x60, 0x70,
]);

class Bits {
  constructor(bytes, start) {
    this.b = bytes;
    this.p = start;
    this.v = 0;
    this.n = 0;
  }
  fill() {
    while (this.n <= 24) {
      this.v |= (this.b[this.p++] | 0) << this.n;
      this.n += 8;
    }
  } // past the end reads as 0
  read(k) {
    if (!k) return 0;
    if (this.n < k) this.fill();
    const r = this.v & (k === 32 ? -1 : (1 << k) - 1);
    this.v >>>= k;
    this.n -= k;
    return r;
  }
}

/** Prefix ("Huffman") code as one flat table: entry = symbol << 4 | length. Codes longer than 9 bits use a second table. */
const ROOT = 9;
function buildCode(lengths) {
  const count = new Int32Array(16);
  let used = 0;
  let last = 0;
  for (let s = 0; s < lengths.length; s++)
    if (lengths[s]) {
      count[lengths[s]]++;
      used++;
      last = s;
    }
  if (used === 0) return { one: 0 };
  if (used === 1) return { one: last }; // a single symbol takes no bits at all
  let max = 15;
  while (!count[max]) max--;
  const next = new Int32Array(17);
  for (let l = 1; l <= 15; l++) next[l + 1] = (next[l] + count[l]) << 1;
  const root = Math.min(ROOT, max);
  const table = new Int32Array(1 << root);
  const sub = [];
  for (let s = 0; s < lengths.length; s++) {
    const l = lengths[s];
    if (!l) continue;
    let c = next[l]++;
    let r = 0;
    for (let i = 0; i < l; i++) {
      r = (r << 1) | (c & 1);
      c >>= 1;
    } // bits arrive lowest first
    if (l <= root) for (let i = r; i < 1 << root; i += 1 << l) table[i] = (s << 4) | l;
    else {
      const head = r & ((1 << root) - 1);
      let t = table[head] ? sub[-table[head] - 1] : null;
      if (!t) {
        t = new Int32Array(1 << (max - root));
        sub.push(t);
        table[head] = -sub.length;
      }
      for (let i = r >> root; i < t.length; i += 1 << (l - root)) t[i] = (s << 4) | l;
    }
  }
  return { one: -1, table, mask: (1 << root) - 1, root, sub };
}

function symbol(bits, code) {
  if (code.one >= 0) return code.one;
  if (bits.n < 15) bits.fill();
  let e = code.table[bits.v & code.mask];
  if (e < 0) e = code.sub[-e - 1][(bits.v >>> code.root) & (code.sub[-e - 1].length - 1)];
  const l = e & 15;
  bits.v >>>= l;
  bits.n -= l;
  return e >> 4;
}

function readCode(bits, size) {
  const lengths = new Uint8Array(size);
  if (bits.read(1)) {
    // "simple": one or two symbols written out directly
    const two = bits.read(1);
    const wide = bits.read(1);
    lengths[bits.read(wide ? 8 : 1)] = 1;
    if (two) lengths[bits.read(8)] = 1;
    return buildCode(lengths);
  }
  const meta = new Uint8Array(19);
  const n = 4 + bits.read(4);
  for (let i = 0; i < n; i++) meta[LENGTH_ORDER[i]] = bits.read(3);
  const code = buildCode(meta);
  let left = bits.read(1) ? 2 + bits.read(2 + 2 * bits.read(3)) : size;
  let prev = 8;
  for (let i = 0; i < size && left-- > 0; ) {
    const s = symbol(bits, code);
    if (s < 16) {
      lengths[i++] = s;
      if (s) prev = s;
      continue;
    }
    const value = s === 16 ? prev : 0;
    let times = s === 16 ? 3 + bits.read(2) : s === 17 ? 3 + bits.read(3) : 11 + bits.read(7);
    while (times-- && i < size) lengths[i++] = value;
  }
  return buildCode(lengths);
}

const bigNumber = (bits, s) => {
  if (s < 4) return s + 1;
  const e = (s - 2) >> 1;
  return ((2 + (s & 1)) << e) + bits.read(e) + 1;
};

/** One picture inside the file. The main picture and its helper pictures all use this. */
function readPixels(bits, w, h, main) {
  const cacheBits = bits.read(1) ? bits.read(4) : 0;
  const cache = cacheBits ? new Int32Array(1 << cacheBits) : null;
  let groupBits = 0;
  let groupMap = null;
  let groups = 1;
  let gw = 0;
  if (main && bits.read(1)) {
    groupBits = bits.read(3) + 2;
    gw = (w + (1 << groupBits) - 1) >> groupBits;
    groupMap = readPixels(bits, gw, (h + (1 << groupBits) - 1) >> groupBits, false);
    for (let i = 0; i < groupMap.length; i++) {
      groupMap[i] = (groupMap[i] >> 8) & 0xffff;
      if (groupMap[i] >= groups) groups = groupMap[i] + 1;
    }
  }
  const codes = [];
  for (let g = 0; g < groups; g++)
    codes.push([
      readCode(bits, 280 + (cache ? 1 << cacheBits : 0)),
      readCode(bits, 256),
      readCode(bits, 256),
      readCode(bits, 256),
      readCode(bits, 40),
    ]);
  const out = new Int32Array(w * h);
  const shift = 32 - cacheBits;
  let i = 0;
  let cached = 0;
  const remember = upTo => {
    while (cached < upTo) {
      const c = out[cached++];
      cache[Math.imul(0x1e35a7bd, c) >>> shift] = c;
    }
  };
  while (i < out.length) {
    const c = groupMap ? codes[groupMap[(((i / w) | 0) >> groupBits) * gw + ((i % w) >> groupBits)]] : codes[0];
    const s = symbol(bits, c[0]);
    if (s < 256) {
      const r = symbol(bits, c[1]);
      const b = symbol(bits, c[2]);
      const a = symbol(bits, c[3]);
      out[i++] = (a << 24) | (r << 16) | (s << 8) | b;
    } else if (s < 280) {
      let len = bigNumber(bits, s - 256);
      let back = bigNumber(bits, symbol(bits, c[4]));
      if (back > 120) back -= 120;
      else {
        const n = NEAR[back - 1];
        back = Math.max(1, (n >> 4) * w + 8 - (n & 15));
      }
      if (back > i) throw new Error('WebP: broken picture');
      for (len = Math.min(len, out.length - i); len--; i++) out[i] = out[i - back];
    } else {
      if (!cache) throw new Error('WebP: broken picture');
      remember(i);
      out[i++] = cache[s - 280];
    }
  }
  return out;
}

const mean = (a, b) => (((a ^ b) & 0xfefefefe) >>> 1) | 0;
const mean2 = (a, b) => (mean(a, b) + (a & b)) | 0;
const clamp = v => (v < 0 ? 0 : v > 255 ? 255 : v);
const each = (f, a, b, c) =>
  (f(a >>> 24, b >>> 24, c >>> 24) << 24) |
  (f((a >> 16) & 255, (b >> 16) & 255, (c >> 16) & 255) << 16) |
  (f((a >> 8) & 255, (b >> 8) & 255, (c >> 8) & 255) << 8) |
  f(a & 255, b & 255, c & 255);
const gradient = (a, b, c) => clamp(a + b - c);
const half = (a, b, c) => {
  const m = (a + b) >> 1;
  const d = m - c;
  return clamp(m + ((d / 2) | 0));
};
function pick(l, t, tl) {
  let toL = 0;
  let toT = 0;
  for (let s = 0; s < 32; s += 8) {
    const c = (tl >>> s) & 255;
    toL += Math.abs(((t >>> s) & 255) - c);
    toT += Math.abs(((l >>> s) & 255) - c);
  }
  return toL < toT ? l : t;
}
const GUESS = [
  () => 0xff000000 | 0,
  l => l,
  (l, t) => t,
  (l, t, tr) => tr,
  (l, t, tr, tl) => tl,
  (l, t, tr) => mean2(mean2(l, tr), t),
  (l, t, tr, tl) => mean2(l, tl),
  (l, t) => mean2(l, t),
  (l, t, tr, tl) => mean2(tl, t),
  (l, t, tr) => mean2(t, tr),
  (l, t, tr, tl) => mean2(mean2(l, tl), mean2(t, tr)),
  (l, t, tr, tl) => pick(l, t, tl),
  (l, t, tr, tl) => each(gradient, l, t, tl),
  (l, t, tr, tl) => each(half, l, t, tl),
  () => 0xff000000 | 0,
  () => 0xff000000 | 0,
];
const add = (a, b) =>
  ((((a & 0xff00ff00) >>> 0) + ((b & 0xff00ff00) >>> 0)) & 0xff00ff00) |
  (((a & 0x00ff00ff) + (b & 0x00ff00ff)) & 0x00ff00ff);

function undoGuess(px, w, h, { bits, data }) {
  const bw = (w + (1 << bits) - 1) >> bits;
  px[0] = add(px[0], 0xff000000 | 0);
  for (let x = 1; x < w; x++) px[x] = add(px[x], px[x - 1]);
  for (let y = 1; y < h; y++) {
    let i = y * w;
    px[i] = add(px[i], px[i - w]);
    i++;
    const row = (y >> bits) * bw;
    for (let x = 1; x < w; x++, i++)
      px[i] = add(
        px[i],
        GUESS[(data[row + (x >> bits)] >> 8) & 15](px[i - 1], px[i - w], px[i - w + 1], px[i - w - 1]),
      );
  }
}
const tint = (t, c) => (((t << 24) >> 24) * ((c << 24) >> 24)) >> 5;
function undoTint(px, w, h, { bits, data }) {
  const bw = (w + (1 << bits) - 1) >> bits;
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const m = data[(y >> bits) * bw + (x >> bits)];
      const c = px[i];
      const g = (c >> 8) & 255;
      const r = ((c >> 16) + tint(m, g)) & 255;
      const b = ((c & 255) + tint(m >> 8, g) + tint(m >> 16, r)) & 255;
      px[i] = (c & 0xff00ff00) | (r << 16) | b;
    }
}
function undoPalette(px, w, h, { bits, data }) {
  if (!bits) {
    for (let i = 0; i < px.length; i++) px[i] = data[(px[i] >> 8) & 255] | 0;
    return px;
  }
  const out = new Int32Array(w * h);
  const per = 1 << bits;
  const size = 8 >> bits;
  const pw = (w + per - 1) >> bits;
  const mask = (1 << size) - 1;
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++)
      out[i] = data[(((px[y * pw + (x >> bits)] >> 8) & 255) >> ((x & (per - 1)) * size)) & mask] | 0;
  return out;
}

/** @returns {{width:number, height:number, pixels:Int32Array}} pixels as alpha-red-green-blue numbers */
export function readWebp(bytes) {
  const tag = i => String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
  const size = i => (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0;
  if (bytes.length < 25 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP') throw new Error('WebP: not a WebP picture');
  if (bytes.length < size(4) + 8) throw new Error('WebP: a part of the file is missing');
  let p = 12;
  while (p + 8 < bytes.length && tag(p) !== 'VP8L') p += 8 + size(p + 4) + (size(p + 4) & 1);
  if (tag(p) !== 'VP8L' || bytes[p + 8] !== 0x2f) throw new Error('WebP: not a lossless picture');
  const bits = new Bits(bytes, p + 9);
  const width = bits.read(14) + 1;
  const height = bits.read(14) + 1;
  bits.read(4);
  let w = width;
  const undo = [];
  while (bits.read(1)) {
    const kind = bits.read(2);
    if (kind === 2) {
      undo.push({ kind });
      continue;
    }
    if (kind === 3) {
      const n = bits.read(8) + 1;
      const colours = readPixels(bits, n, 1, false);
      const data = new Int32Array(256);
      for (let i = 0; i < n; i++) data[i] = i ? add(colours[i], data[i - 1]) : colours[0];
      const b = n <= 2 ? 3 : n <= 4 ? 2 : n <= 16 ? 1 : 0;
      undo.push({ kind, bits: b, data, w });
      w = (w + (1 << b) - 1) >> b;
      continue;
    }
    const b = bits.read(3) + 2;
    undo.push({
      kind,
      bits: b,
      data: readPixels(bits, (w + (1 << b) - 1) >> b, (height + (1 << b) - 1) >> b, false),
      w,
    });
  }
  let px = readPixels(bits, w, height, true);
  for (const t of undo.reverse()) {
    if (t.kind === 0) undoGuess(px, t.w, height, t);
    else if (t.kind === 1) undoTint(px, t.w, height, t);
    else if (t.kind === 3) px = undoPalette(px, t.w, height, t);
    else
      for (let i = 0; i < px.length; i++) {
        const c = px[i];
        const g = (c >> 8) & 255;
        px[i] = (c & 0xff00ff00) | (((c & 0x00ff00ff) + ((g << 16) | g)) & 0x00ff00ff);
      }
  }
  return { width, height, pixels: px };
}
