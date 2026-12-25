import { useState, type CSSProperties } from 'react';
import type { ListenController } from '../lib/listen';
import { CloseIcon, HeadphonesIcon, PauseIcon, PlayIcon } from './Icons';

function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface ListenBarProps {
  listen: ListenController;
  title: string;
}

export function ListenBar({ listen, title }: ListenBarProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const max = Math.max(1, listen.durationMs);
  const shown = Math.min(max, Math.max(0, draft ?? listen.currentMs));
  const percent = max > 0 ? Math.min(100, (shown / max) * 100) : 0;

  const commit = () => {
    if (draft != null) {
      listen.seekTo(draft);
      setDraft(null);
    }
  };

  const skip = (delta: number) => {
    setDraft(null);
    listen.seekBy(delta);
  };

  return (
    <section className="listen-bar" aria-label="Narration player">
      <div className="listen-row">
        <button
          type="button"
          className="listen-play"
          onClick={listen.togglePlay}
          aria-label={listen.playing ? 'Pause narration' : 'Play narration'}
        >
          {listen.loading ? (
            <span className="listen-spin" aria-hidden="true" />
          ) : listen.playing ? (
            <PauseIcon size={18} />
          ) : (
            <PlayIcon size={18} />
          )}
        </button>

        <div className="listen-main">
          <div className="listen-line">
            <span className="listen-title" title={title}>
              <HeadphonesIcon size={13} />
              {title}
            </span>
            <span className="listen-time" aria-live="off">
              {formatTime(shown)} / {formatTime(listen.durationMs)}
            </span>
          </div>
          <input
            type="range"
            className="listen-range"
            min={0}
            max={max}
            step={250}
            value={shown}
            onChange={(event) => setDraft(Number(event.target.value))}
            onPointerUp={commit}
            onPointerCancel={() => setDraft(null)}
            onTouchEnd={commit}
            onKeyUp={commit}
            onBlur={commit}
            disabled={listen.durationMs <= 0}
            aria-label="Playback position"
            style={{ '--p': `${percent}%` } as CSSProperties}
          />
        </div>

        <div className="listen-actions">
          <button type="button" className="listen-chip listen-skip" onClick={() => skip(-15000)} aria-label="Back 15 seconds">
            −15s
          </button>
          <button type="button" className="listen-chip listen-skip" onClick={() => skip(15000)} aria-label="Forward 15 seconds">
            +15s
          </button>
          <button
            type="button"
            className="listen-chip listen-speed"
            onClick={listen.nextSpeed}
            aria-label={`Playback speed ${listen.speed} times`}
            title="Playback speed"
          >
            {listen.speed}×
          </button>
          <button
            type="button"
            className={`listen-chip listen-follow ${listen.follow ? 'is-on' : ''}`}
            onClick={listen.toggleFollow}
            aria-pressed={listen.follow}
            title="Scroll the page along with the narration"
          >
            Follow
          </button>
          <button type="button" className="listen-close" onClick={listen.close} aria-label="Close player">
            <CloseIcon size={16} />
          </button>
        </div>
      </div>
      {listen.error && (
        <p className="listen-error" role="alert">
          {listen.error}
        </p>
      )}
    </section>
  );
}
