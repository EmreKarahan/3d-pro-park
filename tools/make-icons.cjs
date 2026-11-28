/**
 * Generates the app icons (task 4) with zero dependencies: raw RGBA pixels +
 * PNG chunks, deflated with Node's built-in zlib. The artwork is a simple
 * geometric "P" on an orange rounded square - produced here, so it is
 * license-free.
 *
 * Usage: node tools/make-icons.cjs
 * Output: public/icons/icon-192.png, icon-512.png, icon-maskable-512.png
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

/** Encodes RGBA (non-premultiplied, 8-bit) pixels into a PNG buffer. */
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Anti-aliased coverage of a circle ring / rect, composited over the bg. */
function draw(size, maskable) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  // Maskable art must stay inside the 80% safe circle.
  const safe = maskable ? 0.7 : 1;
  const corner = size * 0.22;
  const bgTop = [255, 141, 74];
  const bgBottom = [226, 80, 22];
  const barHalf = size * 0.052 * safe;
  const stemX = size * 0.365;
  const bowlCx = size * 0.55;
  const bowlCy = size * 0.395;
  const bowlRo = size * 0.175 * safe;
  const bowlRi = bowlRo - size * 0.085 * safe;
  const stemTop = size * 0.255;
  const stemBottom = size * 0.755;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // Rounded-square background coverage (super-sampled 2x2).
      let bgCover = 0;
      for (const ox of [0.25, 0.75]) {
        for (const oy of [0.25, 0.75]) {
          const px = x + ox;
          const py = y + oy;
          const dx = Math.max(corner - px, px - (size - corner), 0);
          const dy = Math.max(corner - py, py - (size - corner), 0);
          if (dx * dx + dy * dy <= corner * corner) bgCover += 1;
        }
      }
      bgCover /= 4;
      if (bgCover === 0) continue;

      const t = y / (size - 1);
      const r = Math.round(bgTop[0] + (bgBottom[0] - bgTop[0]) * t);
      const g = Math.round(bgTop[1] + (bgBottom[1] - bgTop[1]) * t);
      const b = Math.round(bgTop[2] + (bgBottom[2] - bgTop[2]) * t);

      // White "P": vertical stem + circular bowl.
      let inStem = false;
      let inBowl = false;
      for (const ox of [0.25, 0.75]) {
        for (const oy of [0.25, 0.75]) {
          const px = x + ox;
          const py = y + oy;
          if (px >= stemX - barHalf && px <= stemX + barHalf && py >= stemTop && py <= stemBottom) {
            inStem = true;
          }
          const dx = px - bowlCx;
          const dy = py - bowlCy;
          const d2 = dx * dx + dy * dy;
          if (d2 <= bowlRo * bowlRo && d2 >= bowlRi * bowlRi) inBowl = true;
          if (px >= stemX - barHalf && px <= stemX + barHalf && py >= stemTop && py <= bowlCy + barHalf) {
            inStem = true;
          }
        }
      }
      const white = inStem || inBowl;
      const idx = (y * size + x) * 4;
      rgba[idx] = white ? 255 : r;
      rgba[idx + 1] = white ? 255 : g;
      rgba[idx + 2] = white ? 255 : b;
      rgba[idx + 3] = Math.round(255 * bgCover);
    }
  }
  return encodePng(size, size, rgba);
}

const outDir = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon-192.png'), draw(192, false));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), draw(512, false));
fs.writeFileSync(path.join(outDir, 'icon-maskable-512.png'), draw(512, true));
console.log('icons written to', outDir);
