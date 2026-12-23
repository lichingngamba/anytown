// The viewer: where you stand, which way you look, and how the world lands on the picture.
// The picture is always 1000 units wide, whatever size it is printed at.

import { drop, RAD } from './geo.js';

export const WIDTH = 1000;
export const MARGIN = 46; // the paper border around it
export const PAST = 5; // shapes run this far past the picture, so that its edges are clean

/** Everything except the land is drawn smaller in low, wide formats: 1 for a poster, 0.4 for a computer screen. */
export const unitFor = height => Math.max(0.38, Math.min(1, height / 1400));

/**
 * @param {object} o
 * @param {number} o.lat, o.lon   where you stand
 * @param {number} o.up           how high your eyes are, in metres above sea level
 * @param {number} o.az           the direction you look, 0 = north, 90 = east
 * @param {number} o.fov          how wide you look, in degrees
 * @param {number} o.horizon      where the horizon sits, in units from the top of the picture
 * @param {number} o.stretch      1 = true shape; 1.5 = everything one and a half times as tall
 */
export function makeView({ lat, lon, up, az, fov, horizon, height = 1500, stretch = 1 }) {
  const focal = WIDTH / 2 / Math.tan((fov * RAD) / 2);
  const sin = Math.sin(az * RAD);
  const cos = Math.cos(az * RAD);
  return {
    lat,
    lon,
    up,
    az,
    fov,
    horizon,
    height,
    stretch,
    focal,
    width: WIDTH,
    /** Metres to the right of, and in front of, the viewer. */
    side: (east, north) => east * cos - north * sin,
    depth: (east, north) => east * sin + north * cos,
    x: (side, depth) => WIDTH / 2 + (focal * side) / depth,
    y: (metres, depth, dist) => horizon - (focal * stretch * (metres - up - drop(dist))) / depth,
  };
}

/** One ray per picture column, sampled at growing distances. Everything about the ground is stored per sample. */
export function makeRays(view, { columns = 1000, near = 40, reach = 170000, fine = 1 } = {}) {
  const list = [];
  for (let d = near; d < reach; d += Math.max(1, Math.min(d * 0.0065, 130)) / fine) list.push(d);
  const dist = Float64Array.from(list);
  const n = dist.length;
  const straight = new Float64Array(columns);
  const angle = new Float64Array(columns);
  const edge = new Float64Array(n + 1);
  for (let c = 0; c < columns; c++) {
    const a = Math.atan((((c + 0.5) / columns - 0.5) * WIDTH) / view.focal);
    angle[c] = a;
    straight[c] = Math.cos(a);
  }
  edge[0] = near - 1;
  for (let i = 1; i < n; i++) edge[i] = (dist[i - 1] + dist[i]) / 2;
  edge[n] = reach;
  /** The sample whose stretch of ground contains distance `d`. */
  const at = d => {
    let a = 0;
    let b = n;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (edge[m] <= d) a = m;
      else b = m;
    }
    return a;
  };
  return { columns, n, dist, edge, straight, angle, at };
}
