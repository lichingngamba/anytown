import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fold, readPlace, Towns } from '../src/search.js';

const towns = new Towns();
for (const n of [1, 2]) towns.add(await readFile(new URL(`../data/towns-${n}.txt`, import.meta.url), 'utf8'));
const first = text => {
  const t = towns.find(text)[0];
  return t && `${t.name}, ${t.region}, ${t.country}`.replace(', , ', ', ');
};

test('finds the town people mean', () => {
  assert.equal(towns.find('paris')[0].country, 'FR');
  assert.equal(towns.find('london')[0].country, 'GB');
  assert.equal(first('paris, texas'), 'Paris, Texas, US');
  assert.equal(first('paris texas'), 'Paris, Texas, US');
  assert.equal(first('portland, maine'), 'Portland, Maine, US');
  assert.equal(first('birmingham uk')?.slice(-2), 'GB');
  assert.equal(towns.find('innsb')[0].name, 'Innsbruck');
  assert.equal(towns.find('san fran')[0].name, 'San Francisco');
});

test('short names of states, countries and words', () => {
  assert.equal(first('Austin, TX'), 'Austin, Texas, US');
  assert.equal(first('austin tx'), 'Austin, Texas, US');
  assert.equal(first('Washington, D.C.'), 'Washington, District of Columbia, US');
  assert.equal(first('Vancouver, BC'), 'Vancouver, British Columbia, CA');
  assert.equal(first('Vancouver, WA'), 'Vancouver, Washington, US');
  assert.equal(first('Perth, WA'), 'Perth, Western Australia, AU');
  assert.equal(first('Prague, Czech Republic'), 'Prague, Prague, CZ');
  assert.equal(first('Amsterdam, The Netherlands'), 'Amsterdam, North Holland, NL');
  assert.equal(towns.find('Amsterdam, The Netherlands')[0].guess, undefined);
  assert.equal(first('ft worth'), 'Fort Worth, Texas, US');
  assert.equal(first('Sibiu, Sibiu County'), 'Sibiu, Sibiu, RO');
  assert.equal(first('Rochester, New York State'), 'Rochester, New York, US');
  assert.equal(first('Bethlehem, Free State'), 'Bethlehem, Free State, ZA');
  assert.equal(towns.find('St Moritz')[0].name, 'St. Moritz');
  assert.equal(towns.find('Aix en Provence')[0].name, 'Aix-en-Provence');
  assert.equal(towns.find('Kings Lynn')[0].name, "King's Lynn");
});

test('slips of the pen give a guess, and say so', () => {
  for (const [text, name] of [
    ['Insbruck', 'Innsbruck'],
    ['San Fransisco, CA', 'San Francisco'],
    ['Reykavik', 'Reykjavík'],
    ['Cincinatti', 'Cincinnati'],
    ['Grand Canyon National Park', 'Grand Canyon'],
    ['Austin, Texxas', 'Austin'],
  ]) {
    const [t] = towns.find(text);
    assert.deepEqual([t?.name, t?.guess], [name, true], text);
  }
  assert.equal(towns.find('Innsbruck')[0].guess, undefined);
});

test('sights and nicknames', () => {
  for (const [text, name, own] of [
    ['Eiffel Tower', 'Eiffel Tower', undefined],
    ['Mont Blanc', 'Mont Blanc', undefined],
    ['chamonix', 'Chamonix-Mont-Blanc', 'Chamonix'],
    ['eiffelturm', 'Eiffel Tower', 'Eiffelturm'],
    ['Big Ben', 'Big Ben', undefined],
    ['NYC', 'New York City', undefined],
    ['Santorini', 'Firá', 'Santorini'],
    ['bali', 'Denpasar', 'Bali'],
    ['firenze', 'Florence', 'Firenze'],
    ['東京', 'Tokyo', '東京'],
    ['Paris', 'Paris', undefined],
  ]) {
    const [t] = towns.find(text);
    assert.deepEqual([t?.name, t?.own], [name, own], text);
  }
});

test('accents and other alphabets', () => {
  assert.equal(fold('Zürich'), fold('ZURICH'));
  assert.equal(fold('Tromsø'), 'tromso');
  assert.equal(fold('L’Aquila'), "l'aquila");
  for (const [text, name] of [
    ['zurich', 'Zürich'],
    ['münchen', 'Munich'],
    ['東京', 'Tokyo'],
    ['Москва', 'Moscow'],
    ['tromso', 'Tromsø'],
    ['रोम', undefined],
  ])
    if (name) assert.equal(towns.find(text)[0]?.name, name, text);
});

test('famous small places are in the list', () => {
  for (const name of [
    'Hallstatt',
    'Wengen',
    'Geiranger',
    'Flåm',
    'Castle Combe',
    'Ny-Ålesund',
    'Matterhorn',
    'Mount Everest',
    'Machu Picchu',
    'Monument Valley',
    'Uluru',
    'Sedona',
    'Chamonix',
    'Positano',
    'Giethoorn',
    'Colmar',
    'Telluride',
  ])
    assert.ok(towns.find(name).length, name);
});

test('nonsense gives nothing', () => {
  for (const text of ['', '   ', ',', 'qqqqzzzz', '((((', '\\']) assert.deepEqual(towns.find(text), [], text);
});

test('the town a point belongs to', () => {
  assert.equal(towns.nearest({ lat: 47.25, lon: 11.39 }).name, 'Innsbruck');
  assert.equal(towns.nearest({ lat: 48.8566, lon: 2.3522 }).name, 'Paris');
  assert.equal(towns.nearest({ lat: 46.02, lon: 7.75 }).name, 'Zermatt');
  const over = towns.nearest({ lat: -16.8, lon: -179.99 });
  assert.ok(over.kilometres < 100, `across the date line: ${over.name}, ${over.kilometres} km`);
});

test('coordinates and map links', () => {
  for (const text of [
    '47.26, 11.39',
    '47.26 11.39',
    '47.26° N, 11.39° E',
    'https://www.google.com/maps/@47.26,11.39,15z',
    'https://www.openstreetmap.org/#map=15/47.26/11.39',
    'N 47.26 E 11.39',
    '47,26 11,39',
    '47,26; 11,39',
    'geo:47.26,11.39?z=15',
    'https://www.openstreetmap.org/?mlat=47.26&mlon=11.39#map=15/47.1/11.1',
    'https://www.google.com/maps/search/?api=1&query=47.26%2C11.39',
    'https://maps.google.com/?q=47.26,11.39',
    'https://maps.apple.com/?q=Innsbruck&ll=47.26,11.39',
    'https://www.google.com/maps/place/Innsbruck/@47.2,11.3,15z/data=!8m2!3d47.26!4d11.39',
  ])
    assert.deepEqual(readPlace(text), { lat: 47.26, lon: 11.39 }, text);
  assert.deepEqual(readPlace('33.5 S 70.6 W'), { lat: -33.5, lon: -70.6 });
  for (const text of [`46°01'15"N 7°44'57"E`, '46° 01′ 15″ N, 7° 44′ 57″ E', 'N 46° 01.250 E 007° 44.950']) {
    const { lat, lon } = readPlace(text);
    assert.ok(Math.abs(lat - 46.02083) < 1e-4 && Math.abs(lon - 7.74917) < 1e-4, `${text}: ${lat}, ${lon}`);
  }
  assert.equal(readPlace(`33°51'25"S 151°12'55"E`).lat.toFixed(3), '-33.857');
  for (const text of ['Innsbruck', '95, 10', '10, 200', '12', 'Route 66, 12', 'https://maps.app.goo.gl/abc123'])
    assert.equal(readPlace(text), null, text);
});
