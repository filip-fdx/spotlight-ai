'use strict';
/**
 * The app's sparkle (the one the bar shows while the model works, from renderer/renderer.js) as plain
 * numbers, so the tray icon and the installer icon are drawn from one shape without any image file.
 */

// viewBox 0 0 20 20: the large star, then the two small ones
const PATHS = [
  'M8.5 5C9.1 9.5 10.5 10.9 15 11.5 10.5 12.1 9.1 13.5 8.5 18 7.9 13.5 6.5 12.1 2 11.5 6.5 10.9 7.9 9.5 8.5 5Z',
  'M15.5 1.5C15.78 3.58 16.42 4.22 18.5 4.5 16.42 4.78 15.78 5.42 15.5 7.5 15.22 5.42 14.58 4.78 12.5 4.5 14.58 4.22 15.22 3.58 15.5 1.5Z',
  'M3.5 2C3.68 3.38 4.12 3.82 5.5 4 4.12 4.18 3.68 4.62 3.5 6 3.32 4.62 2.88 4.18 1.5 4 2.88 3.82 3.32 3.38 3.5 2Z',
];
const CENTER = [10, 9.75]; // middle of the whole group
const SPAN = 17; // its width in viewBox units

/** A path of "M x y C ..." curves as a list of points. */
function polygon(d) {
  const n = d.match(/-?\d*\.?\d+/g).map(Number);
  const points = [];
  let [x, y] = n;
  for (let i = 2; i + 5 < n.length; i += 6) {
    const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6);
    for (let k = 1; k <= 14; k++) {
      const t = k / 14;
      const u = 1 - t;
      points.push([u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]);
    }
    x = x3;
    y = y3;
  }
  return points;
}
const POLYGONS = PATHS.map(polygon);

function inside(poly, px, py) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * Which star covers a point: 0 the large one, 1 and 2 the small ones, -1 none.
 * u and v run 0..1 across the picture; span is the group's width as a share of the picture.
 */
function starAt(u, v, span) {
  const scale = span / SPAN;
  const x = (u - 0.5) / scale + CENTER[0];
  const y = (v - 0.5) / scale + CENTER[1];
  for (let i = 0; i < POLYGONS.length; i++) if (inside(POLYGONS[i], x, y)) return i;
  return -1;
}

/** The sparkle alone in one colour, as a premultiplied BGRA bitmap (what Electron's nativeImage takes). */
function bitmap(size, [r, g, b], span = 0.92) {
  const N = 4;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hits = 0;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (starAt((x + (i + 0.5) / N) / size, (y + (j + 0.5) / N) / size, span) >= 0) hits++;
      const a = hits / (N * N);
      const at = (y * size + x) * 4;
      buf[at] = Math.round(b * a);
      buf[at + 1] = Math.round(g * a);
      buf[at + 2] = Math.round(r * a);
      buf[at + 3] = Math.round(255 * a);
    }
  }
  return buf;
}

module.exports = { starAt, bitmap };
