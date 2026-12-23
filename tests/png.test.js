import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withDensity } from '../src/png.js';

test('pictures know their print size', async () => {
  const dot = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const out = Buffer.from(await (await withDensity(new Blob([dot]), 300)).arrayBuffer());
  assert.equal(out.length, dot.length + 21);
  assert.deepEqual(out.subarray(0, 33), dot.subarray(0, 33));
  assert.deepEqual(out.subarray(54), dot.subarray(33));
  assert.equal(out.toString('latin1', 37, 41), 'pHYs');
  assert.equal(out.readUInt32BE(41), 11811);
  assert.equal(out[49], 1);
  const { crc32 } = await import('node:zlib');
  if (crc32) assert.equal(out.readUInt32BE(50), crc32(out.subarray(37, 50)));
});
