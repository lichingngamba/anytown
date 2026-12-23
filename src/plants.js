// Trees. They are invented: the map only says where woods are, not what each tree looks like.
// Every function returns { dark, light }: the whole tree, and the part that catches the sun.

import { readOff } from './geo.js';
import { soften } from './trace.js';

const TAU = Math.PI * 2;
const blob = (x, y, rx, ry, n = 14, turn = 0) => {
  const p = [];
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU;
    p.push(x + rx * Math.cos(a), y + ry * Math.sin(a));
  }
  return p;
};
const box = (x0, x1, x2, x3, y0, y1) => [x0, y0, x1, y0, x2, y1, x3, y1];

function fir(x, y, h, rnd, sun, fine) {
  const w = h * (0.17 + rnd() * 0.06);
  const tiers = fine ? 6 + Math.floor(rnd() * 3) : 3;
  const left = [];
  const right = [];
  const lean = (rnd() - 0.5) * 0.03 * h;
  for (let i = 1; i <= tiers; i++) {
    const t = i / tiers;
    const yy = y - h + h * 0.93 * t ** 0.92;
    const half = w * (0.12 + 0.88 * t);
    const inner = half * (fine ? 0.5 : 0.62);
    const up = ((h * 0.93) / tiers) * (fine ? 0.3 : 0.12);
    const mid = x + lean * (1 - t);
    const a = half * (0.85 + rnd() * 0.3);
    const b = half * (0.85 + rnd() * 0.3);
    right.push(mid + a, yy);
    left.push([mid - b, yy]);
    if (i < tiers) {
      right.push(mid + inner, yy - up);
      left.push([mid - inner, yy - up]);
    }
  }
  const dark = [x + lean, y - h, ...right];
  const trunk = box(x - h * 0.018, x + h * 0.018, x + h * 0.02, x - h * 0.02, y - h * 0.09, y);
  for (let i = left.length - 1; i >= 0; i--) dark.push(...left[i]);
  const light = [x + lean, y - h];
  const list = sun < 0 ? left.map(p => [p[0] * 0.92 + x * 0.08, p[1] - h * 0.012]) : [];
  if (sun >= 0)
    for (let i = 0; i < right.length; i += 2) list.push([right[i] * 0.92 + x * 0.08, right[i + 1] - h * 0.012]);
  for (const p of list) light.push(...p);
  light.push(x + lean * 0.3 - sun * w * 0.12, y - h * 0.1);
  return { dark: [dark, trunk], light: [light] };
}

/** A leafy outline: a circle with bumps. */
function crown(x, y, rx, ry, bumps, rnd, n) {
  const p = [];
  const turn = rnd() * TAU;
  const odd = rnd() * TAU;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const r = 0.86 + 0.14 * Math.abs(Math.sin((a * bumps) / 2 + turn)) + 0.05 * Math.sin(a * 2 + odd);
    p.push(x + rx * r * Math.cos(a), y + ry * r * Math.sin(a));
  }
  return n > 14 ? soften(p, 2) : p; // the large ones in front must not show corners
}

function round(x, y, h, rnd, sun, fine) {
  const w = h * (0.3 + rnd() * 0.08);
  const cy = y - h * 0.6;
  const n = fine ? 48 : 12;
  const bumps = fine ? 9 : 5;
  return {
    dark: [
      [x - h * 0.02, y - h * 0.4, x + h * 0.02, y - h * 0.4, x + h * 0.032, y, x - h * 0.032, y],
      crown(x, cy, w, h * 0.4, bumps, rnd, n),
    ],
    light: [crown(x + sun * w * 0.24, cy - h * 0.09, w * 0.66, h * 0.27, bumps - 1, rnd, n)],
  };
}

function cypress(x, y, h, rnd, sun) {
  const w = h * (0.085 + rnd() * 0.03);
  const p = [];
  const l = [];
  const half = t => w * Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94) ** 0.62) ** 0.8;
  for (let i = 0; i <= 8; i++) p.push(x + half(i / 8), y - h + ((h * i) / 8) * 0.96);
  for (let i = 8; i >= 0; i--) p.push(x - half(i / 8), y - h + ((h * i) / 8) * 0.96);
  for (let i = 0; i <= 8; i++) l.push(x + sun * half(i / 8) * 0.85, y - h + ((h * i) / 8) * 0.94);
  l.push(x + sun * w * 0.1, y - h * 0.1, x + sun * w * 0.2, y - h * 0.6);
  return { dark: [p, box(x - w * 0.2, x + w * 0.2, x + w * 0.2, x - w * 0.2, y - h * 0.06, y)], light: [l] };
}

function palm(x, y, h, rnd, sun, fine) {
  const bend = (rnd() - 0.5) * h * 0.3;
  const tx = x + bend;
  const ty = y - h * 0.78;
  const dark = [];
  const light = [];
  const t = h * 0.017;
  const side = [];
  const back = [];
  for (let i = 0; i <= 6; i++) {
    const k = i / 6;
    const u = x + bend * k * k;
    const v = y - h * 0.78 * k;
    side.push(u - t * (1.5 - k * 0.7), v);
    back.unshift(u + t * (1.5 - k * 0.7), v);
  }
  dark.push([...side, ...back.reduce((a, _, i) => (i % 2 ? a : (a.push(back[i], back[i + 1]), a)), [])]);
  const n = fine ? 11 : 7;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI * (0.02 + (0.96 * (i + rnd() * 0.4)) / n);
    const r = h * (0.27 + rnd() * 0.08);
    const dx = Math.cos(a);
    const up = -Math.sin(a);
    const p = [];
    const q = [];
    const middle = [];
    for (let k = 0; k <= 5; k++) {
      const s = k / 5;
      const u = tx + dx * r * s;
      const v = ty - up * r * 0.72 * s + r * (0.15 + 0.62 * Math.abs(dx)) * s * s;
      const w = h * 0.03 * Math.sin(Math.PI * Math.min(1, s * 0.92 + 0.08));
      p.push(u, v - w);
      q.unshift([u, v + w * 0.9]);
      middle.unshift(u, v - w * 0.1);
    }
    const leaf = [...p];
    for (const e of q) leaf.push(...e);
    dark.push(leaf);
    if (dx * sun > 0.1) light.push([...p, ...middle]);
  }
  dark.push(blob(tx, ty, h * 0.03, h * 0.03, 8));
  return { dark, light };
}

function umbrella(x, y, h, rnd, sun, fine, wide = 1) {
  const lean = (rnd() - 0.5) * h * 0.12;
  const cx = x + lean;
  const cy = y - h * 0.8;
  const w = h * wide * (0.34 + rnd() * 0.08);
  const dark = [[x - h * 0.022, y, cx - h * 0.014, cy, cx + h * 0.014, cy, x + h * 0.026, y]];
  const light = [];
  dark.push(
    [
      cx - h * 0.01,
      cy + h * 0.22,
      cx - w * 0.6,
      cy - h * 0.02,
      cx - w * 0.5,
      cy - h * 0.03,
      cx + h * 0.012,
      cy + h * 0.17,
    ],
    [
      cx - h * 0.01,
      cy + h * 0.17,
      cx + w * 0.5,
      cy - h * 0.03,
      cx + w * 0.6,
      cy - h * 0.02,
      cx + h * 0.012,
      cy + h * 0.22,
    ],
  );
  const n = fine ? 7 : 4;
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1) - 0.5) * 1.5 * w;
    const r = (h * (0.1 + rnd() * 0.035) * (1.15 - (Math.abs(u) / w) * 0.5)) / wide;
    dark.push(blob(cx + u, cy - h * 0.05 - r * 0.25, r * 1.5 * wide * wide, r, 12));
    if (u * sun > -w * 0.35) light.push(blob(cx + u, cy - h * 0.05 - r * 0.62, r * 1.1, r * 0.5, 10));
  }
  return { dark, light };
}

function cactus(x, y, h, rnd, sun) {
  const w = h * 0.055;
  const arm = (s, at, len) => {
    const u = x + s * w * 2.7;
    const v = y - h * at;
    return [
      x,
      v + w,
      u + s * w * 0.7,
      v + w,
      u + s * w * 0.7,
      v - h * len,
      u,
      v - h * len - w * 0.7,
      u - s * w * 0.7,
      v - h * len,
      u - s * w * 0.7,
      v - w * 0.7,
      x,
      v - w * 0.7,
    ];
  };
  const trunk = [x - w, y, x - w, y - h + w, x - w * 0.5, y - h, x + w * 0.5, y - h, x + w, y - h + w, x + w, y];
  return {
    dark: [trunk, arm(1, 0.36 + rnd() * 0.15, 0.2 + rnd() * 0.15), arm(-1, 0.42 + rnd() * 0.18, 0.15 + rnd() * 0.15)],
    light: [
      [x + sun * w * 0.9, y, x + sun * w * 0.9, y - h + w, x + sun * w * 0.35, y - h + w * 0.4, x + sun * w * 0.3, y],
    ],
  };
}

const acacia = (x, y, h, rnd, sun, fine) => umbrella(x, y, h * 0.8, rnd, sun, fine, 1.45);

/** Low desert bushes. */
function shrub(x, y, h, rnd, sun, fine) {
  const r = h * (0.1 + rnd() * 0.06);
  const n = fine ? 22 : 9;
  const dark = [];
  const light = [];
  for (const [dx, k] of [
    [-1.1, 0.72],
    [1.15, 0.66],
    [0, 1],
  ]) {
    const u = x + dx * r;
    const q = r * k * (0.85 + rnd() * 0.3);
    dark.push(crown(u, y - q * 0.62, q * 1.15, q, fine ? 7 : 4, rnd, n));
    light.push(crown(u + sun * q * 0.3, y - q * 0.95, q * 0.62, q * 0.46, 5, rnd, fine ? 16 : 7));
  }
  return { dark, light };
}

/** Boulders, for places above the last trees. */
function rock(x, y, h, rnd, sun) {
  const t = h * (0.16 + rnd() ** 2 * 0.26);
  const w = t * (0.75 + rnd() * 0.7);
  const n = 6;
  const p = [x - w * 1.12, y + t * 0.3];
  const top = [];
  for (let i = 0; i <= n; i++) {
    const a = Math.PI * (1 - i / n);
    const r = 0.8 + rnd() * 0.32;
    top.push([x + w * r * Math.cos(a), y - t * r * Math.sin(a)]);
  }
  for (const q of top) p.push(...q);
  p.push(x + w * 1.12, y + t * 0.3);
  const lit = sun > 0 ? top.slice(3) : top.slice(0, 4).reverse();
  const l = [x - sun * w * 0.06, y - t * 0.42];
  for (const [u, v] of lit) l.push(x + (u - x) * 0.94, y + (v - y) * 0.95);
  return { dark: [p], light: [l] };
}

/** All shapes of a tree run the same way round. Where two that run against each other overlap, there would be a hole. */
function sameWay(p) {
  let area = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) area += p[j] * p[i + 1] - p[i] * p[j + 1];
  if (area >= 0) return p;
  const back = [];
  for (let i = p.length - 2; i >= 0; i -= 2) back.push(p[i], p[i + 1]);
  return back;
}

const KINDS = { fir, round, cypress, palm, umbrella, acacia, cactus, shrub, rock };
/** One tree standing at (x, y), `h` tall. `sun` is -1 when the light comes from the left, 1 from the right. */
export function plant(kind, x, y, h, rnd, sun, fine = false) {
  const { dark, light } = KINDS[kind](x, y, h, rnd, sun, fine);
  return { dark: dark.map(sameWay), light: light.map(sameWay) };
}

/** Height above the sea where the last trees grow, from the equator to the poles. */
const TREELINE = [
  [0, 3900],
  [28, 4000],
  [36, 3500],
  [40, 3500],
  [46, 2200],
  [52, 1900],
  [60, 900],
  [70, 250],
  [90, 0],
];

export const treeline = lat => readOff(TREELINE, Math.abs(lat));

/** Which plants suit a place. The first one is the most common. */
export function treesFor(lat, lon, metres, country = '') {
  const a = Math.abs(lat);
  const inside = (south, west, north, east) => lat > south && lat < north && lon > west && lon < east;
  if (metres > treeline(lat)) return ['rock'];
  // Treeless: windy islands, the shores of the Bering Sea, the Arctic coast and the north-east of Canada
  const tundra =
    (lat > 51 && (lon > 170 || lon < -160)) ||
    lat > (lon > 0 && lon < 40 ? 70.4 : 69.4) ||
    inside(60, -110, 75, -60) ||
    inside(58.3, -79, 63, -64);
  if (tundra || /^(IS|GL|FO|SJ|FK|GS|AQ|TF)$/.test(country)) return ['shrub', 'rock'];
  // Dry places
  if (/^(EG|SA|AE|QA|KW|BH|OM|YE|LY|JO|IQ|DJ|MR|NE|TD)$/.test(country) || (/^(MA|DZ|TN)$/.test(country) && lat < 32))
    return ['palm'];
  if (/^(US|MX)$/.test(country) && metres < 1100 && inside(26, -115.6, 34.9, -109)) return ['cactus', 'shrub'];
  if (country === 'US' && metres < 500 && (lat < 29 || inside(32, -121, 34.6, -116.2))) return ['palm', 'round'];
  if (country === 'US' && metres < 1900 && inside(31, -118.5, 39.5, -103)) return ['shrub'];
  if (country === 'AU' && inside(-31, 117, -18, 142)) return ['shrub', 'round'];
  if (country === 'CL' && lat > -30) return ['shrub', 'rock'];
  if (/^(KE|TZ|ET|SO|BW|NA|ZW|ZM)$/.test(country) && metres < 2300) return ['acacia', 'round'];
  // Steppe and prairie: the few trees were planted, and they are leafy
  if (
    (metres > 750 &&
      (/^(IR|AF)$/.test(country) ||
        (/^(CN|MN)$/.test(country) && inside(34.5, 74, 46, 118)) ||
        (/^(TR|AM)$/.test(country) && inside(37.2, 31, 40.5, 45)))) ||
    (metres < 1900 && /^(US|CA)$/.test(country) && (inside(33, -106, 49, -96) || inside(49, -113.9, 53, -96.5))) ||
    inside(32.5, 75.5, 36, 80)
  )
    return ['round', 'shrub'];
  // Warm places
  if (a < 24) return metres > 2300 ? ['round', 'fir'] : metres > 900 ? ['round', 'palm'] : ['palm', 'round'];
  if (a < 32 && country !== 'US') return metres > 1900 ? ['fir', 'round'] : ['round', 'palm'];
  if (
    metres < (country === 'ES' ? 1250 : 900) &&
    (/^(IT|GR|ES|PT|HR|AL|ME|TR|CY|MT|LB|IL|PS|SY|TN|DZ|MA|MC)$/.test(country) ||
      (country === 'FR' && lat < 44.2 && lon > 2.5))
  )
    return ['cypress', 'umbrella', 'round'];
  // Cool places
  if (metres > 750 || a > 61 || (country === 'US' && lat > 44)) return ['fir'];
  if (a > 45 && metres > 450) return ['fir', 'round'];
  if (/^(AT|CH)$/.test(country) || (a > 55 && /^(GB|DK)$/.test(country))) return ['round', 'fir'];
  if (a > 55 || /^(CA|NO|SE|FI)$/.test(country)) return ['fir', 'round'];
  return ['round'];
}
