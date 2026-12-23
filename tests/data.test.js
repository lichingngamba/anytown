import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { pageColours } from '../src/controls.js';
import { FORMATS } from '../src/formats.js';
import { distance, viewsFor } from '../src/geo.js';
import { fromLink } from '../src/link.js';
import { PALETTES } from '../src/palettes.js';
import { Towns } from '../src/search.js';
import { SKIES } from '../src/sky.js';

const url = file => new URL(`../${file}`, import.meta.url);
const read = file => readFile(url(file), 'utf8');
const towns = new Towns();
for (const n of [1, 2]) towns.add(await read(`data/towns-${n}.txt`));
const inside = (v, low, high, what) => assert.ok(typeof v === 'number' && v >= low && v <= high, `${what}: ${v}`);
/** All towns with exactly this name in this country; often there are several. */
const named = key => towns.find(key, 500).filter(t => `${t.name},${t.country}` === key);

test('names of towns are fit for a poster', async () => {
  for (const n of [1, 2])
    for (const line of (await read(`data/towns-${n}.txt`)).split('\n').slice(n === 1 ? 1 : 0)) {
      const [name] = line.split('|');
      assert.doesNotMatch(name, /[[\]?_|]|https?:|\(historical\)|\([^)]*$|^\s|\s\s|\s$/, line);
    }
});

test('hand-picked views', async () => {
  const { ideas, views } = JSON.parse(await read('data/views.json'));
  const known = ['from', 'sights', 'lat', 'lon', 'az', 'fov', 'eye', 'reach', 'stretch', 'sun', 'horizon'];
  for (const key of ideas) assert.ok(named(key).length, key);
  for (const [key, list] of Object.entries(views)) {
    assert.ok(list.length && named(key).length, key);
    for (const v of list) {
      const what = `${key}, ${v.from}`;
      for (const k of Object.keys(v)) assert.ok(known.includes(k), `${what}: ${k} would get lost in a link`);
      assert.ok(typeof v.from === 'string' && v.from.length < 40, what);
      inside(v.az, 0, 360, what);
      inside(v.fov, 14, 84, what);
      inside(v.eye, 2, 2500, what);
      inside(v.reach, 500, 12000, what);
      if (v.stretch !== undefined) inside(v.stretch, 0.5, 3, what);
      if (v.sun !== undefined) assert.ok(v.sun === 1 || v.sun === -1, what);
      if (v.horizon !== undefined) inside(v.horizon, 0.45, 0.72, what);
      const far = Math.min(...named(key).map(t => distance(v.lat, v.lon, t.lat, t.lon)));
      inside(far / 1000, 0, 60, `${what}, km from the town`);
      for (const name of v.sights || []) {
        const sight = towns.find(name, 50).find(t => t.name === name && viewsFor(views, t).includes(v));
        assert.ok(sight, `${what}: people who type ${name} do not get here`);
      }
    }
  }
  const viewsIn = text => viewsFor(views, towns.find(text)[0]).length;
  assert.ok(viewsIn('Washington') > 0);
  assert.equal(viewsIn('Washington, Pennsylvania'), 0, 'not the pictures of the capital');
});

test('landmarks', async () => {
  const list = JSON.parse(await read('data/landmarks.json'));
  const names = new Set();
  const tones = ['left', 'right', 'body', 'light', 'dark', 'accent', 'shade', 'window'];
  const place = ([lat, lon], what) => {
    inside(lat, -85, 85, what);
    inside(lon, -180, 180, what);
  };
  for (const l of list) {
    assert.ok(l.name && !names.has(l.name), l.name);
    names.add(l.name);
    inside(l.high, 3, 900, l.name);
    if (l.clear !== undefined) inside(l.clear, 1, 800, l.name);
    assert.ok(l.turned || l.cut || l.bridge, `${l.name} has nothing to draw`);
    if (l.bridge) {
      l.bridge.forEach(p => place(p, l.name));
      inside(l.deck, 1, l.high, l.name);
      inside(l.side, 0, 2000, l.name);
    } else place(l.at, l.name);
    for (const [r, h] of l.turned || []) {
      inside(r, 0, 300, l.name);
      inside(h, -20, l.high + 1, l.name);
    }
    for (const [tone, p] of l.cut || []) {
      assert.ok(tones.includes(tone), `${l.name}: ${tone}`);
      assert.ok(p.length >= 6 && p.length % 2 === 0 && p.every(Number.isFinite), l.name);
      assert.ok(
        p.every((v, i) => i % 2 === 0 || (v >= -60 && v <= l.high + 1)),
        `${l.name} is taller than it says`,
      );
    }
  }
});

test('the page starts with the first example, in its colours', async () => {
  const [first] = JSON.parse(await read('examples/posters.json'));
  assert.ok((await read('index.html')).includes(`'examples/${first.file}'`), first.file);
  const { palette } = fromLink(first.link, { palettes: PALETTES, skies: SKIES, formats: FORMATS });
  const css = await read('style.css');
  for (const [k, v] of Object.entries(pageColours(PALETTES[palette])))
    assert.ok(css.includes(`--${k}: ${v};`), `${k}: ${v}`);
});

test('examples', async () => {
  const list = JSON.parse(await read('examples/posters.json'));
  assert.ok(list.length > 5);
  for (const { name, file, link } of list) {
    assert.ok(name && existsSync(url(`examples/${file}`)), file);
    const l = fromLink(link, { palettes: PALETTES, skies: SKIES, formats: FORMATS });
    assert.ok(l.spot && l.palette && l.sky, link);
  }
});
