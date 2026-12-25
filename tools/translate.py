"""Build-time Persian translation helpers with persistent caches.

Nothing in here runs in the browser. Sentences and words are translated once via
the public Google Translate web endpoint and stored as JSON caches under
tools/cache/translate/ so that interrupted builds resume and later books only
fetch what is still missing.
"""
from __future__ import annotations

import hashlib
import json
import os
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Iterable

import requests

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "tools" / "cache" / "translate"
SENTENCES_FILE = CACHE_DIR / "sentences.json"
WORDS_FILE = CACHE_DIR / "words.json"

SINGLE_URL = "https://translate.googleapis.com/translate_a/single"
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
    ),
    "Accept": "*/*",
}

POS_FA = {
    "noun": "اسم",
    "verb": "فعل",
    "adjective": "صفت",
    "adverb": "قید",
    "pronoun": "ضمیر",
    "preposition": "حرف اضافه",
    "conjunction": "حرف ربط",
    "interjection": "حرف ندا",
    "numeral": "عدد",
    "number": "عدد",
    "article": "حرف تعریف",
    "determiner": "حرف تعریف",
    "particle": "حرف",
    "prefix": "پیشوند",
    "suffix": "پسوند",
    "abbreviation": "مخفف",
    "auxiliary verb": "فعل کمکی",
    "modal verb": "فعل وجهی",
    "proper noun": "نام خاص",
    "exclamation": "حرف ندا",
}

_local = threading.local()
_cache_lock = threading.Lock()
_sentence_cache: dict[str, str] | None = None
_word_cache: dict[str, str] | None = None
_dirty_sentences = 0
_dirty_words = 0


def _session() -> requests.Session:
    s = getattr(_local, "session", None)
    if s is None:
        s = requests.Session()
        s.headers.update(HEADERS)
        _local.session = s
    return s


def _atomic_write(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def _load(path: Path) -> dict[str, str]:
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def sentence_key(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def _s_cache() -> dict[str, str]:
    global _sentence_cache
    if _sentence_cache is None:
        _sentence_cache = _load(SENTENCES_FILE)
    return _sentence_cache


def _w_cache() -> dict[str, str]:
    global _word_cache
    if _word_cache is None:
        _word_cache = _load(WORDS_FILE)
    return _word_cache


def flush(force: bool = False) -> None:
    global _dirty_sentences, _dirty_words
    with _cache_lock:
        if _sentence_cache is not None and (_dirty_sentences >= 20 or (force and _dirty_sentences)):
            _atomic_write(SENTENCES_FILE, _sentence_cache)
            _dirty_sentences = 0
        if _word_cache is not None and (_dirty_words >= 25 or (force and _dirty_words)):
            _atomic_write(WORDS_FILE, _word_cache)
            _dirty_words = 0


class TranslateError(RuntimeError):
    pass


def _post(params: dict, q: str, timeout: float = 30.0, attempts: int = 6) -> object:
    sess = _session()
    last_exc: Exception | None = None
    for attempt in range(attempts):
        try:
            r = sess.post(SINGLE_URL, params=params, data={"q": q}, timeout=timeout)
            if r.status_code == 200:
                return r.json()
            if r.status_code in (429, 500, 502, 503, 504):
                wait = min(30.0, (1.6 ** attempt) + random.random())
                time.sleep(wait)
                continue
            raise TranslateError(f"HTTP {r.status_code}: {r.text[:160]}")
        except (requests.RequestException, ValueError) as exc:
            last_exc = exc
            time.sleep(min(10.0, 0.8 * (attempt + 1)))
    raise TranslateError(f"request failed after {attempts} attempts: {last_exc}")


# --------------------------------------------------------------------------- #
# Sentences
# --------------------------------------------------------------------------- #

def _clean_translation(text: str) -> str:
    return " ".join(text.replace("\u200c", "\u200c").split())


def _translate_one_sentence(sentence: str) -> str:
    data = _post({"client": "gtx", "sl": "en", "tl": "fa", "dt": "t"}, sentence)
    try:
        segments = data[0]
        out = " ".join((seg[0] or "").strip() for seg in segments if seg and seg[0])
        out = _clean_translation(out)
        if not out:
            raise TranslateError("empty translation")
        return out
    except Exception as exc:  # noqa: BLE001
        raise TranslateError(f"Bad response for sentence: {sentence[:60]!r}: {exc}") from exc


def _translate_sentence_batch(batch: list[str]) -> list[str] | None:
    """Translate newline separated sentences. Returns None when alignment is unsafe."""
    q = "\n".join(batch)
    data = _post({"client": "gtx", "sl": "en", "tl": "fa", "dt": "t"}, q)
    try:
        segs = data[0]
    except Exception:
        return None
    if not isinstance(segs, list):
        return None
    # Google returns one segment per input line (each ending with \n except last).
    texts = [seg[0] or "" for seg in segs if seg]
    if len(texts) != len(batch):
        return None
    joined = "".join(texts)
    parts = joined.split("\n")
    if len(parts) != len(batch):
        return None
    out = [_clean_translation(p) for p in parts]
    if any(not p for p in out):
        return None
    return out


def translate_sentences(sentences: Iterable[str], batch_size: int = 30, workers: int = 4, log=print) -> dict[str, str]:
    """Ensure every sentence has a cached Persian translation. Returns the cache."""
    global _dirty_sentences
    cache = _s_cache()
    ordered: list[str] = []
    seen: set[str] = set()
    for s in sentences:
        s = s.strip()
        if s and s not in seen:
            seen.add(s)
            ordered.append(s)
    missing = [s for s in ordered if sentence_key(s) not in cache]
    total = len(ordered)
    log(f"[translate] sentences: {total} unique, {len(missing)} missing")
    if not missing:
        return cache

    batches: list[list[str]] = []
    current: list[str] = []
    current_len = 0
    for s in missing:
        if current and (len(current) >= batch_size or current_len + len(s) > 3600):
            batches.append(current)
            current = []
            current_len = 0
        current.append(s)
        current_len += len(s) + 1
    if current:
        batches.append(current)
    done = 0
    lock = threading.Lock()

    def run_batch(batch: list[str]) -> dict[str, str]:
        results: dict[str, str] = {}
        try:
            out = _translate_sentence_batch(batch)
        except Exception:
            out = None
        if out is None:
            # Fall back to one request per sentence.
            for s in batch:
                for attempt in range(3):
                    try:
                        results[s] = _translate_one_sentence(s)
                        break
                    except Exception as exc:
                        if attempt == 2:
                            log(f"[translate]   WARN keeping original for {s[:70]!r}: {exc}")
                            results[s] = s
                        else:
                            time.sleep(1.5 * (attempt + 1))
        else:
            for s, t in zip(batch, out):
                results[s] = t
        return results

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(run_batch, b): b for b in batches}
        for fut in as_completed(futures):
            res = fut.result()
            with _cache_lock:
                for s, t in res.items():
                    cache[sentence_key(s)] = t
                _dirty_sentences += len(res)
            done += len(res)
            flush()
            if done % max(batch_size, 30) < len(res) or done == len(missing):
                log(f"[translate]   {done}/{len(missing)} sentences")
    flush(force=True)
    return cache


def get_sentence_translation(sentence: str) -> str:
    return _s_cache().get(sentence_key(sentence), "")


# --------------------------------------------------------------------------- #
# Words
# --------------------------------------------------------------------------- #

def _meaning_from_dict_groups(groups: list) -> str:
    parts: list[str] = []
    for group in groups[:3]:
        try:
            pos, terms = group[0], group[1]
        except Exception:
            continue
        terms = [str(t).strip() for t in (terms or []) if str(t).strip()]
        if not terms:
            continue
        pos_fa = POS_FA.get(str(pos).lower(), str(pos))
        # keep the three strongest equivalents
        label = f"{pos_fa}: {'، '.join(terms[:3])}"
        parts.append(label)
    return "؛ ".join(parts)


def _meaning_from_plain(word: str) -> str:
    try:
        data = _post({"client": "gtx", "sl": "en", "tl": "fa", "dt": "t"}, word)
        text = "".join(seg[0] or "" for seg in (data[0] or []) if seg)
        text = _clean_translation(text)
        if not text or text.lower().strip(" .") == word.lower():
            return ""
        return text
    except Exception:
        return ""


def fetch_word_meaning(word: str) -> str:
    data = _post({"client": "gtx", "sl": "en", "tl": "fa", "dt": "bd"}, word)
    meaning = ""
    try:
        groups = data[1]
        if groups:
            meaning = _meaning_from_dict_groups(groups)
    except Exception:
        meaning = ""
    if not meaning:
        meaning = _meaning_from_plain(word)
    return meaning


def translate_words(words: Iterable[str], workers: int = 8, log=print) -> dict[str, str]:
    """Ensure every word has a cached Persian meaning. Returns the cache."""
    global _dirty_words
    cache = _w_cache()
    wanted = sorted({w for w in words if w})
    missing = [w for w in wanted if w not in cache]
    log(f"[translate] words: {len(wanted)} unique, {len(missing)} missing")
    if not missing:
        return cache

    done = 0
    errors = 0

    def run_word(w: str) -> tuple[str, str]:
        return w, fetch_word_meaning(w)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(run_word, w): w for w in missing}
        for fut in as_completed(futures):
            w = futures[fut]
            try:
                _, meaning = fut.result()
            except Exception as exc:  # noqa: BLE001
                errors += 1
                if errors <= 5:
                    log(f"[translate]   word {w!r} failed: {exc}")
                continue
            with _cache_lock:
                cache[w] = meaning
                _dirty_words += 1
            done += 1
            if done % 25 < 1:
                flush()
                log(f"[translate]   {done}/{len(missing)} words")
    flush(force=True)
    log(f"[translate] words done: {done}/{len(missing)} ok, {errors} errors")
    return cache


def get_word_meaning(word: str) -> str:
    return _w_cache().get(word, "")


if __name__ == "__main__":
    import sys

    if len(sys.argv) > 1 and sys.argv[1] == "test":
        sample = ["The ringing cedar stood in the glade.", "Anastasia looked at the stars."]
        translate_sentences(sample)
        for s in sample:
            print(s, "=>", get_sentence_translation(s))
        words = ["cedar", "glade", "looked", "ringing", "anastasia", "slowly"]
        translate_words(words)
        for w in words:
            print(w, "=>", get_word_meaning(w))
