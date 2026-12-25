import { $, $$, h, raw, render, icon, toast, sheet, menu, download, pickFiles, applyTheme, segmented, isTyping, registerServiceWorker } from './ui.js';
import { openDb } from './idb.js';
import { uid, toKey, prettyDate, clamp } from './dates.js';
import { MODES } from './filters.js';
import { makePdf } from './pdf.js';
import { read, plainText } from './ocr.js';
import { convex, dist } from './geometry.js';
import { samplePhoto } from './sample.js';
import { setupTour, tourRow } from './tour.js';
import { TOUR } from './steps.js';

const db = openDb('flatbed', ['docs', 'pages']);
const app = $('#app');
const docs = new Map(); const pages = new Map();
const prefs = { theme: 'auto', paper: 'a4', mode: 'clean', auto: false, ...JSON.parse(localStorage['flatbed.prefs'] || '{}') };
const setPref = (k, v) => { prefs[k] = v; try { localStorage['flatbed.prefs'] = JSON.stringify(prefs); } catch { /* only preferences */ } };
const go = (path, swap) => { if (location.hash !== `#/${path}`) history[swap ? 'replaceState' : 'pushState'](null, '', `#/${path}`); scrollTo(0, 0); route(); };
const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];
const plural = (n, w) => `${n} ${n === 1 ? w : `${w}s`}`;

/* ---------- The worker ---------- */
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const waiting = new Map(); let calls = 0;
worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w.no(new Error(data.error)); else w.ok(data.result); };
const call = (job, args, move = []) => new Promise((ok, no) => { waiting.set(++calls, { ok, no }); worker.postMessage({ id: calls, job, args }, move); });

/* ---------- Storage ---------- */
const failed = () => toast('Couldn’t save. The device may be out of space.', { timeout: 8000 });
const saveDoc = (d) => { d.updated = Date.now(); docs.set(d.id, d); return db.put('docs', d.id, d).catch(failed); };
const savePage = (p) => { pages.set(p.id, p); return db.put('pages', p.id, p).catch(failed); };
const urls = new Map();
const url = (p, k) => { const key = `${p.id}${k}${p.rev}`; if (!urls.has(key)) urls.set(key, URL.createObjectURL(p[k])); return urls.get(key); };
const freeUrls = () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); };
const newDoc = async () => { const d = { id: uid(), name: `Scan ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`, created: Date.now(), pages: [] }; const same = [...docs.values()].filter((x) => x.name === d.name || x.name.startsWith(`${d.name} (`)).length; if (same) d.name += ` (${same + 1})`; await saveDoc(d); navigator.storage?.persist?.(); return d; };
async function develop(p) { const r = await call('process', { source: p.src, quad: p.quad, mode: p.mode, tone: p.tone, rot: p.rot }); Object.assign(p, r, { rev: (p.rev || 0) + 1, lines: null }); await savePage(p); return p; }
/** Take a photo in: tidy it, find the page, flatten it, add it to the document. */
async function addPhoto(d, blob, quad) {
  const { blob: src } = await call('prepare', { source: blob });
  const found = quad || (await call('detect', { source: src }))?.quad;
  const p = { id: uid(), src, quad: found || FULL, found: !!found, mode: prefs.mode, tone: 0, rot: 0 };
  await develop(p); d.pages.push(p.id); await saveDoc(d); return p;
}
async function addFiles(files, d) {
  const list = files.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|avif)$/i.test(f.name)); if (!list.length) { if (files.length) toast('Those aren’t pictures'); return; }
  const doc = d || await newDoc(); beam(true); let bad = 0; let last = null; let missed = 0;
  for (const f of list) { try { last = await addPhoto(doc, f); if (!last.found) missed += 1; } catch { bad += 1; } }
  beam(false);
  if (bad) toast(`${plural(bad, 'picture')} couldn’t be opened`);
  if (!doc.pages.length) { await db.del('docs', doc.id); docs.delete(doc.id); route(); return; }
  if (list.length === 1 && last) go(`p/${doc.id}/${last.id}`); else go(`d/${doc.id}`);
  if (missed) toast(list.length === 1 ? 'Couldn’t see the edges of the page, so the whole photo was kept.' : `The edges weren’t clear on ${plural(missed, 'page')}. Check those.`, { timeout: 6000 });
}
const beam = (on) => { $$('.beam').forEach((b) => b.remove()); if (on) ($('.stage .frame') || $('.stage') || $('.bed'))?.insertAdjacentHTML('beforeend', '<div class="beam" role="status" aria-label="Scanning"></div>'); };

/* ---------- Library and document ---------- */
const ruler = () => h`<div class="nums" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => h`<span style="left:${(i + 1) * 50}px">${i + 1}</span>`)}</div>`;
const PICTURE = '<svg viewBox="0 0 260 340" aria-hidden="true"><path d="M20 20h180l40 40v260H20z" fill="#F4F7F6"/><path d="M200 20v40h40z" fill="#C3CECE"/><path d="M50 90h120M50 118h160M50 146h160M50 174h96" stroke="#9FACAE" stroke-width="7" stroke-linecap="round"/><path d="M-10 228h280" stroke="#5CF2CC" stroke-width="26" opacity=".35"/><path d="M-10 228h280" stroke="#D9FFF4" stroke-width="6"/></svg>';
let find = '';
function library() {
  const list = [...docs.values()].sort((a, b) => b.updated - a.updated);
  const draw = () => list.filter((d) => `${d.name} ${d.pages.map((id) => plainText(pages.get(id)?.lines)).join(' ')}`.toLowerCase().includes(find.trim().toLowerCase())).map((d) => { const p = pages.get(d.pages[0]); return h`<a class="doc" href="#/d/${d.id}"><div class="stack"><div>${d.pages.length > 2 ? raw('<i class="under u2"></i>') : ''}${d.pages.length > 1 ? raw('<i class="under u1"></i>') : ''}${p ? h`<img src="${url(p, 'thumb')}" alt="">` : ''}</div></div><b>${d.name}</b><small>${plural(d.pages.length, 'page')}, ${prettyDate(toKey(new Date(d.updated)))}</small></a>`; });
  render(app, h`<div class="shell"><header class="top"><a class="brand" href="#/">Flatbed</a>${list.length > 5 ? h`<input type="search" id="find" value="${find}" placeholder="Search" aria-label="Search scans" style="width:180px">` : ''}${list.length ? h`<button class="btn" data-do="import" aria-label="Import">${icon('image')}<span class="lbl">Import</span></button><button class="btn primary" data-do="scan">${icon('camera')}Scan</button>` : ''}<button class="icon-btn" data-do="settings" aria-label="Settings" title="Settings">${icon('gear')}</button></header>
    <main class="bed">${ruler()}${list.length ? h`<div class="docs">${draw()}</div>` : h`<div class="empty"><h1>Lay something on the glass.</h1><p>Take a photo of a letter, receipt or form. Flatbed finds the page, straightens it, removes the shadows and makes a PDF. Nothing leaves your device.</p><div class="row wrap"><button class="btn primary" data-do="scan">${icon('camera')}Scan</button><button class="btn" data-do="import">${icon('image')}Import photos</button><button class="btn" data-do="sample">Try a sample</button></div></div>${raw(PICTURE)}`}</main></div>`);
  $('#find')?.addEventListener('input', (e) => { find = e.target.value; render($('.docs'), draw()); });
}
function docView(d) {
  render(app, h`<div class="shell"><header class="top"><a class="icon-btn" href="#/" aria-label="All scans">${icon('left')}</a><input class="title" value="${d.name}" aria-label="Name" maxlength="80"><button class="btn" data-do="words" aria-label="Read text">${icon('text')}<span class="lbl">Read text</span></button>${canShare() ? h`<button class="btn" data-do="share" aria-label="Share">${icon('share')}<span class="lbl">Share</span></button>` : ''}<button class="btn primary" data-do="pdf" ${d.pages.length ? '' : 'disabled'}>${icon('pdf')}Save PDF</button><button class="icon-btn" data-do="docmenu" aria-label="More">${icon('more')}</button></header>
    <main class="bed">${ruler()}<div class="pages">${d.pages.map((id, i) => { const p = pages.get(id); return h`<div class="page" data-id="${id}"><button class="pg" data-page="${id}" aria-label="Edit page ${i + 1}"><img src="${url(p, 'thumb')}" alt=""></button><div class="bar"><span class="num">${i + 1}</span><span><button class="icon-btn grip" data-grip aria-label="Move page ${i + 1}. Use the arrow keys." title="Drag to reorder">${icon('hand')}</button><button class="icon-btn" data-pagemenu="${id}" aria-label="Page ${i + 1} options">${icon('more')}</button></span></div></div>`; })}<button class="addpg" data-do="addpages">${icon('plus')}Add pages</button></div></main></div>`);
  $('.title').addEventListener('change', (e) => { d.name = e.target.value.trim() || d.name; e.target.value = d.name; saveDoc(d); });
  $('.title').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
}
const here = () => docs.get(location.hash.split('/')[2]);
async function buildPdf(d) {
  const list = [];
  for (const id of d.pages) { const p = pages.get(id); list.push({ ...(p.mode === 'bw' ? await call('bits', { source: p.out }) : { w: p.w, h: p.h, jpeg: new Uint8Array(await p.out.arrayBuffer()) }), lines: p.lines }); }
  return makePdf(list, { title: d.name, paper: prefs.paper });
}
const fileName = (d, ext) => `${d.name.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Scan'}.${ext}`;
const canShare = () => { try { return !!navigator.canShare?.({ files: [new File([''], 'a.pdf', { type: 'application/pdf' })] }); } catch { return false; } };
const busy = async (fn) => { beam(true); try { return await fn(); } catch { toast('That didn’t work. Try again.'); return null; } finally { beam(false); } };
async function removePage(d, id) {
  const at = d.pages.indexOf(id); const p = pages.get(id); d.pages.splice(at, 1); await saveDoc(d); await db.del('pages', id); pages.delete(id);
  toast('Page deleted', { action: 'Undo', onAction: async () => { await savePage(p); if (!docs.has(d.id)) return; d.pages.splice(at, 0, id); await saveDoc(d); route(); } });
}
async function removeDoc(d) {
  const mine = d.pages.map((id) => pages.get(id)); await db.del('docs', d.id); docs.delete(d.id); for (const p of mine) { pages.delete(p.id); await db.del('pages', p.id); } go('');
  toast(`${d.name} deleted`, { action: 'Undo', onAction: async () => { for (const p of mine) await savePage(p); await saveDoc(d); route(); } });
}
/** Drag by the handle. The other pages move aside as you go. */
function dragPage(e, grip) {
  const el = grip.closest('.page'); const box = el.parentElement; const d = here(); el.classList.add('drag'); grip.setPointerCapture(e.pointerId);
  const move = (ev) => { const over = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList?.contains('page') && x !== el); if (!over) return; const list = $$('.page', box); if (list.indexOf(over) > list.indexOf(el)) over.after(el); else over.before(el); };
  const end = () => { grip.removeEventListener('pointermove', move); el.classList.remove('drag'); d.pages = $$('.page', box).map((x) => x.dataset.id); saveDoc(d); docView(d); };
  grip.addEventListener('pointermove', move); grip.addEventListener('lostpointercapture', end, { once: true });
}

/* ---------- Words ---------- */
async function words(d) {
  let open = true; const todo = d.pages.filter((id) => !pages.get(id).lines);
  const sh = sheet({ title: 'Text in this scan', className: 'wide', body: h`<div id="wb"></div>`, onClose: () => { open = false; } }); const body = $('#wb', sh.el);
  if (todo.length) {
    render(body, h`<p id="ws" role="status">Getting ready</p><div class="track"><i></i></div><p class="muted" style="margin-top:12px">Your pages stay on this device. The first time, Flatbed fetches its reader (about 7 MB), then works offline.</p>`);
    for (const [i, id] of todo.entries()) {
      const p = pages.get(id); const rev = p.rev;
      try {
        const lines = await read(p.out, (s) => { if (!open) return; $('#ws', body).textContent = s.loading ? 'Getting the reader' : todo.length > 1 ? `Reading page ${i + 1} of ${todo.length}` : 'Reading the page'; $('.track i', body).style.width = `${((i + (s.part || 0)) / todo.length) * 100}%`; });
        if (pages.get(id) === p && p.rev === rev) { p.lines = lines; await savePage(p); }
      } catch { if (open) render(body, h`<p>${navigator.onLine ? 'The text couldn’t be read in this browser. It needs a recent version of Chrome, Edge, Firefox or Safari.' : 'You’re offline. Connect once to fetch the reader, and it will work offline after that.'}</p>`); return; }
      if (!open) return;
    }
  }
  const text = d.pages.map((id) => plainText(pages.get(id)?.lines)).filter(Boolean).join('\n\n');
  if (!text) { render(body, h`<p>No text found. Reading works best on printed English, with the page flat and in focus.</p>`); return; }
  render(body, h`<textarea id="wt" rows="14" aria-label="Text" spellcheck="false">${text}</textarea><p class="muted" style="margin:8px 0 14px">PDFs you save can now be searched, and you can copy text from them.</p><div class="row wrap"><button class="btn primary" data-w="copy">${icon('copy')}Copy</button><button class="btn" data-w="save">Save as text</button></div>`);
  body.addEventListener('click', async (e) => { const w = e.target.closest('[data-w]')?.dataset.w; const t = $('#wt', body); if (w === 'copy') { try { await navigator.clipboard.writeText(t.value); toast('Copied'); } catch { t.select(); toast('Press Ctrl C to copy'); } } if (w === 'save') download(fileName(d, 'txt'), t.value, 'text/plain'); });
}

/* ---------- Backup ---------- */
const toUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
/** The original photos and what was done to them. Restoring scans them again, which keeps the file small. */
async function backup() {
  const out = []; for (const d of docs.values()) { const list = []; for (const id of d.pages) { const { src, quad, found, mode, tone, rot, lines } = pages.get(id); list.push({ id, quad, found, mode, tone, rot, lines: lines || null, photo: await toUrl(src) }); } out.push({ ...d, pages: list }); }
  download(`flatbed-backup-${toKey(new Date())}.json`, JSON.stringify({ app: 'flatbed', v: 1, docs: out }), 'application/json');
}
async function restore() {
  const [f] = await pickFiles('.json,application/json'); if (!f) return; let data;
  try { data = JSON.parse(await f.text()); if (data.app !== 'flatbed' || !Array.isArray(data.docs)) throw new Error(); } catch { toast('That isn’t a Flatbed backup'); return; }
  let n = 0; let bad = 0; beam(true);
  for (const x of data.docs) {
    const d = { id: String(x.id), name: String(x.name || 'Scan').slice(0, 80), created: Number(x.created) || Date.now(), pages: [] };
    for (const y of x.pages || []) try {
      if (!/^data:image\//.test(y.photo)) throw new Error(); const quad = (y.quad || FULL).map((c) => [clamp(Number(c[0]), 0, 1), clamp(Number(c[1]), 0, 1)]); if (quad.length !== 4 || !convex(quad)) throw new Error();
      const p = { id: String(y.id), src: await (await fetch(y.photo)).blob(), quad, found: !!y.found, seen: true, mode: MODES.some(([k]) => k === y.mode) ? y.mode : 'clean', tone: clamp(Number(y.tone) || 0, -1, 1), rot: (Number(y.rot) || 0) % 4 };
      await develop(p); if (Array.isArray(y.lines)) { p.lines = y.lines; await savePage(p); } d.pages.push(p.id);
    } catch { bad += 1; }
    if (d.pages.length) { await saveDoc(d); n += 1; }
  }
  beam(false); route(); toast(`${plural(n, 'scan')} restored${bad ? `. ${plural(bad, 'page')} couldn’t be read` : ''}`);
}

/* ---------- Page editor ---------- */
let ed = null;
function editor(d, p) {
  ed = { d, p, quad: p.quad.map((q) => [...q]), view: !p.found && !p.seen ? 'edges' : 'result' };
  render(app, h`<div class="edit"><header><a class="icon-btn" href="#/d/${d.id}" aria-label="Back to document">${icon('left')}</a><span class="where">Page ${d.pages.indexOf(p.id) + 1} of ${d.pages.length}</span>${segmented('view', ed.view, [['result', 'Page'], ['edges', 'Edges']])}<button class="icon-btn" data-do="turn" aria-label="Rotate" title="Rotate (R)">${icon('rotate')}</button><button class="icon-btn" data-do="droppage" aria-label="Delete page" title="Delete page">${icon('trash')}</button></header><div class="stage"></div><footer></footer></div>`);
  drawEditor();
}
/** Fit a picture inside the stage by hand, because the corner handles need its exact box. */
async function fitImg(img) { await img.decode().catch(() => {}); const s = $('.stage'); if (!s || !img.isConnected) return; const c = getComputedStyle(s); const W = s.clientWidth - parseFloat(c.paddingLeft) * 2; const H = s.clientHeight - parseFloat(c.paddingTop) * 2; const k = Math.min(W / img.naturalWidth, H / img.naturalHeight); img.style.width = `${img.naturalWidth * k}px`; img.style.height = `${img.naturalHeight * k}px`; }
async function drawEditor() {
  const { p, view } = ed; $$('[data-seg=view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.value === view));
  if (view === 'result') {
    render($('.stage'), h`<div class="frame"><img src="${url(p, 'out')}" alt="The scanned page"></div>`);
    render($('.edit > footer'), h`<div class="modes" role="group" aria-label="Look">${MODES.map(([k, l]) => h`<button data-mode="${k}" aria-pressed="${k === p.mode}">${k === 'bw' ? h`<span aria-hidden="true">B&W</span><span class="vh">${l}</span>` : l}</button>`)}</div><label class="tone">Lighter<input type="range" id="tone" min="-1" max="1" step="0.1" value="${p.tone}" aria-label="Darkness">Darker</label>`);
    fitImg($('.frame img'));
  } else {
    render($('.stage'), h`<div class="frame crop"><img src="${url(p, 'src')}" alt="The original photo"><svg viewBox="0 0 1 1" preserveAspectRatio="none"><path class="out" fill-rule="evenodd"/><path class="edge"/></svg>${[0, 1, 2, 3].map((i) => h`<button class="knob side" data-side="${i}" aria-label="${['Top', 'Right', 'Bottom', 'Left'][i]} edge"></button>`)}${[0, 1, 2, 3].map((i) => h`<button class="knob" data-knob="${i}" aria-label="${['Top left', 'Top right', 'Bottom right', 'Bottom left'][i]} corner. Use the arrow keys."></button>`)}</div>`);
    render($('.edit > footer'), h`<button class="btn" data-do="find">Find the edges</button><button class="btn" data-do="whole">Use the whole photo</button><button class="btn primary" data-do="usecrop">Done</button>`);
    await fitImg($('.frame img')); drawQuad();
  }
}
function drawQuad() {
  if (!$('.frame.crop')) return; const q = ed.quad; const path = `M${q.map((c) => c.join(' ')).join('L')}Z`;
  $('.frame .out').setAttribute('d', `M0 0H1V1H0Z${path}`); $('.frame .edge').setAttribute('d', path);
  const put = (el, [x, y]) => { el.style.left = `${x * 100}%`; el.style.top = `${y * 100}%`; };
  $$('[data-knob]').forEach((k) => put(k, q[+k.dataset.knob])); $$('[data-side]').forEach((k) => { const a = q[+k.dataset.side]; const b = q[(+k.dataset.side + 1) % 4]; put(k, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); });
}
const tryQuad = (q) => { const c = q.map(([x, y]) => [clamp(x, 0, 1), clamp(y, 0, 1)]); if (!convex(c)) return; ed.quad = c; drawQuad(); };
const nudge = (el, dx, dy, from = ed.quad) => { const ids = el.dataset.knob ? [+el.dataset.knob] : [+el.dataset.side, (+el.dataset.side + 1) % 4]; tryQuad(from.map((c, i) => (ids.includes(i) ? [c[0] + dx, c[1] + dy] : c))); };
function dragKnob(e, knob) {
  const box = $('.frame').getBoundingClientRect(); const from = ed.quad.map((c) => [...c]); const x0 = e.clientX; const y0 = e.clientY; knob.setPointerCapture(e.pointerId); let loupe = null; const img = $('.frame img');
  if (knob.dataset.knob) { loupe = document.createElement('div'); loupe.className = 'loupe'; loupe.innerHTML = `<img src="${img.src}" alt="" style="position:absolute;max-width:none;width:${box.width * 2.5}px;height:${box.height * 2.5}px">`; $('.frame').append(loupe); }
  const show = () => { if (!loupe) return; const [x, y] = ed.quad[+knob.dataset.knob]; const px = x * box.width; const py = y * box.height; loupe.style.left = `${clamp(px - 66, 0, Math.max(0, box.width - 132))}px`; loupe.style.top = `${py > 190 ? py - 180 : py + 50}px`; loupe.firstElementChild.style.transform = `translate(${63 - px * 2.5}px, ${63 - py * 2.5}px)`; };
  const move = (ev) => { nudge(knob, (ev.clientX - x0) / box.width, (ev.clientY - y0) / box.height, from); show(); }; show();
  knob.addEventListener('pointermove', move); knob.addEventListener('lostpointercapture', () => { knob.removeEventListener('pointermove', move); loupe?.remove(); }, { once: true });
}
let working = Promise.resolve();
/** Re-scan the page with its new settings. Fast changes collapse into the latest one. */
function rescan() { const e = ed; const n = e.turn = (e.turn || 0) + 1; working = working.then(async () => { if (n !== e.turn) return; if (ed === e) beam(true); try { await develop(e.p); await saveDoc(e.d); } catch { toast('That didn’t work. Try again.'); } if (ed === e) { beam(false); if (e.view === 'result') drawEditor(); } }); return working; }
const useCrop = () => { const { p, quad } = ed; const same = p.quad.every((c, i) => dist(c, quad[i]) < 1e-6); p.quad = quad.map((c) => [...c]); p.seen = true; ed.view = 'result'; drawEditor(); if (!same) rescan(); };

/* ---------- Camera ---------- */
let cam = null;
async function camera(id) {
  const me = cam = { id, n: 0, quad: null, still: 0, armed: true };
  render(app, h`<div class="cam"><header><button class="icon-btn" data-do="camdone" aria-label="Close camera">${icon('close')}</button><span class="grow" id="say" role="status">Starting the camera</span><button class="btn small quiet" data-do="auto" aria-pressed="${prefs.auto}">${prefs.auto ? 'Automatic' : 'Manual'}</button></header><div class="view"><div class="lens"><video playsinline muted autoplay></video><svg viewBox="0 0 1 1" preserveAspectRatio="none"><polygon/></svg></div></div><footer><button class="last" data-do="camdone" aria-label="Pages so far"></button><button class="shutter" data-do="shoot" aria-label="Take photo" disabled></button><button class="btn primary" data-do="camdone" hidden>Done</button></footer></div>`);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 3840 }, height: { ideal: 2160 } } });
    if (cam !== me) { stream.getTracks().forEach((t) => t.stop()); return; }
    me.stream = stream; const v = $('.cam video'); v.srcObject = stream; await v.play(); $('.shutter').disabled = false; watch(me, v);
  } catch (e) { if (cam !== me) return; render($('.cam .view'), h`<div style="max-width:420px;padding:20px"><h2>${e.name === 'NotAllowedError' ? 'The camera is blocked' : 'No camera here'}</h2><p style="margin:10px 0 18px">${e.name === 'NotAllowedError' ? 'Allow it for this site in your browser’s settings, or bring in photos you’ve already taken.' : 'You can bring in photos you’ve already taken.'}</p><button class="btn primary" data-do="import">Import photos</button></div>`); $('#say').textContent = ''; }
}
async function watch(me, v) {
  while (cam === me) {
    let q = null; try { const b = await createImageBitmap(v, { resizeWidth: 320, resizeHeight: Math.max(1, Math.round((320 * v.videoHeight) / v.videoWidth)) }); q = (await call('detect', { source: b }, [b]))?.quad || null; } catch { /* a frame that isn't ready yet */ }
    if (cam !== me) return;
    const moved = q && me.quad ? Math.max(...q.map((c, i) => dist(c, me.quad[i]))) : 1; me.quad = q; me.still = q && moved < 0.014 ? me.still + 1 : 0; if (!q || moved > 0.08) me.armed = true;
    $('.cam polygon')?.setAttribute('points', q ? q.map((c) => c.join(',')).join(' ') : ''); if (!me.busy) $('#say').textContent = q ? (prefs.auto ? 'Hold still' : 'Page found') : 'Point at a page';
    if (prefs.auto && me.still >= 7 && me.armed && !me.busy) { me.armed = false; shoot(); }
    await new Promise((r) => { setTimeout(r, 130); });
  }
}
async function shoot() {
  const me = cam; const v = $('.cam video'); if (!me?.stream || me.busy) return; me.busy = true; me.armed = false; $('.lens').classList.add('flash'); setTimeout(() => $('.lens')?.classList.remove('flash'), 260); $('#say').textContent = 'Scanning'; navigator.vibrate?.(20);
  try {
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); const blob = await (await fetch(c.toDataURL('image/jpeg', 0.93))).blob();
    const d = docs.get(me.id) || await newDoc(); me.id = d.id; const p = await addPhoto(d, blob); me.n += 1;
    if (cam === me) { render($('.cam .last'), h`<img src="${url(p, 'thumb')}" alt="">`); const b = $('.cam .btn.primary'); b.hidden = false; b.textContent = `Done (${me.n})`; }
  } catch { toast('That photo didn’t work. Try again.'); }
  me.busy = false;
}
function stopCam() { cam?.stream?.getTracks().forEach((t) => t.stop()); cam = null; }

function settings() {
  const sh = sheet({ title: 'Settings', body: h`<div class="settings">${tourRow}<div class="setting"><b>Theme</b>${segmented('theme', prefs.theme, [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])}</div><div class="setting"><div><b>PDF paper</b><p>“Match” makes each sheet the shape of its scan.</p></div>${segmented('paper', prefs.paper, [['a4', 'A4'], ['letter', 'Letter'], ['fit', 'Match']])}</div><div class="setting"><b>New pages are</b>${segmented('mode', prefs.mode, [['clean', 'Colour'], ['grey', 'Grey'], ['bw', 'B&W'], ['photo', 'Photo']])}</div><div class="setting"><div><b>Where scans live</b><p>Only in this browser. Clearing its data deletes them, so keep a copy of anything that matters.</p></div><div class="row"><button class="btn small" data-x="backup" ${docs.size ? '' : 'disabled'}>Back up</button><button class="btn small" data-x="restore">Restore</button></div></div></div>` });
  sh.el.addEventListener('click', (e) => { const x = e.target.closest('[data-x]')?.dataset.x; if (x) { sh.close(); (x === 'backup' ? backup : restore)(); return; } const b = e.target.closest('[data-seg]'); if (!b) return; setPref(b.dataset.seg, b.dataset.value); $$(`[data-seg=${b.dataset.seg}]`, sh.el).forEach((y) => y.setAttribute('aria-pressed', y === b)); applyTheme(prefs.theme); });
}

/* ---------- Events ---------- */
const act = {
  settings, words: () => words(here()), scan: () => go('scan'), import: async () => { const d = cam ? docs.get(cam.id) : null; const f = await pickFiles('image/*', { multiple: true }); if (f.length) addFiles(f, d); }, sample: async () => { beam(true); await new Promise((r) => { setTimeout(r, 60); }); addFiles([new File([await samplePhoto()], 'sample.jpg', { type: 'image/jpeg' })]); },
  addpages: (t) => menu(t, [{ label: 'Scan with the camera', icon: 'camera', run: () => go(`scan/${here().id}`) }, { label: 'Import photos', icon: 'image', run: async () => addFiles(await pickFiles('image/*', { multiple: true }), here()) }]),
  pdf: () => { const d = here(); return busy(async () => { download(fileName(d, 'pdf'), await buildPdf(d), 'application/pdf'); toast('PDF saved'); }); },
  share: async () => { const d = here(); const bytes = await busy(() => buildPdf(d)); if (bytes) navigator.share({ files: [new File([bytes], fileName(d, 'pdf'), { type: 'application/pdf' })], title: d.name }).catch(() => {}); },
  docmenu: (t) => { const d = here(); menu(t, [{ label: 'Save as pictures', icon: 'image', run: async () => { for (const [i, id] of d.pages.entries()) { download(fileName({ name: `${d.name} ${i + 1}` }, 'jpg'), pages.get(id).out, 'image/jpeg'); await new Promise((r) => { setTimeout(r, 250); }); } } }, { label: 'Make every page black and white', icon: 'text', run: () => busy(async () => { for (const id of d.pages) { const p = pages.get(id); if (p.mode !== 'bw') { p.mode = 'bw'; await develop(p); } } await saveDoc(d); route(); }) }, { label: 'Delete', icon: 'trash', danger: true, run: () => removeDoc(d) }]); },
  turn: () => { ed.p.rot = (ed.p.rot + 1) % 4; ed.view = 'result'; rescan(); }, droppage: async () => { const { d, p } = ed; ed = null; await removePage(d, p.id); go(`d/${d.id}`, true); },
  find: async () => { const e = ed; beam(true); const r = await call('detect', { source: e.p.src }).catch(() => null); if (ed !== e) return; beam(false); if (r) { e.quad = r.quad; drawQuad(); } else toast('Couldn’t see the edges. Drag the corners onto them.'); }, whole: () => { ed.quad = FULL.map((c) => [...c]); drawQuad(); }, usecrop: useCrop,
  shoot, camdone: () => { const d = docs.get(cam?.id); go(d?.pages.length ? `d/${d.id}` : '', true); }, auto: (t) => { setPref('auto', !prefs.auto); t.textContent = prefs.auto ? 'Automatic' : 'Manual'; t.setAttribute('aria-pressed', prefs.auto); toast(prefs.auto ? 'Takes the photo when the page is still' : 'You press the button'); },
};
app.addEventListener('click', (e) => {
  const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
  if (d.do) act[d.do](t);
  if (d.page) go(`p/${here().id}/${d.page}`);
  if (d.mode) { ed.p.mode = d.mode; $$('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b === t)); rescan(); }
  if (d.seg === 'view' && ed && d.value !== ed.view) { if (d.value === 'result') useCrop(); else { ed.view = 'edges'; ed.quad = ed.p.quad.map((c) => [...c]); drawEditor(); } }
  if (d.pagemenu) { const doc = here(); const id = d.pagemenu; const at = doc.pages.indexOf(id); const shift = (n) => { doc.pages.splice(at, 1); doc.pages.splice(at + n, 0, id); saveDoc(doc); docView(doc); }; menu(t, [...(at ? [{ label: 'Move earlier', icon: 'left', run: () => shift(-1) }] : []), ...(at < doc.pages.length - 1 ? [{ label: 'Move later', icon: 'right', run: () => shift(1) }] : []), { label: 'Rotate', icon: 'rotate', run: () => busy(async () => { const p = pages.get(id); p.rot = (p.rot + 1) % 4; await develop(p); route(); }) }, { label: 'Delete', icon: 'trash', danger: true, run: async () => { await removePage(doc, id); route(); } }]); }
});
app.addEventListener('change', (e) => { if (e.target.id === 'tone') { ed.p.tone = Number(e.target.value); rescan(); } });
app.addEventListener('pointerdown', (e) => { const g = e.target.closest('[data-grip]'); const k = e.target.closest('.knob'); if (g) { e.preventDefault(); dragPage(e, g); } if (k) { e.preventDefault(); k.focus(); dragKnob(e, k); } });
document.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if ($('dialog[open]')) return;
  if (step && e.target.classList?.contains('knob')) { e.preventDefault(); const k = e.shiftKey ? 0.02 : 0.003; nudge(e.target, step[0] * k, step[1] * k); return; }
  if (step && e.target.matches?.('[data-grip]')) { e.preventDefault(); const d = here(); const id = e.target.closest('.page').dataset.id; const at = d.pages.indexOf(id); const to = at + (step[0] || step[1]); if (to < 0 || to >= d.pages.length) return; d.pages.splice(at, 1); d.pages.splice(to, 0, id); saveDoc(d); docView(d); $(`[data-id="${id}"] [data-grip]`).focus(); return; }
  if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (cam && (e.key === ' ' || e.key === 'Enter') && !e.target.closest('button')) { e.preventDefault(); shoot(); }
  if (ed && step && step[0] && e.target.tagName !== 'INPUT') { const at = ed.d.pages.indexOf(ed.p.id) + step[0]; if (ed.d.pages[at]) go(`p/${ed.d.id}/${ed.d.pages[at]}`, true); }
  if (ed && e.key === 'r') act.turn();
  if (e.key === 'Escape') { if (cam) act.camdone(); else if (ed) go(`d/${ed.d.id}`); }
});
addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', (e) => { if (e.dataTransfer?.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files], location.hash.startsWith('#/d/') ? here() : null); } });
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !cam) addFiles(f, location.hash.startsWith('#/d/') ? here() : null); });
let rs; addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(async () => { const i = ed && $('.frame img'); if (i) { await fitImg(i); drawQuad(); } }, 120); });
document.addEventListener('visibilitychange', () => { if (document.hidden && cam) act.camdone(); });

function route() {
  applyTheme(prefs.theme); stopCam(); ed = null; freeUrls();
  const [, view, id, page] = location.hash.split('/'); const d = docs.get(id);
  if (view === 'scan') camera(d?.id); else if (view === 'd' && d) docView(d); else if (view === 'p' && d && pages.has(page)) editor(d, pages.get(page)); else library();
}
addEventListener('popstate', () => { $$('dialog[open]').forEach((x) => x.close()); route(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(prefs.theme));
try {
  for (const p of await db.all('pages')) pages.set(p.id, p);
  for (const d of await db.all('docs')) { d.pages = d.pages.filter((id) => pages.has(id)); if (d.pages.length) docs.set(d.id, d); else db.del('docs', d.id); }
} catch { toast('This browser is blocking storage, so scans won’t be kept.', { timeout: 9000 }); }
route();
setupTour(TOUR);
registerServiceWorker();
