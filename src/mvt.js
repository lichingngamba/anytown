// Reads Mapbox vector tiles (the format of the free OpenStreetMap tiles we use).
// Only the layers you ask for are unpacked, because most of a tile is roads and labels we do not draw.

const text = new TextDecoder();

class Reader {
  constructor(b, p = 0, end = b.length) {
    this.b = b;
    this.p = p;
    this.end = end;
  }
  varint() {
    const b = this.b;
    let v = 0;
    let m = 1;
    let c;
    do {
      c = b[this.p++];
      v += (c & 127) * m;
      m *= 128;
    } while (c > 127);
    return v;
  }
  /** Calls fn(field, wireType) for each field; fn must read or skip the value. */
  fields(fn) {
    while (this.p < this.end) {
      const k = this.varint();
      fn(k >> 3, k & 7);
    }
  }
  skip(type) {
    if (type === 0) this.varint();
    else if (type === 1) this.p += 8;
    else if (type === 2) {
      const n = this.varint();
      this.p += n;
    } else if (type === 5) this.p += 4;
    else throw new Error('Map tile: broken data');
  }
  sub() {
    const n = this.varint();
    const r = new Reader(this.b, this.p, this.p + n);
    this.p += n;
    return r;
  }
  string() {
    const n = this.varint();
    const s = text.decode(this.b.subarray(this.p, this.p + n));
    this.p += n;
    return s;
  }
}

const zigzag = v => (v % 2 ? -(v + 1) / 2 : v / 2);

function readValue(r) {
  let v = null;
  const view = new DataView(r.b.buffer, r.b.byteOffset);
  r.fields((f, t) => {
    if (f === 1) v = r.string();
    else if (f === 2) {
      v = view.getFloat32(r.p, true);
      r.p += 4;
    } else if (f === 3) {
      v = view.getFloat64(r.p, true);
      r.p += 8;
    } else if (f === 4 || f === 5) v = r.varint();
    else if (f === 6) v = zigzag(r.varint());
    else if (f === 7) v = !!r.varint();
    else r.skip(t);
  });
  return v;
}

function readLayer(r, wanted) {
  let name = '';
  let extent = 4096;
  const keys = [];
  const values = [];
  const raw = [];
  const at = r.p;
  r.fields((f, t) => {
    if (f === 1) name = r.string();
    else r.skip(t);
  }); // the name first, to skip quickly
  if (!wanted[name]) return null;
  r.p = at;
  r.fields((f, t) => {
    if (f === 2) raw.push(r.sub());
    else if (f === 3) keys.push(r.string());
    else if (f === 4) values.push(r.sub());
    else if (f === 5) extent = r.varint();
    else r.skip(t);
  });
  const known = keys.map(k => wanted[name].includes(k));
  const read = i => {
    if (values[i] instanceof Reader) values[i] = readValue(values[i]);
    return values[i];
  };
  const features = raw.map(q => {
    let tags = null;
    let shape = null;
    let type = 0;
    q.fields((f, t) => {
      if (f === 2) tags = q.sub();
      else if (f === 3) type = q.varint();
      else if (f === 4) shape = q.sub();
      else q.skip(t);
    });
    const props = {};
    if (tags)
      while (tags.p < tags.end) {
        const k = tags.varint();
        const v = tags.varint();
        if (known[k]) props[keys[k]] = read(v);
      }
    return { type, props, shape };
  });
  return { name, extent, features };
}

/**
 * @param {Object<string,string[]>} wanted  the layers to read, and which properties of their features
 * @returns {Object<string,{extent:number, features:Array}>}
 */
export function readTile(bytes, wanted) {
  const out = {};
  const r = new Reader(bytes);
  r.fields((f, t) => {
    if (f !== 3) return r.skip(t);
    const l = readLayer(r.sub(), wanted);
    if (l) out[l.name] = l;
  });
  return out;
}

/** The corner points of a feature: a list of flat arrays [x, y, x, y, ...] in tile units. */
export function points(feature) {
  if (feature.parts) return feature.parts;
  const r = feature.shape;
  const parts = (feature.parts = []);
  let x = 0;
  let y = 0;
  let line = null;
  if (!r) return parts;
  while (r.p < r.end) {
    const c = r.varint();
    const op = c & 7;
    if (op === 7) continue; // "close": the ring already ends here
    for (let n = c >> 3; n--; ) {
      x += zigzag(r.varint());
      y += zigzag(r.varint());
      if (op === 1) parts.push((line = []));
      line.push(x, y);
    }
  }
  feature.shape = null;
  return parts;
}

/** Twice the signed area. Positive for outer rings, negative for holes. */
export function area2(p) {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return a;
}
