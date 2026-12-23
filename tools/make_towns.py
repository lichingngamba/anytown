"""Makes data/towns-1.txt and data/towns-2.txt, the list behind the search box.

    python tools/make_towns.py FOLDER

FOLDER holds four files from https://download.geonames.org/export/dump/ (GeoNames, CC BY 4.0):
cities500.txt, admin1CodesASCII.txt, countryInfo.txt and alternateNamesV2.zip.

One town per line, the biggest first:  name|country|region|lat|lon|thousands of people|other names
The first line of towns-1.txt holds the region names. Towns with fewer than 15,000 people are in towns-2.txt.
Famous places that GeoNames does not count as towns, and nicknames of towns, are added from extra-places.txt.
Regions with a wrong or a clumsy name get a better one from region-names.txt.
"""
import collections, gzip, io, os, re, sys, unicodedata, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GONE = {'PPLH', 'PPLQ', 'PPLW', 'PPLCH'}                     # historical, abandoned, destroyed
SPLIT = 15000
REMARK = re.compile(r' ?(\[.*|\(historical\)|\([^)]*)$')       # at the end of a name: [Fraccionamiento], (historical), an open bracket
UNFIT = re.compile(r'\||\?|DUPLICATE OF|\bCERESO\b|^Ninguno ', re.I)   # our own separator, lost letters, notes, prisons, places without a name
FAMOUS, WORLD = 150000, 'en de fr es it pt nl pl ru ja zh ar'.split()   # big cities can also be found in these languages

# On a poster "Cluj · Romania" looks better than "Cluj County · Romania". But "Free State" must stay as it is.
FRONT = re.compile('^(Urban |City )?(Municipality|County|City|Borough|Region|State|Republic) of ')
OFFICE = set('Province County Governorate Oblast Department District Municipality Voivodeship Division Prefecture Region State Krai Republic Parish'.split())
NEEDED = set('''North South East West Northern Southern Eastern Western Central Northeastern Southeastern Capital Federal Free Autonomous
    Regional Bohemian Moravian-Silesian Peoples' Midlands Chuvash Gulf Plateau Rivers River Niger'''.split())


def fold(s): return ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if not unicodedata.combining(c))


def tidy(name): return REMARK.sub('', ' '.join(name.replace('_', ' ').split()))


def notes(name):
    """The lines of a file next to this one, without the comments."""
    for line in open(os.path.join(ROOT, 'tools', name), encoding='utf-8'):
        if line.strip() and not line.startswith('#'): yield line.rstrip('\n')


def main(folder):
    path = lambda name: os.path.join(folder, name)
    regions, languages = {}, {}
    for line in open(path('admin1CodesASCII.txt'), encoding='utf-8'):
        code, name, *_ = line.rstrip('\n').split('\t'); regions[code] = name.replace('ǝ', 'ə')   # a similar, but wrong letter in Azerbaijan
    official, plain = {(code[:2], name): code for code, name in regions.items()}, {}
    for code, name in regions.items():
        *words, last = FRONT.sub('', name).split(' ')
        plain[code] = ' '.join(words if words and last in OFFICE and words[-1] not in NEEDED else [*words, last])
    taken = collections.Counter((code[:2], name) for code, name in plain.items())
    for code, name in plain.items():
        if taken[code[:2], name] == 1: regions[code] = name       # two regions of a country never get the same name
    code_of = {**official, **{(code[:2], name): code for code, name in regions.items()}}
    for line in notes('region-names.txt'):
        country, old, new = line.split('|')
        if (country, old) not in code_of: sys.exit(f'region-names.txt: {country} has no region called {old}')
        if code_of.get((country, new), code_of[country, old]) != code_of[country, old]: sys.exit(f'region-names.txt: {country} has two regions called {new}')
        regions[code_of[country, old]] = new; code_of[country, new] = code_of[country, old]
    for line in open(path('countryInfo.txt'), encoding='utf-8'):
        if line.startswith('#'): continue
        f = line.split('\t'); spoken = [l.split('-')[0] for l in f[15].split(',') if l]
        languages[f[0]] = set(spoken if f[0] == 'IN' else spoken[:3])

    rows = {}
    for line in open(path('cities500.txt'), encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if f[7] in GONE or UNFIT.search(f[1]): continue
        rows[f[0]] = dict(people=int(f[14]), name=tidy(f[1]), country=f[8], region=f'{f[8]}.{f[10]}', lat=float(f[4]), lon=float(f[5]), more=[])

    with zipfile.ZipFile(path('alternateNamesV2.zip')) as z, z.open('alternateNamesV2.txt') as raw:
        for line in io.TextIOWrapper(raw, encoding='utf-8'):
            f = line.rstrip('\n').split('\t'); town = rows.get(f[1])
            if not town or f[6] == '1' or f[7] == '1' or UNFIT.search(f[3]) or ',' in f[3] or len(f[3]) > 40: continue
            language = f[2].split('-')[0]; home = language in languages.get(town['country'], ())
            if home or (town['people'] >= FAMOUS and language in WORLD): town['more'].append((not home, f[4] != '1', tidy(f[3])))

    # Famous villages, mountains and sights that are missing above, and more names for towns.
    called = {}
    for town in rows.values(): called.setdefault(town['name'], []).append(town)
    for line in notes('extra-places.txt'):
        name, country, region, *rest = line.lstrip('+').split('|'); code = code_of.get((country, region), '')
        if line.startswith('+'):
            same = [t for t in called.get(name, []) if t['country'] == country and (not region or t['region'] == code)]
            if not same: sys.exit(f'extra-places.txt: there is no {name} in {region or country}')
            max(same, key=lambda t: t['people'])['more'] += [(False, False, o) for o in rest[0].split(',')]
            continue
        if region and not code:
            if region not in called and region not in rows: sys.exit(f'extra-places.txt: {region} is neither a region of {country} nor a town')
            code = f'in {region}'; regions[code] = region       # a sight: the town stands in for the region
        lat, lon, rank, *more = rest
        rows[name] = dict(people=max(int(rank) * 1000, SPLIT), shown=int(rank), name=name, country=country, region=code, lat=float(lat), lon=float(lon), more=[(False, False, o) for o in (more[0].split(',') if more else [])])

    towns = sorted(rows.values(), key=lambda t: (-t['people'], t['name']))
    used = sorted({t['region'] for t in towns if t['region'] in regions}); index = {c: i for i, c in enumerate(used)}
    short = lambda v: f'{v:.3f}'.rstrip('0').rstrip('.')
    parts = [['|'.join(regions[c] for c in used)], []]
    for t in towns:
        seen, more = {fold(t['name']), ''}, []
        for _, _, other in sorted(t['more'], key=lambda m: m[:2]):
            if fold(other) not in seen: seen.add(fold(other)); more.append(other)
        parts[t['people'] < SPLIT].append('|'.join([t['name'], t['country'], str(index.get(t['region'], '')), short(t['lat']), short(t['lon']), str(t.get('shown', round(t['people'] / 1000))), ','.join(more[:14])]).rstrip('|'))
    for i, lines in enumerate(parts, 1):
        body = ('\n'.join(lines) + '\n').encode(); out = os.path.join(ROOT, 'data', f'towns-{i}.txt')
        with open(out, 'wb') as f: f.write(body)
        print(f'{os.path.relpath(out, ROOT)}: {len(lines):,} lines, {len(body) // 1024:,} KB, {len(gzip.compress(body)) // 1024:,} KB as sent')


if __name__ == '__main__':
    if len(sys.argv) != 2: sys.exit(__doc__)
    main(sys.argv[1])
