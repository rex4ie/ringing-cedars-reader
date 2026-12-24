# Cedar Reader

A calm, distraction-free web reader for **The Ringing Cedars Series** by Vladimir Megre, with
precomputed **Persian** word meanings and sentence translations.

- Select any English word while reading: a small popup shows the word's Persian meaning and a
  Persian translation of the sentence it appears in.
- Send a lookup to your own Telegram bot with one tap — or turn on auto-send in Settings so every
  highlight is saved to your chat automatically.
- Nothing is translated while you read: the English text, the sentence translations and the word
  dictionary are all shipped as static JSON with the site. The only network call the app makes on
  your behalf is to `api.telegram.org` when you ask it to send something.

## Live site

https://rex4ie.github.io/ringing-cedars-reader/

## How it is built

- **App**: Vite + React 19 + TypeScript, static files under `public/data/` (hash routing, works on
  GitHub Pages from any sub-path).
- **Text**: the source PDFs are image-only scans. Pages are rendered at 300 dpi and transcribed
  page by page into `tools/cache/text/<slug>/page-XXXX.md`; the build turns those transcripts into
  chapters, paragraphs, verse and notes.
- **Persian data**: at build time `tools/build_book.py` translates every sentence and every word
  through a cached pipeline (`tools/translate.py`, caches in `tools/cache/translate/`) and writes
  `public/data/books/<slug>.json` and `public/data/lookups/<slug>.json`.
- **Progress**: `PROGRESS.md` is the canonical state of the project; `tools/cache/` lets any step
  resume after an interruption.

## Development

```powershell
npm.cmd install
npm.cmd run dev        # local dev server
npm.cmd run build      # type-check + production build into dist/
npm.cmd run preview    # serve the production build
```

The deployed site is rebuilt and published by `.github/workflows/deploy.yml` on every push to
`main`.

## Data layout

- `public/data/library.json` — the nine books: metadata, status (`ready` / `coming-soon`), cover palette.
- `public/data/books/<slug>.json` — chapters with typed blocks (`p`, `h`, `verse`, `note`, `quote`, `center`, `sep`).
- `public/data/lookups/<slug>.json` — `sentences[]` (aligned with the sentence spans in the book) and
  `words{}` (normalised English word → Persian meaning).

## Telegram

Open **Settings → Telegram**, paste a bot token from [@BotFather](https://t.me/BotFather), press
**Connect** and send `/start` to your bot. The link is stored only in your browser's
`localStorage`. **Auto-send** is a separate toggle in the same panel.
