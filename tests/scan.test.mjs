import test from 'node:test';
import assert from 'node:assert/strict';
import { tidy, plainText } from '../js/ocr.js';
import { inflateSync, deflateSync } from 'node:zlib';
import { homography, project, order, convex, paperRatio, outSize, warp, rotate, dist, area } from '../js/geometry.js';
import { detect, hull, toQuad } from '../js/detect.js';
import { apply, threshold, packBits } from '../js/filters.js';
import { makePdf, layout } from '../js/pdf.js';

const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} vs ${b}`);
/** A made-up photo: a page with lines of text on a desk, lit from one side, with noise. */
function scene(quad, { w = 320, h = 240, desk = 90, paper = 225, text = 50, noise = 10, shade = 0.35 } = {}) {
  const m = homography(quad.map(([x, y]) => [x * w, y * h]), [[0, 0], [100, 0], [100, 140], [0, 140]]); const g = new Float32Array(w * h); let s = 3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [u, v] = project(m, [x + 0.5, y + 0.5]); s = (s * 16807) % 2147483647; const inside = u > 0 && v > 0 && u < 100 && v < 140; const line = inside && u > 12 && u < 85 && v > 15 && v < 125 && v % 9 < 3 && (u * 7) % 5 < 3.4; g[y * w + x] = Math.max(0, (line ? text : inside ? paper : desk + 12 * Math.sin(x * 0.3)) * (1 - (shade * x) / w) + (s / 2147483647 - 0.5) * noise); }
  return [g, w, h];
}
test('a homography carries corners exactly and undoes itself', () => {
  const a = [[0, 0], [10, 1], [11, 12], [-1, 9]]; const b = [[3, 4], [50, 9], [44, 60], [2, 51]]; const m = homography(a, b); const back = homography(b, a);
  a.forEach((p, i) => { near(dist(project(m, p), b[i]), 0, 1e-8); near(dist(project(back, b[i]), p), 0, 1e-8); }); assert.equal(homography([[0, 0], [1, 1], [2, 2], [3, 3]], b), null);
});
test('corners are put in order; crossed shapes are refused', () => {
  const q = [[1, 1], [9, 2], [10, 9], [0, 8]]; assert.deepEqual(order([q[2], q[0], q[3], q[1]]), q); assert.ok(convex(q)); assert.ok(!convex([q[0], q[2], q[1], q[3]])); assert.equal(area(q), area([...q].reverse()));
});
test('finds the page in all sorts of photos', () => {
  const cases = { straight: [[[0.2, 0.1], [0.8, 0.1], [0.8, 0.9], [0.2, 0.9]]], tilted: [[[0.3, 0.12], [0.78, 0.2], [0.7, 0.88], [0.16, 0.76]]], angled: [[[0.3, 0.2], [0.7, 0.18], [0.88, 0.9], [0.1, 0.86]]], 'faint edges': [[[0.2, 0.15], [0.75, 0.1], [0.8, 0.85], [0.22, 0.9]], { desk: 178, paper: 222, noise: 6 }], 'dark page': [[[0.25, 0.1], [0.75, 0.12], [0.77, 0.9], [0.23, 0.88]], { desk: 210, paper: 60, text: 190 }], portrait: [[[0.2, 0.2], [0.8, 0.16], [0.85, 0.8], [0.15, 0.84]], { w: 240, h: 320 }] };
  for (const [name, [quad, o]] of Object.entries(cases)) { const r = detect(...scene(quad, o)); assert.ok(r, name); r.quad.forEach((c, i) => near(dist(c, quad[i]), 0, 0.02, name)); }
});
test('says so when there is no page', () => {
  let s = 9; const g = Float32Array.from({ length: 320 * 240 }, () => { s = (s * 16807) % 2147483647; return 120 + (s / 2147483647) * 20; }); assert.equal(detect(g, 320, 240), null); assert.equal(detect(new Float32Array(76800).fill(128), 320, 240), null);
});
test('a clipped or rounded corner still gives four corners', () => {
  const pts = [[10, 0], [100, 0], [100, 100], [0, 100], [0, 10], [50, 50]]; const q = order(toQuad(hull(pts))); near(dist(q[0], [0, 0]), 0, 1e-6); assert.equal(q.length, 4);
});
test('the true shape of a sheet seen at an angle', () => {
  // A camera of known focal length looks at an A4 sheet tipped 35 degrees one way and 20 the other.
  const f = 1100; const [a, b] = [0.61, 0.35]; const q = [[-1, -1.4142], [1, -1.4142], [1, 1.4142], [-1, 1.4142]].map(([x, y]) => { const y1 = y * Math.cos(a); let z = y * Math.sin(a); const x1 = x * Math.cos(b) + z * Math.sin(b); z = -x * Math.sin(b) + z * Math.cos(b) + 6; return [700 + (f * x1) / z, 500 + (f * y1) / z]; });
  near(paperRatio(q, 1400, 1000), 1.4142, 0.001); const flat = (dist(q[0], q[3]) + dist(q[1], q[2])) / (dist(q[0], q[1]) + dist(q[3], q[2])); assert.ok(Math.abs(flat - 1.4142) > 0.1, 'the lengths alone would be wrong');
  near(paperRatio([[0, 0], [100, 0], [100, 250], [0, 250]], 100, 250), 2.5, 0.01); const [w, h] = outSize([[0, 0], [4000, 0], [4000, 4000], [0, 4000]], 4000, 4000); assert.deepEqual([w, h], [2400, 2400]);
});
test('flattening and turning keep pixels where they belong', () => {
  const w = 40; const px = new Uint8ClampedArray(w * w * 4); for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) px.set([x * 6, y * 6, 0, 255], (y * w + x) * 4);
  const o = warp(px, w, w, [[10, 10], [30, 10], [30, 30], [10, 30]], 20, 20); assert.deepEqual([...o.slice(0, 2)], [60, 60]); assert.deepEqual([...o.slice(-4, -2)], [174, 174]);
  const two = new Uint8ClampedArray([1, 1, 1, 255, 2, 2, 2, 255]); const r = rotate(two, 2, 1, 1); assert.deepEqual([r.w, r.h, r.px[0], r.px[4]], [1, 2, 1, 2]); assert.deepEqual([...rotate(two, 2, 1, 2).px.slice(0, 1)], [2]); let t = { px, w, h: w }; for (let i = 0; i < 4; i++) t = rotate(t.px, t.w, t.h, 1); assert.deepEqual([...t.px], [...px]);
});
test('shadows go and ink stays, in every look', () => {
  const [g, w, h] = scene([[0, 0], [1, 0], [1, 1], [0, 1]], { shade: 0.6, noise: 4 }); const [ink] = scene([[0, 0], [1, 0], [1, 1], [0, 1]], { shade: 0, noise: 0 });
  for (const mode of ['clean', 'grey', 'bw']) { const px = new Uint8ClampedArray(w * h * 4); g.forEach((v, i) => px.set([v, v * 0.95, v * 0.75, 255], i * 4)); apply(px, w, h, mode); let paper = 0; let np = 0; let dark = 0; let nd = 0; ink.forEach((v, i) => { const [r, b] = [px[i * 4], px[i * 4 + 2]]; if (v > 200) { paper += r > 215 && b > 205 ? 1 : 0; np += 1; } else if (v < 60) { dark += r < 150 ? 1 : 0; nd += 1; } }); assert.ok(paper / np > 0.9, `${mode} paper ${paper / np}`); assert.ok(dark / nd > 0.9, `${mode} ink ${dark / nd}`); }
});
test('a blank page stays blank in black and white', () => { const px = new Uint8ClampedArray(60 * 60 * 4).fill(200); threshold(px, 60, 60); assert.ok(px.every((v, i) => i % 4 === 3 || v === 255)); });
test('bits are packed from the left with padded rows', () => { const px = new Uint8ClampedArray(9 * 2 * 4); px[0] = 255; px[8 * 4] = 255; px[(9 + 1) * 4] = 255; assert.deepEqual([...packBits(px, 9, 2)], [128, 128, 64, 0]); });
test('the PDF is well formed: every offset points at its object', () => {
  const bits = new Uint8Array(deflateSync(Buffer.from([128, 0]))); const pdf = Buffer.from(makePdf([{ w: 100, h: 50, jpeg: new Uint8Array([255, 216, 255, 217]) }, { w: 1, h: 2, bits }], { title: 'Café (1)', date: new Date(0) })); const t = pdf.toString('latin1');
  assert.ok(t.startsWith('%PDF-1.5') && t.endsWith('%%EOF\n')); const start = Number(t.match(/startxref\n(\d+)/)[1]); assert.equal(t.slice(start, start + 4), 'xref');
  const offs = [...t.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1])); assert.equal(offs.length, 9); offs.forEach((o, i) => assert.ok(t.slice(o).startsWith(`${i + 1} 0 obj`)));
  for (const m of t.matchAll(/\/Length (\d+) >>\nstream\n/g)) assert.equal(t.slice(m.index + m[0].length + Number(m[1])).slice(0, 10), '\nendstream'); assert.ok(t.includes('/Count 2') && t.includes('<FEFF00430061006600E9'));
  const at = t.indexOf('stream\n', t.indexOf('/FlateDecode')) + 7; assert.deepEqual([...inflateSync(pdf.subarray(at, at + bits.length))], [128, 0]);
});
test('pages sit centred on the paper, sideways when they are wide', () => { const l = layout(2000, 1000, 'a4'); assert.ok(l.page[0] > l.page[1]); near(l.at[1] * 2 + l.at[3], l.page[1], 1e-6); assert.deepEqual(layout(100, 200, 'fit').page.map(Math.round), [421, 842]); });

test('words are laid invisibly over the picture, and only when there are some', () => {
  const lines = [{ start: true, words: [{ t: 'Café', x: 10, y: 20, w: 40, h: 10 }, { t: '“Hi”', x: 60, y: 20, w: 30, h: 10 }] }]; const t = Buffer.from(makePdf([{ w: 100, h: 100, jpeg: new Uint8Array([255, 216]), lines }, { w: 10, h: 10, jpeg: new Uint8Array([255, 216]), lines: [] }], { paper: 'fit' })).toString('latin1');
  assert.ok(t.includes('3 Tr') && t.includes('<436166e920> Tj') && t.includes('<9348699420> Tj')); assert.equal(t.split('/BaseFont').length, 2); assert.equal(t.split('/Font <<').length, 2); const start = Number(t.match(/startxref\n(\d+)/)[1]); [...t.slice(start).matchAll(/(\d{10}) 00000 n /g)].forEach((m, i) => assert.ok(t.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
  for (const m of t.matchAll(/\/Length (\d+) >>\nstream\n/g)) assert.equal(t.slice(m.index + m[0].length + Number(m[1])).slice(0, 10), '\nendstream');
});
test('reader output becomes tidy lines and text', () => {
  const w = (text, confidence = 90) => ({ text, confidence, bbox: { x0: 1, y0: 2, x1: 5, y1: 8 } }); const blocks = [{ paragraphs: [{ lines: [{ words: [w('Dear'), w('you')] }, { words: [w('~', 5)] }] }, { lines: [{ words: [w('Bye')] }] }] }]; const l = tidy(blocks);
  assert.equal(plainText(l), 'Dear you\n\nBye'); assert.deepEqual(l[0].words[0], { t: 'Dear', x: 1, y: 2, w: 4, h: 6 }); assert.deepEqual(tidy(null), []); assert.equal(plainText(null), '');
});
test('the text reader ships with its licences', async () => { const { existsSync } = await import('node:fs'); for (const f of ['tesseract.esm.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'eng.traineddata.gz', 'LICENSE-APACHE-2.0.txt', 'README.md']) assert.ok(existsSync(new URL(`../vendor/ocr/${f}`, import.meta.url)), f); });
