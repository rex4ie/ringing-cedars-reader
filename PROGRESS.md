# Cedar Reader — progress notes

> Working notes for the build. Updated after every milestone so the work can be resumed safely after any interruption.

## Current state (2026-12-31)

- **Live site**: https://rex4ie.github.io/ringing-cedars-reader/ (GitHub Pages, Actions workflow `.github/workflows/deploy.yml`, auto-deploys on every push to `main`).
- **Repo**: https://github.com/rex4ie/ringing-cedars-reader (public, account `rex4ie`).
- The shelf shows Books 1–3 **ready**; books 4–9 remain **Coming soon**. `public/data/library.json` has the metadata, blurbs, and cover palette.
- **OCR via Tesseract.js has been stopped at the user's request.** The user supplies `.txt` files in `input/<slug>/` (see `input/README.md`). All 9 books now have complete `=== Page N ===` transcripts in place (Claude Haiku format); Book 1 is `input/anastasia/anastasia.txt`.
- **Book 1 (Anastasia) is finished and deployed:** parsed (36 chapters, 4913 sentences, 111 footnotes, poems + subheadings), translated to Persian, written to `public/data/books/anastasia.json` and `public/data/lookups/anastasia.json` (10,393 word meanings), marked `ready` in `library.json`.
- **Book 2 (The Ringing Cedars of Russia) is finished and deployed:** parsed (38 chapters, 5656 sentences, 88+ footnotes, Readers' poetry pp. 220–223 as verse), translated to Persian, written to `public/data/books/ringing-cedars-of-russia.json` and `public/data/lookups/ringing-cedars-of-russia.json` (10,744 word meanings), marked `ready` in `library.json`.
- **Book 3 (The Space of Love) is ready:** 28 chapters and 5,654 sentences, with Persian sentence translations and word lookups.
- **Cache busting (2026-12-26):** `src/lib/data.ts` fetches all data JSON with `cache: 'no-store'` plus a per-build `?v=__BUILD_ID__` query (injected in `vite.config.ts`), so a new deploy is picked up without stale "Coming soon" data on phones. `index.html` also sends no-cache meta directives.
- **Listen (text-to-speech audiobook) player (2026-12-26, live & verified):** Books 1–2 have complete narration packs in `public/data/audio/<slug>.json` — Anastasia 36/36 chapters, 7 h 15 min (posts 73–143, 4913 sentence cues); The Ringing Cedars of Russia 38/38 chapters, 7 h 32 min (posts 74–146, 5656 cues); 0 failed chapters, 100% word match. Voice `en-US-AndrewNeural` at `rate=-10%` (user can change playback speed in the player: 0.8–1.5×, persisted in `cedar.listen.speed`), Opus 32 kbps mono Ogg, generated chapter-by-chapter by `tools/audio_book.py` and uploaded as voice notes to the public Telegram channel `@faagssdgsdaabliessdfsd` (post `message_id` = audio id). The browser streams each chapter through the Cloudflare Worker `https://audio.rez4ie-vocab.workers.dev/audio?channel=…&post=…` (Range + CORS supported; Worker source lives outside this repo). The reader has a Listen button in the top bar, a fixed player bar (play/pause, seek, ±15 s, speed, follow-scroll toggle, close), karaoke-style sentence highlighting and auto-advance to the next chapter with audio. Books without a pack simply have no Listen button.
- **Book 3 narration:** 28 tracks, 5,654 sentence cues, 7 h 32 min. Audio uses the existing Telegram and Worker pipeline (posts 147–174).
- **Narration paused at user's request (2026-12-26):** Books 4–9 have no narration yet; user said "enough for now". Also deferred: structuring and Persian-translating Books 4–9 (their `input/<slug>/<slug>.txt` transcripts are already in place).
- **TTS reliability note:** `edge-tts` 7.4.2's default legacy host (`speech.platform.bing.com`) closed ~80% of connections before audio; `configure_edge_endpoint()` in `tools/audio_book.py` switches it to `api.msedgeservices.com/tts/cognitiveservices/websocket/v1` with `Sec-MS-GEC-Version: 2-155.0.4283.45` (the newer endpoint used by Edge 155 / text-to-speech.online), which works reliably. The website text-to-speech.online itself was not used (10 free generations/day per IP), nor is any TTS run at runtime — audio is pre-generated and committed/streamed as static files. Transient Microsoft 429 rate limits are retried automatically per chunk; every generated chapter reports 100% word match.
- **Book structure:** `tools/book_configs.py` regenerated for all 9 books from embedded PDF bookmarks by `tools/gen_book_configs.py` (chapter starts + real subheadings in `headings`). Verse pages configured: Book 1 `range(179, 189)`, Book 2 `range(220, 224)`; other books' verse pages still need configuring.
- Tesseract OCR caches from earlier work remain local only (gitignored).
- Pipeline works for all 9 transcripts in `--check` mode; Books 1–2 are fully translated and have audio packs. Books 4–9 are not yet structured or translated. Translation caches `tools/cache/translate/` cover Books 1–3 sentences and words.

## What this is

A static GitHub Pages web app ("Cedar Reader") with the full text of the nine books of *The Ringing Cedars Series* by Vladimir Megre. Every sentence has a precomputed Persian translation and every English word has a precomputed Persian meaning, looked up locally in the browser. Highlighting a word opens a popup with its meaning and the Persian translation of its sentence; the popup can send the lookup to the reader's own Telegram bot (manually or automatically).

- Repo: `ringing-cedars-reader` (GitHub account `rex4ie`)
- Local project folder: `C:\Users\Rezaie\Desktop\Books`
- Source PDFs: `C:\Users\Rezaie\Downloads\* (Megre Vladimir)*.pdf`
- Stack: Vite + React 19 + TypeScript, hash routing (`#book/<id>`), static data in `public/data/`.

## Ground rules

- No translation API or AI runs at runtime. Everything is precomputed at build time and committed.
- Books are image-only scans. Text source for the build: the user's Tesseract `.txt` files in `input/<slug>/` (one per page, or one file per book with `=== Page N ===` markers — Book 1 is `input/anastasia/anastasia.txt`).
- Process one book at a time. Unfinished books show **Coming soon** on the shelf.
- Keep this file current; caches under `tools/cache/` let any run resume where it stopped.

## Pipeline (target, once `input/<slug>/*.txt` arrives)

```powershell
# 1. Turn the user's Tesseract .txt pages into page transcripts / structured text (to be written)
#    input/<slug>/*.txt  ->  tools/cache/text/<slug>/ or direct parse in build_book.py

# 2. Structure + Persian translations (resumable; caches in tools/cache/translate/)
$env:PYTHONIOENCODING='utf-8'
python tools/build_book.py <slug> --check   # parse only, show chapter table
python tools/build_book.py <slug> --dump N  # print parsed chapter N
python tools/build_book.py <slug>           # translate + write public/data/{books,lookups}/<slug>.json + mark ready

# 3. Type-check and build the site, then commit + push (Pages deploys automatically)
npm.cmd run build
git add -A; git commit -m "Make <Title> ready"; git push

# 4. Optional narration (Listen feature) for a book that already has Persian data.
#    Needs ffmpeg/ffprobe, edge-tts, requests, and the bot token in ~/.telegram_bot.json
#    (or $TELEGRAM_BOT_TOKEN); the bot must be an admin of @faagssdgsdaabliessdfsd.
#    Resumable: finished chunks/chapters are cached in tools/audio_cache/<slug>/.
$env:PYTHONIOENCODING='utf-8'
python -u tools/audio_book.py <slug> --workers 2 --gap 0.5
#    Writes public/data/audio/<slug>.json; rerun the same command to retry anything missing.
```

Old Tesseract.js path (stopped, kept for reference/fallback): `python tools/ocr_book.py <slug> --workers 4` → `tools/cache/ocr/<slug>/page-XXXX.json`. `tools/layout.py`, `tools/debug_layout.py`, `tools/scan_outliers.py`, `tools/inspect_ocr.py` are analysis helpers for those JSON caches.

## Book status

Legend: ⬜ not started · 🔄 in progress · ✅ done (text + Persian data committed, listed as ready in the app)

| # | Book | Slug | Pages | Input text | Structure | Persian data | In app |
|---|------|------|-------|-----------|-----------|--------------|--------|
| 1 | Anastasia | `anastasia` | 209 | ✅ `input/anastasia/anastasia.txt` (Claude Haiku, `=== Page N ===` markers p2–209) | ✅ 36 chapters, headings, notes, poems | ✅ 4913 sentences, 10,393 word meanings | ✅ ready |
| 2 | The Ringing Cedars of Russia | `ringing-cedars-of-russia` | 224 | ✅ `input/ringing-cedars-of-russia/ringing-cedars-of-russia.txt` | ✅ 38 chapters, notes, Readers' poetry verse (p220–223) | ✅ 5656 sentences, 10,744 word meanings | ✅ ready |
| 3 | The Space of Love | `space-of-love` | 208 | ✅ `input/space-of-love/space-of-love.txt` | ⬜ | ⬜ | Coming soon |
| 4 | Co-Creation | `co-creation` | 218 | ✅ `input/co-creation/co-creation.txt` | ⬜ | ⬜ | Coming soon |
| 5 | Who Are We? | `who-are-we` | 223 | ✅ `input/who-are-we/who-are-we.txt` | ⬜ | ⬜ | Coming soon |
| 6 | The Book of Kin | `book-of-kin` | 220 | ✅ `input/book-of-kin/book-of-kin.txt` | ⬜ 24 subheadings configured | ⬜ | Coming soon |
| 7 | The Energy of Life | `energy-of-life` | 219 | ✅ `input/energy-of-life/energy-of-life.txt` | ⬜ | ⬜ | Coming soon |
| 8 | The New Civilisation | `new-civilisation` | 190 | ✅ `input/new-civilisation/new-civilisation.txt` | ⬜ 18 subheadings configured | ⬜ | Coming soon |
| 9 | The Rites of Love | `rites-of-love` | 226 | ✅ `input/rites-of-love/rites-of-love.txt` | ⬜ 16 subheadings configured | ⬜ | Coming soon |

Narration (Listen) packs exist for Books 1–3 (`public/data/audio/<slug>.json`, generated & deployed 2026-12-26, commit `3a9b6a2`). Book 2 is ✅ done in the app. Book 3 has text and Persian lookups. Books 4–9 still need text and Persian lookups.

## Milestones

- [x] Inspect PDFs (all image-only scans), confirm series order and page counts
- [x] Frontend source (App, Home, Reader, LookupPopup, SettingsModal, Telegram client, storage, styles)
- [x] First green production build (`npm.cmd run build`)
- [x] GitHub repo created, `main` pushed, Pages enabled and live at https://rex4ie.github.io/ringing-cedars-reader/
- [x] `library.json` with all 9 books (metadata, blurbs, palette, cover art)
- [x] Translation helper (`tools/translate.py`): batch sentence translation with alignment check + per-sentence fallback, word dictionary meanings via `dt=bd`, persistent caches, retry/backoff
- [x] Transcript builder (`tools/build_book.py`) + Book 1 chapter map (`tools/book_configs.py`); tested on pilot transcripts
- [x] Model-read pilot (10 pages: prose, headings, poem, footnotes) — high quality; full-scale model reading stopped (free-tier subagent limit) and Tesseract.js OCR stopped at user's request
- [x] Compared user's two Book 1 transcripts — chose `Anastasia.txt` (Claude Haiku 5.5) over GLM version (page markers, intact TOC, closer to Tesseract baseline)
- [x] Accept user's `.txt` files from `input/<slug>/` in the build (all 9 books supplied with `=== Page N ===` markers)
- [x] Book 1 data generated and verified in app (marked ready, pushed)
- [x] Book 2 data generated and verified in app (marked ready, pushed)
- [x] Listen (TTS audiobook) player + complete audio packs for Books 1–2 (Andrew −10%, Telegram voice notes via Worker) — deployed & live-verified
- [x] Book 3 data generated, verified, marked ready
- [ ] Books 4–9 data generated, verified, marked ready
- [x] Book 3 narration pack
- [ ] Books 4–9 narration packs (optional; same `tools/audio_book.py` pipeline)
- [ ] Final QA pass (desktop + mobile, popup dismiss, Telegram settings flow)

## Design decisions / notes

- **Data schema**
  - `public/data/library.json`: `{ updatedAt, books: [{ id, order, seriesLabel, title, author, translator?, status, blurb, accent, accentSoft, cover, chapters?, sentences?, words?, readMinutes? }] }`. `chapters` = total chapter entries in the book JSON (front + numbered + back) so progress percentages in Home and Reader agree.
  - `public/data/books/<slug>.json`: `{ id, order, seriesLabel, title, author, translator?, chapters: [{ id, title, kind: 'front'|'chapter'|'back', blocks: [{ t: 'h', text } | { t: 'p'|'note'|'quote'|'center', s: string[] } | { t: 'verse', s: string[] (one item per printed line) } | { t:'sep' }] }] }`. Every string in `s` is one highlighted span with a sequential `data-sid` across the whole book (Reader assigns them from `startSids`).
  - `public/data/lookups/<slug>.json`: `{ id, sentences: string[] (Persian, aligned with every s item in order), words: Record<normalizedWord, PersianMeaning> }`.
  - Word keys: lowercase tokens matched by `[A-Za-z]+(?:['-][A-Za-z]+)*` after normalising curly apostrophes, plus all candidate keys from `wordCandidates` in `src/lib/text.ts` (ported in `build_book.py`) — mirrors the browser lookup.
- **Translation**: build-time Google Translate free endpoint (`translate.googleapis.com/translate_a/t`, `client=dict-chrome-ex`, `sl=en`, `tl=fa`), batched newline-joined sentences (≤30 sentences and ≤3600 chars per request) and newline-joined words (40 per request) with alignment checks and per-item fallback. (The older `translate_a/single` endpoint is rate-limited; `translate_a/t` is much faster.) Everything cached under `tools/cache/translate/` (hashed sentences `sentences.json`, words `words.json`) so reruns only fetch what's missing.
- **Telegram**: browser-only bot linking flow as in the Folio PDF reader — paste BotFather token → `getMe` → long-poll `getUpdates` until the user sends `/start` → chat id stored in `localStorage` (`cedar.v1.settings`). Lookups are sent straight to `api.telegram.org`. Auto-send is a Settings toggle.
- **Book 1 chapter map** (`tools/book_configs.py`): Epigraph p6; Translator's Preface p7; chapters 1–31 start at pages 12, 27, 32, 35, 40, 41, 44, 51, 57, 68, 71, 82, 84, 88, 90, 95, 100, 107, 110, 113, 117, 121, 125, 127, 134, 137, 147, 156, 165, 168, 189; back matter: Dreams coming true (Afterword) p192, Series at a glance p199, Readers' reviews p202; last page 209. Skips (not in reader): cover p1, title p2, contents p3–4, series list p5. Chapter 11 contains subheadings (`The seed as physician`, …); Chapter 30 (pp168–188) contains poems ("1. Anastasia's Ray", "2. Anastasia", "3. The kind wizard-girl", "4. Anastasia's Love", "5. To Anastasia") and footnotes.
- **Transcript format** (pilot, `tools/TRANSCRIBE.md`): plain markdown per page — blank-line paragraphs, `## ` subheadings, `> ` verse lines with blank line per stanza, `[note] ` / `[note+] ` footnotes, `<!--cont-->` at top when the page continues the previous page's paragraph/stanza/footnote. `build_book.py` also auto-merges a page-start paragraph with the previous page when the previous paragraph did not end a sentence.
- **Sentence splitting**: NLTK `sent_tokenize(..., language='english')` (punkt_tab); result is reconciled against the exact paragraph text — if rejoining doesn't reproduce it verbatim, the whole paragraph is kept as one sentence.
- **OCR layout findings (Anastasia, 2079×2953 px pages, kept for reference)**: running header single centred line y≈128–166 on body pages; body lines ~49 px tall at ~59 px pitch, x≈178–1903, first-line indent x≈296–299; footnotes at page bottom, ~40 px tall, ~49 px pitch; chapter-opener pages have ornament/title art y≈250–600, body starts y≈830–880; poetry pages (ch30) left-aligned at x≈532 with stanza gaps ~68 px and section titles centred.
- **TOC for Anastasia** (from Contents pp3–4): Translator's Preface; 1 The ringing cedar; 2 Encounter; 3 Beast or Man?; 4 Who are they?; 5 A forest bedroom; 6 Anastasia's morning; 7 Anastasia's ray; 8 Concert in the taiga; 9 Who lights a new star?; 10 Her beloved dachniks; 11 Advice from Anastasia; 12 Sleeping under one's star; 13 A helper and mentor for your child; 14 Forest school; 15 Attentiveness to Man; 16 Flying saucers? Nothing extraordinary!; 17 The brain — a supercomputer; 18 "In him was life; and the life was the light of men"; 19 The need to change one's outlook on the world; 20 A mortal sin; 21 Touching Paradise; 22 Who will bring up our son?; 23 Through a window of time; 24 A strange girl; 25 Bugs; 26 Dreams — creating the future; 27 Across the dark forces' window of time; 28 Strong people; 29 Who are you, Anastasia?; 30 Author's message to readers; 31 Author's message to entrepreneurs; Dreams coming true. Editor's Afterword; The Ringing Cedars Series at a glance; Readers' reviews.

## Where things live

- `input/<slug>/` — **user-supplied `.txt` files** (per-page files with page number in filename, or a single file with `=== Page N ===` markers). `input/README.md` explains the convention. Gitignored except the README. Book 1: `input/anastasia/anastasia.txt`.
- `tools/sources.json` — slug → PDF mapping, title, order.
- `tools/translate.py` — build-time Google Translate client + caches. `python tools/translate.py test` smoke test.
- `tools/build_book.py` — transcript parser, chapter assembler, word candidates, translation run, data writers.
- `tools/book_configs.py` — per-book chapter map and page ranges.
- `tools/TRANSCRIBE.md` — brief used for model-reading pilot.
- `tools/ocr_book.py`, `tools/ocr_worker.mjs` — Tesseract.js OCR (stopped).
- `tools/layout.py`, `tools/debug_layout.py`, `tools/scan_outliers.py`, `tools/inspect_ocr.py` — analysis helpers for OCR JSON caches.
- `tools/cache/ocr/<slug>/page-XXXX.json` — Tesseract.js OCR results (local only, gitignored).
- `tools/cache/text/<slug>/page-XXXX.md` — page transcripts (local only, gitignored; Book 1 pilot: 70 pages).
- `tools/cache/translate/` — persistent translation/dictionary caches. **Ignored by git.**
- `public/data/` — committed release data: `library.json`, `books/<slug>.json`, `lookups/<slug>.json`, `audio/<slug>.json`.
- `tools/audio_book.py` — narration pipeline (chunked Edge TTS → ffmpeg Opus → Telegram voice note → `public/data/audio/<slug>.json`). Caches live in `tools/audio_cache/<slug>/` (chunk MP3s, per-chapter state JSON, Opus files; **ignored by git**). Run: `python -u tools/audio_book.py <slug> --workers 2 --gap 0.5`; resumable; needs `ffmpeg`/`ffprobe`, `edge-tts`, `requests`, and the bot token at `~/.telegram_bot.json` or `$TELEGRAM_BOT_TOKEN` (bot must be admin in the public channel).
- `src/lib/` — types, storage (`cedar.v1.*` keys), telegram client, text utils, data loaders, `listen.ts` (audio player controller).
- `src/components/` — Home, Reader, LookupPopup, SettingsModal, BookCover, Icons, `ListenBar`.
- `src/styles/` — base, home, reader, lookup, settings, responsive (imported by `src/styles.css`).
- `.github/workflows/deploy.yml` — build + deploy to GitHub Pages on push to `main`.

## Resume checklist after a crash

1. Run `git status` and read this file.
2. Check `input/<slug>/` for the user's `.txt` files (and `input/README.md`).
3. `python tools/build_book.py <slug> --check` then `--dump` to review structure.
4. `python tools/build_book.py <slug>` — skips cached translations in `tools/cache/translate/`.
5. Update the status table here, commit and push (`git push` triggers Pages deploy).
6. If a book already has Persian data and needs narration: `python -u tools/audio_book.py <slug> --workers 2 --gap 0.5`; successful chunks/chapters are cached and skipped, so rerunning the same command fills in any failed or missing chapters.

## Next session (when the user returns)

Current instruction (2026-12-26): **"nah. enough for now. update the progress and we'll continue later."** Nothing is running in the background; the working tree is clean and everything is pushed (`main` = commit adding the Listen feature).

Open items, in likely order:
1. **Books 4–9 data**: run `python tools/build_book.py <slug> --check` / `--dump` for `co-creation`, `who-are-we`, `book-of-kin`, `energy-of-life`, `new-civilisation`, `rites-of-love`, then `python tools/build_book.py <slug>` to translate and mark ready. Needs `verse_pages` configured in `tools/book_configs.py` for any poetry (Books 1–2 already have it; other books still need it when relevant).
2. **Books 4–9 narration (optional)**: after each has Persian data, run `python -u tools/audio_book.py <slug> --workers 2 --gap 0.5` (same voice/settings; Telegram post ids continue from 175; channel has no hard limit concerns observed). ~20–30 min per book.
3. **Final QA pass** (desktop + mobile, lookup popup dismiss, Telegram settings flow) when the user is ready to wrap up.
