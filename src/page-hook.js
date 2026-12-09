/*
 * Runs in the page's own JavaScript world (manifest "world": "MAIN") so it can see:
 *   - the page opening the browser's payment sheet (PaymentRequest.show, ApplePaySession.begin):
 *     Google Pay / Apple Pay "about to pay" moments, e.g. express checkout from a product page
 *   - (after-purchase trigger) Google Tag Manager / gtag pushes to window.dataLayer, and
 *     Shopify's window.Shopify.checkout object on the thank-you page
 * Findings are posted to the content script with window.postMessage.
 *
 * Only plain strings and numbers are posted; nothing is sent off the device.
 */
(function () {
  'use strict';

  const TAG = '__purchaseHands';
  // The after-purchase trigger (rules.js TRIGGERS.afterPurchase, which this page-world script can't
  // read; a test keeps the two in step). While it's off, window.dataLayer and Shopify aren't watched.
  const AFTER_PURCHASE = false;
  const PURCHASE_EVENTS = /^(purchase|transaction|order_?complete(d)?|checkout_?complete(d)?)$/i;

  function num(v) {
    if (v === null || v === undefined || v === '') return undefined;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
    return Number.isFinite(n) ? n : undefined;
  }

  function str(v) {
    return v === null || v === undefined || v === '' ? undefined : String(v);
  }

  /** Recognise a purchase in one dataLayer entry. Returns signal fields or null. */
  function parseDataLayerItem(item) {
    if (!item || typeof item !== 'object') return null;

    // gtag('event', 'purchase', {...}) pushes its `arguments` object.
    if (typeof item.length === 'number' && item[0] === 'event') {
      if (!PURCHASE_EVENTS.test(String(item[1]))) return null;
      const p = item[2] || {};
      return {
        detail: 'gtag event "' + item[1] + '"',
        orderId: str(p.transaction_id),
        value: num(p.value),
        currency: str(p.currency),
      };
    }

    const ec = item.ecommerce || {};
    const ua = (ec.purchase && ec.purchase.actionField) || null;

    // GA4 recommended event, or a custom purchase-like GTM event.
    if (typeof item.event === 'string' && PURCHASE_EVENTS.test(item.event)) {
      return {
        detail: 'dataLayer event "' + item.event + '"',
        orderId: str(ec.transaction_id ?? (ua && ua.id) ?? item.transactionId),
        value: num(ec.value ?? (ua && ua.revenue) ?? item.transactionTotal),
        currency: str(ec.currency ?? ec.currencyCode ?? item.currency),
      };
    }

    // Universal Analytics enhanced ecommerce without an event name.
    if (ua) {
      return {
        detail: 'dataLayer ecommerce.purchase',
        orderId: str(ua.id),
        value: num(ua.revenue),
        currency: str(ec.currencyCode),
      };
    }

    // Legacy GTM "standard ecommerce".
    if (item.transactionId && item.transactionTotal !== undefined) {
      return {
        detail: 'dataLayer transactionId',
        orderId: str(item.transactionId),
        value: num(item.transactionTotal),
        currency: str(item.transactionCurrency),
      };
    }

    return null;
  }

  function install() {
    function report(type, fields) {
      if (!fields) return;
      window.postMessage({ [TAG]: true, type: 'signal', signal: Object.assign({ type }, fields) }, '*');
    }

    function inspect(item) {
      try {
        report('analytics_purchase', parseDataLayerItem(item));
      } catch (e) {
        /* never break the page */
      }
    }

    function hookArray(arr) {
      if (!Array.isArray(arr) || arr[TAG]) return;
      try {
        Object.defineProperty(arr, TAG, { value: true });
      } catch (e) {
        return;
      }
      arr.forEach(inspect);
      const originalPush = arr.push;
      arr.push = function () {
        for (let i = 0; i < arguments.length; i++) inspect(arguments[i]);
        return originalPush.apply(this, arguments);
      };
    }

    // window.dataLayer usually doesn't exist yet at document_start, so watch
    // for it being assigned and hook whichever array ends up there.
    function watchGlobalArray(name) {
      let current = window[name];
      hookArray(current);
      const desc = Object.getOwnPropertyDescriptor(window, name);
      if (desc && !desc.configurable) return;
      try {
        Object.defineProperty(window, name, {
          configurable: true,
          enumerable: true,
          get() {
            return current;
          },
          set(v) {
            current = v;
            hookArray(v);
          },
        });
      } catch (e) {
        /* ignore */
      }
    }

    function checkShopify() {
      try {
        const c = window.Shopify && window.Shopify.checkout;
        if (c && c.order_id) {
          report('shopify_checkout', {
            detail: 'Shopify checkout',
            orderId: str(c.order_id),
            value: num(c.total_price),
            currency: str(c.currency),
          });
        }
      } catch (e) {
        /* ignore */
      }
    }

    // Report the payment sheet opening, then call the page's own method unchanged (same `this`,
    // same arguments, same result), so payments work exactly as before.
    function watchMethod(Ctor, method, detail) {
      try {
        const proto = Ctor && Ctor.prototype;
        const original = proto && proto[method];
        if (typeof original !== 'function' || original[TAG]) return;
        const wrapped = function () {
          try {
            report('payment_sheet', { detail });
          } catch (e) {
            /* never break the payment */
          }
          return original.apply(this, arguments);
        };
        Object.defineProperty(wrapped, TAG, { value: true });
        Object.defineProperty(proto, method, { value: wrapped, configurable: true, writable: true, enumerable: true });
      } catch (e) {
        /* ignore */
      }
    }

    watchMethod(window.PaymentRequest, 'show', 'payment sheet');
    watchMethod(window.ApplePaySession, 'begin', 'Apple Pay sheet');

    if (AFTER_PURCHASE) {
      watchGlobalArray('dataLayer');
      document.addEventListener('DOMContentLoaded', checkShopify, { once: true });
      window.addEventListener('load', checkShopify, { once: true });
    }
  }

  if (typeof window === 'undefined') {
    module.exports = { parseDataLayerItem, AFTER_PURCHASE };
  } else {
    install();
  }
})();
