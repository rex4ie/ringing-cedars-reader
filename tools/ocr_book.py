#!/usr/bin/env python
"""Render a scanned PDF's pages to PNGs and OCR them with parallel Tesseract.js workers.

Usage:
  python tools/ocr_book.py <book-slug> [--pages 1-209] [--workers 4] [--dpi 300] [--force]

PDFs are read from tools/sources.json (slug -> filename in Downloads, or explicit path).
Rendered page PNGs and per-page OCR JSON are cached under the OS temp / tools/cache so
interrupted runs can simply be restarted.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools" / "cache"
SOURCES_FILE = ROOT / "tools" / "sources.json"
TEMP_ROOT = Path(os.environ.get("CEDAR_TEMP", Path(os.environ.get("TEMP", "/tmp")) / "opencode" / "cedar"))


def load_sources() -> dict:
    return json.loads(SOURCES_FILE.read_text(encoding="utf-8"))


def find_pdf(entry: dict) -> Path:
    if entry.get("path"):
        p = Path(entry["path"])
        if p.exists():
            return p
    for base in [Path.home() / "Downloads", ROOT / "tools" / "pdfs"]:
        p = base / entry["file"]
        if p.exists():
            return p
    raise FileNotFoundError(f"PDF not found for {entry.get('title')}: {entry['file']}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("slug")
    ap.add_argument("--pages", default="", help="1-based page range like 1-209 or 5-40")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--dpi", type=int, default=300)
    ap.add_argument("--force", action="store_true", help="Re-render and re-OCR pages")
    args = ap.parse_args()

    sources = load_sources()
    if args.slug not in sources:
        print(f"Unknown slug {args.slug}. Known: {', '.join(sources)}")
        return 1
    entry = sources[args.slug]
    pdf_path = find_pdf(entry)

    pages_dir = TEMP_ROOT / "pages" / args.slug
    ocr_dir = CACHE / "ocr" / args.slug
    pages_dir.mkdir(parents=True, exist_ok=True)
    ocr_dir.mkdir(parents=True, exist_ok=True)

    import fitz  # PyMuPDF

    doc = fitz.open(pdf_path)
    total = len(doc)
    first, last = 1, total
    if args.pages:
        a, _, b = args.pages.partition("-")
        first = int(a)
        last = int(b) if b else first
    first = max(1, first)
    last = min(total, last)
    print(f"[{args.slug}] {pdf_path.name}: {total} pages, processing {first}-{last} at {args.dpi} dpi")

    # 1. Render missing page images.
    t0 = time.time()
    rendered = 0
    for page_no in range(first, last + 1):
        png = pages_dir / f"page-{page_no:04d}.png"
        ocr_json = ocr_dir / f"page-{page_no:04d}.json"
        if args.force:
            for f in (png, ocr_json):
                if f.exists():
                    f.unlink()
        if png.exists() and png.stat().st_size > 1000:
            continue
        page = doc[page_no - 1]
        pix = page.get_pixmap(dpi=args.dpi, alpha=False)
        pix.save(str(png))
        rendered += 1
    print(f"[{args.slug}] rendered {rendered} pages in {time.time() - t0:.1f}s")
    doc.close()

    # 2. Run Node OCR shards in parallel.
    node = os.environ.get("NODE_BIN", "node")
    worker_script = ROOT / "tools" / "ocr_worker.mjs"
    procs = []
    t1 = time.time()
    for i in range(args.workers):
        cmd = [node, str(worker_script), str(pages_dir), str(ocr_dir), str(i), str(args.workers), str(first), str(last)]
        env = dict(os.environ, CEDAR_FORCE="1" if args.force else "0")
        procs.append(subprocess.Popen(cmd, cwd=str(ROOT), env=env))
    codes = [p.wait() for p in procs]
    print(f"[{args.slug}] OCR finished in {time.time() - t1:.1f}s, worker exit codes: {codes}")

    done = sum(1 for p in range(first, last + 1) if (ocr_dir / f"page-{p:04d}.json").exists())
    print(f"[{args.slug}] OCR cache: {done}/{last - first + 1} pages present in {ocr_dir}")
    return 0 if all(c == 0 for c in codes) else 2


if __name__ == "__main__":
    sys.exit(main())
