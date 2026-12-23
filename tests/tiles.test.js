import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Dropped, dropWaiting, heightTile, mapTile } from '../src/tiles.js';

const pause = ms => new Promise(r => setTimeout(r, ms));
let asked = [];
let busy = 0;
let most = 0;
/** Stands in for the internet. */
function pretend(answer, delay = 5) {
  asked = [];
  busy = most = 0;
  globalThis.fetch = async url => {
    asked.push(url);
    most = Math.max(most, ++busy);
    await pause(delay);
    busy--;
    return answer(url);
  };
}

test('asks for few tiles at a time, and for each one only once', async () => {
  pretend(() => new Response(null, { status: 404 }));
  const all = await Promise.all(Array.from({ length: 40 }, (_, i) => heightTile(9, i % 20, 1)));
  assert.ok(
    all.every(t => t === null),
    'nothing there means open sea',
  );
  assert.equal(asked.length, 20);
  assert.ok(most <= 8, `${most} at once`);
});

test('tiles nobody needs any more can be asked for again right away', async () => {
  pretend(() => new Response(null, { status: 404 }), 20);
  const first = Array.from({ length: 14 }, (_, i) => heightTile(10, i, 2).catch(e => e));
  await dropWaiting();
  const again = await Promise.all(Array.from({ length: 14 }, (_, i) => heightTile(10, i, 2)));
  assert.ok(again.every(t => t === null));
  const old = await Promise.all(first);
  assert.equal(old.filter(t => t instanceof Dropped).length, 6);
  assert.equal(old.filter(t => t === null).length, 8);
});

test('a server that stumbles is asked again', async () => {
  let n = 0;
  pretend(() => (++n < 3 ? new Response(null, { status: 500 }) : new Response(null, { status: 404 })));
  assert.equal(await heightTile(11, 5, 5), null);
  assert.equal(n, 3);
});

test('the address of the map tiles comes from the service', async () => {
  pretend(url =>
    url.endsWith('/planet')
      ? Response.json({ tiles: ['https://tiles.openfreemap.org/planet/today/{z}/{x}/{y}.pbf'] })
      : new Response(new Uint8Array(0)),
  );
  assert.deepEqual(await mapTile(14, 3, 4), {});
  await mapTile(14, 3, 5);
  assert.deepEqual(
    asked.map(u => new URL(u).pathname),
    ['/planet', '/planet/today/14/3/4.pbf', '/planet/today/14/3/5.pbf'],
  );
});

test('heights come from the backup when the first server is down', async () => {
  const png = await readFile(new URL('data/heights.png', import.meta.url));
  pretend(url => (url.includes('mapterhorn') ? new Response(null, { status: 503 }) : new Response(png)));
  const h = await heightTile(12, 7, 7);
  assert.equal(h.length, 512 * 512);
  for (const [x, y] of [
    [0, 0],
    [17, 300],
    [255, 255],
    [511, 511],
  ]) {
    const [u, v] = [x >> 1, y >> 1]; // the backup has half as many samples each way
    assert.ok(Math.abs(h[y * 512 + x] - (500 + 3 * u + 2 * v + ((u * 4 + v) & 255) / 256)) < 0.01, `${x}, ${y}`);
  }
});

/* ---------- services in trouble ---------- */

/** The loader without any memory of the tests before. */
const fresh = name => import(`../src/tiles.js?${name}`);
const png = await readFile(new URL('data/heights.png', import.meta.url));
const webp = await readFile(new URL('data/heights.webp', import.meta.url));
const asksFor = host => asked.filter(url => url.includes(host)).length;

test('a host that turns us away is left alone, and the backup steps in', async () => {
  for (const [status, most] of [
    [403, 8],
    [429, 8],
    [503, 24],
  ]) {
    const { heightTile, usedBackup } = await fresh(status);
    pretend(url => (url.includes('mapterhorn') ? new Response(null, { status }) : new Response(png)));
    const all = await Promise.all(Array.from({ length: 30 }, (_, i) => heightTile(12, i, 3)));
    assert.ok(
      all.every(h => h?.length === 512 * 512),
      `${status} is not taken for open sea`,
    );
    assert.ok(usedBackup());
    assert.ok(asksFor('mapterhorn') <= most, `${status}: asked ${asksFor('mapterhorn')} times`);
  }
});

test('an overloaded map service is not asked again and again', async () => {
  const { mapTile, Unavailable } = await fresh('overloaded');
  pretend(url =>
    url.endsWith('/planet')
      ? Response.json({ tiles: ['https://a.b/{z}/{x}/{y}'] })
      : new Response(null, { status: 429 }),
  );
  const all = await Promise.all(Array.from({ length: 20 }, (_, i) => mapTile(14, i, 3).catch(e => e)));
  assert.ok(all.every(e => e instanceof Unavailable));
  const before = asked.length;
  assert.ok(before <= 5, `asked ${before} times`);
  assert.ok((await mapTile(14, 99, 3).catch(e => e)) instanceof Unavailable);
  assert.equal(asked.length, before, 'it gets a rest');
});

test('a silent host is given up, but a slow line is not', async () => {
  const silent = await fresh('silent');
  silent.PATIENCE['tiles.mapterhorn.com'] = 0.1;
  globalThis.fetch = (url, { signal }) =>
    url.includes('mapterhorn')
      ? new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)))
      : Promise.resolve(new Response(png));
  assert.equal((await silent.heightTile(12, 7, 7)).length, 512 * 512);
  assert.ok(silent.usedBackup());

  const slow = await fresh('slow');
  slow.PATIENCE['tiles.mapterhorn.com'] = 0.2;
  const piece = Math.ceil(webp.length / 8);
  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        async start(line) {
          for (let i = 0; i < webp.length; i += piece) {
            await pause(60);
            line.enqueue(new Uint8Array(webp.subarray(i, i + piece)));
          }
          line.close();
        },
      }),
    );
  assert.equal(Math.floor((await slow.heightTile(12, 7, 7))[0]), 900);
  assert.equal(slow.usedBackup(), false);
});

test('a page of the hotel instead of a tile counts as no answer', async () => {
  const { heightTile, mapTile, Unavailable } = await fresh('hotel');
  pretend(url => (url.includes('amazonaws') ? new Response(png) : new Response('<html>Please log in</html>')));
  assert.equal((await heightTile(12, 7, 7)).length, 512 * 512);
  assert.ok((await mapTile(14, 3, 4).catch(e => e)) instanceof Unavailable);
});
