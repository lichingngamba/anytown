// Water: a level surface, reflections of whatever stands behind it, ripples, and the path of the sun.

import { chance } from './chance.js';
import { drop } from './geo.js';
import { simplify } from './trace.js';
import { PAST, WIDTH } from './view.js';

/**
 * Height data is a little bumpy over water. Real water is level, and no bank lies lower than the water.
 * The backup heights show the floor of the sea (`floor`), the usual ones its surface.
 */
export function levelWater(rays, height, mask, sea, floor) {
  const { columns, n, dist } = rays;
  const middle = heights => heights.sort()[heights.length >> 1];
  // The sea has one level everywhere. It is not always 0: the Caspian Sea lies 28 m lower.
  const tide = sea && (floor ? 0 : middle(height.filter((_, k) => k % 7 === 0 && sea[k] > 127)));
  for (let c = 0; c < columns; c++)
    for (let i = c * n; i < (c + 1) * n; i++) {
      if (mask[i] < 128) continue;
      let end = i;
      while (end < (c + 1) * n && mask[end] >= 128) end++;
      const raw = height.slice(i, end);
      for (let k = 0; k < raw.length; k += 5) {
        // A river may flow down a valley, so its level follows the heights before and behind each spot. We look at
        // many of them, because the last metres before a bank have the height of the bank.
        const from = Math.max(0, Math.min(k - 40, raw.length - 81));
        const level = middle(raw.slice(from, from + 81));
        for (let j = i + k; j < Math.min(end, i + k + 5); j++) height[j] = sea?.[j] > 127 ? (tide ?? level) : level;
      }
      const bank = dist[end - c * n];
      for (i = end; i < (c + 1) * n && mask[i] < 128 && (i === end || dist[i - c * n] < bank + 25); i++)
        height[i] = Math.max(height[i], height[end - 1]);
      i--;
    }
}

/** Upside-down copies of the land and buildings behind each stretch of water. */
export function addReflections(view, rays, layers, things, height, mask) {
  const { columns, n, straight } = rays;
  const s = view.focal * view.stretch;
  const column = things.map(({ parts: [{ rings }] }) => {
    const x = rings[0].reduce((sum, v, i) => (i % 2 ? sum : sum + v), 0) / (rings[0].length / 2);
    return Math.max(0, Math.min(columns - 1, Math.floor((x / WIDTH) * columns)));
  });
  /** The level of the water of one sheet that lies in front of a thing. Without water there is no mirror. */
  const levelBefore = (k, layer) => {
    for (let i = rays.at(Math.min(things[k].dist, layer.far)); i >= 0 && rays.dist[i] >= layer.near; i--)
      if (mask[column[k] * n + i] > 127) return height[column[k] * n + i];
    return things[k].whole ? layer.level : null; // a bridge may have its first pillar on land
  };
  const rowOf = (h, d, across = 1) => view.horizon - (s * (h - view.up - drop(d))) / (d * across);
  layers.forEach((layer, b) => {
    if (!layer.water?.length) return;
    const sheets = [];
    const groups = new Map();
    for (let j = layers.length - 1; j >= b; j--) {
      const { tops, topDist, dist } = layers[j];
      const edge = [];
      let seen = false;
      for (let c = 0; c < columns; c += 2) {
        const still = rowOf(layer.level, topDist[c], straight[c]);
        const y = 2 * still - tops[c];
        const above = y > still + 0.8; // more water further out has no mirror image, or it would show as a thin line
        if (above) seen = true;
        edge.push(((c + 0.5) * WIDTH) / columns, above ? y : still - PAST);
      }
      if (seen)
        sheets.push({
          dist,
          rings: [
            [
              ...[-PAST, edge[1], ...simplify(edge, 0.5, false), WIDTH + PAST, edge[edge.length - 1]],
              ...[WIDTH + PAST, -10, -PAST, -10],
            ],
          ],
        });
    }
    things.forEach((t, k) => {
      const level = t.dist >= layer.near && t.tall > 4 ? levelBefore(k, layer) : null;
      if (level === null) return;
      const line = 2 * rowOf(level, t.dist);
      const key = Math.round(Math.log(t.dist) / 0.12);
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { dist: t.dist, parts: {} }));
      for (const { tone, rings } of t.parts)
        if (t.whole || tone.startsWith('wall'))
          for (const p of rings) (g.parts[tone] ||= []).push(p.map((v, i) => (i % 2 ? line - v : v)));
    });
    layer.mirror = {
      sheets,
      things: [...groups.values()]
        .sort((a, b) => b.dist - a.dist)
        .map(g => ({ dist: g.dist, parts: Object.entries(g.parts).map(([tone, rings]) => ({ tone, rings })) })),
    };
  });
}

const dash = (x0, x1, y, t) => [
  x0,
  y,
  x0 + t * 2,
  y - t / 2,
  x1 - t * 2,
  y - t / 2,
  x1,
  y,
  x1 - t * 2,
  y + t / 2,
  x0 + t * 2,
  y + t / 2,
];

/** Flat strokes across the water: some break up the reflections, some catch the light, some carry the sun. */
export function ripples(rings, sun, seed, unit = 1) {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of rings)
    for (let i = 1; i < p.length; i += 2) {
      if (p[i] < y0) y0 = p[i];
      if (p[i] > y1) y1 = p[i];
    }
  const wide = Math.max(0.6, unit);
  const rnd = chance(seed);
  const calm = [];
  const light = [];
  const path = [];
  for (let y = y0 + 1.5 * unit; y < y1; ) {
    const down = y - y0;
    const gap = 2.6 * unit + down * 0.045;
    const t = Math.min(7 * unit, gap * 0.42);
    for (let x = -60 + rnd() * 60; x < WIDTH; ) {
      const w = (24 + rnd() * 90) * (0.5 + gap / 9) * wide;
      calm.push(dash(x, x + w, y, t));
      x += w + (18 + rnd() * 80) * (0.5 + gap / 9) * wide;
    }
    if (rnd() < 0.6) {
      const w = (20 + rnd() * 70) * (0.5 + gap / 9) * wide;
      const x = rnd() * WIDTH;
      light.push(dash(x, x + w, y + gap / 2, t * 0.7));
    }
    if (sun)
      for (let k = 0; k < 2; k++) {
        const spread = sun.r * 0.55 + down * 0.12;
        const w = (8 + rnd() * spread) * 0.8;
        const x = sun.x + (rnd() + rnd() - 1) * spread;
        path.push(dash(x - w, x + w, y + gap * (0.25 + 0.5 * k), Math.max(unit, t * 0.95)));
      }
    y += gap;
  }
  return { calm, light, path };
}
