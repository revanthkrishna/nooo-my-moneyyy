/*
 * Content script (isolated world, top frame only).
 *  - Watches for a card number field coming on screen (an input, or a payment provider's card frame).
 *    Only the fields' attributes are looked at, never what's typed in them.
 *  - Relays signals found by page-hook.js in the page's own world (payment sheet opening, and the
 *    after-purchase analytics signals when that trigger is on).
 *  - Scans the visible page text for confirmation phrases and order numbers (after-purchase only).
 *  - Plays the animation when the background worker says so, once the page is showing.
 */
(function () {
  'use strict';

  // Run once per page. The manifest injects this once, and nothing else injects it any more, so this
  // is only a safety net against a second copy; a copy orphaned by an extension update has no
  // runtime id and doesn't count as live.
  const prev = globalThis.__purchaseHandsContent;
  if (prev && prev.alive()) return;
  globalThis.__purchaseHandsContent = { alive: () => !!(globalThis.chrome && chrome.runtime && chrome.runtime.id) };

  const TAG = '__purchaseHands';
  const R = globalThis.PurchaseHandsRules;
  const PAGE_SIGNAL_TYPES = ['payment_sheet', ...(R.TRIGGERS.afterPurchase ? ['analytics_purchase', 'shopify_checkout'] : [])];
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
    if (!R.TRIGGERS.afterPurchase) return;
    setTimeout(scanText, 1200);
    setTimeout(scanText, 4000);
  }

  // --- Card fields: checked when the page changes, at most every 700 ms, until one is found ---
  let cardFound = false;
  let cardTimer = null;
  let cardObserver = null;

  function visible(el) {
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  }

  function labelOf(el) {
    const id = el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
    return (el.getAttribute('aria-label') || '') + ' ' + (id ? id.textContent : '');
  }

  function findCardField() {
    for (const f of document.querySelectorAll('iframe[src]')) {
      const name = R.paymentFrame(f.src);
      if (name && visible(f)) return name + ' card field';
    }
    for (const el of document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button])')) {
      // the label is looked up only if the other attributes don't decide it
      const attrs = { autocomplete: el.getAttribute('autocomplete'), name: el.name, id: el.id, placeholder: el.placeholder, get label() { return labelOf(el); } };
      if (R.isCardField(attrs) && visible(el)) return 'card number field';
    }
    return null;
  }

  function checkCardFields() {
    cardTimer = null;
    if (!(chrome.runtime && chrome.runtime.id)) {
      // The extension was updated or removed: this copy is orphaned and can't report, so stop watching.
      if (cardObserver) cardObserver.disconnect();
      return;
    }
    if (cardFound || !document.body) return;
    const found = findCardField();
    if (!found) return;
    cardFound = true;
    send({ type: 'payment_field', detail: found });
  }

  function soonCheckCardFields() {
    if (!cardFound && !cardTimer) cardTimer = setTimeout(checkCardFields, 700);
  }

  function watchCardFields() {
    if (!R.TRIGGERS.beforePurchase) return;
    soonCheckCardFields();
    cardObserver = new MutationObserver(soonCheckCardFields);
    cardObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'src'],
    });
    window.addEventListener('load', soonCheckCardFields, { once: true });
  }

  function onReady() {
    scheduleScans();
    watchCardFields();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady, { once: true });
  } else {
    onReady();
  }

  // --- Playing: wait until the page has content and the tab is the one being looked at ---
  let playing = false;

  function playWhenShowing() {
    if (playing) return;
    playing = true;
    const go = () => {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', go, { once: true });
        return;
      }
      if (document.visibilityState !== 'visible') {
        document.addEventListener('visibilitychange', go, { once: true });
        return;
      }
      try {
        chrome.runtime.sendMessage({ type: 'played' }).catch(() => {}); // the worker can stop handing it on
      } catch (e) {
        // orphaned
      }
      Promise.resolve(globalThis.PurchaseHandsAnimation.play())
        .finally(() => (playing = false))
        .catch((e) => log('animation failed', e));
    };
    go();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === 'celebrate') {
      playWhenShowing();
      sendResponse({ ok: true });
    } else if (msg.type === 'rescan') {
      // Single-page app changed its URL; look at the new "page". Signals it already sent may count
      // again here (back at a page after a finished checkout); the worker decides whether to play.
      sent.clear();
      cardFound = false;
      soonCheckCardFields();
      scheduleScans();
      sendResponse({ ok: true });
    }
  });
})();
