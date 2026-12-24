// Making a photographed page look scanned. All work on RGBA pixels, in place.
export const MODES = [['clean', 'Colour'], ['grey', 'Grey'], ['bw', 'Black and white'], ['photo', 'Photo']];

/** How bright the paper is across the page: the bright end of each small block, smoothed. */
export function paperLight(px, w, h, ch, cells = 24) {
  const s = Math.max(4, Math.ceil(Math.max(w, h) / cells)); const cw = Math.ceil(w / s); const chh = Math.ceil(h / s); let g = new Float32Array(cw * chh);
  for (let cy = 0; cy < chh; cy++) for (let cx = 0; cx < cw; cx++) {
    const hist = new Uint32Array(64); let n = 0; const step = Math.max(1, s >> 4);
    for (let y = cy * s; y < Math.min(h, cy * s + s); y += step) for (let x = cx * s; x < Math.min(w, cx * s + s); x += step) { hist[px[(y * w + x) * 4 + ch] >> 2] += 1; n += 1; }
    let left = n * 0.15; let b = 63; while (b > 0 && (left -= hist[b]) > 0) b -= 1; g[cy * cw + cx] = b * 4 + 2;
  }
  // A dark picture on the page isn't a shadow: dim cells borrow from brighter neighbours.
  const pass = (f) => { const o = new Float32Array(g.length); for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) { const v = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = Math.min(cw - 1, Math.max(0, x + dx)); const Y = Math.min(chh - 1, Math.max(0, y + dy)); v.push(g[Y * cw + X]); } o[y * cw + x] = f(v); } g = o; };
  pass((v) => Math.max(...v)); pass((v) => v.reduce((a, b) => a + b) / 9); pass((v) => v.reduce((a, b) => a + b) / 9);
  // Nor is a mostly dark page a dark room.
  const floor = g.reduce((a, b) => Math.max(a, b), 0) * 0.35; g = g.map((v) => Math.max(v, floor));
  return (x, y) => { const u = Math.min(cw - 1.001, Math.max(0, (x + 0.5) / s - 0.5)); const v = Math.min(chh - 1.001, Math.max(0, (y + 0.5) / s - 0.5)); const X = Math.max(0, u | 0); const Y = Math.max(0, v | 0); const a = g[Y * cw + X]; const b = g[Y * cw + Math.min(cw - 1, X + 1)]; const c = g[Math.min(chh - 1, Y + 1) * cw + X]; const d = g[Math.min(chh - 1, Y + 1) * cw + Math.min(cw - 1, X + 1)]; const fx = u - X; const fy = v - Y; return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy; };
}
/** tone runs from -1 (lighter) to 1 (darker). */
export function apply(px, w, h, mode, tone = 0) {
  if (mode === 'photo') { if (tone) { const k = 2 ** tone; const t = Uint8ClampedArray.from({ length: 256 }, (_, i) => 255 * (i / 255) ** k); for (let i = 0; i < px.length; i += 4) { px[i] = t[px[i]]; px[i + 1] = t[px[i + 1]]; px[i + 2] = t[px[i + 2]]; } } return px; }
  if (mode === 'clean') {
    // Dividing by the paper's own colour takes out shadows and yellow lamps together.
    const lights = [0, 1, 2].map((c) => paperLight(px, w, h, c)); const curve = levels(tone);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) for (let c = 0; c < 3; c++) px[i + c] = curve[Math.min(511, (px[i + c] / Math.max(24, lights[c](x, y))) * 255) | 0];
    return px;
  }
  for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
  if (mode === 'grey') { const light = paperLight(px, w, h, 0); const curve = levels(tone); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) px[i] = px[i + 1] = px[i + 2] = curve[Math.min(511, (px[i] / Math.max(24, light(x, y))) * 255) | 0]; return px; }
  return threshold(px, w, h, tone);
}
const levels = (tone) => Uint8ClampedArray.from({ length: 512 }, (_, v) => 255 * Math.max(0, Math.min(1, (v / 255 - 0.09) / 0.83)) ** (1.25 * 2 ** tone));
/** Each pixel against the average around it (Bradley and Roth), using a summed-area table. */
export function threshold(px, w, h, tone = 0) {
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += px[(y * w + x) * 4]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; } }
  const r = Math.max(6, Math.round(Math.max(w, h) / 48)); const k = 1 - 0.14 * 2 ** -tone;
  for (let y = 0; y < h; y++) { const y0 = Math.max(0, y - r); const y1 = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r); const x1 = Math.min(w, x + r + 1); const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0)); const i = (y * w + x) * 4; px[i + 1] = px[i] < mean * k - 2 ? 0 : 255; } }
  for (let i = 0; i < px.length; i += 4) px[i] = px[i + 2] = px[i + 1];
  return px;
}
/** Black and white pixels as one bit each, rows padded to whole bytes. 1 is white. */
export function packBits(px, w, h) {
  const row = Math.ceil(w / 8); const out = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4] > 127) out[y * row + (x >> 3)] |= 128 >> (x & 7);
  return out;
}
