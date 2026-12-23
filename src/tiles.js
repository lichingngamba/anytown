// Fetches the free map and height tiles, politely: few requests at a time, each tile once.

import { readTile } from './mvt.js';
import { readWebp } from './webp.js';

const HEIGHTS = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp';
const HEIGHTS_BACKUP = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const MAP = 'https://tiles.openfreemap.org/planet';
const AT_ONCE = { 'tiles.openfreemap.org': 4, 'tiles.mapterhorn.com': 8, 's3.amazonaws.com': 4 };
// The parts of a map tile we use, and what we want to know about each thing in them.
const LAYERS = {
  water: ['class', 'intermittent', 'brunnel'],
  landcover: ['class', 'subclass'],
  building: ['render_height', 'render_min_height', 'hide_3d'],
  transportation: ['class', 'brunnel'],
  poi: ['class', 'subclass'],
  mountain_peak: ['name', 'name:latin', 'ele', 'rank', 'class'],
};
const KEEP = { heights: 100, maps: 50 }; // tiles held in memory; a height tile takes 1 MB
/** Seconds to wait for a sign of life. Heights have a backup, so there we wait less. */
export const PATIENCE = { 'tiles.mapterhorn.com': 10, others: 20 };

export const TILE = 512; // height samples along one side of a tile
let prefix = '';
let headers;
let own = {};
/** The development server can stand in for the real hosts. */
export const useTilePrefix = p => {
  prefix = p || '';
};
/** Outside a browser, map services want to know which program is asking. */
export const useAgent = name => {
  headers = { 'User-Agent': name };
};
/** Your own data instead: { heightTile(z, x, y), mapTile(z, x, y) }, each giving a promise of what the functions below return. */
export const useSource = source => {
  own = source;
};

export class Unavailable extends Error {}
export class Dropped extends Error {} // nobody is waiting for this tile any more

const lanes = {};
function inLane(host, job) {
  const l = (lanes[host] ||= { busy: 0, queue: [] });
  return new Promise((ok, no) => {
    const run = async () => {
      l.busy++;
      try {
        ok(await job());
      } catch (e) {
        no(e);
      } finally {
        l.busy--;
        l.queue.shift()?.run();
      }
    };
    l.busy < (AT_ONCE[host] || 4) ? run() : l.queue.push({ run, drop: () => no(new Dropped('no longer needed')) });
  });
}

/** Forgets all tiles that are still waiting in line, for example because the reader chose another town. */
export async function dropWaiting() {
  for (const l of Object.values(lanes)) for (const { drop } of l.queue.splice(0)) drop();
  await new Promise(done => setTimeout(done)); // until they are out of the store, or the next picture would get the cancelled ones
}

const heard = {}; // when each host last sent us something
const resting = {}; // hosts in trouble, and until when we leave them alone

/** Reads a whole answer. A slow line is fine, but not a host that sends nothing at all for a while. */
async function load(host, url) {
  const stop = new AbortController();
  const patience = 1000 * (PATIENCE[host] || PATIENCE.others);
  const asked = Date.now();
  const clock = setInterval(() => {
    if (Date.now() - Math.max(asked, heard[host] || 0) > patience) stop.abort();
  }, patience / 10);
  try {
    const r = await fetch(url, { headers, signal: stop.signal });
    const parts = [];
    heard[host] = Date.now();
    for (const reader = r.body?.getReader(); reader; ) {
      const { done, value } = await reader.read();
      if (done) break;
      heard[host] = Date.now();
      parts.push(value);
    }
    return { r, bytes: new Uint8Array(await new Blob(parts).arrayBuffer()) };
  } finally {
    clearInterval(clock);
  }
}

/** Bytes of a file, or null when the server says there is nothing there (open sea, for example). */
async function get(url) {
  const { host } = new URL(url);
  const at = prefix ? url.replace('https://', prefix) : url;
  const lost = () => new Unavailable(`${host} could not be reached`);
  return inLane(host, async () => {
    for (let attempt = 1; ; attempt++) {
      if (resting[host] > Date.now()) throw lost();
      let enough = attempt === 3;
      let rest = 3; // seconds without questions after the last attempt, so that the tiles still in line give up, too
      try {
        const { r, bytes } = await load(host, at);
        // Amazon answers 403 when a file does not exist. From anybody else it means that we are not welcome.
        if (r.status === 404 || r.status === 204 || (r.status === 403 && host === 's3.amazonaws.com')) return null;
        if (r.ok) return bytes;
        rest = Math.min(300, +r.headers.get('retry-after') || 60);
        enough ||= r.status === 403 || r.status === 429; // asking again would make it worse
      } catch (e) {
        if (e.name === 'AbortError') {
          if (PATIENCE[host]) [enough, rest] = [true, 60];
          else enough ||= attempt === 2;
        }
      }
      if (enough) {
        resting[host] = Date.now() + rest * 1000;
        throw lost();
      }
      await new Promise(done => setTimeout(done, 400 * attempt));
    }
  });
}

const fill = (t, z, x, y) => t.replace('{z}', z).replace('{x}', x).replace('{y}', y);
export const tileKey = (z, x, y) => z * 2 ** 44 + x * 2 ** 22 + y;

function remember(store, key, most, make) {
  if (store.has(key)) {
    const p = store.get(key);
    store.delete(key);
    store.set(key, p);
    return p;
  }
  const p = make();
  store.set(key, p);
  p.catch(() => store.delete(key)); // a failed tile may be tried again later
  if (store.size > most) store.delete(store.keys().next().value);
  return p;
}

/** Eight-bit RGB or RGBA PNG, used only for the backup height source. */
async function readPng(b) {
  const view = new DataView(b.buffer, b.byteOffset);
  const parts = [];
  let p = 8;
  let w = 0;
  let h = 0;
  let kind = 0;
  while (p < b.length) {
    const n = view.getUint32(p);
    const name = String.fromCharCode(...b.subarray(p + 4, p + 8));
    if (name === 'IHDR') {
      w = view.getUint32(p + 8);
      h = view.getUint32(p + 12);
      kind = b[p + 17];
    } else if (name === 'IDAT') parts.push(b.subarray(p + 8, p + 8 + n));
    p += 12 + n;
  }
  const raw = new Uint8Array(
    await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(),
  );
  const size = kind === 6 ? 4 : 3;
  const row = w * size;
  const out = new Uint8Array(h * row);
  for (let y = 0, q = 0; y < h; y++) {
    const how = raw[q++];
    for (let x = 0; x < row; x++) {
      const i = y * row + x;
      const a = x >= size ? out[i - size] : 0;
      const u = y ? out[i - row] : 0;
      const c = y && x >= size ? out[i - row - size] : 0;
      let g = 0;
      if (how === 1) g = a;
      else if (how === 2) g = u;
      else if (how === 3) g = (a + u) >> 1;
      else if (how === 4) {
        const e = a + u - c;
        const pa = Math.abs(e - a);
        const pu = Math.abs(e - u);
        const pc = Math.abs(e - c);
        g = pa <= pu && pa <= pc ? a : pu <= pc ? u : c;
      }
      out[i] = raw[q++] + g;
    }
  }
  return { w, h, size, out };
}

let backup = false;
/** Did any heights come from the backup? Then its sources must be named on the poster, too. */
export const usedBackup = () => backup;

const heightStore = new Map();
const mapStore = new Map();

/** 512 x 512 heights in metres for one tile, or null where there is only sea. */
export function heightTile(z, x, y) {
  if (own.heightTile) return own.heightTile(z, x, y);
  return remember(heightStore, tileKey(z, x, y), KEEP.heights, async () => {
    const h = new Float32Array(TILE * TILE);
    let pixels;
    try {
      const b = await get(fill(HEIGHTS, z, x, y));
      if (!b) return null;
      ({ pixels } = readWebp(b)); // a tile that we cannot read counts as missing, too
    } catch (e) {
      if (e instanceof Dropped) throw e;
      const p = await get(fill(HEIGHTS_BACKUP, z, x, y));
      if (!p) return null;
      const g = await readPng(p).catch(() => {
        throw new Unavailable('s3.amazonaws.com sent something that is not a height tile');
      });
      backup = true;
      for (let i = 0; i < h.length; i++) {
        const k = (((i >> 9) >> 1) * g.w + ((i & 511) >> 1)) * g.size;
        h[i] = g.out[k] * 256 + g.out[k + 1] + g.out[k + 2] / 256 - 32768;
      }
      return h;
    }
    for (let i = 0; i < h.length; i++) {
      const c = pixels[i];
      h[i] = ((c >> 16) & 255) * 256 + ((c >> 8) & 255) + (c & 255) / 256 - 32768;
    }
    return h;
  });
}

let template;
/** The parts of a map tile we draw: water, buildings, land cover and peaks. */
export function mapTile(z, x, y) {
  if (own.mapTile) return own.mapTile(z, x, y);
  return remember(mapStore, tileKey(z, x, y), KEEP.maps, async () => {
    template ||= get(MAP).then(b => readable(() => JSON.parse(new TextDecoder().decode(b)).tiles[0]));
    let t;
    try {
      t = await template;
    } catch (e) {
      template = null;
      throw e;
    }
    const b = await get(fill(t, z, x, y));
    return b?.length ? readable(() => readTile(b, LAYERS)) : {};
  });
}

/** Filters in schools and hotels like to answer with a page of their own instead of a map. */
function readable(read) {
  try {
    return read();
  } catch {
    throw new Unavailable('tiles.openfreemap.org sent something that is not a map');
  }
}
