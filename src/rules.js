/*
 * Purchase detection rules.
 *
 * Shared by the background service worker (via importScripts), the content
 * script (listed before it in the manifest) and the Node tests (via require).
 * Everything here is pure: it takes URLs / text / request bodies and returns
 * "signals". isPurchase() decides whether a page's signals add up to a purchase.
 */
(function (root) {
  'use strict';

  // The rule: a purchase is ANY one strong signal, or ALL of the weak ones.
  //
  // Strong signals only happen on real order confirmations.
  const STRONG = [
    'analytics_purchase', // GA4 / Meta / TikTok / Pinterest purchase event
    'shopify_checkout',   // window.Shopify.checkout on the thank-you page
    'platform_url',       // a known store platform's order-confirmation URL
  ];
  // Weak signals each show up on plenty of non-purchase pages (newsletter
  // "thank you" pages, help articles), so they only count together.
  const WEAK = [
    'url_keyword',        // /thank-you, /order-confirmation, /checkout/success …
    'confirmation_text',  // "Thank you for your order" etc.
    'order_number',       // "Order #10482"
  ];

  const PLATFORM_URL_PATTERNS = [
    { name: 'Shopify', re: /\/checkouts\/(?:[a-z]{1,3}\/)?[^/]+\/thank[-_]you/i },
    { name: 'WooCommerce', re: /\/checkout\/order-received\/\d+/i },
    { name: 'Amazon', re: /(^|\.)amazon\.[a-z.]+\/gp\/buy\/thankyou/i },
    { name: 'Amazon', re: /(^|\.)amazon\.[a-z.]+\/checkout\/[^?]*thankyou/i },
    { name: 'Magento', re: /\/checkout\/onepage\/success/i },
    { name: 'BigCommerce', re: /\/checkout\/order-confirmation/i },
  ];

  const URL_KEYWORDS =
    /(thank[-_]?you|order[-_]?(?:confirm\w*|complete\w*|success|received|placed)|checkout[-_/]?(?:success|complete\w*|confirm\w*)|purchase[-_]?(?:complete\w*|confirm\w*|success)|payment[-_]?success)/i;

  const CONFIRMATION_PHRASES = [
    'thank you for your order',
    'thanks for your order',
    'thank you for your purchase',
    'thanks for your purchase',
    'thank you for shopping',
    'your order has been placed',
    'your order has been received',
    "we've received your order",
    'we have received your order',
    'your order is confirmed',
    'your order is complete',
    'order confirmed',
    'order complete',
    'payment successful',
  ];

  const ORDER_NUMBER =
    /\b(?:order|confirmation)\s*(?:number|no\.?|id|#)\s*[:#]?\s*#?\s*([A-Z0-9][A-Z0-9-]{3,})/i;

  // webRequest URL filters for the analytics hits parseAnalyticsHit understands.
  const ANALYTICS_URL_FILTERS = [
    '*://*.google-analytics.com/g/collect*',
    '*://*.analytics.google.com/g/collect*',
    '*://*.facebook.com/tr*',
    '*://analytics.tiktok.com/api/v2/pixel*',
    '*://ct.pinterest.com/*',
  ];

  function num(v) {
    if (v === null || v === undefined || v === '') return undefined;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
    return Number.isFinite(n) ? n : undefined;
  }

  function str(v) {
    return v === null || v === undefined || v === '' ? undefined : String(v);
  }

  function parseUrl(url) {
    try {
      return new URL(url);
    } catch (e) {
      return null;
    }
  }

  /** Signals that can be read from the page URL alone. */
  function urlSignals(url) {
    const u = parseUrl(url);
    if (!u || !/^https?:$/.test(u.protocol)) return [];
    const where = u.hostname + u.pathname;
    const platform = PLATFORM_URL_PATTERNS.find((p) => p.re.test(where));
    if (platform) return [{ type: 'platform_url', detail: platform.name }];
    if (URL_KEYWORDS.test(u.pathname + u.search)) return [{ type: 'url_keyword', detail: u.pathname }];
    return [];
  }

  /** Signals from the visible text of the page. */
  function textSignals(text) {
    const raw = String(text || '').slice(0, 30000);
    const lower = raw.toLowerCase().replace(/[‘’]/g, "'");
    const signals = [];
    const phrase = CONFIRMATION_PHRASES.find((p) => lower.includes(p));
    if (phrase) signals.push({ type: 'confirmation_text', detail: phrase });
    const m = raw.match(ORDER_NUMBER);
    if (m && /\d/.test(m[1])) signals.push({ type: 'order_number', detail: m[1], orderId: m[1] });
    return signals;
  }

  function mergeParams(base, extra) {
    const out = new URLSearchParams(base);
    for (const [k, v] of extra) out.set(k, v);
    return out;
  }

  function tryJson(text) {
    try {
      return JSON.parse(text);
    } catch (e) {
      return null;
    }
  }

  /**
   * Recognise a purchase in an outgoing analytics / ad-pixel request.
   * Returns an `analytics_purchase` signal or null.
   */
  function parseAnalyticsHit(url, body) {
    const u = parseUrl(url);
    if (!u) return null;
    const host = u.hostname;
    const path = u.pathname;
    body = body || '';

    // Google Analytics 4: /g/collect, events in the query or one per body line.
    if (/(^|\.)(google-analytics\.com|analytics\.google\.com)$/.test(host) && path.endsWith('/g/collect')) {
      const events = [u.searchParams];
      for (const line of body.split(/\r?\n/)) {
        if (line.trim()) events.push(mergeParams(u.searchParams, new URLSearchParams(line)));
      }
      const p = events.find((e) => e.get('en') === 'purchase');
      if (!p) return null;
      return {
        type: 'analytics_purchase',
        detail: 'Google Analytics 4',
        orderId: str(p.get('ep.transaction_id')),
        value: num(p.get('epn.value') ?? p.get('ep.value')),
        currency: str(p.get('cu') ?? p.get('ep.currency')),
      };
    }

    // Meta (Facebook) Pixel: /tr?ev=Purchase&cd[value]=…
    if (/(^|\.)facebook\.com$/.test(host) && /^\/tr\/?$/.test(path)) {
      const p = body.includes('=') ? mergeParams(u.searchParams, new URLSearchParams(body)) : u.searchParams;
      if (p.get('ev') !== 'Purchase') return null;
      return {
        type: 'analytics_purchase',
        detail: 'Meta Pixel',
        orderId: str(p.get('cd[order_id]')),
        value: num(p.get('cd[value]')),
        currency: str(p.get('cd[currency]')),
      };
    }

    // TikTok Pixel: JSON body, single event or { batch: [...] }.
    if (host === 'analytics.tiktok.com' && path.startsWith('/api/v2/pixel')) {
      const j = tryJson(body);
      if (!j) return null;
      const list = Array.isArray(j.batch) ? j.batch : [j];
      const ev = list.find((e) => e && e.event === 'CompletePayment');
      if (!ev) return null;
      const props = ev.properties || {};
      return {
        type: 'analytics_purchase',
        detail: 'TikTok Pixel',
        orderId: str(props.order_id),
        value: num(props.value),
        currency: str(props.currency),
      };
    }

    // Pinterest Tag: ct.pinterest.com/v3/?event=checkout&ed={...}
    if (host === 'ct.pinterest.com') {
      const p = body.includes('=') ? mergeParams(u.searchParams, new URLSearchParams(body)) : u.searchParams;
      if (p.get('event') !== 'checkout') return null;
      const ed = tryJson(p.get('ed') || '') || {};
      return {
        type: 'analytics_purchase',
        detail: 'Pinterest Tag',
        orderId: str(ed.order_id),
        value: num(ed.value),
        currency: str(ed.currency),
      };
    }

    return null;
  }

  /** Any one strong signal, or every weak signal. */
  function isPurchase(signals) {
    const seen = new Set(signals.map((s) => s.type));
    return STRONG.some((t) => seen.has(t)) || WEAK.every((t) => seen.has(t));
  }

  /** Best order id / amount / currency across signals, strong signals first. */
  function summarize(signals) {
    const rank = (s) => (STRONG.includes(s.type) ? 0 : 1);
    const ranked = [...signals].sort((a, b) => rank(a) - rank(b));
    const pick = (key) => {
      const s = ranked.find((x) => x[key] !== undefined && x[key] !== null && x[key] !== '');
      return s ? s[key] : undefined;
    };
    return {
      orderId: pick('orderId'),
      amount: pick('value'),
      currency: pick('currency'),
      types: [...new Set(ranked.map((s) => s.type))],
    };
  }

  /** Keys used to avoid celebrating the same order twice (e.g. on reload). */
  function dedupeKeys(url, orderId) {
    const keys = [];
    const u = parseUrl(url);
    if (u) keys.push('url:' + u.origin + u.pathname + u.search);
    if (u && orderId) keys.push('order:' + u.hostname.replace(/^www\./, '') + ':' + orderId);
    return keys;
  }

  const api = {
    STRONG,
    WEAK,
    ANALYTICS_URL_FILTERS,
    urlSignals,
    textSignals,
    parseAnalyticsHit,
    isPurchase,
    summarize,
    dedupeKeys,
  };

  root.PurchaseHandsRules = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
