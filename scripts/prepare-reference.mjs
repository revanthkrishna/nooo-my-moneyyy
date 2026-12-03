#!/usr/bin/env node
/* Turns the reference photos and videos in design/reference/ into JPEG images for the capture page.
     photos (.jpg .jpeg .png .heic): resized copies
     videos (.mov .mp4 .m4v): frames every 1/4 s (also during still holds, so you can pick the best one)
   Writes design/reference/frames/*.jpg and design/reference/frames/index.json.
   Uses only built-in macOS tools (sips, swiftc). */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ref = path.join(root, 'design', 'reference');
const out = path.join(ref, 'frames');
const bin = path.join(ref, '.bin');
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(bin, { recursive: true });

const files = fs.readdirSync(ref).filter((f) => !f.startsWith('.') && fs.statSync(path.join(ref, f)).isFile());
const index = [];
const stem = (f) => path.basename(f, path.extname(f)).replace(/[^A-Za-z0-9_-]/g, '_');

for (const f of files) {
  const ext = path.extname(f).toLowerCase();
  const src = path.join(ref, f);
  if (['.jpg', '.jpeg', '.png', '.heic'].includes(ext)) {
    const dst = path.join(out, `${stem(f)}.jpg`);
    execFileSync('sips', ['-s', 'format', 'jpeg', '-Z', '1080', src, '--out', dst], { stdio: 'ignore' });
    index.push({ file: path.basename(dst), source: f, kind: 'photo' });
  } else if (['.mov', '.mp4', '.m4v'].includes(ext)) {
    const tool = path.join(bin, 'frames');
    if (!fs.existsSync(tool)) execFileSync('swiftc', ['-O', path.join(root, 'scripts', 'frames.swift'), '-o', tool], { stdio: 'ignore' });
    const dir = path.join(out, stem(f));
    fs.rmSync(dir, { recursive: true, force: true });
    execFileSync(tool, [src, dir, '0.25', '1080'], { stdio: 'ignore' });
    for (const fr of fs.readdirSync(dir).sort()) {
      const t = parseFloat(fr.split('_')[1]);
      index.push({ file: `${stem(f)}/${fr}`, source: f, kind: 'video', t });
    }
  }
}
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1));
console.log(`prepared ${index.length} images from ${files.length} files → design/reference/frames/`);
