// A PNG can say how large it wants to be printed. Print shops look at that, browsers do not write it, so we add it.

const table = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const check = bytes => {
  let c = 0xffffffff;
  for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** Returns the same picture with a note of its dots per inch. */
export async function withDensity(blob, dpi) {
  const perMetre = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1; // dots per metre, both ways
  view.setUint32(17, check(chunk.subarray(4, 17)));
  return new Blob([blob.slice(0, 33), chunk, blob.slice(33)], { type: 'image/png' }); // right after the header
}
