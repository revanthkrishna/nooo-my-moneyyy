/*
 * The hand-to-hand money animation, drawn as vector hands in the top-right
 * corner of the page:
 *
 *   1. The giving hand slides in from the right edge, palm up, holding bills
 *      (1–4 bills depending on the amount).
 *   2. The taking hand reaches down from the top edge, at 90° to it.
 *   3. It closes its fingers on the bills.
 *   4. Both hands pull back out of view, the bills going with the taker.
 *
 * Self-contained: renders into a closed shadow root, never blocks clicks,
 * and removes itself. Exposes globalThis.PurchaseHandsAnimation.play({ amount }).
 */
(function (root) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const SIZE = 240;   // drawing coordinates (SVG viewBox)
  const SCALE = 1.2;  // on-screen size = SIZE * SCALE CSS pixels

  // Timeline (ms)
  const GIVER_IN = [0, 560];
  const TAKER_IN = [520, 1060];
  const GRAB = [1100, 1300];
  const TAKER_OUT = [1460, 1980];
  const GIVER_OUT = [1560, 2080];
  const TOTAL = 2120;

  // Where the bills change hands, in SVG coordinates.
  const HANDOFF = { x: 124, y: 122 };

  const OUTLINE = '#2b211c';
  const GIVER = { skin: '#f3c39d', sleeve: '#3d5fa8', cuff: '#f4efe6' };
  const TAKER = { skin: '#b97a50', sleeve: '#e39a3b', cuff: '#f4efe6', nails: true };

  let active = null;

  // $1–9 → 1 bill, $10–99 → 2, $100–999 → 3, $1000+ → 4.
  function billCount(amount) {
    if (!(amount > 0)) return 1;
    return Math.max(1, Math.min(4, Math.floor(Math.log10(amount)) + 1));
  }

  function svg(tag, attrs, parent) {
    const node = root.document.createElementNS(NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  // Draw shapes twice: a thick dark pass, then the fill pass on top. The
  // result is one clean outline around the merged shape, with thin dark lines
  // only where parts don't touch (between fingers).
  function outlined(parent, draw) {
    const out = svg('g', {}, parent);
    const fill = svg('g', {}, parent);
    draw(out, (color) => ({ fill: OUTLINE, stroke: OUTLINE, 'stroke-width': 5, 'stroke-linejoin': 'round' }), true);
    draw(fill, (color) => ({ fill: color }), false);
    return [out, fill];
  }

  /*
   * A hand pointing "up" in its own coordinates: finger bases on y = 0,
   * fingertips at negative y, wrist and sleeve at positive y (the sleeve runs
   * far enough to stay off-screen). Thumb on the left (negative x).
   * Returns the finger and thumb groups so they can be animated.
   */
  function drawHand(parent, look) {
    const fingerGroups = [];
    const thumbGroups = [];
    const FINGERS = [
      { x: -19.6, len: 42 }, // index
      { x: -9.8, len: 47 },  // middle
      { x: 0, len: 44 },     // ring
      { x: 9.8, len: 35 },   // pinky
    ];

    outlined(parent, (g, paint, isOutline) => {
      // Thumb, rotating around where it joins the palm.
      const thumbAt = svg('g', { transform: 'translate(-15 24)' }, g);
      const thumb = svg('g', { style: 'transform: rotate(-38deg); transform-origin: 0 0; transform-box: view-box' }, thumbAt);
      svg('rect', Object.assign({ x: -6, y: -34, width: 12, height: 38, rx: 6 }, paint(look.skin)), thumb);
      thumbGroups.push(thumb);

      // Palm.
      svg('rect', Object.assign({ x: -20.5, y: -8, width: 41, height: 50, rx: 14 }, paint(look.skin)), g);

      // Fingers, curling toward the palm by scaling around y = 0.
      const fingers = svg('g', { style: 'transform-origin: 0 0; transform-box: view-box' }, g);
      for (const f of FINGERS) {
        svg('rect', Object.assign({ x: f.x, y: -f.len, width: 9.4, height: f.len + 10, rx: 4.7 }, paint(look.skin)), fingers);
        if (look.nails && !isOutline) {
          svg('rect', { x: f.x + 2, y: -f.len + 2.2, width: 5.4, height: 7.5, rx: 2.7, fill: '#ffffff', opacity: 0.35 }, fingers);
        }
      }
      fingerGroups.push(fingers);
    });

    // Sleeve, then shirt cuff, each outlined on its own so the seams show.
    outlined(parent, (g, paint) => {
      svg('rect', Object.assign({ x: -22, y: 46, width: 44, height: 260 }, paint(look.sleeve)), g);
    });
    outlined(parent, (g, paint) => {
      svg('rect', Object.assign({ x: -24, y: 36, width: 48, height: 15, rx: 4 }, paint(look.cuff)), g);
    });

    return { fingerGroups, thumbGroups };
  }

  function drawBills(parent, count) {
    const tilt = [-5, 4, -2, 6];
    for (let i = 0; i < count; i++) {
      const b = svg(
        'g',
        { transform: `translate(${HANDOFF.x - 25 - i * 2} ${HANDOFF.y - 14 - i * 2.5}) rotate(${tilt[i]} 25 14)` },
        parent
      );
      svg('rect', { x: 0, y: 0, width: 50, height: 28, rx: 3, fill: '#86c98f', stroke: OUTLINE, 'stroke-width': 2 }, b);
      svg('rect', { x: 4, y: 4, width: 42, height: 20, rx: 2, fill: 'none', stroke: '#3f8a52', 'stroke-width': 1.2 }, b);
      svg('circle', { cx: 25, cy: 14, r: 6.5, fill: '#b5e3bb', stroke: '#3f8a52', 'stroke-width': 1.2 }, b);
      svg('circle', { cx: 10, cy: 14, r: 2, fill: '#3f8a52' }, b);
      svg('circle', { cx: 40, cy: 14, r: 2, fill: '#3f8a52' }, b);
    }
  }

  const at = (ms) => ms / TOTAL;
  const EASE_OUT = 'cubic-bezier(.2, .85, .3, 1)';
  const EASE_IN = 'cubic-bezier(.55, 0, .8, .35)';

  function play(opts) {
    opts = opts || {};
    const doc = root.document;
    if (!doc || !doc.documentElement) return;
    if (active) active.remove();

    const host = doc.createElement('purchase-hands-overlay');
    host.style.cssText =
      'all: initial; position: fixed; top: 0; right: 0; width: ' + SIZE * SCALE + 'px; height: ' + SIZE * SCALE + 'px;' +
      'z-index: 2147483647; pointer-events: none;';
    host.setAttribute('aria-hidden', 'true');
    const shadow = host.attachShadow({ mode: 'closed' });

    const stage = svg('svg', {
      width: SIZE * SCALE,
      height: SIZE * SCALE,
      viewBox: `0 0 ${SIZE} ${SIZE}`,
      style: 'display:block; overflow:hidden; filter: drop-shadow(0 6px 10px rgba(0,0,0,.22));',
    });
    shadow.appendChild(stage);

    // Giving hand: comes from the right, palm up, fingers pointing left.
    const giverMove = svg('g', {}, stage);
    const giverPose = svg('g', { transform: `translate(${HANDOFF.x - 2} ${HANDOFF.y}) rotate(-90)` }, giverMove);
    drawHand(giverPose, GIVER);

    // Bills: ride in with the giver, leave with the taker.
    const billsMove = svg('g', {}, stage);
    drawBills(billsMove, billCount(opts.amount));

    // Taking hand: comes from the top, fingers pointing down.
    const takerMove = svg('g', {}, stage);
    const takerPose = svg('g', { transform: `translate(${HANDOFF.x} ${HANDOFF.y - 46}) rotate(180)` }, takerMove);
    const taker = drawHand(takerPose, TAKER);

    doc.documentElement.appendChild(host);
    active = host;

    const reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animations = [];

    if (reduced) {
      // No sliding: briefly show the moment of the handoff.
      animations.push(stage.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], {
        duration: 1600,
        fill: 'both',
      }));
    } else {
      const timing = { duration: TOTAL, fill: 'both' };
      const off = SIZE; // far enough to be fully off-screen

      animations.push(giverMove.animate(
        [
          { offset: 0, transform: `translateX(${off}px)`, easing: EASE_OUT },
          { offset: at(GIVER_IN[1]), transform: 'translateX(0px)' },
          // a small "here you go" lift toward the taker
          { offset: at(TAKER_IN[1]), transform: 'translateX(-4px)' },
          { offset: at(GIVER_OUT[0]), transform: 'translateX(0px)', easing: EASE_IN },
          { offset: at(GIVER_OUT[1]), transform: `translateX(${off}px)` },
          { offset: 1, transform: `translateX(${off}px)` },
        ],
        timing
      ));

      animations.push(billsMove.animate(
        [
          { offset: 0, transform: `translate(${off}px, 0px)`, easing: EASE_OUT },
          { offset: at(GIVER_IN[1]), transform: 'translate(0px, 0px)' },
          { offset: at(TAKER_IN[1]), transform: 'translate(-4px, 0px)' },
          { offset: at(GRAB[0]), transform: 'translate(-4px, 0px)' },
          { offset: at(GRAB[1]), transform: 'translate(-2px, -5px)' },
          { offset: at(TAKER_OUT[0]), transform: 'translate(-2px, -5px)', easing: EASE_IN },
          { offset: at(TAKER_OUT[1]), transform: `translate(-2px, ${-off - 10}px)` },
          { offset: 1, transform: `translate(-2px, ${-off - 10}px)` },
        ],
        timing
      ));

      animations.push(takerMove.animate(
        [
          { offset: 0, transform: `translateY(${-off}px)` },
          { offset: at(TAKER_IN[0]), transform: `translateY(${-off}px)`, easing: EASE_OUT },
          { offset: at(TAKER_IN[1]), transform: 'translateY(0px)' },
          { offset: at(GRAB[1]), transform: 'translateY(-3px)' },
          { offset: at(TAKER_OUT[0]), transform: 'translateY(-3px)', easing: EASE_IN },
          { offset: at(TAKER_OUT[1]), transform: `translateY(${-off - 10}px)` },
          { offset: 1, transform: `translateY(${-off - 10}px)` },
        ],
        timing
      ));

      for (const fingers of taker.fingerGroups) {
        animations.push(fingers.animate(
          [
            { offset: 0, transform: 'scale(1, 1)' },
            { offset: at(GRAB[0]), transform: 'scale(1, 1)', easing: 'ease-in-out' },
            { offset: at(GRAB[1]), transform: 'scale(1, 0.68)' },
            { offset: 1, transform: 'scale(1, 0.68)' },
          ],
          timing
        ));
      }
      for (const thumb of taker.thumbGroups) {
        animations.push(thumb.animate(
          [
            { offset: 0, transform: 'rotate(-38deg)' },
            { offset: at(GRAB[0]), transform: 'rotate(-38deg)', easing: 'ease-in-out' },
            { offset: at(GRAB[1]), transform: 'rotate(-4deg)' },
            { offset: 1, transform: 'rotate(-4deg)' },
          ],
          timing
        ));
      }

    }

    // A timer rather than animation.finished: it also cleans up if the tab
    // stops rendering. Paused runs (the preview page's scrubber) are kept.
    const duration = reduced ? 1600 : TOTAL;
    const cleanup = () => {
      if (animations.some((a) => a.playState === 'paused')) return void setTimeout(cleanup, 500);
      host.remove();
      if (active === host) active = null;
    };
    setTimeout(cleanup, duration + 100);
    return animations; // handy for scrubbing in test/pages/animation-preview.html
  }

  root.PurchaseHandsAnimation = { play, billCount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
