// Puts the poster together: sky, land, buildings, trees, title. The result is a list of shapes for paint.js.

import { lightness, mix } from './colour.js';
import { write } from './letters.js';
import { drawSky } from './sky.js';
import { MARGIN, PAST, WIDTH } from './view.js';

const TONES = {
  wallShade: p => p.wall[0],
  wallMid: p => p.wall[1],
  wallLit: p => p.wall[2],
  roofFlat: p => p.roof[0],
  roofShade: p => p.roof[1],
  roofLit: p => p.roof[2],
  roofLitB: p => mix(p.roof[2], p.sun, 0.14),
  treeDark: p => p.tree[0],
  treeLight: p => p.tree[1],
  windowA: p => p.window,
  windowB: p => p.window,
  windowC: p => p.window,
};
const WINDOWS = { windowA: 0.14, windowB: 0.26, windowC: 0.42 };

/** How much the air has washed out something at distance `d`, from 0 to about 0.85. */
export function hazeAt(far) {
  const D = Math.max(6000, Math.min(45000, far * 0.45));
  return d => 0.84 * (1 - Math.exp(-((d / D) ** 0.8)));
}

/** Capital letters as the language of a name wants them: İZMİR, but not PARİS, and ΑΘΗΝΑ without the accent. */
export function capitals(text, country) {
  const turkish = country === 'TR' && /[ıİğĞşŞçÇöÖüÜ]/.test(text);
  return text.toLocaleUpperCase(/\p{Script=Greek}/u.test(text) ? 'el' : turkish ? 'tr' : 'en');
}

const rect = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1];
const shape = (rings, fill, more) => ({ type: 'shape', rings, fill, ...more });
const see = (hex, alpha) =>
  hex +
  Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0');

/**
 * @param {object} scene  from makeScene()
 * @param {object} o      { palette, sky, title, caption, details, credit, border, peaks, mist }
 * @returns {{width, height, items, stages, margin}} `stages` are the same shapes, sheet by sheet from the back to the front
 */
export function compose(
  scene,
  {
    palette: p,
    sky = 'bands',
    title = '',
    caption = '',
    details = '',
    credit = '',
    border = true,
    peaks = false,
    mist = 0.3,
  },
) {
  const { view, layers, things, front, sun, unit } = scene;
  const H = view.height;
  const stages = [];
  const haze = hazeAt(scene.far);
  const step = d => Math.round(haze(d) * 16) / 16;
  const tint = (c, d) => mix(c, p.haze, step(d));

  stages.push({
    name: 'sky',
    dist: Infinity,
    items: drawSky(sky, p, {
      horizon: view.horizon,
      end: H,
      sun,
      clear: view.horizon - scene.rise,
      seed: scene.seed,
      unit,
    }),
  });

  let next = things.length - 1; // things are sorted from near to far
  const addThings = (items, until) => {
    for (; next >= 0 && things[next].dist >= until; next--)
      for (const { tone, rings } of things[next].parts) {
        const share = WINDOWS[tone];
        const colour = TONES[tone](p);
        const { dist } = things[next];
        if (share) {
          if (share <= p.lights + 0.09) items.push(shape(rings, mix(colour, p.haze, step(dist) * 0.5)));
        } else items.push(shape(rings, tint(colour, dist), { stroke: tint(colour, dist), width: 0.3 }));
      }
  };

  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    const d = l.dist;
    const down = [WIDTH + PAST, H + PAST, -PAST, H + PAST];
    const sheet = [...l.edge, ...down];
    const inside = [];
    const items = [shape([[...l.base, ...down]], tint(p.land[1], d))];
    const add = (rings, fill, alpha) => {
      if (rings?.length) inside.push(shape(rings, fill, { alpha }));
    };
    add(l.lit, tint(p.land[2], d));
    add(l.shade, tint(p.land[0], d));
    add(l.field, tint(p.field, d), 0.5);
    add(l.grass, tint(p.grass, d), 0.55);
    add(l.sand, tint(p.sand, d), 0.7);
    add(l.wood, tint(p.wood, d), 0.55);
    add(l.snow, tint(p.snow[0], d * 0.6));
    add(l.snowLit, tint(p.snow[1], d * 0.45));
    if (l.water?.length) inside.push(drawWater(l, d));
    if (mist) {
      let y0 = Infinity;
      for (let k = 1; k < l.edge.length; k += 2) y0 = Math.min(y0, l.edge[k]);
      const nearer = layers[i - 1]?.edge;
      const y1 = nearer ? nearer.reduce((sum, v, k) => (k % 2 ? sum + v : sum), 0) / (nearer.length / 2) : H;
      const m = mist * Math.min(1, haze(d) * 2.2);
      if (y1 > y0 + 4 && m > 0.03)
        inside.push(
          shape([rect(-PAST, y0, WIDTH + PAST, H)], {
            from: [0, y0],
            to: [0, y1],
            stops: [
              [0, see(p.haze, 0)],
              [1, see(p.haze, m)],
            ],
          }),
        );
    }
    if (inside.length) items.push({ type: 'group', clip: [sheet], items: inside });
    addThings(items, i ? l.near : 0);
    stages.push({ name: 'land', dist: d, items });
  }

  /** Water with everything that is mirrored in it. The mirror image fades towards the viewer. */
  function drawWater(l, d) {
    const water = tint(p.water, d);
    const y0 = view.horizon;
    const y1 = H * 0.84;
    const pool = [];
    const fade = c => ({
      from: [0, y0],
      to: [0, y1],
      stops: [
        [0, mix(c, water, 0.3)],
        [0.4, mix(c, water, 0.42)],
        [1, mix(c, water, 0.8)],
      ],
    });
    pool.push(
      shape([rect(-PAST, y0 - 40, WIDTH + PAST, H)], {
        from: [0, y0],
        to: [0, y1],
        stops: [
          [0, mix(water, p.sky[5], 0.45)],
          [0.35, water],
          [1, mix(water, p.sky[1], 0.3)],
        ],
      }),
    );
    for (const m of l.mirror.sheets) pool.push(shape(m.rings, fade(tint(p.land[1], m.dist))));
    for (const m of l.mirror.things)
      for (const { tone, rings } of m.parts) pool.push(shape(rings, mix(tint(TONES[tone](p), m.dist), water, 0.36)));
    pool.push(
      shape(l.ripples.calm, water, { alpha: 0.8 }),
      shape(l.ripples.light, mix(water, p.sky[5], 0.7), { alpha: 0.7 }),
      shape(l.ripples.path, p.sun, { alpha: 0.75 }),
    );
    return { type: 'group', clip: l.water, items: pool };
  }

  if (peaks && scene.peaks.length) stages.push({ name: 'peaks', dist: 0, items: namePeaks(scene, p, sky) });
  stages.push({
    name: 'front',
    dist: 60,
    items: [
      shape(front.back, p.front[0]),
      shape(front.edge, mix(p.front[0], p.tree[1], 0.35)),
      shape(front.front, p.front[1]),
    ],
  });

  const lift = border ? 0 : 17; // without paper border the credit line needs room below the words
  const words = [];
  const line = (text, font, y, size, spacing, alpha) => {
    if (text)
      words.push(
        ...write(text, {
          font,
          x: WIDTH / 2,
          y: H - (y + lift) * unit,
          size: size * unit,
          spacing,
          fill: p.text,
          maxWidth: 850,
          alpha,
        }).items,
      );
  };
  line(capitals(title, scene.country), 'title', 104, 128, 0.035);
  line(capitals(caption, scene.country), 'small', 62, 17, 0.16);
  line(details.toUpperCase(), 'small', 34, 10.5, 0.2, 0.72);
  stages.push({ name: 'title', dist: 0, items: words });

  const m = border ? MARGIN : 0;
  const W = WIDTH + 2 * m;
  const paper = rect(-1, -1, W + 1, H + 2 * m + 1);
  // Every sheet has a name, for people who open the SVG file in a drawing program.
  const name = ({ name, dist }, i) => (name === 'land' ? `land-${i}-${+(dist / 1000).toFixed(1)}km` : name);
  const picture = {
    clip: [rect(-PAST, -PAST, WIDTH + PAST, H + PAST)],
    items: stages.map((s, i) => ({ type: 'group', name: name(s, i), items: s.items })),
  };
  const page = [{ type: 'group', ...picture, dx: m, dy: m }];
  if (border) {
    // The border is laid over the picture. If the picture were cut out instead, a thin line of the
    // layers below would show all along its edge.
    page.unshift(shape([paper], p.paper));
    page.push(shape([paper, [m, m, m, m + H, m + WIDTH, m + H, m + WIDTH, m]], p.paper));
  }
  if (credit)
    page.push({
      type: 'group',
      name: 'credit',
      items: write(credit, {
        font: 'small',
        x: W / 2,
        y: border ? H + m + m * 0.6 : H - 9 * unit,
        size: border ? 7.4 : 7.4 * Math.max(0.6, unit),
        spacing: 0.08,
        fill: border ? p.front[1] : p.text,
        alpha: 0.62,
        maxWidth: W - 2 * MARGIN,
      }).items,
    });
  return { width: W, height: H + 2 * m, margin: m, items: page, stages };
}

/** Small labels over the mountains, each with a thin line down to its top. */
function namePeaks({ peaks, view, unit }, p, sky) {
  let named = 0;
  const items = [];
  const taken = [];
  const size = 10.5 * Math.max(0.7, unit);
  const first = Math.max(60, peaks[0].score * 0.3);
  for (const { name, metres, x, y, score } of peaks) {
    if (named === 9 || score < first) break;
    const label = write(name, { font: 'small', x: 0, y: 0, size, spacing: 0.08 });
    const below = write(`${metres.toLocaleString('en')} m`, {
      font: 'small',
      x: 0,
      y: 0,
      size: size * 0.8,
      spacing: 0.06,
    });
    const half = Math.max(label.width, below.width) / 2 + 6 * unit;
    const at = Math.max(half + 14, Math.min(WIDTH - half - 14, x));
    for (let lift = 26; lift < 120; lift += 30) {
      const y1 = y - lift * unit;
      const box = [at - half, y1 - size * 3, at + half, y1 + 2];
      const pole = [x - 5 * unit, y1, x + 5 * unit, y];
      if (box[1] < 20) break;
      if (taken.some(t => [box, pole].some(b => t[0] < b[2] && t[2] > b[0] && t[1] < b[3] + 3 && t[3] > b[1] - 3)))
        continue;
      const band = p.sky[Math.max(0, Math.min(5, Math.floor((y1 / view.horizon) * 6)))];
      const ink = sky === 'rings' || lightness(band) > 0.6 ? p.front[1] : p.text;
      taken.push(box, pole);
      named++;
      items.push({
        type: 'shape',
        rings: [[x, y - 3 * unit, x, y1 + 3 * unit]],
        stroke: ink,
        width: 0.9 * unit,
        open: true,
      });
      items.push(
        ...write(name, { font: 'small', x: at, y: y1 - size * 1.45, size, spacing: 0.08, fill: ink }).items,
        ...write(`${metres.toLocaleString('en')} m`, {
          font: 'small',
          x: at,
          y: y1,
          size: size * 0.8,
          spacing: 0.06,
          fill: ink,
          alpha: 0.85,
        }).items,
      );
      break;
    }
  }
  return items;
}
