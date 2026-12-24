/** Word normalisation shared in spirit with tools/build_book.py. */

const WORD_PATTERN = /[a-z]+(?:['-][a-z]+)*/;

export function normalizeWord(raw: string): string {
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u02BC\u2032]/g, "'")
    .toLowerCase();
  const match = WORD_PATTERN.exec(cleaned);
  return match ? match[0] : '';
}

/** Candidate dictionary keys, most specific first, for a normalised word. */
export function wordCandidates(word: string): string[] {
  if (!word) return [];
  const out = [word];
  const add = (value: string) => {
    if (value.length >= 2 && !out.includes(value)) out.push(value);
  };
  if (word.endsWith("'s")) add(word.slice(0, -2));
  if (word.endsWith("s'")) add(word.slice(0, -1));
  if (word.includes('-')) {
    for (const part of word.split('-')) add(part);
  }
  if (word.endsWith('ies')) add(`${word.slice(0, -3)}y`);
  if (word.endsWith('es')) add(word.slice(0, -2));
  if (word.endsWith('s')) add(word.slice(0, -1));
  if (word.endsWith('ied')) add(`${word.slice(0, -3)}y`);
  if (word.endsWith('ed')) {
    add(word.slice(0, -2));
    add(word.slice(0, -1));
    if (word.length > 3 && word[word.length - 3] === word[word.length - 4]) add(word.slice(0, -3));
  }
  if (word.endsWith('ing')) {
    add(word.slice(0, -3));
    add(`${word.slice(0, -3)}e`);
    if (word.length > 4 && word[word.length - 4] === word[word.length - 5]) add(word.slice(0, -4));
  }
  return out;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric' }).format(date);
}
