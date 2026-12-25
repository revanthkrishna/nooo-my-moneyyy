#!/usr/bin/env node
/* Renders the 3D purchase animation (design/hand3d/anim.html) into WebP frames for the extension:
     src/anim/frames/000.webp … and src/anim/anim.json
   Needs the test server running (npm run serve) and Google Chrome installed.
   Usage: node scripts/render-frames.mjs [--size 384] [--dpr 2] [--fps 24] [--pages 4] [--skin yellow] [--motion slide+fade|slide|fade]
   (skin tones: yellow (default), light, medium-light, medium, medium-dark, dark — see design/hand3d/cartoon.js) */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const arg = (name, def) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? Number(process.argv[i + 1]) : def;
};
const SIZE = arg('size', 384);
const DPR = arg('dpr', 2);
const FPS = arg('fps', 24);
const PAGES = arg('pages', 4); // pages drawing at the same time, each its share of the frames
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SKIN = (() => { const i = process.argv.indexOf('--skin'); return i > 0 ? process.argv[i + 1] : 'yellow'; })();
const MOTION = (() => { const i = process.argv.indexOf('--motion'); return i > 0 ? process.argv[i + 1] : 'slide+fade'; })();
const URL_ = `http://127.0.0.1:8787/design/hand3d/anim.html?bare&size=${SIZE}&dpr=${DPR}&skin=${SKIN}&motion=${encodeURIComponent(MOTION)}`;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  // drawn on the graphics chip: the soft light is a lot of drawing (GL=swiftshader does it without one, slowly)
  args: [`--use-angle=${process.env.GL || (process.platform === 'darwin' ? 'metal' : 'gl')}`, '--enable-unsafe-swiftshader', '--hide-scrollbars'],
  protocolTimeout: 0,
});
try {
  const shares = await Promise.all(Array.from({ length: PAGES }, async (_, n) => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(URL_, { waitUntil: 'load' });
    await page.waitForFunction(() => document.title.includes('ready'), { timeout: 60000 });
    return page.evaluate((fps, share) => window.exportFrames(fps, 'image/webp', 0.86, 24, share), FPS, [n, PAGES]);
  }));
  const res = shares[0];
  res.frames = res.frames.map((_, i) => shares[i % PAGES].frames[i]);
  if (res.frames.some((d) => !d?.startsWith('data:image/webp'))) throw new Error('some frames are missing; the old ones are kept');

  const outDir = path.join(root, 'src', 'anim');
  const frameDir = path.join(outDir, 'frames');
  fs.rmSync(frameDir, { recursive: true, force: true });
  fs.mkdirSync(frameDir, { recursive: true });
  let bytes = 0;
  res.frames.forEach((d, i) => {
    const buf = Buffer.from(d.split(',')[1], 'base64');
    bytes += buf.length;
    fs.writeFileSync(path.join(frameDir, String(i).padStart(3, '0') + '.webp'), buf);
  });
  const meta = {
    fps: res.fps,
    count: res.count,
    size: res.size,
    // The frames come in parts (first frame and count each): arrive (the glass and their hand come
    // in, yours peeks in; the last frame is the waiting one), beckon (one "gimme"), drag (your hand
    // from peeking to the hand-off, shown as it's dragged up) and give (the hand-off, to the end).
    // arrive and give have t0, the time their first frame shows, for moving the glass in step.
    parts: res.parts,
    // How and when the glass comes and goes (sliding, fading or both, seconds); the player moves and
    // fades the glass in step with the frames. waitBg: the time the glass is in place while waiting.
    bg: res.bg,
    waitBg: res.waitBg,
    // Their hand asks again every few seconds while it waits.
    ask: res.ask,
    // drag.span: how far up your hand travels from peeking to the hand-off (fraction of the overlay);
    // drag.from: where the notes' centre sits while peeking; drag.notes: their box on screen then
    // (the "drag to give" hint goes just right of it).
    drag: res.drag,
    // The frame that best shows the hand-off, used as the still for reduced motion.
    stillFrame: res.still,
  };
  fs.writeFileSync(path.join(outDir, 'anim.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log(`wrote ${res.count} frames (${(bytes / 1024).toFixed(0)} KB) at ${res.size}px, ${res.fps} fps → src/anim/`);
} finally {
  await browser.close();
}
