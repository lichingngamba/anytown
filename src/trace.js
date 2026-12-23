// Turns a grid of numbers into clean outlines, so that everything on the poster is a crisp shape
// that can be printed at any size.

/**
 * Outlines of the area where the grid is at or above `level` ("marching squares").
 * @returns rings as flat arrays [x, y, x, y, ...], in grid cells; holes run the other way round
 */
export function outlines(v, w, h, level, minArea = 4) {
  const W = w + 2;
  const H = h + 2;
  const S = W * H;
  const next = new Int32Array(2 * S).fill(-1);
  const on = new Uint8Array(S);
  for (let r = 0; r < h; r++)
    for (let c = 0, i = r * w, o = (r + 1) * W + 1; c < w; c++, i++, o++) if (v[i] >= level) on[o] = 1;
  for (let r = 0; r < H - 1; r++)
    for (let c = 0; c < W - 1; c++) {
      const i = r * W + c;
      const k = on[i] | (on[i + 1] << 1) | (on[i + W + 1] << 2) | (on[i + W] << 3);
      if (k === 0 || k === 15) continue;
      const T = i;
      const B = i + W;
      const L = S + i;
      const R = S + i + 1;
      switch (k) {
        case 1:
          next[L] = T;
          break;
        case 14:
          next[T] = L;
          break;
        case 2:
          next[T] = R;
          break;
        case 13:
          next[R] = T;
          break;
        case 4:
          next[R] = B;
          break;
        case 11:
          next[B] = R;
          break;
        case 8:
          next[B] = L;
          break;
        case 7:
          next[L] = B;
          break;
        case 3:
          next[L] = R;
          break;
        case 12:
          next[R] = L;
          break;
        case 6:
          next[T] = B;
          break;
        case 9:
          next[B] = T;
          break;
        default: {
          const a = (r - 1) * w + c - 1;
          const joined =
            r > 0 && c > 0 && r <= h - 1 && c <= w - 1 && v[a] + v[a + 1] + v[a + w] + v[a + w + 1] >= 4 * level;
          if (k === 5) {
            if (joined) {
              next[R] = T;
              next[L] = B;
            } else {
              next[L] = T;
              next[R] = B;
            }
          } else if (joined) {
            next[T] = L;
            next[B] = R;
          } else {
            next[T] = R;
            next[B] = L;
          }
        }
      }
    }
  const rings = [];
  for (let s = 0; s < 2 * S; s++) {
    if (next[s] < 0) continue;
    const ring = [];
    let e = s;
    let area = 0;
    let px = 0;
    let py = 0;
    do {
      const side = e >= S;
      const i = side ? e - S : e;
      const c = (i % W) - 1;
      const r = ((i / W) | 0) - 1;
      const c2 = side ? c : c + 1;
      const r2 = side ? r + 1 : r;
      const in1 = c >= 0 && r >= 0 && c < w && r < h;
      const in2 = c2 >= 0 && r2 >= 0 && c2 < w && r2 < h;
      let t = 0.5; // where between the two grid points the edge runs
      if (in1 && in2) {
        const a = v[r * w + c];
        const b = v[r2 * w + c2];
        t = (level - a) / (b - a);
      } else t = in1 ? 1 : 0;
      const x = side ? c : c + t;
      const y = side ? r + t : r;
      if (ring.length) area += px * y - x * py;
      ring.push(x, y);
      px = x;
      py = y;
      const n = next[e];
      next[e] = -1;
      e = n;
    } while (e !== s && e >= 0);
    area += px * ring[1] - ring[0] * py;
    if (ring.length >= 6 && Math.abs(area) / 2 >= minArea) rings.push(ring);
  }
  return rings;
}

/** Drops points that do not matter: nothing moves by more than `e` (Douglas-Peucker). */
export function simplify(p, e, closed = true) {
  const n = p.length / 2;
  if (n < (closed ? 4 : 3)) return p;
  const keep = new Uint8Array(n);
  const stack = [];
  keep[0] = 1;
  if (closed) {
    let far = 0;
    let best = -1;
    for (let i = 1; i < n; i++) {
      const d = (p[2 * i] - p[0]) ** 2 + (p[2 * i + 1] - p[1]) ** 2;
      if (d > best) {
        best = d;
        far = i;
      }
    }
    keep[far] = 1;
    stack.push(0, far, far, n);
  } else {
    keep[n - 1] = 1;
    stack.push(0, n - 1);
  }
  while (stack.length) {
    const b = stack.pop();
    const a = stack.pop();
    if (b - a < 2) continue;
    const j = b % n;
    const ax = p[2 * a];
    const ay = p[2 * a + 1];
    const dx = p[2 * j] - ax;
    const dy = p[2 * j + 1] - ay;
    const l2 = dx * dx + dy * dy;
    let m = -1;
    let best = e * e;
    for (let i = a + 1; i < b; i++) {
      const x = p[2 * i] - ax;
      const y = p[2 * i + 1] - ay;
      const t = l2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / l2)) : 0;
      const d = (x - t * dx) ** 2 + (y - t * dy) ** 2;
      if (d > best) {
        best = d;
        m = i;
      }
    }
    if (m >= 0) {
      keep[m] = 1;
      stack.push(a, m, m, b);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[2 * i], p[2 * i + 1]);
  return out;
}

/** Puts points in between, so that no step to the side is wider than `step`. */
export const finer = (p, step) =>
  p.flatMap((x, i) => {
    if (i % 2) return [];
    const y = p[i + 1];
    const dx = p[(i + 2) % p.length] - x;
    const dy = p[(i + 3) % p.length] - y;
    const n = Math.max(1, Math.ceil(Math.abs(dx) / step));
    return Array.from({ length: n }, (_, k) => [x + (dx * k) / n, y + (dy * k) / n]).flat();
  });

/** Rounds the corners of a ring, for things that should look soft (clouds, tree tops). */
export function soften(p, times = 1) {
  for (; times > 0; times--) {
    const out = [];
    const n = p.length;
    for (let i = 0; i < n; i += 2) {
      const x = p[i];
      const y = p[i + 1];
      const u = p[(i + 2) % n];
      const v = p[(i + 3) % n];
      out.push(x * 0.75 + u * 0.25, y * 0.75 + v * 0.25, x * 0.25 + u * 0.75, y * 0.25 + v * 0.75);
    }
    p = out;
  }
  return p;
}

/** Smooths a grid a little: each pass averages every cell with its neighbours (weights 1-2-1). */
export function blur(v, w, h, passes = 1) {
  const line = new Float32Array(Math.max(w, h));
  for (; passes > 0; passes--) {
    for (let r = 0; r < h; r++) {
      const o = r * w;
      for (let c = 0; c < w; c++) line[c] = v[o + c];
      for (let c = 0; c < w; c++) v[o + c] = (line[c ? c - 1 : 0] + 2 * line[c] + line[c < w - 1 ? c + 1 : c]) / 4;
    }
    for (let c = 0; c < w; c++) {
      for (let r = 0; r < h; r++) line[r] = v[r * w + c];
      for (let r = 0; r < h; r++) v[r * w + c] = (line[r ? r - 1 : 0] + 2 * line[r] + line[r < h - 1 ? r + 1 : r]) / 4;
    }
  }
  return v;
}
