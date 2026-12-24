import json
import sys
import statistics

slug = sys.argv[1] if len(sys.argv) > 1 else 'anastasia'
lo = int(sys.argv[2]) if len(sys.argv) > 2 else 1
hi = int(sys.argv[3]) if len(sys.argv) > 3 else 999
verbose_pages = set(int(x) for x in sys.argv[4:] if x.isdigit())


def lines_of(page):
    j = json.load(open(f'tools/cache/ocr/{slug}/page-{page:04d}.json', encoding='utf-8'))
    out = []
    for b in j.get('blocks') or []:
        for para in b.get('paragraphs') or []:
            for ln in para.get('lines') or []:
                t = (ln.get('text') or '').strip()
                if not t:
                    continue
                bb = ln['bbox']
                out.append({
                    'text': t,
                    'x0': bb['x0'], 'y0': bb['y0'], 'x1': bb['x1'], 'y1': bb['y1'],
                    'h': bb['y1'] - bb['y0'],
                    'words': ln.get('words') or [],
                })
    out.sort(key=lambda l: (l['y0'], l['x0']))
    return j, out


import glob
pages = sorted(int(p.split('page-')[-1].split('.')[0]) for p in glob.glob(f'tools/cache/ocr/{slug}/page-*.json'))
for p in pages:
    if p < lo or p > hi:
        continue
    j, ls = lines_of(p)
    if not ls:
        print(f'p{p:03d}: EMPTY')
        continue
    header = [l for l in ls if l['y1'] < 200]
    rest = [l for l in ls if l['y1'] >= 200]
    hs = sorted(l['h'] for l in ls)
    medh = statistics.median(hs)
    if p in verbose_pages or (not header and 'compact' not in sys.argv):
        print(f'p{p:03d} conf={j.get("confidence", 0):5.1f} header={[h["text"][:30] for h in header]} medH={medh:.0f} n={len(ls)}')
        for l in rest:
            print(f'    y={l["y0"]:6.0f}-{l["y1"]:6.0f} x={l["x0"]:5.0f}-{l["x1"]:5.0f} h={l["h"]:3.0f} | {l["text"][:95]}')
    else:
        hdr = header[0]['text'] if header else '—'
        print(f'p{p:03d} conf={j.get("confidence", 0):5.1f} hdr="{hdr[:34]}" medH={medh:.0f} first=({rest[0]["y0"]:.0f},{rest[0]["x0"]:.0f}) last=({rest[-1]["y0"]:.0f}, h{rest[-1]["h"]:.0f}) "{rest[-1]["text"][:40]}"')
