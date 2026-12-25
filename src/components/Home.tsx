import type { BookProgress, LibraryBook, LibraryData } from '../lib/types';
import { getBookStats } from '../lib/data';
import { BookCover } from './BookCover';
import { BookOpenIcon, GearIcon, LogoMark, SendIcon } from './Icons';

interface HomeProps {
  library: LibraryData | null;
  error: string | null;
  onRetry: () => void;
  progress: Record<string, BookProgress>;
  onOpenBook: (id: string) => void;
  onOpenSettings: () => void;
}

function BookCard({
  book,
  index,
  progress,
  onOpen,
}: {
  book: LibraryBook;
  index: number;
  progress?: BookProgress;
  onOpen: (id: string) => void;
}) {
  const ready = book.status === 'ready';
  const percent =
    ready && progress && book.chapters
      ? Math.min(100, Math.round(((progress.chapterIndex + progress.scrollRatio) / book.chapters) * 100))
      : 0;

  return (
    <article className={`shelf-card ${ready ? 'is-ready' : 'is-upcoming'}`} style={{ animationDelay: `${index * 55}ms` }}>
      <div className="shelf-cover-wrap">
        <BookCover book={book} className="shelf-cover" />
        {!ready && (
          <div className="shelf-coming-soon">
            <span className="shelf-soon-pill">Coming soon</span>
          </div>
        )}
        {ready && percent > 0 && (
          <div className="shelf-progress" aria-label={`${percent}% read`}>
            <span style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>

      <div className="shelf-meta">
        <div className="shelf-meta-top">
          <span className="shelf-number">{String(book.order).padStart(2, '0')}</span>
          {ready && (
            <span className="shelf-status is-ready">{percent > 0 ? `Continue · ${percent}%` : 'Ready'}</span>
          )}
        </div>
        <h3 className="shelf-title">{book.title}</h3>
        <p className="shelf-blurb">{book.blurb}</p>
        {ready && (
          <div className="shelf-foot">
            <span className="shelf-stats">{getBookStats(book)}</span>
            <button type="button" className="shelf-open" onClick={() => onOpen(book.id)}>
              {percent > 0 ? 'Continue' : 'Read'} <span aria-hidden>→</span>
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

export function Home({ library, error, onRetry, progress, onOpenBook, onOpenSettings }: HomeProps) {
  const books = library?.books ?? [];
  const firstReady = books.find((b) => b.status === 'ready');
  const readyCount = books.filter((b) => b.status === 'ready').length;

  return (
    <div className="home">
      <div className="home-atmosphere" aria-hidden="true">
        <div className="home-glow home-glow-a" />
        <div className="home-glow home-glow-b" />
        <div className="home-stars" />
      </div>

      <header className="home-nav">
        <a className="brand" href="#/" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
          <span className="brand-mark">
            <LogoMark size={32} />
          </span>
          <span className="brand-text">
            <strong>Cedar Reader</strong>
          </span>
        </a>
        <nav className="home-nav-actions" aria-label="Main">
          <a href="#library" className="nav-link">
            Library
          </a>
          <button type="button" className="nav-settings" onClick={onOpenSettings}>
            <GearIcon size={17} />
            <span>Settings</span>
          </button>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="eyebrow-dot" />
              Nine books
            </p>
            <h1>
              Read the forest.
              <br />
              <em>Understand every word.</em>
            </h1>
            <p className="hero-lede">Vladimir Megre’s Ringing Cedars Series, with Persian for every word you select.</p>
            <div className="hero-actions">
              {firstReady ? (
                <button type="button" className="button-primary hero-cta" onClick={() => onOpenBook(firstReady.id)}>
                  <BookOpenIcon size={19} />
                  Start with {firstReady.title}
                </button>
              ) : (
                <button type="button" className="button-primary hero-cta" disabled>
                  <BookOpenIcon size={19} />
                  First book is on its way
                </button>
              )}
              <a className="button-ghost hero-secondary" href="#library">
                Browse the library
                <span aria-hidden>↓</span>
              </a>
            </div>
          </div>

          <div className="hero-stage" aria-hidden="true">
            <div className="hero-ring hero-ring-one" />
            <div className="hero-ring hero-ring-two" />
            <div className="hero-cedar">
              <svg viewBox="0 0 260 420" fill="none">
                <path d="M130 410V120" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                <path d="M130 70v18M130 112l-34 32M130 112l34 32M130 150l-50 42M130 150l50 42M130 194l-66 48M130 194l66 48M130 242l-82 52M130 242l82 52M130 292l-94 54M130 292l94 54" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M130 90c9 8 9 18 0 26-9-8-9-18 0-26Z" fill="currentColor" />
                <circle cx="130" cy="54" r="4" fill="currentColor" />
                <path d="M92 380c12-14 24-20 38-22M168 380c-12-14-24-20-38-22" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.5" />
              </svg>
            </div>

            <div className="hero-quote">
              <span className="hero-quote-mark">“</span>
              <p>I exist for those for whom I exist.</p>
              <span className="hero-quote-by">Anastasia</span>
            </div>

            <div className="hero-lookup">
              <div className="hero-lookup-word">
                <strong>ringing</strong>
                <span lang="fa" dir="rtl">
                  طنین‌انداز
                </span>
              </div>
              <div className="hero-lookup-sep" />
              <p className="hero-lookup-sentence">“...the strange old fellows point to a single ringing cedar?”</p>
              <p className="hero-lookup-translation" lang="fa" dir="rtl">
                «...آن پیرمردهای عجیب به یک سروِ زنگ‌زن اشاره می‌کنند؟»
              </p>
              <div className="hero-lookup-foot">
                <span className="hero-lookup-send">
                  <SendIcon size={13} /> Send to my Telegram
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="library" id="library">
          <div className="library-head">
            <h2>The Library</h2>
            {library && (
              <p className="library-note">
                {readyCount} of {books.length} ready
              </p>
            )}
          </div>

          {error && (
            <div className="library-error" role="alert">
              <p>{error}</p>
              <button type="button" className="button-secondary" onClick={onRetry}>
                Try again
              </button>
            </div>
          )}

          {!library && !error && (
            <div className="shelf-grid shelf-grid-skeleton" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="skeleton-card">
                  <div className="skeleton-cover" />
                  <div className="skeleton-line skeleton-line-lg" />
                  <div className="skeleton-line" />
                  <div className="skeleton-line skeleton-line-sm" />
                </div>
              ))}
            </div>
          )}

          {library && (
            <div className="shelf-grid">
              {books.map((book, i) => (
                <BookCard key={book.id} book={book} index={i} progress={progress[book.id]} onOpen={onOpenBook} />
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="home-footer">
        <div className="footer-brand">
          <LogoMark size={20} />
          <span>Cedar Reader</span>
        </div>
        {library?.updatedAt && <span className="footer-updated">Updated {library.updatedAt}</span>}
      </footer>
    </div>
  );
}
