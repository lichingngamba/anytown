// The shape of the land: which height tiles we need, and how high the ground is along every ray.

import { drop, EARTH, mapX, mapY, RAD, tileMetres } from './geo.js';
import { heightTile, TILE, tileKey } from './tiles.js';

/** Sharp height tiles near the viewer, coarser ones far away: [up to this distance, zoom level]. */
export const HEIGHT_ZOOMS = [
  [14000, 12],
  [40000, 11],
  [90000, 10],
  [Infinity, 9],
];
/** Map tiles get smaller towards the poles. There a lower zoom level is as sharp as the usual one at the equator. */
export const zonesAt = (zones, lat) => {
  const lower = Math.min(3, Math.floor(Math.log2(1 / Math.cos(lat * RAD))));
  return zones.map(([far, z]) => [far, z - lower]);
};
const zoomAt = (zones, d) => {
  for (const [far, z] of zones) if (d < far) return z;
};

/**
 * All tiles [z, x, y] a viewer can see, given the zoom level wanted at each distance.
 * It follows many thin rays in short steps, because a view often clips just the corner of a tile.
 */
export function tilesInView(view, zones, reach, { all = false, margin = 6 / TILE } = {}) {
  const need = new Map();
  const wide = all ? 180 : view.fov / 2 + 0.6;
  const rays = Math.ceil((wide * 2) / 0.6);
  const p = view.lat * RAD;
  for (let k = 0; k <= rays; k++) {
    const a = (view.az - wide + (2 * wide * k) / rays) * RAD;
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    for (let d = 0; d < reach; ) {
      const z = zoomAt(zones, d);
      const n = 2 ** z;
      const r = d / EARTH;
      const s = Math.sin(p) * Math.cos(r) + Math.cos(p) * Math.sin(r) * ca;
      const X = mapX(view.lon + Math.atan2(sa * Math.sin(r) * Math.cos(p), Math.cos(r) - Math.sin(p) * s) / RAD, z);
      const Y = mapY(Math.asin(s) / RAD, z);
      for (const dx of [-margin, margin])
        for (const dy of [-margin, margin]) {
          const x = ((Math.floor(X + dx) % n) + n) % n;
          const y = Math.floor(Y + dy);
          if (y >= 0 && y < n) need.set(tileKey(z, x, y), [z, x, y]);
        }
      d += Math.max(25, tileMetres(view.lat, z) * 0.02);
    }
  }
  return [...need.values()];
}

/** Loaded height tiles that can be asked for the height anywhere. */
export class Ground {
  constructor() {
    this.tiles = new Map();
  }

  async load(list, onTile) {
    await Promise.all(
      list.map(async ([z, x, y]) => {
        const k = tileKey(z, x, y);
        if (!this.tiles.has(k)) this.tiles.set(k, await heightTile(z, x, y));
        onTile?.();
      }),
    );
    return this;
  }

  /** One height sample. Falls back to a coarser tile. Sea has no tile (0 m); NaN means we never loaded this spot. */
  at(z, px, py) {
    const n = TILE * 2 ** z;
    px = ((px % n) + n) % n;
    if (py < 0) py = 0;
    else if (py >= n) py = n - 1;
    for (; z >= 4; z--, px = Math.floor(px / 2), py >>= 1) {
      const t = this.tiles.get(tileKey(z, Math.floor(px / 512), py >> 9));
      if (t) return t[((py & 511) << 9) | (px & 511)];
      if (t === null) return 0;
    }
    return NaN;
  }

  /** Height at a position given in samples of zoom `z`. */
  smooth(z, X, Y) {
    const x = Math.floor(X);
    const y = Math.floor(Y);
    const fx = X - x;
    const fy = Y - y;
    return (
      (1 - fy) * ((1 - fx) * this.at(z, x, y) + fx * this.at(z, x + 1, y)) +
      fy * ((1 - fx) * this.at(z, x, y + 1) + fx * this.at(z, x + 1, y + 1))
    );
  }

  height(lat, lon, z = 12) {
    return this.smooth(z, mapX(lon, z) * TILE - 0.5, mapY(lat, z) * TILE - 0.5);
  }
}

/** Ground height at every sample of every ray: a grid of [column][distance]. */
export function walk(view, rays, ground, zones = HEIGHT_ZOOMS) {
  const { columns, n, dist, angle } = rays;
  const height = new Float32Array(columns * n);
  const sr = new Float64Array(n);
  const cr = new Float64Array(n);
  const zoom = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = dist[i] / EARTH;
    sr[i] = Math.sin(r);
    cr[i] = Math.cos(r);
    zoom[i] = zoomAt(zones, dist[i]);
  }
  const p = view.lat * RAD;
  const sp = Math.sin(p);
  const cp = Math.cos(p);
  const l0 = (view.lon + 180) / 360;
  const turns = 1 / (2 * Math.PI);
  for (let c = 0; c < columns; c++) {
    const a = view.az * RAD + angle[c];
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    let tile = null;
    let tz = -1;
    let tx = -1;
    let ty = -1;
    let last = 0;
    for (let i = 0; i < n; i++) {
      const s = sp * cr[i] + cp * sr[i] * ca;
      const z = zoom[i];
      const size = TILE * 2 ** z;
      const X = (l0 + Math.atan2(sa * sr[i] * cp, cr[i] - sp * s) * turns) * size - 0.5;
      const Y = (0.5 - (Math.log((1 + s) / (1 - s)) * turns) / 2) * size - 0.5;
      const x = Math.floor(X);
      const y = Math.floor(Y);
      const ux = x & 511;
      const uy = y & 511;
      let h;
      if (ux === 511 || uy === 511 || x < 0 || y < 0 || x >= size) h = ground.smooth(z, X, Y);
      else {
        if (z !== tz || x >> 9 !== tx || y >> 9 !== ty) {
          tz = z;
          tx = x >> 9;
          ty = y >> 9;
          tile = ground.tiles.get(tileKey(z, tx, ty));
        }
        if (tile) {
          const k = (uy << 9) | ux;
          const fx = X - x;
          const fy = Y - y;
          h = (1 - fy) * ((1 - fx) * tile[k] + fx * tile[k + 1]) + fy * ((1 - fx) * tile[k + 512] + fx * tile[k + 513]);
        } else h = tile === null ? 0 : ground.smooth(z, X, Y);
      }
      height[c * n + i] = last = h === h ? h : last; // NaN: carry on at the same height
    }
  }
  return height;
}

/** Turns heights into picture rows, and notes for every sample how much of it nearer ground hides. */
export function project(view, rays, height) {
  const { columns, n, dist, straight } = rays;
  const row = new Float32Array(columns * n);
  const hidden = new Float32Array(columns * n);
  const low = new Float64Array(n);
  for (let i = 0; i < n; i++) low[i] = view.up + drop(dist[i]);
  for (let c = 0, k = 0; c < columns; c++) {
    let top = Infinity;
    const s = (view.focal * view.stretch) / straight[c];
    for (let i = 0; i < n; i++, k++) {
      const y = view.horizon - (s * (height[k] - low[i])) / dist[i];
      row[k] = y;
      hidden[k] = top;
      if (y < top) top = y;
    }
  }
  return { row, hidden };
}
