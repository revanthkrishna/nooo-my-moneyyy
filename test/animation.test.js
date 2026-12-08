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

test('the glass background is a Reuleaux triangle: the same width in every direction', () => {
  const pts = A.shapePoints();
  const want = A.SHAPE.width + 2 * A.SHAPE.round;
  for (let deg = 0; deg < 180; deg += 3) {
    const n = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    const proj = pts.map(([x, y]) => x * n[0] + y * n[1]);
    assert.ok(Math.abs(Math.max(...proj) - Math.min(...proj) - want) < 0.002, `width at ${deg}°`);
  }
});

test('the triangle fills the top-right corner, peeks past the top and right edges, and stays on the overlay', () => {
  const pts = A.shapePoints();
  const inside = (x, y) => {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [a, b] = pts[i], [e, f] = pts[j];
      if ((b > y) !== (f > y) && x < ((e - a) * (y - b)) / (f - b) + a) c = !c;
    }
    return c;
  };
  assert.ok(inside(0.999, 0.001), 'covers the corner');
  assert.ok(Math.min(...pts.map((p) => p[1])) < 0 && Math.max(...pts.map((p) => p[0])) > 1, 'peeks past the edges');
  assert.ok(Math.min(...pts.map((p) => p[0])) >= 0 && Math.max(...pts.map((p) => p[1])) <= 1, 'not cut by the overlay box');
});

test('anim.json says how the triangle comes and goes', () => {
  assert.ok(meta.bg && ['fade', 'slide'].includes(meta.bg.motion), 'bg.motion');
  assert.ok(meta.bg.in[1] <= meta.bg.out[0] && meta.bg.out[1] <= meta.duration);
});

test('fading: invisible at both ends, fully there in between, never moving', () => {
  const bg = { ...meta.bg, motion: 'fade' };
  const at = (t) => A.backgroundAt(t, bg, 1);
  assert.strictEqual(at(bg.in[0]).opacity, 0);
  assert.strictEqual(at((bg.in[1] + bg.out[0]) / 2).opacity, 1);
  assert.strictEqual(at(bg.out[1]).opacity, 0);
  for (let t = 0; t <= meta.duration; t += 0.02) {
    const { dx, dy, opacity } = at(t);
    assert.ok(dx === 0 && dy === 0 && opacity >= 0 && opacity <= 1, `at ${t}`);
  }
});

test('sliding: in and out along the diagonal, off the page at both ends', () => {
  const pts = A.shapePoints();
  const d = A.slideDistance(pts);
  const bg = { ...meta.bg, motion: 'slide' };
  const at = (t) => A.backgroundAt(t, bg, d);
  assert.deepStrictEqual(at(bg.in[0]), { dx: d, dy: -d, opacity: 1 });
  assert.strictEqual(at((bg.in[1] + bg.out[0]) / 2).dx, 0);
  assert.deepStrictEqual(at(bg.out[1]), { dx: d, dy: -d, opacity: 1 });
  for (let t = 0; t <= meta.duration; t += 0.02) {
    const { dx, dy } = at(t);
    assert.ok(Math.abs(dx + dy) < 1e-9 && dx >= 0 && dx <= d, `diagonal at ${t}`);
  }
  // fully off: every point is past the right edge or above the top
  for (const [x, y] of pts) assert.ok(x + d > 1 || y - d < 0);
});
