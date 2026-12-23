// Runs the engine in the background, so that the page never freezes while a poster is being made.

import { creditLine } from './formats.js';
import { Ground } from './land.js';
import { setLandmarks } from './landmarks.js';
import { setLetters } from './letters.js';
import { ownFile } from './load.js';
import { paint, toSvg } from './paint.js';
import { PALETTES } from './palettes.js';
import { withDensity } from './png.js';
import { compose } from './poster.js';
import { emptyScene, makeScene } from './scene.js';
import { dropWaiting, tileKey, usedBackup, useTilePrefix } from './tiles.js';
import { chooseViews } from './viewpoint.js';

const towns = new Map();
const scenes = new Map(); // finished work, so that changing a colour is instant
let recent; // where the last full scene was, and its tiles: enough to look around a little

/** Runs `make` once per key and keeps the last few results. Failed work is forgotten. */
function once(store, key, most, make) {
  if (!store.has(key)) {
    const p = make();
    store.set(key, p);
    p.catch(() => store.delete(key));
    if (store.size > most) store.delete(store.keys().next().value);
  }
  return store.get(key);
}

const townKey = t => `${t.lat},${t.lon}`;
const findViews = (town, tell) =>
  once(towns, townKey(town), 2, () => chooseViews(town, { count: 4, onProgress: (done, all) => tell({ done, all }) }));

/** What a quick draft is made of: the tiles around the town, and those of the last full scene. */
async function atHand(spot, draft, tell) {
  const town = draft.lat !== undefined && (await findViews(draft, tell)).known;
  if (!town || !recent) return town || recent?.known;
  const ground = new Ground();
  ground.tiles = new Map([...town.ground.tiles, ...recent.known.ground.tiles]);
  const tiles = new Map([...town.tiles, ...recent.known.tiles].map(t => [tileKey(t.z, t.x, t.y), t]));
  const same = recent.lat === spot.lat && recent.lon === spot.lon; // then its land is sharper than that of the town
  return { ground, tiles: [...tiles.values()], zones: same ? recent.known.zones : town.zones };
}

/** ask = { spot, format: { height, room, border }, palette, draft: a town, true, or nothing } */
async function sceneFor({ spot, format, palette, draft, empty, columns }, tell) {
  if (empty) return emptyScene(spot, format);
  const { snowShift } = PALETTES[palette];
  const known = draft && (await atHand(spot, draft, tell));
  const key = JSON.stringify([
    spot,
    format.height,
    format.room,
    snowShift,
    draft && (draft.lat !== undefined ? townKey(draft) : true),
    columns,
  ]);
  return once(scenes, key, 8, async () => {
    const { known: used, ...scene } = await makeScene(spot, {
      height: format.height,
      room: format.room,
      columns,
      snowShift,
      known,
      onProgress: (done, all) => tell({ done, all }),
    });
    if (!known) recent = { lat: spot.lat, lon: spot.lon, known: used }; // not kept with every scene: tiles are large
    return scene;
  });
}

const posterFor = async (ask, tell) => {
  const scene = await sceneFor(ask, tell);
  return [
    compose(scene, {
      ...ask.words,
      credit: ask.words.credit && creditLine(usedBackup()),
      palette: PALETTES[ask.palette],
      sky: ask.sky,
      border: ask.format.border,
      peaks: ask.peaks,
    }),
    scene,
  ];
};

function canvasFor(poster, width) {
  const scale = width / poster.width;
  const canvas = new OffscreenCanvas(width, Math.round(poster.height * scale));
  // Drawn by the processor. Some graphics cards give up on our many small shapes and hand back an empty picture.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.scale(scale, scale);
  return [canvas, ctx];
}

class Blind extends Error {}
let noise;
/** Tor Browser, LibreWolf and some others give web pages only noise when they read their own pictures. */
function blind() {
  if (noise === undefined) {
    const ctx = new OffscreenCanvas(4, 4).getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#1e5a96';
    ctx.fillRect(0, 0, 4, 4);
    const [r, g, b] = ctx.getImageData(1, 1, 1, 1).data;
    noise = Math.abs(r - 30) + Math.abs(g - 90) + Math.abs(b - 150) > 24;
  }
  return noise;
}

/** The whole picture. A browser that cannot draw it, for example because it is too large, does not tell us by itself. */
function draw(poster, width) {
  const [canvas, ctx] = canvasFor(poster, width);
  paint(ctx, poster.items);
  if (!blind() && !ctx.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3])
    throw new Error('The picture stayed empty');
  return canvas;
}

const jobs = {
  async start({ prefix, letters, landmarks }) {
    useTilePrefix(prefix);
    const [a, b] = await Promise.all([letters, landmarks].map(async file => JSON.parse(await ownFile(file))));
    setLetters(a);
    setLandmarks(b);
    return [true];
  },

  /** The best places to stand around a town. */
  async views({ town, fresh }, tell) {
    if (fresh) await dropWaiting();
    return [(await findViews(town, tell)).views];
  },

  /** One finished picture, or with `sheets` every sheet of the poster by itself, for the pop-up animation. */
  async poster(ask, tell) {
    if (ask.fresh) await dropWaiting();
    const [poster, scene] = await posterFor(ask, tell);
    const about = {
      count: scene.count,
      base: Math.round(scene.base),
      far: Math.round(scene.far / 1000),
      peaks: scene.peaks.length,
      sun: scene.sun.side,
    };
    const whole = draw(poster, ask.width).transferToImageBitmap();
    const sheets = [];
    if (ask.sheets)
      for (const s of groups(poster.stages)) {
        const [c, g] = canvasFor(poster, Math.round(ask.width * 0.7));
        g.translate(poster.margin, poster.margin);
        paint(g, s.items);
        sheets.push({ name: s.name, dist: s.dist, image: c.transferToImageBitmap() });
      }
    return [{ about, whole, sheets }, [whole, ...sheets.map(s => s.image)]];
  },

  /** A file to download: a PNG that knows its print size, or an SVG. */
  async file(ask, tell) {
    const [poster] = await posterFor(ask, tell);
    if (ask.type === 'svg')
      return [new Blob([toSvg(poster, `${ask.about}. ${creditLine(usedBackup())}`)], { type: 'image/svg+xml' })];
    if (blind()) throw new Blind('This browser hides pictures from web pages');
    const picture = await draw(poster, ask.width).convertToBlob({ type: 'image/png' });
    return [await withDensity(picture, ask.width / ask.inches)];
  },
};

/** At most ten sheets: neighbouring sheets of land are put together. */
function groups(stages) {
  const land = stages.filter(s => s.name === 'land');
  const size = Math.ceil(land.length / 6);
  const out = stages.filter(s => s.name !== 'land').map(s => ({ ...s }));
  for (let i = 0; i < land.length; i += size) {
    const g = land.slice(i, i + size);
    out.splice(1 + i / size, 0, { name: 'land', dist: g[g.length - 1].dist, items: g.flatMap(s => s.items) });
  }
  return out;
}

let ready; // everything else waits until the letters and landmarks are here
self.onmessage = async ({ data: { id, job, ask } }) => {
  try {
    const work =
      job === 'start' ? (ready = jobs.start(ask)) : ready.then(() => jobs[job](ask, news => postMessage({ id, news })));
    const [answer, move = []] = await work;
    postMessage({ id, answer }, move);
  } catch (e) {
    postMessage({ id, error: e.message, kind: e.constructor.name });
  }
};
