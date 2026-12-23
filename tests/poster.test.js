import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chance } from '../src/chance.js';
import { creditLine, FORMATS, layout } from '../src/formats.js';
import { travel } from '../src/geo.js';
import { setLetters, write } from '../src/letters.js';
import { toSvg } from '../src/paint.js';
import { PALETTES } from '../src/palettes.js';
import { plant, treesFor } from '../src/plants.js';
import { capitals, compose } from '../src/poster.js';
import { emptyScene, makeScene } from '../src/scene.js';
import { SKIES } from '../src/sky.js';
import { box, cone, makeWorld } from './world.js';

setLetters(JSON.parse(await readFile(new URL('../data/letters.json', import.meta.url), 'utf8')));
const lat = 46;
const lon = 8;
const top = travel(lat, lon, 5, 9000);
const things = [
  { layer: 'water', props: {}, ...at(20, 2400), ring: box(1500, 1200) },
  { layer: 'landcover', props: { class: 'wood' }, ...at(-14, 1500), ring: box(900, 900) },
  { layer: 'mountain_peak', props: { name: 'Big Cone', ele: 1500, class: 'peak' }, lat: top[0], lon: top[1] },
];
for (let i = 0; i < 40; i++)
  things.push({
    layer: 'building',
    props: { render_height: 6 + (i % 7) * 5 },
    ...at(-10 + (i % 8) * 2.4, 700 + i * 30),
    ring: box(12, 16),
  });
function at(turn, d) {
  const [la, lo] = travel(lat, lon, turn, d);
  return { lat: la, lon: lo };
}
makeWorld({ land: cone(...top, 1200, 5000, 300), things });

const scenes = {};
for (const format of Object.keys(FORMATS)) {
  const l = layout(format, { title: 'Test' });
  scenes[format] = await makeScene(
    { lat, lon, az: 0, fov: 40, eye: 80, reach: 5000 },
    { height: l.height, room: l.room, columns: 260 },
  );
}
const sound = (svg, what) => {
  assert.ok(!/NaN|undefined|Infinity|null|\[object/.test(svg), what);
  assert.match(svg, /^<svg [^>]+>\n<title>/);
  assert.ok(svg.endsWith('</svg>\n'));
};

test('every colour set, sky and size gives a sound drawing', () => {
  for (const [name, palette] of Object.entries(PALETTES))
    for (const sky of Object.keys(SKIES))
      for (const format of Object.keys(FORMATS)) {
        if (name !== 'dusk' && format !== 'poster' && sky !== 'bands') continue; // enough combinations
        const poster = compose(scenes[format], {
          palette,
          sky,
          title: 'Šibenik & Søn',
          caption: 'Test · Land',
          details: '46° N',
          credit: creditLine(),
          border: FORMATS[format].border,
          peaks: true,
        });
        assert.ok(Math.abs(poster.width / poster.height - FORMATS[format].ratio) < 1e-9);
        sound(toSvg(poster, 'A <b> & "c"'), `${name}, ${sky}, ${format}`);
      }
});

test('colour sets are complete', () => {
  const parts = p =>
    JSON.stringify(
      Object.entries(p)
        .filter(([k]) => k !== 'snowShift')
        .map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v])
        .sort(),
    );
  const first = parts(PALETTES.dusk);
  for (const [id, p] of Object.entries(PALETTES)) {
    assert.equal(parts(p), first, id);
    for (const c of Object.values(p).flat())
      if (typeof c === 'string' && c !== p.name) assert.match(c, /^#[0-9a-f]{6}$/i, `${id}: ${c}`);
  }
});

test('the scene has everything in it', () => {
  const { count, peaks, layers, things: seen } = scenes.poster;
  assert.equal(count.mapped, 40);
  assert.ok(count.drawn > 20 && count.drawn <= 40, `${count.drawn} drawn`);
  assert.deepEqual(
    peaks.map(p => p.name),
    ['Big Cone'],
  );
  assert.ok(layers.some(l => l.water?.length));
  assert.ok(seen.some(t => t.parts[0].tone === 'treeDark'));
  assert.ok(
    seen.every((t, i) => !i || seen[i - 1].dist <= t.dist),
    'sorted from near to far',
  );
});

test('the poster without a map', () => {
  const l = layout('poster', { title: 'Soon' });
  sound(toSvg(compose(emptyScene({ lat, lon }, l), { palette: PALETTES.night, title: 'Soon' }), ''), 'empty');
});

test('walls can be told from the ground', () => {
  const rgb = c => [1, 3, 5].map(i => Number.parseInt(c.slice(i, i + 2), 16));
  for (const [id, { wall, land }] of Object.entries(PALETTES)) {
    const [a, b] = [rgb(wall[1]), rgb(land[1])];
    assert.ok(Math.hypot(...a.map((v, i) => v - b[i])) > 35, `${id}: wall ${wall[1]}, ground ${land[1]}`);
  }
});

test('letters', () => {
  const wide = (t, more) => write(t, { font: 'title', x: 0, y: 0, size: 100, fill: '#000', ...more });
  // Pasted text brings no-break spaces, tabs and odd hyphens. They must not cost us the letters of the poster.
  assert.deepEqual(wide('Saint\u2011Malo\u00a0by\tthe sea'), wide('Saint-Malo by the sea'));
  assert.ok(wide('INNSBRUCK').width > wide('INN').width);
  assert.ok(wide('LLANFAIRPWLLGWYNGYLL', { maxWidth: 850 }).width <= 850.001);
  assert.equal(wide('ŁÓDŹ').items[0].type, 'path');
  assert.equal(wide('東京').items[0].type, 'text');
  assert.ok(wide('HAʻIKŪ, AL-`ULA').items.every(i => i.type === 'path'));
  assert.equal(wide('').items.length, 0);
});

test('plants', () => {
  for (const kind of ['fir', 'round', 'cypress', 'palm', 'umbrella', 'acacia', 'cactus', 'shrub', 'rock'])
    for (const fine of [true, false]) {
      const { dark, light } = plant(kind, 100, 200, 50, chance(3), 1, fine);
      assert.ok(dark.length && light.length, kind);
      for (const r of [...dark, ...light]) {
        assert.ok(r.length >= 6 && r.length % 2 === 0 && r.every(Number.isFinite), kind);
        const area = r.reduce(
          (sum, v, i) => (i % 2 ? sum : sum + v * r[(i + 3) % r.length] - r[(i + 2) % r.length] * r[i + 1]),
          0,
        );
        assert.ok(area > -1e-6, `${kind}: shapes that run the other way round would leave holes`);
      }
    }
  const first = (...a) => treesFor(...a)[0];
  assert.equal(first(27.99, 86.83, 5600, 'NP'), 'rock');
  assert.equal(first(36.98, -110.11, 1700, 'US'), 'shrub');
  assert.equal(first(33.45, -112.07, 330, 'US'), 'cactus');
  assert.equal(first(33.75, -84.39, 300, 'US'), 'round');
  assert.equal(first(34.05, -118.24, 90, 'US'), 'palm');
  assert.equal(first(43.77, 11.25, 50, 'IT'), 'cypress');
  assert.equal(first(-3.3, 37.3, 900, 'TZ'), 'acacia');
  assert.equal(first(46.02, 7.75, 1620, 'CH'), 'fir');
  assert.equal(first(24.82, 93.94, 780, 'IN'), 'round');
  assert.equal(first(64.42, -173.23, 20, 'RU'), 'shrub', 'tundra in Chukotka');
  assert.equal(first(63.75, -68.52, 20, 'CA'), 'shrub', 'tundra on Baffin Island');
  assert.equal(first(69.65, 18.96, 10, 'NO'), 'fir', 'but woods around Tromsø');
  assert.equal(first(39.74, -104.99, 1600, 'US'), 'round', 'no fir forest in Denver');
  assert.equal(first(35.69, 51.39, 1200, 'IR'), 'round', 'nor in Tehran');
  assert.equal(first(40.95, -4.12, 1000, 'ES'), 'cypress');
});

test('capital letters suit the language of the name', () => {
  assert.equal(capitals('İzmir', 'TR'), 'İZMİR');
  assert.equal(capitals('Diyarbakır · Türkiye', 'TR'), 'DİYARBAKIR · TÜRKİYE');
  assert.equal(capitals('Cappadocia', 'TR'), 'CAPPADOCIA', 'an English name');
  assert.equal(capitals('Virginia City', 'US'), 'VIRGINIA CITY');
  assert.equal(capitals('Αθήνα', 'GR'), 'ΑΘΗΝΑ');
  assert.equal(capitals('Großglockner', 'AT'), 'GROSSGLOCKNER');
});

test('the sky is painted down to the sea, even from a high mountain', () => {
  for (const sky of Object.keys(SKIES)) {
    const { stages } = compose(scenes.poster, { palette: PALETTES.dusk, sky });
    const rows = stages[0].items.flatMap(i => (i.rings || []).flatMap(r => r.filter((_, k) => k % 2)));
    assert.ok(Math.max(...rows) >= scenes.poster.view.height, sky);
  }
});

test('invisible characters do not break the SVG', () => {
  const poster = compose(scenes.poster, { palette: PALETTES.dusk, title: 'Inns\u000bbruck', caption: 'a\u0001b' });
  const svg = toSvg(poster, 'Inns\u000bbruck');
  sound(svg, 'control characters');
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these must not be in the file
  assert.doesNotMatch(svg, /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/);
});
