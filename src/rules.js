/*
 * Detection rules.
 *
 * Shared by the background service worker (via importScripts), the content
 * script (listed before it in the manifest) and the Node tests (via require).
 * Everything here is pure: it takes URLs / text / request bodies and returns
 * "signals"; checkoutOnPage / checkoutOnSignal decide when a checkout starts (play).
 * isPurchase is the same decision for the after-purchase signals.
 *
 * The animation plays BEFORE the money goes: when you reach a store's checkout,
 * or a card number field or payment sheet shows up. The old after-purchase rules
 * (order confirmations) are kept below but switched off in TRIGGERS.
 */
(function (root) {
  'use strict';

  const TRIGGERS = {
    beforePurchase: true, // checkout pages, card fields, payment sheets
    afterPurchase: false, // order confirmations (off: by then it's too late to say "nooo")
  };

  /* ---------- Before the purchase ---------- */

  // Any one of these starts a checkout, which plays the animation once (see checkoutOnSignal).
  const CHECKOUT = [
    'checkout_page', // the URL is a checkout step of a known store, platform or a plain /checkout
    'payment_field', // a card number field (or a payment provider's card frame) is on screen
    'payment_sheet', // the page opened the browser's payment sheet (Google Pay, Apple Pay …)
  ];

  // Checkout steps of the big stores (host, path; `not` rules out a confirmation on the same path).
  // Only patterns with a source (README, "Checkout pages"); stores not listed here are still caught by
  // the plain /checkout rule below or by their card fields.
  const STORE_CHECKOUTS = [
    { name: 'Amazon', host: /(^|\.)amazon\.[a-z.]+$/, path: /^\/(?:-\/[a-z_-]+\/)?gp\/buy\/(?!thankyou)/i },
    { name: 'Amazon', host: /(^|\.)amazon\.[a-z.]+$/, path: /^\/checkout\/p\//i },
    { name: 'eBay', host: /^pay\.ebay\.[a-z.]+$/, path: /^\/r?g?xo\b/i, not: /[?&]action=success/i },
    { name: 'Walmart', host: /(^|\.)walmart\.com$/, path: /^\/checkout(?:\/|$)/i },
    { name: 'Target', host: /(^|\.)target\.com$/, path: /^\/co-(?!cart|thankyou)[a-z]/i },
    { name: 'Best Buy', host: /(^|\.)bestbuy\.com$/, path: /^\/checkout\/r\//i },
    { name: 'Costco', host: /(^|\.)costco\.com$/, path: /(?:CheckoutReviewDisplayView|BillingPaymentDisplayView|OrderBillingView|PaymentMethodDisplayView|CostcoOrderReview)/i },
    { name: 'Home Depot', host: /(^|\.)homedepot\.com$/, path: /^\/(?:my)?checkout/i },
    { name: 'Wayfair', host: /(^|\.)wayfair\.com$/, path: /^\/v\/checkout\/(?!basket)/i },
    { name: "Kohl's", host: /(^|\.)kohls\.com$/, path: /^\/checkout\/(?!shopping_cart)/i },
    { name: 'Chewy', host: /(^|\.)chewy\.com$/, path: /^\/app\/checkout/i },
  ];

  // Store platforms that thousands of smaller shops run on.
  const PLATFORM_CHECKOUTS = [
    { name: 'Shopify', host: /./, path: /\/checkouts\/(?:[a-z]{1,3}\/)?[^/]+/i },
    { name: 'Shopify', host: /(^|\.)checkout\.shopify\.com$/, path: /./ },
    { name: 'Stripe Checkout', host: /^(checkout|buy)\.stripe\.com$/, path: /\/(?:c\/)?pay\/|\/[a-z0-9_]+/i },
  ];

  // Any other site: a path segment that is exactly "checkout" (WooCommerce, BigCommerce, Magento and
  // most custom stores), e.g. /checkout, /checkout/, /checkout/shipping, /en/checkout, /checkout.php.
  const GENERIC_CHECKOUT = /\/checkouts?(?:\/|\.(?:html?|php|aspx?|jsp)(?:$|[?#])|$)/i;
  // … but not these, which share the word: carts and confirmations.
  const NOT_CHECKOUT = /\/checkout\/(?:cart|basket|bag)\b|order-received|thank[-_]?you|confirm(?:ation|ed)?\b|success|complete/i;

  // Payment providers' card-number frames (the card fields live in a frame from the provider's site).
  const PAYMENT_FRAMES = [
    { name: 'Stripe', re: /^https:\/\/js\.stripe\.com\/v3\/elements-inner-(?:card|payment)/i },
    { name: 'Shopify', re: /^https:\/\/checkout\.(?:pci\.)?shopifycs\.com\//i },
    { name: 'Braintree', re: /^https:\/\/assets\.braintreegateway\.com\/web\/[^?#]*hosted-fields/i },
    { name: 'Adyen', re: /^https:\/\/checkoutshopper-[a-z0-9-]+\.adyen\.com\/[^?#]*securedfields/i },
    { name: 'PayPal', re: /^https:\/\/(?:www\.)?paypal\.com\/smart\/card-fields/i },
    { name: 'CyberSource', re: /^https:\/\/flex\.cybersource\.com\/microform/i },
    { name: 'Checkout.com', re: /^https:\/\/(?:[a-z0-9-]+\.)?frames\.checkout\.com\//i },
  ];

  // A card number field in the page itself: autocomplete hints first, then common names.
  const CARD_AUTOCOMPLETE = /\bcc-(?:number|csc|exp)\b/i;
  const CARD_NAME = /(?:^|[^a-z])(?:cc|card|credit[-_ ]?card)[-_ .]?(?:num(?:ber)?|no)(?:$|[^a-z])|cardnumber|ccnumber|creditcardnumber/i;
  const CARD_PLACEHOLDER = /\b\d{4}\s\d{4}\s\d{4}\s\d{4}\b|card number/i;

  function findStoreCheckout(u) {
    const list = [...STORE_CHECKOUTS, ...PLATFORM_CHECKOUTS];
    return list.find((s) => s.host.test(u.hostname) && s.path.test(u.pathname) && !(s.not && s.not.test(u.href)));
  }

  /** Is this URL a checkout step (not a cart, not a confirmation)? Returns a `checkout_page` signal or []. */
  function checkoutSignals(url) {
    const u = parseUrl(url);
    if (!u || !/^https?:$/.test(u.protocol)) return [];
    if (urlSignals(url).length || NOT_CHECKOUT.test(u.pathname) || isCartPage(url)) return []; // a confirmation or cart
    const store = findStoreCheckout(u);
    if (store) return [{ type: 'checkout_page', detail: store.name }];
    if (GENERIC_CHECKOUT.test(u.pathname)) return [{ type: 'checkout_page', detail: 'checkout URL' }];
    return [];
  }

  /** Is this frame src a payment provider's card field? Returns the provider's name or null. */
  function paymentFrame(src) {
    const p = PAYMENT_FRAMES.find((f) => f.re.test(String(src || '')));
    return p ? p.name : null;
  }

  /** Does this input look like a card number field? Takes plain attribute strings (no values). */
  function isCardField(attrs) {
    const a = attrs || {};
    if (CARD_AUTOCOMPLETE.test(a.autocomplete || '')) return true;
    if (CARD_NAME.test(a.name || '') || CARD_NAME.test(a.id || '')) return true;
    return CARD_PLACEHOLDER.test(a.placeholder || '') || CARD_PLACEHOLDER.test(a.label || '');
  }

  /** The site a checkout belongs to: secure1.store.apple.com → apple.com, shop.co.uk stays shop.co.uk. */
  function siteKey(url) {
    const u = parseUrl(url);
    if (!u || !/^https?:$/.test(u.protocol)) return '';
    if (/^[\d.]+$|^\[|^localhost$/.test(u.hostname)) return u.host; // an IP address or this machine: as is
    const labels = u.hostname.replace(/^www\./, '').split('.');
    if (labels.length <= 2) return labels.join('.');
    const sld = labels[labels.length - 2];
    const keep = (/^(?:co|com|org|net|ac|gov|edu|ne|or)$/.test(sld) && labels[labels.length - 1].length === 2) ||
      /^(?:myshopify|shopifypreview)$/.test(sld) ? 3 : 2;
    return labels.slice(-keep).join('.');
  }

  // Cart pages sit between checkout steps (back to the cart to change a quantity): they neither start
  // nor end a checkout.
  const CART_PAGE = /\/(?:cart|basket|bag|my-?bag|shopping[-_]?(?:cart|bag)|viewcart)(?:\/|\.|$)|\/mycart\b|\/sc\/view\b|\/gp\/(?:cart|aw\/c)\b|checkoutcart(?:display)?view|\/co-cart\b/i;

  function isCartPage(url) {
    const u = parseUrl(url);
    return !!u && CART_PAGE.test(u.pathname);
  }

  /** A checkout's own id, where the URL carries one (Shopify's token, Amazon's purchase id). */
  function checkoutId(url) {
    const u = parseUrl(url);
    if (!u) return null;
    const shopify = u.pathname.match(/\/checkouts\/(?:[a-z]{1,3}\/)?([A-Za-z0-9_-]{8,})/);
    if (shopify) return 'shopify:' + shopify[1];
    const amazon = u.pathname.match(/\/checkout\/p\/(p-[0-9-]+)/) || [null, u.searchParams.get('purchaseId')];
    if (amazon[1] && /amazon\./.test(u.hostname)) return 'amazon:' + amazon[1];
    return null;
  }

  /*
   * One checkout plays once. Per tab, `state` remembers the checkout in progress:
   *   { site, id, pageUrl, pageCheckout, ended, done, pages, at }
   * - Moving between checkout steps, reloading, going back to the cart, or a detour to another
   *   site (PayPal, the bank's card check) keeps the same checkout: no replay.
   * - Leaving it for an ordinary page of the same store (the order confirmation, a product,
   *   the home page) ends it, so the next checkout plays again. So does a new checkout id.
   * - Except coming back to one of its own pages (where it had a signal) within RESUME_MS, before
   *   reaching an order confirmation: that's the same checkout picked up again. Some stores' steps
   *   aren't recognisable from the URL, so stepping back to one (shipping) and on again (payment)
   *   looks like leaving and coming back.
   */
  const RESUME_MS = 30 * 60 * 1000;
  const MAX_PAGES = 20;

  /** A page of a checkout, for coming back to it: the address without the query or #fragment. */
  function pageKey(url) {
    const u = parseUrl(url);
    return u ? u.origin + u.pathname.replace(/\/+$/, '') : '';
  }

  /** The tab moved to `url`. Closes out the page it was on. */
  function checkoutOnPage(state, url) {
    if (!state) return null;
    const left = state.pageUrl;
    const plain = left && siteKey(left) === state.site && !state.pageCheckout && !isCartPage(left);
    const confirmation = siteKey(url) === state.site && urlSignals(url).length > 0;
    return {
      ...state,
      ended: state.ended || plain,
      done: !!state.done || confirmation,
      pageUrl: url,
      pageCheckout: checkoutSignals(url).length > 0,
    };
  }

  /** A checkout signal on `url` at time `now`. Returns the new state and whether this is a new
      checkout (play). */
  function checkoutOnSignal(state, url, now = Date.now()) {
    const site = siteKey(url);
    const id = checkoutId(url);
    const page = pageKey(url);
    const resumed = !!state && state.ended && !state.done && Array.isArray(state.pages) &&
      state.pages.includes(page) && now - state.at < RESUME_MS;
    const same = !!state && (!state.ended || resumed) && state.site === site && !(id && state.id && id !== state.id);
    const pages = same && Array.isArray(state.pages) ? state.pages.filter((p) => p !== page) : [];
    return {
      play: !same,
      state: {
        site,
        id: id || (same ? state.id : null),
        pageUrl: url,
        pageCheckout: true,
        ended: false,
        done: false,
        pages: [...pages, page].slice(-MAX_PAGES),
        at: now,
      },
    };
  }

  /* ---------- After the purchase (off; see TRIGGERS) ---------- */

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
    TRIGGERS,
    CHECKOUT,
    checkoutSignals,
    paymentFrame,
    isCardField,
    siteKey,
    isCartPage,
    checkoutId,
    checkoutOnPage,
    checkoutOnSignal,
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
