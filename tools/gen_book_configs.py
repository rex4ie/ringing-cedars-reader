"""Generate tools/book_configs.py from the source PDFs' bookmarks.

One-off helper: reads tools/sources.json, opens each PDF with PyMuPDF and
uses its embedded table of contents (chapter starts and subheadings) to
write per-book chapter ranges for tools/build_book.py. PDFs live outside the
repo (see tools/sources.json), so the generated book_configs.py is committed.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parent.parent
SRC = json.loads((ROOT / "tools" / "sources.json").read_text(encoding="utf-8"))
PDF_DIR = Path(r"C:\Users\Rezaie\Downloads")
OUT = ROOT / "tools" / "book_configs.py"

NUM_RE = re.compile(r"^(\d+)\.\s*(.+)$")


def build_slug(slug: str, meta: dict) -> dict:
    doc = fitz.open(PDF_DIR / meta["file"])
    toc = doc.get_toc(simple=True)
    npages = len(doc)
    doc.close()

    entries = [e for e in toc if e[0] >= 2]
    lvl2 = [e for e in entries if e[0] == 2]
    headings = [[e[1].strip(), e[2]] for e in entries if e[0] >= 3]

    numbered = []
    for title, page in [(e[1].strip(), e[2]) for e in lvl2]:
        m = NUM_RE.match(title)
        if m:
            numbered.append((m.group(2).strip(), page))
    first_num_page = numbered[0][1] if numbered else 10**9
    last_num_page = numbered[-1][1] if numbered else -1

    chapters: list[tuple[str, str, int]] = [("Epigraph", "front", 6)]
    for e in lvl2:
        title, page = e[1].strip(), e[2]
        m = NUM_RE.match(title)
        if m and first_num_page <= page <= last_num_page:
            chapters.append((m.group(2).strip(), "chapter", page))
        elif page < first_num_page:
            chapters.append((title, "front", page))
        else:
            chapters.append((title, "back", page))
    # drop duplicate Epigraph if a PDF bookmark already names it
    seen = set()
    uniq = []
    for title, kind, page in chapters:
        if page in seen:
            continue
        seen.add(page)
        uniq.append((title, kind, page))
    chapters = sorted(uniq, key=lambda c: c[2])
    return {
        "order": meta["order"],
        "first_page": 6,
        "last_page": npages,
        "chapters": chapters,
        "headings": headings,
    }


def fmt_config(cfg: dict) -> str:
    lines = ["{"]
    for k, v in cfg.items():
        if k in ("order", "first_page", "last_page"):
            lines.append(f"        {k!r}: {v!r},")
        elif k == "chapters":
            lines.append("        'chapters': [")
            for title, kind, page in v:
                lines.append(f"            ({title!r}, {kind!r}, {page}),")
            lines.append("        ],")
        elif k == "headings":
            lines.append("        'headings': [")
            for title, page in v:
                lines.append(f"            ({title!r}, {page}),")
            lines.append("        ],")
    lines.append("    },")
    return "\n".join(lines)


def main() -> None:
    slugs = sys.argv[1:] or list(SRC)
    header = '''"""Per-book metadata and chapter map for tools/build_book.py.

Generated from the source PDFs' bookmark tables (tools/gen_book_configs.py).
Pages are 1-based PDF page numbers of the source scan. Each chapter entry is
(title, kind, start_page); a chapter runs until the page before the next entry
(or `last_page`). `kind` is 'front' | 'chapter' | 'back' and drives how the
reader labels and numbers the chapter. `headings` lists the subheadings
(TOC level 3: title, page) used to recognise real in-text headings.

Unlisted pages (cover, title, contents, series list) are never transcribed and
never appear in the reader.
"""

BOOKS = {
'''
    body = []
    for slug in slugs:
        cfg = build_slug(slug, SRC[slug])
        body.append(f"    {slug!r}: {fmt_config(cfg).lstrip()}")
    OUT.write_text(header + "\n".join(body) + "\n}\n", encoding="utf-8")
    print(f"wrote {OUT} ({len(slugs)} books)")


if __name__ == "__main__":
    main()
