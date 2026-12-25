import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { AudioChapter, AudioPack, BookChapter } from './types';

const SPEEDS = [0.8, 0.9, 1, 1.1, 1.25, 1.5];
const SPEED_KEY = 'cedar.listen.speed';

function readSpeed(): number {
  try {
    const value = Number(window.localStorage.getItem(SPEED_KEY));
    if (SPEEDS.includes(value)) return value;
  } catch {
    /* localStorage can be unavailable */
  }
  return 1;
}

function findActiveIndex(timings: [number, number][], ms: number): number | null {
  if (!timings.length || ms < timings[0][0]) return null;
  let lo = 0;
  let hi = timings.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timings[mid][0] <= ms) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  // Keep the last sentence highlighted through pauses until the next one starts.
  return ans;
}

function isAbortError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'name' in error &&
      String((error as { name?: unknown }).name) === 'AbortError',
  );
}

export interface UseListenArgs {
  pack: AudioPack | null;
  chapters: BookChapter[];
  chapterIndex: number;
  startSids: number[];
  goToChapter: (index: number) => void;
  mainRef: RefObject<HTMLElement | null>;
}

export interface ListenController {
  open: boolean;
  playing: boolean;
  loading: boolean;
  error: string | null;
  currentMs: number;
  durationMs: number;
  speed: number;
  activeSid: number | null;
  follow: boolean;
  chapterHasAudio: boolean;
  start: () => void;
  togglePlay: () => void;
  seekTo: (ms: number) => void;
  seekBy: (deltaMs: number) => void;
  nextSpeed: () => void;
  toggleFollow: () => void;
  close: () => void;
}

export function useListen({
  pack,
  chapters,
  chapterIndex,
  startSids,
  goToChapter,
  mainRef,
}: UseListenArgs): ListenController {
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentMs, setCurrentMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [speed, setSpeed] = useState<number>(readSpeed);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [follow, setFollow] = useState(true);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastUiRef = useRef(0);
  const openRef = useRef(false);
  const playingRef = useRef(false);
  const wantPlayingRef = useRef(false);
  const speedRef = useRef(speed);
  const activeIdxRef = useRef<number | null>(null);
  const loadedChapterIdRef = useRef<string | null>(null);
  const timingsRef = useRef<[number, number][] | null>(null);
  const durationRef = useRef(0);
  const currentMsRef = useRef(0);
  const errorRef = useRef<string | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const packRef = useRef(pack);
  const chaptersRef = useRef(chapters);
  const chapterIndexRef = useRef(chapterIndex);
  const goToChapterRef = useRef(goToChapter);

  packRef.current = pack;
  chaptersRef.current = chapters;
  chapterIndexRef.current = chapterIndex;
  goToChapterRef.current = goToChapter;
  speedRef.current = speed;

  const setActive = useCallback((idx: number | null) => {
    if (activeIdxRef.current === idx) return;
    activeIdxRef.current = idx;
    setActiveIdx(idx);
  }, []);

  const setPlayingState = useCallback((value: boolean) => {
    playingRef.current = value;
    setPlaying(value);
  }, []);

  const setDurationState = useCallback((ms: number) => {
    durationRef.current = ms;
    setDurationMs(ms);
  }, []);

  const setErrorState = useCallback((message: string | null) => {
    errorRef.current = message;
    setError(message);
  }, []);

  /* Audio element + listeners (created once). */
  useEffect(() => {
    const el = new Audio();
    el.preload = 'auto';
    audioRef.current = el;

    const stopRaf = () => {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const syncNow = (forceUi: boolean) => {
      const ms = Math.round((el.currentTime || 0) * 1000);
      currentMsRef.current = ms;
      if (forceUi) {
        lastUiRef.current = performance.now();
        setCurrentMs(ms);
      }
      const timings = timingsRef.current;
      setActive(timings ? findActiveIndex(timings, ms) : null);
    };

    const tick = () => {
      rafRef.current = null;
      if (audioRef.current !== el) return;
      const ms = Math.round((el.currentTime || 0) * 1000);
      const now = performance.now();
      if (now - lastUiRef.current >= 120) {
        lastUiRef.current = now;
        currentMsRef.current = ms;
        setCurrentMs(ms);
      }
      const timings = timingsRef.current;
      setActive(timings ? findActiveIndex(timings, ms) : null);
      if (!el.paused && !el.ended) rafRef.current = requestAnimationFrame(tick);
    };

    const startRaf = () => {
      if (rafRef.current == null && !el.paused && !el.ended) {
        lastUiRef.current = 0;
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    const onPlaying = () => {
      setPlayingState(true);
      setLoading(false);
      setErrorState(null);
      startRaf();
    };

    const onPlay = () => {
      setPlayingState(true);
      startRaf();
    };

    const onPause = () => {
      setPlayingState(false);
      stopRaf();
      syncNow(true);
    };

    const onWaiting = () => {
      if (wantPlayingRef.current) setLoading(true);
    };

    const onCanPlay = () => {
      if (!el.paused) setLoading(false);
    };

    const onTimeUpdate = () => {
      if (el.paused) syncNow(true);
    };

    const onLoadedMetadata = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDurationState(Math.round(el.duration * 1000));
      }
      const pending = pendingSeekRef.current;
      if (pending != null) {
        pendingSeekRef.current = null;
        try {
          el.currentTime = Math.max(0, pending / 1000);
        } catch {
          /* noop */
        }
      }
    };

    const onDurationChange = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDurationState(Math.round(el.duration * 1000));
      }
    };

    const onEnded = () => {
      setPlayingState(false);
      stopRaf();
      if (audioRef.current !== el) return;
      const timings = timingsRef.current;
      if (timings && timings.length) {
        const last = timings.length - 1;
        currentMsRef.current = timings[last][1];
        setCurrentMs(timings[last][1]);
        setActive(last);
      }
      const p = packRef.current;
      const list = chaptersRef.current;
      const idx = chapterIndexRef.current;
      let next = -1;
      for (let i = idx + 1; i < list.length; i += 1) {
        if (p && p.chapters[list[i].id]) {
          next = i;
          break;
        }
      }
      if (next >= 0) {
        wantPlayingRef.current = true;
        goToChapterRef.current(next);
      } else {
        wantPlayingRef.current = false;
      }
    };

    const onError = () => {
      if (!loadedChapterIdRef.current) return;
      setPlayingState(false);
      stopRaf();
      setLoading(false);
      wantPlayingRef.current = false;
      setErrorState('The narration could not load. Check your connection, then tap play to try again.');
    };

    el.addEventListener('playing', onPlaying);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('waiting', onWaiting);
    el.addEventListener('canplay', onCanPlay);
    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('durationchange', onDurationChange);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);

    return () => {
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('canplay', onCanPlay);
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('durationchange', onDurationChange);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onError);
      stopRaf();
      el.pause();
      el.removeAttribute('src');
      el.load();
      if (audioRef.current === el) audioRef.current = null;
    };
  }, [setActive, setDurationState, setErrorState, setPlayingState]);

  const loadChapter = useCallback(
    (targetIndex: number, autoplay: boolean) => {
      const el = audioRef.current;
      const p = packRef.current;
      const chapter = chaptersRef.current[targetIndex];
      const meta: AudioChapter | undefined = p && chapter ? p.chapters[chapter.id] : undefined;

      if (!el || !p || !chapter || !meta) {
        loadedChapterIdRef.current = null;
        timingsRef.current = null;
        pendingSeekRef.current = null;
        wantPlayingRef.current = false;
        if (el) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
        setActive(null);
        setDurationState(0);
        setErrorState(null);
        setPlayingState(false);
        setLoading(false);
        currentMsRef.current = 0;
        setCurrentMs(0);
        if (openRef.current) {
          openRef.current = false;
          setOpen(false);
        }
        return;
      }

      wantPlayingRef.current = autoplay;
      loadedChapterIdRef.current = chapter.id;
      timingsRef.current = meta.sentences;
      pendingSeekRef.current = null;
      setErrorState(null);
      setActive(null);
      setCurrentMs(0);
      currentMsRef.current = 0;
      setDurationState(meta.durationMs > 0 ? meta.durationMs : meta.sentences[meta.sentences.length - 1]?.[1] ?? 0);

      el.pause();
      el.src = `${p.worker}/audio?channel=${encodeURIComponent(p.channel)}&post=${meta.post}`;
      el.playbackRate = speedRef.current;
      el.load();

      if (autoplay) {
        setLoading(true);
        const result = el.play();
        if (result && typeof result.catch === 'function') {
          result.catch((err: unknown) => {
            if (loadedChapterIdRef.current !== chapter.id || isAbortError(err)) return;
            setLoading(false);
            setPlayingState(false);
            wantPlayingRef.current = false;
            setErrorState('The narration could not start. Tap play to try again.');
          });
        }
      } else {
        setLoading(false);
        setPlayingState(false);
      }
    },
    [setActive, setDurationState, setErrorState, setPlayingState],
  );

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    const p = packRef.current;
    const idx = chapterIndexRef.current;
    const chapter = chaptersRef.current[idx];
    const meta = p && chapter ? p.chapters[chapter.id] : undefined;
    if (!el || !p || !chapter || !meta) return;

    if (el.paused || el.ended) {
      if (loadedChapterIdRef.current !== chapter.id || errorRef.current) {
        loadChapter(idx, true);
        return;
      }
      if (el.ended) {
        try {
          el.currentTime = 0;
        } catch {
          /* noop */
        }
        currentMsRef.current = 0;
        setCurrentMs(0);
        setActive(null);
      }
      wantPlayingRef.current = true;
      setErrorState(null);
      setLoading(true);
      el.playbackRate = speedRef.current;
      const result = el.play();
      if (result && typeof result.catch === 'function') {
        result.catch((err: unknown) => {
          if (loadedChapterIdRef.current !== chapter.id || isAbortError(err)) return;
          setLoading(false);
          setPlayingState(false);
          wantPlayingRef.current = false;
          setErrorState('The narration could not start. Tap play to try again.');
        });
      }
    } else {
      wantPlayingRef.current = false;
      setLoading(false);
      el.pause();
    }
  }, [loadChapter, setActive, setErrorState, setPlayingState]);

  const start = useCallback(() => {
    const p = packRef.current;
    const idx = chapterIndexRef.current;
    const chapter = chaptersRef.current[idx];
    if (!p || !chapter || !p.chapters[chapter.id]) return;
    if (!openRef.current) {
      openRef.current = true;
      setOpen(true);
      loadChapter(idx, true);
    } else {
      togglePlay();
    }
  }, [loadChapter, togglePlay]);

  const close = useCallback(() => {
    const el = audioRef.current;
    openRef.current = false;
    wantPlayingRef.current = false;
    loadedChapterIdRef.current = null;
    timingsRef.current = null;
    pendingSeekRef.current = null;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
      el.playbackRate = speedRef.current;
    }
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setOpen(false);
    setPlayingState(false);
    setLoading(false);
    setErrorState(null);
    setActive(null);
    setDurationState(0);
    currentMsRef.current = 0;
    setCurrentMs(0);
  }, [setActive, setDurationState, setErrorState, setPlayingState]);

  const seekTo = useCallback(
    (ms: number) => {
      const el = audioRef.current;
      if (!el) return;
      const max =
        durationRef.current > 0
          ? durationRef.current
          : Number.isFinite(el.duration)
            ? Math.round(el.duration * 1000)
            : 0;
      const target = Math.max(0, Math.min(max, Math.round(ms)));
      currentMsRef.current = target;
      setCurrentMs(target);
      const timings = timingsRef.current;
      setActive(timings ? findActiveIndex(timings, target) : null);
      if (el.readyState >= 1) {
        try {
          el.currentTime = target / 1000;
        } catch {
          /* noop */
        }
      } else {
        pendingSeekRef.current = target;
      }
    },
    [setActive],
  );

  const seekBy = useCallback(
    (deltaMs: number) => {
      seekTo(currentMsRef.current + deltaMs);
    },
    [seekTo],
  );

  const nextSpeed = useCallback(() => {
    const current = speedRef.current;
    const next = SPEEDS[(SPEEDS.indexOf(current) + 1) % SPEEDS.length] ?? 1;
    speedRef.current = next;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
    try {
      window.localStorage.setItem(SPEED_KEY, String(next));
    } catch {
      /* noop */
    }
  }, []);

  const toggleFollow = useCallback(() => {
    setFollow((value) => !value);
  }, []);

  /* Follow the spoken chapter when the reader changes chapters. */
  useEffect(() => {
    if (!openRef.current) return;
    const p = packRef.current;
    const chapter = chaptersRef.current[chapterIndex];
    if (!p || !chapter || !p.chapters[chapter.id]) {
      close();
      return;
    }
    if (loadedChapterIdRef.current === chapter.id) return;
    const shouldPlay = wantPlayingRef.current || playingRef.current;
    loadChapter(chapterIndex, shouldPlay);
  }, [chapterIndex, close, loadChapter]);

  const currentChapter = chapters[chapterIndex] ?? null;
  const chapterHasAudio = Boolean(pack && currentChapter && pack.chapters[currentChapter.id]);
  const activeSid =
    open && currentChapter && loadedChapterIdRef.current === currentChapter.id && activeIdx != null
      ? (startSids[chapterIndex] ?? 0) + activeIdx
      : null;

  /* Scroll the spoken sentence into view when needed. */
  useEffect(() => {
    if (!follow || activeSid == null) return;
    const main = mainRef.current;
    if (!main) return;
    const node = main.querySelector(`[data-sid="${activeSid}"]`) as HTMLElement | null;
    if (!node) return;
    const mainRect = main.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    if (nodeRect.width === 0 && nodeRect.height === 0) return;
    const topBand = mainRect.top + mainRect.height * 0.2;
    const bottomBand = mainRect.bottom - mainRect.height * 0.24;
    if (nodeRect.top < topBand || nodeRect.bottom > bottomBand) {
      const reduce =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    }
  }, [activeSid, follow, mainRef]);

  return {
    open,
    playing,
    loading,
    error,
    currentMs,
    durationMs,
    speed,
    activeSid,
    follow,
    chapterHasAudio,
    start,
    togglePlay,
    seekTo,
    seekBy,
    nextSpeed,
    toggleFollow,
    close,
  };
}
