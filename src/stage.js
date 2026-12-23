// Shows the poster. A new view pops up sheet by sheet, like a page in a pop-up book.

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const springy = t => {
  const s = 1.15;
  const u = t - 1;
  return 1 + (s + 1) * u ** 3 + s * u * u;
};
const smooth = t => t * t * (3 - 2 * t);

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.run = 0;
    this.last = null;
    // The graphics card may forget the picture, for example while the computer sleeps.
    canvas.addEventListener('contextrestored', () => this.last && this.ctx.drawImage(this.last, 0, 0));
  }

  /** Pixels the poster needs on this screen. */
  get pixels() {
    return Math.round(Math.min(2200, this.canvas.clientWidth * Math.min(2.5, devicePixelRatio || 1)));
  }

  resize(image) {
    if (this.canvas.width !== image.width || this.canvas.height !== image.height) {
      this.canvas.width = image.width;
      this.canvas.height = image.height;
      return true;
    }
  }

  /** Runs draw(milliseconds) on every frame until it returns true. A newer animation stops an older one. */
  play(draw) {
    const mine = ++this.run;
    const start = performance.now();
    return new Promise(done => {
      const frame = now => {
        if (mine !== this.run) return done(false);
        if (draw(Math.max(0, now - start))) return done(true);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }

  put(image) {
    this.run++;
    this.resize(image);
    this.ctx.globalAlpha = 1;
    this.ctx.drawImage(image, 0, 0);
    this.last?.close?.();
    this.last = image;
  }

  clear() {
    this.run++;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.last?.close?.();
    this.last = null;
  }

  /** Fades from the old picture to the new one. */
  async fade(image, time = 260) {
    if (!this.last || calm.matches || document.hidden || this.resize(image)) return this.put(image);
    const old = this.last;
    const { ctx, canvas } = this;
    const whole = await this.play(t => {
      const k = Math.min(1, t / time);
      ctx.globalAlpha = 1;
      ctx.drawImage(old, 0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = smooth(k);
      ctx.drawImage(image, 0, 0);
      ctx.globalAlpha = 1;
      return k === 1;
    });
    if (whole) {
      old.close?.();
      this.last = image;
    } else image.close?.();
  }

  /** sheets: [{ name, dist, image }] from the back to the front; `about.edge` is the paper border as a share of the width. */
  async popUp({ sheets, whole, paper, edge }) {
    if (calm.matches || document.hidden || !sheets.length) {
      sheets.forEach(s => s.image.close());
      return this.put(whole);
    }
    const old = this.resize(whole) ? null : this.last;
    const { ctx, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    const m = edge * W;
    const land = sheets.filter(s => s.name === 'land').length;
    const end = 500 + land * 110 + 1000;
    let k = 0;
    for (const s of sheets) s.start = s.name === 'land' ? 250 + 110 * k++ : 0;
    const finished = await this.play(t => {
      ctx.globalAlpha = 1;
      if (old && t < 500) ctx.drawImage(old, 0, 0, W, H);
      else {
        ctx.fillStyle = paper;
        ctx.fillRect(0, 0, W, H);
      }
      for (const { name, start, image } of sheets) {
        const u = Math.min(1, Math.max(0, (t - start) / (name === 'land' ? 900 : 450)));
        if (!u) continue;
        ctx.globalAlpha =
          name === 'land' ? 1 : name === 'peaks' ? Math.min(1, Math.max(0, (t - end + 500) / 400)) : smooth(u);
        ctx.drawImage(image, 0, name === 'land' ? (1 - springy(u)) * H * 0.55 : 0, W, H);
      }
      ctx.globalAlpha = 1;
      if (m) {
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        ctx.rect(m, m, W - 2 * m, H - 2 * m);
        ctx.fillStyle = paper;
        ctx.fill('evenodd');
      }
      return t > end;
    });
    sheets.forEach(s => s.image.close());
    if (finished) {
      ctx.drawImage(whole, 0, 0);
      this.last?.close?.();
      this.last = whole;
    } else whole.close?.();
  }
}
