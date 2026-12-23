// The choices and sliders next to the poster: built once, then kept in step with what is on the poster.

import { mix } from './colour.js';
import { FORMATS } from './formats.js';
import { windName } from './geo.js';
import { PALETTES } from './palettes.js';
import { SKIES } from './sky.js';

const $ = id => document.getElementById(id);

// The sliders for zoom and height feel even when each step multiplies the value.
const FOV = [84, 14]; // degrees, from wide to close
const EYE = [2, 2500]; // metres, from low to high
export const zoomToFov = t => FOV[0] * (FOV[1] / FOV[0]) ** (t / 100);
const fovToZoom = f => (100 * Math.log(f / FOV[0])) / Math.log(FOV[1] / FOV[0]);
export const sliderToEye = t => EYE[0] * (EYE[1] / EYE[0]) ** (t / 100);
const eyeToSlider = e => (100 * Math.log(e / EYE[0])) / Math.log(EYE[1] / EYE[0]);

/** Long words are never broken. The longest may stick out a little on both sides. */
export const unbroken = text => text.replace(/\S{10,}/g, w => `<b${w.length > 10 ? ' class="long"' : ''}>${w}</b>`);

/** One choice in a row: a hidden radio button, a small picture, and its name. */
export function choice(group, value, label, face) {
  const l = document.createElement('label');
  l.innerHTML = `<input type="radio" name="${group}" value="${value}"><span class="face">${face}</span>${label ? `<span>${label}</span>` : ''}`;
  return l;
}
const bands = (colours, size = 100) =>
  colours.map((c, i) => `<rect y="${(i * size) / 6}" width="100" height="${size / 6 + 1}" fill="${c}"/>`).join('');

/** A small picture of a sky style in the colours of the poster. */
function skyFace(style, p) {
  const sun = `<circle cx="58" cy="52" r="15" fill="${p.sun}"/>`;
  const soft = `<linearGradient id="soft-${style}" x2="0" y2="1">${p.sky.map((c, i) => `<stop offset="${i * 20}%" stop-color="${c}"/>`).join('')}</linearGradient><rect width="100" height="100" fill="url(#soft-${style})"/>`;
  const art = {
    bands: bands(p.sky) + sun,
    glow: soft + `<circle cx="58" cy="52" r="24" fill="${p.sun}" opacity=".3"/>` + sun,
    rings:
      `<rect width="100" height="100" fill="${p.sky[0]}"/>` +
      p.sky
        .slice(1)
        .map((c, i) => `<circle cx="58" cy="52" r="${78 - i * 14}" fill="${c}"/>`)
        .join('') +
      sun,
    rays:
      soft +
      `<path fill="${p.sky[5]}" opacity=".4" d="${Array.from({ length: 12 }, (_, k) => {
        const a = (k / 12) * 6.283;
        const b = a + 0.26;
        return `M58 52L${58 + 120 * Math.cos(a)} ${52 + 120 * Math.sin(a)}L${58 + 120 * Math.cos(b)} ${52 + 120 * Math.sin(b)}z`;
      }).join('')}"/>` +
      sun,
    clouds:
      bands(p.sky) +
      sun +
      `<path fill="${mix(p.sky[3], p.sun, 0.7)}" d="M6 82a10 10 0 0 1 14-12a14 14 0 0 1 26 2a9 9 0 0 1 10 10zM40 34a8 8 0 0 1 11-10a11 11 0 0 1 21 2a7 7 0 0 1 8 8z"/>`,
  };
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${art[style]}</svg>`;
}

export function buildControls() {
  $('palettes').append(
    ...Object.entries(PALETTES).map(([id, p]) =>
      choice(
        'palette',
        id,
        p.name,
        `<svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true">${bands(p.sky, 72)}<path d="M0 74L22 52L40 68L66 44L100 72V100H0z" fill="${p.land[1]}"/><path d="M0 88Q50 72 100 88V100H0z" fill="${p.front[1]}"/></svg>`,
      ),
    ),
  );
  $('skies').append(...Object.entries(SKIES).map(([id, name]) => choice('sky', id, name, '')));
  $('formats').append(...Object.entries(FORMATS).map(([id, f]) => choice('format', id, '', f.name)));
}

/** The colours of the page, taken from the poster. style.css has the ones of the first poster. */
export const pageColours = p => ({
  ink: p.front[1],
  paper: p.paper,
  wall: mix(p.paper, p.haze, 0.62),
  deep: p.front[0],
  line: `${p.front[1]}33`,
});

/** Makes every control show what is on the poster, and dresses the page in its colours. */
export function syncControls(state) {
  const p = PALETTES[state.palette];
  const { spot, words: w } = state;
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(pageColours(p))) root.setProperty(`--${k}`, v);
  for (const [name, value] of [
    ['palette', state.palette],
    ['sky', state.sky],
    ['format', state.format],
  ]) {
    const i = document.querySelector(`input[name=${name}][value="${value}"]`);
    if (i) i.checked = true;
  }
  if ($('skies').dataset.for !== state.palette) {
    $('skies').dataset.for = state.palette;
    document.querySelectorAll('#skies input').forEach(i => {
      i.nextElementSibling.innerHTML = skyFace(i.value, p);
    });
  }
  if ($('print').dataset.for !== state.format) {
    $('print').dataset.for = state.format;
    $('print').replaceChildren(
      ...FORMATS[state.format].sizes.map(
        (s, i) =>
          new Option(
            s.name,
            i,
            i === (state.format === 'poster' || state.format === 'paper' ? 1 : 0),
            i === (state.format === 'poster' || state.format === 'paper' ? 1 : 0),
          ),
      ),
    );
  }
  $('frame').style.setProperty('--shape', FORMATS[state.format].ratio);
  for (const id of ['title', 'caption']) if (document.activeElement !== $(id)) $(id).value = w[id];
  $('where').checked = w.where;
  $('peaks').checked = state.peaks;
  if (spot?.eye) {
    const show = (id, value, text) => {
      if (document.activeElement !== $(id) || !$(id).matches(':active')) $(id).value = value;
      document.querySelector(`output[for=${id}]`).textContent = text;
      $(id).setAttribute('aria-valuetext', text);
    };
    show('az', ((spot.az % 360) + 360) % 360, windName(spot.az));
    show('zoom', fovToZoom(spot.fov), `${Math.round(spot.fov)}° wide`);
    show('eye', eyeToSlider(spot.eye), `${Math.round(spot.eye).toLocaleString('en')} m`);
    show(
      'stretch',
      spot.stretch || 1,
      (spot.stretch || 1) === 1 ? 'as they are' : `${+(+spot.stretch).toFixed(2)} times as tall`,
    );
  }
  document.title = (w.title ? w.title + ' – ' : '') + 'Anytown';
}
