import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { belowLine, creditLine, FORMATS, layout, whereLine } from '../src/formats.js';
import { fromLink, toLink } from '../src/link.js';
import { PALETTES } from '../src/palettes.js';
import { SKIES } from '../src/sky.js';

const known = { palettes: PALETTES, skies: SKIES, formats: FORMATS };
const state = {
  town: { lat: 47.2682, lon: 11.3933, country: 'AT', name: 'Innsbruck & Umgebung' },
  spot: {
    lat: 47.25119,
    lon: 11.39012,
    az: 21.5,
    fov: 34,
    eye: 62,
    stretch: 1.25,
    reach: 4900,
    sun: -1,
    horizon: 0.61,
  },
  words: { title: 'Innsbruck & Umgebung', caption: 'Tirol · Österreich', where: false },
  palette: 'winter',
  sky: 'rays',
  format: 'phone',
  peaks: true,
};

test('a link holds the whole poster', () => {
  const back = fromLink(toLink(state), known);
  assert.deepEqual(back.spot, { ...state.spot, country: 'AT' });
  assert.deepEqual(back.words, state.words);
  assert.deepEqual(back.town, state.town);
  for (const k of ['palette', 'sky', 'format', 'peaks']) assert.equal(back[k], state[k], k);
});

test('broken links do no harm', () => {
  for (const hash of ['', '#', '#at=', '#at=99,500', '#at=NaN,NaN', '#at=<script>,1', '#town=1,2', '#%E0%A4%A'])
    assert.equal(fromLink(hash, known).spot, undefined, hash);
  const odd = fromLink(
    '#at=10,20&look=9999&wide=-3&up=1e9&tall=x&far=0&colours=__proto__&sky=constructor&format=toString&title=' +
      'x'.repeat(500),
    known,
  );
  assert.deepEqual(odd.spot, { lat: 10, lon: 20, country: '', az: 0, fov: 38, eye: 60, stretch: 1, reach: 6000 });
  assert.equal(odd.words.title.length, 60);
  assert.deepEqual([odd.palette, odd.sky, odd.format], [undefined, undefined, undefined]);
  assert.equal(fromLink('#find=Lhasa', known).find, 'Lhasa');
});

test('every format has room for the words', () => {
  for (const format of Object.keys(FORMATS)) {
    const all = layout(format, { title: 'A', caption: 'b', where: true });
    const none = layout(format, { title: '', caption: '', where: false });
    assert.equal(all.height, none.height);
    assert.ok(all.room > none.room && all.room < all.height / 3, format);
    const m = all.border ? 46 : 0;
    assert.ok(Math.abs((1000 + 2 * m) / (all.height + 2 * m) - FORMATS[format].ratio) < 1e-9, format);
  }
});

test('the credit line has the addresses that must be on a print', () => {
  for (const backup of [false, true])
    for (const address of ['openstreetmap.org/copyright', 'OpenMapTiles.org', 'mapterhorn.com/attribution'])
      assert.ok(creditLine(backup).includes(address), address);
  assert.ok(creditLine(true).includes('registry.opendata.aws/terrain-tiles'));
});

test('the command line takes places in the south and west', () => {
  const tool = fileURLToPath(new URL('../bin/anytown.js', import.meta.url));
  const run = (...args) => execFileSync(process.execPath, [tool, ...args], { encoding: 'utf8', stdio: 'pipe' });
  assert.match(run('-33.86, 151.21', '--look', '-41', '--help'), /travel poster/);
  assert.throws(() => run('Sydney', '--colurs', 'dusk'), /Unknown option/);
});

test('the lines below the title', () => {
  assert.equal(belowLine({ name: 'Innsbruck', region: 'Tyrol', countryName: 'Austria' }), 'Tyrol · Austria');
  assert.equal(belowLine({ name: 'Paris', region: 'Paris', countryName: 'France' }), 'France');
  assert.equal(belowLine({ name: 'Singapore', region: '', countryName: 'Singapore' }), 'Singapore');
  assert.equal(whereLine({ lat: -33.5, lon: -70.25, az: 91 }), '33.5000° S  70.2500° W · looking east');
});
