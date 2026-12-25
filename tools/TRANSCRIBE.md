# Page transcription brief (model reading, not OCR)

You are transcribing scanned pages of a book from **The Ringing Cedars Series** by Vladimir Megre
into clean text files for a reading app. You work page by page from the 300 dpi page scans and you
transcribe what you see — verbatim, complete, in reading order.

## Your pages

Your page list is given in your task prompt (e.g. `14, 15, 16, ...`). For a page number `N`:

- Image: `C:\Users\Rezaie\AppData\Local\Temp\opencode\cedar\pages\<slug>\page-NNNN.png`
  where `<slug>` is given in your task and `NNNN` is the page number padded to 4 digits
  (page 14 → `page-0014.png`, page 207 → `page-0207.png`).
- Output file: `C:\Users\Rezaie\Desktop\Books\tools\cache\text\<slug>\page-NNNN.md`

## Work fast: batch your tool calls in parallel

- Read **2–3 page images in parallel** in a single turn (multiple `read` calls in one message).
- Then, in the next turn, `write` the transcript file for each of those pages **in parallel**
  (multiple `write` calls in one message). Writing each file right after reading its page keeps
  partial work safe if anything interrupts you.
- Repeat until every assigned page has its `.md` file. Do not stop to summarise between batches.
- Do not re-read a page file unless you need to double-check something.

## Formatting rules for `page-NNNN.md`

- Write UTF-8 plain text. Use straight double quotes `"` and straight apostrophes `'`.
- Keep em dashes as `—` where the print has a long dash. Keep the author's punctuation and spelling
  exactly as printed — do not modernise, do not "fix" grammar, do not Americanise/Britishise.
- Omit the running header at the top of the page (the centred all-caps chapter title), page
  numbers, and decorative ornaments / illustration art with no textual value (drops, dingbats).
- **Chapter-opener art**: the big ornamental chapter title at the top of a chapter's first page is
  NOT transcribed — start directly with the body text of the page.
- Separate paragraphs with **one blank line**. A prose paragraph is each block of text that begins
  with an indented first line (or follows a blank-line gap / dialogue change). Never split a
  paragraph into separate lines and never reflow one sentence per line.
- Join words hyphenated across a line break: `some-` / `thing` → `something`, unless it is a
  genuine compound that keeps its hyphen (`cedar-tree`). Keep all other hyphens.
- **Continuation marker**: if the page begins in the middle of a paragraph, poem stanza, or
  footnote that started on the previous page, put `<!--cont-->` on its own line as the very first
  line of the file (before the continued text). Do not use it otherwise.
- **Subheadings inside the text** (subsection headings, poem/section titles, e.g.
  `The seed as physician`, `1. ANASTASIA'S RAY`): put each on its own line starting with `## `,
  e.g. `## The seed as physician`. Do not use `# `.
- **Poems / verse**: prefix EVERY verse line with `> ` and separate stanzas with one blank line.
  Keep the printed line breaks of the poem. If a verse line wraps onto a second printed line
  (flush-left continuation in mid-sentence), join it into one `> ` line. Attribution lines after
  a poem (e.g. `Author unknown`, `N. Mikhailov, Moscow`) are plain paragraphs **without** `> `.
- **Footnotes** at the bottom of the page (smaller print, starting with a marker like `*` or a
  superscript number): each footnote is its own paragraph starting with `[note] `, keeping its
  printed number/marker as best you can read it, e.g.
  `[note] 1 cedar (Russian kedr) — in this case ...`. If a footnote is a continuation from the
  previous page, prefix it `[note+] ` instead.
- If a page has no transcribable text at all (illustration only, blank), write `<!--empty-->`.
- Write **nothing else** in the `.md` file: no commentary, no page numbers, no notes of your own.

## Accuracy and completeness

Verbatim completeness is the top priority: every word of body text, poems and footnotes must
appear, in reading order. Do not summarise, do not paraphrase, do not skip long paragraphs, do not
omit repeated dialogue, and do not correct the author's text. If a small word is genuinely
illegible in the scan, write `[?]` in its place. If you spot that you omitted text, go back and
rewrite that page's file.

## When done

Reply with one line per assigned page: `page N: <word count> words — ok` plus a very short note
if anything was unusual (poem, footnotes, illustration only, `<!--cont-->`, ending mid-sentence).
