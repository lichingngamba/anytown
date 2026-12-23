// The dark hill at the bottom of the poster, with trees left and right. It frames the view and carries the title.

import { chance } from './chance.js';
import { plant } from './plants.js';
import { soften } from './trace.js';
import { WIDTH } from './view.js';

export function drawFront({ height, line, kinds, seed, sun, unit = 1 }) {
  const low = kinds[0] === 'shrub' || kinds[0] === 'rock';
  const steep = low ? 2.1 : 1; // without trees the hill itself makes the frame
  const rnd = chance(seed ^ 0x5bd1e995);
  const waves = [0, 1, 2].map(() => [rnd() * 6.28, 0.004 + rnd() * 0.007, (3 + rnd() * 5) * unit]);
  const shape = (lift, sides, flip) => x => {
    const u = (x - WIDTH / 2) / (WIDTH / 2);
    return line - lift - sides * u * u + waves.reduce((s, [p, f, a]) => s + a * Math.sin(x * f * flip + p * flip), 0);
  };
  const hill = y => {
    const p = [];
    for (let x = -10; x <= WIDTH + 10; x += 10) p.push(x, y(x));
    p.push(WIDTH + 10, height + 10, -10, height + 10);
    return p;
  };
  const y0 = shape(16 * unit, 46 * steep * unit, 1.4);
  const y1 = shape(0, 34 * steep * unit, 1);
  const back = [hill(y0)];
  const front = [hill(y1)];
  const edge = [];
  const bush = (x, y, r) => {
    const p = [];
    const turn = rnd() * 6.28;
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const k = r * (0.88 + 0.14 * Math.abs(Math.sin(a * 3 + turn)));
      p.push(x + k * 1.5 * Math.cos(a), y + k * Math.sin(a));
    }
    return soften(p, 2);
  };
  {
    const leafy = !/fir|cypress|cactus|shrub|rock/.test(kinds[0]);
    const grow = (list, y, tall, short, reach, gap) => {
      for (const side of [-1, 1])
        for (let x = -20 * unit; x < reach * (0.86 + rnd() * 0.28); x += gap * (0.6 + rnd() * 0.8)) {
          const t = Math.max(0, x / reach);
          const h = (tall + (short - tall) * t ** 0.8) * (0.72 + rnd() * 0.5);
          const at = side < 0 ? x : WIDTH - x;
          const kind = kinds[rnd() < 0.75 ? 0 : Math.floor(rnd() * kinds.length)];
          const p = plant(kind, at, y(at) + (kind === 'fir' ? 0.085 * h : 4 * unit), h, rnd, sun.side, true);
          list.push(...p.dark);
          if (list === back) edge.push(...p.light);
          if (leafy && t < 0.8 && rnd() < 0.85)
            list.push(bush(at + (rnd() - 0.5) * gap, y(at) + 4 * unit, h * (0.1 + rnd() * 0.09)));
        }
    };
    const wide = kinds[0] === 'acacia' ? 3 : kinds[0] === 'fir' || kinds[0] === 'cypress' || low ? 1 : 1.9;
    grow(back, y0, 190 * unit, 60 * unit, 300 * unit, 26 * wide * unit);
    grow(front, y1, 165 * unit, 36 * unit, 215 * unit, 27 * wide * unit);
  }
  return { back, front, edge };
}
