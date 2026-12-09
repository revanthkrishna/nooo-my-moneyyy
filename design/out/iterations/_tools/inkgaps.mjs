// Visible (ink) gaps between the welcome page's blocks, from a real screenshot.
import puppeteer from '/Users/revanthkrishna/projects/nooo-my-moneyyy/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
const width = Number(process.argv[2] || 1280); const core = Number(process.argv[3] || 0);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, pipe: true, enableExtensions: ['/Users/revanthkrishna/projects/nooo-my-moneyyy'] });
const t = await b.waitForTarget((t) => t.url().endsWith('/src/welcome.html'), { timeout: 8000 });
const p = await t.page();
const DPR = 2;
await p.setViewport({ width, height: 900, deviceScaleFactor: DPR });
await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await p.reload({ waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready);
const png = (await p.screenshot({ encoding: 'base64' })); await p.evaluate((c) => { window.__core = c; }, core);
const out = await p.evaluate(async (png, DPR) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
  const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data;
  const bg = [d[0], d[1], d[2]];
  const inkCount = (y, x0, x1) => { let n = 0; for (let x = x0; x < x1; x++) { const i = (y * img.width + x) * 4; if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 40) n++; } return n; };
  const CORE = Number(new URLSearchParams(location.search).get('core') || 0);
  const sel = { logo: '.logo', name: 'h1', line: 'main > p:not([class])', signoff: '.signoff', feedback: '.feedback' };
  const res = {};
  for (const [k, s] of Object.entries(sel)) {
    const r = document.querySelector(s).getBoundingClientRect();
    const x0 = Math.max(0, Math.floor(r.left * DPR)), x1 = Math.min(img.width, Math.ceil(r.right * DPR));
    const rows = []; for (let y = Math.floor(r.top * DPR) - 20; y < Math.ceil(r.bottom * DPR) + 20; y++) rows.push([y, inkCount(y, x0, x1)]);
    const max = Math.max(...rows.map((r) => r[1]));
    const limit = window.__core * max;
    let top = null, bot = null;
    for (const [y, n] of rows) if (n > Math.max(0, limit)) { if (top === null) top = y; bot = y; }
    res[k] = { top: top / DPR, bottom: (bot + 1) / DPR };
  }
  const keys = Object.keys(sel); const gaps = {};
  for (let i = 1; i < keys.length; i++) gaps[keys[i - 1] + '→' + keys[i]] = +(res[keys[i]].top - res[keys[i - 1]].bottom).toFixed(1);
  return gaps;
}, png, DPR);
console.log(width, 'core', core, JSON.stringify(out));
await b.close();
