// Buildings. The map gives footprints and, for many of them, heights. We stand them up and keep the
// faces you can see, each with a tone: facing the sun, facing you, or in the shade.

import { hash } from './chance.js';
import { flatten } from './geo.js';
import { area2, points } from './mvt.js';
import { simplify } from './trace.js';

const UNKNOWN = 5; // the map says 5 m when nobody has recorded a height
const CLOSEST = 25; // metres; nearer buildings would fill the picture

/** Reads all buildings in sight from the map tiles. Footprints become [side, depth, side, depth, ...] in metres. */
export function readBuildings(tiles, view, reach) {
  const list = [];
  const o = [0, 0];
  for (const { z, x, y, tile } of tiles) {
    const layer = tile.building;
    if (!layer) continue;
    const within = v => v >= 0 && v < layer.extent;
    const toMetres = flatten(view.lat, view.lon, z);
    const k = 1 / layer.extent;
    const n = 2 ** z;
    const tx = Math.abs(x + 0.5 - ((view.lon + 180) / 360) * n) > n / 2 ? x + (x < n / 2 ? n : -n) : x;
    for (const f of layer.features) {
      if (f.type !== 3) continue;
      const high = f.props.render_height ?? UNKNOWN;
      const low = f.props.render_min_height || 0;
      if (high <= low) continue;
      let skip = false;
      let b = null;
      for (const part of points(f)) {
        const a = area2(part);
        if (a <= 0) {
          if (b && !skip) (b.holes ||= []).push(part);
          continue;
        }
        b = null;
        // where is its first corner? Most buildings in a tile are out of sight.
        toMetres(tx + part[0] * k, y + part[1] * k, o, 0);
        const s = view.side(o[0], o[1]);
        const d = view.depth(o[0], o[1]);
        const far = Math.hypot(s, d);
        skip = d < CLOSEST || far > reach || Math.abs(s) > (d * 500) / view.focal + 220;
        if (skip) continue;
        // A building on the border of two tiles is in both of them. The tile with its middle has all of it.
        if (!within(middle(part, 0)) || !within(middle(part, 1))) {
          skip = true;
          continue;
        }
        const ring = new Float64Array(part.length);
        let cs = 0;
        let cd = 0;
        let near = Infinity;
        for (let i = 0; i < part.length; i += 2) {
          toMetres(tx + part[i] * k, y + part[i + 1] * k, o, 0);
          const u = (ring[i] = view.side(o[0], o[1]));
          const v = (ring[i + 1] = view.depth(o[0], o[1]));
          cs += u;
          cd += v;
          near = Math.min(near, Math.hypot(u, v));
          if (v < CLOSEST) skip = true;
        }
        if (skip) continue;
        const m = part.length / 2;
        const size = Math.abs(area2(ring)) / 2;
        if (size < 6) continue;
        b = {
          ring,
          mid: [cs / m, cd / m],
          low,
          high,
          known: high !== UNKNOWN,
          dist: (near + Math.hypot(cs / m, cd / m)) / 2,
          area: size,
          id: (hash(x * 4096 + part[0], y * 4096 + part[1], part.length) * 2 ** 31) | 0,
          place: { tx, y, k, toMetres },
          outline: Boolean(f.props.hide_3d),
        };
        list.push(b);
      }
    }
  }
  return list.filter(b => !b.outline || !drawnInParts(b, list));
}

/** Halfway between the lowest and the highest of every second number. */
function middle(p, from) {
  let low = Infinity;
  let high = -Infinity;
  for (let i = from; i < p.length; i += 2) {
    if (p[i] < low) low = p[i];
    if (p[i] > high) high = p[i];
  }
  return (low + high) / 2;
}

/** Does the point lie inside the ring? */
export function inside(ring, x, y) {
  let odd = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    if (ring[i + 1] > y !== ring[j + 1] > y) {
      const t = (y - ring[i + 1]) / (ring[j + 1] - ring[i + 1]);
      if (x < ring[i] + t * (ring[j] - ring[i])) odd = !odd;
    }
  return odd;
}

/** Some buildings are on the map twice: as an outline, and as parts with heights of their own. We draw the
 * parts. But now and then nobody has drawn them, or nobody knows how high they are. */
function drawnInParts({ ring, mid, area, high }, list) {
  const near = 2 * Math.sqrt(area) + 40;
  return list.some(
    b =>
      !b.outline &&
      b.high > 0.7 * high &&
      Math.abs(b.mid[0] - mid[0]) < near &&
      Math.abs(b.mid[1] - mid[1]) < near &&
      inside(ring, ...b.mid),
  );
}

/** City walls are on the map as buildings, too: long, and higher than they are thick. They have no windows. */
export function isWall({ ring: p, area, high, known }) {
  if (area < 300 || !known || high > 20) return false;
  let round = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) round += Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1]);
  const thick = (2 * area) / round;
  return thick < 7 && high > 1.2 * thick;
}

/** The smallest rectangle along the longest wall: { mid, axis, long, wide }, or null if the shape is not box-like. */
export function asBox(p, size, fill = 0.68) {
  let best = 0;
  let ux = 1;
  let uy = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const dx = p[i] - p[j];
    const dy = p[i + 1] - p[j + 1];
    const l = Math.hypot(dx, dy);
    if (l > best) {
      best = l;
      ux = dx / l;
      uy = dy / l;
    }
  }
  let a0 = Infinity;
  let a1 = -Infinity;
  let b0 = Infinity;
  let b1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    const a = p[i] * ux + p[i + 1] * uy;
    const b = -p[i] * uy + p[i + 1] * ux;
    if (a < a0) a0 = a;
    if (a > a1) a1 = a;
    if (b < b0) b0 = b;
    if (b > b1) b1 = b;
  }
  let long = a1 - a0;
  let wide = b1 - b0;
  if (size < fill * long * wide) return null;
  const a = (a0 + a1) / 2;
  const b = (b0 + b1) / 2;
  const mid = [a * ux - b * uy, a * uy + b * ux];
  if (wide > long) {
    [long, wide] = [wide, long];
    [ux, uy] = [-uy, ux];
  }
  return { mid, ux, uy, long, wide };
}

/**
 * Turns buildings into coloured faces.
 * @param {object} o
 * @param {Function} o.ground  (side, depth) => [ground height, row above which nearer land hides things]
 * @param {boolean} o.pitched  do small houses here usually have pitched roofs?
 * @param {boolean} o.gables   and tall narrow ones, like those along the canals of Amsterdam?
 * @param {number} o.limit     draw only this many, those that look biggest
 * @returns {Array<{dist: number, parts: Array<{tone: string, rings: Array}>}>}
 */
export function drawBuildings(list, view, { ground, sun, pitched = true, gables = false, limit = Infinity }) {
  const out = [];
  const small = new Map();
  const roofs = new Float32Array(view.width).fill(Infinity);
  const feet = new Float32Array(view.width).fill(-Infinity);
  const sl = Math.hypot(0.76, 0.22);
  const sx = (0.76 * sun.side) / sl;
  const sd = -0.22 / sl;
  const scale = view.focal * view.stretch;
  const wallTone = l => (l > 0.42 ? 'wallLit' : l < 0.02 ? 'wallShade' : 'wallMid');
  // Biggest first when there are too many to draw.
  if (list.length > limit) {
    const score = b => ((b.high - b.low) * Math.sqrt(b.area)) / b.dist ** 2;
    const cut = list.map(score).sort((a, b) => b - a)[limit];
    list = list.filter(b => score(b) > cut);
  }

  list.sort((a, b) => a.dist - b.dist);
  for (const b of list) {
    const { ring, low, dist } = b;
    const k = scale / dist;
    let { high } = b;
    if (!b.known) high = b.area < 260 ? 5.5 + hash(b.id, 1) * 2.5 : 6 + hash(b.id, 1) * 5;
    let x0 = Infinity;
    let x1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      const x = view.x(ring[i], ring[i + 1]);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
    }
    if (x1 < 0 || x0 > view.width || ((high - low) * k < 0.7 && x1 - x0 < 1.2)) continue;

    let base = Infinity;
    let hide = -Infinity;
    for (let i = 0; i < ring.length; i += Math.max(2, (ring.length >> 3) * 2)) {
      const [g, r] = ground(ring[i], ring[i + 1]);
      if (g < base) base = g;
      if (r > hide) hide = r;
    }
    const top = base + high;
    const foot = base + low;
    const yOf = (h, d, s) => view.y(h, d, Math.hypot(s, d));
    if (yOf(top + 3, ring[1], ring[0]) > hide + 0.5) continue; // completely behind a hill
    // Nearer buildings cover part of the picture. What is entirely behind them need not be drawn.
    let up0 = Infinity;
    let up1 = -Infinity;
    let down0 = Infinity;
    let down1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      const t = yOf(top, ring[i + 1], ring[i]);
      const f = yOf(foot, ring[i + 1], ring[i]);
      if (t < up0) up0 = t;
      if (t > up1) up1 = t;
      if (f < down0) down0 = f;
      if (f > down1) down1 = f;
    }
    const c0 = Math.max(0, Math.floor(x0));
    const c1 = Math.min(view.width - 1, Math.ceil(x1));
    let covered = true;
    for (let c = c0; c <= c1; c++)
      if (up0 - 3 * k < roofs[c] || Math.min(down1, hide) > feet[c]) {
        covered = false;
        break;
      }
    if (covered) continue;
    for (let c = Math.ceil(x0); c < Math.floor(x1); c++)
      if (c >= 0 && c < view.width && (roofs[c] === Infinity || (up1 <= feet[c] && down0 >= roofs[c]))) {
        roofs[c] = Math.min(roofs[c], up1);
        feet[c] = Math.max(feet[c], down0);
      }
    const parts = {};
    const put = (tone, p) => {
      (parts[tone] ||= []).push(p);
    };
    /** Every corner stands on its own piece of ground, and nearer land may hide its foot. */
    const rowOf = (h, s, d) => Math.min(yOf(h, d, s), ground(s, d)[1]);

    const blank = isWall(b);
    const box =
      b.pitched ||
      (pitched && !low && !blank && high < (gables ? 24 : 15) && b.area < 900 && !b.holes ? asBox(ring, b.area) : null);
    if (box && (b.pitched || (box.wide > 2.5 && box.wide < (high < 15 ? 17 : 11)))) {
      house(b, box, base, high);
    } else {
      const p = ring.length > 10 ? simplify(ring, 0.35 / k) : ring;
      const facing = [];
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const as = p[j];
        const ad = p[j + 1];
        const bs = p[i];
        const bd = p[i + 1];
        if (as * bd - bs * ad <= 0) continue; // looks away from us
        const len = Math.hypot(bs - as, bd - ad);
        const l = (-(bd - ad) * sx + (bs - as) * sd) / len;
        facing.push([as, ad, bs, bd, wallTone(l), len, (ad + bd) / 2, i]);
      }
      if (facing.length > 3) facing.sort((a, c) => c[6] - a[6]);
      for (const [as, ad, bs, bd, tone, len, , i] of facing) {
        const xa = view.x(as, ad);
        const xb = view.x(bs, bd);
        if (Math.abs(xa - xb) < 0.05) continue;
        put(tone, [xa, rowOf(foot, as, ad), xb, rowOf(foot, bs, bd), xb, rowOf(top, bs, bd), xa, rowOf(top, as, ad)]);
        if (!blank) windows(b, as, ad, bs, bd, len, foot, top, Math.abs(xb - xa), i);
      }
      if (view.up > top) {
        const roof = [...p].map((_, i, a) => (i % 2 ? rowOf(top, a[i - 1], a[i]) : view.x(a[i], a[i + 1])));
        if (Math.abs(area2(roof)) > 0.6) put('roofFlat', roof);
      }
    }
    const tall = (high - low) * k;
    const tones = ORDER.filter(t => parts[t]);
    if (!tones.length) continue;
    if (tall < 5 && low === 0) {
      const key = Math.floor(Math.log(dist) / 0.018);
      let g = small.get(key);
      if (!g) small.set(key, (g = { dist, n: 0, parts: {} }));
      g.dist += (dist - g.dist) / ++g.n;
      for (const t of tones) (g.parts[t] ||= []).push(...parts[t]);
    } else
      out.push({
        dist: dist - Math.min(low, 200) * 0.25,
        parts: tones.map(tone => ({ tone, rings: parts[tone] })),
        tall,
      });

    /** Lit windows, as far as they are big enough to see. The pattern is invented. */
    function windows(b, as, ad, bs, bd, len, foot, top, px, edge) {
      const tall = (top - foot) * k;
      const cottage = b.high < 12; // small houses only get windows when they are close
      if (tall < (cottage ? 14 : 10) || px < (cottage ? 9 : 4)) return;
      const stepX = Math.max(3.4, (3.3 * len) / px, len / 26);
      const stepY = cottage ? 2.9 : Math.max(3.5, 4 / k, (top - foot) / 44);
      const cols = Math.floor(len / stepX);
      const rows = Math.floor((top - foot) / stepY - (cottage ? 0 : 0.4));
      if (cols < 1 || rows < 1) return;
      const shift = (len - cols * stepX) / 2;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const luck = hash(b.id, edge * 64 + c, r);
          if (luck > (cottage ? 0.72 : 0.42)) continue;
          const h0 = foot + (r + (cottage ? 0.36 : 0.62)) * stepY;
          const h1 = h0 + stepY * (cottage ? 0.44 : 0.5);
          const t0 = (shift + (c + (cottage ? 0.34 : 0.25)) * stepX) / len;
          const t1 = t0 + (stepX * (cottage ? 0.3 : 0.48)) / len;
          const s0 = as + (bs - as) * t0;
          const d0 = ad + (bd - ad) * t0;
          const s1 = as + (bs - as) * t1;
          const d1 = ad + (bd - ad) * t1;
          const y0 = yOf(h0, d0, s0);
          if (y0 > ground(s0, d0)[1]) continue;
          const xa = view.x(s0, d0);
          const xb = view.x(s1, d1);
          put(luck < 0.14 ? 'windowA' : luck < 0.26 ? 'windowB' : 'windowC', [
            xa,
            y0,
            xb,
            yOf(h0, d1, s1),
            xb,
            yOf(h1, d1, s1),
            xa,
            yOf(h1, d0, s0),
          ]);
        }
    }

    /** A small house with a ridge along its longer side. The roof is invented; the walls are where the map says. */
    function house(b, { mid, ux, uy, long, wide }, base, high) {
      const eave = base + high * 0.82;
      const ridge = eave + wide * (0.36 + hash(b.id, 2) * 0.12);
      const hl = long / 2;
      const hw = wide / 2;
      const spot = (a, c) => [mid[0] + a * ux - c * uy, mid[1] + a * uy + c * ux];
      const at = (a, c, h) => {
        const [s, d] = spot(a, c);
        return [view.x(s, d), rowOf(h, s, d)];
      };
      const face = (tone, ...q) => {
        const p = q.flat();
        if (area2(p) <= 0) return false; // turned away from us
        if ((p.length < 9 ? Math.max(Math.abs(p[0] - p[4]), Math.abs(p[1] - p[5])) : 9) > 0.35) put(tone, p);
        return true;
      };
      const n1 = -uy * sx + ux * sd;
      const n2 = ux * sx + uy * sd; // how much each wall faces the sun
      const A0 = at(-hl, -hw, base);
      const B0 = at(hl, -hw, base);
      const C0 = at(hl, hw, base);
      const D0 = at(-hl, hw, base);
      const A = at(-hl, -hw, eave);
      const B = at(hl, -hw, eave);
      const C = at(hl, hw, eave);
      const D = at(-hl, hw, eave);
      const R0 = at(-hl, 0, ridge);
      const R1 = at(hl, 0, ridge);
      const lit = hash(b.id, 3) < 0.5 ? 'roofLit' : 'roofLitB'; // or neighbouring roofs would melt together
      const walls = [
        [face(wallTone(-n1), A0, A, B, B0), spot(-hl, -hw), spot(hl, -hw), long],
        [face(wallTone(n1), C0, C, D, D0), spot(hl, hw), spot(-hl, hw), long],
        [face(wallTone(n2), B0, B, R1, C, C0), spot(hl, -hw), spot(hl, hw), wide],
        [face(wallTone(-n2), D0, D, R0, A, A0), spot(-hl, hw), spot(-hl, -hw), wide],
      ];
      face(-n1 > 0.05 ? lit : 'roofShade', A, R0, R1, B);
      face(n1 > 0.05 ? lit : 'roofShade', C, R1, R0, D);
      walls.forEach(([seen, p, q, len], i) => {
        if (seen) windows(b, ...p, ...q, len, base, eave, Math.abs(view.x(...p) - view.x(...q)), i);
      });
    }
  }
  for (const g of small.values())
    out.push({
      dist: g.dist,
      parts: ORDER.filter(t => g.parts[t]).map(tone => ({ tone, rings: g.parts[tone] })),
      tall: 3,
    });
  return out;
}
const ORDER = [
  'wallShade',
  'wallMid',
  'wallLit',
  'roofFlat',
  'roofShade',
  'roofLitB',
  'roofLit',
  'windowA',
  'windowB',
  'windowC',
];
