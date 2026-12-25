# Tesseract text drop-off

Put the `.txt` files you produce with Tesseract here — one folder per book:

```
input/
  anastasia/                      <- Book 1
  ringing-cedars-of-russia/       <- Book 2
  space-of-love/                  <- Book 3
  co-creation/                    <- Book 4
  who-are-we/                     <- Book 5
  book-of-kin/                    <- Book 6
  energy-of-life/                 <- Book 7
  new-civilisation/               <- Book 8, Part 1
  rites-of-love/                  <- Book 8, Part 2
```

## What I need

- One plain-text file per page, with the **page number in the filename** so the page order is
  unambiguous — e.g. `page-0012.txt`, `anastasia_012.txt`, `012.txt`, `page-12.txt` all work.
  Page numbers should be the PDF page numbers (page 1 = the cover).
- UTF-8 encoding. English text as Tesseract outputs it (spelling/typos left as-is is fine).
- If your page files contain a header/footer/page number, leave it in — I strip those.
- If you have a single `.txt` per book instead (or a folder with Tesseract's default names),
  that is fine too — just say which book and tell me the file/page convention.

## What is already here / already done

- Tesseract OCR caches I produced before stopping (not needed if you supply `.txt`, kept as a
  fallback): `tools/cache/ocr/<slug>/page-XXXX.json` — Books 1 and 2 complete, Book 3 complete,
  Book 4 partial (134/218).
- Model-read pilot transcripts (70 pages of Book 1, high quality) in
  `tools/cache/text/anastasia/`; these can be preferred for the pages they cover or discarded
  in favour of your `.txt`.
