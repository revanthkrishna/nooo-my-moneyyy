/*
 * The checkout animation (see the storyboard in design/).
 *
 *   1. A mint circle peeks in from the top-right corner.
 *   2. The taking hand arrives from the left and opens to receive.
 *   3. The giving hands arrive from the right: one holds a wallet, the other
 *      pinches notes out of it, one dip per note (1–4, by the amount).
 *   4. It carries the notes over; the taker closes on them; the giver lets go.
 *   5. Everyone leaves and the circle shrinks back into the corner.
 *
 * GSAP drives a plain state object on one timeline; every tick the scene is
 * redrawn from that state with the procedural hand rig (src/art/), so fingers
 * bend through real in-between poses. Rendered in a closed shadow root, never
 * blocks clicks, removes itself. ~3 s for 4 notes, less for fewer.
 *
 * globalThis.PurchaseHandsAnimation.play({ amount }) → { timeline, done }
 */
(function (root) {
  'use strict';

  const SC = root.PurchaseHandsScene;
  const MAX_NOTES = 4;

  // $1–9 → 1 note, $10–99 → 2, $100–999 → 3, $1000+ → 4; unknown → 2.
  function noteCount(amount) {
    if (!(amount > 0)) return 2;
    return Math.max(1, Math.min(MAX_NOTES, Math.floor(Math.log10(amount)) + 1));
  }

  // Key positions (scene coordinates, see src/art/scene.js).
  const GIVER_START = { x: 690, y: 110, angle: -6 };
  const GIVER_READY = { x: 512, y: 178, angle: -30 };
  const WALLET_SLOT = { x: 506, y: 214, angle: -40 };
  const GIVER_LIFT = { x: 502, y: 190, angle: -34 };
  const GIVER_GONE = { x: 720, y: 40, angle: -20 };

  /** Fresh animation state: every value the timeline tweens. */
  function initialState(n) {
    return {
      circle: 0,
      taker: { dx: -280, dy: 16, rot: -4, open: 0, grasp: 0 },
      wallet: { dx: 290, dy: 6, tilt: 6, inside: n + 1 },
      giver: { x: GIVER_START.x, y: GIVER_START.y, angle: GIVER_START.angle, pinch: 0, release: 0, show: 0 },
      notes: { count: 0, holder: 'giver', sway: 0, toTaker: 0 },
    };
  }

  /** Turn the tweened numbers into a scene() state. */
  function toScene(s) {
    const t = s.taker;
    const takerPose =
      t.grasp > 0
        ? { from: 'taker.open', to: 'taker.grasp', t: t.grasp }
        : { from: 'taker.relaxed', to: 'taker.open', t: t.open };
    const taker = { dx: t.dx, dy: t.dy, rot: t.rot, pose: takerPose };
    if (t.grasp <= 0 && t.open > 0 && t.open < 1) {
      // Fingers open one after another, index first (overlapping action).
      const P = root.PurchaseHandsPoses.taker;
      const mixed = SC.mix(P.relaxed, P.open, Math.min(1, t.open));
      mixed.curl = P.relaxed.curl.map((c, i) => {
        const k = Math.max(0, Math.min(1, t.open * 1.4 - i * 0.13));
        return c + (P.open.curl[i] - c) * k;
      });
      taker.pose = mixed;
    }

    const w = s.wallet;
    const wallet = { dx: w.dx, dy: w.dy, tilt: w.tilt, inside: Math.max(0, Math.round(w.inside)) };

    const g = s.giver;
    const giverPose =
      g.release > 0
        ? { from: 'giver.pinch', to: 'giver.release', t: g.release }
        : { from: 'giver.ready', to: 'giver.pinch', t: g.pinch };
    const giver = g.show ? { at: [g.x, g.y], angle: g.angle, pose: giverPose } : null;

    let notes = null;
    const count = Math.round(s.notes.count);
    if (count > 0 && giver) {
      // Hanging from the pinch, blending into the taker's palm during hand-off.
      const from = SC.giverNotesSpot(giver);
      const to = SC.takerNotesSpot(taker);
      const k = s.notes.toTaker;
      notes = {
        count,
        holder: s.notes.holder,
        x: from.x + (to.x - from.x) * k,
        y: from.y + (to.y - from.y) * k,
        rot: from.rot + (to.rot - from.rot) * k + s.notes.sway,
      };
    } else if (count > 0) {
      const to = SC.takerNotesSpot(taker);
      notes = { count, holder: 'taker', x: to.x, y: to.y, rot: to.rot + s.notes.sway };
    }

    return { circle: s.circle, taker, wallet, giver, notes };
  }

  /** Build the timeline. Each phase starts relative to the previous one. */
  function buildTimeline(s, n, onUpdate) {
    const gsap = root.gsap;
    const tl = gsap.timeline({ paused: true, onUpdate });
    const G = s.giver;

    // 1. Circle peeks in.
    tl.to(s, { circle: 1, duration: 0.3, ease: 'back.out(1.6)' }, 0);

    // 2. Taking hand arrives on a slight upward arc, then opens (fingers trail).
    tl.to(s.taker, { dx: 0, duration: 0.36, ease: 'power3.out' }, 0.16);
    tl.to(s.taker, { dy: 0, rot: 0, duration: 0.42, ease: 'sine.out' }, 0.16);
    tl.to(s.taker, { open: 1, duration: 0.26, ease: 'back.out(1.8)' }, 0.42);

    // 3. Giving hands arrive: wallet first, top hand just after.
    tl.to(s.wallet, { dx: 0, dy: 0, duration: 0.36, ease: 'power3.out' }, 0.5);
    tl.to(s.wallet, { tilt: -5, duration: 0.14, ease: 'sine.out' }, 0.8);
    tl.to(s.wallet, { tilt: 0, duration: 0.2, ease: 'sine.inOut' }, 0.94);
    tl.set(G, { show: 1 }, 0.56);
    tl.to(G, { x: GIVER_READY.x, y: GIVER_READY.y, angle: GIVER_READY.angle, duration: 0.36, ease: 'power3.out' }, 0.58);

    // 4. Pinch notes out of the wallet, one dip per note.
    let t = 0.9;
    for (let i = 0; i < n; i++) {
      const first = i === 0;
      if (first) {
        // anticipation: a small lift before the first dip
        tl.to(G, { y: GIVER_READY.y - 8, duration: 0.06, ease: 'sine.out' }, t);
        t += 0.06;
      } else {
        // loosen the grip a little to take the next note
        tl.to(G, { pinch: 0.55, duration: 0.05, ease: 'sine.out' }, t);
        t += 0.03;
      }
      tl.to(G, { x: WALLET_SLOT.x, y: WALLET_SLOT.y, angle: WALLET_SLOT.angle, duration: first ? 0.11 : 0.07, ease: 'power2.in' }, t);
      t += first ? 0.11 : 0.07;
      tl.to(G, { pinch: 1, duration: 0.05, ease: 'power2.out' }, t);
      tl.set(s.notes, { count: i + 1 }, t + 0.025);
      tl.set(s.wallet, { inside: n - i }, t + 0.025);
      t += 0.05;
      tl.to(G, { x: GIVER_LIFT.x, y: GIVER_LIFT.y - i * 3, angle: GIVER_LIFT.angle, duration: 0.08, ease: 'power2.out' }, t);
      tl.to(s.notes, { sway: i % 2 ? -5 : 5, duration: 0.08, ease: 'sine.out' }, t);
      t += 0.08;
    }

    // 5. Carry the stack over to the open palm on an arc; notes swing behind.
    // The giver lands where its notes sit exactly in the taker's palm.
    const handoff = SC.giverNotesSpot({ pose: 'giver.pinch', at: [0, 0], angle: -10 });
    const palm = SC.takerNotesSpot({});
    const HANDOFF = { x: palm.x - handoff.x, y: palm.y - handoff.y, angle: -10 };
    tl.to(G, { keyframes: { x: [GIVER_LIFT.x, 440, HANDOFF.x], y: [GIVER_LIFT.y - (n - 1) * 3, 118, HANDOFF.y], ease: 'none' }, duration: 0.28, ease: 'power1.inOut' }, t);
    tl.to(G, { angle: HANDOFF.angle, duration: 0.28, ease: 'power1.inOut' }, t);
    tl.to(s.notes, { keyframes: { sway: [n % 2 ? 5 : -5, -9, 4, 0] }, duration: 0.32, ease: 'sine.inOut' }, t);
    tl.to(s.wallet, { dx: 14, duration: 0.28, ease: 'sine.inOut' }, t);
    t += 0.28;

    // 6. Hand-off: taker closes on the notes, giver lets go a beat later.
    tl.to(s.taker, { grasp: 1, duration: 0.15, ease: 'power2.inOut' }, t);
    tl.set(s.notes, { holder: 'taker' }, t + 0.05);
    tl.to(s.notes, { toTaker: 1, duration: 0.12, ease: 'power2.out' }, t);
    tl.to(G, { release: 1, duration: 0.14, ease: 'power2.out' }, t + 0.06);
    tl.to(G, { x: HANDOFF.x + 28, y: HANDOFF.y - 34, angle: -16, duration: 0.2, ease: 'power2.out' }, t + 0.08);
    // a tiny tug as the notes change hands
    tl.to(s.taker, { dx: -5, duration: 0.07, ease: 'sine.out' }, t + 0.12);
    tl.to(s.taker, { dx: 0, duration: 0.08, ease: 'sine.in' }, t + 0.19);
    t += 0.24;

    // 7. Everyone leaves the way they came, staggered.
    tl.to(s.taker, { dx: -320, dy: 10, duration: 0.36, ease: 'power2.in' }, t);
    tl.to(s.wallet, { dx: 320, duration: 0.34, ease: 'power2.in' }, t + 0.05);
    tl.to(G, { x: GIVER_GONE.x, y: GIVER_GONE.y, angle: GIVER_GONE.angle, duration: 0.34, ease: 'power2.in' }, t + 0.1);
    t += 0.28;

    // 8. Circle shrinks back into the corner.
    tl.to(s, { circle: 0, duration: 0.26, ease: 'back.in(1.4)' }, t);
    return tl;
  }

  let active = null;
  let ttPolicy = null;

  // Pages that enforce Trusted Types reject plain strings in innerHTML. The
  // markup is our own SVG (no user input), so pass it through a policy there.
  function setHTML(el, markup) {
    try {
      el.innerHTML = markup;
      return;
    } catch (e) {
      if (!root.trustedTypes) throw e;
    }
    if (!ttPolicy) ttPolicy = root.trustedTypes.createPolicy('purchase-hands', { createHTML: (x) => x });
    el.innerHTML = ttPolicy.createHTML(markup);
  }

  function play(opts) {
    opts = opts || {};
    const doc = root.document;
    if (!doc || !doc.documentElement || !root.gsap || !SC) return null;
    if (active) active.stop();

    const n = noteCount(opts.amount);
    const s = initialState(n);

    // Size: the circle's radius is about 18% of the viewport width.
    const vw = root.innerWidth || 1280;
    const k = Math.max(0.7, Math.min(1.5, (vw * 0.18) / SC.CIRCLE.r));
    const host = doc.createElement('purchase-hands-overlay');
    host.style.cssText =
      `all: initial; position: fixed; top: 0; right: 0; width: ${Math.round(SC.W * k)}px; height: ${Math.round(SC.H * k)}px;` +
      'z-index: 2147483647; pointer-events: none; contain: strict;';
    host.setAttribute('aria-hidden', 'true');
    const shadow = host.attachShadow({ mode: 'closed' });
    const stage = doc.createElement('div');
    stage.style.cssText = `width: ${SC.W}px; height: ${SC.H}px; transform: scale(${k}); transform-origin: 0 0;`;
    shadow.appendChild(stage);
    doc.documentElement.appendChild(host);

    const draw = () => setHTML(stage, SC.scene(toScene(s), { page: false, id: 'ph' }));

    const reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let tl;
    try {
      if (reduced) {
        // No motion: show the hand-off moment briefly, fading in and out.
        setHTML(stage, SC.scene(handoffStill(n), { page: false, id: 'ph' }));
        tl = root.gsap.timeline({ paused: true });
        tl.fromTo(stage, { opacity: 0 }, { opacity: 1, duration: 0.25 }).to(stage, { opacity: 0, duration: 0.35 }, '+=1.1');
      } else {
        tl = buildTimeline(s, n, draw);
        draw();
      }
    } catch (e) {
      // This page won't let us draw (strict Trusted Types policy): skip quietly.
      host.remove();
      return null;
    }

    let resolveDone;
    const done = new Promise((r) => (resolveDone = r));
    const stop = () => {
      tl.kill();
      host.remove();
      if (active && active.host === host) active = null;
      resolveDone();
    };
    tl.eventCallback('onComplete', stop);
    // Safety net if the tab stops rendering frames.
    setTimeout(() => {
      if (!tl.paused()) stop();
    }, (tl.duration() + 2) * 1000);
    active = { host, stop };
    tl.play();
    return { timeline: tl, done, draw };
  }

  /** The hand-off moment as a still, for reduced motion. */
  function handoffStill(n) {
    const palm = SC.takerNotesSpot({});
    return {
      circle: 1,
      taker: { pose: 'taker.grasp' },
      wallet: { inside: 1, dx: 14 },
      giver: { pose: 'giver.release', at: [palm.x + 40, palm.y - 70], angle: -16 },
      notes: { count: n, holder: 'taker', x: palm.x, y: palm.y, rot: palm.rot },
    };
  }

  root.PurchaseHandsAnimation = { play, noteCount, initialState, toScene, buildTimeline };
})(typeof globalThis !== 'undefined' ? globalThis : this);
