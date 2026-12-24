import json
import sys
from PIL import Image

slug = sys.argv[1] if len(sys.argv) > 1 else 'anastasia'
pages = [int(a) for a in sys.argv[2:]] or [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 21, 22, 25, 40]
BASE = r'C:\Users\Rezaie\AppData\Local\Temp\opencode\cedar\pages'
im = Image.open(rf'{BASE}\{slug}\page-0021.png')
print('img', im.size)


def lines_of(page):
    j = json.load(open(f'tools/cache/ocr/{slug}/page-{page:04d}.json', encoding='utf-8'))
    out = []
    for b in j.get('blocks') or []:
        for para in b.get('paragraphs') or []:
            for ln in para.get('lines') or []:
                out.append(ln)
    return j, out


for p in pages:
    j, lines = lines_of(p)
    ys = []
    for l in lines:
        if l.get('text', '').strip():
            bb = l['bbox']
            ys.append((round(bb['y0']), round(bb['y1']), round(bb['x0']), round(bb['x1']), l['text'].strip()[:70]))
    print(f'=== p{p} lines={len(ys)} conf={j.get("confidence", 0):.0f}')
    for t in ys[:4]:
        print('   ', t)
    print('    ...')
    for t in ys[-4:]:
        print('   ', t)
