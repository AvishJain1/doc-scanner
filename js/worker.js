// The heavy lifting, away from the page so it never stutters.
import { warp, rotate, outSize } from './geometry.js';
import { detect, toGrey } from './detect.js';
import { apply, packBits } from './filters.js';

async function pixels(source, max) {
  const img = source instanceof ImageBitmap ? source : await createImageBitmap(source);
  const k = Math.min(1, max / Math.max(img.width, img.height)); const w = Math.max(1, Math.round(img.width * k)); const h = Math.max(1, Math.round(img.height * k));
  const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h); img.close();
  return { px: g.getImageData(0, 0, w, h).data, w, h };
}
async function jpeg(px, w, h, max, quality) {
  const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
  const k = Math.min(1, max / Math.max(w, h)); if (k === 1) return c.convertToBlob({ type: 'image/jpeg', quality });
  const s = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); const g = s.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, s.width, s.height); return s.convertToBlob({ type: 'image/jpeg', quality });
}
const jobs = {
  async detect({ source }) { const { px, w, h } = await pixels(source, 320); return detect(toGrey(px), w, h); },
  /** Bring a photo down to a sensible size and turn it the right way up. */
  async prepare({ source }) { const { px, w, h } = await pixels(source, 3000); return { blob: await jpeg(px, w, h, 3000, 0.92), w, h }; },
  async process({ source, quad, mode, tone, rot }) {
    const { px, w, h } = await pixels(source, 3000); const q = quad.map(([x, y]) => [x * w, y * h]); const [W, H] = outSize(q, w, h);
    const r = rotate(apply(warp(px, w, h, q, W, H), W, H, mode, tone), W, H, rot);
    return { out: await jpeg(r.px, r.w, r.h, 2400, mode === 'photo' ? 0.9 : 0.85), thumb: await jpeg(r.px, r.w, r.h, 480, 0.8), w: r.w, h: r.h };
  },
  /** Black and white pages go into the PDF as single bits: sharper than a JPEG and much smaller. */
  async bits({ source }) { const { px, w, h } = await pixels(source, 1e5); return { w, h, bits: new Uint8Array(await new Response(new Blob([packBits(px, w, h)]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()) }; },
};
let queue = Promise.resolve();
onmessage = ({ data: { id, job, args } }) => { queue = queue.then(async () => { try { postMessage({ id, result: await jobs[job](args) }); } catch (e) { postMessage({ id, error: e.message }); } }); };
