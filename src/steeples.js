// Churches, mosques and temples. The map says where they stand and how big they are, but hardly ever what
// their towers look like. Without one, a small town loses its face, so we draw the kind usual in the country.

import { asBox, inside } from './buildings.js';
import { hash } from './chance.js';
import { flatten } from './geo.js';
import { points } from './mvt.js';
import { domeProfile, Solid } from './solids.js';

const LOW_ROOF = /^(IT|ES|PT|HR|MT|MX|GT|SV|HN|NI|CR|PA|CO|EC|PE|BO|CL|AR|UY|PY|BR|CU|DO|PH|SM|VA|AD|MC)$/; // flat or gently sloped tower tops
const ONIONS = /^(RU|UA|BY|MD|KZ|EE)$/; // onion domes
const CUPOLAS = /^(GR|CY|BG|RS|ME|MK|RO|GE|AM)$/; // low round domes
const MUSLIM =
  /^(TR|EG|SA|AE|QA|KW|BH|OM|YE|IQ|IR|SY|JO|LB|PS|LY|TN|DZ|MA|MR|SD|SO|DJ|AF|PK|BD|ID|MY|BN|MV|UZ|TM|TJ|KG|KZ|AZ|AL|XK|BA|SN|GM|GN|ML|NE|TD|NG|KM)$/;
const STUPAS = /^(TH|MM|LA|KH|LK|NP|BT)$/;
const PAGODAS = /^(JP|CN|KR|TW|VN)$/;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Adds towers and domes to the houses of prayer among `buildings`, and gives long churches a pitched roof. */
export function raiseSteeples(buildings, tiles, view, { country, ground, sun, skip = () => false }) {
  const out = [];
  const o = [0, 0];
  const done = new Set();
  // Tokyo has thousands of temples and 50,000 houses, so we do not look at every house for every temple.
  const sorted = [...buildings].sort((a, b) => a.dist - b.dist);
  const from = d => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const i = (low + high) >> 1;
      if (sorted[i].dist < d) low = i + 1;
      else high = i;
    }
    return low;
  };
  for (const { z, x, y, tile } of tiles) {
    const layer = tile.poi;
    if (!layer) continue;
    const k = 1 / layer.extent;
    const toMetres = flatten(view.lat, view.lon, z);
    for (const f of layer.features) {
      const faith = f.props.subclass;
      if (f.props.class !== 'place_of_worship' || f.type !== 1) continue;
      const [[px, py]] = points(f);
      if (px < 0 || py < 0 || px >= layer.extent || py >= layer.extent) continue; // the neighbouring tile has it too
      toMetres(x + px * k, y + py * k, o, 0);
      const s = view.side(o[0], o[1]);
      const d = view.depth(o[0], o[1]);
      if (d < 60 || Math.abs(s) > (d * 500) / view.focal + 60 || skip([s, d])) continue;
      const away = Math.hypot(s, d);
      const near = sorted
        .slice(from(away - 90), from(away + 90))
        .filter(b => Math.hypot(b.mid[0] - s, b.mid[1] - d) < 14 + Math.sqrt(b.area) * 0.8 && !done.has(b));
      if (!near.length) continue;
      const tower =
        faith === 'christian' &&
        near
          .filter(b => b.known && b.high > 20 && b.area < 420 && b.high > 1.5 * Math.sqrt(b.area))
          .sort((a, b) => b.high - a.high)[0];
      if (tower) {
        done.add(tower);
        onTop(tower);
        continue;
      } // somebody has mapped the tower itself
      const around = near.filter(b => inside(b.ring, s, d));
      const b = (around.length ? around : near).sort((a, b) => b.area - a.area)[0];
      if (b.area < 90 || b.area > 9000) continue;
      if (b.area > 2200 && b.known && b.high < 26) continue; // a chapel in a hotel or an office block
      done.add(b);
      const box = asBox(b.ring, b.area, 0.42);
      if (!box) continue;
      if (faith === 'christian') church(b, box);
      else if (faith === 'muslim' && MUSLIM.test(country)) mosque(b, box);
      else if (faith === 'hindu') temple(b);
      else if (faith === 'buddhist') pagoda(b);
    }
  }
  return out;

  function put(b, solid, mid, tall, before = 0) {
    const [g, hide] = ground(...mid);
    if (solid.point(...mid, g + tall)[1] > hide) return; // behind a hill
    for (const { rings } of solid.parts)
      for (const p of rings) for (let i = 1; i < p.length; i += 2) p[i] = Math.min(p[i], hide);
    out.push({ dist: Math.hypot(...mid) - before, parts: solid.parts, tall: (tall * view.focal) / b.dist });
  }
  function crown(solid, mid, axis, w, low, high) {
    // the top of a church tower
    if (CUPOLAS.test(country))
      solid.turned(
        mid,
        [[w * 0.5, 0], [w * 0.5, w * 0.35], ...domeProfile(w * 0.56, w * 0.35, w * 0.95), [w * 0.04, w * 1.25]],
        low,
        ['roofLit', 'roofShade'],
      );
    else if (ONIONS.test(country))
      solid.turned(
        mid,
        [
          [w * 0.42, 0],
          [w * 0.42, (high - low) * 0.25],
          ...domeProfile(w * 0.46, (high - low) * 0.25, high - low, { onion: 0.32 }),
        ],
        low,
        ['roofLit', 'roofShade'],
      );
    else
      solid.spire(
        mid,
        axis,
        w * 1.08,
        w * 1.08,
        low,
        LOW_ROOF.test(country) ? low + Math.min(w * 0.55, high - low) : high,
      );
  }

  /** The mapped height of a tower includes its pointed top. */
  function onTop(b) {
    const box = asBox(b.ring, b.area, 0.3);
    if (!box) return;
    const [g] = ground(...box.mid);
    const w = Math.min(box.long, box.wide * 1.25);
    const top = b.high;
    b.high = top * (LOW_ROOF.test(country) ? 0.9 : 0.62);
    const solid = new Solid(view, sun);
    crown(solid, box.mid, [box.ux, box.uy], w, g + b.high, g + top);
    put(b, solid, box.mid, top, 1);
  }

  function church(b, { mid, ux, uy, long }) {
    const size = Math.sqrt(b.area);
    const wide = clamp(b.area / long, 5, 32);
    const w = clamp(0.26 * size, 3.4, 9);
    const end = hash(b.id, 5) < 0.5 ? -1 : 1;
    const [g] = ground(...mid);
    const given = b.known && b.high > 22;
    const total = given ? b.high : clamp(1.1 * size + 9, 15, 50);
    const nave = given ? Math.min(18, b.high * 0.42) : b.known ? Math.min(b.high, 16) : clamp(0.36 * size + 2, 4.5, 14);
    const at = [mid[0] + ux * end * (long / 2 - w * 0.3), mid[1] + uy * end * (long / 2 - w * 0.3)];
    const shaft =
      total * (LOW_ROOF.test(country) ? 0.88 : CUPOLAS.test(country) ? 0.8 : ONIONS.test(country) ? 0.7 : 0.58);
    const solid = new Solid(view, sun).block(at, [ux, uy], w, w, g, g + shaft, null);
    crown(solid, at, [ux, uy], w, g + shaft, g + total);
    Object.assign(b, { high: nave, known: true, pitched: { mid, ux, uy, long, wide } });
    put(b, solid, at, total);
  }

  function mosque(b, { mid, ux, uy, long, wide }) {
    const r = clamp(0.3 * Math.min(long, wide), 3, 15);
    const high = b.known ? Math.min(b.high, 14) : clamp(0.24 * Math.sqrt(b.area) + 3, 5, 12);
    const [g] = ground(...mid);
    const solid = new Solid(view, sun).turned(
      mid,
      [
        [r, high],
        [r, high + r * 0.25],
        ...domeProfile(r, high + r * 0.25, high + r * 1.2),
        [r * 0.04, high + r * 1.45],
      ],
      g,
      ['roofLit', 'roofShade'],
    );
    Object.assign(b, { high, known: true });
    put(b, solid, mid, high + r * 1.4, 2);
    const tall = high + r * 2 + 9;
    const t = clamp(r * 0.13, 0.9, 1.9);
    for (const i of b.area > 700 ? [-1, 1] : [1]) {
      const at = [mid[0] + ux * long * 0.46 * i - uy * wide * 0.44, mid[1] + uy * long * 0.46 * i + ux * wide * 0.44];
      put(
        b,
        new Solid(view, sun).turned(
          at,
          [
            [t * 1.3, 0],
            [t, tall * 0.1],
            [t, tall * 0.66],
            [t * 1.7, tall * 0.67],
            [t * 1.7, tall * 0.7],
            [t * 0.8, tall * 0.7],
            [t * 0.8, tall * 0.84],
            [0, tall],
          ],
          g,
        ),
        at,
        tall,
      );
    }
  }

  function temple(b) {
    const h = clamp(0.8 * Math.sqrt(b.area) + 6, 9, 38);
    const r = h * 0.24;
    const [g] = ground(...b.mid);
    const p = [];
    for (let i = 0; i <= 8; i++) p.push([r * Math.cos((i / 8) ** 1.5 * 1.35), (h * i) / 9]);
    put(
      b,
      new Solid(view, sun).turned(b.mid, [...p, [r * 0.42, h * 0.9], [r * 0.42, h * 0.94], [0, h]], g),
      b.mid,
      h,
      1,
    );
  }

  function pagoda(b) {
    const [g] = ground(...b.mid);
    const size = Math.sqrt(b.area);
    if (STUPAS.test(country)) {
      const h = clamp(0.7 * size + 6, 9, 45);
      const r = h * 0.3;
      put(
        b,
        new Solid(view, sun).turned(
          b.mid,
          [
            [r * 1.15, 0],
            [r * 1.1, h * 0.1],
            [r * 0.95, h * 0.13],
            [r * 0.8, h * 0.26],
            [r * 0.45, h * 0.4],
            [r * 0.24, h * 0.5],
            [r * 0.15, h * 0.7],
            [0, h],
          ],
          g,
          ['roofLit', 'roofShade'],
        ),
        b.mid,
        h,
        1,
      );
      return;
    }
    if (!PAGODAS.test(country) || b.area < 260 || hash(b.id, 6) > 0.3) return;
    const h = clamp(0.5 * size + 16, 22, 46);
    const r = h * 0.15;
    const p = [];
    for (let i = 0; i < 5; i++) {
      const y = h * 0.16 * i;
      const s = 1 - i * 0.09;
      p.push(
        [r * 0.72 * s, y],
        [r * 0.72 * s, y + h * 0.08],
        [r * 1.5 * s, y + h * 0.085],
        [r * 0.7 * s, y + h * 0.15],
      );
    }
    put(
      b,
      new Solid(view, sun).turned(b.mid, [...p, [r * 0.08, h * 0.82], [0, h]], g, ['roofLit', 'roofShade']),
      b.mid,
      h,
      1,
    );
  }
}
