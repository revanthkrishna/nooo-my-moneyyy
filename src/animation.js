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

  function makeOverlay(doc, size, px) {
    const host = doc.createElement('purchase-hands-overlay');
    host.style.cssText =
      `all: initial; position: fixed; top: 0; right: 0; width: ${size}px; height: ${size}px;` +
      'z-index: 2147483647; pointer-events: none; contain: strict;';
    host.setAttribute('aria-hidden', 'true');
    const shadow = host.attachShadow({ mode: 'closed' });
    const canvas = doc.createElement('canvas');
    canvas.width = px;
    canvas.height = px;
    canvas.style.cssText = `display: block; width: ${size}px; height: ${size}px;`;
    shadow.appendChild(canvas);
    doc.documentElement.appendChild(host);
    return { host, canvas, ctx: canvas.getContext('2d') };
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
    const { host, canvas, ctx } = makeOverlay(doc, size, meta.size);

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
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    };

    const reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Safety net in case the tab stops giving us animation frames.
    setTimeout(stop, (meta.duration + 3) * 1000);

    if (reduced) {
      // No motion: the hand-off moment as a still, fading in and out.
      canvas.style.opacity = '0';
      canvas.style.transition = 'opacity 250ms ease-out';
      await draw(meta.stillFrame);
      root.requestAnimationFrame(() => { canvas.style.opacity = '1'; });
      setTimeout(() => {
        canvas.style.transition = 'opacity 350ms ease-in';
        canvas.style.opacity = '0';
      }, 1350);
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

  root.PurchaseHandsAnimation = { play, frameAt, overlaySize };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PurchaseHandsAnimation;
})(typeof globalThis !== 'undefined' ? globalThis : this);
