// From "stand here, look there" to everything the poster needs to draw.

import { drawBridges } from './bridges.js';
import { drawBuildings, readBuildings } from './buildings.js';
import { hash } from './chance.js';
import { Cover } from './cover.js';
import { drawFront } from './front.js';
import { drop, EARTH, mapX, mapY, RAD } from './geo.js';
import { Ground, HEIGHT_ZOOMS, project, tilesInView, walk, zonesAt } from './land.js';
import { drawLandmarks, findLandmarks, onBridge, replacedBy } from './landmarks.js';
import { cutLayers } from './layers.js';
import { findPeaks } from './peaks.js';
import { treesFor } from './plants.js';
import { raiseSteeples } from './steeples.js';
import { sketchHouses } from './streets.js';
import { mapTile, tileKey, usedBackup } from './tiles.js';
import { finer } from './trace.js';
import { makeRays, makeView, unitFor, WIDTH } from './view.js';
import { addReflections, levelWater, ripples } from './water.js';
import { plantWoods } from './woods.js';

export const REACH = 170000;
const POSTER = 1546; // height of the usual poster
const FAR_MAPS = [
  [14000, 12],
  [50000, 10],
  [Infinity, 8],
]; // map detail beyond the buildings
const GABLES = /^(NL|BE|LU|DE|DK|SE|NO|FI|EE|LV|LT|PL|CZ|SK|AT|CH|LI|GB|IE)$/; // tall houses with pitched roofs
const NO_HOUSES = ['water', 'wood', 'park', 'ice']; // we never invent a house there
const FLAT_ROOFS =
  /^(EG|LY|TN|DZ|MA|MR|SN|ML|NE|TD|SD|SA|AE|QA|KW|BH|OM|YE|IQ|IR|SY|JO|LB|IL|PS|AF|PK|IN|BD|MX|PE|BO|MT|CY|GR)$/;

/**
 * @param {object} spot  { lat, lon, az, fov, eye, country?, reach?, stretch?, sun?, horizon?, trees? }
 *   az = direction you look, fov = how wide you look on a tall poster, eye = metres above the ground,
 *   reach = how far away buildings are drawn, stretch = how much taller than real,
 *   horizon = where the horizon sits, as a share of the picture from the top (chosen for you if left out)
 * @param {object} [o]
 * @param {number} o.height   of the picture; it is always 1000 wide
 * @param {number} o.room     space for the title at the bottom
 * @param {number} o.columns  how finely the land is measured; below 400 it is a rough picture that is there quickly
 * @param {object} o.known    { ground, tiles, zones }: draw a quick draft from these instead of downloading
 */
export async function makeScene(
  spot,
  { height = POSTER, columns = 1000, room, snowShift = 0, known, onProgress } = {},
) {
  const { lat, lon, az, eye = 60, stretch = 1, reach = 6000, country = '' } = spot;
  const unit = unitFor(height);
  const fov = Math.min(Math.max(84, spot.fov), (2 * Math.atan(Math.tan((spot.fov * RAD) / 2) / unit)) / RAD);
  const look = { lat, lon, az, fov, width: WIDTH };
  const zones = known?.zones || zonesAt(HEIGHT_ZOOMS, lat);
  let done = 0;
  let all = 0;
  const tick = () => onProgress?.(++done, all);

  // 1. The land, and the map nearby.
  const heights = known ? [] : tilesInView(look, zones, REACH);
  const near = tilesInView(look, [[Infinity, 14]], reach, { margin: 0 });
  const load = list =>
    Promise.all(
      list.map(async ([z, x, y]) => {
        const tile = await mapTile(z, x, y);
        tick();
        return { z, x, y, tile };
      }),
    );
  const ground = known?.ground || new Ground();
  all = heights.length + (known ? 0 : near.length);
  const [nearTiles] = await Promise.all([
    known ? known.tiles.filter(t => near.some(([z, x, y]) => t.z === z && t.x === x && t.y === y)) : load(near),
    ground.load(heights, tick),
  ]);

  const base = ground.height(lat, lon) || 0;
  const up = base + eye;
  let view = makeView({ ...look, up, horizon: 0, height, stretch });
  const rough = columns < 400;
  const rays = makeRays(view, { columns, reach: REACH, fine: rough ? 0.5 : 1 });
  const land = walk(view, rays, ground, zones);
  const marks = findLandmarks(view, reach);
  const replaced = replacedBy(marks);
  const mapped = readBuildings(nearTiles, view, reach).filter(b => !replaced(b.mid));
  const sketched = sketchHouses(nearTiles, view, Math.min(reach, 5500)).filter(b => !replaced(b.mid));
  const buildings = [...mapped, ...sketched];

  // 2. How far does the view rise above the horizon? That decides where the horizon sits.
  let rise = 0;
  for (let c = 0; c < columns; c += 3)
    for (let i = 1; i < rays.n; i++)
      rise = Math.max(
        rise,
        (view.focal * stretch * (land[c * rays.n + i] - up - drop(rays.dist[i]))) / (rays.dist[i] * rays.straight[c]),
      );
  const column = x => Math.max(0, Math.min(columns - 1, Math.floor((x * columns) / WIDTH)));
  const sampleAt = (s, d) => column(view.x(s, d)) * rays.n + rays.at(Math.hypot(s, d));
  const inFrame = ({ mid: [s, d], bridge }) => d > 100 && (bridge || Math.abs(s) * view.focal < (d * WIDTH) / 2);
  for (const { mid, high, dist } of [...buildings.filter(b => b.known), ...marks.filter(inFrame)])
    rise = Math.max(rise, (view.focal * stretch * (land[sampleAt(...mid)] + high - up)) / dist);
  const line = height - (room ?? 255 * unit);
  const usual = (height, rise) => Math.max(0.5 * height, Math.min(0.655 * height, 0.3 * height + rise));
  // A wide picture shows as much land below the horizon as the poster of the same view does.
  const wide = line - (POSTER - 255 - usual(POSTER, rise / unit)) * unit;
  const horizon = spot.horizon ? spot.horizon * height : Math.min(usual(height, rise), wide);
  view = makeView({ ...look, up, horizon, height, stretch });
  let seen = project(view, rays, land);

  // 3. Beyond the buildings a coarser map is enough, and only where ground is really in sight.
  const need = new Map();
  const p = lat * RAD;
  let farthest = 0;
  for (let c = 0; c < columns; c += 4)
    for (let i = 1, k = c * rays.n + 1; i < rays.n; i++, k++) {
      if (seen.row[k] >= seen.hidden[k] || seen.row[k] > 0.9 * height) continue;
      const d = rays.dist[i];
      farthest = Math.max(farthest, d);
      if (d < reach || known) continue;
      const z = FAR_MAPS.find(f => d < f[0])[1];
      const n = 2 ** z;
      const a = az * RAD + rays.angle[c];
      const r = d / EARTH;
      const s = Math.sin(p) * Math.cos(r) + Math.cos(p) * Math.sin(r) * Math.cos(a);
      const x =
        ((Math.floor(
          mapX(lon + Math.atan2(Math.sin(a) * Math.sin(r) * Math.cos(p), Math.cos(r) - Math.sin(p) * s) / RAD, z),
        ) %
          n) +
          n) %
        n;
      const y = Math.floor(mapY(Math.asin(s) / RAD, z));
      if (y >= 0 && y < n) need.set(tileKey(z, x, y), [z, x, y]);
    }
  all += need.size;
  const farTiles = await load([...need.values()]);

  // 4. What covers the ground: water, woods, fields.
  const cover = new Cover(view, rays);
  for (const { z, x, y, tile } of nearTiles) cover.addTile(tile, z, x, y, 0, reach);
  for (const { z, x, y, tile } of farTiles) {
    const i = FAR_MAPS.findIndex(f => f[1] === z);
    cover.addTile(tile, z, x, y, Math.max(reach, i ? FAR_MAPS[i - 1][0] : 0), FAR_MAPS[i][0]);
  }
  if (cover.kinds.water) {
    levelWater(rays, land, cover.kinds.water, cover.kinds.sea, usedBackup());
    seen = project(view, rays, land);
  }

  // 5. Cut the land into sheets, stand up the buildings, plant the trees.
  const side = spot.sun ?? (hash(lat * 1e4, lon * 1e4) < 0.5 ? -1 : 1);
  const luck = hash(lat * 7e3, lon * 9e3);
  const seed = (hash(lat * 1e5, lon * 1e5) * 2 ** 31) | 0;
  const sun = {
    side,
    x: WIDTH * (0.5 + (0.14 + 0.12 * luck) * side),
    y: Math.max(0.125 * height, horizon - rise - (0.11 + 0.05 * luck) * height),
    r: (84 + 22 * hash(lon * 5e3, lat * 3e3)) * unit,
  };
  const halo = marks.find(
    m => m.halo && m.mid[1] > 100 && Math.abs(view.x(...m.mid) - WIDTH * (0.5 + 0.2 * side)) < 180,
  );
  if (halo) {
    // the sun stands right behind this one
    sun.x = view.x(...halo.mid);
    sun.y = view.y(land[sampleAt(...halo.mid)] + halo.high, halo.mid[1], halo.dist) - 0.2 * sun.r;
  }
  const { layers } = cutLayers(view, rays, land, seen, cover, { bottom: line, sun, snowShift });
  const wet = cover.kinds.water;
  const groundAt = (s, d) => {
    const k = sampleAt(s, d);
    return [land[k], seen.hidden[k]];
  };
  const built = b => !b.sketched || !NO_HOUSES.some(k => cover.kinds[k]?.[sampleAt(...b.mid)] > 60);
  const kinds = spot.trees || treesFor(lat, lon, base, country);
  const trees = kinds.filter(k => k !== 'rock');
  const steeples = raiseSteeples(mapped, nearTiles, view, { country, ground: groundAt, sun, skip: replaced });
  const bridges = wet
    ? drawBridges(nearTiles, view, reach, {
        sun,
        skip: onBridge(marks),
        sample: (s, d) => {
          const k = sampleAt(s, d);
          return { land: land[k], wet: wet[k] > 127 };
        },
      })
    : [];
  const standing = buildings.filter(built);
  const houses = drawBuildings(standing, view, {
    ground: groundAt,
    sun,
    limit: rough ? 5000 : 26000,
    pitched: !FLAT_ROOFS.test(country),
    gables: GABLES.test(country),
  });
  const woods = plantWoods(view, rays, land, seen, cover, {
    kinds: trees.length ? trees : ['fir'],
    sun,
    seed,
    bottom: line,
    town: buildings.length > 200,
    skip: replaced,
  });
  /**
   * Cuts off what a hill in front hides. The recorded heights are not exact, and a famous building without its
   * steps looks odd, so a few metres at its foot do not count. Nor does the rock it stands on (`room`).
   */
  const behindHills = thing => {
    const i = rays.at(thing.dist - Math.max(40, thing.room || 0));
    const edge = x => seen.hidden[column(x) * rays.n + i];
    const corners = thing.parts.flatMap(p => p.rings.flat());
    const [xs, ys] = [0, 1].map(odd => corners.filter((_, k) => k % 2 === odd));
    const foot = thing.foot ?? Math.max(...ys);
    const metre = (view.focal * stretch) / thing.dist;
    const slack = Math.min((thing.foot === undefined ? 4 : 20) * metre, (foot - Math.min(...ys)) / 2);
    if (foot - edge((Math.min(...xs) + Math.max(...xs)) / 2) <= slack) return [thing];
    const parts = thing.parts
      .map(({ tone, rings }) => ({
        tone,
        rings: rings
          .filter(r => r.some((v, k) => k % 2 && v < edge(r[k - 1])))
          .map(r => finer(r, 3).map((v, k, all) => (k % 2 ? Math.min(v, edge(all[k - 1])) : v))),
      }))
      .filter(p => p.rings.length);
    return parts.length ? [{ ...thing, parts }] : [];
  };
  const things = [
    ...houses,
    ...steeples,
    ...[...bridges, ...drawLandmarks(marks, view, { ground: groundAt, sun })].flatMap(behindHills),
    ...woods,
  ].sort((a, b) => a.dist - b.dist);
  addReflections(view, rays, layers, things, land, wet);
  for (const l of layers) if (l.water?.length) l.ripples = ripples(l.water, sun, seed, unit);

  return {
    view,
    unit,
    country,
    layers,
    things,
    sun,
    seed,
    base,
    up,
    rise,
    far: farthest,
    known: { ground, tiles: nearTiles, zones },
    front: drawFront({ height, line, kinds, seed, sun, unit }),
    peaks: findPeaks(view, rays, seen, [...nearTiles, ...farTiles]),
    count: {
      heights: heights.length,
      near: near.length,
      far: need.size,
      mapped: mapped.length,
      sketched: standing.filter(b => b.sketched).length,
      drawn: houses.length,
      steeples: steeples.length,
      bridges: bridges.length,
    },
  };
}

/** A poster without land: something to look at while the map is on its way. */
export function emptyScene(spot, { height = POSTER, room } = {}) {
  const unit = unitFor(height);
  const { lat, lon } = spot;
  const seed = (hash(lat * 1e5, lon * 1e5) * 2 ** 31) | 0;
  const side = spot.sun ?? 1;
  const line = height - (room ?? 255 * unit);
  const horizon = 0.6 * height;
  const sun = { side, x: WIDTH * (0.5 + 0.2 * side), y: 0.3 * height, r: 92 * unit };
  return {
    view: makeView({ lat, lon, az: spot.az || 0, fov: spot.fov || 40, up: 0, horizon, height }),
    unit,
    country: spot.country,
    layers: [],
    things: [],
    peaks: [],
    sun,
    seed,
    base: 0,
    up: 0,
    rise: 0,
    far: 40000,
    count: {},
    front: drawFront({ height, line, kinds: spot.trees || treesFor(lat, lon, 0, spot.country), seed, sun, unit }),
  };
}
