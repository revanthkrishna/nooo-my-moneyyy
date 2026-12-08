#!/usr/bin/env node
/* Renders the extension's logo (design/logo/logo.html) into PNG icons:
     assets/icons/icon-16.png, -32, -48, -128 (the manifest's icons) and icon-512.png (a big copy)
   Needs the test server running (npm run serve) and Google Chrome installed.
   Usage: node scripts/render-logo.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SIZES = [16, 32, 48, 128, 512];
const out = path.join(root, 'assets', 'icons');

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:8787/design/logo/logo.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.title.includes('ready'), { timeout: 60000 });
  const icons = await page.evaluate((sizes) => window.exportIcons(sizes), SIZES);
  fs.mkdirSync(out, { recursive: true });
  let bytes = 0;
  for (const [n, url] of Object.entries(icons)) {
    const buf = Buffer.from(url.split(',')[1], 'base64');
    fs.writeFileSync(path.join(out, `icon-${n}.png`), buf);
    bytes += buf.length;
  }
  console.log(`wrote ${SIZES.length} icons (${Math.round(bytes / 1024)} KB) → assets/icons/`);
} finally {
  await browser.close();
}
