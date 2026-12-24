// One Tesseract.js worker shard for OCR'ing a book's rendered page images.
// Usage: node tools/ocr_worker.mjs <pagesDir> <outDir> <workerIndex> <workerCount> [firstPage] [lastPage]
// Page numbers are 1-based. Existing page JSON files are skipped so runs resume.
import { createWorker } from 'tesseract.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [pagesDirArg, outDirArg, workerIndexArg, workerCountArg, firstArg, lastArg] = process.argv.slice(2);
if (!pagesDirArg || !outDirArg) {
  console.error('Usage: node tools/ocr_worker.mjs <pagesDir> <outDir> <workerIndex> <workerCount> [firstPage] [lastPage]');
  process.exit(1);
}
const pagesDir = resolve(pagesDirArg);
const outDir = resolve(outDirArg);
const workerIndex = Number(workerIndexArg || 0);
const workerCount = Number(workerCountArg || 1);
const firstPage = Number(firstArg || 1);
const lastPage = Number(lastArg || 99999);
mkdirSync(outDir, { recursive: true });

const files = readdirSync(pagesDir)
  .map((name) => /^page-(\d+)\.png$/.exec(name))
  .filter(Boolean)
  .map((m) => ({ name: m[0], page: Number(m[1]) }))
  .filter((p) => p.page >= firstPage && p.page <= lastPage)
  .sort((a, b) => a.page - b.page);

const pending = files.filter((p, i) => i % workerCount === workerIndex);

function slimBlocks(blocks) {
  return (blocks || []).map((block) => ({
    bbox: block.bbox,
    paragraphs: (block.paragraphs || []).map((para) => ({
      bbox: para.bbox,
      lines: (para.lines || []).map((line) => ({
        bbox: line.bbox,
        baseline: line.baseline,
        rowAttributes: line.rowAttributes,
        text: line.text,
        confidence: line.confidence,
        words: (line.words || []).map((word) => ({
          text: word.text,
          bbox: word.bbox,
          confidence: word.confidence,
          baseline: word.baseline,
          font_size: word.font_size,
        })),
      })),
    })),
  }));
}

const langPath = join(root, 'node_modules', '@tesseract.js-data', 'eng', '4.0.0_best_int');
const cachePath = join(root, 'tools', 'cache', 'tessdata');
mkdirSync(cachePath, { recursive: true });

console.log(`[w${workerIndex}] starting: ${pending.length} pages of ${files.length}`);
if (pending.length === 0) process.exit(0);

const worker = await createWorker('eng', 1, {
  langPath,
  gzip: true,
  cachePath,
  logger: () => {},
  errorHandler: (err) => console.error(`[w${workerIndex}] tesseract error:`, err?.message || err),
});

let done = 0;
for (const { name, page } of pending) {
  const outFile = join(outDir, `page-${String(page).padStart(4, '0')}.json`);
  if (existsSync(outFile)) {
    try {
      const prev = JSON.parse(readFileSync(outFile, 'utf8'));
      if (prev && Array.isArray(prev.blocks) && prev.blocks.length > 0) {
        done += 1;
        continue;
      }
    } catch {
      /* rewrite corrupt cache file */
    }
  }
  const started = Date.now();
  try {
    const { data } = await worker.recognize(join(pagesDir, name), {}, { blocks: true, text: true });
    const payload = {
      page,
      width: data.blocks?.[0]?.bbox ? undefined : undefined,
      text: data.text,
      confidence: data.confidence,
      blocks: slimBlocks(data.blocks),
      createdAt: new Date().toISOString(),
    };
    const tmp = `${outFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(payload));
    renameSync(tmp, outFile);
    done += 1;
    console.log(`[w${workerIndex}] page ${page} done (${((Date.now() - started) / 1000).toFixed(1)}s, conf ${Math.round(data.confidence)}) [${done}/${pending.length}]`);
  } catch (error) {
    console.error(`[w${workerIndex}] page ${page} FAILED:`, error?.message || error);
  }
}

await worker.terminate();
console.log(`[w${workerIndex}] finished ${done}/${pending.length}`);
