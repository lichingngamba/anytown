#!/usr/bin/env node
// Makes a poster from the command line.

import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { creditLine, FORMATS, layout, whereLine, wordsFor } from '../src/formats.js';
import { viewsFor, windName } from '../src/geo.js';
import { setLandmarks } from '../src/landmarks.js';
import { setLetters } from '../src/letters.js';
import { toSvg } from '../src/paint.js';
import { PALETTES } from '../src/palettes.js';
import { compose } from '../src/poster.js';
import { makeScene } from '../src/scene.js';
import { readPlace, Towns } from '../src/search.js';
import { SKIES } from '../src/sky.js';
import { Unavailable, useAgent, usedBackup } from '../src/tiles.js';
import { chooseViews } from '../src/viewpoint.js';

const HELP = `Draws a travel poster of any town on Earth and saves it as an SVG file.

  anytown "Innsbruck"
  anytown "Portland, Maine" --colours coast --sky clouds
  anytown "46.02, 7.75" --look 225 --title "The Matterhorn" --peaks

  --out FILE        where to save it (default: the title)
  --colours NAME    ${Object.keys(PALETTES).join(', ')}
  --sky NAME        ${Object.keys(SKIES).join(', ')}
  --format NAME     ${Object.keys(FORMATS).join(', ')}
  --view 1..4       the program finds several places to stand; take another one
  --look DEGREES    direction: 0 north, 90 east, 180 south, 270 west. Then you stand exactly at the town or coordinates
  --wide DEGREES    how wide you look (default: what suits the view, or 38 with --look)
  --up METRES       height above the ground (default: what suits the view, or 60 with --look)
  --title TEXT      --below TEXT      the words on the poster
  --peaks           name the mountains`;

const fail = text => {
  console.error(text);
  process.exit(1);
};
const read = file => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8');
const progress = ({ done, all }) => {
  if (process.stderr.isTTY) process.stderr.write(`\rReading the map: ${done} of ${all} pieces   `);
};

process.on('uncaughtException', e => {
  if (process.stderr.isTTY) process.stderr.write('\n');
  fail(e instanceof Unavailable ? `${e.message}. Are you online? If so, please try again in a minute.` : e.stack);
});

let options;
let words;
try {
  const text = { type: 'string' };
  ({ values: options, positionals: words } = parseArgs({
    args: process.argv.slice(2).map(a => (/^-\d/.test(a) ? ` ${a}` : a)), // "-33.86, 151.21" is a place, not an option
    allowPositionals: true,
    options: {
      out: text,
      colours: text,
      sky: text,
      format: text,
      view: text,
      look: text,
      wide: text,
      up: text,
      title: text,
      below: text,
      peaks: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  }));
} catch (e) {
  fail(`${e.message}\n\n${HELP}`);
}
if (options.help || !words.length) {
  console.log(HELP);
  process.exit(options.help ? 0 : 1);
}

const pick = (name, list, standard) =>
  options[name] === undefined
    ? standard
    : Object.hasOwn(list, options[name])
      ? options[name]
      : fail(`--${name} can be: ${Object.keys(list).join(', ')}`);
const number = (name, low, high, standard) => {
  if (options[name] === undefined) return standard;
  const v = Number(options[name]);
  return v >= low && v <= high ? v : fail(`--${name} must be a number from ${low} to ${high}`);
};
const palette = pick('colours', PALETTES, 'dusk');
const sky = pick('sky', SKIES, 'bands');
const format = pick('format', FORMATS, 'poster');

useAgent('anytown/1.0 (command line poster maker)');
const [letters, landmarks, handPicked, ...lists] = await Promise.all(
  ['letters.json', 'landmarks.json', 'views.json', 'towns-1.txt', 'towns-2.txt'].map(read),
);
setLetters(JSON.parse(letters));
setLandmarks(JSON.parse(landmarks));
const towns = new Towns();
lists.forEach(l => towns.add(l));

const asked = words.join(' ');
const point = readPlace(asked);
const near = point && towns.nearest(point);
const town = point
  ? { ...(near.kilometres < 100 && near), ...point, exact: true, name: near.kilometres < 25 ? near.name : '' }
  : towns.find(asked)[0];
if (!town) fail(`There is no town called "${asked}" in the list. Try coordinates, for example "47.26, 11.39".`);

let spot;
if (options.look !== undefined)
  spot = {
    lat: town.lat,
    lon: town.lon,
    az: number('look', -360, 360),
    fov: number('wide', 14, 84, 38),
    eye: number('up', 2, 2500, 60),
  };
else {
  const n = number('view', 1, 4, 1) - 1;
  const known = point ? [] : viewsFor(JSON.parse(handPicked).views, town);
  const views = known[n] ? known : [...known, ...(await chooseViews(town, { count: 4, onProgress: progress })).views];
  spot = { ...views[Math.min(n, views.length - 1)] };
  if (options.wide) spot.fov = number('wide', 14, 84);
  if (options.up) spot.eye = number('up', 2, 2500);
}
spot.country = town.country;

const usual = wordsFor(town);
const title = options.title ?? usual.title;
const caption = options.below ?? usual.caption;
const { height, room, border } = layout(format, { title, caption, where: true });
const scene = await makeScene(spot, { height, room, snowShift: PALETTES[palette].snowShift, onProgress: progress });
const poster = compose(scene, {
  palette: PALETTES[palette],
  sky,
  border,
  title,
  caption,
  details: whereLine(spot),
  credit: creditLine(usedBackup()),
  peaks: options.peaks,
});
const file =
  options.out ||
  `${(title || 'poster')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')}.svg`;
const svg = toSvg(poster, `${title}. ${whereLine(spot)}. ${creditLine(usedBackup())}`);
await writeFile(file, svg);
if (process.stderr.isTTY) process.stderr.write('\r' + ' '.repeat(50) + '\r');
console.log(
  `${file} (${Math.round(svg.length / 1024)} KB): ${title || 'your place'}, looking ${windName(spot.az)} from ${Math.round(spot.eye)} m above the ground`,
);
if (scene.count.sketched > scene.count.mapped * 0.5)
  console.log(
    `The map has streets here but only ${scene.count.mapped} buildings in this view, so ${scene.count.sketched} houses are sketched.`,
  );
