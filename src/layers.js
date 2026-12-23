// Cuts the visible land into layers, like a landscape made of coloured paper: one sheet per
// distance, each with its lit slopes, shaded slopes, snow, water and woods as clean flat shapes.

import { readOff } from './geo.js';
import { blur, outlines, simplify } from './trace.js';
import { PAST, WIDTH } from './view.js';

const KINDS = ['light', 'snow', 'water', 'wood', 'grass', 'field', 'sand'];
const NONE = 255;

/** Roughly where snow lies in spring, in metres above the sea, from the equator to the poles. */
const SNOW = [
  [0, 4700],
  [20, 4800],
  [30, 3900],
  [35, 2700],
  [40, 2500],
  [45, 2050],
  [50, 1650],
  [60, 900],
  [70, 400],
  [90, 0],
];
/** Dry mountains keep their snow only much higher up: [south, west, north, east, metres higher]. */
const DRY = [
  [26, 66, 42, 105, 1500], // Himalaya, Karakoram, Tibet
  [34, -116, 43, -103, 500], // southern Rocky Mountains
];
export function snowline(lat, lon) {
  const higher = DRY.find(([s, w, n, e]) => lat > s && lat < n && lon > w && lon < e)?.[4] || 0;
  return readOff(SNOW, Math.abs(lat)) + higher;
}

/** Picks distances where cutting the land in two is least visible: in the gaps behind ridges. */
function chooseCuts(rays, shown, count) {
  const { n, dist } = rays;
  const total = shown.reduce((a, b) => a + b, 0);
  if (!total) return [];
  let sum = 0;
  let i0 = -1;
  let i1 = n - 1;
  for (let i = 0; i < n; i++) {
    sum += shown[i];
    if (i0 < 0 && sum > total * 0.02) i0 = i;
    if (sum > total * 0.995) {
      i1 = i;
      break;
    }
  }
  const near = Math.max(dist[i0], 250);
  const far = Math.max(dist[i1], near * 1.5);
  const step = Math.log(far / near) / count;
  const cuts = [];
  // visible area per unit of log-distance, smoothed
  const bins = 160;
  const density = new Float64Array(bins + 1);
  const bin = d => Math.round((Math.log(d / near) / Math.log(far / near)) * bins);
  for (let i = i0; i <= i1; i++) {
    const b = bin(dist[i]);
    if (b >= 0 && b <= bins) density[b] += shown[i];
  }
  for (let pass = 0; pass < 2; pass++)
    for (let b = 1, prev = density[0]; b < bins; b++) {
      const v = (prev + 2 * density[b] + density[b + 1]) / 4;
      prev = density[b];
      density[b] = v;
    }
  for (let k = 1; k < count; k++) {
    const mid = (k / count) * bins;
    const room = (0.42 * bins) / count;
    let best = Math.round(mid);
    let low = Infinity;
    for (let b = Math.ceil(mid - room); b <= mid + room; b++) {
      const v = density[b] * (1 + (0.3 * Math.abs(b - mid)) / room) + 1e-9 * Math.abs(b - mid);
      if (v < low) {
        low = v;
        best = b;
      }
    }
    cuts.push(near * Math.exp((best / bins) * step * count));
  }
  return cuts;
}

/**
 * @param {number} bottom  everything below this row is covered by the foreground
 * @param {object} sun     { side: -1 left or 1 right }
 * @returns {Array} layers from near to far
 */
export function cutLayers(view, rays, height, { row, hidden }, cover, { bottom, sun, snowShift = 0, count = 8 }) {
  const { columns: C, n, dist, edge, angle, straight, at } = rays;
  const q = WIDTH / C;
  const R = Math.ceil(bottom / q);

  // How many picture rows each distance fills, to choose the cuts.
  const shown = new Float64Array(n);
  for (let c = 0; c < C; c += 2)
    for (let i = 1, k = c * n + 1; i < n; i++, k++)
      if (row[k] < hidden[k] && hidden[k] !== Infinity)
        shown[i] += Math.max(0, Math.min(hidden[k], bottom) - Math.max(0, Math.min(row[k], bottom)));
  const cuts = chooseCuts(rays, shown, count);
  const L = cuts.length + 1;
  const layerOf = new Uint8Array(n);
  for (let i = 0, b = 0; i < n; i++) {
    while (b < cuts.length && dist[i] >= cuts[b]) b++;
    layerOf[i] = b;
  }

  const s = [0.76 * sun.side, -0.22, 0.6];
  const len = Math.hypot(...s);
  const sx = s[0] / len;
  const sz = s[1] / len;
  const sy = s[2] / len;
  const turn = angle[1] - angle[0];
  const line = snowline(view.lat, view.lon) + snowShift;
  const kinds = KINDS.filter(k => k === 'light' || k === 'snow' || cover.kinds[k]);
  const masks = kinds.map(k => cover.kinds[k]);
  const ice = cover.kinds.ice;
  const cells = kinds.map(() => new Float32Array(C * R));
  const owner = new Uint8Array(C * R).fill(NONE);
  const times = new Uint8Array(C * R);
  const most = kinds.map(() => new Float32Array(L));
  const tops = Array.from({ length: L }, () => new Float32Array(C).fill(Infinity));
  const topDist = tops.map(() => new Float32Array(C));
  const level = new Float64Array(L);
  const wet = new Float64Array(L);
  const waterAt = kinds.indexOf('water');
  const first = new Int16Array(C * L).fill(-1);
  const last = new Int16Array(C * L);
  const area = new Float64Array(L);
  const away = new Float64Array(L);
  const value = new Float32Array(kinds.length);
  const before = new Float32Array(kinds.length);

  let steep = 0;
  /** How much the ground turns towards the sun, or away from it (below 0). Also finds out how steep it is. */
  const lightAt = (c, i) => {
    const k = c * n + i;
    const d = dist[i];
    const reach = Math.max(26, d * 0.0036);
    const step = i ? d - dist[i - 1] : 3;
    const m = Math.max(1, Math.round(reach / step));
    const w = Math.max(1, Math.round(reach / (d * turn)));
    let i0 = Math.max(0, i - m);
    let i1 = Math.min(n - 1, i + m);
    let c0 = Math.max(0, c - w);
    let c1 = Math.min(C - 1, c + w);
    if (waterAt > 0) {
      // The step from the water up to its bank is not a slope that catches the sun.
      const water = masks[waterAt];
      const wet = water[k] > 127;
      while (i0 < i && water[k - i + i0] > 127 !== wet) i0++;
      while (i1 > i && water[k - i + i1] > 127 !== wet) i1--;
      while (c0 < c && water[c0 * n + i] > 127 !== wet) c0++;
      while (c1 > c && water[c1 * n + i] > 127 !== wet) c1--;
    }
    const gz = i1 > i0 ? (height[k - i + i1] - height[k - i + i0]) / (dist[i1] - dist[i0]) : 0;
    const gx = c1 > c0 ? (height[c1 * n + i] - height[c0 * n + i]) / (d * (angle[c1] - angle[c0])) : 0;
    steep = Math.hypot(gx, gz);
    return ((sy - gx * sx - gz * sz) / Math.hypot(1, steep) - sy) * Math.max(0, Math.min(1, (d - 260) / 500)); // no facets right at our feet
  };

  const sample = (c, i, out) => {
    const k = c * n + i;
    out[0] = lightAt(c, i);
    out[1] = Math.max(0, Math.min(1, (height[k] - line) / 380 + 0.5 - Math.max(0, steep - 1) * 0.8));
    if (ice && ice[k] > out[1] * 255) out[1] = ice[k] / 255;
    for (let j = 2; j < kinds.length; j++) out[j] = masks[j][k] / 255;
  };

  /** Where the water ends that reaches step i: its row, and the last step with some water left in it. */
  const shoreline = (c, i) => {
    const k = c * n;
    let d = edge[i];
    let least = 1;
    let j = i;
    for (; j < n; j++) {
      const part = masks[waterAt][k + j] / 255;
      if (part > 0.97 || j > i + 5) break;
      least = Math.min(least, part);
      d += part * (edge[j + 1] - edge[j]);
      if (part < 0.03) {
        j++;
        break;
      }
    }
    // Two shapes of the map that touch are still one water.
    if (least >= 0.5) return null;
    // Where the bank is higher than the water, the step looks like the top of the bank. As a slope it does not count:
    // the first metres are as bright as the ground behind them.
    const land = new Float32Array(kinds.length);
    sample(c, Math.min(j, n - 1), land);
    land[0] = lightAt(c, at(d + 30));
    return { row: view.y(height[k + i - 1], d * straight[c], d), until: j - 1, sheet: layerOf[i], end: d + 30, land };
  };

  for (let c = 0; c < C; c++) {
    let top = R * q;
    let had = -2;
    let shore = null;
    const shores = [];
    let bank = null; // the last shore on the way out
    for (let i = 1, k = c * n + 1; i < n; i++, k++) {
      const y = row[k];
      const b = layerOf[i];
      if (y < tops[b][c]) {
        tops[b][c] = y;
        topDist[b][c] = dist[i];
      }
      if (y >= top) continue;
      const above = row[k - 1];
      if (had !== i - 1) sample(c, i - 1, before);
      sample(c, i, value);
      had = i;
      // At a bank or a quay all above the shoreline is land, however steep.
      if (i > (shore?.until ?? 0)) {
        shore = waterAt > 0 && before[waterAt] > 0.97 && value[waterAt] <= 0.97 ? shoreline(c, i) : null;
        if (shore) {
          shores.push(shore);
          bank = shore;
        }
      }
      if (shore) value.set(shore.land);
      else if (dist[i] < bank?.end && masks[waterAt][k] < 128) value[0] = bank.land[0];
      if (waterAt > 0 && value[waterAt] > 0.5) {
        const m = Math.min(top, bottom) - Math.min(y, bottom);
        level[b] += height[k] * m;
        wet[b] += m;
      }
      for (let r = Math.min(R - 1, Math.ceil(top / q) - 1), r0 = Math.max(0, Math.floor(y / q)); r >= r0; r--) {
        const o = r * C + c;
        if (owner[o] !== NONE && owner[o] !== b) continue;
        const t = above > y ? Math.max(0, Math.min(1, ((r + 0.5) * q - y) / (above - y))) : 0;
        const m = times[o];
        if (owner[o] === NONE) {
          owner[o] = b;
          if (first[b * C + c] < 0) last[b * C + c] = r;
          first[b * C + c] = r;
          area[b]++;
          away[b] += Math.log(dist[i]);
        }
        for (let j = 0; j < kinds.length; j++) {
          let v = value[j];
          if (!shore) v += (before[j] - v) * t;
          else if (j === waterAt) v = +((r + 0.5) * q > shore.row);
          cells[j][o] = (cells[j][o] * m + v) / (m + 1);
          if (j && v > most[j][b]) most[j][b] = v;
        }
        if (m < 255) times[o]++;
      }
      top = y;
      if (shore) value[waterAt] = 0;
      before.set(value);
    }
    // The rows next to a shore get the values that put the outline exactly there, not on the nearest row.
    // What covers the bank runs on a little below the water. Otherwise a thin strip along the shore stays bare.
    for (const { row: y, sheet } of shores) {
      const above = Math.floor(y / q) - 2;
      const same = above >= 0 && owner[above * C + c] === sheet;
      for (let r = Math.max(0, above + 1); r < Math.min(R, y / q + 3); r++) {
        const o = r * C + c;
        if (owner[o] !== sheet) continue;
        if (r < y / q + 0.5) cells[waterAt][o] = Math.max(0, Math.min(1, 0.5 + (r + 0.5 - y / q) / 2));
        if (same) for (let j = 0; j < kinds.length; j++) if (j !== waterAt) cells[j][o] = cells[j][above * C + c];
      }
    }
  }

  const layers = [];
  const tuck = Math.ceil(16 / q);
  for (let b = 0; b < L; b++) {
    if (!area[b]) continue;
    let r0 = R;
    let r1 = 0;
    for (let c = 0; c < C; c++)
      if (first[b * C + c] >= 0) {
        r0 = Math.min(r0, first[b * C + c]);
        r1 = Math.max(r1, last[b * C + c]);
      }
    r0 = Math.max(0, r0 - 2);
    r1 = Math.min(R - 1, r1 + 2);
    const H = r1 - r0 + 1;

    /** One kind of value for this sheet only, stretched past its edges so that shapes run right up to them. */
    const sheet = j => {
      const v = new Float32Array(C * H);
      let left = -1;
      for (let c = 0; c < C; c++) {
        const f = first[b * C + c];
        const l = last[b * C + c];
        if (f < 0) continue;
        const low = Math.min(H, l - r0 + tuck); // a little further than you can see; the next sheet covers the rest
        for (let r = 0; r < low; r++) v[r * C + c] = cells[j][Math.max(f, Math.min(l, r + r0)) * C + c];
        const from = left < 0 ? 0 : ((left + c) >> 1) + 1;
        for (let e = from; e < c; e++) for (let r = 0; r < H; r++) v[r * C + e] = v[r * C + c];
        if (left >= 0) for (let e = left + 1; e < from; e++) for (let r = 0; r < H; r++) v[r * C + e] = v[r * C + left];
        left = c;
      }
      for (let e = left + 1; e < C; e++) for (let r = 0; r < H; r++) v[r * C + e] = v[r * C + left];
      return v;
    };
    const shapes = (v, level, minArea, detail) =>
      outlines(v, C, H, level, minArea / (q * q))
        .map(p => {
          for (let i = 0; i < p.length; i += 2) {
            const x = (p[i] + 0.5) * q;
            p[i] = x < 0 ? -PAST : x > WIDTH ? WIDTH + PAST : x;
            p[i + 1] = (p[i + 1] + 0.5 + r0) * q;
          }
          return simplify(p, detail);
        })
        .filter(p => p.length >= 6);

    const light = blur(sheet(0), C, H, 2);
    const layer = {
      near: b ? cuts[b - 1] : 0,
      far: cuts[b] ?? Infinity,
      dist: Math.exp(away[b] / area[b]),
      area: area[b] * q * q,
      tops: tops[b],
      topDist: topDist[b],
      level: wet[b] ? level[b] / wet[b] : 0,
    };
    layer.lit = shapes(light, 0.075, 14, 0.45);
    layer.shade = shapes(
      light.map(v => -v),
      0.075,
      14,
      0.45,
    );
    for (let j = 1; j < kinds.length; j++) {
      if (most[j][b] < 0.5) continue;
      const v = blur(sheet(j), C, H, 1);
      layer[kinds[j]] = shapes(v, 0.5, kinds[j] === 'water' ? 3 : 9, kinds[j] === 'water' ? 0.25 : 0.4);
      if (kinds[j] === 'snow') {
        for (let i = 0; i < v.length; i++) v[i] = Math.min(v[i] - 0.5, light[i] - 0.0);
        layer.snowLit = shapes(v, 0, 9, 0.4);
      }
    }
    const covers = [waterAt, kinds.indexOf('snow')].filter(j => j > 0 && most[j][b] >= 0.5);
    const covered = at => {
      const c = Math.max(0, Math.min(C - 1, at));
      const f = first[b * C + c];
      return f >= 0 && covers.some(j => cells[j][f * C + c] > 0.5);
    };
    const top = Array.from(tops[b], y => Math.min(y, 4000));
    const outline = at =>
      simplify([-PAST, at(0), ...top.flatMap((_, c) => [(c + 0.5) * q, at(c)]), WIDTH + PAST, at(C - 1)], 0.12, false);
    layer.edge = outline(c => top[c]);
    // Where a sheet ends in water or snow, its land starts a little lower. Otherwise it would show as a thin line.
    layer.base = covers.length
      ? outline(c => top[c] + (covered(c - 2) && covered(c) && covered(c + 2) ? 1.6 : 0))
      : layer.edge;
    layers.push(layer);
  }
  return { layers, tops, cuts };
}
