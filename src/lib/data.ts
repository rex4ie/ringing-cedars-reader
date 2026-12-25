import type { AudioPack, BookData, LibraryBook, LookupPack, LookupResult } from './types';

const BASE = import.meta.env.BASE_URL;

const bookCache = new Map<string, Promise<BookData>>();
const packCache = new Map<string, Promise<LookupPack>>();
const audioCache = new Map<string, Promise<AudioPack | null>>();

// A fresh id on every production build busts the browser and GitHub Pages CDN
// caches for the JSON data files.
const DATA_VERSION =
  typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : String(Date.now());

async function fetchJson<T>(path: string): Promise<T> {
  const sep = path.includes('?') ? '&' : '?';
  const response = await fetch(`${BASE}${path}${sep}v=${encodeURIComponent(DATA_VERSION)}`, {
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`Could not load ${path} (${response.status})`);
  }
  return (await response.json()) as T;
}

export function loadLibrary(): Promise<import('./types').LibraryData> {
  return fetchJson('data/library.json');
}

export function loadBook(id: string): Promise<BookData> {
  let promise = bookCache.get(id);
  if (!promise) {
    promise = fetchJson<BookData>(`data/books/${id}.json`);
    bookCache.set(id, promise);
    promise.catch(() => bookCache.delete(id));
  }
  return promise;
}

export function loadLookupPack(id: string): Promise<LookupPack> {
  let promise = packCache.get(id);
  if (!promise) {
    promise = fetchJson<LookupPack>(`data/lookups/${id}.json`);
    packCache.set(id, promise);
    promise.catch(() => packCache.delete(id));
  }
  return promise;
}

export function loadAudioPack(id: string): Promise<AudioPack | null> {
  let promise = audioCache.get(id);
  if (!promise) {
    promise = (async () => {
      const response = await fetch(`${BASE}data/audio/${id}.json?v=${encodeURIComponent(DATA_VERSION)}`, {
        cache: 'no-store',
      });
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new Error(`Could not load data/audio/${id}.json (${response.status})`);
      }
      return (await response.json()) as AudioPack;
    })();
    audioCache.set(id, promise);
    promise.catch(() => audioCache.delete(id));
  }
  return promise;
}

export function countSentences(book: BookData): number {
  let count = 0;
  for (const chapter of book.chapters) {
    for (const block of chapter.blocks) {
      if (block.s) count += block.s.length;
    }
  }
  return count;
}

export function getBookStats(book: LibraryBook): string {
  if (book.status !== 'ready') return 'Coming soon';
  const parts: string[] = [];
  if (book.chapters) parts.push(`${book.chapters} chapters`);
  if (book.words) parts.push(`${Math.round(book.words / 1000)}k words`);
  return parts.join(' · ') || 'Ready to read';
}

export function findMeaning(pack: LookupPack | null, candidates: string[]): { text: string; found: boolean } {
  if (!pack) return { text: '', found: false };
  for (const candidate of candidates) {
    const meaning = pack.words[candidate];
    if (meaning) return { text: meaning, found: true };
  }
  return { text: '', found: false };
}

export function resolveLookup(
  pack: LookupPack | null,
  originalWord: string,
  sentence: string,
  sentenceId: number,
  candidates: string[],
): LookupResult {
  const word = findMeaning(pack, candidates);
  const sentenceMeaning = pack?.sentences[sentenceId];
  return {
    word: originalWord,
    sentence,
    wordMeaning: word.text,
    sentenceMeaning: typeof sentenceMeaning === 'string' ? sentenceMeaning : '',
    wordFound: word.found,
    sentenceFound: typeof sentenceMeaning === 'string' && sentenceMeaning.length > 0,
  };
}
