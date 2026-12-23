// Small geography helpers. Angles are in degrees, distances in metres.

export const RAD = Math.PI / 180;
export const EARTH = 6371008.8;
const AIR_BEND = 0.13; // air bends light a little, so we see slightly past the true horizon
export const EARTH_SEEN = EARTH / (1 - AIR_BEND);

/** How far something `d` metres away has sunk below a flat Earth. */
export const drop = d => (d * d) / (2 * EARTH_SEEN);

/** Signed difference between two bearings, from -180 to 180. */
export const turn = a => (((a % 360) + 540) % 360) - 180;

/** Where you end up after walking `d` metres from a point. */
export function travel(lat, lon, bearing, d) {
  const p = lat * RAD;
  const a = bearing * RAD;
  const r = d / EARTH;
  const s = Math.sin(p) * Math.cos(r) + Math.cos(p) * Math.sin(r) * Math.cos(a);
  const l = Math.atan2(Math.sin(a) * Math.sin(r) * Math.cos(p), Math.cos(r) - Math.sin(p) * s);
  return [Math.asin(s) / RAD, turn(lon + l / RAD)];
}

export function distance(lat1, lon1, lat2, lon2) {
  const a =
    Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The hand-picked places to stand for a town or a famous sight. They must be near it, because many towns share a name. */
export const viewsFor = (views, { name, country, lat, lon }) =>
  [
    ...(views[`${name},${country}`] || []),
    ...Object.values(views).flatMap(list => list.filter(v => v.sights?.includes(name))),
  ].filter(v => distance(v.lat, v.lon, lat, lon) < 60000);

export function bearing(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * RAD;
  const p2 = lat2 * RAD;
  const dl = (lon2 - lon1) * RAD;
  return (
    (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) /
      RAD +
      360) %
    360
  );
}

/** Position on the square web map, in tiles at zoom `z`. */
export const mapX = (lon, z) => ((lon + 180) / 360) * 2 ** z;
export function mapY(lat, z) {
  const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * RAD);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z;
}

/** Width of one tile in metres. */
export const tileMetres = (lat, z) => (2 * Math.PI * EARTH * Math.cos(lat * RAD)) / 2 ** z;

/**
 * Turns map positions near an anchor into metres east and north of it.
 * Correct to well under a metre within 10 km (second-order azimuthal projection).
 */
export function flatten(lat0, lon0, z) {
  const X0 = mapX(lon0, z);
  const Y0 = mapY(lat0, z);
  const n = 2 ** z;
  const m = tileMetres(lat0, z);
  const k = Math.tan(lat0 * RAD) / EARTH;
  return (X, Y, out, i) => {
    let dx = X - X0;
    if (dx > n / 2) dx -= n;
    else if (dx < -n / 2) dx += n; // across the date line
    const u = dx * m;
    const v = (Y0 - Y) * m;
    out[i] = u * (1 - v * k);
    out[i + 1] = v * (1 - (v * k) / 2) + (u * u * k) / 2;
  };
}

/** Metres east and north of an anchor back to latitude and longitude. */
export function unflatten(lat0, lon0, x, y) {
  const d = Math.hypot(x, y);
  return d ? travel(lat0, lon0, Math.atan2(x, y) / RAD, d) : [lat0, lon0];
}

const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const windName = az => WINDS[Math.round((((az % 360) + 360) % 360) / 45) % 8];

/** Reads a value off a table of [x, y] rows, with straight lines between them. */
export function readOff(table, x) {
  let i = 1;
  while (i < table.length - 1 && table[i][0] < x) i++;
  const [x0, y0] = table[i - 1];
  const [x1, y1] = table[i];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}
