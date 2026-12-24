import {
  DEFAULT_TELEGRAM,
  type AppSettings,
  type BookProgress,
  type Prefs,
  type TelegramLink,
} from './types';

const SETTINGS_KEY = 'cedar.v1.settings';
const PREFS_KEY = 'cedar.v1.prefs';
const PROGRESS_KEY = 'cedar.v1.progress';

export const DEFAULT_PREFS: Prefs = { theme: 'paper', fontSize: 20 };

export const DEFAULT_SETTINGS: AppSettings = {
  telegram: { ...DEFAULT_TELEGRAM },
  autoSend: false,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota — settings just won't persist */
  }
}

function sanitizeTelegram(raw: unknown): TelegramLink {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_TELEGRAM };
  const t = raw as Partial<TelegramLink>;
  return {
    token: typeof t.token === 'string' ? t.token : '',
    botUsername: typeof t.botUsername === 'string' ? t.botUsername : null,
    botName: typeof t.botName === 'string' ? t.botName : null,
    chatId: typeof t.chatId === 'number' ? t.chatId : null,
    chatName: typeof t.chatName === 'string' ? t.chatName : null,
    connectedAt: typeof t.connectedAt === 'number' ? t.connectedAt : null,
  };
}

export function loadSettings(): AppSettings {
  const raw = readJson<Partial<AppSettings> | null>(SETTINGS_KEY, null);
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS, telegram: { ...DEFAULT_TELEGRAM } };
  return {
    telegram: sanitizeTelegram(raw.telegram),
    autoSend: Boolean(raw.autoSend),
  };
}

export function saveSettings(settings: AppSettings): void {
  writeJson(SETTINGS_KEY, settings);
}

export function loadPrefs(): Prefs {
  const raw = readJson<Partial<Prefs> | null>(PREFS_KEY, null);
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS };
  const theme = raw.theme === 'sepia' || raw.theme === 'night' || raw.theme === 'paper' ? raw.theme : 'paper';
  const fontSize = typeof raw.fontSize === 'number' && raw.fontSize >= 16 && raw.fontSize <= 28 ? raw.fontSize : 20;
  return { theme, fontSize };
}

export function savePrefs(prefs: Prefs): void {
  writeJson(PREFS_KEY, prefs);
}

export function loadAllProgress(): Record<string, BookProgress> {
  const raw = readJson<Record<string, BookProgress> | null>(PROGRESS_KEY, null);
  if (!raw || typeof raw !== 'object') return {};
  return raw;
}

export function loadProgress(bookId: string): BookProgress | null {
  const all = loadAllProgress();
  const p = all[bookId];
  if (!p || typeof p.chapterIndex !== 'number') return null;
  return {
    chapterIndex: Math.max(0, Math.floor(p.chapterIndex)),
    scrollRatio: typeof p.scrollRatio === 'number' ? Math.min(1, Math.max(0, p.scrollRatio)) : 0,
    updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
  };
}

export function saveProgress(bookId: string, progress: BookProgress): void {
  const all = loadAllProgress();
  all[bookId] = progress;
  writeJson(PROGRESS_KEY, all);
}

const LOOKUP_CACHE_PREFIX = 'cedar.v1.translation-cache:';

export function loadLookupPack(bookId: string): unknown | null {
  try {
    const raw = localStorage.getItem(LOOKUP_CACHE_PREFIX + bookId);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveLookupPack(bookId: string, pack: unknown): void {
  try {
    localStorage.setItem(LOOKUP_CACHE_PREFIX + bookId, JSON.stringify(pack));
  } catch {
    // The pack is still kept in memory for this session.
  }
}
