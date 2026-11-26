/*
 * The storyboard: key states of the 3-second animation, in order.
 * Each frame is a scene() state plus the copy shown under it.
 */
(function (root) {
  'use strict';

  const SC = root.PurchaseHandsScene || require('../src/art/scene.js');
  const { arrow, arcArrow } = SC;

  const FRAMES = [
    {
      key: 'f01-circle',
      time: '0.00 – 0.25 s',
      title: 'Circle peeks in',
      body: 'The mint circle grows out of the top-right corner, settling with a small overshoot. Nothing else on screen.',
      motion: 'Scale from the corner, back.out ease.',
      state: { circle: 1, annotate: arrow(590, 12, 470, 110) },
      ghost: { circle: 0.35 },
    },
    {
      key: 'f02-taker-in',
      time: '0.20 – 0.50 s',
      title: 'Taking hand arrives',
      body: 'The taking hand slides in from the circle’s left edge, palm up, fingers loosely curled.',
      motion: 'Ease-out slide on a slight upward arc; fingers trail a beat behind the arm.',
      state: { circle: 1, taker: { pose: 'taker.relaxed', dx: 0 }, annotate: arrow(150, 226, 220, 226) },
    },
    {
      key: 'f03-taker-open',
      time: '0.45 – 0.70 s',
      title: 'Opens to receive',
      body: 'The fingers spread and straighten into a receiving gesture; the thumb swings up and out.',
      motion: 'Fingers open one after another (index first), 40 ms apart.',
      state: { circle: 1, taker: { pose: 'taker.open' } },
    },
    {
      key: 'f04-givers-in',
      time: '0.55 – 0.95 s',
      title: 'Giving hands arrive',
      body: 'From the right edge: the bottom hand holds an open wallet with notes peeking out; the top hand follows, reaching towards the wallet.',
      motion: 'Wallet hand first, top hand 80 ms later. Wallet tilts up slightly as it stops.',
      state: {
        circle: 1,
        taker: { pose: 'taker.open' },
        wallet: { inside: 4, tilt: -4 },
        giver: { pose: 'giver.ready', at: [512, 178], angle: -30 },
        annotate: arrow(596, 150, 560, 130) + arrow(598, 312, 556, 312),
      },
    },
    {
      key: 'f05-pinch',
      time: '0.95 – 1.20 s',
      title: 'Pinches the first note',
      body: 'The top hand dips into the wallet, pinches a note between thumb and index, and starts pulling it up out of the pocket.',
      motion: 'Small dip (anticipation), pinch closes, note slides up.',
      state: {
        circle: 1,
        taker: { pose: 'taker.open' },
        wallet: { inside: 3 },
        giver: { pose: 'giver.pinch', at: [506, 214], angle: -40, notes: 1, noteRot: 100 },
      },
    },
    {
      key: 'f06-gather',
      time: '1.20 – 1.70 s',
      title: 'Gathers more notes',
      body: 'The fingers let go a little, dip and pinch again, gathering more notes into the stack: one dip per note (1–4 notes, by the purchase amount).',
      motion: 'Each dip: open 60 ms → dip → pinch 80 ms. Stack fans slightly as it grows.',
      state: {
        circle: 1,
        taker: { pose: 'taker.open' },
        wallet: { inside: 1 },
        giver: { pose: 'giver.pinch', at: [502, 186], angle: -34, notes: 3, noteRot: 100 },
        annotate: arrow(452, 214, 452, 190) + arrow(460, 190, 460, 214),
      },
    },
    {
      key: 'f07-carry',
      time: '1.70 – 1.95 s',
      title: 'Carries them over',
      body: 'The top hand swings the stack over to the open palm on an arc, lowering the notes onto it.',
      motion: 'Arc path, ease-in-out. Notes lag and swing slightly behind the fingers.',
      state: {
        circle: 1,
        taker: { pose: 'taker.open' },
        wallet: { inside: 1, dx: 14 },
        giver: { pose: 'giver.pinch', at: [372, 150], angle: -10, notes: 3, noteRot: 96 },
        annotate: arcArrow(500, 170, 452, 96, 400, 128),
      },
    },
    {
      key: 'f08-grasp',
      time: '1.95 – 2.20 s',
      title: 'Hand-off',
      body: 'The taking hand closes around the notes. A beat later the giving fingers open and lift away: a clean hand-off.',
      motion: 'Grasp 150 ms; release starts 60 ms after; a tiny tug as the notes change hands.',
      state: {
        circle: 1,
        taker: { pose: 'taker.grasp', notes: 3, noteRot: 84 },
        wallet: { inside: 1, dx: 14 },
        giver: { pose: 'giver.release', at: [400, 112], angle: -16 },
        annotate: arrow(450, 92, 490, 70),
      },
    },
    {
      key: 'f09-recede',
      time: '2.20 – 2.65 s',
      title: 'Everyone leaves',
      body: 'All hands pull back the way they came: the taking hand to the left with the notes, the giving hands to the right.',
      motion: 'Ease-in exits, staggered 60 ms: taker first, then wallet, then top hand.',
      state: {
        circle: 1,
        taker: { pose: 'taker.grasp', notes: 3, noteRot: 84, dx: -110 },
        wallet: { inside: 1, dx: 90 },
        giver: { pose: 'giver.release', at: [560, 90], angle: -14 },
        annotate: arrow(250, 250, 180, 250) + arrow(500, 312, 570, 312),
      },
    },
    {
      key: 'f10-circle-out',
      time: '2.65 – 3.00 s',
      title: 'Circle shrinks away',
      body: 'The empty circle shrinks back into the corner and is gone. Total: 3 seconds.',
      motion: 'Scale to 0 towards the corner, ease-in.',
      state: { circle: 0.4, annotate: arrow(470, 110, 590, 12) },
      ghost: { circle: 1 },
    },
  ];

  root.PurchaseHandsFrames = FRAMES;
  if (typeof module === 'object' && module && module.exports) module.exports = FRAMES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
