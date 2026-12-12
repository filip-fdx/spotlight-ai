'use strict';
/**
 * Draws the app icon for the installer and the program file: the app's sparkle on the bar's dark
 * gradient, 256 x 256. Run by "npm run dist"; writes build/icon.png. No image tools needed.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { starAt } = require('../src/sparkle');

const SIZE = 256;
const SAMPLES = 4; // per pixel and direction, for smooth edges
const SPAN = 0.47; // the sparkle's width as a share of the icon

// The bar's background in renderer/style.css, top to bottom.
const TOP = [8, 8, 10];
const MIDDLE = [26, 26, 30]; // at 55%
const BOTTOM = [52, 52, 58];
const STARS = [[255, 255, 255], [143, 180, 255], [181, 140, 255]]; // large, upper right, upper left

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Colour and coverage at a point; u and v run 0..1 across the icon. */
function paint(u, v) {
  const half = 0.453;
  const radius = 0.219;
  const dx = Math.max(0, Math.abs(u - 0.5) - (half - radius));
  const dy = Math.max(0, Math.abs(v - 0.5) - (half - radius));
  const d = Math.hypot(dx, dy);
  if (d > radius) return [0, 0, 0, 0];
  const star = starAt(u, v, SPAN);
  if (star >= 0) return [...STARS[star], 1];
  const t = (v - (0.5 - half)) / (2 * half);
  let colour = t < 0.55 ? mix(TOP, MIDDLE, t / 0.55) : mix(MIDDLE, BOTTOM, (t - 0.55) / 0.45);
  if (d > radius - 0.006) colour = mix(colour, [255, 255, 255], 0.13); // the bar's faint edge
  return [...colour, 1];
}

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const sum = [0, 0, 0, 0];
    for (let sy = 0; sy < SAMPLES; sy++) {
      for (let sx = 0; sx < SAMPLES; sx++) {
        const [r, g, b, a] = paint((x + (sx + 0.5) / SAMPLES) / SIZE, (y + (sy + 0.5) / SAMPLES) / SIZE);
        sum[0] += r * a; sum[1] += g * a; sum[2] += b * a; sum[3] += a;
      }
    }
    const at = y * (SIZE * 4 + 1) + 1 + x * 4;
    raw[at] = sum[3] ? Math.round(sum[0] / sum[3]) : 0;
    raw[at + 1] = sum[3] ? Math.round(sum[1] / sum[3]) : 0;
    raw[at + 2] = sum[3] ? Math.round(sum[2] / sum[3]) : 0;
    raw[at + 3] = Math.round((255 * sum[3]) / (SAMPLES * SAMPLES));
  }
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return out;
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // bits per channel
header[9] = 6; // red, green, blue, alpha
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);

const file = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, png);
console.log(`icon written: ${file} (${png.length} bytes)`);
