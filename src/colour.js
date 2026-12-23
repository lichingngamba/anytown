// Mixing colours. Done in OKLab, where a half-way mix also looks half-way.

const channel = [];
const back = new Uint8Array(4097);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  channel[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
for (let i = 0; i <= 4096; i++) {
  const c = i / 4096;
  back[i] = Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
}

const labs = new Map();
function toLab(hex) {
  let v = labs.get(hex);
  if (v) return v;
  const n = parseInt(hex.slice(1), 16);
  const r = channel[n >> 16];
  const g = channel[(n >> 8) & 255];
  const b = channel[n & 255];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  v = [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
  labs.set(hex, v);
  return v;
}
function toHex([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const out = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return (
    '#' + out.map(c => back[Math.max(0, Math.min(4096, Math.round(c * 4096)))].toString(16).padStart(2, '0')).join('')
  );
}

const mixes = new Map();
/** The colour `t` of the way from `a` to `b` (both like "#1b1433"). */
export function mix(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  t = Math.round(t * 200) / 200;
  const key = a + b + t;
  let v = mixes.get(key);
  if (!v) {
    const p = toLab(a);
    const q = toLab(b);
    v = toHex(p.map((x, i) => x + (q[i] - x) * t));
    if (mixes.size > 5000) mixes.clear();
    mixes.set(key, v);
  }
  return v;
}

/** Perceived lightness, 0 (black) to 1 (white). */
export const lightness = hex => toLab(hex)[0];
