// Finds towns by name in the list that comes with the page (made by tools/make_towns.py).

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryOf = code => {
  try {
    return countryNames.of(code);
  } catch {
    return code;
  }
};
const COUNTRIES = {
  uk: 'GB',
  britain: 'GB',
  'great britain': 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  us: 'US',
  usa: 'US',
  america: 'US',
  uae: 'AE',
  holland: 'NL',
  turkey: 'TR',
  'czech republic': 'CZ',
  korea: 'KR',
  macau: 'MO',
  burma: 'MM',
  'ivory coast': 'CI',
};

/** What people in three countries write after the name of a town: "Austin, TX", "Calgary, AB", "Sydney, NSW". */
const STATES = {
  US: `AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|
    DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|
    KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|
    MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|
    NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|
    SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|
    WV West Virginia|WI Wisconsin|WY Wyoming`,
  CA: `AB Alberta|BC British Columbia|MB Manitoba|NB New Brunswick|NL Newfoundland and Labrador|NS Nova Scotia|
    NT Northwest Territories|NU Nunavut|ON Ontario|PE Prince Edward Island|QC Quebec|SK Saskatchewan|YT Yukon`,
  AU: `ACT Australian Capital Territory|NSW New South Wales|NT Northern Territory|QLD Queensland|SA South Australia|
    TAS Tasmania|VIC Victoria|WA Western Australia`,
};
const regionsCalled = {}; // wa: ['US Washington', 'AU Western Australia']
for (const [country, list] of Object.entries(STATES))
  for (const [, code, name] of list.matchAll(/([A-Z]+) ([^|]+)/g)) {
    regionsCalled[code.toLowerCase()] ??= [];
    regionsCalled[code.toLowerCase()].push(`${country} ${name}`);
  }

const LETTERS = {
  ß: 'ss',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  æ: 'ae',
  œ: 'oe',
  ı: 'i',
  ð: 'd',
  þ: 'th',
};
const WORDS = {
  saint: 'st',
  sankt: 'st',
  sainte: 'ste',
  mount: 'mt',
  fort: 'ft',
};
/** Makes different ways to write a name the same: "Zürich" and "zurich", "St. Moritz" and "Sankt Moritz", "King's" and "Kings". */
export const fold = s =>
  s
    .normalize('NFD')
    .replace(/\p{M}|\./gu, '')
    .toLowerCase()
    .replace(/[’‘ʼ`]/g, "'")
    .replace(/'s\b/g, 's')
    .replace(/[-‐–]/g, ' ')
    .replace(/[ßøłđæœıðþ]/g, c => LETTERS[c])
    .replace(/\b(?:sainte?|sankt|mount|fort)\b/g, w => WORDS[w]);

/** How many letters are wrong, missing, too many or swapped. Gives up above `most`. */
function slips(a, b, most) {
  let older = [];
  let old = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(old[j] + 1, row[j - 1] + 1, old[j - 1] + same);
      if (same && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    if (Math.min(...row) > most) return Infinity;
    older = old;
    old = row;
  }
  return old[b.length];
}

/** The name that people typed, properly written, if it is another one than ours. Short forms such as NYC do not count. */
function typed(text, name, others) {
  const other = others.find(o => fold(o) === text && !/^[A-Z.]{2,6}$/.test(o));
  if (!other) return;
  const starts = [...name.matchAll(/[ -]/g)].map(m => name.slice(0, m.index));
  return starts.find(s => fold(s) === text) || other; // "Chamonix" is how Chamonix-Mont-Blanc begins
}

/** Is this the town that the text means? Before the list of small towns has arrived, the name must be the same. */
export const isSure = (town, text, early) =>
  !!town && !town.guess && (!early || !!town.own || fold(town.name) === fold(text.split(',')[0]).trim());

export class Towns {
  constructor() {
    this.lists = [];
    this.regions = [];
  }

  /** Adds one file of towns. The first file starts with the names of the regions. */
  add(text) {
    const lines = text.trimEnd().split('\n');
    if (!this.lists.length) this.regions = lines.shift().split('|');
    const keys = lines.map(l => {
      const b = l.lastIndexOf('|');
      const tail = l.slice(b + 1);
      return fold(l.slice(0, l.indexOf('|')) + (/^\d+$/.test(tail) ? '' : ',' + tail));
    });
    this.lists.push({ lines, keys });
    return this;
  }

  read(line) {
    const [name, country, region, lat, lon, thousands, others = ''] = line.split('|');
    return {
      name,
      country,
      countryName: countryOf(country),
      region: this.regions[region] || '',
      lat: +lat,
      lon: +lon,
      people: thousands * 1000,
      others: others ? others.split(',') : [],
    };
  }

  /**
   * Towns that match, the most likely first. "paris, texas", "paris texas" and "paris, tx" work too.
   * `own` is the name people typed if it is another one than ours: Firenze for Florence, or Москва for Moscow.
   * If there is no such town, it gives those with a similar name and marks them with `guess`.
   */
  find(text, most = 7) {
    const [name, where = ''] = fold(text)
      .split(',')
      .map(s => s.trim().replace(/\s+/g, ' '));
    const place = where.replace(/^the /, '');
    if (!name) return [];
    const cut = name.lastIndexOf(' ');
    const ways = [[name, place]];
    if (!place && cut > 0) ways.push([name.slice(0, cut), name.slice(cut + 1)]);
    const answer = (lines, n, p, guess) =>
      this.sort(lines, p)
        .slice(0, most)
        .map(({ others, score, ...t }) => ({
          ...t,
          ...(guess && { guess }),
          own: fold(t.name) === n ? undefined : typed(n, t.name, others),
        }));
    let found = [];
    for (const [n, p] of ways) if (!found.length) found = answer(this.matches(n), n, p);
    for (const [n, p] of ways) if (!found.length) found = answer(this.similar(n), n, p, true);
    // Leave out the words we do not know: "Grand Canyon National Park", "Austin, Texxas".
    for (let n = place ? name : name.slice(0, Math.max(0, cut)); !found.length && n.length > 3; ) {
      found = answer(this.matches(n, true), n, '', true);
      if (!found.length) found = answer(this.similar(n), n, '', true);
      n = n.slice(0, Math.max(0, n.lastIndexOf(' ')));
    }
    return found;
  }

  /** Lines in which the text occurs, with marks for how well it fits. */
  matches(name, wholeWords = false) {
    const found = [];
    for (const { lines, keys } of this.lists)
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        let at = key.indexOf(name);
        let best = 0;
        if (at < 0) continue;
        const main = key.indexOf(',') < 0 ? key.length : key.indexOf(',');
        for (; at >= 0; at = key.indexOf(name, at + 1)) {
          // the best place where the text occurs
          const end = at + name.length;
          const whole = end === key.length || key[end] === ',';
          if (wholeWords && !whole && key[end] !== ' ') continue;
          const start = at === 0 || key[at - 1] === ',';
          const s =
            at < main
              ? start
                ? whole
                  ? 3
                  : 1.5
                : /[ ']/.test(key[at - 1])
                  ? 0.4
                  : 0
              : start
                ? whole
                  ? 2.7
                  : 0.6
                : 0;
          if (s > best) best = s;
        }
        if (best) found.push([best, lines[i]]);
      }
    return found;
  }

  /** Lines with a name that is one or two slips of the pen away: "insbruck", "san fransisco". */
  similar(name) {
    const most = name.length < 5 ? 0 : name.length < 8 ? 1 : 2;
    const found = [];
    if (most)
      for (const { lines, keys } of this.lists)
        for (let i = 0; i < keys.length; i++) {
          const key = keys[i];
          let low = Infinity;
          for (let at = 0, end; at < key.length; at = end + 1) {
            end = key.indexOf(',', at);
            if (end < 0) end = key.length;
            if (key[at] === name[0] && Math.abs(end - at - name.length) <= most)
              low = Math.min(low, slips(name, key.slice(at, end), most) + (at ? 0.5 : 0));
          }
          if (low <= most + 0.5) found.push([3 - 1.5 * low, lines[i]]);
        }
    return found;
  }

  /** Reads the lines and puts the most likely towns first: a good match, many people, in the right state or country. */
  sort(found, place) {
    const states = regionsCalled[place] || [];
    const country = COUNTRIES[place] || place.toUpperCase();
    return found
      .map(([score, line]) => {
        const t = this.read(line);
        const right = states.includes(`${t.country} ${t.region}`);
        const region = fold(t.region);
        const fits =
          !place ||
          right ||
          t.country === country ||
          fold(t.countryName).startsWith(place) ||
          region.startsWith(place) ||
          (region && place.startsWith(region + ' ')); // "Cluj County", "New York State"
        return (
          fits && {
            ...t,
            score: score + Math.log10(Math.max(500, t.people)) + (right ? 1.5 : 0),
          }
        );
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);
  }

  /** The town a point belongs to, so that a place without a name can borrow one. Big towns reach further than their suburbs. */
  nearest({ lat, lon }) {
    let best = null;
    let low = Infinity;
    let kilometres = 0;
    const k = Math.cos((lat * Math.PI) / 180);
    for (const { lines } of this.lists)
      for (const line of lines) {
        const p = line.split('|', 6);
        const dx = Math.abs(p[4] - lon);
        const d = 111.2 * Math.hypot(p[3] - lat, Math.min(dx, 360 - dx) * k);
        const away = d - 0.126 * Math.sqrt(p[5]);
        if (away < low) {
          low = away;
          best = line;
          kilometres = d;
        }
      }
    if (!best) return null;
    const { others, ...t } = this.read(best);
    return { ...t, kilometres };
  }
}

const NUMBER = '(-?\\d{1,3}(?:\\.\\d+)?)';
const LINKS = [
  `[?&#/](?:q|query|ll|sll|center|destination|cp)=(?:loc:)?${NUMBER}[,~+ ]+${NUMBER}`, // Google, Apple, Bing
  `[?&]m?lat=${NUMBER}&m?lon=${NUMBER}`, // a pin on OpenStreetMap
  `!3d${NUMBER}!4d${NUMBER}`, // the pin of a Google link, better than the middle of its map
  `@${NUMBER},${NUMBER}`,
  `map=[\\d.]+/${NUMBER}/${NUMBER}`,
  `^geo:${NUMBER},${NUMBER}`,
].map(p => new RegExp(p));
const PLAIN = new RegExp(`^([NS]?) ?${NUMBER} ?([NS]?)[,; ]+([EW]?) ?${NUMBER} ?([EW]?)$`);

/** Reads coordinates in the ways people write them, or a link from a map. */
export function readPlace(text) {
  const plain = text.trim().replace(/%2C/gi, ',').replace(/−/g, '-');
  let found;
  for (const link of LINKS) if (!found) found = plain.match(link)?.slice(1);
  if (!found) {
    const tidy = plain
      .toUpperCase()
      .replace(/(\d),(\d+)(?=\D+\d+,\d)/, '$1.$2') // 46,02 7,74 with decimal commas
      .replace(/(\d+\.\d+\D+\d+),(\d+)/, '$1.$2')
      .replace(/([NSEW] ?\d+)[°º] ?(\d+\.\d+)(?![\d.°º'′’])/g, "$1°$2'") // N 46° 01.250, as on a GPS
      .replace(
        /(\d+)\s*[°º]\s*(\d+(?:\.\d+)?)\s*['′’]\s*(?:(\d+(?:\.\d+)?)\s*(?:["″”]|''|’’|′′)\s*)?/g,
        (_, d, m, s = 0) => (+d + m / 60 + s / 3600).toFixed(6) + ' ',
      )
      .replace(/[°º]/g, '')
      .replace(/^[([]|[)\]]$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const m = tidy.match(PLAIN);
    if (!m) return null;
    const [, ns, lat, sn, ew, lon, we] = m;
    found = [ns + sn === 'S' ? -lat : lat, ew + we === 'W' ? -lon : lon];
  }
  const [lat, lon] = found.map(Number);
  return Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
