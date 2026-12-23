// The sky. Five styles: flat bands, rings around the sun, sun rays, a soft glow, and clouds.

import { chance } from './chance.js';
import { mix } from './colour.js';
import { PAST, WIDTH } from './view.js';

export const SKIES = { bands: 'Bands', rings: 'Rings', rays: 'Rays', clouds: 'Clouds', glow: 'Glow' };

const disc = (x, y, r, n = 96) => {
  const p = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    p.push(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  return p;
};
const rect = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1];

/**
 * A cloud with a flat base: the outline of a row of circles. Returns the cloud, its shaded lower part and the room it takes.
 * @param {number} side  where the sun is: -1 left, 1 right. The bright rim is on that side.
 */
function cloud(x, y, w, rnd, side) {
  const n = 3 + Math.floor(rnd() * 3);
  const balls = [];
  const h = w * (0.16 + rnd() * 0.07);
  const us = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n + (rnd() - 0.5) * 0.12;
    const r = Math.max((w * 0.55) / n, h * (0.42 + 0.62 * Math.sin(Math.PI * t) * (0.7 + rnd() * 0.5)));
    balls.push([x - w * 0.42 + w * 0.84 * t, y - r * 0.55, r]);
  }
  for (const [cx, , r] of balls) for (let k = 0; k <= 48; k++) us.push(cx - r * Math.cos((k / 48) * Math.PI)); // where the outline needs points
  us.sort((a, b) => a - b);
  const x0 = us[0];
  const x1 = us[us.length - 1];
  const top = u => {
    let v = y;
    for (const [cx, cy, r] of balls)
      if (Math.abs(u - cx) <= r) v = Math.min(v, cy - Math.sqrt(Math.max(0, r * r - (u - cx) ** 2)));
    return v;
  };
  const body = [x0, y];
  const shade = [];
  for (const u of us) {
    body.push(u, top(u));
    const v = u + side * w * 0.03;
    if (v >= x0 && v <= x1) shade.push(u, y - (y - top(v)) * 0.5);
  }
  body.push(x1, y);
  shade.unshift(shade[0], y);
  shade.push(shade[shade.length - 2], y);
  return { body, shade, room: [x0, Math.min(...us.map(top)), x1, y] };
}

/** @param {number} o.end  the lowest row to paint. From a high mountain the sea begins far below the horizon line. */
export function drawSky(style, p, { horizon, end, sun, clear = horizon, seed = 1, unit = 1 }) {
  const items = [];
  const n = p.sky.length;
  const full = (y0, y1, fill) => items.push({ type: 'shape', rings: [rect(-PAST, y0, WIDTH + PAST, y1)], fill });
  const bands = () => {
    let y = -PAST;
    for (let k = 0; k < n; k++) {
      const next = k === n - 1 ? end : horizon * (1 - (1 - (k + 1) / n) ** 1.18);
      full(y, next + 0.6, p.sky[k]);
      y = next;
    }
  };
  const glow = () => full(-PAST, end, { from: [0, 0], to: [0, horizon], stops: p.sky.map((c, k) => [k / (n - 1), c]) });
  if (style === 'rings') {
    full(-PAST, end, p.sky[0]);
    const far = Math.hypot(Math.max(sun.x, WIDTH - sun.x), Math.max(sun.y, horizon - sun.y)) * 1.04;
    for (let k = 1; k < n; k++)
      items.push({
        type: 'shape',
        rings: [disc(sun.x, sun.y, sun.r + (far - sun.r) * (1 - k / n) ** 1.1, 180)],
        fill: p.sky[k],
      });
  } else if (style === 'rays') {
    glow();
    const rings = [];
    const far = 2400;
    const count = 22;
    for (let k = 0; k < count; k++) {
      const a = ((k + 0.25) / count) * Math.PI * 2;
      const b = a + Math.PI / count;
      rings.push([
        sun.x,
        sun.y,
        sun.x + far * Math.cos(a),
        sun.y + far * Math.sin(a),
        sun.x + far * Math.cos(b),
        sun.y + far * Math.sin(b),
      ]);
    }
    items.push({
      type: 'group',
      clip: [rect(-PAST, -PAST, WIDTH + PAST, end)],
      items: [{ type: 'shape', rings, fill: p.sky[n - 1], alpha: 0.24 }],
    });
  } else if (style === 'glow') glow();
  else bands();

  if (sun.r > 0) {
    if (style === 'glow' || style === 'rays')
      items.push({ type: 'shape', rings: [disc(sun.x, sun.y, sun.r * 1.32)], fill: p.sun, alpha: 0.28 });
    items.push({ type: 'shape', rings: [disc(sun.x, sun.y, sun.r)], fill: p.sun });
  }
  if (style === 'clouds') {
    const rnd = chance(seed ^ 0x2f6b1);
    const white = p.sun;
    const high = (0.078 * horizon) / 0.65;
    const low = Math.max(high * 2.2, clear - 60 * unit);
    const spots = [
      [0.14, 0.2],
      [0.8, 0.36],
      [0.3, 0.62],
      [0.96, 0.78],
      [0.02, 0.86],
    ];
    const taken = [];
    for (const [u, v] of spots) {
      const x = WIDTH * (sun.x < WIDTH / 2 ? 1 - u : u) + (rnd() - 0.5) * 90;
      let y = high + (low - high) * v + (rnd() - 0.5) * 30 * unit;
      const w = (430 - 190 * v) * (0.8 + rnd() * 0.45) * Math.max(0.55, unit);
      if (Math.abs(x - sun.x) < w / 2 + sun.r * 0.5 && y > sun.y - sun.r * 1.2 && y < sun.y + sun.r * 1.7)
        y = sun.y + sun.r * (1.03 + rnd() * 0.12); // drift across the lower half of the sun and hide its edge
      const band = p.sky[Math.min(n - 1, Math.floor((y / horizon) * n) + 1)];
      const c = cloud(x, y, w, rnd, Math.sign(sun.x - x) || 1);
      const [x0, y0, x1, y1] = c.room;
      if (taken.some(t => x0 < t[2] && x1 > t[0] && y0 < t[3] && y1 > t[1])) continue; // they would melt together
      taken.push(c.room);
      items.push(
        { type: 'shape', rings: [c.body], fill: mix(band, white, 0.62) },
        { type: 'shape', rings: [c.shade], fill: mix(band, white, 0.3) },
      );
    }
  }
  return items;
}
