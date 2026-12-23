// What covers the ground: water, woods, ice, parks. The map gives us polygons; we need to know, for
// every sample of every ray, how much of it lies inside them.

import { flatten } from './geo.js';
import { points } from './mvt.js';

const NEAR = 12; // metres; shapes are cut off just in front of the viewer

/** Cuts away the part of a ring that is behind the viewer. Points are [side, depth, ...]. */
function cutNear(p) {
  let all = true;
  for (let i = 1; i < p.length; i += 2)
    if (p[i] < NEAR) {
      all = false;
      break;
    }
  if (all) return p;
  const out = [];
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const a = p[j + 1] >= NEAR;
    const b = p[i + 1] >= NEAR;
    if (a !== b) {
      const t = (NEAR - p[j + 1]) / (p[i + 1] - p[j + 1]);
      out.push(p[j] + t * (p[i] - p[j]), NEAR);
    }
    if (b) out.push(p[i], p[i + 1]);
  }
  return out;
}

export class Cover {
  constructor(view, rays) {
    this.view = view;
    this.rays = rays;
    this.kinds = {};
    this.hits = Array.from({ length: rays.columns }, () => []);
  }

  kind(name) {
    return (this.kinds[name] ||= new Uint8Array(this.rays.columns * this.rays.n));
  }

  /** Marks the polygons of one map feature, but only between two distances. */
  add(name, feature, toMetres, scale, x0, y0, from, to) {
    const { view, hits } = this;
    const { columns, straight } = this.rays;
    const k = columns / view.width;
    const o = [0, 0];
    let c0 = columns;
    let c1 = -1;
    for (const part of points(feature)) {
      let p = new Float64Array(part.length);
      let left = true;
      let right = true;
      let far = true;
      for (let i = 0; i < part.length; i += 2) {
        toMetres(x0 + part[i] * scale, y0 + part[i + 1] * scale, o, 0);
        const s = (p[i] = view.side(o[0], o[1]));
        const d = (p[i + 1] = view.depth(o[0], o[1]));
        const limit = (d * 500) / view.focal;
        if (d > NEAR) {
          if (s > -limit) left = false;
          if (s < limit) right = false;
        } else left = right = false;
        if (d < to) far = false;
      }
      if (left || right || far) continue;
      p = cutNear(p);
      // Straight lines stay straight in a perspective picture if we use 1/depth, so this is exact.
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const xa = view.x(p[j], p[j + 1]) * k;
        const xb = view.x(p[i], p[i + 1]) * k;
        if (xa === xb) continue;
        const lo = Math.max(0, Math.ceil(Math.min(xa, xb) - 0.5));
        const hi = Math.min(columns - 1, Math.ceil(Math.max(xa, xb) - 0.5) - 1);
        if (lo > hi) continue;
        const wa = 1 / p[j + 1];
        const slope = (1 / p[i + 1] - wa) / (xb - xa);
        for (let c = lo; c <= hi; c++) hits[c].push(1 / ((wa + (c + 0.5 - xa) * slope) * straight[c]));
        if (lo < c0) c0 = lo;
        if (hi > c1) c1 = hi;
      }
    }
    const mask = this.kind(name);
    for (let c = c0; c <= c1; c++) {
      const h = hits[c];
      if (h.length > 2) h.sort((a, b) => a - b);
      else if (h.length === 2 && h[0] > h[1]) h.reverse();
      for (let i = 0; i + 1 < h.length; i += 2) this.mark(mask, c, Math.max(from, h[i]), Math.min(to, h[i + 1]));
      h.length = 0;
    }
  }

  mark(mask, c, a, b) {
    if (b <= a) return;
    const { n, edge, at } = this.rays;
    const i0 = at(a);
    const i1 = at(b);
    const o = c * n;
    for (let i = i0 + 1; i < i1; i++) mask[o + i] = 255;
    const put = (i, x, y) => {
      const v = (255 * (Math.min(y, edge[i + 1]) - Math.max(x, edge[i]))) / (edge[i + 1] - edge[i]);
      if (v > mask[o + i]) mask[o + i] = v;
    };
    put(i0, a, b);
    if (i1 !== i0) put(i1, a, b);
  }

  /** Adds everything of interest from one map tile. */
  addTile(tile, z, x, y, from, to) {
    const toMetres = flatten(this.view.lat, this.view.lon, z);
    const n = 2 ** z;
    if (Math.abs(x + 0.5 - ((this.view.lon + 180) / 360) * n) > n / 2) x += x < n / 2 ? n : -n;
    const each = (layer, pick) => {
      const l = tile[layer];
      if (l)
        for (const f of l.features) {
          const name = f.type === 3 && pick(f.props);
          if (name) this.add(name, f, toMetres, 1 / l.extent, x, y, from, to);
        }
    };
    // Some rivers are dry for most of the year, and some canals run under a street.
    each('water', p => p.brunnel !== 'tunnel' && (p.intermittent === 1 ? 'sand' : 'water'));
    each('water', p => p.class === 'ocean' && 'sea');
    each('landcover', p => COVER[p.class]);
    each('landcover', p => PARK.has(p.subclass) && 'park');
  }
}

const COVER = { wood: 'wood', ice: 'ice', grass: 'grass', farmland: 'field', sand: 'sand', wetland: 'grass' };
const PARK = new Set(['park', 'garden', 'grass', 'recreation_ground', 'golf_course', 'village_green']);
