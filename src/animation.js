/* Purchase Hands: plays the hand-off animation in the top-right corner.

   The animation is pre-rendered from the 3D scene in design/hand3d/ (see scripts/render-frames.mjs)
   into WebP frames under src/anim/. Here we only fetch those frames and draw them onto a canvas
   inside a closed shadow root, so nothing on the page can style or see it, and no page markup
   rules (CSP for images, Trusted Types) get in the way.

   globalThis.PurchaseHandsAnimation.play() → Promise of { ok: true } when it has finished,
   or { ok: false, reason } if it could not play (the reason is also logged to the console). */
(function (root) {
  'use strict';

  const MIN_SIZE = 220; // CSS px of the square overlay
  const MAX_SIZE = 340;

  // Where the frames live: the extension package, or next to this script on a test page.
  const scriptSrc = root.document && root.document.currentScript && root.document.currentScript.src;
  function baseURL() {
    if (root.chrome && root.chrome.runtime && typeof root.chrome.runtime.getURL === 'function') {
      return root.chrome.runtime.getURL('src/anim/');
    }
    if (scriptSrc) return new URL('anim/', scriptSrc).href;
    return 'src/anim/';
  }

  /** Overlay size in CSS px for a viewport width: about a quarter of the width, within limits. */
  function overlaySize(vw) {
    return Math.round(Math.max(MIN_SIZE, Math.min(MAX_SIZE, (vw || 1280) * 0.24)));
  }

  /** Which frame to show `ms` after the start, or -1 once the animation is over. */
  function frameAt(ms, meta) {
    const i = Math.floor((ms / 1000) * meta.fps);
    return i >= meta.count ? -1 : Math.max(0, i);
  }

  /* The glass background: a Reuleaux triangle (constant width, each side an arc centred on the
     opposite corner) with softly rounded corners, in overlay units (0..1 across the square).
     One corner points down into the page, turned 14° towards the right (dir: the direction it
     points, in degrees clockwise from the right); the side across the top runs just past the top
     edge and the right corner just past the right edge, so it sits flush in the page's corner.
     Shape, size and angle as set by hand on the storyboard ("Glass triangle · shape and angle"). */
  const SHAPE = { cx: 0.614, cy: 0.346, width: 0.983, round: 0.049, dir: 76 }; // 15% up from the storyboard's size

  /** Outline points of the rounded triangle: for each outward normal direction, the boundary point
      that faces it (a corner's rounding, or a point on the arc opposite a corner). */
  function shapePoints(n = 180, shape = SHAPE) {
    const { cx, cy, width: w, round: r, dir } = shape;
    const R = w / Math.sqrt(3);
    const rad = (d) => (d * Math.PI) / 180;
    const off = (a, b) => ((a - b + 540) % 360) - 180; // signed angle a − b in (−180, 180]
    const V = [0, 1, 2].map((k) => [cx + R * Math.cos(rad(dir + 120 * k)), cy + R * Math.sin(rad(dir + 120 * k))]);
    const pts = [];
    for (let j = 0; j < n; j++) {
      const phi = dir + (360 * j) / n;
      const nx = Math.cos(rad(phi)), ny = Math.sin(rad(phi));
      let p = null;
      for (let k = 0; k < 3 && !p; k++) {
        if (Math.abs(off(phi, dir + 120 * k)) <= 30) p = V[k];
        else if (Math.abs(off(phi, dir + 120 * k + 180)) <= 30) p = [V[k][0] + w * nx, V[k][1] + w * ny];
      }
      pts.push([p[0] + r * nx, p[1] + r * ny]);
    }
    return pts;
  }

  /** How far the triangle moves along the diagonal (right and up, in overlay units) to be fully off the page. */
  function slideDistance(pts) {
    return Math.max(...pts.map(([x, y]) => Math.min(1 - x, y))) + 0.02;
  }

  /** The triangle's offset at `t` seconds: it slides in diagonally from the top-right corner,
      easing to a stop, and slides back out the same way, speeding up as it goes.
      slide = { in: [t0, t1], out: [t0, t1] }; returns [dx, dy] in overlay units. */
  function slideAt(t, slide, dist) {
    const seg = (a, b) => (b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : t >= b ? 1 : 0);
    const away = t < slide.out[0]
      ? Math.pow(1 - seg(slide.in[0], slide.in[1]), 4) // 1 = off the page, 0 = in place
      : Math.pow(seg(slide.out[0], slide.out[1]), 3);
    return [away * dist, -away * dist];
  }

  /** The triangle's opacity at `t` seconds when it fades in and out in place (smoothly, both ways).
      bg = { in: [t0, t1], out: [t0, t1] }. */
  function fadeAt(t, bg) {
    const seg = (a, b) => (b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : t >= b ? 1 : 0);
    const smooth = (u) => u * u * (3 - 2 * u);
    return t < bg.out[0] ? smooth(seg(bg.in[0], bg.in[1])) : 1 - smooth(seg(bg.out[0], bg.out[1]));
  }

  /** Where the triangle is and how visible at `t`: bg.motion 'fade' (in place, fading) or 'slide'
      (diagonally from the corner). Returns { dx, dy, opacity }, offsets in overlay units. */
  function backgroundAt(t, bg, dist) {
    if (bg.motion === 'slide') {
      const [dx, dy] = slideAt(t, bg, dist);
      return { dx, dy, opacity: 1 };
    }
    return { dx: 0, dy: 0, opacity: fadeAt(t, bg) };
  }

  const frameName = (i) => 'frames/' + String(i).padStart(3, '0') + '.webp';

  let cache = null; // { meta, blobs } — fetched once per page, only when a purchase happens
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
  function makeGlass(doc, size) {
    const pts = shapePoints();
    const glass = doc.createElement('div');
    glass.style.cssText =
      'position: absolute; inset: 0; will-change: transform;' +
      'clip-path: polygon(' + pts.map(([x, y]) => (x * 100).toFixed(2) + '% ' + (y * 100).toFixed(2) + '%').join(', ') + ');' +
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

  function makeOverlay(doc, size, px) {
    const host = doc.createElement('purchase-hands-overlay');
    host.style.cssText =
      `all: initial; position: fixed; top: 0; right: 0; width: ${size}px; height: ${size}px;` +
      'z-index: 2147483647; pointer-events: none; contain: strict;';
    host.setAttribute('aria-hidden', 'true');
    const shadow = host.attachShadow({ mode: 'closed' });
    const { glass, rim, place } = makeGlass(doc, size);
    const canvas = doc.createElement('canvas');
    canvas.width = px;
    canvas.height = px;
    canvas.style.cssText = `position: absolute; inset: 0; display: block; width: ${size}px; height: ${size}px;`;
    shadow.append(glass, rim, canvas);
    doc.documentElement.appendChild(host);
    return { host, canvas, ctx: canvas.getContext('2d'), glass, rim, place };
  }

  const skip = (reason) => {
    if (root.console) root.console.warn('[purchase-hands] animation skipped:', reason);
    return { ok: false, reason };
  };

  async function play() {
    const doc = root.document;
    if (!doc || !doc.documentElement) return skip('no document');
    if (typeof root.createImageBitmap !== 'function') return skip('this browser cannot decode the frames');
    if (active) active.stop();

    let data;
    try {
      data = await load();
    } catch (e) {
      return skip('could not load the frames from ' + baseURL() + ' (' + (e && e.message) + ')');
    }
    const { meta, blobs } = data;
    const size = overlaySize(root.innerWidth);
    const { host, canvas, ctx, glass, rim, place } = makeOverlay(doc, size, meta.size);
    const bg = meta.bg || (meta.slide ? { motion: 'slide', ...meta.slide } : { motion: 'fade', in: [0, 0], out: [meta.duration, meta.duration] });
    place(0, bg);

    let stopped = false;
    let resolveDone;
    const done = new Promise((r) => (resolveDone = r));
    const bitmaps = new Map();
    const stop = () => {
      if (stopped) return;
      stopped = true;
      host.remove();
      bitmaps.forEach((p) => p.then((b) => b && b.close && b.close()).catch(() => {}));
      bitmaps.clear();
      if (active && active.host === host) active = null;
      resolveDone({ ok: true });
    };
    active = { host, stop };

    // Decode a few frames ahead; drop the ones already shown.
    const get = (i) => {
      if (!bitmaps.has(i)) bitmaps.set(i, root.createImageBitmap(blobs[i]).catch(() => null));
      return bitmaps.get(i);
    };
    const draw = async (i) => {
      const bmp = await get(i);
      if (stopped || !bmp) return;
      place(i / meta.fps, bg); // the glass moves and fades in step with the hands drawn in the frame
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    };

    const reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Safety net in case the tab stops giving us animation frames.
    setTimeout(stop, (meta.duration + 3) * 1000);

    if (reduced) {
      // No motion: the hand-off moment as a still, fading in and out. Each layer fades on its own:
      // opacity on a parent of the glass would stop it blurring the page.
      const layers = [glass, rim, canvas];
      const fade = (o, ms, curve) => layers.forEach((el) => {
        el.style.transition = 'opacity ' + ms + 'ms ' + curve;
        el.style.opacity = o;
      });
      layers.forEach((el) => { el.style.opacity = '0'; });
      await draw(meta.stillFrame);
      layers.forEach((el) => { el.style.opacity = '0'; }); // drawing placed the glass at full opacity
      root.requestAnimationFrame(() => fade('1', 250, 'ease-out'));
      setTimeout(() => fade('0', 350, 'ease-in'), 1350);
      setTimeout(stop, 1750);
      return done;
    }

    for (let i = 0; i < 6; i++) get(i);
    await get(0);
    let t0 = null;
    let shown = -1;
    const tick = (now) => {
      if (stopped) return;
      if (t0 === null) t0 = now;
      const i = frameAt(now - t0, meta);
      if (i < 0) return stop();
      if (i !== shown) {
        shown = i;
        draw(i);
        for (let k = 1; k <= 6 && i + k < meta.count; k++) get(i + k);
        for (const j of bitmaps.keys()) {
          if (j < i - 1) {
            bitmaps.get(j).then((b) => b && b.close && b.close());
            bitmaps.delete(j);
          }
        }
      }
      root.requestAnimationFrame(tick);
    };
    root.requestAnimationFrame(tick);
    return done;
  }

  root.PurchaseHandsAnimation = { play, frameAt, overlaySize, SHAPE, shapePoints, slideDistance, slideAt, fadeAt, backgroundAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PurchaseHandsAnimation;
})(typeof globalThis !== 'undefined' ? globalThis : this);
