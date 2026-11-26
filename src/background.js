/*
 * Background service worker: the decision maker.
 *
 * Collects signals per tab (URL rules, analytics hits seen via webRequest,
 * and page signals from the content script), scores them, and when the score
 * passes the threshold tells the tab to play the animation, once per order.
 */
importScripts('rules.js');

const R = globalThis.PurchaseHandsRules;
const DECIDE_DELAY_MS = 700; // wait briefly so a later signal can add the amount
const HISTORY_LIMIT = 20;
const SEEN_LIMIT = 500;
const CONTENT_SIGNAL_TYPES = ['analytics_purchase', 'shopify_checkout', 'confirmation_text', 'order_number'];

/** tabId -> { url, signals, celebrated, timer } for the page currently in that tab. */
const tabs = new Map();

function log(...args) {
  console.debug('[purchase-hands]', ...args);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (e) {
    return '';
  }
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
  const score = R.score(s.signals);
  log('tab', tabId, signal.type, signal.detail || '', 'score', score.toFixed(2));
  if (s.celebrated || s.timer || score < R.THRESHOLD) return;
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
  const host = hostOf(s.url);
  const stored = await chrome.storage.local.get({ enabled: true, mutedHosts: [], seen: {}, history: [] });
  const keys = R.dedupeKeys(s.url, summary.orderId);
  const duplicate = keys.some((k) => stored.seen[k]);

  let status = 'played';
  if (duplicate) status = 'duplicate';
  else if (!stored.enabled) status = 'disabled';
  else if (stored.mutedHosts.includes(host)) status = 'muted';

  log('decision', status, summary);

  if (!duplicate) {
    const now = Date.now();
    keys.forEach((k) => (stored.seen[k] = now));
    const seen = Object.fromEntries(
      Object.entries(stored.seen)
        .sort((a, b) => b[1] - a[1])
        .slice(0, SEEN_LIMIT)
    );
    const entry = {
      host,
      url: s.url,
      amount: summary.amount,
      currency: summary.currency,
      orderId: summary.orderId,
      signals: summary.types,
      score: Math.round(summary.score * 100) / 100,
      status,
      ts: now,
    };
    const history = [entry, ...stored.history].slice(0, HISTORY_LIMIT);
    await chrome.storage.local.set({ seen, history });
  }

  if (status === 'played') {
    deliver(tabId, { type: 'celebrate', amount: summary.amount, currency: summary.currency, host });
  }
}

/** Send to the tab's top frame, retrying while its content script loads. */
async function deliver(tabId, msg, attempt = 0) {
  try {
    await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
  } catch (e) {
    if (attempt < 6) setTimeout(() => deliver(tabId, msg, attempt + 1), 500);
  }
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
  resetTab(tabId, info.url);
  chrome.tabs.sendMessage(tabId, { type: 'rescan' }, { frameId: 0 }).catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  const s = tabs.get(tabId);
  if (s && s.timer) clearTimeout(s.timer);
  tabs.delete(tabId);
});

// 2. Analytics / ad-pixel purchase hits leaving the browser (observed, never blocked).
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) return;
    const signal = R.parseAnalyticsHit(details.url, requestBodyText(details.requestBody));
    if (signal) addSignal(details.tabId, signal);
  },
  { urls: R.ANALYTICS_URL_FILTERS },
  ['requestBody']
);

// 3. Signals from the content script in the page's top frame.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== 'signal' || !sender.tab || sender.frameId !== 0) return;
  const signal = msg.signal || {};
  if (!CONTENT_SIGNAL_TYPES.includes(signal.type)) return;
  const s = tabState(sender.tab.id);
  if (!s.url) {
    // Worker restarted since this page loaded: recover the URL-based signals too.
    s.url = sender.tab.url || msg.url || '';
    s.signals.push(...R.urlSignals(s.url));
  }
  addSignal(sender.tab.id, signal);
});
