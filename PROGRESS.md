# Cedar Reader — progress notes

> Working notes for the build. Updated after every milestone so the work can be resumed safely after any interruption.

## What this is

A static GitHub Pages web app ("Cedar Reader") with the full text of the nine books of *The Ringing Cedars Series* by Vladimir Megre. Every sentence has a precomputed Persian translation and every English word has a precomputed Persian meaning, looked up locally in the browser. Highlighting a word opens a popup with its meaning and the Persian translation of its sentence; the popup can send the lookup to the reader's own Telegram bot (manually or automatically).

- Repo: `ringing-cedars-reader` (GitHub account `rex4ie`)
- Local project folder: `C:\Users\Rezaie\Desktop\Books`
- Source PDFs: `C:\Users\Rezaie\Downloads\* (Megre Vladimir)*.pdf`
- Stack: Vite + React 19 + TypeScript, hash routing (`#book/<id>`), static data in `public/data/`.

## Ground rules

- No translation API or AI runs at runtime. Everything is precomputed at build time and committed.
- Books are image-only scans: OCR every page (300 dpi, Tesseract.js), cache per page.
- Process one book at a time. Unfinished books show **Coming soon** on the shelf.
- Keep this file current; caches under `tools/cache/` let any run resume where it stopped.

## Pipeline

```powershell
# 1. OCR (resumable per page; cached in tools/cache/ocr/<slug>/)
$env:PYTHONIOENCODING='utf-8'
python tools/ocr_book.py <slug> --workers 4

# 2. Structure + Persian translations (resumable; caches in tools/cache/translate/)
python tools/build_book.py <slug>

# 3. Type-check and build the site
npm.cmd run build
```

`tools/sources.json` maps each slug to its PDF. Page PNGs live in `%TEMP%\opencode\cedar\pages\<slug>\`.

## Book status

Legend: ⬜ not started · 🔄 in progress · ✅ done (text + Persian data committed, listed as ready in the app)

| # | Book | Slug | Pages | OCR | Structure | Persian data | In app |
|---|------|------|-------|-----|-----------|--------------|--------|
| 1 | Anastasia | `anastasia` | 209 | ✅ 209/209 | 🔄 | ⬜ | Coming soon |
| 2 | The Ringing Cedars of Russia | `ringing-cedars-of-russia` | 224 | 🔄 queued/background | ⬜ | ⬜ | Coming soon |
| 3 | The Space of Love | `space-of-love` | 208 | 🔄 queued/background | ⬜ | ⬜ | Coming soon |
| 4 | Co-Creation | `co-creation` | 218 | 🔄 queued/background | ⬜ | ⬜ | Coming soon |
| 5 | Who Are We? | `who-are-we` | 223 | 🔄 queued/background | ⬜ | ⬜ | Coming soon |
| 6 | The Book of Kin | `book-of-kin` | 220 | 🔄 queued/background | ⬜ | ⬜ | Coming soon |
| 7 | The Energy of Life | `energy-of-life` | 219 | 🔄 queued/background | ⬜ | ⬜ | Coming soon |
| 8 | The New Civilisation | `new-civilisation` | 190 | 🔄 queued/background | ⬜ | ⬜ | Coming soon |
| 9 | The Rites of Love | `rites-of-love` | 226 | 🔄 queued/background | ⬜ | ⬜ | Coming soon |

## Milestones

- [x] Inspect PDFs (all image-only scans), confirm series order and page counts
- [x] OCR pipeline (`tools/ocr_book.py`, `tools/ocr_worker.mjs`)
- [x] Anastasia OCR complete (209 pages)
- [x] Frontend source (App, Home, Reader, LookupPopup, SettingsModal, Telegram client, storage, styles)
- [x] Background OCR for books 2–9 launched
- [ ] First green production build (`npm.cmd run build`)
- [ ] Build pipeline: OCR → chapters/paragraphs/sentences (`tools/build_book.py`)
- [ ] Translation + dictionary pipeline with persistent cache (`tools/translate.py`)
- [ ] Book 1 data generated and verified in app; push to GitHub and enable Pages
- [ ] Books 2–9 data generated, verified, marked ready
- [ ] Final QA pass (desktop + mobile, popup dismiss, Telegram settings flow)

## Design decisions / notes

- **Data schema**
  - `public/data/library.json`: `{ updatedAt, books: [{ id, order, seriesLabel, title, author, translator, status, blurb, accent, accentSoft, cover, chapters?, readMinutes? }] }`
  - `public/data/books/<slug>.json`: chapters with blocks. Text blocks carry `s: string[]` (sentences, sequential `data-sid` across the book). Kinds: `p`, `h`, `quote`, `center`, `verse`, `note`, `sep`.
  - `public/data/lookups/<slug>.json`: `{ id, sentences: string[] (parallel to sids), words: Record<normalizedWord, PersianMeaning> }`.
  - Word keys: lowercase tokens matched by `[A-Za-z]+(?:['-][A-Za-z]+)*` after normalising curly apostrophes. `src/lib/text.ts` must stay in sync with the Python normaliser.
- **Translation**: build-time Google Translate free endpoint (`translate.googleapis.com/translate_a/single`, `client=gtx`, `sl=en`, `tl=fa`), batched newline-joined sentences with alignment checks and per-sentence fallback; word meanings via `dt=bd&dt=t` (dictionary groups, first Persian glosses) with fallback to plain translation. Everything cached under `tools/cache/translate/` so reruns only fetch what's missing.
- **Telegram**: same browser-only bot linking flow as the Folio PDF reader — paste BotFather token → `getMe` → long-poll `getUpdates` until the user sends `/start` → chat id stored in `localStorage` (`cedar.v1.settings`). Lookups are sent straight to `api.telegram.org`. Auto-send is a Settings toggle.
- **Running header / footnote heuristics** (Anastasia, 2079×2953 px pages): running header is a single centred line at y≈128–166 on body pages; body lines are ~49 px tall at ~59 px pitch, x≈178–1903; footnotes sit at the page bottom in a smaller ~40 px font and start around y≥2510. Chapter openers have an ornament + heading around y≈250–560 with no running header, and body text starts lower.
- **Anastasia TOC** (from scan of Contents pages): Translator's Preface; 1 The ringing cedar; 2 Encounter; 3 Beast or Man?; 4 Who are they?; 5 A forest bedroom; 6 Anastasia's morning; 7 Anastasia's ray; 8 Concert in the taiga; 9 Who lights a new star?; 10 Her beloved dachniks; 11 Advice from Anastasia; 12 Sleeping under one's star; 13 A helper and mentor for your child; 14 Forest school; 15 Attentiveness to Man; 16 Flying saucers? Nothing extraordinary!; 17 The brain — a supercomputer; 18 "In him was life; and the life was the light of men"; 19 The need to change one's outlook on the world; 20 A mortal sin; 21 Touching Paradise; 22 Who will bring up our son?; 23 Through a window of time; 24 A strange girl; 25 Bugs; 26 Dreams — creating the future; 27 Across the dark forces' window of time; 28 Strong people; 29 Who are you, Anastasia?; 30 Author's message to readers; 31 Author's message to entrepreneurs; Dreams coming true. Editor's Afterword; The Ringing Cedars Series at a glance; Readers' reviews.

## Where things live

- `tools/sources.json` — slug → PDF mapping, title, order.
- `tools/ocr_book.py`, `tools/ocr_worker.mjs` — OCR orchestration.
- `tools/cache/ocr/<slug>/page-XXXX.json` — per-page OCR result (text, confidence, blocks with paragraph/line/word boxes). **Ignored by git, kept locally.**
- `tools/cache/translate/` — persistent translation/dictionary caches. **Ignored by git.**
- `src/lib/` — types, storage (`cedar.v1.*` keys), telegram client, text utils, data loaders.
- `src/components/` — Home, Reader, LookupPopup, SettingsModal, BookCover, Icons.
- `src/styles/` — base, home, reader, lookup, settings, responsive (imported by `src/styles.css`).

## Resume checklist after a crash

1. Run `git status` and read this file.
2. `python tools/ocr_book.py <slug>` — it skips pages already in `tools/cache/ocr/<slug>/`.
3. `python tools/build_book.py <slug>` — skips cached translations in `tools/cache/translate/`.
4. Update the status table here, commit and push.
