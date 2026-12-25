export type BookStatus = 'ready' | 'coming-soon';

export interface LibraryBook {
  id: string;
  order: number;
  seriesLabel: string;
  title: string;
  author: string;
  translator?: string;
  year?: string;
  status: BookStatus;
  blurb: string;
  accent: string;
  accentSoft: string;
  cover: string;
  chapters?: number;
  sentences?: number;
  words?: number;
  readMinutes?: number;
}

export interface LibraryData {
  updatedAt: string;
  books: LibraryBook[];
}

export type BlockType = 'p' | 'h' | 'quote' | 'center' | 'note' | 'verse' | 'sep';

export interface BookBlock {
  t: BlockType;
  s?: string[];
  text?: string;
}

export interface BookChapter {
  id: string;
  title: string;
  kind: 'front' | 'chapter' | 'back';
  blocks: BookBlock[];
}

export interface BookData {
  id: string;
  order: number;
  seriesLabel: string;
  title: string;
  author: string;
  translator?: string;
  chapters: BookChapter[];
}

export interface LookupPack {
  id: string;
  sentences: string[];
  words: Record<string, string>;
}

export interface AudioChapter {
  post: number;
  durationMs: number;
  sentences: [number, number][];
}

export interface AudioPack {
  bookId: string;
  voice: string;
  rate?: string;
  channel: string;
  worker: string;
  chapters: Record<string, AudioChapter>;
}

export interface TelegramLink {
  token: string;
  botUsername: string | null;
  botName: string | null;
  chatId: number | null;
  chatName: string | null;
  connectedAt: number | null;
}

export const DEFAULT_TELEGRAM: TelegramLink = {
  token: '',
  botUsername: null,
  botName: null,
  chatId: null,
  chatName: null,
  connectedAt: null,
};

export interface AppSettings {
  telegram: TelegramLink;
  /** Send every highlighted lookup to Telegram automatically. */
  autoSend: boolean;
}

export type ReaderTheme = 'paper' | 'sepia' | 'night';

export interface Prefs {
  theme: ReaderTheme;
  fontSize: number;
}

export interface BookProgress {
  chapterIndex: number;
  scrollRatio: number;
  updatedAt: number;
}

export interface LookupResult {
  word: string;
  sentence: string;
  wordMeaning: string;
  sentenceMeaning: string;
  wordFound: boolean;
  sentenceFound: boolean;
}

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}
