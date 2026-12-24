"""Layout analysis helpers for OCR'd Ringing Cedars scans.

Every page in tools/cache/ocr/<slug>/page-XXXX.json is Tesseract.js output with
blocks -> paragraphs -> lines -> words and pixel bboxes (300 dpi renders).
"""
from __future__ import annotations

import json
import statistics
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

ROOT = Path(__file__).resolve().parent.parent
OCR_DIR = ROOT / "tools" / "cache" / "ocr"

PAGE_W = 2079.0
PAGE_H = 2953.0
CX = PAGE_W / 2


@dataclass
class Line:
    page: int
    text: str
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def width(self) -> float:
        return self.x1 - self.x0

    @property
    def height(self) -> float:
        return self.y1 - self.y0

    @property
    def center(self) -> float:
        return (self.x0 + self.x1) / 2


@dataclass
class PageData:
    page: int
    lines: list[Line]
    confidence: float
    header: str = ""
    is_opener: bool = False
    body: list[Line] = field(default_factory=list)
    footnotes: list[Line] = field(default_factory=list)


def load_pages(slug: str) -> list[PageData]:
    pages: list[PageData] = []
    files = sorted(OCR_DIR.joinpath(slug).glob("page-*.json"), key=lambda p: int(p.stem.split("-")[1]))
    for f in files:
        j = json.loads(f.read_text(encoding="utf-8"))
        page_no = int(f.stem.split("-")[1])
        lines: list[Line] = []
        for b in j.get("blocks") or []:
            for para in b.get("paragraphs") or []:
                for ln in para.get("lines") or []:
                    text = " ".join((ln.get("text") or "").split())
                    if not text:
                        continue
                    bb = ln["bbox"]
                    lines.append(Line(page_no, text, float(bb["x0"]), float(bb["y0"]), float(bb["x1"]), float(bb["y1"])))
        lines.sort(key=lambda l: (l.y0, l.x0))
        pages.append(PageData(page_no, lines, float(j.get("confidence") or 0)))
    return pages


def detect_body_left(pages: list[PageData]) -> float:
    xs = [l.x0 for p in pages for l in p.lines if l.width > 1200 and l.y0 > 240]
    if not xs:
        return 178.0
    return float(Counter(round(x / 4) * 4 for x in xs).most_common(1)[0][0])


def clean_page(page: PageData, body_left: float) -> None:
    """Split raw lines into header, body and footnotes; drop ornament noise."""
    lines = page.lines

    # Header region: everything whose bottom is in the top band of the page.
    head = [l for l in lines if l.y1 <= 232]
    rest = [l for l in lines if l.y1 > 232]
    page.header = " ".join(l.text for l in head).strip()
    has_header = bool(head)

    # Chapter opener pages have no running header and their title/ornament art
    # sits above the body text, which starts much lower on the page. A page
    # that already has normal body lines in the upper part is not an opener
    # (e.g. back-cover blurbs without running headers).
    candidates = [i for i, l in enumerate(rest) if l.x0 <= body_left + 150 and l.width >= 450]
    first_body_idx = candidates[0] if candidates else None
    page.is_opener = (
        (not has_header)
        and first_body_idx is not None
        and rest[first_body_idx].y0 >= 760
        and rest[first_body_idx].x0 <= body_left + 150
    )
    if page.is_opener:
        rest = rest[first_body_idx:]

    # Drop centred ornament/junk lines (narrow blobs around the page centre).
    def is_ornament(l: Line) -> bool:
        return (l.width < 470 and abs(l.center - CX) < 110 and l.x0 > 560) or (l.width < 300 and abs(l.center - CX) < 200)

    kept = [l for l in rest if not is_ornament(l)]

    # Footnotes: a bottom-anchored suffix of lines at the smaller footnote pitch.
    foot_start = len(kept)
    if kept:
        i = len(kept) - 1
        while i > 0:
            gap = kept[i].y0 - kept[i - 1].y0
            if 36 <= gap <= 56:
                i -= 1
            else:
                break
        if i > 0 and len(kept) - i >= 1:
            before_gap = kept[i].y0 - kept[i - 1].y0
            if before_gap >= 72 and kept[i].y0 >= 1750:
                foot_start = i
        elif i == 0 and len(kept) >= 1 and kept[0].y0 >= 1750:
            foot_start = 0

    page.body = kept[:foot_start]
    page.footnotes = kept[foot_start:]


def analyze(slug: str) -> tuple[list[PageData], float]:
    pages = load_pages(slug)
    body_left = detect_body_left(pages)
    for p in pages:
        clean_page(p, body_left)
    return pages, body_left
