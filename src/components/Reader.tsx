import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type {
  AppSettings,
  AudioPack,
  BookData,
  LibraryBook,
  LookupPack,
  Prefs,
} from '../lib/types';
import { loadAudioPack, loadBook, loadLookupPack, resolveLookup } from '../lib/data';
import { useListen } from '../lib/listen';
import { loadProgress, saveProgress } from '../lib/storage';
import {
  formatLookupMessage,
  sendTelegramMessage,
  telegramErrorMessage,
  telegramNeedsReconnect,
} from '../lib/telegram';
import { clamp, normalizeWord, wordCandidates } from '../lib/text';
import { ListenBar } from './ListenBar';
import { LookupPopup, type ActivePopup } from './LookupPopup';
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  GearIcon,
  HeadphonesIcon,
  LogoMark,
  MenuIcon,
  PauseIcon,
  PlayIcon,
  SparkleIcon,
} from './Icons';

interface ReaderProps {
  bookMeta: LibraryBook;
  settings: AppSettings;
  prefs: Prefs;
  settingsOpen: boolean;
  onBack: () => void;
  onOpenSettings: (section?: 'reading' | 'telegram') => void;
  onToast: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

function elementOf(node: Node): Element | null {
  if (node.nodeType === Node.ELEMENT_NODE) return node as Element;
  return node.parentElement;
}

function chapterKicker(chapter: { kind: 'front' | 'chapter' | 'back' }, number: number): string {
  if (chapter.kind === 'chapter') return `Chapter ${number}`;
  if (chapter.kind === 'back') return 'Afterword';
  return 'Before you begin';
}

export function Reader({
  bookMeta,
  settings,
  prefs,
  settingsOpen,
  onBack,
  onOpenSettings,
  onToast,
}: ReaderProps) {
  const [book, setBook] = useState<BookData | null>(null);
  const [pack, setPack] = useState<LookupPack | null>(null);
  const [audioPack, setAudioPack] = useState<AudioPack | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [chapterIndex, setChapterIndex] = useState(0);
  const [scrollRatio, setScrollRatio] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [popup, setPopup] = useState<ActivePopup | null>(null);

  const mainRef = useRef<HTMLElement>(null);
  const chapterRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const popupStateRef = useRef<ActivePopup | null>(null);
  const popupSeqRef = useRef(0);
  const restoreRatioRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const selectionTimerRef = useRef<number | null>(null);
  const autoSentIdRef = useRef<number | null>(null);
  const bookRef = useRef<BookData | null>(null);
  const packRef = useRef<LookupPack | null>(null);
  const chapterIndexRef = useRef(0);
  const settingsRef = useRef(settings);
  const settingsOpenRef = useRef(settingsOpen);

  popupStateRef.current = popup;
  bookRef.current = book;
  packRef.current = pack;
  chapterIndexRef.current = chapterIndex;
  settingsRef.current = settings;
  settingsOpenRef.current = settingsOpen;

  /* ------------------------------ load book ------------------------------ */

  useEffect(() => {
    let cancelled = false;
    setBook(null);
    setPack(null);
    setAudioPack(null);
    setLoadError(null);
    setPopup(null);
    setTocOpen(false);

    (async () => {
      try {
        const [loadedBook, loadedPack, loadedAudio] = await Promise.all([
          loadBook(bookMeta.id),
          loadLookupPack(bookMeta.id),
          loadAudioPack(bookMeta.id).catch((error: unknown) => {
            console.warn('[cedar] Could not load narration metadata', error);
            return null;
          }),
        ]);
        if (cancelled) return;
        const saved = loadProgress(bookMeta.id);
        const ci = saved ? clamp(saved.chapterIndex, 0, loadedBook.chapters.length - 1) : 0;
        restoreRatioRef.current = saved && ci === saved.chapterIndex ? saved.scrollRatio : 0;
        setBook(loadedBook);
        setPack(loadedPack);
        setAudioPack(loadedAudio);
        setChapterIndex(ci);
        setScrollRatio(saved && ci === saved.chapterIndex ? saved.scrollRatio : 0);
      } catch (error) {
        if (cancelled) return;
        console.error('[cedar] Could not load book', error);
        setLoadError('This book could not be opened. Check your connection and try again.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [bookMeta.id, reloadKey]);

  const chapters = book?.chapters ?? [];
  const currentChapter = chapters[chapterIndex] ?? null;

  const chapterNumbers = useMemo(() => {
    let n = 0;
    return chapters.map((c) => {
      if (c.kind === 'chapter') {
        n += 1;
        return n;
      }
      return n;
    });
  }, [chapters]);

  const startSids = useMemo(() => {
    const result: number[] = [];
    let cursor = 0;
    for (const chapter of chapters) {
      result.push(cursor);
      for (const block of chapter.blocks) {
        if (block.s) cursor += block.s.length;
      }
    }
    return result;
  }, [chapters]);

  const bookStats = useMemo(() => {
    if (!book) return { sentences: 0, words: 0 };
    let words = 0;
    for (const chapter of book.chapters) {
      for (const block of chapter.blocks) {
        if (block.s) for (const sentence of block.s) words += sentence.split(/\s+/).filter(Boolean).length;
      }
    }
    return { sentences: startSids.length ? startSids[startSids.length - 1] + (chapters[chapters.length - 1]?.blocks.reduce((n, b) => n + (b.s?.length ?? 0), 0) ?? 0) : 0, words };
  }, [book, chapters, startSids]);

  const percent = chapters.length
    ? Math.min(100, Math.round(((chapterIndex + scrollRatio) / chapters.length) * 100))
    : 0;

  /* --------------------------- scroll & restore -------------------------- */

  useLayoutEffect(() => {
    if (!book) return;
    const main = mainRef.current;
    if (!main) return;
    const ratio = restoreRatioRef.current;
    restoreRatioRef.current = 0;
    if (ratio > 0) {
      const max = Math.max(0, main.scrollHeight - main.clientHeight);
      main.scrollTop = max * clamp(ratio, 0, 1);
    } else {
      main.scrollTop = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, chapterIndex]);

  const persistProgress = useCallback((nextChapter: number, ratio: number, immediate = false) => {
    const currentBook = bookRef.current;
    if (!currentBook) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const write = () => {
      saveProgress(currentBook.id, {
        chapterIndex: nextChapter,
        scrollRatio: ratio,
        updatedAt: Date.now(),
      });
    };
    if (immediate) write();
    else saveTimerRef.current = window.setTimeout(write, 180);
  }, []);

  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    },
    [],
  );

  const closePopup = useCallback((clearSelection = false) => {
    setPopup(null);
    if (clearSelection) {
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        /* noop */
      }
    }
  }, []);

  const handleScroll = useCallback(() => {
    if (popupStateRef.current) closePopup();
    const main = mainRef.current;
    if (!main) return;
    const max = main.scrollHeight - main.clientHeight;
    const ratio = max > 0 ? clamp(main.scrollTop / max, 0, 1) : 0;
    setScrollRatio(ratio);
    persistProgress(chapterIndexRef.current, ratio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closePopup, persistProgress]);

  const goToChapter = useCallback(
    (index: number) => {
      if (!bookRef.current) return;
      const total = bookRef.current.chapters.length;
      const target = clamp(index, 0, total - 1);
      setTocOpen(false);
      setPopup(null);
      if (target === chapterIndexRef.current) {
        mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      restoreRatioRef.current = 0;
      const main = mainRef.current;
      if (main) main.scrollTop = 0;
      setChapterIndex(target);
      setScrollRatio(0);
      persistProgress(target, 0, true);
      // Keep the newest chapter in view for keyboard users.
      window.setTimeout(() => mainRef.current?.focus({ preventScroll: true }), 0);
    },
    [persistProgress],
  );

  /* ------------------------------- listen -------------------------------- */

  const listen = useListen({
    pack: audioPack,
    chapters,
    chapterIndex,
    startSids,
    goToChapter,
    mainRef,
  });

  useEffect(() => {
    const root = chapterRef.current;
    if (!root) return;
    root.querySelectorAll('.s.is-narrating').forEach((node) => node.classList.remove('is-narrating'));
    if (listen.activeSid == null) return;
    const node = root.querySelector(`[data-sid="${listen.activeSid}"]`);
    if (node) node.classList.add('is-narrating');
  }, [listen.activeSid, currentChapter?.id]);

  useEffect(() => {
    if (settingsOpen) closePopup();
  }, [settingsOpen, closePopup]);

  /* --------------------------- selection lookup -------------------------- */

  const evaluateSelection = useCallback(() => {
    if (settingsOpenRef.current) return;
    const root = chapterRef.current;
    const selection = window.getSelection();
    if (!root || !selection || selection.rangeCount === 0 || selection.isCollapsed) return;

    const range = selection.getRangeAt(0);
    const startEl = elementOf(range.startContainer);
    if (!startEl || !root.contains(startEl)) return;
    const sentenceEl = startEl.closest('[data-sid]') as HTMLElement | null;
    if (!sentenceEl || !root.contains(sentenceEl)) return;

    const raw = selection.toString().replace(/\s+/g, ' ').trim();
    if (!raw) return;
    const displayMatch = raw.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/);
    if (!displayMatch) return;
    const displayWord = displayMatch[0];
    const normalized = normalizeWord(displayWord);
    if (!normalized) return;

    const sid = Number(sentenceEl.dataset.sid);
    if (!Number.isFinite(sid)) return;
    const existing = popupStateRef.current;
    if (existing && existing.normalized === normalized && existing.sid === sid) return;

    const sentence = (sentenceEl.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!sentence) return;

    const rangeRect = range.getBoundingClientRect();
    const rects = Array.from(range.getClientRects());
    const firstRect = rects[0] ?? rangeRect;
    if (firstRect.width === 0 && firstRect.height === 0) return;
    const lastRect = rects[rects.length - 1] ?? firstRect;

    const anchor = {
      cx: clamp(firstRect.left + Math.min(firstRect.width, 120) / 2, 18, window.innerWidth - 18),
      top: Math.min(firstRect.top, lastRect.top, rangeRect.top),
      bottom: Math.max(firstRect.bottom, lastRect.bottom, rangeRect.bottom),
    };

    const lookup = resolveLookup(
      packRef.current,
      displayWord,
      sentence,
      sid,
      wordCandidates(normalized),
    );
    const id = ++popupSeqRef.current;
    setPopup({
      id,
      word: displayWord,
      normalized,
      sentence,
      sid,
      lookup,
      anchor,
      sendPhase: 'idle',
      sendError: null,
      sendNeedsSettings: false,
    });
  }, []);

  // Selection listeners: opening the lookup popup.
  useEffect(() => {
    if (!book || !pack) return;

    const scheduleEvaluate = (delay: number) => {
      if (selectionTimerRef.current) window.clearTimeout(selectionTimerRef.current);
      selectionTimerRef.current = window.setTimeout(() => {
        selectionTimerRef.current = null;
        evaluateSelection();
      }, delay);
    };

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!popupStateRef.current) return;
      if (target && popupRef.current?.contains(target)) return;
      closePopup();
    };

    const onPointerUp = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (popupRef.current?.contains(target)) return;
      if (target.closest('[data-settings-modal]')) return;
      if (!chapterRef.current?.contains(target)) return;
      scheduleEvaluate(30);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return;
      const target = event.target as Element | null;
      if (target?.closest('input, textarea, [data-settings-modal], [data-popup-root]')) return;
      if (!chapterRef.current) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) scheduleEvaluate(30);
    };

    const onSelectionChange = () => {
      if (settingsOpenRef.current) return;
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
      const el = elementOf(selection.getRangeAt(0).startContainer);
      if (!el || !chapterRef.current?.contains(el)) return;
      scheduleEvaluate(260);
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('selectionchange', onSelectionChange);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('selectionchange', onSelectionChange);
      if (selectionTimerRef.current) {
        window.clearTimeout(selectionTimerRef.current);
        selectionTimerRef.current = null;
      }
    };
  }, [book, pack, evaluateSelection, closePopup]);

  // Scrolling any element dismisses the popup, and resizing moves the anchor.
  useEffect(() => {
    const closeOnAnyScroll = () => {
      if (popupStateRef.current) closePopup();
    };
    const closeOnResize = () => {
      if (popupStateRef.current) closePopup();
    };
    window.addEventListener('scroll', closeOnAnyScroll, true);
    window.addEventListener('resize', closeOnResize);
    return () => {
      window.removeEventListener('scroll', closeOnAnyScroll, true);
      window.removeEventListener('resize', closeOnResize);
    };
  }, [closePopup]);

  // Escape closes the popup, then the mobile drawer.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (popupStateRef.current) {
        closePopup(true);
      } else if (tocOpen) {
        setTocOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closePopup, tocOpen]);

  /* ------------------------------ Telegram ------------------------------- */

  const updatePopup = useCallback((id: number, patch: Partial<ActivePopup>) => {
    setPopup((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
  }, []);

  const sendPopup = useCallback(
    async (target: ActivePopup, manual: boolean) => {
      const currentSettings = settingsRef.current;
      const tg = currentSettings.telegram;
      const connected = Boolean(tg.token && tg.chatId !== null);
      if (!connected) {
        if (manual) {
          updatePopup(target.id, {
            sendPhase: 'error',
            sendError: 'Telegram isn’t connected yet. Open Settings to link your bot.',
            sendNeedsSettings: true,
          });
        }
        return;
      }
      if (target.sendPhase === 'sending' || target.sendPhase === 'sent') return;

      updatePopup(target.id, { sendPhase: 'sending', sendError: null, sendNeedsSettings: false });

      try {
        await sendTelegramMessage(
          tg.token,
          tg.chatId as number,
          formatLookupMessage({
            word: target.word,
            sentence: target.sentence,
            wordMeaning: target.lookup.wordMeaning || '—',
            sentenceMeaning: target.lookup.sentenceMeaning || '—',
          }),
        );
        if (popupStateRef.current?.id === target.id) {
          if (manual) {
            closePopup(true);
            onToast('Lookup sent to your Telegram.', 'success');
          } else {
            updatePopup(target.id, { sendPhase: 'sent', sendError: null, sendNeedsSettings: false });
          }
        } else if (manual) {
          onToast('Lookup sent to your Telegram.', 'success');
        }
      } catch (error) {
        if (popupStateRef.current?.id === target.id) {
          updatePopup(target.id, {
            sendPhase: 'error',
            sendError: telegramErrorMessage(error),
            sendNeedsSettings: telegramNeedsReconnect(error),
          });
        } else {
          onToast(telegramErrorMessage(error), 'error');
        }
      }
    },
    [closePopup, onToast, updatePopup],
  );

  // Auto-send every newly highlighted lookup when the toggle is on and Telegram is linked.
  useEffect(() => {
    if (!popup || !settings.autoSend) return;
    const tg = settings.telegram;
    if (!(tg.token && tg.chatId !== null)) return;
    if (autoSentIdRef.current === popup.id) return;
    if (popup.sendPhase !== 'idle') return;
    autoSentIdRef.current = popup.id;
    void sendPopup(popup, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popup?.id, settings.autoSend, settings.telegram.token, settings.telegram.chatId]);

  /* ------------------------------ rendering ------------------------------ */

  const chapterContent = useMemo(() => {
    if (!book || !currentChapter) return null;
    let sid = startSids[chapterIndex] ?? 0;
    const nodes: ReactNode[] = [];

    const renderSentences = (sentences: string[] | undefined, joiner: ReactNode = ' ') => {
      if (!sentences || sentences.length === 0) return null;
      return sentences.map((sentence, i) => (
        <span key={i}>
          <span className="s" data-sid={sid++}>
            {sentence}
          </span>
          {i < sentences.length - 1 ? joiner : null}
        </span>
      ));
    };

    currentChapter.blocks.forEach((block, bi) => {
      const key = `${currentChapter.id}-${bi}`;
      switch (block.t) {
        case 'h':
          nodes.push(
            <h3 key={key} className="prose-h">
              {block.text}
            </h3>,
          );
          break;
        case 'quote':
          nodes.push(
            <blockquote key={key} className="prose-quote">
              {renderSentences(block.s)}
            </blockquote>,
          );
          break;
        case 'center':
          nodes.push(
            <div key={key} className="prose-center">
              {renderSentences(block.s)}
            </div>,
          );
          break;
        case 'verse':
          nodes.push(
            <div key={key} className="prose-verse">
              {(block.s ?? []).map((sentence, i) => (
                <p key={i}>
                  <span className="s" data-sid={sid++}>
                    {sentence}
                  </span>
                </p>
              ))}
            </div>,
          );
          break;
        case 'note':
          nodes.push(
            <aside key={key} className="prose-note">
              <span className="prose-note-mark" aria-hidden="true">
                Note
              </span>
              <p>{renderSentences(block.s)}</p>
            </aside>,
          );
          break;
        case 'sep':
          nodes.push(
            <div key={key} className="prose-sep" aria-hidden="true">
              <span />
              <SparkleIcon size={14} />
              <span />
            </div>,
          );
          break;
        case 'p':
        default:
          nodes.push(
            <p
              key={key}
              className={`prose-p ${bi === 0 && currentChapter.kind === 'chapter' ? 'is-lead' : ''}`}
            >
              {renderSentences(block.s)}
            </p>,
          );
      }
    });

    return nodes;
    // startSids and currentChapter are derived from book/chapterIndex.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, currentChapter, chapterIndex, startSids]);

  const readerStyle = { '--reader-font-size': `${prefs.fontSize}px` } as CSSProperties;

  return (
    <div className={`reader reader-theme-${prefs.theme}`} style={readerStyle}>
      <div
        className={`reader-sidebar-backdrop ${tocOpen ? 'is-open' : ''}`}
        onClick={() => setTocOpen(false)}
        aria-hidden="true"
      />

      <aside className={`reader-sidebar ${tocOpen ? 'is-open' : ''}`} aria-label="Book contents">
        <div className="sidebar-head">
          <button type="button" className="sidebar-back" onClick={onBack}>
            <ArrowLeftIcon size={16} />
            <span>Library</span>
          </button>
          <button
            type="button"
            className="sidebar-close"
            onClick={() => setTocOpen(false)}
            aria-label="Close contents"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="sidebar-book">
          <span className="sidebar-series">{book?.seriesLabel ?? bookMeta.seriesLabel}</span>
          <h1 className="sidebar-title">{book?.title ?? bookMeta.title}</h1>
          <span className="sidebar-author">
            Vladimir Megre{book?.translator ? ` · translated by ${book.translator}` : ''}
          </span>
        </div>

        <div className="sidebar-progress">
          <div className="sidebar-progress-row">
            <span>Reading progress</span>
            <strong>{percent}%</strong>
          </div>
          <div className="progress-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${percent}%` }} />
          </div>
          {currentChapter && (
            <span className="sidebar-progress-sub">
              {chapterKicker(currentChapter, chapterNumbers[chapterIndex] ?? 1)} · {chapterIndex + 1} / {chapters.length}
            </span>
          )}
        </div>

        <nav className="toc" aria-label="Chapters">
          <span className="toc-label">Contents</span>
          <ol className="toc-list">
            {chapters.map((chapter, i) => (
              <li key={chapter.id}>
                <button
                  type="button"
                  className={`toc-item ${i === chapterIndex ? 'is-active' : ''} toc-${chapter.kind}`}
                  onClick={() => goToChapter(i)}
                  aria-current={i === chapterIndex ? 'page' : undefined}
                >
                  <span className="toc-num">
                    {chapter.kind === 'chapter' ? String(chapterNumbers[i]).padStart(2, '0') : '·'}
                  </span>
                  <span className="toc-title">{chapter.title}</span>
                </button>
              </li>
            ))}
            {!book && !loadError && (
              <li className="toc-skeleton-wrap" aria-hidden="true">
                {Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className="toc-skeleton" />
                ))}
              </li>
            )}
          </ol>
        </nav>

        <div className="sidebar-foot">
          <button type="button" className="sidebar-settings" onClick={() => onOpenSettings('telegram')}>
            <GearIcon size={17} />
            <span>Settings</span>
            {settings.autoSend && <span className="sidebar-auto">auto-send on</span>}
          </button>
          <p className="sidebar-note">
            <LogoMark size={14} /> Persian meanings are pre-translated. No AI runs on this page.
          </p>
        </div>
      </aside>

      <div className="reader-body">
        <header className="reader-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button topbar-menu"
              onClick={() => {
                setPopup(null);
                setTocOpen(true);
              }}
              aria-label="Open contents"
            >
              <MenuIcon size={20} />
            </button>
            <button type="button" className="topbar-back" onClick={onBack}>
              <ArrowLeftIcon size={17} />
              <span>Library</span>
            </button>
          </div>

          <div className="topbar-title">
            <span className="topbar-book">{book?.title ?? bookMeta.title}</span>
            <span className="topbar-chapter">{currentChapter?.title ?? ''}</span>
          </div>

          <div className="topbar-right">
            <span className="topbar-progress-label">{percent}%</span>
            {audioPack && (
              <button
                type="button"
                className={`topbar-listen ${listen.open ? 'is-active' : ''}`}
                onClick={() => {
                  if (!listen.chapterHasAudio) return;
                  if (listen.open) listen.togglePlay();
                  else listen.start();
                }}
                disabled={!listen.chapterHasAudio}
                aria-pressed={listen.open}
                aria-label={
                  listen.open
                    ? listen.playing
                      ? 'Pause narration'
                      : 'Play narration'
                    : 'Listen to this chapter'
                }
                title={
                  listen.chapterHasAudio
                    ? listen.open
                      ? listen.playing
                        ? 'Pause narration'
                        : 'Play narration'
                      : 'Listen to this chapter'
                    : 'Narration for this chapter is not ready yet'
                }
              >
                {listen.open ? (
                  listen.playing ? (
                    <PauseIcon size={15} />
                  ) : (
                    <PlayIcon size={15} />
                  )
                ) : (
                  <HeadphonesIcon size={16} />
                )}
                <span>{listen.open ? (listen.playing ? 'Pause' : 'Play') : 'Listen'}</span>
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              onClick={() => onOpenSettings('telegram')}
              aria-label="Settings"
              title="Settings"
            >
              <GearIcon size={19} />
            </button>
          </div>
          <div className="topbar-progress-line" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
        </header>

        {listen.open && currentChapter && (
          <ListenBar listen={listen} title={currentChapter.title} />
        )}

        <main
          className="reader-main"
          ref={mainRef}
          onScroll={handleScroll}
          tabIndex={-1}
          aria-label={`${bookMeta.title} — text`}
        >
          {!book && !loadError && (
            <div className="reader-state" role="status">
              <div className="reader-loader" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <h2>Opening {bookMeta.title}…</h2>
              <p>Fetching the pages and their Persian translations.</p>
            </div>
          )}

          {loadError && (
            <div className="reader-state" role="alert">
              <span className="reader-state-icon">
                <LogoMark size={42} />
              </span>
              <h2>We couldn’t open this book</h2>
              <p>{loadError}</p>
              <div className="reader-state-actions">
                <button type="button" className="button-primary" onClick={() => setReloadKey((k) => k + 1)}>
                  Try again
                </button>
                <button type="button" className="button-secondary" onClick={onBack}>
                  Back to library
                </button>
              </div>
            </div>
          )}

          {book && currentChapter && (
            <div className="chapter-shell" ref={chapterRef} key={currentChapter.id}>
              <header className="chapter-head">
                <div className="chapter-ornament" aria-hidden="true">
                  <span />
                  <SparkleIcon size={15} />
                  <span />
                </div>
                <span className="chapter-kicker">
                  {chapterKicker(currentChapter, chapterNumbers[chapterIndex] ?? 1)}
                </span>
                <h1 className="chapter-title">{currentChapter.title}</h1>
              </header>

              <article className="chapter-body">{chapterContent}</article>

              <footer className="chapter-foot">
                <div className="chapter-end-mark" aria-hidden="true">
                  <span />
                  <LogoMark size={22} />
                  <span />
                </div>
                <nav className="chapter-nav" aria-label="Chapter navigation">
                  {chapterIndex > 0 ? (
                    <button
                      type="button"
                      className="chapter-nav-card is-prev"
                      onClick={() => goToChapter(chapterIndex - 1)}
                    >
                      <span className="chapter-nav-dir">
                        <ChevronLeftIcon size={15} /> Previous
                      </span>
                      <span className="chapter-nav-title">{chapters[chapterIndex - 1].title}</span>
                    </button>
                  ) : (
                    <span className="chapter-nav-spacer" />
                  )}
                  {chapterIndex < chapters.length - 1 ? (
                    <button
                      type="button"
                      className="chapter-nav-card is-next"
                      onClick={() => goToChapter(chapterIndex + 1)}
                    >
                      <span className="chapter-nav-dir">
                        Next <ChevronRightIcon size={15} />
                      </span>
                      <span className="chapter-nav-title">{chapters[chapterIndex + 1].title}</span>
                    </button>
                  ) : (
                    <button type="button" className="chapter-nav-card is-next" onClick={onBack}>
                      <span className="chapter-nav-dir">Finished</span>
                      <span className="chapter-nav-title">Return to the library</span>
                    </button>
                  )}
                </nav>
                <p className="chapter-meta">
                  {bookStats.words.toLocaleString('en-US')} words · {bookStats.sentences.toLocaleString('en-US')}{' '}
                  pre-translated sentences · {currentChapter.blocks.filter((b) => b.t === 'p').length} paragraphs in
                  this chapter
                </p>
              </footer>
            </div>
          )}
        </main>
      </div>

      {popup && (
        <LookupPopup
          key={popup.id}
          popup={popup}
          settings={settings}
          popupRef={popupRef}
          onClose={() => closePopup(true)}
          onSend={() => {
            void sendPopup(popup, true);
          }}
          onOpenSettings={() => {
            closePopup(true);
            onOpenSettings('telegram');
          }}
        />
      )}
    </div>
  );
}
