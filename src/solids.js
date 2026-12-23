// Simple solid shapes, turned into flat coloured faces: blocks, spires and everything round.
// Positions are [side, depth] in metres as seen by the viewer, heights are metres above the sea.

/** Which way the light comes from, seen from above: [side, depth]. */
export const lightFrom = sun => {
  const l = Math.hypot(0.76, 0.22);
  return [(0.76 * sun.side) / l, -0.22 / l];
};
export const wallTone = l => (l > 0.42 ? 'wallLit' : l < 0.02 ? 'wallShade' : 'wallMid');

export class Solid {
  constructor(view, sun) {
    this.view = view;
    this.sun = sun;
    this.light = lightFrom(sun);
    this.parts = [];
  }

  point(side, depth, high) {
    return [this.view.x(side, depth), this.view.y(high, depth, Math.hypot(side, depth))];
  }
  add(tone, ...points) {
    this.parts.push({ tone, rings: [points.flat()] });
    return this;
  }

  /** The sides of a block that face us: [corner a, corner b, how much light they get]. */
  sides([s, d], [ux, uy], long, wide) {
    const c = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([i, j]) => [
      s + ((ux * long) / 2) * i - ((uy * wide) / 2) * j,
      d + ((uy * long) / 2) * i + ((ux * wide) / 2) * j,
    ]);
    return c
      .map((a, i) => [a, c[(i + 1) % 4], i])
      .filter(([a, b]) => {
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        return (m[0] - s) * m[0] + (m[1] - d) * m[1] < 0;
      })
      .map(([a, b]) => {
        const n = [(a[0] + b[0]) / 2 - s, (a[1] + b[1]) / 2 - d];
        const l = Math.hypot(...n) || 1;
        return [a, b, (n[0] * this.light[0] + n[1] * this.light[1]) / l];
      });
  }

  block(mid, axis, long, wide, low, high, roof = 'roofFlat') {
    for (const [a, b, l] of this.sides(mid, axis, long, wide))
      this.add(
        wallTone(l),
        this.point(...a, low),
        this.point(...b, low),
        this.point(...b, high),
        this.point(...a, high),
      );
    if (roof && this.view.up > high) {
      const [u, v] = axis;
      const c = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([i, j]) =>
        this.point(
          mid[0] + ((u * long) / 2) * i - ((v * wide) / 2) * j,
          mid[1] + ((v * long) / 2) * i + ((u * wide) / 2) * j,
          high,
        ),
      );
      this.add(roof, ...c);
    }
    return this;
  }

  /** A pointed roof over a block. */
  spire(mid, axis, long, wide, low, high) {
    const tip = this.point(...mid, high);
    for (const [a, b, l] of this.sides(mid, axis, long, wide))
      this.add(l > 0.05 ? 'roofLit' : 'roofShade', this.point(...a, low), this.point(...b, low), tip);
    return this;
  }

  /** Anything round, given as [[radius, height above the base], ...] from the bottom to the top. */
  turned(mid, profile, base, [lit, shade] = ['wallLit', 'wallShade']) {
    const k = this.view.focal / mid[1];
    const [x] = this.point(...mid, base);
    const ys = profile.map(([, h]) => this.point(...mid, base + h)[1]);
    const split = -0.12 * this.sun.side;
    const half = side => {
      const p = [];
      profile.forEach(([r], i) => p.push(x + side * r * k, ys[i]));
      for (let i = profile.length - 1; i >= 0; i--) p.push(x + split * profile[i][0] * k, ys[i]);
      return p;
    };
    this.parts.push({ tone: shade, rings: [half(-this.sun.side)] }, { tone: lit, rings: [half(this.sun.side)] });
    return this;
  }
}

/** Points along a half circle or a more pointed dome, for turned(). */
export function domeProfile(radius, low, high, { onion = 0, steps = 9 } = {}) {
  const p = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r =
      Math.cos((t * Math.PI) / 2) ** (onion ? 0.75 : 1) * (1 + onion * Math.sin(Math.PI * Math.min(1, t * 1.6)));
    p.push([radius * r, low + (high - low) * (onion ? t ** 0.92 : Math.sin((t * Math.PI) / 2))]);
  }
  return p;
}
