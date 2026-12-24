// Finding the sheet of paper in a photo. Works on a small grey copy, about 320 pixels across.
import { area, convex, dist, order } from './geometry.js';

export function toGrey(rgba) { const g = new Float32Array(rgba.length / 4); for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = rgba[j] * 0.299 + rgba[j + 1] * 0.587 + rgba[j + 2] * 0.114; return g; }
function blur(g, w, h) {
  const t = new Float32Array(g.length); const o = new Float32Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; t[i] = (g[x ? i - 1 : i] + 2 * g[i] + g[x < w - 1 ? i + 1 : i]) / 4; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; o[i] = (t[y ? i - w : i] + 2 * t[i] + t[y < h - 1 ? i + w : i]) / 4; }
  return o;
}
function slope(g, w, h) {
  const e = new Float32Array(g.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; const a = g[i - w - 1]; const b = g[i - w]; const c = g[i - w + 1]; const d = g[i - 1]; const f = g[i + 1]; const p = g[i + w - 1]; const q = g[i + w]; const r = g[i + w + 1]; e[i] = Math.hypot(c + 2 * f + r - a - 2 * d - p, p + 2 * q + r - a - 2 * b - c) / 4; }
  return e;
}
/** The biggest connected patch of a mask, as { mask, size }. */
function biggest(mask, w, h) {
  const seen = new Uint8Array(mask.length); let best = []; const stack = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const mine = []; stack.push(s); seen[s] = 1;
    while (stack.length) { const i = stack.pop(); mine.push(i); const x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < mask.length && mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); } }
    if (mine.length > best.length) best = mine;
  }
  return best;
}
/** Everything the outside can't reach without crossing an edge. */
function enclosed(edges, w, h) {
  const out = new Uint8Array(edges.length); const stack = [];
  const push = (i) => { if (!out[i] && !edges[i]) { out[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); } for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) { const i = stack.pop(); const x = i % w; if (x) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < edges.length - w) push(i + w); }
  return out.map((v) => (v ? 0 : 1));
}
export function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => { const o = []; for (const q of list) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (q[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (q[0] - o.at(-2)[0]) <= 0) o.pop(); o.push(q); } o.pop(); return o; };
  return [...half(p), ...half(p.reverse())];
}
const cross = (a, b, c, d) => { const den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0]); if (Math.abs(den) < 1e-6) return null; const s = a[0] * b[1] - a[1] * b[0]; const t = c[0] * d[1] - c[1] * d[0]; return [(s * (c[0] - d[0]) - (a[0] - b[0]) * t) / den, (s * (c[1] - d[1]) - (a[1] - b[1]) * t) / den]; };
/** Cut a hull down to four corners: drop the edge whose neighbours meet with the least added area, again and again. */
export function toQuad(points) {
  const p = [...points];
  while (p.length > 4) {
    let best = null;
    for (let i = 0; i < p.length; i++) {
      const [a, b, c, d] = [0, 1, 2, 3].map((k) => p[(i + k) % p.length]); const x = cross(a, b, d, c);
      if (!x) continue;
      // The neighbours have to meet beyond the edge, not behind it.
      if ((x[0] - b[0]) * (b[0] - a[0]) + (x[1] - b[1]) * (b[1] - a[1]) < -1e-6 || (x[0] - c[0]) * (c[0] - d[0]) + (x[1] - c[1]) * (c[1] - d[1]) < -1e-6) continue;
      const add = area([b, x, c]); if (!best || add < best.add) best = { add, i, x };
    }
    if (!best) return null;
    const i1 = (best.i + 1) % p.length; const i2 = (best.i + 2) % p.length; p[i1] = best.x; p.splice(i2, 1);
  }
  return p.length === 4 ? p : null;
}
/**
 * Settle each side on the sharpest edge nearby. A page's shadow makes a soft slope outside its real edge,
 * so look a little way in and out from each point, then fit a line and drop the points that disagree.
 */
function refine(quad, e, w, h, reach) {
  const at = (x, y) => { const X = Math.min(w - 2, Math.max(0, x - 0.5)); const Y = Math.min(h - 2, Math.max(0, y - 0.5)); const i = X | 0; const j = Y | 0; const a = X - i; const b = Y - j; const k = j * w + i; return (e[k] * (1 - a) + e[k + 1] * a) * (1 - b) + (e[k + w] * (1 - a) + e[k + w + 1] * a) * b; };
  const lines = quad.map((a, i) => {
    const b = quad[(i + 1) % 4]; const len = dist(a, b); const ux = (b[0] - a[0]) / len; const uy = (b[1] - a[1]) / len; let pts = [];
    for (let t = 0.06; t <= 0.94; t += 0.02) { const x = a[0] + (b[0] - a[0]) * t; const y = a[1] + (b[1] - a[1]) * t; let top = 0; let d = 0; for (let k = -reach; k <= reach; k += 0.5) { const v = at(x + uy * k, y - ux * k); if (v > top) { top = v; d = k; } } if (top > 2) pts.push([x + uy * d, y - ux * d]); }
    if (pts.length < 12) return [a, b];
    let fit;
    for (let round = 0; round < 4; round++) {
      const mx = pts.reduce((n, p) => n + p[0], 0) / pts.length; const my = pts.reduce((n, p) => n + p[1], 0) / pts.length; let xx = 0; let xy = 0; let yy = 0;
      for (const [x, y] of pts) { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2; }
      const t = Math.atan2(2 * xy, xx - yy) / 2; const c = Math.cos(t); const s = Math.sin(t); fit = [[mx, my], [mx + c, my + s]];
      const off = pts.map(([x, y]) => Math.abs((x - mx) * s - (y - my) * c)); const mid = [...off].sort((p, q) => p - q)[off.length >> 1]; const keep = pts.filter((_, k) => off[k] <= Math.max(0.6, mid * 2)); if (keep.length < 10 || keep.length === pts.length) break; pts = keep;
    }
    return fit;
  });
  const q = lines.map((l, i) => cross(...lines[(i + 3) % 4], ...l));
  return q.every((p, i) => p && dist(p, quad[i]) < reach * 2.5) ? q : quad;
}
function otsu(g) {
  const hist = new Array(256).fill(0); g.forEach((v) => { hist[Math.min(255, v | 0)] += 1; });
  let sum = 0; hist.forEach((n, i) => { sum += n * i; }); let wB = 0; let sB = 0; let best = 0; let at = 127;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = g.length - wB; if (!wF) break; sB += t * hist[t]; const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > best) { best = v; at = t; } }
  return at;
}

/** Returns { quad, score } with corners from 0 to 1 across the picture, or null when nothing looks like a page. */
export function detect(grey, w, h) {
  const g = blur(blur(grey, w, h), w, h); const e = slope(g, w, h); const sharp = slope(blur(grey, w, h), w, h);
  const sorted = Float32Array.from(e).sort(); const pct = (p) => sorted[Math.floor(p * (sorted.length - 1))];
  const masks = [];
  for (const p of [0.74, 0.8, 0.86, 0.91]) { const t = Math.max(5, pct(p)); masks.push(enclosed(e.map((v) => (v > t ? 1 : 0)), w, h)); }
  const cut = otsu(g); masks.push(Uint8Array.from(g, (v) => (v > cut ? 1 : 0)), Uint8Array.from(g, (v) => (v <= cut ? 1 : 0)));
  const strong = Math.max(4, pct(0.8) * 0.5);
  let best = null;
  for (const mask of masks) {
    const blob = biggest(mask, w, h);
    if (blob.length < w * h * 0.08) continue;
    const on = new Uint8Array(w * h); blob.forEach((i) => { on[i] = 1; });
    const outline = blob.filter((i) => { const x = i % w; return !x || x === w - 1 || i < w || i >= w * (h - 1) || !on[i - 1] || !on[i + 1] || !on[i - w] || !on[i + w]; }).map((i) => [(i % w) + 0.5, Math.floor(i / w) + 0.5]);
    const round = hull(outline); let q = round.length >= 4 && toQuad(round);
    if (!q) continue;
    q = order(refine(order(q), sharp, w, h, 7));
    if (!convex(q)) continue;
    q = q.map(([x, y]) => [Math.min(w, Math.max(0, x)), Math.min(h, Math.max(0, y))]);
    const size = area(q) / (w * h);
    const sides = q.map((a, i) => dist(a, q[(i + 1) % 4]));
    if (size < 0.1 || size > 0.985 || Math.min(...sides) < 0.12 * Math.max(...sides)) continue;
    const full = Math.min(area(round) / area(q), area(q) / area(round));
    let hits = 0; let n = 0;
    q.forEach((a, i) => { const b = q[(i + 1) % 4]; for (let k = 0.05; k < 0.96; k += 0.03) { const x = Math.round(a[0] + (b[0] - a[0]) * k); const y = Math.round(a[1] + (b[1] - a[1]) * k); let m = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) m = Math.max(m, e[(y + dy) * w + x + dx] || 0); n += 1; if (m > strong) hits += 1; } });
    const score = (hits / n) ** 2 * full ** 2 * Math.min(1, 0.55 + size);
    if (full > 0.85 && hits / n > 0.7 && (!best || score > best.score)) best = { score, quad: q.map(([x, y]) => [x / w, y / h]) };
  }
  return best;
}
