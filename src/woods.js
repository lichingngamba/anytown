// Trees in the landscape, planted where the map shows woods, and a few between the houses.

import { chance } from './chance.js';
import { plant, treeline } from './plants.js';

/**
 * @param {Array<string>} kinds  which trees grow here
 * @returns {Array<{dist: number, parts: Array}>} rows of trees, one item per distance
 */
export function plantWoods(
  view,
  rays,
  height,
  { row, hidden },
  cover,
  { kinds, sun, seed, bottom, town = false, skip = () => false },
) {
  const { columns, n, at } = rays;
  const wood = cover.kinds.wood;
  const grass = cover.kinds.grass;
  const water = cover.kinds.water;
  const out = [];
  const rnd = chance(seed);
  const highest = treeline(view.lat);
  if (!wood && !grass && !town) return out;
  for (let d = 170; d < 5200; d *= 1.05) {
    const size = (13 * view.focal * view.stretch) / d;
    if (size < 2) break;
    const step = Math.max(1.6, size * 0.42);
    const dark = [];
    const light = [];
    for (let x = -step + rnd() * step; x < view.width + step; x += step * (0.7 + rnd() * 0.6)) {
      const c = Math.max(0, Math.min(columns - 1, Math.floor((x / view.width) * columns)));
      const j = at(d * (1 + 0.05 * rnd()));
      const k = c * n + j;
      if ((water && water[k] > 60) || height[k] > highest) continue;
      const luck = rnd();
      const dense = wood ? wood[k] / 255 : 0;
      const open = grass && grass[k] > 127 ? 0.06 : town ? 0.02 : 0;
      if (luck > dense * 0.85 + open) continue;
      const y = row[k];
      const h = size * (0.7 + rnd() * 0.6);
      if (y > bottom + h || y - h * 0.6 > hidden[k]) continue;
      const kind = kinds[rnd() < 0.72 ? 0 : Math.floor(rnd() * kinds.length)];
      if (skip([d * Math.sin(rays.angle[c]), d * Math.cos(rays.angle[c])])) continue;
      const t = plant(kind, x, Math.min(y, hidden[k] + h * 0.1) + h * 0.04, h, rnd, sun.side, h > 34);
      dark.push(...t.dark);
      light.push(...t.light);
    }
    if (dark.length)
      out.push({
        dist: d,
        parts: [
          { tone: 'treeDark', rings: dark },
          { tone: 'treeLight', rings: light },
        ],
      });
  }
  return out;
}
