import { GaragePreview } from './GaragePreview';
import { VehicleRegistry } from './VehicleRegistry';
import type { VehicleDefinition } from './vehicles/types';
import { GARAGE_STYLES } from './garageStyles';
import { formatNumber, onLanguageChange, t } from '../i18n';

/**
 * Garage tab: one 3D preview + carousel.
 *
 * Public surface used by the game shell: `mount()`, `show()`, `hide()`,
 * `dispose()`, plus the selection callback. Car data comes from
 * `VehicleRegistry` only, so adding a car needs no change here.
 */

export interface GarageScreenOptions {
  /** Element the garage mounts into (the menu body). */
  container: HTMLElement;
  registry: VehicleRegistry;
  /** Called when the player presses SEÇ (persist + apply to the game). */
  onSelect(vehicle: VehicleDefinition, color: string): void;
  /** Called whenever the carousel or paint changes (live preview). */
  onChange?(vehicle: VehicleDefinition, color: string): void;
  /** Injected for tests. */
  previewFactory?: () => GaragePreview;
}

export class GarageScreen {
  private readonly options: GarageScreenOptions;
  private readonly registry: VehicleRegistry;

  private root: HTMLElement | null = null;
  private stage: HTMLElement | null = null;
  private nameEl: HTMLElement | null = null;
  private metaEl: HTMLElement | null = null;
  private badgeEl: HTMLElement | null = null;
  private swatchesEl: HTMLElement | null = null;
  private selectBtn: HTMLButtonElement | null = null;
  private hintEl: HTMLElement | null = null;
  private prevBtn: HTMLButtonElement | null = null;
  private nextBtn: HTMLButtonElement | null = null;

  private preview: GaragePreview | null = null;
  private previewInit: Promise<void> | null = null;
  private currentId: string;
  /** Paint being previewed (not yet applied to the game). */
  private previewColor: string;
  private visible = false;
  private readonly disposers: Array<() => void> = [];

  constructor(options: GarageScreenOptions) {
    this.options = options;
    this.registry = options.registry;
    this.currentId = this.registry.getSelected().id;
    this.previewColor = this.registry.getColor(this.currentId);
    // Labels repaint in place when the language changes.
    this.disposers.push(onLanguageChange(() => this.refreshLanguage()));
  }

  /** Builds the DOM (idempotent; safe to call on every render). */
  mount(): void {
    if (this.root) return;    injectStyles();

    const root = document.createElement('div');
    root.className = 'garage';

    // --- stage (3D preview) -----------------------------------------------
    // The carousel arrows live in the sticky action bar below (task 3), so the
    // preview keeps the whole remaining height on short screens.
    const stage = document.createElement('div');
    stage.className = 'garage__stage';
    stage.setAttribute('data-garage-stage', '');

    const hint = document.createElement('span');
    hint.className = 'garage__hint';
    hint.textContent = t('garage.dragHint');

    stage.appendChild(hint);

    // --- info (meta + paint) ----------------------------------------------
    const info = document.createElement('div');
    info.className = 'garage__info';

    const meta = document.createElement('p');
    meta.className = 'garage__meta';

    const swatches = document.createElement('div');
    swatches.className = 'garage__swatches';
    swatches.setAttribute('role', 'group');
    swatches.setAttribute('aria-label', t('garage.colorsAria'));

    // --- sticky action bar: prev, SEÇ, next, name --------------------------
    const bar = document.createElement('div');
    bar.className = 'garage__bar';

    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'garage__nav garage__nav--prev';
    prev.setAttribute('aria-label', t('garage.prevAria'));
    prev.textContent = '‹';
    prev.addEventListener('click', () => this.step(-1));

    const select = document.createElement('button');
    select.type = 'button';
    select.className = 'garage__select';
    select.addEventListener('click', () => this.commit());

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'garage__nav garage__nav--next';
    next.setAttribute('aria-label', t('garage.nextAria'));
    next.textContent = '›';
    next.addEventListener('click', () => this.step(1));

    const titleRow = document.createElement('div');
    titleRow.className = 'garage__title-row';
    const name = document.createElement('h3');
    name.className = 'garage__name';
    const badge = document.createElement('span');
    badge.className = 'garage__badge';
    badge.textContent = t('garage.selected');
    titleRow.appendChild(name);
    titleRow.appendChild(badge);

    bar.appendChild(prev);
    bar.appendChild(select);
    bar.appendChild(next);
    bar.appendChild(titleRow);

    info.appendChild(meta);
    info.appendChild(swatches);

    root.appendChild(stage);
    root.appendChild(info);
    root.appendChild(bar);
    this.options.container.appendChild(root);

    this.root = root;
    this.stage = stage;
    this.nameEl = name;
    this.metaEl = meta;
    this.badgeEl = badge;
    this.swatchesEl = swatches;
    this.selectBtn = select;
    this.hintEl = hint;
    this.prevBtn = prev;
    this.nextBtn = next;

    this.bindGlobalKeys();
    this.renderInfo();
    void this.ensurePreview();
  }

  /** Re-applies language-dependent labels (called on a language switch). */
  refreshLanguage(): void {
    if (this.hintEl) this.hintEl.textContent = t('garage.dragHint');
    if (this.prevBtn) this.prevBtn.setAttribute('aria-label', t('garage.prevAria'));
    if (this.nextBtn) this.nextBtn.setAttribute('aria-label', t('garage.nextAria'));
    if (this.swatchesEl) this.swatchesEl.setAttribute('aria-label', t('garage.colorsAria'));
    this.renderInfo();
  }

  /** Shows the garage (starts the preview loop). */
  show(): void {
    this.mount();
    if (this.visible) return;
    this.visible = true;
    this.currentId = this.registry.getSelected().id;
    this.previewColor = this.registry.getColor(this.currentId);
    this.renderInfo();
    void this.ensurePreview().then(() => {
      if (!this.visible) return;
      this.preview?.show(this.registry.getSelected(), this.previewColor);
      this.preview?.start();
    });
  }

  /** Hides the garage and stops rendering (keeps the GL context for reopening). */
  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.preview?.stop();
  }

  /** Fully releases the preview (renderer + GPU resources) and the DOM. */
  dispose(): void {
    this.hide();
    for (const dispose of this.disposers) dispose();
    this.disposers.length = 0;
    this.preview?.dispose();
    this.preview = null;
    this.previewInit = null;
    this.root?.remove();
    this.root = null;
    this.stage = null;
    this.nameEl = null;
    this.metaEl = null;
    this.badgeEl = null;
    this.swatchesEl = null;
    this.selectBtn = null;
  }

  /** True while the garage is visible. */
  get isVisible(): boolean {
    return this.visible;
  }

  /** Current DOM root (null before `mount()`). */
  get element(): HTMLElement | null {
    return this.root;
  }

  /**
   * Moves the garage DOM into a fresh container (the menu body is re-created on
   * every tab render). Keeps the WebGL preview alive across tab switches.
   */
  attachTo(container: HTMLElement): void {
    this.mount();
    if (this.root && this.root.parentElement !== container) container.appendChild(this.root);
  }

  // --- internals -----------------------------------------------------------

  private async ensurePreview(): Promise<void> {
    if (this.preview || !this.stage) return;
    if (this.previewInit) return this.previewInit;
    const preview =
      this.options.previewFactory?.() ??
      new GaragePreview({ container: this.stage });
    this.preview = preview;
    preview.attachInput();
    this.previewInit = preview
      .init()
      .then(() => {
        if (!this.visible) return;
        preview.show(this.registry.getSelected(), this.previewColor);
        preview.start();
      })
      .catch((error) => {
        console.warn('[garage] preview init failed', error);
      });
    return this.previewInit;
  }

  private step(delta: number): void {
    const vehicles = this.registry.getVehicles();
    const index = vehicles.findIndex((vehicle) => vehicle.id === this.currentId);
    const next = vehicles[(index + delta + vehicles.length) % vehicles.length];
    if (!next) return;
    this.currentId = next.id;
    this.previewColor = this.registry.getColor(next.id);
    this.renderInfo();
    this.preview?.show(next, this.previewColor);
    this.options.onChange?.(next, this.previewColor);
  }

  private pickColor(color: string): void {
    this.previewColor = color;
    this.renderInfo();
    this.preview?.repaint(color);
    const vehicle = this.registry.getVehicle(this.currentId);
    if (vehicle) this.options.onChange?.(vehicle, color);
  }

  private commit(): void {
    const vehicle = this.registry.getVehicle(this.currentId);
    if (!vehicle) return;
    this.registry.setColor(this.previewColor, vehicle.id);
    this.registry.select(vehicle.id);
    this.renderInfo();
    this.options.onSelect(vehicle, this.previewColor);
  }

  private renderInfo(): void {
    const vehicle = this.registry.getVehicle(this.currentId);
    if (!vehicle) return;
    const selected = this.registry.getSelected();
    if (this.nameEl) this.nameEl.textContent = t(vehicle.nameKey);
    if (this.metaEl) {
      this.metaEl.textContent = t('garage.meta', {
        length: formatNumber(vehicle.lengthM, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        width: formatNumber(vehicle.widthM, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        feel: t(vehicle.feelKey),
      });
    }
    const isSelected = selected.id === vehicle.id && this.registry.getColor(vehicle.id) === this.previewColor;
    if (this.badgeEl) {
      this.badgeEl.textContent = t('garage.selected');
      this.badgeEl.style.display = isSelected ? '' : 'none';
    }
    if (this.selectBtn) {
      this.selectBtn.textContent = isSelected ? t('garage.selected') : t('garage.select');
      this.selectBtn.disabled = isSelected;
    }

    const swatches = this.swatchesEl;
    if (swatches) {
      swatches.textContent = '';
      for (const color of vehicle.colors) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'garage__swatch';
        dot.style.background = color;
        dot.setAttribute('aria-label', t('garage.colorAria', { color }));
        dot.setAttribute('aria-pressed', color === this.previewColor ? 'true' : 'false');
        dot.addEventListener('click', () => this.pickColor(color));
        swatches.appendChild(dot);
      }
    }
  }

  private bindGlobalKeys(): void {
    const onKey = (event: KeyboardEvent): void => {
      if (!this.visible) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        this.step(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        this.step(1);
      }
    };
    window.addEventListener('keydown', onKey);
    this.disposers.push(() => window.removeEventListener('keydown', onKey));

    const onResize = (): void => this.preview?.resize();
    window.addEventListener('resize', onResize);
    this.disposers.push(() => window.removeEventListener('resize', onResize));

    // Swipe (fast horizontal flick) changes car; a slow drag rotates the model.
    const stage = this.stage;
    if (stage) {
      let startX: number | null = null;
      let startY = 0;
      let startTime = 0;
      const onDown = (event: PointerEvent): void => {
        const target = event.target as HTMLElement | null;
        if (target?.closest('button')) return;
        startX = event.clientX;
        startY = event.clientY;
        startTime = performance.now();
      };
      const onUp = (event: PointerEvent): void => {
        if (startX === null) return;
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        const elapsed = performance.now() - startTime;
        startX = null;
        const isFlick =
          elapsed < 320 &&
          Math.abs(dx) > 70 &&
          Math.abs(dx) > Math.abs(dy) * 1.4 &&
          event.pointerType !== 'mouse';
        if (isFlick) this.step(dx < 0 ? 1 : -1);
      };
      stage.addEventListener('pointerdown', onDown);
      stage.addEventListener('pointerup', onUp);
      stage.addEventListener('pointercancel', () => {
        startX = null;
      });
      this.disposers.push(() => {
        stage.removeEventListener('pointerdown', onDown);
        stage.removeEventListener('pointerup', onUp);
      });
    }
  }
}

function injectStyles(): void {
  const id = 'garage-styles';
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = GARAGE_STYLES;
  document.head.appendChild(style);
}
