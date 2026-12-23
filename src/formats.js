// Sizes people print posters in, and the small texts at the bottom.

import { windName } from './geo.js';
import { MARGIN, unitFor, WIDTH } from './view.js';

const inches = (name, w) => ({ name, inches: w, pixels: Math.round(w * 300) }); // 300 dots per inch
const pixels = (name, w) => ({ name, inches: w / 300, pixels: w });

export const FORMATS = {
  poster: {
    name: 'Poster 2:3',
    ratio: 2 / 3,
    border: true,
    sizes: [inches('8 × 12 in', 8), inches('12 × 18 in', 12), inches('20 × 30 in', 20), inches('24 × 36 in', 24)],
  },
  paper: {
    name: 'A4 to A1',
    ratio: 210 / 297,
    border: true,
    sizes: [inches('A4', 8.268), inches('A3', 11.693), inches('A2', 16.535), inches('A1', 23.386)],
  },
  frame: {
    name: '3:4',
    ratio: 3 / 4,
    border: true,
    sizes: [inches('9 × 12 in', 9), inches('12 × 16 in', 12), inches('18 × 24 in', 18)],
  },
  square: {
    name: 'Square',
    ratio: 1,
    border: true,
    sizes: [pixels('2160 × 2160', 2160), inches('12 × 12 in', 12), inches('20 × 20 in', 20)],
  },
  phone: { name: 'Phone', ratio: 9 / 19.5, border: false, sizes: [pixels('1440 × 3120', 1440)] },
  screen: {
    name: 'Computer',
    ratio: 16 / 9,
    border: false,
    sizes: [pixels('3840 × 2160', 3840), pixels('2560 × 1440', 2560), pixels('1920 × 1080', 1920)],
  },
};

/** The licences of the maps ask for this line, with the addresses written out, on every print. */
export const creditLine = (backup = false) =>
  [
    'Map data © OpenStreetMap contributors, openstreetmap.org/copyright',
    '© OpenMapTiles.org',
    `Heights: mapterhorn.com/attribution${backup ? ', registry.opendata.aws/terrain-tiles' : ''}`,
    'Made with Anytown',
  ].join(' · ');

/** Picture height and title space in drawing units, for a format and the words on it. */
export function layout(format, { title, caption, where }) {
  const f = FORMATS[format];
  const m = f.border ? MARGIN : 0;
  const height = (WIDTH + 2 * m) / f.ratio - 2 * m;
  const unit = unitFor(height);
  return {
    height,
    border: f.border,
    room: Math.round((title ? 255 : caption || where ? 120 : 70) * unit + (f.border ? 0 : 17 * unit)),
  };
}

const degrees = (v, plus, minus) => `${Math.abs(v).toFixed(4)}° ${v < 0 ? minus : plus}`;
/** "47.2512° N  11.3901° E · looking north-east" */
export const whereLine = ({ lat, lon, az }) =>
  `${degrees(lat, 'N', 'S')}  ${degrees(lon, 'E', 'W')} · looking ${windName(az)}`;

/** The words for a town. Who typed "Firenze" or "東京" wants to read that on the poster. */
export const wordsFor = town =>
  town.own
    ? { title: town.own, caption: [...new Set([town.name, town.countryName])].join(' · ') }
    : { title: town.name || '', caption: belowLine(town) };

/** The default line below the title: region and country. */
export function belowLine({ name, region, countryName }) {
  const same = region && (region === name || region.startsWith(name + ' ') || region === countryName);
  return [same ? '' : region, countryName].filter(Boolean).join(' · ');
}
