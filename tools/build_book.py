"""Assemble a book from page transcripts, translate it, and write static data.

Usage:
    python tools/build_book.py <slug> --check        # parse + stats only
    python tools/build_book.py <slug> --dump N       # print parsed chapter N
    python tools/build_book.py <slug>                # translate + write data files
    python tools/build_book.py <slug> --no-translate # write book JSON, keep lookup pack as-is

Page transcripts live in tools/cache/text/<slug>/page-NNNN.md (see
tools/TRANSCRIBE.md). Outputs:
    public/data/books/<slug>.json
    public/data/lookups/<slug>.json
    public/data/library.json  (the book's entry is marked ready with stats)
"""
from __future__ import annotations

import json
import math
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

from book_configs import BOOKS  # noqa: E402

INPUT_DIR = ROOT / "input"
TEXT_DIR = ROOT / "tools" / "cache" / "text"
DATA_DIR = ROOT / "public" / "data"
BOOKS_DIR = DATA_DIR / "books"
LOOKUPS_DIR = DATA_DIR / "lookups"
LIBRARY_PATH = DATA_DIR / "library.json"

WORD_RE = re.compile(r"[A-Za-z]+(?:['-][A-Za-z]+)*")
_TRAILING = set("\"')]”’»")


# --------------------------------------------------------------------------- #
# Text helpers
# --------------------------------------------------------------------------- #

def clean_inline(text: str) -> str:
    t = unicodedata.normalize("NFKC", text)
    t = t.replace("\u00ad", "").replace("\u200b", "").replace("\ufeff", "").replace("\ufffd", "")
    t = (
        t.replace("\u2019", "'")
        .replace("\u2018", "'")
        .replace("\u02bc", "'")
        .replace("\u2032", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .replace("\u201e", '"')
        .replace("\u2033", '"')
    )
    t = fix_ocr_text(t)
    t = _strip_inline_markers(t)
    t = re.sub(r"\s+", " ", t)
    return t.strip()


def _strip_inline_markers(t: str) -> str:
    """Remove OCR debris left by superscript footnote markers in body text."""
    t = re.sub(r"([.!?,;:])(?:[*®©™°^~>|+]+|TM)+", r"\1", t)
    t = re.sub(r'(["\u201d\u2019])([*®©™°^~>|+]+)(?=\s|$)', r"\1", t)
    t = re.sub(r"([.!?])([\"”’])[!*>°®©™^~|]+", r"\1\2", t)
    t = re.sub(r"([,;])(['\u2019\u2018])(?=\s|$)", r"\1", t)
    t = re.sub(r"\.!(?=\s|$|[\"'])", ".", t)
    t = re.sub(r"(?<=\w)_(?=\s)", "", t)
    t = re.sub(r"(?<=\s)_ (?=\w)", "", t)
    t = re.sub(r"[*®©™°^~>|+]+$", "", t)
    return t


def fix_ocr_text(t: str) -> str:
    """Repair a few systematic OCR substitutions in the supplied transcripts."""
    t = re.sub(r"(?<![A-Za-z])Tn(?![A-Za-z])", "In", t)
    t = re.sub(r"(?<![A-Za-z])Tiumen(?![A-Za-z])", "Tyumen", t)
    t = re.sub(r"(?<![A-Za-z])Tlich(?![A-Za-z])", "Ilich", t)
    t = re.sub(r"(?<![A-Za-z])Tlove(?![A-Za-z])", "I love", t)
    t = re.sub(r"(?<![A-Za-z])Tusion(?![A-Za-z])", "Illusion", t)
    t = t.replace('"Tl add ', "\"I'll add ")
    t = t.replace('"Tl confirmed', '"It confirmed')
    t = t.replace('"Tl? What', '"I? What')
    t = re.sub(r"""(["'])T'd\b""", r"\1I'd", t)
    t = re.sub(r"""(["'])IT (?=[a-z])""", r"\1I ", t)
    t = re.sub(r"""(^|[\s"'(\[—])T(?=[\s.,;:!?"')\]]|$)""", r"\1I", t)
    t = re.sub(r"(?<=[A-Za-z])''(?=[a-z])", "'", t)
    return t


def join_lines(parts: list[str]) -> str:
    """Join wrapped lines, undoing end-of-line hyphenation."""
    out = ""
    for part in parts:
        p = part.strip()
        if not p:
            continue
        if not out:
            out = p
            continue
        if out.endswith("-") and len(out) >= 2 and out[-2].isalpha():
            nxt = p[0]
            if nxt.islower() or nxt.isdigit():
                out = out[:-1] + p
            else:
                out = out + p
        else:
            out = out + " " + p
    return out


def join_text(left: str, right: str) -> str:
    left = left.rstrip()
    right = right.lstrip()
    if not left:
        return right
    if not right:
        return left
    if left.endswith("-") and len(left) >= 2 and left[-2].isalpha():
        if right[0].islower() or right[0].isdigit():
            return left[:-1] + right
        return left + right
    return left + " " + right


def ends_sentence(text: str) -> bool:
    t = text.rstrip()
    while t and t[-1] in _TRAILING:
        t = t[:-1].rstrip()
    if not t:
        return True
    return t[-1] in ".!?…"


# --------------------------------------------------------------------------- #
# Page transcript parsing
# --------------------------------------------------------------------------- #

_MARKER_PREFIXES = ("#", ">", "[note", "<!--")


def _is_marker(line: str) -> bool:
    s = line.strip()
    return (not s) or s.startswith(_MARKER_PREFIXES)


def parse_page_file(path: Path) -> tuple[bool, list[dict]]:
    raw = path.read_text(encoding="utf-8")
    raw = raw.replace("\r\n", "\n").replace("\r", "\n")
    lines = raw.split("\n")
    n = len(lines)
    i = 0
    while i < n and not lines[i].strip():
        i += 1
    cont = False
    if i < n and re.fullmatch(r"<!--\s*cont\s*-->", lines[i].strip(), flags=re.I):
        cont = True
        i += 1

    blocks: list[dict] = []
    while i < n:
        s = lines[i].strip()
        if not s:
            i += 1
            continue
        low = s.lower()
        if low.startswith("<!--"):
            # <!--empty-->, stray <!--cont-->, or any other comment: skip the line
            i += 1
            continue
        if s.startswith("#"):
            m = re.match(r"^(#+)\s*(.*)$", s)
            hashes, text = (m.group(1), clean_inline(m.group(2))) if m else ("", "")
            i += 1
            # '#' and '##' are headings (chapter-opener art / subheadings);
            # only subheadings (##) and deeper become blocks. A single '#'
            # is the decorative chapter title, which the reader shows itself.
            if len(hashes) >= 3 and text:
                blocks.append({"type": "h", "text": text})
            elif len(hashes) == 2 and text:
                blocks.append({"type": "h", "text": text})
            continue
        if low.startswith("[note+]") or low.startswith("[note]"):
            is_append = low.startswith("[note+]")
            parts = [s.split("]", 1)[1].strip()]
            i += 1
            while i < n and lines[i].strip() and not lines[i].strip().startswith(_MARKER_PREFIXES):
                parts.append(lines[i].strip())
                i += 1
            text = clean_inline(join_lines(parts))
            if text:
                blocks.append({"type": "note+" if is_append else "note", "text": text})
            continue
        if s.startswith(">"):
            verse: list[str] = []
            while i < n and lines[i].strip().startswith(">"):
                v = lines[i].strip()[1:].strip()
                if v:
                    verse.append(clean_inline(v))
                i += 1
            verse = [v for v in verse if v]
            if verse:
                blocks.append({"type": "verse", "lines": verse})
            continue
        # Prose paragraph: accumulate until a blank line or another marker.
        parts = []
        while i < n and lines[i].strip() and not _is_marker(lines[i]):
            parts.append(lines[i].strip())
            i += 1
        text = clean_inline(join_lines(parts))
        if text:
            blocks.append({"type": "p", "text": text})
    return cont, blocks


def merge_page_streams(page_streams: list[tuple[bool, list[dict]]]) -> list[dict]:
    """Merge page streams, honouring <!--cont--> and falling back to
    'previous paragraph did not end a sentence' for unmarked continuations.
    Trailing footnotes are stepped over so a paragraph split across a page
    break (with notes at the bottom of the earlier page) re-joins correctly."""
    out: list[dict] = []

    def last_body_index() -> int:
        k = len(out) - 1
        while k >= 0 and out[k]["type"] == "note":
            k -= 1
        return k

    def try_merge_first(b: dict, cont: bool) -> bool:
        if not out:
            return False
        # A footnote continuing from the bottom of the previous page often
        # appears as the first body-looking paragraph of the next page. Only
        # treat it that way when the body itself had finished its sentence;
        # if the body was mid-sentence, the page start continues the body.
        if (
            out[-1]["type"] == "note"
            and b["type"] == "p"
            and not ends_sentence(out[-1]["text"])
        ):
            body_k = last_body_index()
            body_done = body_k < 0 or ends_sentence(out[body_k]["text"])
            nxt = b["text"].lstrip().lstrip("\"'”’").lstrip()
            if body_done and ((nxt and nxt[0].islower()) or cont):
                out[-1]["text"] = join_text(out[-1]["text"], b["text"])
                return True
        if b["type"] == "note" and out[-1]["type"] == "note":
            if not ends_sentence(out[-1]["text"]):
                out[-1]["text"] = join_text(out[-1]["text"], b["text"])
                return True
            return False
        if b["type"] == "note+":
            # appended to the most recent note
            for prev in reversed(out):
                if prev["type"] == "note":
                    prev["text"] = join_text(prev["text"], b["text"])
                    return True
            return False
        k = last_body_index()
        if k < 0:
            return False
        last = out[k]
        if b["type"] == "p" and last["type"] == "p":
            nxt = b["text"].lstrip().lstrip("\"'”’").lstrip()
            if cont or not ends_sentence(last["text"]) or (nxt and nxt[0].islower()):
                last["text"] = join_text(last["text"], b["text"])
                return True
        elif b["type"] == "verse" and last["type"] == "verse":
            last["lines"].extend(b["lines"])
            return True
        return False

    for cont, blocks in page_streams:
        blocks = list(blocks)
        # A footnote left unfinished at the bottom of the previous page can
        # resume at the very bottom of this page (after this page's body).
        if (
            out
            and out[-1]["type"] == "note"
            and not ends_sentence(out[-1]["text"])
            and len(blocks) >= 2
            and blocks[-1]["type"] == "p"
        ):
            tail = blocks[-1]["text"].lstrip()
            if tail and tail[0].islower():
                out[-1]["text"] = join_text(out[-1]["text"], blocks[-1]["text"])
                blocks = blocks[:-1]
        first = 0
        if blocks and try_merge_first(blocks[0], cont):
            first = 1
        for b in blocks[first:]:
            if b["type"] == "note+":
                target = None
                for prev in reversed(out):
                    if prev["type"] == "note":
                        target = prev
                        break
                if target is not None:
                    target["text"] = join_text(target["text"], b["text"])
                    continue
                b = {"type": "note", "text": b["text"]}
            if b["type"] == "p" and not b["text"].strip():
                continue
            if b["type"] == "p" and out and out[-1]["type"] == "p":
                prev = out[-1]["text"]
                nxt = b["text"].lstrip().lstrip("\"'”’").lstrip()
                if not ends_sentence(prev) and nxt and nxt[0].islower() and not prev.rstrip().endswith((":", ";", '"')):
                    out[-1]["text"] = join_text(prev, b["text"])
                    continue
            if b["type"] == "note":
                # A footnote split by a stray blank line resumes as the next
                # block; never merge past intervening body paragraphs.
                if out and out[-1]["type"] == "note" and not ends_sentence(out[-1]["text"]):
                    out[-1]["text"] = join_text(out[-1]["text"], b["text"])
                    continue
            out.append(b)
    return out


# --------------------------------------------------------------------------- #
# User-supplied Haiku OCR text (single file with "=== Page N ===" markers)
# --------------------------------------------------------------------------- #

_PAGE_MARKER_RE = re.compile(r"^=== Page (\d+) ===\s*$", re.M)


def source_txt_path(slug: str) -> Path | None:
    d = INPUT_DIR / slug
    if not d.is_dir():
        return None
    preferred = d / f"{slug}.txt"
    if preferred.exists():
        return preferred
    for p in sorted(d.glob("*.txt")):
        head = p.read_text(encoding="utf-8-sig")[:2000]
        if _PAGE_MARKER_RE.search(head):
            return p
    return None


def load_source_pages(slug: str) -> dict[int, str] | None:
    path = source_txt_path(slug)
    if path is None:
        return None
    raw = path.read_text(encoding="utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
    parts = re.split(r"^=== Page (\d+) ===\s*$", raw, flags=re.M)
    pages: dict[int, str] = {}
    for i in range(1, len(parts), 2):
        pages[int(parts[i])] = parts[i + 1]
    return pages


def _norm_txt(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _squash(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", unicodedata.normalize("NFKD", s).lower())


def _ratio(a: str, b: str) -> float:
    import difflib

    if not a or not b:
        return 0.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def _is_header_like(line: str) -> bool:
    s = line.strip()
    if not (2 <= len(s) <= 90):
        return False
    letters = [c for c in s if c.isalpha()]
    if len(letters) < 2:
        return False
    return all(c.isupper() for c in letters)


def _is_ornament(line: str) -> bool:
    s = line.strip()
    if not s or len(s) > 12:
        return False
    letters = [c for c in s if c.isalpha()]
    if not letters:
        return True
    if len(letters) <= 2 and len(s) <= 5:
        return True
    return False


_HEADING_ACCEPT = 0.86


def _match_heading(cand_lines: list[str], headings: list[tuple[str, str]]):
    """Return (canonical_title, lines_used) if cand_lines starts with a known heading."""
    k = len(cand_lines)
    if not k:
        return None
    joined = " ".join(cand_lines)
    nc = _norm_txt(joined)
    if not nc:
        return None
    for canonical, nh in headings:
        if nc == nh:
            return canonical, k
        if _ratio(nc, nh) >= _HEADING_ACCEPT:
            return canonical, k
        if len(nc) >= 6 and len(nh) > len(nc) and nh.startswith(nc) and len(nh) - len(nc) <= 4:
            return canonical, k
    return None


def _heading_at(lines: list[str], i: int, headings: list[tuple[str, str]]):
    """Look ahead up to 4 non-blank lines for a known heading starting at line i."""
    if not headings:
        return None
    cand: list[str] = []
    j = i
    while j < len(lines) and len(cand) < 4:
        s = lines[j].strip()
        if s:
            cand.append(s)
            m = _match_heading(cand, headings)
            if m:
                return m[0], len(cand)
        j += 1
    return None


def _looks_body_line(s: str) -> bool:
    s = s.strip()
    if len(s) >= 38 or len(s.split()) >= 6:
        return True
    t = s.rstrip("\"'”’")
    if len(s) >= 22 and t and t[-1] in ".?!…":
        return True
    return False


def _match_title_line(line: str, title_norm: str, acc: str, ttokens: set[str]) -> tuple[bool, str]:
    s = line.strip()
    nc = _norm_txt(s)
    sq = _squash(s)
    if not nc:
        return True, acc
    # single line resembles / is part of the title (title art lines)
    if sq and title_norm and (sq in title_norm or title_norm.startswith(sq) or _ratio(sq, title_norm) >= 0.78):
        return True, acc + sq
    # cumulative split title art, e.g. "A helper and mentor" / "for your child"
    if acc and sq:
        comb = acc + sq
        if title_norm.startswith(comb) or _ratio(comb, title_norm) >= 0.78:
            return True, comb
    # a single word/fragment picked from the title (e.g. "entrepreneurs")
    words = [w for w in re.findall(r"[a-z]+", nc) if len(w) > 2]
    if words and all(w in ttokens for w in words):
        return True, acc + sq
    return False, acc


_NOTE_MARKS = set("*'’‘”°?©™^~+»®|>%&¬«¹²³⁴⁵⁶⁷⁸⁹")
_NOTE_SIG_RE = re.compile(
    r"(Authorised King James Version|New International Version|New American Standard|"
    r"Revised Standard Version|New Revised Standard|King James Version|"
    r"see footnote\s+\w|see Chapter\s+\d|footnote\s+\d|\bibid\b|\bop\. cit\.|"
    r"\bISBN\b)", re.I)
_GLOSS_RE = re.compile(r"^(?:[A-Za-z][\w'’.-]*\s+){0,3}[A-Za-z][\w'’.-]*\s+(?:—|–)\s+\S")
_QUOTED_GLOSS_RE = re.compile(r"^[\"'][^.!?]{1,45}[\"']\s+(?:—|–)\s+")


def _looks_note_block(lines: list[str], in_notes: bool = False) -> bool:
    first = ""
    for ln in lines:
        if ln.strip():
            first = ln.strip()
            break
    if not first:
        return False
    if first[0] in _NOTE_MARKS:
        return True
    if re.match(r'^["\'‘’“”]{0,2}\d{1,2}(?:[.)°ºo]|\s+)', first):
        return True
    if re.match(r'^\d{2,3}[-–]\d{1,2}\s', first):
        return True
    if re.match(r'^["“]\s+\S', first):
        # OCR footnote marks sometimes transcribe as a quote followed by a
        # space before the note text (body quotations never have that space).
        return True
    if first.startswith(("PS.", "P.S.", "EF.", "E.F.")):
        return True
    joined = " ".join(ln.strip() for ln in lines if ln.strip())
    if _NOTE_SIG_RE.search(joined):
        return True
    if len(joined) < 900 and _GLOSS_RE.match(first):
        return True
    if len(joined) < 900 and _QUOTED_GLOSS_RE.match(first):
        return True
    if in_notes and first[0].isalpha() and first[0].islower():
        return True
    return False


def _strip_note_marker(text: str) -> str:
    t = text.lstrip()
    lead_quote = t[:1] in ("'", "‘", "’")
    had_sym = False
    for _ in range(4):
        before = t
        t = re.sub(r'^[^\w\s"“]{1,4}\s*', '', t)
        if t != before:
            had_sym = True
        if t == before:
            break
    t = re.sub(r'^["“]\s+', '', t)
    t = re.sub(r'^TM\s+', '', t)
    if had_sym:
        t = re.sub(r'^[A-Z]\s+(?=[A-Z][a-z])', '', t)
    t = re.sub(r'^["\'‘’]?\d{1,2}(?:[.)°ºo])?\s+', '', t)
    t = re.sub(r'^\d(?=\d{2}[-–]\d)', '', t)
    t = re.sub(r'^TM\s+', '', t)
    t = re.sub(r'^[^\w\s"“]{1,4}\s*', '', t)
    if lead_quote and had_sym and t[:1].islower():
        t = "'" + t
    return t.lstrip()


# Lines that start a fresh footnote inside a block that has no blank line
# between separate notes (OCR often runs two notes together).
_NOTE_NEW_RE = re.compile(
    r"""^(?:
        \d{1,2}\s+(?=[A-Z])
      | [^\w\s]{1,4}\s+(?=[A-Z0-9"“'‘’])
      | [*®©™°^~>|+]{1,2}(?=[A-Z][a-z])
      | (?:PS\.|P\.S\.|EF\.|E\.F\.|See footnote\s+\w|See Chapter\s+\d)
    )""",
    re.X,
)


def _split_note_lines(blk: list[str]) -> list[list[str]]:
    chunks: list[list[str]] = []
    cur = [blk[0]]
    for ln in blk[1:]:
        s = ln.strip()
        prev = cur[-1].strip()
        if s and prev and prev[-1] in '.!?"”\')’' and _NOTE_NEW_RE.match(s):
            chunks.append(cur)
            cur = [ln]
        else:
            cur.append(ln)
    chunks.append(cur)
    return chunks


def _split_blocks(lines: list[str]) -> list[list[str]]:
    blocks: list[list[str]] = []
    cur: list[str] = []
    for ln in lines:
        if ln.strip():
            cur.append(ln.rstrip())
        elif cur:
            blocks.append(cur)
            cur = []
    if cur:
        blocks.append(cur)
    return blocks


def _clean_block_text(lines: list[str]) -> str:
    return clean_inline(join_lines([ln.strip() for ln in lines]))


_VERSE_TITLE_RE = re.compile(r"^(\d{1,2})[.,]?\s+[A-Z][A-Z0-9'’\"()\-—,.:!?& ]{2,}$")
_VERSE_CAPS_TITLE_RE = re.compile(r"^[A-Z][A-Z0-9'’\"()\-—,.:!?& ]{4,}$")


def _verse_heading_line(line: str) -> str | None:
    s = clean_inline(line).replace("’", "'").replace("‘", "'")
    if not s or len(s) > 110:
        return None
    m = _VERSE_TITLE_RE.match(s)
    if m:
        return f"{m.group(1)}. {s[m.end(1):].lstrip(' .,')}"
    # Unnumbered ALL-CAPS poem titles (Book 2 "Readers' poetry").
    if (
        _VERSE_CAPS_TITLE_RE.match(s)
        and " " in s
        and sum(c.isalpha() for c in s) >= 6
        and s != s.lower()
        and s == s.upper()
    ):
        return re.sub(r"'{2,}", "'", s).strip()
    return None


def _clean_verse_lines(lines: list[str], join_wrapped: bool = True) -> list[str]:
    out: list[str] = []
    for ln in lines:
        s = clean_inline(ln)
        if not s:
            continue
        if len(s) <= 6 and " " not in s and re.search(r"[)\]@#]", s):
            continue  # OCR ornaments such as "iGo)"
        if (
            join_wrapped
            and out
            and s[0].islower()
            and out[-1]
            and out[-1][-1] not in ".!?;:\"”’'—"
        ):
            out[-1] = out[-1] + " " + s
            continue
        out.append(s)
    return out


def _looks_prose_lines(lines: list[str]) -> bool:
    """Long, hard-wrapped blocks on a verse page are editorial prose."""
    body_lines = [ln.strip() for ln in lines if ln.strip()]
    if not body_lines:
        return False
    joined = " ".join(body_lines)
    low = body_lines[0].lower()
    if len(joined) >= 100 and joined.count(" ") / len(body_lines) >= 6 and low.startswith(
        ("editor's note", "editor’s note", "publisher's note", "translator's note", "the publishing team")
    ):
        return True
    if len(joined) < 150:
        return False
    return len(joined) / len(body_lines) >= 45


def parse_haiku_page(
    raw: str,
    chapter_title: str,
    is_chapter_start: bool,
    verse_page: bool,
    expected_headings: list[str] | None = None,
    verse_join: bool = True,
) -> list[dict]:
    raw = raw.replace("\r\n", "\n").replace("\r", "\n")
    lines = [ln.rstrip() for ln in raw.split("\n")]
    title_norm = _squash(chapter_title)
    ttokens = set(re.findall(r"[a-z]+", _norm_txt(chapter_title)))
    heads = [(t, _norm_txt(t)) for t in (expected_headings or []) if _norm_txt(t)]

    # ---- strip running headers, chapter-opener art and junk from the top ----
    i = 0
    n = len(lines)
    acc = ""
    while i < n:
        s = lines[i].strip()
        if not s:
            i += 1
            continue
        hm = _heading_at(lines, i, heads)
        if hm:
            break
        if verse_page:
            # On verse pages ALL-CAPS lines are usually poem titles, so only
            # drop ornaments and the running header (which matches the
            # chapter title).
            if _is_ornament(s):
                i += 1
                continue
            matched, new_acc = _match_title_line(s, title_norm, acc, ttokens)
            if matched:
                acc = new_acc
                i += 1
                continue
            break
        matched, new_acc = _match_title_line(s, title_norm, acc, ttokens)
        if matched:
            acc = new_acc
            i += 1
            continue
        if is_chapter_start:
            if not _looks_body_line(s):
                i += 1
                continue
            break
        if _is_ornament(s) or _is_header_like(s):
            i += 1
            continue
        break
    lines = lines[i:]

    # ---- trailing footnotes at the bottom of the page ----
    raw_blocks = _split_blocks(lines)
    note_from = len(raw_blocks)
    for bi in range(len(raw_blocks) - 1, -1, -1):
        if _looks_note_block(raw_blocks[bi], in_notes=(bi < len(raw_blocks) - 1 and note_from < len(raw_blocks))):
            note_from = bi
        else:
            break
    body_blocks = raw_blocks[:note_from]
    note_blocks = raw_blocks[note_from:]

    out: list[dict] = []

    # ---- body: split out known TOC subheadings, classify paragraphs / verse ----
    def flush_para(seg: list[str]) -> None:
        if not seg:
            return
        text = _clean_block_text(seg)
        if text:
            out.append({"type": "p", "text": text})

    def classify_segment(seg: list[str]) -> None:
        if not seg:
            return
        if verse_page and not _looks_prose_lines(seg):
            vlines = _clean_verse_lines(seg, verse_join)
            if vlines:
                if out and out[-1]["type"] == "verse":
                    out[-1]["lines"].extend(vlines)
                else:
                    out.append({"type": "verse", "lines": vlines})
        else:
            flush_para(seg)

    for blk in body_blocks:
        if len(blk) == 1:
            junk = blk[0].strip()
            if len(junk) >= 2 and (junk.upper() == junk or not junk.isalpha()) and _is_ornament(junk):
                continue
        seg: list[str] = []
        j = 0
        while j < len(blk):
            hm = _heading_at(blk, j, heads)
            if hm:
                title, used = hm
                classify_segment(seg)
                seg = []
                out.append({"type": "h", "text": title})
                j += used
                continue
            if verse_page and j == 0:
                vh = _verse_heading_line(blk[0])
                if vh:
                    classify_segment(seg)
                    out.append({"type": "h", "text": vh})
                    j += 1
                    continue
            seg.append(blk[j])
            j += 1
        classify_segment(seg)

    # ---- footnotes ----
    for blk in note_blocks:
        for chunk in _split_note_lines(blk):
            text = clean_inline(_strip_note_marker(clean_inline(join_lines([ln.strip() for ln in chunk]))))
            if text:
                out.append({"type": "note", "text": text})
    return out


# --------------------------------------------------------------------------- #
# Sentence splitting
# --------------------------------------------------------------------------- #

def split_sentences(text: str) -> list[str]:
    """Split a paragraph into sentences using NLTK's punkt_tab model.

    Always reconciles against the exact input text: if the tokenizer's output
    does not rejoin to the same text, the paragraph is kept as one sentence so
    that no character is ever lost.
    """
    t = re.sub(r"\s+", " ", text).strip()
    if not t:
        return []
    from nltk.tokenize import sent_tokenize

    try:
        parts = [p.strip() for p in sent_tokenize(t, language="english") if p.strip()]
    except Exception:
        parts = []
    if parts and " ".join(parts) == t:
        return parts
    return [t]


# --------------------------------------------------------------------------- #
# Word keys (kept in sync with src/lib/text.ts)
# --------------------------------------------------------------------------- #

def iter_word_tokens(text: str):
    t = text
    for a, b in (("\u2018", "'"), ("\u2019", "'"), ("\u02bc", "'"), ("\u2032", "'")):
        t = t.replace(a, b)
    for m in WORD_RE.finditer(t):
        yield m.group(0).lower()


def word_candidates(word: str) -> list[str]:
    if not word:
        return []
    out = [word]

    def add(value: str) -> None:
        if len(value) >= 2 and value not in out:
            out.append(value)

    if word.endswith("'s"):
        add(word[:-2])
    if word.endswith("s'"):
        add(word[:-1])
    if "-" in word:
        for part in word.split("-"):
            add(part)
    if word.endswith("ies"):
        add(word[:-3] + "y")
    if word.endswith("es"):
        add(word[:-2])
    if word.endswith("s"):
        add(word[:-1])
    if word.endswith("ied"):
        add(word[:-3] + "y")
    if word.endswith("ed"):
        add(word[:-2])
        add(word[:-1])
        if len(word) > 3 and word[-3] == word[-4]:
            add(word[:-3])
    if word.endswith("ing"):
        add(word[:-3])
        add(word[:-3] + "e")
        if len(word) > 4 and word[-4] == word[-5]:
            add(word[:-4])
    return out


# --------------------------------------------------------------------------- #
# Book assembly
# --------------------------------------------------------------------------- #

def chapter_ranges(cfg: dict) -> list[tuple[str, str, int, int]]:
    entries = sorted(cfg["chapters"], key=lambda c: c[2])
    ranges: list[tuple[str, str, int, int]] = []
    for i, (title, kind, start) in enumerate(entries):
        end = entries[i + 1][2] - 1 if i + 1 < len(entries) else cfg["last_page"]
        ranges.append((title, kind, start, end))
    return ranges


def page_path(slug: str, page: int) -> Path:
    return TEXT_DIR / slug / f"page-{page:04d}.md"


def assemble(slug: str, verbose: bool = True) -> tuple[dict, list[list[int]]]:
    cfg = BOOKS[slug]
    text_pages = load_source_pages(slug)
    verse_pages = set(cfg.get("verse_pages", []))
    headings_by_page: dict[int, list[str]] = {}
    for htitle, hpage in cfg.get("headings", []):
        headings_by_page.setdefault(hpage, []).append(htitle)
    if text_pages is None:
        (TEXT_DIR / slug).mkdir(parents=True, exist_ok=True)
    chapters: list[dict] = []
    missing_all: list[int] = []
    ranges = chapter_ranges(cfg)
    for ci, (title, kind, start, end) in enumerate(ranges):
        streams: list[tuple[bool, list[dict]]] = []
        missing: list[int] = []
        for page in range(start, end + 1):
            if text_pages is not None:
                if page not in text_pages:
                    missing.append(page)
                    continue
                blocks = parse_haiku_page(
                    text_pages[page],
                    chapter_title=title,
                    is_chapter_start=(page == start),
                    verse_page=(page in verse_pages),
                    expected_headings=headings_by_page.get(page),
                    verse_join=cfg.get("verse_join", True),
                )
                if blocks:
                    streams.append((False, blocks))
            else:
                p = page_path(slug, page)
                if not p.exists():
                    missing.append(page)
                    continue
                cont, blocks = parse_page_file(p)
                if blocks:
                    streams.append((cont, blocks))
        if missing:
            missing_all.extend(missing)
        merged = merge_page_streams(streams)
        out_blocks: list[dict] = []
        for b in merged:
            if b["type"] == "h":
                out_blocks.append({"t": "h", "text": b["text"]})
            elif b["type"] == "verse":
                lines = [ln for ln in b["lines"] if ln.strip()]
                if lines:
                    out_blocks.append({"t": "verse", "s": lines})
            elif b["type"] == "note":
                sents = split_sentences(b["text"])
                if sents:
                    out_blocks.append({"t": "note", "s": sents})
            elif b["type"] == "p":
                sents = split_sentences(b["text"])
                if sents:
                    out_blocks.append({"t": "p", "s": sents})
        chapters.append(
            {
                "id": f"{slug}-{ci + 1:02d}",
                "title": title,
                "kind": kind,
                "blocks": out_blocks,
            }
        )
    book = {
        "id": slug,
        "order": cfg["order"],
        "seriesLabel": "",
        "title": "",
        "author": "Vladimir Megre",
        "chapters": chapters,
    }
    return book, missing_all  # type: ignore[return-value]


def book_stats(book: dict) -> dict:
    sents = 0
    words = 0
    paras = 0
    for ch in book["chapters"]:
        for b in ch["blocks"]:
            if b["t"] == "p":
                paras += 1
            if "s" in b:
                sents += len(b["s"])
                words += sum(len(s.split()) for s in b["s"])
    return {"chapters": len(book["chapters"]), "sentences": sents, "words": words, "paragraphs": paras}


def all_sentences(book: dict) -> list[str]:
    out: list[str] = []
    for ch in book["chapters"]:
        for b in ch["blocks"]:
            if "s" in b:
                out.extend(b["s"])
    return out


def collect_words(sentences: list[str]) -> list[str]:
    wanted: set[str] = set()
    for s in sentences:
        for tok in iter_word_tokens(s):
            for cand in word_candidates(tok):
                wanted.add(cand)
    return sorted(wanted)


# --------------------------------------------------------------------------- #
# Output
# --------------------------------------------------------------------------- #

def write_json(path: Path, data: object, pretty: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if pretty:
        text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    else:
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


def update_library(slug: str, stats: dict, today: str) -> None:
    lib = json.loads(LIBRARY_PATH.read_text(encoding="utf-8"))
    for entry in lib["books"]:
        if entry["id"] == slug:
            entry["status"] = "ready"
            entry["chapters"] = stats["chapters"]
            entry["sentences"] = stats["sentences"]
            entry["words"] = stats["words"]
            entry["readMinutes"] = max(1, math.ceil(stats["words"] / 200))
            break
    else:
        raise SystemExit(f"library.json has no entry for {slug}")
    lib["updatedAt"] = today
    write_json(LIBRARY_PATH, lib, pretty=True)


def main() -> None:
    args = sys.argv[1:]
    if not args or args[0] not in BOOKS:
        raise SystemExit("usage: python tools/build_book.py <slug> [--check|--dump N|--no-translate]")
    slug = args[0]
    flags = set(a for a in args[1:] if a.startswith("--"))
    dump_idx = None
    if "--dump" in args:
        dump_idx = int(args[args.index("--dump") + 1])

    book, missing = assemble(slug)
    cfg = BOOKS[slug]

    if "--check" in args or "--dump" in args:
        print(f"== {slug}: {len(book['chapters'])} chapters, {len(missing)} missing pages ==")
        if missing:
            print("MISSING PAGES:", ", ".join(map(str, missing)))
        total_s = 0
        for i, ch in enumerate(book["chapters"]):
            blocks = ch["blocks"]
            ns = sum(len(b.get("s", [])) for b in blocks)
            nw = sum(len(s.split()) for b in blocks for s in b.get("s", []))
            total_s += ns
            kinds = {}
            for b in blocks:
                kinds[b["t"]] = kinds.get(b["t"], 0) + 1
            kindtxt = " ".join(f"{k}:{v}" for k, v in sorted(kinds.items()))
            first = ""
            for b in blocks:
                txt = b.get("text") or (b.get("s") or [""])[0]
                first = txt[:60]
                break
            print(f"[{i:02d}] {ch['kind']:7s} p{chapter_ranges(cfg)[i][2]:>3}-{chapter_ranges(cfg)[i][3]:<3} s={ns:<4} w={nw:<5} {kindtxt:<28} {ch['title'][:38]!r} » {first!r}")
        print("TOTAL sentences:", total_s)
        if dump_idx is not None:
            ch = book["chapters"][dump_idx]
            print(f"\n===== [{dump_idx}] {ch['title']} ({ch['kind']}) =====")
            for b in ch["blocks"]:
                if b["t"] == "h":
                    print(f"\n## {b['text']}")
                elif b["t"] == "verse":
                    print("\n> " + "\n> ".join(b["s"]))
                elif b["t"] == "note":
                    print("\n[note] " + " ".join(b["s"]))
                else:
                    print("\n" + " ".join(b["s"]))
        return

    if missing:
        raise SystemExit(
            f"{slug}: cannot build, {len(missing)} transcript pages missing: {', '.join(map(str, missing[:40]))}"
        )

    import translate as tr

    stats = book_stats(book)
    sentences = all_sentences(book)
    print(f"[build] {slug}: {stats['chapters']} chapters, {stats['sentences']} sentences, {stats['words']} words")

    if "--no-translate" in args:
        with open(LIBRARY_PATH, encoding="utf-8") as fh:
            meta = next(b for b in json.load(fh)["books"] if b["id"] == slug)
        book.update(
            {
                "order": meta["order"],
                "seriesLabel": meta["seriesLabel"],
                "title": meta["title"],
                "author": meta.get("author", "Vladimir Megre"),
            }
        )
        if meta.get("translator"):
            book["translator"] = meta["translator"]
        write_json(BOOKS_DIR / f"{slug}.json", book)
        print("[build] wrote book JSON only (no translation)")
        return

    tr.translate_sentences(sentences, batch_size=30, workers=8)
    missing_s = [s for s in sentences if not tr.get_sentence_translation(s)]
    if missing_s:
        raise SystemExit(f"{slug}: {len(missing_s)} sentences still untranslated, e.g. {missing_s[0][:80]!r}")

    words = collect_words(sentences)
    tr.translate_words(words, workers=8)
    pack_words = {}
    empty_words = []
    for w in words:
        meaning = tr.get_word_meaning(w)
        if meaning:
            pack_words[w] = meaning
        else:
            empty_words.append(w)
    print(f"[build] dictionary: {len(pack_words)}/{len(words)} words with meanings; {len(empty_words)} empty")
    if empty_words:
        print("        empty examples:", ", ".join(empty_words[:25]))

    with open(LIBRARY_PATH, encoding="utf-8") as fh:
        meta = next(b for b in json.load(fh)["books"] if b["id"] == slug)
    book.update(
        {
            "order": meta["order"],
            "seriesLabel": meta["seriesLabel"],
            "title": meta["title"],
            "author": meta.get("author", "Vladimir Megre"),
        }
    )
    if meta.get("translator"):
        book["translator"] = meta["translator"]

    lookup = {
        "id": slug,
        "sentences": [tr.get_sentence_translation(s) for s in sentences],
        "words": pack_words,
    }
    write_json(BOOKS_DIR / f"{slug}.json", book)
    write_json(LOOKUPS_DIR / f"{slug}.json", lookup)
    import datetime

    update_library(slug, stats, datetime.date.today().isoformat())
    print(f"[build] wrote books/{slug}.json, lookups/{slug}.json and updated library.json")


if __name__ == "__main__":
    main()
