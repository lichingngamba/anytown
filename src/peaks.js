// Names of the mountains in sight, for people who want to know what they are looking at.

import { bearing, distance, RAD, turn } from './geo.js';
import { points } from './mvt.js';
import { WIDTH } from './view.js';

const TOPS = new Set(['peak', 'volcano']); // not saddles, ridges or cliffs
const latitude = Y => Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) / RAD; // Y runs from 0 (north) to 1 (south)

/** @returns {Array<{name, metres, x, y, dist, score}>} visible named peaks, the most striking first */
export function findPeaks(view, rays, { row, hidden }, tiles) {
  const { columns, n } = rays;
  const half = view.fov / 2;
  const found = new Map();
  for (const { z, x, y, tile } of tiles) {
    const layer = tile.mountain_peak;
    if (!layer) continue;
    for (const f of layer.features) {
      const name = f.props['name:latin'] || f.props.name;
      const metres = f.props.ele;
      if (!name || !(metres > 0) || f.type !== 1 || (f.props.class && !TOPS.has(f.props.class))) continue;
      const [[px, py]] = points(f);
      const lon = ((x + px / layer.extent) / 2 ** z) * 360 - 180;
      const lat = latitude((y + py / layer.extent) / 2 ** z);
      const off = turn(bearing(view.lat, view.lon, lat, lon) - view.az);
      const dist = distance(view.lat, view.lon, lat, lon);
      if (Math.abs(off) > half || dist < 1200) continue;
      const at = WIDTH / 2 + view.focal * Math.tan(off * RAD);
      const column = (at / WIDTH) * columns;
      const sample = rays.at(dist);
      const round = Math.round(columns * 0.004);

      // The map and the height data do not agree to the metre, so look around a little for the top.
      let best = Infinity;
      let x0 = at;
      for (let c = Math.max(0, Math.floor(column) - round); c <= Math.min(columns - 1, column + round); c++)
        for (let i = Math.max(1, sample - 4); i <= Math.min(n - 1, sample + 4); i++) {
          const k = c * n + i;
          if (row[k] <= hidden[k] && row[k] < best) {
            best = row[k];
            x0 = ((c + 0.5) * WIDTH) / columns;
          }
        }
      if (best === Infinity || best > view.horizon + 20) continue;
      const c = Math.min(columns - 1, Math.floor((x0 / WIDTH) * columns));
      const behind = Math.min(hidden[c * n + n - 1], row[c * n + n - 1]);
      const skyline = best - behind < 2;
      if (best - behind > 45) continue; // lost in front of something higher
      const score = view.horizon - best + (skyline ? 70 : 0) + Math.min(50, metres / 60) - (f.props.rank || 1) * 2;
      const old = found.get(name);
      if (!old || old.score < score) found.set(name, { name, metres: Math.round(metres), x: x0, y: best, dist, score });
    }
  }
  return [...found.values()].sort((a, b) => b.score - a.score);
}
