import type { CSSProperties } from 'react';
import type { LibraryBook } from '../lib/types';
import { LogoMark } from './Icons';

function CoverArt({ variant }: { variant: string }) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.1,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (variant) {
    case 'star':
      return (
        <svg viewBox="0 0 120 120" aria-hidden>
          <g {...common}>
            <circle cx="60" cy="60" r="40" strokeOpacity="0.35" />
            <circle cx="60" cy="60" r="27" strokeOpacity="0.5" />
            <path d="M60 14v92M14 60h92M27.5 27.5l65 65M92.5 27.5l-65 65" strokeOpacity="0.5" />
            <path d="M60 28l7.5 24.5L92 60l-24.5 7.5L60 92l-7.5-24.5L28 60l24.5-7.5Z" fill="currentColor" fillOpacity="0.16" />
            <circle cx="60" cy="60" r="4.5" fill="currentColor" />
          </g>
        </svg>
      );
    case 'ring':
      return (
        <svg viewBox="0 0 120 120" aria-hidden>
          <g {...common}>
            <circle cx="60" cy="60" r="42" strokeOpacity="0.35" />
            <circle cx="60" cy="60" r="33" strokeOpacity="0.65" />
            <circle cx="60" cy="60" r="24" strokeOpacity="0.9" />
            <path d="M60 36v48M60 36l-12 15M60 36l12 15M60 60l-15 12M60 60l15 12M60 60l-12-9M60 60l12-9M60 84l-18 12M60 84l18 12" />
            <path d="M18 60c10-6 18-6 26 0M102 60c-10-6-18-6-26 0" strokeOpacity="0.5" />
          </g>
        </svg>
      );
    case 'orbit':
      return (
        <svg viewBox="0 0 120 120" aria-hidden>
          <g {...common}>
            <circle cx="60" cy="60" r="19" fill="currentColor" fillOpacity="0.14" />
            <ellipse cx="60" cy="60" rx="46" ry="18" />
            <ellipse cx="60" cy="60" rx="46" ry="18" transform="rotate(58 60 60)" strokeOpacity="0.65" />
            <ellipse cx="60" cy="60" rx="46" ry="18" transform="rotate(-58 60 60)" strokeOpacity="0.65" />
            <circle cx="106" cy="60" r="3.2" fill="currentColor" />
            <circle cx="36" cy="21" r="2.4" fill="currentColor" />
            <circle cx="86" cy="99" r="2.4" fill="currentColor" />
            <path d="M60 44v32M52 60h16" strokeOpacity="0.6" />
          </g>
        </svg>
      );
    case 'gather':
      return (
        <svg viewBox="0 0 120 120" aria-hidden>
          <g {...common}>
            <circle cx="60" cy="60" r="9" fill="currentColor" fillOpacity="0.2" />
            {Array.from({ length: 12 }, (_, i) => {
              const angle = (i / 12) * Math.PI * 2;
              const x = 60 + Math.cos(angle) * 39;
              const y = 60 + Math.sin(angle) * 39;
              return <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 5 : 2.8} fill={i % 3 === 0 ? 'currentColor' : 'none'} />;
            })}
            {Array.from({ length: 12 }, (_, i) => {
              const angle = (i / 12) * Math.PI * 2;
              return (
                <path
                  key={`l${i}`}
                  d={`M${58 + Math.cos(angle) * 12} ${60 + Math.sin(angle) * 12} L${60 + Math.cos(angle) * 32} ${60 + Math.sin(angle) * 32}`}
                  strokeOpacity="0.45"
                />
              );
            })}
            <circle cx="60" cy="60" r="48" strokeOpacity="0.25" strokeDasharray="2 6" />
          </g>
        </svg>
      );
    case 'horizon':
      return (
        <svg viewBox="0 0 120 120" aria-hidden>
          <g {...common}>
            <circle cx="60" cy="53" r="26" fill="currentColor" fillOpacity="0.12" />
            <path d="M60 27a26 26 0 0 1 0 52 20 26 0 0 0 0-52Z" fill="currentColor" fillOpacity="0.28" stroke="none" />
            <path d="M14 74h92M22 84h76M34 93h52" strokeOpacity="0.55" />
            <path d="M60 16v-5M32 26l-4-4M88 26l4-4M20 52h-6M100 52h6" strokeOpacity="0.6" />
            <circle cx="60" cy="53" r="5" fill="currentColor" stroke="none" />
          </g>
        </svg>
      );
    case 'roots':
      return (
        <svg viewBox="0 0 120 120" aria-hidden>
          <g {...common}>
            <path d="M60 98V36M60 36l-14 17M60 36l14 17M60 52l-20 20M60 52l20 20M60 70l-24 20M60 70l24 20" />
            <path d="M60 100c-8 5-16 8-26 10M60 100c8 5 16 8 26 10M60 100v12M42 108l-8 4M78 108l8 4" strokeOpacity="0.6" />
            <circle cx="60" cy="26" r="12" strokeOpacity="0.5" />
            <circle cx="60" cy="26" r="4" fill="currentColor" />
            <path d="M28 37c8-10 18-15 32-15s24 5 32 15" strokeDasharray="2 4" strokeOpacity="0.6" />
          </g>
        </svg>
      );
    case 'flame':
      return (
        <svg viewBox="0 0 120 120" aria-hidden>
          <g {...common}>
            <path d="M60 18c4 16 20 22 20 44 0 15-9 27-20 36-11-9-20-21-20-36 0-13 6-19 11-26 2 7 3 10 6 12-1-11 1-20 3-30Z" fill="currentColor" fillOpacity="0.15" />
            <path d="M60 58c7 9 10 15 10 22 0 7-4 13-10 18-6-5-10-11-10-18 0-7 3-13 10-22Z" fill="currentColor" fillOpacity="0.35" />
            <path d="M24 58c8-2 12-6 16-12M96 58c-8-2-12-6-16-12M20 78c8 0 14-3 19-7M100 78c-8 0-14-3-19-7M30 98c5 1 9 0 13-2M90 98c-5 1-9 0-13-2" strokeOpacity="0.55" />
            <circle cx="60" cy="16" r="3" fill="currentColor" />
          </g>
        </svg>
      );
    case 'city':
      return (
        <svg viewBox="0 0 120 120" aria-hidden>
          <g {...common}>
            <path d="M22 94h76M28 94V64l12-9 12 9v30M52 94V48l16-11 16 11v46M84 94V70l8-6 8 6v24" strokeOpacity="0.85" />
            <path d="M34 70h12M58 56h20M58 68h20M58 80h20M60 48V32M80 48V32M58 32l22-14" strokeOpacity="0.5" />
            <circle cx="60" cy="32" r="10" strokeOpacity="0.5" />
            <circle cx="60" cy="32" r="3" fill="currentColor" />
            <path d="M34 82v8M68 74v8M76 74v8" strokeOpacity="0.6" />
          </g>
        </svg>
      );
    case 'rose':
    default:
      return (
        <svg viewBox="0 0 120 120" aria-hidden>
          <g {...common}>
            <path d="M60 60c0-18 14-30 30-30 0 18-12 30-30 30ZM60 60c0-18-14-30-30-30 0 18 12 30 30 30Z" fill="currentColor" fillOpacity="0.12" />
            <path d="M60 60c-18 0-30 14-30 30 18 0 30-12 30-30ZM60 60c18 0 30 14 30 30-18 0-30-12-30-30Z" fill="currentColor" fillOpacity="0.2" />
            <circle cx="60" cy="60" r="7" fill="currentColor" stroke="none" />
            <circle cx="60" cy="60" r="46" strokeOpacity="0.3" strokeDasharray="1 5" />
            <path d="M60 14v8M60 98v8M14 60h8M98 60h8" strokeOpacity="0.5" />
          </g>
        </svg>
      );
  }
}

interface BookCoverProps {
  book: LibraryBook;
  className?: string;
}

export function BookCover({ book, className = '' }: BookCoverProps) {
  const style = {
    '--cover-accent': book.accent,
    '--cover-soft': book.accentSoft,
  } as CSSProperties;

  return (
    <div className={`book-cover ${className}`} style={style} aria-hidden="true">
      <div className="cover-sheen" />
      <div className="cover-top">
        <span className="cover-series">{book.seriesLabel}</span>
        <LogoMark size={20} className="cover-mark" />
      </div>
      <div className="cover-art">
        <CoverArt variant={book.cover} />
      </div>
      <div className="cover-title-block">
        <span className="cover-rule" />
        <span className="cover-title">{book.title}</span>
        <span className="cover-rule" />
      </div>
      <div className="cover-author">Vladimir Megre</div>
    </div>
  );
}
