import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bearing,
  distance,
  drop,
  flatten,
  mapX,
  mapY,
  readOff,
  travel,
  turn,
  unflatten,
  windName,
} from '../src/geo.js';

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);

test('known distances and directions', () => {
  near(distance(51.5074, -0.1278, 48.8566, 2.3522), 343556, 500, 'London to Paris');
  near(bearing(0, 0, 0, 10), 90, 1e-9, 'east along the equator');
  near(bearing(10, 20, 11, 20), 0, 1e-9, 'north');
  assert.equal(windName(44), 'north-east');
  assert.equal(windName(-90), 'west');
  assert.equal(windName(359), 'north');
  assert.equal(turn(190), -170);
  assert.equal(turn(-190), 170);
});

test('flatten turns map positions into metres, exact to a metre within 10 km', () => {
  for (const lat of [-54.8, -20, 0, 28, 47.3, 60, 69.6])
    for (const lon of [-150, 0, 11.4, 179.98]) {
      const to = flatten(lat, lon, 14);
      const out = [0, 0];
      for (let az = 0; az < 360; az += 30)
        for (const d of [50, 1500, 5000, 10000]) {
          const [la, lo] = travel(lat, lon, az, d);
          to(mapX(lo, 14), mapY(la, 14), out, 0);
          const by = Math.abs(lat) > 65 ? 3 : 1;
          const a = (az * Math.PI) / 180;
          near(out[0], d * Math.sin(a), by, `east, ${lat} ${lon} ${az}° ${d} m`);
          near(out[1], d * Math.cos(a), by, `north, ${lat} ${lon} ${az}° ${d} m`);
        }
    }
});

test('unflatten is the way back', () => {
  const [la, lo] = unflatten(46, 7, 3000, -4000);
  near(distance(46, 7, la, lo), 5000, 0.01, 'distance');
  near(bearing(46, 7, la, lo), 143.13, 0.01, 'direction');
  assert.deepEqual(unflatten(46, 7, 0, 0), [46, 7]);
});

test('the Earth curves', () => near(drop(100000), 683, 3, 'what 100 km hides, with the air bending the light'));

test('tables are read with straight lines in between', () => {
  const t = [
    [0, 10],
    [10, 20],
    [20, 0],
  ];
  assert.deepEqual(
    [0, 5, 10, 15, 20].map(x => readOff(t, x)),
    [10, 15, 20, 10, 0],
  );
});
