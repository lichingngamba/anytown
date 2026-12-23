// Many towns have streets on the map but hardly any building outlines, because nobody has drawn them
// yet. An empty field would be a lie too, so there we sketch small houses along the real streets.
// The page says so, and tells people how to add the real ones to OpenStreetMap.

import { hash } from './chance.js';
import { flatten, tileMetres } from './geo.js';
import { area2, points } from './mvt.js';

const STREETS = new Set(['minor', 'tertiary', 'secondary', 'primary']);
const HECTARE = 100; // we count streets and outlines in squares of 100 m

/** Spots along streets in built-up squares that have next to no outlines: { east, north, ux, uy, id }. */
export function emptyLots(tiles, lat, lon, spacing = 17) {
  const lots = [];
  const o = [0, 0];
  const q = [0, 0];
  for (const { z, x, y, tile } of tiles) {
    const roads = tile.transportation;
    if (!roads) continue;
    const k = 1 / roads.extent;
    const m = tileMetres(lat, z);
    const n = Math.ceil(m / HECTARE) + 2;
    const streets = new Float32Array(n * n);
    const built = new Float32Array(n * n);
    const toMetres = flatten(lat, lon, z);
    const cell = (u, v) =>
      Math.max(0, Math.min(n - 1, Math.floor((v * k * m) / HECTARE) + 1)) * n +
      Math.max(0, Math.min(n - 1, Math.floor((u * k * m) / HECTARE) + 1));
    for (const f of tile.building?.features || [])
      for (const p of points(f)) {
        const size = (area2(p) / 2) * (k * m) ** 2;
        if (size > 0) built[cell(p[0], p[1])] += 1 + size / 1000; // a museum counts as much as a row of houses
      }
    const lines = [];
    for (const f of roads.features)
      if (f.type === 2 && STREETS.has(f.props.class) && !f.props.brunnel) lines.push(...points(f));
    for (const p of lines)
      for (let i = 2; i < p.length; i += 2)
        streets[cell((p[i] + p[i - 2]) / 2, (p[i + 1] + p[i - 1]) / 2)] +=
          Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) * k * m;
    const around = (g, c) => {
      let s = 0;
      for (const dy of [-n, 0, n]) for (const dx of [-1, 0, 1]) s += g[c + dx + dy] || 0;
      return s / 9;
    };
    for (const p of lines) {
      let left = spacing * hash(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) {
        const len = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) * k * m;
        if (!len) continue;
        for (; left < len; left += spacing) {
          const t = left / len;
          const u = p[i - 2] + (p[i] - p[i - 2]) * t;
          const v = p[i - 1] + (p[i + 1] - p[i - 1]) * t;
          if (u < 0 || v < 0 || u >= roads.extent || v >= roads.extent) continue;
          const c = cell(u, v);
          if (around(streets, c) < 62 || around(built, c) > 1.1) continue;
          toMetres(x + u * k, y + v * k, o, 0);
          toMetres(x + p[i] * k, y + p[i + 1] * k, q, 0);
          const dx = q[0] - o[0];
          const dy = q[1] - o[1];
          const l = Math.hypot(dx, dy) || 1;
          lots.push({
            east: o[0],
            north: o[1],
            ux: dx / l,
            uy: dy / l,
            id: (hash(x * 4096 + u, y * 4096 + v) * 2 ** 31) | 0,
          });
        }
        left -= len;
      }
    }
  }
  return lots;
}

/** Houses for the empty lots, in the same form as the buildings read from the map. */
export function sketchHouses(tiles, view, reach) {
  const list = [];
  const taken = new Set();
  for (const { east, north, ux, uy, id } of emptyLots(tiles, view.lat, view.lon))
    for (const side of [-1, 1]) {
      const r = j => hash(id, j, side);
      if (r(1) < 0.2) continue;
      const back = 11 + r(2) * 5;
      const e = east - uy * side * back + ux * (r(3) - 0.5) * 6;
      const n = north + ux * side * back + uy * (r(3) - 0.5) * 6;
      const d = Math.hypot(e, n);
      if (d > reach) continue;
      const s = view.side(e, n);
      const depth = view.depth(e, n);
      if (depth < 40 || Math.abs(s) > (depth * 500) / view.focal + 20) continue;
      const spot = Math.round(e / 12) + ',' + Math.round(n / 12);
      if (taken.has(spot)) continue;
      taken.add(spot);
      const a = (6.5 + r(4) * 5) / 2;
      const b = (7 + r(5) * 5) / 2;
      const corner = (i, j) => {
        const x = e + ux * a * i - uy * b * j;
        const y = n + uy * a * i + ux * b * j;
        return [view.side(x, y), view.depth(x, y)];
      };
      const ring = Float64Array.from([corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)].flat());
      list.push({
        ring,
        mid: [s, depth],
        low: 0,
        high: r(6) < 0.06 ? 9 + r(7) * 5 : 3.4 + r(7) * 3.6,
        known: true,
        dist: d,
        area: 4 * a * b,
        id: id ^ side,
        sketched: true,
      });
    }
  return list;
}
