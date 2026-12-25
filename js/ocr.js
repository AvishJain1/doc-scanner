// Reads the words on a page with Tesseract, which is loaded from this app's own folder the first time it's needed.
const at = (f) => new URL(`../vendor/ocr/${f}`, import.meta.url).href;
let ready = null; let watcher = () => {}; let idle = null;

async function load() {
  const { default: T } = await import('../vendor/ocr/tesseract.esm.min.js');
  return T.createWorker('eng', 1, { workerPath: at('worker.min.js'), workerBlobURL: false, corePath: at('tesseract-core-simd-lstm.wasm.js'), langPath: at('').replace(/\/$/, ''), cacheMethod: 'none', logger: (m) => watcher(m), errorHandler: () => {} });
}
/** Words with their boxes in the picture's own pixels, grouped into lines. */
export const tidy = (blocks) => (blocks || []).flatMap((b) => b.paragraphs.map((p, i) => ({ p, i }))).flatMap(({ p }) => p.lines.map((l, i) => ({ start: i === 0, words: l.words.filter((w) => w.text.trim() && w.confidence > 20).map((w) => ({ t: w.text.trim(), x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 })) }))).filter((l) => l.words.length);
export const plainText = (lines) => (lines || []).map((l, i) => (l.start && i ? '\n' : '') + l.words.map((w) => w.t).join(' ')).join('\n');

/** onStep gets { loading: true } while the reader arrives, then { part: 0 to 1 }. */
export async function read(blob, onStep = () => {}) {
  clearTimeout(idle); watcher = (m) => onStep(m.status === 'recognizing text' ? { part: m.progress } : { loading: true });
  onStep({ loading: true }); ready ||= load();
  try { const w = await ready; const { data } = await w.recognize(blob, {}, { text: false, blocks: true }); return tidy(data.blocks); } catch (e) { ready = null; throw e; } finally {
    // It holds a lot of memory, so let it go once nobody has used it for a minute.
    idle = setTimeout(async () => { const w = ready; ready = null; (await w?.catch(() => null))?.terminate(); }, 60000);
  }
}
