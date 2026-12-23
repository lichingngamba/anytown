import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { readWebp } from '../src/webp.js';

const FOUR = [
  [1, 2, 3],
  [200, 100, 50],
  [9, 250, 80],
  [77, 77, 77],
];
const SAMPLES = {
  // name: [width, height, the colour each pixel should have]
  slopes: [96, 64, (x, y) => [128, (x * 3 + y * 2) & 255, (x * y) & 255]],
  noise: [37, 29, (x, y) => [((x * 73 + y * 151) * 31) & 255, (x * x * 7 + y * 13) & 255, ((x * 29) ^ (y * 57)) & 255]],
  two: [41, 17, (x, y) => ((Math.floor(x / 3) + (y >> 1)) % 2 ? [0, 0, 0] : [255, 128, 7])],
  four: [33, 21, (x, y) => FOUR[((x >> 1) + Math.floor(y / 3)) % 4]],
  twelve: [50, 30, (x, y) => [((x >> 2) % 12) * 20, 100, 255 - (((x >> 2) + Math.floor(y / 5)) % 12) * 3]],
  many: [64, 64, (x, y) => [(x >> 2) * 16, (y >> 2) * 16, 60]],
  clear: [24, 24, (x, y) => [x * 10, y * 10, 99, x > y ? 255 : 40]],
  dot: [1, 1, () => [12, 34, 56]],
  heights: [
    128,
    128,
    (x, y) => {
      const h = 900 + 6 * x + 3 * y;
      return [128 + (h >> 8), h & 255, (x * 5 + y * 3) & 255];
    },
  ],
};
const load = name => readFile(new URL(`data/${name}.webp`, import.meta.url));

for (const [name, [w, h, colour]] of Object.entries(SAMPLES))
  test(`reads every pixel of ${name}.webp`, async () => {
    const p = readWebp(await load(name));
    assert.deepEqual([p.width, p.height], [w, h]);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = p.pixels[y * w + x];
        const [r, g, b, a = 255] = colour(x, y);
        assert.deepEqual([(c >> 16) & 255, (c >> 8) & 255, c & 255, c >>> 24], [r, g, b, a], `pixel ${x}, ${y}`);
      }
  });

test('refuses other files', async () => {
  assert.throws(() => readWebp(new Uint8Array(40)), /not a WebP/);
  assert.throws(() => readWebp(new Uint8Array(0)), /not a WebP/);
  const lossy = new Uint8Array(await load('dot'));
  lossy[15] = 32;
  assert.throws(() => readWebp(lossy), /WebP/);
  const whole = new Uint8Array(await load('heights'));
  assert.throws(() => readWebp(whole.subarray(0, whole.length - 40)), /missing/, 'a download that broke off');
});
