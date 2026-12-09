// Builds the zip to upload to the Chrome Web Store: dist/nooo-my-moneyyy-<version>.zip.
//
//   npm run package
//
// Only the files on the list below go in (an allow-list, so design files, tests and reference
// media can never slip into the store package). Before zipping it checks that every file the
// extension refers to (manifest, welcome page, animation frames) is on the list, and stops if not.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Everything that goes in the package, relative to the repo root. */
export function packageFiles(root = ROOT) {
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'src/anim/anim.json'), 'utf8'));
  const frameCount = Math.max(...Object.values(meta.parts).map((p) => p.start + p.count));
  const frames = Array.from({ length: frameCount }, (_, i) => `src/anim/frames/${String(i).padStart(3, '0')}.webp`);
  return [
    'manifest.json',
    'src/background.js',
    'src/rules.js',
    'src/animation.js',
    'src/content.js',
    'src/page-hook.js',
    'src/welcome.html',
    'src/welcome.css',
    'src/anim/anim.json',
    ...frames,
    'assets/icons/icon-16.png',
    'assets/icons/icon-32.png',
    'assets/icons/icon-48.png',
    'assets/icons/icon-128.png',
    'assets/icons/icon-512.png',
    'assets/fonts/mulish-700-drag-to-give.woff2',
    'assets/fonts/mulish-latin-variable.woff2',
    'assets/fonts/OFL-Mulish.txt',
  ];
}

/** Files the extension refers to, relative to the repo root. */
export function referencedFiles(root = ROOT) {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const manifest = JSON.parse(read('manifest.json'));
  const refs = new Set([manifest.background.service_worker]);
  for (const icons of [manifest.icons, manifest.action && manifest.action.default_icon]) {
    Object.values(icons || {}).forEach((f) => refs.add(f));
  }
  for (const cs of manifest.content_scripts) cs.js.forEach((f) => refs.add(f));
  // the welcome page and its stylesheet (src/href/url(...) to local files)
  for (const page of ['src/welcome.html', 'src/welcome.css']) {
    refs.add(page);
    for (const m of read(page).matchAll(/(?:src|href)="([^"]+)"|url\(["']?([^"')]+)["']?\)/g)) {
      const ref = m[1] || m[2];
      if (/^(?:[a-z]+:|#)/i.test(ref)) continue; // mailto:, https:, data:, fragments
      refs.add(path.posix.normalize(path.posix.join(path.posix.dirname(page), ref)));
    }
  }
  // what the overlay loads at run time
  refs.add('src/anim/anim.json');
  const meta = JSON.parse(read('src/anim/anim.json'));
  for (const part of Object.values(meta.parts)) {
    for (let i = part.start; i < part.start + part.count; i++) refs.add(`src/anim/frames/${String(i).padStart(3, '0')}.webp`);
  }
  for (const m of read('src/animation.js').matchAll(/'(assets\/[^']+)'/g)) refs.add(m[1]);
  return [...refs];
}

/** Problems that should stop a package: files referred to but not packaged, or packaged but missing. */
export function problems(root = ROOT) {
  const files = packageFiles(root);
  const listed = new Set(files);
  return [
    ...referencedFiles(root).filter((f) => !listed.has(f)).map((f) => `referred to but not on the package list: ${f}`),
    ...files.filter((f) => !fs.existsSync(path.join(root, f))).map((f) => `on the package list but missing: ${f}`),
  ];
}

function main() {
  const found = problems();
  if (found.length) {
    console.error(found.join('\n'));
    process.exit(1);
  }
  const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (pkg.version !== version) console.warn(`note: package.json says ${pkg.version}, manifest.json says ${version}`);

  const out = path.join(ROOT, 'dist', `nooo-my-moneyyy-${version}.zip`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.rmSync(out, { force: true });
  const files = packageFiles();
  // -X: no extra file attributes (owner ids, macOS metadata); -9: smallest
  execFileSync('zip', ['-X', '-9', '-q', out, ...files], { cwd: ROOT });
  const kb = Math.round(fs.statSync(out).size / 1024);
  console.log(`${path.relative(ROOT, out)}: ${files.length} files, ${kb} KB`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
