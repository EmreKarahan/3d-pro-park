/**
 * Generates the app icon + splash sources for "Master Parking".
 *
 * Everything here is drawn from scratch (plain SVG geometry, no fonts, no
 * third-party artwork), so the result carries no licensing or trademark risk.
 * Run with `npm run icons:app`. The PNGs land in `assets/app-icons/` and are
 * consumed by `npx capacitor-assets generate` (see package.json scripts).
 */
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const OUT_DIR = path.join(__dirname, '..', 'assets', 'app-icons');

const INK = '#0b0f14';
const DEEP = '#101d29';
const BRAND = '#ff6b35';
const BRAND_DARK = '#e8551c';
const WHITE = '#f4f8fc';

/** Background plate: deep navy with an orange glow behind the mark. */
const backgroundSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${DEEP}"/>
      <stop offset="0.55" stop-color="${INK}"/>
      <stop offset="1" stop-color="#16222d"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.72" r="0.55">
      <stop offset="0" stop-color="${BRAND}" stop-opacity="0.42"/>
      <stop offset="1" stop-color="${BRAND}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#bg)"/>
  <rect width="1024" height="1024" fill="url(#glow)"/>
</svg>`;

/**
 * The mark: a parking "P" standing in a parking bay (corner brackets).
 * Kept inside the adaptive-icon safe zone (~66% centre circle).
 */
const markSvg = (withBackground) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  ${withBackground ? backgroundSvg.replace(/<\/?svg[^>]*>/g, '') : ''}
  <defs>
    <linearGradient id="paint" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.6" stop-color="${WHITE}"/>
      <stop offset="1" stop-color="#cfe0ee"/>
    </linearGradient>
    <linearGradient id="bay" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffa06e"/>
      <stop offset="1" stop-color="${BRAND_DARK}"/>
    </linearGradient>
  </defs>
  ${markShapes()}
</svg>`;

/** Just the glyph geometry (no canvas), so it can be re-used at any scale. */
function markShapes() {
  return `<!-- Parking bay corner brackets -->
  <g fill="none" stroke="url(#bay)" stroke-width="30" stroke-linecap="round" stroke-linejoin="round">
    <path d="M 306 744 L 306 834 L 396 834"/>
    <path d="M 628 834 L 718 834 L 718 744"/>
  </g>
  <!-- The "P" -->
  <path d="M 418 700 L 418 230 L 534 230 A 124 124 0 0 1 534 478 L 418 478"
        fill="none" stroke="url(#paint)" stroke-width="92"
        stroke-linecap="round" stroke-linejoin="round"/>`;
}

/** Adaptive foreground: same mark, scaled into the 66% safe zone, transparent. */
const foregroundSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="paint" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.6" stop-color="${WHITE}"/>
      <stop offset="1" stop-color="#cfe0ee"/>
    </linearGradient>
    <linearGradient id="bay" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffa06e"/>
      <stop offset="1" stop-color="${BRAND_DARK}"/>
    </linearGradient>
  </defs>
  <g transform="translate(512 512) scale(1.02) translate(-512 -532)">
    ${markShapes()}
  </g>
</svg>`;

const splashSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="2732" height="2732" viewBox="0 0 2732 2732">
  <defs>
    <radialGradient id="sglow" cx="0.5" cy="0.5" r="0.42">
      <stop offset="0" stop-color="${BRAND}" stop-opacity="0.30"/>
      <stop offset="1" stop-color="${BRAND}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="2732" height="2732" fill="${INK}"/>
  <rect width="2732" height="2732" fill="url(#sglow)"/>
  <g transform="translate(1366 1366) scale(0.62) translate(-512 -512)">
    ${markSvg(false).replace(/<\/?svg[^>]*>/g, '').replace(
      /<defs>[\s\S]*?<\/defs>/,
      `<defs>
        <linearGradient id="paint" x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stop-color="#ffffff"/>
          <stop offset="0.6" stop-color="${WHITE}"/>
          <stop offset="1" stop-color="#cfe0ee"/>
        </linearGradient>
        <linearGradient id="bay" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffa06e"/>
          <stop offset="1" stop-color="${BRAND_DARK}"/>
        </linearGradient>
      </defs>`,
    )}
  </g>
</svg>`;

async function render(svg, file, size, transparent = false) {
  const pipeline = sharp(Buffer.from(svg)).resize(size, size);
  if (!transparent) await pipeline.png({ compressionLevel: 9 }).toFile(file);
  else await pipeline.png({ compressionLevel: 9 }).toFile(file);
  const { width, height, size: bytes } = await sharp(file).metadata().then((m) => ({
    width: m.width,
    height: m.height,
    size: fs.statSync(file).size,
  }));
  console.log(`${path.basename(file)} ${width}x${height} ${(bytes / 1024).toFixed(1)} KB`);
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // Legacy/round icon: artwork + background, full bleed.
  await render(markSvg(true), path.join(OUT_DIR, 'icon-only.png'), 1024);
  // Adaptive icon layers (foreground keeps alpha, background is the plate).
  await render(backgroundSvg, path.join(OUT_DIR, 'icon-background.png'), 1024);
  await render(foregroundSvg, path.join(OUT_DIR, 'icon-foreground.png'), 1024);
  // Splash (portrait square source; the tool crops per density/orientation).
  await render(splashSvg, path.join(OUT_DIR, 'splash.png'), 2732);
  await render(splashSvg, path.join(OUT_DIR, 'splash-dark.png'), 2732);
})();
