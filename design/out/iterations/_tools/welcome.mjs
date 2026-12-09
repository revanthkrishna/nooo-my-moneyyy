import puppeteer from '/Users/revanthkrishna/projects/nooo-my-moneyyy/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
const OUT = '/Users/revanthkrishna/projects/nooo-my-moneyyy/design/out/iterations/2026-12-08/welcome/' + (process.argv[2] || 'v1') + '-';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, pipe: true, enableExtensions: ['/Users/revanthkrishna/projects/nooo-my-moneyyy'] });
const t = await b.waitForTarget((t) => t.url().endsWith('/src/welcome.html'), { timeout: 8000 }).catch(() => null);
console.log('welcome tab opened on install:', !!t, t && t.url());
if (!t) { await b.close(); process.exit(1); }
const p = await t.page();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name, w, h, scheme) => {
  await p.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  await p.reload({ waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); await sleep(1200);
  await p.screenshot({ path: OUT + name + '.png', fullPage: true });
};
await shot('light-1280', 1280, 800, 'light');
console.log(await p.evaluate(() => ({ fonts: [...document.fonts].map((f) => f.family + ' ' + f.status), logo: document.querySelector('.logo').naturalWidth, h1: getComputedStyle(document.querySelector('h1')).fontWeight, overflow: document.documentElement.scrollHeight })));
await shot('dark-1280', 1280, 800, 'dark');
await shot('light-390', 390, 844, 'light');
const tabs = (await b.pages()).map((x) => x.url());
console.log('open tabs:', tabs);
await b.close();
