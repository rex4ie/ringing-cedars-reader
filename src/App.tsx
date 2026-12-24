import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSettings, LibraryData, Prefs, ToastItem } from './lib/types';
import { loadLibrary } from './lib/data';
import {
  loadAllProgress,
  loadPrefs,
  loadSettings,
  savePrefs,
  saveSettings,
} from './lib/storage';
import { Home } from './components/Home';
import { Reader } from './components/Reader';
import { SettingsModal } from './components/SettingsModal';
import { AlertIcon, CheckIcon, LogoMark } from './components/Icons';

type Route = { view: 'home' } | { view: 'book'; bookId: string };

function parseHash(): Route {
  const match = /^#book\/([a-z0-9-]+)/i.exec(window.location.hash);
  return match ? { view: 'book', bookId: match[1] } : { view: 'home' };
}

function BootScreen({ label }: { label: string }) {
  return (
    <div className="boot-screen">
      <div className="boot-mark">
        <LogoMark size={46} />
      </div>
      <p>{label}</p>
      <div className="boot-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

export default function App() {
  const [library, setLibrary] = useState<LibraryData | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryReloadKey, setLibraryReloadKey] = useState(0);
  const [route, setRoute] = useState<Route>(() => parseHash());

  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [settingsState, setSettingsState] = useState<{ open: boolean; section: 'reading' | 'telegram' }>({
    open: false,
    section: 'telegram',
  });

  const [toast, setToast] = useState<ToastItem | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  const showToast = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    toastSeqRef.current += 1;
    setToast({ id: toastSeqRef.current, message, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    setLibraryError(null);
    loadLibrary()
      .then((data) => {
        if (cancelled) return;
        setLibrary(data);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('[cedar] Could not load library', error);
        setLibraryError('The library could not be loaded. Check your connection and try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [libraryReloadKey]);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('popstate', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('popstate', onHashChange);
    };
  }, []);

  const openBook = useCallback((bookId: string) => {
    const nextHash = `#book/${bookId}`;
    if (window.location.hash === nextHash) {
      setRoute({ view: 'book', bookId });
    } else {
      window.location.hash = nextHash;
    }
  }, []);

  const goHome = useCallback(() => {
    if (window.location.hash) {
      window.history.pushState(null, '', window.location.pathname + window.location.search);
    }
    setRoute({ view: 'home' });
    window.scrollTo({ top: 0 });
    setSettingsState((prev) => ({ ...prev, open: false }));
  }, []);

  const openSettings = useCallback((section: 'reading' | 'telegram' = 'telegram') => {
    setSettingsState({ open: true, section });
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsState((prev) => ({ ...prev, open: false }));
  }, []);

  const handleSettingsChange = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const handlePrefsChange = useCallback((next: Prefs) => {
    setPrefs(next);
    savePrefs(next);
  }, []);

  const progress = loadAllProgress();

  let screen: React.ReactNode;
  if (route.view === 'home') {
    screen = (
      <Home
        library={library}
        error={libraryError}
        onRetry={() => setLibraryReloadKey((k) => k + 1)}
        progress={progress}
        onOpenBook={openBook}
        onOpenSettings={() => openSettings('telegram')}
      />
    );
  } else if (!library && !libraryError) {
    screen = <BootScreen label="Gathering the library…" />;
  } else if (libraryError) {
    screen = (
      <div className="boot-screen">
        <div className="boot-mark">
          <LogoMark size={46} />
        </div>
        <p>{libraryError}</p>
        <button type="button" className="button-primary" onClick={() => setLibraryReloadKey((k) => k + 1)}>
          Try again
        </button>
      </div>
    );
  } else {
    const bookMeta = library?.books.find((b) => b.id === route.bookId);
    if (bookMeta && bookMeta.status === 'ready') {
      screen = (
        <Reader
          key={bookMeta.id}
          bookMeta={bookMeta}
          settings={settings}
          prefs={prefs}
          settingsOpen={settingsState.open}
          onBack={goHome}
          onOpenSettings={openSettings}
          onToast={showToast}
        />
      );
    } else {
      screen = (
        <div className="boot-screen boot-missing">
          <div className="boot-mark">
            <LogoMark size={46} />
          </div>
          <h1>{bookMeta ? `${bookMeta.title} is still being prepared` : 'That book could not be found'}</h1>
          <p>
            {bookMeta
              ? 'Its pages are being scanned and translated. It will appear on the shelf as soon as it is ready.'
              : 'Head back to the library to choose another book.'}
          </p>
          <button type="button" className="button-primary" onClick={goHome}>
            Back to the library
          </button>
        </div>
      );
    }
  }

  return (
    <>
      {screen}

      {settingsState.open && (
        <SettingsModal
          initialSection={settingsState.section}
          settings={settings}
          prefs={prefs}
          onSettingsChange={handleSettingsChange}
          onPrefsChange={handlePrefsChange}
          onClose={closeSettings}
        />
      )}

      {toast && (
        <div key={toast.id} className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          <span className="toast-icon" aria-hidden="true">
            {toast.tone === 'success' ? <CheckIcon size={16} /> : toast.tone === 'error' ? <AlertIcon size={16} /> : <LogoMark size={16} />}
          </span>
          <span>{toast.message}</span>
        </div>
      )}
    </>
  );
}
