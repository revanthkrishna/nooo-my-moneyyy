/*
 * Content script (isolated world, top frame only).
 *  - Relays purchase signals found by page-hook.js in the page's own world.
 *  - Scans the visible page text for confirmation phrases and order numbers.
 *  - Plays the animation when the background worker says so.
 */
(function () {
  'use strict';

  // The popup injects this script into tabs that were open before the extension loaded.
  // Skip if a live copy is already running here (a copy left from an older version has no runtime id).
  const prev = globalThis.__purchaseHandsContent;
  if (prev && prev.alive()) return;
  globalThis.__purchaseHandsContent = { alive: () => !!(globalThis.chrome && chrome.runtime && chrome.runtime.id) };

  const TAG = '__purchaseHands';
  const PAGE_SIGNAL_TYPES = ['analytics_purchase', 'shopify_checkout'];
  const R = globalThis.PurchaseHandsRules;
  const sent = new Set();

  function log(...args) {
    console.debug('[purchase-hands]', ...args);
  }

  function send(signal) {
    const key = location.href + '|' + signal.type + '|' + (signal.orderId || '');
    if (sent.has(key)) return;
    sent.add(key);
    log('signal', signal);
    try {
      chrome.runtime.sendMessage({ type: 'signal', signal, url: location.href }).catch(() => {});
    } catch (e) {
      // Extension was reloaded or removed; this page's script is orphaned.
    }
  }

  // Signals from page-hook.js. Only copy known fields of known types.
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (event.source !== window || !data || data[TAG] !== true || data.type !== 'signal') return;
    const s = data.signal || {};
    if (!PAGE_SIGNAL_TYPES.includes(s.type)) return;
    send({
      type: s.type,
      detail: String(s.detail || '').slice(0, 100),
      orderId: s.orderId === undefined ? undefined : String(s.orderId).slice(0, 100),
      value: typeof s.value === 'number' && Number.isFinite(s.value) ? s.value : undefined,
      currency: typeof s.currency === 'string' ? s.currency.slice(0, 3).toUpperCase() : undefined,
    });
  });

  function scanText() {
    if (!document.body) return;
    R.textSignals(document.body.innerText).forEach(send);
  }

  // Confirmation pages often render late (SPAs), so look a couple of times.
  function scheduleScans() {
    setTimeout(scanText, 1200);
    setTimeout(scanText, 4000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleScans, { once: true });
  } else {
    scheduleScans();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === 'celebrate') {
      globalThis.PurchaseHandsAnimation.play(msg);
      sendResponse({ ok: true });
    } else if (msg.type === 'rescan') {
      // Single-page app changed its URL; look at the new "page".
      scheduleScans();
      sendResponse({ ok: true });
    }
  });
})();
