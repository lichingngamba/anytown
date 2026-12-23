// Where should you stand? Given a town, this looks for good places around it: the town in the middle
// distance, something worth seeing behind it, water if there is any, and nothing in the way.

import { drop, EARTH, flatten, mapX, mapY, RAD, unflatten } from './geo.js';
import { Ground, tilesInView, zonesAt } from './land.js';
import { snowline } from './layers.js';
import { area2, points } from './mvt.js';
import { emptyLots } from './streets.js';
import { mapTile, tileKey } from './tiles.js';

const ZOOMS = [
  [4500, 12],
  [16000, 10],
  [45000, 8],
  [95000, 7],
  [Infinity, 6],
];
const REACH = 160000;
const FOCAL = 1178;
const COLUMNS = 36;
const WIDE = 46; // judged with a normal lens; the final one is chosen later
const LINE = 394; // units between the horizon and the foreground
const CELL = 50;
const GRID = 160; // water map: 160 x 160 cells of 50 m around the town

/** Distances at which we probe the land, close together nearby. */
const STEPS = [];
for (let d = 80; d < REACH; d *= 1.075) STEPS.push(d);

/** Buildings as [east, north, height, area, known] and a small water map, both around the town. */
function readTown(tiles, lat, lon) {
  const houses = [];
  const water = new Uint8Array(GRID * GRID);
  const o = [0, 0];
  for (const { z, x, y, tile } of tiles) {
    const toMetres = flatten(lat, lon, z);
    for (const f of tile.building?.features || []) {
      if (f.props.hide_3d) continue;
      const h = f.props.render_height ?? 5;
      const k = 1 / tile.building.extent;
      for (const p of points(f)) {
        const a = area2(p);
        if (a <= 0) continue;
        let sx = 0;
        let sy = 0;
        for (let i = 0; i < p.length; i += 2) {
          sx += p[i];
          sy += p[i + 1];
        }
        toMetres(x + ((sx * 2) / p.length) * k, y + ((sy * 2) / p.length) * k, o, 0);
        const m = ((40075016 * Math.cos(lat * RAD)) / 2 ** z) * k;
        houses.push([o[0], o[1], h, (a / 2) * m * m, h !== 5]);
      }
    }
    for (const f of tile.water?.features || []) {
      if (f.type !== 3 || f.props.intermittent === 1 || f.props.brunnel === 'tunnel') continue;
      const k = 1 / tile.water.extent;
      const rings = points(f).map(p => {
        const q = [];
        for (let i = 0; i < p.length; i += 2) {
          toMetres(x + p[i] * k, y + p[i + 1] * k, o, 0);
          q.push(o[0] / CELL + GRID / 2, o[1] / CELL + GRID / 2);
        }
        return q;
      });
      for (let r = 0; r < GRID; r++) {
        const cut = [];
        for (const q of rings)
          for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2)
            if (q[j + 1] > r + 0.5 !== q[i + 1] > r + 0.5)
              cut.push(q[j] + ((r + 0.5 - q[j + 1]) / (q[i + 1] - q[j + 1])) * (q[i] - q[j]));
        cut.sort((a, b) => a - b);
        for (let i = 0; i + 1 < cut.length; i += 2)
          for (let c = Math.max(0, Math.ceil(cut[i] - 0.5)); c < Math.min(GRID, cut[i + 1] - 0.5); c++)
            water[r * GRID + c] = 1;
      }
    }
  }
  for (const s of emptyLots(tiles, lat, lon, 26)) houses.push([s.east, s.north, 6, 110, false]);
  const wet = (e, n) => {
    const c = Math.floor(e / CELL + GRID / 2);
    const r = Math.floor(n / CELL + GRID / 2);
    return c >= 0 && r >= 0 && c < GRID && r < GRID && water[r * GRID + c] === 1;
  };
  return { houses, wet };
}

/**
 * The part of town worth looking at: a skyline of tall buildings, or else the densest streets near the middle.
 * A few apartment blocks at the edge of town are no skyline, so it has to be strong and not far from the middle.
 */
function heart(houses) {
  const skyline = centre(houses, 2000, (h, a, known) =>
    known && h > 28 && h < 850 ? (h - 20) ** 1.4 * Math.min(1, a / 500) : 0,
  );
  if (skyline.best > 8000) return { at: skyline.at, towers: true };
  return { at: centre(houses, 1265, (_, a) => Math.min(a, 600)).at, towers: false };
}

/** The square of 350 m where, with half of the squares around it, `worth(height, area, known)` adds up to the most. */
function centre(houses, near, worth) {
  const size = 350;
  const cells = new Map();
  for (const [e, n, h, a, known] of houses) {
    const v = worth(h, a, known);
    const k = Math.round(e / size) + ',' + Math.round(n / size);
    if (v) cells.set(k, (cells.get(k) || 0) + v);
  }
  let best = 0;
  let at = [0, 0];
  for (const k of cells.keys()) {
    const [i, j] = k.split(',').map(Number);
    let s = 0;
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++) s += (cells.get(`${i + u},${j + v}`) || 0) * (u || v ? 0.5 : 1);
    s *= Math.exp(-(i * i + j * j) * (size / near) ** 2);
    if (s > best) {
      best = s;
      at = [i * size, j * size];
    }
  }
  return { at, best };
}

/** Looks from one spot in one direction and gives marks. */
function judge({ ground, zones, houses, wet }, lat, lon, heartAt, az, back) {
  const a = az * RAD;
  const e0 = heartAt[0] - Math.sin(a) * back;
  const n0 = heartAt[1] - Math.cos(a) * back;
  const [la, lo] = unflatten(lat, lon, e0, n0);
  const [tla, tlo] = unflatten(lat, lon, ...heartAt);
  const here = ground.height(la, lo);
  const there = ground.height(tla, tlo);
  if (here !== here || there !== there) return null;
  const eye = Math.max(32, Math.min(150, there - here + 68 + Math.min(60, back / 60)));
  const up = here + eye;
  const cp = Math.cos(la * RAD);
  const sp = Math.sin(la * RAD);
  const snow = snowline(lat, lon);
  const sky = new Float32Array(COLUMNS).fill(-9);
  const far = new Float32Array(COLUMNS);
  const line = new Float32Array(COLUMNS * STEPS.length);
  let near = 0;
  let wetness = 0;
  let seenRows = 0;
  let white = 0;
  let land = 0;
  for (let c = 0; c < COLUMNS; c++) {
    const t = ((c + 0.5) / COLUMNS - 0.5) * 2 * Math.tan((WIDE / 2) * RAD);
    const b = a + Math.atan(t);
    const straight = Math.cos(b - a);
    const sb = Math.sin(b);
    const cb = Math.cos(b);
    let top = -9;
    let close = -9;
    for (let i = 0; i < STEPS.length; i++) {
      const d = STEPS[i];
      const r = d / EARTH;
      const s = sp * Math.cos(r) + cp * Math.sin(r) * cb;
      const z = zones.find(q => d < q[0])[1];
      const X = mapX(lo + Math.atan2(sb * Math.sin(r) * cp, Math.cos(r) - sp * s) / RAD, z) * 512;
      const Y = mapY(Math.asin(s) / RAD, z) * 512;
      const h = ground.at(z, Math.floor(X), Math.floor(Y));
      if (h !== h) continue;
      const y = (h - up - drop(d)) / (d * straight);
      if (y > top) {
        const from = Math.max(top, -LINE / FOCAL);
        const rows = Math.max(0, y - from);
        if (d > 150 && d < 4500 && rows > 0) {
          seenRows += rows;
          if (wet(e0 + sb * d, n0 + cb * d)) wetness += rows;
        }
        if (d > 3000) {
          land += rows;
          if (h > snow) white += rows;
        }
        top = y;
        far[c] = d;
      }
      if (d < 520) close = Math.max(close, y);
      line[c * STEPS.length + i] = top;
    }
    sky[c] = top;
    near += Math.max(0, Math.min(1, (close * FOCAL + 120) / 160));
  }
  let mean = 0;
  let high = 0;
  let away = 0;
  for (let c = 0; c < COLUMNS; c++) {
    const s = Math.min(480, Math.max(0, sky[c] * FOCAL));
    mean += s / COLUMNS;
    high = Math.max(high, s);
    if (far[c] > 3500) away += 1 / COLUMNS;
  }
  let bumps = 0;
  for (let c = 2; c < COLUMNS; c++) bumps += Math.abs(sky[c] - sky[c - 2]) * FOCAL;
  bumps = Math.min(1, bumps / 420);

  // The town itself: how much of the picture its walls fill, and how its towers stand out.
  const sa = Math.sin(a);
  const ca = Math.cos(a);
  const tops = [];
  let walls = 0;
  let wall = 0;
  for (const [e, n, h, area, known] of houses) {
    const de = e - e0;
    const dn = n - n0;
    const depth = de * sa + dn * ca;
    if (depth < 60) continue;
    const t = (de * ca - dn * sa) / depth;
    if (Math.abs(t) > 0.4) continue;
    const d = Math.hypot(de, dn);
    const k = FOCAL / d;
    const c = Math.max(0, Math.min(COLUMNS - 1, Math.floor((t / (2 * Math.tan((WIDE / 2) * RAD)) + 0.5) * COLUMNS)));
    const i = Math.min(STEPS.length - 1, Math.max(0, Math.floor(Math.log(d / 80) / Math.log(1.075))));
    const top = (there + h - up) / depth;
    if (top < line[c * STEPS.length + i] - 0.004) continue; // behind a hill
    const tall = h * k;
    const w = Math.sqrt(area) * k;
    walls += Math.min(tall, 60) * Math.min(w, 60);
    if (tall * w > 9000) wall += Math.min(1, (tall * w) / 32000); // one building that fills the view
    if (known && h > 26 && h < 850) {
      tops.push(Math.min(300, tall) * Math.min(1, w / 9));
      if (tall > 330 || (d < 450 && tall > 130)) wall += Math.min(1, w / 120);
    }
  }
  tops.sort((x, y) => y - x);
  let towers = 0;
  tops.slice(0, 24).forEach((v, i) => {
    towers += v / 300 / (1 + i * 0.35);
  });
  const town_ = Math.min(1, walls / 70000);
  const water = seenRows ? wetness / seenRows : 0;
  const blocked = near / COLUMNS;
  const snowy = land ? white / land : 0;
  const mountains = Math.min(1, mean / 210) * (0.35 + 0.65 * away) + 0.35 * bumps * Math.min(1, high / 120);
  const marks = {
    mountains: 1.5 * mountains,
    snow: 0.5 * snowy,
    town: 1.1 * town_,
    towers: 1.1 * Math.min(1.6, towers),
    water: 0.75 * Math.sin(Math.PI * Math.min(0.75, water)),
    blocked: -2.2 * blocked,
    wall: -1.2 * Math.min(1.5, wall),
    wetFeet: wet(e0, n0) ? -0.12 : 0,
  };
  return {
    score: Object.values(marks).reduce((x, y) => x + y, 0),
    marks,
    lat: la,
    lon: lo,
    az,
    back,
    eye,
    high,
    mean,
    towers,
    water,
    here,
    there,
  };
}

/** From the marks to a finished viewpoint: how wide to look and how far to draw buildings. */
function frame(v, country) {
  // Zoom in until the skyline fills a good part of the sky, but keep the town recognisable.
  const want = 330;
  const tall = Math.max(v.high, v.towers > 0.25 ? 90 : 0, 45);
  const fov = Math.max(
    v.towers > 0.5 ? 30 : 34,
    Math.min(62, (2 * Math.atan((Math.tan((WIDE / 2) * RAD) * tall) / want)) / RAD),
  );
  return {
    lat: +v.lat.toFixed(5),
    lon: +v.lon.toFixed(5),
    az: Math.round(v.az),
    fov: Math.round(fov),
    eye: Math.round(v.eye),
    reach: Math.round(Math.min(7500, v.back + 3200)),
    country,
    marks: v.marks,
    score: v.score,
    back: v.back,
  };
}

/**
 * @param {object} town  { lat, lon, country, people, exact, spots }: with `exact` the very spot is in the middle of the
 *   picture; `spots` are hand-picked places to stand, for which the pieces of the map are loaded, too
 * @returns {Promise<{views: Array, known: object}>} good viewpoints, the best one first, each looking in a
 *   clearly different direction, and everything loaded on the way: enough for a quick first draft
 */
export async function chooseViews(
  { lat, lon, country = '', people = 0, exact, spots = [] },
  { count = 4, onProgress } = {},
) {
  const round = { lat, lon, az: 0, fov: 360 };
  const ground = new Ground();
  const zones = zonesAt(ZOOMS, lat);
  const near = tilesInView(round, [[Infinity, 14]], 1900, { all: true, margin: 0 });
  // Hand-picked places are often farther out. Their own pieces of the map are for the small pictures of them.
  const have = new Set(near.map(t => tileKey(...t)));
  const more = [];
  for (const t of spots.flatMap(s => tilesInView(s, [[Infinity, 14]], s.reach ?? 6000, { margin: 0 })))
    if (!have.has(tileKey(...t))) {
      have.add(tileKey(...t));
      more.push(t);
    }
  const heights = tilesInView(round, zones, REACH, { all: true });
  let done = 0;
  const tick = () => onProgress?.(++done, near.length + more.length + heights.length);
  const load = list =>
    Promise.all(
      list.map(async ([z, x, y]) => {
        const tile = await mapTile(z, x, y);
        tick();
        return { z, x, y, tile };
      }),
    );
  const [tiles, farther] = await Promise.all([load(near), load(more), ground.load(heights, tick)]);
  const town = { ground, zones, ...readTown(tiles, lat, lon) };
  const { at, towers } = exact ? { at: [0, 0] } : heart(town.houses);
  const backs = towers ? [1300, 1900, 2600, 3400] : people > 200000 ? [1100, 1700, 2500] : [750, 1150, 1700, 2500];
  const all = [];
  for (let az = 0; az < 360; az += 15)
    for (const back of backs) {
      const v = judge(town, lat, lon, at, az, back);
      if (v) all.push(v);
    }
  all.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const v of all) {
    if (picked.length === count) break;
    if (picked.every(p => Math.abs(((((v.az - p.az) % 360) + 540) % 360) - 180) >= 45)) picked.push(v);
  }
  return { views: picked.map(v => frame(v, country)), known: { ground, tiles: [...tiles, ...farther], zones } };
}
