// Bridges over water, along the roads, paths and railways of the map. The map says where a bridge runs,
// not what it looks like, so ordinary bridges get plain arches. Famous ones are in data/landmarks.json.

import { flatten } from './geo.js';
import { points } from './mvt.js';
import { lightFrom, wallTone } from './solids.js';

const WIDE = {
  motorway: 22,
  trunk: 18,
  primary: 15,
  secondary: 12,
  tertiary: 10,
  minor: 8,
  service: 6,
  busway: 9,
  rail: 9,
  transit: 9,
  path: 4.5,
};
const STEP = 8;

/** Joins pieces that touch: the map cuts a bridge wherever the road changes its name or a tile ends. */
function join(lines) {
  const near = (p, q) => Math.abs(p[0] - q[0]) < 2.5 && Math.abs(p[1] - q[1]) < 2.5;
  const last = l => l[l.length - 1];
  const out = [];
  const straight = (p, q, r, t) => {
    const a = [q[0] - p[0], q[1] - p[1]];
    const b = [t[0] - r[0], t[1] - r[1]];
    return a[0] * b[0] + a[1] * b[1] > 0.6 * Math.hypot(...a) * Math.hypot(...b);
  };
  while (lines.length) {
    const line = lines.pop();
    let path = line.path;
    for (let i = 0; i < lines.length; i++)
      for (const [mine, theirs] of [
        [path, lines[i].path],
        [path, [...lines[i].path].reverse()],
        [[...path].reverse(), lines[i].path],
        [[...path].reverse(), [...lines[i].path].reverse()],
      ]) {
        if (!near(last(mine), theirs[0]) || !straight(mine[mine.length - 2], last(mine), theirs[0], theirs[1]))
          continue;
        path = [...mine, ...theirs.slice(1)];
        line.wide = Math.max(line.wide, lines[i].wide);
        lines.splice(i, 1);
        i = -1;
        break;
      }
    out.push({ ...line, path });
  }
  return out;
}

const length = p => p.reduce((l, q, i) => (i ? l + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);

/** How far beside the path a point lies, in metres: to the left positive, to the right negative. Null if it is not beside it. */
function beside(path, [s, d]) {
  let best = null;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const t = (s - a[0]) * u[0] + (d - a[1]) * u[1];
    const off = (d - a[1]) * u[0] - (s - a[0]) * u[1];
    if (t > -12 && t < l + 12 && (best === null || Math.abs(off) < Math.abs(best))) best = off;
  }
  return best;
}

/** Carriageways, tramways and footpaths side by side share one bridge. */
function bundle(lines) {
  const out = [];
  for (const line of lines.sort((a, b) => length(b.path) - length(a.path))) {
    const { path, wide } = line;
    const some = [path[0], path[path.length >> 1], path[path.length - 1]];
    let offsets;
    const host = out.find(b => {
      offsets = some.map(p => beside(b.path, p));
      const touches = o => o !== null && o + wide / 2 > b.right - 6 && o - wide / 2 < b.left + 6;
      return offsets.every(touches) && Math.abs(offsets[0] - offsets[2]) < 9;
    });
    if (host) {
      const off = (offsets[0] + offsets[2]) / 2;
      host.left = Math.max(host.left, off + wide / 2);
      host.right = Math.min(host.right, off - wide / 2);
    } else out.push({ path, left: wide / 2, right: -wide / 2 });
  }
  return out.map(({ path, left, right }) => {
    const shift = (left + right) / 2;
    const moved = path.map(([s, d], i) => {
      const a = path[Math.max(0, i - 1)];
      const b = path[Math.min(path.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [s - ((b[1] - a[1]) / l) * shift, d + ((b[0] - a[0]) / l) * shift];
    });
    return { path: moved, wide: left - right };
  });
}

/** @param {Function} o.sample  (side, depth) => { land, wet } of the ground there */
export function drawBridges(tiles, view, reach, { sample, sun, skip = () => false }) {
  const out = [];
  const o = [0, 0];
  const light = lightFrom(sun);
  const taken = new Set();
  const lines = [];
  const inView = ([s, d]) => d > 60 && Math.abs(s) < (d * 520) / view.focal + 60 && Math.hypot(s, d) < reach;
  /** A long straight bridge may have both its ends outside the picture. */
  const crosses = path =>
    path.some(([s, d], i) => {
      const [e, f] = path[i + 1] || [s, d];
      const n = Math.max(1, Math.ceil(Math.hypot(e - s, f - d) / 50));
      for (let j = 0; j < n; j++) if (inView([s + ((e - s) * j) / n, d + ((f - d) * j) / n])) return true;
      return false;
    });
  for (const { z, x, y, tile } of tiles) {
    const roads = tile.transportation;
    if (!roads) continue;
    const k = 1 / roads.extent;
    const toMetres = flatten(view.lat, view.lon, z);
    for (const f of roads.features) {
      const wide = WIDE[f.props.class];
      if (f.props.brunnel !== 'bridge' || f.type !== 2 || !wide) continue;
      for (const p of points(f)) {
        const path = [];
        for (let i = 0; i < p.length; i += 2) {
          toMetres(x + p[i] * k, y + p[i + 1] * k, o, 0);
          path.push([view.side(o[0], o[1]), view.depth(o[0], o[1])]);
        }
        if (path.length > 1 && crosses(path)) lines.push({ wide, path });
      }
    }
  }
  for (const { wide, path: corners } of bundle(join(lines))) {
    // walk along the bridge in even steps, and note where there is water below
    const path = [corners[0]];
    let gap = 0;
    for (let i = 1; i < corners.length; i++) {
      const q = corners[i - 1];
      const p = corners[i];
      const len = Math.hypot(p[0] - q[0], p[1] - q[1]);
      let t = STEP - gap;
      for (; t <= len; t += STEP) path.push([q[0] + ((p[0] - q[0]) * t) / len, q[1] + ((p[1] - q[1]) * t) / len]);
      gap = len - t + STEP;
    }
    const seen = path.map(p => (inView(p) ? sample(...p) : null));
    const first = seen.findIndex(p => p?.wet);
    const last = seen.findLastIndex(p => p?.wet);
    if (first < 0 || last - first < 1) continue;
    const from = Math.max(0, first - 2);
    const to = Math.min(path.length - 1, last + 2);
    const len = (to - from) * STEP;
    const mid = path[(from + to) >> 1];
    const spot = `${Math.round(mid[0] / 14)},${Math.round(mid[1] / 14)}`;
    if (taken.has(spot) || skip(...mid)) continue;
    taken.add(spot);
    const water = seen[first].land;
    const e0 = seen[from]?.land ?? water;
    const e1 = seen[to]?.land ?? water;
    const room = len > 500 && wide > 14 ? 15 : len > 150 ? 8 : 4.6;
    const high = t => Math.max(water + room, e0 + (e1 - e0) * t) + Math.min(3, len * 0.02) * 4 * t * (1 - t);
    const rise = high(0.5) - water;
    const spans = Math.max(1, Math.round(len / Math.max(11, Math.min(46, rise * 3.4))));
    const per = (to - from) / spans;
    for (let n = 0; n < spans; n++) out.push(span(path, from, to, n * per, (n + 1) * per, { high, water, wide, rise }));
  }
  return out.filter(Boolean);

  /** One arch with half a pillar on either side, and the piece of road above it. */
  function span(path, from, to, a, b, { high, water, wide, rise }) {
    const at = t => {
      const i = Math.min(path.length - 2, Math.floor(from + t));
      const u = from + t - i;
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * u, path[i][1] + (path[i + 1][1] - path[i][1]) * u];
    };
    const A = at(a);
    const B = at(b);
    const dx = B[0] - A[0];
    const dd = B[1] - A[1];
    const l = Math.hypot(dx, dd) || 1;
    let n = [-dd / l, dx / l];
    const m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    if (n[0] * m[0] + n[1] * m[1] > 0) n = [-n[0], -n[1]];
    const front = t => {
      const p = at(t);
      return [p[0] + (n[0] * wide) / 2, p[1] + (n[1] * wide) / 2];
    };
    const y = (h, p) => view.y(h, p[1], Math.hypot(...p));
    const dist = Math.hypot(...m);
    const px = view.focal / dist;
    if (rise * px < 1.2) return null;
    const face = [];
    const under = [];
    const N = Math.max(10, Math.min(28, Math.round((l * px) / 9)));
    const foot = 0.13;
    for (let i = 0; i <= 2; i++) {
      const t = a + ((b - a) * i) / 2;
      const p = front(t);
      face.push(view.x(...p), y(high(t / (to - from)) + 1.1, p));
    }
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const w = foot + (1 - 2 * foot) * u;
      const t = a + (b - a) * w;
      const p = front(t);
      const top = high(t / (to - from)) - 1.2;
      const h = water + (top - water) * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
      under.push([view.x(...p), y(h, p)]);
    }
    const pa = front(a);
    const pb = front(b);
    // neighbouring arches overlap a little, or a thin line would stay open between them
    const more = face[0] < face[4] ? 0.3 : -0.3;
    face[0] -= more;
    face[4] += more;
    const ring = [...face, face[4], y(water, pb), ...under.reverse().flat(), face[0], y(water, pa)];
    const parts = [{ tone: wallTone(n[0] * light[0] + n[1] * light[1]), rings: [ring] }];
    if (view.up > high(0.5)) {
      const road = [];
      for (const s of [1, -1])
        for (let i = 0; i <= 2; i++) {
          const t = a + ((b - a) * (s > 0 ? i : 2 - i)) / 2;
          const p = at(t);
          const q = [p[0] + (s * n[0] * wide) / 2, p[1] + (s * n[1] * wide) / 2];
          road.push(view.x(...q), y(high(t / (to - from)) + 1.1, q));
        }
      parts.push({ tone: 'roofFlat', rings: [road] });
    }
    return { dist: dist - wide / 2, parts, tall: Math.max(4.1, rise * px) };
  }
}
