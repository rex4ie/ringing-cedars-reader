import sys
from layout import analyze

slug = sys.argv[1]
pages, body_left = analyze(slug)
mode = sys.argv[2] if len(sys.argv) > 2 else 'outliers'
if mode == 'outliers':
    for p in pages:
        for l in p.body:
            odd_x = not (body_left - 20 <= l.x0 <= body_left + 150)
            odd_h = l.height < 35 or l.height > 56
            if odd_x or odd_h:
                print(f'p{p.page:03d} y={l.y0:5.0f} x={l.x0:5.0f}-{l.x1:5.0f} w={l.width:4.0f} h={l.height:3.0f} | {l.text[:80]}')
elif mode == 'foot':
    for p in pages:
        if p.footnotes:
            print(f'p{p.page:03d} body={len(p.body)} foot={len(p.footnotes)} | {p.footnotes[0].text[:70]!r} | h={p.footnotes[0].height:.0f}')
elif mode == 'drops':
    # lines that were removed as ornament (rest minus body minus footnotes minus header)
    from layout import Line
    for p in pages:
        kept_ids = {id(l) for l in p.body + p.footnotes}
        for l in p.lines:
            if l.y1 <= 232:
                continue
            if id(l) in kept_ids:
                continue
            if p.is_opener and l.y0 < (p.body[0].y0 if p.body else 1e9):
                continue  # opener art
            print(f'p{p.page:03d} DROP y={l.y0:5.0f} x={l.x0:5.0f}-{l.x1:5.0f} w={l.width:4.0f} h={l.height:3.0f} | {l.text[:80]}')
