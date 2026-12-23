// A poster is a plain list of coloured shapes. This file draws that list, either onto a canvas
// (screen, PNG) or as an SVG file. Item types:
//   { type: 'shape', rings: [[x, y, x, y, ...], ...], fill, alpha?, stroke?, width?, evenodd?, open? }
//   { type: 'path',  d: 'M0 0L...', x, y, scale, fill, alpha? }                    outlines of letters
//   { type: 'text',  text, x, y, size, fill, anchor }                              letters we have no outline for
//   { type: 'group', items, name?, clip?: rings, alpha?, dx?, dy? }
// A fill is a colour or a gradient: { from: [x, y], to: [x, y], stops: [[0, '#...'], [1, '#...']] }

export const FONTS =
  '"Noto Sans", "Segoe UI", "Helvetica Neue", "Hiragino Sans", "Yu Gothic", "Malgun Gothic", "Microsoft YaHei", "Nirmala UI", system-ui, sans-serif';

function trace(ctx, rings, open) {
  ctx.beginPath();
  for (const p of rings) {
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    if (!open) ctx.closePath();
  }
}

function colour(ctx, fill) {
  if (typeof fill === 'string') return fill;
  const g = ctx.createLinearGradient(...fill.from, ...fill.to);
  for (const [t, c] of fill.stops) g.addColorStop(t, c);
  return g;
}

/** Draws the items onto a canvas. Scale the context first to choose the size. */
export function paint(ctx, items) {
  for (const it of items) {
    const alpha = ctx.globalAlpha;
    if (it.alpha !== undefined) ctx.globalAlpha = alpha * it.alpha;
    if (it.type === 'shape') {
      trace(ctx, it.rings, it.open);
      if (it.fill) {
        ctx.fillStyle = colour(ctx, it.fill);
        ctx.fill(it.evenodd ? 'evenodd' : 'nonzero');
      }
      if (it.stroke) {
        ctx.strokeStyle = it.stroke;
        ctx.lineWidth = it.width;
        ctx.lineJoin = 'round';
        ctx.lineCap = it.open ? 'round' : 'butt';
        ctx.stroke();
      }
    } else if (it.type === 'path') {
      ctx.save();
      ctx.translate(it.x, it.y);
      ctx.scale(it.scale, it.scale);
      ctx.fillStyle = colour(ctx, it.fill);
      ctx.fill(new Path2D(it.d));
      ctx.restore();
    } else if (it.type === 'text') {
      ctx.font = `600 ${it.size}px ${FONTS}`;
      ctx.textAlign = it.anchor === 'middle' ? 'center' : it.anchor || 'start';
      ctx.fillStyle = it.fill;
      ctx.fillText(it.text, it.x, it.y, it.maxWidth);
    } else if (it.type === 'group') {
      ctx.save();
      if (it.dx || it.dy) ctx.translate(it.dx || 0, it.dy || 0);
      if (it.clip) {
        trace(ctx, it.clip);
        ctx.clip();
      }
      paint(ctx, it.items);
      ctx.restore();
    }
    ctx.globalAlpha = alpha;
  }
}

/** Text for an SVG file. A few invisible characters, such as the soft line break of Word, are not allowed in one. */
const esc = s =>
  Array.from(s, c => (/[\p{Cc}\ufffe\uffff]/u.test(c) ? ' ' : /[&<>"']/.test(c) ? `&#${c.charCodeAt(0)};` : c)).join(
    '',
  );
const short = v => {
  const s = String(Math.round(v * 100) / 100);
  return s.startsWith('0.') ? s.slice(1) : s.startsWith('-0.') ? '-' + s.slice(2) : s;
};

/** Path data in tenths of a unit, with relative steps, which keeps the file small. */
function data(rings, open) {
  let out = '';
  for (const p of rings) {
    let x = Math.round(p[0] * 10);
    let y = Math.round(p[1] * 10);
    let line = '';
    out += `M${x} ${y}`;
    for (let i = 2; i < p.length; i += 2) {
      const u = Math.round(p[i] * 10);
      const v = Math.round(p[i + 1] * 10);
      const dx = u - x;
      const dy = v - y;
      if (!dx && !dy) continue;
      line += (line && dx >= 0 ? ' ' : '') + dx + (dy >= 0 ? ' ' : '') + dy;
      x = u;
      y = v;
    }
    if (line) out += 'l' + line;
    if (!open) out += 'z';
  }
  return out;
}

/** The whole poster as an SVG file. */
export function toSvg({ width, height, items }, about = '') {
  const defs = [];
  let id = 0;
  const colour = fill => {
    if (typeof fill === 'string')
      return fill.length === 9
        ? fill.slice(0, 7) + `" fill-opacity="${short(parseInt(fill.slice(7), 16) / 255)}`
        : fill;
    const name = 'g' + id++;
    const [a, b] = [fill.from, fill.to].map(p => p.map(v => short(v * 10)));
    defs.push(
      `<linearGradient id="${name}" gradientUnits="userSpaceOnUse" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}">${fill.stops.map(([t, c]) => `<stop offset="${short(t)}" stop-color="${c.slice(0, 7)}"${c.length === 9 ? ` stop-opacity="${short(parseInt(c.slice(7), 16) / 255)}"` : ''}/>`).join('')}</linearGradient>`,
    );
    return `url(#${name})`;
  };
  const list = items =>
    items
      .map(it => {
        const alpha = it.alpha === undefined ? '' : ` opacity="${short(it.alpha)}"`;
        if (it.type === 'shape')
          return `<path d="${data(it.rings, it.open)}" fill="${it.fill ? colour(it.fill) : 'none'}"${it.evenodd ? ' fill-rule="evenodd"' : ''}${it.stroke ? ` stroke="${it.stroke}" stroke-width="${short(it.width * 10)}" stroke-linejoin="round"${it.open ? ' stroke-linecap="round"' : ''}` : ''}${alpha}/>`;
        if (it.type === 'path')
          return `<path transform="translate(${short(it.x * 10)} ${short(it.y * 10)})scale(${Math.round(it.scale * 1e6) / 1e5})" d="${it.d}" fill="${colour(it.fill)}"${alpha}/>`;
        if (it.type === 'text')
          return `<text x="${short(it.x * 10)}" y="${short(it.y * 10)}" font-size="${short(it.size * 10)}" font-weight="600" font-family="${esc(FONTS)}" text-anchor="${it.anchor || 'start'}" fill="${it.fill}"${alpha}>${esc(it.text)}</text>`;
        let clip = '';
        if (it.clip) {
          const name = 'c' + id++;
          defs.push(`<clipPath id="${name}"><path d="${data(it.clip)}"/></clipPath>`);
          clip = ` clip-path="url(#${name})"`;
        }
        const move =
          it.dx || it.dy ? ` transform="translate(${short((it.dx || 0) * 10)} ${short((it.dy || 0) * 10)})"` : '';
        const name = it.name ? ` id="${it.name}"` : '';
        return `<g${name}${move}${alpha}>${clip ? `<g${clip}>` : ''}${list(it.items)}${clip ? '</g>' : ''}</g>`;
      })
      .join('\n');
  const body = list(items);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(width * 10)} ${Math.round(height * 10)}" width="${Math.round(width)}" height="${Math.round(height)}">\n<title>${esc(about)}</title>\n<defs>${defs.join('')}</defs>\n${body}\n</svg>\n`;
}
