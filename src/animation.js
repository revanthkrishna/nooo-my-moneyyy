/* The overlay: plays the hand-off animation in the top-right corner.

   Their hand comes in and waits, asking for the money with a "gimme" curl of its fingers (once as
   it arrives, then every few seconds); yours peeks in at the bottom holding the notes. You give it
   by dragging your hand up to theirs (any upward drag on the glass, or Enter / Space when it has
   focus); then the hand-off plays and it all slides away. It keeps asking until you give.
   The first time (until you have given once), a "drag to give" hint shows right of the notes after
   the first few seconds: it fades in, holds still, moves up and fades out, then again after a pause,
   until you start dragging.

   The animation is pre-rendered from the 3D scene in design/hand3d/ (see scripts/render-frames.mjs)
   into WebP frames under src/anim/. Here we only fetch those frames and draw them onto a canvas
   inside a closed shadow root, so nothing on the page can style or see it, and no page markup
   rules (CSP for images, Trusted Types) get in the way.

   globalThis.PurchaseHandsAnimation.play() → Promise of { ok: true, given } when it has finished
   (given: whether you handed it over), or { ok: false, reason } if it could not play (the reason is
   also logged to the console). */
(function (root) {
  'use strict';

  const MIN_SIZE = 264; // CSS px of the square overlay
  const MAX_SIZE = 408;
  const HINT_FONT = 'nooo-my-moneyyy-mulish'; // Mulish (SIL OFL), only the letters of the hint
  const HINT_FONT_FILE = 'assets/fonts/mulish-700-drag-to-give.woff2';
  const HINT_TEXT = 'drag\nto\ngive';
  const HINT_STEPS_MS = [400, 1000, 500, 150, 200]; // one showing of the hint: fade in, hold, move up, stop, fade out quickly
  const HINT_RISE_MS = HINT_STEPS_MS.reduce((a, b) => a + b, 0);
  const HINT_PAUSE_MS = 3000; // and the gap before the next
  const GIVE_AT = 0.35; // let go past this much of the way up and it goes the rest of the way
  const SETTLE_PER_S = 3; // how fast your hand finishes the way up, or drops back, after you let go
  const KEEP_DECODED = 16; // decoded frames kept at once (each is a 768 px bitmap)

  // Where the frames live: the extension package, or next to this script on a test page.
  const scriptSrc = root.document && root.document.currentScript && root.document.currentScript.src;
  /** A file in the extension package, or null outside the extension (test pages). */
  function packageURL(file) {
    const runtime = root.chrome && root.chrome.runtime;
    return runtime && typeof runtime.getURL === 'function' ? runtime.getURL(file) : null;
  }
  function baseURL() {
    const url = packageURL('src/anim/');
    if (url) return url;
    if (scriptSrc) return new URL('anim/', scriptSrc).href;
    return 'src/anim/';
  }

  /** Overlay size in CSS px for a viewport width: a bit over a quarter of the width, within limits. */
  function overlaySize(vw) {
    return Math.round(Math.max(MIN_SIZE, Math.min(MAX_SIZE, (vw || 1280) * 0.288)));
  }

  /** Which frame of a part (meta.parts.arrive, …) to show `ms` after it started, or -1 once it's over. */
  function frameAt(ms, part, fps) {
    const i = Math.floor((ms / 1000) * fps);
    return i >= part.count ? -1 : part.start + Math.max(0, i);
  }

  /** How far up you have dragged your hand (0 peeking … 1 at their hand): only upward movement
      counts, `span` px being the whole way. */
  function dragProgress(startY, y, span) {
    return Math.min(1, Math.max(0, (startY - y) / span));
  }

  /** The drag frame showing your hand `p` of the way up. */
  function dragFrame(p, part) {
    return part.start + Math.round(p * (part.count - 1));
  }

  /* The glass background: a rectangle peeking in from the page's top-right corner, in overlay units
     (0..1 across the square). Its top and right edges are `past` the page's, out of sight; the one
     corner you see whole, bottom left, has a squircle's curve (a quarter of |x|^n + |y|^n = 1, like
     Apple's app icons), starting `corner` away from where the edges would meet. */
  const SHAPE = { left: 0.4, bottom: 0.875, past: 0.06, corner: 0.3, n: 5 };

  /** Outline points of the rectangle, clockwise from its bottom right. */
  function shapePoints(steps = 48) {
    const { left, bottom, past, corner: r, n } = SHAPE;
    const pts = [[1 + past, bottom]];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * (Math.PI / 2);
      pts.push([left + r - r * Math.sin(a) ** (2 / n), bottom - r + r * Math.cos(a) ** (2 / n)]);
    }
    pts.push([left, -past], [1 + past, -past]);
    return pts;
  }

  /** How far the glass moves along the diagonal (right and up, in overlay units) to be fully off the page. */
  function slideDistance(pts) {
    return Math.max(...pts.map(([x, y]) => Math.min(1 - x, y))) + 0.02;
  }

  /** How far `t` is through [a, b], 0 … 1 (a jump at b when the span is empty). */
  const progress = (t, a, b) => (b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : t >= b ? 1 : 0);

  /** The glass's offset at `t` seconds: it slides in diagonally from the top-right corner,
      easing to a stop, and slides back out the same way, speeding up as it goes.
      slide = { in: [t0, t1], out: [t0, t1] }; returns [dx, dy] in overlay units. */
  function slideAt(t, slide, dist) {
    const away = t < slide.out[0]
      ? Math.pow(1 - progress(t, slide.in[0], slide.in[1]), 4) // 1 = off the page, 0 = in place
      : Math.pow(progress(t, slide.out[0], slide.out[1]), 3);
    return [away * dist, -away * dist];
  }

  /** The glass's opacity at `t` seconds when it fades in and out in place (smoothly, both ways).
      bg = { in: [t0, t1], out: [t0, t1] }. */
  function fadeAt(t, bg) {
    const smooth = (u) => u * u * (3 - 2 * u);
    return t < bg.out[0] ? smooth(progress(t, bg.in[0], bg.in[1])) : 1 - smooth(progress(t, bg.out[0], bg.out[1]));
  }

  /** Where the glass is and how visible at `t`: bg.motion 'fade' (in place, fading), 'slide'
      (diagonally from the corner) or 'slide+fade' (both at once). Returns { dx, dy, opacity }, offsets in overlay units. */
  function backgroundAt(t, bg, dist) {
    if (bg.motion !== 'fade') {
      const [dx, dy] = slideAt(t, bg, dist);
      return { dx, dy, opacity: bg.motion === 'slide' ? 1 : fadeAt(t, bg) };
    }
    return { dx: 0, dy: 0, opacity: fadeAt(t, bg) };
  }

  const frameName = (i) => 'frames/' + String(i).padStart(3, '0') + '.webp';

  function fontURL() {
    return packageURL(HINT_FONT_FILE) || new URL('../' + HINT_FONT_FILE, scriptSrc || root.location.href).href;
  }

  /* The hint's font, handed to the page's font list from the bytes (so the page's CSP for fonts
     doesn't apply). If it can't load, the hint falls back to the system sans serif. */
  let fontReady = null;
  function loadFont() {
    if (!fontReady) {
      fontReady = (async () => {
        if (typeof root.FontFace !== 'function' || !root.document || !root.document.fonts) return;
        const buf = await (await fetch(fontURL())).arrayBuffer();
        const face = new root.FontFace(HINT_FONT, buf, { weight: '700' });
        await face.load();
        root.document.fonts.add(face);
      })().catch(() => {});
    }
    return fontReady;
  }

  // Whether you have given once already, so the hint isn't needed (extension storage; on test
  // pages without it, the hint always shows).
  const localStore = () => root.chrome && root.chrome.storage && root.chrome.storage.local;
  async function hintLearnt() {
    try { return !!(localStore() && (await localStore().get('hintLearnt')).hintLearnt); } catch (_) { return false; }
  }
  function learnHint() {
    try { if (localStore()) localStore().set({ hintLearnt: true }).catch(() => {}); } catch (_) { /* ignore */ }
  }

  let cache = null; // { meta, blobs } — fetched once per page, only when a checkout starts
  async function load() {
    if (cache) return cache;
    const base = baseURL();
    const meta = await (await fetch(base + 'anim.json')).json();
    const blobs = await Promise.all(
      Array.from({ length: meta.count }, (_, i) => fetch(base + frameName(i)).then((r) => {
        if (!r.ok) throw new Error('frame ' + i + ': ' + r.status);
        return r.blob();
      })),
    );
    cache = { meta, blobs };
    return cache;
  }

  let active = null;

  /* Glass, after the glassmorphism skill (github.com/pedronauck/skills): a smoked, mostly opaque but still
     translucent tint that blurs and saturates the page behind it, a soft sheen from the top right,
     and a thin light rim brighter towards the top right. Nothing above the glass may set filter,
     opacity < 1, mask or clip-path, or the blur would only see the overlay itself. All styling goes
     through the CSSOM (element.style), which page CSPs allow, rather than a <style> element. */
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function makeGlass(doc, size, pts, clip) {
    const glass = doc.createElement('div');
    glass.style.cssText =
      'position: absolute; inset: 0; will-change: transform;' +
      'clip-path: ' + clip + ';' +
      'background:' +
      ' radial-gradient(90% 70% at 88% 8%, rgba(255, 255, 255, 0.26), rgba(255, 255, 255, 0) 60%),' +
      ' linear-gradient(225deg, rgba(104, 114, 128, 0.68), rgba(52, 60, 72, 0.8));' +
      '-webkit-backdrop-filter: blur(16px) saturate(1.6) brightness(1.02);' +
      'backdrop-filter: blur(16px) saturate(1.6) brightness(1.02);';

    const rim = doc.createElementNS(SVG_NS, 'svg');
    rim.setAttribute('viewBox', '0 0 100 100');
    rim.setAttribute('preserveAspectRatio', 'none');
    rim.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; will-change: transform;';
    const grad = doc.createElementNS(SVG_NS, 'linearGradient');
    grad.setAttribute('id', 'rim');
    grad.setAttribute('gradientUnits', 'userSpaceOnUse');
    [['x1', 100], ['y1', 0], ['x2', 10], ['y2', 90]].forEach(([k, v]) => grad.setAttribute(k, v));
    [[0, 0.8], [0.55, 0.35], [1, 0.18]].forEach(([o, a]) => {
      const stop = doc.createElementNS(SVG_NS, 'stop');
      stop.setAttribute('offset', o);
      stop.setAttribute('stop-color', '#fff');
      stop.setAttribute('stop-opacity', a);
      grad.appendChild(stop);
    });
    const defs = doc.createElementNS(SVG_NS, 'defs');
    defs.appendChild(grad);
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M' + pts.map(([x, y]) => (x * 100).toFixed(2) + ' ' + (y * 100).toFixed(2)).join(' L') + ' Z');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'url(#rim)');
    path.setAttribute('stroke-width', '1.25');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    rim.append(defs, path);

    const dist = slideDistance(pts);
    const place = (t, bg) => {
      const { dx, dy, opacity } = backgroundAt(t, bg, dist);
      const tf = 'translate(' + (dx * size).toFixed(2) + 'px, ' + (dy * size).toFixed(2) + 'px)';
      // opacity on the glass itself (never on a parent of it, which would stop the blur)
      for (const el of [glass, rim]) {
        el.style.transform = tf;
        el.style.opacity = opacity.toFixed(3);
      }
    };
    return { glass, rim, place };
  }

  function makeOverlay(doc, size, px, pts) {
    const host = doc.createElement('purchase-hands-overlay');
    host.style.cssText =
      `all: initial; position: fixed; top: 0; right: 0; width: ${size}px; height: ${size}px;` +
      'z-index: 2147483647; pointer-events: none; contain: strict;';
    const shadow = host.attachShadow({ mode: 'closed' });
    // the outline, for the glass and for what you can grab
    const clip = 'polygon(' + pts.map(([x, y]) => (x * 100).toFixed(2) + '% ' + (y * 100).toFixed(2) + '%').join(', ') + ')';
    const { glass, rim, place } = makeGlass(doc, size, pts, clip);
    const canvas = doc.createElement('canvas');
    canvas.width = px;
    canvas.height = px;
    canvas.style.cssText = `position: absolute; inset: 0; display: block; width: ${size}px; height: ${size}px;`;
    // What you drag: the glass only (clip-path also limits where it can be grabbed), so the page
    // around it stays clickable. It takes pointers only while their hand waits.
    const hit = doc.createElement('div');
    hit.style.cssText =
      'position: absolute; inset: 0; pointer-events: none; cursor: grab; touch-action: none; outline: none;' +
      '-webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent;' +
      'clip-path: ' + clip + ';';
    hit.setAttribute('role', 'button');
    hit.setAttribute('aria-label', 'drag your hand up to hand over the money');
    shadow.append(glass, rim, canvas, hit);
    doc.documentElement.appendChild(host);
    return { host, shadow, canvas, ctx: canvas.getContext('2d'), glass, rim, place, hit };
  }

  /* "drag / to / give", left aligned, just right of the notes in your hand while it peeks in,
     vertically centred on them. notes: their box as fractions of the overlay (anim.json drag.notes).
     The outer box places it; the inner one rises and fades. */
  function makeHint(doc, size, notes) {
    const box = doc.createElement('div');
    const px = Math.round(size * 0.0433);
    box.style.cssText =
      'position: absolute; pointer-events: none; transition: opacity 200ms ease-out;' +
      `left: ${((notes.right + 0.029) * size).toFixed(1)}px; top: ${(((notes.top + notes.bottom) / 2) * size).toFixed(1)}px;` +
      'transform: translateY(-50%);';
    const text = doc.createElement('div');
    text.textContent = HINT_TEXT;
    text.style.cssText =
      `white-space: pre; text-align: left; text-transform: lowercase; color: #fff;` +
      `font: 700 ${px}px/1.08 '${HINT_FONT}', system-ui, -apple-system, 'Segoe UI', sans-serif; letter-spacing: 0.01em;` +
      'text-shadow: 0 1px 2px rgba(20, 24, 32, 0.45); opacity: 0; will-change: transform, opacity;';
    box.appendChild(text);
    const at = (k, opacity, offset, easing = 'linear') => ({ offset, opacity, easing, transform: `translateY(${(k * px).toFixed(1)}px)` });
    return {
      el: box,
      // fades in where it sits and holds still, then moves up (still fully there), stops, and
      // quickly fades away
      rise: () => {
        if (typeof text.animate !== 'function') { text.style.opacity = '1'; return; }
        const offset = (n) => HINT_STEPS_MS.slice(0, n).reduce((a, b) => a + b, 0) / HINT_RISE_MS;
        text.animate([
          at(0, 0, 0, 'ease-out'),
          at(0, 1, offset(1)),
          at(0, 1, offset(2), 'ease-in-out'),
          at(-0.8, 1, offset(3)),
          at(-0.8, 1, offset(4), 'ease-in'),
          at(-0.8, 0, 1),
        ], { duration: HINT_RISE_MS });
      },
      still: () => { text.style.opacity = '1'; }, // reduced motion: just there
      stop: () => { box.style.opacity = '0'; },
    };
  }

  const reducedMotion = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const moved = (b, dx, dy) => ({ left: b.left + dx, right: b.right + dx, top: b.top + dy, bottom: b.bottom + dy });

  const skip = (reason) => {
    if (root.console) root.console.warn('[purchase-hands] animation skipped:', reason);
    return { ok: false, reason };
  };

  /* look (only the test page passes one, to try out other backgrounds): { points: the outline instead
     of the rectangle's, shift: [dx, dy] moving the hands, bg: how it comes and goes, instead of
     anim.json's }, all in overlay units. */
  async function play(look) {
    const doc = root.document;
    if (!doc || !doc.documentElement) return skip('no document');
    if (typeof root.createImageBitmap !== 'function') return skip('this browser cannot decode the frames');
    if (active) active.stop();

    const pts = (look && look.points) || shapePoints();
    const [sx, sy] = (look && look.shift) || [0, 0];
    let data, learnt;
    try {
      [data, learnt] = await Promise.all([load(), hintLearnt(), loadFont()]);
    } catch (e) {
      return skip('could not load the frames from ' + baseURL() + ' (' + (e && e.message) + ')');
    }
    const { meta, blobs } = data;
    const P = meta.parts;
    if (!P) return skip('the frames are from an older render (no parts in anim.json)');
    const size = overlaySize(root.innerWidth);
    const { host, shadow, canvas, ctx, glass, rim, place, hit } = makeOverlay(doc, size, meta.size, pts);
    const hint = !learnt && meta.drag.notes ? makeHint(doc, size, moved(meta.drag.notes, sx, sy)) : null;
    if (hint) shadow.appendChild(hint.el);
    const bg = (look && look.bg) || meta.bg;
    // a fade moves on with every frame drawn (24 a second); this blends the steps between them
    if (bg.motion !== 'slide' && !reducedMotion()) for (const el of [glass, rim]) el.style.transition = 'opacity 42ms linear';
    const dist = slideDistance(pts);
    const reduced = reducedMotion();
    const WAITING = P.arrive.start + P.arrive.count - 1; // their hand waiting, yours peeking
    const span = meta.drag.span * size; // px of upward drag from peeking to the hand-off

    let stopped = false;
    let given = false;
    let resolveDone;
    const done = new Promise((r) => (resolveDone = r));

    // Decoded frames, the most recently used kept; only the latest frame asked for is drawn.
    const bitmaps = new Map();
    const get = (i) => {
      let b = bitmaps.get(i);
      if (b) bitmaps.delete(i);
      else b = root.createImageBitmap(blobs[i]).catch(() => null);
      bitmaps.set(i, b);
      while (bitmaps.size > KEEP_DECODED) {
        const [j, old] = bitmaps.entries().next().value;
        bitmaps.delete(j);
        old.then((x) => x && x.close && x.close());
      }
      return b;
    };
    let wanted = -1;
    let drawnFrame = -1; // what's on the canvas now, and the glass time it was placed at
    let drawnBg = NaN;
    const show = (i, tBg) => {
      wanted = i;
      if (i === drawnFrame && tBg === drawnBg) return Promise.resolve(); // already showing
      return get(i).then((bmp) => {
        if (stopped || !bmp || wanted !== i) return;
        place(tBg, bg); // the glass moves in step with the hands drawn in the frame
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        // the frames carry the hands whole: cut them to the glass, where it is as it slides
        const { dx, dy } = backgroundAt(tBg, bg, dist);
        ctx.save();
        ctx.beginPath();
        pts.forEach(([x, y]) => ctx.lineTo((x + dx) * canvas.width, (y + dy) * canvas.height));
        ctx.clip();
        ctx.drawImage(bmp, sx * canvas.width, sy * canvas.height, canvas.width, canvas.height);
        ctx.restore();
        drawnFrame = i;
        drawnBg = tBg;
      });
    };
    const prefetch = (from, n, part) => {
      for (let k = from; k < from + n && k < part.start + part.count; k++) if (k >= part.start) get(k);
    };

    const stop = () => {
      if (stopped) return;
      stopped = true;
      host.remove();
      bitmaps.forEach((p) => p.then((b) => b && b.close && b.close()).catch(() => {}));
      bitmaps.clear();
      if (active && active.host === host) active = null;
      resolveDone({ ok: true, given });
    };
    active = { host, stop };

    /* What's happening: arrive → wait ⇄ beckon; drag (you hold it) → settle (let go: on up, or back
       down) → give → gone. Their hand asks every few seconds for as long as it waits. */
    let phase = 'arrive';
    let since = 0; // when the phase started (rAF time)
    let p = 0; // how far up your hand is
    let settleTo = 0;
    let nextAsk = 0; // when their hand asks again
    let hintAt = Infinity; // when the hint next shows (if it's wanted)
    let hintOver = !hint; // once you start dragging (or give), it's done
    const endHint = () => { if (!hintOver) { hintOver = true; hint.stop(); } };
    let grab = null; // { id, startY } while dragging
    /* While their hand just waits there's nothing to draw, so the frame loop sleeps until shortly
       before the next ask or hint is due, then checks every frame again as before (so they start
       on the same frame). A drag or a key press wakes it at once. */
    const WAKE_EARLY_MS = 250;
    let sleeping = null; // the timer while asleep (-1: asleep with nothing due)
    const wake = () => {
      if (sleeping === null) return;
      if (sleeping !== -1) root.clearTimeout(sleeping);
      sleeping = null;
      root.requestAnimationFrame(tick);
    };

    const setPhase = (name, now) => { phase = name; since = now; };
    const toWait = (now) => {
      setPhase('wait', now);
      show(WAITING, meta.waitBg);
      hit.style.pointerEvents = 'auto';
      hit.tabIndex = 0;
      prefetch(P.drag.start, 6, P.drag);
      if (!reduced) prefetch(P.beckon.start, 6, P.beckon);
    };
    const toGive = (now) => {
      given = true;
      learnHint();
      endHint();
      setPhase('give', now);
      hit.style.pointerEvents = 'none';
      hit.style.cursor = '';
      if (reduced) {
        // No motion: a still of the hand-off, then the overlay fades away.
        show(meta.stillFrame, meta.waitBg);
        root.setTimeout(() => fadeAll('0', 350), 1200);
        root.setTimeout(stop, 1600);
      } else prefetch(P.give.start, 8, P.give);
    };
    const layers = [glass, rim, canvas];
    const fadeAll = (o, ms) => layers.forEach((el) => {
      el.style.transition = 'opacity ' + ms + 'ms ease-out';
      el.style.opacity = o;
    });

    const tick = (now) => {
      if (stopped) return;
      // time in the current phase (read afresh: a phase can change part-way through a tick)
      const ms = () => now - since;
      if (phase === 'arrive') {
        // the hint first comes a few seconds after their hand first asks
        if (reduced) { toWait(now); nextAsk = Infinity; hintAt = now + meta.ask.every * 1000; }
        else {
          const i = frameAt(ms(), P.arrive, meta.fps);
          if (i < 0) { toWait(now); nextAsk = now; hintAt = now + meta.ask.every * 1000; }
          else { show(i, P.arrive.t0 + (i - P.arrive.start) / meta.fps); prefetch(i + 1, 4, P.arrive); }
        }
      }
      if (!hintOver && (phase === 'wait' || phase === 'beckon') && now >= hintAt) {
        if (reduced) { hint.still(); hintAt = Infinity; }
        else { hint.rise(); hintAt = now + HINT_RISE_MS + HINT_PAUSE_MS; }
      }
      if (phase === 'wait' && now >= nextAsk) {
        setPhase('beckon', now);
        nextAsk = now + meta.ask.every * 1000;
      }
      if (phase === 'beckon') {
        const i = frameAt(ms(), P.beckon, meta.fps);
        if (i < 0) { setPhase('wait', now); show(WAITING, meta.waitBg); }
        else { show(i, meta.waitBg); prefetch(i + 1, 4, P.beckon); }
      }
      if (phase === 'settle') {
        // never backwards: letting go stamps the event's clock, which can be a little later than
        // this frame's, so the first frame of a settle can come out slightly negative
        const step = (SETTLE_PER_S * Math.max(0, ms())) / 1000;
        since = now;
        p = settleTo > p ? Math.min(settleTo, p + step) : Math.max(settleTo, p - step);
        show(dragFrame(p, P.drag), meta.waitBg);
        if (p === settleTo) {
          if (p >= 1) toGive(now);
          else { toWait(now); nextAsk = now + meta.ask.every * 1000; }
        }
      }
      if (phase === 'give' && !reduced) {
        const i = frameAt(ms(), P.give, meta.fps);
        if (i < 0) return stop();
        show(i, P.give.t0 + (i - P.give.start) / meta.fps);
        prefetch(i + 1, 6, P.give);
      }
      if (phase === 'wait') {
        const due = Math.min(nextAsk, hintOver ? Infinity : hintAt) - now;
        if (due === Infinity) { sleeping = -1; return; }
        if (due > 2 * WAKE_EARLY_MS) {
          sleeping = root.setTimeout(() => { sleeping = null; root.requestAnimationFrame(tick); }, due - WAKE_EARLY_MS);
          return;
        }
      }
      root.requestAnimationFrame(tick);
    };

    // Dragging: only up counts, and your hand only moves along its way to theirs.
    const startDrag = (e) => {
      if (grab || !['wait', 'beckon', 'settle'].includes(phase) || (e.button !== undefined && e.button !== 0)) return;
      e.preventDefault();
      grab = { id: e.pointerId, startY: e.clientY + p * span };
      try { hit.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      hit.style.cursor = 'grabbing';
      endHint(); // you've found out how: no more hint (even if you let go early)
      setPhase('drag', root.performance.now());
      wake();
      show(dragFrame(p, P.drag), meta.waitBg);
      // the way up from here, fewer than KEEP_DECODED so the first of them aren't evicted again
      prefetch(dragFrame(p, P.drag), KEEP_DECODED - 2, P.drag);
    };
    const moveDrag = (e) => {
      if (!grab || e.pointerId !== grab.id) return;
      e.preventDefault();
      p = dragProgress(grab.startY, e.clientY, span);
      show(dragFrame(p, P.drag), meta.waitBg);
      if (p >= 1) endDrag(e);
    };
    const endDrag = (e) => {
      if (!grab || (e && e.pointerId !== grab.id)) return;
      grab = null;
      hit.style.cursor = 'grab';
      settleTo = p >= GIVE_AT ? 1 : 0;
      setPhase('settle', root.performance.now());
    };
    hit.addEventListener('pointerdown', startDrag);
    hit.addEventListener('pointermove', moveDrag);
    hit.addEventListener('pointerup', endDrag);
    hit.addEventListener('pointercancel', endDrag);
    hit.addEventListener('lostpointercapture', endDrag);
    hit.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && ['wait', 'beckon'].includes(phase)) {
        e.preventDefault();
        settleTo = 1;
        setPhase('settle', root.performance.now());
        wake();
      }
    });

    if (reduced) {
      // No motion: it fades in with their hand already waiting, and never beckons. Each layer fades
      // on its own: opacity on a parent of the glass would stop it blurring the page.
      layers.forEach((el) => { el.style.opacity = '0'; });
      await show(WAITING, meta.waitBg);
      layers.forEach((el) => { el.style.opacity = '0'; }); // drawing placed the glass at full opacity
      root.requestAnimationFrame(() => fadeAll('1', 250));
    } else {
      place(P.arrive.t0, bg);
      prefetch(P.arrive.start, 6, P.arrive);
      await get(P.arrive.start);
    }
    root.requestAnimationFrame((now) => { since = now; tick(now); });
    return done;
  }

  root.PurchaseHandsAnimation = { play, HINT_RISE_MS, frameAt, dragProgress, dragFrame, GIVE_AT, overlaySize, SHAPE, shapePoints, slideDistance, slideAt, fadeAt, backgroundAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PurchaseHandsAnimation;
})(typeof globalThis !== 'undefined' ? globalThis : this);
