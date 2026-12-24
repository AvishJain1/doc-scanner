// Corners, perspective and paper shapes. A quad is four [x, y] points: top left, top right, bottom right, bottom left.
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const area = (p) => Math.abs(p.reduce((n, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return n + x * v - u * y; }, 0)) / 2;

/** The 3x3 matrix that carries four points onto four others. */
export function homography(from, to) {
  const m = [];
  for (let i = 0; i < 4; i++) { const [x, y] = from[i]; const [u, v] = to[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); }
  for (let c = 0; c < 8; c++) {
    let best = c; for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    if (Math.abs(m[best][c]) < 1e-12) return null;
    [m[c], m[best]] = [m[best], m[c]];
    for (let r = 0; r < 8; r++) { if (r === c) continue; const k = m[r][c] / m[c][c]; if (k) for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j]; }
  }
  return [...m.map((r, i) => r[8] / r[i]), 1];
}
export const project = (h, [x, y]) => { const w = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };

/** Put corners in order, starting from the one nearest the top left. */
export function order(pts) {
  const cx = pts.reduce((n, p) => n + p[0], 0) / 4; const cy = pts.reduce((n, p) => n + p[1], 0) / 4;
  const around = [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let k = 0; around.forEach((p, i) => { if (p[0] + p[1] < around[k][0] + around[k][1]) k = i; });
  return [0, 1, 2, 3].map((i) => around[(k + i) % 4]);
}
export function convex(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) { const [a, b, c] = [q[i], q[(i + 1) % 4], q[(i + 2) % 4]]; const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(z) < 1e-9 || (sign && Math.sign(z) !== sign)) return false; sign = Math.sign(z); }
  return true;
}

const PAPERS = [1.4142, 1.2941, 1.6471]; // A sizes, US Letter, US Legal
/**
 * The paper's real height over width. A photo taken at an angle squashes the far side, so the lengths
 * in the picture lie. With the lens centred on the photo, the four corners give the true shape
 * (Zhang and He, "Whiteboard scanning and image enhancement").
 */
export function paperRatio(quad, w, h) {
  const [m1, m2, m4, m3] = quad.map(([x, y]) => [(x - w / 2) / w, (y - h / 2) / w, 1]);
  const flat = ((dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / (dist(quad[0], quad[1]) + dist(quad[3], quad[2])));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3); const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]); const n3 = m3.map((v, i) => k3 * v - m1[i]);
  let ratio = flat;
  if (Math.abs(n2[2]) > 0.02 && Math.abs(n3[2]) > 0.02) {
    const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
    // Phone cameras see between about 45 and 90 degrees across. Outside that the sums aren't to be trusted.
    if (f2 > 0.2 && f2 < 6) ratio = Math.sqrt(((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2) / ((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2));
  }
  if (!(ratio > flat / 1.6 && ratio < flat * 1.6)) ratio = flat;
  for (const p of PAPERS) for (const r of [p, 1 / p]) if (Math.abs(ratio / r - 1) < 0.035) return r;
  return ratio;
}
/** How big to make the flattened page, in pixels. */
export function outSize(quad, w, h, max = 2400) {
  const r = paperRatio(quad, w, h);
  const wide = Math.max(dist(quad[0], quad[1]), dist(quad[3], quad[2])); const tall = Math.max(dist(quad[0], quad[3]), dist(quad[1], quad[2]));
  let W = Math.max(wide, tall / r); let H = W * r;
  const k = Math.min(1, max / Math.max(W, H)); W *= k; H *= k;
  return [Math.max(8, Math.round(W)), Math.max(8, Math.round(H))];
}

/** Flatten a quad of an RGBA picture into a w by h page. */
export function warp(src, sw, sh, quad, w, h) {
  const m = homography([[0, 0], [w, 0], [w, h], [0, h]], quad);
  const out = new Uint8ClampedArray(w * h * 4);
  if (!m) return out;
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    const px = x + 0.5; const py = y + 0.5; const d = m[6] * px + m[7] * py + m[8];
    const u = Math.min(sw - 1.001, Math.max(0, (m[0] * px + m[1] * py + m[2]) / d - 0.5)); const v = Math.min(sh - 1.001, Math.max(0, (m[3] * px + m[4] * py + m[5]) / d - 0.5));
    const x0 = u | 0; const y0 = v | 0; const fx = u - x0; const fy = v - y0; const i = (y0 * sw + x0) * 4; const j = i + sw * 4;
    const a = (1 - fx) * (1 - fy); const b = fx * (1 - fy); const c = (1 - fx) * fy; const e = fx * fy;
    out[o] = src[i] * a + src[i + 4] * b + src[j] * c + src[j + 4] * e; out[o + 1] = src[i + 1] * a + src[i + 5] * b + src[j + 1] * c + src[j + 5] * e; out[o + 2] = src[i + 2] * a + src[i + 6] * b + src[j + 2] * c + src[j + 6] * e; out[o + 3] = 255;
  }
  return out;
}
/** Quarter turns clockwise. */
export function rotate(px, w, h, turns) {
  const t = ((turns % 4) + 4) % 4;
  if (!t) return { px, w, h };
  const W = t % 2 ? h : w; const H = t % 2 ? w : h;
  const a = new Uint32Array(px.buffer, px.byteOffset, w * h); const b = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [X, Y] = t === 1 ? [h - 1 - y, x] : t === 2 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x]; b[Y * W + X] = a[y * w + x]; }
  return { px: new Uint8ClampedArray(b.buffer), w: W, h: H };
}
