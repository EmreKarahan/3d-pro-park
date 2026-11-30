import { onLanguageChange, t } from '../i18n';
import { WELCOME_STYLE_ID, WELCOME_STYLES } from './welcomeStyles';

/**
 * Welcome (home) screen.
 *
 * A full-screen, CSS-only title screen shown before the level select. It owns
 * no game state: the shell decides what "Play" and "Settings" do, and the game
 * loop stays stopped while this screen is visible (no physics, no audio).
 *
 * The backdrop is pure CSS (gradient + slowly rotating aurora + a perspective
 * road with drifting grid lines), so it costs no WebGL context and no RAF
 * loop of its own. `prefers-reduced-motion` turns the animations off.
 */

export interface WelcomeScreenOptions {
  /** Element the screen mounts into (`#ui-root`). */
  root: HTMLElement;
  onPlay(): void;
  onSettings(): void;
  /**
   * Exit requested and CONFIRMED. Returns true when the app actually closed
   * (native) so the screen does not need to fall back to the thanks view.
   */
  onExit(): Promise<boolean>;
  /** True when the runtime is a native Capacitor shell (changes exit copy). */
  isNativeRuntime?(): boolean;
}

export class WelcomeScreen {
  private readonly root: HTMLElement;
  private readonly options: WelcomeScreenOptions;
  private screen: HTMLElement | null = null;
  private playButton: HTMLButtonElement | null = null;
  private settingsButton: HTMLButtonElement | null = null;
  private messageEl: HTMLElement | null = null;
  private subtitleEl: HTMLElement | null = null;
  private eyebrowEl: HTMLElement | null = null;
  private exitButton: HTMLButtonElement | null = null;
  private confirmModal: HTMLElement | null = null;
  private confirmTitleEl: HTMLElement | null = null;
  private confirmTextEl: HTMLElement | null = null;
  private confirmCancelBtn: HTMLButtonElement | null = null;
  private confirmOkBtn: HTMLButtonElement | null = null;
  private thanksModal: HTMLElement | null = null;
  private thanksTitleEl: HTMLElement | null = null;
  private thanksTextEl: HTMLElement | null = null;
  private thanksAgainBtn: HTMLButtonElement | null = null;
  private busy = false;
  private visible = false;
  private readonly offLanguageChange: () => void;

  constructor(options: WelcomeScreenOptions) {
    this.options = options;
    this.root = options.root;
    injectStyles();
    this.mount();
    this.offLanguageChange = onLanguageChange(() => this.renderLabels());
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Shows the screen (covers everything, traps pointer events). */
  show(): void {
    this.mount();
    if (!this.screen) return;
    this.visible = true;
    this.screen.hidden = false;
    this.renderLabels();
    // Focus the primary action so keyboard/switch users land on Play.
    this.playButton?.focus({ preventScroll: true });
  }

  /** Hides the screen. */
  hide(): void {
    this.visible = false;
    if (this.confirmModal) this.confirmModal.hidden = true;
    if (this.thanksModal) this.thanksModal.hidden = true;
    if (this.screen) this.screen.hidden = true;
  }

  /** Disables Play while the shell preloads, with a translated label. */
  setBusy(busy: boolean): void {
    this.busy = busy;
    if (!this.playButton) return;
    this.playButton.setAttribute('aria-busy', busy ? 'true' : 'false');
    this.playButton.disabled = busy;
    this.playButton.textContent = busy ? t('welcome.loading') : t('welcome.play');
  }

  dispose(): void {
    this.offLanguageChange();
    this.screen?.remove();
    this.screen = null;
    this.playButton = null;
    this.settingsButton = null;
    this.messageEl = null;
    this.subtitleEl = null;
    this.eyebrowEl = null;
    this.exitButton = null;
    this.confirmModal = null;
    this.confirmTitleEl = null;
    this.confirmTextEl = null;
    this.confirmCancelBtn = null;
    this.confirmOkBtn = null;
    this.thanksModal = null;
    this.thanksTitleEl = null;
    this.thanksTextEl = null;
    this.thanksAgainBtn = null;
  }

  // --- internals -----------------------------------------------------------

  private mount(): void {
    if (this.screen) return;

    const screen = document.createElement('section');
    screen.id = 'park-welcome';
    screen.className = 'park-welcome';
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.hidden = true;

    // --- backdrop (decorative) ---------------------------------------------
    const bg = document.createElement('div');
    bg.className = 'park-welcome__bg';
    bg.setAttribute('aria-hidden', 'true');
    const aurora = document.createElement('div');
    aurora.className = 'park-welcome__aurora';
    const ring = document.createElement('div');
    ring.className = 'park-welcome__ring';
    const road = document.createElement('div');
    road.className = 'park-welcome__road';
    const horizon = document.createElement('div');
    horizon.className = 'park-welcome__horizon';
    bg.append(aurora, ring, road, horizon);

    // --- logo + copy -------------------------------------------------------
    // Inline SVG mark: crisp at every size, no external asset, no license risk.
    const mark = document.createElement('div');
    mark.className = 'park-welcome__mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.innerHTML = `
      <svg viewBox="0 0 64 64" width="100%" height="100%" role="presentation">
        <defs>
          <linearGradient id="park-welcome-mark-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#ff9a5c" />
            <stop offset="1" stop-color="#d94c13" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="64" height="64" rx="15" fill="url(#park-welcome-mark-bg)" />
        <path d="M32 12 L50 22 V42 L32 52 L14 42 V22 Z" fill="none"
              stroke="rgba(255,255,255,0.55)" stroke-width="2" stroke-linejoin="round" />
        <path d="M23 26h9a7 7 0 0 1 0 14h-4v8h-5z" fill="#ffffff"
              stroke="none" />
        <circle cx="32" cy="33" r="2.4" fill="#d94c13" />
      </svg>
    `;

    const eyebrow = document.createElement('p');
    eyebrow.className = 'park-welcome__eyebrow';

    const logo = document.createElement('h1');
    logo.className = 'park-welcome__logo';
    // Wordmark is a brand name (not translated); the accent part is styled.
    logo.append(document.createTextNode(t('welcome.wordmarkLead')));
    const accent = document.createElement('em');
    accent.textContent = t('welcome.wordmarkAccent');
    logo.append(accent, document.createTextNode(t('welcome.wordmarkTail')));

    const message = document.createElement('p');
    message.className = 'park-welcome__message';
    message.setAttribute('aria-live', 'polite');

    const subtitle = document.createElement('p');
    subtitle.className = 'park-welcome__subtitle';

    // --- actions -----------------------------------------------------------
    const actions = document.createElement('div');
    actions.className = 'park-welcome__actions';

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'park-welcome__play';
    play.dataset['welcomeAction'] = 'play';
    play.addEventListener('click', () => {
      if (this.busy) return;
      this.options.onPlay();
    });

    const settings = document.createElement('button');
    settings.type = 'button';
    settings.className = 'park-welcome__settings';
    settings.dataset['welcomeAction'] = 'settings';
    settings.addEventListener('click', () => this.options.onSettings());

    actions.append(play, settings);

    // --- exit (bottom right) ----------------------------------------------
    const exit = document.createElement('button');
    exit.type = 'button';
    exit.className = 'park-welcome__exit';
    exit.dataset['welcomeAction'] = 'exit';
    exit.innerHTML = `<span aria-hidden="true">⏻</span>`;
    const exitLabel = document.createElement('span');
    exitLabel.className = 'park-welcome__exit-label';
    exit.appendChild(exitLabel);
    exit.addEventListener('click', () => this.openConfirm());

    // --- exit confirmation modal ------------------------------------------
    const confirm = document.createElement('div');
    confirm.className = 'park-welcome__modal';
    confirm.hidden = true;
    confirm.setAttribute('role', 'alertdialog');
    confirm.setAttribute('aria-modal', 'true');
    const confirmCard = document.createElement('div');
    confirmCard.className = 'park-welcome__card';
    const confirmTitle = document.createElement('h2');
    confirmTitle.className = 'park-welcome__card-title';
    const confirmText = document.createElement('p');
    confirmText.className = 'park-welcome__card-text';
    const confirmActions = document.createElement('div');
    confirmActions.className = 'park-welcome__card-actions';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'park-welcome__btn';
    cancelBtn.dataset['welcomeAction'] = 'exit-cancel';
    cancelBtn.addEventListener('click', () => this.closeConfirm());
    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'park-welcome__btn park-welcome__btn--danger';
    okBtn.dataset['welcomeAction'] = 'exit-confirm';
    okBtn.addEventListener('click', () => {
      void this.confirmExit();
    });
    confirmActions.append(cancelBtn, okBtn);
    confirmCard.append(confirmTitle, confirmText, confirmActions);
    confirm.appendChild(confirmCard);

    // --- thanks modal (web: the tab cannot be closed by script) -----------
    const thanks = document.createElement('div');
    thanks.className = 'park-welcome__modal';
    thanks.hidden = true;
    thanks.setAttribute('role', 'dialog');
    thanks.setAttribute('aria-modal', 'true');
    const thanksCard = document.createElement('div');
    thanksCard.className = 'park-welcome__card';
    const thanksTitle = document.createElement('h2');
    thanksTitle.className = 'park-welcome__card-title';
    const thanksText = document.createElement('p');
    thanksText.className = 'park-welcome__card-text';
    const thanksActions = document.createElement('div');
    thanksActions.className = 'park-welcome__card-actions';
    const againBtn = document.createElement('button');
    againBtn.type = 'button';
    againBtn.className = 'park-welcome__btn park-welcome__btn--primary';
    againBtn.dataset['welcomeAction'] = 'play-again';
    againBtn.addEventListener('click', () => this.closeThanks());
    thanksActions.appendChild(againBtn);
    thanksCard.append(thanksTitle, thanksText, thanksActions);
    thanks.appendChild(thanksCard);

    screen.append(bg, mark, eyebrow, logo, message, subtitle, actions, exit, confirm, thanks);
    this.root.appendChild(screen);

    this.screen = screen;
    this.playButton = play;
    this.settingsButton = settings;
    this.messageEl = message;
    this.subtitleEl = subtitle;
    this.eyebrowEl = eyebrow;
    this.exitButton = exit;
    this.confirmModal = confirm;
    this.confirmTitleEl = confirmTitle;
    this.confirmTextEl = confirmText;
    this.confirmCancelBtn = cancelBtn;
    this.confirmOkBtn = okBtn;
    this.thanksModal = thanks;
    this.thanksTitleEl = thanksTitle;
    this.thanksTextEl = thanksText;
    this.thanksAgainBtn = againBtn;
    this.renderLabels();
  }

  /** Opens the "do you really want to quit?" step (always required). */
  openConfirm(): void {
    if (!this.confirmModal) return;
    this.thanksModal && (this.thanksModal.hidden = true);
    this.confirmModal.hidden = false;
    this.confirmCancelBtn?.focus({ preventScroll: true });
  }

  closeConfirm(): void {
    if (this.confirmModal) this.confirmModal.hidden = true;
    this.exitButton?.focus({ preventScroll: true });
  }

  /** Confirmed exit: native closes; web falls back to the thanks screen. */
  private async confirmExit(): Promise<void> {
    if (this.confirmModal) this.confirmModal.hidden = true;
    let closed = false;
    try {
      closed = await this.options.onExit();
    } catch {
      closed = false;
    }
    if (closed) return;

    // Web: `window.close()` is ignored for tabs the script did not open, so
    // show a proper goodbye instead of pretending to quit.
    if (this.thanksModal) {
      this.thanksModal.hidden = false;
      this.thanksAgainBtn?.focus({ preventScroll: true });
    }
  }

  /** "Play again" from the thanks view: back to the home screen. */
  closeThanks(): void {
    if (this.thanksModal) this.thanksModal.hidden = true;
  }
  /** True while a modal step of the exit flow is visible. */
  get hasOpenModal(): boolean {
    return !!(this.confirmModal && !this.confirmModal.hidden) ||
      !!(this.thanksModal && !this.thanksModal.hidden);
  }

  /** Applies the current language to every copy element. */
  private renderLabels(): void {
    if (this.eyebrowEl) this.eyebrowEl.textContent = t('welcome.eyebrow');
    if (this.messageEl) this.messageEl.textContent = t('welcome.message');
    if (this.subtitleEl) this.subtitleEl.textContent = t('welcome.subtitle');
    if (this.settingsButton) {
      this.settingsButton.textContent = t('welcome.settings');
    }
    if (this.playButton) {
      this.playButton.textContent = this.busy ? t('welcome.loading') : t('welcome.play');
      this.playButton.setAttribute('aria-label', t('welcome.playAria'));
    }
    if (this.exitButton) {
      this.exitButton.setAttribute('aria-label', t('welcome.exitAria'));
      this.exitButton.title = t('welcome.exitAria');
      const label = this.exitButton.querySelector<HTMLElement>('.park-welcome__exit-label');
      if (label) label.textContent = t('welcome.exit');
    }
    if (this.confirmTitleEl) this.confirmTitleEl.textContent = t('welcome.exitTitle');
    if (this.confirmTextEl) this.confirmTextEl.textContent = t('welcome.exitText');
    if (this.confirmCancelBtn) this.confirmCancelBtn.textContent = t('welcome.exitCancel');
    if (this.confirmOkBtn) this.confirmOkBtn.textContent = t('welcome.exitConfirm');
    if (this.thanksTitleEl) this.thanksTitleEl.textContent = t('welcome.thanksTitle');
    if (this.thanksTextEl) this.thanksTextEl.textContent = t('welcome.thanksText');
    if (this.thanksAgainBtn) this.thanksAgainBtn.textContent = t('welcome.playAgain');
    if (this.screen) this.screen.setAttribute('aria-label', t('welcome.title'));
  }
}

function injectStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(WELCOME_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = WELCOME_STYLE_ID;
  style.textContent = WELCOME_STYLES;
  document.head.appendChild(style);
}
