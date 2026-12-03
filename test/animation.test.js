'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const A = require('../src/animation.js');
const meta = JSON.parse(fs.readFileSync(path.join(root, 'src/anim/anim.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

test('the animation lasts at most 3 seconds', () => {
  assert.ok(meta.duration <= 3, `duration ${meta.duration}s`);
  assert.ok(meta.count / meta.fps <= 3.05);
});

test('every frame listed in anim.json exists and is a WebP', () => {
  for (let i = 0; i < meta.count; i++) {
    const f = path.join(root, 'src/anim/frames', String(i).padStart(3, '0') + '.webp');
    const head = fs.readFileSync(f).subarray(0, 12).toString('latin1');
    assert.ok(head.startsWith('RIFF') && head.endsWith('WEBP'), `${f} is not WebP`);
  }
  assert.ok(meta.stillFrame >= 0 && meta.stillFrame < meta.count);
});

test('frameAt walks through the frames in time and ends', () => {
  assert.strictEqual(A.frameAt(0, meta), 0);
  assert.strictEqual(A.frameAt(1000, meta), meta.fps);
  assert.strictEqual(A.frameAt((meta.count - 0.5) / meta.fps * 1000, meta), meta.count - 1);
  assert.strictEqual(A.frameAt((meta.count / meta.fps) * 1000 + 1, meta), -1);
});

test('overlay size stays within limits', () => {
  assert.strictEqual(A.overlaySize(400), 220);
  assert.strictEqual(A.overlaySize(1200), 288);
  assert.strictEqual(A.overlaySize(4000), 340);
});

test('the manifest loads the player and exposes the frames to pages', () => {
  const scripts = manifest.content_scripts.flatMap((c) => c.js);
  assert.ok(scripts.includes('src/animation.js'));
  for (const s of scripts) assert.ok(fs.existsSync(path.join(root, s)), s + ' missing');
  const war = manifest.web_accessible_resources.flatMap((w) => w.resources);
  assert.ok(war.includes('src/anim/*') && war.includes('src/anim/frames/*'));
});
