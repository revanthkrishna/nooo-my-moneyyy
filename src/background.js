/*
 * Background service worker: the decision maker.
 *
 * Before the purchase (on): when a tab reaches a checkout (a checkout URL, a card number field,
 * the payment sheet), it plays the animation once for that checkout. Each tab's checkout in
 * progress is kept in chrome.storage.session (see checkoutOnPage / checkoutOnSignal in rules.js),
 * so moving between checkout steps doesn't replay it but the next checkout does.
 *
 * After the purchase (off, see R.TRIGGERS): collects order-confirmation signals per tab (URL
 * rules, analytics hits seen via webRequest, page signals) and plays once per order.
 */
importScripts('rules.js');

const R = globalThis.PurchaseHandsRules;
const DECIDE_DELAY_MS = 700; // after-purchase: wait briefly so a later signal can add the order id
const SEEN_LIMIT = 500;
const CONTENT_SIGNAL_TYPES = [
  ...(R.TRIGGERS.beforePurchase ? ['payment_field', 'payment_sheet'] : []),
  ...(R.TRIGGERS.afterPurchase ? ['analytics_purchase', 'shopify_checkout', 'confirmation_text', 'order_number'] : []),
];

chrome.runtime.onInstalled.addListener(({ reason }) => {
  // The welcome page, once, on a fresh install (not on updates or reloads).
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/welcome.html') }).catch(() => {});
  }
  // Earlier versions kept a list of recent checkouts for a testing popup; nothing shows it any
  // more, so it's not kept, and an old copy is deleted.
  chrome.storage.local.remove('history').catch(() => {});
});

/** tabId -> { url, signals, celebrated, timer } for the page currently in that tab. */
const tabs = new Map();

function log(...args) {
  console.debug('[purchase-hands]', ...args);
}

function tabState(tabId) {
  let s = tabs.get(tabId);
  if (!s) {
    s = { url: '', signals: [], celebrated: false, timer: null };
    tabs.set(tabId, s);
  }
  return s;
}

function resetTab(tabId, url) {
  const old = tabs.get(tabId);
  if (old && old.timer) clearTimeout(old.timer);
  tabs.set(tabId, { url, signals: [], celebrated: false, timer: null });
  R.urlSignals(url).forEach((signal) => addSignal(tabId, signal));
}

function addSignal(tabId, signal) {
  if (tabId < 0) return;
  const s = tabState(tabId);
  s.signals.push(signal);
  const purchase = R.isPurchase(s.signals);
  log('tab', tabId, signal.type, signal.detail || '', purchase ? '→ purchase' : '');
  if (s.celebrated || s.timer || !purchase) return;
  s.timer = setTimeout(() => decide(tabId, s), DECIDE_DELAY_MS);
}

async function decide(tabId, s) {
  s.timer = null;
  if (tabs.get(tabId) !== s || s.celebrated) return; // tab navigated away meanwhile
  s.celebrated = true;

  if (!s.url) {
    try {
      s.url = (await chrome.tabs.get(tabId)).url || '';
    } catch (e) {
      return;
    }
  }

  const summary = R.summarize(s.signals);
  const stored = await chrome.storage.local.get({ seen: {} });
  const keys = R.dedupeKeys(s.url, summary.orderId);
  const duplicate = keys.some((k) => stored.seen[k]);

  log(duplicate ? 'already played for this order' : 'play', summary);
  if (duplicate) return;

  const now = Date.now();
  keys.forEach((k) => (stored.seen[k] = now));
  const seen = Object.fromEntries(
    Object.entries(stored.seen)
      .sort((x, y) => y[1] - x[1])
      .slice(0, SEEN_LIMIT)
  );
  await chrome.storage.local.set({ seen });

  play(tabId);
}

/* A play isn't done until the page starts showing it. If the tab moves on first (a script
   redirect right after the signal, so the page that got it is unloading), the next page gets it,
   as long as that's within a few seconds. The content script says 'played' when it starts. */
const HANDOFF_MS = 8000;
const unplayed = new Map(); // tabId -> when its play was asked for

function play(tabId) {
  unplayed.set(tabId, Date.now());
  deliver(tabId, { type: 'celebrate' });
}

/** The tab moved to a new page: hand on a play its last page didn't get to show. */
function handOnPlay(tabId) {
  const at = unplayed.get(tabId);
  if (at === undefined) return;
  if (Date.now() - at > HANDOFF_MS) unplayed.delete(tabId);
  else deliver(tabId, { type: 'celebrate' });
}

/** Send to the tab's top frame, retrying while its content script loads. */
async function deliver(tabId, msg, attempt = 0) {
  try {
    await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
  } catch (e) {
    if (attempt < 6) setTimeout(() => deliver(tabId, msg, attempt + 1), 500);
  }
}

/* ---------- Before the purchase: one play per checkout ---------- */

// Events for one tab are handled one at a time, in order (a page change and a signal can arrive together).
const queues = new Map();
function inOrder(tabId, fn) {
  const next = (queues.get(tabId) || Promise.resolve()).then(fn).catch((e) => log('error', e));
  queues.set(tabId, next);
  return next;
}

const checkoutKey = (tabId) => 'checkout:' + tabId;

async function loadCheckout(tabId) {
  const key = checkoutKey(tabId);
  return (await chrome.storage.session.get({ [key]: null }))[key];
}

function saveCheckout(tabId, state) {
  return chrome.storage.session.set({ [checkoutKey(tabId)]: state });
}

/** The tab moved to a new page: close out the old one, then see whether the new URL is a checkout. */
function checkoutPage(tabId, url) {
  return inOrder(tabId, async () => {
    const state = R.checkoutOnPage(await loadCheckout(tabId), url);
    if (state) await saveCheckout(tabId, state);
    for (const signal of R.checkoutSignals(url)) await checkoutSignal(tabId, url, signal);
  });
}

/** A checkout signal (call inside inOrder). Plays if it starts a new checkout. */
async function checkoutSignal(tabId, url, signal) {
  const { state, play: isNew } = R.checkoutOnSignal(await loadCheckout(tabId), url);
  await saveCheckout(tabId, state);
  log('tab', tabId, signal.type, signal.detail || '', isNew ? '→ new checkout, play' : '(same checkout)');
  if (isNew) play(tabId);
}

function requestBodyText(body) {
  if (!body) return '';
  if (body.formData) {
    const p = new URLSearchParams();
    for (const [k, values] of Object.entries(body.formData)) values.forEach((v) => p.append(k, v));
    return p.toString();
  }
  if (body.raw) {
    const decoder = new TextDecoder();
    return body.raw.map((part) => (part.bytes ? decoder.decode(part.bytes) : '')).join('');
  }
  return '';
}

// 1. Page URL changes (full loads and single-page-app route changes).
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (!info.url) return;
  inOrder(tabId, () => handOnPlay(tabId));
  if (R.TRIGGERS.beforePurchase) checkoutPage(tabId, info.url);
  if (R.TRIGGERS.afterPurchase) resetTab(tabId, info.url);
  chrome.tabs.sendMessage(tabId, { type: 'rescan' }, { frameId: 0 }).catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  const s = tabs.get(tabId);
  if (s && s.timer) clearTimeout(s.timer);
  tabs.delete(tabId);
  unplayed.delete(tabId);
  // After any event still being handled for the tab, so that can't save its checkout back afterwards.
  const last = inOrder(tabId, () => chrome.storage.session.remove(checkoutKey(tabId)).catch(() => {}));
  last.then(() => {
    if (queues.get(tabId) === last) queues.delete(tabId);
  });
});

// 2. Analytics / ad-pixel purchase hits leaving the browser (observed, never blocked; after-purchase only).
// Needs the "webRequest" permission, which the manifest leaves out while after-purchase is off: add it
// back to manifest.json when switching TRIGGERS.afterPurchase on.
if (R.TRIGGERS.afterPurchase && chrome.webRequest) {
  chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (details.tabId < 0) return;
      const signal = R.parseAnalyticsHit(details.url, requestBodyText(details.requestBody));
      if (signal) addSignal(details.tabId, signal);
    },
    { urls: R.ANALYTICS_URL_FILTERS },
    ['requestBody']
  );
}

// 3. Signals from the content script in the page's top frame.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === 'played' && sender.tab && sender.frameId === 0) {
    unplayed.delete(sender.tab.id);
    return;
  }
  if (!msg || msg.type !== 'signal' || !sender.tab || sender.frameId !== 0) return;
  const signal = msg.signal || {};
  if (!CONTENT_SIGNAL_TYPES.includes(signal.type)) return;
  if (R.CHECKOUT.includes(signal.type)) {
    const tabId = sender.tab.id;
    const url = sender.tab.url || msg.url || '';
    inOrder(tabId, () => checkoutSignal(tabId, url, { type: signal.type, detail: String(signal.detail || '').slice(0, 100) }));
    return;
  }
  const s = tabState(sender.tab.id);
  if (!s.url) {
    // Worker restarted since this page loaded: recover the URL-based signals too.
    s.url = sender.tab.url || msg.url || '';
    s.signals.push(...R.urlSignals(s.url));
  }
  addSignal(sender.tab.id, signal);
});
