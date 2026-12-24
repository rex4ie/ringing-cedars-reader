import type { BookProgress, LibraryBook, LibraryData } from '../lib/types';
import { getBookStats } from '../lib/data';
import { BookCover } from './BookCover';
import {
  BookOpenIcon,
  FeatherIcon,
  GearIcon,
  LogoMark,
  SendIcon,
  ShieldIcon,
  SparkleIcon,
} from './Icons';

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
          <span className={`shelf-status ${ready ? 'is-ready' : ''}`}>{ready ? (percent > 0 ? `Continue · ${percent}%` : 'Ready to read') : 'Coming soon'}</span>
        </div>
        <h3 className="shelf-title">{book.title}</h3>
        <p className="shelf-blurb">{book.blurb}</p>
        <div className="shelf-foot">
          <span className="shelf-stats">{ready ? getBookStats(book) : 'Translating & typesetting'}</span>
          {ready ? (
            <button type="button" className="shelf-open" onClick={() => onOpen(book.id)}>
              {percent > 0 ? 'Continue' : 'Read'} <span aria-hidden>→</span>
            </button>
          ) : (
            <span className="shelf-locked" aria-hidden>
              Soon
            </span>
          )}
        </div>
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
            <small>The Ringing Cedars Series</small>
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
              Nine books · One quiet reader
            </p>
            <h1>
              Read the forest.
              <br />
              <em>Understand every word.</em>
            </h1>
            <p className="hero-lede">
              Vladimir Megre’s <strong>Ringing Cedars Series</strong>, typeset as a calm, distraction-free web reader.
              Highlight any word to see its Persian meaning and the meaning of the sentence it lives in —
              pre-translated, with no AI or translation API running behind the page.
            </p>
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
            <div className="hero-proof">
              <span>
                <ShieldIcon size={16} /> No runtime AI
              </span>
              <span>
                <SparkleIcon size={16} /> Instant Persian lookups
              </span>
              <span>
                <SendIcon size={15} /> Telegram sync
              </span>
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
              <div className="hero-lookup-head">
                <span className="hero-lookup-tag">Highlighted word</span>
                <span className="hero-lookup-dot" />
              </div>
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
                <span className="hero-lookup-auto">Auto-send on</span>
              </div>
            </div>
          </div>
        </section>

        <section className="features" aria-label="How Cedar Reader works">
          <div className="feature">
            <span className="feature-icon">
              <ShieldIcon size={20} />
            </span>
            <div>
              <h2>Nothing is generated while you read</h2>
              <p>Word meanings and sentence translations are prepared ahead of time and shipped as plain data with the books.</p>
            </div>
          </div>
          <div className="feature">
            <span className="feature-icon">
              <FeatherIcon size={20} />
            </span>
            <div>
              <h2>English on the page, Persian in the margin</h2>
              <p>Select any word. A small popup shows its Persian meaning alongside a Persian translation of the whole sentence.</p>
            </div>
          </div>
          <div className="feature">
            <span className="feature-icon">
              <SendIcon size={20} />
            </span>
            <div>
              <h2>Keep the words you love</h2>
              <p>Tap “Send to my Telegram” to save a lookup to your own chat, or turn on auto-send in Settings to save every highlight hands-free.</p>
            </div>
          </div>
        </section>

        <section className="library" id="library">
          <div className="library-head">
            <div>
              <p className="eyebrow">
                <span className="eyebrow-dot" />
                The bookshelf
              </p>
              <h2>The Library</h2>
            </div>
            <p className="library-note">
              {library
                ? `${readyCount} of ${books.length} books ready. Each new book appears here as soon as its pages are scanned, translated and checked.`
                : 'Gathering the books…'}
            </p>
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

        <section className="home-closing">
          <div className="closing-card">
            <LogoMark size={34} />
            <p>
              “The book you are holding in your hands is not just a book. It is a way of life.”
            </p>
            <span>— from the series</span>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <div className="footer-brand">
          <LogoMark size={20} />
          <span>Cedar Reader</span>
        </div>
        <p>
          A quiet reading room for The Ringing Cedars Series. Works offline once loaded · Persian lookups are
          precomputed · The only network call is to Telegram when you ask it to send something.
        </p>
        {library?.updatedAt && <span className="footer-updated">Library updated {library.updatedAt}</span>}
      </footer>

      <a className="skip-link" href="#library">
        Skip to library
      </a>
    </div>
  );
}
