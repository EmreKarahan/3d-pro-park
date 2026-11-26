import type { GameSettings } from '../settings/types';
import type { SettingsManager } from '../settings/SettingsManager';
import type { VehicleDef } from '../content/cars/types';
import type { LevelRecord, LocalProgressService } from '../progression/LocalProgressService';
import {
  ROAD_CAR_INFO,
  ROAD_CAR_PAINTS,
  roadCarModelForVehicle,
  type RoadCarInfo,
} from '../rendering/RoadCarFactory';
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

/** Side-profile silhouette paths (100 x 40 box) per body type. */
const SILHOUETTES: Record<RoadCarInfo['silhouette'], string> = {
  // Low, long wedge with a rear spoiler.
  wedge: 'M6,30 L14,24 L30,21 L38,14 L58,12 L70,20 L92,23 L94,27 L92,31 L8,31 Z',
  // Short hatchback.
  hatch: 'M10,30 L14,22 L28,14 L64,13 L78,21 L90,24 L90,30 L88,32 L12,32 Z',
  // Tall 4-door SUV.
  suv: 'M8,31 L10,21 L24,13 L72,12 L86,20 L92,23 L92,31 L88,33 L10,33 Z',
  // Boxy off-roader with roof rails.
  offroad: 'M9,31 L11,19 L24,11 L76,10 L88,18 L92,22 L92,31 L88,33 L10,33 Z',
  // Pickup: cab + open bed.
  pickup: 'M8,31 L10,20 L24,12 L52,12 L62,20 L92,22 L92,30 L88,33 L10,33 Z',
  // Long cargo truck: cab + tall box.
  truck: 'M6,32 L8,18 L22,10 L88,10 L92,14 L92,31 L90,34 L6,34 Z',
};

/** Small paintable car preview (SVG, no second WebGL context needed). */
function carSvg(kind: RoadCarInfo['silhouette'], paint: string): string {
  const body = SILHOUETTES[kind];
  const glass =
    kind === 'truck'
      ? 'M13,18 L22,12 L30,12 L30,22 L13,22 Z'
      : kind === 'pickup'
        ? 'M26,14 L50,14 L58,21 L26,21 Z'
        : 'M30,15 L62,14 L71,21 L30,21 Z';
  const wheelY = kind === 'truck' ? 30 : 27;
  const wheelR = kind === 'truck' ? 4.4 : 5.6;
  return `
<svg viewBox="0 0 100 42" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <ellipse cx="50" cy="39" rx="42" ry="3" fill="rgba(0,0,0,0.45)"/>
  <path d="${body}" fill="${paint}" stroke="rgba(255,255,255,0.55)" stroke-width="0.8"/>
  <path d="${glass}" fill="rgba(24,36,48,0.85)"/>
  <circle cx="${kind === 'truck' ? 20 : 26}" cy="${wheelY}" r="${wheelR}" fill="#15191e" stroke="#8b939c" stroke-width="1.1"/>
  <circle cx="${kind === 'truck' ? 78 : 72}" cy="${wheelY}" r="${wheelR}" fill="#15191e" stroke="#8b939c" stroke-width="1.1"/>
  <rect x="86" y="24" width="5" height="3" rx="1" fill="#ff3b3b"/>
</svg>`;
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

  private tab: MenuTab = 'levels';
  private open_ = false;
  private currentLevelId: string;
  private currentVehicleId: string;

  constructor(options: GameMenuOptions) {
    this.options = options;
    this.currentLevelId = options.progress.levels()[0]?.levelId ?? 'level_001';
    this.currentVehicleId = options.currentVehicleId;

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
    menuButton.textContent = '☰ Menü';
    menuButton.addEventListener('click', () => this.open());

    const left = document.createElement('div');
    left.style.display = 'flex';
    left.style.gap = '8px';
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
    this.titleEl.textContent = '3D Pro Park';

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'park-menu__close';
    close.setAttribute('aria-label', 'Menüyü kapat');
    close.textContent = '✕';
    close.addEventListener('click', () => this.close());

    head.appendChild(this.titleEl);
    head.appendChild(close);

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
        else this.open();
      }
      if (event.key === 'm' || event.key === 'M') {
        if (!this.open_ && event.target === document.body) this.open();
      }
    });

    this.renderTabs();
    this.renderBody();
    this.updateHud();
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
    this.options.actions.onVisibilityChange(false);
  }

  /** Call after a level loads/completes so the HUD stays in sync. */
  setCurrentLevel(levelId: string): void {
    this.currentLevelId = levelId;
    this.renderBody();
    this.updateHud();
  }

  /** Call after the vehicle changes (garage). */
  setCurrentVehicle(vehicleId: string): void {
    this.currentVehicleId = vehicleId;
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
    this.hudLevelEl.textContent = `Bölüm ${index}/${levels.length}${name}`;
    this.hudStarsEl.textContent = `${STAR_ON} ${this.options.progress.totalStars}`;
  }

  private renderTabs(): void {
    this.tabsEl.textContent = '';
    const tabs: Array<{ id: MenuTab; label: string }> = [
      { id: 'levels', label: 'Bölümler' },
      { id: 'garage', label: 'Garaj' },
      { id: 'settings', label: 'Ayarlar' },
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
    this.bodyEl.textContent = '';
    this.titleEl.textContent =
      this.tab === 'levels' ? 'Bölüm Seç' : this.tab === 'garage' ? 'Garaj' : 'Ayarlar';

    if (this.tab === 'levels') this.renderLevels();
    else if (this.tab === 'garage') this.renderGarage();
    else this.renderSettings();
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
          'font-size:9px;font-weight:600;opacity:0.75;max-width:100%;overflow:hidden;' +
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
    hint.textContent =
      'Bir bölümü bitirince sıradaki açılır (en az 1 yıldız). Yıldızlar en iyi derecene göre saklanır.';
    this.bodyEl.appendChild(hint);
  }

  private renderGarage(): void {
    const grid = document.createElement('div');
    grid.className = 'park-cars';

    for (const vehicle of this.options.vehicles) {
      const info = ROAD_CAR_INFO[roadCarModelForVehicle(vehicle.model)];
      const isSelected = vehicle.id === this.currentVehicleId;
      const paint =
        (isSelected ? this.options.actions.getVehicleColor?.() : null) ?? info.paint;

      const card = document.createElement('div');
      card.className = 'park-car';
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      card.dataset['vehicleId'] = vehicle.id;

      // --- 3D-ish preview (paintable SVG, spins slowly) -------------------
      const preview = document.createElement('div');
      preview.className = 'park-car__preview';
      preview.innerHTML = carSvg(info.silhouette, paint);
      card.appendChild(preview);

      const name = document.createElement('span');
      name.className = 'park-car__name';
      name.textContent = info.label;
      card.appendChild(name);

      const meta = document.createElement('span');
      meta.className = 'park-car__meta';
      meta.textContent =
        `${info.length.toFixed(2)} m · ${info.width.toFixed(2)} m · ${info.feel}`;
      card.appendChild(meta);

      // --- paint swatches --------------------------------------------------
      const swatches = document.createElement('div');
      swatches.className = 'park-car__swatches';
      for (const swatch of ROAD_CAR_PAINTS) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'park-swatch';
        dot.style.background = swatch;
        dot.setAttribute('aria-label', `renk ${swatch}`);
        dot.setAttribute('aria-pressed', swatch === paint ? 'true' : 'false');
        dot.addEventListener('click', (event) => {
          event.stopPropagation();
          void this.selectVehicle(vehicle.id, swatch);
        });
        swatches.appendChild(dot);
      }
      card.appendChild(swatches);

      if (isSelected) {
        const badge = document.createElement('span');
        badge.className = 'park-car__badge';
        badge.textContent = 'seçili';
        card.appendChild(badge);
      }

      const choose = (): void => {
        void this.selectVehicle(vehicle.id, isSelected ? undefined : paint);
      };
      card.addEventListener('click', choose);
      card.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          choose();
        }
      });

      grid.appendChild(card);
    }

    this.bodyEl.appendChild(grid);

    const hint = document.createElement('p');
    hint.className = 'park-hint';
    hint.textContent =
      'Tüm araçlar açık: dilediğini seç, rengini değiştir. Seçim cihazda saklanır ve bir sonraki bölümde geçerli olur.';
    this.bodyEl.appendChild(hint);
  }

  private async selectVehicle(vehicleId: string, color?: string): Promise<void> {
    this.currentVehicleId = vehicleId;
    await this.options.actions.onVehicleSelect(vehicleId, color);
    this.renderBody();
  }

  private renderSettings(): void {
    const settings = this.options.settings.value as Readonly<GameSettings>;
    const list = document.createElement('div');
    list.className = 'park-settings';

    list.appendChild(
      this.settingRow('Ses', 'Tüm sesleri kapat / aç', settings.sound.muted, (next) =>
        this.applySetting('sound.muted', next),
      ),
    );

    list.appendChild(
      this.settingRow(
        'Yüksek kalite',
        'Daha iyi görüntü, daha çok ısınma',
        settings.graphics.quality === 'high',
        (next) => this.applySetting('graphics.quality', next ? 'high' : 'medium'),
      ),
    );

    list.appendChild(
      this.settingRow('Gölgeler', 'Mobilde kapalı önerilir', settings.graphics.shadows, (next) =>
        this.applySetting('graphics.shadows', next),
      ),
    );

    list.appendChild(
      this.settingRow(
        'Sis / atmosfer',
        'Mesafe sisi (daha yoğun hava)',
        settings.graphics.fog,
        (next) => this.applySetting('graphics.fog', next),
      ),
    );

    list.appendChild(
      this.settingRow(
        'Hareketi azalt',
        'Kamera sarsıntısını azaltır',
        settings.accessibility.reducedMotion,
        (next) => this.applySetting('accessibility.reducedMotion', next),
      ),
    );

    list.appendChild(
      this.settingRow(
        'Yüksek kontrast',
        'Arayüz kenarlıklarını belirginleştirir',
        settings.accessibility.highContrast,
        (next) => this.applySetting('accessibility.highContrast', next),
      ),
    );

    list.appendChild(
      this.settingRow('Titreşim', 'Destekleyen cihazlarda geri bildirim', settings.controls.vibration, (next) =>
        this.applySetting('controls.vibration', next),
      ),
    );

    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'park-reset';
    reset.textContent = 'Ayarları sıfırla';
    reset.addEventListener('click', () => {
      void this.options.settings.reset().then((next) => {
        this.options.actions.onSettingsChange(next);
        this.renderBody();
      });
    });
    list.appendChild(reset);

    this.bodyEl.appendChild(list);

    const hint = document.createElement('p');
    hint.className = 'park-hint';
    hint.textContent = 'Ayarlar cihazda saklanır (offline).';
    this.bodyEl.appendChild(hint);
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
    toggle.textContent = value ? 'AÇIK' : 'KAPALI';
    toggle.addEventListener('click', () => {
      const next = toggle.getAttribute('aria-pressed') !== 'true';
      toggle.setAttribute('aria-pressed', next ? 'true' : 'false');
      toggle.textContent = next ? 'AÇIK' : 'KAPALI';
      onChange(next);
    });

    row.appendChild(text);
    row.appendChild(toggle);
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
    this.hud.remove();
    this.menu.remove();
  }
}
