import assert from 'node:assert/strict';
import { test } from 'node:test';
import { area2, points, readTile } from '../src/mvt.js';

// A tiny writer for map tiles, following https://github.com/mapbox/vector-tile-spec
const num = v => {
  const out = [];
  do {
    out.push((v % 128) + (v > 127 ? 128 : 0));
    v = Math.floor(v / 128);
  } while (v);
  return out;
};
const field = (id, body) =>
  typeof body === 'number' ? [...num(id << 3), ...num(body)] : [...num((id << 3) | 2), ...num(body.length), ...body];
const zig = v => (v < 0 ? -2 * v - 1 : 2 * v);
const text = s => [...new TextEncoder().encode(s)];
const shape = rings => {
  let x = 0;
  let y = 0;
  const out = [];
  for (const r of rings) {
    r.forEach(([u, v], i) => {
      if (i === 0) out.push(...num((1 << 3) | 1));
      if (i === 1) out.push(...num(((r.length - 1) << 3) | 2));
      out.push(...num(zig(u - x)), ...num(zig(v - y)));
      x = u;
      y = v;
    });
    out.push(...num((1 << 3) | 7));
  }
  return out;
};
const float = v => [...num((2 << 3) | 5), ...new Uint8Array(new Float32Array([v]).buffer)];
const double = v => [...num((3 << 3) | 1), ...new Uint8Array(new Float64Array([v]).buffer)];

test('reads shapes and properties', () => {
  const ring = [
    [10, 10],
    [4000, 10],
    [4000, 4100],
    [10, 4100],
  ];
  const hole = [
    [100, 100],
    [100, 300],
    [300, 300],
    [300, 100],
  ];
  const layer = [
    ...field(15, 2),
    ...field(1, text('building')),
    ...field(2, [...field(2, [0, 0, 1, 1, 2, 2, 3, 3]), ...field(3, 3), ...field(4, shape([ring, hole]))]),
    ...['render_height', 'name', 'low', 'flat'].flatMap(k => field(3, text(k))),
    ...field(4, float(12.5)),
    ...field(4, field(1, text('Rathaus – 市役所'))),
    ...field(4, [...num(6 << 3), ...num(zig(-7))]),
    ...field(4, [...num(7 << 3), 1]),
    ...field(5, 8192),
  ];
  const other = [...field(1, text('roads')), ...field(2, field(3, 2))];
  const bytes = new Uint8Array([...field(3, other), ...field(3, layer)]);
  const tile = readTile(bytes, { building: ['render_height', 'name', 'low', 'flat'] });
  assert.deepEqual(Object.keys(tile), ['building']);
  assert.equal(tile.building.extent, 8192);
  const [f] = tile.building.features;
  assert.equal(f.type, 3);
  assert.deepEqual(f.props, { render_height: 12.5, name: 'Rathaus – 市役所', low: -7, flat: true });
  assert.deepEqual(points(f), [ring.flat(), hole.flat()]);
  assert.ok(area2(points(f)[0]) > 0 && area2(points(f)[1]) < 0, 'outer rings and holes turn different ways');
  assert.deepEqual(readTile(bytes, { building: ['low'] }).building.features[0].props, { low: -7 });
});

test('large numbers', () => {
  const layer = [
    ...field(1, text('poi')),
    ...field(2, [
      ...field(2, [0, 0, 1, 1]),
      ...field(3, 1),
      ...field(4, [...num((1 << 3) | 1), ...num(zig(-64)), ...num(zig(70000))]),
    ]),
    ...field(3, text('id')),
    ...field(3, text('ele')),
    ...field(4, [...num(4 << 3), ...num(2 ** 40 + 3)]),
    ...field(4, double(8848.86)),
  ];
  const [f] = readTile(new Uint8Array(field(3, layer)), { poi: ['id', 'ele'] }).poi.features;
  assert.deepEqual(f.props, { id: 2 ** 40 + 3, ele: 8848.86 });
  assert.deepEqual(points(f), [[-64, 70000]]);
});

test('empty tiles', () => assert.deepEqual(readTile(new Uint8Array(0), { water: [] }), {}));
