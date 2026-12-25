// Writes a PDF with one picture per page. No library: a PDF is objects, their offsets, and a trailer.
export const PAPER = { a4: [595.28, 841.89], letter: [612, 792] };
const hex = (t) => `<FEFF${[...Array(t.length).keys()].map((i) => t.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`.toUpperCase();
const stamp = (d) => `(D:${d.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z)`;

/** Where the picture goes. Sideways pages get sideways paper; "fit" makes the paper match the picture. */
export function layout(w, h, paper) {
  if (!PAPER[paper]) { const k = 841.89 / Math.max(w, h); return { page: [w * k, h * k], at: [0, 0, w * k, h * k] }; }
  const [a, b] = PAPER[paper]; const page = w > h ? [b, a] : [a, b]; const k = Math.min(page[0] / w, page[1] / h);
  return { page, at: [(page[0] - w * k) / 2, (page[1] - h * k) / 2, w * k, h * k] };
}
// How wide Helvetica's letters are, in thousandths, from space to ~. Needed to stretch hidden words over the picture of them.
const WIDE = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'.split(' ').map(Number);
const CP1252 = { '€': 128, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151 };
const codes = (t) => [...t].map((c) => { const n = CP1252[c] || c.codePointAt(0); return n < 256 ? n : 63; });
/** Invisible words laid over the picture, so the PDF can be searched and copied from. */
export function textLayer(lines, w, h, at) {
  const k = at[2] / w; const n = (v) => String(Math.round(v * 100) / 100); let out = 'BT 3 Tr\n';
  for (const l of lines) for (const x of l.words) {
    const c = codes(x.t); const size = Math.max(1, x.h * k); const natural = (c.reduce((a, b) => a + (WIDE[b - 32] || 556), 0) / 1000) * size;
    out += `/F ${n(size)} Tf ${n(((x.w * k) / natural) * 100)} Tz 1 0 0 1 ${n(at[0] + x.x * k)} ${n(at[1] + (h - x.y - x.h * 0.8) * k)} Tm <${[...c, 32].map((b) => b.toString(16).padStart(2, '0')).join('')}> Tj\n`;
  }
  return `${out}ET`;
}
/** pages: [{ w, h, jpeg: bytes } or { w, h, bits: zlib bytes }], each with optional `lines` of words -> PDF bytes */
export function makePdf(pages, { title = 'Scan', paper = 'a4', date = new Date() } = {}) {
  const enc = new TextEncoder(); const chunks = []; let size = 0; const at = [];
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); size += b.length; };
  const obj = (n, head, data) => { at[n] = size; put(`${n} 0 obj\n`); if (data) { put(`${head.replace('>>', `/Length ${data.length} >>`)}\nstream\n`); put(data); put('\nendstream'); } else put(head); put('\nendobj\n'); };
  const n = (v) => String(Math.round(v * 100) / 100);
  put('%PDF-1.5\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title ${hex(title)} /Producer (Flatbed) /CreationDate ${stamp(date)} >>`);
  const font = pages.some((p) => p.lines?.length) ? 4 + pages.length * 3 : 0;
  pages.forEach((p, i) => {
    const id = 4 + i * 3; const { page, at: r } = layout(p.w, p.h, paper);
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page[0])} ${n(page[1])}] /Resources << /XObject << /P ${id + 2} 0 R >>${p.lines?.length ? ` /Font << /F ${font} 0 R >>` : ''} >> /Contents ${id + 1} 0 R >>`);
    obj(id + 1, '<< >>', enc.encode(`q ${n(r[2])} 0 0 ${n(r[3])} ${n(r[0])} ${n(r[1])} cm /P Do Q${p.lines?.length ? `\n${textLayer(p.lines, p.w, p.h, r)}` : ''}`));
    obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} ${p.bits ? '/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode' : '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode'} >>`, p.bits || p.jpeg);
  });
  if (font) obj(font, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const xref = size;
  put(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
