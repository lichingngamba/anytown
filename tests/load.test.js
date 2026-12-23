import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hire, why } from '../src/ask.js';
import { Broken, ownFile } from '../src/load.js';

test('a file of the page is asked for again when it does not arrive', async () => {
  let n = 0;
  globalThis.fetch = async () => (++n < 2 ? new Response('Busy', { status: 503 }) : new Response('towns'));
  assert.equal(await ownFile('towns.txt'), 'towns');
  assert.equal(n, 2);
});

test('an error page is never taken for the file', async () => {
  globalThis.fetch = async () => new Response('Busy', { status: 503 });
  const e = await ownFile('towns.txt').catch(e => e);
  assert.ok(e instanceof Broken);
  assert.match(why({ kind: e.constructor.name }), /reload/);
});

test('a worker that has not started says so every time', async () => {
  const made = [];
  globalThis.Worker = class {
    constructor() {
      made.push(this);
    }
    postMessage() {}
  };
  const ask = hire('./worker.js');
  const first = ask('start').catch(e => e);
  made[0].onerror({ message: 'gone' });
  assert.equal((await first).kind, 'Broken');
  assert.equal((await ask('poster').catch(e => e)).kind, 'Broken', 'and nobody waits for ever');
});
