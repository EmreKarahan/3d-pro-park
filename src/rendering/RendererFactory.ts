import * as THREE from 'three';
import { APP_CONFIG } from '../config/appConfig';
import { t } from '../i18n';

/**
 * WebGL renderer construction with mobile-first defaults:
 * - devicePixelRatio clamped (fill-rate / heat control)
 * - shadow maps disabled by default
 * - antialias off by default (MSAA is expensive on mobile GPUs)
 * - `high-performance` power preference (dGPU where available)
 */

export interface RendererHostOptions {
  /** Element the canvas is appended to. */
  container: HTMLElement;
  /** Upper clamp for devicePixelRatio. Defaults to APP_CONFIG.MAX_PIXEL_RATIO. */
  maxPixelRatio?: number;
  /** MSAA. Default false. */
  antialias?: boolean;
  /** Enable shadow maps. Default false. */
  shadows?: boolean;
}

export interface RendererSize {
  width: number;
  height: number;
  pixelRatio: number;
}

/** `min(devicePixelRatio, cap)`, hardened against missing/NaN values. */
export function clampPixelRatio(raw: number, max: number): number {
  const fallback = 1;
  const ratio = Number.isFinite(raw) && raw > 0 ? raw : fallback;
  const cap = Number.isFinite(max) && max > 0 ? max : fallback;
  return Math.min(ratio, cap);
}

export interface RendererHost {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly maxPixelRatio: number;
  /** Resizes the drawing buffer to CSS size × clamped pixel ratio. */
  resize(width: number, height: number): RendererSize;
  /** Disposes renderer, canvas and GL context. Returns release labels. */
  dispose(): string[];
}

export function createRendererHost(options: RendererHostOptions): RendererHost {
  const maxPixelRatio = options.maxPixelRatio ?? APP_CONFIG.MAX_PIXEL_RATIO;
  const antialias = options.antialias ?? false;
  const shadows = options.shadows ?? false;

  const renderer = new THREE.WebGLRenderer({
    antialias,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
    depth: true,
  });

  renderer.setClearColor(0x0b0f14, 1);
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // The reference palette (asphalt/curb/building colours) is authored for
  // direct sRGB output; filmic tone mapping desaturates it. Keep exposure
  // neutral so the daylight scene matches the reference screenshots.
  renderer.toneMapping = THREE.NoToneMapping;

  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  canvas.setAttribute('aria-label', t('app.canvasAria'));
  options.container.appendChild(canvas);

  const host: RendererHost = {
    renderer,
    canvas,
    maxPixelRatio,

    resize(width: number, height: number): RendererSize {
      const safeWidth = Math.max(1, Math.floor(width));
      const safeHeight = Math.max(1, Math.floor(height));
      const pixelRatio = clampPixelRatio(
        typeof window !== 'undefined' ? window.devicePixelRatio : 1,
        maxPixelRatio,
      );
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(safeWidth, safeHeight, true);
      return { width: safeWidth, height: safeHeight, pixelRatio };
    },

    dispose(): string[] {
      const released: string[] = [];
      try {
        renderer.setAnimationLoop(null);
        released.push('renderer:setAnimationLoop(null)');
      } catch (error) {
        console.warn('[renderer] clearing animation loop failed', error);
      }
      try {
        renderer.dispose();
        released.push('renderer:dispose()');
      } catch (error) {
        console.warn('[renderer] dispose failed', error);
      }
      try {
        renderer.forceContextLoss();
        released.push('renderer:forceContextLoss()');
      } catch (error) {
        console.warn('[renderer] forceContextLoss failed', error);
      }
      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
        released.push('canvas:remove()');
      }
      return released;
    },
  };

  return host;
}
