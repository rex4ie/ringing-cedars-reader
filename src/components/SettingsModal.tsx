import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  DEFAULT_TELEGRAM,
  type AppSettings,
  type Prefs,
  type ReaderTheme,
  type TelegramLink,
} from '../lib/types';
import {
  cleanTelegramToken,
  getBotInfo,
  isTelegramError,
  isValidTelegramToken,
  pollForStart,
  telegramErrorMessage,
} from '../lib/telegram';
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  ExternalIcon,
  EyeIcon,
  EyeOffIcon,
  FeatherIcon,
  SendIcon,
  ShieldIcon,
  SparkleIcon,
  TypeIcon,
} from './Icons';

type SettingsSection = 'reading' | 'telegram';
type TelegramPhase = 'idle' | 'checking' | 'waiting' | 'error';

interface SettingsModalProps {
  initialSection: SettingsSection;
  settings: AppSettings;
  prefs: Prefs;
  onSettingsChange: (settings: AppSettings) => void;
  onPrefsChange: (prefs: Prefs) => void;
  onClose: () => void;
}

const THEMES: Array<{ id: ReaderTheme; label: string; hint: string; swatch: string; ink: string }> = [
  { id: 'paper', label: 'Paper', hint: 'Warm cream', swatch: '#fbf8f1', ink: '#1e2a24' },
  { id: 'sepia', label: 'Sepia', hint: 'Soft sand', swatch: '#f2e4cc', ink: '#40321f' },
  { id: 'night', label: 'Night', hint: 'Forest dark', swatch: '#16241e', ink: '#e9e2d3' },
];

function Switch({
  checked,
  onChange,
  label,
  describedBy,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  describedBy?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      className={`switch ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" />
    </button>
  );
}

function SectionCard({
  icon,
  tone = 'green',
  title,
  subtitle,
  children,
}: {
  icon: ReactNode;
  tone?: 'green' | 'blue' | 'gold';
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <span className={`settings-section-icon tone-${tone}`}>{icon}</span>
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export function SettingsModal({
  initialSection,
  settings,
  prefs,
  onSettingsChange,
  onPrefsChange,
  onClose,
}: SettingsModalProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const telegram = settings.telegram;
  const connected = Boolean(telegram.token && telegram.chatId !== null);

  const [tgPhase, setTgPhase] = useState<TelegramPhase>(() =>
    telegram.token && telegram.chatId === null ? 'waiting' : 'idle',
  );
  const [tgError, setTgError] = useState<string | null>(null);
  const [tokenDraft, setTokenDraft] = useState(() => (telegram.chatId === null ? telegram.token : ''));
  const [showToken, setShowToken] = useState(false);

  const tgAbortRef = useRef<AbortController | null>(null);
  const settingsRef = useRef(settings);
  const onSettingsChangeRef = useRef(onSettingsChange);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const tokenInputRef = useRef<HTMLInputElement>(null);

  settingsRef.current = settings;
  onSettingsChangeRef.current = onSettingsChange;

  function patchTelegram(link: TelegramLink) {
    onSettingsChangeRef.current({ ...settingsRef.current, telegram: link });
  }

  async function startWaiting(token: string, botUsername: string | null, botName: string | null) {
    tgAbortRef.current?.abort();
    const controller = new AbortController();
    tgAbortRef.current = controller;
    setTgError(null);
    setTgPhase('waiting');

    try {
      const chat = await pollForStart(token, { signal: controller.signal });
      if (controller.signal.aborted || tgAbortRef.current !== controller) return;
      tgAbortRef.current = null;
      patchTelegram({
        token,
        botUsername,
        botName,
        chatId: chat.chatId,
        chatName: chat.chatName,
        connectedAt: Date.now(),
      });
      setTgPhase('idle');
    } catch (error) {
      if (controller.signal.aborted || tgAbortRef.current !== controller) return;
      tgAbortRef.current = null;
      if (isTelegramError(error) && error.code === 'aborted') return;
      patchTelegram({ ...DEFAULT_TELEGRAM });
      setTgError(telegramErrorMessage(error));
      setTgPhase('error');
    }
  }

  // Resume a pending /start wait when the modal opens, and stop polling on unmount.
  useEffect(() => {
    const link = settingsRef.current.telegram;
    if (link.token && link.chatId === null) {
      setTokenDraft(link.token);
      void startWaiting(link.token, link.botUsername, link.botName);
    }
    const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 40);
    return () => {
      window.clearTimeout(focusTimer);
      tgAbortRef.current?.abort();
      tgAbortRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handleConnectTelegram = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = cleanTelegramToken(tokenDraft);
    if (!token) return;

    tgAbortRef.current?.abort();
    tgAbortRef.current = null;
    setTgError(null);

    if (!isValidTelegramToken(token)) {
      setTgError(
        'That doesn’t look like a bot token. It should look like 123456789:ABCdef… — copy the full token from @BotFather.',
      );
      setTgPhase('error');
      return;
    }

    const controller = new AbortController();
    tgAbortRef.current = controller;
    setTgPhase('checking');

    try {
      const bot = await getBotInfo(token, controller.signal);
      if (controller.signal.aborted || tgAbortRef.current !== controller) return;
      patchTelegram({
        token,
        botUsername: bot.username,
        botName: bot.name,
        chatId: null,
        chatName: null,
        connectedAt: null,
      });
      setTokenDraft(token);
      void startWaiting(token, bot.username, bot.name);
    } catch (error) {
      if (controller.signal.aborted || tgAbortRef.current !== controller) return;
      tgAbortRef.current = null;
      if (isTelegramError(error) && error.code === 'aborted') return;
      setTgError(telegramErrorMessage(error));
      setTgPhase('error');
    }
  };

  const handleCancelWaiting = () => {
    tgAbortRef.current?.abort();
    tgAbortRef.current = null;
    setTgPhase('idle');
    setTgError(null);
    patchTelegram({ ...DEFAULT_TELEGRAM });
    setTokenDraft('');
  };

  const handleDisconnect = () => {
    tgAbortRef.current?.abort();
    tgAbortRef.current = null;
    setTgPhase('idle');
    setTgError(null);
    setTokenDraft('');
    patchTelegram({ ...DEFAULT_TELEGRAM });
  };

  const tgChecking = tgPhase === 'checking';
  const tokenDraftClean = cleanTelegramToken(tokenDraft);
  const waiting = !connected && tgPhase === 'waiting';
  const autoSend = settings.autoSend;

  return (
    <div
      className="settings-overlay"
      data-settings-modal
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="settings-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="settings-head">
          <div>
            <span className="settings-eyebrow">Cedar Reader</span>
            <h2 id="settings-title">Settings</h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-button settings-close"
            onClick={onClose}
            aria-label="Close settings"
          >
            <CloseIcon size={20} />
          </button>
        </header>

        <div className="settings-tabs" role="tablist" aria-label="Settings sections">
          <button
            type="button"
            role="tab"
            aria-selected={section === 'reading'}
            className={`settings-tab ${section === 'reading' ? 'is-active' : ''}`}
            onClick={() => setSection('reading')}
          >
            <FeatherIcon size={16} /> Reading
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'telegram'}
            className={`settings-tab ${section === 'telegram' ? 'is-active' : ''}`}
            onClick={() => setSection('telegram')}
          >
            <SendIcon size={15} /> Telegram
            {connected && <span className="settings-tab-dot" aria-label="Connected" />}
          </button>
        </div>

        <div className="settings-body">
          {section === 'reading' && (
            <>
              <SectionCard
                icon={<FeatherIcon size={19} />}
                title="Page theme"
                subtitle="Pick the paper that feels best for long reading sessions."
              >
                <div className="theme-grid" role="radiogroup" aria-label="Page theme">
                  {THEMES.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      role="radio"
                      aria-checked={prefs.theme === theme.id}
                      className={`theme-option ${prefs.theme === theme.id ? 'is-active' : ''}`}
                      onClick={() => onPrefsChange({ ...prefs, theme: theme.id })}
                    >
                      <span
                        className="theme-swatch"
                        style={{ background: theme.swatch, color: theme.ink }}
                        aria-hidden="true"
                      >
                        <span className="theme-swatch-aa">Aa</span>
                        <span className="theme-swatch-line" />
                        <span className="theme-swatch-line short" />
                      </span>
                      <span className="theme-option-text">
                        <strong>{theme.label}</strong>
                        <small>{theme.hint}</small>
                      </span>
                      {prefs.theme === theme.id && (
                        <span className="theme-check" aria-hidden="true">
                          <CheckIcon size={13} />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </SectionCard>

              <SectionCard
                icon={<TypeIcon size={19} />}
                tone="gold"
                title="Text size"
                subtitle="Scales the English book text. Persian translations stay comfortably sized."
              >
                <div className="font-size-control">
                  <button
                    type="button"
                    className="font-step"
                    onClick={() => onPrefsChange({ ...prefs, fontSize: Math.max(16, prefs.fontSize - 1) })}
                    disabled={prefs.fontSize <= 16}
                    aria-label="Decrease text size"
                  >
                    A−
                  </button>
                  <div className="font-size-readout">
                    <strong>{prefs.fontSize}px</strong>
                    <span>body text</span>
                  </div>
                  <button
                    type="button"
                    className="font-step"
                    onClick={() => onPrefsChange({ ...prefs, fontSize: Math.min(28, prefs.fontSize + 1) })}
                    disabled={prefs.fontSize >= 28}
                    aria-label="Increase text size"
                  >
                    A+
                  </button>
                </div>
                <label className="font-slider-label" htmlFor="font-size-range">
                  <span>Smaller</span>
                  <input
                    id="font-size-range"
                    type="range"
                    min={16}
                    max={28}
                    step={1}
                    value={prefs.fontSize}
                    onChange={(event) => onPrefsChange({ ...prefs, fontSize: Number(event.target.value) })}
                  />
                  <span>Larger</span>
                </label>
                <div className={`settings-preview theme-preview-${prefs.theme}`} aria-hidden="true">
                  <p style={{ fontSize: `${Math.min(prefs.fontSize, 24)}px` }}>
                    The cedar rang softly in the evening wind.
                  </p>
                  <p className="settings-preview-fa" dir="rtl" lang="fa">
                    سرو در بادِ شب به نرمی زنگ می‌زد.
                  </p>
                </div>
              </SectionCard>

              <p className="settings-footnote">
                Reading preferences and your place in each book are saved privately in this browser.
              </p>
            </>
          )}

          {section === 'telegram' && (
            <>
              <SectionCard
                icon={<SparkleIcon size={19} />}
                title="Auto-send highlights"
                subtitle="Save every lookup without reaching for a button."
              >
                <div className="auto-send-row">
                  <div className="auto-send-text">
                    <strong id="auto-send-label">Send highlighted words automatically</strong>
                    <p id="auto-send-desc">
                      When on, every word you highlight is sent to your Telegram chat as soon as its lookup opens.
                      When off, use <em>Send to my Telegram</em> in the popup.
                    </p>
                  </div>
                  <Switch
                    checked={autoSend}
                    onChange={(next) => onSettingsChange({ ...settings, autoSend: next })}
                    label="Send highlighted words automatically"
                    describedBy="auto-send-desc"
                  />
                </div>
                <div className={`auto-send-status ${autoSend ? 'is-on' : ''}`} role="status">
                  {autoSend ? (
                    connected ? (
                      <>
                        <CheckIcon size={15} />
                        <span>
                          On — new highlights will arrive in{' '}
                          <strong>{telegram.chatName ?? 'your Telegram chat'}</strong>.
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertIcon size={15} />
                        <span>On — connect your bot below to start receiving highlights automatically.</span>
                      </>
                    )
                  ) : (
                    <>
                      <SendIcon size={14} />
                      <span>Off — press “Send to my Telegram” in any lookup popup.</span>
                    </>
                  )}
                </div>
              </SectionCard>

              <SectionCard
                icon={<SendIcon size={18} />}
                tone="blue"
                title="Telegram bot"
                subtitle="Lookups are sent straight from this browser to your own bot — no server in between."
              >
                {connected ? (
                  <div className="tg-connected">
                    <span className="tg-connected-icon" aria-hidden="true">
                      <CheckIcon size={18} />
                    </span>
                    <div className="tg-connected-text">
                      <strong>
                        {telegram.chatName ? `Connected to ${telegram.chatName}` : 'Telegram is connected'}
                      </strong>
                      <span>
                        {telegram.botUsername
                          ? `Messages arrive through @${telegram.botUsername}`
                          : telegram.botName
                            ? `Messages arrive through ${telegram.botName}`
                            : 'Your bot is linked to this browser.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="button-secondary settings-small-button"
                      onClick={handleDisconnect}
                    >
                      Disconnect
                    </button>
                  </div>
                ) : waiting ? (
                  <div className="tg-waiting" role="status" aria-live="polite">
                    <div className="tg-bot">
                      <span className="tg-bot-avatar" aria-hidden="true">
                        {telegram.botName ? telegram.botName.slice(0, 1).toUpperCase() : 'B'}
                      </span>
                      <div className="tg-bot-text">
                        <strong>{telegram.botName ?? 'Your Telegram bot'}</strong>
                        <span>{telegram.botUsername ? `@${telegram.botUsername}` : 'Bot verified'}</span>
                      </div>
                    </div>

                    <p className="tg-wait-line">
                      <span className="mini-spinner is-dark" aria-hidden="true" />
                      <span>
                        Waiting for you to send <code>/start</code> to the bot…
                      </span>
                    </p>

                    <ol className="tg-steps">
                      <li>
                        Open the bot’s chat in Telegram
                        {telegram.botUsername ? (
                          <>
                            {' '}
                            with the button below, or search for <strong>@{telegram.botUsername}</strong>
                          </>
                        ) : null}
                        .
                      </li>
                      <li>
                        Press <strong>Start</strong> (or send <code>/start</code>).
                      </li>
                      <li>Cedar Reader links your chat automatically as soon as Telegram delivers it.</li>
                    </ol>

                    <div className="tg-actions">
                      {telegram.botUsername && (
                        <a
                          className="button-primary tg-open-link"
                          href={`https://t.me/${telegram.botUsername}`}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          <SendIcon size={16} />
                          Open @{telegram.botUsername}
                        </a>
                      )}
                      <button type="button" className="button-secondary" onClick={handleCancelWaiting}>
                        Cancel
                      </button>
                    </div>

                    <p className="settings-hint">
                      You can close Settings while waiting — Cedar Reader picks up where it left off when you come
                      back.
                    </p>
                  </div>
                ) : (
                  <form className="settings-form" onSubmit={handleConnectTelegram} noValidate>
                    <label className="settings-label" htmlFor="telegram-token">
                      Bot token
                    </label>
                    <div className="settings-field-row">
                      <div className="secret-input">
                        <span className="secret-input-icon" aria-hidden="true">
                          <SendIcon size={16} />
                        </span>
                        <input
                          ref={tokenInputRef}
                          id="telegram-token"
                          type={showToken ? 'text' : 'password'}
                          value={tokenDraft}
                          onChange={(event) => {
                            setTokenDraft(event.target.value);
                            if (tgPhase === 'error') {
                              setTgPhase('idle');
                              setTgError(null);
                            }
                          }}
                          placeholder="123456789:ABCdef…"
                          autoComplete="off"
                          autoCapitalize="off"
                          autoCorrect="off"
                          spellCheck={false}
                          dir="ltr"
                          disabled={tgChecking}
                        />
                        <button
                          type="button"
                          className="secret-toggle"
                          onClick={() => setShowToken((value) => !value)}
                          aria-label={showToken ? 'Hide bot token' : 'Show bot token'}
                          title={showToken ? 'Hide token' : 'Show token'}
                        >
                          {showToken ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
                        </button>
                      </div>
                      <button
                        type="submit"
                        className="button-primary settings-save"
                        disabled={!tokenDraftClean || tgChecking}
                      >
                        {tgChecking ? (
                          <>
                            <span className="mini-spinner" aria-hidden="true" />
                            Checking…
                          </>
                        ) : (
                          'Connect'
                        )}
                      </button>
                    </div>

                    {tgError && (
                      <div className="settings-status is-error" role="alert">
                        <span className="settings-status-icon" aria-hidden="true">
                          <AlertIcon size={15} />
                        </span>
                        <p>{tgError}</p>
                      </div>
                    )}

                    <ol className="tg-steps">
                      <li>
                        Open{' '}
                        <a href="https://t.me/BotFather" target="_blank" rel="noreferrer noopener">
                          @BotFather <ExternalIcon size={11} />
                        </a>{' '}
                        in Telegram and send <code>/newbot</code>.
                      </li>
                      <li>
                        Follow the prompts, then copy the token it gives you (it looks like{' '}
                        <code>123456789:ABCdef…</code>).
                      </li>
                      <li>
                        Paste it above and press <strong>Connect</strong>, then send <code>/start</code> to your new
                        bot so Cedar Reader can learn your chat.
                      </li>
                    </ol>
                  </form>
                )}
              </SectionCard>

              <div className="settings-privacy">
                <ShieldIcon size={16} />
                <p>
                  Your bot token and chat id stay in this browser’s local storage and are sent only to{' '}
                  <code>api.telegram.org</code>. This is a static site, so there is no account and no server storing
                  them. Use <strong>Disconnect</strong> to remove them at any time.
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
