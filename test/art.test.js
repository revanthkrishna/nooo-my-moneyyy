'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// Load the art and animation the way the content script does: as globals.
global.gsap = require('gsap').gsap;
require('../src/art/rig.js');
require('../src/art/poses.js');
const SC = require('../src/art/scene.js');
require('../src/animation.js');
const A = globalThis.PurchaseHandsAnimation;
const FRAMES = require('../design/frames.js');

test('noteCount: 1 to 4 notes by amount, 2 when unknown', () => {
  assert.equal(A.noteCount(4.99), 1);
  assert.equal(A.noteCount(42), 2);
  assert.equal(A.noteCount(249), 3);
  assert.equal(A.noteCount(1299), 4);
  assert.equal(A.noteCount(250000), 4);
  assert.equal(A.noteCount(undefined), 2);
  assert.equal(A.noteCount(0), 2);
});

test('timeline: whole animation fits in 3 seconds for every note count', () => {
  for (let n = 1; n <= 4; n++) {
    const tl = A.buildTimeline(A.initialState(n), n, null);
    assert.ok(tl.duration() <= 3, `n=${n}: ${tl.duration()}s`);
    assert.ok(tl.duration() >= 2, `n=${n}: ${tl.duration()}s`);
  }
});

test('timeline: every frame renders a clean SVG (no NaN / undefined)', () => {
  for (let n = 1; n <= 4; n++) {
    const s = A.initialState(n);
    const tl = A.buildTimeline(s, n, null);
    for (let t = 0; t <= tl.duration(); t += 0.02) {
      tl.seek(t, false);
      const svg = SC.scene(A.toScene(s), { page: false, id: 'ph' });
      assert.ok(!/NaN|undefined/.test(svg), `n=${n} t=${t.toFixed(2)}`);
    }
  }
});

test('timeline: notes end up with the taker and everything leaves', () => {
  const n = 3;
  const s = A.initialState(n);
  const tl = A.buildTimeline(s, n, null);
  tl.seek(tl.duration() * 0.85, false);
  assert.equal(s.notes.holder, 'taker');
  assert.equal(Math.round(s.notes.count), n);
  tl.seek(tl.duration(), false);
  assert.equal(s.circle, 0);
  assert.ok(s.taker.dx < -250 && s.wallet.dx > 250);
});

test('storyboard frames render without NaN', () => {
  for (const f of FRAMES) {
    const svg = SC.scene(f.state, { id: f.key });
    assert.ok(!/NaN|undefined/.test(svg), f.key);
  }
});
