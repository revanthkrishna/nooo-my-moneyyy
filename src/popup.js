'use strict';

// Testing panel: play the animation on demand and see what was detected.

const SIGNAL_LABELS = {
  checkout_page: 'checkout page',
  payment_field: 'card field',
  payment_sheet: 'payment sheet',
  analytics_purchase: 'analytics event',
  shopify_checkout: 'Shopify order',
  platform_url: 'checkout page URL',
  url_keyword: 'URL keyword',
  confirmation_text: 'page text',
  order_number: 'order number',
};

const $ = (id) => document.getElementById(id);

function formatAmount(amount, currency) {
  if (typeof amount !== 'number') return '';
  try {
    if (currency) return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch (e) {
    /* unknown currency */
  }
  return amount.toFixed(2);
}

function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + ' h ago';
  return new Date(ts).toLocaleDateString();
}

function renderHistory(history) {
  const list = $('history');
  list.replaceChildren();
  $('empty').hidden = history.length > 0;
  for (const item of history) {
    const li = document.createElement('li');

    const top = document.createElement('div');
    top.className = 'top';
    const host = document.createElement('span');
    host.className = 'host';
    host.textContent = item.host || 'unknown site';
    const amount = document.createElement('span');
    amount.className = 'amount';
    amount.textContent = formatAmount(item.amount, item.currency);
    top.append(host, amount);

    const meta = document.createElement('div');
    meta.className = 'meta';
    const signals = (item.signals || []).map((s) => SIGNAL_LABELS[s] || s).concat(item.detail ? [item.detail] : []).join(' · ');
    meta.textContent = timeAgo(item.ts) + (signals ? ' · ' + signals : '');

    li.append(top, meta);
    list.appendChild(li);
  }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { history } = await chrome.storage.local.get({ history: [] });

  $('test').addEventListener('click', async () => {
    $('test-error').hidden = true;
    const celebrate = () => chrome.tabs.sendMessage(tab.id, { type: 'celebrate' }, { frameId: 0 });
    try {
      await celebrate();
    } catch (e) {
      // Tabs opened before the extension was (re)loaded don't have its scripts yet: add them and retry.
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, frameIds: [0] },
          files: ['src/rules.js', 'src/animation.js', 'src/content.js'],
        });
        await celebrate();
      } catch (e2) {
        $('test-error').hidden = false;
      }
    }
  });

  $('clear').addEventListener('click', async () => {
    // Also forget the checkouts in progress, so a test page plays again, and that the "drag to give"
    // hint was learnt, so it shows again.
    await Promise.all([
      chrome.storage.local.set({ history: [], seen: {} }),
      chrome.storage.local.remove('hintLearnt'),
      chrome.storage.session.clear(),
    ]);
    renderHistory([]);
  });

  renderHistory(history);
}

init();
