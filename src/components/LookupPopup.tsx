import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { AppSettings, LookupResult } from '../lib/types';
import { clamp } from '../lib/text';
import { AlertIcon, CheckIcon, CloseIcon, SendIcon, SparkleIcon } from './Icons';

export type SendPhase = 'idle' | 'sending' | 'sent' | 'error';

export interface ActivePopup {
  id: number;
  word: string;
  normalized: string;
  sentence: string;
  sid: number;
  lookup: LookupResult;
  anchor: { cx: number; top: number; bottom: number };
  sendPhase: SendPhase;
  sendError: string | null;
  sendNeedsSettings: boolean;
}

interface LookupPopupProps {
  popup: ActivePopup;
  settings: AppSettings;
  popupRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onSend: () => void;
  onOpenSettings: () => void;
}

const MOBILE_BREAKPOINT = 640;
const EDGE = 12;

export function LookupPopup({ popup, settings, popupRef, onClose, onSend, onOpenSettings }: LookupPopupProps) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number; mobile: boolean; ready: boolean }>({
    left: 0,
    top: 0,
    mobile: typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT,
    ready: false,
  });

  useLayoutEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const mobile = window.innerWidth <= MOBILE_BREAKPOINT;
    if (mobile) {
      setPosition({ left: 0, top: 0, mobile: true, ready: true });
      return;
    }
    const rect = el.getBoundingClientRect();
    const width = rect.width || 390;
    const height = rect.height || 300;
    const left = clamp(popup.anchor.cx - width / 2, EDGE, window.innerWidth - width - EDGE);
    let top = popup.anchor.top - height - 14;
    if (top < EDGE) top = popup.anchor.bottom + 14;
    if (top + height > window.innerHeight - EDGE) top = Math.max(EDGE, window.innerHeight - height - EDGE);
    setPosition({ left, top, mobile: false, ready: true });
    // Only measure when the popup content or viewport changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popup.id, popup.sendPhase, popup.sendError, popup.lookup.wordMeaning, popup.lookup.sentenceMeaning]);

  const connected = Boolean(settings.telegram.token && settings.telegram.chatId !== null);
  const sending = popup.sendPhase === 'sending';
  const sent = popup.sendPhase === 'sent';
  const errored = popup.sendPhase === 'error';
  const auto = settings.autoSend;

  const buttonLabel = sending
    ? auto && connected
      ? 'Sending automatically…'
      : 'Sending…'
    : sent
      ? auto && connected
        ? 'Sent automatically'
        : 'Sent to Telegram'
      : errored && auto && connected
        ? 'Try again'
        : 'Send to my Telegram';

  const style =
    position.mobile || !position.ready
      ? undefined
      : { left: `${position.left}px`, top: `${position.top}px` };

  return (
    <div
      ref={(node) => {
        elRef.current = node;
        popupRef.current = node;
      }}
      className={`lookup-popup ${position.mobile ? 'is-mobile' : ''} ${position.ready ? 'is-ready' : ''}`}
      style={style}
      role="dialog"
      aria-label={`Persian meaning of “${popup.word}”`}
      data-popup-root
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="lookup-top">
        <div className="lookup-word-wrap">
          <span className="lookup-eyebrow">Word</span>
          <div className="lookup-word-row">
            <h3 className="lookup-word" dir="ltr">
              {popup.word}
            </h3>
            {auto && connected && (
              <span className="lookup-auto-chip" title="Auto-send to Telegram is on">
                <SparkleIcon size={12} /> Auto
              </span>
            )}
          </div>
        </div>
        <button type="button" className="lookup-close" onClick={onClose} aria-label="Close lookup" data-popup-close>
          <CloseIcon size={17} />
        </button>
      </div>

      <div className="lookup-meaning" dir="rtl" lang="fa">
        {popup.lookup.wordFound ? (
          popup.lookup.wordMeaning
        ) : (
          <span className="lookup-missing">معنی این واژه در واژه‌نامهٔ کتاب پیدا نشد.</span>
        )}
      </div>

      <div className="lookup-divider" />

      <span className="lookup-eyebrow">Sentence</span>
      <p className="lookup-sentence" dir="ltr">
        {popup.sentence}
      </p>

      <span className="lookup-eyebrow lookup-eyebrow-fa">ترجمهٔ جمله</span>
      <p className="lookup-translation" dir="rtl" lang="fa">
        {popup.lookup.sentenceFound ? (
          popup.lookup.sentenceMeaning
        ) : (
          <span className="lookup-missing">ترجمهٔ این جمله در دسترس نیست.</span>
        )}
      </p>

      {errored && popup.sendError && (
        <div className="lookup-alert" role="alert">
          <AlertIcon size={15} />
          <p>{popup.sendError}</p>
        </div>
      )}

      {!connected && (
        <div className="lookup-connect">
          <p>
            {auto
              ? 'Auto-send is on, but Telegram isn’t connected yet.'
              : 'Connect your Telegram bot in Settings to save lookups to your chat.'}
          </p>
          <button type="button" className="lookup-link-button" onClick={onOpenSettings}>
            Open Settings
          </button>
        </div>
      )}

      {connected && errored && popup.sendNeedsSettings && (
        <div className="lookup-connect lookup-connect-error">
          <p>Telegram needs to be reconnected before lookups can be sent.</p>
          <button type="button" className="lookup-link-button" onClick={onOpenSettings}>
            Reconnect
          </button>
        </div>
      )}

      <div className="lookup-actions">
        <button
          type="button"
          className={`lookup-send ${sent ? 'is-sent' : ''}`}
          onClick={onSend}
          disabled={!connected || sending || sent}
          title={!connected ? 'Connect Telegram in Settings first' : undefined}
        >
          {sending ? (
            <span className="mini-spinner" aria-hidden="true" />
          ) : sent ? (
            <CheckIcon size={17} />
          ) : (
            <SendIcon size={16} />
          )}
          <span>{buttonLabel}</span>
        </button>
        <span className="lookup-send-hint">
          {sent ? 'Delivered to your chat' : auto ? 'Auto-send is on' : 'Tap or scroll anywhere to dismiss'}
        </span>
      </div>
    </div>
  );
}
