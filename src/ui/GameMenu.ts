import type { GameSettings } from '../settings/types';
import type { SettingsManager } from '../settings/SettingsManager';
import type { VehicleDef } from '../content/cars/types';
import type { LevelRecord, LocalProgressService } from '../progression/LocalProgressService';
import { GarageScreen } from '../garage/GarageScreen';
import { vehicleRegistry } from '../garage/VehicleRegistry';
import { onLanguageChange, getLanguage, LANGUAGE_INFO, setLanguage, t } from '../i18n';
import { MENU_STYLE_ID, MENU_STYLES } from './menuStyles';

/**
 * Game shell UI: HUD + menu with level select, garage and settings.
 *
 * Plain DOM (no framework). All data comes in through `GameMenuOptions`, so the
 * menu never touches the engine, storage or Three.js directly.
 */

export type MenuTab = 'levels' | 'garage' | 'settings';

export interface GameMenuActions {
  /** Start (or resume) the given level. */
  onPlay(levelId: string): void;
  /** Player picked a different car (and optionally a paint). */
  onVehicleSelect(vehicleId: string, color?: string): Promise<void> | void;
  /** A settings value changed (already persisted by the manager). */
  onSettingsChange(settings: Readonly<GameSettings>): void;
  /** Menu opened/closed (used to pause/resume the loop). */
  onVisibilityChange(open: boolean): void;
  /** "Home" requested from the level select (back to the welcome screen). */
  onHome?(): void;
  /** Current custom paint for the selected car (null = model default). */
  getVehicleColor?(): string | null;
}

export interface GameMenuOptions {
  /** Element the HUD + menu mount into (`#ui-root`). */
  root: HTMLElement;
  progress: LocalProgressService;
  settings: SettingsManager;
  vehicles: readonly VehicleDef[];
  /** Current vehicle id (engine's selection). */
  currentVehicleId: string;
  /** Levels the player may drive (defaults to the 50-level progression). */
  levels?: LevelRecord[];
  actions: GameMenuActions;
  /**
   * True while the welcome/home screen is up. Keyboard shortcuts (Esc, M) must
   * not open the menu over it: the home screen is the root of the flow.
   */
  isHomeVisible?(): boolean;
}

const STAR_ON = '★';
const STAR_OFF = '☆';

function starsText(stars: number): string {
  return `${STAR_ON.repeat(Math.max(0, Math.min(3, stars)))}${STAR_OFF.repeat(Math.max(0, 3 - Math.min(3, stars)))}`;
}

function injectStyles(): void {
  if (document.getElementById(MENU_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = MENU_STYLE_ID;
  style.textContent = MENU_STYLES;
  document.head.appendChild(style);
}

export class GameMenu {
  private readonly options: GameMenuOptions;
  private readonly hud: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly hudLevelEl: HTMLElement;
  private readonly hudStarsEl: HTMLElement;
  private readonly menuButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly homeButton: HTMLButtonElement;
  private readonly offLanguageChange: () => void;

  private tab: MenuTab = 'levels';
  /** Tab whose body is currently rendered (used to reset the scroll on switch). */
  private renderedTab: MenuTab | null = null;
  private open_ = false;
  private currentLevelId: string;
  private garage: GarageScreen | null = null;

  constructor(options: GameMenuOptions) {
    this.options = options;
    this.currentLevelId = options.progress.levels()[0]?.levelId ?? 'level_001';

    injectStyles();

    // --- HUD ---------------------------------------------------------------
    this.hud = document.createElement('div');
    this.hud.className = 'park-hud';

    this.hudLevelEl = document.createElement('div');
    this.hudLevelEl.className = 'park-hud__pill';

    this.hudStarsEl = document.createElement('div');
    this.hudStarsEl.className = 'park-hud__pill park-hud__stars';

    const menuButton = document.createElement('button');
    menuButton.type = 'button';
    menuButton.className = 'park-hud__pill park-hud__pill--button';
    menuButton.textContent = t('hud.menu');
    menuButton.addEventListener('click', () => this.open());
    this.menuButton = menuButton;

    const left = document.createElement('div');
    left.className = 'park-hud__group';
    this.hudLevelEl.classList.add('park-hud__pill--level');
    this.hudStarsEl.classList.add('park-hud__pill--stars');
    left.appendChild(this.hudLevelEl);
    left.appendChild(this.hudStarsEl);

    this.hud.appendChild(left);
    this.hud.appendChild(menuButton);
    options.root.appendChild(this.hud);

    // --- menu shell --------------------------------------------------------
    this.menu = document.createElement('div');
    this.menu.className = 'park-menu';
    this.menu.hidden = true;

    this.panel = document.createElement('div');
    this.panel.className = 'park-menu__panel';

    const head = document.createElement('div');
    head.className = 'park-menu__head';

    this.titleEl = document.createElement('h2');
    this.titleEl.className = 'park-menu__title';
    this.titleEl.textContent = t('menu.title');

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'park-menu__close';
    close.setAttribute('aria-label', t('menu.closeAria'));
    close.textContent = '✕';
    close.addEventListener('click', () => this.close());
    this.closeButton = close;

    // "Home" (back to the welcome screen) — level select reached from the
    // in-game menu otherwise has no way back to the title screen.
    const home = document.createElement('button');
    home.type = 'button';
    home.className = 'park-menu__home';
    home.setAttribute('aria-label', t('menu.homeAria'));
    home.title = t('menu.homeAria');
    home.textContent = t('menu.home');
    home.addEventListener('click', () => this.options.actions.onHome?.());
    this.homeButton = home;

    const headActions = document.createElement('div');
    headActions.className = 'park-menu__head-actions';
    headActions.append(home, close);

    head.appendChild(this.titleEl);
    head.appendChild(headActions);

    this.tabsEl = document.createElement('div');
    this.tabsEl.className = 'park-menu__tabs';
    this.tabsEl.setAttribute('role', 'tablist');

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'park-menu__body';

    this.panel.appendChild(head);
    this.panel.appendChild(this.tabsEl);
    this.panel.appendChild(this.bodyEl);
    this.menu.appendChild(this.panel);
    options.root.appendChild(this.menu);

    // Tapping the dimmed area closes the menu (but not the panel itself).
    this.menu.addEventListener('pointerdown', (event) => {
      if (event.target === this.menu) this.close();
    });

    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if (this.open_) this.close();
        else if (!this.options.isHomeVisible?.()) this.open();
        return;
      }
      if (event.key === 'm' || event.key === 'M') {
        // `M` is a desktop convenience while driving; never over the home page.
        if (!this.open_ && event.target === document.body && !this.options.isHomeVisible?.()) {
          this.open();
        }
      }
    });

    this.renderTabs();
    this.renderBody();
    this.updateHud();

    // Repaint everything when the language changes (open modal included).
    this.offLanguageChange = onLanguageChange(() => {
      this.menuButton.textContent = t('hud.menu');
      this.closeButton.setAttribute('aria-label', t('menu.closeAria'));
      this.homeButton.textContent = t('menu.home');
      this.homeButton.setAttribute('aria-label', t('menu.homeAria'));
      this.homeButton.title = t('menu.homeAria');
      this.titleEl.textContent = t('menu.title');
      this.renderTabs();
      this.renderBody();
      this.updateHud();
    });
  }

  get isOpen(): boolean {
    return this.open_;
  }

  /** Opens the menu (pauses gameplay via the callback). */
  open(tab: MenuTab = this.tab): void {
    this.tab = tab;
    if (!this.open_) {
      this.open_ = true;
      this.menu.hidden = false;
      this.options.actions.onVisibilityChange(true);
    }
    this.renderTabs();
    this.renderBody();
  }

  /** Closes the menu (resumes gameplay via the callback). */
  close(): void {
    if (!this.open_) return;
    this.open_ = false;
    this.menu.hidden = true;
    // Stop the garage preview loop while playing.
    this.garage?.hide();
    this.options.actions.onVisibilityChange(false);
  }

  /** Call after a level loads/completes so the HUD stays in sync. */
  setCurrentLevel(levelId: string): void {
    this.currentLevelId = levelId;
    this.renderBody();
    this.updateHud();
  }

  /** Call after the vehicle changes (garage). */
  setCurrentVehicle(_vehicleId: string): void {
    if (this.open_) this.renderBody();
  }

  /** Re-reads settings/progress and repaints the visible tab. */
  refresh(): void {
    this.updateHud();
    if (this.open_) this.renderBody();
  }

  // --- rendering -----------------------------------------------------------

  private updateHud(): void {
    const levels = this.options.levels ?? this.options.progress.levels();
    const current = levels.find((level) => level.levelId === this.currentLevelId);
    const index = current?.index ?? 1;
    const name = current?.name ? ` · ${current.name}` : '';
    this.hudLevelEl.textContent = t('hud.title', { n: index, total: levels.length, name });
    this.hudStarsEl.textContent = `${STAR_ON} ${this.options.progress.totalStars}`;
  }

  private renderTabs(): void {
    this.tabsEl.textContent = '';
    const tabs: Array<{ id: MenuTab; label: string }> = [
      { id: 'levels', label: t('menu.tabs.levels') },
      { id: 'garage', label: t('menu.tabs.garage') },
      { id: 'settings', label: t('menu.tabs.settings') },
    ];

    for (const entry of tabs) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'park-tab';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', entry.id === this.tab ? 'true' : 'false');
      button.textContent = entry.label;
      button.addEventListener('click', () => {
        this.tab = entry.id;
        this.renderTabs();
        this.renderBody();
      });
      this.tabsEl.appendChild(button);
    }
  }

  private renderBody(): void {
    // The garage preview owns a WebGL canvas + RAF loop: stop it when another
    // tab (or the whole menu) is shown so idle frames cost nothing.
    if (this.tab !== 'garage' || !this.open_) this.garage?.hide();
    const tabChanged = this.renderedTab !== this.tab;
    this.renderedTab = this.tab;
    this.bodyEl.textContent = '';
    // Garage fills the viewport area (preview grows, action bar pinned); other
    // tabs scroll normally.
    this.bodyEl.classList.toggle('park-menu__body--fill', this.tab === 'garage');
    this.titleEl.textContent = t(`menu.headings.${this.tab}`);

    if (this.tab === 'levels') this.renderLevels();
    else if (this.tab === 'garage') this.renderGarage();
    else this.renderSettings();

    // Task 2: switching tabs must always start the new tab at the top. (A
    // repaint of the SAME tab - level completed, settings changed - keeps the
    // player's scroll position instead.)
    if (tabChanged) this.bodyEl.scrollTop = 0;
  }

  private renderLevels(): void {
    const levels = this.options.levels ?? this.options.progress.levels();
    const grid = document.createElement('div');
    grid.className = 'park-levels';

    for (const level of levels) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'park-level';
      button.disabled = !level.unlocked;
      if (level.levelId === this.currentLevelId) button.dataset['current'] = 'true';

      const num = document.createElement('span');
      num.className = 'park-level__num';
      num.textContent = String(level.index);
      button.appendChild(num);

      const stars = document.createElement('span');
      stars.className = `park-level__stars${level.stars > 0 ? '' : ' park-level__stars--empty'}`;
      stars.textContent = level.unlocked ? starsText(level.stars) : '';
      button.appendChild(stars);

      if (level.unlocked && level.name) {
        const name = document.createElement('span');
        name.className = 'park-level__name';
        name.textContent = level.name;
        name.style.cssText =
          'font-size:12px;font-weight:600;opacity:0.75;max-width:100%;overflow:hidden;' +
          'text-overflow:ellipsis;white-space:nowrap;';
        button.appendChild(name);
      }

      if (!level.unlocked) {
        const lock = document.createElement('span');
        lock.className = 'park-level__lock';
        lock.textContent = '🔒';
        button.appendChild(lock);
      }

      button.addEventListener('click', () => {
        this.currentLevelId = level.levelId;
        this.options.actions.onPlay(level.levelId);
        this.close();
      });

      grid.appendChild(button);
    }

    this.bodyEl.appendChild(grid);

    const hint = document.createElement('p');
    hint.className = 'park-hint';
    hint.textContent = t('levels.hint');
    this.bodyEl.appendChild(hint);
  }

  private renderGarage(): void {
    const host = document.createElement('div');
    host.className = 'garage-host';
    this.bodyEl.appendChild(host);
    if (!this.garage) {
      this.garage = new GarageScreen({
        container: host,
        registry: vehicleRegistry,
        onSelect: (vehicle, color) => {
          this.options.actions.onVehicleSelect(vehicle.id, color);
        },
      });
    } else {
      this.garage.attachTo(host);
    }
    this.garage.show();

    const hint = document.createElement('p');
    hint.className = 'park-hint';
    hint.textContent = t('garage.hint');
    this.bodyEl.appendChild(hint);
  }

  private renderSettings(): void {
    const settings = this.options.settings.value as Readonly<GameSettings>;
    const list = document.createElement('div');
    list.className = 'park-settings';

    // Language picker first: it must be reachable on a 360px-tall landscape
    // phone without scrolling, and it is the setting players look for most.
    list.appendChild(this.languageRow());

    list.appendChild(
      this.settingRow(t('settings.muted'), t('settings.mutedHint'), settings.sound.muted, (next) =>
        this.applySetting('sound.muted', next),
      ),
    );

    list.appendChild(
      this.sliderRow(
        t('settings.volume'),
        t('settings.volumeHint'),
        settings.sound.masterVolume,
        (next) => this.applySetting('sound.masterVolume', next),
      ),
    );

    list.appendChild(
      this.settingRow(
        t('settings.quality'),
        t('settings.qualityHint'),
        settings.graphics.quality === 'high',
        (next) => this.applySetting('graphics.quality', next ? 'high' : 'medium'),
      ),
    );

    list.appendChild(
      this.settingRow(
        t('settings.shadows'),
        t('settings.shadowsHint'),
        settings.graphics.shadows,
        (next) => this.applySetting('graphics.shadows', next),
      ),
    );

    list.appendChild(
      this.settingRow(
        t('settings.fog'),
        t('settings.fogHint'),
        settings.graphics.fog,
        (next) => this.applySetting('graphics.fog', next),
      ),
    );

    list.appendChild(
      this.settingRow(
        t('settings.reducedMotion'),
        t('settings.reducedMotionHint'),
        settings.accessibility.reducedMotion,
        (next) => this.applySetting('accessibility.reducedMotion', next),
      ),
    );

    list.appendChild(
      this.settingRow(
        t('settings.highContrast'),
        t('settings.highContrastHint'),
        settings.accessibility.highContrast,
        (next) => this.applySetting('accessibility.highContrast', next),
      ),
    );

    list.appendChild(
      this.settingRow(
        t('settings.vibration'),
        t('settings.vibrationHint'),
        settings.controls.vibration,
        (next) => this.applySetting('controls.vibration', next),
      ),
    );

    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'park-reset';
    reset.textContent = t('settings.reset');
    reset.addEventListener('click', () => {
      void this.options.settings.reset().then((next) => {
        this.options.actions.onSettingsChange(next);
        this.renderBody();
      });
    });
    // Task 3: pinned to the bottom of the scroll area so the reset action is
    // always one tap away, even on 360px-tall screens.
    const resetBar = document.createElement('div');
    resetBar.className = 'park-settings__bar';
    resetBar.appendChild(reset);
    list.appendChild(resetBar);

    this.bodyEl.appendChild(list);

    const hint = document.createElement('p');
    hint.className = 'park-hint';
    hint.textContent = t('settings.offline');
    this.bodyEl.appendChild(hint);
  }

  /**
   * "Language / Dil" row: one button per supported language, labelled in that
   * language. Selecting one applies it instantly (the language-change
   * subscription repaints every open screen) and persists it.
   */
  private languageRow(): HTMLElement {
    const row = document.createElement('div');
    row.className = 'park-setting park-setting--lang';

    const text = document.createElement('div');
    const labelEl = document.createElement('div');
    labelEl.className = 'park-setting__label';
    labelEl.textContent = t('settings.language');
    const hintEl = document.createElement('div');
    hintEl.className = 'park-setting__hint';
    hintEl.textContent = t('settings.languageHint');
    text.appendChild(labelEl);
    text.appendChild(hintEl);

    const group = document.createElement('div');
    group.className = 'park-langs';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('settings.language'));
    const current = getLanguage();
    for (const info of LANGUAGE_INFO) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'park-lang';
      button.dataset['lang'] = info.code;
      button.setAttribute('aria-pressed', info.code === current ? 'true' : 'false');
      button.textContent = info.label;
      button.addEventListener('click', () => {
        setLanguage(info.code);
        // Re-render happens through the language subscription; this keeps the
        // pressed state correct even if the language is already active.
        for (const node of group.querySelectorAll<HTMLElement>('.park-lang')) {
          node.setAttribute('aria-pressed', node.dataset['lang'] === info.code ? 'true' : 'false');
        }
      });
      group.appendChild(button);
    }

    row.appendChild(text);
    row.appendChild(group);
    return row;
  }

  private settingRow(
    label: string,
    hint: string,
    value: boolean,
    onChange: (next: boolean) => void,
  ): HTMLElement {
    const row = document.createElement('div');
    row.className = 'park-setting';

    const text = document.createElement('div');
    const labelEl = document.createElement('div');
    labelEl.className = 'park-setting__label';
    labelEl.textContent = label;
    const hintEl = document.createElement('div');
    hintEl.className = 'park-setting__hint';
    hintEl.textContent = hint;
    text.appendChild(labelEl);
    text.appendChild(hintEl);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'park-toggle';
    toggle.setAttribute('aria-pressed', value ? 'true' : 'false');
    toggle.textContent = value ? t('common.on') : t('common.off');
    toggle.addEventListener('click', () => {
      const next = toggle.getAttribute('aria-pressed') !== 'true';
      toggle.setAttribute('aria-pressed', next ? 'true' : 'false');
      toggle.textContent = next ? t('common.on') : t('common.off');
      onChange(next);
    });

    row.appendChild(text);
    row.appendChild(toggle);
    return row;
  }

  /** Label + range input row (volume). */
  private sliderRow(
    label: string,
    hint: string,
    value: number,
    onChange: (next: number) => void,
  ): HTMLElement {
    const row = document.createElement('div');
    row.className = 'park-setting park-setting--slider';

    const text = document.createElement('div');
    const labelEl = document.createElement('div');
    labelEl.className = 'park-setting__label';
    labelEl.textContent = label;
    const hintEl = document.createElement('div');
    hintEl.className = 'park-setting__hint';
    hintEl.textContent = hint;
    text.appendChild(labelEl);
    text.appendChild(hintEl);

    const control = document.createElement('div');
    control.className = 'park-slider';

    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.step = '1';
    range.value = String(Math.round(Math.min(1, Math.max(0, value)) * 100));
    range.setAttribute('aria-label', label);
    range.className = 'park-slider__input';

    const readout = document.createElement('span');
    readout.className = 'park-slider__value';
    readout.textContent = `${range.value}%`;

    range.addEventListener('input', () => {
      const next = Number(range.value) / 100;
      readout.textContent = `${Math.round(next * 100)}%`;
      onChange(next);
    });

    control.appendChild(range);
    control.appendChild(readout);
    row.appendChild(text);
    row.appendChild(control);
    return row;
  }

  private applySetting<T extends Parameters<SettingsManager['setPath']>[1]>(
    path: Parameters<SettingsManager['setPath']>[0],
    value: T,
  ): void {
    void this.options.settings
      .setPath(path, value)
      .then(() => this.options.actions.onSettingsChange(this.options.settings.value));
  }

  /** Removes the HUD + menu from the DOM. */
  dispose(): void {
    this.offLanguageChange();
    this.garage?.dispose();
    this.garage = null;
    this.hud.remove();
    this.menu.remove();
  }
}
