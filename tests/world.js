// A made-up world for the tests: hills given by a formula, and map tiles written by hand.

import { distance, mapX, mapY, travel } from '../src/geo.js';
import { useSource } from '../src/tiles.js';

const RAD = Math.PI / 180;
const SIZE = 512;
const EXTENT = 4096;
const latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / RAD;
const lonOf = (x, z) => (x / 2 ** z) * 360 - 180;

/**
 * @param {Function} o.land       (lat, lon) => metres above the sea; null for open sea
 * @param {Array} o.things        [{ layer, props, lat, lon, ring: [[east, north], ...] metres }], or `line`, or neither for a point
 */
export function makeWorld({ land = () => 100, things = [] }) {
  const heights = new Map();
  const asked = { heights: 0, maps: 0 };
  useSource({
    async heightTile(z, x, y) {
      asked.heights++;
      const key = `${z}/${x}/${y}`;
      if (heights.has(key)) return heights.get(key);
      const h = new Float32Array(SIZE * SIZE);
      let sea = true;
      for (let r = 0; r < SIZE; r += 4)
        for (let c = 0; c < SIZE; c += 4) {
          // every fourth sample, stretched: quick and close enough
          const v = land(latOf(y + (r + 2) / SIZE, z), lonOf(x + (c + 2) / SIZE, z));
          if (v !== null) sea = false;
          for (let i = 0; i < 4; i++) h.fill(v ?? 0, (r + i) * SIZE + c, (r + i) * SIZE + c + 4);
        }
      heights.set(key, sea ? null : h);
      return heights.get(key);
    },
    async mapTile(z, x, y) {
      asked.maps++;
      const tile = {};
      for (const { layer, props = {}, lat, lon, ring, line } of things) {
        const corners = (ring || line || [[0, 0]]).map(([e, n]) => {
          const [la, lo] = e || n ? travel(lat, lon, Math.atan2(e, n) / RAD, Math.hypot(e, n)) : [lat, lon];
          return [Math.round((mapX(lo, z) - x) * EXTENT), Math.round((mapY(la, z) - y) * EXTENT)];
        });
        if (
          corners.every(p => p[0] < -64) ||
          corners.every(p => p[0] > EXTENT + 64) ||
          corners.every(p => p[1] < -64) ||
          corners.every(p => p[1] > EXTENT + 64)
        )
          continue;
        (tile[layer] ||= { extent: EXTENT, features: [] }).features.push({
          type: ring ? 3 : line ? 2 : 1,
          props,
          parts: [corners.flat()],
        });
      }
      return tile;
    },
  });
  return asked;
}

export const cone =
  (lat, lon, metres, radius, ground = 0) =>
  (la, lo) =>
    ground + Math.max(0, metres * (1 - distance(la, lo, lat, lon) / radius));
export const box = (w, d) => [
  [-w / 2, d / 2],
  [w / 2, d / 2],
  [w / 2, -d / 2],
  [-w / 2, -d / 2],
]; // clockwise as seen from above, like the map
