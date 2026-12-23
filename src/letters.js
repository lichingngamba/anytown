// Sets text with ready-made letter outlines, so a poster looks the same everywhere and needs no font.

import { FONTS } from './paint.js';

const ALIKE = { ʻ: '‘', ʿ: '‘', '`': '‘', ʼ: '’', ʾ: '’', '[': '(', ']': ')' }; // for signs we have no outline for
const ruler = globalThis.OffscreenCanvas && new OffscreenCanvas(1, 1).getContext('2d');
let fonts = null;
export const setLetters = data => {
  fonts = data;
};

/** Finds a letter, or the same letter without its accent. Returns null when we cannot draw it at all. */
function find(font, ch) {
  if (!font.glyphs[ch] && ALIKE[ch]) ch = ALIKE[ch];
  if (font.glyphs[ch]) return [ch, font.glyphs[ch]];
  const plain = ch.normalize('NFD')[0];
  if (font.glyphs[plain]) return [plain, font.glyphs[plain]];
  if (/\p{M}|\p{Cf}/u.test(ch)) return ['', [0, '']];
  return /\p{S}|\p{P}/u.test(ch) ? ['', [1250, '', ch]] : null; // a heart or a star comes from a font of the system
}

/**
 * @param {object} o
 * @param {string} o.font     'title' or 'small'
 * @param {number} o.size     height of a capital letter
 * @param {number} o.spacing  extra room between letters, as a share of the size
 * @returns {{items: Array, width: number}}
 */
export function write(
  text,
  { font: name, x, y, size, spacing = 0, anchor = 'middle', fill, maxWidth = Infinity, alpha },
) {
  const font = fonts[name];
  text = text.replace(/[\s\p{Cc}]/gu, ' ').replace(/[\u2010\u2011]/g, '-'); // pasted text brings all kinds of spaces
  const found = [...text].map(ch => find(font, ch));
  if (found.includes(null)) {
    // a script we have no outlines for, such as Arabic or Japanese
    let wide = [...text].reduce((w, ch) => w + (ch.codePointAt(0) > 0x2e80 ? 1 : 0.62), 0) * size * 1.35;
    let k = Math.min(1, maxWidth / wide);
    if (ruler) {
      ruler.font = `600 ${size * 1.35}px ${FONTS}`;
      const { width, actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = ruler.measureText(text);
      wide = width;
      k = Math.min(1, maxWidth / wide, (size * 1.12) / (above + below)); // as tall as our own letters with an accent
      y -= Math.max(0, below * k - size * 0.04); // and nothing hangs into the line below
    }
    return {
      width: wide * k,
      items: [
        {
          type: 'text',
          text,
          x,
          y,
          size: size * 1.35 * k,
          fill,
          anchor,
          alpha,
          maxWidth: maxWidth === Infinity ? undefined : maxWidth,
        },
      ],
    };
  }
  const steps = [];
  let w = 0;
  let last = '';
  for (const [ch, [advance, d, symbol]] of found) {
    w += font.pairs[last + ch] || 0;
    steps.push([symbol ? w + advance / 2 : w, d, symbol]);
    w += advance ? advance + spacing * 1000 : 0;
    last = ch;
  }
  w -= spacing * 1000;
  const k = Math.min(size / 1000, maxWidth / w);
  const x0 = anchor === 'middle' ? x - (w * k) / 2 : anchor === 'end' ? x - w * k : x;
  return {
    width: w * k,
    size: k * 1000,
    items: steps
      .filter(([, d, symbol]) => d || symbol)
      .map(([at, d, symbol]) =>
        symbol
          ? { type: 'text', text: symbol, x: x0 + at * k, y, size: k * 1250, fill, anchor: 'middle', alpha }
          : { type: 'path', d, x: x0 + at * k, y, scale: k, fill, alpha },
      ),
  };
}
