"""Turns the two fonts into plain outlines (data/letters.json), so posters need no font at all.

    pip install fonttools brotli
    python tools/make_letters.py

Also writes the small web fonts used by the page itself.
"""
import json, os, re
from fontTools.pens.basePen import BasePen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UPPER = ('ABCDEFGHIJKLMNOPQRSTUVWXYZÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞĀĂĄĆĈĊČĎĐĒĔĖĘĚĜĞĠĢĤĦĨĪĬĮİĴĶĹĻĽĿŁŃŅŇŌŎŐŒŔŖŘŚŜŞŠŢŤŦŨŪŬŮŰŲŴŶŸŹŻŽȘȚƏ'
         'ẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴỶỸƠƯ')
OTHER = '0123456789 .,:;!?&/()+-–—·•°\'"’‘“”ʼ'


class Outline(BasePen):
    """Writes a glyph as SVG path data with whole numbers, y pointing down."""
    def __init__(self, glyphs, scale):
        super().__init__(glyphs); self.out = []; self.k = scale
    def p(self, *points): return ' '.join(f'{round(x * self.k)} {round(-y * self.k)}' for x, y in points)
    def _moveTo(self, a): self.out.append('M' + self.p(a))
    def _lineTo(self, a): self.out.append('L' + self.p(a))
    def _curveToOne(self, a, b, c): self.out.append('C' + self.p(a, b, c))
    def _qCurveToOne(self, a, b): self.out.append('Q' + self.p(a, b))
    def _closePath(self): self.out.append('Z')


def kerning(font, names):
    """Pairs of letters that should sit closer together or further apart."""
    pairs, done = {}, set()
    for lookup in font['GPOS'].table.LookupList.Lookup:
        for table in lookup.SubTable:
            if table.LookupType == 9: table = table.ExtSubTable
            if table.LookupType != 2: continue
            for i, first in enumerate(table.Coverage.glyphs):
                if first not in names: continue
                if table.Format == 1:
                    for r in table.PairSet[i].PairValueRecord:
                        if r.SecondGlyph in names and (first, r.SecondGlyph) not in done: done.add((first, r.SecondGlyph)); pairs[first, r.SecondGlyph] = getattr(r.Value1, 'XAdvance', 0) if r.Value1 else 0
                else:
                    row = table.Class1Record[table.ClassDef1.classDefs.get(first, 0)].Class2Record
                    for second in names:
                        if (first, second) in done: continue
                        v = row[table.ClassDef2.classDefs.get(second, 0)].Value1; x = getattr(v, 'XAdvance', 0) if v else 0
                        if x: done.add((first, second)); pairs[first, second] = x
    return pairs


def letters(path, characters, **axes):
    """Everything is scaled so that a capital letter is exactly 1000 units tall."""
    font = instantiateVariableFont(TTFont(path), axes); cmap = font.getBestCmap(); glyphs = font.getGlyphSet()
    box = BoundsPen(glyphs); glyphs[cmap[ord('H')]].draw(box); k = 1000 / box.bounds[3]; out = {}
    for ch in characters:
        if ord(ch) not in cmap: continue
        g = glyphs[cmap[ord(ch)]]; pen = Outline(glyphs, k); g.draw(pen); out[ch] = [round(g.width * k), ''.join(pen.out)]
    names = {cmap[ord(ch)]: ch for ch in reversed(characters) if ord(ch) in cmap and ord(ch) < 0x180}
    pairs = {names[a] + names[b]: round(v * k) for (a, b), v in sorted(kerning(font, names).items()) if abs(v * k) >= 8}
    return {'glyphs': out, 'pairs': pairs}


def web_font(path, target, characters, name=None, **axes):
    """A small copy for the page. "Josefin Sans" is a reserved name: a changed copy must be called something else."""
    font = instantiateVariableFont(TTFont(path), axes) if axes else TTFont(path); o = Options(); o.flavor = 'woff2'; o.layout_features = ['kern', 'liga', 'mark', 'ccmp']
    s = Subsetter(o); s.populate(text=characters); s.subset(font); font.flavor = 'woff2'
    if name:
        for r in font['name'].names:
            if r.nameID in (1, 3, 4, 16): r.string = name
            elif r.nameID: r.string = re.sub(r'Josefin ?Sans(Roman)?', name.replace(' ', ''), str(r))   # 0 is the copyright
    font.save(target)


if __name__ == '__main__':
    fonts = os.path.join(ROOT, 'fonts'); gothic, josefin = os.path.join(fonts, 'LeagueGothic.ttf'), os.path.join(fonts, 'JosefinSans.ttf')
    both = UPPER + OTHER + ''.join(sorted({c for c in UPPER.lower() if len(c) == 1} | set('ßı©')))
    data = {'title': letters(gothic, UPPER + OTHER, wdth=100), 'small': letters(josefin, both, wght=600)}
    target = os.path.join(ROOT, 'data', 'letters.json')
    with open(target, 'w', encoding='utf-8', newline='\n') as f: json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    web_font(gothic, os.path.join(fonts, 'league-gothic.woff2'), both, wdth=100)
    web_font(josefin, os.path.join(fonts, 'anytown-small.woff2'), both + '→←×%#@…', 'Anytown Small', wght=(400, 700))
    for name in (target, os.path.join(fonts, 'league-gothic.woff2'), os.path.join(fonts, 'anytown-small.woff2')): print(os.path.relpath(name, ROOT), round(os.path.getsize(name) / 1024), 'KB')
    print({k: (len(v['glyphs']), 'glyphs', len(v['pairs']), 'pairs') for k, v in data.items()})
