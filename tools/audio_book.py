#!/usr/bin/env python3
"""Build chapter narration for a book.

Pipeline (per chapter, resumable via tools/audio_cache/<book>/):
  1. Compose the spoken text: chapter title intro + block headings + sentences.
  2. Split it into sentence-aligned chunks (~3.5 KB) and synthesize each chunk
     with edge-tts (en-US-AndrewNeural at -10%, word boundaries on), caching
     every finished chunk so retries only redo the missing piece. configure_edge_endpoint()
     switches edge-tts to the newer api.msedgeservices.com Read Aloud host (the
     one Edge 155 / text-to-speech.online use), which is far more reliable than
     the legacy speech.platform.bing.com host.
  3. Stitch the chunk MP3s, align word boundaries back to the book's sentences
     and convert to Opus (32 kbps mono, Ogg) with ffmpeg.
  4. Upload the Opus file as a voice note to the public Telegram channel
     (post number = message_id, which the browser resolves through the Worker).
  5. Write public/data/audio/<bookId>.json for the reader.

Usage:
  python tools/audio_book.py anastasia
  python tools/audio_book.py anastasia --chapters 0,1        # only these indices
  python tools/audio_book.py anastasia --force               # redo everything
  python tools/audio_book.py anastasia --workers 2 --gap 0.5

The bot token comes from $TELEGRAM_BOT_TOKEN or ~/.telegram_bot.json
(never written into the repository).
"""

from __future__ import annotations

import argparse
import asyncio
import difflib
import hashlib
import json
import os
import random
import re
import subprocess
import sys
import time
from pathlib import Path

import edge_tts
import requests

ROOT = Path(__file__).resolve().parent.parent
BOOKS_DIR = ROOT / "public" / "data" / "books"
AUDIO_DIR = ROOT / "public" / "data" / "audio"
CACHE_DIR = ROOT / "tools" / "audio_cache"

VOICE = "en-US-AndrewNeural"
RATE = "-10%"
BITRATE = "32k"
CHANNEL = "faagssdgsdaabliessdfsd"
WORKER = "https://audio.rez4ie-vocab.workers.dev"
TEXT_VERSION = 1

# Newer Edge Read Aloud endpoint (same one the Edge browser / text-to-speech.online
# uses). The legacy speech.platform.bing.com host frequently closes WebSockets
# before sending audio; this host accepts the standard public client token.
EDGE_TRUSTED_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
EDGE_WSS_URL = (
    "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1"
    f"?TrustedClientToken={EDGE_TRUSTED_TOKEN}"
    f"&Ocp-Apim-Subscription-Key={EDGE_TRUSTED_TOKEN}"
)
EDGE_SEC_MS_GEC_VERSION = "2-155.0.4283.45"
EDGE_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36 Edg/155.0.0.0"
)

MAX_CHUNK_BYTES = 3500
TTS_ATTEMPTS = 6
TTS_TIMEOUT = 360
MP3_BYTES_PER_SECOND = 6000.0  # edge-tts output is 24 kHz mono MP3 at 48 kbps

TERMINAL_PUNCT = tuple(".!?…\"'”’")


def log(msg: str) -> None:
    print(msg, flush=True)


def load_token() -> str:
    env = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    if env:
        return env
    token_path = Path.home() / ".telegram_bot.json"
    if not token_path.exists():
        raise SystemExit(f"Telegram token not found at {token_path} (set TELEGRAM_BOT_TOKEN).")
    data = json.loads(token_path.read_text(encoding="utf-8"))
    token = (data.get("token") or "").strip()
    if not token:
        raise SystemExit(f"No token in {token_path}.")
    return token


def ensure_end(text: str) -> str:
    text = text.strip()
    if not text:
        return text
    if text[-1] not in TERMINAL_PUNCT:
        text += "."
    return text


def compose_chapter(chapter: dict, chapter_number: int) -> tuple[list[tuple[int | None, str]], int]:
    """Return ([(sentence_index or None, text), ...], sentence_count)."""
    segs: list[tuple[int | None, str]] = []
    title = (chapter.get("title") or "").strip()
    kind = chapter.get("kind")
    if kind == "chapter":
        intro = f"Chapter {chapter_number}."
        if title and title.lower() != "untitled":
            intro += " " + ensure_end(title)
        segs.append((None, intro))
    elif title:
        segs.append((None, ensure_end(title)))

    sid = 0
    for block in chapter.get("blocks", []):
        if block.get("t") == "h" and block.get("text"):
            segs.append((None, ensure_end(str(block["text"]))))
        for sentence in block.get("s") or []:
            clean = re.sub(r"\s+", " ", str(sentence)).strip()
            if clean:
                segs.append((sid, clean))
            sid += 1
    return segs, sid


def chapter_text(segs: list[tuple[int | None, str]]) -> str:
    return " ".join(text for _, text in segs if text)


def text_hash(chapter_id: str, segs: list[tuple[int | None, str]]) -> str:
    payload = json.dumps(
        {
            "v": TEXT_VERSION,
            "voice": VOICE,
            "rate": RATE,
            "bitrate": BITRATE,
            "id": chapter_id,
            "segs": segs,
        },
        ensure_ascii=False,
    )
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()[:20]


_TOKEN_RE = re.compile(r"[a-z0-9]+(?:['’][a-z0-9]+)*")


def norm_tokens(text: str) -> list[str]:
    return _TOKEN_RE.findall(text.lower().replace("’", "'"))


def build_sentence_timings(
    segs: list[tuple[int | None, str]],
    total_sentences: int,
    bounds: list[dict],
    duration_ms: int,
) -> tuple[list[list[int]], float]:
    """Align edge-tts WordBoundary events to sentences.

    bounds entries: {"offset": ticks (100ns), "duration": ticks, "text": str}.
    Returns ([[startMs, endMs], ...], match_ratio).
    """
    exp_tokens: list[str] = []
    exp_sids: list[int | None] = []
    for sid, text in segs:
        for tok in norm_tokens(text):
            exp_tokens.append(tok)
            exp_sids.append(sid)

    bnd_tokens: list[str] = []
    bnd_times: list[tuple[float, float]] = []
    for b in bounds:
        t0 = b["offset"] / 10000.0
        t1 = (b["offset"] + b["duration"]) / 10000.0
        for tok in norm_tokens(str(b.get("text") or "")):
            bnd_tokens.append(tok)
            bnd_times.append((t0, t1))

    matcher = difflib.SequenceMatcher(None, exp_tokens, bnd_tokens, autojunk=False)
    per_sentence: list[list[tuple[float, float]]] = [[] for _ in range(total_sentences)]
    matched = 0
    for a, b, size in matcher.get_matching_blocks():
        for k in range(size):
            matched += 1
            sid = exp_sids[a + k]
            if sid is not None and sid < total_sentences:
                per_sentence[sid].append(bnd_times[b + k])

    raw: list[list[float] | None] = []
    for sid in range(total_sentences):
        events = per_sentence[sid]
        if events:
            raw.append([events[0][0], events[-1][1]])
        else:
            raw.append(None)

    # Fill gaps (empty/symbol-only sentences) by spreading between neighbours.
    i = 0
    while i < total_sentences:
        if raw[i] is not None:
            i += 1
            continue
        j = i
        while j < total_sentences and raw[j] is None:
            j += 1
        start = raw[i - 1][1] if i > 0 and raw[i - 1] is not None else 0.0
        end = raw[j][0] if j < total_sentences and raw[j] is not None else float(duration_ms)
        if end < start:
            end = start
        count = j - i
        for x in range(i, j):
            a = start + (end - start) * (x - i) / count
            b = start + (end - start) * (x - i + 1) / count
            raw[x] = [a, b]
        i = j

    out: list[list[int]] = []
    prev_end = 0.0
    for pair in raw:
        assert pair is not None
        start = max(0.0, min(float(duration_ms), pair[0]))
        end = max(start, min(float(duration_ms), pair[1]))
        if start < prev_end:
            start = prev_end
            end = max(start, end)
        if end > duration_ms:
            end = float(duration_ms)
        if end < start:
            end = start
        out.append([int(round(start)), int(round(end))])
        prev_end = float(end)

    if out:
        out[-1][1] = int(duration_ms)
    ratio = matched / max(1, len(exp_tokens))
    return out, ratio


def configure_edge_endpoint() -> None:
    """Point edge-tts at the newer Edge Read Aloud endpoint.

    text-to-speech.online (and Edge 155) talk to api.msedgeservices.com with the
    public TrustedClientToken; the legacy speech.platform.bing.com endpoint used
    by edge-tts defaults drops most connections before any audio arrives.
    """
    from edge_tts import communicate as edge_communicate

    edge_communicate.WSS_URL = EDGE_WSS_URL
    edge_communicate.SEC_MS_GEC_VERSION = EDGE_SEC_MS_GEC_VERSION
    headers = dict(edge_communicate.WSS_HEADERS)
    headers["User-Agent"] = EDGE_USER_AGENT
    headers["Origin"] = "https://www.text-to-speech.online"
    edge_communicate.WSS_HEADERS = headers


async def synth_tts(text: str, label: str) -> tuple[bytes, list[dict]]:
    """Synthesize one chunk with retries on transient edge-tts failures."""
    last_error: Exception | None = None
    for attempt in range(TTS_ATTEMPTS):
        try:
            communicate = edge_tts.Communicate(text, VOICE, rate=RATE, boundary="WordBoundary")
            audio = bytearray()
            bounds: list[dict] = []
            async for chunk in communicate.stream():
                if chunk["type"] == "audio":
                    audio.extend(chunk["data"])
                elif chunk["type"] == "WordBoundary":
                    bounds.append(
                        {
                            "offset": int(chunk["offset"]),
                            "duration": int(chunk["duration"]),
                            "text": str(chunk.get("text") or ""),
                        }
                    )
            if not audio:
                raise RuntimeError("edge-tts returned no audio")
            if not bounds:
                raise RuntimeError("edge-tts returned no word boundaries")
            return bytes(audio), bounds
        except Exception as error:  # noqa: BLE001 - retry any TTS/network error
            last_error = error
            if attempt >= TTS_ATTEMPTS - 1:
                break
            wait = min(45.0, 3.0 * (2**attempt)) + random.uniform(0.0, 1.5)
            log(
                f"{label}: attempt {attempt + 1}/{TTS_ATTEMPTS} failed "
                f"({type(error).__name__}: {error}); retrying in {wait:.0f}s"
            )
            await asyncio.sleep(wait)
    raise RuntimeError(f"edge-tts failed after {TTS_ATTEMPTS} attempts: {last_error}")


def group_chunks(segs: list[tuple[int | None, str]]) -> list[list[tuple[int | None, str]]]:
    """Group whole sentences into spoken chunks under the byte limit."""
    chunks: list[list[tuple[int | None, str]]] = []
    current: list[tuple[int | None, str]] = []
    size = 0
    for seg in segs:
        part = len(seg[1].encode("utf-8")) + 1
        if current and size + part > MAX_CHUNK_BYTES:
            chunks.append(current)
            current = []
            size = 0
        current.append(seg)
        size += part
    if current:
        chunks.append(current)
    return chunks or [[(None, "")]]


def chunk_key(text: str) -> str:
    payload = json.dumps(
        {"v": TEXT_VERSION, "voice": VOICE, "rate": RATE, "text": text},
        ensure_ascii=False,
    )
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()[:20]


async def synth_chapter(
    segs: list[tuple[int | None, str]],
    label: str,
    cache_dir: Path,
    gap: float,
) -> tuple[bytes, list[dict], int, float]:
    """Return (stitched MP3 bytes, adjusted bounds, chunk count, seconds spent)."""
    chunks = group_chunks(segs)
    chunk_dir = cache_dir / "chunks"
    chunk_dir.mkdir(parents=True, exist_ok=True)
    started = time.time()

    parts: list[bytes] = []
    bounds: list[dict] = []
    offset_ms = 0.0
    for index, chunk in enumerate(chunks):
        text = " ".join(t for _, t in chunk if t)
        key = chunk_key(text)
        mp3_path = chunk_dir / f"{key}.mp3"
        meta_path = chunk_dir / f"{key}.json"
        mp3_bytes: bytes | None = None
        chunk_bounds: list[dict] | None = None
        if mp3_path.exists() and meta_path.exists():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                mp3_bytes = mp3_path.read_bytes()
                chunk_bounds = meta.get("bounds") or None
                if not mp3_bytes or not chunk_bounds:
                    mp3_bytes = None
                    chunk_bounds = None
            except Exception:  # noqa: BLE001 - treat corrupt cache as a miss
                mp3_bytes = None
                chunk_bounds = None
        if mp3_bytes is None or chunk_bounds is None:
            log(f"{label}: chunk {index + 1}/{len(chunks)} ({len(text)} chars)…")
            try:
                mp3_bytes, chunk_bounds = await asyncio.wait_for(
                    synth_tts(text, f"{label} chunk {index + 1}/{len(chunks)}"),
                    timeout=TTS_TIMEOUT,
                )
            except asyncio.TimeoutError as error:
                raise RuntimeError(f"chunk {index + 1} timed out after {TTS_TIMEOUT}s") from error
            temporary = mp3_path.with_suffix(f".{os.getpid()}.tmp")
            temporary.write_bytes(mp3_bytes)
            temporary.replace(mp3_path)
            meta_tmp = meta_path.with_suffix(f".{os.getpid()}.tmp")
            meta_tmp.write_text(
                json.dumps(
                    {
                        "v": TEXT_VERSION,
                        "voice": VOICE,
                        "rate": RATE,
                        "text": text,
                        "bounds": chunk_bounds,
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            meta_tmp.replace(meta_path)
            if gap > 0:
                await asyncio.sleep(gap)
        shifted = int(round(offset_ms * 10000.0))
        for b in chunk_bounds:
            bounds.append(
                {
                    "offset": int(b["offset"]) + shifted,
                    "duration": int(b["duration"]),
                    "text": b.get("text", ""),
                }
            )
        parts.append(mp3_bytes)
        offset_ms += len(mp3_bytes) * 1000.0 / MP3_BYTES_PER_SECOND

    return b"".join(parts), bounds, len(chunks), time.time() - started


def convert_to_opus(mp3_bytes: bytes, opus_path: Path, tmp_dir: Path) -> None:
    tmp_dir.mkdir(parents=True, exist_ok=True)
    mp3_path = tmp_dir / (opus_path.stem + ".mp3")
    mp3_path.write_bytes(mp3_bytes)
    try:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(mp3_path),
                "-ac",
                "1",
                "-c:a",
                "libopus",
                "-b:a",
                BITRATE,
                "-application",
                "voip",
                "-vbr",
                "on",
                str(opus_path),
            ],
            check=True,
        )
    finally:
        mp3_path.unlink(missing_ok=True)


def probe_duration_ms(path: Path) -> int:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
            str(path),
        ],
        text=True,
    ).strip()
    return int(round(float(out) * 1000))


def upload_voice(token: str, opus_path: Path, caption: str, retries: int = 4) -> int:
    url = f"https://api.telegram.org/bot{token}/sendVoice"
    for attempt in range(retries):
        try:
            with opus_path.open("rb") as fh:
                response = requests.post(
                    url,
                    data={"chat_id": "@" + CHANNEL, "caption": caption[:1000]},
                    files={"voice": (opus_path.name, fh, "audio/ogg")},
                    timeout=180,
                )
            try:
                payload = response.json()
            except ValueError:
                payload = {}
            if response.ok and payload.get("ok"):
                return int(payload["result"]["message_id"])
            description = payload.get("description") or response.text[:200]
            retry_after = (payload.get("parameters") or {}).get("retry_after")
            log(f"      upload attempt {attempt + 1}/{retries} failed: {response.status_code} {description}")
            if response.status_code == 429 and retry_after:
                time.sleep(float(retry_after) + 1)
            elif attempt < retries - 1:
                time.sleep(3 * (attempt + 1))
            else:
                raise RuntimeError(f"Telegram upload failed: {description}")
        except requests.RequestException as error:
            log(f"      upload attempt {attempt + 1}/{retries} network error: {error}")
            if attempt < retries - 1:
                time.sleep(3 * (attempt + 1))
            else:
                raise
    raise RuntimeError("Telegram upload failed")


async def process_chapter(
    book: dict,
    chapter_index: int,
    chapter_number: int,
    token: str,
    cache_dir: Path,
    force: bool,
    gap: float,
    sem: asyncio.Semaphore,
    upload_lock: asyncio.Lock,
    stats: dict,
) -> dict | None:
    chapter = book["chapters"][chapter_index]
    chapter_id = chapter["id"]
    label = f"[{chapter_index:02d}] {chapter['title'][:44]}"
    segs, total_sentences = compose_chapter(chapter, chapter_number)
    text = chapter_text(segs)
    digest = text_hash(chapter_id, segs)
    state_path = cache_dir / f"{chapter_id}.json"
    opus_path = cache_dir / f"{chapter_id}.opus"

    state: dict = {}
    if state_path.exists():
        try:
            state = json.loads(state_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            state = {}

    def save_state() -> None:
        temporary = state_path.with_suffix(f".{os.getpid()}.tmp")
        temporary.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
        temporary.replace(state_path)

    need_generate = force or not (
        state.get("hash") == digest and opus_path.exists() and opus_path.stat().st_size > 0
    )

    if need_generate:
        async with sem:
            t0 = time.time()
            log(f"{label}: generating ({len(text)} chars, {total_sentences} sentences)…")
            mp3_bytes, bounds, chunk_count, tts_seconds = await synth_chapter(segs, label, cache_dir, gap)
            convert_to_opus(mp3_bytes, opus_path, cache_dir)
            duration_ms = probe_duration_ms(opus_path)
            timings, match_ratio = build_sentence_timings(segs, total_sentences, bounds, duration_ms)
            elapsed = time.time() - t0
            log(
                f"{label}: generated in {elapsed:.0f}s (tts {tts_seconds:.0f}s, {chunk_count} chunks) — "
                f"{duration_ms / 1000:.0f}s audio, {opus_path.stat().st_size / 1e6:.2f} MB, "
                f"word match {match_ratio * 100:.1f}%"
            )
            state = {
                "id": chapter_id,
                "hash": digest,
                "voice": VOICE,
                "rate": RATE,
                "bitrate": BITRATE,
                "post": None,
                "durationMs": duration_ms,
                "bytes": opus_path.stat().st_size,
                "chars": len(text),
                "sentences": timings,
                "match": round(match_ratio, 4),
                "generatedAt": int(time.time()),
                "updatedAt": int(time.time()),
            }
            save_state()
        stats["generated"] += 1
    else:
        log(f"{label}: cached ({(state.get('durationMs') or 0) / 1000:.0f}s audio)")

    if state.get("post") is None:
        async with upload_lock:
            caption = f"{book['title']} — {chapter['title']}"
            log(f"{label}: uploading to Telegram ({(state.get('bytes') or opus_path.stat().st_size) / 1e6:.2f} MB)…")
            post = await asyncio.to_thread(upload_voice, token, opus_path, caption)
            state["post"] = int(post)
            state["updatedAt"] = int(time.time())
            save_state()
            log(f"{label}: uploaded as post {post}")
            stats["uploaded"] += 1
        await asyncio.sleep(0.8)
    else:
        log(f"{label}: already on Telegram (post {state['post']})")

    stats["done"] += 1
    return state


def aggregate(book: dict, cache_dir: Path) -> dict:
    """Assemble public/data/audio/<bookId>.json from cached chapter states."""
    numbers: list[int] = []
    n = 0
    for ch in book["chapters"]:
        if ch.get("kind") == "chapter":
            n += 1
            numbers.append(n)
        else:
            numbers.append(n)

    chapters: dict[str, dict] = {}
    missing: list[str] = []
    for idx, chapter in enumerate(book["chapters"]):
        segs, _ = compose_chapter(chapter, numbers[idx] or 1)
        digest = text_hash(chapter["id"], segs)
        state_path = cache_dir / f"{chapter['id']}.json"
        if not state_path.exists():
            missing.append(chapter["id"])
            continue
        state = json.loads(state_path.read_text(encoding="utf-8"))
        if state.get("hash") != digest or not state.get("post"):
            missing.append(chapter["id"])
            continue
        chapters[chapter["id"]] = {
            "post": state["post"],
            "durationMs": state["durationMs"],
            "sentences": state["sentences"],
        }

    return {
        "bookId": book["id"],
        "voice": VOICE,
        "rate": RATE,
        "channel": CHANNEL,
        "worker": WORKER,
        "chapters": chapters,
        "missing": missing,
    }


async def run_book(args: argparse.Namespace) -> int:
    book_path = BOOKS_DIR / f"{args.book}.json"
    if not book_path.exists():
        raise SystemExit(f"No such book file: {book_path}")
    book = json.loads(book_path.read_text(encoding="utf-8"))
    cache_dir = CACHE_DIR / args.book
    cache_dir.mkdir(parents=True, exist_ok=True)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    numbers: list[int] = []
    n = 0
    for ch in book["chapters"]:
        if ch.get("kind") == "chapter":
            n += 1
            numbers.append(n)
        else:
            numbers.append(n)

    all_indices = list(range(len(book["chapters"])))
    if args.chapters:
        wanted = {int(x) for x in args.chapters.split(",") if x.strip() != ""}
        indices = [i for i in all_indices if i in wanted]
    else:
        indices = all_indices

    token = load_token()
    configure_edge_endpoint()
    sem = asyncio.Semaphore(args.workers)
    upload_lock = asyncio.Lock()
    stats = {"generated": 0, "uploaded": 0, "done": 0, "failed": 0}
    t0 = time.time()

    async def guarded(idx: int) -> None:
        try:
            await process_chapter(
                book=book,
                chapter_index=idx,
                chapter_number=numbers[idx] or 1,
                token=token,
                cache_dir=cache_dir,
                force=args.force,
                gap=args.gap,
                sem=sem,
                upload_lock=upload_lock,
                stats=stats,
            )
        except Exception as error:  # noqa: BLE001
            stats["failed"] += 1
            log(f"[{idx:02d}] FAILED: {type(error).__name__}: {error}")

    await asyncio.gather(*(guarded(i) for i in indices))

    pack = aggregate(book, cache_dir)
    out_path = AUDIO_DIR / f"{args.book}.json"
    out_path.write_text(
        json.dumps(pack, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    log(
        f"done: {stats['done']}/{len(indices)} chapters processed "
        f"({stats['generated']} generated, {stats['uploaded']} uploaded, {stats['failed']} failed) "
        f"in {(time.time() - t0) / 60:.1f} min"
    )
    log(f"wrote {out_path.relative_to(ROOT)} with {len(pack['chapters'])} chapters")
    if pack["missing"]:
        log(f"missing audio for {len(pack['missing'])} chapter(s): {', '.join(pack['missing'][:8])}...")
    return 1 if stats["failed"] else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate and upload chapter narration audio.")
    parser.add_argument("book", help="book id, e.g. anastasia")
    parser.add_argument("--chapters", help="comma-separated chapter indices (0-based) to process")
    parser.add_argument("--workers", type=int, default=2, help="parallel edge-tts streams (default 2)")
    parser.add_argument("--gap", type=float, default=0.5, help="seconds to pause after each new chunk (default 0.5)")
    parser.add_argument("--force", action="store_true", help="regenerate and re-upload even if cached")
    args = parser.parse_args()
    return asyncio.run(run_book(args))


if __name__ == "__main__":
    sys.exit(main())
