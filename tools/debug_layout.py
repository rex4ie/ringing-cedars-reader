import sys
from layout import analyze

slug = sys.argv[1]
lo = int(sys.argv[2]) if len(sys.argv) > 2 else 1
hi = int(sys.argv[3]) if len(sys.argv) > 3 else 9999
pages, body_left = analyze(slug)
print('body_left', body_left, 'pages', len(pages))
print('OPENERS:')
for p in pages:
    if p.page < lo or p.page > hi:
        continue
    if p.is_opener:
        first = p.body[0] if p.body else None
        print(f'  p{p.page:03d} footnotes={len(p.footnotes)} first_body={first.y0 if first else None:.0f} "{first.text[:60] if first else ""}"')
if len(sys.argv) > 4 and sys.argv[4] == 'headers':
    cur = None
    for p in pages:
        if p.page < lo or p.page > hi:
            continue
        if p.header != cur:
            print(f'  p{p.page:03d} header="{p.header[:70]}" opener={p.is_opener} nbody={len(p.body)} nfoot={len(p.footnotes)}')
            cur = p.header
