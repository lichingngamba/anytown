// The address of the page holds the whole poster, so a link is all you need to share or keep one.

const num = (v, digits) => String(+(+v).toFixed(digits));

export function toLink({ town, spot, words, palette, sky, format, peaks }) {
  const q = new URLSearchParams();
  if (words.title) q.set('title', words.title);
  if (words.caption) q.set('below', words.caption);
  if (!words.where) q.set('where', 'no');
  q.set('town', [num(town.lat, 4), num(town.lon, 4), town.country || ''].join(','));
  q.set('at', num(spot.lat, 5) + ',' + num(spot.lon, 5));
  q.set('look', num(spot.az, 1));
  q.set('wide', num(spot.fov, 1));
  q.set('up', num(spot.eye, 0));
  if (spot.stretch && spot.stretch !== 1) q.set('tall', num(spot.stretch, 2));
  if (spot.reach) q.set('far', num(spot.reach, 0));
  if (spot.sun) q.set('sun', spot.sun < 0 ? 'left' : 'right');
  if (spot.horizon) q.set('horizon', num(spot.horizon, 3));
  q.set('colours', palette);
  q.set('sky', sky);
  if (format !== 'poster') q.set('format', format);
  if (peaks) q.set('names', 'yes');
  return (
    '#' +
    q
      .toString()
      .replace(/%2C/g, ',')
      .replace(/%C2%B7/g, '·')
  );
}

/** Reads such a link. Anything missing or odd is left out, so that a broken link still opens. */
export function fromLink(hash, { palettes, skies, formats }) {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const n = (name, low, high) => {
    const v = q.has(name) ? Number(q.get(name)) : NaN;
    return v >= low && v <= high ? v : undefined;
  };
  const pair = name => {
    const [a, b, c] = (q.get(name) || '').split(',');
    const lat = parseFloat(a);
    const lon = parseFloat(b);
    return Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? { lat, lon, country: /^[A-Z]{2}$/.test(c) ? c : '' } : null;
  };
  const one = (name, list) => {
    const v = q.get(name);
    return v !== null && Object.hasOwn(list, v) ? v : undefined;
  };
  const out = {
    find: q.get('find') || '',
    palette: one('colours', palettes),
    sky: one('sky', skies),
    format: one('format', formats),
    peaks: q.get('names') === 'yes',
  };
  const at = pair('at');
  const town = pair('town') || at;
  if (!at) return out;
  const clip = s => (s || '').slice(0, 60);
  return {
    ...out,
    town: { ...town, name: clip(q.get('title')) },
    words: { title: clip(q.get('title')), caption: clip(q.get('below')), where: q.get('where') !== 'no' },
    spot: {
      lat: at.lat,
      lon: at.lon,
      country: town.country,
      az: n('look', -360, 720) ?? 0,
      fov: n('wide', 10, 100) ?? 38,
      eye: n('up', 1, 4000) ?? 60,
      stretch: n('tall', 0.5, 3) ?? 1,
      reach: n('far', 500, 12000) ?? 6000,
      ...(q.has('sun') && { sun: q.get('sun') === 'left' ? -1 : 1 }),
      ...(n('horizon', 0.3, 0.8) && { horizon: n('horizon', 0.3, 0.8) }),
    },
  };
}
