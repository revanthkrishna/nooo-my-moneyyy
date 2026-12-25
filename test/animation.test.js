'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const A = require('../src/animation.js');
const meta = JSON.parse(fs.readFileSync(path.join(root, 'src/anim/anim.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

const P = meta.parts;

test('the frames come in parts that follow on from each other and cover every frame', () => {
  let next = 0;
  for (const name of ['arrive', 'beckon', 'drag', 'give']) {
    assert.ok(P[name], name);
    assert.strictEqual(P[name].start, next, name + ' starts where the last part ended');
    assert.ok(P[name].count > 1, name);
    next += P[name].count;
  }
  assert.strictEqual(next, meta.count);
});

test('the timed parts are short: arriving, one gimme, and the hand-off each under 2 seconds', () => {
  for (const name of ['arrive', 'beckon', 'give']) assert.ok(P[name].count / meta.fps <= 2, name);
  assert.ok(meta.ask.every >= P.beckon.count / meta.fps, 'it asks again only after the last gimme ends');
});

test('every frame listed in anim.json exists and is a WebP', () => {
  for (let i = 0; i < meta.count; i++) {
    const f = path.join(root, 'src/anim/frames', String(i).padStart(3, '0') + '.webp');
    const head = fs.readFileSync(f).subarray(0, 12).toString('latin1');
    assert.ok(head.startsWith('RIFF') && head.endsWith('WEBP'), `${f} is not WebP`);
  }
  assert.ok(meta.stillFrame >= P.give.start && meta.stillFrame < P.give.start + P.give.count, 'the still is from the hand-off');
});

test('frameAt walks through a part in time and ends', () => {
  assert.strictEqual(A.frameAt(0, P.give, meta.fps), P.give.start);
  assert.strictEqual(A.frameAt(1000 / meta.fps + 1, P.give, meta.fps), P.give.start + 1);
  assert.strictEqual(A.frameAt(((P.give.count - 0.5) / meta.fps) * 1000, P.give, meta.fps), P.give.start + P.give.count - 1);
  assert.strictEqual(A.frameAt((P.give.count / meta.fps) * 1000 + 1, P.give, meta.fps), -1);
});

test('dragging: only up counts, and the hand stops at theirs', () => {
  assert.strictEqual(A.dragProgress(500, 500, 80), 0);
  assert.strictEqual(A.dragProgress(500, 540, 80), 0, 'dragging down does nothing');
  assert.strictEqual(A.dragProgress(500, 460, 80), 0.5);
  assert.strictEqual(A.dragProgress(500, 300, 80), 1);
  assert.strictEqual(A.dragFrame(0, P.drag), P.drag.start);
  assert.strictEqual(A.dragFrame(1, P.drag), P.drag.start + P.drag.count - 1);
  assert.ok(A.GIVE_AT > 0 && A.GIVE_AT < 1);
  assert.ok(meta.drag.span > 0.1 && meta.drag.span < 0.6, 'a drag of a sensible length');
});

test('the "drag to give" hint has room right of the notes, inside the overlay, and its font ships', () => {
  const n = meta.drag.notes;
  assert.ok(n.left < meta.drag.from.x && meta.drag.from.x < n.right, 'the notes box is around their centre');
  assert.ok(n.right + 0.035 + 0.15 < 1, 'room for the text right of the notes');
  assert.ok(n.top > 0 && n.bottom < 1);
  assert.ok(fs.existsSync(path.join(root, 'assets/fonts/mulish-700-drag-to-give.woff2')));
  assert.ok(fs.existsSync(path.join(root, 'assets/fonts/OFL-Mulish.txt')), 'the font licence ships with it');
  const war = manifest.web_accessible_resources.flatMap((w) => w.resources);
  assert.ok(war.includes('assets/fonts/mulish-700-drag-to-give.woff2'), 'only the hint font is exposed to pages');
  assert.ok(!war.some((r) => r.startsWith('assets/fonts/') && r !== 'assets/fonts/mulish-700-drag-to-give.woff2'));
});

test('one showing of the hint still lasts 2.25 s', () => {
  assert.strictEqual(A.HINT_RISE_MS, 2250);
});

test('overlay size stays within limits', () => {
  assert.strictEqual(A.overlaySize(400), 264);
  assert.strictEqual(A.overlaySize(1200), 346);
  assert.strictEqual(A.overlaySize(4000), 408);
});

test('the manifest loads the player and exposes the frames to pages', () => {
  const scripts = manifest.content_scripts.flatMap((c) => c.js);
  assert.ok(scripts.includes('src/animation.js'));
  for (const s of scripts) assert.ok(fs.existsSync(path.join(root, s)), s + ' missing');
  const war = manifest.web_accessible_resources.flatMap((w) => w.resources);
  assert.ok(war.includes('src/anim/*'), 'anim.json and the frames under it (a * matches across folders)');
});

test('the glass is a rectangle with one soft corner, at its bottom left', () => {
  const pts = A.shapePoints();
  const { left, bottom, past, corner, n } = A.SHAPE;
  const has = (x, y) => pts.some(([a, b]) => Math.abs(a - x) < 1e-9 && Math.abs(b - y) < 1e-9);
  assert.ok(has(1 + past, bottom) && has(left, -past) && has(1 + past, -past), 'the other three corners are square');
  assert.ok(!has(left, bottom), 'the bottom left one is not');
  for (const [x, y] of pts.filter(([a, b]) => a < left + corner && b > bottom - corner)) {
    const u = (left + corner - x) / corner, v = (y - (bottom - corner)) / corner;
    assert.ok(Math.abs(u ** n + v ** n - 1) < 1e-6, 'it follows the squircle');
  }
});

test('the glass fills the top-right corner, peeks past the top and right edges, and stays on the overlay', () => {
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

test('anim.json says how the glass comes and goes', () => {
  assert.ok(meta.bg && ['fade', 'slide', 'slide+fade'].includes(meta.bg.motion), 'bg.motion');
  for (const t of [meta.waitBg, P.give.t0]) assert.ok(meta.bg.in[1] <= t && t <= meta.bg.out[0], "the glass is in place while waiting and as the hand-off starts");
});

test('fading: invisible at both ends, fully there in between, never moving', () => {
  const bg = { ...meta.bg, motion: 'fade' };
  const at = (t) => A.backgroundAt(t, bg, 1);
  assert.strictEqual(at(bg.in[0]).opacity, 0);
  assert.strictEqual(at((bg.in[1] + bg.out[0]) / 2).opacity, 1);
  assert.strictEqual(at(bg.out[1]).opacity, 0);
  for (let t = 0; t <= meta.bg.out[1]; t += 0.02) {
    const { dx, dy, opacity } = at(t);
    assert.ok(dx === 0 && dy === 0 && opacity >= 0 && opacity <= 1, `at ${t}`);
  }
});

test('sliding and fading at once: the same slide and the same fade together', () => {
  for (let t = 0; t <= meta.bg.out[1]; t += 0.02) {
    const both = A.backgroundAt(t, { ...meta.bg, motion: 'slide+fade' }, 1);
    const { dx, dy } = A.backgroundAt(t, { ...meta.bg, motion: 'slide' }, 1);
    assert.deepStrictEqual(both, { dx, dy, opacity: A.fadeAt(t, meta.bg) });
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
  for (let t = 0; t <= meta.bg.out[1]; t += 0.02) {
    const { dx, dy } = at(t);
    assert.ok(Math.abs(dx + dy) < 1e-9 && dx >= 0 && dx <= d, `diagonal at ${t}`);
  }
  // fully off: every point is past the right edge or above the top
  for (const [x, y] of pts) assert.ok(x + d > 1 || y - d < 0);
});

test('the welcome page opens on install and ships its logo and font', () => {
  const bg = fs.readFileSync(path.join(root, 'src/background.js'), 'utf8');
  assert.match(bg, /OnInstalledReason\.INSTALL[\s\S]{0,200}welcome\.html/, 'opens only on a fresh install');
  const html = fs.readFileSync(path.join(root, 'src/welcome.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/welcome.css'), 'utf8');
  for (const ref of [...html.matchAll(/(?:src|href)="([^"]+)"/g), ...css.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]).filter((ref) => !ref.startsWith('mailto:'))) {
    assert.ok(fs.existsSync(path.join(root, 'src', ref)), `${ref} exists`);
  }
  assert.match(html, /happy <span>\(not\)<\/span>shopping!/);
  assert.match(html, /<p class="feedback">got feedback\? <a href="mailto:[^"@]+@[^"]+">email me<\/a><\/p>/);
  assert.doesNotMatch(html, /<script/, 'no script, so nothing for the page CSP to block');
});
