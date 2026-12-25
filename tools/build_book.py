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
    t = re.sub(r"\s+", " ", t)
    return t.strip()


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
    return t[-1] in ".!?…:;"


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
    'previous paragraph did not end a sentence' for unmarked continuations."""
    out: list[dict] = []
    for cont, blocks in page_streams:
        first = 0
        if blocks:
            b0 = blocks[0]
            if cont and out:
                last = out[-1]
                if b0["type"] == "p" and last["type"] == "p":
                    last["text"] = join_text(last["text"], b0["text"])
                    first = 1
                elif b0["type"] == "verse" and last["type"] == "verse":
                    last["lines"].extend(b0["lines"])
                    first = 1
                elif b0["type"] in ("note", "note+") and last["type"] == "note":
                    last["text"] = join_text(last["text"], b0["text"])
                    first = 1
            elif (
                not cont
                and b0["type"] == "p"
                and out
                and out[-1]["type"] == "p"
                and not ends_sentence(out[-1]["text"])
            ):
                out[-1]["text"] = join_text(out[-1]["text"], b0["text"])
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
            out.append(b)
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
    stream_dir = TEXT_DIR / slug
    stream_dir.mkdir(parents=True, exist_ok=True)
    chapters: list[dict] = []
    missing_all: list[int] = []
    for ci, (title, kind, start, end) in enumerate(chapter_ranges(cfg)):
        streams: list[tuple[bool, list[dict]]] = []
        missing: list[int] = []
        for page in range(start, end + 1):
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

    tr.translate_sentences(sentences, batch_size=30, workers=4)
    missing_s = [s for s in sentences if not tr.get_sentence_translation(s)]
    if missing_s:
        raise SystemExit(f"{slug}: {len(missing_s)} sentences still untranslated, e.g. {missing_s[0][:80]!r}")

    words = collect_words(sentences)
    tr.translate_words(words, workers=6)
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
