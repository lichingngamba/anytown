import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bearing, distance, drop, mapX, travel } from '../src/geo.js';
import { setLandmarks } from '../src/landmarks.js';
import { makeScene } from '../src/scene.js';
import { chooseViews } from '../src/viewpoint.js';
import { box, cone, makeWorld } from './world.js';

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);
const spotAt = (lat, lon, turn, metres) => {
  const [la, lo] = travel(lat, lon, turn, metres);
  return { lat: la, lon: lo };
};
/** The highest edge of the land in one picture column. */
const skyline = (scene, x) =>
  Math.min(
    ...scene.layers.map(l => {
      for (let i = 2; i < l.edge.length; i += 2)
        if (l.edge[i] >= x) {
          const t = (x - l.edge[i - 2]) / (l.edge[i] - l.edge[i - 2] || 1);
          return l.edge[i - 1] + t * (l.edge[i + 1] - l.edge[i - 1]);
        }
      return Infinity;
    }),
  );
/** Where a point in the world must appear in the picture, worked out by hand. */
const where = ({ view }, lat, lon, metres) => {
  const d = distance(view.lat, view.lon, lat, lon);
  const a = ((bearing(view.lat, view.lon, lat, lon) - view.az) * Math.PI) / 180;
  const depth = d * Math.cos(a);
  return [
    500 + view.focal * Math.tan(a),
    view.horizon - (view.focal * view.stretch * (metres - view.up - drop(d))) / depth,
  ];
};

const numbers = (things, odd, tone = '') =>
  things.flatMap(t =>
    t.parts.filter(p => p.tone.startsWith(tone)).flatMap(p => p.rings.flatMap(r => r.filter((_, i) => i % 2 === odd))),
  );
/** Where the water ends in one picture column, seen from below. */
const waterEnd = (scene, x) => {
  const rows = [];
  for (const p of scene.layers.flatMap(l => l.water || []))
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
      if (p[i] > x !== p[j] > x) rows.push(p[i + 1] + ((p[j + 1] - p[i + 1]) * (x - p[i])) / (p[j] - p[i]));
  return Math.min(...rows);
};

for (const [name, lat, lon, az] of [
  ['north of the Alps', 47.5, 11, 0],
  ['in the south, looking west', -41.2, 174.8, 262],
  ['on the equator', 0.3, 32.6, 130],
  ['at the date line', -16.8, 179.985, 95],
  ['far north', 69.65, 18.96, 210],
]) {
  test(`a mountain and a tower stand where they should: ${name}`, async () => {
    const top = travel(lat, lon, az + 6, 18000);
    const foot = travel(lat, lon, az - 7, 2500);
    makeWorld({
      land: cone(...top, 1500, 7000, 100),
      things: [{ layer: 'building', props: { render_height: 180 }, lat: foot[0], lon: foot[1], ring: box(40, 40) }],
    });
    const scene = await makeScene({ lat, lon, az, fov: 40, eye: 50, reach: 4000 }, { columns: 500 });
    assert.equal(scene.base, 100);
    assert.equal(scene.count.mapped, 1);
    assert.equal(scene.count.drawn, 1);

    const [x, y] = where(scene, ...top, 1600);
    near(skyline(scene, x), y, 6, 'mountain top');
    assert.ok(skyline(scene, x - 150) > y + 25 && skyline(scene, x + 150) > y + 25, 'the land falls off on both sides');
    near(skyline(scene, 40), scene.view.horizon, 6, 'flat land ends at the horizon');

    const tower = scene.things.find(t => t.dist > 2300 && t.dist < 2700);
    const xs = numbers([tower], 0);
    const ys = numbers([tower], 1);
    const [tx, ty] = where(scene, ...foot, 280);
    const wide = (scene.view.focal * 40) / 2500;
    near((Math.min(...xs) + Math.max(...xs)) / 2, tx, 2, 'tower, sideways');
    near(Math.min(...ys), ty, 3, 'tower, top');
    assert.ok(
      Math.max(...xs) - Math.min(...xs) >= wide * 0.95 && Math.max(...xs) - Math.min(...xs) < wide * 1.5,
      'tower, width',
    );
  });
}

test('a house on a slope stands on the ground with every corner', async () => {
  const lat = 45;
  const lon = 7;
  makeWorld({
    land: la => 100 + Math.max(0, (la - lat) * 111195) * 0.2,
    things: [{ layer: 'building', props: { render_height: 20 }, ...spotAt(lat, lon, 0, 300), ring: box(30, 40) }],
  });
  const scene = await makeScene({ lat, lon, az: 0, fov: 40, eye: 90, reach: 3000 }, { columns: 500 });
  const [, foot] = where(scene, ...travel(lat, lon, 0, 280), 156);
  near(Math.max(...numbers(scene.things, 1, 'wall')), foot, 12, 'foot of the front wall');
});

test('a hill hides what is behind it', async () => {
  const lat = 45;
  const lon = 7;
  const hill = travel(lat, lon, 0, 1500);
  const hut = travel(lat, lon, 0, 3500);
  makeWorld({
    land: cone(...hill, 300, 900),
    things: [{ layer: 'building', props: { render_height: 12 }, lat: hut[0], lon: hut[1], ring: box(20, 20) }],
  });
  const scene = await makeScene({ lat, lon, az: 0, fov: 40, eye: 40, reach: 5000 }, { columns: 300 });
  assert.equal(scene.count.mapped, 1);
  const edge = skyline(scene, 500);
  const shown = scene.things.some(
    t => t.dist > 3300 && t.parts.some(p => p.rings.some(r => r.some((v, i) => i % 2 && v < edge - 1))),
  );
  assert.equal(shown, false);
});

test('water is flat, blue and mirrors the mountains', async () => {
  const lat = 46;
  const lon = 8;
  const top = travel(lat, lon, 0, 9000);
  const lake = travel(lat, lon, 0, 2500);
  makeWorld({
    land: cone(...top, 1200, 5000, 300),
    things: [{ layer: 'water', props: { class: 'lake' }, lat: lake[0], lon: lake[1], ring: box(3000, 3000) }],
  });
  const scene = await makeScene({ lat, lon, az: 0, fov: 40, eye: 80, reach: 5000 }, { columns: 300 });
  const wet = scene.layers.filter(l => l.water?.length);
  assert.ok(wet.length);
  near(wet[0].level, 300, 0.5, 'water level');
  assert.ok(wet.some(l => l.mirror.sheets.length));
});

test('a shore runs where the map says, even if the land behind it is recorded lower than the water', async () => {
  const lat = 41.9;
  const lon = 12.47;
  const shore = east => 275 - 0.375 * east; // metres north of us, at an angle to the view
  const ring = [
    [-900, shore(-900)],
    [900, shore(900)],
    [900, -500],
    [-900, -500],
  ];
  const across = 111195 * Math.cos((lat * Math.PI) / 180);
  makeWorld({
    land: (la, lo) => ((la - lat) * 111195 < shore((lo - lon) * across) ? 100 : 99.4),
    things: [{ layer: 'water', props: { class: 'river' }, lat, lon, ring }],
  });
  const scene = await makeScene({ lat, lon, az: 0, fov: 40, eye: 22, reach: 3000 }, { columns: 1000 });
  for (let x = 60; x < 950; x += 7) {
    const turn = (x - 500) / scene.view.focal;
    const depth = 275 / (1 + 0.375 * turn);
    const [, y] = where(
      scene,
      ...travel(lat, lon, Math.atan(turn) / (Math.PI / 180), depth * Math.hypot(1, turn)),
      100,
    );
    near(waterEnd(scene, x), y, 0.8, `shore at ${x}`);
  }
});

test('the sea is level, however bumpy its heights are recorded', async () => {
  const lat = 50;
  const lon = 1;
  makeWorld({
    land: (la, lo) => 3 * Math.sin(la * 9000) * Math.cos(lo * 7000),
    things: [{ layer: 'water', props: { class: 'ocean' }, ...spotAt(lat, lon, 0, 1000), ring: box(5000, 1000) }],
  });
  const scene = await makeScene({ lat, lon, az: 0, fov: 40, eye: 60, reach: 4000 }, { columns: 500 });
  const rows = [];
  for (let x = 40; x < 960; x += 20) rows.push(waterEnd(scene, x));
  near(Math.max(...rows), Math.min(...rows), 0.6, 'the far shore, highest and lowest');
});

test('a river that is dry most of the year is sand', async () => {
  const lat = 32.2;
  const lon = -110.97;
  const river = more => ({
    layer: 'water',
    props: { class: 'river', ...more },
    ...spotAt(lat, lon, 0, 700),
    ring: box(3000, 300),
  });
  const seen = async thing => {
    makeWorld({ things: [thing] });
    const { layers } = await makeScene({ lat, lon, az: 0, fov: 40, eye: 60, reach: 3000 }, { columns: 300 });
    return ['water', 'sand'].filter(k => layers.some(l => l[k]?.length));
  };
  assert.deepEqual(await seen(river()), ['water']);
  assert.deepEqual(await seen(river({ intermittent: 1 })), ['sand']);
});

test('only what stands behind water is mirrored in it', async () => {
  const lat = 46;
  const lon = 8;
  const mirrored = async metres => {
    makeWorld({
      things: [
        { layer: 'water', props: { class: 'lake' }, ...spotAt(lat, lon, 0, 900), ring: box(900, 300) },
        { layer: 'building', props: { render_height: 25 }, ...spotAt(lat, lon, 0, metres), ring: box(20, 20) },
      ],
    });
    const scene = await makeScene({ lat, lon, az: 0, fov: 40, eye: 60, reach: 3000 }, { columns: 300 });
    assert.equal(scene.count.drawn, 1);
    return scene.layers.some(l => l.mirror?.things.some(g => g.parts.some(p => p.tone.startsWith('wall'))));
  };
  assert.equal(await mirrored(1200), true, 'a house on the far shore');
  assert.equal(await mirrored(735), false, 'a house on the near shore');
});

test('a wide picture shows as much of the town as the poster', async () => {
  const lat = 46;
  const lon = 8;
  const wide = { height: 562.5, columns: 200 };
  const unit = 562.5 / 1400;
  for (const metres of [0, 1500]) {
    makeWorld({ land: cone(...travel(lat, lon, 0, 9000), metres, 5000, 300) });
    const spot = { lat, lon, az: 0, fov: 40, eye: 80, reach: 3000 };
    const below = 1546 - 255 - (await makeScene(spot, { columns: 200 })).view.horizon;
    const { horizon } = (await makeScene(spot, wide)).view;
    assert.ok(562.5 - 255 * unit - horizon >= below * unit - 1, `mountain of ${metres} m`);
  }
});

test('lanes and footpaths side by side share one bridge', async () => {
  const lat = 52.5;
  const lon = 13.4;
  const road = (kind, north) => ({
    layer: 'transportation',
    props: { class: kind, brunnel: 'bridge' },
    lat,
    lon,
    line: [
      [-150, north],
      [150, north],
    ],
  });
  const river = { layer: 'water', props: {}, ...spotAt(lat, lon, 0, 600), ring: box(240, 700) };
  const arches = async (...roads) => {
    makeWorld({ things: [river, ...roads] });
    return (await makeScene({ lat, lon, az: 0, fov: 50, eye: 40, reach: 3000 }, { columns: 300 })).count.bridges;
  };
  const one = await arches(road('primary', 500));
  assert.ok(one > 2, `${one} arches`);
  assert.equal(await arches(road('primary', 500), road('primary', 512), road('path', 521)), one);
  assert.equal(await arches(road('primary', 500), road('primary', 600)), 2 * one);
});

test('a church on the border of two map tiles gets one tower', async () => {
  const lat = 48.2;
  const lon = ((Math.round(mapX(16.4, 14)) + 0.002) / 2 ** 14) * 360 - 180;
  const things = [{ layer: 'poi', props: { class: 'place_of_worship', subclass: 'christian' }, lat, lon }];
  for (const [e, high] of [
    [0, 14],
    [26, 9],
    [-26, 9],
  ])
    things.push({
      layer: 'building',
      props: { render_height: high },
      ...spotAt(lat, lon, 90, e),
      ring: box(20, e ? 20 : 34),
    });
  makeWorld({ things });
  const [la, lo] = travel(lat, lon, 180, 600);
  const scene = await makeScene({ lat: la, lon: lo, az: 0, fov: 40, eye: 40, country: 'AT' }, { columns: 300 });
  assert.equal(scene.count.mapped, 3);
  assert.equal(scene.count.steeples, 1);
});

test('houses are only invented along streets, and never in a park', async () => {
  const lat = 24.8;
  const lon = 93.94;
  const town = spotAt(lat, lon, 0, 700);
  const things = [];
  for (let i = -300; i <= 300; i += 60)
    for (const line of [
      [
        [i, -300],
        [i, 300],
      ],
      [
        [-300, i],
        [300, i],
      ],
    ])
      things.push({ layer: 'transportation', props: { class: 'minor' }, ...town, line });
  const invented = async more => {
    makeWorld({ things: [...things, ...more] });
    return (await makeScene({ lat, lon, az: 0, fov: 50, eye: 60, reach: 3000 }, { columns: 400 })).count.sketched;
  };
  const many = await invented([]);
  assert.ok(many > 100, `${many} houses`);
  const park = { layer: 'landcover', props: { class: 'grass', subclass: 'park' }, ...town, ring: box(900, 900) };
  assert.equal(await invented([park]), 0);
});

test('a city wall has no windows', async () => {
  const windows = async thick => {
    const wall = {
      layer: 'building',
      props: { render_height: 15 },
      ...spotAt(47.5, 11, 0, 300),
      ring: box(120, thick),
    };
    makeWorld({ things: [wall] });
    const scene = await makeScene({ lat: 47.5, lon: 11, az: 0, fov: 40, eye: 50, reach: 2000 }, { columns: 500 });
    assert.equal(scene.count.drawn, 1);
    return numbers(scene.things, 0, 'window').length;
  };
  assert.equal(await windows(5), 0);
  assert.ok((await windows(14)) > 0);
});

test('an outline is drawn unless its parts are on the map', async () => {
  const lat = 22.3;
  const lon = 114.15;
  const tower = (props, w) => ({ layer: 'building', props, ...spotAt(lat, lon, 0, 900), ring: box(w, w) });
  const outline = tower({ render_height: 200, hide_3d: true }, 50);
  const seen = async (...things) => {
    makeWorld({ things });
    return (await makeScene({ lat, lon, az: 0, fov: 40, eye: 40, reach: 3000 }, { columns: 200 })).count.mapped;
  };
  assert.equal(await seen(outline), 1, 'nobody has drawn the parts');
  assert.equal(await seen(outline, tower({ render_height: 12 }, 40)), 2, 'only the ground floor');
  assert.equal(await seen(outline, tower({ render_height: 200 }, 30)), 1, 'the parts are enough');
});

test('the sun stands behind a landmark that asks for it', async () => {
  const lat = -22.95;
  const lon = -43.2;
  const statue = spotAt(lat, lon, 8, 1200);
  makeWorld({ land: cone(statue.lat, statue.lon, 300, 900, 10) });
  setLandmarks([
    {
      name: 'Statue',
      at: [statue.lat, statue.lon],
      high: 38,
      halo: true,
      cut: [['body', [-5, 0, 5, 0, 5, 38, -5, 38]]],
    },
  ]);
  const spot = { lat, lon, az: 0, fov: 40, eye: 60, sun: 1, reach: 4000 };
  const scene = await makeScene(spot, { columns: 400 });
  setLandmarks([]);
  const [x, y] = where(scene, statue.lat, statue.lon, 348);
  near(scene.sun.x, x, 2, 'sun, sideways');
  near(scene.sun.y, y, scene.sun.r, 'sun, height');
  assert.ok(Math.abs((await makeScene(spot, { columns: 400 })).sun.x - x) > 5, 'without it, the sun has its own place');
});

test('open sea, the Dead Sea and Svalbard', async () => {
  for (const [lat, lon, land, base] of [
    [-17, 179.999, () => null, 0],
    [31.5, 35.47, () => -430, -430],
    [78.92, 11.93, cone(78.95, 12.2, 900, 6000), 0],
  ]) {
    makeWorld({ land });
    const scene = await makeScene({ lat, lon, az: 80, fov: 40, eye: 60 }, { columns: 200 });
    near(scene.base, base, 1, 'ground');
    assert.ok(scene.layers.length);
    assert.ok(
      scene.layers.every(l => l.edge.every(Number.isFinite)),
      `${lat} ${lon}`,
    );
  }
});

test('the best view of a town by a mountain shows both', async () => {
  const lat = 46.6;
  const lon = 9.5;
  const peak = travel(lat, lon, 90, 12000);
  const things = [];
  for (let i = -6; i <= 6; i++)
    for (let j = -6; j <= 6; j++) {
      const at = travel(lat, lon, (Math.atan2(i, j) * 180) / Math.PI, 45 * Math.hypot(i, j));
      things.push({ layer: 'building', props: { render_height: 9 }, lat: at[0], lon: at[1], ring: box(14, 12) });
    }
  makeWorld({ land: cone(...peak, 2200, 8000, 500), things });
  const { views, known } = await chooseViews({ lat, lon, country: 'CH', people: 4000 });
  assert.equal(views.length, 4);
  assert.ok(Math.abs(views[0].az - 90) <= 30, `looks ${views[0].az}°`);
  const back = distance(views[0].lat, views[0].lon, lat, lon);
  assert.ok(back > 500 && back < 3500, `${back} m away`);
  for (const [i, a] of views.entries())
    for (const b of views.slice(i + 1))
      assert.ok(Math.abs(((a.az - b.az + 540) % 360) - 180) >= 45, 'the views look in different directions');

  const asked = makeWorld({ land: cone(...peak, 2200, 8000, 500), things });
  const draft = await makeScene(views[0], { columns: 200, known });
  assert.ok(draft.layers.length > 2);
  assert.deepEqual(asked, { heights: 0, maps: 0 }, 'a draft needs no downloads');
});

/* ---------- landmarks and bridges ---------- */

const landmark = (at, high, half) => ({
  name: 'Tower',
  at: [at.lat, at.lon],
  high,
  cut: [['body', [-half, 0, half, 0, half, high, -half, high]]],
});

test('a landmark behind your back is not in the picture', async () => {
  const lat = 48.857;
  const lon = 2.296;
  const seen = async turn => {
    makeWorld({});
    setLandmarks([landmark(spotAt(lat, lon, turn, 200), 330, 60)]);
    const scene = await makeScene({ lat, lon, az: 0, fov: 40, eye: 60, reach: 3000 }, { columns: 200 });
    setLandmarks([]);
    return scene.things.filter(t => t.whole).length;
  };
  assert.equal(await seen(180), 0);
  assert.equal(await seen(0), 1);
});

test('a hill covers the lower part of a landmark, or all of it', async () => {
  const lat = 45;
  const lon = 7;
  makeWorld({ land: cone(...travel(lat, lon, 0, 1500), 120, 900) });
  for (const high of [100, 600]) {
    setLandmarks([landmark(spotAt(lat, lon, 0, 3500), high, 40)]);
    const scene = await makeScene({ lat, lon, az: 0, fov: 40, eye: 40, reach: 5000 }, { columns: 500 });
    setLandmarks([]);
    const tower = scene.things.filter(t => t.whole);
    assert.equal(tower.length, high === 600 ? 1 : 0, `${high} m`);
    if (tower.length) near(Math.max(...numbers(tower, 1)), skyline(scene, 500), 4, 'where the tower comes out');
  }
});

test('a long straight bridge crosses the picture, even if both its ends are outside', async () => {
  const lat = 45;
  const lon = 7;
  makeWorld({
    things: [
      { layer: 'water', props: { class: 'river' }, ...spotAt(lat, lon, 0, 900), ring: box(5000, 1200) },
      {
        layer: 'transportation',
        props: { class: 'primary', brunnel: 'bridge' },
        ...spotAt(lat, lon, 0, 600),
        line: [
          [-1200, 0],
          [1200, 0],
        ],
      },
    ],
  });
  const scene = await makeScene({ lat, lon, az: 0, fov: 38, eye: 40, reach: 4000 }, { columns: 300 });
  const xs = numbers(
    scene.things.filter(t => t.dist > 500 && t.dist < 700),
    0,
  );
  assert.ok(scene.count.bridges > 5, `${scene.count.bridges} arches`);
  assert.ok(Math.min(...xs) <= 0 && Math.max(...xs) >= 1000, 'from one side to the other');
});

test('a canal under a street is no water', async () => {
  const lat = 48.85;
  const lon = 2.37;
  for (const [brunnel, wet] of [
    ['tunnel', false],
    [undefined, true],
  ]) {
    const canal = {
      layer: 'water',
      props: { class: 'river', brunnel },
      ...spotAt(lat, lon, 0, 500),
      ring: box(200, 300),
    };
    makeWorld({ things: [canal] });
    const scene = await makeScene({ lat, lon, az: 0, fov: 40, eye: 60, reach: 3000 }, { columns: 200 });
    assert.equal(
      scene.layers.some(l => l.water?.length),
      wet,
    );
  }
});

test('the far north needs no more height tiles than the Alps', async () => {
  const tiles = async lat => {
    makeWorld({});
    return (await makeScene({ lat, lon: 15, az: 20, fov: 40, eye: 60 }, { columns: 60 })).count.heights;
  };
  const alps = await tiles(47);
  for (const lat of [64, 69.7, 78.2]) {
    const n = await tiles(lat);
    assert.ok(n <= 1.4 * alps, `${n} tiles at ${lat} degrees, ${alps} in the Alps`);
  }
});
