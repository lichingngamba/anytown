// Famous buildings and bridges that plain boxes cannot do justice. They live in data/landmarks.json,
// measured in metres, so that anybody can add the pride of their town. How to: see CONTRIBUTING.md.

import { bearing, distance, RAD, turn } from './geo.js';
import { Solid } from './solids.js';

let list = [];
export const setLandmarks = data => {
  list = data;
};

/** Half the width of a landmark, in metres. */
const wide = ({ cut = [], turned = [] }) =>
  cut.reduce(
    (w, [, p]) => p.reduce((m, v, i) => (i % 2 ? m : Math.max(m, Math.abs(v))), w),
    Math.max(0, ...turned.map(([r]) => r)),
  );

/** Landmarks in sight: where they stand, how tall they are, and which mapped buildings they replace. */
export function findLandmarks(view, reach) {
  const found = [];
  const place = ([lat, lon]) => {
    const d = distance(view.lat, view.lon, lat, lon);
    const a = turn(bearing(view.lat, view.lon, lat, lon) - view.az) * RAD;
    return [d * Math.sin(a), d * Math.cos(a)];
  };
  for (const l of list) {
    const mark = l.bridge ? { ...l, a: place(l.bridge[0]), b: place(l.bridge[1]) } : { ...l, mid: place(l.at) };
    if (l.bridge) mark.mid = [(mark.a[0] + mark.b[0]) / 2, (mark.a[1] + mark.b[1]) / 2];
    const dist = (mark.dist = Math.hypot(...mark.mid));
    const size = (l.high * view.focal) / dist;
    const room = l.bridge ? Math.hypot(mark.a[0] - mark.b[0], mark.a[1] - mark.b[1]) * 1.2 : Math.max(l.high, wide(l));
    if (dist < 120 || dist > Math.max(reach, 30000) || size < 5 || (dist > reach && size < 9)) continue;
    const near = Math.max(80, mark.mid[1]);
    if (mark.mid[1] < -room || Math.abs(mark.mid[0]) > (near * 500) / view.focal + room) continue;
    found.push(mark);
  }
  return found;
}

/** True for mapped buildings that a landmark takes the place of. */
export const replacedBy =
  marks =>
  ([s, d]) =>
    marks.some(m => m.clear && Math.hypot(m.mid[0] - s, m.mid[1] - d) < m.clear);

/** True for spots on a famous bridge, where no ordinary one must be drawn. */
export const onBridge = marks => (s, d) =>
  marks.some(m => {
    if (!m.bridge) return false;
    const dx = m.b[0] - m.a[0];
    const dd = m.b[1] - m.a[1];
    const l = Math.hypot(dx, dd);
    const t = ((s - m.a[0]) * dx + (d - m.a[1]) * dd) / l;
    const off = Math.abs((s - m.a[0]) * dd - (d - m.a[1]) * dx) / l;
    return off < 45 && t > -m.side - 20 && t < l + m.side + 20;
  });

export function drawLandmarks(marks, view, { ground, sun }) {
  const out = [];
  for (const m of marks) {
    if (m.bridge) {
      hang(m);
      continue;
    }
    if (m.mid[1] < 60) continue; // beside or behind us: it only keeps its mapped building away
    const [g, hide] = ground(...m.mid);
    const solid = new Solid(view, sun);
    if (m.mid[1] > 0 && solid.point(...m.mid, g + m.high)[1] > hide) continue; // behind a hill
    if (m.turned) solid.turned(m.mid, m.turned, g, m.accent ? ['roofLit', 'roofShade'] : undefined);
    if (m.cut) cut(solid, m, g);
    out.push({
      dist: m.dist - 6,
      parts: solid.parts,
      tall: (m.high * view.focal) / m.dist,
      whole: true,
      foot: solid.point(...m.mid, g)[1],
      room: wide(m),
    });
  }
  return out;

  /** A flat drawing that always faces the viewer. "left" and "right" are the sides, lit or in the shade. */
  function cut(solid, { mid, cut: shapes, mirror }, base) {
    const k = view.focal / mid[1];
    const [x] = solid.point(...mid, base);
    const day = sun.side < 0 ? 'left' : 'right';
    const tone = t =>
      t === 'left' || t === 'right'
        ? t === day
          ? 'wallLit'
          : 'wallShade'
        : {
            body: 'wallMid',
            dark: 'wallShade',
            light: 'wallLit',
            accent: 'roofLit',
            shade: 'roofShade',
            window: 'windowA',
          }[t];
    const put = (t, p, flip) =>
      solid.parts.push({
        tone: tone(t),
        // the halves of a mirrored drawing overlap a little, or a thin line would stay open between them
        rings: [p.map((v, i) => (i % 2 ? solid.point(...mid, base + v)[1] : x + (v || !mirror ? v * k : -0.4) * flip))],
      });
    for (const [t, p] of shapes) {
      put(t, p, 1);
      if (mirror) put(t === 'left' ? 'right' : t === 'right' ? 'left' : t, p, -1);
    }
  }

  /** A suspension bridge: two towers, the road, and cables hanging in between. */
  function hang({ a, b, high, deck, side, wide = 26, stone }) {
    const [g] = ground(...a);
    const dx = b[0] - a[0];
    const dd = b[1] - a[1];
    const len = Math.hypot(dx, dd);
    const u = [dx / len, dd / len];
    let n = [-u[1], u[0]];
    if (n[0] * a[0] + n[1] * a[1] > 0) n = [-n[0], -n[1]];
    const at = (t, off = 0) => [a[0] + u[0] * t + n[0] * off, a[1] + u[1] * t + n[1] * off];
    const sea = Math.min(g, ground(...b)[0]);
    const lit = stone ? 'wallLit' : 'roofLit';
    const shade = stone ? 'wallShade' : 'roofShade';
    const cable = t =>
      sea +
      (t < 0
        ? deck + (high - deck) * Math.max(0, 1 + t / side)
        : t > len
          ? deck + (high - deck) * Math.max(0, 1 - (t - len) / side)
          : deck + 5 + (high - deck - 5) * ((2 * t) / len - 1) ** 2);
    const sag = t => at(t, wide / 2);
    const piece = Math.max(18, len / 40);
    const from = -side;
    const to = len + side;
    for (let t = from; t < to - 1; t += piece) {
      // road, cable and hangers, piece by piece
      const e = Math.min(to, t + piece);
      const p = sag(t);
      const q = sag(e);
      if (p[1] < 60 || q[1] < 60) continue;
      const s = new Solid(view, sun);
      const px = view.focal / p[1];
      const thin = Math.max(1.6, 0.9 / px);
      const hair = Math.max(0.5, 0.3 / px);
      s.add(
        shade,
        s.point(...p, sea + deck - 7),
        s.point(...q, sea + deck - 7),
        s.point(...q, sea + deck),
        s.point(...p, sea + deck),
      );
      if (view.up > sea + deck)
        s.add(
          'roofFlat',
          s.point(...at(t, wide / 2), sea + deck),
          s.point(...at(e, wide / 2), sea + deck),
          s.point(...at(e, -wide / 2), sea + deck),
          s.point(...at(t, -wide / 2), sea + deck),
        );
      s.add(
        lit,
        s.point(...p, cable(t)),
        s.point(...q, cable(e)),
        s.point(...q, cable(e) + thin),
        s.point(...p, cable(t) + thin),
      );
      const [x, y0] = s.point(...p, sea + deck);
      const y1 = s.point(...p, cable(t))[1];
      if (y0 - y1 > 2)
        s.add(
          lit,
          [x - (hair * px) / 2, y0],
          [x + (hair * px) / 2, y0],
          [x + (hair * px) / 2, y1],
          [x - (hair * px) / 2, y1],
        );
      out.push({ dist: Math.hypot(...at((t + e) / 2)) - 1, parts: s.parts, tall: high * px, whole: true });
    }
    for (const t of [0, len])
      for (const off of [-1, 1]) {
        // two legs per tower, with beams in between
        const p = at(t, (off * wide) / 2);
        if (p[1] < 60) continue;
        const s = new Solid(view, sun);
        const w = Math.max(5, high * 0.036);
        s.block(p, u, w * 1.5, w, sea, sea + high, 'roofFlat');
        if (!stone)
          s.parts.forEach(q => {
            q.tone = q.tone === 'wallShade' ? shade : lit;
          });
        if (off > 0)
          for (const h of [0.45, 0.62, 0.79, 0.955])
            if (high * h > deck + 4) {
              const r = at(t, -wide / 2);
              s.add(
                shade,
                s.point(...p, sea + high * h),
                s.point(...r, sea + high * h),
                s.point(...r, sea + high * (h + 0.045)),
                s.point(...p, sea + high * (h + 0.045)),
              );
            }
        out.push({
          dist: Math.hypot(...p) - (off > 0 ? 3 : 0),
          parts: s.parts,
          tall: (high * view.focal) / p[1],
          whole: true,
        });
      }
  }
}
