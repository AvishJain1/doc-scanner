// A letter photographed on a desk by a lamp, drawn from scratch, for trying the app without a camera.
import { homography } from './geometry.js';

export const SAMPLE_QUAD = [[0.1982, 0.1638], [0.7381, 0.2333], [0.8694, 0.9462], [0.0697, 0.9421]];
function letter() {
  const c = document.createElement('canvas'); c.width = 1000; c.height = 1414; const g = c.getContext('2d');
  g.fillStyle = '#FBFAF4'; g.fillRect(0, 0, 1000, 1414); g.fillStyle = '#1C2A4A';
  g.font = '700 56px Geologica, sans-serif'; g.fillText('Harbour Street Allotments', 90, 170); g.font = '400 27px Geologica, sans-serif'; g.fillText('Plot 14, spring notice', 90, 220); g.fillStyle = '#C23B2E'; g.fillRect(90, 252, 820, 7);
  g.fillStyle = '#22252B'; g.font = '400 29px Geologica, sans-serif';
  const text = 'Dear plot holder,||The water is back from the first Saturday in|April. Please check your tap for leaks before then|and leave it closed when you’re done.||The seed swap is at the shed from ten until noon.|Bring what you have too much of. Last year that was|courgettes, and we managed.||Compost arrives the week after. There’s a barrow by|the gate and it needs both hands.||With thanks,'.split('|');
  text.forEach((t, i) => g.fillText(t, 90, 345 + i * 49)); g.strokeStyle = '#23409A'; g.lineWidth = 5; g.lineCap = 'round'; g.save(); g.translate(0, 85); g.beginPath(); g.moveTo(95, 1035); g.bezierCurveTo(140, 940, 170, 960, 150, 1040); g.bezierCurveTo(180, 990, 210, 990, 215, 1035); g.bezierCurveTo(260, 960, 290, 1080, 330, 1000); g.bezierCurveTo(350, 1050, 400, 1040, 450, 1005); g.stroke(); g.restore();
  g.strokeStyle = '#C23B2E'; g.lineWidth = 6; g.beginPath(); g.ellipse(770, 1190, 118, 118, 0, 0, 7); g.stroke(); g.font = '700 34px Geologica, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#C23B2E'; g.fillText('PAID', 770, 1184); g.font = '400 27px Geologica, sans-serif'; g.fillText('3 March', 770, 1224);
  return g.getImageData(0, 0, 1000, 1414).data;
}
export async function samplePhoto() {
  await document.fonts.load('700 56px Geologica'); const page = letter(); const w = 1500; const h = 1700;
  const m = homography(SAMPLE_QUAD.map(([x, y]) => [x * w, y * h]), [[0, 0], [1000, 0], [1000, 1414], [0, 1414]]);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); const img = g.createImageData(w, h); const d = img.data; let seed = 5;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const k = m[6] * x + m[7] * y + 1; const u = (m[0] * x + m[1] * y + m[2]) / k; const v = (m[3] * x + m[4] * y + m[5]) / k;
    seed = (seed * 16807) % 2147483647; const noise = (seed / 2147483647 - 0.5) * 9; const lamp = 1.04 - 0.5 * Math.hypot(x / w - 0.24, y / h - 0.2); let r; let gg; let b;
    if (u >= 0 && v >= 0 && u < 999 && v < 1413) { const j = ((v | 0) * 1000 + (u | 0)) * 4; r = page[j]; gg = page[j + 1]; b = page[j + 2]; } else { const plank = Math.floor((x + y * 0.04) / 260); const grain = Math.sin(x * 0.16 + Math.sin(y * 0.006 + plank * 2) * 7) * 6 + Math.sin(plank * 7.3) * 9; const near = Math.max(0, 1 - Math.hypot(Math.max(0, -u, u - 1000), Math.max(0, -v, v - 1414)) / 46) * 30; r = 122 + grain - near; gg = 84 + grain * 0.8 - near; b = 58 + grain * 0.6 - near; }
    d[i] = r * lamp + noise; d[i + 1] = gg * lamp * 0.94 + noise; d[i + 2] = b * lamp * 0.8 + noise; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return new Promise((ok) => { c.toBlob(ok, 'image/jpeg', 0.92); });
}
